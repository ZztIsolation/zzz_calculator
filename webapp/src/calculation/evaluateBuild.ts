import { type AnomalySourceSnapshot, type Catalog, type CalculationInput } from "@/types/calculation"
import { configFingerprint, stableAnomalySnapshot } from "./anomalySnapshot"
import { calculateInCombatPanel, calculateOutOfCombatPanel } from "@core/calculator-core.js"
import { createAnomalySourceSnapshot } from "@core/anomalyRelease.js"

export function evaluateBuild(catalog: Catalog, input: CalculationInput, previousSnapshot: AnomalySourceSnapshot | null) {
  // 单独保留局外面板的原始精度，战斗结果中的面板已做展示精度处理。
  const outOfCombat = calculateOutOfCombatPanel(catalog, input)
  const result = calculateInCombatPanel(catalog, input)
  const anomalySourceSnapshot = createAnomalySourceSnapshot({
    agentId: input.agentId,
    agentLevel: input.agentLevel,
    outOfCombatPanel: result?.outOfCombat?.panel,
    inCombatPanel: result?.inCombat?.panel,
    buffTotals: result?.inCombat?.buffTotals,
    sourceConfigHash: configFingerprint(input),
  })
  return {
    outOfCombat,
    result,
    lastAnomalySourceSnapshot: stableAnomalySnapshot(previousSnapshot, anomalySourceSnapshot).snapshot,
  }
}
