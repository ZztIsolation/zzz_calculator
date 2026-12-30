import { toValue, type MaybeRefOrGetter, computed, onScopeDispose, ref, shallowRef, watch } from "vue"
import { calculateOutOfCombatPanel } from "@core/calculator-core.js"
import { toCalculatorDriveDisc } from "@core/drive-disc-core.js"
import { customPanelValuesFromOutOfCombatPanel } from "@core/customPanel-core.js"
import { assembleBuildInput, buffSelectionPatch, activeDriveDisc4pcBuffIds, activeDriveDisc4pcRuntimeInputs } from "@/stores/build"
import { equippedPanelSets } from "@/stores/custom-panel"
import { useCatalogStore } from "@/stores/catalog"
import { readOptimizerSettingsForAgent } from "@/stores/optimizer"
import { evaluateScenario, scenarioAdjustments, type ScenarioDraft, type ScenarioSnapshot, type ScenarioSource } from "@/stores/scenario"
import { cloneWorkerPayload } from "@/utils/optimizerPayload"
import { compareScenarios } from "@/utils/scenarioComparison"
import { isPlainObject, MAIN_STAT_SLOTS, originalMainStatForSlot } from "@/utils/scenarioCompatibility"
import type { BuffPickerApplyPayload } from "./buffs/buffPickerHelpers"

type Discs = Extract<ScenarioSource, { kind: "driveDisc" }>

