import { describe, expect, it } from "vitest"
import { countVisibleSetChips, estimateSetChipWidth } from "@/utils/optimizerSetChips"

describe("optimizerSetChips", () => {
  it("fits Ellen's 3 default 4-piece sets cleanly inside 1366 width without overflow", () => {
    // 1366 下四件套内容可用宽度约 234px（外宽 248px - 左右内边距 14px）
    const ellenSets = ["如影相随", "极地重金属", "激素朋克"]
    expect(countVisibleSetChips(ellenSets, 234, { removable: false })).toBe(3)
  })

  it("fits Velina's 2 default removable 2-piece sets cleanly inside 1366 width", () => {
    // 1366 下二件套内容可用宽度约 197px（外宽 211px - 左右内边距 14px）
    const velinaSets = ["摇摆爵士", "月光骑士颂"]
    expect(countVisibleSetChips(velinaSets, 197, { removable: true })).toBe(2)
  })

  it("folds excess sets cleanly with room reserved for +N badge", () => {
    const manySets = ["雪兔梦游仙境", "混沌重金属", "月光骑士颂", "荆棘玫瑰"]
    const visible = countVisibleSetChips(manySets, 234, { removable: false })
    expect(visible).toBe(2)
    expect(estimateSetChipWidth("雪兔梦游仙境", false)).toBeGreaterThan(estimateSetChipWidth("星之碑", false))
  })

  it("always keeps at least 1 set visible even in extreme narrow containers", () => {
    expect(countVisibleSetChips(["雪兔梦游仙境", "荆棘玫瑰"], 60, { removable: true })).toBe(1)
    expect(countVisibleSetChips([], 240)).toBe(0)
  })
})
