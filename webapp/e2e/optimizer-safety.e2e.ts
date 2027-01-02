import { expect, test } from "@playwright/test"
import { readdirSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { loadCalculatorContext } from "../../backend/calculator.js"
import { recommendedCases, safetyCases } from "../../tests/fixtures/optimizer-safety-cases.js"
import { assertOracleResult, enumerateTopTen } from "../../tests/fixtures/optimizer-oracle.js"
import { APPLIED_DEFAULT_AGENT_STORAGE_KEY, appliedDefaultAgentDocument } from "./default-agent-helper"

test("built Worker preview and final rankings match independent enumeration", async ({ page }) => {
  test.setTimeout(90_000)
  const assets = readdirSync(new URL("../../dist/pages/static/app/", import.meta.url))
    .filter(name => /^optimizer\.worker-.*\.js$/.test(name))
  expect(assets).toHaveLength(1)
  const catalog = await loadCalculatorContext(fileURLToPath(new URL("../../", import.meta.url)))
  const samples = [...safetyCases(catalog), ...recommendedCases(catalog)]
  const catalogs = new Set(samples.map(sample => sample.catalog))
  await page.route("**/__optimizer_oracle__", route =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Optimizer</title>" }))
  await page.goto("/__optimizer_oracle__")

  for (const context of catalogs) {
    const group = samples.filter(sample => sample.catalog === context)
    const serialized = JSON.stringify(context, (_key, v) => v instanceof Map ? { mapEntries: [...v] } : v)
    const runs = await page.evaluate(async ({ url, serialized, cases }) => {
      const worker = new Worker(url, { type: "module" })
      const catalog = JSON.parse(serialized, (_key, v) => v?.mapEntries ? new Map(v.mapEntries) : v)
      worker.postMessage({ type: "init-catalog", catalog, catalogKey: "oracle" })
      const runs = []
      try {
        for (const { label, store, input } of cases) {
          // A public start/preview must never execute a private shard, use a supplied cutoff,
          // or disable the strict-whitelist browser pruning policy.
          const request = {
            ...input, _optimizerTask: { superPlanIndex: 777 }, _optimizerShard: { total: 2, index: 0 },
            _optimizerFourPieceBranch: true, _globalCutoffScore: 1e12, _globalCutoffRankingValues: [1e12],
            settings: { ...input.settings, algorithm: "heuristic-potential", enableUpperBoundPruning: false },
          }
          const send = (type: string): Promise<any> => new Promise((resolve, reject) => {
            const runId = label + type
            worker.onerror = e => reject(new Error(e.message))
            worker.onmessage = ({ data }) => {
              if (data.runId !== runId) return
              if (data.type === "error") reject(new Error(label + ": " + data.error))
              if (type === "preview" && data.type === "preview") resolve(data.preview)
              if (type === "start" && data.type === "complete") resolve(data.result)
            }
            worker.postMessage({ type, runId, input: request, store })
          })
          const preview = await send("preview")
          const { settings, results, metrics } = await send("start")
          runs.push({
            preview: preview.metrics.estimatedCombinationCount, settings, metrics,
            results: results.map(({ rank, score, driveDiscs, driveDiscIdsBySlot, rankingValues, objectiveValues, data }: any) =>
              ({ rank, score, driveDiscs: driveDiscs.map(({ id }: any) => ({ id })), driveDiscIdsBySlot, rankingValues, objectiveValues,
                data: { damage: { totalFinalDamage: data.damage.totalFinalDamage ?? data.damage.finalDamage } } })),
          })
        }
        return runs
      } finally {
        worker.terminate()
      }
    }, {
      url: "/static/app/" + assets[0], serialized,
      cases: group.map(({ label, store, input }) => ({ label, store, input })),
    })
    expect(runs).toHaveLength(group.length)
    runs.forEach((run, i) => {
      const sample = group[i]
      const reference = enumerateTopTen(sample)
      expect(run.preview, sample.label).toBe(reference.combinations)
      expect(run.settings).toMatchObject({ algorithm: "exact-super-bound", disableParallel: true, enableUpperBoundPruning: true })
      if (sample.requiresFallback) {
        expect(run.metrics, sample.label).toMatchObject({
          evaluated: reference.combinations, superBoundChecks: 0, prunedBySuperBound: 0, seededTopKAttempts: 0,
          scoreKernel: "map", scoreKernelProbeCount: 0, denseScoreCalls: 0, specializedScoreCalls: 0,
          scoreKernelFallbackReason: "unproven-bound",
        })
      } else {
        expect(run.metrics.processedCombinationCount, sample.label).toBe(reference.combinations)
        if (sample.label.startsWith("recommended ")) {
          expect(run.metrics.scoreKernel, sample.label).toBe("compiled-dense")
          expect(
            run.metrics.scoredCombinationCount + run.metrics.prunedBySuperBound,
            sample.label,
          ).toBe(reference.combinations)
        }
      }
      assertOracleResult(run, reference, sample.label)
    })
  }
})

test("workbench restores only compatible Worker results and keeps the user's constraints", async ({ page }) => {
  const catalog = await loadCalculatorContext(fileURLToPath(new URL("../../", import.meta.url)))
  const { store, input } = recommendedCases(catalog).find(item => item.input.agentId === "yaojiayin")!
  const resultsKey = "zzz-calculator.webapp.optimizer-results.v1"
  const settingsKey = "zzz-calculator.webapp.optimizer.v1"
  await page.addInitScript(({ store, settings, settingsKey, key, doc }) => {
    Object.defineProperty(window, "indexedDB", { configurable: true, value: undefined })
    if (sessionStorage.getItem("optimizer-seeded")) return
    sessionStorage.setItem("optimizer-seeded", "1")
    if (doc) localStorage.setItem(key, doc)
    localStorage.setItem("zzz-calculator.userStore.v1", JSON.stringify(store))
    localStorage.setItem("zzz-calculator.webapp.build.v1", JSON.stringify({
      version: 2, currentOwnerId: "default", byOwner: { default: { currentAgentId: "yaojiayin", byAgent: {} } },
    }))
    localStorage.setItem(settingsKey, JSON.stringify({
      version: 4, currentAgentId: "yaojiayin",
      byAgent: { yaojiayin: { ...settings, fourPieceSetSource: "manual", twoPieceSetSource: "manual" } },
    }))
  }, { store, settings: input.settings, settingsKey, key: APPLIED_DEFAULT_AGENT_STORAGE_KEY, doc: appliedDefaultAgentDocument() })
  await page.goto("/")
  const compare = page.getByTestId("open-optimizer-comparison")
  const start = page.getByTestId("start-optimization-btn")
  const status = page.getByTestId("optimizer-status-slot")
  const readEntry = () => page.evaluate(key =>
    JSON.parse(localStorage.getItem(key)!).entries["default::yaojiayin"], resultsKey)
  for (const mode of ["priority", "damage"]) {
    const toggle = page.getByTestId("workbench-objective-mode-" + mode)
    if (mode === "damage") await toggle.click()
    await expect(toggle).toHaveAttribute("aria-checked", "true")
    await start.click()
    const confirm = page.getByTestId("empty-team-continue")
    await expect(confirm.or(compare).first()).toBeVisible()
    if (await confirm.isVisible()) await confirm.click()
    await expect(status).toHaveAttribute("data-status", "done")
    const saved = await readEntry()
    expect(saved.resultSchemes).toHaveLength(10)
    expect(saved.calculationSemanticsVersion).toBe(9)
    expect(JSON.parse(saved.completedSettingsFingerprint)).toMatchObject({
      constraintSemanticsVersion: 4, algorithm: "exact-super-bound", enableUpperBoundPruning: true,
    })
    expect(saved.completedSettings.objectiveMode).toBe(mode)
    if (mode === "priority") {
      expect(saved.completedSettings.resolvedOptimizationPriorities[0].targetValue).toBeGreaterThan(0)
    }
    await page.reload()
    await expect(toggle).toHaveAttribute("aria-checked", "true")
    await expect(compare).toBeVisible()
    await expect(start).toHaveText("开始优化")
    expect(await readEntry()).toEqual(saved)
    await page.evaluate(({ resultsKey, mode }) => {
      const cache = JSON.parse(localStorage.getItem(resultsKey)!)
      const entry = cache.entries["default::yaojiayin"]
      if (mode === "priority") entry.calculationSemanticsVersion = 8
      else entry.completedSettings.enableUpperBoundPruning = false
      localStorage.setItem(resultsKey, JSON.stringify(cache))
    }, { resultsKey, mode })
    await page.reload()
    await expect(start).toHaveText("重新优化")
    await expect(start).toBeEnabled()
    await expect(status).not.toContainText("上次优化结果已失效")
    await expect(page.getByTestId("optimizer-results-expired-notice")).toHaveCount(0)
    await expect(compare).toHaveCount(0)
    await expect(toggle).toHaveAttribute("aria-checked", "true")
    const selected = await page.evaluate(key => JSON.parse(localStorage.getItem(key)!).byAgent.yaojiayin, settingsKey)
    expect(selected.twoPieceSetIds).toEqual(input.settings.twoPieceSetIds)
  }
})

test("comparison modal, surviving gapped ranks after disc removal, and corrupted cache downgrade", async ({ page }) => {
  test.setTimeout(90_000)
  const catalog = await loadCalculatorContext(fileURLToPath(new URL("../../", import.meta.url)))
  const { store, input } = recommendedCases(catalog).find(item => item.input.agentId === "yaojiayin")!
  const storeKey = "zzz-calculator.userStore.v1"
  const resultsKey = "zzz-calculator.webapp.optimizer-results.v1"
  const settingsKey = "zzz-calculator.webapp.optimizer.v1"
  const pageErrors: string[] = []
  page.on("pageerror", error => pageErrors.push(error.message))

  await page.addInitScript(({ store, settings, settingsKey, storeKey, key, doc }) => {
    Object.defineProperty(window, "indexedDB", { configurable: true, value: undefined })
    if (sessionStorage.getItem("optimizer-p02-gap-seeded")) return
    sessionStorage.setItem("optimizer-p02-gap-seeded", "1")
    if (doc) localStorage.setItem(key, doc)
    localStorage.setItem(storeKey, JSON.stringify(store))
    localStorage.setItem("zzz-calculator.webapp.build.v1", JSON.stringify({
      version: 2, currentOwnerId: "default", byOwner: { default: { currentAgentId: "yaojiayin", byAgent: {} } },
    }))
    localStorage.setItem(settingsKey, JSON.stringify({
      version: 4, currentAgentId: "yaojiayin",
      byAgent: { yaojiayin: { ...settings, fourPieceSetSource: "manual", twoPieceSetSource: "manual" } },
    }))
  }, { store, settings: input.settings, settingsKey, storeKey, key: APPLIED_DEFAULT_AGENT_STORAGE_KEY, doc: appliedDefaultAgentDocument() })

  await page.goto("/")
  const compare = page.getByTestId("open-optimizer-comparison")
  const start = page.getByTestId("start-optimization-btn")
  const status = page.getByTestId("optimizer-status-slot")
  await start.click()
  const confirm = page.getByTestId("empty-team-continue")
  await expect(confirm.or(compare).first()).toBeVisible()
  if (await confirm.isVisible()) await confirm.click()
  await expect(status).toHaveAttribute("data-status", "done")

  await page.reload()
  await expect(compare).toBeVisible()
  await compare.click()
  await expect(page.getByTestId("comparison-row-1")).toBeVisible()
  await expect(page.getByTestId("comparison-row-2")).toBeVisible()
  const closeComparison = page.getByRole("dialog").filter({ hasText: "优化方案对比" })
    .getByRole("button", { name: "关闭", exact: true })
  await closeComparison.click()

  // Remove one disc unique to rank #1 so rank #1 is invalidated while #2 keeps its original rank.
  const removedId = await page.evaluate(({ resultsKey, storeKey }) => {
    const cache = JSON.parse(localStorage.getItem(resultsKey)!)
    const schemes = cache.entries["default::yaojiayin"].resultSchemes
    const rank1Ids: string[] = schemes.find((s: any) => s.rank === 1).driveDiscs.map((d: any) => d.id)
    const rank2Set = new Set<string>(schemes.find((s: any) => s.rank === 2).driveDiscs.map((d: any) => d.id))
    const victimId = rank1Ids.find(id => !rank2Set.has(id))
    if (!victimId) throw new Error("Expected rank #1 and rank #2 to differ by at least one disc")
    const userStore = JSON.parse(localStorage.getItem(storeKey)!)
    userStore.driveDiscs = userStore.driveDiscs.filter((d: any) => d.id !== victimId)
    localStorage.setItem(storeKey, JSON.stringify(userStore))
    return victimId
  }, { resultsKey, storeKey })
  expect(removedId).toBeTruthy()

  await page.reload()
  await expect(compare).toBeVisible()
  await compare.click()
  await expect(page.getByTestId("comparison-row-1")).toHaveCount(0)
  await expect(page.getByTestId("comparison-row-2")).toBeVisible()
  await expect(page.getByTestId("comparison-row-2")).toContainText("#2")
  await closeComparison.click()
  const afterGapSettings = await page.evaluate(key => JSON.parse(localStorage.getItem(key)!).byAgent.yaojiayin, settingsKey)
  expect(afterGapSettings.twoPieceSetIds).toEqual(input.settings.twoPieceSetIds)
  expect(afterGapSettings.objectiveMode).toBe("priority")

  // Corrupt saved results JSON and verify safe downgrade while preserving user settings.
  await page.evaluate(key => { localStorage.setItem(key, "{bad-json") }, resultsKey)
  await page.reload()
  await expect(page.getByTestId("workbench-objective-mode-priority")).toHaveAttribute("aria-checked", "true")
  await expect(compare).toHaveCount(0)
  const afterCorruptSettings = await page.evaluate(key => JSON.parse(localStorage.getItem(key)!).byAgent.yaojiayin, settingsKey)
  expect(afterCorruptSettings.twoPieceSetIds).toEqual(input.settings.twoPieceSetIds)
  expect(afterCorruptSettings.objectiveMode).toBe("priority")
  expect(pageErrors).toEqual([])
})

test("account switch isolation and in-flight cancellation preserve cached results and user settings", async ({ page }) => {
  test.setTimeout(90_000)
  const catalog = await loadCalculatorContext(fileURLToPath(new URL("../../", import.meta.url)))
  const { store, input } = recommendedCases(catalog).find(item => item.input.agentId === "yaojiayin")!
  const multiOwnerStore = {
    ...structuredClone(store),
    currentOwnerId: "default",
    owners: [
      { id: "default", label: "默认账号" },
      { id: "alt", label: "备用账号" },
    ],
  }
  const storeKey = "zzz-calculator.userStore.v1"
  const accountKey = "zzz-calculator.currentAccount.v1"
  const resultsKey = "zzz-calculator.webapp.optimizer-results.v1"
  const settingsKey = "zzz-calculator.webapp.optimizer.v1"
  const pageErrors: string[] = []
  page.on("pageerror", error => pageErrors.push(error.message))

  await page.addInitScript(({ store, settings, settingsKey, storeKey, accountKey, key, doc }) => {
    Object.defineProperty(window, "indexedDB", { configurable: true, value: undefined })
    if (sessionStorage.getItem("optimizer-p02-account-seeded")) return
    sessionStorage.setItem("optimizer-p02-account-seeded", "1")
    if (doc) localStorage.setItem(key, doc)
    localStorage.setItem(accountKey, "default")
    localStorage.setItem(storeKey, JSON.stringify(store))
    localStorage.setItem("zzz-calculator.webapp.build.v1", JSON.stringify({
      version: 2,
      currentOwnerId: "default",
      byOwner: {
        default: { currentAgentId: "yaojiayin", byAgent: {} },
        alt: { currentAgentId: "yaojiayin", byAgent: {} },
      },
    }))
    localStorage.setItem(settingsKey, JSON.stringify({
      version: 4, currentAgentId: "yaojiayin",
      byAgent: { yaojiayin: { ...settings, fourPieceSetSource: "manual", twoPieceSetSource: "manual" } },
    }))
  }, { store: multiOwnerStore, settings: input.settings, settingsKey, storeKey, accountKey, key: APPLIED_DEFAULT_AGENT_STORAGE_KEY, doc: appliedDefaultAgentDocument(["default", "alt"]) })

  await page.goto("/")
  const compare = page.getByTestId("open-optimizer-comparison")
  const start = page.getByTestId("start-optimization-btn")
  const cancel = page.getByTestId("cancel-optimization-btn")
  const status = page.getByTestId("optimizer-status-slot")
  await start.click()
  const confirm = page.getByTestId("empty-team-continue")
  await expect(confirm.or(compare).first()).toBeVisible()
  if (await confirm.isVisible()) await confirm.click()
  await expect(status).toHaveAttribute("data-status", "done")
  const savedCacheRaw = await page.evaluate(key => localStorage.getItem(key), resultsKey)
  expect(savedCacheRaw).toBeTruthy()

  // Switch to secondary account: default account results must not leak.
  await page.evaluate(({ storeKey, accountKey }) => {
    const userStore = JSON.parse(localStorage.getItem(storeKey)!)
    userStore.currentOwnerId = "alt"
    localStorage.setItem(storeKey, JSON.stringify(userStore))
    localStorage.setItem(accountKey, "alt")
  }, { storeKey, accountKey })
  await page.reload()
  await expect(page.getByTestId("workbench-objective-mode-priority")).toHaveAttribute("aria-checked", "true")
  await expect(compare).toHaveCount(0)

  // Switch back to default: original saved results restore intact.
  await page.evaluate(({ storeKey, accountKey }) => {
    const userStore = JSON.parse(localStorage.getItem(storeKey)!)
    userStore.currentOwnerId = "default"
    localStorage.setItem(storeKey, JSON.stringify(userStore))
    localStorage.setItem(accountKey, "default")
  }, { storeKey, accountKey })
  await page.reload()
  await expect(compare).toBeVisible()
  expect(await page.evaluate(key => localStorage.getItem(key), resultsKey)).toBe(savedCacheRaw)

  // With a single Chord Tremolo the smaller inventory can finish during the click.
  // Give slots 3–6 sixteen choices each (65,536 builds) and keep the cached discs intact.
  await page.evaluate(storeKey => {
    const userStore = JSON.parse(localStorage.getItem(storeKey)!)
    const originals = userStore.driveDiscs.filter((d: any) => [3, 4, 5, 6].includes(Number(d.partition)))
    const extras: any[] = []
    const copies = 7
    for (const disc of originals) {
      for (let i = 1; i <= copies; i++) {
        extras.push({
          ...structuredClone(disc),
          id: `${disc.id}-cancel-${i}`,
          source: { ...(disc.source ?? {}), sequence: Number(disc.source?.sequence ?? 100) + i * 1000 },
        })
      }
    }
    userStore.driveDiscs.push(...extras)
    localStorage.setItem(storeKey, JSON.stringify(userStore))
    const build = JSON.parse(localStorage.getItem("zzz-calculator.webapp.build.v1")!)
    build.byOwner.default.byAgent.yaojiayin = {
      ...(build.byOwner.default.byAgent.yaojiayin ?? {}),
      combat: {
        ...(build.byOwner.default.byAgent.yaojiayin?.combat ?? {}),
        addedBuffs: [
          ...(build.byOwner.default.byAgent.yaojiayin?.combat?.addedBuffs ?? []),
          {
            id: "custom:cancel-window",
            sourceKind: "custom",
            label: "取消窗口测试",
            enabled: true,
            stats: [{ id: "neg-def", stat: "defFlat", mode: "flat", value: -1 }],
          },
        ],
      },
    }
    localStorage.setItem("zzz-calculator.webapp.build.v1", JSON.stringify(build))
  }, storeKey)
  await page.reload()
  await expect(compare).toBeVisible()
  const cacheBeforeCancel = await page.evaluate(key => localStorage.getItem(key), resultsKey)
  expect(cacheBeforeCancel).toBe(savedCacheRaw)

  await start.click()
  await expect(confirm.or(cancel).first()).toBeVisible()
  if (await confirm.isVisible()) {
    await confirm.click()
    await expect(confirm).toBeHidden()
  }
  await expect(cancel).toBeVisible()
  await cancel.click()

  await expect(status).toHaveAttribute("data-status", "cancelled")
  await expect(start).toBeVisible()
  expect(await page.evaluate(key => localStorage.getItem(key), resultsKey)).toBe(cacheBeforeCancel)
  const afterCancelSettings = await page.evaluate(key => JSON.parse(localStorage.getItem(key)!).byAgent.yaojiayin, settingsKey)
  expect(afterCancelSettings.twoPieceSetIds).toEqual(input.settings.twoPieceSetIds)
  expect(afterCancelSettings.objectiveMode).toBe("priority")
  expect(pageErrors).toEqual([])
})
