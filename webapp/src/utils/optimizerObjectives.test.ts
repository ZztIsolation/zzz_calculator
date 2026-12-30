import { describe, expect, it } from "vitest"
import { resolveOptimizationPriorities } from "@core/optimizer-objectives.js"
import {
  buildPriorityGoalGuidance,
  evaluatePrioritySchemeList,
  evaluateWorkbenchObjectiveDisplay,
  formatPriorityChain,
  objectiveDiffBadge,
  outOfCombatPriorityStatLabel,
  rankOneObjectiveBadge,
  resolveRankOneScheme,
} from "./optimizerObjectives"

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

const customRobinPriorities = [
  { type: "maximize" as const, stat: "energyRegen" },
  { type: "reach" as const, stat: "hp", value: 26000 },
  { type: "output" as const },
]

const customRobinCatalog = {
  statRules: {
    driveDisc: {
      mainStatPools: {
        1: ["hpFlat"],
        2: ["atkFlat"],
        3: ["defFlat"],
        4: ["hpPct", "atkPct", "critRate"],
        5: ["hpPct", "atkPct", "penRatio"],
        6: ["energyRegen", "impact"],
      },
      subStatPool: ["hpFlat", "atkPct", "critRate", "penFlat"],
      sRankMaxMainStat: { penRatio: 24, energyRegen: 60 },
    },
  },
  driveDiscSets: [
    { id: "puffer_electro", name: { zhCN: "河豚电音" }, twoPiece: { effects: [{ type: "fixed", stat: "penRatio", value: 8 }] } },
    { id: "swing_jazz", name: { zhCN: "摇摆爵士" }, twoPiece: { effects: [{ type: "fixed", stat: "energyRegen", value: 20 }] } },
    { id: "moonlight_lullaby", name: { zhCN: "月光骑士颂" }, twoPiece: { effects: [{ type: "fixed", stat: "energyRegen", value: 20 }] } },
  ],
}

