import assert from "node:assert/strict"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { loadCalculatorContext } from "../backend/calculator.js"
import {
    calculateInCombatPanel,
    COMBAT_BUFF_GOVERNED_STATS,
    createInCombatPanelCalculator,
    damageModifierAppliesTo,
    normalizeCatalog,
} from "../core/calculator-core.js"
import { optimizeDriveDiscs } from "../core/driveDiscOptimizer-core.js"
import {
    isSkillTargetStat,
    SHARED_SKILL_TARGET_STAT_KEYS,
    SKILL_TARGET_STAT_KEYS,
} from "../core/effectRuleTargets.js"
import {
    CUSTOM_BUFF_SKILL_STAT_OPTIONS,
    CUSTOM_BUFF_STAT_OPTIONS,
    customBuffOptionById,
    findCustomBuffOptionMatchForRule,
    unclassifiedCustomBuffCombatStats,
} from "../core/customBuffDefinitions.js"
import {
    buildCustomBuffManualEntries,
    formatStoredStatValue,
    materializeTeammateSkillBuff,
    normalizeCustomBuffEffect,
    sanitizeAddedCombatBuffs,
    statLabel,
    storedEffectRuleText,
    storedStatLabel,
} from "../core/shared-combat.js"
import { projectTeammateMechanismBuff } from "../core/sharedMechanism.js"
import { validateMaintenanceItem } from "../core/maintenanceValidation.js"
import { GENERATED_HIT_TOTAL_ROW_ID } from "../core/skillMultiplierCandidates.js"

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const baseContext = await loadCalculatorContext(rootDir)

const AGENT_ID = "syn_hp_agent"
const SKILL_SET_ID = AGENT_ID
const ENGINE_ID = "syn_hp_engine"
const HP_BUFF_ID = "hpBuff"
const HP_SELF_KEY = `agent:${AGENT_ID}.skill.${HP_BUFF_ID}`
const HP_RULE_ID = "rule_hp_mult"
const ROW_HP_BUFF_KEY = `agent:${AGENT_ID}.skill.rowHpBuff`
const TYPE_HP_BUFF_KEY = `agent:${AGENT_ID}.skill.typeHpBuff`
const SKILL_MULT_BUFF_KEY = `agent:${AGENT_ID}.skill.multBuff`
const HP_PANEL_BUFF_KEY = `agent:${AGENT_ID}.skill.hpPanelBuff`
const C6_KEY = `agent:${AGENT_ID}.cinema.6`
const NEG_CATALOG_BUFF_ID = "catalog_negative_hp_mult"
const UNMATCHED_CATALOG_BUFF_ID = "catalog_unmatched_hp_mult"

const HP_GROWTH = [40, 42, 44, 46, 48, 50, 54, 58, 60, 62, 64, 70, 74, 78, 82, 86]

function row(id, value) {
    return {
        id,
        label: { zhCN: id },
        kind: "damageMultiplier",
        levelRange: { min: 1, max: 16, default: 12 },
        values: Array(16).fill(value),
    }
}

const basicTarget = (rowId = undefined) => ({
    kind: "specific",
    agentSkillId: SKILL_SET_ID,
    categoryId: "basic",
    skillType: "basic",
    moveId: "basic_combo",
    ...(rowId ? { rowId } : {}),
})

const specialTarget = {
    kind: "skillType",
    skillType: "special",
}

function hpFixedRule(id, value, skillTargets, extra = {}) {
    return {
        id,
        type: "fixed",
        stat: "hpDamageMultiplier",
        mode: "flat",
        value,
        target: { kind: "skill", skillTargets },
        ...extra,
    }
}

function makeSkillBuff(id, rule, extra = {}) {
    return {
        id,
        name: { zhCN: id },
        scope: "inCombat",
        effects: [rule],
        ...extra,
    }
}

const rawSkillCatalog = {
    id: SKILL_SET_ID,
    agentId: AGENT_ID,
    name: { zhCN: "合成技能表" },
    categories: [
        {
            id: "basic",
            name: { zhCN: "普攻" },
            skillType: "basic",
            levelRange: { min: 1, max: 16, default: 12 },
            moves: [
                {
                    id: "basic_combo",
                    name: { zhCN: "多段普攻" },
                    skillType: "basic",
                    damageElement: "fire",
                    rows: [row("hit_1", 120), row("hit_2", 180)],
                },
                {
                    id: "locked_move",
                    name: { zhCN: "影画解锁招式" },
                    skillType: "basic",
                    damageElement: "fire",
                    minimumCinemaLevel: 2,
                    rows: [row("hit_1", 150)],
                },
                {
                    id: "stun_move",
                    name: { zhCN: "失衡限定招式" },
                    skillType: "basic",
                    damageElement: "fire",
                    requiresStun: true,
                    rows: [row("hit_1", 150)],
                },
            ],
        },
        {
            id: "special",
            name: { zhCN: "特殊技" },
            skillType: "special",
            levelRange: { min: 1, max: 16, default: 12 },
            moves: [
                {
                    id: "special_move",
                    name: { zhCN: "特殊一击" },
                    skillType: "special",
                    damageElement: "fire",
                    rows: [row("sp_row", 200)],
                },
            ],
        },
    ],
}

function makeAgent() {
    return {
        id: AGENT_ID,
        name: { zhCN: "合成生命角色" },
        attribute: "fire",
        specialty: "attack",
        level60: {
            hpBase: 10000,
            atkBase: 2000,
            defBase: 800,
            critRate: 30,
            critDmg: 60,
            impact: 100,
            anomalyProficiency: 120,
            anomalyMastery: 100,
            energyRegen: 100,
            penFlat: 0,
            penRatio: 5,
            dmgBonus: 10,
        },
        coreSkill: {
            defaultLevel: "F",
            levels: ["0", "A", "B", "C", "D", "E", "F"].map(level => ({ level, stats: [] })),
        },
        combatBuffs: {
            sharedMechanisms: [
                {
                    id: "mech_hp",
                    name: { zhCN: "生命附加共享机制" },
                    skillScaling: { categoryId: "basic", parameters: { hpMult: HP_GROWTH } },
                    effects: [hpFixedRule("rule_hp_mult", 70, [basicTarget()], { skillScalingField: "hpMult" })],
                },
                {
                    id: "mech_hp_amp",
                    name: { zhCN: "六影生命附加增幅机制" },
                    effects: [],
                    buffModifiers: [
                        {
                            id: "amp_hp_mod",
                            operation: "multiplyResolvedValue",
                            factor: 2,
                            targetMechanismId: "mech_hp",
                            targetEffectIds: ["rule_hp_mult"],
                        },
                    ],
                },
            ],
            skillBuffs: [
                {
                    id: HP_BUFF_ID,
                    mechanismRef: { mechanismId: "mech_hp" },
                    name: { zhCN: "生命附加消费者" },
                    scope: "inCombat",
                },
                makeSkillBuff("rowHpBuff", hpFixedRule("rule_row_hp", 20, [basicTarget("hit_1")])),
                makeSkillBuff("typeHpBuff", hpFixedRule("rule_type_hp", 50, [specialTarget])),
                makeSkillBuff("multBuff", {
                    id: "rule_skill_mult",
                    type: "fixed",
                    stat: "skillMultiplierBonus",
                    mode: "flat",
                    value: 50,
                    target: { kind: "skill", skillTargets: [basicTarget()] },
                }),
                makeSkillBuff("hpPanelBuff", {
                    id: "rule_hp_panel",
                    type: "fixed",
                    stat: "hpFlat",
                    mode: "flat",
                    value: 1500,
                    target: { kind: "default" },
                }),
            ],
            cinemaBuffs: [
                {
                    id: "syn_c6",
                    cinemaLevel: 6,
                    mechanismRef: { mechanismId: "mech_hp_amp" },
                    name: { zhCN: "六影生命附加翻倍" },
                    scope: "inCombat",
                },
            ],
        },
        defaultCalculationConfig: {
            mode: "custom",
            skillLevelsByCategory: { basic: 12, special: 12 },
            selectedEventId: "e1",
            events: [],
            target: { stunned: true, stunMultiplierPercent: 150, defense: 1000, resistanceByElement: { fire: 0.2 } },
        },
    }
}

