import { describe, expect, it } from "vitest"
import combatBuffCatalog from "../../../../data/combat_buffs.json"
import agentsCatalog from "../../../../data/agents.json"
import { FIELD_BUFF_GAME_VERSIONS, validateMaintenanceItem } from "@core/maintenanceValidation.js"
import { mainStatSlotValues, preferredMainStatSource } from "@core/preferred-main-stats.js"
import statRulesCatalog from "../../../../data/stat_rules.json"
import { cloneForCreate, ENUM_OPTIONS, maskedPreview, prepareDraft } from "./maintenance-model"
import {
  agentOptions, buffCandidates, DAMAGE_ELEMENT_OPTIONS, DIRECT_DAMAGE_ELEMENT_OPTIONS, effectSummary, EVENT_STATS, PANEL_STATS, statOptions,
} from "./maintenance-options"

describe("maintenance structured model", () => {
  it("migrates a paired overflow formula but drops obsolete fragments from a cloned draft", () => {
    const rate = { id: "marrow-overflow-rate", stat: "sharpOverflowPerCritRate", value: 0.8 }
    const cap = { id: "marrow-overflow-cap", stat: "sharpOverflowCap", value: 40 }
    const item = {
      id: "zzz_wiki_2189",
      effect: {
        selfBuff: { effects: [rate, cap] },
        teamBuff: { effects: [{ id: "keep", stat: "atkPct", value: 5 }, { kind: cap.stat }, { id: rate.id }] },
      },
    }
    const draft = prepareDraft("w-engines", item)
    expect(draft.effect.selfBuff.effects.map((rule: any) => rule.id)).toEqual(["marrow-overflow-damage"])
    expect(draft.effect.teamBuff.effects.map((rule: any) => rule.id)).toEqual(["keep"])
    expect(item.effect.selfBuff.effects).toEqual([rate, cap])
    expect(item.effect.teamBuff.effects).toHaveLength(3)
  })

  it("preserves Severian's global crit to attack conversion and its independent windows", () => {
    const agent = agentsCatalog.agents.find(agent => agent.id === "severian_lowell")!
    const draft = prepareDraft("agents", agent)
    expect(draft.combatBuffs.additionalAbility.effects).toEqual(agent.combatBuffs.additionalAbility.effects.map(effect => ({ ...effect, scope: "inCombat" })))
    expect(draft.combatBuffs.corePassive.effects).toEqual(agent.combatBuffs.corePassive.effects)
    expect(prepareDraft("agents", JSON.parse(JSON.stringify(draft))).combatBuffs).toEqual(draft.combatBuffs)
    expect(draft.hidden).toBe(agent.hidden)
  })
  it("preserves both disc defaults in drafts and previews readable set names", () => {
    const sets = [{ id: "four", name: { zhCN: "四件套甲" } }, { id: "energy", name: { zhCN: "充能套装" } }]
    const legacy = prepareDraft("agents", { preferredDriveDiscs: { defaultSetId: "four" } })
    expect(legacy.preferredDriveDiscs.defaultTwoPieceSetIds).toEqual([])
    const draft = prepareDraft("agents", { preferredDriveDiscs: { defaultSetIds: ["four"], defaultTwoPieceSetIds: ["energy"] } })
    expect(draft.preferredDriveDiscs.defaultTwoPieceSetIds).toEqual(["energy"])
    const runtimeDraft = prepareDraft("agents", {
      preferredDriveDiscs: {
        defaultSetIds: ["four"],
        defaultFourPieceBuffRuntimeInputs: { "driveDisc4pc:four.self": { effects: { effect: { coverage: 0.5 } } } },
      },
    })
    expect(runtimeDraft.preferredDriveDiscs.defaultFourPieceBuffRuntimeInputs["driveDisc4pc:four.self"].effects.effect.coverage).toBe(0.5)
    expect(maskedPreview(draft, sets).preferredDriveDiscs).toMatchObject({ "默认 4 件套": ["四件套甲"], "默认 2 件套": ["充能套装"] })
    expect(JSON.stringify(maskedPreview(draft, sets))).not.toContain("defaultTwoPieceSetIds")
  })

  it("materializes all three preferred main-stat formats by source priority without mutating input or linking cycles", () => {
    const rina = agentsCatalog.agents.find(agent => agent.id === "rina")!
    const cases: Array<[Record<string, any>, string[]]> = [
      [{ mainStats: { 5: ["penRatio"] } }, ["penRatio"]],
      [{ 5: "penRatio" }, ["penRatio"]],
      [{ mainStatLimits: { 5: [] }, mainStats: { 5: ["penRatio"] } }, []],
      [{ mainStatLimits: { 5: "penRatio" } }, ["penRatio"]],
      [{ mainStatLimits: { 5: ["penRatio"] }, mainStats: { 5: ["atkPct"] } }, ["penRatio"]],
    ]
    for (const [pref, slot5] of cases) {
      const input = structuredClone({ ...rina, preferredDriveDiscs: pref })
      const beforeJson = JSON.stringify(input)
      const draft = prepareDraft("agents", input)
      expect(JSON.stringify(input)).toBe(beforeJson)
      expect(draft.preferredDriveDiscs.mainStatLimits).toEqual({ 4: [], 5: slot5, 6: [] })
      expect(mainStatSlotValues(preferredMainStatSource(draft.preferredDriveDiscs), 5)).toEqual(slot5)
      expect(draft.preferredDriveDiscs.mainStatLimits).not.toBe(draft.preferredDriveDiscs)
      expect(() => JSON.stringify(draft)).not.toThrow()
      if (draft.preferredDriveDiscs.mainStats?.["5"]) {
        expect(draft.preferredDriveDiscs.mainStatLimits["5"]).not.toBe(draft.preferredDriveDiscs.mainStats["5"])
      }
      expect(prepareDraft("agents", draft).preferredDriveDiscs.mainStatLimits).toEqual({ 4: [], 5: slot5, 6: [] })
    }
  })

  it("keeps misplaced or invalid main-stat recommendations visible to draft validation", () => {
    const context = { statRules: statRulesCatalog, driveDiscSets: [], agentSkills: [], agents: [] }
    const mainStatErrors = (preferredDriveDiscs: Record<string, any>) => {
      const draft = prepareDraft("agents", { id: "rina", preferredDriveDiscs })
      return {
        draft,
        errors: validateMaintenanceItem("agents", draft, context).errors.filter(msg => msg.includes("preferredDriveDiscs.mainStatLimits")),
      }
    }
    const legacyMisplaced = mainStatErrors({ mainStats: { 5: ["anomalyMastery"] } })
    expect(legacyMisplaced.draft.preferredDriveDiscs.mainStatLimits["5"]).toEqual(["anomalyMastery"])
    expect(legacyMisplaced.errors.some(msg => msg.startsWith("preferredDriveDiscs.mainStatLimits.5"))).toBe(true)

    const unknownStat = mainStatErrors({ mainStatLimits: { 4: ["not_a_stat"] } })
    expect(unknownStat.draft.preferredDriveDiscs.mainStatLimits["4"]).toEqual(["not_a_stat"])
    expect(unknownStat.errors.some(msg => msg.startsWith("preferredDriveDiscs.mainStatLimits.4[0]"))).toBe(true)

    for (const invalidContainer of [{ mainStats: [] }, { mainStatLimits: [] }]) {
      const result = mainStatErrors(invalidContainer)
      expect(Array.isArray(result.draft.preferredDriveDiscs.mainStatLimits)).toBe(true)
      expect(result.errors.some(msg => msg.startsWith("preferredDriveDiscs.mainStatLimits:"))).toBe(true)
    }
    expect(mainStatErrors({ mainStatLimits: { 4: [], 5: [], 6: [] } }).errors).toEqual([])
  })

  it("offers skill multiplier rows as Buff modifier targets", () => {
    const candidates = buffCandidates({
      agents: { agents: [{ id: "agent_a", name: { zhCN: "角色甲" } }] },
      agentSkills: {
        agentSkills: [{
          id: "agent_a",
          agentId: "agent_a",
          categories: [{
            id: "special",
            moves: [{
              id: "special_move",
              name: { zhCN: "特殊技" },
              rows: [{ id: "maim", kind: "damageMultiplier", label: { zhCN: "毁伤伤害倍率" }, values: [100] }],
            }],
          }],
        }],
      },
    })
    const target = candidates.find(item => item.value === "skill:agent_a:special:special_move")
    expect(target?.label).toBe("技能｜角色甲｜特殊技")
    expect(effectSummary(target?.effects[0], {})).toBe("毁伤伤害倍率")
  })

  it("offers panel crit stats for every skill target mode", () => {
    for (const targetKind of ["skill", "skillType", "skillTag"]) {
      const options = statOptions({}, "skill")
      expect(options).toContainEqual({ value: "critRate", label: "暴击率%" })
      expect(options).toContainEqual({ value: "critDmg", label: "暴击伤害%" })
      expect(targetKind).toMatch(/skill/)
    }
    expect(statOptions({}, "anomaly").some(option => option.value === "critRate")).toBe(false)
    expect(statOptions({}, "anomaly").some(option => option.value === "critDmg")).toBe(false)
    expect(statOptions({}, "default").some(option => option.value === "critRate")).toBe(true)
    expect(statOptions({}, "default").some(option => option.value === "critDmg")).toBe(true)
  })

  it("migrates Luminescence drafts to the minimal team-score event structure", () => {
    const draft = prepareDraft("agents", {
      defaultCalculationConfig: {
        events: [{
          id: "luminescence-event",
          kind: "anomaly",
          settlementType: "luminescence",
          triggerActorRef: { agentId: "remielle_dan" },
          records: [{ kind: "normal", T: 3150, k: 1.2, B: 7.13 }],
          resistanceMode: "sourceElement",
        }],
      },
    })

    expect(draft.defaultCalculationConfig.events[0]).toEqual({
      id: "luminescence-event",
      kind: "anomaly",
      settlementType: "luminescence",
      triggerActorRef: { agentId: "remielle_dan" },
      teammateAttack: 3150,
      luminescenceDamageSharePct: 50,
    })
  })

  it("migrates Velina Release events to releaseSource and keeps wind corrosion", () => {
    const draft = prepareDraft("agents", {
      id: "velina",
      anomalyReleaseProfiles: [
        { id: "micro_vortex" },
        { id: "broad_vortex" },
        { id: "ultimate_wind" },
      ],
      defaultCalculationConfig: {
        events: [{
          id: "velina-release",
          kind: "anomaly",
          settlementType: "release",
          anomalyEffect: "wind_corrosion",
          triggerActorRef: { agentId: "velina", profileId: "ultimate_wind" },
          anomalySource: { actorRef: { agentId: "velina" } },
        }],
      },
    })

    expect(draft.defaultCalculationConfig.events[0]).toMatchObject({
      settlementType: "release",
      anomalyEffect: "wind_corrosion",
      releaseSource: "ultimate_wind",
    })
    expect(draft.defaultCalculationConfig.events[0].triggerActorRef).toBeUndefined()
    expect(draft.defaultCalculationConfig.events[0].anomalySource).toBeUndefined()
  })

  it("preserves explicit Luminescence share values for maintenance validation", () => {
    const draft = prepareDraft("agents", {
      defaultCalculationConfig: {
        events: [{
          id: "luminescence-event",
          kind: "anomaly",
          settlementType: "luminescence",
          triggerActorRef: { agentId: "remielle_dan" },
          teammateAttack: 2800,
          luminescenceDamageSharePct: null,
        }],
      },
    })

    expect(draft.defaultCalculationConfig.events[0].luminescenceDamageSharePct).toBeNull()
  })

  it("drops legacy Luminescence measured-reference fields", () => {
    const draft = prepareDraft("agents", {
      defaultCalculationConfig: {
        events: [{
          id: "luminescence-event",
          kind: "anomaly",
          settlementType: "luminescence",
          triggerActorRef: { agentId: "remielle_dan" },
          teammateAttack: 2800,
          luminescenceDamageSharePct: 50,
          referenceAnomalyProficiency: 642,
          referenceLuminescenceDamageMultiplier: 1.51,
        }],
      },
    })

    expect(draft.defaultCalculationConfig.events[0]).toEqual({
      id: "luminescence-event",
      kind: "anomaly",
      settlementType: "luminescence",
      triggerActorRef: { agentId: "remielle_dan" },
      teammateAttack: 2800,
      luminescenceDamageSharePct: 50,
    })
  })

  it("keeps Lumiflux in direct-damage choices without exposing it as a resistance element", () => {
    expect(DIRECT_DAMAGE_ELEMENT_OPTIONS.some(option => option.value === "lumiflux")).toBe(true)
    expect(DAMAGE_ELEMENT_OPTIONS.some(option => option.value === "lumiflux")).toBe(false)
  })

  it("uses the unified Disorder multiplier stat instead of physical-only variants", () => {
    const removedStats = ["physicalDisorderMultiplierBonusPerRemainingSecond", "physicalDisorderMultiplierBonusCap"]
    expect(PANEL_STATS.some(([stat]) => removedStats.includes(stat))).toBe(false)
    expect(EVENT_STATS.some(([stat]) => stat === "disorderBaseMultiplierBonus")).toBe(true)
  })

  it("offers initial-Mastery anomaly Crit conversion only for Release maintenance targets", () => {
    const stat = "anomalyCritRatePerInitialMasteryAbove100"
    expect(statOptions({}, "anomaly", "release").some(option => option.value === stat)).toBe(true)
    expect(statOptions({}, "anomaly", "attribute").some(option => option.value === stat)).toBe(false)
    expect(statOptions({}, "anomaly", "disorder").some(option => option.value === stat)).toBe(false)
    expect(statOptions({}, "default").some(option => option.value === stat)).toBe(false)
    expect(statOptions({}, "skill").some(option => option.value === stat)).toBe(false)
    expect(effectSummary({
      stat,
      value: 0.5,
      target: { kind: "anomaly", settlementType: "release", anomalyEffects: ["corruption"] },
    }, {})).toBe("初始异常掌控超过 100 时每点转异常暴击率% +0.5")
  })

  it("offers release Proficiency yield only for Release maintenance targets", () => {
    const stat = "releaseProficiencyYieldBonus"
    expect(statOptions({}, "anomaly", "release").some(option => option.value === stat)).toBe(true)
    expect(statOptions({}, "anomaly", "attribute").some(option => option.value === stat)).toBe(false)
    expect(statOptions({}, "anomaly", "disorder").some(option => option.value === stat)).toBe(false)
    expect(statOptions({}, "anomaly", "luminescence").some(option => option.value === stat)).toBe(false)
    expect(statOptions({}, "default").some(option => option.value === stat)).toBe(false)
    expect(statOptions({}, "skill").some(option => option.value === stat)).toBe(false)
    expect(effectSummary({
      stat,
      value: 30,
      target: { kind: "anomaly", settlementType: "release" },
    }, {})).toBe("异放精通收益提升% +30")
  })

  it("offers disorder stun vulnerability floor only for anomaly disorder maintenance targets", () => {
    const stat = "stunDmgMultiplierBonusFloorAlways"
    expect(statOptions({}, "anomaly", "disorder").some(option => option.value === stat)).toBe(true)
    expect(statOptions({}, "anomaly", "attribute").some(option => option.value === stat)).toBe(false)
    expect(statOptions({}, "anomaly", "turbulence").some(option => option.value === stat)).toBe(false)
    expect(statOptions({}, "anomaly", "release").some(option => option.value === stat)).toBe(false)
    expect(statOptions({}, "anomaly", "luminescence").some(option => option.value === stat)).toBe(false)
    expect(statOptions({}, "default").some(option => option.value === stat)).toBe(false)
    expect(statOptions({}, "skill").some(option => option.value === stat)).toBe(false)
  })

  it("materializes nested ids without inventing a top-level id", () => {
    const draft = prepareDraft("agent-skills", {
      name: { zhCN: "技能" },
      categories: [{ name: { zhCN: "大类" }, moves: [{ name: { zhCN: "招式" }, rows: [{ label: { zhCN: "倍率" }, values: [1] }] }] }],
    })
    expect(draft.id).toBeUndefined()
    expect(draft.categories[0].id).toMatch(/^skill_category_/)
    expect(draft.categories[0].moves[0].id).toMatch(/^skill_move_/)
    expect(draft.categories[0].moves[0].rows[0].id).toMatch(/^skill_row_/)
    expect(draft.categories[0].moves[0].skillType).toBe("basic")
  })

  it("prepares skill-sourced Buff arrays and their nested ids", () => {
    const draft = prepareDraft("agents", {
      id: "agent_a",
      combatBuffs: {
        corePassive: null,
        additionalAbility: null,
        skillBuffs: [{
          id: "tempering",
          name: { zhCN: "砥砺" },
          sourceSkillRef: { agentSkillId: "agent_a", categoryId: "chain", moveId: "chain_attack" },
          effects: [{ type: "fixed", stat: "dmgBonus", value: 20 }],
          buffModifiers: [{ operation: "multiplyResolvedValue", factor: 1 }],
        }],
      },
    })

    expect(draft.combatBuffs.skillBuffs[0]).toMatchObject({
      id: "tempering",
      scope: "inCombat",
      defaultChecked: false,
      sourceSkillRef: { agentSkillId: "agent_a", categoryId: "chain", moveId: "chain_attack" },
    })
    expect(draft.combatBuffs.skillBuffs[0].effects[0].id).toMatch(/^effect_/)
    expect(draft.combatBuffs.skillBuffs[0].buffModifiers[0].id).toMatch(/^modifier_/)
    expect(prepareDraft("agents", {}).combatBuffs.skillBuffs).toEqual([])
  })

  it("migrates known legacy skill prefixes while preserving unknown targets for correction", () => {
    const draft = prepareDraft("agents", {
      combatBuffs: {
        corePassive: {
          effects: [{
            target: {
              kind: "skill",
              skillTargets: [
                { categoryId: "chain", moveIdPrefixes: ["chain_"] },
                { categoryId: "chain", moveIdPrefixes: ["ultimate_"] },
                { categoryId: "chain", moveIdPrefixes: ["future_"] },
              ],
            },
          }],
        },
      },
    })
    expect(draft.combatBuffs.corePassive.effects[0].target.skillTargets).toEqual([
      { kind: "skillType", skillType: "chain" },
      { kind: "skillType", skillType: "ultimate" },
      { categoryId: "chain", moveIdPrefixes: ["future_"] },
    ])
  })

  it("migrates known legacy element filters into explicit stats and shared stacks", () => {
    const draft = prepareDraft("w-engines", {
      effect: {
        selfBuff: {
          effects: [{
            id: "legacy-crit",
            type: "stacked",
            stat: "critDmg",
            mode: "flat",
            valuePerStack: 2,
            maxStacks: 3,
            defaultStacks: 3,
            appliesTo: { elements: ["ice", "fire"] },
          }],
          buffModifiers: [{ id: "modifier", targetEffectIds: ["legacy-crit"], targetBuffIds: [], factor: 2 }],
        },
      },
    })
    const rules = draft.effect.selfBuff.effects
    expect(rules.map((rule: any) => rule.stat)).toEqual(["iceCritDmg", "fireCritDmg"])
    expect(rules[0].stackGroup).toBe(rules[1].stackGroup)
    expect(rules.every((rule: any) => rule.appliesTo === undefined)).toBe(true)
    expect(draft.effect.selfBuff.buffModifiers[0].targetEffectIds).toEqual(rules.map((rule: any) => rule.id))
  })

  it("preserves unsupported old filters so validation can block saving", () => {
    const draft = prepareDraft("agents", {
      combatBuffs: {
        corePassive: {
          effects: [{
            id: "legacy-anomaly",
            type: "fixed",
            stat: "anomalyDamageBonus",
            mode: "flat",
            value: 20,
            appliesTo: { anomalyEffects: ["burn"] },
          }],
        },
      },
    })
    expect(draft.combatBuffs.corePassive.effects[0].appliesTo).toEqual({ anomalyEffects: ["burn"] })
  })

  it("regenerates owned ids and rewrites internal references when cloning", () => {
    const source = {
      id: "buff_a",
      source: { zhCN: "Buff" },
      effects: [{ id: "effect_a", type: "fixed", stat: "atkPct", value: 1 }],
      buffModifiers: [{ id: "modifier_a", targetBuffIds: ["buff_a"], targetEffectIds: ["effect_a"], factor: 2 }],
    }
    const copy = cloneForCreate("boss-buffs", source)
    expect(copy.id).toBeUndefined()
    expect(copy.effects[0].id).not.toBe("effect_a")
    expect(copy.buffModifiers[0].id).not.toBe("modifier_a")
    expect(copy.buffModifiers[0].targetEffectIds).toEqual([copy.effects[0].id])
  })

  it("regenerates shared stack groups while preserving links inside a copy", () => {
    const source = {
      id: "engine_a",
      name: { zhCN: "音擎" },
      effect: {
        selfBuff: {
          effects: [
            { id: "effect_a", type: "stacked", stat: "etherDmg", stackGroup: "shared_stack", stackLabel: { zhCN: "共享层数" }, valuePerStack: 1 },
            { id: "effect_b", type: "stacked", stat: "etherSheerDmg", stackGroup: "shared_stack", stackLabel: { zhCN: "共享层数" }, valuePerStack: 1 },
          ],
        },
      },
    }
    const copy = cloneForCreate("w-engines", source)
    expect(copy.effect.selfBuff.effects[0].stackGroup).not.toBe("shared_stack")
    expect(copy.effect.selfBuff.effects[1].stackGroup).toBe(copy.effect.selfBuff.effects[0].stackGroup)
  })

  it("remaps owned calculation references without changing equal-valued external ids", () => {
    const source = {
      id: "agent_a",
      name: { zhCN: "角色" },
      skillGroups: [{ id: "group_a", name: { zhCN: "循环" }, events: [] }],
      defaultCalculationConfig: {
        mode: "custom",
        selectedEventId: "event_a",
        events: [{ id: "event_a", kind: "skillGroup", skillGroupId: "group_a", skillRef: { agentSkillId: "agent_a" } }],
      },
    }
    const copy = cloneForCreate("agents", source)
    expect(copy.skillGroups[0].id).not.toBe("group_a")
    expect(copy.defaultCalculationConfig.events[0].id).not.toBe("event_a")
    expect(copy.defaultCalculationConfig.selectedEventId).toBe(copy.defaultCalculationConfig.events[0].id)
    expect(copy.defaultCalculationConfig.events[0].skillGroupId).toBe(copy.skillGroups[0].id)
    expect(copy.defaultCalculationConfig.events[0].skillRef.agentSkillId).toBe("agent_a")
  })

  it("masks every internal identity from the read-only preview", () => {
    expect(maskedPreview({
      id: "a",
      agentId: "b",
      targetBuffIds: ["c"],
      pairedCritDmgEffectIds: ["d"],
      moveIdPrefixes: ["ultimate_"],
      stackGroup: "shared_stack",
      name: { zhCN: "可见" },
    })).toEqual({ name: { zhCN: "可见" } })
  })

  it("keeps cloned agent templates, legacy IDs and guaranteed CRIT references local to the copy", () => {
    const source = agentsCatalog.agents.find(agent => agent.id === "qianxia")!
    const copy = cloneForCreate("agents", source)
    const { corePassive, sharedMechanisms, cinemaBuffs } = copy.combatBuffs
    const core = sharedMechanisms.find((m: any) => m.id === corePassive.mechanismRef.mechanismId)
    expect(core.id).not.toBe("angelic_harmony_atk")
    expect(Object.keys(corePassive.effectIds)).toEqual(core.effects.map((r: any) => r.id))
    const c6 = cinemaBuffs.find((b: any) => b.cinemaLevel === 6)
    const paired = c6.effects.find((r: any) => r.stat === "critDmg")
    expect(paired.id).not.toBe("qianxia-c6-atk-to-crit-dmg")
    expect(c6.effects.find((r: any) => r.guaranteedCrit).pairedCritDmgEffectIds).toEqual([paired.id])
    const lucy = cloneForCreate("agents", agentsCatalog.agents.find(agent => agent.id === "lucy")!)
    const [cheer, c4] = lucy.combatBuffs.sharedMechanisms
    expect(c4.buffModifiers[0]).toMatchObject({ targetMechanismId: cheer.id, targetEffectIds: [cheer.effects[0].id] })
    expect(Object.values(lucy.combatBuffs.skillBuffs[0].effectIds)).not.toContain("lucy_self_cheer_on_atk")
  })

  it("migrates parent coverage to effect rules while preserving the admin default", () => {
    const draft = prepareDraft("agents", {
      name: { zhCN: "角色" },
      skillGroups: [{
        id: "group_a",
        name: { zhCN: "循环" },
        defaultCount: 9,
        minCount: 2,
        maxCount: 3,
        step: 0.5,
        events: [],
      }, {
        id: "group_b",
        name: { zhCN: "机制限定循环" },
        authoredCountRange: true,
        defaultCount: 1,
        minCount: 0,
        maxCount: 1,
        step: 1,
        events: [],
      }],
      combatBuffs: {
        corePassive: {
          coverage: { default: 0.4, min: 0.2, max: 0.8, step: 0.2 },
          effects: [{ id: "covered-effect", type: "fixed", stat: "dmgBonus", value: 10, mode: "flat" }],
          buffModifiers: [],
        },
        additionalAbility: null,
        cinemaBuffs: [],
      },
    })
    expect(draft.skillGroups[0]).toMatchObject({ defaultCount: 1, minCount: 0, step: 1 })
    expect(draft.skillGroups[1]).toMatchObject({ authoredCountRange: true, defaultCount: 1, minCount: 0, step: 1 })
    expect(draft.skillGroups[0]).not.toHaveProperty("maxCount")
    expect(draft.skillGroups[1]).not.toHaveProperty("maxCount")
    expect(draft.combatBuffs.corePassive.coverage).toBeUndefined()
    expect(draft.combatBuffs.corePassive.effects[0].coverage).toEqual({ default: 0.4, min: 0, max: 1, step: 0.1 })
    const preview = maskedPreview(draft)
    expect(preview.skillGroups[0]).not.toHaveProperty("defaultCount")
    expect(preview.skillGroups[0]).not.toHaveProperty("minCount")
    expect(preview.skillGroups[0]).not.toHaveProperty("maxCount")
    expect(preview.skillGroups[0]).not.toHaveProperty("step")
    expect(preview.skillGroups[1]).not.toHaveProperty("authoredCountRange")
    expect(preview.combatBuffs.corePassive.effects[0].coverage).toEqual({ default: "40%" })
  })

  it("builds human-readable relation choices", () => {
    const catalog = { agents: { agents: [{ id: "agent_a", name: { zhCN: "角色甲" }, attribute: "fire", specialty: "attack" }] } }
    const choices = agentOptions(catalog)
    expect(choices).toEqual([{ label: "角色甲 · 火 · 强攻", value: "agent_a" }])
  })

  it("preserves unknown fields without adding effect arrays to a four-piece wrapper", () => {
    const draft = prepareDraft("drive-disc-sets", {
      id: "set_a",
      name: { zhCN: "套装" },
      images: { icon: "", source: "" },
      unknownLegalField: { retained: true },
      twoPiece: { effects: [] },
      fourPiece: { effectText: { zhCN: "说明" }, selfBuff: null, teamBuff: null },
    })
    expect(draft.unknownLegalField).toEqual({ retained: true })
    expect(draft.fourPiece.effects).toBeUndefined()
    expect(draft.fourPiece.buffModifiers).toBeUndefined()
  })

  it("preserves explicit move tags and Drive Disc skill-tag targets", () => {
    const skills = prepareDraft("agent-skills", {
      categories: [{
        name: { zhCN: "闪避" },
        moves: [{
          name: { zhCN: "冲刺攻击" },
          skillType: "dodge",
          skillTags: ["dashAttack"],
          rows: [{ label: { zhCN: "伤害倍率" }, values: [100] }],
        }],
      }],
    })
    expect(skills.categories[0].moves[0].skillTags).toEqual(["dashAttack"])

    const set = prepareDraft("drive-disc-sets", {
      name: { zhCN: "标签套装" },
      twoPiece: {
        effects: [{
          type: "fixed",
          stat: "dmgBonus",
          value: 15,
          target: {
            kind: "skill",
            skillTargets: [{ kind: "skillTag", skillTag: "dashAttack" }],
          },
          condition: { zhCN: "冲刺攻击命中" },
          durationSeconds: 8,
          cooldownSeconds: 1,
          requirement: { specialty: "attack" },
        }],
      },
    })
    expect(set.twoPiece.effects[0]).toMatchObject({
      target: {
        kind: "skill",
        skillTargets: [{ kind: "skillTag", skillTag: "dashAttack" }],
      },
      durationSeconds: 8,
      cooldownSeconds: 1,
      requirement: { specialty: "attack" },
    })
  })

  it("removes legacy per-skill potential-level fields from maintenance drafts", () => {
    const skills = prepareDraft("agent-skills", {
      categories: [{
        name: { zhCN: "普通攻击" },
        requiresPotentialLevel: 1,
        moves: [{
          name: { zhCN: "潜能招式" },
          requiresPotentialLevel: 1,
          rows: [{
            label: { zhCN: "伤害倍率" },
            requiresPotentialLevel: 1,
            values: [100],
          }],
        }],
      }],
    })
    expect(JSON.stringify(skills)).not.toContain("requiresPotentialLevel")

    const agent = prepareDraft("agents", {
      skillGroups: [{
        name: { zhCN: "潜能组" },
        requiresPotentialLevel: 1,
        events: [],
      }],
    })
    expect(JSON.stringify(agent.skillGroups)).not.toContain("requiresPotentialLevel")
  })

  it("strips legacy sharp component and scenario fields from drafts", () => {
    const agent = prepareDraft("agents", {
      defaultCalculationConfig: {
        events: [{
          id: "sharp-event",
          kind: "sharp",
          sharpProfileId: "armorer",
          sharpComponent: "maim",
          maimTrigger: "gash",
          sharpScenario: { crimsonInscription: true, gashStacks: 3 },
        }],
      },
      skillGroups: [{
        events: [{ id: "group-sharp", kind: "sharp", sharpComponent: "normal" }],
      }],
    })
    const skills = prepareDraft("agent-skills", {
      categories: [{
        moves: [{ rows: [{ label: { zhCN: "毁伤" }, values: [100], sharpComponent: "maim", maimTrigger: "gash" }] }],
      }],
    })
    for (const value of [agent, skills]) {
      for (const key of ["sharpProfileId", "sharpComponent", "maimTrigger", "sharpScenario"]) {
        expect(JSON.stringify(value)).not.toContain(`"${key}"`)
      }
    }
  })
})

