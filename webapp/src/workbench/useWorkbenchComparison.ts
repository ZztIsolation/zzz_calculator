import type { AnomalySourceSnapshot, EquippedDisc } from "@/types/calculation"
import { buildCalculationInput } from "@/calculation/buildInput"
import type { WorkbenchSession } from "./workbenchLifecycle"
import { activeDriveDisc4pcRuntimeInputs } from "@/calculation/driveDiscBuffs"
import { computed, readonly, ref } from "vue"
import { resolveDriveDiscDisplaySetName } from "@core/inventory-model.js"
import { labelOf } from "@/utils/format"
import { savedAnomalySourceSnapshotForAgent } from "@/stores/build"
import { savedCustomAnomalySourceSnapshotForAgent } from "@/stores/custom-panel"
import { calculateOutOfCombatPanel } from "@core/calculator-core.js"
import { evaluateOptimalComparison } from "@/utils/optimalComparison"
import { evaluateWorkbenchObjectiveDisplay } from "@/utils/optimizerObjectives"

export function useWorkbenchComparison(session: WorkbenchSession) {
  const showOptimizerComparison = ref(false)
  const {
    catalogStore, accountStore, inventoryStore, buildStore, customPanelStore, optimizerStore,
    selectedAgent, catalogFingerprint, isCustomPanelMode, inventoryReady,
  } = session.context
  const { activeCalcResult, activeOutOfCombat } = session
  const { selectedOptimizedScheme, selectedDriveDiscs } = session.calculation
  const {
    priorityResolutionContext, topOptimizedResultSchemes, optimizerInventoryStale,
    optimizerCalculationStale, optimizerResultsAreStale,
  } = session.optimization

  const isLuminescenceScore = computed(() => ["luminescenceTeamScore", "luminescenceScore"]
    .includes(String(activeCalcResult.value?.damage?.objectiveKind ?? "")))

  function anomalySourceSnapshotForAgent(agentId: string) {
    const custom = isCustomPanelMode.value
    let snapshot: AnomalySourceSnapshot | null
    if (agentId === buildStore.agentId) {
      snapshot = custom ? customPanelStore.lastAnomalySourceSnapshot : buildStore.lastAnomalySourceSnapshot
    } else {
      snapshot = custom
        ? savedCustomAnomalySourceSnapshotForAgent(String(accountStore.currentOwnerId ?? "default"), agentId)
        : savedAnomalySourceSnapshotForAgent(agentId)
    }
    return snapshot && readonly(snapshot)
  }

  const currentDriveDiscScore = computed<number | null>(() => {
    const damage = activeCalcResult.value?.damage
    if (!damage) return null
    const value = isLuminescenceScore.value
      ? damage.score ?? damage.finalDamage ?? damage.totalFinalDamage
      : damage.totalFinalDamage ?? damage.finalDamage
    const numeric = Number(value)
    return Number.isFinite(numeric) && numeric > 0 ? numeric : null
  })
  const unifiedDisplayScore = computed<number | null>(() => {
    if (buildStore.discMode === "optimized") {
      const schemeScore = Number(selectedOptimizedScheme.value?.score)
      if (Number.isFinite(schemeScore) && schemeScore > 0) return schemeScore
    }
    return currentDriveDiscScore.value
  })
  const optimalComparisonContextValid = computed(() => Boolean(
    inventoryReady.value
    && !catalogStore.error
    && catalogFingerprint.value
    && optimizerStore.completedOwnerId === accountStore.currentOwnerId
    && optimizerStore.completedAgentId === buildStore.agentId
    && optimizerStore.catalogFingerprint === catalogFingerprint.value
    && optimizerCalculationStale.value !== null
    && !optimizerStore.resultsAreProvisional
    && !optimizerResultsAreStale.value
    && !optimizerInventoryStale.value
    && optimizerStore.completedSettingsFingerprint
    && optimizerStore.completedInventoryFingerprint
    && optimizerStore.completedCalculationInputFingerprint,
  ))
  const bestOptimizedScheme = computed(() => (
    topOptimizedResultSchemes.value.find(scheme => Number(scheme.rank) === 1) ?? null
  ))
  const optimalComparison = computed(() => evaluateOptimalComparison({
    contextValid: optimalComparisonContextValid.value,
    bestScheme: bestOptimizedScheme.value,
    selectedDiscs: selectedDriveDiscs.value,
    selectedScore: unifiedDisplayScore.value,
  }))
  const optimizerReferenceScore = computed<number | null>(() => (
    optimalComparison.value.visible ? optimalComparison.value.referenceScore : null
  ))
  const optimizerSettingsAligned = computed(() => Boolean(
    buildStore.agentId && optimizerStore.activeAgentId === buildStore.agentId,
  ))
  const workbenchObjectiveDisplay = computed(() => evaluateWorkbenchObjectiveDisplay({
    objectiveMode: optimizerSettingsAligned.value ? optimizerStore.objectiveMode : "damage",
    priorities: optimizerSettingsAligned.value ? optimizerStore.optimizationPriorities : [],
    agent: selectedAgent.value,
    meta: catalogStore.meta,
    priorityContext: priorityResolutionContext.value,
    outOfCombatPanel: activeOutOfCombat.value?.panel ?? null,
    currentDamage: unifiedDisplayScore.value,
    referenceScheme: bestOptimizedScheme.value,
    referenceValid: optimalComparisonContextValid.value,
    sameAsReference: optimalComparison.value.sameLoadout,
    isStale: buildStore.discMode === "optimized" && (optimizerResultsAreStale.value || optimizerInventoryStale.value),
    isManualOutsideReference: buildStore.discMode !== "optimized",
    candidateSchemes: topOptimizedResultSchemes.value,
  }))
  const showDriveDiscComparisonPercentage = computed(() => !workbenchObjectiveDisplay.value.active && optimalComparison.value.visible)
  const canOpenOptimizerComparison = computed(() => topOptimizedResultSchemes.value.length > 0 && !optimizerStore.resultsAreProvisional)
  const manualDiscsForComparison = computed(() => {
    if (!showOptimizerComparison.value || !inventoryReady.value) return []
    return inventoryStore.calculatorDriveDiscs({
      mode: "manual",
      idsBySlot: buildStore.manualDriveDiscIdsBySlot,
      loadoutId: "",
      agentId: buildStore.agentId,
      optimizedDriveDiscs: [],
    })
  })

  const manualComparisonSnapshot = computed(() => {
    const empty = { panel: null, score: null, setText: "" }
    const discs = manualDiscsForComparison.value
    const { catalog, meta } = catalogStore
    if (!discs.length || !catalog || !meta) return empty
    try {
      const overrides = activeDriveDisc4pcRuntimeInputs(catalog, discs, optimizerStore.settings)
      const input = buildCalculationInput(buildStore, catalog, meta, discs, overrides)
      const { panel } = calculateOutOfCombatPanel(catalog, input)
      const score = buildStore.discMode === "manual" ? currentDriveDiscScore.value : null
      return { panel, score, setText: setSummary(discs) || "散件" }
    } catch {
      return empty
    }
  })

  function driveDiscSetForDisc(disc: any) {
    const byId = catalogStore.driveDiscSets.find((set: any) => set.id === disc?.setId)
    if (byId) {
      return byId
    }
    const setName = String(disc?.setName ?? "").trim()
    const byName = setName
      ? catalogStore.driveDiscSets.find((set: any) => labelOf(set) === setName || set?.name?.zhCN === setName || set?.name?.en === setName)
      : null
    if (byName) {
      return byName
    }
    return {
      id: String(disc?.setId ?? ""),
      name: { zhCN: setName || String(disc?.setId ?? "未知套装") },
      images: {},
    }
  }

  function driveDiscSetName(disc: any) {
    return resolveDriveDiscDisplaySetName(disc, labelOf(driveDiscSetForDisc(disc)))
  }

  function setSummary(discs: EquippedDisc[]) {
    const counts = new Map<string, { name: string, count: number }>()
    for (const disc of discs) {
      const set = driveDiscSetForDisc(disc)
      const id = String(set?.id || disc?.setId || "")
      if (!id) continue
      const name = driveDiscSetName(disc)
      const existing = counts.get(id)
      if (existing) existing.count += 1
      else counts.set(id, { name, count: 1 })
    }
    const activeParts = [...counts.values()]
      .filter(item => item.count >= 2)
      .sort((left, right) => right.count - left.count)
      .map(item => `${item.name} ${item.count >= 4 ? "4" : "2"}`)
    return activeParts.join(" + ")
  }

  const equippedSets = computed(() => setSummary(selectedDriveDiscs.value))
  const hasActiveEquippedSetEffects = computed(() => Boolean(equippedSets.value))
  const equippedSetCompositionText = computed(() => equippedSets.value
    || (selectedDriveDiscs.value.length ? "未凑齐套装效果" : "点击下方槽位选择驱动盘"))

  return {
    showOptimizerComparison, anomalySourceSnapshotForAgent, isLuminescenceScore, unifiedDisplayScore, optimalComparison,
    workbenchObjectiveDisplay: readonly(workbenchObjectiveDisplay), showDriveDiscComparisonPercentage, optimizerReferenceScore,
    canOpenOptimizerComparison, manualDiscsForComparison, manualComparisonSnapshot,
    driveDiscSetName, equippedSetCompositionText, hasActiveEquippedSetEffects,
  }
}

export type WorkbenchComparison = ReturnType<typeof useWorkbenchComparison>
