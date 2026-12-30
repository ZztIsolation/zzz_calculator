import { describe, expect, it } from "vitest"
import { formulaLines, planSourcePreview, previewFormula, resolvedSourceGroups, sourceCountFor, sourceMeta, sourceRowKey } from "./whiteBoxDisplay"

describe("white box display", () => {
  it("keeps empty rows and multi-line formulas stable", () => {
    expect(sourceRowKey(undefined, 2)).toBe("row-2")
    expect(sourceCountFor(null)).toBe(0)
    expect(sourceMeta({})).toBe("")
    expect(formulaLines({ formula: " " })).toEqual([])
    expect(formulaLines({ formula: "  1 + 2\r\n = 3 " })).toEqual(["1 + 2", " = 3"])
    expect(formulaLines({ formulaLines: [0, "×".repeat(200)] })).toEqual(["0", "×".repeat(200)])
  })

  it("uses existing groups first and preserves duplicates when falling back to sources", () => {
    const zero = { label: "零", coverage: 0 }
    const row = { sources: [zero, zero] }
    expect(sourceCountFor(row)).toBe(2)
    expect(resolvedSourceGroups(row)[0].items).toBe(row.sources)
    const sourceGroups = [{}, { items: [zero] }]
    expect(resolvedSourceGroups({ ...row, sourceGroups })).toBe(sourceGroups)
    expect(sourceCountFor({ ...row, sourceGroups })).toBe(2)
    expect(sourceCountFor({ sourceGroups })).toBe(1)
  })

  it("previews the existing final expression without re-evaluating a cap or the rounded result", () => {
    const row = { key: "crit.sharp", formula: "C锐暴 = clamp(局内面板暴击率 111.3%, 0%, 200%) = 111.3%；(1 + 175%) × (1 + (111.3% - 100%) × 175%)" }
    expect(previewFormula(row)).toBe("(1 + 175%) × (1 + (111.3% - 100%) × 175%)")
    expect(formulaLines(row)).toEqual([row.formula])
    expect(previewFormula({ key: "crit.sharp", formula: "一次锐暴 = 1 + 175%" })).toBe("一次锐暴 = 1 + 175%")
    expect(previewFormula({ formulaLines: ["减防", "防御乘区 = 794 / (794 + 762.4)"] })).toBe("防御乘区 = 794 / (794 + 762.4)")
    expect(previewFormula({ details: ["推导说明"] })).toBe("推导说明")
  })

  it("preserves group totals, notes and no-total groups when the first group alone would fill the preview", () => {
    const groups = [
      { label: "暴击率", totalDisplayValue: "115%", note: "有效上限 100%", items: [
        ...Array.from({ length: 6 }, (_, i) => ({ label: String(i), categoryLabel: "角色" })),
        { label: "音擎", categoryLabel: "队友音擎" }, { label: "套装", categoryLabel: "队友套装" },
      ] },
      { label: "定向必暴覆盖", totalDisplayValue: "", items: [{ label: "必暴" }] },
    ]
    const plan = planSourcePreview(groups, 1, 9)
    expect(plan.children).toBe(1)
    expect(plan.groups.map(group => group.items.length)).toEqual([4, 1])
    expect(plan.groups[0]).toMatchObject({ totalDisplayValue: "115%", note: "有效上限 100%", count: 8 })
    expect(plan.groups[1].totalDisplayValue).toBe("")
    expect(plan.summary).toBe("共省略 4 项来源 · 含角色、队友音擎、队友套装")
    expect(groups[0].items).toHaveLength(8)
    expect(planSourcePreview(groups, 0, 11).summary).toBe("")
    const short = planSourcePreview(groups, 2, 4)
    expect(short.groups.map(group => group.items.length)).toEqual([0, 1])
    expect(short.summary).toContain("省略 2 条推导 · 共省略 8 项来源")
    expect(planSourcePreview(groups, 0, 2).summary).toContain("共省略 9 项来源 · 1 组未展开")
  })

  it("keeps a titled group visible when an untitled fallback group comes first", () => {
    const groups = [
      { key: "default", label: "", items: [{ label: "面板", categoryLabel: "基础" }, { label: "装备", categoryLabel: "音擎" }] },
      { key: "dmg", label: "增伤加成", totalDisplayValue: "50%", items: [{ label: "队友", categoryLabel: "队友" }, { label: "套装", categoryLabel: "套装" }] },
    ]
    const plan = planSourcePreview(groups, 0, 2)
    expect(plan.groups).toHaveLength(1)
    expect(plan.groups[0]).toMatchObject({ label: "增伤加成", totalDisplayValue: "50%", items: [] })
    expect(plan.summary).toContain("共省略 4 项来源")
    expect(plan.summary).not.toContain("组未展开")
    expect(planSourcePreview(groups, 0, 3).groups.map(group => group.items.length)).toEqual([1, 0])
  })

  it("does not render empty groups when one preview row is all the space available", () => {
    const plan = planSourcePreview([
      { label: "增伤加成", totalDisplayValue: "50%", items: [{ label: "队友", categoryLabel: "队友" }] },
      { label: "锐暴伤害", totalDisplayValue: "175%", items: [{ label: "基础", categoryLabel: "基础" }] },
    ], 0, 1)
    expect(plan.groups).toHaveLength(0)
    expect(plan.summary).toBe("共省略 2 项来源 · 2 组未展开")
    expect(plan.rowCount).toBe(1)
  })
})
