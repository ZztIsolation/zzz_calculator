import { beforeEach, describe, expect, it } from "vitest"
import { createPinia, setActivePinia } from "pinia"
import { buildMeta, calculateInCombatPanel, normalizeCatalog, normalizeCatalogPayload, toWireCatalog } from "@core/calculator-core.js"
import { createCustomPanelCalculator } from "@core/customPanel-core.js"
import { sharedMechanismCatalogReferenceIssues, usesSharedMechanism } from "@core/sharedMechanism.js"
import { teammateBuffCandidates } from "@/utils/combatBuffs"
import { formatSharedMechanismPreview } from "@/utils/sharedMechanismUi"
import { useBuildStore } from "@/stores/build"
import { readBuildSelectionDocument } from "@runtime/build-storage"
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

const R_CORE = "robin.core_polyphonic_resonance"
const R_ADD = "robin.additional_accent_resonance"
const R_C1 = "robin.cinema_1.symphonic_blessing"
const R_C2 = "robin.cinema_2.diligent_effort"
const R_C6 = "robin.cinema_6.sky_bird_destination"
const Y_C1 = "yaojiayin.cinema_1.enemy_res_reduction"
const Z_CORE = "buff_7a09645b2f"
const Z_C1 = "zhao.cinema_1.off_field_res_ignore"

const rawTeamBuff = (groupId: string, id: string) =>
  combatBuffsJson.teammates.find(g => g.id === groupId)!.buffs.find(b => b.id === id)!