it("retains the inferred tier when renaming an old teammate buff and allows an unrestricted choice", () => {
  const source = { zhCN: "影画二" }
  const buff = prepareDraft("teammate-buffs", { id: "old_buff", source })
  expect(buff.cinemaLevel).toBe(2)
  expect(buff.abilityType).toBe("cinema")
  buff.source = { zhCN: "队伍强化" }
  expect(prepareDraft("teammate-buffs", buff)).toMatchObject({ cinemaLevel: 2, abilityType: "cinema" })
  const core = prepareDraft("teammate-buffs", { source: { zhCN: "核心被动" }, cinemaLevel: 2 })
  core.source = { zhCN: "增益" }
  expect(prepareDraft("teammate-buffs", core).abilityType).toBe("corePassive")
  expect(prepareDraft("teammate-buffs", { ...buff, source, cinemaLevel: 0 }).cinemaLevel).toBe(0)
})

it("preserves Roxy formulas and imbuement when preparing maintenance drafts", () => {
  const roxy = combatBuffCatalog.teammates.find(group => group.id === "roxy")!
  const draft = prepareDraft("teammate-buffs", structuredClone(roxy))
  expect(draft.buffs.map((buff: any) => buff.id)).toEqual(roxy.buffs.map(buff => buff.id))
  expect(draft.buffs[0].effects.map((rule: any) => [rule.stat, rule.formula.expression, rule.source.defaultValue]))
    .toEqual([["critDmg", "clamp(x * 0.4, 0, 40)", 100], ["lacerationDmg", "clamp(x * 0.2, 0, 20)", 100]])
  expect(draft.buffs[1].effects[1]).toMatchObject({
    stat: "imbuementDmgBonus", value: 18, target: { kind: "default" }, coverage: { default: 1 },
  })
  expect(statOptions({}, "default")).toContainEqual({ value: "imbuementDmgBonus", label: "浸染增伤%" })
  expect(statOptions({}, "anomaly", "attribute").some(item => item.value === "imbuementDmgBonus")).toBe(false)
})

