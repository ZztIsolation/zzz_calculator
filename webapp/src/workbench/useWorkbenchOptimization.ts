import type { WorkerResultRow } from "@/workers/optimizerProtocolTypes"
import type { WorkbenchContext } from "./workbenchContext"
import type { useWorkbenchCalculation } from "./useWorkbenchCalculation"
import { RESULT_LIMIT } from "@core/optimizer-ranking.js"
import { computed, onBeforeUnmount, ref, watch } from "vue"
import { findUnresolvedPriorityRules } from "@core/optimizer-objectives.js"

export function useWorkbenchOptimization(
  context: WorkbenchContext,
  calculation: ReturnType<typeof useWorkbenchCalculation>,
) {
  const {
    catalogStore, accountStore, inventoryStore, buildStore, optimizerStore, catalogFingerprint,
    selectedAgent, isCustomPanelMode, inventoryReady, optimizerReady,
  } = context
  const { selectedDriveDiscs, luminescenceParametersValid, optimizerInput } = calculation
  let disposed = false
  let optimizationRequest = 0

  // 缓存失效时静默预览自选，保留重新优化入口。
  const optimizedResultsExpired = ref(false)

  watch(context.buildScope, () => {
    optimizedResultsExpired.value = false
    optimizationRequest++
    optimizerStore.reset()
  }, { flush: "sync" })
  watch(isCustomPanelMode, custom => {
    if (!custom) return
    optimizationRequest++
    if (optimizerStore.isBusy) optimizerStore.cancel()
  }, { flush: "sync" })
  onBeforeUnmount(() => {
    disposed = true
    optimizationRequest++
    // 离页时结束运行中的任务，保留已完成的方案供返回时使用。
    if (optimizerStore.isBusy) optimizerStore.reset()
  })

  const activeBuffIdsForPanel = computed(() => buildStore.activeBuffIds(catalogStore.meta, catalogStore.catalog, selectedDriveDiscs.value))
  const priorityResolutionContext = computed(() => ({
    agent: selectedAgent.value,
    coreSkillLevel: String(buildStore.coreSkillLevel ?? ""),
    cinemaLevel: Number(buildStore.cinemaLevel ?? 0),
    potentialLevel: Number(buildStore.potentialLevel ?? 0),
    skillLevelsByCategory: buildStore.skillLevels,
    activeBuffIds: activeBuffIdsForPanel.value,
    runtimeInputs: buildStore.runtimeInputs,
  }))
  const isPriorityObjectiveMode = computed(() => optimizerStore.objectiveMode === "priority")
  const hasUnresolvedPriorityRules = computed(() => isPriorityObjectiveMode.value
    && findUnresolvedPriorityRules(optimizerStore.optimizationPriorities, priorityResolutionContext.value).length > 0)
  const optimizerBlockedReason = computed(() => {
    if (isCustomPanelMode.value) return "请切换到驱动盘配装"
    if (optimizerStore.isBusy) return "优化正在进行"
    if (!buildStore.agentId) return "请先选择角色"
    if (!buildStore.wEngineId) return "请先选择音擎"
    if (!optimizerStore.fourPieceSetIds.length) return "请至少选择一套限定 4 件套后开始优化"
    if (hasUnresolvedPriorityRules.value) return "动态优化目标已失效，请打开优化条件修正或切换为伤害优先"
    if (!optimizerReady.value) return "库存或工作台资料尚未就绪"
    return ""
  })

  const canTriggerOptimization = computed(() => !optimizerBlockedReason.value)

  const topOptimizedResultSchemes = computed<WorkerResultRow[]>(() => optimizerStore.resultSchemes.slice(0, RESULT_LIMIT))
  watch(topOptimizedResultSchemes, schemes => {
    // 换人时旧榜先清空。库存还未返回时，保留存档选中的排名。
    if (isCustomPanelMode.value || !inventoryReady.value) return
    const values = schemes.map(scheme => Number(scheme.rank))
    if (!values.length) {
      buildStore.selectedOptimizedRank = 0
      return
    }
    if (!values.includes(Number(buildStore.selectedOptimizedRank))) {
      buildStore.selectedOptimizedRank = values[0]!
    }
  }, { immediate: true })

  function restoreOptimizerResults() {
    if (disposed || isCustomPanelMode.value) return
    if (!catalogStore.catalog || !inventoryReady.value || !inventoryStore.store || optimizerStore.isBusy) return
    const ownerId = String(inventoryStore.store?.currentOwnerId ?? accountStore.currentOwnerId ?? "default")
    const restored = optimizerStore.restoreSavedResults(
      ownerId, buildStore.agentId, inventoryStore.driveDiscs, catalogFingerprint.value,
    )
    if (restored && !optimizerStore.selectedResult(buildStore.selectedOptimizedRank) && optimizerStore.resultSchemes.length) {
      // Repair the rank without switching the user's current disc source.
      buildStore.selectedOptimizedRank = Number(optimizerStore.resultSchemes[0].rank)
    }
    if (restored || optimizerStore.resultSchemes.length) {
      optimizedResultsExpired.value = false
      return
    }
    if (buildStore.discMode === "optimized") {
      buildStore.previewManualDiscs()
      optimizedResultsExpired.value = true
    } else {
      buildStore.selectedOptimizedRank = 0
    }
  }

  const optimizerInventoryStale = computed(() => optimizerStore.inventoryRestrictionsChanged(
    inventoryStore.store,
    inventoryStore.store?.currentOwnerId ?? "default",
    buildStore.agentId,
  ))

  const optimizerCalculationStale = computed<boolean | null>(() => {
    if (!catalogStore.catalog || !catalogStore.meta || !buildStore.agentId || !buildStore.wEngineId) {
      return null
    }
    try {
      return optimizerStore.calculationInputChanged(optimizerInput())
    } catch {
      return null
    }
  })
  const optimizerResultsAreStale = computed(() => optimizerStore.resultsAreStale || optimizerCalculationStale.value === true)

  const optimizerNeedsRerun = computed(() => Boolean(
    optimizedResultsExpired.value
    || optimizerResultsAreStale.value
    || optimizerInventoryStale.value
    || optimizerStore.error,
  ))

  async function runOptimization() {
    if (disposed || !canTriggerOptimization.value) return
    const request = ++optimizationRequest
    const scope = context.buildScope.value
    const isCurrent = () => !disposed && !isCustomPanelMode.value && request === optimizationRequest
      && scope === context.buildScope.value
    optimizerStore.setCatalogFingerprint(catalogFingerprint.value)
    try {
      const loaded = await inventoryStore.load()
      if (loaded === "failed" || loaded === "superseded" || inventoryStore.error
        || inventoryStore.store?.currentOwnerId !== scope.ownerId) throw new Error("库存加载失败，请重试。")
    } catch (error) {
      if (isCurrent()) optimizerStore.failBeforeRun(error instanceof Error ? error.message : String(error), optimizerStore.settings)
      return
    }
    if (!isCurrent()) return
    const ownerId = inventoryStore.store?.currentOwnerId ?? accountStore.currentOwnerId ?? "default"
    const owner = (inventoryStore.store?.owners ?? accountStore.owners ?? []).find((item: any) => item.id === ownerId)
    if (!luminescenceParametersValid.value) {
      optimizerStore.failBeforeRun(
        "请先填写有效的队友初始攻击力和耀变伤害占比。",
        optimizerStore.settings,
      )
      return
    }
    // 读库期间用户可能修改条件。按最新条件复核，沿用按钮给出的原因。
    if (optimizerBlockedReason.value) {
      optimizerStore.failBeforeRun(optimizerBlockedReason.value, optimizerStore.settings,
        hasUnresolvedPriorityRules.value ? "unresolved-priority" : null)
      return
    }
    if (!catalogStore.catalog || !catalogStore.meta) return
    let input
    try {
      input = optimizerInput(ownerId)
    } catch (error) {
      optimizerStore.failBeforeRun(error instanceof Error ? error.message : String(error), optimizerStore.settings)
      return
    }
    if (!inventoryStore.driveDiscs.length) {
      const inputWithSettings = optimizerStore.inputWithSettings(input, inventoryStore.store)
      const ownerLabel = String(owner?.label ?? "").trim()
      optimizerStore.failBeforeRun(
        `当前账号${ownerLabel ? `「${ownerLabel}」` : ""}没有可用于优化的驱动盘。请先到驱动盘页导入，或切换到包含驱动盘的账号。`,
        inputWithSettings.settings,
      )
      return
    }
    await optimizerStore.run(catalogStore.catalog, inventoryStore.store, input)
    if (isCurrent() && optimizerStore.status === "done" && optimizerStore.resultSchemes[0]) {
      optimizedResultsExpired.value = false
      buildStore.selectOptimizedRank(Number(optimizerStore.resultSchemes[0].rank))
    }
  }

  return {
    activeBuffIdsForPanel,
    priorityResolutionContext,
    hasUnresolvedPriorityRules,
    isPriorityObjectiveMode,
    optimizerNeedsRerun,
    canTriggerOptimization, optimizerBlockedReason,
    topOptimizedResultSchemes,
    optimizerInventoryStale,
    optimizerCalculationStale,
    optimizerResultsAreStale,
    restoreOptimizerResults,
    runOptimization,
  }
}