describe("Phase 4E frontend integration on real catalog (links, store roundtrip, browser calc, custom panel)", () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it("stores only refs on 13 linked teammate buffs across 3 groups, keeps 2 standalone inline, and maps legacy effect IDs", () => {
    expect(sharedMechanismCatalogReferenceIssues(agentsJson.agents, combatBuffsJson.teammates)).toEqual([])
    const expectedRefs: Record<string, [string, string, Record<string, string>]> = {
      [R_CORE]: ["robin", "resonant_aria_dmg", { resonant_aria_dmg: "robin_core_resonant_aria_damage" }],
      ["robin.special.guardian_aria"]: ["robin", "guardian_aria", { guardian_aria_def: "robin_special_guardian_aria_def" }],
      ["robin.core_guardian_aria_beat"]: ["robin", "guardian_aria_beat", {}],
      [R_ADD]: ["robin", "accent_break_atk", { accent_break_atk: "robin_additional_break_atk" }],
      [R_C1]: ["robin", "symphonic_def_ignore", { symphonic_def_ignore: "robin_cinema_1_def_ignore" }],
      [R_C2]: ["robin", "diligent_all_res_ignore", { all_res_ignore_c2: "robin_cinema_2_res_ignore" }],
      ["yaojiayin.core_andante_atk"]: ["yaojiayin", "core_andante_atk", { core_andante_atk_flat: "yaojiayin_core_andante_atk_flat" }],
      ["yaojiayin.special_aria_buff"]: ["yaojiayin", "aria_buff", { aria_dmg_bonus: "yaojiayin_special_aria_dmg_bonus", aria_crit_dmg: "yaojiayin_special_aria_crit_dmg" }],
      [Y_C1]: ["yaojiayin", "cinema1_res_reduction", { c1_res_reduction: "yaojiayin_cinema_1_enemy_res_reduction" }],
      ["yaojiayin.cinema_2.core_andante_atk_bonus"]: ["yaojiayin", "core_andante_c2", {}],
      [Z_C1]: ["zhao", "off_field_all_res_ignore", { c1_all_res_ignore: "zhao_cinema_1_res_ignore_as_res_reduction" }],
      ["zhao.additional.cohesion"]: ["zhao", "cohesion", { cohesion_dmg: "effect_zhao_hp_to_dmg" }],
      ["zhao.cinema_2.heal_team_atk_pct"]: ["zhao", "cinema2_heal_atk", { c2_atk_pct: "zhao_cinema_2_team_atk_pct" }],
    }
    const allGroupBuffs = ["robin", "yaojiayin", "zhao"].flatMap(gid => combatBuffsJson.teammates.find(g => g.id === gid)!.buffs)
    expect(allGroupBuffs.length).toBe(15)
    expect(Object.keys(expectedRefs).length).toBe(13)

    for (const [id, [agentId, mechId, effectIds]] of Object.entries(expectedRefs)) {
      const raw = allGroupBuffs.find(b => b.id === id)!
      expect(raw.mechanismRef).toEqual({ agentId, mechanismId: mechId })
      expect(raw.effectIds).toEqual(effectIds)
      expect(raw.effects).toEqual([])
      expect(raw.buffModifiers).toEqual([])
      expect(usesSharedMechanism(raw)).toBe(true)

      const candidate = teammateBuffCandidates(meta).find((b: any) => b.id === id)
      expect(candidate, `candidate ${id}`).toBeTruthy()
      const projectedIds = candidate.effects.map((e: any) => e.id)
      for (const mappedId of Object.values(effectIds)) expect(projectedIds).toContain(mappedId)
      const preview = formatSharedMechanismPreview(candidate, { side: "team", meta })
      expect(preview.lines.length + preview.modifiers.length).toBeGreaterThan(0)
    }

    for (const id of [R_C6, Z_CORE]) {
      const raw = allGroupBuffs.find(b => b.id === id)!
      expect(raw.mechanismRef).toBeUndefined()
      expect(raw.effects.length).toBeGreaterThan(0)
      expect(usesSharedMechanism(raw)).toBe(false)
    }
  })

  it.each([
    ["robin", [1.4]],
    ["zhao", [0, 1.2]],
    ["lucia_elowen", [0.7, 0, 0.7]],
  ] as const)("applies the %s HP term only to eligible hits and respects a saved opt-out", async (agentId, expected) => {
    const store = useBuildStore()
    store.applyAgentConfig(agentId, meta, { cinemaLevel: 0 })
    const current = store.buildInput(browserCatalog, meta, [])
    const result = calculateInCombatPanel(browserCatalog, { ...current, includeWhiteBox: true })
    expect(result.damage.events).toHaveLength(expected.length)
    for (const [index, ratio] of expected.entries()) {
      const event = result.damage.events[index]
      expect(event.multipliers.additionalHpDamage ?? 0).toBeCloseTo(result.inCombat.panel.hp * ratio, 7)
      expect(event.whiteBoxRows.some((row: any) => row.key === "basis.directBaseDamage")).toBe(ratio > 0)
    }
    const skill = browserCatalog.agentsMap.get(agentId).combatBuffs.skillBuffs.find((buff: any) =>
      buff.effects.some((effect: any) => effect.stat === "hpDamageMultiplier"))
    const id = `agent:${agentId}.skill.${skill.id}`
    expect(current.combatBuffs.activeBuffIds).toContain(id)
    store.manuallyUncheckedDefaultBuffIds.push(id)
    await store.persist()
    const saved = readBuildSelectionDocument().byOwner.default.byAgent[agentId]
    setActivePinia(createPinia())
    const reopened = useBuildStore()
    reopened.applyAgentConfig(agentId, meta, structuredClone(saved))
    const next = reopened.buildInput(browserCatalog, meta, [])
    expect(next.combatBuffs.activeBuffIds).not.toContain(id)
    expect(next.damage.events).toEqual(current.damage.events)
    const without = calculateInCombatPanel(browserCatalog, next)
    expect(without.damage.totalFinalDamage ?? without.damage.finalDamage)
      .toBeLessThan(result.damage.totalFinalDamage ?? result.damage.finalDamage)
  })

  it("persists and reopens explicit coverage 0, partial coverage, and stacked C1 without double coverage scaling", async () => {
    const store = useBuildStore()
    const selectedBuffIds = [R_C1, R_C2, Y_C1, Z_C1]
    const runtimeInputs = {
      [R_C1]: { effects: { robin_cinema_1_def_ignore: { coverage: 0, coverageManual: true } } },
      [R_C2]: { effects: { robin_cinema_2_res_ignore: { coverage: 0.5, coverageManual: true } } },
      [Y_C1]: { effects: { yaojiayin_cinema_1_enemy_res_reduction: { stacks: 1, coverage: 0.5, coverageManual: true } } },
      [Z_C1]: { effects: { zhao_cinema_1_res_ignore_as_res_reduction: { coverage: 0.3, coverageManual: true } } },
    }
    store.applyAgentConfig("zhu_yuan", meta, {
      selectedBuffIds,
      runtimeInputs,
      buffPickerState: {
        origin: "legacyUser",
        teammateSlots: [{ teammateId: "robin", cinemaLevel: 2 }, { teammateId: "yaojiayin", cinemaLevel: 1 }, { teammateId: "zhao", cinemaLevel: 1 }],
      },
      combat: { manuallyUncheckedDefaultBuffIds: store.defaultBuffIds(meta) },
    })
    store.runtimeInputs = runtimeInputs
    await store.persist()

    const savedEntry = readBuildSelectionDocument().byOwner.default.byAgent.zhu_yuan as any
    setActivePinia(createPinia())
    const reopened = useBuildStore()
    reopened.applyAgentConfig("zhu_yuan", meta, structuredClone(savedEntry))

    const activeIds = reopened.activeBuffIds(meta)
    for (const id of selectedBuffIds) expect(activeIds).toContain(id)
    const savedRt = (savedEntry.combat?.runtimeInputs ?? savedEntry.runtimeInputs) as any
    expect(savedRt[R_C1].effects.robin_cinema_1_def_ignore.coverage).toBe(0)
    expect(savedRt[Y_C1].effects.yaojiayin_cinema_1_enemy_res_reduction.stacks).toBe(1)
    expect(savedRt[Y_C1].effects.yaojiayin_cinema_1_enemy_res_reduction.coverage).toBe(0.5)
    expect(savedRt[Z_C1].effects.zhao_cinema_1_res_ignore_as_res_reduction.coverage).toBe(0.3)

    const built = reopened.buildInput(browserCatalog, meta, [])
    const run = calculateInCombatPanel(browserCatalog, {
      ...built,
      damage: {
        agentLevel: 60,
        target: { defense: 952.8, levelCoefficient: 794, stunMultiplierPercent: 150, resistanceByElement: { physical: 20, ether: 20 } },
        events: [{ id: "b4e", kind: "direct", count: 1, stunned: true, critMode: "expected", skillRef: { agentSkillId: "zhu_yuan", categoryId: "chain", moveId: "ultimate_eradication_mode_max", rowId: "damage" } }],
      },
    })
    expect(run.inCombat.buffTotals.enemyDefIgnore ?? 0).toBeCloseTo(0, 8)
    expect(run.inCombat.buffTotals.allResIgnore).toBeCloseTo(0.15 * 0.5 + 0.15 * 0.3, 8)
    expect(run.inCombat.buffTotals.enemyResReduction).toBeCloseTo(0.06 * 1 * 0.5, 8)
  })

  it("keeps Robin C6 crit-rate self-only and linked core/additional/C2 team rules bounded on team members", () => {
    // Beneficiary gets only team-linked buffs: no Robin self C6 crit rate, no 800 ATK for non-stun, no resonance 20% loss.
    const target = { defense: 952.8, levelCoefficient: 794, stunMultiplierPercent: 150, resistanceByElement: { electric: 20 } }
    const runZhu = (active: string[], runtimeInputs: any = {}) => calculateInCombatPanel(browserCatalog, {
      agentId: "zhu_yuan", coreSkillLevel: "F", cinemaLevel: 0, potentialLevel: 0, wEngineId: "zzz_wiki_211", driveDiscs: [],
      combatBuffs: { activeBuffIds: active, runtimeInputs, teammateCinemaLevels: { robin: 6 } },
      damage: { agentLevel: 60, target, events: [{ id: "e1", kind: "direct", count: 1, stunned: true, critMode: "expected", skillRef: { agentSkillId: "zhu_yuan", categoryId: "chain", moveId: "ultimate_eradication_mode_max", rowId: "damage" } }] },
    })
    const base = runZhu([])
    const withAll = runZhu([R_CORE, R_ADD, R_C1, R_C2, R_C6])
    expect(withAll.damage.events[0].multipliers.defense).toBeCloseTo(794 / (794 + 952.8 * 0.8), 8)
    expect(base.damage.events[0].multipliers.defense).toBeCloseTo(794 / (794 + 952.8), 8)
    expect(withAll.inCombat.buffTotals.allResIgnore).toBeCloseTo(0.15, 8)
    expect(withAll.damage.events[0].multipliers.resistance).toBeCloseTo(1.15, 8)
    // Non-stun Zhu Yuan gets 0 from 800 ATK; dmgBonus only gets team core 20% + team C6 sharp? sharpDmgBonus separate from dmgBonus.
    expect(withAll.inCombat.panel.atk - base.inCombat.panel.atk).toBeCloseTo(0, 4)
    expect(withAll.inCombat.panel.critRate).toBeCloseTo(base.inCombat.panel.critRate, 8)
    expect(withAll.inCombat.buffTotals.dmgBonus - base.inCombat.buffTotals.dmgBonus).toBeCloseTo(0.2, 8)

    // Stun beneficiary gets 800 ATK once from linked additional.
    const nangongBase = calculateInCombatPanel(browserCatalog, {
      agentId: "nangongyu", coreSkillLevel: "F", cinemaLevel: 0, wEngineId: "zzz_wiki_211", driveDiscs: [],
      combatBuffs: { activeBuffIds: [], runtimeInputs: {} },
      damage: { agentLevel: 60, target, events: [] },
    })
    const nangongFull = calculateInCombatPanel(browserCatalog, {
      agentId: "nangongyu", coreSkillLevel: "F", cinemaLevel: 0, wEngineId: "zzz_wiki_211", driveDiscs: [],
      combatBuffs: { activeBuffIds: [R_ADD, R_CORE, R_C1, R_C2, R_C6], runtimeInputs: {}, teammateCinemaLevels: { robin: 6 } },
      damage: { agentLevel: 60, target, events: [] },
    })
    expect(nangongFull.inCombat.panel.atk - nangongBase.inCombat.panel.atk).toBeCloseTo(800, 4)
    expect(nangongFull.inCombat.panel.critRate).toBeCloseTo(nangongBase.inCombat.panel.critRate, 8)

    // Custom panel: Robin self C6 linked core works, C6 guaranteed crit does not inflate custom panel critRate.
    const customBase = {
      agentId: "robin", coreSkillLevel: "F", cinemaLevel: 6, potentialLevel: 0, wEngineId: "zzz_wiki_1107",
      customPanel: { hp: 26000, atk: 3000, def: 900, critRate: 10, critDmg: 80, impact: 100, anomalyProficiency: 90, anomalyMastery: 90, penRatio: 0, energyRegen: 1.2, penFlat: 0 },
      damage: { agentLevel: 60, events: [] },
    }
    const cBase = createCustomPanelCalculator(browserCatalog, { ...customBase, combatBuffs: { activeBuffIds: [], runtimeInputs: {} } }).calculate({ round: false })
    const cLinked = createCustomPanelCalculator(browserCatalog, {
      ...customBase,
      combatBuffs: {
        activeBuffIds: ["agent:robin.corePassive", "agent:robin.cinema.6"],
        runtimeInputs: { "agent:robin.corePassive": { effects: { "robin-core-resonant-aria-dmg": { coverage: 0.5 } } } },
      },
    }).calculate({ round: false })
    expect(cLinked.inCombat.panel.critRate).toBeCloseTo(cBase.inCombat.panel.critRate, 6)
  })
})