describe("ST11-ST13 objective conclusions and legal guidance", () => {
  const rank1 = {
    rank: 1,
    score: 131000,
    rankingValues: [1.98, 0, 24261, 131000],
    objectiveValues: { hp: 24261, energyRegen: 1.98 },
  }
  const rank2 = {
    rank: 2,
    score: 140000,
    rankingValues: [1.92, 0, 26362, 140000],
    objectiveValues: { hp: 26362, energyRegen: 1.92 },
  }

  it("does not misread rank-1 HP 24261 as whole-inventory failure when rank 2 reaches 26362 under ER-first", () => {
    const res = evaluateWorkbenchObjectiveDisplay({
      objectiveMode: "priority",
      priorities: customRobinPriorities,
      agent: robinAgent,
      outOfCombatPanel: rank1.objectiveValues,
      currentDamage: rank1.score,
      referenceScheme: rank1,
      referenceValid: true,
      sameAsReference: true,
      candidateSchemes: [rank1, rank2],
    })
    expect(res.allReached).toBe(false)
    expect(res.badge.text).toBe("生命差 1,739")
    expect(res.badge.title).toContain("首套")
    expect(res.badge.title).not.toContain("最接近目标的方案")
    expect(res.unmetNotice).not.toContain("当前背包未达到")
    expect(res.unmetNotice).not.toContain("背包无解")
    expect(res.unmetNotice).toContain("首套")
    expect(res.unmetNotice).toContain("第 2 套")
    expect(res.unmetNoticePill).toBe("首套未达标")
  })

  it("describes only rank 1 and the list for unmet candidates with rank gaps", () => {
    const candidates = [
      rank1,
      { ...rank2, rank: 7, objectiveValues: { hp: 25990, energyRegen: 1.92 } },
    ]
    const res = evaluateWorkbenchObjectiveDisplay({
      objectiveMode: "priority",
      priorities: customRobinPriorities,
      agent: robinAgent,
      outOfCombatPanel: rank1.objectiveValues,
      currentDamage: rank1.score,
      referenceScheme: rank1,
      referenceValid: true,
      sameAsReference: true,
      candidateSchemes: candidates,
    })
    expect(res.unmetNotice).toContain("首套")
    expect(res.unmetNotice).toContain("列表")
    expect(res.unmetNotice).not.toContain(res.unmetNoticePill)
    expect(res.unmetNotice).not.toMatch(/前\s*\d+\s*套/)
    expect(res.unmetNotice).not.toContain("背包")
    expect(res.unmetNoticeTitle).not.toContain("不能")
    expect(res.unmetNoticePill).toBe("未全达标")
  })

  it("marks stale results without reference hints even when a reference is supplied", () => {
    const res = evaluateWorkbenchObjectiveDisplay({
      objectiveMode: "priority",
      priorities: customRobinPriorities,
      agent: robinAgent,
      outOfCombatPanel: rank2.objectiveValues,
      currentDamage: rank2.score,
      referenceScheme: rank1,
      referenceValid: true,
      sameAsReference: false,
      isStale: true,
      candidateSchemes: [rank1, rank2],
    })
    expect(res.badge.tone).toBe("warn")
    expect(res.badge.text).toContain("过期")
    expect(res.badge.title).not.toContain("首套")
    expect(res.badge.title).not.toContain("参考")
    expect(res.unmetNotice).toBe("")
    expect(res.unmetNoticeTitle).toBe("")
  })

  it("treats same-score non-rank-1 schemes as tied and never optimal with missing target values", () => {
    const tied = evaluateWorkbenchObjectiveDisplay({
      objectiveMode: "priority",
      priorities: customRobinPriorities,
      agent: robinAgent,
      outOfCombatPanel: { hp: 26362, energyRegen: 1.98 },
      currentDamage: rank1.score,
      referenceScheme: { rank: 1, score: rank1.score, objectiveValues: { hp: 26362, energyRegen: 1.98 } },
      referenceValid: true,
      sameAsReference: false,
      candidateSchemes: [{ rank: 1, score: rank1.score, objectiveValues: { hp: 26362, energyRegen: 1.98 } }],
    })
    expect(tied.badge.text).toBe("与首套持平")
    expect(tied.badge.title).not.toContain("当前为首套")

    const missingMaximize = evaluateWorkbenchObjectiveDisplay({
      objectiveMode: "priority",
      priorities: customRobinPriorities,
      agent: robinAgent,
      outOfCombatPanel: { hp: 26771 },
      currentDamage: 132095,
      referenceScheme: rank1,
      referenceValid: true,
      sameAsReference: false,
    })
    expect(missingMaximize.allReached).toBe(false)
    expect(missingMaximize.badge.text).not.toBe("目标最优")
    expect(missingMaximize.badge.text).not.toBe("目标已达标")
    expect(missingMaximize.badge.text).toContain("缺目标数据")

    const incompleteRef = evaluateWorkbenchObjectiveDisplay({
      objectiveMode: "priority",
      priorities: customRobinPriorities,
      agent: robinAgent,
      outOfCombatPanel: { hp: 26771, energyRegen: 1.92 },
      currentDamage: 132095,
      referenceScheme: { ...rank1, objectiveValues: { hp: 26771 } },
      referenceValid: true,
      sameAsReference: true,
    })
    expect(incompleteRef.badge.text).not.toBe("目标最优")
    expect(incompleteRef.unmetNotice).toBe("")
  })

  it("builds penRatio suggestions from slot 5 pool and equipment effects, never confusing penFlat or repeating equipped main", () => {
    const unmetNoPenSlot = buildPriorityGoalGuidance({
      stat: "penRatio",
      type: "reach",
      met: false,
      gap: 0.016,
      uiTargetValue: 72,
      meta: undefined,
      catalog: customRobinCatalog,
      driveDiscs: [
        { partition: 4, mainStat: { stat: "hpPct", value: 30 }, subStats: [] },
        { partition: 5, mainStat: { stat: "atkPct", value: 30 }, subStats: [] },
      ],
    })
    expect(unmetNoPenSlot).not.toContain("还差")
    expect(unmetNoPenSlot).toContain("5 号位穿透率")
    expect(unmetNoPenSlot).not.toContain("4 号位穿透率")
    expect(unmetNoPenSlot).toContain("河豚电音")
    expect(unmetNoPenSlot).toContain("穿透值")
    expect(unmetNoPenSlot).not.toContain("穿透值主词条")
    expect(unmetNoPenSlot).not.toContain("穿透值副词条")

    const alreadyEquipped = buildPriorityGoalGuidance({
      stat: "penRatio",
      type: "reach",
      met: false,
      gap: 0.02,
      uiTargetValue: 72,
      catalog: customRobinCatalog,
      driveDiscs: [
        { partition: 5, mainStat: { stat: "penRatio", value: 24 }, subStats: [{ stat: "penFlat", value: 9 }] },
      ],
    })
    expect(alreadyEquipped).not.toContain("换 5 号位穿透率")
    expect(alreadyEquipped).not.toContain("可换 5 号位穿透率")
    expect(alreadyEquipped).toContain("河豚电音")

    const customPool = JSON.parse(JSON.stringify(customRobinCatalog))
    customPool.statRules.driveDisc.mainStatPools["5"] = ["hpPct"]
    const poolDriven = buildPriorityGoalGuidance({
      stat: "penRatio",
      type: "reach",
      met: false,
      gap: 0.02,
      uiTargetValue: 72,
      catalog: customPool,
      driveDiscs: [],
    })
    expect(poolDriven).not.toContain("5 号位穿透率")
  })

  it("keeps Rina default 72% out-of-combat target and never claims mechanism cap without evidence", () => {
    const rinaPriorities = [
      { type: "reach" as const, stat: "penRatio", value: 72 },
      { type: "maximize" as const, stat: "energyRegen" },
      { type: "output" as const },
    ]
    const resolved = resolveOptimizationPriorities(rinaPriorities, { percentUnit: "percent" })
    expect(resolved[0].targetValue).toBeCloseTo(0.72, 10)
    const metGuidance = buildPriorityGoalGuidance({
      stat: "penRatio",
      type: "reach",
      met: true,
      gap: 0,
      uiTargetValue: resolved[0].value,
      catalog: customRobinCatalog,
      driveDiscs: [],
    })
    expect(metGuidance).toContain("72%")
    expect(metGuidance).not.toContain("机制已满")
    expect(metGuidance).not.toContain("穿透值主词条")

    const penFlatGuidance = buildPriorityGoalGuidance({
      stat: "penFlat",
      type: "reach",
      met: false,
      gap: 18,
      uiTargetValue: 100,
      catalog: customRobinCatalog,
      driveDiscs: [{ partition: 5, mainStat: { stat: "penRatio", value: 24 }, subStats: [] }],
    })
    expect(penFlatGuidance).toContain("穿透值")
    expect(penFlatGuidance).toContain("副词条")
  })

  it("suggests energyRegen from catalog pools and non-active sets, skipping equipped slot-6 energy main", () => {
    const guidance = buildPriorityGoalGuidance({
      stat: "energyRegen",
      type: "maximize",
      met: true,
      gap: 0,
      catalog: customRobinCatalog,
      driveDiscs: [
        { partition: 6, mainStat: { stat: "energyRegen", value: 60 }, subStats: [] },
        { partition: 1, mainStat: { stat: "hpFlat", value: 2200 }, setId: "moonlight_lullaby" },
        { partition: 2, mainStat: { stat: "atkFlat", value: 316 }, setId: "moonlight_lullaby" },
      ],
    })
    expect(guidance).not.toContain("可换 6 号位")
    expect(guidance).not.toContain("月光骑士颂")
    expect(guidance).toContain("摇摆爵士")

    const noErMain = buildPriorityGoalGuidance({
      stat: "energyRegen",
      type: "reach",
      met: false,
      gap: 0.12,
      uiTargetValue: 1.8,
      catalog: { ...customRobinCatalog, statRules: { ...customRobinCatalog.statRules, driveDisc: { ...customRobinCatalog.statRules.driveDisc, mainStatPools: { ...customRobinCatalog.statRules.driveDisc.mainStatPools, 6: ["impact"] } } } },
      driveDiscs: [],
    })
    expect(noErMain).not.toContain("6 号位能量自动回复")
  })
})

