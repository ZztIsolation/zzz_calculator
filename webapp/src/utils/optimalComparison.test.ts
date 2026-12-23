import { describe, expect, it } from "vitest"
import {
  evaluateOptimalComparison,
  evaluateScoreComparison,
  sameSixDiscLoadout,
} from "./optimalComparison"
import { calculateInCombatPanel } from "@core/calculator-core.js"
import { optimizeDriveDiscs } from "@core/driveDiscOptimizer-core.js"
import agentsData from "../../../data/agents.json"
import agentSkillsData from "../../../data/agent_skills.json"
import wEnginesData from "../../../data/w_engines.json"
import driveDiscSetsData from "../../../data/drive_disc_sets.json"
import combatBuffsData from "../../../data/combat_buffs.json"
import anomalyEffectsData from "../../../data/anomaly_effects.json"
import bossesData from "../../../data/bosses.json"

function sixDiscs(prefix: string) {
  return Array.from({ length: 6 }, (_, index) => ({
    id: `${prefix}-${index + 1}`,
    partition: index + 1,
  }))
}

describe("sameSixDiscLoadout", () => {
  it("matches identical 6-slot disc sets regardless of array order or string slot numbers", () => {
    const left = sixDiscs("best")
    const right = [...left].reverse().map(disc => ({ ...disc, partition: String(disc.partition) }))
    expect(sameSixDiscLoadout(left, right)).toBe(true)
  })

  it("rejects different IDs, swapped slots, duplicate slots, or incomplete sets", () => {
    const base = sixDiscs("best")
    expect(sameSixDiscLoadout(base, sixDiscs("other"))).toBe(false)
    expect(sameSixDiscLoadout(base, base.slice(0, 5))).toBe(false)
    const swapped = base.map((disc, i) => (i === 0 ? { ...disc, partition: 2 } : i === 1 ? { ...disc, partition: 1 } : disc))
    expect(sameSixDiscLoadout(base, swapped)).toBe(false)
  })
})

