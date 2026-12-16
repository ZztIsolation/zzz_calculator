import { describe, expect, it } from "vitest"
import {
  coverageMaxPercent,
  coverageMinPercent,
  coverageStepPercent,
  coverageToPercent,
  percentToCoverage,
  stripTrailingCoverageText,
} from "@/utils/coveragePercent"

describe("coveragePercent", () => {
  it("converts stored 0-1 decimals and UI 0-100 percentages losslessly", () => {
    const meta = { default: 1, min: 0, max: 1, step: 0.05 }
    expect(coverageToPercent(0)).toBe(0)
    expect(coverageToPercent(0.355)).toBe(35.5)
    expect(coverageToPercent(0.7)).toBe(70)
    expect(coverageToPercent(1)).toBe(100)
    expect(coverageMinPercent(meta)).toBe(0)
    expect(coverageMaxPercent(meta)).toBe(100)
    expect(coverageStepPercent(meta)).toBe(5)

    expect(percentToCoverage(70, meta)).toBe(0.7)
    expect(percentToCoverage(35.5, meta)).toBe(0.355)
    expect(percentToCoverage(150, meta)).toBe(1)
    expect(percentToCoverage(-10, meta)).toBe(0)
    expect(percentToCoverage(null, meta)).toBe(0)
  })

  it("strips duplicate trailing coverage text when inline percentage controls are shown", () => {
    expect(stripTrailingCoverageText("暴击伤害 +30%（覆盖率 0.7）", { hasCoverage: true })).toBe("暴击伤害 +30%")
    expect(stripTrailingCoverageText("暴击伤害 +30%（2/2 层，覆盖率 1）", {
      hasCoverage: true,
      hasStacks: true,
      allRulesStacked: true,
    })).toBe("暴击伤害 +30%")
    expect(stripTrailingCoverageText("攻击力 +15%（3/3 层，覆盖率 0.8）", {
      hasCoverage: true,
      hasStacks: true,
      allRulesStacked: false,
    })).toBe("攻击力 +15%（3/3 层）")
  })
})
