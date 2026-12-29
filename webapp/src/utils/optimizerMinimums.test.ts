import { describe, expect, it } from "vitest"
import {
  isSupportedPriorityStat,
  normalizePriorityTargetValue,
  priorityStatsForAgent,
  SUPPORTED_PRIORITY_STATS as REEXPORTED_PRIORITY_STATS,
} from "@core/optimizer-objectives.js"
import {
  convertOptimizerUnitValue,
  SUPPORTED_PRIORITY_STATS as SHARED_PRIORITY_STATS,
} from "@core/optimizer-stats.js"
import { minimumChoices, minimumStats, minimumSummary } from "./optimizerMinimums"
import { formatPanelValue } from "./panelStats"

const expectedStatRows = [
  { key: "hp", group: "基础", precision: 0, step: 100, specialty: "", percentage: false, label: "生命值" },
  { key: "atk", group: "基础", precision: 0, step: 50, specialty: "", percentage: false, label: "攻击力" },
  { key: "def", group: "基础", precision: 0, step: 50, specialty: "", percentage: false, label: "防御力" },
  { key: "impact", group: "基础", precision: 1, step: 1, specialty: "", percentage: false, label: "冲击力" },
  { key: "critRate", group: "暴击与穿透", precision: 1, step: 1, specialty: "", percentage: true, label: "暴击率" },
  { key: "critDmg", group: "暴击与穿透", precision: 1, step: 1, specialty: "", percentage: true, label: "暴击伤害" },
  { key: "penFlat", group: "暴击与穿透", precision: 0, step: 1, specialty: "", percentage: false, label: "穿透值" },
  { key: "penRatio", group: "暴击与穿透", precision: 1, step: 1, specialty: "", percentage: true, label: "穿透率" },
  { key: "anomalyProficiency", group: "异常与能量", precision: 0, step: 10, specialty: "", percentage: false, label: "异常精通" },
  { key: "anomalyMastery", group: "异常与能量", precision: 0, step: 1, specialty: "", percentage: false, label: "异常掌控" },
  { key: "energyRegen", group: "异常与能量", precision: 2, step: 0.01, specialty: "", percentage: false, label: "能量自动回复" },
  { key: "sheerForce", group: "命破", precision: 1, step: 10, specialty: "rupture", percentage: false, label: "贯穿力" },
  { key: "lacerationDmg", group: "锋御", precision: 1, step: 1, specialty: "armorer", percentage: true, label: "锐暴伤害" },
]
const expectedCoreStatRows = expectedStatRows.map(({ label: _label, percentage: _percentage, ...row }) => row)
const thirteenNoSpecialtyPriorityKeys = expectedStatRows.map(row => row.key)
const elevenGeneralStatKeys = [
  "hp", "atk", "def", "impact", "critRate", "critDmg", "penFlat", "penRatio",
  "anomalyProficiency", "anomalyMastery", "energyRegen",
]