const engine = {
    id: ENGINE_ID,
    name: { zhCN: "合成音擎" },
    relatedAgentId: AGENT_ID,
    specialty: "attack",
    level60: { atk: 600, def: 0, hp: 0 },
}

const driveDiscSets = [
    {
        id: "syn_hp_set",
        name: { zhCN: "生命两件套" },
        twoPiece: {
            scope: "inCombat",
            effects: [{ id: "hp2", type: "fixed", stat: "hpPct", mode: "pct", value: 10, target: { kind: "default" } }],
        },
        fourPiece: {
            selfBuff: {
                scope: "inCombat",
                effects: [hpFixedRule("hp4_rule", 30, [{ kind: "skillType", skillType: "basic" }])],
            },
        },
    },
    {
        id: "syn_atk_set",
        name: { zhCN: "攻击两件套" },
        twoPiece: {
            scope: "inCombat",
            effects: [{ id: "atk2", type: "fixed", stat: "atkPct", mode: "pct", value: 10, target: { kind: "default" } }],
        },
    },
    {
        id: "syn_crit_set",
        name: { zhCN: "暴击两件套" },
        twoPiece: {
            scope: "inCombat",
            effects: [{ id: "cr2", type: "fixed", stat: "critRate", mode: "flat", value: 8, target: { kind: "default" } }],
        },
    },
]

const catalogCombatBuffs = [
    {
        id: NEG_CATALOG_BUFF_ID,
        name: { zhCN: "负生命附加" },
        sourceType: "manual",
        scope: "inCombat",
        effects: [hpFixedRule("neg_hp_rule", -30, [basicTarget()])],
    },
    {
        id: UNMATCHED_CATALOG_BUFF_ID,
        name: { zhCN: "特殊技生命附加" },
        sourceType: "manual",
        scope: "inCombat",
        effects: [hpFixedRule("unmatched_hp_rule", 80, [specialTarget])],
    },
]

const catalog = normalizeCatalog({
    agents: [makeAgent()],
    wEngines: [engine],
    driveDiscSets,
    agentSkills: [rawSkillCatalog],
    combatBuffs: catalogCombatBuffs,
    anomalyEffects: baseContext.anomalyEffects,
    disorderEffects: baseContext.disorderEffects,
    turbulenceEffects: baseContext.turbulenceEffects,
    statRules: baseContext.statRules,
})

const defaultTarget = {
    stunned: true,
    stunMultiplierPercent: 150,
    defense: 1000,
    levelCoefficient: 794,
    resistanceByElement: { fire: 0.2 },
}

function eventFor(moveId, rowId, overrides = {}) {
    return {
        id: `${moveId}-${rowId}`,
        kind: "direct",
        skillRef: { agentSkillId: SKILL_SET_ID, categoryId: moveId.startsWith("special") ? "special" : "basic", moveId, rowId },
        count: 1,
        critMode: "expected",
        ...overrides,
    }
}

function makeInput({
    activeBuffIds = [],
    events = [eventFor("basic_combo", "hit_1")],
    skillLevelsByCategory = { basic: 12, special: 12 },
    cinemaLevel = 0,
    damageExtra = {},
    combatExtra = {},
} = {}) {
    return {
        agentId: AGENT_ID,
        agentLevel: 60,
        coreSkillLevel: "F",
        cinemaLevel,
        potentialLevel: 0,
        wEngineId: ENGINE_ID,
        wEngineModificationLevel: 1,
        driveDiscs: [],
        combatBuffs: { activeBuffIds, ...combatExtra },
        damage: {
            mode: "custom",
            skillLevelsByCategory,
            selectedEventId: events[0]?.id,
            events,
            target: defaultTarget,
            ...damageExtra,
        },
    }
}

function approx(actual, expected, label, tol = 1e-7) {
    const a = Number(actual)
    const b = Number(expected)
    assert.ok(Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b)), `${label}: expected ${b}, got ${a}`)
}

function run(input, sourceCatalog = catalog) {
    return calculateInCombatPanel(sourceCatalog, input)
}

// 1. Registration, labels and custom-buff governance.
assert.ok(isSkillTargetStat("hpDamageMultiplier"))
assert.ok(SKILL_TARGET_STAT_KEYS.includes("hpDamageMultiplier"))
assert.ok(SHARED_SKILL_TARGET_STAT_KEYS.includes("hpDamageMultiplier"))
assert.ok(COMBAT_BUFF_GOVERNED_STATS.includes("hpDamageMultiplier"))
assert.deepEqual(unclassifiedCustomBuffCombatStats(COMBAT_BUFF_GOVERNED_STATS), [])
assert.equal(customBuffOptionById("hpDamageMultiplier")?.mode, "flat")
assert.deepEqual(customBuffOptionById("hpDamageMultiplier")?.scopes, ["skill"])
assert.equal(CUSTOM_BUFF_STAT_OPTIONS.some(item => item[0] === "hpDamageMultiplier"), false)
assert.equal(CUSTOM_BUFF_SKILL_STAT_OPTIONS.some(item => item[0] === "hpDamageMultiplier"), true)
assert.equal(storedStatLabel("hpDamageMultiplier", "flat"), "生命附加倍率%")
assert.equal(statLabel("hpDamageMultiplier"), "生命附加倍率")
assert.equal(formatStoredStatValue("hpDamageMultiplier", 70, { percentMode: true }), "70%")
assert.equal(findCustomBuffOptionMatchForRule({ stat: "hpDamageMultiplier", mode: "flat" }, "skill")?.option?.id, "hpDamageMultiplier")
assert.equal(findCustomBuffOptionMatchForRule({ stat: "hpDamageMultiplier", mode: "flat" }, "default"), null)
{
    const text = storedEffectRuleText(hpFixedRule("r_text", 70, [basicTarget("hit_1")]), {}, { scope: "inCombat", effects: [] }, null)
    assert.ok(text.includes("生命附加倍率%") && text.includes("+70%"), `stored rule text: ${text}`)
}

