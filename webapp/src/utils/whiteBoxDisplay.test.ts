import { describe, expect, it } from "vitest"
import { formulaLines, resolvedSourceGroups, sourceCountFor, sourceMeta, sourceRowKey } from "./whiteBoxDisplay"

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
})