it("preserves Promeia outOfCombatStat release anomalyDamageBonus formula target when preparing drafts", () => {
  const promeia = agentsCatalog.agents.find((agent: any) => agent.id === "promeia")!
  const draft = prepareDraft("agents", structuredClone(promeia))
  const releaseRule = draft.combatBuffs.corePassive.effects.find((rule: any) => rule.id === "promeia-core-mastery-to-release-dmg")
  expect(releaseRule).toMatchObject({
    type: "formula",
    stat: "anomalyDamageBonus",
    target: { kind: "anomaly", settlementType: "release" },
    source: { kind: "outOfCombatStat", stat: "anomalyMastery", unit: "storedValue" },
    formula: { expression: "max(floor(x) - 150, 0) * 0.35", valueUnit: "storedPercent" },
  })
})

it("defaults energyRegen formula source unit to storedValue while preserving explicit legacy storedPercent", () => {
  const draft = prepareDraft("agents", {
    id: "er_unit_check",
    combatBuffs: {
      corePassive: {
        effects: [
          {
            id: "er-default-unit",
            type: "formula",
            stat: "atkFlat",
            source: { kind: "outOfCombatStat", stat: "energyRegen", variable: "x" },
            formula: { expression: "clamp(x * 100, 0, 700)", valueUnit: "storedValue" },
          },
          {
            id: "er-legacy-unit",
            type: "formula",
            stat: "atkFlat",
            source: { kind: "outOfCombatStat", stat: "energyRegen", variable: "x", unit: "storedPercent" },
            formula: { expression: "clamp(x, 0, 700)", valueUnit: "storedValue" },
          },
        ],
      },
    },
  })
  expect(draft.combatBuffs.corePassive.effects[0].source.unit).toBe("storedValue")
  expect(draft.combatBuffs.corePassive.effects[1].source.unit).toBe("storedPercent")
})