// 2. Maintenance validation: skill-only, fixed, flat, direct-only and skillScalingField contract.
{
    const context = { agentSkills: catalog.agentSkills, agents: catalog.agents, agent: catalog.agents[0], currentAgent: catalog.agents[0] }
    const buffWithRule = (rule, extra = {}) => ({
        id: "maint_hp_buff",
        name: { zhCN: "生命附加维护测试" },
        sourceType: "manual",
        scope: "inCombat",
        effects: [rule],
        ...extra,
    })
    const validRule = hpFixedRule("valid_hp", 70, [basicTarget("hit_1")])
    const validResult = validateMaintenanceItem("buffs", buffWithRule(validRule), context)
    assert.equal(validResult.ok, true, `valid hp rule should pass: ${validResult.errors.join("; ")}`)
    const validKinds = validateMaintenanceItem("buffs", buffWithRule({ ...validRule, target: { kind: "skill", skillTargets: [basicTarget()], damageKinds: ["direct"] } }), context)
    assert.equal(validKinds.ok, true, `direct damageKinds should pass: ${validKinds.errors.join("; ")}`)

    const invalidCases = [
        hpFixedRule("bad_default", 70, [], { target: { kind: "default" } }),
        hpFixedRule("bad_anomaly_target", 70, [], { target: { kind: "anomaly", settlementType: "attribute" } }),
        { ...hpFixedRule("bad_pct_mode", 70, [basicTarget()]), mode: "pct" },
        { ...hpFixedRule("bad_stacked_type", 70, [basicTarget()]), type: "stacked" },
        hpFixedRule("bad_damage_kinds", 70, [basicTarget()], { target: { kind: "skill", skillTargets: [basicTarget()], damageKinds: ["direct", "anomaly"] } }),
    ]
    for (const rule of invalidCases) {
        const result = validateMaintenanceItem("buffs", buffWithRule(rule), context)
        assert.equal(result.ok, false, `${rule.id} must fail validation`)
    }
    const outOfCombat = validateMaintenanceItem("buffs", { ...buffWithRule(validRule), scope: "outOfCombat" }, context)
    assert.equal(outOfCombat.ok, false, "outOfCombat hpDamageMultiplier must fail")

    const agentContext = { agentSkills: catalog.agentSkills, agents: [makeAgent()], currentAgent: makeAgent() }
    const rawAgent = makeAgent()
    const mechanismErrors = validateMaintenanceItem("agents", rawAgent, agentContext).errors.filter(error => error.includes("sharedMechanisms"))
    assert.deepEqual(mechanismErrors, [], `valid sharedMechanisms hp rule should pass: ${mechanismErrors.join("; ")}`)
    const badMechanismAgent = structuredClone(rawAgent)
    badMechanismAgent.combatBuffs.sharedMechanisms[0].effects[0].value = 71
    const mismatchErrors = validateMaintenanceItem("agents", badMechanismAgent, agentContext).errors.filter(error => error.includes("sharedMechanisms") && error.includes("value"))
    assert.ok(mismatchErrors.length > 0, "skillScalingField 12级基础值不一致必须报错")
    const badModeMechanismAgent = structuredClone(rawAgent)
    badModeMechanismAgent.combatBuffs.sharedMechanisms[0].effects[0].mode = "pct"
    const badModeMechanismErrors = validateMaintenanceItem("agents", badModeMechanismAgent, agentContext).errors.filter(error => error.includes("sharedMechanisms") && error.includes("mode"))
    assert.ok(badModeMechanismErrors.length > 0, "sharedMechanisms template must enforce hpDamageMultiplier mode flat")

    // Shared mechanism projection: self consumer keeps skillScalingField, team consumer converts to teammateSkillScaling.
    const teammateProjected = projectTeammateMechanismBuff(
        { id: "grp_syn", buffs: [] },
        { id: "team_hp_buff", mechanismRef: { mechanismId: "mech_hp", agentId: AGENT_ID }, scope: "inCombat" },
        [rawAgent],
    )
    assert.equal(teammateProjected.effects[0].skillScalingField, undefined)
    assert.deepEqual(teammateProjected.effects[0].valueSource, { kind: "teammateSkillScaling", field: "hpMult", level14: 78, level16: 86 })
    assert.equal(teammateProjected.effects[0].value, 70)
    const teamMat14 = materializeTeammateSkillBuff(teammateProjected, 3)
    assert.equal(teamMat14.effects[0].value, 78, "teammate materialize maps cinema 3 to level 14 value")
    const teamMat16 = materializeTeammateSkillBuff(teammateProjected, 5)
    assert.equal(teamMat16.effects[0].value, 86, "teammate materialize maps cinema 5 to level 16 value")
}

