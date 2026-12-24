import { describe, expect, it, beforeEach } from "vitest"
import { createPinia, setActivePinia } from "pinia"
import { buildMeta, calculateInCombatPanel, normalizeCatalog, normalizeCatalogPayload, toWireCatalog } from "@core/calculator-core.js"
import { createCustomPanelCalculator } from "@core/customPanel-core.js"
import { buildCombatBuffGroups, currentAgentBuffCandidates, teammateBuffCandidates } from "@/utils/combatBuffs"
import { useBuildStore } from "@/stores/build"
import { runtimeSourceGroups } from "@core/shared-combat.js"
import agentsJson from "../../../data/agents.json"
import combatBuffsJson from "../../../data/combat_buffs.json"
import agentSkillsJson from "../../../data/agent_skills.json"
import wEnginesJson from "../../../data/w_engines.json"
import driveDiscSetsJson from "../../../data/drive_disc_sets.json"

const catalog = normalizeCatalogPayload({
  agentsRaw: agentsJson,
  combatBuffsRaw: combatBuffsJson,
  agentSkillsRaw: agentSkillsJson,
  wEnginesRaw: wEnginesJson,
  driveDiscSetsRaw: driveDiscSetsJson,
})
const browserCatalog = normalizeCatalog(toWireCatalog(catalog))
const meta = buildMeta(browserCatalog)