describe("evaluateOptimalComparison", () => {
  const bestDiscs = sixDiscs("best")
  const bestScheme = { rank: 1, score: 24472789.602230452, driveDiscs: bestDiscs }

  it("marks identical 6-disc loadouts as optimal across tiny cross-path floating-point differences", () => {
    const result = evaluateOptimalComparison({
      contextValid: true,
      bestScheme,
      selectedDiscs: bestDiscs,
      selectedScore: 24472789.602230445,
    })
    expect(result.visible).toBe(true)
    expect(result.isOptimal).toBe(true)
    expect(result.percentageText).toBe("100%")
    expect(result.badgeText).toBe("背包最优 100%")
  })

  it("hides optimal comparison instead of masking anomalies when identical 6 discs diverge materially", () => {
    const result = evaluateOptimalComparison({
      contextValid: true,
      bestScheme,
      selectedDiscs: bestDiscs,
      selectedScore: 23000000,
    })
    expect(result.visible).toBe(false)
    expect(result.sameLoadout).toBe(true)
  })

  it.each([
    [9995, 10000],
    [9996, 10000],
    [9999, 10000],
  ])("never rounds a genuinely lower different loadout (%s / %s) up to 100%%", (selectedScore, referenceScore) => {
    const result = evaluateOptimalComparison({
      contextValid: true,
      bestScheme: { rank: 1, score: referenceScore, driveDiscs: bestDiscs },
      selectedDiscs: sixDiscs("alt"),
      selectedScore,
    })
    expect(result.visible).toBe(true)
    expect(result.isOptimal).toBe(false)
    expect(result.percentageText).toBe("99.9%")
    expect(result.badgeText).toBe("达最优 99.9%")
  })

  it("treats an exact tie on a different loadout as optimal", () => {
    const result = evaluateOptimalComparison({
      contextValid: true,
      bestScheme: { rank: 1, score: 10000, driveDiscs: bestDiscs },
      selectedDiscs: sixDiscs("alt"),
      selectedScore: 10000,
    })
    expect(result.visible).toBe(true)
    expect(result.isOptimal).toBe(true)
    expect(result.badgeText).toBe("背包最优 100%")
  })

  it("hides optimal comparison when context is invalid or rank 1 is missing", () => {
    expect(evaluateOptimalComparison({
      contextValid: false,
      bestScheme,
      selectedDiscs: bestDiscs,
      selectedScore: bestScheme.score,
    }).visible).toBe(false)
    expect(evaluateOptimalComparison({
      contextValid: true,
      bestScheme: { rank: 2, score: 1000, driveDiscs: bestDiscs },
      selectedDiscs: bestDiscs,
      selectedScore: 1000,
    }).visible).toBe(false)
  })

  it("handles real catalog optimizer vs full calculation parity for Ye Shunguang, Miyabi, and Luminescence", () => {
    const catalog = {
      agents: (agentsData as any).agents,
      agentSkills: (agentSkillsData as any).agentSkills,
      wEngines: (wEnginesData as any).wEngines,
      driveDiscSets: (driveDiscSetsData as any).sets,
      combatBuffs: [
        ...((combatBuffsData as any).field ?? []),
        ...((combatBuffsData as any).teammates ?? []),
        ...((combatBuffsData as any).bosses ?? []),
      ],
      anomalyEffects: (anomalyEffectsData as any).anomalyEffects ?? [],
      bosses: (bossesData as any).bosses ?? [],
    }
    for (const agentId of ["ye_shunguang", "hoshimi_miyabi", "remielle_dan", "jane_doe"]) {
      const agent = catalog.agents.find((item: any) => item.id === agentId)
      if (!agent) continue
      const wEngine = catalog.wEngines.find((item: any) => item.id === agent.recommendedWEngineId) ?? catalog.wEngines[0]
      const rawSet4Id = agent.preferredDriveDiscs?.defaultSetIds?.[0] ?? agent.preferredDriveDiscs?.defaultSetId
      const set4 = catalog.driveDiscSets.find((item: any) => item.id === rawSet4Id || (item.legacyIds ?? []).includes(rawSet4Id)) ?? catalog.driveDiscSets[0]
      const set4Id = set4.id
      const set2Id = catalog.driveDiscSets.find((item: any) => item.id !== set4Id)?.id ?? set4Id
      const discs = [
        { id: `${agentId}-1`, ownerId: "default", partition: 1, setId: set4Id, rarity: "S", level: 15, mainStat: { stat: "hpFlat", value: 2200 }, subStats: [{ stat: "critRate", value: 7.2 }, { stat: "critDmg", value: 14.4 }, { stat: "atkPct", value: 6 }, { stat: "anomalyProficiency", value: 18 }] },
        { id: `${agentId}-2`, ownerId: "default", partition: 2, setId: set4Id, rarity: "S", level: 15, mainStat: { stat: "atkFlat", value: 316 }, subStats: [{ stat: "critRate", value: 9.6 }, { stat: "critDmg", value: 9.6 }, { stat: "atkPct", value: 9 }, { stat: "anomalyProficiency", value: 27 }] },
        { id: `${agentId}-3`, ownerId: "default", partition: 3, setId: set4Id, rarity: "S", level: 15, mainStat: { stat: "defFlat", value: 184 }, subStats: [{ stat: "critRate", value: 4.8 }, { stat: "critDmg", value: 19.2 }, { stat: "atkFlat", value: 38 }, { stat: "anomalyProficiency", value: 18 }] },
        { id: `${agentId}-4`, ownerId: "default", partition: 4, setId: set4Id, rarity: "S", level: 15, mainStat: { stat: "critDmg", value: 48 }, subStats: [{ stat: "critRate", value: 7.2 }, { stat: "atkPct", value: 9 }, { stat: "penFlat", value: 18 }] },
        { id: `${agentId}-5`, ownerId: "default", partition: 5, setId: set2Id, rarity: "S", level: 15, mainStat: { stat: "atkPct", value: 30 }, subStats: [{ stat: "critRate", value: 7.2 }, { stat: "critDmg", value: 14.4 }, { stat: "atkPct", value: 6 }] },
        { id: `${agentId}-6`, ownerId: "default", partition: 6, setId: set2Id, rarity: "S", level: 15, mainStat: { stat: "atkPct", value: 30 }, subStats: [{ stat: "critRate", value: 4.8 }, { stat: "critDmg", value: 14.4 }, { stat: "atkFlat", value: 57 }] },
      ]
      const store = {
        version: 1,
        currentOwnerId: "default",
        owners: [{ id: "default", label: "default" }],
        driveDiscs: discs,
        driveDiscLoadouts: [],
        imports: [],
      }
      const baseInput: any = {
        ownerId: "default",
        agentId: agent.id,
        agentLevel: 60,
        coreSkillLevel: "F",
        cinemaLevel: 0,
        wEngineId: wEngine.id,
        wEngineLevel: 60,
        wEngineModificationLevel: 1,
        combatBuffs: { selectedIds: [], addedBuffs: [], runtimeInputs: {} },
        damageConfig: { mode: "adminDefault" },
        settings: {
          fourPieceSetIds: [set4Id],
          mainStatLimits: { "4": [], "5": [], "6": [] },
          algorithm: "exact-super-bound",
          disableParallel: true,
          fourPieceBuffMode: "auto",
        },
      }
      const opt = optimizeDriveDiscs(catalog, store, baseInput)
      const top1 = opt.results[0]
      expect(top1).toBeTruthy()
      const hydrated = top1.data ?? calculateInCombatPanel(catalog, { ...baseInput, driveDiscs: top1.driveDiscs })
      const fullScore = Number(
        hydrated?.damage?.objectiveKind?.includes("luminescence")
          ? (hydrated.damage.score ?? hydrated.damage.finalDamage ?? hydrated.damage.totalFinalDamage)
          : (hydrated.damage.totalFinalDamage ?? hydrated.damage.finalDamage),
      )
      const comparison = evaluateOptimalComparison({
        contextValid: true,
        bestScheme: top1,
        selectedDiscs: top1.driveDiscs,
        selectedScore: fullScore,
      })
      expect(comparison.visible).toBe(true)
      expect(comparison.isOptimal).toBe(true)
      expect(comparison.badgeText).toBe("背包最优 100%")
    }
  })

  it("keeps score ratio safe from contradictory 100% non-optimal output on 1-ULP edge", () => {
    const res = evaluateScoreComparison(1000000 - 1e-10, 1000000, { sameLoadout: false })
    expect(res.isOptimal).toBe(false)
    expect(res.badgeText).toBe("达最优 99.9%")
    expect(evaluateScoreComparison(24472789.402230453, 24472789.602230452).isOptimal).toBe(false)
    const realLower = evaluateScoreComparison(999950, 1000000, { sameLoadout: false })
    expect(realLower.isOptimal).toBe(false)
    expect(realLower.badgeText).toBe("达最优 99.9%")
  })
})