import statRulesJson from "../../../data/stat_rules.json"
import driveDiscSetsJson from "../../../data/drive_disc_sets.json"
import agentsJson from "../../../data/agents.json"

describe("ST11-ST13 additional boundaries and real catalog", () => {
  const customPriorities = [
    { type: "maximize" as const, stat: "energyRegen" },
    { type: "reach" as const, stat: "hp", value: 26000 },
    { type: "output" as const },
  ]
  const rank1 = {
    rank: 1,
    score: 131000,
    rankingValues: [1.98, 0, 24261, 131000],
    objectiveValues: { hp: 24261, energyRegen: 1.98 },
  }
  const rank2 = {
    rank: 2,
    score: 140000,
    rankingValues: [1.92, 0, 26362, 140000],
    objectiveValues: { hp: 26362, energyRegen: 1.92 },
  }

  it("distinguishes current met scheme from unmet rank 1 after switching rank", () => {
    const res = evaluateWorkbenchObjectiveDisplay({
      objectiveMode: "priority",
      priorities: customPriorities,
      agent: robinAgent,
      outOfCombatPanel: rank2.objectiveValues,
      currentDamage: rank2.score,
      referenceScheme: rank1,
      referenceValid: true,
      sameAsReference: false,
      candidateSchemes: [rank1, rank2],
    })
    expect(res.allReached).toBe(true)
    expect(res.unmetNotice).toContain("首套")
    expect(res.unmetNotice).not.toContain(res.unmetNoticePill)
    expect(res.unmetNoticeTitle).toContain("当前已达标")
    expect(res.unmetNoticePill).toBe("当前已达标")
    expect(res.badge.text).not.toBe("目标最优")
  })

  it("marks missing rank-1 reference concisely without a list verdict", () => {
    const res = evaluateWorkbenchObjectiveDisplay({
      objectiveMode: "priority",
      priorities: customPriorities,
      agent: robinAgent,
      outOfCombatPanel: rank2.objectiveValues,
      currentDamage: rank2.score,
      referenceScheme: null,
      referenceValid: false,
      sameAsReference: false,
      candidateSchemes: [rank2, { ...rank1, rank: 3 }],
    })
    expect(res.badge.title).toContain("缺首套基准")
    expect(res.unmetNotice).toBe("")
  })

  it("verifies real catalog penRatio pools, +8% set effect, input items, and Rina default 72%", () => {
    const realCatalog = {
      statRules: statRulesJson,
      driveDiscSets: driveDiscSetsJson.sets,
    }
    const pools = statRulesJson.driveDisc.mainStatPools
    const penMainSlots = Object.keys(pools).filter(slot => (pools as Record<string, string[]>)[slot].includes("penRatio"))
    expect(penMainSlots).toEqual(["5"])
    expect(statRulesJson.driveDisc.subStatPool).not.toContain("penRatio")
    expect(statRulesJson.driveDisc.subStatPool).toContain("penFlat")

    const puffer = driveDiscSetsJson.sets.find(set => set.id === "puffer_electro")!
    const penEffect = puffer.twoPiece.effects.find(effect => effect.stat === "penRatio")!
    expect(penEffect.value).toBe(8)
    const expectedPenBonus = `穿透率 +${penEffect.value}%`

    type RinaRule = { type: string; stat?: string; value?: number }
    const rina = (agentsJson as { agents: Array<{ id: string; preferredDriveDiscs?: { optimizationPriorities?: RinaRule[] } }> }).agents
      .find(agent => agent.id === "rina")!
    const resolved = resolveOptimizationPriorities(rina.preferredDriveDiscs.optimizationPriorities, { percentUnit: "percent" })
    expect(resolved[0].type).toBe("reach")
    expect(resolved[0].stat).toBe("penRatio")
    expect(resolved[0].value).toBe(72)

    const onePufferDisc = { id: "p1", partition: 1, setId: puffer.id, mainStat: { stat: "hpFlat", value: 2200 }, subStats: [] }
    const slot5AtkGuidance = buildPriorityGoalGuidance({
      stat: "penRatio",
      type: "reach",
      met: false,
      gap: 0.016,
      uiTargetValue: resolved[0].value,
      catalog: realCatalog,
      driveDiscs: [
        onePufferDisc,
        { id: "s5", partition: 5, mainStat: { stat: "atkPct", value: 30 }, subStats: [{ stat: "penFlat", value: 9 }] },
      ],
    })
    expect(slot5AtkGuidance).toContain("5 号位穿透率")
    expect(slot5AtkGuidance).toContain(expectedPenBonus)
    expect(slot5AtkGuidance).not.toContain("穿透值主词条")
    expect(slot5AtkGuidance).not.toContain("穿透值副词条")

    const slot5PenHalfValueGuidance = buildPriorityGoalGuidance({
      stat: "penRatio",
      type: "reach",
      met: false,
      gap: 0.016,
      uiTargetValue: resolved[0].value,
      catalog: realCatalog,
      driveDiscs: [
        { ...onePufferDisc, setId: "other_set" },
        { id: "s5", partition: 5, mainStat: { stat: "penRatio", value: 12 }, subStats: [] },
      ],
    })
    expect(slot5PenHalfValueGuidance).not.toContain("可换 5 号位穿透率")

    const activePufferGuidance = buildPriorityGoalGuidance({
      stat: "penRatio",
      type: "reach",
      met: false,
      gap: 0.016,
      uiTargetValue: resolved[0].value,
      catalog: realCatalog,
      driveDiscs: [
        onePufferDisc,
        { id: "p2", partition: 2, setId: puffer.id, mainStat: { stat: "atkFlat", value: 316 }, subStats: [] },
      ],
    })
    expect(activePufferGuidance).not.toContain(puffer.name.zhCN)
    expect(activePufferGuidance).toContain("穿透值")

    const metGuidance = buildPriorityGoalGuidance({
      stat: "penRatio",
      type: "reach",
      met: true,
      gap: 0,
      uiTargetValue: resolved[0].value,
      catalog: realCatalog,
      driveDiscs: [{ partition: 5, mainStat: { stat: "penRatio", value: 24 }, subStats: [] }],
    })
    expect(metGuidance).toContain("72%")
    expect(metGuidance).not.toContain("机制已满")
  })

  it("tracks duplicate same-stat reach rules independently by rule index", () => {
    const dualAtkPriorities = [
      { type: "reach" as const, stat: "atk", value: 3500 },
      { type: "maximize" as const, stat: "energyRegen" },
      { type: "reach" as const, stat: "atk", value: 4000 },
      { type: "output" as const },
    ]
    const resolved = resolveOptimizationPriorities(dualAtkPriorities, { percentUnit: "percent" })
    const rank1Scheme = {
      rank: 1,
      score: 120000,
      rankingValues: [1, 0, 1.85, 0, 3814, 120000],
      objectiveValues: { atk: 3814, energyRegen: 1.85 },
    }
    const evaluated = evaluatePrioritySchemeList(resolved, [rank1Scheme], rank1Scheme, true)
    expect(evaluated[0].hasValues).toBe(true)
    expect(evaluated[0].progress?.items[0].met).toBe(true)
    expect(evaluated[0].progress?.items[0].gap).toBe(0)
    expect(evaluated[0].progress?.items[2].met).toBe(false)
    expect(evaluated[0].progress?.items[2].gap).toBe(186)

    const display = evaluateWorkbenchObjectiveDisplay({
      objectiveMode: "priority",
      priorities: dualAtkPriorities,
      agent: { id: "support_a", specialty: "support" },
      outOfCombatPanel: rank1Scheme.objectiveValues,
      currentDamage: rank1Scheme.score,
      referenceScheme: rank1Scheme,
      referenceValid: true,
      sameAsReference: true,
      candidateSchemes: [rank1Scheme],
    })
    expect(display.allReached).toBe(false)
    expect(display.badge.text).toBe("攻击差 186")
    expect(display.badge.tone).toBe("warn")
  })

  it("never fabricates unmet gaps when switching from damage results lacking objectiveValues", () => {
    const priorities = [
      { type: "reach" as const, stat: "atk", value: 3500 },
      { type: "reach" as const, stat: "atk", value: 4000 },
      { type: "output" as const },
    ]
    const resolved = resolveOptimizationPriorities(priorities, { percentUnit: "percent" })
    const damageSchemes = [
      { rank: 1, score: 132095 },
      { rank: 2, score: 128000 },
    ]
    const evaluated = evaluatePrioritySchemeList(resolved, damageSchemes, damageSchemes[0], true)
    expect(evaluated.every(entry => entry.hasValues === false)).toBe(true)
    expect(evaluated[0].progress?.allReached).toBe(false)
    expect(evaluated[0].progress?.items[0].met).toBeNull()
    expect(evaluated[0].progress?.items[0].gap).toBeNull()
    expect(evaluated[0].progress?.items[1].met).toBeNull()
    expect(evaluated[0].progress?.items[1].gap).toBeNull()

    const display = evaluateWorkbenchObjectiveDisplay({
      objectiveMode: "priority",
      priorities,
      agent: { id: "support_a", specialty: "support" },
      outOfCombatPanel: null,
      currentDamage: 132095,
      referenceScheme: damageSchemes[0],
      referenceValid: false,
      sameAsReference: true,
      isStale: true,
      candidateSchemes: damageSchemes,
    })
    expect(display.badge.text).toBe("结果已过期")
    expect(display.unmetNotice).toBe("")
  })

  it("exposes first deciding factor titles on rank-1 and non-rank-1 badges and returns null rank-1 when missing", () => {
    const resolved = resolveOptimizationPriorities(customPriorities, { percentUnit: "percent" })
    expect(resolveRankOneScheme(null, [rank2, { ...rank1, rank: 3 }])).toBeNull()

    const evaluated = evaluatePrioritySchemeList(resolved, [rank1, rank2], rank1, true)
    const badge1 = rankOneObjectiveBadge(evaluated[0].progress!)
    const badge2 = objectiveDiffBadge(evaluated[1].progress!)
    expect(badge1.text).toContain("生命差")
    expect(badge1.title).toContain("首套")
    expect(badge2.text).toContain("回能低")
    expect(badge2.title).toContain("首个差异")
    expect(badge2.title).toContain("已全达标")
  })
})
