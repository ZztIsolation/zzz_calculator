import { calculateInCombatPanel } from "@core/calculator-core.js"
import { isLuminescenceSettlement, LUMINESCENCE_OBJECTIVE_KIND } from "@core/luminescence.js"
import type { CustomAgentPanelRecord } from "@runtime/custom-panel-storage"
import { CALCULATION_SEMANTICS_VERSION } from "@/utils/calculationVersion"
import { normalizedOptimizerDiscId, normalizedOptimizerSlot } from "@/utils/optimizerDisc"
import { cloneWorkerPayload } from "@/utils/optimizerPayload"
import { resolveLuminescenceParameters } from "@/utils/luminescenceParameters"
import { configFingerprint } from "@/utils/anomalySnapshot"
import { isPlainObject, MAIN_STAT_SLOTS, originalMainStatForSlot, scenarioConditions, scenarioEnvironmentIds, validScenarioSkills } from "@/utils/scenarioCompatibility"
import { assembleBuildInput, type BuildConfiguration, type useBuildStore } from "./build"
import { buildCustomPanelConfig, loadCustomPanelCore, type useCustomPanelStore } from "./custom-panel"
import type { useCatalogStore } from "./catalog"

type Build = Pick<ReturnType<typeof useBuildStore>, "$state" | "loadedOwnerId">
type Panel = Pick<ReturnType<typeof useCustomPanelStore>, "ownerId" | "agentId" | "ready" | "currentRecord">
type Catalog = Pick<ReturnType<typeof useCatalogStore>, "catalog" | "meta" | "optimizerFingerprint">
interface Disc {
  id: string | number
  partition: number | string
  setId: string
  ownerId?: string
  mainStat: { stat: string; value: number }
  subStats: Array<{ stat: string; value: number }>
}
export type ScenarioInput = ReturnType<typeof assembleBuildInput>
type BlockReason = "invalidAdjustment" | "incompatibleConditions" | "missingParameters" | "invalidPanel" | "invalidEquipment" | "calculationFailed"

export type ScenarioSource =
  | { kind: "driveDisc"; slots: (Disc | null)[]; runtimeInputs: Record<string, any> }
  | { kind: "customPanel"; record: CustomAgentPanelRecord }

export interface ScenarioDraft {
  ownerId: string
  build: BuildConfiguration
  source: ScenarioSource
  // 仅用于试算。应用真实配置前必须先移除。
  rollChanges?: Record<string, number>
  mainStatChanges?: Record<string, string>
}

export function scenarioRollOptions(catalog: any): { stat: string; value: number }[] {
  const rules = catalog?.statRules?.driveDisc
  return (rules?.subStatPool ?? []).flatMap((stat: string) => {
    const value = rules.sRankSubStatBaseStep?.[stat]
    return Number.isFinite(value) && value > 0 ? [{ stat, value }] : []
  })
}

export function hasScenarioAdjustments(draft: ScenarioDraft) {
  if (!isPlainObject(draft)) return false
  if (draft.rollChanges !== undefined) {
    if (!isPlainObject(draft.rollChanges)) return true
    if (Object.values(draft.rollChanges).some(count => count !== 0)) return true
  }
  if (draft.mainStatChanges !== undefined) {
    if (!isPlainObject(draft.mainStatChanges)) return true
    for (const [slot, stat] of Object.entries(draft.mainStatChanges)) {
      const original = originalMainStatForSlot(draft.source, slot)
      if (typeof stat === "string" && stat && original && stat === original) continue
      return true
    }
  }
  return false
}