// 3. Core formula: in-combat max HP × decimal multiplier added to main basis × effective skill multiplier.
{
    const input = makeInput({
        activeBuffIds: [HP_SELF_KEY, HP_PANEL_BUFF_KEY],
        events: [{ ...eventFor("basic_combo", "hit_1"), count: 3, damageRatioPct: 80, critMode: "expected" }],
    })
    const result = run(input)
    const ev = result.damage.events[0]
    const m = ev.multipliers
    const panel = result.inCombat.panel
    assert.ok(panel.hp > result.outOfCombat.panel.hp, "in-combat HP buff should raise in-combat HP")
    approx(m.hpDamageMultiplier, 0.7, "stored 70 flat becomes 0.7 decimal")
    approx(m.additionalHpDamage, panel.hp * 0.7, "additionalHpDamage uses in-combat HP")
    approx(m.skill, 1.2, "LV12 skill multiplier is 1.2")
    const expectedBase = m.damageBasisValue * m.skill + m.additionalHpDamage
    const expectedSingle = expectedBase
        * m.imbuement
        * (m.finalDmg ?? 1)
        * m.dmg
        * m.defense
        * m.resistance
        * m.stun
        * m.crit
        * m.damageScale
    approx(ev.singleDamage, expectedSingle, "singleDamage formula with HP term")
    approx(ev.finalDamage, ev.singleDamage * ev.count, "event count multiplies HP term together")
    approx(ev.whiteBoxRows.at(-1).value, ev.finalDamage, "final whitebox row value")
    const hpRow = ev.whiteBoxRows.find(r => r.label === "生命附加伤害")
    assert.ok(hpRow, "whitebox has dedicated HP additional row")
    approx(hpRow.value, m.additionalHpDamage, "whitebox HP row value is base additional damage")
    assert.ok(hpRow.formula.includes("生命") && hpRow.formula.includes("生命附加倍率") && hpRow.formula.includes("不受技能倍率"), hpRow.formula)
    const hpMultGroup = hpRow.sourceGroups?.find(g => g.key === "hpDamageMultiplier")
    assert.ok(hpMultGroup, "HP multiplier sources grouped independently")
    approx(hpMultGroup.totalValue, 0.7, "source group sums decimal HP multiplier")
    const hpGroup = hpRow.sourceGroups?.find(g => g.key === "hp")
    assert.ok(hpGroup && hpGroup.items.some(s => s.stat === "hp"), "HP panel sources traced on HP row")
    const finalRow = ev.whiteBoxRows.find(r => r.label === "最终伤害")
    assert.ok(finalRow.formula.includes(`× ${ev.count}`), `counted final formula: ${finalRow.formula}`)
    const singleCountRun = run(makeInput({ activeBuffIds: [HP_SELF_KEY], events: [eventFor("basic_combo", "hit_1")] }))
    const singleFinalRow = singleCountRun.damage.events[0].whiteBoxRows.find(r => r.label === "最终伤害")
    assert.ok(singleFinalRow.formula.startsWith("(") && singleFinalRow.formula.includes("+"), `single final formula shows additive base terms: ${singleFinalRow.formula}`)

    // Baseline without hpDamageMultiplier stays strictly identical in value and whitebox rows.
    const baseline = run(makeInput({ activeBuffIds: [], events: input.damage.events }))
    const unmatchedBuff = run(makeInput({ activeBuffIds: [TYPE_HP_BUFF_KEY], events: input.damage.events }))
    const specialMatchedEvent = run(makeInput({ activeBuffIds: [TYPE_HP_BUFF_KEY], events: [eventFor("special_move", "sp_row", { id: "e1" })] }))
    approx(unmatchedBuff.damage.events[0].finalDamage, baseline.damage.events[0].finalDamage, "non-matching buff does not change basic hit")
    assert.equal(unmatchedBuff.damage.events[0].multipliers.hpDamageMultiplier, 0)
    assert.deepEqual(unmatchedBuff.damage.events[0].whiteBoxRows.map(r => r.label), baseline.damage.events[0].whiteBoxRows.map(r => r.label))
    assert.equal(specialMatchedEvent.damage.events[0].multipliers.hpDamageMultiplier, 0.5, "skillType special target hits special move")

    // Only direct events receive hpDamageMultiplier, even when skillSource matches.
    const sampleModifier = {
        kind: "hpDamageMultiplier",
        value: 0.7,
        target: { kind: "skill", skillTargets: [basicTarget()] },
        appliesTo: { skillTargets: [basicTarget()] },
    }
    const source = ev.input.skillSource
    assert.equal(damageModifierAppliesTo(sampleModifier, { kind: "direct", skillSource: source }), true)
    for (const kind of ["anomaly", "disorder", "sheer", "sharp"]) {
        assert.equal(damageModifierAppliesTo(sampleModifier, { kind, skillSource: source }), false, `${kind} must not get HP term`)
    }
    assert.equal(damageModifierAppliesTo({ ...sampleModifier, target: { kind: "default" }, appliesTo: null }, { kind: "direct", skillSource: source }), false)
    assert.equal(damageModifierAppliesTo({ ...sampleModifier, appliesTo: { skillTargets: [basicTarget()], damageKinds: ["anomaly"] } }, { kind: "direct", skillSource: source }), false)

    // Row-precise targeting.
    const rowOnly = run(makeInput({ activeBuffIds: [ROW_HP_BUFF_KEY], events: [eventFor("basic_combo", "hit_1"), eventFor("basic_combo", "hit_2")] }))
    approx(rowOnly.damage.events[0].multipliers.hpDamageMultiplier, 0.2, "row target hits hit_1")
    approx(rowOnly.damage.events[1].multipliers.hpDamageMultiplier, 0, "row target skips hit_2")
}

// 4. HP term is not scaled by skillMultiplierBonus or skillMultiplierScaleBonus.
{
    const withoutMult = run(makeInput({ activeBuffIds: [HP_SELF_KEY], events: [eventFor("basic_combo", "hit_1")] }))
    const withMult = run(makeInput({ activeBuffIds: [HP_SELF_KEY, SKILL_MULT_BUFF_KEY], events: [eventFor("basic_combo", "hit_1")] }))
    const a = withoutMult.damage.events[0]
    const b = withMult.damage.events[0]
    approx(b.multipliers.skill, a.multipliers.skill * 1 + 0.5, "skillMultiplierBonus raises skill multiplier by 0.5")
    approx(a.multipliers.additionalHpDamage, b.multipliers.additionalHpDamage, "additionalHpDamage unchanged by skillMultiplierBonus")
    const nonHpFactorA = a.finalDamage / (a.multipliers.damageBasisValue * a.multipliers.skill + a.multipliers.additionalHpDamage)
    const nonHpFactorB = b.finalDamage / (b.multipliers.damageBasisValue * b.multipliers.skill + b.multipliers.additionalHpDamage)
    approx(nonHpFactorA, nonHpFactorB, "non-base multipliers identical")
    const hpTermDamageDelta = (b.finalDamage - a.finalDamage) - (b.multipliers.damageBasisValue * (b.multipliers.skill - a.multipliers.skill)) * nonHpFactorA
    approx(hpTermDamageDelta, 0, "HP term contributes zero extra under skillMultiplierBonus", 1e-6)
}

// 5. skillScalingField 16-level growth and multiplyResolvedValue factor order.
{
    const lv1 = run(makeInput({ activeBuffIds: [HP_SELF_KEY], skillLevelsByCategory: { basic: 1, special: 12 } }))
    const lv14 = run(makeInput({ activeBuffIds: [HP_SELF_KEY], skillLevelsByCategory: { basic: 14, special: 12 } }))
    approx(lv1.damage.events[0].multipliers.hpDamageMultiplier, HP_GROWTH[0] / 100, "LV1 growth value")
    approx(lv14.damage.events[0].multipliers.hpDamageMultiplier, HP_GROWTH[13] / 100, "LV14 growth value")
    const c6 = run(makeInput({ activeBuffIds: [HP_SELF_KEY, C6_KEY], cinemaLevel: 6 }))
    approx(c6.damage.events[0].multipliers.hpDamageMultiplier, 1.4, "multiplyResolvedValue factor 2 applied before percent-to-decimal")
    const c6Lv14 = run(makeInput({ activeBuffIds: [HP_SELF_KEY, C6_KEY], cinemaLevel: 6, skillLevelsByCategory: { basic: 14, special: 12 } }))
    approx(c6Lv14.damage.events[0].multipliers.hpDamageMultiplier, 1.56, "multiplyResolvedValue composes with level growth")
}

