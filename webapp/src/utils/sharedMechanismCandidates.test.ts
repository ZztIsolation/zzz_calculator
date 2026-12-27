import { describe, expect, it, beforeEach } from "vitest"
import { createPinia, setActivePinia } from "pinia"
import { buildMeta, calculateInCombatPanel, normalizeCatalog, normalizeCatalogPayload, toWireCatalog } from "@core/calculator-core.js"
import { createCustomPanelCalculator } from "@core/customPanel-core.js"
import { buildCombatBuffGroups, currentAgentBuffCandidates, teammateBuffCandidates } from "@/utils/combatBuffs"
import { useBuildStore } from "@/stores/build"
import { readBuildSelectionDocument } from "@runtime/build-storage"
import { runtimeSourceGroups } from "@core/shared-combat.js"
import agentsJson from "../../../data/agents.json"
import combatBuffsJson from "../../../data/combat_buffs.json"
import agentSkillsJson from "../../../data/agent_skills.json"
import wEnginesJson from "../../../data/w_engines.json"
import driveDiscSetsJson from "../../../data/drive_disc_sets.json"
import anomalyEffectsJson from "../../../data/anomaly_effects.json"

const catalog = normalizeCatalogPayload({
  agentsRaw: agentsJson,
  combatBuffsRaw: combatBuffsJson,
  agentSkillsRaw: agentSkillsJson,
  wEnginesRaw: wEnginesJson,
  driveDiscSetsRaw: driveDiscSetsJson,
  anomalyEffectsRaw: anomalyEffectsJson,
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

  // Keep real 4E mechanisms referenced by C1 links that the Phase 3b fixture leaves untouched.
  for (const agentId of ["yaojiayin", "zhao"]) {
    const realAgent = agentsJson.agents.find((item: any) => item.id === agentId)!
    const patchedAgent = agentsRaw.agents.find((item: any) => item.id === agentId)!
    const existingIds = new Set(patchedAgent.combatBuffs.sharedMechanisms.map((item: any) => item.id))
    for (const mech of realAgent.combatBuffs.sharedMechanisms) {
      if (!existingIds.has(mech.id)) patchedAgent.combatBuffs.sharedMechanisms.push(structuredClone(mech))
    }
  }

  const normalized = normalizeCatalogPayload({
    agentsRaw,
    combatBuffsRaw,
    agentSkillsRaw: agentSkillsJson,
    wEnginesRaw: wEnginesJson,
    driveDiscSetsRaw: driveDiscSetsJson,
    anomalyEffectsRaw: anomalyEffectsJson,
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

  it("verifies Phase 4A Lucy (memory fixture and live catalog): 1-16 special scaling, 2266/2083/1923 caps, legacy 1923/0 preservation, and C4 followBuffCoverage", () => {
    const buildStore = useBuildStore()

    // 0. Memory fixture check (cloned catalog with modified Lucy L12 rate/bonus & C4 critDmg) proves single-source projection drives both sides
    const memAgentsRaw = structuredClone(agentsJson)
    const memCombatRaw = structuredClone(combatBuffsJson)
    const memLucy = memAgentsRaw.agents.find((a: any) => a.id === "lucy")!
    const memCheerMech = memLucy.combatBuffs.sharedMechanisms.find((m: any) => m.id === "cheer_on")!
    memCheerMech.skillScaling.parameters.rate[11] = 30
    memCheerMech.effects[0].formula.parameters.rate = 30
    const memC4Mech = memLucy.combatBuffs.sharedMechanisms.find((m: any) => m.id === "cheer_on_crit_dmg")!
    memC4Mech.effects[0].value = 15
    const memNorm = normalizeCatalogPayload({
      agentsRaw: memAgentsRaw,
      combatBuffsRaw: memCombatRaw,
      agentSkillsRaw: agentSkillsJson,
      wEnginesRaw: wEnginesJson,
      driveDiscSetsRaw: driveDiscSetsJson,
      anomalyEffectsRaw: anomalyEffectsJson,
    })
    const memCatalog = normalizeCatalog(toWireCatalog(memNorm))
    const memMeta = buildMeta(memCatalog)
    buildStore.applyAgentConfig("lucy", memMeta, {
      coreSkillLevel: "F",
      cinemaLevel: 4,
      wEngineId: "zzz_wiki_486",
      wEngineModificationLevel: 1,
      skillLevels: { special: 12 },
      combat: { manuallyUncheckedDefaultBuffIds: ["wEngine:zzz_wiki_486.team"] },
    })
    const memSelf = calculateInCombatPanel(memCatalog, buildStore.buildInput(memCatalog, memMeta, []))
    // 1282 * 0.30 + 88 = 472.6, C4 critDmg = +15%
    expect(memSelf.inCombat.panel.atk - 1282).toBeCloseTo(472.6, 2)
    expect((memSelf.inCombat.panel.critDmg - memSelf.outOfCombat.panel.critDmg) * 100).toBeCloseTo(15, 2)

    buildStore.applyAgentConfig("zhu_yuan", memMeta, {
      selectedBuffIds: ["lucy.ex_special_cheer_on", "lucy.cinema_4.cheer_on_crit_dmg"],
      runtimeInputs: { "lucy.ex_special_cheer_on": { effects: { lucy_ex_special_cheer_on_atk: { sourceValue: 1000, coverage: 0.5 } } } },
      buffPickerState: { teammateSlots: [{ teammateId: "lucy", cinemaLevel: 0 }, null] },
    })
    buildStore.manuallyUncheckedDefaultBuffIds = buildStore.defaultBuffIds(memMeta)
    const memTeam = calculateInCombatPanel(memCatalog, buildStore.buildInput(memCatalog, memMeta, []))
    // (1000 * 0.30 + 88) * 0.5 = 194, C4 critDmg 15% * 0.5 = 7.5%
    expect(memTeam.inCombat.panel.atk - memTeam.outOfCombat.panel.atk).toBeCloseTo(194, 2)
    expect((memTeam.inCombat.panel.critDmg - memTeam.outOfCombat.panel.critDmg) * 100).toBeCloseTo(7.5, 2)

    // 1. Live Lucy main agent: Lv12 at 1282 ATK -> +377.732; Lv14/Lv16 scaling & self+own teammate no double-dip
    buildStore.applyAgentConfig("lucy", meta, {
      coreSkillLevel: "F",
      cinemaLevel: 0,
      wEngineId: "zzz_wiki_486",
      wEngineModificationLevel: 1,
      skillLevels: { special: 12 },
      selectedBuffIds: ["lucy.ex_special_cheer_on", "lucy.cinema_4.cheer_on_crit_dmg"],
      combat: {
        manuallyUncheckedDefaultBuffIds: ["wEngine:zzz_wiki_486.team"],
      },
    })
    const selfL12 = calculateInCombatPanel(browserCatalog, buildStore.buildInput(browserCatalog, meta, []))
    expect(selfL12.outOfCombat.panel.atk).toBe(1282)
    expect(selfL12.inCombat.panel.atk - 1282).toBeCloseTo(377.732, 3)

    // Self candidate materialization across levels 12 / 14 / 16
    for (const [level, rate, bonus] of [[12, 22.6, 88], [14, 24.2, 96], [16, 25.8, 104]] as const) {
      const cand = currentAgentBuffCandidates(meta, "lucy", 4, "F", 0, { special: level })
        .find(item => item.id === "agent:lucy.skill.cheer_on")!
      expect(cand.effects[0].formula.parameters).toEqual({ rate, bonus })
      expect(cand.description.zhCN).toContain(`${rate}%`)
      expect(cand.description.zhCN).toContain(`+${bonus}`)
      expect(cand.description.zhCN).toContain(`${level}级`)
    }

    // Custom panel boundary checks: L12 (2265/2266), L14 (2082/2083), L16 (1922/1923)
    const customLucyCalc = (atk: number, specialLevel: number, opts: {
      cinemaLevel?: number
      cheerOnOff?: boolean
      cheerOnCoverage?: number
      c4Coverage?: number
    } = {}) => {
      buildStore.cinemaLevel = opts.cinemaLevel ?? 0
      buildStore.skillLevels = { ...buildStore.skillLevels, special: specialLevel }
      buildStore.manuallyUncheckedDefaultBuffIds = opts.cheerOnOff
        ? ["wEngine:zzz_wiki_486.team", "agent:lucy.skill.cheer_on"]
        : ["wEngine:zzz_wiki_486.team"]
      const rt: Record<string, any> = {}
      if (opts.cheerOnCoverage !== undefined) {
        rt["agent:lucy.skill.cheer_on"] = { effects: { lucy_self_cheer_on_atk: { coverage: opts.cheerOnCoverage } } }
      }
      if (opts.c4Coverage !== undefined) {
        rt["agent:lucy.cinema.4"] = { effects: { "lucy-c4-cheer-on-crit-dmg": { coverage: opts.c4Coverage } } }
      }
      buildStore.runtimeInputs = rt
      const shared = buildStore.buildInput(browserCatalog, meta, [])
      const calc = createCustomPanelCalculator(browserCatalog, {
        ...shared,
        customPanelConfig: {
          panel: { hp: 8025, atk, def: 612, critRate: 5, critDmg: 50, impact: 86, anomalyMastery: 94, anomalyProficiency: 93, penRatio: 0, penFlat: 0, energyRegen: 2.34 },
          fourPieceSetId: "",
          twoPieceSetId: "",
          mainStats: { "4": "", "5": "", "6": "" },
          fourPieceRuntimeInputs: {},
        },
      })
      const r = calc.calculate()
      return {
        atkDelta: r.inCombat.panel.atk - r.outOfCombat.panel.atk,
        critDmgDelta: (r.inCombat.panel.critDmg - r.outOfCombat.panel.critDmg) * 100,
      }
    }

    expect(customLucyCalc(2265, 12).atkDelta).toBeCloseTo(599.89, 2)
    expect(customLucyCalc(2266, 12).atkDelta).toBeCloseTo(600, 3)
    expect(customLucyCalc(2082, 14).atkDelta).toBeCloseTo(599.844, 3)
    expect(customLucyCalc(2083, 14).atkDelta).toBeCloseTo(600, 3)
    expect(customLucyCalc(1922, 16).atkDelta).toBeCloseTo(599.876, 3)
    expect(customLucyCalc(1923, 16).atkDelta).toBeCloseTo(600, 3)

    // C4 followBuffCoverage on Lucy self (no double-dip, single fold)
    expect(customLucyCalc(2266, 12, { cinemaLevel: 4 }).critDmgDelta).toBeCloseTo(10, 3)
    expect(customLucyCalc(2266, 12, { cinemaLevel: 4, cheerOnOff: true }).critDmgDelta).toBeCloseTo(0, 4)
    expect(customLucyCalc(2266, 12, { cinemaLevel: 4, cheerOnCoverage: 0 }).critDmgDelta).toBeCloseTo(0, 4)
    expect(customLucyCalc(2266, 12, { cinemaLevel: 4, cheerOnCoverage: 0.5 }).critDmgDelta).toBeCloseTo(5, 3)
    expect(customLucyCalc(2266, 12, { cinemaLevel: 4, cheerOnCoverage: 0.5, c4Coverage: 0.5 }).critDmgDelta).toBeCloseTo(2.5, 3)
    expect(customLucyCalc(2266, 12, { cinemaLevel: 4, c4Coverage: 0 }).critDmgDelta).toBeCloseTo(0, 4)

    // 2. Live Lucy teammate: new default 2266 caps 600 at C0/C3/C5; legacy 1923 & coverage 0 preserved; C4 followBuffCoverage
    const lucyTeamCheerOn = teammateBuffCandidates(meta).find(b => b.id === "lucy.ex_special_cheer_on")!
    expect(runtimeSourceGroups(lucyTeamCheerOn)[0]?.defaultValue).toBe(2266)

    const evalLucyTeammate = (opts: {
      cinemaLevel: number
      selectedBuffIds: string[]
      runtimeInputs?: Record<string, any>
    }) => {
      const archiveSnapshot = JSON.stringify(opts.runtimeInputs ?? {})
      buildStore.applyAgentConfig("zhu_yuan", meta, {
        selectedBuffIds: opts.selectedBuffIds,
        runtimeInputs: structuredClone(opts.runtimeInputs ?? {}),
        buffPickerState: { teammateSlots: [{ teammateId: "lucy", cinemaLevel: opts.cinemaLevel }, null] },
      })
      buildStore.manuallyUncheckedDefaultBuffIds = buildStore.defaultBuffIds(meta)
      const r = calculateInCombatPanel(browserCatalog, buildStore.buildInput(browserCatalog, meta, []))
      expect(JSON.stringify(buildStore.runtimeInputs)).toBe(archiveSnapshot)
      return {
        atkDelta: r.inCombat.panel.atk - r.outOfCombat.panel.atk,
        critDmgDelta: (r.inCombat.panel.critDmg - r.outOfCombat.panel.critDmg) * 100,
      }
    }

    // New selection default 2266 caps 600 across C0/C3/C5
    for (const c of [0, 3, 5]) {
      expect(evalLucyTeammate({ cinemaLevel: c, selectedBuffIds: ["lucy.ex_special_cheer_on"] }).atkDelta).toBeCloseTo(600, 3)
    }
    // Legacy hand-filled 1923 preserved across tiers: 522.598 / 561.366 / 600
    const legacy1923 = { "lucy.ex_special_cheer_on": { effects: { lucy_ex_special_cheer_on_atk: { sourceValue: 1923, coverage: 1 } } } }
    expect(evalLucyTeammate({ cinemaLevel: 0, selectedBuffIds: ["lucy.ex_special_cheer_on"], runtimeInputs: legacy1923 }).atkDelta).toBeCloseTo(522.598, 3)
    expect(evalLucyTeammate({ cinemaLevel: 3, selectedBuffIds: ["lucy.ex_special_cheer_on"], runtimeInputs: legacy1923 }).atkDelta).toBeCloseTo(561.366, 3)
    expect(evalLucyTeammate({ cinemaLevel: 5, selectedBuffIds: ["lucy.ex_special_cheer_on"], runtimeInputs: legacy1923 }).atkDelta).toBeCloseTo(600, 3)

    // Teammate C4 followBuffCoverage: off -> 0, half -> 5%, 0.5*0.5 -> 2.5%, explicit C4 cov 0 -> 0
    expect(evalLucyTeammate({ cinemaLevel: 4, selectedBuffIds: ["lucy.cinema_4.cheer_on_crit_dmg"] }).critDmgDelta).toBeCloseTo(0, 4)
    expect(evalLucyTeammate({
      cinemaLevel: 4,
      selectedBuffIds: ["lucy.ex_special_cheer_on", "lucy.cinema_4.cheer_on_crit_dmg"],
      runtimeInputs: { "lucy.ex_special_cheer_on": { effects: { lucy_ex_special_cheer_on_atk: { coverage: 0.5 } } } },
    }).critDmgDelta).toBeCloseTo(5, 3)
    expect(evalLucyTeammate({
      cinemaLevel: 4,
      selectedBuffIds: ["lucy.ex_special_cheer_on", "lucy.cinema_4.cheer_on_crit_dmg"],
      runtimeInputs: {
        "lucy.ex_special_cheer_on": { effects: { lucy_ex_special_cheer_on_atk: { coverage: 0.5 } } },
        "lucy.cinema_4.cheer_on_crit_dmg": { effects: { lucy_cinema_4_crit_dmg: { coverage: 0.5 } } },
      },
    }).critDmgDelta).toBeCloseTo(2.5, 3)
  })

  it("verifies Phase 4A Lucia (live catalog): darkbreaker 12/14/16 & 23999/24000/24001, non-rupture self panel, modeled chorus HP boundary, and C2 separation", () => {
    const buildStore = useBuildStore()

    // 1. Lucia main agent: self darkbreaker resolves 900/948/996 in activeEffects.resolvedStats, panel sheerForce stays 0, Ult damage unaffected
    buildStore.applyAgentConfig("lucia_elowen", meta, {
      coreSkillLevel: "F",
      cinemaLevel: 0,
      wEngineId: "zzz_wiki_1611",
      wEngineModificationLevel: 1,
      skillLevels: { special: 12 },
      selectedBuffIds: [
        "lucia_elowen.core_dream_song",
        "lucia_elowen.ex_special_darkbreaker_sheer_force",
        "lucia_elowen.additional_long_night_crit_dmg",
        "lucia_elowen.cinema_1_dream_song_res_ignore",
      ],
    })
    const evalLuciaCustom = (hp: number, specialLevel: number, disableDarkbreaker = false) => {
      buildStore.skillLevels = { ...buildStore.skillLevels, special: specialLevel }
      buildStore.manuallyUncheckedDefaultBuffIds = disableDarkbreaker
        ? ["agent:lucia_elowen.skill.darkbreaker", "agent:lucia_elowen.skill.chorus_hp_final_hit"]
        : ["agent:lucia_elowen.skill.chorus_hp_final_hit"]
      const shared = buildStore.buildInput(browserCatalog, meta, [])
      const calc = createCustomPanelCalculator(browserCatalog, {
        ...shared,
        customPanelConfig: {
          panel: { hp, atk: 1471, def: 594, critRate: 5, critDmg: 50, impact: 83, anomalyMastery: 96, anomalyProficiency: 95, penRatio: 0, penFlat: 0, energyRegen: 1.56 },
          fourPieceSetId: "",
          twoPieceSetId: "",
          mainStats: { "4": "", "5": "", "6": "" },
          fourPieceRuntimeInputs: {},
        },
      })
      const r = calc.calculate()
      const darkbreakerEntry = (r.inCombat.activeEffects ?? []).find((e: any) => e.key === "agent:lucia_elowen.skill.darkbreaker")
      const resolvedSheer = darkbreakerEntry?.resolvedStats?.find((s: any) => s.stat === "sheerForceFlat")?.value ?? 0
      return {
        panelSheerForce: r.inCombat.panel.sheerForce ?? 0,
        resolvedSheer,
        finalDamage: r.damage.finalDamage,
        name: darkbreakerEntry?.name?.zhCN ?? darkbreakerEntry?.name ?? "",
      }
    }

    const lowHp = evalLuciaCustom(11021, 12)
    const cap12 = evalLuciaCustom(24000, 12)
    const cap12Off = evalLuciaCustom(24000, 12, true)
    const cap14 = evalLuciaCustom(24000, 14)
    const cap16 = evalLuciaCustom(24000, 16)
    const belowCap12 = evalLuciaCustom(23999, 12)
    const overCap12 = evalLuciaCustom(24001, 12)

    expect(cap12.name).toBe("破暗（12级）")
    expect(cap14.name).toBe("破暗（14级）")
    expect(cap16.name).toBe("破暗（16级）")
    expect(belowCap12.resolvedSheer).toBeCloseTo(892.6, 2)
    expect(cap12.resolvedSheer).toBeCloseTo(900, 2)
    expect(overCap12.resolvedSheer).toBeCloseTo(900, 2)
    expect(cap14.resolvedSheer).toBeCloseTo(948, 2)
    expect(cap16.resolvedSheer).toBeCloseTo(996, 2)
    // Non-rupture main agent never settles by sheerForce. The chorus HP term is
    // explicitly disabled in this support-panel test and is covered by Lucia's
    // dedicated damage regression.
    expect(cap12.panelSheerForce).toBe(0)
    expect(cap16.panelSheerForce).toBe(0)
    expect(cap12.finalDamage).toBeCloseTo(cap12Off.finalDamage, 4)
    expect(cap12.finalDamage).toBeCloseTo(lowHp.finalDamage, 4)

    // 2. Lucia teammate on Yixuan (Rupture): 12/14/16 tiers & 23999/24000/24001 + standalone C2 sheerDmgBonus
    const evalLuciaTeamOnYixuan = (hp: number, cinemaLevel: number, extraIds: string[] = []) => {
      buildStore.applyAgentConfig("yixuan", meta, {
        selectedBuffIds: ["lucia_elowen.ex_special_darkbreaker_sheer_force", ...extraIds],
        runtimeInputs: {
          "lucia_elowen.ex_special_darkbreaker_sheer_force": {
            effects: { lucia_elowen_ex_special_sheer_force: { sourceValue: hp, coverage: 1 } },
          },
        },
        buffPickerState: { teammateSlots: [{ teammateId: "lucia_elowen", cinemaLevel }, null] },
      })
      buildStore.manuallyUncheckedDefaultBuffIds = buildStore.defaultBuffIds(meta)
      const r = calculateInCombatPanel(browserCatalog, buildStore.buildInput(browserCatalog, meta, []))
      const c2Entry = (r.inCombat.activeEffects ?? []).find((e: any) => e.key === "lucia_elowen.cinema_2_darkbreaker_sheer_dmg")
      const sheerMod = (c2Entry?.resolvedDamageModifiers ?? []).find((m: any) => m.kind === "sheerDmgBonus")
      return {
        sheerDelta: r.inCombat.panel.sheerForce - r.outOfCombat.panel.sheerForce,
        sheerDmgBonus: sheerMod?.value ?? 0,
        allResIgnore: r.inCombat.buffTotals.allResIgnore,
        critDmgDelta: (r.inCombat.panel.critDmg - r.outOfCombat.panel.critDmg) * 100,
        finalDamage: r.damage.finalDamage,
      }
    }

    expect(evalLuciaTeamOnYixuan(23999, 0).sheerDelta).toBeCloseTo(892.6, 2)
    expect(evalLuciaTeamOnYixuan(24000, 0).sheerDelta).toBeCloseTo(900, 2)
    expect(evalLuciaTeamOnYixuan(24001, 0).sheerDelta).toBeCloseTo(900, 2)
    expect(evalLuciaTeamOnYixuan(24000, 3).sheerDelta).toBeCloseTo(948, 2)
    expect(evalLuciaTeamOnYixuan(23999, 5).sheerDelta).toBeCloseTo(987.8, 2)
    expect(evalLuciaTeamOnYixuan(24000, 5).sheerDelta).toBeCloseTo(996, 2)
    expect(evalLuciaTeamOnYixuan(24001, 5).sheerDelta).toBeCloseTo(996, 2)

    const withoutC2 = evalLuciaTeamOnYixuan(24000, 2, [
      "lucia_elowen.additional_long_night_crit_dmg",
      "lucia_elowen.cinema_1_dream_song_res_ignore",
    ])
    const fullTeam = evalLuciaTeamOnYixuan(24000, 2, [
      "lucia_elowen.additional_long_night_crit_dmg",
      "lucia_elowen.cinema_1_dream_song_res_ignore",
      "lucia_elowen.cinema_2_darkbreaker_sheer_dmg",
    ])
    expect(fullTeam.critDmgDelta).toBeCloseTo(30, 3)
    expect(fullTeam.allResIgnore).toBeCloseTo(0.18, 4)
    expect(fullTeam.sheerDmgBonus).toBeCloseTo(0.15, 4)
    expect(fullTeam.finalDamage / withoutC2.finalDamage).toBeCloseTo(1.15, 4)
  })

  it("verifies Phase 4B memory fixture single-source edits propagate to both self and teammate sides for Soukaku, Pan Yinhu, and Caesar", () => {
    const buildStore = useBuildStore()
    const memAgentsRaw = structuredClone(agentsJson)
    const memCombatRaw = structuredClone(combatBuffsJson)

    // Mutate one shared mechanism on each of the 3 agents in memory
    const memSoukaku = memAgentsRaw.agents.find((a: any) => a.id === "soukaku")!
    memSoukaku.combatBuffs.sharedMechanisms.find((m: any) => m.id === "fly_the_flag_ice_dmg")!.effects[0].value = 25

    const memPan = memAgentsRaw.agents.find((a: any) => a.id === "pan_yinhu")!
    memPan.combatBuffs.sharedMechanisms.find((m: any) => m.id === "stupefaction_c1_dmg")!.effects[0].value = 16

    const memCaesar = memAgentsRaw.agents.find((a: any) => a.id === "caesar_king")!
    memCaesar.combatBuffs.sharedMechanisms.find((m: any) => m.id === "radiant_aegis_c2_amplify")!.buffModifiers[0].factor = 1.25

    const memNorm = normalizeCatalogPayload({
      agentsRaw: memAgentsRaw,
      combatBuffsRaw: memCombatRaw,
      agentSkillsRaw: agentSkillsJson,
      wEnginesRaw: wEnginesJson,
      driveDiscSetsRaw: driveDiscSetsJson,
      anomalyEffectsRaw: anomalyEffectsJson,
    })
    const memCatalog = normalizeCatalog(toWireCatalog(memNorm))
    const memMeta = buildMeta(memCatalog)

    // Soukaku self + teammate iceDmg both reflect 25%
    buildStore.applyAgentConfig("soukaku", memMeta, {
      coreSkillLevel: "F",
      cinemaLevel: 0,
      wEngineId: "zzz_wiki_215",
      combat: { manuallyUncheckedDefaultBuffIds: ["wEngine:zzz_wiki_215.self", "wEngine:zzz_wiki_215.team", "agent:soukaku.corePassive"] },
    })
    const soukakuSelf = calculateInCombatPanel(memCatalog, buildStore.buildInput(memCatalog, memMeta, []))
    expect(soukakuSelf.inCombat.buffTotals.iceDmg * 100).toBeCloseTo(25, 3)

    buildStore.applyAgentConfig("zhu_yuan", memMeta, {
      selectedBuffIds: ["soukaku.additional_ice_damage"],
      buffPickerState: { teammateSlots: [{ teammateId: "soukaku", cinemaLevel: 0 }, null] },
    })
    buildStore.manuallyUncheckedDefaultBuffIds = buildStore.defaultBuffIds(memMeta)
    const soukakuTeam = calculateInCombatPanel(memCatalog, buildStore.buildInput(memCatalog, memMeta, []))
    expect(soukakuTeam.inCombat.buffTotals.iceDmg * 100).toBeCloseTo(25, 3)

    // Pan Yinhu self + teammate C1 (16% with 50% Stupefaction -> 20*0.5 + 16*0.5 = 18%)
    buildStore.applyAgentConfig("pan_yinhu", memMeta, {
      coreSkillLevel: "F",
      cinemaLevel: 1,
      wEngineId: "zzz_wiki_1345",
      selectedBuffIds: ["agent:pan_yinhu.cinema.1"],
      runtimeInputs: { "agent:pan_yinhu.additionalAbility": { effects: { "pan-yinhu-additional-stupefaction-dmg": { coverage: 0.5 } } } },
      combat: { manuallyUncheckedDefaultBuffIds: ["wEngine:zzz_wiki_1345.self", "wEngine:zzz_wiki_1345.team"] },
    })
    const panSelf = calculateInCombatPanel(memCatalog, buildStore.buildInput(memCatalog, memMeta, []))
    expect(panSelf.inCombat.buffTotals.dmgBonus * 100).toBeCloseTo(18, 3)

    buildStore.applyAgentConfig("zhu_yuan", memMeta, {
      selectedBuffIds: ["pan_yinhu.additional_stupefaction_dmg", "pan_yinhu.cinema_1_stupefaction_dmg"],
      runtimeInputs: { "pan_yinhu.additional_stupefaction_dmg": { effects: { pan_yinhu_additional_stupefaction_dmg: { coverage: 0.5 } } } },
      buffPickerState: { teammateSlots: [{ teammateId: "pan_yinhu", cinemaLevel: 1 }, null] },
    })
    buildStore.manuallyUncheckedDefaultBuffIds = buildStore.defaultBuffIds(memMeta)
    const panTeam = calculateInCombatPanel(memCatalog, buildStore.buildInput(memCatalog, memMeta, []))
    expect(panTeam.inCombat.buffTotals.dmgBonus * 100).toBeCloseTo(18, 3)

    // Caesar self + teammate C2 factor 1.25 -> 1000 * 1.25 = +1250
    buildStore.applyAgentConfig("caesar_king", memMeta, {
      coreSkillLevel: "F",
      cinemaLevel: 2,
      wEngineId: "zzz_wiki_603",
      selectedBuffIds: ["agent:caesar_king.cinema.2"],
      combat: { manuallyUncheckedDefaultBuffIds: ["agent:caesar_king.additionalAbility", "wEngine:zzz_wiki_603.self", "wEngine:zzz_wiki_603.team"] },
    })
    const caesarSelf = calculateInCombatPanel(memCatalog, buildStore.buildInput(memCatalog, memMeta, []))
    expect(caesarSelf.inCombat.panel.atk - caesarSelf.outOfCombat.panel.atk).toBeCloseTo(1250, 2)

    buildStore.applyAgentConfig("zhu_yuan", memMeta, {
      selectedBuffIds: ["caesar.core_radiant_aegis_atk", "caesar.cinema_2_core_atk_amplify"],
      buffPickerState: { teammateSlots: [{ teammateId: "caesar_king", cinemaLevel: 2 }, null] },
    })
    buildStore.manuallyUncheckedDefaultBuffIds = buildStore.defaultBuffIds(memMeta)
    const caesarTeam = calculateInCombatPanel(memCatalog, buildStore.buildInput(memCatalog, memMeta, []))
    expect(caesarTeam.inCombat.panel.atk - caesarTeam.outOfCombat.panel.atk).toBeCloseTo(1250, 2)
  })

  it("verifies Phase 4B live Soukaku: 2499/2500/2501 & A/C/F scaling, independent vortex/ice/C4, signature W-Engine & C6 isolation, and teammate defaults/preservation", () => {
    const buildStore = useBuildStore()
    const soukakuTeamCore = teammateBuffCandidates(meta).find(b => b.id === "soukaku.core_fly_the_flag_atk")!
    expect(runtimeSourceGroups(soukakuTeamCore)[0]?.defaultValue).toBe(2500)

    // Custom panel on Soukaku main agent: A/C/F scaling, 2499/2500/2501 boundaries, half/0 coverage, self+own teammate no double-dip
    buildStore.applyAgentConfig("soukaku", meta, {
      coreSkillLevel: "F",
      cinemaLevel: 4,
      wEngineId: "zzz_wiki_215",
      selectedBuffIds: [
        "agent:soukaku.cinema.4",
        "soukaku.core_fly_the_flag_atk",
        "soukaku.additional_ice_damage",
        "soukaku.cinema_4.fly_the_flag_ice_res_reduction",
      ],
      combat: { manuallyUncheckedDefaultBuffIds: ["wEngine:zzz_wiki_215.self", "wEngine:zzz_wiki_215.team"] },
    })
    const evalSoukakuCustom = (atk: number, coreLevel = "F", opts: { coreOff?: boolean, coreCov?: number } = {}) => {
      buildStore.coreSkillLevel = coreLevel
      buildStore.manuallyUncheckedDefaultBuffIds = opts.coreOff
        ? ["wEngine:zzz_wiki_215.self", "wEngine:zzz_wiki_215.team", "agent:soukaku.corePassive"]
        : ["wEngine:zzz_wiki_215.self", "wEngine:zzz_wiki_215.team"]
      buildStore.runtimeInputs = opts.coreCov !== undefined
        ? { "agent:soukaku.corePassive": { effects: { "soukaku-core-fly-the-flag-atk": { coverage: opts.coreCov } } } }
        : {}
      const shared = buildStore.buildInput(browserCatalog, meta, [])
      const calc = createCustomPanelCalculator(browserCatalog, {
        ...shared,
        customPanelConfig: {
          panel: { hp: 8000, atk, def: 600, critRate: 5, critDmg: 50, impact: 86, anomalyMastery: 94, anomalyProficiency: 93, penRatio: 0, penFlat: 0, energyRegen: 1.56 },
          fourPieceSetId: "",
          twoPieceSetId: "",
          mainStats: { "4": "", "5": "", "6": "" },
          fourPieceRuntimeInputs: {},
        },
      })
      const r = calc.calculate()
      return {
        atkDelta: r.inCombat.panel.atk - r.outOfCombat.panel.atk,
        iceDmgPct: r.inCombat.buffTotals.iceDmg * 100,
        iceResRedPct: r.inCombat.buffTotals.enemyIceResReduction * 100,
      }
    }

    expect(evalSoukakuCustom(2499, "F").atkDelta).toBeCloseTo(999.6, 2)
    expect(evalSoukakuCustom(2500, "F").atkDelta).toBeCloseTo(1000, 2)
    expect(evalSoukakuCustom(2501, "F").atkDelta).toBeCloseTo(1000, 2)
    expect(evalSoukakuCustom(2500, "A").atkDelta).toBeCloseTo(625, 2) // 0.25 * 2500
    expect(evalSoukakuCustom(2500, "C").atkDelta).toBeCloseTo(850, 2) // 0.34 * 2500
    expect(evalSoukakuCustom(2500, "F", { coreCov: 0.5 }).atkDelta).toBeCloseTo(500, 2)
    expect(evalSoukakuCustom(2500, "F", { coreCov: 0 }).atkDelta).toBeCloseTo(0, 4)

    // Core off does NOT suppress independent additional iceDmg (+20%) or C4 iceResReduction (-10%)
    const coreOffRes = evalSoukakuCustom(2500, "F", { coreOff: true })
    expect(coreOffRes.atkDelta).toBeCloseTo(0, 4)
    expect(coreOffRes.iceDmgPct).toBeCloseTo(20, 3)
    expect(coreOffRes.iceResRedPct).toBeCloseTo(10, 3)

    // Teammate Soukaku on Zhu Yuan: default 2500 -> +1000, legacy 2499 -> +999.6, explicit 0 & coverage 0 preserved; W-Engine team buff stays independent
    const evalSoukakuTeam = (selectedBuffIds: string[], runtimeInputs: Record<string, any> = {}, addedBuffs: any[] = []) => {
      const snap = JSON.stringify(runtimeInputs)
      buildStore.applyAgentConfig("zhu_yuan", meta, {
        selectedBuffIds,
        runtimeInputs: structuredClone(runtimeInputs),
        addedBuffs,
        buffPickerState: { teammateSlots: [{ teammateId: "soukaku", cinemaLevel: 4 }, null] },
      })
      buildStore.manuallyUncheckedDefaultBuffIds = buildStore.defaultBuffIds(meta)
      const r = calculateInCombatPanel(browserCatalog, buildStore.buildInput(browserCatalog, meta, []))
      expect(JSON.stringify(buildStore.runtimeInputs)).toBe(snap)
      return {
        atkDelta: r.inCombat.panel.atk - r.outOfCombat.panel.atk,
        iceDmgPct: r.inCombat.buffTotals.iceDmg * 100,
        iceResRedPct: r.inCombat.buffTotals.enemyIceResReduction * 100,
        critRateDelta: (r.inCombat.panel.critRate - r.outOfCombat.panel.critRate) * 100,
      }
    }

    expect(evalSoukakuTeam(["soukaku.core_fly_the_flag_atk"]).atkDelta).toBeCloseTo(1000, 2)
    expect(evalSoukakuTeam(["soukaku.core_fly_the_flag_atk"], {
      "soukaku.core_fly_the_flag_atk": { effects: { soukaku_core_fly_the_flag_atk: { sourceValue: 2499, coverage: 1 } } },
    }).atkDelta).toBeCloseTo(999.6, 2)
    expect(evalSoukakuTeam(["soukaku.core_fly_the_flag_atk"], {
      "soukaku.core_fly_the_flag_atk": { effects: { soukaku_core_fly_the_flag_atk: { sourceValue: 0, coverage: 1 } } },
    }).atkDelta).toBeCloseTo(0, 4)
    expect(evalSoukakuTeam(["soukaku.core_fly_the_flag_atk"], {
      "soukaku.core_fly_the_flag_atk": { effects: { soukaku_core_fly_the_flag_atk: { sourceValue: 2500, coverage: 0 } } },
    }).atkDelta).toBeCloseTo(0, 4)

    // Independent iceDmg / C4 without core, and no leak of self Oni Mask critRate or W-Engine self iceDmg
    const independentTeam = evalSoukakuTeam(
      ["soukaku.additional_ice_damage", "soukaku.cinema_4.fly_the_flag_ice_res_reduction", "wEngine:zzz_wiki_215.team"],
      {},
      [{ id: "wEngine:zzz_wiki_215.team", sourceCategory: "wEngine", sourceKind: "wEngineTeam", wEngineModificationLevel: 1 }],
    )
    expect(independentTeam.iceDmgPct).toBeCloseTo(20, 3) // Only Soukaku additional, NOT W-Engine self iceDmg
    expect(independentTeam.iceResRedPct).toBeCloseTo(10, 3)
    expect(independentTeam.critRateDelta).toBeCloseTo(0, 4)
    expect(independentTeam.atkDelta).toBeGreaterThan(0) // W-Engine team atk% works independently
  })

  it("verifies Phase 4B live Pan Yinhu: teammate-only Open Meridians 3000->540/C6->720, self never gets sheerForce, and Stupefaction+C1 followBuffCoverage", () => {
    const buildStore = useBuildStore()

    // 1. Pan Yinhu main agent: stacking all self + own 4 teammate buffs NEVER adds sheerForce; Stupefaction+C1 folds once
    const evalPanSelf = (opts: { additionalOff?: boolean, additionalCov?: number, c1On?: boolean, c1Cov?: number } = {}) => {
      const selected = [
        ...(opts.c1On ? ["agent:pan_yinhu.cinema.1"] : []),
        "pan_yinhu.core_open_meridians_sheer_force",
        "pan_yinhu.additional_stupefaction_dmg",
        "pan_yinhu.cinema_1_stupefaction_dmg",
        "pan_yinhu.cinema_6_open_meridians_amplify",
      ]
      const rt: Record<string, any> = {}
      if (opts.additionalCov !== undefined) {
        rt["agent:pan_yinhu.additionalAbility"] = { effects: { "pan-yinhu-additional-stupefaction-dmg": { coverage: opts.additionalCov } } }
      }
      if (opts.c1Cov !== undefined) {
        rt["agent:pan_yinhu.cinema.1"] = { effects: { "pan-yinhu-c1-stupefaction-dmg": { coverage: opts.c1Cov } } }
      }
      const snap = JSON.stringify(rt)
      buildStore.applyAgentConfig("pan_yinhu", meta, {
        coreSkillLevel: "F",
        cinemaLevel: 6,
        wEngineId: "zzz_wiki_1345",
        selectedBuffIds: selected,
        runtimeInputs: structuredClone(rt),
        combat: {
          manuallyUncheckedDefaultBuffIds: [
            "wEngine:zzz_wiki_1345.self",
            "wEngine:zzz_wiki_1345.team",
            ...(opts.additionalOff ? ["agent:pan_yinhu.additionalAbility"] : []),
          ],
        },
      })
      const r = calculateInCombatPanel(browserCatalog, buildStore.buildInput(browserCatalog, meta, []))
      expect(JSON.stringify(buildStore.runtimeInputs)).toBe(snap)
      return {
        sheerForceFlat: r.inCombat.buffTotals.sheerForceFlat ?? 0,
        dmgBonusPct: r.inCombat.buffTotals.dmgBonus * 100,
      }
    }

    expect(evalPanSelf({ c1On: true })).toEqual({ sheerForceFlat: 0, dmgBonusPct: expect.closeTo(30, 3) })
    expect(evalPanSelf({ c1On: true, additionalCov: 0.5 })).toEqual({ sheerForceFlat: 0, dmgBonusPct: expect.closeTo(15, 3) })
    expect(evalPanSelf({ c1On: true, additionalOff: true })).toEqual({ sheerForceFlat: 0, dmgBonusPct: expect.closeTo(0, 4) })
    expect(evalPanSelf({ c1On: true, additionalCov: 0 })).toEqual({ sheerForceFlat: 0, dmgBonusPct: expect.closeTo(0, 4) })
    expect(evalPanSelf({ c1On: true, c1Cov: 0 })).toEqual({ sheerForceFlat: 0, dmgBonusPct: expect.closeTo(20, 3) })

    // 2. Teammate Open Meridians on Yixuan (Rupture): 2999/3000/3001 -> 539.82/540/540, C6 -> 719.76/720/720, core off -> C6 yields 0
    const evalPanSheerOnYixuan = (selectedBuffIds: string[], runtimeInputs: Record<string, any> = {}) => {
      const snap = JSON.stringify(runtimeInputs)
      buildStore.applyAgentConfig("yixuan", meta, {
        selectedBuffIds,
        runtimeInputs: structuredClone(runtimeInputs),
        buffPickerState: { teammateSlots: [{ teammateId: "pan_yinhu", cinemaLevel: 6 }, null] },
      })
      buildStore.manuallyUncheckedDefaultBuffIds = buildStore.defaultBuffIds(meta)
      const r = calculateInCombatPanel(browserCatalog, buildStore.buildInput(browserCatalog, meta, []))
      expect(JSON.stringify(buildStore.runtimeInputs)).toBe(snap)
      return r.inCombat.panel.sheerForce - r.outOfCombat.panel.sheerForce
    }

    const coreId = "pan_yinhu.core_open_meridians_sheer_force"
    const c6Id = "pan_yinhu.cinema_6_open_meridians_amplify"
    const coreRt = (sourceValue: number, coverage = 1) => ({ [coreId]: { effects: { pan_yinhu_core_sheer_force: { sourceValue, coverage } } } })
    expect(evalPanSheerOnYixuan([coreId], coreRt(2999))).toBeCloseTo(539.82, 2)
    expect(evalPanSheerOnYixuan([coreId], coreRt(3000))).toBeCloseTo(540, 2)
    expect(evalPanSheerOnYixuan([coreId], coreRt(3001))).toBeCloseTo(540, 2)
    expect(evalPanSheerOnYixuan([coreId, c6Id], coreRt(2999))).toBeCloseTo(719.76, 2)
    expect(evalPanSheerOnYixuan([coreId, c6Id], coreRt(3000))).toBeCloseTo(720, 2)
    expect(evalPanSheerOnYixuan([coreId, c6Id], coreRt(3001))).toBeCloseTo(720, 2)
    expect(evalPanSheerOnYixuan([coreId, c6Id], coreRt(3000, 0.5))).toBeCloseTo(360, 2)
    expect(evalPanSheerOnYixuan([coreId, c6Id], coreRt(3000, 0))).toBeCloseTo(0, 4)
    expect(evalPanSheerOnYixuan([coreId, c6Id], coreRt(0, 1))).toBeCloseTo(0, 4)
    expect(evalPanSheerOnYixuan([c6Id])).toBeCloseTo(0, 4)

    // 3. Teammate Stupefaction + C1 on Zhu Yuan: 30% / half 15% / base off 0% / legacy C1 cov 0 preserved
    const addId = "pan_yinhu.additional_stupefaction_dmg"
    const c1Id = "pan_yinhu.cinema_1_stupefaction_dmg"
    const evalPanDmgOnZhuYuan = (selectedBuffIds: string[], runtimeInputs: Record<string, any> = {}) => {
      const snap = JSON.stringify(runtimeInputs)
      buildStore.applyAgentConfig("zhu_yuan", meta, {
        selectedBuffIds,
        runtimeInputs: structuredClone(runtimeInputs),
        buffPickerState: { teammateSlots: [{ teammateId: "pan_yinhu", cinemaLevel: 1 }, null] },
      })
      buildStore.manuallyUncheckedDefaultBuffIds = buildStore.defaultBuffIds(meta)
      const r = calculateInCombatPanel(browserCatalog, buildStore.buildInput(browserCatalog, meta, []))
      expect(JSON.stringify(buildStore.runtimeInputs)).toBe(snap)
      return r.inCombat.buffTotals.dmgBonus * 100
    }
    expect(evalPanDmgOnZhuYuan([addId, c1Id])).toBeCloseTo(30, 3)
    expect(evalPanDmgOnZhuYuan([addId, c1Id], {
      [addId]: { effects: { pan_yinhu_additional_stupefaction_dmg: { coverage: 0.5 } } },
    })).toBeCloseTo(15, 3)
    expect(evalPanDmgOnZhuYuan([c1Id])).toBeCloseTo(0, 4)
    expect(evalPanDmgOnZhuYuan([addId, c1Id], {
      [addId]: { effects: { pan_yinhu_additional_stupefaction_dmg: { coverage: 0 } } },
    })).toBeCloseTo(0, 4)
    expect(evalPanDmgOnZhuYuan([addId, c1Id], {
      [addId]: { effects: { pan_yinhu_additional_stupefaction_dmg: { coverage: 1 } } },
      [c1Id]: { effects: { pan_yinhu_cinema_1_stupefaction_dmg: { coverage: 0 } } },
    })).toBeCloseTo(20, 3)
  })

  it("verifies Phase 4B live Caesar: core A/C/F 135/400/1000, C2 x1.5->1500 & 0 when core off, C1/additional, impact 123/174.66 no feedback, and C6 isolation", () => {
    const buildStore = useBuildStore()

    // 1. Caesar main agent: A/C/F fixed ATK, C2 x1.5, core off -> C2 yields 0, impact 123 & 174.66 unaffected by buffs
    const evalCaesarSelf = (coreLevel: string, opts: {
      c2On?: boolean
      coreOff?: boolean
      coreCov?: number
      c1On?: boolean
      withImpactGear?: boolean
    } = {}) => {
      const discs = opts.withImpactGear
        ? [
            { id: "d1", setId: "shockstar_disco", partition: 1, rarity: "S", level: 15, mainStat: { stat: "hpFlat", value: 2200 }, subStats: [] },
            { id: "d6", setId: "shockstar_disco", partition: 6, rarity: "S", level: 15, mainStat: { stat: "impact", value: 18 }, subStats: [] },
          ]
        : []
      buildStore.applyAgentConfig("caesar_king", meta, {
        coreSkillLevel: coreLevel,
        cinemaLevel: 2,
        wEngineId: opts.withImpactGear ? "zzz_wiki_799" : "zzz_wiki_215", // Tusks of Fury 18% impact, 215 has no impact
        wEngineModificationLevel: 1,
        selectedBuffIds: [
          ...(opts.coreOff ? [] : ["agent:caesar_king.corePassive"]),
          "agent:caesar_king.additionalAbility",
          ...(opts.c2On ? ["agent:caesar_king.cinema.2"] : []),
          ...(opts.c1On ? ["agent:caesar_king.cinema.1"] : []),
          // Selecting own teammate entries on main must stay excluded via excludedAgentIds
          "caesar.core_radiant_aegis_atk",
          "caesar.cinema_2_core_atk_amplify",
          "caesar.cinema_1_aegis_res_reduction",
          "caesar.additional_battle_spirit_dmg",
        ],
        runtimeInputs: opts.coreCov !== undefined
          ? { "agent:caesar_king.corePassive": { effects: { "caesar-core-radiant-aegis-atk": { coverage: opts.coreCov } } } }
          : {},
        combat: {
          manuallyUncheckedDefaultBuffIds: [
            "agent:caesar_king.corePassive",
            "agent:caesar_king.additionalAbility",
            "agent:caesar_king.cinema.1",
            "agent:caesar_king.cinema.2",
            "wEngine:zzz_wiki_799.self",
            "wEngine:zzz_wiki_799.team",
            "wEngine:zzz_wiki_603.self",
            "wEngine:zzz_wiki_603.team",
            "wEngine:zzz_wiki_215.self",
            "wEngine:zzz_wiki_215.team",
          ],
        },
      })
      const r = calculateInCombatPanel(browserCatalog, buildStore.buildInput(browserCatalog, meta, discs))
      return {
        atkDelta: r.inCombat.panel.atk - r.outOfCombat.panel.atk,
        outImpact: r.outOfCombat.panel.impact,
        inImpact: r.inCombat.panel.impact,
        dmgBonusPct: r.inCombat.buffTotals.dmgBonus * 100,
        resRedPct: r.inCombat.buffTotals.enemyResReduction * 100,
      }
    }

    expect(evalCaesarSelf("A").atkDelta).toBeCloseTo(135, 2)
    expect(evalCaesarSelf("C").atkDelta).toBeCloseTo(400, 2)
    expect(evalCaesarSelf("F").atkDelta).toBeCloseTo(1000, 2)
    expect(evalCaesarSelf("F", { c2On: true }).atkDelta).toBeCloseTo(1500, 2)
    expect(evalCaesarSelf("F", { c2On: true, coreCov: 0.5 }).atkDelta).toBeCloseTo(750, 2)
    expect(evalCaesarSelf("F", { c2On: true, coreOff: true }).atkDelta).toBeCloseTo(0, 4)
    expect(evalCaesarSelf("F", { c2On: true, coreCov: 0 }).atkDelta).toBeCloseTo(0, 4)

    // Impact 123 bare and 174.66 with Fang + 6-slot impact + Shockstar 2pc never feeds back into ATK or changes from buffs
    const bareF = evalCaesarSelf("F", { c1On: true, c2On: true })
    expect(bareF.outImpact).toBeCloseTo(123, 2)
    expect(bareF.inImpact).toBeCloseTo(123, 2)
    expect(bareF.resRedPct).toBeCloseTo(15, 3)
    expect(bareF.dmgBonusPct).toBeCloseTo(25, 3)

    const gearedF = evalCaesarSelf("F", { c2On: true, withImpactGear: true })
    expect(gearedF.outImpact).toBeCloseTo(174.66, 2)
    expect(gearedF.inImpact).toBeCloseTo(174.66, 2)
    expect(gearedF.atkDelta).toBeCloseTo(1500, 2)
    expect(gearedF.inImpact * 1.2).toBeCloseTo(209.592, 3) // unmodeled in-combat +20% reference check

    // 2. Teammate Caesar on Zhu Yuan: +1000 / C2 +1500 / half 750 / core off 0 / independent C1 -15% res & +25% dmg, no C6 crit leak
    const evalCaesarTeam = (selectedBuffIds: string[], runtimeInputs: Record<string, any> = {}) => {
      buildStore.applyAgentConfig("zhu_yuan", meta, {
        selectedBuffIds,
        runtimeInputs: structuredClone(runtimeInputs),
        buffPickerState: { teammateSlots: [{ teammateId: "caesar_king", cinemaLevel: 2 }, null] },
      })
      buildStore.manuallyUncheckedDefaultBuffIds = buildStore.defaultBuffIds(meta)
      const r = calculateInCombatPanel(browserCatalog, buildStore.buildInput(browserCatalog, meta, []))
      return {
        atkDelta: r.inCombat.panel.atk - r.outOfCombat.panel.atk,
        dmgBonusPct: r.inCombat.buffTotals.dmgBonus * 100,
        resRedPct: r.inCombat.buffTotals.enemyResReduction * 100,
        critRateDelta: (r.inCombat.panel.critRate - r.outOfCombat.panel.critRate) * 100,
      }
    }

    expect(evalCaesarTeam(["caesar.core_radiant_aegis_atk"]).atkDelta).toBeCloseTo(1000, 2)
    expect(evalCaesarTeam(["caesar.core_radiant_aegis_atk", "caesar.cinema_2_core_atk_amplify"]).atkDelta).toBeCloseTo(1500, 2)
    expect(evalCaesarTeam(["caesar.core_radiant_aegis_atk", "caesar.cinema_2_core_atk_amplify"], {
      "caesar.core_radiant_aegis_atk": { effects: { caesar_core_radiant_aegis_atk: { coverage: 0.5 } } },
    }).atkDelta).toBeCloseTo(750, 2)
    expect(evalCaesarTeam(["caesar.cinema_2_core_atk_amplify"]).atkDelta).toBeCloseTo(0, 4)

    const c1AndAdd = evalCaesarTeam(["caesar.cinema_1_aegis_res_reduction", "caesar.additional_battle_spirit_dmg"])
    expect(c1AndAdd.atkDelta).toBeCloseTo(0, 4)
    expect(c1AndAdd.resRedPct).toBeCloseTo(15, 3)
    expect(c1AndAdd.dmgBonusPct).toBeCloseTo(25, 3)
    expect(c1AndAdd.critRateDelta).toBeCloseTo(0, 4) // Caesar C6 never leaks to teammates
  })

  it("persists and reopens 4B legacy saves with explicit 0 coverage, manual C1 0, legacy flat runtimeInputs and manual selections intact", async () => {
    const buildStore = useBuildStore()
    const soukakuCoreId = "soukaku.core_fly_the_flag_atk"
    const soukakuIceId = "soukaku.additional_ice_damage"
    const panCoreId = "pan_yinhu.core_open_meridians_sheer_force"
    const panAddId = "pan_yinhu.additional_stupefaction_dmg"
    const panC1Id = "pan_yinhu.cinema_1_stupefaction_dmg"
    const caesarCoreId = "caesar.core_radiant_aegis_atk"
    const caesarC2Id = "caesar.cinema_2_core_atk_amplify"

    // Legacy save 1: nested effects with explicit 0 coverage on Soukaku core and manual C1 0 while Stupefaction is 50%
    const selected = [soukakuCoreId, soukakuIceId, panCoreId, panAddId, panC1Id]
    const userRuntime = {
      [soukakuCoreId]: { effects: { soukaku_core_fly_the_flag_atk: { sourceValue: 2499, coverage: 0 } } },
      [panCoreId]: { effects: { pan_yinhu_core_sheer_force: { sourceValue: 2800, coverage: 1 } } },
      [panAddId]: { effects: { pan_yinhu_additional_stupefaction_dmg: { coverage: 0.5 } } },
      [panC1Id]: { effects: { pan_yinhu_cinema_1_stupefaction_dmg: { coverage: 0 } } },
    }
    buildStore.applyAgentConfig("zhu_yuan", meta, {
      selectedBuffIds: selected,
      runtimeInputs: structuredClone(userRuntime),
      buffPickerState: {
        origin: "legacyUser",
        teammateSlots: [{ teammateId: "soukaku", cinemaLevel: 4 }, { teammateId: "pan_yinhu", cinemaLevel: 6 }],
      },
      combat: { manuallyUncheckedDefaultBuffIds: buildStore.defaultBuffIds(meta) },
    })
    buildStore.manuallyUncheckedDefaultBuffIds = buildStore.defaultBuffIds(meta)
    await buildStore.persist()

    const savedEntry = readBuildSelectionDocument().byOwner.default.byAgent.zhu_yuan as any
    const savedRuntime = savedEntry.combat?.runtimeInputs ?? savedEntry.runtimeInputs
    const savedSelected = savedEntry.combat?.activeBuffIds ?? savedEntry.selectedBuffIds
    // Persisted draft is never rewritten by followBuffCoverage or formula projection
    expect(savedRuntime[soukakuCoreId].effects.soukaku_core_fly_the_flag_atk).toMatchObject({ sourceValue: 2499, coverage: 0 })
    expect(savedRuntime[panC1Id].effects.pan_yinhu_cinema_1_stupefaction_dmg.coverage).toBe(0)
    expect(savedRuntime[panAddId].effects.pan_yinhu_additional_stupefaction_dmg.coverage).toBe(0.5)

    // Reopen into a brand-new Pinia store exactly from persisted localStorage entry
    setActivePinia(createPinia())
    const reopened = useBuildStore()
    reopened.applyAgentConfig("zhu_yuan", meta, structuredClone(savedEntry))
    const r1 = calculateInCombatPanel(browserCatalog, reopened.buildInput(browserCatalog, meta, []))
    const afterCalcRaw = reopened.runtimeInputs
    expect(afterCalcRaw[soukakuCoreId].effects.soukaku_core_fly_the_flag_atk.coverage).toBe(0)
    expect(afterCalcRaw[soukakuCoreId].effects.soukaku_core_fly_the_flag_atk.sourceValue).toBe(2499)
    expect(afterCalcRaw[panC1Id].effects.pan_yinhu_cinema_1_stupefaction_dmg.coverage).toBe(0)
    expect(r1.inCombat.buffTotals.iceDmg * 100).toBeCloseTo(20, 3) // independent ice buff unaffected by Soukaku core coverage 0
    // Pan Stupefaction 50% -> 10%, C1 explicit 0 stays 0 -> total Pan dmgBonus = 10%
    expect(r1.inCombat.buffTotals.dmgBonus * 100).toBeCloseTo(10, 3)

    // Soukaku core coverage 0 contributes 0 ATK: same ATK delta as a run with only non-ATK Pan buffs
    reopened.selectedBuffIds = [panAddId, panC1Id]
    const rBase = calculateInCombatPanel(browserCatalog, reopened.buildInput(browserCatalog, meta, []))
    expect(r1.inCombat.panel.atk - r1.outOfCombat.panel.atk).toBeCloseTo(
      rBase.inCombat.panel.atk - rBase.outOfCombat.panel.atk,
      4,
    )

    // Raising Stupefaction to 100% after reopen does NOT auto-reset manual C1 0
    reopened.runtimeInputs = {
      ...reopened.runtimeInputs,
      [panAddId]: { effects: { pan_yinhu_additional_stupefaction_dmg: { coverage: 1 } } },
    }
    const r2 = calculateInCombatPanel(browserCatalog, reopened.buildInput(browserCatalog, meta, []))
    expect(r2.inCombat.buffTotals.dmgBonus * 100).toBeCloseTo(20, 3)
    expect(reopened.runtimeInputs[panC1Id].effects.pan_yinhu_cinema_1_stupefaction_dmg.coverage).toBe(0)

    // Legacy save 2: UI-shaped runtimeInputs (sourceManual marker) with Caesar core 0 + C2 and Soukaku manual 2499/50%
    buildStore.applyAgentConfig("zhu_yuan", meta, {
      selectedBuffIds: [soukakuCoreId, caesarCoreId, caesarC2Id],
      runtimeInputs: {
        [soukakuCoreId]: { effects: { soukaku_core_fly_the_flag_atk: { sourceValue: 2499, sourceManual: true, coverage: 0.5 } } },
        [caesarCoreId]: { effects: { caesar_core_radiant_aegis_atk: { coverage: 0 } } },
      },
      buffPickerState: {
        origin: "legacyUser",
        teammateSlots: [{ teammateId: "soukaku", cinemaLevel: 0 }, { teammateId: "caesar_king", cinemaLevel: 2 }],
      },
    })
    buildStore.manuallyUncheckedDefaultBuffIds = buildStore.defaultBuffIds(meta)
    await buildStore.persist()
    const legacySaved = readBuildSelectionDocument().byOwner.default.byAgent.zhu_yuan as any

    setActivePinia(createPinia())
    const reopenedLegacy = useBuildStore()
    reopenedLegacy.applyAgentConfig("zhu_yuan", meta, structuredClone(legacySaved))
    const activeIds = reopenedLegacy.activeBuffIds(meta)
    const r3 = calculateInCombatPanel(browserCatalog, reopenedLegacy.buildInput(browserCatalog, meta, []))
    expect(activeIds).toContain(soukakuCoreId)
    expect(activeIds).toContain(caesarC2Id)
    // Soukaku 2499*0.4*0.5 = 499.8 ATK; Caesar core 0 coverage means Caesar C2 adds 0 on top of 0
    expect(r3.inCombat.panel.atk - r3.outOfCombat.panel.atk).toBeCloseTo(499.8, 1)
    // Normalized runtime keeps explicit 0 and manual 2499 in canonical effect entry
    const builtRt = reopenedLegacy.buildInput(browserCatalog, meta, []).combatBuffs.runtimeInputs
    expect(builtRt[soukakuCoreId].effects.soukaku_core_fly_the_flag_atk).toMatchObject({ sourceValue: 2499, sourceManual: true, coverage: 0.5 })
    expect(builtRt[caesarCoreId].effects.caesar_core_radiant_aegis_atk.coverage).toBe(0)
  })
})


describe("Phase 4C Qianxia & Youye real catalog shared mechanisms on workbench/custom panel/stores", () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it("links all 11 buffs on real catalog with legacy IDs, independent switches and no double dip", async () => {
    const { default: anomalyEffectsJson } = await import("../../../data/anomaly_effects.json")
    const browserCatalog = normalizeCatalog(toWireCatalog(normalizeCatalogPayload({
      agentsRaw: agentsJson,
      combatBuffsRaw: combatBuffsJson,
      agentSkillsRaw: agentSkillsJson,
      wEnginesRaw: wEnginesJson,
      driveDiscSetsRaw: driveDiscSetsJson,
      anomalyEffectsRaw: anomalyEffectsJson,
    })))
    const qSelf = [
      "agent:qianxia.corePassive", "agent:qianxia.additionalAbility", "agent:qianxia.skill.ether_veil_delusion_ensemble",
      "agent:qianxia.cinema.1", "agent:qianxia.cinema.2", "agent:qianxia.cinema.4", "agent:qianxia.cinema.6",
    ]
    const qTeam = ["buff_j8kf2r9m4q", "buff_23620b7000", "buff_v6p3n8x2la", "qianxia.cinema_1.cat_gaze_def_reduction", "qianxia.cinema_2.aether_curtain_atk_pct", "qianxia.cinema_4.ultimate_team_dmg_bonus"]
    const ySelf = ["agent:youye.corePassive", "agent:youye.additionalAbility", "agent:youye.cinema.1", "agent:youye.cinema.2", "agent:youye.cinema.6"]
    const yTeam = ["buff_883a921c63", "youye.additional_ability.anomaly_damage_bonus", "youye.cinema_1.amplify_additional_ability", "buff_8857e98214", "youye.cinema_6.disorder_multiplier_bonus"]

    const basePayload = (agentId: string, cinemaLevel: number, activeBuffIds: string[], runtimeInputs: any = {}, events?: any[]) => ({
      agentId: agentId,
      coreSkillLevel: "F",
      cinemaLevel,
      wEngineId: agentId === "qianxia" ? "zzz_wiki_1826" : agentId === "youye" ? "zzz_wiki_1463" : "zzz_wiki_211",
      driveDiscs: [],
      combatBuffs: { activeBuffIds, runtimeInputs },
      damage: {
        agentLevel: 60,
        skillLevelsByCategory: { basic: 12, dodge: 12, assist: 12, special: 12, chain: 12 },
        events: events ?? [{ id: "u4c", kind: "direct", count: 1, stunned: true, critMode: "expected", skillRef: { agentSkillId: agentId, categoryId: "chain", moveId: agentId === "qianxia" ? "ultimate_smash_everything" : agentId === "youye" ? "ultimate_surrender_or_prank" : "ultimate_eradication_mode_max", rowId: "damage" } }],
      },
    })

    const qOnly = calculateInCombatPanel(browserCatalog, basePayload("qianxia", 6, qSelf))
    const qBoth = calculateInCombatPanel(browserCatalog, basePayload("qianxia", 6, [...qSelf, ...qTeam]))
    expect(qBoth.inCombat.panel.atk).toBeCloseTo(qOnly.inCombat.panel.atk, 6)
    expect(qBoth.inCombat.panel.critRate).toBeCloseTo(qOnly.inCombat.panel.critRate, 6)
    expect(qBoth.damage.totalFinalDamage).toBeCloseTo(qOnly.damage.totalFinalDamage, 4)

    // Qianxia C6 keeps in-combat global panel critRate at base level (targeted crit bonus only).
    const qC6CritPanel = calculateInCombatPanel(browserCatalog, basePayload("qianxia", 6, ["agent:qianxia.cinema.6"], {
      "agent:qianxia.cinema.6": { effects: { "qianxia-c6-guaranteed-crit": { coverage: 0.5 } } },
    }, [{ id: "u6", kind: "direct", count: 1, stunned: true, critMode: "expected", skillRef: { agentSkillId: "qianxia", categoryId: "chain", moveId: "ultimate_smash_everything", rowId: "damage" } }]))
    expect(qC6CritPanel.inCombat.panel.critRate).toBeCloseTo(qC6CritPanel.outOfCombat.panel.critRate, 6)
    expect(qC6CritPanel.damage.events[0].multipliers.critRate).toBeCloseTo(
      0.5 + 0.5 * qC6CritPanel.inCombat.panel.critRate, 6,
    )

    // Zhu Yuan beneficiary gets Qianxia core default 1050 and veil 50 independently; veil still applies when core off.
    const zyBase = calculateInCombatPanel(browserCatalog, basePayload("zhu_yuan", 0, []))
    const zyCoreOnly = calculateInCombatPanel(browserCatalog, basePayload("zhu_yuan", 0, ["buff_j8kf2r9m4q"]))
    const zyVeilOnly = calculateInCombatPanel(browserCatalog, basePayload("zhu_yuan", 0, ["buff_v6p3n8x2la"]))
    expect(zyCoreOnly.inCombat.panel.atk - zyCoreOnly.outOfCombat.panel.atk).toBeCloseTo(1050, 6)
    expect(zyVeilOnly.inCombat.panel.atk - zyBase.inCombat.panel.atk).toBeCloseTo(50, 6)

    // Youye self AM 171.12 out / 201.12 in with R1 sig -> +14.224% (not 20%), C1 x1.3 -> +18.4912%, C6 stacks & domain separation.
    const amDiscs = [
      { setId: "none", partition: 6, mainStat: { stat: "anomalyMastery", value: 30 } },
      { setId: "phaethons_melody", partition: 1, mainStat: { stat: "hpFlat", value: 2200 } },
      { setId: "phaethons_melody", partition: 2, mainStat: { stat: "atkFlat", value: 316 } },
    ]
    const yEvents = [
      { id: "y_dir", kind: "direct", count: 1, stunned: true, critMode: "expected", skillRef: { agentSkillId: "youye", categoryId: "chain", moveId: "ultimate_surrender_or_prank", rowId: "damage" } },
      { id: "y_as", kind: "anomaly", settlementType: "attribute", anomalyEffect: "assault", damageElement: "physical", count: 1 },
      { id: "y_dis", kind: "anomaly", settlementType: "disorder", anomalyEffect: "burn", disorderType: "normal", damageElement: "fire", elapsedSeconds: 4, count: 1 },
    ]
    const yBasePayload = (activeBuffIds: string[]) => ({
      ...basePayload("youye", 6, activeBuffIds),
      wEngineId: "zzz_wiki_1463",
      driveDiscs: amDiscs,
      damage: { ...basePayload("youye", 6, []).damage, events: yEvents },
    })
    const yAm = calculateInCombatPanel(browserCatalog, yBasePayload(["agent:youye.additionalAbility", "wEngine:zzz_wiki_1463.self"]))
    expect(yAm.outOfCombat.panel.anomalyMastery).toBeCloseTo(171.12, 5)
    expect(yAm.inCombat.panel.anomalyMastery).toBeCloseTo(201.12, 5)
    expect(yAm.damage.events[1].multipliers.anomalyDamage).toBeCloseTo(1.14224, 6)
    expect(yAm.damage.events[2].multipliers.disorderDamage).toBeCloseTo(1.14224, 6)
    const yAmNoAdd = calculateInCombatPanel(browserCatalog, yBasePayload(["wEngine:zzz_wiki_1463.self"]))
    expect(yAm.damage.events[0].finalDamage).toBeCloseTo(yAmNoAdd.damage.events[0].finalDamage, 4)

    const yWithC1 = calculateInCombatPanel(browserCatalog, yBasePayload(["agent:youye.additionalAbility", "agent:youye.cinema.1", "wEngine:zzz_wiki_1463.self"]))
    expect(yWithC1.damage.events[1].multipliers.anomalyDamage).toBeCloseTo(1 + 0.14224 * 1.3, 6)
    const yC1OffAdd = calculateInCombatPanel(browserCatalog, yBasePayload(["agent:youye.cinema.1", "wEngine:zzz_wiki_1463.self"]))
    expect(yC1OffAdd.damage.events[1].multipliers.anomalyDamage).toBeCloseTo(1, 6)

    const yOnlyAll = calculateInCombatPanel(browserCatalog, yBasePayload(ySelf))
    const yWithTeam = calculateInCombatPanel(browserCatalog, yBasePayload([...ySelf, ...yTeam]))
    expect(yWithTeam.inCombat.panel.atk).toBeCloseTo(yOnlyAll.inCombat.panel.atk, 6)
    expect(yWithTeam.damage.totalFinalDamage).toBeCloseTo(yOnlyAll.damage.totalFinalDamage, 4)

    // Custom panel for Qianxia C6 base crit 60% (storedPercent 60) and Youye 3000 ATK threshold.
    const qCustom = createCustomPanelCalculator(browserCatalog, {
      ...basePayload("qianxia", 6, ["agent:qianxia.cinema.6"], {
        "agent:qianxia.cinema.6": { effects: { "qianxia-c6-guaranteed-crit": { coverage: 1 } } },
      }),
      customPanelConfig: {
        panel: { hp: 8500, atk: 3500, def: 600, critRate: 60, critDmg: 50, impact: 98, anomalyMastery: 96, anomalyProficiency: 95, penRatio: 0, penFlat: 0, energyRegen: 1 },
        fourPieceSetId: "", twoPieceSetId: "", mainStats: { "4": "", "5": "", "6": "" }, fourPieceRuntimeInputs: {},
      },
    }).calculate({ round: false })
    expect(qCustom.inCombat.panel.critRate).toBeCloseTo(0.6, 6)
    expect(qCustom.damage.events[0].multipliers.critRate).toBeCloseTo(1, 6)

    const yCustom = (atk: number) => createCustomPanelCalculator(browserCatalog, {
      ...basePayload("youye", 0, ["agent:youye.corePassive"]),
      customPanelConfig: {
        panel: { hp: 8800, atk, def: 612, critRate: 5, critDmg: 50, impact: 86, anomalyMastery: 124, anomalyProficiency: 93, penRatio: 0, penFlat: 0, energyRegen: 1.2 },
        fourPieceSetId: "", twoPieceSetId: "", mainStats: { "4": "", "5": "", "6": "" }, fourPieceRuntimeInputs: {},
      },
    }).calculate({ round: false })
    expect(yCustom(2999).inCombat.panel.atk - yCustom(2999).outOfCombat.panel.atk).toBeCloseTo(1199.6, 4)
    expect(yCustom(3000).inCombat.panel.atk - yCustom(3000).outOfCombat.panel.atk).toBeCloseTo(1200, 4)
  })

  it("persists and reopens manual sourceValue, explicit 0/0.5 coverage and C1 stack count without overwriting", async () => {
    const buildStore = useBuildStore()
    const qtCore = "buff_j8kf2r9m4q", qtC1 = "qianxia.cinema_1.cat_gaze_def_reduction"
    const ytCore = "buff_883a921c63", ytAdd = "youye.additional_ability.anomaly_damage_bonus"
    const selected = [qtCore, qtC1, ytCore, ytAdd]
    const userRuntime = {
      [qtCore]: { effects: { effect_d4n8q2lm: { sourceValue: 3499, sourceManual: true, coverage: 0 } } },
      [qtC1]: { effects: { qianxia_cinema_1_enemy_def_reduction: { stacks: 1, coverage: 1 } } },
      [ytCore]: { effects: { effect_105516c8a1: { sourceValue: 2999, sourceManual: true, coverage: 0.5 }, effect_68de5894c8: { coverage: 0.5 } } },
      [ytAdd]: { effects: { youye_additional_anomaly_damage_bonus: { sourceValue: 150, sourceManual: true, coverage: 0.5 }, youye_additional_disorder_damage_bonus: { sourceValue: 150, sourceManual: true, coverage: 0.5 } } },
    }
    buildStore.applyAgentConfig("zhu_yuan", meta, {
      selectedBuffIds: selected,
      runtimeInputs: structuredClone(userRuntime),
      buffPickerState: {
        origin: "legacyUser",
        teammateSlots: [{ teammateId: "qianxia", cinemaLevel: 1 }, { teammateId: "youye", cinemaLevel: 0 }],
      },
      combat: { manuallyUncheckedDefaultBuffIds: buildStore.defaultBuffIds(meta) },
    })
    buildStore.manuallyUncheckedDefaultBuffIds = buildStore.defaultBuffIds(meta)
    await buildStore.persist()

    const savedEntry = readBuildSelectionDocument().byOwner.default.byAgent.zhu_yuan as any
    const savedRuntime = savedEntry.combat?.runtimeInputs ?? savedEntry.runtimeInputs
    expect(savedRuntime[qtCore].effects.effect_d4n8q2lm).toMatchObject({ sourceValue: 3499, coverage: 0 })
    expect(savedRuntime[qtC1].effects.qianxia_cinema_1_enemy_def_reduction.stacks).toBe(1)
    expect(savedRuntime[ytCore].effects.effect_105516c8a1).toMatchObject({ sourceValue: 2999, coverage: 0.5 })
    expect(savedRuntime[ytAdd].effects.youye_additional_anomaly_damage_bonus).toMatchObject({ sourceValue: 150, coverage: 0.5 })

    setActivePinia(createPinia())
    const reopened = useBuildStore()
    reopened.applyAgentConfig("zhu_yuan", meta, structuredClone(savedEntry))
    const input = reopened.buildInput(browserCatalog, meta, [])
    const r = calculateInCombatPanel(browserCatalog, input)
    // Core ATK contribution from qianxia team = 0 (cov 0); Youye team = 1199.6 * 0.5 = 599.8 -> floor/decimal delta includes only Youye + atk% etc.
    expect(r.inCombat.panel.atk - r.outOfCombat.panel.atk).toBeGreaterThan(0)
    expect(r.inCombat.panel.atk - r.outOfCombat.panel.atk).toBeLessThan(1000)
    expect(input.combatBuffs.runtimeInputs[qtCore].effects.effect_d4n8q2lm.coverage).toBe(0)
    expect(input.combatBuffs.runtimeInputs[ytCore].effects.effect_105516c8a1.sourceValue).toBe(2999)
  })
})