describe("maintenance optimization priorities support", () => {
  it("does not inject defaultObjectiveMode or optimizationPriorities onto unconfigured agents and preserves configured ones", () => {
    const plain = prepareDraft("agents", { id: "plain_agent", name: { zhCN: "普通角色" } })
    expect("defaultObjectiveMode" in plain.preferredDriveDiscs).toBe(false)
    expect("optimizationPriorities" in plain.preferredDriveDiscs).toBe(false)

    const configured = prepareDraft("agents", {
      id: "configured_agent",
      name: { zhCN: "配置角色" },
      preferredDriveDiscs: {
        defaultObjectiveMode: "damage",
        optimizationPriorities: [
          { type: "reach", stat: "atk", targetSource: { kind: "mechanismCap", mechanismId: "cheer_on" } },
          { type: "reach", stat: "critRate", value: 80 },
          { type: "maximize", stat: "energyRegen" },
          { type: "output" },
        ],
      },
    })
    expect(configured.preferredDriveDiscs.defaultObjectiveMode).toBe("damage")
    expect(configured.preferredDriveDiscs.optimizationPriorities).toEqual([
      { type: "reach", stat: "atk", targetSource: { kind: "mechanismCap", mechanismId: "cheer_on" } },
      { type: "reach", stat: "critRate", value: 80 },
      { type: "maximize", stat: "energyRegen" },
      { type: "output" },
    ])
  })

  it("remaps targetSource.mechanismId and targetSource.effectId when cloning an agent", () => {
    const source = structuredClone(agentsCatalog.agents.find(agent => agent.id === "lucy")!)
    const originalMechId = source.combatBuffs.sharedMechanisms[0].id
    const originalEffectId = source.combatBuffs.sharedMechanisms[0].effects[0].id
    ;(source.preferredDriveDiscs.optimizationPriorities[0] as any).targetSource.effectId = originalEffectId

    const copy = cloneForCreate("agents", source)
    const clonedMech = copy.combatBuffs.sharedMechanisms[0]
    const clonedTarget = copy.preferredDriveDiscs.optimizationPriorities[0].targetSource

    expect(clonedMech.id).not.toBe(originalMechId)
    expect(clonedMech.effects[0].id).not.toBe(originalEffectId)
    expect(clonedTarget).toEqual({
      kind: "mechanismCap",
      mechanismId: clonedMech.id,
      effectId: clonedMech.effects[0].id,
    })
  })

  it("renders Chinese previews for defaultObjectiveMode and optimizationPriorities without leaking internal IDs", () => {
    const lucy = structuredClone(agentsCatalog.agents.find(agent => agent.id === "lucy")!)
    const draft = {
      ...lucy,
      preferredDriveDiscs: {
        ...lucy.preferredDriveDiscs,
        defaultObjectiveMode: "priority",
        optimizationPriorities: [
          { type: "reach", stat: "atk", targetSource: { kind: "mechanismCap", mechanismId: "cheer_on" } },
          { type: "reach", stat: "atk", targetSource: { kind: "mechanismCap", mechanismId: "missing_mech_xyz" } },
          { type: "reach", stat: "critRate", value: 80 },
          { type: "maximize", stat: "energyRegen" },
          { type: "output" },
        ],
      },
    }
    const preview = maskedPreview(draft, [])
    expect(preview.preferredDriveDiscs["默认优化模式"]).toBe("属性优先")
    expect(preview.preferredDriveDiscs["推荐优化优先级"]).toEqual([
      "局外攻击力 优先达到（随机制：加油！）",
      "局外攻击力 优先达到（随机制：未知共享机制）",
      "局外暴击率 优先达到 80%",
      "局外能量自动回复 越高越好",
      "当前计算目标输出最高",
    ])
    const serialized = JSON.stringify(preview.preferredDriveDiscs)
    expect(serialized).not.toContain("cheer_on")
    expect(serialized).not.toContain("missing_mech_xyz")
    expect(serialized).not.toContain("mechanismId")
    expect(serialized).not.toContain('"reach"')
    expect(serialized).not.toContain('"maximize"')

    const damagePreview = maskedPreview({ preferredDriveDiscs: { defaultObjectiveMode: "damage" } }, [])
    expect(damagePreview.preferredDriveDiscs["默认优化模式"]).toBe("伤害优先")
  })

  it("derives gameVersion select options directly from FIELD_BUFF_GAME_VERSIONS including 3.4", () => {
    expect(FIELD_BUFF_GAME_VERSIONS).toContain("3.4")
    expect(ENUM_OPTIONS.gameVersion).toEqual(
      FIELD_BUFF_GAME_VERSIONS.map(version => ({ label: `${version} 版本`, value: version })),
    )
  })
})
