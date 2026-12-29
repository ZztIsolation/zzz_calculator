import { isPercentPanelStat } from "./panelStats.js"

export const SUPPORTED_PRIORITY_STATS = Object.freeze([
    { key: "hp", group: "基础", precision: 0, step: 100, specialty: "" },
    { key: "atk", group: "基础", precision: 0, step: 50, specialty: "" },
    { key: "def", group: "基础", precision: 0, step: 50, specialty: "" },
    { key: "impact", group: "基础", precision: 1, step: 1, specialty: "" },
    { key: "critRate", group: "暴击与穿透", precision: 1, step: 1, specialty: "" },
    { key: "critDmg", group: "暴击与穿透", precision: 1, step: 1, specialty: "" },
    { key: "penFlat", group: "暴击与穿透", precision: 0, step: 1, specialty: "" },
    { key: "penRatio", group: "暴击与穿透", precision: 1, step: 1, specialty: "" },
    { key: "anomalyProficiency", group: "异常与能量", precision: 0, step: 10, specialty: "" },
    { key: "anomalyMastery", group: "异常与能量", precision: 0, step: 1, specialty: "" },
    { key: "energyRegen", group: "异常与能量", precision: 2, step: 0.01, specialty: "" },
    { key: "sheerForce", group: "命破", precision: 1, step: 10, specialty: "rupture" },
    { key: "lacerationDmg", group: "锋御", precision: 1, step: 1, specialty: "armorer" },
])

// Callers supply a finite numeric and their own default unit; only the shared percent scaling lives here.
export function convertOptimizerUnitValue(stat, numeric, percentUnit) {
    return isPercentPanelStat(stat) && (percentUnit === "percent" || Math.abs(numeric) > 1)
        ? numeric / 100
        : numeric
}