export function scenarioAdjustments(draft: ScenarioDraft, catalog: any) {
  const warnings: string[] = []
  const statDelta: { stat: string; value: number }[] = []
  let added = 0, removed = 0
  const summary = (error = "") => ({ added, removed, net: added - removed, warnings, error, statDelta })
  if (!isPlainObject(draft) || !isPlainObject(draft.source)) {
    return summary("属性调整无效，请重置。")
  }
  const { source, rollChanges = {}, mainStatChanges = {} } = draft
  if (!isPlainObject(rollChanges) || !isPlainObject(mainStatChanges)) {
    return summary("属性调整无效，请重置。")
  }
  const rules = catalog?.statRules?.driveDisc
  const options = scenarioRollOptions(catalog)
  for (const [stat, count] of Object.entries(rollChanges)) {
    const step = options.find(option => option.stat === stat)?.value
    if (!step || !Number.isSafeInteger(count) || !Number.isSafeInteger(Math.trunc(step * count))) {
      return summary("请填写有效的整数条数。")
    }
    if (!count) continue
    if (count > 0) added += count
    else removed -= count
    statDelta.push({ stat, value: step * count })
  }
  if (source.kind === "driveDisc") {
    if (!Array.isArray(source.slots)) return summary("属性调整无效，请重置。")
    for (const { stat, value } of statDelta) {
      const available = source.slots.flatMap(d => Array.isArray(d?.subStats) ? d.subStats : [])
        .reduce((sum, item) => isPlainObject(item) && item.stat === stat && Number.isFinite(item.value) ? sum + item.value : sum, 0)
      if (value < -available - 1e-6) return summary("减少的条数超过当前副词条数量。")
    }
  }
  for (const [slot, stat] of Object.entries(mainStatChanges)) {
    const pool = rules?.mainStatPools?.[slot]
    const max = rules?.sRankMaxMainStat
    if (!MAIN_STAT_SLOTS.has(slot) || typeof stat !== "string" || !pool?.includes(stat) || !Number.isFinite(max?.[stat])) {
      return summary("请选择该号位可用的主属性。")
    }
    const original = originalMainStatForSlot(source, slot)
    if (!original || !pool.includes(original)) return summary(slot + " 号位缺少原主属性。")
    if (stat === original) continue
    const disc = source.kind === "driveDisc" && Array.isArray(source.slots) ? source.slots[Number(slot) - 1] : null
    const value = source.kind === "driveDisc" ? disc?.mainStat?.value : max[original]
    if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return summary(slot + " 号位原主属性数值无效。")
    if (Math.abs(value - max[original]) > 1e-6) warnings.push(slot + " 号位原值与 S 级满级不同，已扣除实际值。")
    if (disc && Array.isArray(disc.subStats) && disc.subStats.some(item => isPlainObject(item) && item.stat === stat)) {
      warnings.push(slot + " 号位主副属性重复，仅供理论试算。")
    }
    statDelta.push({ stat: original, value: -value }, { stat, value: max[stat] })
  }
  return summary()
}

type ScenarioResult = {
  outOfCombat: { panel: Record<string, number> }
  inCombat: { panel: Record<string, number> }
  damage: {
    events: Array<{ id: string; kind: string; finalDamage: number; [key: string]: any }>
    totalFinalDamage: number
    finalDamage: number
    scalarReady?: boolean
    objectiveKind?: string | null
    scoreSuffix?: string | null
    score?: number
  }
}

export type ScenarioSnapshot = Readonly<{
  draft: ScenarioDraft
  catalogFingerprint: string
  calculationVersion: number
} & (
  | { status: "ready"; input: ScenarioInput; inputFingerprint: string; result: ScenarioResult
      conditions: ReturnType<typeof scenarioConditions>
      metric: "damage" | "luminescenceTeamScore"; total: number }
  | { status: "blocked"; reason: BlockReason }
)>

function captureBuild(build: Build, ownerId: string) {
  if (!ownerId || build.loadedOwnerId !== ownerId || !build.$state.agentId) {
    throw new Error("当前账号或角色尚未就绪")
  }
  // 从原始配置重新装配，不能把已展开的技能组写回草稿。
  const { result, outOfCombat, error, ...configuration } = build.$state
  return cloneWorkerPayload(configuration)
}

// 允许空位。载入时和编辑后都要核验，不能把错位或重复的盘带进普通结算。
function validSlots(slots: (Disc | null)[], ownerId: string) {
  const seen = new Set<string>()
  if (!Array.isArray(slots) || slots.length !== 6) return false
  for (const [index, disc] of slots.entries()) {
    if (disc === null) continue
    if (!isPlainObject(disc) || normalizedOptimizerSlot(disc.partition) !== index + 1) return false
    const id = normalizedOptimizerDiscId(disc.id)
    if (!id || seen.has(id) || (disc.ownerId && disc.ownerId !== ownerId)) return false
    if (!disc.setId || !Array.isArray(disc.subStats)
      || [disc.mainStat, ...disc.subStats].some(item => !isPlainObject(item) || !item.stat || typeof item.value !== "number" || !Number.isFinite(item.value))) return false
    seen.add(id)
  }
  return true
}