function buildPhase3bMemoryCatalog() {
  const agentsRaw = structuredClone(agentsJson)
  const combatBuffsRaw = structuredClone(combatBuffsJson)

  // Patch Astra into Phase 3b shared-mechanism contract in memory
  const astra = agentsRaw.agents.find((item: any) => item.id === "yaojiayin")!
  const damageLevels = Array.from({ length: 16 }, (_, idx) => 9 + idx)
  const critDamageLevels = Array.from({ length: 16 }, (_, idx) => 8.5 + idx * 1.5)
  astra.combatBuffs.sharedMechanisms = [
    {
      id: "andante_atk",
      name: { zhCN: "如歌的行板加攻" },
      effects: [
        {
          id: "andante_atk_flat",
          type: "formula",
          stat: "atkFlat",
          mode: "flat",
          target: { kind: "default" },
          source: {
            kind: "outOfCombatStat",
            stat: "atk",
            unit: "storedValue",
            variable: "x",
            label: { zhCN: "耀嘉音初始攻击力" },
            defaultValue: 3429,
            min: 0,
            max: 5000,
            step: 100,
          },
          formula: {
            expression: "clamp(x * rate / 100, 0, cap)",
            valueUnit: "storedValue",
            parameters: { rate: 22, cap: 1200 },
            parameterSources: {
              rate: { kind: "corePassiveScaling", field: "andanteAtkRatioPct" },
            },
          },
          coverage: { default: 1, min: 0, max: 1, step: 0.1 },
        },
      ],
      buffModifiers: [],
    },
    {
      id: "aria_buff",
      name: { zhCN: "咏叹华彩" },
      skillScaling: {
        categoryId: "special",
        parameters: {
          damage: damageLevels,
          critDamage: critDamageLevels,
        },
      },
      effects: [
        {
          id: "aria_dmg_bonus",
          type: "fixed",
          stat: "dmgBonus",
          mode: "flat",
          value: 20,
          skillScalingField: "damage",
          target: { kind: "default" },
          coverage: { default: 1, min: 0, max: 1, step: 0.1 },
        },
        {
          id: "aria_crit_dmg",
          type: "fixed",
          stat: "critDmg",
          mode: "flat",
          value: 25,
          skillScalingField: "critDamage",
          target: { kind: "default" },
          coverage: { default: 1, min: 0, max: 1, step: 0.1 },
        },
      ],
      buffModifiers: [],
    },
    {
      id: "andante_c2_boost",
      name: { zhCN: "贪心艺术核心加攻强化" },
      effects: [],
      buffModifiers: [
        {
          id: "andante_c2_params",
          operation: "addFormulaParameters",
          parameterDeltas: { rate: 19, cap: 400 },
          targetMechanismId: "andante_atk",
          targetEffectIds: ["andante_atk_flat"],
          legacyEffectId: "yaojiayin-cinema-2-core-atk-delta",
          legacyTeamEffectId: "yaojiayin_cinema_2_core_atk_delta",
          label: { zhCN: "核心被动加攻比例 +19%，上限 +400" },
        },
      ],
    },
  ]
  astra.combatBuffs.corePassive = {
    ...astra.combatBuffs.corePassive,
    mechanismRef: { mechanismId: "andante_atk" },
    effectIds: { andante_atk_flat: "yaojiayin-core-andante-atk" },
    effects: [],
    buffModifiers: [],
  }
  astra.combatBuffs.skillBuffs = [
    {
      ...astra.combatBuffs.skillBuffs[0],
      id: "aria_buff",
      name: { zhCN: "咏叹华彩（{level}级）" },
      mechanismRef: { mechanismId: "aria_buff" },
      effectIds: {
        aria_dmg_bonus: "yaojiayin-special-aria-dmg-bonus",
        aria_crit_dmg: "yaojiayin-special-aria-crit-dmg",
      },
      effects: [],
      buffModifiers: [],
    },
  ]
  astra.combatBuffs.cinemaBuffs = astra.combatBuffs.cinemaBuffs.map((buff: any) =>
    Number(buff.cinemaLevel) === 2
      ? {
          ...buff,
          mechanismRef: { mechanismId: "andante_c2_boost" },
          modifierIds: { andante_c2_params: "yaojiayin-cinema-2-core-atk-boost" },
          effects: [],
          buffModifiers: [],
        }
      : buff,
  )

  const astraTeam = combatBuffsRaw.teammates.find((item: any) => item.id === "yaojiayin")!
  astraTeam.buffs = astraTeam.buffs.map((buff: any) => {
    if (buff.id === "yaojiayin.core_andante_atk") {
      return {
        ...buff,
        mechanismRef: { agentId: "yaojiayin", mechanismId: "andante_atk" },
        effectIds: { andante_atk_flat: "yaojiayin_core_andante_atk_flat" },
        effects: [],
        buffModifiers: [],
      }
    }
    if (buff.id === "yaojiayin.special_aria_buff") {
      return {
        ...buff,
        mechanismRef: { agentId: "yaojiayin", mechanismId: "aria_buff" },
        effectIds: {
          aria_dmg_bonus: "yaojiayin_special_aria_dmg_bonus",
          aria_crit_dmg: "yaojiayin_special_aria_crit_dmg",
        },
        effects: [],
        buffModifiers: [],
      }
    }
    if (buff.id === "yaojiayin.cinema_2.core_andante_atk_bonus") {
      return {
        ...buff,
        mechanismRef: { agentId: "yaojiayin", mechanismId: "andante_c2_boost" },
        modifierIds: { andante_c2_params: "yaojiayin_cinema_2_core_atk_boost" },
        effects: [],
        buffModifiers: [],
      }
    }
    return buff
  })

  // Patch Zhao into Phase 3b shared-mechanism contract in memory
  const zhao = agentsRaw.agents.find((item: any) => item.id === "zhao")!
  zhao.combatBuffs.sharedMechanisms = [
    {
      id: "cohesion",
      name: { zhCN: "凝聚力" },
      effects: [
        {
          id: "cohesion_dmg",
          type: "formula",
          stat: "dmgBonus",
          mode: "flat",
          target: { kind: "default" },
          source: {
            kind: "outOfCombatStat",
            stat: "hp",
            unit: "storedValue",
            variable: "x",
            label: { zhCN: "照的初始最大生命值" },
            defaultValue: 27000,
            min: 15000,
            max: 27000,
            step: 400,
          },
          formula: {
            expression: "clamp(floor((x - 15000) / 400) + 10, 10, 40)",
            valueUnit: "storedPercent",
          },
          coverage: { default: 1, min: 0, max: 1, step: 0.1 },
        },
      ],
      buffModifiers: [],
    },
    {
      id: "cinema_2_heal_atk",
      name: { zhCN: "黑枝前辈回血加攻" },
      effects: [
        {
          id: "heal_atk_pct",
          type: "fixed",
          stat: "atkPct",
          mode: "pct",
          basis: "outOfCombatAtk",
          value: 20,
          teamValue: 15,
          target: { kind: "default" },
          coverage: { default: 1, min: 0, max: 1, step: 0.1 },
        },
      ],
      buffModifiers: [],
    },
  ]
  zhao.combatBuffs.additionalAbility = {
    ...zhao.combatBuffs.additionalAbility,
    mechanismRef: { mechanismId: "cohesion" },
    effectIds: { cohesion_dmg: "zhao-additional-cohesion-dmg" },
    effects: [],
    buffModifiers: [],
  }
  zhao.combatBuffs.cinemaBuffs = zhao.combatBuffs.cinemaBuffs.map((buff: any) =>
    Number(buff.cinemaLevel) === 2
      ? {
          ...buff,
          mechanismRef: { mechanismId: "cinema_2_heal_atk" },
          effectIds: { heal_atk_pct: "zhao-cinema-2-heal-atk-pct" },
          effects: [],
          buffModifiers: [],
        }
      : buff,
  )

  const zhaoTeam = combatBuffsRaw.teammates.find((item: any) => item.id === "zhao")!
  zhaoTeam.buffs = zhaoTeam.buffs.map((buff: any) => {
    if (buff.id === "zhao.additional.cohesion") {
      return {
        ...buff,
        mechanismRef: { agentId: "zhao", mechanismId: "cohesion" },
        effectIds: { cohesion_dmg: "effect_zhao_hp_to_dmg" },
        effects: [],
        buffModifiers: [],
      }
    }
    if (buff.id === "zhao.cinema_2.heal_team_atk_pct") {
      return {
        ...buff,
        mechanismRef: { agentId: "zhao", mechanismId: "cinema_2_heal_atk" },
        effectIds: { heal_atk_pct: "zhao_cinema_2_team_atk_pct" },
        effects: [],
        buffModifiers: [],
      }
    }
    return buff
  })

  const normalized = normalizeCatalogPayload({
    agentsRaw,
    combatBuffsRaw,
    agentSkillsRaw: agentSkillsJson,
    wEnginesRaw: wEnginesJson,
    driveDiscSetsRaw: driveDiscSetsJson,
  })
  const wireCatalog = normalizeCatalog(toWireCatalog(normalized))
  return { catalog: wireCatalog, meta: buildMeta(wireCatalog) }
}

