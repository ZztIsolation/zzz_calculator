import { describe, expect, it } from "vitest"
import { buildDefaultLoadoutName } from "@/utils/loadoutNaming"

describe("buildDefaultLoadoutName (5A)", () => {
  const fixedDate = new Date(2026, 11, 15, 20, 30, 0) // 2026-12-15

  it("formats weapon, two teammates, MMDD and index 1 by default", () => {
    expect(buildDefaultLoadoutName({
      wEngineName: "蜃炎梦火",
      teammateNames: ["南宫羽", "照"],
      existingNames: [],
      now: fixedDate,
    })).toBe("蜃炎梦火 · 南宫羽+照 · 1215-1")
  })

  it("handles single teammate and solo team gracefully", () => {
    expect(buildDefaultLoadoutName({
      wEngineName: "蜃炎梦火",
      teammateNames: ["南宫羽"],
      now: fixedDate,
    })).toBe("蜃炎梦火 · 南宫羽 · 1215-1")

    expect(buildDefaultLoadoutName({
      wEngineName: "蜃炎梦火",
      teammateNames: [],
      now: fixedDate,
    })).toBe("蜃炎梦火 · 单人 · 1215-1")
  })

  it("increments sequence beyond the highest existing number for the same prefix", () => {
    expect(buildDefaultLoadoutName({
      wEngineName: "蜃炎梦火",
      teammateNames: ["南宫羽", "照"],
      existingNames: [
        "蜃炎梦火 · 南宫羽+照 · 1215-1",
        "蜃炎梦火 · 南宫羽+照 · 1215-3",
        "蜃炎梦火 · 单人 · 1215-9",
      ],
      now: fixedDate,
    })).toBe("蜃炎梦火 · 南宫羽+照 · 1215-4")
  })

  it("falls back cleanly when weapon name is missing", () => {
    expect(buildDefaultLoadoutName({
      wEngineName: "  ",
      teammateNames: ["耀嘉音", ""],
      now: new Date(2026, 0, 5),
    })).toBe("无音擎 · 耀嘉音 · 0105-1")
  })
})