// 6. Suppression conditions (requiresStun and cinema lock) zero the whole hit including HP term.
{
    const broadBasicManual = [{
        id: "suppress_hp_manual",
        effects: [hpFixedRule("suppress_hp_rule", 70, [{ kind: "skillType", skillType: "basic" }])],
    }]
    const stunResult = run(makeInput({
        activeBuffIds: [],
        events: [eventFor("stun_move", "hit_1")],
        damageExtra: { target: { ...defaultTarget, stunned: false } },
        combatExtra: { manualEffects: broadBasicManual },
    }))
    assert.ok(stunResult.damage.events[0].multipliers.additionalHpDamage > 0)
    assert.equal(stunResult.damage.events[0].finalDamage, 0, "unstunned requiresStun suppresses HP base too")
    const lockedResult = run(makeInput({
        activeBuffIds: [],
        events: [eventFor("locked_move", "hit_1")],
        cinemaLevel: 0,
        combatExtra: { manualEffects: broadBasicManual },
    }))
    assert.ok(lockedResult.damage.events[0].multipliers.additionalHpDamage > 0)
    assert.equal(lockedResult.damage.events[0].finalDamage, 0, "cinema-locked move suppresses HP base too")
}

// 7. Generated hit totals: components targeted independently, no parent double-add.
{
    const genEvent = eventFor("basic_combo", GENERATED_HIT_TOTAL_ROW_ID, { id: "gen_total", count: 2 })
    const broad = run(makeInput({ activeBuffIds: [HP_SELF_KEY], events: [genEvent] }))
    const broadEv = broad.damage.events[0]
    assert.equal(broadEv.components.length, 2, "generated total expands into 2 components")
    // The two rows have 120% and 180% ratios. A whole move receives 70% HP once.
    approx(broadEv.components[0].multipliers.hpDamageMultiplier, 0.28, "120 / 300 share")
    approx(broadEv.components[1].multipliers.hpDamageMultiplier, 0.42, "180 / 300 share")
    approx(broadEv.multipliers.additionalHpDamage, 0.7 * broad.inCombat.panel.hp, "one HP term per cast")
    approx(broadEv.finalDamage, broadEv.components.reduce((sum, c) => sum + c.finalDamage, 0), "generated aggregate sums components only")
    const expectedParentMultSum = broadEv.components.reduce((sum, c) => sum + c.multipliers.hpDamageMultiplier, 0)
    approx(broadEv.multipliers.hpDamageMultiplier, expectedParentMultSum, "aggregate multiplier sums component HP multipliers")

    const rowTarget = run(makeInput({ activeBuffIds: [ROW_HP_BUFF_KEY], events: [genEvent] }))
    const rowEv = rowTarget.damage.events[0]
    approx(rowEv.components[0].multipliers.hpDamageMultiplier, 0.2, "component hit_1 receives row-precise HP buff")
    approx(rowEv.components[1].multipliers.hpDamageMultiplier, 0, "component hit_2 does not receive row-precise HP buff")
    approx(rowEv.finalDamage, rowEv.components.reduce((sum, c) => sum + c.finalDamage, 0), "mixed generated aggregate sums components without parent add")
    const singleHitRowOnly = run(makeInput({ activeBuffIds: [ROW_HP_BUFF_KEY], events: [eventFor("basic_combo", "hit_1"), eventFor("basic_combo", "hit_2")] }))
    approx(rowEv.components[0].finalDamage, singleHitRowOnly.damage.events[0].finalDamage * 2, "component hit_1 matches standalone hit_1 with row buff at count 2")
    approx(rowEv.components[1].finalDamage, singleHitRowOnly.damage.events[1].finalDamage * 2, "component hit_2 matches standalone hit_2 without row buff at count 2")

    // Score kernels expand generated components too.
    const pc = createInCombatPanelCalculator(catalog, makeInput({ activeBuffIds: [HP_SELF_KEY], events: [genEvent] }))
    approx(pc.scoreOnlyFromDiscs([]).finalDamage, broad.damage.totalFinalDamage, "scoreOnlyFromDiscs generated total matches full")

    // Custom whitebox segmented row explains differing HP rows.
    const rowWb = rowEv.whiteBoxRows.find(r => r.label === "生命附加伤害")
    assert.ok(rowWb && (rowWb.displayValue === "分段" || Array.isArray(rowWb.formulaLines)), "mixed HP row rendered as segmented detail")
    const multRowIndex = rowEv.whiteBoxRows.findIndex(r => r.label === "技能倍率")
    const hpRowIndex = rowEv.whiteBoxRows.findIndex(r => r.label === "生命附加伤害")
    assert.equal(hpRowIndex, multRowIndex + 1, "segmented 生命附加伤害 row sits right after 技能倍率")
    assert.equal(rowWb.displayValue, "分段")
    assert.ok(Array.isArray(rowWb.formulaLines) && rowWb.formulaLines.length === 3, "header + 2 segment lines")
    assert.equal(rowWb.formulaLines[0], "本事件按各段分别匹配目标乘区")
    assert.match(rowWb.formulaLines[1], /生命附加倍率/)
    assert.match(rowWb.formulaLines[2], /0（无额外加成）/)

    // damageModifier rule representation with hpDamageMultiplier targeting only one child segment
    const dmgModInput = makeInput({
        activeBuffIds: [],
        events: [genEvent],
    })
    dmgModInput.combatBuffs.manualEffects = [{
        id: "dmg_mod_child_hp",
        effects: [{
            id: "dmg_mod_child_hp_rule",
            type: "damageModifier",
            kind: "hpDamageMultiplier",
            value: 20,
            valueUnit: "pct",
            target: { kind: "skill", skillTargets: [basicTarget("hit_1")] },
        }],
    }]
    const dmgModRun = run(dmgModInput)
    const dmgModEv = dmgModRun.damage.events[0]
    approx(dmgModEv.components[0].multipliers.hpDamageMultiplier, 0.2, "damageModifier child hit_1 receives HP multiplier")
    approx(dmgModEv.components[1].multipliers.hpDamageMultiplier, 0, "damageModifier child hit_2 unaffected")
    approx(dmgModEv.finalDamage, rowEv.finalDamage, "damageModifier matches fixed hpDamageMultiplier total damage")
    const dmgModHpIdx = dmgModEv.whiteBoxRows.findIndex(r => r.label === "生命附加伤害")
    const dmgModMultIdx = dmgModEv.whiteBoxRows.findIndex(r => r.label === "技能倍率")
    assert.equal(dmgModHpIdx, dmgModMultIdx + 1, "damageModifier child-only HP row placed right after 技能倍率")
    assert.equal(dmgModEv.whiteBoxRows[dmgModHpIdx].displayValue, "分段")
    assert.match(dmgModEv.whiteBoxRows[dmgModHpIdx].formulaLines[1], /生命附加倍率/)
    assert.match(dmgModEv.whiteBoxRows[dmgModHpIdx].formulaLines[2], /0（无额外加成）/)
    const dmgModPc = createInCombatPanelCalculator(catalog, dmgModInput)
    assert.ok(dmgModPc.optimizerStatMetadata({}).panelStatIds.includes("hp"), "damageModifier hpDamageMultiplier marks hp as needed panel stat")
}