describe("optimizer panel limits", () => {
  it("prioritizes each role's stats, skips aggregate bonuses and fills missing fields by specialty", () => {
    expect(minimumChoices({ specialty: "attack", importantPanelStats: ["atk", "critRate", "critDmg", "dmgBonus", "penRatio"] }).recommended)
      .toEqual(["atk", "critRate", "critDmg", "penRatio"])
    expect(minimumChoices({ specialty: "anomaly", importantPanelStats: ["energyRegen", "anomalyProficiency", "atk"] }).recommended)
      .toEqual(["atk", "anomalyProficiency", "anomalyMastery", "energyRegen"])
    expect(minimumChoices({ specialty: "stun" }).recommended).toEqual(["impact", "atk", "critRate", "critDmg"])
    expect(minimumChoices({ specialty: "rupture" }).recommended).toEqual(["hp", "sheerForce", "critRate", "critDmg"])
    expect(minimumChoices({ specialty: "armorer" }).recommended).toEqual(["def", "critRate", "lacerationDmg", "critDmg"])
    for (const [specialty, expectedSize] of [["attack", 11], ["anomaly", 11], ["stun", 11], ["rupture", 12], ["armorer", 12]] as const) {
      const pool = minimumChoices({ specialty }).available.map(item => item.key)
      expect(pool).toHaveLength(expectedSize)
      expect(pool.includes("sheerForce")).toBe(specialty === "rupture")
      expect(pool.includes("lacerationDmg")).toBe(specialty === "armorer")
      expect(pool).toContain("def")
    }
  })

  it("shares one ordered 13-field definition between core priorities and UI minimums", () => {
    expect(REEXPORTED_PRIORITY_STATS).toBe(SHARED_PRIORITY_STATS)
    expect(SHARED_PRIORITY_STATS).toEqual(expectedCoreStatRows)
    expect(minimumStats).toEqual(expectedStatRows)
  })

  it("opens 13 priority stats without a specialty but only 11 panel minimum fields", () => {
    expect(priorityStatsForAgent(null).map(item => item.key)).toEqual(thirteenNoSpecialtyPriorityKeys)
    expect(priorityStatsForAgent({}).map(item => item.key)).toEqual(thirteenNoSpecialtyPriorityKeys)
    expect(priorityStatsForAgent({ specialty: "attack" }).map(item => item.key)).toEqual(elevenGeneralStatKeys)
    expect(minimumChoices({}).available.map(item => item.key)).toEqual(elevenGeneralStatKeys)
    expect(minimumChoices(undefined).available.map(item => item.key)).toEqual(elevenGeneralStatKeys)
    expect(isSupportedPriorityStat("sheerForce", {})).toBe(true)
    expect(isSupportedPriorityStat("sheerForce", { specialty: "attack" })).toBe(false)
  })

  it("formats the same panel values as the workbench and distinguishes units in the summary", () => {
    expect(formatPanelValue("anomalyMastery", 154.9)).toBe("154")
    expect(formatPanelValue("impact", 110.5)).toBe("110.5")
    expect(formatPanelValue("penRatio", 0.245)).toBe("24.5%")
    expect(minimumStats.filter(item => item.percentage).map(item => item.key)).toEqual(["critRate", "critDmg", "penRatio", "lacerationDmg"])
    expect(minimumSummary({ impact: 110.5, critRate: null, penRatio: 24.5, energyRegen: 1.65 }))
      .toEqual(["冲击力 ≥ 110.5", "穿透率 ≥ 24.5%", "能量自动回复 ≥ 1.65"])
    expect(minimumSummary({ critRate: null, penRatio: 0 })).toEqual(["穿透率 ≥ 0%"])
  })

  it("shares percent scaling without converting absolute panel stats", () => {
    const inputs = [0, 0.1, 0.72, 1, 72, 1.92005]
    expect(inputs.map(value => convertOptimizerUnitValue("penRatio", value, "percent")))
      .toEqual([0, 0.001, 0.0072, 0.01, 0.72, 0.0192005])
    for (const legacyUnit of ["ratio", undefined]) {
      expect(inputs.map(value => convertOptimizerUnitValue("penRatio", value, legacyUnit)))
        .toEqual([0, 0.1, 0.72, 1, 0.72, 0.0192005])
    }
    for (const absoluteStat of ["impact", "anomalyMastery", "energyRegen"]) {
      expect(inputs.map(value => convertOptimizerUnitValue(absoluteStat, value, "percent"))).toEqual(inputs)
    }
  })

  it("keeps priority target validation positive-only and default percent unit explicit", () => {
    for (const invalid of [null, undefined, "", "  ", 0, -0.5, "not-a-number", Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(normalizePriorityTargetValue("penRatio", invalid, "percent")).toBeNull()
      expect(normalizePriorityTargetValue("penRatio", invalid, "ratio")).toBeNull()
    }
    expect([0.1, 0.72, 1, 72, 1.92005].map(value => normalizePriorityTargetValue("penRatio", value)))
      .toEqual([0.001, 0.0072, 0.01, 0.72, 0.0192005])
    expect(normalizePriorityTargetValue("penRatio", "1", "percent")).toBe(0.01)
    expect(normalizePriorityTargetValue("penRatio", true, "percent")).toBe(0.01)
  })
})
