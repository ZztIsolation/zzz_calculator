import type { WorkbenchContext } from "./workbenchContext"
import type { DamageEvent, EquippedDisc, RuntimeInputs } from "@/types/calculation"
import { buildCalculationInput } from "@/calculation/buildInput"
import { calculationInputFingerprint } from "@/calculation/inputFingerprint"
import { computed, nextTick, readonly, ref, watch } from "vue"
import { activeDriveDisc4pcRuntimeInputs } from "@/calculation/driveDiscBuffs"
import { readOptimizerSettingsForAgent, readValidOptimizerResults } from "@/stores/optimizer"
import { calculateOutOfCombatPanel } from "@core/calculator-core.js"
import { isLuminescenceSettlement } from "@core/luminescence.js"
import { resolveLuminescenceParameters } from "@/utils/luminescenceParameters"

export function useWorkbenchCalculation(context: WorkbenchContext) {
  const {
    catalogStore, accountStore, buildStore, inventoryStore, optimizerStore, customPanelStore,
    selectedAgent, catalogFingerprint, isCustomPanelMode, buildReady, inventoryReady, hasBoundInventory,
  } = context
  const selectedOptimizedScheme = computed(() => optimizerStore.selectedResult(buildStore.selectedOptimizedRank))
  const currentAgentLoadouts = computed(() => (
    inventoryReady.value ? inventoryStore.loadoutsForAgent(buildStore.agentId) : []
  ))
  const selectedLoadout = computed(() => currentAgentLoadouts.value
    .find((item: any) => item.id === buildStore.selectedLoadoutId))
  const selectedDriveDiscs = computed(() => {
    if (!inventoryReady.value) return []
    return inventoryStore.calculatorDriveDiscs({
      mode: buildStore.discMode,
      idsBySlot: buildStore.manualDriveDiscIdsBySlot,
      loadoutId: selectedLoadout.value?.id ?? "",
      agentId: buildStore.agentId,
      optimizedDriveDiscs: selectedOptimizedScheme.value?.driveDiscs ?? [],
    })
  })
  const effectiveOptimizerSettings = computed(() => {
    if (!catalogStore.catalog) return {}
    if (buildStore.agentId && optimizerStore.activeAgentId === buildStore.agentId) {
      return optimizerStore.settings
    }
    return readOptimizerSettingsForAgent(selectedAgent.value, catalogStore.catalog)
  })
  const equippedDiscsForCustomImport = computed(() => {
    if (!inventoryReady.value) return []
    if (!isCustomPanelMode.value || buildStore.discMode !== "optimized") {
      return selectedDriveDiscs.value
    }
    const ownerId = String(inventoryStore.store?.currentOwnerId ?? accountStore.currentOwnerId ?? "default")
    const memoryAligned = optimizerStore.completedOwnerId === ownerId
      && optimizerStore.completedAgentId === buildStore.agentId
      && Boolean(selectedOptimizedScheme.value)
    if (memoryAligned) return selectedDriveDiscs.value
    const saved = readValidOptimizerResults(ownerId, buildStore.agentId, inventoryStore.driveDiscs, catalogFingerprint.value)
    const scheme = saved?.schemes.find(item => Number(item.rank) === Number(buildStore.selectedOptimizedRank))
      ?? saved?.schemes[0]
    if (scheme?.driveDiscs?.length) {
      return inventoryStore.calculatorDriveDiscs({
        mode: "optimized",
        idsBySlot: buildStore.manualDriveDiscIdsBySlot,
        loadoutId: "",
        agentId: buildStore.agentId,
        optimizedDriveDiscs: scheme.driveDiscs,
      })
    }
    // 缓存优化结果缺失或已失效时回退到自选配装，避免自定义面板模式下导入入口消失。
    return inventoryStore.calculatorDriveDiscs({
      mode: "manual",
      idsBySlot: buildStore.manualDriveDiscIdsBySlot,
      loadoutId: "",
      agentId: buildStore.agentId,
      optimizedDriveDiscs: [],
    })
  })

  // 自定义面板和优化器都从不带盘的战斗输入开始，各自再应用套装与主词条。
  function prepare(driveDiscs: EquippedDisc[], runtimeInputs: RuntimeInputs = {}) {
    const { catalog, meta } = catalogStore
    if (!catalog || !meta || !buildStore.agentId || !buildStore.wEngineId) return null
    try {
      return { input: buildCalculationInput(buildStore, catalog, meta, driveDiscs, runtimeInputs), error: "" }
    } catch (error) {
      return { input: null, error: error instanceof Error ? error.message : String(error) }
    }
  }

  const shared = computed(() => prepare([]))
  const equipped = computed<ReturnType<typeof prepare>>(previous => {
    if (!inventoryReady.value) {
      // 同账号重读期间保留既有计算，真正换号、换人或读取失败时清空。
      return hasBoundInventory.value && previous?.input?.agentId === buildStore.agentId ? previous : null
    }
    const discs = selectedDriveDiscs.value
    const overrides = activeDriveDisc4pcRuntimeInputs(catalogStore.catalog, discs, effectiveOptimizerSettings.value)
    return prepare(discs, overrides)
  })
  const driveDiscAnalysisInput = computed(() => equipped.value?.input ?? null)

  function optimizerInput(ownerId = inventoryStore.store?.currentOwnerId ?? accountStore.currentOwnerId ?? "default") {
    const prepared = shared.value
    if (!prepared?.input) throw new Error(prepared?.error || "当前配装尚未就绪。")
    return { ...prepared.input, ownerId }
  }

  async function importEquippedToCustomPanel() {
    const discs = equippedDiscsForCustomImport.value
    const { catalog, meta } = catalogStore
    if (!catalog || !meta || !inventoryReady.value || !discs.length) return false
    const input = buildCalculationInput(buildStore, catalog, meta, discs)
    const out = calculateOutOfCombatPanel(catalog, input)
    const runtimeInputs = activeDriveDisc4pcRuntimeInputs(catalog, discs, effectiveOptimizerSettings.value)
    await customPanelStore.importFromEquipped(out.panel, discs, runtimeInputs)
    return true
  }

  const activeLuminescenceEvent = computed(() => (buildStore.damageConfig.events ?? [])
    .find((event): event is DamageEvent => event.kind !== "skillGroup" && isLuminescenceSettlement(event)) ?? null)
  const luminescenceDraftPatch = ref<Record<string, unknown> | null>(null)
  const activeLuminescenceSourceKey = computed(() => {
    const event = activeLuminescenceEvent.value
    if (!event) return ""
    return `${accountStore.currentOwnerId}|${buildStore.agentId}|${String(event.id ?? "")}|${JSON.stringify(event.teammateAttack)}|${JSON.stringify(event.luminescenceDamageSharePct)}`
  })
  watch(activeLuminescenceSourceKey, () => {
    luminescenceDraftPatch.value = null
  })
  const displayedLuminescenceEvent = computed(() => {
    if (!activeLuminescenceEvent.value) return null
    return readonly(luminescenceDraftPatch.value
      ? { ...activeLuminescenceEvent.value, ...luminescenceDraftPatch.value }
      : activeLuminescenceEvent.value)
  })
  const isPureLuminescenceMode = computed(() => Boolean(
    activeLuminescenceEvent.value
    && (buildStore.damageConfig.events?.length ?? 0) === 1,
  ))
  const luminescenceParametersValid = computed(() => !displayedLuminescenceEvent.value
    || resolveLuminescenceParameters(displayedLuminescenceEvent.value).valid)

  function saveCalculationConfig(config: any) {
    luminescenceDraftPatch.value = null
    buildStore.setDamageConfig(config, selectedAgent.value)
  }

  async function saveCalculationAndTargetConfig(payload: { damageConfig: any, targetConfig?: any, detachBoss?: boolean }) {
    await buildStore.applyCalculationAndTargetConfig(payload, selectedAgent.value, catalogStore.meta)
    luminescenceDraftPatch.value = null
  }

  function updateLuminescenceParameters(patch: Record<string, unknown>) {
    const current = activeLuminescenceEvent.value
    if (!current || optimizerStore.isBusy) return
    const nextCandidate = {
      ...current,
      ...(luminescenceDraftPatch.value ?? {}),
      ...patch,
    }
    const nextResolved = resolveLuminescenceParameters(nextCandidate)
    if (!nextResolved.valid) {
      luminescenceDraftPatch.value = {
        ...(luminescenceDraftPatch.value ?? {}),
        ...patch,
      }
      return
    }
    const events = [...(buildStore.damageConfig.events ?? [])]
    const index = events.findIndex((event: any) => event === current
      || (event?.id === current?.id && isLuminescenceSettlement(event)))
    if (index < 0) return
    if (luminescenceDraftPatch.value) {
      events[index] = { ...events[index], ...luminescenceDraftPatch.value }
    }
    luminescenceDraftPatch.value = null
    events[index] = { ...events[index], ...patch }
    buildStore.setDamageConfig({
      ...buildStore.damageConfig,
      events,
    }, selectedAgent.value)
  }

  // 比较实际进入计算的数据。仓库备注、未启用的队友技能等编辑不触发重算。
  const calculation = computed(() => {
    if (!buildReady.value) return null
    const custom = isCustomPanelMode.value
    const prepared = custom ? shared.value : equipped.value
    if (!prepared) return null
    return {
      ...prepared,
      ownerId: accountStore.currentOwnerId ?? "default",
      custom,
      luminescenceValid: !custom || luminescenceParametersValid.value,
    }
  })

  let pendingSave: Promise<void> | undefined
  async function waitForSave() {
    await nextTick()
    await pendingSave
  }

  function recalculate() {
    pendingSave = undefined
    const current = calculation.value
    const catalog = catalogStore.catalog
    if (!current || !catalog) return
    if (!current.input) {
      if (current.custom) customPanelStore.error = current.error
      else buildStore.error = current.error
      return
    }
    if (current.custom) {
      void customPanelStore.loadForContext(current.ownerId, current.input.agentId, catalog, current.input, {
        luminescenceValid: current.luminescenceValid,
      })
      return
    }
    try {
      buildStore.calculate(catalog, current.input)
      pendingSave = buildStore.persist()
      // 单次编辑的失败由配装状态显示，初始化过程还需等待同一笔保存。
      void pendingSave.catch(() => undefined)
    } catch (error) {
      buildStore.error = error instanceof Error ? error.message : String(error)
    }
  }

  const inputFingerprint = computed(() => {
    const input = calculation.value?.input
    return input ? calculationInputFingerprint(input, "workbench") : null
  })
  // 一轮更新内换人又切回时，输入数值可能未变，但已清空的结果和保存任务都要重建。
  watch([
    inputFingerprint,
    context.buildScope,
    () => calculation.value?.custom,
    () => calculation.value?.luminescenceValid,
    () => calculation.value?.error,
    () => catalogStore.catalog,
  ], recalculate)

  return {
    selectedOptimizedScheme,
    currentAgentLoadouts,
    selectedLoadout,
    selectedDriveDiscs,
    equippedDiscsForCustomImport,
    driveDiscAnalysisInput,
    displayedLuminescenceEvent,
    isPureLuminescenceMode,
    luminescenceParametersValid,
    saveCalculationConfig,
    saveCalculationAndTargetConfig,
    updateLuminescenceParameters,
    importEquippedToCustomPanel,
    optimizerInput,
    waitForSave,
  }
}
