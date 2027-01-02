import { computed, readonly, toRef } from "vue"
import { preferredFourPieceBuffRuntimeInputs, recommendedMainStats } from "@/stores/optimizer"
import type { OptimizerObjectiveMode } from "@core/optimizer-objectives.js"
import { accountSnapshotImportHistoryForOwner, mergeTeammateImportHistories } from "@core/account-import/index.js"
import { enkaImportHistoryForOwner } from "@core/enka-import/import-plan.js"
import { useDiscRestrictions, type InventoryDisc, type RestrictionAction } from "./useDiscRestrictions"
import type { WorkbenchSession } from "./workbenchLifecycle"
import type { WorkbenchComparison } from "./useWorkbenchComparison"

// 按需读取原状态，避免解构 Pinia 时把切换前的值留在分区里。
function readFields<T extends object, K extends keyof T>(source: T, ...keys: K[]): Readonly<Pick<T, K>> {
  const fields = {} as Pick<T, K>
  for (const key of keys) {
    Object.defineProperty(fields, key, { enumerable: true, get: () => source[key] })
  }
  return fields
}

// 目录根对象在加载时已 markRaw。只展开根，嵌套数据和 Map 由 Vue 按需只读代理。
function catalogView<T extends object>(get: () => T | null) {
  return computed(() => {
    const value = get()
    return value && readonly({ ...value })
  })
}

export function createSetupPanel(session: WorkbenchSession, comparison: WorkbenchComparison) {
  const { catalogStore, buildStore, optimizerStore, inventoryReady, inventoryStore, accountStore, selectedAgent } = session.context
  function profileLevel<K extends "agentLevel" | "coreSkillLevel" | "wEngineLevel" | "wEngineModificationLevel">(key: K) {
    return computed({
      get: () => buildStore[key],
      set(value: (typeof buildStore)[K]) {
        if (value === buildStore[key]) return
        buildStore[key] = value
        // 自定义计算只保存面板输入，角色和音擎等级仍属于配装。
        if (session.context.isCustomPanelMode.value) void buildStore.persist().catch(() => undefined)
      },
    })
  }
  const importedAgentIds = computed(() => {
    const store = inventoryStore.store
    const owner = accountStore.currentOwnerId
    if (!inventoryReady.value || !store || !owner) return []
    const enka = enkaImportHistoryForOwner(store, owner)
    const account = accountSnapshotImportHistoryForOwner(store, owner)
    return Object.keys(mergeTeammateImportHistories(enka?.byAgent ?? {}, account?.byAgent ?? {}))
  })

  return {
    ...readFields(session, "activeCalcResult", "buffContextReady", "buffContextError", "retryWorkbench", "selectAgent"),
    teammateSources: readonly(session.buffs.teammateSources), applyBuffs: session.buffs.applyBuffs,
    ...readFields(session.calculation, "displayedLuminescenceEvent", "isPureLuminescenceMode", "luminescenceParametersValid",
      "saveCalculationConfig", "saveCalculationAndTargetConfig", "updateLuminescenceParameters"),
    ...readFields(comparison, "anomalySourceSnapshotForAgent", "isLuminescenceScore"),
    selectedAgent: readonly(selectedAgent), importedAgentIds,
    directory: readonly({
      meta: catalogView(() => catalogStore.meta),
      displayAgents: toRef(catalogStore, "displayAgents"),
      displayWEngines: toRef(catalogStore, "displayWEngines"),
      displayDriveDiscSets: toRef(catalogStore, "displayDriveDiscSets"),
      combatBuffs: toRef(catalogStore, "combatBuffs"),
    }),
    selection: readonly(readFields(buildStore, "agentId", "cinemaLevel", "potentialLevel", "wEngineId", "skillLevels",
      "damageConfig", "targetConfig", "addedBuffs", "runtimeInputs", "buffPickerState")),
    optimizerBusy: computed(() => optimizerStore.isBusy),
    activeBuffIds: computed(() => buildStore.activeBuffIds(catalogStore.meta)),
    defaultBuffIds: computed(() => buildStore.defaultBuffIds(catalogStore.meta)),
    // 只有这四个数值控件直接双向绑定。影画、潜能和换音擎仍走各自的联动操作。
    agentLevel: profileLevel("agentLevel"),
    coreSkillLevel: profileLevel("coreSkillLevel"),
    wEngineLevel: profileLevel("wEngineLevel"),
    wEngineModificationLevel: profileLevel("wEngineModificationLevel"),
    setCinemaLevel: (level: number) => buildStore.setCinemaLevel(level, catalogStore.meta),
    setPotentialLevel: (level: number) => buildStore.setPotentialLevel(level, catalogStore.meta),
    selectWEngine: (id: string) => buildStore.selectWEngine(id, catalogStore.meta),
  }
}

