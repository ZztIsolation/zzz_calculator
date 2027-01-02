import { isPercentPanelStat } from "@core/panelStats.js"
import { SUPPORTED_PRIORITY_STATS } from "@core/optimizer-stats.js"
import { statLabel } from "@core/shared-combat.js"

export const minimumStats = SUPPORTED_PRIORITY_STATS.map(({ key, group, precision, step, specialty }) => ({
  key,
  label: statLabel(key),
  group,
  precision,
  step,
  specialty,
  percentage: isPercentPanelStat(key),
}))

export const minimumByKey = new Map(minimumStats.map(item => [item.key, item]))

const fallback: Record<string, string[]> = {
  attack: ["atk", "critRate", "critDmg", "penRatio"],
  anomaly: ["atk", "anomalyProficiency", "anomalyMastery", "penRatio"],
  stun: ["impact", "atk", "critRate", "critDmg"],
  rupture: ["hp", "sheerForce", "critRate", "critDmg"],
  armorer: ["def", "critRate", "lacerationDmg", "critDmg"],
}

export function minimumChoices(agent?: { specialty?: string, importantPanelStats?: readonly string[] }) {
  const specialty = agent?.specialty ?? ""
  const available = minimumStats.filter(item => !item.specialty || item.specialty === specialty)
  const priority = fallback[specialty] ?? fallback.attack
  const important = Array.isArray(agent?.importantPanelStats) ? agent.importantPanelStats : []
  const keys = [...new Set([...important, ...priority])]
    .filter(key => available.some(item => item.key === key)).slice(0, 4)
  // Keep familiar fields in a consistent order while preserving the catalog's choice of stats.
  const recommended = [...new Set([...priority, ...keys])].filter(key => keys.includes(key))
  return { available, recommended }
}

export function cleanMinimumExtras(value: unknown): string[] {
  return Array.isArray(value) ? [...new Set(value.filter(key => minimumByKey.has(key)))] : []
}

export function minimumSummary(minimums: Record<string, number | null>) {
  return minimumStats.flatMap(({ key, label, percentage }) => {
    const value = minimums[key]
    return value == null ? [] : [label + " ≥ " + value + (percentage ? "%" : "")]
  })
}
