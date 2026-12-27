import { describe, expect, it } from "vitest"
import { evaluateWorkbenchObjectiveDisplay, formatPriorityChain, outOfCombatPriorityStatLabel } from "./optimizerObjectives"

const robinAgent = {
  id: "robin",
  specialty: "defense",
  preferredDriveDiscs: {
    optimizationPriorities: [
      { type: "reach", stat: "hp", value: 26000 },
      { type: "maximize", stat: "energyRegen" },
      { type: "output" },
    ],
  },
}

const robinPriorities = robinAgent.preferredDriveDiscs.optimizationPriorities

describe("optimizerObjectives UI display helpers", () => {
  it("formats priority chain concisely and prefixes out-of-combat stat labels", () => {
    expect(formatPriorityChain(robinPriorities)).toBe("生命 26,000 → 回能最高 → 伤害最高")
    expect(outOfCombatPriorityStatLabel("hp")).toBe("局外生命值")
    expect(outOfCombatPriorityStatLabel("energyRegen")).toBe("局外能量自动回复")
  })

  it("resolves dynamic mechanismCap targets in priority chain and display status", () => {
    const lucyAgent = {
      id: "lucy",
      specialty: "support",
      combatBuffs: {
        sharedMechanisms: [{
          id: "cheer_on",
          name: { zhCN: "加油！" },
          skillScaling: {
            categoryId: "special",
            parameters: {
              rate: [13.8, 14.6, 15.4, 16.2, 17, 17.8, 18.6, 19.4, 20.2, 21, 21.8, 22.6, 23.4, 24.2, 25, 25.8],
              bonus: [44, 48, 52, 56, 60, 64, 68, 72, 76, 80, 84, 88, 92, 96, 100, 104],
            },
          },
          effects: [{
            id: "cheer_on_atk",
            type: "formula",
            stat: "atkFlat",
            source: { kind: "outOfCombatStat", stat: "atk", unit: "storedValue", variable: "x" },
            formula: { expression: "clamp(x * rate / 100 + bonus, 0, 600)", parameters: { rate: 22.6, bonus: 88 } },
          }],
        }],
        skillBuffs: [{ id: "cheer_on", defaultChecked: true, mechanismRef: { mechanismId: "cheer_on" } }],
      },
      preferredDriveDiscs: {
        optimizationPriorities: [
          { type: "reach", stat: "atk", targetSource: { kind: "mechanismCap", mechanismId: "cheer_on" } },
          { type: "maximize", stat: "energyRegen" },
          { type: "output" },
        ],
      },
    }
    const priorities = lucyAgent.preferredDriveDiscs.optimizationPriorities
    expect(formatPriorityChain(priorities, undefined, { agent: lucyAgent, skillLevelsByCategory: { special: 12 } }))
      .toBe("攻击 2,266 → 回能最高 → 伤害最高")
    expect(formatPriorityChain(priorities, undefined, { agent: lucyAgent, skillLevelsByCategory: { special: 16 } }))
      .toBe("攻击 1,923 → 回能最高 → 伤害最高")

    const lv12Display = evaluateWorkbenchObjectiveDisplay({
      objectiveMode: "priority",
      priorities,
      agent: lucyAgent,
      priorityContext: { agent: lucyAgent, skillLevelsByCategory: { special: 12 } },
      outOfCombatPanel: { atk: 2050, energyRegen: 1.92 },
      currentDamage: 80000,
    })
    expect(lv12Display.allReached).toBe(false)
    expect(lv12Display.badge.text).toBe("攻击差 216")
    expect(lv12Display.panelBadges.atk?.title).toContain("局外攻击力")
    expect(lv12Display.panelBadges.atk?.title).toContain("加油！")

    const lv16Display = evaluateWorkbenchObjectiveDisplay({
      objectiveMode: "priority",
      priorities,
      agent: lucyAgent,
      priorityContext: { agent: lucyAgent, skillLevelsByCategory: { special: 16 } },
      outOfCombatPanel: { atk: 2050, energyRegen: 1.92 },
      currentDamage: 80000,
    })
    expect(lv16Display.allReached).toBe(true)
    expect(lv16Display.badge.text).toBe("目标已达标")
  })

  it("stays inactive in damage mode", () => {
    const res = evaluateWorkbenchObjectiveDisplay({
      objectiveMode: "damage",
      priorities: robinPriorities,
      agent: robinAgent,
      outOfCombatPanel: { hp: 26771, energyRegen: 1.92 },
      currentDamage: 132095,
    })
    expect(res.active).toBe(false)
    expect(res.chips).toEqual([])
    expect(res.panelBadges).toEqual({})
  })

  it("shows met chips, 目标最优 badge, and 3-column panel micro-badges for rank 1", () => {
    const rank1 = {
      rank: 1,
      score: 132095,
      rankingValues: [1, 0, 1.92, 132095],
      objectiveValues: { hp: 26771, energyRegen: 1.92 },
    }
    const res = evaluateWorkbenchObjectiveDisplay({
      objectiveMode: "priority",
      priorities: robinPriorities,
      agent: robinAgent,
      outOfCombatPanel: { hp: 26771, energyRegen: 1.92 },
      currentDamage: 132095,
      referenceScheme: rank1,
      referenceValid: true,
      sameAsReference: true,
    })
    expect(res.active).toBe(true)
    expect(res.allReached).toBe(true)
    expect(res.unmetNotice).toBe("")
    expect(res.badge.text).toBe("目标最优")
    expect(res.badge.tone).toBe("ok")
    expect(res.chips.map(c => c.status)).toEqual(["met", "max"])
    expect(res.panelBadges.hp?.symbol).toBe("✓")
    expect(res.panelBadges.energyRegen?.symbol).toBe("↑")
  })

  it("explains why a higher-damage lower-ER build ranks behind rank 1", () => {
    const rank1 = {
      rank: 1,
      score: 132095,
      rankingValues: [1, 0, 1.92, 132095],
      objectiveValues: { hp: 26771, energyRegen: 1.92 },
    }
    const res = evaluateWorkbenchObjectiveDisplay({
      objectiveMode: "priority",
      priorities: robinPriorities,
      agent: robinAgent,
      outOfCombatPanel: { hp: 28721, energyRegen: 1.2 },
      currentDamage: 150191,
      referenceScheme: rank1,
      referenceValid: true,
      sameAsReference: false,
    })
    expect(res.badge.text).toBe("回能低 0.72/s")
    expect(res.badge.tone).toBe("warn")
  })

  it("shows unmet gap and upper-slot unmet notice when best scheme falls short of 26,000 HP", () => {
    const rank1 = {
      rank: 1,
      score: 129440,
      rankingValues: [0, 25983, 1.92, 129440],
      objectiveValues: { hp: 25983, energyRegen: 1.92 },
    }
    const res = evaluateWorkbenchObjectiveDisplay({
      objectiveMode: "priority",
      priorities: robinPriorities,
      agent: robinAgent,
      outOfCombatPanel: { hp: 25983, energyRegen: 1.92 },
      currentDamage: 129440,
      referenceScheme: rank1,
      referenceValid: true,
      sameAsReference: true,
    })
    expect(res.allReached).toBe(false)
    expect(res.badge.text).toBe("生命差 17")
    expect(res.badge.tone).toBe("warn")
    expect(res.panelBadges.hp?.symbol).toBe("!")
    expect(res.unmetNotice).toContain("26,000")
  })

  it("reports warning instead of 目标最优 when a dynamic mechanismCap rule is stale", () => {
    const staleAgent = {
      id: "yaojiayin",
      specialty: "support",
      combatBuffs: {
        sharedMechanisms: [{
          id: "core_andante_atk",
          name: { zhCN: "《如歌的行板》核心加攻" },
          effects: [{
            id: "real_effect",
            type: "formula",
            stat: "atkFlat",
            source: { kind: "outOfCombatStat", stat: "atk", unit: "storedValue", variable: "x" },
            formula: { expression: "clamp(x * 0.35, 0, 1200)", parameters: {} },
          }],
        }],
      },
    }
    const rank1 = {
      rank: 1,
      score: 132095,
      rankingValues: [132095],
      objectiveValues: {},
    }
    const res = evaluateWorkbenchObjectiveDisplay({
      objectiveMode: "priority",
      priorities: [
        { type: "reach", stat: "atk", targetSource: { kind: "mechanismCap", mechanismId: "core_andante_atk", effectId: "stale_id" } },
        { type: "output" },
      ],
      agent: staleAgent,
      outOfCombatPanel: { atk: 2500 },
      currentDamage: 120000,
      referenceScheme: rank1,
      referenceValid: true,
      sameAsReference: false,
    })
    expect(res.active).toBe(true)
    expect(res.allReached).toBe(false)
    expect(res.badge.tone).toBe("warn")
    expect(res.badge.text).toBe("动态目标已失效")
    expect(res.badge.text).not.toBe("目标最优")
    expect(res.badge.text).not.toBe("与首套持平")
  })

  it("distinguishes met 2.808 vs unmet 1.872 against a 1.872000001 reach threshold", () => {
    const priorities = [
      { type: "reach" as const, stat: "energyRegen", value: 1.872000001 },
      { type: "output" as const },
    ]
    const rank1Met = {
      rank: 1,
      score: 100000,
      rankingValues: [1, 0, 100000],
      objectiveValues: { energyRegen: 2.808 },
    }
    const unmetDisplay = evaluateWorkbenchObjectiveDisplay({
      objectiveMode: "priority",
      priorities,
      agent: robinAgent,
      outOfCombatPanel: { energyRegen: 1.872 },
      currentDamage: 120000,
      referenceScheme: rank1Met,
      referenceValid: true,
      sameAsReference: false,
    })
    expect(unmetDisplay.allReached).toBe(false)
    expect(unmetDisplay.badge.tone).toBe("warn")
    expect(unmetDisplay.badge.text).toBe("回能差 <0.01/s")
    expect(unmetDisplay.badge.text).not.toContain("0.00")
    expect(unmetDisplay.panelBadges.energyRegen?.symbol).toBe("!")

    const tinyPctDisplay = evaluateWorkbenchObjectiveDisplay({
      objectiveMode: "priority",
      priorities: [
        { type: "reach", stat: "penRatio", value: 72.001 },
        { type: "output" },
      ],
      agent: robinAgent,
      outOfCombatPanel: { penRatio: 0.72 },
      currentDamage: 100000,
    })
    expect(tinyPctDisplay.allReached).toBe(false)
    expect(tinyPctDisplay.badge.text).toBe("穿透率差 <0.1%")
  })
})
