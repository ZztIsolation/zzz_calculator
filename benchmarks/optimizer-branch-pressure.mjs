#!/usr/bin/env node
/**
 * R18 双四件套分支压力基准（默认仅预览；不写目录、不改缓存、不含实验性重排）。
 *
 * 示例：
 *   node benchmarks/optimizer-branch-pressure.mjs
 *   node benchmarks/optimizer-branch-pressure.mjs --scale large --dist both --boss both --quality both --order both
 *   node benchmarks/optimizer-branch-pressure.mjs --run --scale large --dist spread --budget-ms 4000 --hard-timeout-ms 15000 > out.json
 */
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import crypto from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { performance } from "node:perf_hooks"
import { fileURLToPath, pathToFileURL } from "node:url"
const SCRIPT_PATH = fileURLToPath(import.meta.url), DEFAULT_ROOT = path.resolve(path.dirname(SCRIPT_PATH), "..")
const AGENT_ID = "sunbringer", CORE_BUFF_ID = "agent:sunbringer.corePassive", BOSS_BUFF_ID = "boss_encounter.kusariku.v3_4.p3"
const SCALES = { small: { setCount: 3, perSlot: 2 }, mid: { setCount: 6, perSlot: 4 }, large: { setCount: 12, perSlot: 20 } }
const WEIGHTS = {
  strong: { critDmg: 6, critRate: 6, defPct: 5, penFlat: 3.5, defFlat: 1.5, atkPct: 0.6, atkFlat: 0.4, hpPct: 0.3, hpFlat: 0.2, anomalyProficiency: 0.2 },
  weak: { hpFlat: 4.5, atkFlat: 4.5, anomalyProficiency: 4, hpPct: 3.5, atkPct: 2.5, defFlat: 1.8, penFlat: 0.8, defPct: 0.5, critRate: 0.4, critDmg: 0.4 },
  filler: { hpFlat: 2.2, atkFlat: 2.2, defFlat: 2, hpPct: 2, atkPct: 1.8, anomalyProficiency: 1.8, penFlat: 1.2, defPct: 1.2, critRate: 1, critDmg: 1 },
}
const MAX_TIMEOUT_MS = 2_147_483_647
const r1 = v => Math.round(v * 10) / 10
const r2 = v => (Number.isFinite(Number(v)) ? Math.round(Number(v) * 100) / 100 : 0)

function parseStrictInt(raw, name, { allowNegative = false, min, max }) {
  assert.ok(typeof raw === "string" && (allowNegative ? /^-?\d+$/ : /^\d+$/).test(raw), `${name} 必须是严格整数（拒绝空白、小数、溢出或非法字符）: ${JSON.stringify(raw)}`)
  const value = Number(raw)
  assert.ok(Number.isSafeInteger(value) && value >= min && value <= max, `${name} 超出允许范围 [${min}, ${max}]: ${raw}`)
  return value
}