// 8. Custom buff sanitize + manualEffects roundtrip.
{
    const added = [
        {
            id: "custom_hp_added",
            sourceCategory: "custom",
            sourceKind: "custom",
            name: "自定义生命附加",
            effects: [
                {
                    id: "custom_hp_rule",
                    optionId: "hpDamageMultiplier",
                    type: "fixed",
                    stat: "hpDamageMultiplier",
                    mode: "flat",
                    value: 70,
                    target: { kind: "skill", skillTargets: [basicTarget()] },
                },
            ],
        },
    ]
    const sanitized = sanitizeAddedCombatBuffs(added, {})
    assert.equal(sanitized.length, 1)
    assert.equal(sanitized[0].effects[0].value, 70)
    assert.equal(sanitized[0].effects[0].mode, "flat")
    assert.equal(sanitized[0].effects[0].target.kind, "skill")
    assert.ok(normalizeCustomBuffEffect(sanitized[0].effects[0]))
    const manual = buildCustomBuffManualEntries(sanitized)
    assert.equal(manual.manualEffects.length, 1)
    const result = run(makeInput({
        activeBuffIds: [],
        combatExtra: { manualEffects: manual.manualEffects },
    }))
    approx(result.damage.events[0].multipliers.hpDamageMultiplier, 0.7, "custom buff manualEffects produce 0.7 decimal")
}

// 9. Full coverage of score paths: normal, fastTotal/legacy, prepared, compiled, indexed, dense, both fixed kernels and scalars.
{
    const mixedEvents = [
        eventFor("basic_combo", "hit_1", { id: "mix_d1", count: 2 }),
        eventFor("basic_combo", "hit_2", { id: "mix_d2", damageBasis: "anomalyProficiency" }),
        eventFor("special_move", "sp_row", { id: "mix_d3", critMode: "crit" }),
        {
            id: "mix_anom",
            kind: "anomaly",
            settlementType: "attribute",
            anomalyEffect: "burn",
            count: 2,
        },
    ]
    const activeBuffIds = [HP_SELF_KEY, TYPE_HP_BUFF_KEY, HP_PANEL_BUFF_KEY, "driveDisc4pc:syn_hp_set.self"]
    const discSpecs = [
        [1, "syn_hp_set", "hpFlat", 2200, [["hpPct", 8], ["critRate", 3]]],
        [2, "syn_hp_set", "atkFlat", 316, [["atkPct", 6], ["hpFlat", 400]]],
        [3, "syn_hp_set", "hpPct", 30, [["atkPct", 8], ["critDmg", 12]]],
        [4, "syn_hp_set", "atkPct", 30, [["hpPct", 7], ["hpFlat", 300]]],
        [5, "syn_atk_set", "atkPct", 30, [["hpFlat", 500], ["critRate", 4]]],
        [6, "syn_atk_set", "hpPct", 30, [["atkFlat", 90], ["critDmg", 10]]],
    ]
    const discs = discSpecs.map(([partition, setId, mainStat, mainValue, subs], i) => ({
        id: `kern-disc-${partition}`,
        ownerId: "default",
        setId,
        partition,
        rarity: "S",
        level: 15,
        mainStat: { stat: mainStat, value: mainValue },
        subStats: subs.map(([stat, value]) => ({ stat, value })),
        source: { type: "scanner", sequence: i + 1 },
    }))
    const statIds = ["hpFlat", "hpPct", "atkFlat", "atkPct", "critRate", "critDmg"]
    const setIds = driveDiscSets.map(s => s.id)
    const setIndexById = new Map(setIds.map((id, i) => [id, i]))
    const probeTotals = new Map(statIds.map(id => [id, 0]))
    const setCounts = new Map()
    for (const disc of discs) {
        probeTotals.set(disc.mainStat.stat, (probeTotals.get(disc.mainStat.stat) ?? 0) + disc.mainStat.value)
        for (const sub of disc.subStats) probeTotals.set(sub.stat, (probeTotals.get(sub.stat) ?? 0) + sub.value)
        setCounts.set(disc.setId, (setCounts.get(disc.setId) ?? 0) + 1)
    }
    const statValues = Float64Array.from(statIds.map(id => probeTotals.get(id) ?? 0))
    const setCountValues = Int16Array.from(setIds.map(id => setCounts.get(id) ?? 0))

    const input = makeInput({ activeBuffIds, events: mixedEvents })
    input.driveDiscs = discs
    const full = run(input)
    const expectedTotal = full.damage.totalFinalDamage
    const pc = createInCombatPanelCalculator(catalog, input)

    approx(pc.scoreOnlyFromDiscs(discs).finalDamage, expectedTotal, "scoreOnlyFromDiscs")
    approx(pc.scoreOnlyFromSummary(probeTotals, setCounts).finalDamage, expectedTotal, "scoreOnlyFromSummary compiled")
    approx(pc.scoreOnlyFromSummaryLegacy(probeTotals, setCounts).finalDamage, expectedTotal, "scoreOnlyFromSummaryLegacy (fastTotal non-compiled)")
    approx(pc.scoreFromPreparedPanel(full.outOfCombat, setCounts, { useCompiledDamage: false }).finalDamage, expectedTotal, "scoreFromPreparedPanel useCompiledDamage=false")
    approx(pc.scoreFromPreparedPanel(full.outOfCombat, setCounts, { useCompiledDamage: true }).finalDamage, expectedTotal, "scoreFromPreparedPanel compiled")

    const mapProbe = pc.scoreOnlyFromSummary(probeTotals, setCounts)
    const indexedProbe = pc.scoreOnlyFromIndexedSummary(statValues, statIds, setCountValues, setIds, setIndexById)
    approx(indexedProbe.finalDamage, mapProbe.finalDamage, "indexed vs map summary")

    const denseTarget = pc.compileDensePanelScoreTarget({ statIds, setIds, setIndexById })
    assert.ok(denseTarget)
    const denseSummary = denseTarget.scoreDense(statValues, setCountValues)
    approx(denseSummary.finalDamage, mapProbe.finalDamage, "dense vs map summary with HP term")

    // Pure direct events to engage compileFixedDirectScoreKernel.
    const pureDirectInput = makeInput({ activeBuffIds, events: mixedEvents.slice(0, 3) })
    pureDirectInput.driveDiscs = discs
    const purePc = createInCombatPanelCalculator(catalog, pureDirectInput)
    const pureDense = purePc.compileDensePanelScoreTarget({ statIds, setIds, setIndexById })
    const pureMap = purePc.scoreOnlyFromSummary(probeTotals, setCounts)
    const pureDenseScore = pureDense.scoreDense(statValues, setCountValues)
    approx(pureMap.finalDamage, pureDenseScore.finalDamage, "pure direct map vs dense")
    approx(purePc.scoreOnlyFromSummaryLegacy(probeTotals, setCounts).finalDamage, pureDenseScore.finalDamage, "pure direct legacy vs dense")

    const fixedPure = pureDense.compileForSetCounts(setCountValues)
    assert.equal(fixedPure.scoreKernel, "compiled-objective-fixed-sets", "pure direct fixed objective kernel compiled")
    approx(fixedPure.scoreScalar(statValues).finalDamage, pureDenseScore.finalDamage, "fixed direct scoreScalar")
    approx(fixedPure.scoreScalar(statValues, true).finalDamage, pureDense.scoreDense(statValues, setCountValues, false, null, null, null, null, true).finalDamage, "fixed direct scoreScalar upperBoundRounding")
    approx(fixedPure.scoreObjectiveScalar(statValues).finalDamage, pureDenseScore.finalDamage, "fixed direct scoreObjectiveScalar")
    approx(fixedPure.scoreCombinedScalar(statValues, null, null, null).finalDamage, pureDenseScore.finalDamage, "fixed direct scoreCombinedScalar")
    approx(fixedPure.scoreUpperBoundScalar(statValues, null, null, null).finalDamage, fixedPure.scoreScalar(statValues, true).finalDamage, "fixed direct scoreUpperBoundScalar")

    // Non-direct mixed target engages compileFixedNonDirectObjectiveKernel (and anomalyProficiency direct basis).
    const fixedMixed = denseTarget.compileForSetCounts(setCountValues)
    assert.equal(fixedMixed.scoreKernel, "compiled-objective-fixed-sets", "mixed fixed objective kernel compiled")
    approx(fixedMixed.scoreObjectiveScalar(statValues).finalDamage, denseSummary.finalDamage, "nonDirect fixed scoreObjectiveScalar matches dense (incl direct AP-basis HP term)")
    approx(fixedMixed.scoreCombinedScalar(statValues, null, null, null).finalDamage, denseSummary.finalDamage, "nonDirect fixed scoreCombinedScalar")
    approx(fixedMixed.scoreUpperBoundScalar(statValues, null, null, null).finalDamage, fixedMixed.scoreScalar(statValues, true).finalDamage, "nonDirect fixed scoreUpperBoundScalar consistent with upper-bound scoreScalar")

    // Conditional out-of-combat HP stats exercise conditionalStatBonus("hpFlat") in objective scalars.
    const condInput = makeInput({
        activeBuffIds: [HP_SELF_KEY],
        events: [eventFor("basic_combo", "hit_1")],
        combatExtra: {
            manualEffects: [{
                id: "cond_hp_flat",
                effects: [{
                    id: "cond_hp_flat_rule",
                    type: "fixed",
                    stat: "hpFlat",
                    mode: "flat",
                    value: 2000,
                    requirement: { outOfCombatStat: { stat: "atkFlat", min: 0 } },
                    target: { kind: "default" },
                }],
            }],
        },
    })
    const condPc = createInCombatPanelCalculator(catalog, condInput)
    const condDense = condPc.compileDensePanelScoreTarget({ statIds, setIds, setIndexById })
    const zeroSets = new Int16Array(setIds.length)
    const condFixed = condDense.compileForSetCounts(zeroSets)
    const condDenseScore = condDense.scoreDense(statValues, zeroSets)
    approx(condFixed.scoreObjectiveScalar(statValues).finalDamage, condDenseScore.finalDamage, "conditional hpFlat in objective scalar")
}

