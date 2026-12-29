import { describe, expect, it } from "vitest"
import {
  isFiniteOptimizerNumber,
  isPositiveSafeRank,
  normalizedOptimizerDiscId,
  normalizedOptimizerSlot,
  sixSlotDiscMap,
} from "./optimizerDisc"

describe("optimizerDisc helpers", () => {
  it("validates finite optimizer numbers strictly", () => {
    expect(isFiniteOptimizerNumber(0)).toBe(true)
    expect(isFiniteOptimizerNumber(-12.5)).toBe(true)
    expect(isFiniteOptimizerNumber(Number.NaN)).toBe(false)
    expect(isFiniteOptimizerNumber(Number.POSITIVE_INFINITY)).toBe(false)
    expect(isFiniteOptimizerNumber("10")).toBe(false)
    expect(isFiniteOptimizerNumber(null)).toBe(false)
    expect(isFiniteOptimizerNumber(undefined)).toBe(false)
  })

  it("validates positive safe integer ranks strictly", () => {
    expect(isPositiveSafeRank(1)).toBe(true)
    expect(isPositiveSafeRank(10)).toBe(true)
    expect(isPositiveSafeRank(0)).toBe(false)
    expect(isPositiveSafeRank(-1)).toBe(false)
    expect(isPositiveSafeRank(1.5)).toBe(false)
    expect(isPositiveSafeRank("1")).toBe(false)
    expect(isPositiveSafeRank(Number.MAX_SAFE_INTEGER + 1)).toBe(false)
  })

  it("normalizes disc ids and preserves non-blank strings or safe integers", () => {
    expect(normalizedOptimizerDiscId("disc-1")).toBe("disc-1")
    expect(normalizedOptimizerDiscId(101)).toBe("101")
    expect(normalizedOptimizerDiscId("")).toBe("")
    expect(normalizedOptimizerDiscId("   ")).toBe("")
    expect(normalizedOptimizerDiscId(1.5)).toBe("")
    expect(normalizedOptimizerDiscId(Number.NaN)).toBe("")
    expect(normalizedOptimizerDiscId(Number.MAX_SAFE_INTEGER + 1)).toBe("")
    expect(normalizedOptimizerDiscId(null)).toBe("")
  })

  it("normalizes slots 1..6 including legacy trimmed string slots", () => {
    for (let slot = 1; slot <= 6; slot += 1) {
      expect(normalizedOptimizerSlot(slot)).toBe(slot)
      expect(normalizedOptimizerSlot(String(slot))).toBe(slot)
      expect(normalizedOptimizerSlot(` ${slot} `)).toBe(slot)
    }
    for (const bad of [0, 7, -1, 1.5, "0", "7", "1.5", "", "   ", Number.NaN, null, undefined, {}]) {
      expect(normalizedOptimizerSlot(bad)).toBeNull()
    }
  })

  it("requires six distinct discs in six distinct slots and agrees with optional slot mapping", () => {
    const discs = Array.from({ length: 6 }, (_, i) => ({
      id: i === 0 ? 100 : `d-${i + 1}`,
      partition: i === 0 ? "1" : i + 1,
    }))
    const map = sixSlotDiscMap(discs)
    expect(map?.size).toBe(6)
    expect(map?.get(1)).toBe("100")
    expect(map?.get(6)).toBe("d-6")

    const validMapping = Object.fromEntries(discs.map((d, i) => [String(i + 1), d.id]))
    expect(sixSlotDiscMap(discs, validMapping)?.size).toBe(6)

    // Mismatched mapping, wrong length, duplicate id, duplicate slot, invalid slot, blank id
    expect(sixSlotDiscMap(discs, { ...validMapping, "1": "wrong" })).toBeNull()
    expect(sixSlotDiscMap(discs, { ...validMapping, "7": "extra" })).toBeNull()
    expect(sixSlotDiscMap(discs, [])).toBeNull()
    expect(sixSlotDiscMap(discs.slice(0, 5))).toBeNull()
    expect(sixSlotDiscMap([...discs.slice(0, 5), { id: "d-2", partition: 6 }])).toBeNull()
    expect(sixSlotDiscMap([...discs.slice(0, 5), { id: "d-7", partition: 1 }])).toBeNull()
    expect(sixSlotDiscMap([...discs.slice(0, 5), { id: "d-7", partition: "1.5" }])).toBeNull()
    expect(sixSlotDiscMap([...discs.slice(0, 5), { id: "   ", partition: 6 }])).toBeNull()
  })
})