describe("shared mechanism workbench candidates", () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    localStorage.clear()
  })

  it("materializes linked self skill buff parameters and labels by current special skill level", () => {
    const at12 = currentAgentBuffCandidates(meta, "robin", 0, "F", 0, { special: 12 })
      .find(buff => buff.id === "agent:robin.skill.guardian_aria")
    expect(at12.name.zhCN).toBe("守护咏叹（12级）")
    expect(at12.effects[0].formula.parameters).toEqual({ rate: 80, cap: 800 })
    expect(at12.effects[0].id).toBe("robin-special-guardian-aria-def")
    expect(at12.effects[0].source.kind).toBe("outOfCombatStat")

    const at16 = currentAgentBuffCandidates(meta, "robin", 0, "F", 0, { special: 16 })
      .find(buff => buff.id === "agent:robin.skill.guardian_aria")
    expect(at16.name.zhCN).toBe("守护咏叹（16级）")
    expect(at16.effects[0].formula.parameters).toEqual({ rate: 92, cap: 920 })
    expect(at16.description.zhCN).toContain("92")
    expect(at16.description.zhCN).not.toContain("{rate}")
  })

  it("passes skillLevels context through buildCombatBuffGroups and keeps teammate candidates on manual input plus teammateSkillScaling", () => {
    const groups = buildCombatBuffGroups({
      meta,
      agentId: "robin",
      skillLevels: { special: 14 },
    })
    const self = groups.self.find(buff => buff.id === "agent:robin.skill.guardian_aria")
    expect(self.effects[0].formula.parameters).toEqual({ rate: 86, cap: 860 })
    expect(self.name.zhCN).toBe("守护咏叹（14级）")

    const team = teammateBuffCandidates(meta).find(buff => buff.id === "robin.special.guardian_aria")
    expect(team).toBeTruthy()
    expect(team.effects[0].source).toMatchObject({ defaultValue: 26000, step: 500 })
    expect(team.effects[0].source.kind).toBeUndefined()
    expect(team.effects[0].formula.parameterSources.rate).toEqual({ kind: "teammateSkillScaling", level14: 86, level16: 92 })
  })

  it("verifies Astra main/custom workbench C0/C2/coverage/non-F-core/aria-scaling and teammate single-input + legacy 3429/2963 migration", () => {
    const { catalog: p3Catalog, meta: p3Meta } = buildPhase3bMemoryCatalog()
    const buildStore = useBuildStore()

    // 1. Astra main agent: full core F, signature w-engine -> 1856 out-of-combat ATK
    buildStore.applyAgentConfig("yaojiayin", p3Meta, {
      coreSkillLevel: "F",
      cinemaLevel: 0,
      wEngineId: "zzz_wiki_1107",
      wEngineModificationLevel: 1,
      skillLevels: { special: 12 },
    })
    const inputC0 = buildStore.buildInput(p3Catalog, p3Meta, [])
    const resC0 = calculateInCombatPanel(p3Catalog, inputC0)
    expect(resC0.outOfCombat.panel.atk).toBe(1856)
    expect(resC0.inCombat.panel.atk - resC0.outOfCombat.panel.atk).toBeCloseTo(649.6, 2)

    // C2: 1856 * 0.54 = +1002.24; 50% core coverage -> +501.12; 0 coverage -> 0; core disabled -> 0
    buildStore.cinemaLevel = 2
    const resC2 = calculateInCombatPanel(p3Catalog, buildStore.buildInput(p3Catalog, p3Meta, []))
    expect(resC2.inCombat.panel.atk - resC2.outOfCombat.panel.atk).toBeCloseTo(1002.24, 2)

    buildStore.runtimeInputs = {
      "agent:yaojiayin.corePassive": { effects: { "yaojiayin-core-andante-atk": { coverage: 0.5 } } },
    }
    const resC2Half = calculateInCombatPanel(p3Catalog, buildStore.buildInput(p3Catalog, p3Meta, []))
    expect(resC2Half.inCombat.panel.atk - resC2Half.outOfCombat.panel.atk).toBeCloseTo(501.12, 2)

    buildStore.runtimeInputs = {
      "agent:yaojiayin.corePassive": { effects: { "yaojiayin-core-andante-atk": { coverage: 0 } } },
    }
    const resC2ZeroCov = calculateInCombatPanel(p3Catalog, buildStore.buildInput(p3Catalog, p3Meta, []))
    expect(resC2ZeroCov.inCombat.panel.atk - resC2ZeroCov.outOfCombat.panel.atk).toBeCloseTo(0, 4)

    buildStore.runtimeInputs = {}
    buildStore.manuallyUncheckedDefaultBuffIds = ["agent:yaojiayin.corePassive"]
    const resC2NoCore = calculateInCombatPanel(p3Catalog, buildStore.buildInput(p3Catalog, p3Meta, []))
    expect(resC2NoCore.inCombat.panel.atk - resC2NoCore.outOfCombat.panel.atk).toBeCloseTo(0, 4)

    // Aria buff 12/14/16 scaling on self candidates & custom panel boundary checks (3428/3429, 2962/2963)
    buildStore.manuallyUncheckedDefaultBuffIds = []
    for (const [level, dmg, cd] of [[12, 20, 25], [14, 22, 28], [16, 24, 31]] as const) {
      const aria = currentAgentBuffCandidates(p3Meta, "yaojiayin", 2, "F", 0, { special: level })
        .find(item => item.id === "agent:yaojiayin.skill.aria_buff")
      expect(aria.effects.map((r: any) => r.value)).toEqual([dmg, cd])
    }

    // Custom panel workbench: boundary 2962 vs 2963 at C2 (max 1600) and non-F core C (26% + 19% = 45%)
    const customCalcAt = (atk: number, cinemaLevel: number, coreSkillLevel = "F") => {
      buildStore.cinemaLevel = cinemaLevel
      buildStore.coreSkillLevel = coreSkillLevel
      const shared = buildStore.buildInput(p3Catalog, p3Meta, [])
      const calc = createCustomPanelCalculator(p3Catalog, {
        ...shared,
        customPanelConfig: {
          panel: { hp: 10000, atk, def: 800, critRate: 5, critDmg: 50, impact: 83, anomalyMastery: 93, anomalyProficiency: 92, penRatio: 0, penFlat: 0, energyRegen: 1.56 },
          fourPieceSetId: "",
          twoPieceSetId: "",
          mainStats: { "4": "", "5": "", "6": "" },
          fourPieceRuntimeInputs: {},
        },
      })
      const r = calc.calculate()
      return r.inCombat.panel.atk - r.outOfCombat.panel.atk
    }
    expect(customCalcAt(3428, 0)).toBeCloseTo(1199.8, 2)
    expect(customCalcAt(3429, 0)).toBeCloseTo(1200, 2)
    expect(customCalcAt(2962, 2)).toBeCloseTo(1599.48, 2)
    expect(customCalcAt(2963, 2)).toBeCloseTo(1600, 2)
    expect(customCalcAt(2000, 2, "B")).toBeCloseTo(900, 2) // Core B (level 3 = 26%) + C2 (+19%) = 45%
    expect(customCalcAt(2000, 2, "C")).toBeCloseTo(940, 2) // Core C (level 4 = 28%) + C2 (+19%) = 47%
  })

  it("verifies Astra teammate C2 removes duplicate source/coverage and migrates legacy 3429/2963 without exceeding cap or losing archive", () => {
    const { catalog: p3Catalog, meta: p3Meta } = buildPhase3bMemoryCatalog()
    const teamBuffs = teammateBuffCandidates(p3Meta)
    const astraCore = teamBuffs.find(b => b.id === "yaojiayin.core_andante_atk")!
    const astraC2 = teamBuffs.find(b => b.id === "yaojiayin.cinema_2.core_andante_atk_bonus")!
    expect(runtimeSourceGroups(astraCore)).toHaveLength(1)
    expect(runtimeSourceGroups(astraC2)).toHaveLength(0)
    expect(astraC2.effects).toEqual([])
    expect(astraC2.buffModifiers).toHaveLength(1)

    const buildStore = useBuildStore()
    const runTeamCalc = (runtimeInputs: Record<string, any>) => {
      const archiveSnapshot = JSON.stringify(runtimeInputs)
      buildStore.applyAgentConfig("zhu_yuan", p3Meta, {
        selectedBuffIds: ["yaojiayin.core_andante_atk", "yaojiayin.cinema_2.core_andante_atk_bonus"],
        runtimeInputs: structuredClone(runtimeInputs),
        buffPickerState: { teammateSlots: [{ teammateId: "yaojiayin", cinemaLevel: 2 }, null] },
      })
      const input = buildStore.buildInput(p3Catalog, p3Meta, [])
      const res = calculateInCombatPanel(p3Catalog, input)
      // Stored archive in buildStore.runtimeInputs must never be mutated
      expect(JSON.stringify(buildStore.runtimeInputs)).toBe(archiveSnapshot)
      return res.inCombat.panel.atk - res.outOfCombat.panel.atk
    }

    // Dual inputs 3429/2963 in BOTH orders never exceed +1600
    expect(runTeamCalc({
      "yaojiayin.core_andante_atk": { effects: { yaojiayin_core_andante_atk_flat: { sourceValue: 3429, coverage: 1 } } },
      "yaojiayin.cinema_2.core_andante_atk_bonus": { effects: { yaojiayin_cinema_2_core_atk_delta: { sourceValue: 2963, coverage: 0.5 } } },
    })).toBeCloseTo(1600, 2)

    expect(runTeamCalc({
      "yaojiayin.core_andante_atk": { effects: { yaojiayin_core_andante_atk_flat: { sourceValue: 2963, coverage: 1 } } },
      "yaojiayin.cinema_2.core_andante_atk_bonus": { effects: { yaojiayin_cinema_2_core_atk_delta: { sourceValue: 3429, coverage: 0.5 } } },
    })).toBeCloseTo(1600, 2)

    // Legacy C2-only input backfills core (1856 * 0.54 = 1002.24) and ignores legacy C2 coverage 0.5
    expect(runTeamCalc({
      "yaojiayin.cinema_2.core_andante_atk_bonus": { effects: { yaojiayin_cinema_2_core_atk_delta: { sourceValue: 1856, coverage: 0.5 } } },
    })).toBeCloseTo(1002.24, 2)
  })

  it("verifies Zhao C2 self 20% vs team 15% without double-dip, Cohesion HP thresholds, and Robin 26000/25999 in custom panel", () => {
    const { catalog: p3Catalog, meta: p3Meta } = buildPhase3bMemoryCatalog()
    const buildStore = useBuildStore()

    // Zhao main agent C2 = +20% out-of-combat ATK; stacking own teammate C2 must not double-dip
    buildStore.applyAgentConfig("zhao", p3Meta, {
      coreSkillLevel: "F",
      cinemaLevel: 2,
      wEngineId: "zzz_wiki_1753",
      wEngineModificationLevel: 1,
      selectedBuffIds: ["zhao.cinema_2.heal_team_atk_pct", "zhao.additional.cohesion"],
      combat: {
        manuallyUncheckedDefaultBuffIds: ["agent:zhao.corePassive", "wEngine:zzz_wiki_1753.team"],
      },
    })
    const zhaoSelfRes = calculateInCombatPanel(p3Catalog, buildStore.buildInput(p3Catalog, p3Meta, []))
    const zhaoOutAtk = zhaoSelfRes.outOfCombat.panel.atk
    expect(zhaoSelfRes.inCombat.panel.atk - zhaoOutAtk).toBeCloseTo(zhaoOutAtk * 0.2, 2)

    // Half coverage on Zhao C2 -> +10% ATK; disabled -> 0
    buildStore.runtimeInputs = {
      "agent:zhao.cinema.2": { effects: { "zhao-cinema-2-heal-atk-pct": { coverage: 0.5 } } },
    }
    const zhaoHalfRes = calculateInCombatPanel(p3Catalog, buildStore.buildInput(p3Catalog, p3Meta, []))
    expect(zhaoHalfRes.inCombat.panel.atk - zhaoOutAtk).toBeCloseTo(zhaoOutAtk * 0.1, 2)

    buildStore.runtimeInputs = {}
    buildStore.manuallyUncheckedDefaultBuffIds = ["agent:zhao.corePassive", "wEngine:zzz_wiki_1753.team", "agent:zhao.cinema.2"]
    const zhaoOffRes = calculateInCombatPanel(p3Catalog, buildStore.buildInput(p3Catalog, p3Meta, []))
    expect(zhaoOffRes.inCombat.panel.atk - zhaoOutAtk).toBeCloseTo(0, 4)

    // Teammate Zhao C2 on Zhu Yuan = +15% out-of-combat ATK
    buildStore.applyAgentConfig("zhu_yuan", p3Meta, {
      selectedBuffIds: ["zhao.cinema_2.heal_team_atk_pct"],
      buffPickerState: { teammateSlots: [{ teammateId: "zhao", cinemaLevel: 2 }, null] },
    })
    buildStore.manuallyUncheckedDefaultBuffIds = buildStore.defaultBuffIds(p3Meta)
    const zyRes = calculateInCombatPanel(p3Catalog, buildStore.buildInput(p3Catalog, p3Meta, []))
    expect(zyRes.inCombat.panel.atk - zyRes.outOfCombat.panel.atk).toBeCloseTo(zyRes.outOfCombat.panel.atk * 0.15, 2)

    // Zhao Cohesion HP thresholds on custom panel: 15000/15399/15400/26999/27000 -> 10/10/11/39/40%
    buildStore.applyAgentConfig("zhao", p3Meta, {
      coreSkillLevel: "F",
      cinemaLevel: 0,
      wEngineId: "zzz_wiki_1753",
      combat: {
        manuallyUncheckedDefaultBuffIds: ["agent:zhao.corePassive", "wEngine:zzz_wiki_1753.team"],
      },
    })
    const zhaoShared = buildStore.buildInput(p3Catalog, p3Meta, [])
    for (const [hp, expectedPct] of [[15000, 10], [15399, 10], [15400, 11], [26999, 39], [27000, 40]] as const) {
      const calc = createCustomPanelCalculator(p3Catalog, {
        ...zhaoShared,
        customPanelConfig: {
          panel: { hp, atk: 1500, def: 800, critRate: 5, critDmg: 50, impact: 93, anomalyMastery: 93, anomalyProficiency: 96, penRatio: 0, penFlat: 0, energyRegen: 1.2 },
          fourPieceSetId: "",
          twoPieceSetId: "",
          mainStats: { "4": "", "5": "", "6": "" },
          fourPieceRuntimeInputs: {},
        },
      })
      const r = calc.calculate()
      expect(r.inCombat.buffTotals.dmgBonus * 100).toBeCloseTo(expectedPct, 4)
    }

    // Robin 26000/25999 HP at 12/14/16 special level on custom panel
    buildStore.applyAgentConfig("robin", p3Meta, {
      coreSkillLevel: "F",
      cinemaLevel: 0,
      wEngineId: "zzz_wiki_2333",
      manuallyUncheckedDefaultBuffIds: ["agent:robin.corePassive", "wEngine:zzz_wiki_2333.team"],
    })
    const robinDefBonus = (hp: number, specialLevel: number, disableBase = false) => {
      buildStore.skillLevels = { ...buildStore.skillLevels, special: specialLevel }
      buildStore.manuallyUncheckedDefaultBuffIds = disableBase
        ? ["agent:robin.corePassive", "wEngine:zzz_wiki_2333.team", "agent:robin.skill.guardian_aria"]
        : ["agent:robin.corePassive", "wEngine:zzz_wiki_2333.team"]
      const shared = buildStore.buildInput(p3Catalog, p3Meta, [])
      const calc = createCustomPanelCalculator(p3Catalog, {
        ...shared,
        customPanelConfig: {
          panel: { hp, atk: 1500, def: 800, critRate: 5, critDmg: 50, impact: 90, anomalyMastery: 96, anomalyProficiency: 95, penRatio: 0, penFlat: 0, energyRegen: 1.2 },
          fourPieceSetId: "",
          twoPieceSetId: "",
          mainStats: { "4": "", "5": "", "6": "" },
          fourPieceRuntimeInputs: {},
        },
      })
      const r = calc.calculate()
      return r.inCombat.panel.def - r.outOfCombat.panel.def
    }
    expect(robinDefBonus(26000, 12)).toBeCloseTo(1000, 2)
    expect(robinDefBonus(26000, 14)).toBeCloseTo(1075, 2)
    expect(robinDefBonus(26000, 16)).toBeCloseTo(1150, 2)
    expect(robinDefBonus(25999, 12)).toBeCloseTo(900, 2)
    expect(robinDefBonus(26000, 12, true)).toBeCloseTo(0, 2)
  })

  it("integrates directly with live data/agents.json and data/combat_buffs.json for Astra, Zhao, and Robin across normal and custom workbenches", () => {
    const buildStore = useBuildStore()

    // Live Astra: C0 +649.6, C2 +1002.24, half coverage +501.12, 0 coverage 0, core disabled 0
    buildStore.applyAgentConfig("yaojiayin", meta, {
      coreSkillLevel: "F",
      cinemaLevel: 0,
      wEngineId: "zzz_wiki_1107",
      wEngineModificationLevel: 1,
      skillLevels: { special: 12 },
    })
    const liveC0 = calculateInCombatPanel(browserCatalog, buildStore.buildInput(browserCatalog, meta, []))
    expect(liveC0.outOfCombat.panel.atk).toBe(1856)
    expect(liveC0.inCombat.panel.atk - liveC0.outOfCombat.panel.atk).toBeCloseTo(649.6, 2)

    buildStore.cinemaLevel = 2
    const liveC2 = calculateInCombatPanel(browserCatalog, buildStore.buildInput(browserCatalog, meta, []))
    expect(liveC2.inCombat.panel.atk - liveC2.outOfCombat.panel.atk).toBeCloseTo(1002.24, 2)

    buildStore.runtimeInputs = {
      "agent:yaojiayin.corePassive": { effects: { "yaojiayin-core-andante-atk": { coverage: 0.5 } } },
    }
    const liveC2Half = calculateInCombatPanel(browserCatalog, buildStore.buildInput(browserCatalog, meta, []))
    expect(liveC2Half.inCombat.panel.atk - liveC2Half.outOfCombat.panel.atk).toBeCloseTo(501.12, 2)

    // Live Astra aria_buff 12/14/16 scaling on self candidates
    for (const [level, dmg, cd] of [[12, 20, 25], [14, 22, 28], [16, 24, 31]] as const) {
      const aria = currentAgentBuffCandidates(meta, "yaojiayin", 2, "F", 0, { special: level })
        .find(item => item.id === "agent:yaojiayin.skill.aria_buff")
      expect(aria.effects.map((r: any) => r.value)).toEqual([dmg, cd])
    }

    // Live Astra teammate: single source input on core, 0 source inputs on C2, legacy 3429/2963 both orders capped at 1600
    const liveAstraTeam = teammateBuffCandidates(meta)
    expect(runtimeSourceGroups(liveAstraTeam.find(b => b.id === "yaojiayin.core_andante_atk"))).toHaveLength(1)
    expect(runtimeSourceGroups(liveAstraTeam.find(b => b.id === "yaojiayin.cinema_2.core_andante_atk_bonus"))).toHaveLength(0)

    for (const pair of [[3429, 2963], [2963, 3429]] as const) {
      const archive = {
        "yaojiayin.core_andante_atk": { effects: { yaojiayin_core_andante_atk_flat: { sourceValue: pair[0], coverage: 1 } } },
        "yaojiayin.cinema_2.core_andante_atk_bonus": { effects: { yaojiayin_cinema_2_core_atk_delta: { sourceValue: pair[1], coverage: 0.5 } } },
      }
      const snapshot = JSON.stringify(archive)
      buildStore.applyAgentConfig("zhu_yuan", meta, {
        selectedBuffIds: ["yaojiayin.core_andante_atk", "yaojiayin.cinema_2.core_andante_atk_bonus"],
        runtimeInputs: structuredClone(archive),
        buffPickerState: { teammateSlots: [{ teammateId: "yaojiayin", cinemaLevel: 2 }, null] },
      })
      const r = calculateInCombatPanel(browserCatalog, buildStore.buildInput(browserCatalog, meta, []))
      expect(r.inCombat.panel.atk - r.outOfCombat.panel.atk).toBeCloseTo(1600, 2)
      expect(JSON.stringify(buildStore.runtimeInputs)).toBe(snapshot)
    }

    // Live Zhao: self C2 = 20% (no double-dip with own teammate C2), teammate C2 = 15%
    buildStore.applyAgentConfig("zhao", meta, {
      coreSkillLevel: "F",
      cinemaLevel: 2,
      wEngineId: "zzz_wiki_1753",
      wEngineModificationLevel: 1,
      selectedBuffIds: ["zhao.cinema_2.heal_team_atk_pct"],
      combat: {
        manuallyUncheckedDefaultBuffIds: ["agent:zhao.corePassive", "wEngine:zzz_wiki_1753.team"],
      },
    })
    const liveZhaoSelf = calculateInCombatPanel(browserCatalog, buildStore.buildInput(browserCatalog, meta, []))
    expect(liveZhaoSelf.inCombat.panel.atk - liveZhaoSelf.outOfCombat.panel.atk)
      .toBeCloseTo(liveZhaoSelf.outOfCombat.panel.atk * 0.2, 2)

    buildStore.applyAgentConfig("zhu_yuan", meta, {
      selectedBuffIds: ["zhao.cinema_2.heal_team_atk_pct"],
      buffPickerState: { teammateSlots: [{ teammateId: "zhao", cinemaLevel: 2 }, null] },
    })
    buildStore.manuallyUncheckedDefaultBuffIds = buildStore.defaultBuffIds(meta)
    const liveZhaoTeam = calculateInCombatPanel(browserCatalog, buildStore.buildInput(browserCatalog, meta, []))
    expect(liveZhaoTeam.inCombat.panel.atk - liveZhaoTeam.outOfCombat.panel.atk)
      .toBeCloseTo(liveZhaoTeam.outOfCombat.panel.atk * 0.15, 2)
  })
})