// 10. Optimizer metadata: HP relevance only when a matching HP rule is active, safe bounds, negative guard.
{
    const pcWith = createInCombatPanelCalculator(catalog, makeInput({ activeBuffIds: [HP_SELF_KEY] }))
    const metaWith = pcWith.optimizerStatMetadata({})
    assert.equal(metaWith.safeForSuperBound, true, "positive fixed HP multiplier safeForSuperBound")
    assert.equal(metaWith.strictMonotonic, true, "positive fixed HP multiplier strictMonotonic")
    assert.ok(metaWith.panelStatIds.includes("hp"))
    assert.ok(metaWith.relevantStatIds.includes("hpFlat") && metaWith.relevantStatIds.includes("hpPct"), "hpFlat/hpPct marked relevant")

    const pcWithout = createInCombatPanelCalculator(catalog, makeInput({ activeBuffIds: [] }))
    const metaWithout = pcWithout.optimizerStatMetadata({})
    assert.equal(metaWithout.panelStatIds.includes("hp"), false, "pure ATK direct target does not pull HP into panel deps")
    assert.equal(metaWithout.relevantStatIds.includes("hpFlat"), false)
    assert.equal(metaWithout.relevantStatIds.includes("hpPct"), false)

    const pcUnrelated = createInCombatPanelCalculator(catalog, makeInput({
        activeBuffIds: [UNMATCHED_CATALOG_BUFF_ID],
        events: [eventFor("basic_combo", "hit_1")],
    }))
    assert.equal(pcUnrelated.optimizerStatMetadata({}).relevantStatIds.includes("hpFlat"), false, "HP rule for other skill does not mark HP relevant")

    const pcNegative = createInCombatPanelCalculator(catalog, makeInput({ activeBuffIds: [NEG_CATALOG_BUFF_ID] }))
    assert.equal(pcNegative.optimizerStatMetadata({}).safeForSuperBound, false, "negative HP multiplier disables super bound safety")
}

// 11. End-to-end optimizer: HP-scaling buff makes HP builds win; pruned search equals brute-force oracle without kernel fallback.
function buildOptimizerStore(fourSetId, twoSetId) {
    const slots = {
        1: [["hpFlat", 2200], ["atkFlat", 400], ["hpFlat", 3200]],
        2: [["atkFlat", 316], ["hpFlat", 900], ["atkFlat", 500]],
        3: [["defFlat", 184], ["hpPct", 30], ["atkPct", 30]],
        4: [["atkPct", 30], ["hpPct", 30], ["hpPct", 24]],
        5: [["atkPct", 30], ["hpPct", 30], ["atkPct", 22]],
        6: [["critRate", 24], ["atkPct", 30], ["hpPct", 30]],
    }
    const discs = []
    let seq = 1
    for (const [slotKey, entries] of Object.entries(slots)) {
        const slot = Number(slotKey)
        entries.forEach(([stat, value], index) => {
            const setId = index % 2 === 0 ? fourSetId : (slot <= 2 ? fourSetId : twoSetId)
            discs.push({
                id: `opt-${slot}-${index}`,
                ownerId: "default",
                setId,
                partition: slot,
                rarity: "S",
                level: 15,
                mainStat: { stat, value },
                subStats: [
                    { stat: "hpPct", value: 5 + index },
                    { stat: "hpFlat", value: 200 + index * 60 },
                    { stat: "atkPct", value: 4 + index },
                    { stat: "critDmg", value: 6 + index },
                ],
                source: { type: "scanner", sequence: seq++ },
            })
        })
    }
    return {
        version: 1,
        currentOwnerId: "default",
        owners: [{ id: "default", label: "default" }],
        driveDiscs: discs,
        imports: [],
        driveDiscLoadouts: [],
    }
}