function parseArgs(argv) {
  const args = {
    root: DEFAULT_ROOT, seed: 20261228, run: false, scale: "large", dist: "spread",
    boss: "both", quality: "primary-high", order: "both",
    budgetMs: 4000, hardTimeoutMs: null, progressIntervalMs: 250, childCase: null,
  }
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]
    const next = () => { if (i + 1 >= argv.length) throw new Error(`缺少参数值: ${a}`); return argv[++i] }
    if (a === "--run") args.run = true
    else if (a === "--root") args.root = path.resolve(next())
    else if (a === "--seed") args.seed = parseStrictInt(next(), "--seed", { allowNegative: true, min: Number.MIN_SAFE_INTEGER, max: Number.MAX_SAFE_INTEGER })
    else if (a === "--scale") args.scale = next()
    else if (a === "--dist") args.dist = next()
    else if (a === "--boss") args.boss = next()
    else if (a === "--quality") args.quality = next()
    else if (a === "--order") args.order = next()
    else if (a === "--budget-ms") args.budgetMs = parseStrictInt(next(), "--budget-ms", { min: 1, max: MAX_TIMEOUT_MS })
    else if (a === "--hard-timeout-ms") args.hardTimeoutMs = parseStrictInt(next(), "--hard-timeout-ms", { min: 1, max: MAX_TIMEOUT_MS })
    else if (a === "--progress-interval-ms") args.progressIntervalMs = parseStrictInt(next(), "--progress-interval-ms", { min: 1, max: MAX_TIMEOUT_MS })
    else if (a === "--child-case") args.childCase = next()
    else if (a === "--help" || a === "-h") {
      console.error("用法: node benchmarks/optimizer-branch-pressure.mjs [--run] [--scale small|mid|large] [--dist spread|all-eligible|both] [--boss on|off|both] [--quality primary-high|secondary-high|both] [--order forward|reversed|both] [--seed 20261228] [--budget-ms 4000] [--hard-timeout-ms ms] [--root dir]")
      process.exit(0)
    } else throw new Error(`未知参数: ${a}`)
  }
  assert.ok(args.scale in SCALES, `无效 --scale: ${args.scale}`)
  assert.ok(["spread", "all-eligible", "both"].includes(args.dist), `无效 --dist: ${args.dist}`)
  assert.ok(["on", "off", "both"].includes(args.boss), `无效 --boss: ${args.boss}`)
  assert.ok(["primary-high", "secondary-high", "both"].includes(args.quality), `无效 --quality: ${args.quality}`)
  assert.ok(["forward", "reversed", "both"].includes(args.order), `无效 --order: ${args.order}`)
  return args
}