export function captureDiscScenario(
  build: Build, inventoryOwnerId: string, driveDiscs: Disc[], runtimeInputs: Record<string, any> = {},
): ScenarioDraft {
  const slots = Array<Disc | null>(6).fill(null)
  for (const disc of driveDiscs) {
    const slot = normalizedOptimizerSlot(disc.partition)
    if (!slot || slots[slot - 1]) throw new Error("当前驱动盘号位无效")
    slots[slot - 1] = disc
  }
  if (!validSlots(slots, inventoryOwnerId)) throw new Error("当前驱动盘数据或所属账号无效")
  return {
    ownerId: inventoryOwnerId,
    build: captureBuild(build, inventoryOwnerId),
    source: { kind: "driveDisc", ...cloneWorkerPayload({ slots, runtimeInputs }) },
  }
}

export function capturePanelScenario(build: Build, panel: Panel): ScenarioDraft {
  if (!panel.ready || panel.agentId !== build.$state.agentId) throw new Error("当前角色的自定义面板尚未就绪")
  return {
    ownerId: panel.ownerId,
    build: captureBuild(build, panel.ownerId),
    source: { kind: "customPanel", record: cloneWorkerPayload(panel.currentRecord) },
  }
}

export function copyScenarioDraft(snapshot: ScenarioSnapshot): ScenarioDraft {
  return cloneWorkerPayload(snapshot.draft)
}

// 只冻结已经与 Vue 状态和目录分离的副本。异步加载面板模块时，后续编辑也不能改变本次输入。
function freezeSnapshot<T extends object>(value: T): Readonly<T> {
  Object.freeze(value)
  for (const item of Object.values(value)) {
    if (item && typeof item === "object" && !Object.isFrozen(item)) freezeSnapshot(item)
  }
  return value
}