export function createOptimizerPanel(session: WorkbenchSession, comparison: WorkbenchComparison) {
  const { catalogStore, buildStore, optimizerStore, selectedAgent, optimizerReady, buildScope, inventoryStore } = session.context
  return {
    priorityResolutionContext: readonly(session.optimization.priorityResolutionContext),
    ...readFields(session.optimization, "hasUnresolvedPriorityRules", "isPriorityObjectiveMode",
      "canTriggerOptimization", "optimizerBlockedReason", "optimizerInventoryStale", "optimizerResultsAreStale", "optimizerNeedsRerun"),
    selectedAgent: readonly(selectedAgent), optimizerReady, buildScope: readonly(buildScope),
    activeOutOfCombat: session.activeOutOfCombat,
    workbenchObjectiveDisplay: comparison.workbenchObjectiveDisplay,
    directory: readonly({
      meta: catalogView(() => catalogStore.meta),
      displayDriveDiscSets: toRef(catalogStore, "displayDriveDiscSets"),
    }),
    optimizerRecommendations: computed(() => ({
      mainStatLimits: recommendedMainStats(selectedAgent.value),
      fourPieceBuffRuntimeInputs: preferredFourPieceBuffRuntimeInputs(selectedAgent.value, catalogStore.catalog),
    })),
    selection: readonly(readFields(buildStore, "agentId", "discMode")),
    optimizer: readonly(readFields(optimizerStore, "error", "restoredResultsSavedAt", "fourPieceSetIds", "twoPieceSetIds",
      "mainStatLimits", "minimums", "minimumExtras", "objectiveMode", "optimizationPriorities", "modalConfig",
      "settings", "status", "progress", "metrics", "isBusy", "resultsAreProvisional")),
    resultCount: computed(() => optimizerStore.resultSchemes.length),
    driveDiscs: computed(() => readonly<InventoryDisc[]>(optimizerReady.value ? inventoryStore.driveDiscs : [])),
    selectFirstResult: () => buildStore.selectOptimizedRank(1),
    cancelOptimization: () => optimizerStore.cancel(),
    setObjectiveMode(mode: OptimizerObjectiveMode) {
      optimizerStore.setObjectiveMode(mode, selectedAgent.value, buildStore.agentId)
      if (mode === "damage") optimizerStore.clearUnresolvedPriorityError()
    },
    applySettings: (settings: object) => optimizerStore.applyAdvancedSettings(settings, buildStore.agentId),
    setFourPieceSets: (ids: string[]) => optimizerStore.setFourPieceSets(ids, buildStore.agentId),
    setTwoPieceSets: (ids: string[]) => optimizerStore.setTwoPieceSetIds(ids, buildStore.agentId),
  }
}

export function createDiscsPanel(session: WorkbenchSession, comparison: WorkbenchComparison) {
  const { catalogStore, buildStore, optimizerStore, appConfigStore, inventoryStore, selectedAgent,
    inventoryReady, inventoryLoadError, accountScope, buildScope } = session.context
  const { selectedDriveDiscs } = session.calculation
  const saveLoadout: typeof inventoryStore.saveLoadout = (draft, options) => inventoryStore.saveLoadout(draft, options)
  return {
    ...readFields(session, "inventoryUnavailable", "retryWorkbench"),
    selectedOptimizedScheme: readonly(session.calculation.selectedOptimizedScheme),
    currentAgentLoadouts: readonly(session.calculation.currentAgentLoadouts),
    selectedLoadout: readonly(session.calculation.selectedLoadout),
    driveDiscAnalysisInput: readonly(session.calculation.driveDiscAnalysisInput),
    priorityResolutionContext: readonly(session.optimization.priorityResolutionContext),
    topOptimizedResultSchemes: readonly(session.optimization.topOptimizedResultSchemes),
    ...readFields(session.optimization,
      "optimizerInventoryStale", "optimizerResultsAreStale", "optimizerNeedsRerun"),
    ...readFields(comparison, "showOptimizerComparison", "isLuminescenceScore", "unifiedDisplayScore", "optimalComparison",
      "workbenchObjectiveDisplay", "showDriveDiscComparisonPercentage", "optimizerReferenceScore", "canOpenOptimizerComparison",
      "manualComparisonSnapshot", "driveDiscSetName", "equippedSetCompositionText", "hasActiveEquippedSetEffects"),
    manualDiscsForComparison: readonly(comparison.manualDiscsForComparison),
    selectedAgent: readonly(selectedAgent), selectedDriveDiscs: readonly(selectedDriveDiscs), inventoryReady, inventoryLoadError,
    accountScope: readonly(accountScope), buildScope: readonly(buildScope),
    directory: readonly({
      catalog: catalogView(() => catalogStore.catalog),
      meta: catalogView(() => catalogStore.meta),
      displayAgents: toRef(catalogStore, "displayAgents"),
      displayDriveDiscSets: toRef(catalogStore, "displayDriveDiscSets"),
    }),
    selection: readonly(readFields(buildStore, "agentId", "discMode", "manualDriveDiscIdsBySlot", "selectedLoadoutId", "selectedOptimizedRank")),
    optimizer: readonly(readFields(optimizerStore, "objectiveMode", "optimizationPriorities", "resultsAreProvisional")),
    scoreSuffix: computed(() => buildStore.result?.damage?.scoreSuffix),
    driveDiscs: computed(() => readonly<InventoryDisc[]>(inventoryReady.value ? inventoryStore.driveDiscs : [])),
    reservationUiEnabled: computed(() => appConfigStore.driveDiscReservationsUiEnabled),
    exclusionUiEnabled: computed(() => appConfigStore.driveDiscReservationsUiEnabled && appConfigStore.driveDiscExclusionsUiEnabled),
    setDiscMode: buildStore.setDiscMode,
    setManualDriveDisc: buildStore.setManualDriveDisc,
    selectLoadout: buildStore.selectLoadout,
    selectOptimizedRank: buildStore.selectOptimizedRank,
    saveLoadout,
    selectSavedLoadout(id: string, owner: string, agent: string) {
      if (accountScope.value.ownerId === owner && buildStore.agentId === agent
        && inventoryStore.store?.currentOwnerId === owner) buildStore.selectLoadout(id)
    },
    // 分区切走时解除冲突确认与监听，不能在页面创建时提前挂载。
    useRestrictions(onApplied: (action: RestrictionAction) => void, onError: (message: string) => void) {
      return useDiscRestrictions(session.context, selectedDriveDiscs, onApplied, onError)
    },
  }
}

export type SetupPanel = ReturnType<typeof createSetupPanel>
export type OptimizerPanel = ReturnType<typeof createOptimizerPanel>
export type DiscsPanel = ReturnType<typeof createDiscsPanel>
