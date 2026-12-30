import path from "node:path"
import { fileURLToPath } from "node:url"
import { effectScope, markRaw } from "vue"
import { flushPromises } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { loadCalculatorContext } from "../../../../backend/calculator.js"
import { buildMeta, calculateInCombatPanel } from "@core/calculator-core.js"
import { defaultCustomPanelValues } from "@core/customPanel-core.js"
import { useCatalogStore } from "@/stores/catalog"
import { useBuildStore } from "@/stores/build"
import { useOptimizerStore } from "@/stores/optimizer"
import * as scenarios from "@/stores/scenario"
import { useScenarioSession } from "./useScenarioSession"

const catalog = markRaw(await loadCalculatorContext(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..")))
const meta = markRaw(buildMeta(catalog))
const example = catalog.examples.yeShunguang.input
let scope = effectScope()
beforeEach(() => {
  setActivePinia(createPinia())
  scope = effectScope()
  const store = useCatalogStore()
  store.catalog = catalog
  store.meta = meta
})
afterEach(() => {
  scope.stop()
  vi.restoreAllMocks()
  localStorage.removeItem("zzz-calculator.webapp.optimizer.v1")
})

function fixture() {
  const build = useBuildStore()
  build.applyAgentConfig(example.agentId, meta, { wEngineId: example.wEngineId })
  const initial = scenarios.captureDiscScenario(build, "default", example.driveDiscs)
  return { build, initial, session: scope.run(() => useScenarioSession(initial, example.driveDiscs))! }
}

describe("方案 B 草稿", () => {
  it.each([["critDmg", "critDmg"], ["atkPct", "critRate"]])("实盘增加 %s 和 %s 等价于手工完整结算", async (x, y) => {
    const { initial, build, session } = fixture()
    const before = JSON.stringify([build.$state, initial])
    const writes = vi.spyOn(Storage.prototype, "setItem")
    const calculate = vi.spyOn(build, "calculate")
    session.setRoll(x, 1)
    session.setRoll(y, x === y ? 2 : 1)
    await flushPromises()
    const b = session.candidate.value
    if (b?.status !== "ready") throw Error("B 未就绪")
    const discs = structuredClone(example.driveDiscs)
    for (const stat of [x, y]) discs[0].subStats.push({ stat, value: catalog.statRules.driveDisc.sRankSubStatBaseStep[stat] })
    const expected = calculateInCombatPanel(catalog, build.buildInput(catalog, meta, discs))
    expect(b.result.damage.events.map(e => e.finalDamage)).toEqual(expected.damage.events.map((e: any) => e.finalDamage))
    expect(b.total).toBe(expected.damage.totalFinalDamage)
    expect(b.input.driveDiscs).toEqual(example.driveDiscs)
    expect(session.comparison.value?.changes.map(change => change.field)).toEqual(Array(new Set([x, y]).size).fill("rollChanges"))
    expect(JSON.stringify([build.$state, initial])).toBe(before)
    expect(calculate).not.toHaveBeenCalled()
    expect(writes).not.toHaveBeenCalled()
  })

  it("连续加五条、净零转换、三槽替换按实值结算并可归零", async () => {
    const { session, build } = fixture()
    session.setRoll("critDmg", 5)
    await flushPromises()
    expect(session.adjustments.value).toMatchObject({ added: 5, removed: 0, net: 5 })
    expect(session.candidate.value?.status).toBe("ready")
    session.setRoll("critDmg", 0)
    session.setRoll("atkPct", -3)
    session.setRoll("critRate", 3)
    const source = session.draft.value.source
    if (source.kind !== "driveDisc") throw Error()
    source.slots[3]!.mainStat.value = 30
    session.setMainStat(4, "critRate")
    session.setMainStat(5, "physicalDmg")
    session.setMainStat(6, "impact")
    expect(session.adjustments.value).toMatchObject({ added: 3, removed: 3, net: 0 })
    expect(session.adjustments.value.warnings).toHaveLength(2)
    await flushPromises()
    const discs = structuredClone(example.driveDiscs)
    discs[3].mainStat = { stat: "critRate", value: 24 }
    discs[4].mainStat = { stat: "physicalDmg", value: 30 }
    discs[5].mainStat = { stat: "impact", value: 18 }
    discs[1].subStats[3].value = 0
    discs[1].subStats[0].value = 9.6
    const expected = calculateInCombatPanel(catalog, build.buildInput(catalog, meta, discs))
    expect(session.candidate.value).toMatchObject({ total: expected.damage.totalFinalDamage })
    session.setMainStat(4, "critDmg")
    session.selectDisc(5, null)
    expect(session.draft.value.mainStatChanges).toEqual({ 6: "impact" })
    session.resetAdjustments()
    expect(session.adjustments.value.statDelta).toEqual([])
  })

  it("低等级盘转手填不按满级误扣或复制误导标记，返回后保留实际替换", async () => {
    const { session } = fixture()
    const source = session.draft.value.source
    if (source.kind !== "driveDisc") throw Error()
    source.slots[3]!.mainStat.value = 30
    session.setMainStat(4, "critRate")
    session.setMainStat(5, "penRatio")
    session.switchSource("customPanel")
    expect(session.draft.value.source).toMatchObject({ record: { mainStats: { 4: "", 5: "atkPct" } } })
    expect(session.draft.value.mainStatChanges).toEqual({ 5: "penRatio" })
    session.switchSource("driveDisc")
    expect(session.draft.value.mainStatChanges).toEqual({ 4: "critRate", 5: "penRatio" })
    await flushPromises()
    expect(session.candidate.value?.status).toBe("ready")
  })

  it("仅非满级盘有替换或未装备槽位转手填时，清空误导标记且不残留空替换对象", async () => {
    const { session } = fixture()
    const source = session.draft.value.source
    if (source.kind !== "driveDisc") throw Error()
    source.slots[3]!.mainStat.value = 30
    session.selectDisc(6, null)
    session.setMainStat(4, "critRate")
    session.switchSource("customPanel")
    expect(session.draft.value.source).toMatchObject({ record: { mainStats: { 4: "", 5: "atkPct", 6: "" } } })
    expect(session.draft.value.mainStatChanges).toBeUndefined()
    expect(scenarios.hasScenarioAdjustments(session.draft.value)).toBe(false)
    await flushPromises()
    expect(session.candidate.value?.status).toBe("ready")
  })

  it("手填切实盘首次清空目标侧主属性替换，来回切换保留各自编辑", async () => {
    const { build, initial } = fixture()
    const panel = defaultCustomPanelValues(catalog, build.buildInput(catalog, meta, []))
    panel.atk = 2800
    panel.critRate = 60
    initial.source = {
      kind: "customPanel",
      record: {
        panel,
        mainStats: { "4": "atkPct", "5": "physicalDmg", "6": "atkPct" },
        fourPieceSetId: "",
        twoPieceSetId: "",
        fourPieceRuntimeInputs: {},
        lastAnomalySourceSnapshot: null,
      },
    }
    const session = scope.run(() => useScenarioSession(initial, example.driveDiscs))!
    session.setMainStat("4", "critDmg")
    await flushPromises()
    expect(session.draft.value.mainStatChanges).toEqual({ "4": "critDmg" })

    // 首次从手填切到实盘：不能盲搬手填的主属性替换
    session.switchSource("driveDisc")
    expect(session.draft.value.source.kind).toBe("driveDisc")
    expect(session.draft.value.mainStatChanges).toBeUndefined()
    await flushPromises()
    expect(session.candidate.value?.status).toBe("ready")

    // 在实盘侧单独编辑，再切回手填与实盘，各自编辑均保留
    session.setMainStat("5", "penRatio")
    expect(session.draft.value.mainStatChanges).toEqual({ "5": "penRatio" })
    session.switchSource("customPanel")
    expect(session.draft.value.mainStatChanges).toEqual({ "4": "critDmg" })
    session.switchSource("driveDisc")
    expect(session.draft.value.mainStatChanges).toEqual({ "5": "penRatio" })
  })

  it("忽略非法 slot、非法来源与非对象盘写入", async () => {
    const { session } = fixture()
    session.setMainStat(1, "critRate")
    session.setMainStat("7", "atkPct")
    session.setMainStat("bad", "critDmg")
    expect(session.draft.value.mainStatChanges).toBeUndefined()
    session.selectDisc(0, null)
    session.selectDisc(NaN, null)
    session.selectDisc(1.5, null)
    session.selectDisc(1, "bad" as any)
    session.switchSource("invalid")
    expect(session.draft.value.source.kind).toBe("driveDisc")
    if (session.draft.value.source.kind !== "driveDisc") throw Error()
    expect(session.draft.value.source.slots.every(Boolean)).toBe(true)

    session.switchSource("customPanel")
    session.markMainStat(1, "critRate")
    session.markMainStat("bad", "atkPct")
    if (session.draft.value.source.kind !== "customPanel") throw Error()
    expect(Object.keys(session.draft.value.source.record.mainStats)).toEqual(["4", "5", "6"])
  })

  it("手填原位标记不改值，拒绝原值不明及过量扣减", async () => {
    const { session } = fixture()
    session.switchSource("customPanel")
    session.markMainStat("4", "")
    session.setMainStat("4", "critDmg")
    await flushPromises()
    expect(session.candidate.value).toMatchObject({ reason: "invalidAdjustment" })
    session.markMainStat("4", "critRate")
    expect(session.adjustments.value.statDelta).toEqual([])
    session.setRoll("atkPct", -300)
    await flushPromises()
    expect(session.candidate.value).toMatchObject({ reason: "invalidAdjustment" })
  })

  it("切换来源不把试算词条带入面板原值，保留各自编辑，重置还原 A", async () => {
    const { session } = fixture()
    await flushPromises()
    const a = session.base.value
    if (a?.status !== "ready") throw Error()
    session.setRoll("critDmg", 1)
    session.switchSource("customPanel")
    const source = session.draft.value.source
    if (source.kind !== "customPanel") throw Error()
    expect(source.record.panel.critDmg).toBeCloseTo(a.result.outOfCombat.panel.critDmg * 100, 2)
    source.record.panel.critDmg = 120
    await flushPromises()
    expect(session.candidate.value).toMatchObject({ result: { outOfCombat: { panel: { critDmg: expect.closeTo(1.248, 6) } } } })
    session.switchSource("driveDisc")
    session.selectDisc(2, null)
    await flushPromises()
    const swapped = session.candidate.value
    if (swapped?.status !== "ready") throw Error()
    expect(swapped.input.driveDiscs).toHaveLength(5)
    expect(swapped.input.driveDiscs.some((disc: any) => Number(disc.partition) === 2)).toBe(false)
    session.switchSource("customPanel")
    expect(session.draft.value.source).toMatchObject({ record: { panel: { critDmg: 120 } } })
    session.reset()
    await flushPromises()
    expect(session.base.value).toBe(a)
    expect(session.draft.value).toEqual(a.draft)
    expect(session.comparison.value?.total?.delta).toBe(0)
  })

  it.each([
    [99, "critRate", 100 / 199],
    [50, "critDmg", 3.2],
  ] as const)("手填暴击率 %s%% 时增加两条 %s，按实际暴击上限计算", async (rate, stat, expected) => {
    const build = useBuildStore()
    build.applyAgentConfig("zhu_yuan", meta, { cinemaLevel: 0 })
    build.selectedBuffIds = []
    build.manuallyUncheckedDefaultBuffIds = build.buildInput(catalog, meta, []).combatBuffs.activeBuffIds
    build.damageConfig = { mode: "custom", events: [{ kind: "direct", id: "hit", count: 1, critMode: "expected", skillMultiplier: 100 }] }
    const draft = scenarios.captureDiscScenario(build, "default", [])
    const panel = defaultCustomPanelValues(catalog, build.buildInput(catalog, meta, []))
    draft.source = { kind: "customPanel", record: { panel: { ...panel, critRate: rate, critDmg: 100 },
      fourPieceSetId: "", twoPieceSetId: "", mainStats: {}, fourPieceRuntimeInputs: {}, lastAnomalySourceSnapshot: null } }
    const session = scope.run(() => useScenarioSession(draft, []))!
    session.setRoll(stat, 2)
    await flushPromises()
    expect(session.comparison.value?.total?.relativePct).toBeCloseTo(expected, 7)
    expect(session.comparison.value?.rows[0].relativePct).toBeCloseTo(expected, 7)
  })

  it("拒绝无效及超过实盘贡献的扣减", async () => {
    const { initial: draft } = fixture()
    for (const rollChanges of [{ critRate: -100 }, { invalid: 1 }, { critRate: NaN }, { atkPct: -1.5 }, { atkPct: -12 }]) {
      expect(await scenarios.evaluateScenario({ ...draft, rollChanges }, useCatalogStore())).toMatchObject({ status: "blocked" })
    }
  })

  it.each(["", "zhu_yuan"])("从手填切回实盘，忽略未初始化或其他角色的设置 %s", async activeId => {
    const { initial } = fixture()
    const id = "driveDisc4pc:" + example.driveDiscs[0].setId + ".self"
    const expected = { effects: { effect_n3x8p5rw: { coverage: 0.45 } } }
    const optimizer = useOptimizerStore()
    optimizer.activeAgentId = activeId
    optimizer.fourPieceBuffMode = "manual"
    optimizer.fourPieceBuffRuntimeInputs = activeId ? { [id]: { effects: { effect_n3x8p5rw: { coverage: 0 } } } } : {}
    localStorage.setItem("zzz-calculator.webapp.optimizer.v1", JSON.stringify({
      version: 4, currentAgentId: "zhu_yuan", byAgent: { [example.agentId]: {
        fourPieceBuffMode: "manual", fourPieceBuffRuntimeInputs: { [id]: expected },
        fourPieceBuffDefaultsVersion: 1, preferredFourPieceBuffDefaultsVersion: 1,
      } },
    }))
    const writes = vi.spyOn(Storage.prototype, "setItem")
    const before = JSON.stringify(optimizer.$state)
    const panel = defaultCustomPanelValues(catalog, example)
    initial.source = { kind: "customPanel", record: { panel, mainStats: {}, fourPieceSetId: "", twoPieceSetId: "",
      fourPieceRuntimeInputs: {}, lastAnomalySourceSnapshot: null } }
    const session = scope.run(() => useScenarioSession(initial, example.driveDiscs))!
    session.switchSource("driveDisc")
    await flushPromises()
    expect(session.candidate.value).toMatchObject({ input: { combatBuffs: { runtimeInputs: { [id]: expected } } } })
    expect(JSON.stringify(optimizer.$state)).toBe(before)
    expect(writes).not.toHaveBeenCalled()
  })

  it("换盘仍凑齐相同四件套时优先保留 A 的覆盖率", async () => {
    const { build } = fixture()
    const id = "driveDisc4pc:" + example.driveDiscs[0].setId + ".self"
    const runtime = { [id]: { effects: { effect_n3x8p5rw: { coverage: 0.25 } } } }
    const a = scenarios.captureDiscScenario(build, "default", example.driveDiscs, runtime)
    const session = scope.run(() => useScenarioSession(a, example.driveDiscs))!
    const disc = example.driveDiscs[0]
    session.selectDisc(Number(disc.partition), { ...disc, id: "replacement" })
    await flushPromises()
    expect(session.draft.value.source).toMatchObject({ runtimeInputs: runtime })
    expect(session.comparison.value?.total?.delta).toBe(0)
  })

  it("A 与 B 分别选择独立方案（如优化排名）时互不污染，且始终保留原工作台恢复基准", async () => {
    const { session, initial } = fixture()
    const rankA = structuredClone(initial)
    if (rankA.source.kind !== "driveDisc") throw Error()
    rankA.source.slots[0] = null
    const rankB = structuredClone(initial)
    if (rankB.source.kind !== "driveDisc") throw Error()
    rankB.source.slots[1] = null
    session.selectSide("b", rankB)
    session.setRoll("critDmg", 2)
    session.selectSide("a", rankA)
    await flushPromises()
    expect(session.original.value?.draft).toEqual(initial)
    expect(session.base.value?.draft).toEqual(rankA)
    expect(session.draft.value.rollChanges).toEqual({ critDmg: 2 })
    expect(session.comparison.value?.allowRelative).toBe(true)
    session.reset()
    await flushPromises()
    expect(session.draft.value).toEqual(rankB)
    expect(session.base.value?.draft).toEqual(rankA)
    expect(session.original.value?.draft).toEqual(initial)
    expect(() => session.selectSide("b", { ...rankB, ownerId: "other" })).toThrow("不匹配")
  })

  it("迟到的求值不能覆盖重置或在销毁后发布", async () => {
    const { session } = fixture()
    await flushPromises()
    let resolve!: (s: scenarios.ScenarioSnapshot) => void
    const pending = new Promise<scenarios.ScenarioSnapshot>(done => { resolve = done })
    const evaluate = vi.spyOn(scenarios, "evaluateScenario")
    evaluate.mockReturnValueOnce(pending)
    session.setRoll("atkFlat", 1)
    await flushPromises()
    expect(session.candidate.value).toBeUndefined()
    session.reset()
    await flushPromises()
    const fresh = session.candidate.value
    resolve(session.base.value!)
    await flushPromises()
    expect(session.candidate.value).toBe(fresh)
    session.setRoll("critRate", 1)
    await Promise.resolve()
    scope.stop()
    await flushPromises()
    expect(session.candidate.value).toBeUndefined()
  })
})
