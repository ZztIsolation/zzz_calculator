import { describe, expect, it } from "vitest"
import { minimumChoices, minimumStats, minimumSummary } from "./optimizerMinimums"
import { formatPanelValue } from "./panelStats"

describe("optimizer panel limits", () => {
  it("prioritizes each role's stats, skips aggregate bonuses and fills missing fields by specialty", () => {
    expect(minimumChoices({ specialty: "attack", importantPanelStats: ["atk", "critRate", "critDmg", "dmgBonus", "penRatio"] }).recommended)
      .toEqual(["atk", "critRate", "critDmg", "penRatio"])
    expect(minimumChoices({ specialty: "anomaly", importantPanelStats: ["energyRegen", "anomalyProficiency", "atk"] }).recommended)
      .toEqual(["atk", "anomalyProficiency", "anomalyMastery", "energyRegen"])
    expect(minimumChoices({ specialty: "rupture" }).recommended).toEqual(["hp", "sheerForce", "critRate", "critDmg"])
    expect(minimumChoices({ specialty: "armorer" }).recommended).toEqual(["def", "critRate", "lacerationDmg", "critDmg"])
    for (const specialty of ["attack", "anomaly", "stun", "rupture", "armorer"]) {
      const pool = minimumChoices({ specialty }).available.map(item => item.key)
      expect(pool.includes("sheerForce")).toBe(specialty === "rupture")
      expect(pool.includes("lacerationDmg")).toBe(specialty === "armorer")
      expect(pool).toContain("def")
    }
  })

  it("formats the same panel values as the workbench and distinguishes units in the summary", () => {
    expect(formatPanelValue("anomalyMastery", 154.9)).toBe("154")
    expect(formatPanelValue("impact", 110.5)).toBe("110.5")
    expect(formatPanelValue("penRatio", 0.245)).toBe("24.5%")
    expect(minimumStats.filter(item => item.percentage).map(item => item.key)).toEqual(["critRate", "critDmg", "penRatio", "lacerationDmg"])
    expect(minimumSummary({ impact: 110.5, critRate: null, penRatio: 24.5, energyRegen: 1.65 }))
      .toEqual(["冲击力 ≥ 110.5", "穿透率 ≥ 24.5%", "能量自动回复 ≥ 1.65"])
  })
})
