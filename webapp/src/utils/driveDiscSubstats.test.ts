import { describe, expect, it } from "vitest"
import {
  driveDiscAdditionalRollText,
  driveDiscAdditionalRolls,
  driveDiscSubStatRollCount,
  countEffectiveDriveDiscSubstats,
  importantSubStatsForAgent,
  driveDiscEffectiveRolls,
  driveDiscEffectiveRollsById,
} from "@/utils/driveDiscSubstats"

const meta = {
  statRules: {
    driveDisc: {
      sRankSubStatBaseStep: {
        critRate: 2.4,
        anomalyProficiency: 9,
      },
    },
  },
}

describe("driveDiscSubstats", () => {
  it("converts total rolls into additional rolls", () => {
    expect(driveDiscSubStatRollCount("critRate", 2.4, meta)).toBe(1)
    expect(driveDiscAdditionalRolls("critRate", 7.2, meta)).toBe(2)
    expect(driveDiscAdditionalRollText("critRate", 7.2, meta)).toBe("+2")
    expect(driveDiscAdditionalRollText("anomalyProficiency", 9, meta)).toBe("")
  })

  it("rejects values that cannot be mapped to an integer roll count", () => {
    expect(driveDiscSubStatRollCount("critRate", 3.1, meta)).toBeNull()
    expect(driveDiscSubStatRollCount("critRate", 16.8, meta)).toBeNull()
    expect(driveDiscSubStatRollCount("unknown", 2.4, meta)).toBeNull()
    expect(driveDiscSubStatRollCount("critRate", 7.2000000001, meta)).toBe(3)
  })

  it("does not infer lower-rank roll counts from coincident S-rank values", () => {
    for (const rarity of ["A", "B", "unknown"]) {
      expect(driveDiscAdditionalRollText("critRate", 4.8, meta, rarity)).toBe("")
    }
    expect(driveDiscAdditionalRollText("critRate", 4.8, meta, "S")).toBe("+1")
  })

  it("counts important substat rolls and separates PEN", () => {
    const counts = countEffectiveDriveDiscSubstats([
      {
        rarity: "S",
        subStats: [
          { stat: "critRate", value: 7.2 },
          { stat: "penFlat", value: 18 },
          { stat: "atkPct", value: 3 },
        ],
      },
    ], ["critRate", "penFlat", "atkPct"], {
      statRules: {
        driveDisc: {
          sRankSubStatBaseStep: { critRate: 2.4, penFlat: 9, atkPct: 3 },
        },
      },
    })

    expect(counts).toEqual({
      total: 6,
      withoutPenFlat: 4,
      includesPenFlat: true,
      breakdown: [
        { stat: "critRate", label: "暴率", rolls: 3 },
        { stat: "atkPct", label: "攻击%", rolls: 1 },
        { stat: "penFlat", label: "穿透", rolls: 2 },
      ],
    })
  })

  it("counts unknown and lower-rarity values once without inventing extra rolls", () => {
    const counts = countEffectiveDriveDiscSubstats([
      {
        rarity: "A",
        subStats: [{ stat: "critRate", value: 4.8 }],
      },
      {
        rarity: "S",
        subStats: [{ stat: "critRate", value: 3.1 }, { stat: "critRate", value: 0 }],
      },
    ], ["critRate"], meta)

    expect(counts).toEqual({
      total: 2,
      withoutPenFlat: 2,
      includesPenFlat: false,
      breakdown: [{ stat: "critRate", label: "暴率", rolls: 2 }],
    })
  })

  it("returns zero for an empty important-substat configuration", () => {
    expect(countEffectiveDriveDiscSubstats([
      { rarity: "S", subStats: [{ stat: "critRate", value: 7.2 }] },
    ], [], meta)).toEqual({ total: 0, withoutPenFlat: 0, includesPenFlat: false, breakdown: [] })
  })

  it("resolves important substats from metadata before the fallback agent list", () => {
    expect(importantSubStatsForAgent("agent-a", {
      agents: [{ id: "agent-a", importantSubStats: ["critRate"] }],
    }, [{ id: "agent-a", importantSubStats: ["hpFlat"] }])).toEqual(["critRate"])
    expect(importantSubStatsForAgent("agent-b", {}, [{ id: "agent-b", importantSubStats: ["critDmg"] }])).toEqual(["critDmg"])
  })

  it("counts effective rolls for one disc", () => {
    expect(driveDiscEffectiveRolls({
      rarity: "S",
      subStats: [{ stat: "critRate", value: 7.2 }, { stat: "hpFlat", value: 112 }],
    }, ["critRate"], { statRules: { driveDisc: { sRankSubStatBaseStep: { critRate: 2.4, hpFlat: 112 } } } })).toBe(3)
  })

  it("maps effective rolls for a batch of discs by id", () => {
    const meta = { statRules: { driveDisc: { sRankSubStatBaseStep: { critRate: 2.4 } } } }
    const map = driveDiscEffectiveRollsById([
      { id: "strong", rarity: "S", subStats: [{ stat: "critRate", value: 7.2 }] },
      { id: "weak", rarity: "S", subStats: [{ stat: "hpFlat", value: 112 }] },
    ], ["critRate"], meta)
    expect(map.get("strong")).toBe(3)
    expect(map.get("weak")).toBe(0)
  })
})