function bruteForceTop(store, input, count = 5) {
    const rows = []
    let combinations = 0
    const bySlot = Array.from({ length: 6 }, (_, i) => store.driveDiscs.filter(d => d.partition === i + 1))
    const visit = picked => {
        if (picked.length < 6) {
            for (const disc of bySlot[picked.length]) visit([...picked, disc])
            return
        }
        const fourCount = picked.filter(d => d.setId === "syn_hp_set").length
        if (fourCount !== 4) return
        const rest = picked.filter(d => d.setId !== "syn_hp_set")
        if (rest.length !== 2 || rest[0].setId !== rest[1].setId || rest[0].setId !== "syn_atk_set") return
        combinations++
        const data = calculateInCombatPanel(catalog, {
            ...input,
            driveDiscs: picked,
            combatBuffs: {
                ...input.combatBuffs,
                activeBuffIds: [...input.combatBuffs.activeBuffIds, "driveDisc4pc:syn_hp_set.self"],
            },
        })
        const outPanel = data.outOfCombat.panel
        for (const [stat, limit] of Object.entries(input.settings.minimums ?? {})) {
            if (!(Number(outPanel[stat]) + 1e-11 >= limit)) return
        }
        rows.push({ ids: picked.map(d => d.id), score: data.damage.totalFinalDamage })
    }
    visit([])
    rows.sort((a, b) => b.score - a.score || a.ids.join("|").localeCompare(b.ids.join("|")))
    return { top: rows.slice(0, count), combinations }
}

{
    const store = buildOptimizerStore("syn_hp_set", "syn_atk_set")
    const input = {
        agentId: AGENT_ID,
        coreSkillLevel: "F",
        cinemaLevel: 0,
        potentialLevel: 0,
        wEngineId: ENGINE_ID,
        wEngineModificationLevel: 1,
        damage: makeInput({ activeBuffIds: [HP_SELF_KEY, HP_PANEL_BUFF_KEY] }).damage,
        combatBuffs: { activeBuffIds: [HP_SELF_KEY, HP_PANEL_BUFF_KEY] },
        settings: {
            fourPieceSetIds: ["syn_hp_set"],
            twoPieceSetIds: ["syn_atk_set"],
            fourPieceBuffDefaultsResolved: true,
            mainStatLimits: { 4: [], 5: [], 6: [] },
            minimums: {},
            objectiveMode: "damage",
            optimizationPriorities: [],
            disableParallel: true,
            algorithm: "exact-super-bound",
            enableUpperBoundPruning: true,
            enableSpecializedScoreKernel: true,
            enableObjectiveScalarKernel: true,
        },
    }
    const baseOutHp = calculateInCombatPanel(catalog, { ...input, driveDiscs: [] }).outOfCombat.panel.hp
    const hpMinimum = Math.round(baseOutHp + 800)
    const runs = [
        { enableObjectiveScalarKernel: true },
        { enableObjectiveScalarKernel: false },
        { enableObjectiveScalarKernel: true, minimums: { hp: hpMinimum } },
        { enableObjectiveScalarKernel: false, minimums: { hp: hpMinimum } },
        { enableObjectiveScalarKernel: true, useIndexedScoreOnly: true },
    ]
    for (const override of runs) {
        const label = JSON.stringify(override)
        const runInput = { ...input, settings: { ...input.settings, ...override } }
        const oracle = bruteForceTop(store, runInput, 5)
        assert.ok(oracle.top.length === 5, `enough candidates pass minimums for ${label}`)
        const result = optimizeDriveDiscs(catalog, store, runInput)
        assert.equal(result.metrics.strictExact, true, `exact algorithm flag (${label})`)
        assert.equal(result.metrics.scoreKernel, "compiled-dense", `must stay compiled-dense (no map fallback) for ${label}: ${result.metrics.scoreKernelFallbackReason}`)
        assert.ok(
            result.metrics.prunedBySuperBound > 0 || Number(result.metrics.prunedByMinimum ?? 0) > 0 || Number(result.metrics.minimumPrunedCombinations ?? 0) > 0,
            `pruning active for ${label} (prunedBySuperBound=${result.metrics.prunedBySuperBound})`,
        )
        assert.equal(result.metrics.specializedScoreFallbacks, 0, `no specialized score kernel fallback: ${result.metrics.specializedScoreFallbackReason}`)
        if (override.enableObjectiveScalarKernel && !override.minimums) {
            assert.equal(result.metrics.objectiveScalarFallbacks, 0, `no objective scalar fallback: ${result.metrics.objectiveScalarFallbackReason}`)
        }
        assert.equal(result.metrics.processedCombinationCount, oracle.combinations, "all legal combinations accounted")
        oracle.top.forEach((expected, index) => {
            assert.deepEqual(result.results[index].driveDiscs.map(d => d.id), expected.ids, `top ${index + 1} ids (${label})`)
            approx(result.results[index].score, expected.score, `top ${index + 1} score (${label})`, 1e-8)
        })
    }
    const oracle = bruteForceTop(store, input, 5)
    // HP correlation: top builds should exploit HP substats; replacing HP main with ATK main lowers score.
    const topIds = oracle.top[0].ids
    const topDiscs = topIds.map(id => store.driveDiscs.find(d => d.id === id))
    const hpHeavy = calculateInCombatPanel(catalog, {
        ...input,
        driveDiscs: topDiscs,
        combatBuffs: { ...input.combatBuffs, activeBuffIds: [HP_SELF_KEY, "driveDisc4pc:syn_hp_set.self"] },
    })
    const slot4Hp = topDiscs.find(d => d.partition === 4)
    const atkSwap = {
        ...slot4Hp,
        mainStat: { stat: "atkPct", value: 30 },
    }
    const swapped = calculateInCombatPanel(catalog, {
        ...input,
        driveDiscs: topDiscs.map(d => (d.id === slot4Hp.id ? atkSwap : d)),
        combatBuffs: { ...input.combatBuffs, activeBuffIds: [HP_SELF_KEY, "driveDisc4pc:syn_hp_set.self"] },
    })
    assert.ok(hpHeavy.damage.totalFinalDamage > swapped.damage.totalFinalDamage, "HP main stat beats equal ATK% main stat under HP scaling")
}

console.log("hpDamageMultiplier tests passed")
