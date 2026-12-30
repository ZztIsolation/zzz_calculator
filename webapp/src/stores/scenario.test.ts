import path from "node:path"
import { fileURLToPath } from "node:url"
import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { loadCalculatorContext } from "../../../backend/calculator.js"
import { buildMeta, calculateInCombatPanel } from "@core/calculator-core.js"
import { createAnomalySourceSnapshot } from "@core/anomalyRelease.js"
import { scenarioCompatibility } from "@/utils/scenarioCompatibility"
import { customPanelValuesFromOutOfCombatPanel } from "@core/customPanel-core.js"
import { useBuildStore } from "./build"
import { useCustomPanelStore } from "./custom-panel"
import { captureDiscScenario, capturePanelScenario, copyScenarioDraft, evaluateScenario, hasScenarioAdjustments, scenarioAdjustments, type ScenarioDraft } from "./scenario"

const catalog = await loadCalculatorContext(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../.."))
const meta = buildMeta(catalog)
const example = catalog.examples.yeShunguang.input
const setId = example.driveDiscs[0].setId
const fourPieceId = `driveDisc4pc:${setId}.self`
const robin = "robin.special.guardian_aria"
const boss = meta.bossCombatBuffs[0]
const context = { catalog, meta, optimizerFingerprint: "catalog:fixture" }
const current = { ownerId: "default", agentId: example.agentId, catalogFingerprint: context.optimizerFingerprint }

async function evaluate(draft: ScenarioDraft) {
  const snapshot = await evaluateScenario(draft, context)
  if (snapshot.status !== "ready") throw new Error(snapshot.reason)
  return snapshot
}

function fixture() {
  const build = useBuildStore()
  build.applyAgentConfig(example.agentId, meta, { wEngineId: example.wEngineId })
  build.selectedBuffIds = [robin, boss.id]
  build.buffPickerState = { teammateSlots: [null, { teammateId: "robin", cinemaLevel: 6 }] }
  const driveDiscs = JSON.parse(JSON.stringify(example.driveDiscs))
  const runtimeInputs = { [fourPieceId]: { effects: { effect_n3x8p5rw: { coverage: 0.5 } } } }
  const input = build.buildInput(catalog, meta, driveDiscs, { runtimeInputs })
  const result = calculateInCombatPanel(catalog, input)
  return { build, driveDiscs, runtimeInputs, input, result }
}

async function panelFixture() {
  const f = fixture()
  const panel = useCustomPanelStore()
  const shared = f.build.buildInput(catalog, meta, [])
  await panel.loadForContext(f.build.loadedOwnerId, f.build.agentId, catalog, shared)
  panel.panel = customPanelValuesFromOutOfCombatPanel(f.result.outOfCombat.panel)
  panel.panel.critDmg += 9.6
  panel.fourPieceSetId = setId
  panel.twoPieceSetId = f.driveDiscs[2].setId
  panel.fourPieceRuntimeInputs = f.runtimeInputs
  panel.mainStats = { "4": "critDmg", "5": "physicalDmg", "6": "atkPct" }
  await panel.recalculate(catalog, shared, { persist: false })
  expect(panel.error).toBe("")
  return { ...f, panel }
}

beforeEach(() => {
  setActivePinia(createPinia())
  localStorage.clear()
  sessionStorage.clear()
})
afterEach(() => {
  useCustomPanelStore().cancelPendingWork()
  vi.restoreAllMocks()
})

describe("工作台单方案基准", () => {
  it("实盘按有效 Boss 目标、队友影画和四件套覆盖率结算展开后的事件", async () => {
    const { build, input, result, driveDiscs, runtimeInputs } = fixture()
    expect(build.damageConfig.events[0].kind).toBe("skillGroup")
    expect(input.damage.events.every((e: any) => e.kind !== "skillGroup")).toBe(true)
    expect(input.damage.target.defense).toBe(boss.target.defense)
    expect(input.combatBuffs.teammateCinemaLevels).toEqual({ robin: 6 })
    expect(input.combatBuffs.runtimeInputs[fourPieceId].effects.effect_n3x8p5rw.coverage).toBe(0.5)
    expect(result.damage.totalFinalDamage).toBeGreaterThan(result.damage.finalDamage)
    const a = await evaluate(captureDiscScenario(build, "default", driveDiscs, runtimeInputs))
    const b = await evaluate(copyScenarioDraft(a))
    expect(a.input).toEqual(input)
    expect(a.result).toEqual(result)
    expect(b.result).toEqual(result)
    expect(b.total).toBe(result.damage.totalFinalDamage)
    expect(b.inputFingerprint).toBe(a.inputFingerprint)
    expect(scenarioCompatibility(a, b, current)).toMatchObject({ scope: "fixed", reasons: [] })
  })

  it("自定义面板采用最终数值，主词条标记不再加算", async () => {
    const { build, panel, result, driveDiscs, runtimeInputs } = await panelFixture()
    expect(panel.result.outOfCombat.panel.atk).toBe(panel.panel.atk)
    expect(panel.result.outOfCombat.panel.critDmg).toBeCloseTo(panel.panel.critDmg / 100, 6)
    expect(panel.result.damage.totalFinalDamage).toBeGreaterThan(result.damage.totalFinalDamage)
    const base = await evaluate(captureDiscScenario(build, "default", driveDiscs, runtimeInputs))
    const a = await evaluate(capturePanelScenario(build, panel))
    const b = await evaluate(copyScenarioDraft(a))
    expect(a.input.driveDiscs).toEqual([])
    expect(a.input.combatBuffs.activeBuffIds.filter(id => id === fourPieceId)).toEqual([fourPieceId])
    expect(a.result).toEqual(panel.result)
    expect(b.result).toEqual(panel.result)
    expect(scenarioCompatibility(base, b, current)).toMatchObject({ scope: "fixed", reasons: ["equipment"] })
  })
})

describe("方案隔离", () => {
  it("试算不读写存储、不回写异常快照、不调度分析，B 编辑与界面变化都不改 A", async () => {
    const { build, panel, driveDiscs, runtimeInputs } = await panelFixture()
    const before = JSON.stringify([build.$state, panel.$state])
    const calls = [
      vi.spyOn(Storage.prototype, "getItem"), vi.spyOn(Storage.prototype, "setItem"),
      vi.spyOn(Storage.prototype, "removeItem"), vi.spyOn(build, "persist"), vi.spyOn(build, "calculate"),
      vi.spyOn(panel, "recalculate"), vi.spyOn(panel, "scheduleAnalysis"), vi.spyOn(panel, "schedulePersist"),
    ]
    const a = await evaluate(captureDiscScenario(build, "default", driveDiscs, runtimeInputs))
    const custom = capturePanelScenario(build, panel)
    const pending = evaluate(custom)
    if (custom.source.kind !== "customPanel") throw new Error()
    custom.source.record.panel.atk += 100
    const panelA = await pending
    expect(panelA.result.outOfCombat.panel.atk).toBe(panel.panel.atk)
    const b = copyScenarioDraft(a)
    if (b.source.kind !== "driveDisc") throw new Error()
    b.build.buffPickerState!.teammateSlots[1]!.cinemaLevel = 0
    b.build.damageConfig.events[0].count += 1
    b.source.runtimeInputs[fourPieceId].effects.effect_n3x8p5rw.coverage = 0
    b.source.slots[0]!.mainStat.value += 100
    const changed = await evaluate(b)
    expect(changed.result.outOfCombat.panel.hp).toBe(a.result.outOfCombat.panel.hp + 100)
    expect(changed.input.combatBuffs.teammateCinemaLevels).toEqual({ robin: 0 })
    expect(changed.input.combatBuffs.runtimeInputs[fourPieceId].effects.effect_n3x8p5rw.coverage).toBe(0)
    b.source.slots[1]!.mainStat.value -= 100
    expect((await evaluate(b)).total).toBeLessThan(changed.total)
    expect((await evaluate(custom)).total).not.toBe(panelA.total)
    expect(JSON.stringify([build.$state, panel.$state])).toBe(before)
    for (const call of calls) expect(call).not.toHaveBeenCalled()
    expect(Object.isFrozen(a.draft.build.damageConfig.events[0])).toBe(true)
    expect(Object.isFrozen(a.result.damage.events[0])).toBe(true)
    expect(Object.isFrozen(catalog.agentsMap.get(example.agentId))).toBe(false)
    driveDiscs[0].mainStat.value = 0
    build.selectedBuffIds = []
    expect((await evaluate(copyScenarioDraft(a))).result).toEqual(a.result)
    expect((await evaluate(copyScenarioDraft(panelA))).result).toEqual(panelA.result)
  })

  it("保留空位、选盘模式和套装来源，拒绝其他账号、角色或重复号位", async () => {
    const { build, driveDiscs, panel } = await panelFixture()
    build.discMode = "loadout"
    build.selectedLoadoutId = "preset"
    const a = await evaluate(captureDiscScenario(build, "default", [driveDiscs[4]]))
    expect(a.draft.source).toMatchObject({ slots: [null, null, null, null, driveDiscs[4], null] })
    expect(a.draft.build).toMatchObject({ discMode: "loadout", selectedLoadoutId: "preset" })
    expect(a.input.driveDiscs).toEqual([driveDiscs[4]])
    expect(() => captureDiscScenario(build, "other", [])).toThrow()
    expect(() => captureDiscScenario(build, "default", [driveDiscs[0], driveDiscs[0]])).toThrow()
    panel.agentId = "other"
    expect(() => capturePanelScenario(build, panel)).toThrow()
  })

  it("复制后换盘也检查号位与盘号，重复使用同一张盘不能产生可用结果", async () => {
    const { build, driveDiscs } = fixture()
    const a = await evaluate(captureDiscScenario(build, "default", driveDiscs))
    const b = copyScenarioDraft(a)
    if (b.source.kind !== "driveDisc") throw new Error()
    b.source.slots[1] = b.source.slots[0]
    expect(await evaluateScenario(b, context)).toMatchObject({ status: "blocked", reason: "invalidEquipment" })
    b.source.slots[1] = { ...driveDiscs[0], partition: 2 }
    expect(await evaluateScenario(b, context)).toMatchObject({ status: "blocked", reason: "invalidEquipment" })
    b.source.slots[1] = { ...driveDiscs[1], ownerId: "other" }
    expect(await evaluateScenario(b, context)).toMatchObject({ status: "blocked", reason: "invalidEquipment" })
  })

  it("共享层数在副本中同步，原来的两处输入各自保留", async () => {
    const build = useBuildStore()
    const additional = "agent:banyue.additionalAbility"
    const cinema = "agent:banyue.cinema.6"
    const fire = "banyue-additional-wisdom-king-fire-dmg"
    const extra = "banyue-c6-wisdom-king-fire-dmg-extra"
    build.applyAgentConfig("banyue", meta, { cinemaLevel: 6, coreSkillLevel: "F", wEngineId: "zzz_wiki_1721" })
    build.runtimeInputs = {
      [additional]: { effects: { [fire]: { stacks: 1 } } },
      [cinema]: { effects: { [extra]: { stacks: 3 } } },
    }
    const a = await evaluate(captureDiscScenario(build, "default", []))
    expect(a.input.combatBuffs.runtimeInputs[cinema].effects[extra].stacks).toBe(1)
    expect(a.draft.build.runtimeInputs[cinema].effects[extra].stacks).toBe(3)
    expect(build.runtimeInputs[cinema].effects[extra].stacks).toBe(3)
  })

  it("保留外部异常来源数值，后续更换来源不会改写旧伤害", async () => {
    const build = useBuildStore()
    const source = { atk: 2600, anomalyProficiency: 420, physicalDmg: 0.3 }
    const snapshot = createAnomalySourceSnapshot({ agentId: "jane_doe", outOfCombatPanel: source, inCombatPanel: source })
    const event = {
      id: "ext", kind: "anomaly", settlementType: "release", anomalyEffect: "assault", count: 1,
      stunned: true, triggerActorRef: { agentId: "vivian", profileId: "core_passive" },
      anomalySource: { actorRef: { agentId: "jane_doe" }, snapshot },
    }
    build.applyAgentConfig("vivian", meta, { damage: { mode: "custom", events: [event] } })
    const a = captureDiscScenario(build, "default", [])
    build.damageConfig.events[0].anomalySource.snapshot.panel.atk = 99
    const settled = await evaluate(a)
    expect(settled.result.damage.events[0].panelSnapshot.atk).toBe(2600)
    const b = copyScenarioDraft(settled)
    const frozen = b.build.damageConfig.events[0].anomalySource.snapshot
    frozen.capturedAt = "2030-01-01T00:00:00.000Z"
    const newer = await evaluate(b)
    const vivian = { ...current, agentId: "vivian" }
    expect(scenarioCompatibility(settled, newer, vivian).reasons).toEqual([])
    expect(newer.inputFingerprint).toBe(settled.inputFingerprint)
    frozen.panel.atk += 100
    const other = await evaluate(b)
    expect(scenarioCompatibility(settled, other, vivian).allowRelative).toBe(false)
    delete b.build.damageConfig.events[0].anomalySource.snapshot
    expect(await evaluateScenario(b, context)).toMatchObject({ reason: "incompatibleConditions" })
  })
})

describe("比较条件", () => {
  it("按队友、换盘、两者组合区分范围，忽略白盒选中行和未启用增益", async () => {
    const { build, driveDiscs, runtimeInputs } = fixture()
    const a = await evaluate(captureDiscScenario(build, "default", driveDiscs, runtimeInputs))
    const draft = copyScenarioDraft(a)
    draft.build.damageConfig.selectedEventId = draft.build.damageConfig.events[1].id
    draft.build.runtimeInputs.unused = { coverage: 0.2 }
    const unchanged = await evaluate(draft)
    expect(scenarioCompatibility(a, unchanged, current).reasons).toEqual([])
    expect(unchanged.inputFingerprint).toBe(a.inputFingerprint)
    draft.build.selectedBuffIds = [boss.id]
    draft.build.buffPickerState!.teammateSlots[1] = null
    const team = await evaluate(draft)
    expect(scenarioCompatibility(a, team, current)).toMatchObject({ scope: "team", reasons: ["team"], allowRelative: true })
    if (draft.source.kind !== "driveDisc") throw new Error()
    draft.source.slots[0] = null
    const both = await evaluate(draft)
    expect(scenarioCompatibility(a, both, current)).toMatchObject({ scope: "combined", reasons: ["team", "equipment"] })
    expect(scenarioCompatibility(team, both, current)).toMatchObject({ scope: "fixed", reasons: ["equipment"] })
  })

  it("目标、出招次数、顺序、失衡和暴击口径变化时不算整体提升率", async () => {
    const { build } = fixture()
    build.damageConfig.mode = "custom"
    const a = await evaluate(captureDiscScenario(build, "default", []))
    for (const change of [
      (d: any) => { d.events[0].count++ },
      (d: any) => { d.events.reverse() },
      (d: any) => { d.events[0].stunned = !d.events[0].stunned },
      (d: any) => { d.events[1].critMode = "nonCrit" },
    ]) {
      const b = copyScenarioDraft(a)
      change(b.build.damageConfig)
      expect(scenarioCompatibility(a, await evaluate(b), current)).toMatchObject({ reasons: ["rotation"], allowRelative: false })
    }
    const b = copyScenarioDraft(a)
    b.build.selectedBuffIds = [robin]
    b.build.targetConfig.defense = 1200
    const changed = scenarioCompatibility(a, await evaluate(b), current)
    expect(changed.reasons).toContain("target")
    expect(changed.allowRelative).toBe(false)
  })

  it("两份快照即使版本相同，也必须与当前账号、角色、目录和计算版本一致", async () => {
    const { build } = fixture()
    const a = await evaluate(captureDiscScenario(build, "default", []))
    for (const [field, reason] of [["ownerId", "account"], ["agentId", "agent"], ["catalogFingerprint", "catalog"]]) {
      const cmp = scenarioCompatibility(a, a, { ...current, [field]: "changed" })
      expect(cmp).toMatchObject({ reasons: [reason], allowDelta: false, allowRelative: false })
    }
    const old = { ...a, calculationVersion: a.calculationVersion - 1 }
    expect(scenarioCompatibility(old, old, current)).toMatchObject({ scope: "stale", reasons: ["version"] })
    expect(scenarioCompatibility({ ...a, total: 0 }, a, current)).toMatchObject({ allowRelative: false, allowDelta: true })
  })

  it("异常评分缺参、指标不同及计算失败均不给差值", async () => {
    const build = useBuildStore()
    build.applyAgentConfig("remielle_dan", meta)
    const draft = captureDiscScenario(build, "default", [])
    const dan = { ...current, agentId: "remielle_dan" }
    const a = await evaluate(draft)
    expect(a.metric).toBe("luminescenceTeamScore")
    expect(a.result.damage.scoreSuffix).toBe("× k")
    expect(scenarioCompatibility(a, a, dan).allowDelta).toBe(true)
    draft.build.damageConfig.events[0].teammateAttack += 200
    expect(scenarioCompatibility(a, await evaluate(draft), dan)).toMatchObject({
      reasons: ["scoreParameters"], allowRelative: false,
    })
    draft.build.damageConfig.events[0].teammateAttack = null
    const missing = await evaluateScenario(draft, context)
    expect(scenarioCompatibility(a, missing, dan)).toMatchObject({ reasons: ["missingParameters"], allowDelta: false })
    draft.build.damageConfig = { mode: "single", events: [{ kind: "direct", id: "only", skillMultiplier: 100 }] }
    expect(scenarioCompatibility(a, await evaluate(draft), dan)).toMatchObject({ reasons: ["metric"], allowDelta: false })
    draft.build.wEngineId = "missing"
    expect(scenarioCompatibility(a, await evaluateScenario(draft, context), dan)).toMatchObject({ reasons: ["calculationFailed"], allowDelta: false })
  })

  it("失效的招式不能降级为保存时缓存的倍率", async () => {
    const { build } = fixture()
    const draft = captureDiscScenario(build, "default", [])
    draft.build.damageConfig = { mode: "custom", events: [{ id: "missing", kind: "direct", count: 1,
      skillMultiplier: 800, skillRef: { categoryId: "missing", moveId: "missing", rowId: "missing" } }] }
    expect(await evaluateScenario(draft, context)).toMatchObject({ reason: "incompatibleConditions" })
  })

  it("普通攻击合法合计倍率行可在 P0 结算", async () => {
    const { build } = fixture()
    const draft = captureDiscScenario(build, "default", [])
    draft.build.potentialLevel = 0
    draft.build.damageConfig = { mode: "custom", events: [{ id: "total", kind: "direct", count: 1,
      skillRef: { agentSkillId: "ye_shunguang", categoryId: "basic", moveId: "quick_sword", rowId: "__generated_hit_total" } }] }
    expect((await evaluate(draft)).total).toBeGreaterThan(0)
  })

  it.each(["field.removed", "boss_encounter.removed"])("失效的环境 %s 不能隐式当作当前目标", async id => {
    const { build } = fixture()
    const draft = captureDiscScenario(build, "default", [])
    draft.build.selectedBuffIds.push(id)
    expect(await evaluateScenario(draft, context)).toMatchObject({ reason: "incompatibleConditions" })
  })

  it("无效的自定义面板不能沿用上一份结果", async () => {
    const { build, panel } = await panelFixture()
    const draft = capturePanelScenario(build, panel)
    if (draft.source.kind !== "customPanel") throw new Error()
    draft.source.record.panel.hp = 0
    expect(await evaluateScenario(draft, context)).toMatchObject({ status: "blocked", reason: "invalidPanel" })
  })

  it("损坏的盘或面板不能静默退回空配装或裸面板", async () => {
    const { build, driveDiscs, panel } = await panelFixture()
    const a = await evaluate(captureDiscScenario(build, "default", driveDiscs))
    const b = copyScenarioDraft(a)
    const custom = capturePanelScenario(build, panel)
    if (b.source.kind !== "driveDisc" || custom.source.kind !== "customPanel") throw new Error()
    const invalid = async (draft: ScenarioDraft, reason: string) => {
      const result = await evaluateScenario(draft, context)
      expect(result).toMatchObject({ status: "blocked", reason })
      expect(scenarioCompatibility(a, result, current)).toMatchObject({ allowDelta: false, allowRelative: false })
    }
    b.source.slots[1]!.mainStat.value = Number.NaN
    await invalid(b, "invalidEquipment")
    b.source.slots[1] = driveDiscs[1]
    b.source.slots[0]!.subStats.push({ stat: "hpFlat", value: Number.NaN })
    await invalid(b, "invalidEquipment")
    b.source.slots[0] = { ...driveDiscs[0], setId: "removed" }
    await invalid(b, "invalidEquipment")
    custom.source.record.twoPieceSetId = "removed"
    await invalid(custom, "invalidEquipment")
    custom.source.record.twoPieceSetId = ""
    custom.source.record.panel = {}
    await invalid(custom, "invalidPanel")
    await invalid({ ...b, source: { kind: "unknown" } as any }, "invalidEquipment")
  })

  it("同精度的实盘与手填面板在相同套装下逐招对齐", async () => {
    const { build, driveDiscs, panel } = await panelFixture()
    const a = await evaluate(captureDiscScenario(build, "default", driveDiscs))
    panel.panel = customPanelValuesFromOutOfCombatPanel(a.result.outOfCombat.panel)
    panel.fourPieceRuntimeInputs = {}
    const b = await evaluate(capturePanelScenario(build, panel))
    expect(b.total).toBeCloseTo(a.total, 5)
    expect(b.result.damage.events).toHaveLength(a.result.damage.events.length)
    for (const [i, event] of a.result.damage.events.entries()) {
      expect(b.result.damage.events[i].id).toBe(event.id)
      expect(b.result.damage.events[i].finalDamage).toBeCloseTo(event.finalDamage, 5)
    }
  })

  it("不把等值目标的预设名称和空队友选择器当成战斗条件变化", async () => {
    const { build } = fixture()
    build.selectedBuffIds = []
    build.buffPickerState = null
    const a = await evaluate(captureDiscScenario(build, "default", []))
    const draft = copyScenarioDraft(a)
    draft.build.targetConfig.presetId = "custom"
    draft.build.buffPickerState = { teammateSlots: [null, null] }
    const b = await evaluate(draft)
    expect(a.total).toEqual(b.total)
    expect(scenarioCompatibility(a, b, current)).toMatchObject({ scope: "fixed", reasons: [], allowRelative: true })
  })

  it("旧队伍与相同的显式槽位等价，顺序和套装引用不影响队伍归属", async () => {
    const { build } = fixture()
    build.buffPickerState = null
    const draft = captureDiscScenario(build, "default", [])
    const a = await evaluate(draft)
    const teammate = { teammateId: "robin", cinemaLevel: 0 }
    draft.build.buffPickerState = { teammateSlots: [null, teammate] }
    expect(scenarioCompatibility(a, await evaluate(draft), current).reasons).toEqual([])
    const other = { teammateId: "lucy", cinemaLevel: 1 }
    draft.build.buffPickerState.teammateSlots = [other, teammate]
    const pair = await evaluate(draft)
    draft.build.buffPickerState.teammateSlots = [{ ...teammate, loadoutId: "preset" }, other]
    const reversed = await evaluate(draft)
    expect(reversed.inputFingerprint).toBe(pair.inputFingerprint)
    expect(scenarioCompatibility(pair, reversed, current).reasons).toEqual([])
    teammate.cinemaLevel = 6
    draft.build.buffPickerState.teammateSlots[0] = teammate
    expect(scenarioCompatibility(pair, await evaluate(draft), current).scope).toBe("team")
  })

  it("主控切换为队友同款音擎时，队友精修与来源仍保持独立", async () => {
    const { build } = fixture()
    const id = "wEngine:zzz_wiki_1826.team"
    build.selectedBuffIds.push(id)
    build.addedBuffs = [{ id, sourceKind: "wEngineTeam", wEngineModificationLevel: 3 }]
    const draft = captureDiscScenario(build, "default", [])
    const a = await evaluate(draft)
    draft.build.wEngineId = "zzz_wiki_1826"
    const b = await evaluate(draft)
    expect(scenarioCompatibility(a, b, current)).toMatchObject({ scope: "fixed", reasons: ["equipment"] })
    expect(scenarioCompatibility(b, a, current)).toMatchObject({ scope: "fixed", reasons: ["equipment"] })
    draft.build.addedBuffs[0].wEngineModificationLevel = 5
    const masked = await evaluate(draft)
    expect(masked.total).toBe(b.total)
    expect(masked.inputFingerprint).toBe(b.inputFingerprint)
    expect(scenarioCompatibility(b, masked, current).reasons).toEqual([])
    draft.build.wEngineId = a.input.wEngineId
    draft.build.addedBuffs[0].wEngineModificationLevel = 4
    expect(scenarioCompatibility(a, await evaluate(draft), current).scope).toBe("team")
    draft.build.addedBuffs.push({ id: "wEngine:removed.team", sourceKind: "wEngineTeam", wEngineModificationLevel: 5 })
    draft.build.addedBuffs[0].wEngineModificationLevel = 3
    expect(scenarioCompatibility(a, await evaluate(draft), current).reasons).toEqual([])
  })

  it("实盘和手填面板都拒绝未收录的队友四件套", async () => {
    const { build, driveDiscs, panel } = await panelFixture()
    for (const draft of [captureDiscScenario(build, "default", driveDiscs), capturePanelScenario(build, panel)]) {
      const before = await evaluate(draft)
      draft.build.selectedBuffIds.push("teammateDriveDisc4pc:removed_set")
      const blocked = await evaluateScenario(draft, context)
      expect(blocked).toMatchObject({ status: "blocked", reason: "invalidEquipment" })
      expect(scenarioCompatibility(before, blocked, current)).toMatchObject({ allowDelta: false, allowRelative: false })
      draft.build.selectedBuffIds.pop()
      draft.build.selectedBuffIds.push(`teammateDriveDisc4pc:${setId}`)
      expect(scenarioCompatibility(before, await evaluate(draft), current).scope).toBe("team")
    }
  })

  it.each([
    ["kafka", {
      kind: "anomaly", settlementType: "disorder", anomalyEffect: "shock", disorderType: "polarized",
      polarizedRatioPct: 15, additionalProficiencySkillRef: {
        agentSkillId: "kafka", categoryId: "core_skill", moveId: "core_discharge", rowId: "discharge_ap_bonus",
      },
    }, (e: any) => { e.additionalProficiencySkillRef.level = "B"; e.additionalProficiencyMultiplierPct = 321 }],
    ["fioni", {
      kind: "anomaly", settlementType: "release", anomalyEffect: "burn",
      triggerActorRef: { agentId: "fioni", profileId: "fioni_purifying_flame_release" },
      releaseSkillRef: { agentSkillId: "fioni", categoryId: "basic", moveId: "basic_purifying_flame", rowId: "release" },
    }, (e: any) => { e.releaseSkillRef.level = 5; e.releaseSkillMultiplier = 123 }],
    ["burnice_white", {
      kind: "anomaly", settlementType: "attribute", anomalyEffect: "burn",
      buildupContributors: [{ share: 0.5, skillRef: {
        agentSkillId: "burnice_white", categoryId: "core_skill", moveId: "core_afterburn", rowId: "damage",
      } }],
    }, (e: any) => { e.buildupContributors[0].skillRef.level = "A" }],
    ["yixuan", {
      kind: "sheer", skillRef: { agentSkillId: "yixuan", categoryId: "cinema",
        moveId: "cinema_1_clear_spirit_dao_heart_falling_thunder", rowId: "damage" },
    }, (e: any) => { e.skillRef.level = 1 }],
  ] as const)("%s 目录引用仅比较生效等级，保留事件本身的变化", async (agentId, event, edit) => {
    const build = useBuildStore()
    build.applyAgentConfig(agentId, meta, { coreSkillLevel: "F", cinemaLevel: 1,
      damage: { mode: "custom", events: [{ ...event, id: "event", count: 1 }] } })
    const draft = captureDiscScenario(build, "default", [])
    const a = await evaluate(draft)
    const active = draft.build.damageConfig.events[0]
    const ref = active.releaseSkillRef ?? active.additionalProficiencySkillRef ?? active.buildupContributors?.[0]?.skillRef ?? active.skillRef
    const rowId = ref.rowId
    ref.rowId = "missing"
    expect(await evaluateScenario(draft, context)).toMatchObject({ reason: "incompatibleConditions" })
    ref.rowId = rowId
    edit(active)
    const b = await evaluate(draft)
    expect(a.total).toBeGreaterThan(0)
    expect(b.total).toBe(a.total)
    expect(b.inputFingerprint).toBe(a.inputFingerprint)
    expect(scenarioCompatibility(a, b, { ...current, agentId }).reasons).toEqual([])
    if (agentId === "kafka") active.polarizedRatioPct = 25
    else if (agentId === "burnice_white") active.buildupContributors[0].share = 0.75
    else active.stunned = !active.stunned
    const changed = await evaluate(draft)
    expect(changed.inputFingerprint).not.toBe(a.inputFingerprint)
    expect(scenarioCompatibility(a, changed, { ...current, agentId }).reasons).toEqual(["rotation"])
  })

  it("核心技招式只看生效的核心技等级，旧等级不改变出招口径", async () => {
    const build = useBuildStore()
    const agentId = "hoshimi_miyabi"
    const skillRef = {
      agentSkillId: agentId, categoryId: "core_skill", moveId: "frostburn_break", rowId: "damage", level: "A",
    }
    build.applyAgentConfig(agentId, meta, {
      coreSkillLevel: "F",
      damage: { mode: "custom", events: [{ id: "break", kind: "direct", skillRef, count: 1 }] },
    })
    const draft = captureDiscScenario(build, "default", [])
    const a = await evaluate(draft)
    draft.build.damageConfig.events[0].skillRef.level = "B"
    const b = await evaluate(draft)
    expect(b.total).toBe(a.total)
    expect(scenarioCompatibility(a, b, { ...current, agentId })).toMatchObject({ reasons: [], allowRelative: true })
    expect(b.inputFingerprint).toBe(a.inputFingerprint)
    draft.build.coreSkillLevel = "A"
    const changed = await evaluate(draft)
    expect(changed.total).not.toBe(a.total)
    expect(changed.inputFingerprint).not.toBe(a.inputFingerprint)
    expect(scenarioCompatibility(a, changed, { ...current, agentId }).reasons).toEqual(["level"])
  })

  it("只比较生效的倍率和属性，不受技能旧等级、展示名称、锁盘或替换标记影响", async () => {
    const { build, driveDiscs, panel } = await panelFixture()
    build.damageConfig.mode = "custom"
    const draft = captureDiscScenario(build, "default", driveDiscs)
    const a = await evaluate(draft)
    if (draft.source.kind !== "driveDisc") throw new Error()
    const attack = draft.build.damageConfig.events[1]
    attack.skillRef.level = 3
    attack.skillMultiplier = 1234
    attack.label = "同一招"
    Object.assign(draft.source.slots[1]!, { updatedAt: "later", locked: true, excludedForAgentIds: ["lucy"] })
    const b = await evaluate(draft)
    expect(b.total).toBe(a.total)
    expect(b.inputFingerprint).toBe(a.inputFingerprint)
    expect(scenarioCompatibility(a, b, current)).toMatchObject({ reasons: [], allowRelative: true })
    draft.build.skillLevels.chain = 3
    const changed = await evaluate(draft)
    expect(changed.inputFingerprint).not.toBe(a.inputFingerprint)
    expect(scenarioCompatibility(a, changed, current).reasons).toEqual(["level"])
    const manual = capturePanelScenario(build, panel)
    const before = await evaluate(manual)
    if (manual.source.kind !== "customPanel") throw new Error()
    manual.source.record.mainStats["4"] = "critRate"
    manual.source.record.panel = Object.fromEntries(Object.entries(manual.source.record.panel).reverse())
    expect((await evaluate(manual)).inputFingerprint).toBe(before.inputFingerprint)
  })

  it("手填主属性替换记录原属性与目标，同目标不同原属性指纹与变更不漏报，无替换不引入标记", async () => {
    const { build, panel } = await panelFixture()
    const base = capturePanelScenario(build, panel)
    if (base.source.kind !== "customPanel") throw new Error()
    base.source.record.panel.critRate = 60
    base.source.record.panel.atk = 2800
    base.source.record.mainStats["4"] = "critRate"
    const unmarkedA = await evaluate(base)
    const unmarkedB = copyScenarioDraft(unmarkedA)
    if (unmarkedB.source.kind !== "customPanel") throw new Error()
    unmarkedB.source.record.mainStats["4"] = "atkPct"
    const plainB = await evaluate(unmarkedB)
    expect(plainB.inputFingerprint).toBe(unmarkedA.inputFingerprint)
    expect(scenarioCompatibility(unmarkedA, plainB, current).changes).toEqual([])

    const swapFromCrit = copyScenarioDraft(unmarkedA)
    swapFromCrit.mainStatChanges = { "4": "critDmg" }
    const swapFromAtk = copyScenarioDraft(plainB)
    swapFromAtk.mainStatChanges = { "4": "critDmg" }
    const snapCrit = await evaluate(swapFromCrit)
    const snapAtk = await evaluate(swapFromAtk)
    expect(snapCrit.conditions.equipment.mainStatChanges).toEqual({ "4": { from: "critRate", to: "critDmg" } })
    expect(snapAtk.conditions.equipment.mainStatChanges).toEqual({ "4": { from: "atkPct", to: "critDmg" } })
    expect(snapCrit.inputFingerprint).not.toBe(snapAtk.inputFingerprint)
    expect(scenarioCompatibility(snapCrit, snapAtk, current)).toMatchObject({
      scope: "fixed",
      reasons: ["equipment"],
      changes: [{
        group: "equipment", field: "mainStatChanges", key: "4",
        a: { from: "critRate", to: "critDmg" }, b: { from: "atkPct", to: "critDmg" },
      }],
    })
  })

  it("同值空替换在 hasScenarioAdjustments、条件和求值中保持一致并剔除", async () => {
    const { build, driveDiscs, panel } = await panelFixture()
    for (const draft of [captureDiscScenario(build, "default", driveDiscs), capturePanelScenario(build, panel)]) {
      const clean = await evaluate(draft)
      const noop = copyScenarioDraft(clean)
      noop.mainStatChanges = { "4": "critDmg" }
      expect(hasScenarioAdjustments(noop)).toBe(false)
      expect(scenarioAdjustments(noop, catalog)).toMatchObject({ error: "", statDelta: [], warnings: [] })
      const settled = await evaluate(noop)
      expect(settled.draft.mainStatChanges).toBeUndefined()
      expect(settled.conditions.equipment.mainStatChanges).toEqual({})
      expect(settled.inputFingerprint).toBe(clean.inputFingerprint)
      expect(settled.total).toBe(clean.total)
      expect(scenarioCompatibility(clean, settled, current).changes).toEqual([])

      const mixed = copyScenarioDraft(clean)
      if (mixed.source.kind === "customPanel") mixed.source.record.mainStats["5"] = "atkPct"
      mixed.mainStatChanges = { "4": "critDmg", "5": "penRatio" }
      expect(hasScenarioAdjustments(mixed)).toBe(true)
      const settledMixed = await evaluate(mixed)
      expect(settledMixed.draft.mainStatChanges).toEqual({ "5": "penRatio" })
      expect(settledMixed.conditions.equipment.mainStatChanges).toEqual({ "5": { from: "atkPct", to: "penRatio" } })
    }
  })

  it("加固非对象调整项、非法 slot 与损坏结构", async () => {
    const { build, driveDiscs, panel } = await panelFixture()
    const discDraft = captureDiscScenario(build, "default", driveDiscs)
    const panelDraft = capturePanelScenario(build, panel)
    for (const bad of [null, [], "bad", 123] as any[]) {
      const badRoll = { ...discDraft, rollChanges: bad }
      const badMain = { ...discDraft, mainStatChanges: bad }
      expect(hasScenarioAdjustments(badRoll)).toBe(true)
      expect(hasScenarioAdjustments(badMain)).toBe(true)
      expect(scenarioAdjustments(badRoll, catalog).error).not.toBe("")
      expect(scenarioAdjustments(badMain, catalog).error).not.toBe("")
      expect(await evaluateScenario(badRoll, context)).toMatchObject({ status: "blocked", reason: "invalidAdjustment" })
      expect(await evaluateScenario(badMain, context)).toMatchObject({ status: "blocked", reason: "invalidAdjustment" })
    }
    for (const mainStatChanges of [
      { "1": "hpFlat" },
      { "0": "critDmg" },
      { "7": "atkPct" },
      { "4": "" },
      { "4": 123 as any },
    ]) {
      const bad = { ...discDraft, mainStatChanges }
      expect(hasScenarioAdjustments(bad)).toBe(true)
      expect(scenarioAdjustments(bad, catalog).error).not.toBe("")
      expect(await evaluateScenario(bad, context)).toMatchObject({ status: "blocked", reason: "invalidAdjustment" })
    }
    expect(hasScenarioAdjustments(null as any)).toBe(false)
    expect(scenarioAdjustments(null as any, catalog).error).not.toBe("")
    expect(await evaluateScenario(null as any, context)).toMatchObject({ status: "blocked", reason: "calculationFailed" })
    if (panelDraft.source.kind !== "customPanel") throw new Error()
    const badMainStats = copyScenarioDraft(await evaluate(panelDraft))
    if (badMainStats.source.kind !== "customPanel") throw new Error()
    badMainStats.source.record.mainStats = "bad" as any
    expect(await evaluateScenario(badMainStats, context)).toMatchObject({ status: "blocked", reason: "invalidPanel" })
    const badPanel = copyScenarioDraft(await evaluate(panelDraft))
    if (badPanel.source.kind !== "customPanel") throw new Error()
    badPanel.source.record = null as any
    expect(await evaluateScenario(badPanel, context)).toMatchObject({ status: "blocked", reason: "invalidPanel" })
  })

  it("手填面板拒绝纯扣减及被正向增幅掩盖的过量扣除", async () => {
    const { build, panel } = await panelFixture()
    const naked = customPanelValuesFromOutOfCombatPanel(
      calculateInCombatPanel(catalog, build.buildInput(catalog, meta, [])).outOfCombat.panel,
    )
    panel.panel = { ...naked }
    panel.fourPieceSetId = ""
    panel.twoPieceSetId = ""
    panel.fourPieceRuntimeInputs = {}
    panel.mainStats = { "4": "critRate", "5": "physicalDmg", "6": "atkPct" }
    const base = capturePanelScenario(build, panel)
    if (base.source.kind !== "customPanel") throw new Error()

    // 裸面板直接减一条暴击率
    expect(await evaluateScenario({ ...base, rollChanges: { critRate: -1 } }, context))
      .toMatchObject({ status: "blocked", reason: "invalidAdjustment" })

    // 裸面板暴击率不足 24%，用 +10 条暴击率掩盖四号位暴击率换暴伤
    const maskedMain = structuredClone(base)
    maskedMain.mainStatChanges = { "4": "critDmg" }
    maskedMain.rollChanges = { critRate: 10 }
    expect(await evaluateScenario(maskedMain, context))
      .toMatchObject({ status: "blocked", reason: "invalidAdjustment" })

    // 裸面板无额外暴伤，用四号位换入暴伤掩盖 -10 条暴伤
    const maskedSub = structuredClone(base)
    if (maskedSub.source.kind !== "customPanel") throw new Error()
    maskedSub.source.record.panel.atk = naked.atk + 800
    maskedSub.source.record.mainStats["4"] = "atkPct"
    maskedSub.mainStatChanges = { "4": "critDmg" }
    maskedSub.rollChanges = { critDmg: -10 }
    expect(await evaluateScenario(maskedSub, context))
      .toMatchObject({ status: "blocked", reason: "invalidAdjustment" })

    // 裸面板攻击不足以扣除 -10 条小攻击，不能被 +10 条大攻击抵消放行
    const maskedAtk = structuredClone(base)
    maskedAtk.rollChanges = { atkFlat: -10, atkPct: 10 }
    expect(await evaluateScenario(maskedAtk, context))
      .toMatchObject({ status: "blocked", reason: "invalidAdjustment" })

    // 属性增伤不足 30% 时不能按满级扣除五号位物伤
    const maskedDmg = structuredClone(base)
    if (maskedDmg.source.kind !== "customPanel") throw new Error()
    maskedDmg.source.record.panel.physicalDmg = 10
    maskedDmg.mainStatChanges = { "5": "atkPct" }
    expect(await evaluateScenario(maskedDmg, context))
      .toMatchObject({ status: "blocked", reason: "invalidAdjustment" })

    // 面板留有足额空间时，四号位暴击率换暴伤并补三条暴击率应合法放行
    const valid = structuredClone(base)
    if (valid.source.kind !== "customPanel") throw new Error()
    valid.source.record.panel.critRate = naked.critRate + 24
    valid.mainStatChanges = { "4": "critDmg" }
    valid.rollChanges = { critRate: 3 }
    expect(await evaluateScenario(valid, context)).toMatchObject({ status: "ready" })
  })
})
