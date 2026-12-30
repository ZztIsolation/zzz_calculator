import path from "node:path"
import { fileURLToPath } from "node:url"
import { createPinia, setActivePinia } from "pinia"
import { beforeAll, beforeEach, describe, expect, it } from "vitest"
import { loadCalculatorContext } from "../../../backend/calculator.js"
import { buildMeta } from "@core/calculator-core.js"
import { customPanelValuesFromOutOfCombatPanel } from "@core/customPanel-core.js"
import { useBuildStore } from "@/stores/build"
import { useCustomPanelStore } from "@/stores/custom-panel"
import { captureDiscScenario, capturePanelScenario, copyScenarioDraft, evaluateScenario,
  type ScenarioDraft, type ScenarioSnapshot } from "@/stores/scenario"
import { compareScenarios } from "./scenarioComparison"

const catalog = await loadCalculatorContext(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../.."))
const meta = buildMeta(catalog)
const context = { catalog, meta, optimizerFingerprint: "fixture" }
const example = catalog.examples.yeShunguang.input
const current = { ownerId: "default", agentId: example.agentId, catalogFingerprint: "fixture" }
type Ready = Extract<ScenarioSnapshot, { status: "ready" }>
type Event = Ready["result"]["damage"]["events"][number]
let base: Ready

async function ready(draft: ScenarioDraft) {
  const result = await evaluateScenario(draft, context)
  if (result.status !== "ready") throw new Error(result.reason)
  return result
}

function setup(agentId = example.agentId) {
  const build = useBuildStore()
  build.applyAgentConfig(agentId, meta, { cinemaLevel: 6 })
  return build
}

beforeAll(async () => {
  setActivePinia(createPinia())
  base = await ready(captureDiscScenario(setup(), "default", example.driveDiscs))
})

beforeEach(() => {
  setActivePinia(createPinia())
})

function hit(id: string, finalDamage: number, label = "强化特殊技", stunned = true): Event {
  return { id, kind: "direct", finalDamage, label, count: 1,
    input: { stunned, skillSource: { categoryId: "special", moveId: id, rowId: "damage" } } }
}

function sample(...events: Event[]): Ready {
  const total = events.reduce((sum, event) => sum + event.finalDamage, 0)
  return { ...base, total, result: { ...base.result, damage: {
    events, finalDamage: events[0].finalDamage, totalFinalDamage: total,
  } } }
}

describe("总量与事件", () => {
  it("强化特殊技 ×2 提升 20%，终结技不变，合计提升 5%。选中和展示顺序无关", () => {
    const special = { ...hit("special", 100000), count: 2, componentResults: [hit("inner", 100000)] }
    const ultimate = hit("ultimate", 300000, "终结技")
    const a = sample(special, ultimate)
    const b = sample(ultimate, { ...special, finalDamage: 120000, label: "改名" })
    const result = compareScenarios(a, b, current)
    expect(result.total).toMatchObject({ a: 400000, b: 420000, delta: 20000, relativePct: 5 })
    expect(result.rows).toMatchObject([
      { a: { title: "强化特殊技 ×2", index: 0 }, b: { index: 1 }, delta: 20000, relativePct: 20 },
      { a: { title: "终结技" }, delta: 0, relativePct: 0 },
    ])
  })

  it("同名按失衡状态区分，增减相抵时保留未取整差值", () => {
    const a = sample(hit("p", 12.25), hit("n", 30.5, "强化特殊技", false))
    const b = sample(hit("p", 12.5), hit("n", 30.25, "强化特殊技", false))
    const result = compareScenarios(a, b, current)
    expect(result.total?.delta).toBe(0)
    expect(result.rows).toMatchObject([
      { a: { title: "强化特殊技 · 失衡" }, delta: 0.25 },
      { a: { title: "强化特殊技 · 非失衡" }, delta: -0.25 },
    ])
  })

  it("零基准和缺值分开处理", () => {
    const a = sample(hit("x", 0)), b = sample(hit("x", 4))
    const result = compareScenarios(a, b, current)
    expect(result.total).toMatchObject({ delta: 4, relativePct: null })
    expect(result.rows[0]).toMatchObject({ delta: 4, relativePct: null })
    for (const value of [NaN, Infinity, undefined]) {
      const invalid = sample(hit("x", value as number))
      expect(compareScenarios(a, { ...invalid, total: 4 }, current)).toMatchObject({
        reasons: ["calculationFailed"], total: null, rows: [],
      })
    }
  })

  it("单侧事件各自保留，重复标识两侧全部拒配，不按同名或位置猜测", () => {
    const a = sample(hit("p", 5), hit("x", 6), hit("x", 7))
    const b = sample(hit("x", 8), hit("q", 9), hit("", 10))
    const { rows } = compareScenarios(a, b, current)
    expect(rows.map(row => row.reason ?? row.status)).toEqual([
      "onlyA", "duplicateId", "duplicateId", "duplicateId", "onlyB", "missingId",
    ])
    expect(rows.every(row => row.delta === null && row.relativePct === null)).toBe(true)
    expect(rows.flatMap(row => row.a ? [row.a.value] : [])).toEqual([5, 6, 7])
    expect(rows.flatMap(row => row.b ? [row.b.value] : [])).toEqual([8, 9, 10])
  })

  it("同标识换招、换伤害类型或来源不明时保留两行", () => {
    const x = hit("x", 10)
    for (const y of [{ ...hit("y", 10), id: "x" }, { ...x, kind: "sheer" }, { ...x, input: {} }]) {
      const { rows } = compareScenarios(sample(x), sample(y), current)
      expect(rows).toMatchObject([
        { status: "unmatched", b: null, delta: null }, { status: "unmatched", a: null, delta: null },
      ])
    }
  })

  it("异放要同时核对触发者、原异常来源、结算类型和异常种类", () => {
    const input = { anomalyEffect: "burn", triggerActorRef: { agentId: "vivian", profileId: "core_passive" },
      anomalySource: { actorRef: { agentId: "burnice_white" } } }
    const x = { ...hit("r", 1), kind: "anomaly", settlementType: "release", input }
    for (const y of [
      { ...x, input: { ...input, triggerActorRef: { ...input.triggerActorRef, agentId: "fioni" } } },
      { ...x, input: { ...input, anomalySource: { actorRef: { agentId: "other" } } } },
      { ...x, input: { ...input, anomalyEffect: "shock" } },
      { ...x, settlementType: "attribute" },
    ]) {
      expect(compareScenarios(sample(x), sample(y), current).rows[0].reason).toBe("differentSource")
    }
    const incomplete = sample({ ...x, input: { ...input, triggerActorRef: { agentId: "vivian" } } })
    expect(compareScenarios(incomplete, incomplete, current).rows).toMatchObject([
      { reason: "unknownSource", delta: null }, { reason: "unknownSource", delta: null },
    ])
  })
})

describe("工作台快照", () => {
  it("主控换下同款音擎，区分仅恢复队友效果、同步改精修和移除队友音擎", async () => {
    const id = "wEngine:zzz_wiki_1826.team"
    const draft = copyScenarioDraft(base)
    draft.build.wEngineId = "zzz_wiki_1826"
    draft.build.addedBuffs = [{ id, sourceKind: "wEngineTeam", wEngineModificationLevel: 3 }]
    const a = await ready(draft)
    draft.build.wEngineId = "cloudcleave_radiance"
    const unchanged = await ready(draft)
    expect(compareScenarios(a, unchanged, current).reasons).toEqual(["equipment"])
    draft.build.addedBuffs[0].wEngineModificationLevel = 5
    const upgraded = await ready(draft)
    draft.build.addedBuffs = []
    const removed = await ready(draft)
    expect(upgraded.total).toBeGreaterThan(unchanged.total)
    expect(removed.total).toBeLessThan(unchanged.total)
    for (const b of [upgraded, removed]) {
      for (const [left, right] of [[a, b], [b, a]]) {
        const cmp = compareScenarios(left, right, current)
        expect(cmp).toMatchObject({ scope: "combined", reasons: ["team", "equipment"] })
        const change = cmp.changes.find(item => item.field === "engines" && item.key === id)
        expect(change?.[left === a ? "a" : "b"]).toMatchObject({ modificationLevel: 3 })
        expect(change?.[left === a ? "b" : "a"]).toEqual(b === removed ? undefined : expect.objectContaining({ modificationLevel: 5 }))
      }
    }
  })

  it("复制两种来源、跨来源及手填增加两条暴伤，面板按百分点输出", async () => {
    const build = setup()
    const panel = useCustomPanelStore()
    await panel.loadForContext("default", example.agentId, catalog, build.buildInput(catalog, meta, []))
    panel.panel = customPanelValuesFromOutOfCombatPanel(base.result.outOfCombat.panel)
    const draft = capturePanelScenario(build, panel)
    panel.cancelPendingWork()
    const a = await ready(draft)
    for (const side of [a, base]) {
      const cmp = compareScenarios(side, await ready(copyScenarioDraft(side)), current)
      expect(cmp).toMatchObject({ changes: [], panelChanges: [], total: { delta: 0 } })
      expect(cmp.rows.every(row => row.delta === 0)).toBe(true)
    }
    expect(compareScenarios(base, a, current).changes).toContainEqual(expect.objectContaining({
      field: "source", a: "driveDisc", b: "customPanel",
    }))
    if (draft.source.kind !== "customPanel") throw new Error()
    draft.source.record.panel.critDmg += 9.6
    const b = await ready(draft)
    const result = compareScenarios(a, b, current)
    expect(result.changes).toMatchObject([{ field: "panel", key: "critDmg" }])
    expect(result.panelChanges).toMatchObject([{ stat: "critDmg", percentagePoints: true, delta: expect.closeTo(9.6) }])
    expect(result.total?.delta).toBeGreaterThan(0)
    expect(result.total?.delta).toBe(b.result.damage.totalFinalDamage - a.result.damage.totalFinalDamage)
  })

  it("换盘列出号位，同时更换队友列出有效成员和组合变化", async () => {
    const draft = copyScenarioDraft(base)
    if (draft.source.kind !== "driveDisc") throw new Error()
    draft.source.slots[2] = null
    draft.build.buffPickerState = { teammateSlots: [{ teammateId: "robin", cinemaLevel: 6 }, null] }
    const result = compareScenarios(base, await ready(draft), current)
    expect(result.scope).toBe("combined")
    expect(result.changes).toContainEqual(expect.objectContaining({ field: "slots", key: "3", b: null }))
    expect(result.changes).toContainEqual(expect.objectContaining({ field: "members", b: [{ teammateId: "robin", cinemaLevel: 6 }] }))
  })

  it("队友失衡易伤从 150% 提至 180% 时，同一招仅失衡行上涨 20%", async () => {
    const build = setup("zhu_yuan")
    build.selectedBuffIds = []
    build.buffPickerState = { teammateSlots: [null, null] }
    build.targetConfig.stunMultiplierPercent = 150
    const skillRef = { agentSkillId: "zhu_yuan", categoryId: "basic",
      moveId: "basic_please_do_not_resist_enhanced", rowId: "hit_3" }
    build.damageConfig = { mode: "custom", events: [
      { id: "normal", kind: "direct", skillRef, stunned: false, count: 1 },
      { id: "stun", kind: "direct", skillRef, stunned: true, count: 1 },
    ] }
    const a = await ready(captureDiscScenario(build, "default", []))
    const draft = copyScenarioDraft(a)
    draft.build.buffPickerState!.teammateSlots[0] = { teammateId: "roxy", cinemaLevel: 2 }
    draft.build.selectedBuffIds = ["roxy.cinema_2_stun"]
    const b = await ready(draft)
    const result = compareScenarios(a, b, { ...current, agentId: "zhu_yuan" })
    expect(result.scope).toBe("team")
    expect(result.rows[0]).toMatchObject({ delta: 0, relativePct: 0 })
    expect(result.rows[1].relativePct).toBeCloseTo(20, 6)
    expect(result.total?.relativePct).toBeGreaterThan(0)
    expect(result.total?.relativePct).toBeLessThan(20)
  })

  it("朱鸢换成拂晓生花两件套只提高普攻，终结技保留零差值", async () => {
    const agentId = "zhu_yuan"
    const build = setup(agentId)
    const event = (categoryId: string, moveId: string, rowId: string) => ({
      id: categoryId, kind: "direct", count: 1, skillRef: { agentSkillId: agentId, categoryId, moveId, rowId },
    })
    build.damageConfig = { mode: "custom", events: [
      event("basic", "basic_please_do_not_resist_enhanced", "hit_3"),
      event("chain", "ultimate_eradication_mode_max", "damage"),
    ] }
    const [first, second] = example.driveDiscs
    const setId = "zzz_wiki_1552"
    const a = await ready(captureDiscScenario(build, "default", [{ ...first, setId }, second]))
    const b = await ready(captureDiscScenario(build, "default", [{ ...first, setId }, { ...second, setId }]))
    const result = compareScenarios(a, b, { ...current, agentId })
    expect(result.rows[0].relativePct).toBeGreaterThan(0)
    expect(result.rows[1]).toMatchObject({ delta: 0, relativePct: 0 })
    expect(result.total?.delta).toBeCloseTo(result.rows[0].delta!, 6)
  })

  it("真实轴变动隐藏提升率，切号或过期时不返回任何旧结果", async () => {
    const draft = copyScenarioDraft(base)
    draft.build.damageConfig.mode = "custom"
    const original = await ready(draft)
    draft.build.damageConfig.events[0].count++
    const cmp = compareScenarios(original, await ready(draft), current)
    expect(cmp.reasons).toContain("rotation")
    expect(cmp.total?.relativePct).toBeNull()
    expect(cmp.rows.every(row => row.relativePct === null)).toBe(true)
    for (const key of Object.keys(current)) {
      expect(compareScenarios(base, base, { ...current, [key]: "other" })).toMatchObject({
        total: null, changes: [], panelChanges: [], rows: [], allowDelta: false,
      })
    }
  })

  it("烬灭和六影追加烬灭各自独立结算", async () => {
    const a = await ready(captureDiscScenario(setup("sunbringer"), "default", []))
    const result = compareScenarios(a, a, { ...current, agentId: "sunbringer" })
    expect(result.rows.some(row => row.a?.id.endsWith("::ember"))).toBe(true)
    expect(result.rows.some(row => row.a?.id.endsWith("::echo"))).toBe(true)
    expect(result.rows.every(row => row.status === "matched")).toBe(true)
    expect(result.rows.reduce((sum, row) => sum + row.a!.value, 0)).toBe(a.total)
  })

  it("耀变保留单位、隐藏事件。缺参和指标不一致时不产生差值", async () => {
    const draft = captureDiscScenario(setup("remielle_dan"), "default", [])
    const dan = { ...current, agentId: "remielle_dan" }
    const a = await ready(draft)
    expect(compareScenarios(a, a, dan)).toMatchObject({
      total: { metric: "luminescenceTeamScore", suffix: "× k", delta: 0 }, rows: [],
    })
    draft.build.damageConfig.events[0].teammateAttack += 200
    expect(compareScenarios(a, await ready(draft), dan)).toMatchObject({
      reasons: ["scoreParameters"], total: { relativePct: null }, rows: [],
    })
    draft.build.damageConfig.events[0].teammateAttack = null
    expect(compareScenarios(a, await evaluateScenario(draft, context), dan)).toMatchObject({
      reasons: ["missingParameters"], total: null, rows: [],
    })
    draft.build.damageConfig = { mode: "single", events: [{ kind: "direct", id: "x", skillMultiplier: 100 }] }
    expect(compareScenarios(a, await ready(draft), dan)).toMatchObject({ reasons: ["metric"], total: null, rows: [] })
  })

  it("手填主属性同目标不同原属性时报告原→目标变更，同值空替换不产生变更", async () => {
    const build = setup()
    const panel = useCustomPanelStore()
    await panel.loadForContext("default", example.agentId, catalog, build.buildInput(catalog, meta, []))
    panel.panel = customPanelValuesFromOutOfCombatPanel(base.result.outOfCombat.panel)
    panel.panel.critRate = 60
    panel.panel.atk = 2800
    panel.mainStats = { "4": "critRate", "5": "physicalDmg", "6": "atkPct" }
    const draftA = capturePanelScenario(build, panel)
    panel.cancelPendingWork()
    const baseline = await ready(draftA)
    const noop = copyScenarioDraft(baseline)
    noop.mainStatChanges = { "4": "critRate" }
    expect(compareScenarios(baseline, await ready(noop), current)).toMatchObject({
      changes: [], panelChanges: [], total: { delta: 0 },
    })

    const fromCrit = copyScenarioDraft(baseline)
    fromCrit.mainStatChanges = { "4": "critDmg" }
    const fromAtk = copyScenarioDraft(baseline)
    if (fromAtk.source.kind !== "customPanel") throw new Error()
    fromAtk.source.record.mainStats["4"] = "atkPct"
    fromAtk.mainStatChanges = { "4": "critDmg" }
    const cmp = compareScenarios(await ready(fromCrit), await ready(fromAtk), current)
    expect(cmp.changes).toContainEqual({
      group: "equipment", field: "mainStatChanges", key: "4",
      a: { from: "critRate", to: "critDmg" }, b: { from: "atkPct", to: "critDmg" },
    })
    expect(cmp.panelChanges.map(item => item.stat)).toEqual(expect.arrayContaining(["atk", "critRate"]))
  })
})
