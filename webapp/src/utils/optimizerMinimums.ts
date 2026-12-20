import { isPercentPanelStat } from "@core/panelStats.js"
import { statLabel } from "@core/shared-combat.js"

function field(key: string, group: string, precision: number, step: number, specialty = "") {
  return { key, label: statLabel(key), group, precision, step, specialty, percentage: isPercentPanelStat(key) }
}

export const minimumStats = [
  field("hp", "基础", 0, 100),
  field("atk", "基础", 0, 50),
  field("def", "基础", 0, 50),
  field("impact", "基础", 1, 1),
  field("critRate", "暴击与穿透", 1, 1),
  field("critDmg", "暴击与穿透", 1, 1),
  field("penFlat", "暴击与穿透", 0, 1),
  field("penRatio", "暴击与穿透", 1, 1),
  field("anomalyProficiency", "异常与能量", 0, 10),
  field("anomalyMastery", "异常与能量", 0, 1),
  field("energyRegen", "异常与能量", 2, 0.01),
  field("sheerForce", "命破", 1, 10, "rupture"),
  field("lacerationDmg", "锋御", 1, 1, "armorer"),
]

export const minimumByKey = new Map(minimumStats.map(item => [item.key, item]))

const fallback: Record<string, string[]> = {
  attack: ["atk", "critRate", "critDmg", "penRatio"],
  anomaly: ["atk", "anomalyProficiency", "anomalyMastery", "penRatio"],
  stun: ["impact", "atk", "critRate", "critDmg"],
  rupture: ["hp", "sheerForce", "critRate", "critDmg"],
  armorer: ["def", "critRate", "lacerationDmg", "critDmg"],
}

export function minimumChoices(agent?: { specialty?: string, importantPanelStats?: string[] }) {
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