export async function evaluateScenario(
  original: ScenarioDraft, { catalog, meta, optimizerFingerprint }: Catalog,
): Promise<ScenarioSnapshot> {
  const draft = isPlainObject(original) ? cloneWorkerPayload(original) : original
  const base = { draft, catalogFingerprint: optimizerFingerprint, calculationVersion: CALCULATION_SEMANTICS_VERSION }
  const blocked = (reason: BlockReason): ScenarioSnapshot =>
    freezeSnapshot({ ...base, status: "blocked" as const, reason })

  if (!isPlainObject(draft) || !isPlainObject(draft.build)) return blocked("calculationFailed")
  const { build, source } = draft
  if (!catalog || !meta || !optimizerFingerprint || !draft.ownerId || !build.agentId || !build.wEngineId) {
    return blocked("calculationFailed")
  }
  try {
    if ("extraRolls" in draft) return blocked("invalidAdjustment")
    if (!isPlainObject(source) || (source.kind !== "driveDisc" && source.kind !== "customPanel")) return blocked("invalidEquipment")
    if (source.kind === "driveDisc" && !validSlots(source.slots, draft.ownerId)) return blocked("invalidEquipment")
    if (source.kind === "customPanel" && !isPlainObject(source.record)) return blocked("invalidPanel")
    const { error, statDelta } = scenarioAdjustments(draft, catalog)
    if (error) return blocked("invalidAdjustment")
    if (isPlainObject(draft.mainStatChanges)) {
      const activeMain = Object.entries(draft.mainStatChanges).filter(([slot, stat]) => {
        const originalStat = originalMainStatForSlot(draft.source, slot)
        return stat !== originalStat
      })
      if (activeMain.length !== Object.keys(draft.mainStatChanges).length) {
        if (activeMain.length) draft.mainStatChanges = Object.fromEntries(activeMain)
        else delete draft.mainStatChanges
      }
    }
    const discs = source.kind === "driveDisc" ? source.slots.filter((disc): disc is Disc => !!disc) : []
    // 异放配置规范化会填入当前技能引用，先检查历史手选引用，避免丢失旧行时静默替换。
    if (build.damageConfig?.mode !== "adminDefault"
      && !validScenarioSkills(build.damageConfig?.events ?? [], build, meta)) return blocked("incompatibleConditions")
    let input = assembleBuildInput(build, catalog, meta, discs, source.kind === "driveDisc" ? source : {})
    const setIds = source.kind === "driveDisc" ? discs.map(d => d.setId)
      : [source.record.fourPieceSetId, source.record.twoPieceSetId]
    setIds.push(...input.combatBuffs.teammateDriveDiscSetIds)
    if (setIds.some(id => id && !(catalog.driveDiscSetsMap?.has(id)
      ?? catalog.driveDiscSets?.some((set: any) => set.id === id)))) return blocked("invalidEquipment")
    const environment = scenarioEnvironmentIds(meta)
    if (build.selectedBuffIds.some(id => /^(field|boss_encounter|boss)[.:]/.test(id) && !environment.has(id))
      || !validScenarioSkills(input.damage.events, build, meta)) return blocked("incompatibleConditions")
    if (input.damage.events.some((event: any) => {
      const external = event.anomalySource
      const actor = external?.actorRef?.agentId
      return actor && actor !== build.agentId && external.snapshot?.agentId !== actor
    })) return blocked("incompatibleConditions")
    if (input.damage.events.some((e: any) => isLuminescenceSettlement(e) && !resolveLuminescenceParameters(e).valid)) {
      return blocked("missingParameters")
    }

    let result: ScenarioResult
    if (source.kind === "customPanel") {
      const core = await loadCustomPanelCore()
      // 工作台已补齐所有面板字段。草稿丢失某个值时不能用裸面板悄悄补回。
      const panel = isPlainObject(source.record) ? source.record.panel : null
      if (!isPlainObject(panel)
        || (source.record.mainStats !== undefined && !isPlainObject(source.record.mainStats))
        || core.CUSTOM_PANEL_STAT_KEYS.some(key => !Number.isFinite(panel[key]))
        || !core.validateCustomPanelValues(catalog, input, panel).valid) return blocked("invalidPanel")
      const customPanelConfig = buildCustomPanelConfig(catalog, source.record)
      const calculator = core.createCustomPanelCalculator(catalog, { ...input, customPanelConfig })
      input = calculator.preparedInput
      const removals = statDelta.filter(item => item.value < 0)
      if (removals.length) {
        // 先核对纯扣减再核对总增量，防止新增词条或新主属性掩盖原面板的过量扣除。
        for (const delta of [removals, statDelta]) {
          const adjusted = core.customPanelValuesFromOutOfCombatPanel(calculator.buildOutOfCombat(delta).panel)
          const check = core.validateCustomPanelValues(catalog, input, adjusted)
          if (!check.valid || check.warnings.some((warning: any) => adjusted[warning.stat] < panel[warning.stat] - 1e-6)) {
            return blocked("invalidAdjustment")
          }
        }
      }
      result = calculator.calculate({ statDelta })
    } else {
      result = calculateInCombatPanel(catalog, input, { statDelta })
    }

    const damage = result.damage
    if (damage.scalarReady === false || damage.events.some(e => e.scalarReady === false)) return blocked("missingParameters")
    const score = damage.objectiveKind === LUMINESCENCE_OBJECTIVE_KIND || damage.objectiveKind === "luminescenceScore"
    const total = score ? damage.score ?? damage.finalDamage : damage.totalFinalDamage
    const invalidPanel = [result.outOfCombat.panel, result.inCombat.panel].some(panel =>
      Object.values(panel).some(value => typeof value === "number" && !Number.isFinite(value)))
    if (invalidPanel || !Number.isFinite(total) || !damage.events.length || damage.events.some(e => !Number.isFinite(e.finalDamage))) {
      return blocked("calculationFailed")
    }
    const conditions = scenarioConditions(draft, input, meta)
    // 结算结果中的来源说明可能引用目录对象，先复制再锁定。
    return freezeSnapshot({
      ...base, status: "ready" as const, ...cloneWorkerPayload({ input, result }),
      conditions, inputFingerprint: configFingerprint([build.agentId, conditions]),
      metric: score ? "luminescenceTeamScore" as const : "damage" as const, total,
    })
  } catch {
    return blocked("calculationFailed")
  }
}