export function useScenarioSession(initial: ScenarioDraft, equipped: MaybeRefOrGetter<any[]>) {
  const catalog = useCatalogStore()
  const base = shallowRef<ScenarioSnapshot>()
  const candidate = shallowRef<ScenarioSnapshot>()
  const draft = ref<ScenarioDraft>(cloneWorkerPayload(initial))
  const comparison = computed(() => base.value && candidate.value
    ? compareScenarios(base.value, candidate.value, {
      agentId: initial.build.agentId, ownerId: initial.ownerId, catalogFingerprint: catalog.optimizerFingerprint,
    }) : null)

  // 原工作台与左右来源相互独立。切换 A（如选入优化排名）不触发 B 的重置，也不改动恢复点。
  const original = shallowRef<ScenarioSnapshot>()
  let starting = cloneWorkerPayload(initial)
  let closed = false
  onScopeDispose(() => { closed = true })
  const first = evaluateScenario(initial, catalog)
  let baseRequest = 0
  first.then(snapshot => {
    if (closed) return
    original.value = snapshot
    if (!baseRequest) base.value = snapshot
  })
  let generation = 0
  watch(draft, async () => {
    const request = ++generation
    candidate.value = undefined
    await Promise.resolve()
    if (closed || request !== generation) return
    const snapshot = request === 1 ? await first : await evaluateScenario(draft.value, catalog)
    if (!closed && request === generation) candidate.value = snapshot
  }, { deep: true, immediate: true, flush: "sync" })

  function selectSide(side: "a" | "b", selected: ScenarioDraft) {
    if (selected.ownerId !== initial.ownerId || selected.build.agentId !== initial.build.agentId) {
      throw new Error("方案与当前账号或角色不匹配。")
    }
    const value = cloneWorkerPayload(selected)
    if (side === "a") {
      const request = ++baseRequest
      base.value = undefined
      evaluateScenario(value, catalog).then(snapshot => {
        if (!closed && request === baseRequest) base.value = snapshot
      })
    } else {
      starting = value
      reset()
    }
  }

  const adjustments = computed(() => scenarioAdjustments(draft.value, catalog.catalog))
  function setRoll(stat: string, count: number) {
    const current = isPlainObject(draft.value.rollChanges) ? draft.value.rollChanges : {}
    const changes = { ...current, [stat]: count }
    if (count === 0) delete changes[stat]
    if (Object.keys(changes).length) draft.value.rollChanges = changes
    else delete draft.value.rollChanges
  }
  function setMainStat(slot: string | number, stat: string) {
    const key = String(slot)
    if (!MAIN_STAT_SLOTS.has(key)) return
    const original = originalMainStatForSlot(draft.value.source, key)
    const current = isPlainObject(draft.value.mainStatChanges) ? draft.value.mainStatChanges : {}
    const changes = { ...current, [key]: stat }
    if (!stat || (original && stat === original)) delete changes[key]
    if (Object.keys(changes).length) draft.value.mainStatChanges = changes
    else delete draft.value.mainStatChanges
  }
  function markMainStat(slot: string | number, stat: string) {
    const source = draft.value.source
    const key = String(slot)
    if (source.kind !== "customPanel" || !MAIN_STAT_SLOTS.has(key)) return
    if (!isPlainObject(source.record.mainStats)) source.record.mainStats = { "4": "", "5": "", "6": "" }
    if (source.record.mainStats[key] === stat) return
    source.record.mainStats[key] = stat
    setMainStat(key, "")
  }
  function resetAdjustments() {
    delete draft.value.rollChanges
    delete draft.value.mainStatChanges
    alternateChanges = undefined
  }

  function initialSlots() {
    const live = toValue(equipped)
    return Array.from({ length: 6 }, (_, i) => live.find(d => Number(d.partition) === i + 1) ?? null)
  }
  const agent = catalog.meta?.agents?.find((item: any) => item.id === initial.build.agentId)
  const settings = computed(() => readOptimizerSettingsForAgent(agent, catalog.catalog))
  function driveSource(slots: Discs["slots"]): Discs {
    const discs = slots.filter(Boolean)
    const configured = activeDriveDisc4pcRuntimeInputs(catalog.catalog, discs, settings.value)
    const preserved = starting.source.kind === "driveDisc" ? starting.source.runtimeInputs : {}
    const activeIds = new Set(activeDriveDisc4pcBuffIds(catalog.catalog, discs))
    const runtimeInputs = Object.fromEntries([...activeIds].map(id => [id, preserved[id] ?? configured[id]]).filter(([, value]) => value))
    return { kind: "driveDisc", slots,
      runtimeInputs }
  }
  function asPanel(source: Discs): ScenarioSource {
    // 只带入实盘原值。试加词条属于 B，两种来源切换后仍应只加一次。
    const discs = source.slots.filter(Boolean)
    const input = assembleBuildInput(draft.value.build, catalog.catalog, catalog.meta, discs, source)
    const out = calculateOutOfCombatPanel(catalog.catalog, input)
    const runtime = Object.fromEntries(Object.entries(input.combatBuffs.runtimeInputs)
      .filter(([id]) => id.startsWith("driveDisc4pc:") && input.combatBuffs.activeBuffIds.includes(id)))
    const sets = equippedPanelSets(discs)
    // 手填标记只代表 S 级满级。低等级盘的实际值已经计入面板，不能按满级再次扣除。
    const rules = catalog.catalog?.statRules?.driveDisc
    for (const slot of ["4", "5", "6"] as const) {
      const stat = sets.mainStats[slot]
      const max = rules?.sRankMaxMainStat?.[stat]
      const pool = rules?.mainStatPools?.[slot]
      const actual = source.slots[Number(slot) - 1]?.mainStat?.value
      if (!stat || !pool?.includes(stat) || typeof max !== "number" || !Number.isFinite(max)
        || typeof actual !== "number" || !Number.isFinite(actual) || Math.abs(actual - max) > 1e-6) {
        sets.mainStats[slot] = ""
      }
    }
    return { kind: "customPanel", record: {
      panel: customPanelValuesFromOutOfCombatPanel(out.panel), ...sets,
      fourPieceRuntimeInputs: cloneWorkerPayload(runtime), lastAnomalySourceSnapshot: null,
    } }
  }

  // 两种来源分别保留本次编辑，来回切换不覆盖手填值。
  let alternate: ScenarioSource | undefined
  let alternateChanges: ScenarioDraft["mainStatChanges"]
  function switchSource(kind: string) {
    const source = draft.value.source
    if ((kind !== "driveDisc" && kind !== "customPanel") || source.kind === kind) return
    const next = alternate ?? (source.kind === "driveDisc" ? asPanel(source)
      : cloneWorkerPayload(driveSource(initialSlots())))
    const previous = isPlainObject(draft.value.mainStatChanges) ? cloneWorkerPayload(draft.value.mainStatChanges) : undefined
    let nextChanges: ScenarioDraft["mainStatChanges"]
    if (alternate) {
      nextChanges = alternateChanges
    } else if (next.kind === "customPanel" && previous) {
      // 手填切实盘不假设二者装备相同。实盘转手填仅满级同基准槽继承替换。
      const inherited = Object.entries(previous).filter(([slot, stat]) => {
        if (!MAIN_STAT_SLOTS.has(slot) || typeof stat !== "string" || !stat) return false
        const original = originalMainStatForSlot(source, slot)
        const targetOriginal = originalMainStatForSlot(next, slot)
        return !!original && targetOriginal === original && stat !== targetOriginal
      })
      nextChanges = inherited.length ? Object.fromEntries(inherited) : undefined
    }
    alternateChanges = previous
    alternate = source
    draft.value.source = next
    if (nextChanges && Object.keys(nextChanges).length) draft.value.mainStatChanges = nextChanges
    else delete draft.value.mainStatChanges
  }
  function selectDisc(slot: number, disc: Discs["slots"][number]) {
    const source = draft.value.source
    if (source.kind !== "driveDisc" || !Number.isSafeInteger(slot) || slot < 1 || slot > 6) return
    if (disc !== null && !isPlainObject(disc)) return
    const slots = source.slots.slice()
    if (disc?.ownerId && disc.ownerId !== draft.value.ownerId) return
    slots[slot - 1] = disc ? toCalculatorDriveDisc(disc) : null
    draft.value.source = driveSource(slots)
    if (isPlainObject(draft.value.mainStatChanges) && draft.value.mainStatChanges[String(slot)]) setMainStat(slot, "")
  }
  function changeTeam(payload: BuffPickerApplyPayload) {
    const build = draft.value.build
    draft.value.build = { ...build, ...cloneWorkerPayload(buffSelectionPatch(build, payload, catalog.meta)) }
  }
  function reset() {
    alternate = undefined
    alternateChanges = undefined
    draft.value = cloneWorkerPayload(starting)
  }
  return { base, candidate, draft, comparison, selectSide, original, adjustments, setRoll, setMainStat, markMainStat, resetAdjustments, switchSource, selectDisc, changeTeam, reset }
}