function mulberry32(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function weightedIndex(weights, rng) {
  let target = rng() * weights.reduce((s, w) => s + w, 0)
  for (let i = 0; i < weights.length; i += 1) if ((target -= weights[i]) <= 0) return i
  return weights.length - 1
}
function makeSubStats(mainStat, pool, steps, weightsMap, rng) {
  const remaining = pool.filter(s => s !== mainStat), picked = [], rolls = [1, 1, 1, 1]
  while (picked.length < 4) picked.push(remaining.splice(weightedIndex(remaining.map(s => Math.max(0.05, weightsMap[s] ?? 1)), rng), 1)[0])
  for (let u = 0; u < 5; u += 1) rolls[weightedIndex(picked.map((s, i) => (rolls[i] >= 6 ? 0 : Math.max(0.05, weightsMap[s] ?? 1))), rng)] += 1
  return picked.map((stat, i) => ({ stat, value: r1(Number(steps[stat]) * rolls[i]) }))
}
function validateDiscs(discs, rules) {
  const { mainStatPools, subStatPool, sRankSubStatBaseStep: steps, sRankMaxMainStat: maxMain } = rules
  const ids = new Set()
  for (const d of discs) {
    assert.ok(!ids.has(d.id), `重复盘 ID: ${d.id}`); ids.add(d.id)
    assert.ok(mainStatPools[String(d.partition)].includes(d.mainStat.stat) && d.mainStat.value === maxMain[d.mainStat.stat], `非法主词条: ${d.id}`)
    assert.equal(d.subStats.length, 4, `副词条非 4 条: ${d.id}`)
    const seen = new Set()
    let rollSum = 0
    for (const s of d.subStats) {
      assert.ok(subStatPool.includes(s.stat) && s.stat !== d.mainStat.stat && !seen.has(s.stat), `副词条非法: ${d.id}`)
      seen.add(s.stat)
      const q = s.value / Number(steps[s.stat]), rounded = Math.round(q)
      assert.ok(Math.abs(q - rounded) < 1e-6 && rounded >= 1 && rounded <= 6, `步长非法: ${d.id}`)
      rollSum += rounded
    }
    assert.equal(rollSum, 9, `roll 总和非 9: ${d.id}`)
  }
}

function buildScenario(catalog, rules, setsAll, spec, seed) {
  const agent = catalog.agentsMap.get(AGENT_ID)
  assert.ok(agent && catalog.combatBuffs.some(b => b.id === BOSS_BUFF_ID), "目录缺少挽昼或危局记录")
  const engine = catalog.wEngines.find(w => w.relatedAgentId === agent.id)
  assert.ok(engine, "缺少关联音擎")
  const [primarySet, secondarySet] = agent.preferredDriveDiscs.defaultSetIds
  const limits = agent.preferredDriveDiscs.mainStatLimits
  const { setCount, perSlot } = SCALES[spec.scale]
  const sets = [...new Set([primarySet, secondarySet, ...setsAll.map(s => s.id)])].slice(0, setCount)
  const tag = spec.dist === "all-eligible" ? "ae" : "sp"
  const driveDiscs = []
  for (const setId of sets) {
    const profile = setId === primarySet ? (spec.quality === "primary-high" ? "strong" : "weak")
      : setId === secondarySet ? (spec.quality === "primary-high" ? "weak" : "strong") : "filler"
    for (let slot = 1; slot <= 6; slot += 1) {
      const rawPool = rules.mainStatPools[String(slot)]
      const offset = spec.scale !== "large" && spec.dist === "spread" && slot >= 4
        ? Math.max(0, rawPool.findIndex(stat => limits[String(slot)].includes(stat))) : 0
      const pool = spec.dist === "all-eligible" && slot >= 4 ? limits[String(slot)] : rawPool
      for (let i = 0; i < perSlot; i += 1) {
        const stat = pool[(i + offset) % pool.length]
        const rng = mulberry32(crypto.createHash("sha256").update(`${seed}:${setId}:${slot}:${i}:${profile}:${spec.dist}`).digest().readUInt32LE(0))
        const seq = driveDiscs.length + 1
        driveDiscs.push({
          id: `r18-${tag}-${seq}`, ownerId: "default", setId, partition: slot, level: 15, rarity: "S",
          mainStat: { stat, value: rules.sRankMaxMainStat[stat] },
          subStats: makeSubStats(stat, rules.subStatPool, rules.sRankSubStatBaseStep, WEIGHTS[profile], rng),
          source: { type: "scanner", sequence: seq },
        })
      }
    }
  }
  validateDiscs(driveDiscs, rules)
  const eligibleCountsPerSet = Object.fromEntries([primarySet, secondarySet].map(setId => [
    setId, [4, 5, 6].map(slot => driveDiscs.filter(d => d.setId === setId && d.partition === slot && limits[String(slot)].includes(d.mainStat.stat)).length),
  ]))
  if (spec.scale === "large") assert.deepEqual(eligibleCountsPerSet[primarySet], spec.dist === "spread" ? [9, 6, 3] : [20, 20, 20])
  else for (const counts of Object.values(eligibleCountsPerSet)) assert.ok(counts.every(n => n > 0), `小/中档存在空有效主词条号位: ${JSON.stringify(eligibleCountsPerSet)}`)
  const fourPieceSetIds = spec.order === "reversed" ? [secondarySet, primarySet] : [primarySet, secondarySet]
  const store = { version: 1, currentOwnerId: "default", owners: [{ id: "default", label: "default" }], driveDiscs, imports: [], driveDiscLoadouts: [] }
  const input = {
    agentId: agent.id, coreSkillLevel: "F", cinemaLevel: 0, potentialLevel: 0,
    wEngineId: engine.id, wEngineModificationLevel: 1, damage: structuredClone(agent.defaultCalculationConfig),
    combatBuffs: { activeBuffIds: [CORE_BUFF_ID, ...(spec.boss ? [BOSS_BUFF_ID] : [])] },
    settings: { fourPieceSetIds, twoPieceSetIds: [], mainStatLimits: limits, minimums: {}, objectiveMode: "damage",
      optimizationPriorities: [], disableParallel: true, algorithm: "exact-super-bound", enableUpperBoundPruning: true },
  }
  return { store, input, sets, fourPieceSetIds, eligibleCountsPerSet, discCount: driveDiscs.length }
}

function buildSpecs(args) {
  const dists = args.dist === "both" ? ["spread", "all-eligible"] : [args.dist]
  const bosses = args.boss === "both" ? [true, false] : [args.boss === "on"]
  const qualities = args.quality === "both" ? ["primary-high", "secondary-high"] : [args.quality]
  const orders = args.order === "both" ? ["forward", "reversed"] : [args.order]
  const specs = []
  for (const dist of dists) for (const boss of bosses) for (const quality of qualities) for (const order of orders)
    specs.push({ id: `${args.scale}-${dist}-${boss ? "boss" : "noboss"}-${quality}-${order}`, scale: args.scale, dist, boss, quality, order })
  return specs
}

function pickBranch(b) {
  const m = b?.metrics ?? {}
  return {
    fourPieceSetId: b.fourPieceSetId, resultCount: Number(b.resultCount ?? 0),
    estimatedCombinationCount: Number(m.estimatedCombinationCount ?? 0), enumerationPlanCount: Number(m.enumerationPlanCount ?? 0),
    processedCombinationCount: Number(m.processedCombinationCount ?? 0), evaluated: Number(m.evaluated ?? 0),
    scoredCombinationCount: Number(m.scoredCombinationCount ?? 0), prunedBySuperBound: Number(m.prunedBySuperBound ?? 0),
    prunedByGlobalCutoff: Number(m.prunedByGlobalCutoff ?? 0), superBoundChecks: Number(m.superBoundChecks ?? 0),
    preparationMs: r2(m.preparationMs), planBuildMs: r2(m.planBuildMs), warmupMs: r2(m.warmupMs),
    boundCheckMsSampled: r2(m.boundCheckMs), scoreOnlyMs: r2(m.scoreOnlyMs), fullResultMs: r2(m.fullResultMs),
    seededTopKCount: Number(m.seededTopKCount ?? 0), seedBudgetUsed: Number(m.seedBudgetUsed ?? 0),
    scoreKernel: m.scoreKernel ?? null, scoreKernelFallbackReason: m.scoreKernelFallbackReason ?? null,
    specializedScoreFallbackReason: m.specializedScoreFallbackReason ?? null,
  }
}

function sumBranches(branches) {
  const keys = ["estimatedCombinationCount", "enumerationPlanCount", "processedCombinationCount", "evaluated",
    "scoredCombinationCount", "prunedBySuperBound", "prunedByGlobalCutoff", "superBoundChecks",
    "preparationMs", "planBuildMs", "warmupMs", "boundCheckMsSampled", "scoreOnlyMs", "fullResultMs"]
  const out = Object.fromEntries(keys.map(k => [k, 0]))
  for (const b of branches) for (const k of keys) out[k] += Number(b[k] ?? 0)
  for (const k of keys.slice(8)) out[k] = r2(out[k])
  return out
}

function fingerprint(root) {
  const files = ["core/driveDiscOptimizer-core.js", "core/calculator-core.js", "backend/driveDiscOptimizer.js",
    "data/agents.json", "data/drive_disc_sets.json", "data/bosses.json", "data/stat_rules.json"]
  const h = crypto.createHash("sha256")
  for (const rel of files) {
    const p = path.join(root, rel)
    h.update(`${rel}:${fs.existsSync(p) ? crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex") : "missing"}\n`)
  }
  return h.digest("hex").slice(0, 16)
}

async function executeCase(spec, args, ctx) {
  const { catalog, rules, setsAll, previewDriveDiscOptimization, optimizeDriveDiscsAsync, OptimizerCancelledError } = ctx
  const built = buildScenario(catalog, rules, setsAll, spec, args.seed)
  const p0 = performance.now()
  const preview = previewDriveDiscOptimization(catalog, built.store, built.input)
  const base = {
    caseId: spec.id, scale: spec.scale, dist: spec.dist, boss: spec.boss, quality: spec.quality, order: spec.order,
    discCount: built.discCount, setIds: built.sets, fourPieceSetIds: built.fourPieceSetIds,
    eligibleCountsPerSet: built.eligibleCountsPerSet, previewWallMs: r2(performance.now() - p0),
    estimatedCombinationCount: Number(preview.metrics?.estimatedCombinationCount ?? 0),
    enumerationPlanCount: Number(preview.metrics?.enumerationPlanCount ?? 0),
    candidateCountsBySlot: preview.metrics?.candidateCountsBySlot ?? null, error: preview.error ?? null,
  }
  const previewInvalid = Boolean(preview.error?.isError) || base.estimatedCombinationCount <= 0 || base.enumerationPlanCount <= 0
  if (previewInvalid) return { ...base, status: "error", errorMessage: preview.error?.reason ?? "预览返回 0 计划或 0 组合，拒绝视作有效基准" }
  if (!args.run) return { ...base, status: "preview" }

  let cancelRequested = false, cancelAtMs = null, settledAtMs = null, progressAfterCancel = 0, lastProgress = null
  let firstFullTop10 = { observed: false, tMs: null, topScore: null, topSet: null, evaluated: null }
  const t0 = performance.now()
  const timer = setTimeout(() => { if (!cancelRequested) { cancelRequested = true; cancelAtMs = performance.now() - t0 } }, args.budgetMs)
  if (typeof timer.unref === "function") timer.unref()
  let status = "error", errorMessage = null, result = null
  try {
    result = await optimizeDriveDiscsAsync(catalog, built.store, built.input, {
      chunkSize: 10000, progressIntervalMs: args.progressIntervalMs, yieldIntervalMs: 50,
      onProgress: p => {
        const now = performance.now() - t0
        if (cancelRequested) progressAfterCancel += 1
        lastProgress = p
        const cur = Array.isArray(p?.currentResults) ? p.currentResults : []
        if (!firstFullTop10.observed && cur.length >= 10)
          firstFullTop10 = { observed: true, tMs: r2(now), topScore: Number(cur[0]?.score), topSet: cur[0]?.fourPieceSetId ?? null, evaluated: Number(p?.metrics?.evaluated ?? 0) }
        if (!cancelRequested && now >= args.budgetMs) { cancelRequested = true; cancelAtMs = now }
      },
      shouldCancel: () => {
        const now = performance.now() - t0
        if (!cancelRequested && now >= args.budgetMs) { cancelRequested = true; cancelAtMs = now }
        return cancelRequested
      },
    })
    const invalidResult = Boolean(result?.error?.isError) || !Array.isArray(result?.results) || result.results.length !== 10
    if (invalidResult) errorMessage = result?.error?.reason ?? `固定夹具完成结果数量非 10（实际 ${Array.isArray(result?.results) ? result.results.length : "invalid"}），拒绝误报为完成`
    else status = "completed"
  } catch (err) {
    if (err instanceof OptimizerCancelledError || err?.name === "OptimizerCancelledError") { status = "cancelled"; settledAtMs = performance.now() - t0 }
    else errorMessage = err?.message ?? String(err)
  } finally { clearTimeout(timer) }

  const metricsSource = status === "completed" && result ? "final" : lastProgress ? "last-progress" : "unavailable"
  const metrics = (metricsSource === "final" ? result?.metrics : lastProgress?.metrics) ?? {}
  const branches = Array.isArray(metrics.fourPieceSets) ? metrics.fourPieceSets.map(pickBranch) : []
  const summed = branches.length > 0 ? sumBranches(branches) : null
  const summedStatus = branches.length > 0 ? "available" : "unavailable"
  return {
    ...base, status, wallMs: r2(performance.now() - t0), errorMessage,
    metricsSource, summedStatus,
    percent: lastProgress ? r2(lastProgress.percent) : status === "completed" ? 100 : null,
    completedFourPieceSetCount: metricsSource === "unavailable" ? null : Number(metrics.completedFourPieceSetCount ?? 0),
    fourPieceSetCount: Number(metrics.fourPieceSetCount ?? built.fourPieceSetIds.length),
    cancel: { requested: cancelRequested, progressAfterCancel, cancelLatencyMs: cancelAtMs != null && settledAtMs != null ? r2(settledAtMs - cancelAtMs) : null },
    firstFullTop10, summed, branches,
    top10: status === "completed" && result ? result.results.map(r => ({ rank: r.rank, fourPieceSetId: r.fourPieceSetId, score: r.score, ids: r.driveDiscs.map(d => d.id) })) : null,
  }
}

function runGuardedChild(spec, args) {
  const hardTimeoutMs = args.hardTimeoutMs ?? Math.min(MAX_TIMEOUT_MS, args.budgetMs + 10000)
  const childArgs = [SCRIPT_PATH, "--root", args.root, "--seed", String(args.seed), "--run", "--scale", args.scale,
    "--dist", args.dist, "--boss", args.boss, "--quality", args.quality, "--order", args.order,
    "--budget-ms", String(args.budgetMs), "--progress-interval-ms", String(args.progressIntervalMs), "--child-case", spec.id]
  return new Promise(resolve => {
    const t0 = performance.now()
    let killed = false, stdout = "", stderr = "", killTimer = null
    const child = spawn(process.execPath, childArgs, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true })
    child.stdout.on("data", c => { stdout += c.toString() }); child.stderr.on("data", c => { stderr += c.toString() })
    const guard = setTimeout(() => {
      killed = true
      try { child.kill("SIGTERM") } catch {}
      killTimer = setTimeout(() => { try { child.kill("SIGKILL") } catch {} }, 1000)
      if (typeof killTimer.unref === "function") killTimer.unref()
    }, hardTimeoutMs)
    if (typeof guard.unref === "function") guard.unref()
    child.on("close", (code, signal) => {
      clearTimeout(guard); if (killTimer) clearTimeout(killTimer)
      if (!killed && code === 0) try { return resolve(JSON.parse(stdout)) } catch (e) { stderr += `\nJSON 解析失败: ${e.message}` }
      resolve({ caseId: spec.id, scale: spec.scale, dist: spec.dist, boss: spec.boss, quality: spec.quality, order: spec.order,
        status: killed ? "hard-killed" : "error", wallMs: r2(performance.now() - t0), errorMessage: stderr.trim() || `exit=${code} signal=${signal}` })
    })
  })
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const { loadCalculatorContext } = await import(pathToFileURL(path.join(args.root, "backend/calculator.js")).href)
  const { previewDriveDiscOptimization, optimizeDriveDiscsAsync, OptimizerCancelledError } = await import(pathToFileURL(path.join(args.root, "backend/driveDiscOptimizer.js")).href)
  const specs = buildSpecs(args)
  const loadCtx = async () => ({
    catalog: await loadCalculatorContext(args.root),
    rules: JSON.parse(fs.readFileSync(path.join(args.root, "data/stat_rules.json"), "utf8")).driveDisc,
    setsAll: JSON.parse(fs.readFileSync(path.join(args.root, "data/drive_disc_sets.json"), "utf8")).sets,
    previewDriveDiscOptimization, optimizeDriveDiscsAsync, OptimizerCancelledError,
  })
  if (args.childCase) {
    const spec = specs.find(s => s.id === args.childCase); assert.ok(spec, `未找到用例: ${args.childCase}`)
    console.log(JSON.stringify(await executeCase(spec, args, await loadCtx()))); return
  }
  const t0 = performance.now(), cases = []
  if (args.run) {
    for (const spec of specs) {
      const rec = await runGuardedChild(spec, args); cases.push(rec)
      const evText = rec.summed ? rec.summed.evaluated : "n/a"
      console.error(`[${rec.caseId}] ${rec.status} src=${rec.metricsSource ?? "unavailable"} wall=${rec.wallMs}ms pct=${rec.percent ?? "n/a"}% ev=${evText}`)
    }
  } else {
    const ctx = await loadCtx()
    for (const spec of specs) cases.push(await executeCase(spec, args, ctx))
  }
  const hasFailure = cases.some(c => c.status === "error" || c.status === "hard-killed")
  console.log(JSON.stringify({
    schema: "optimizer-branch-pressure/v1", createdAt: new Date().toISOString(),
    root: args.root, catalogFingerprint: fingerprint(args.root), mode: args.run ? "run" : "preview", seed: args.seed,
    options: { scale: args.scale, dist: args.dist, boss: args.boss, quality: args.quality, order: args.order,
      budgetMs: args.run ? args.budgetMs : null, hardTimeoutMs: args.run ? (args.hardTimeoutMs ?? Math.min(MAX_TIMEOUT_MS, args.budgetMs + 10000)) : null },
    environment: { nodeVersion: process.version, platform: process.platform, arch: process.arch, cpuModel: os.cpus()[0]?.model ?? "unknown", cpuCount: os.cpus().length },
    totalWallMs: r2(performance.now() - t0),
    telemetryNote: "boundCheckMsSampled 来自热路径采样放大，不可视作精确墙钟耗时；实验性重排未包含。",
    cases,
  }, null, 2))
  if (hasFailure) process.exitCode = 1
}
main().catch(err => { console.error(err?.stack ?? err?.message ?? String(err)); process.exit(1) })
