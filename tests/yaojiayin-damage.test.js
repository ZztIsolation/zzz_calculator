import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import {
    calculateInCombatPanel,
    createInCombatPanelCalculator,
    loadCalculatorContext,
} from "../backend/calculator.js"
import { optimizeDriveDiscs, optimizeDriveDiscsAsync } from "../backend/driveDiscOptimizer.js"
import { cleanMaintenanceItem } from "../backend/server.js"
import { resolveDefaultCalculationConfig } from "../core/defaultCalculationConfig.js"
import { createDriveDiscOptimizerRuntime } from "../core/driveDiscOptimizer-core.js"
import { validateMaintenanceItem } from "../core/maintenanceValidation.js"

const root = fileURLToPath(new URL("../", import.meta.url))
const catalog = await loadCalculatorContext(root)
const agent = catalog.agentsMap.get("yaojiayin")
const skills = catalog.agentSkillsMap.get("yaojiayin")
const signature = catalog.wEnginesMap.get("zzz_wiki_1107")
const fixture = JSON.parse(readFileSync(new URL("./fixtures/yaojiayin-source-values.json", import.meta.url), "utf8"))

const approx = (actual, expected, label = "value") => {
    assert.ok(
        Number.isFinite(actual) && Math.abs(actual - expected) <= 1e-8 * Math.max(1, Math.abs(expected)),
        `${label}: ${actual} != ${expected}`,
    )
}

const baseSkillLevels = { basic: 12, dodge: 12, assist: 12, special: 12, chain: 12 }
// Elegant Vanity (zzz_wiki_1107) only declares teamBuff (no selfBuff); enable wEngine:zzz_wiki_1107.team
// so Astra Yao's own damage reflects its 2-stack team dmgBonus (+20% at R1).
const defaultActiveBuffIds = [
    "agent:yaojiayin.corePassive",
    "agent:yaojiayin.skill.aria_buff",
    "wEngine:zzz_wiki_1107.team",
]

function buildInput(overrides = {}) {
    const cinemaLevel = overrides.cinemaLevel ?? 0
    const base = {
        agentId: "yaojiayin",
        coreSkillLevel: "F",
        cinemaLevel,
        potentialLevel: 0,
        wEngineId: "zzz_wiki_1107",
        wEngineModificationLevel: 1,
        driveDiscs: [],
        combatBuffs: {
            activeBuffIds: [...defaultActiveBuffIds],
            runtimeInputs: {},
        },
        damage: {
            agentLevel: 60,
            skillLevelsByCategory: { ...baseSkillLevels },
            events: resolveDefaultCalculationConfig(agent.defaultCalculationConfig, cinemaLevel, overrides.potentialLevel ?? 0).events,
        },
    }
    return {
        ...base,
        ...overrides,
        combatBuffs: {
            ...base.combatBuffs,
            ...(overrides.combatBuffs ?? {}),
        },
        damage: {
            ...base.damage,
            ...(overrides.damage ?? {}),
        },
    }
}

function calc(overrides = {}) {
    return calculateInCombatPanel(catalog, buildInput(overrides))
}

function skillEvent(categoryId, moveId, rowId = "damage", extra = {}) {
    return {
        id: `${moveId}_${rowId}_${extra.stunned === false ? "out" : "stun"}`,
        kind: "direct",
        count: 1,
        stunned: true,
        critMode: "expected",
        skillRef: { agentSkillId: "yaojiayin", categoryId, moveId, rowId },
        ...extra,
    }
}

// 1. Catalog presence, visibility, recommendations, signature link, preserved teammate IDs & maintenance validation roundtrip
assert.ok(agent, "yaojiayin must exist in agents catalog")
assert.ok(skills, "yaojiayin must exist in agent skills catalog")
assert.ok(signature, "Elegant Vanity (zzz_wiki_1107) must exist in w-engines catalog")
assert.ok(agent.hidden !== true, "yaojiayin must be visible in workbench and optimizer")
assert.equal(agent.specialty, "support", "yaojiayin specialty must be support")
assert.equal(agent.attribute, "ether", "yaojiayin attribute must be ether")
assert.equal(agent.images.portrait, "/assets/agents/yaojiayin-080b5fac.webp", "yaojiayin portrait path")
assert.equal(agent.images.icon, undefined, "main agent entries must use images.portrait, not images.icon")
assert.equal(agent.defaultTeammates, undefined, "yaojiayin must not preset default teammates")
assert.equal(agent.skillGroups, undefined, "yaojiayin default single-Tremolo objective omits skillGroups")
assert.equal(agent.preferredDriveDiscs.defaultTwoPieceSetIds, undefined, "yaojiayin should not preset extra 2pc drive disc restrictions")
assert.deepEqual(
    agent.preferredDriveDiscs.defaultSetIds,
    ["zzz_wiki_1001"],
    "yaojiayin recommended 4pc set defaults to Astral Voice (静听嘉音)",
)
assert.equal(signature.relatedAgentId, "yaojiayin", "Elegant Vanity (zzz_wiki_1107) must link relatedAgentId to yaojiayin")

const yaojiayinTeammateBuffIds = [
    "yaojiayin.core_andante_atk",
    "yaojiayin.special_aria_buff",
    "yaojiayin.cinema_1.enemy_res_reduction",
    "yaojiayin.cinema_2.core_andante_atk_bonus",
]
const yaojiayinTeammateGroup = catalog.teammateCombatBuffGroups.find(group => group.id === "yaojiayin")
assert.ok(yaojiayinTeammateGroup, "yaojiayin teammate group must remain in combat_buffs.json")
assert.deepEqual(
    yaojiayinTeammateGroup.buffs.map(buff => buff.id),
    yaojiayinTeammateBuffIds,
    "Existing yaojiayin teammate buff IDs must remain intact",
)
assert.equal(yaojiayinTeammateGroup.images.icon, agent.images.portrait, "yaojiayin teammate icon must equal main agent portrait")
for (const buff of yaojiayinTeammateGroup.buffs) {
    for (const effect of buff.effects) {
        assert.deepEqual(
            effect.requirement?.excludedAgentIds,
            ["yaojiayin"],
            `${buff.id}/${effect.id} must exclude yaojiayin as main agent`,
        )
    }
}

for (const cinemaBuff of agent.combatBuffs.cinemaBuffs) {
    assert.notEqual(cinemaBuff.defaultChecked, true, `cinema ${cinemaBuff.cinemaLevel} must not set defaultChecked: true`)
}
assert.equal(agent.cinemaDescriptions.length, 6, "yaojiayin must declare 6 cinema descriptions")

for (const [kind, item] of [["agents", agent], ["agentSkills", skills], ["w-engines", signature]]) {
    assert.deepEqual(validateMaintenanceItem(kind, item, catalog), { ok: true, errors: [] }, `${kind} validation`)
    const cleaned = cleanMaintenanceItem(kind, structuredClone(item), catalog)
    assert.deepEqual(validateMaintenanceItem(kind, cleaned, catalog), { ok: true, errors: [] }, `${kind} cleaned validation`)
}
assert.deepEqual(
    cleanMaintenanceItem("agents", structuredClone(agent), catalog).defaultCalculationConfig,
    agent.defaultCalculationConfig,
    "maintenance save roundtrip must preserve yaojiayin defaultCalculationConfig",
)

// 2. Verify all 13 moves / 41 rows / 16 levels match pinned source fixture verbatim + calibrated typos & split
assert.equal(fixture.corePassiveScaling.length, 7, "fixture corePassiveScaling must cover levels 1..7")
assert.equal(fixture.hoYoWikiKnownTypos.length, 14, "fixture must record all 14 HoYoWiki diffs/typos")
assert.equal(fixture.hoYoWikiDisplayTruncations.length, 0, "fixture has 0 display truncations")

let checkedMoves = 0
let checkedRows = 0
for (const [moveId, moveFixture] of Object.entries(fixture.skills)) {
    const category = skills.categories.find(item => item.id === moveFixture.categoryId)
    assert.ok(category, `missing category ${moveFixture.categoryId}`)
    const move = category.moves.find(item => item.id === moveId)
    assert.ok(move, `missing move ${moveFixture.categoryId}.${moveId}`)
    assert.equal(move.skillType, moveFixture.skillType, `${moveId} skillType`)
    assert.deepEqual(move.skillTags ?? [], moveFixture.skillTags, `${moveId} skillTags`)
    assert.equal(move.damageElement, moveFixture.damageElement, `${moveId} damageElement`)
    checkedMoves += 1
    for (const [rowId, rowFixture] of Object.entries(moveFixture.rows)) {
        const row = move.rows.find(item => item.id === rowId)
        assert.ok(row, `missing row ${moveId}.${rowId}`)
        assert.equal(row.kind, rowFixture.kind, `${moveId}.${rowId} kind`)
        assert.deepEqual(row.values, rowFixture.values, `${moveId}.${rowId} values`)
        checkedRows += 1
    }
}
assert.equal(checkedMoves, 13, "yaojiayin skill catalog must contain 13 moves")
assert.equal(checkedRows, 41, "yaojiayin skill catalog must contain 41 rows")

const moveOf = (categoryId, moveId) => skills.categories
    .find(c => c.id === categoryId).moves
    .find(m => m.id === moveId)
const moveRow = (categoryId, moveId, rowId) => moveOf(categoryId, moveId).rows.find(r => r.id === rowId)

assert.equal(moveRow("special", "special_chord_tremolo", "damage").values[1], 50.2, "Chord Tremolo L2 must use Nanoka 50.2% over wiki 50.1%")
assert.equal(moveRow("special", "special_chord_tone_cluster", "damage").values[10], 138, "Chord Tone Cluster L11 must use Nanoka 138% over wiki 138.9%")
assert.equal(moveRow("chain", "ultimate_fantasy_sonata", "damage").values[7], 3207.2, "Ultimate L8 must use Nanoka 3207.2% over wiki 3207.1%")
assert.equal(moveRow("basic", "basic_chorus", "daze").values[1], 202.4, "Chorus daze L2 must use Nanoka 202.4% (missing in wiki)")
assert.ok(moveOf("special", "special_chord_tremolo").skillTags.includes("exSpecial"), "special_chord_tremolo must carry exSpecial tag")
assert.deepEqual(moveOf("special", "special_chord_tone_cluster").skillTags, [], "special_chord_tone_cluster must not carry exSpecial tag")
assert.ok(!moveOf("chain", "ultimate_fantasy_sonata").description.zhCN.includes("{CAL:"), "Ultimate description must not contain raw {CAL:...} placeholder")

// 3. Core skill none..F 7-step scaling (flat base ER prop 30501 + base ATK + andanteAtkRatioPct), out-of-combat ATK floor rounding & cap boundaries
const coreExpected = [
    ["none", 640, 1.20, 0.22],
    ["A", 640, 1.32, 0.24],
    ["B", 665, 1.32, 0.26],
    ["C", 665, 1.44, 0.28],
    ["D", 690, 1.44, 0.30],
    ["E", 690, 1.56, 0.32],
    ["F", 715, 1.56, 0.35],
]
for (const [coreLevel, agentAtkBase, expectedBaseEr, ratio] of coreExpected) {
    // Use non-ER% weapon zzz_wiki_2088 (atkBase 713, critRate 24%) to isolate flat base ER nodes A/C/E
    const res = calc({
        coreSkillLevel: coreLevel,
        wEngineId: "zzz_wiki_2088",
        combatBuffs: { activeBuffIds: ["agent:yaojiayin.corePassive"] },
        damage: { events: [skillEvent("chain", "ultimate_fantasy_sonata")] },
    })
    const expectedOutAtk = agentAtkBase + 713
    approx(res.outOfCombat.panel.atk, expectedOutAtk, `Core ${coreLevel} out-of-combat ATK (non-ER% wEngine)`)
    approx(res.outOfCombat.panel.energyRegen, expectedBaseEr, `Core ${coreLevel} out-of-combat base ER (flat base nodes)`)
    approx(
        res.inCombat.panel.atk,
        expectedOutAtk + expectedOutAtk * ratio,
        `Core ${coreLevel} Andante ATK bonus (${ratio * 100}%)`,
    )
}

// Verify slot-6 ER 60% disc multiplies Core F base ER (1.56 * 1.60 = 2.496)
{
    const erDiscRes = calc({
        wEngineId: "zzz_wiki_2088",
        driveDiscs: [{ setId: "none", partition: 6, mainStat: { stat: "energyRegen", value: 60 } }],
        combatBuffs: { activeBuffIds: [] },
        damage: { events: [] },
    })
    approx(erDiscRes.outOfCombat.panel.energyRegen, 1.56 * 1.6, "Core F base ER 1.56 multiplied by slot-6 ER +60% = 2.496")
}

// Out-of-combat ATK floor rounding with signature (atkBase 713, atkPct +30%) and drive discs
{
    const emptySig = calc({ combatBuffs: { activeBuffIds: [] }, damage: { events: [] } })
    // (715 + 713) * 1.30 = 1856.4 -> floor = 1856
    approx(emptySig.outOfCombat.panel.atk, 1856, "Core F + R1 sig empty discs out-of-combat ATK = floor(1856.4) = 1856")

    const threeAtkPct = calc({
        driveDiscs: [
            { setId: "zzz_wiki_1001", partition: 1, mainStat: { stat: "hpFlat", value: 2200 } },
            { setId: "zzz_wiki_1001", partition: 2, mainStat: { stat: "atkFlat", value: 316 } },
            { setId: "none", partition: 4, mainStat: { stat: "atkPct", value: 30 } },
            { setId: "none", partition: 5, mainStat: { stat: "atkPct", value: 30 } },
            { setId: "none", partition: 6, mainStat: { stat: "atkPct", value: 30 } },
        ],
        combatBuffs: { activeBuffIds: [] },
        damage: { events: [] },
    })
    // 1428 * (1 + 0.30 + 0.10 + 0.90) + 316 = 3600.4 -> floor = 3600
    approx(threeAtkPct.outOfCombat.panel.atk, 3600, "Core F + sig + 2pc +10% + 3x atkPct + slot2 316 = floor(3600.4) = 3600")

    const twoAtkPctEr = calc({
        driveDiscs: [
            { setId: "zzz_wiki_1001", partition: 1, mainStat: { stat: "hpFlat", value: 2200 } },
            { setId: "zzz_wiki_1001", partition: 2, mainStat: { stat: "atkFlat", value: 316 } },
            { setId: "none", partition: 4, mainStat: { stat: "atkPct", value: 30 } },
            { setId: "none", partition: 5, mainStat: { stat: "atkPct", value: 30 } },
            { setId: "none", partition: 6, mainStat: { stat: "energyRegen", value: 60 } },
        ],
        combatBuffs: { activeBuffIds: [] },
        damage: { events: [] },
    })
    // 1428 * (1 + 0.30 + 0.10 + 0.60) + 316 = 3172 (exceeds C2 cap 2963, below C0 cap 3429)
    approx(twoAtkPctEr.outOfCombat.panel.atk, 3172, "Core F + sig + 2pc +10% + 2x atkPct + slot2 316 + ER6 = 3172")
}

// Cap boundaries for C0 (3428 / 3429 -> +1199.8 / +1200) and C2 (2962 / 2963 -> +1599.48 / +1600)
for (const [atkFlat, expectedOutAtk, expectedC0Bonus, expectedC2Bonus] of [
    [0, 1856, 649.6, 1002.24],
    [1106, 2962, 1036.7, 1599.48],
    [1107, 2963, 1037.05, 1600],
    [1572, 3428, 1199.8, 1600],
    [1573, 3429, 1200, 1600],
]) {
    const discs = atkFlat > 0 ? [{ setId: "none", partition: 2, mainStat: { stat: "atkFlat", value: atkFlat } }] : []
    const c0Res = calc({
        driveDiscs: discs,
        combatBuffs: { activeBuffIds: ["agent:yaojiayin.corePassive"] },
        damage: { events: [] },
    })
    const c2Res = calc({
        cinemaLevel: 2,
        driveDiscs: discs,
        combatBuffs: { activeBuffIds: ["agent:yaojiayin.corePassive", "agent:yaojiayin.cinema.2"] },
        damage: { events: [] },
    })
    approx(c0Res.outOfCombat.panel.atk, expectedOutAtk, `Cap boundary atkFlat=${atkFlat} out-of-combat ATK`)
    approx(c0Res.inCombat.panel.atk - expectedOutAtk, expectedC0Bonus, `C0 Core F bonus at outAtk=${expectedOutAtk}`)
    approx(c2Res.inCombat.panel.atk - expectedOutAtk, expectedC2Bonus, `C2 total bonus at outAtk=${expectedOutAtk}`)
}

// Non-feedback of in-combat atkPct (Hormone Punk 4pc +25% atkPct must NOT boost Core F out-of-combat conversion)
{
    const hp4Discs = [
        { setId: "hormone_punk", partition: 1, mainStat: { stat: "hpFlat", value: 0 } },
        { setId: "hormone_punk", partition: 2, mainStat: { stat: "atkFlat", value: 0 } },
        { setId: "hormone_punk", partition: 3, mainStat: { stat: "defFlat", value: 0 } },
        { setId: "hormone_punk", partition: 4, mainStat: { stat: "defPct", value: 0 } },
    ]
    const offRes = calc({
        driveDiscs: hp4Discs,
        combatBuffs: { activeBuffIds: ["agent:yaojiayin.corePassive"] },
        damage: { events: [] },
    })
    const onRes = calc({
        driveDiscs: hp4Discs,
        combatBuffs: { activeBuffIds: ["agent:yaojiayin.corePassive", "driveDisc4pc:hormone_punk.self"] },
        damage: { events: [] },
    })
    // 1428 * (1 + 0.30 + 0.10) = 1999.2 -> floor 1999; Core F = 1999 * 0.35 = 699.65
    approx(offRes.outOfCombat.panel.atk, 1999, "Hormone Punk 2pc out-of-combat ATK = 1999")
    approx(offRes.inCombat.panel.atk, 1999 + 699.65, "Hormone Punk 4pc off in-combat ATK")
    approx(onRes.inCombat.panel.atk, 1999 * 1.25 + 699.65, "Hormone Punk 4pc +25% atkPct must NOT feed back into Core F")
}

// 4. Independent hand-calculated matrix: default C0 non-stunned Tremolo, explicit stunned Ult, aria_buff toggle, R1 vs R5 sig, C1 RES reduction, C2 cap, C6 target isolation & exSpecial tag
{
    const target = {
        defense: 952.8,
        levelCoefficient: 794,
        stunMultiplierPercent: 150,
        resistanceByElement: { physical: 20, ice: 20, fire: 0, electric: 0, ether: 20, wind: 0 },
    }
    const defMult = 794 / (794 + 952.8)
    const outAtk = 1856
    const c0InAtk = outAtk + outAtk * 0.35 // 2505.6
    const c6InAtk = outAtk + outAtk * 0.54 // 2858.24
    const baseCritMult = 1 + 0.05 * 0.75 // 1.0375
    const c6CritMult = 1 + 0.85 * 0.75 // 1.6375
    const resMult0 = 0.80
    const resMultC1 = 0.98 // 1 - (0.20 - 0.18)

    // 4a. Default C0 single non-stunned Chord Tremolo + explicit test-only stunned Ultimate
    const c0 = calc({
        target,
        damage: { target },
        includeWhiteBox: true,
    })
    assert.equal(c0.damage.events.length, 1, "default objective has exactly 1 event (single Tremolo only)")
    assert.equal(c0.damage.events[0].id, "yaojiayin_default_chord_tremolo")
    assert.equal(c0.damage.events[0].count, 1)
    approx(c0.damage.events[0].multipliers.stun, 1, "default Tremolo stun multiplier is 1 (non-stunned)")
    approx(c0.inCombat.panel.atk, c0InAtk, "C0 in-combat ATK")
    approx(c0.inCombat.panel.dmgBonus, 0.40, "C0 dmgBonus (+20% aria_buff + +20% R1 sig)")
    approx(c0.inCombat.panel.critDmg, 0.75, "C0 critDmg (50% base + 25% aria_buff)")
    approx(
        c0.damage.events[0].finalDamage,
        c0InAtk * 0.922 * 1.40 * baseCritMult * defMult * resMult0 * 1.0,
        "C0 default Chord Tremolo L12 hand calculation (92.2%, exSpecial tag, unstunned stun=1)",
    )
    assert.ok(Array.isArray(c0.damage.whiteBoxRows) && c0.damage.whiteBoxRows.length > 0, "default Tremolo includes whiteBoxRows")

    const explicitUltC0 = calc({
        target,
        damage: { target, events: [skillEvent("chain", "ultimate_fantasy_sonata", "damage", { stunned: true })] },
    })
    approx(
        explicitUltC0.damage.events[0].finalDamage,
        c0InAtk * 39.20 * 1.40 * baseCritMult * defMult * resMult0 * 1.5,
        "explicit stunned Ultimate L12 hand calculation",
    )

    // 4b. aria_buff toggle off
    const noAria = calc({
        target,
        combatBuffs: { activeBuffIds: ["agent:yaojiayin.corePassive", "wEngine:zzz_wiki_1107.team"] },
        damage: { target },
    })
    approx(noAria.inCombat.panel.dmgBonus, 0.20, "Without aria_buff, dmgBonus is R1 sig 20% only")
    approx(noAria.inCombat.panel.critDmg, 0.50, "Without aria_buff, critDmg is base 50% only")

    // 4c. R5 Elegant Vanity (2 stacks * 16% = 32% dmgBonus) + aria_buff (20%) = 52%
    const r5 = calc({
        wEngineModificationLevel: 5,
        target,
        combatBuffs: {
            activeBuffIds: [...defaultActiveBuffIds],
            wEngineTeamModificationLevels: { "wEngine:zzz_wiki_1107.team": 5 },
        },
        damage: { target, events: [skillEvent("chain", "ultimate_fantasy_sonata", "damage")] },
    })
    approx(r5.inCombat.panel.dmgBonus, 0.52, "R5 sig (+32%) + aria_buff (+20%) = 52% dmgBonus")
    approx(r5.damage.events[0].multipliers.dmg, 1.52, "R5 sig Ultimate dmg multiplier = 1.52")

    // 4d. C6 full 15-event matrix (all 13 moves + basic_capriccio hit_1 / hit_3_min / hit_3_max)
    const matrixEvents = [
        skillEvent("basic", "basic_interlude", "hit_1"),               // 0: YES 200%, YES +80% CR
        skillEvent("basic", "basic_chorus", "damage"),                 // 1: YES 200%, YES +80% CR
        skillEvent("basic", "basic_finale", "damage"),                 // 2: YES 200%, YES +80% CR
        skillEvent("special", "special_chord_tremolo", "damage"),      // 3: YES 200%, YES +80% CR
        skillEvent("special", "special_chord_tone_cluster", "damage"), // 4: YES 200%, YES +80% CR
        skillEvent("basic", "basic_capriccio", "hit_3_max"),           // 5: NO 200%,  YES +80% CR
        skillEvent("basic", "basic_capriccio", "hit_1"),               // 6: NO, NO
        skillEvent("basic", "basic_capriccio", "hit_3_min"),           // 7: NO, NO
        skillEvent("dodge", "dodge_lunar_sonata", "damage"),           // 8: NO, NO
        skillEvent("dodge", "dodge_counter_umbrella_waltz", "damage"), // 9: NO, NO
        skillEvent("assist", "assist_quick_fireworks", "damage"),      // 10: NO, NO
        skillEvent("assist", "assist_followup_first_meeting", "damage"), // 11: NO, NO
        skillEvent("special", "special_wind_chime_old_vow", "damage_max"), // 12: NO, NO
        skillEvent("chain", "chain_tipsy_concerto", "damage"),         // 13: NO, NO
        skillEvent("chain", "ultimate_fantasy_sonata", "damage"),      // 14: NO, NO
    ]
    const c6 = calc({
        cinemaLevel: 6,
        target,
        combatBuffs: {
            activeBuffIds: [
                ...defaultActiveBuffIds,
                "agent:yaojiayin.cinema.1",
                "agent:yaojiayin.cinema.2",
                "agent:yaojiayin.cinema.6",
            ],
        },
        damage: { target, events: matrixEvents },
    })
    approx(c6.inCombat.panel.atk, c6InAtk, "C6 in-combat ATK (C2 total 54% of 1856)")
    approx(c6.inCombat.panel.critRate, 0.05, "C6 targeted +80% critRate must NOT pollute panel critRate")
    approx(c6.damage.events[0].multipliers.resistance, resMultC1, "C1 enemyResReduction lifts resistance mult to 0.98")
    approx(c6.damage.targetBreakdown.enemyResReduction, 0.18, "C1 must write enemyResReduction = 0.18")
    approx(c6.inCombat.panel.allResIgnore, 0, "C1 must NOT write allResIgnore")

    approx(c6.damage.events[0].finalDamage, c6InAtk * (1.10 * 2) * 1.40 * c6CritMult * defMult * resMultC1 * 1.5, "0: basic_interlude hit_1 (C6 200% + 80% CR)")
    approx(c6.damage.events[1].finalDamage, c6InAtk * (4.40 * 2) * 1.40 * c6CritMult * defMult * resMultC1 * 1.5, "1: basic_chorus (C6 200% + 80% CR)")
    approx(c6.damage.events[2].finalDamage, c6InAtk * (1.10 * 2) * 1.40 * c6CritMult * defMult * resMultC1 * 1.5, "2: basic_finale (C6 200% + 80% CR)")
    approx(c6.damage.events[3].finalDamage, c6InAtk * (0.922 * 2) * 1.40 * c6CritMult * defMult * resMultC1 * 1.5, "3: special_chord_tremolo (C6 200% + 80% CR)")
    approx(c6.damage.events[4].finalDamage, c6InAtk * (1.446 * 2) * 1.40 * c6CritMult * defMult * resMultC1 * 1.5, "4: special_chord_tone_cluster (C6 200% + 80% CR)")
    approx(c6.damage.events[5].finalDamage, c6InAtk * 5.424 * 1.40 * c6CritMult * defMult * resMultC1 * 1.5, "5: basic_capriccio hit_3_max (C6 NO 200%, YES 80% CR)")
    approx(c6.damage.events[6].finalDamage, c6InAtk * 0.878 * 1.40 * baseCritMult * defMult * resMultC1 * 1.5, "6: basic_capriccio hit_1 (excluded from C6)")
    approx(c6.damage.events[7].finalDamage, c6InAtk * 2.419 * 1.40 * baseCritMult * defMult * resMultC1 * 1.5, "7: basic_capriccio hit_3_min (excluded from C6)")
    approx(c6.damage.events[8].finalDamage, c6InAtk * 1.621 * 1.40 * baseCritMult * defMult * resMultC1 * 1.5, "8: dodge_lunar_sonata (excluded from C6)")
    approx(c6.damage.events[9].finalDamage, c6InAtk * 2.20 * 1.40 * baseCritMult * defMult * resMultC1 * 1.5, "9: dodge_counter_umbrella_waltz (excluded from C6)")
    approx(c6.damage.events[10].finalDamage, c6InAtk * 1.10 * 1.40 * baseCritMult * defMult * resMultC1 * 1.5, "10: assist_quick_fireworks (excluded from C6)")
    approx(c6.damage.events[11].finalDamage, c6InAtk * 6.093 * 1.40 * baseCritMult * defMult * resMultC1 * 1.5, "11: assist_followup_first_meeting (excluded from C6)")
    approx(c6.damage.events[12].finalDamage, c6InAtk * 4.40 * 1.40 * baseCritMult * defMult * resMultC1 * 1.5, "12: special_wind_chime_old_vow (excluded from C6)")
    approx(c6.damage.events[13].finalDamage, c6InAtk * 13.439 * 1.40 * baseCritMult * defMult * resMultC1 * 1.5, "13: chain_tipsy_concerto (excluded from C6)")
    approx(c6.damage.events[14].finalDamage, c6InAtk * 39.20 * 1.40 * baseCritMult * defMult * resMultC1 * 1.5, "14: ultimate_fantasy_sonata (excluded from C6)")

    // 4e. exSpecial tag isolation via Chaos Jazz 4pc (+20% dmgBonus on exSpecial and assistAttack)
    const cjDiscs = [
        { setId: "chaos_jazz", partition: 1, mainStat: { stat: "hpFlat", value: 0 } },
        { setId: "chaos_jazz", partition: 2, mainStat: { stat: "atkFlat", value: 0 } },
        { setId: "chaos_jazz", partition: 3, mainStat: { stat: "defFlat", value: 0 } },
        { setId: "chaos_jazz", partition: 4, mainStat: { stat: "defPct", value: 0 } },
    ]
    const cjRes = calc({
        target,
        driveDiscs: cjDiscs,
        combatBuffs: {
            activeBuffIds: [...defaultActiveBuffIds, "driveDisc4pc:chaos_jazz.self"],
        },
        damage: {
            target,
            events: [
                skillEvent("special", "special_chord_tremolo", "damage"),
                skillEvent("special", "special_chord_tone_cluster", "damage"),
            ],
        },
    })
    approx(cjRes.damage.events[0].multipliers.dmg, 1.60, "special_chord_tremolo receives Chaos Jazz 4pc exSpecial +20%")
    approx(cjRes.damage.events[1].multipliers.dmg, 1.40, "special_chord_tone_cluster excludes Chaos Jazz 4pc exSpecial +20%")
}

// 4f. Teammate entry coexistence & anti-double-dip: yaojiayin main ignores her own teammate buffs; Zhu Yuan still receives them
{
    const target = {
        defense: 952.8,
        levelCoefficient: 794,
        stunMultiplierPercent: 150,
        resistanceByElement: { physical: 20, ice: 20, fire: 0, electric: 0, ether: 20, wind: 0 },
    }
    const selfIds = [
        ...defaultActiveBuffIds,
        "agent:yaojiayin.cinema.1",
        "agent:yaojiayin.cinema.2",
    ]
    const selfOnly = calc({ cinemaLevel: 2, target, combatBuffs: { activeBuffIds: selfIds }, damage: { target } })
    const selfPlusTeammate = calc({
        cinemaLevel: 2,
        target,
        combatBuffs: { activeBuffIds: [...selfIds, ...yaojiayinTeammateBuffIds] },
        damage: { target },
    })
    approx(selfPlusTeammate.inCombat.panel.atk, selfOnly.inCombat.panel.atk, "yaojiayin main must not double-dip teammate ATK")
    approx(selfPlusTeammate.inCombat.panel.dmgBonus, selfOnly.inCombat.panel.dmgBonus, "yaojiayin main must not double-dip teammate dmgBonus")
    approx(selfPlusTeammate.inCombat.panel.critDmg, selfOnly.inCombat.panel.critDmg, "yaojiayin main must not double-dip teammate critDmg")
    approx(selfPlusTeammate.damage.targetBreakdown.enemyResReduction, selfOnly.damage.targetBreakdown.enemyResReduction, "yaojiayin main must not double-dip teammate enemyResReduction")
    approx(selfPlusTeammate.damage.totalFinalDamage, selfOnly.damage.totalFinalDamage, "yaojiayin main total damage unchanged with own teammate buffs")
    assert.ok(selfOnly.damage.totalFinalDamage > 0, "default Tremolo deals damage")

    const zyEvent = {
        id: "zy_ult",
        kind: "direct",
        count: 1,
        stunned: true,
        critMode: "expected",
        skillRef: { agentSkillId: "zhu_yuan", categoryId: "chain", moveId: "ultimate_eradication_mode_max", rowId: "damage" },
    }
    const zy = activeBuffIds => calculateInCombatPanel(catalog, {
        agentId: "zhu_yuan",
        coreSkillLevel: "F",
        cinemaLevel: 0,
        wEngineId: "zzz_wiki_211",
        driveDiscs: [],
        combatBuffs: { activeBuffIds, runtimeInputs: {} },
        damage: { agentLevel: 60, skillLevelsByCategory: { ...baseSkillLevels }, target, events: [zyEvent] },
    })
    const zyBase = zy([])
    const zyBuffed = zy(yaojiayinTeammateBuffIds)
    // Default teammate source value is 3429 -> core +1200 ATK, C2 delta +400 ATK, aria L12 +20% dmgBonus / +25% critDmg, C1 -18% RES
    approx(zyBuffed.inCombat.panel.atk - zyBase.inCombat.panel.atk, 1600, "Zhu Yuan receives +1200 core ATK + +400 C2 ATK delta at default 3429")
    approx(zyBuffed.inCombat.panel.dmgBonus - zyBase.inCombat.panel.dmgBonus, 0.20, "Zhu Yuan receives +20% dmgBonus from yaojiayin teammate Aria")
    approx(zyBuffed.inCombat.panel.critDmg - zyBase.inCombat.panel.critDmg, 0.25, "Zhu Yuan receives +25% critDmg from yaojiayin teammate Aria")
    approx(zyBuffed.damage.targetBreakdown.enemyResReduction, 0.18, "Zhu Yuan receives -18% enemy RES from yaojiayin teammate C1")
    approx(zyBuffed.damage.events[0].multipliers.resistance, 0.98, "Zhu Yuan resistance multiplier lifted from 0.80 to 0.98")
}

// 5. Default calculation config resolution (0/1/2/6) & scoring paths consistency (compiled dense monotone outOfCombat atkFlat formula)
assert.equal(agent.defaultCalculationConfig.variants, undefined, "0影 default extends to 6影 without variants")
for (const cinema of [0, 1, 2, 6]) {
    const resolved = resolveDefaultCalculationConfig(agent.defaultCalculationConfig, cinema)
    assert.equal(resolved.mode, "single", `C${cinema} default mode must be single`)
    assert.equal(resolved.name.zhCN, "0影单次追加震音", `C${cinema} default config name`)
    assert.equal(resolved.selectedEventId, "yaojiayin_default_chord_tremolo", `C${cinema} selectedEventId`)
    assert.equal(resolved.events.length, 1, `C${cinema} default config has exactly 1 event`)
    const [ev] = resolved.events
    assert.equal(ev.kind, "direct")
    assert.equal(ev.skillRef.moveId, "special_chord_tremolo", `C${cinema} default event is Chord Tremolo`)
    assert.deepEqual(ev.skillRef, { agentSkillId: "yaojiayin", categoryId: "special", moveId: "special_chord_tremolo", rowId: "damage" })
    assert.equal(ev.count, 1, `C${cinema} default Tremolo count is 1 (no Precision Assist / cluster extra triggers)`)
    assert.equal(ev.stunned, false, `C${cinema} default Tremolo stunned=false`)
    assert.equal(ev.critMode, "expected", `C${cinema} default Tremolo critMode expected`)
}

const statIds = ["hpFlat", "atkFlat", "defFlat", "atkPct", "etherDmg", "penRatio", "penFlat", "critRate", "critDmg", "energyRegen"]
for (const [label, cinemaLevel, extraBuffs, fourSetId, eventsOverride] of [
    ["Single Tremolo C0 Moonlight Lullaby", 0, [], "moonlight_lullaby"],
    ["Single Tremolo C2 Astral Voice (静听嘉音)", 2, ["agent:yaojiayin.cinema.1", "agent:yaojiayin.cinema.2"], "zzz_wiki_1001"],
    ["Single Tremolo C6 Swing Jazz", 6, ["agent:yaojiayin.cinema.1", "agent:yaojiayin.cinema.2", "agent:yaojiayin.cinema.6"], "swing_jazz"],
    ["Explicit stunned Ultimate C0 Moonlight Lullaby", 0, [], "moonlight_lullaby", [skillEvent("chain", "ultimate_fantasy_sonata", "damage")]],
]) {
    const twoSetId = fourSetId === "zzz_wiki_1001" ? "hormone_punk" : "zzz_wiki_1001"
    const payload = buildInput({
        cinemaLevel,
        combatBuffs: {
            activeBuffIds: [...defaultActiveBuffIds, ...extraBuffs, `driveDisc4pc:${fourSetId}.team`],
        },
        damage: {
            events: eventsOverride ?? resolveDefaultCalculationConfig(agent.defaultCalculationConfig, cinemaLevel).events,
        },
    })
    const prepared = createInCombatPanelCalculator(catalog, payload)
    const values = [2200, 316, 184, 42, 30, 0, 18, 12, 24, 60]
    const summary = new Map(statIds.map((stat, i) => [stat, values[i]]))
    const setIds = [fourSetId, twoSetId]
    const setCounts = [4, 2]
    const sets = new Map([[fourSetId, 4], [twoSetId, 2]])
    const setIndexById = new Map([[fourSetId, 0], [twoSetId, 1]])
    const discs = [
        { partition: 1, setId: fourSetId, mainStat: { stat: "hpFlat", value: 2200 }, subStats: [{ stat: "atkPct", value: 12 }] },
        { partition: 2, setId: fourSetId, mainStat: { stat: "atkFlat", value: 316 }, subStats: [{ stat: "critRate", value: 12 }] },
        { partition: 3, setId: fourSetId, mainStat: { stat: "defFlat", value: 184 }, subStats: [{ stat: "critDmg", value: 24 }] },
        { partition: 4, setId: fourSetId, mainStat: { stat: "atkPct", value: 30 }, subStats: [{ stat: "penFlat", value: 18 }] },
        { partition: 5, setId: twoSetId, mainStat: { stat: "etherDmg", value: 30 } },
        { partition: 6, setId: twoSetId, mainStat: { stat: "energyRegen", value: 60 } },
    ]
    const normal = calculateInCombatPanel(catalog, { ...payload, driveDiscs: discs })
    const truth = normal.damage.totalFinalDamage
    const white = calculateInCombatPanel(catalog, { ...payload, driveDiscs: discs, includeWhiteBox: true })
    const rawOutOfCombat = prepared.calculate(discs, { round: false }).outOfCombat
    approx(white.damage.totalFinalDamage, truth, `${label} whiteBox`)
    approx(prepared.calculate(discs).damage.totalFinalDamage, truth, `${label} prepared`)
    approx(prepared.calculateFromPreparedPanel(rawOutOfCombat, sets).damage.totalFinalDamage, truth, `${label} calculateFromPreparedPanel`)
    approx(prepared.scoreFromPreparedPanel(rawOutOfCombat, sets).finalDamage, truth, `${label} scoreFromPreparedPanel`)
    approx(prepared.scoreFromPreparedPanel(rawOutOfCombat, sets, { useCompiledDamage: false }).finalDamage, truth, `${label} scoreFromPreparedPanel legacy`)
    approx(prepared.scoreFromSummary(summary, sets).finalDamage, truth, `${label} scoreFromSummary`)
    approx(prepared.scoreOnlyFromSummaryLegacy(summary, sets).finalDamage, truth, `${label} legacy`)
    approx(prepared.scoreOnlyFromSummary(summary, sets).finalDamage, truth, `${label} compiled`)
    approx(prepared.scoreOnlyFromIndexedSummary(values, statIds, setCounts, setIds, setIndexById).finalDamage, truth, `${label} indexed`)
    const dense = prepared.compileDensePanelScoreTarget({ statIds, setIds, setIndexById })
    assert.ok(dense, `${label} dense kernel compiles for monotone outOfCombat atkFlat formula`)
    approx(dense.scoreDense(values, setCounts).finalDamage, truth, `${label} dense`)
    const fixed = dense.compileForSetCounts(setCounts)
    approx(fixed.scoreScalar(values).finalDamage, truth, `${label} fixed`)
    approx(fixed.scoreObjectiveScalar(values).finalDamage, truth, `${label} objectiveScalar`)
    approx(fixed.scoreCombinedScalar(values).finalDamage, truth, `${label} combinedScalar`)
}

// 6. Independent exhaustive Cartesian Top-10 oracle + browser runtime + Node Worker + minimums.atk (3429 C0 / 2963 C2)
function makeYaojiayinInventory() {
    const set4 = "moonlight_lullaby"
    const set2 = "zzz_wiki_1001"
    const slotMains = {
        1: ["hpFlat", "hpFlat"],
        2: ["atkFlat", "atkFlat"],
        3: ["defFlat", "defFlat"],
        4: ["atkPct", "critDmg"],
        5: ["atkPct", "etherDmg"],
        6: ["atkPct", "energyRegen"],
    }
    const maxMain = catalog.statRules.driveDisc.sRankMaxMainStat
    const discs = []
    let seq = 1
    for (let slot = 1; slot <= 6; slot++) {
        const setId = slot <= 4 ? set4 : set2
        for (let v = 0; v < 2; v++) {
            const main = slotMains[slot][v]
            const subStats = slot <= 3
                ? [
                    { stat: "critRate", value: 2.4 * (v + 1) },
                    { stat: "critDmg", value: 4.8 * (3 - v) },
                    { stat: "hpPct", value: 3 * (v + 1) },
                ]
                : [
                    { stat: "critRate", value: 4.8 },
                    ...(main === "critDmg" ? [{ stat: "penFlat", value: 9 }] : [{ stat: "critDmg", value: 4.8 }]),
                    { stat: "hpPct", value: 3 },
                ]
            discs.push({
                id: `yy_disc_${slot}_${v + 1}`,
                ownerId: "default",
                setId,
                partition: slot,
                rarity: "S",
                level: 15,
                maxLevel: 15,
                mainStat: { stat: main, value: maxMain[main] },
                subStats,
                source: { type: "test", sequence: seq++ },
            })
        }
    }
    return {
        version: 1,
        currentOwnerId: "default",
        owners: [{ id: "default", label: "Test" }],
        imports: [],
        driveDiscLoadouts: [],
        driveDiscs: discs,
    }
}

const smallStore = makeYaojiayinInventory()
const smallReq = {
    ...buildInput({
        cinemaLevel: 0,
        combatBuffs: {
            activeBuffIds: [...defaultActiveBuffIds, "driveDisc4pc:moonlight_lullaby.team"],
        },
    }),
    settings: {
        algorithm: "exact-super-bound",
        enableUpperBoundPruning: true,
        fourPieceSetIds: ["moonlight_lullaby"],
        twoPieceSetIds: ["zzz_wiki_1001"],
        mainStatLimits: agent.preferredDriveDiscs.mainStatLimits,
        topN: 10,
    },
}
const buckets = Array.from({ length: 6 }, (_, i) => smallStore.driveDiscs.filter(d => d.partition === i + 1))
const oracle = []
function enumerate(chosen) {
    if (chosen.length === 6) {
        oracle.push({
            ids: chosen.map(d => d.id),
            score: calculateInCombatPanel(catalog, { ...smallReq, driveDiscs: chosen }).damage.totalFinalDamage,
        })
        return
    }
    for (const d of buckets[chosen.length]) enumerate([...chosen, d])
}
enumerate([])
oracle.sort((a, b) => b.score - a.score || a.ids.join("|").localeCompare(b.ids.join("|")))

function assertMatchesOracle(result, label) {
    assert.equal(result.results.length, 10, `${label}: Top 10 length`)
    result.results.forEach((entry, idx) => {
        assert.deepEqual(Object.values(entry.driveDiscIdsBySlot), oracle[idx].ids, `${label}: rank ${idx + 1} ids`)
        approx(entry.score, oracle[idx].score, `${label}: rank ${idx + 1} score`)
    })
}
assertMatchesOracle(optimizeDriveDiscs(catalog, smallStore, smallReq), "sync exact-super-bound")
assertMatchesOracle(await createDriveDiscOptimizerRuntime().optimizeDriveDiscsAsync(catalog, smallStore, smallReq), "browser-core runtime")
assertMatchesOracle(
    await optimizeDriveDiscsAsync(catalog, smallStore, {
        ...smallReq,
        settings: { ...smallReq.settings, algorithm: "exact-super-bound-parallel", workerCount: 2 },
    }),
    "node worker parallel",
)

// Minimum out-of-combat ATK=3429 at C0 (only 8 combos with 3x atkPct reach 3600 >= 3429)
const c0Capped = optimizeDriveDiscs(catalog, smallStore, {
    ...smallReq,
    settings: {
        ...smallReq.settings,
        minimums: { atk: 3429 },
    },
})
assert.equal(c0Capped.results.length, 8, "Exactly 8 combinations reach >= 3429 out-of-combat ATK")
for (const entry of c0Capped.results) {
    const discs = Object.values(entry.driveDiscIdsBySlot).map(id => smallStore.driveDiscs.find(d => d.id === id))
    const panel = calculateInCombatPanel(catalog, { ...smallReq, driveDiscs: discs })
    assert.ok(panel.outOfCombat.panel.atk >= 3429, `Expected out-of-combat ATK >= 3429, got ${panel.outOfCombat.panel.atk}`)
    approx(panel.inCombat.panel.atk - panel.outOfCombat.panel.atk, 1200, "C0 Core F ATK bonus caps at +1200 once ATK >= 3429")
}

// Minimum out-of-combat ATK=2963 at C2: brute force shows 32 combos (2x or 3x atkPct) reach it; the optimizer keeps its fixed Top 10.
const c2Req = {
    ...buildInput({
        cinemaLevel: 2,
        combatBuffs: {
            activeBuffIds: [...defaultActiveBuffIds, "agent:yaojiayin.cinema.2", "driveDisc4pc:moonlight_lullaby.team"],
        },
    }),
    settings: {
        ...smallReq.settings,
        minimums: { atk: 2963 },
    },
}
const c2Capped = optimizeDriveDiscs(catalog, smallStore, c2Req)
const reachingCombos = []
function enumerateReaching(chosen) {
    if (chosen.length === 6) {
        const panel = calculateInCombatPanel(catalog, { ...c2Req, driveDiscs: chosen })
        if (panel.outOfCombat.panel.atk >= 2963) reachingCombos.push({ ids: chosen.map(d => d.id), score: panel.damage.totalFinalDamage })
        return
    }
    for (const d of buckets[chosen.length]) enumerateReaching([...chosen, d])
}
enumerateReaching([])
assert.equal(reachingCombos.length, 32, "Brute force: exactly 32 combinations reach >= 2963 out-of-combat ATK")
reachingCombos.sort((a, b) => b.score - a.score || a.ids.join("|").localeCompare(b.ids.join("|")))
assert.equal(c2Capped.results.length, 10, "Optimizer returns its fixed Top 10 among qualifying combinations")
c2Capped.results.forEach((entry, idx) => assert.deepEqual(Object.values(entry.driveDiscIdsBySlot), reachingCombos[idx].ids, `ATK minimum rank ${idx + 1} matches brute force among qualifying combos`))
for (const entry of c2Capped.results) {
    const discs = Object.values(entry.driveDiscIdsBySlot).map(id => smallStore.driveDiscs.find(d => d.id === id))
    const panel = calculateInCombatPanel(catalog, { ...c2Req, driveDiscs: discs })
    assert.ok(panel.outOfCombat.panel.atk >= 2963, `Expected out-of-combat ATK >= 2963, got ${panel.outOfCombat.panel.atk}`)
    approx(panel.inCombat.panel.atk - panel.outOfCombat.panel.atk, 1600, "C2 total ATK bonus caps at +1600 once ATK >= 2963")
}

// 7. PR #159 out-of-combat integer rounding + crit/expected displayDamage contract
{
    const sampleDiscs = [
        { setId: "moonlight_lullaby", partition: 1, mainStat: { stat: "hpFlat", value: 2200 }, subStats: [{ stat: "atkPct", value: 6 }] },
        { setId: "moonlight_lullaby", partition: 2, mainStat: { stat: "atkFlat", value: 316 }, subStats: [{ stat: "critRate", value: 4.8 }] },
        { setId: "moonlight_lullaby", partition: 3, mainStat: { stat: "defFlat", value: 184 }, subStats: [{ stat: "critDmg", value: 9.6 }] },
        { setId: "moonlight_lullaby", partition: 4, mainStat: { stat: "atkPct", value: 30 }, subStats: [{ stat: "critRate", value: 4.8 }] },
        { setId: "zzz_wiki_1001", partition: 5, mainStat: { stat: "etherDmg", value: 30 }, subStats: [{ stat: "critDmg", value: 9.6 }] },
        { setId: "zzz_wiki_1001", partition: 6, mainStat: { stat: "energyRegen", value: 60 }, subStats: [{ stat: "atkPct", value: 6 }] },
    ]
    const makeShot = critMode => calculateInCombatPanel(catalog, buildInput({
        driveDiscs: sampleDiscs,
        damage: {
            events: [skillEvent("chain", "ultimate_fantasy_sonata", "damage", { critMode, stunned: true })],
        },
    }))
    const critRes = makeShot("crit")
    const expectedRes = makeShot("expected")
    assert.ok(Number.isInteger(critRes.outOfCombat.panel.atk), "Out-of-combat ATK must be integer-rounded (floor)")
    assert.ok(Number.isInteger(critRes.outOfCombat.panel.hp), "Out-of-combat HP must be integer-rounded (ceil)")
    assert.ok(Number.isInteger(critRes.outOfCombat.panel.def), "Out-of-combat DEF must be integer-rounded (floor)")
    assert.equal(
        critRes.damage.events[0].displaySingleDamage,
        Math.ceil(critRes.damage.events[0].singleDamage),
        "Crit mode must attach ceiled displaySingleDamage",
    )
    assert.equal(expectedRes.damage.events[0].displayDamage, undefined, "Expected mode must not attach deterministic displayDamage")
    assert.equal(expectedRes.damage.displayTotalDamage, undefined, "Expected mode must not attach deterministic displayTotalDamage")
}

console.log("Yaojiayin: 13 moves/41 rows source check, teammate icon & exclusions, Core none-F flat base ER/ATK & 3429/2963 cap boundaries, C0-C6 matrix & exSpecial tag isolation, teammate coexistence, default single non-stunned Chord Tremolo (0-6影, no precision-assist/cluster preset) and explicit Ultimate, PR #159 rounding, prepared/map/compiled-dense scoring paths, and exhaustive/Node Worker/minimums.atk passed")


// 4E Yaojiayin: C1 enemy res reduction shared via mechanism while keeping layers/stackGroup/IDs, independent from C2/core coverage.
{
    const { usesSharedMechanism, sharedMechanismCatalogReferenceIssues } = await import("../core/sharedMechanism.js")
    const { normalizeRuntimeForBuff } = await import("../core/shared-combat.js")

    const rawAgentsDoc = JSON.parse(readFileSync(new URL("../data/agents.json", import.meta.url), "utf8"))
    const rawBuffsDoc = JSON.parse(readFileSync(new URL("../data/combat_buffs.json", import.meta.url), "utf8"))
    const rawY = rawAgentsDoc.agents.find(a => a.id === "yaojiayin")
    const rawGroup = rawBuffsDoc.teammates.find(g => g.id === "yaojiayin")

    assert.deepEqual(rawY.combatBuffs.sharedMechanisms.map(m => m.id), ["core_andante_atk", "core_andante_c2", "aria_buff", "cinema1_res_reduction"])
    const rawSelfC1 = rawY.combatBuffs.cinemaBuffs.find(b => b.cinemaLevel === 1)
    assert.equal(rawSelfC1.mechanismRef.mechanismId, "cinema1_res_reduction")
    assert.deepEqual(rawSelfC1.effectIds, { c1_res_reduction: "yaojiayin-c1-enemy-res-reduction" })
    assert.deepEqual(rawSelfC1.effects, [])
    assert.deepEqual(rawSelfC1.buffModifiers, [])
    const rawTeamC1 = rawGroup.buffs.find(b => b.id === "yaojiayin.cinema_1.enemy_res_reduction")
    assert.deepEqual(rawTeamC1.mechanismRef, { agentId: "yaojiayin", mechanismId: "cinema1_res_reduction" })
    assert.deepEqual(rawTeamC1.effectIds, { c1_res_reduction: "yaojiayin_cinema_1_enemy_res_reduction" })
    assert.deepEqual(rawTeamC1.effects, [])
    // Existing 3B links and C2/core mechanisms untouched.
    assert.equal(rawY.combatBuffs.corePassive.mechanismRef.mechanismId, "core_andante_atk")
    assert.equal(rawY.combatBuffs.cinemaBuffs.find(b => b.cinemaLevel === 2).mechanismRef.mechanismId, "core_andante_c2")
    assert.deepEqual(sharedMechanismCatalogReferenceIssues(rawAgentsDoc.agents, rawBuffsDoc.teammates), [])

    const projSelfC1 = agent.combatBuffs.cinemaBuffs.find(b => b.cinemaLevel === 1)
    const projTeamC1 = yaojiayinTeammateGroup.buffs.find(b => b.id === "yaojiayin.cinema_1.enemy_res_reduction")
    assert.equal(projSelfC1.effects[0].id, "yaojiayin-c1-enemy-res-reduction")
    assert.equal(projSelfC1.effects[0].type, "stacked")
    assert.equal(projSelfC1.effects[0].stat, "enemyResReduction")
    assert.equal(projSelfC1.effects[0].stackGroup, "yaojiayin_c1_res_reduction")
    assert.equal(projSelfC1.effects[0].valuePerStack, 6)
    assert.equal(projSelfC1.effects[0].maxStacks, 3)
    assert.equal(projSelfC1.effects[0].defaultStacks, 3)
    assert.equal(projTeamC1.effects[0].id, "yaojiayin_cinema_1_enemy_res_reduction")
    assert.equal(projTeamC1.effects[0].valuePerStack, 6)
    assert.equal(projTeamC1.effects[0].maxStacks, 3)
    assert.deepEqual(projTeamC1.effects[0].requirement?.excludedAgentIds, ["yaojiayin"])

    const targetY = { defense: 952.8, levelCoefficient: 794, stunMultiplierPercent: 150, resistanceByElement: { ether: 20, physical: 20 } }
    const yMove = { agentSkillId: "zhu_yuan", categoryId: "chain", moveId: "ultimate_eradication_mode_max", rowId: "damage" }
    // Self C1 layers x coverage matrix on Yaojiayin main (single active buff -> stackGroup never cross-syncs with team).
    for (const [stacks, cov, expectedRed] of [[0, 1, 0], [1, 1, 0.06], [2, 0.5, 0.06], [3, 1, 0.18], [3, 0, 0], [2, 1, 0.12]]) {
        const rt = { "agent:yaojiayin.cinema.1": { effects: { "yaojiayin-c1-enemy-res-reduction": { stacks, coverage: cov } } } }
        const r = calc({ cinemaLevel: 1, combatBuffs: { activeBuffIds: ["agent:yaojiayin.cinema.1"], runtimeInputs: rt }, damage: { target: targetY, events: [skillEvent("chain", "ultimate_fantasy_sonata")] } })
        approx(r.inCombat.buffTotals.enemyResReduction, expectedRed, `self C1 enemyResReduction stacks=${stacks} cov=${cov}`)
        approx(r.inCombat.buffTotals.allResIgnore, 0, "self C1 is enemyResReduction, not allResIgnore")
        const norm = normalizeRuntimeForBuff(projSelfC1, rt["agent:yaojiayin.cinema.1"])
        assert.equal(norm.effects["yaojiayin-c1-enemy-res-reduction"].stacks, stacks, `explicit stacks ${stacks} preserved by normalizeRuntimeForBuff`)
        assert.equal(norm.effects["yaojiayin-c1-enemy-res-reduction"].coverage, cov, `explicit coverage ${cov} preserved by normalizeRuntimeForBuff`)
    }

    // Team C1 on Zhu Yuan: beneficiary gets enemyResReduction on stacks & coverage, independent of core & C2 switches/coverage.
    {
        const YC1 = "yaojiayin.cinema_1.enemy_res_reduction", YCORE = "yaojiayin.core_andante_atk", YC2 = "yaojiayin.cinema_2.core_andante_atk_bonus"
        const runZ = (active, rt = {}, cin = 2) => calculateInCombatPanel(catalog, {
            agentId: "zhu_yuan", coreSkillLevel: "F", cinemaLevel: cin, wEngineId: "zzz_wiki_211", driveDiscs: [],
            combatBuffs: { activeBuffIds: active, runtimeInputs: rt, teammateCinemaLevels: { yaojiayin: 2 } },
            damage: { agentLevel: 60, skillLevelsByCategory: { ...baseSkillLevels }, target: targetY, events: [{ id: "zy_y", kind: "direct", count: 1, stunned: true, critMode: "expected", skillRef: yMove }] },
        })
        for (const [stacks, cov] of [[3, 1], [3, 0.5], [3, 0], [1, 1], [0, 1]]) {
            const rt = { [YC1]: { effects: { yaojiayin_cinema_1_enemy_res_reduction: { stacks, coverage: cov } } } }
            const r = runZ([YC1], rt, 1)
            approx(r.inCombat.buffTotals.enemyResReduction, 0.06 * stacks * cov, `team C1 on Zhu Yuan stacks=${stacks} cov=${cov}`)
            approx(r.inCombat.buffTotals.allResIgnore, 0, "team C1 allResIgnore stays 0")
        }
        // Core coverage & C2 switch must NOT scale C1 res reduction; C1 coverage must NOT scale core/C2 ATK gain.
        const coreCoverages = [0, 0.5, 1]
        const resValues = []
        for (const coreCov of coreCoverages) {
            const rt = {
                [YC1]: { effects: { yaojiayin_cinema_1_enemy_res_reduction: { stacks: 2, coverage: 0.5 } } },
                [YCORE]: { effects: { yaojiayin_core_andante_atk_flat: { sourceValue: 3429, sourceManual: true, coverage: coreCov } } },
            }
            const withC2 = runZ([YC1, YCORE, YC2], rt, 2)
            const noC2 = runZ([YC1, YCORE], rt, 2)
            resValues.push(withC2.inCombat.buffTotals.enemyResReduction)
            approx(withC2.inCombat.buffTotals.enemyResReduction, noC2.inCombat.buffTotals.enemyResReduction, "C1 reduction identical with/without C2 switch")
            // Core coverage changes C2/CORE ATK output (monotonic non-decreasing), never C1:
            approx(noC2.inCombat.panel.atk - noC2.outOfCombat.panel.atk, Math.min(1200, 3429 * 0.35) * coreCov, `core F ATK gain only follows core coverage ${coreCov}`)
        }
        assert.ok(resValues.every(v => Math.abs(v - 0.06) < 1e-9), `C1 reduction stays 6% across core coverages: ${resValues}`)

        // C1 coverage 0 does NOT reduce core+C2 ATK output.
        const atFullC1 = runZ([YC1, YCORE, YC2], { [YC1]: { effects: { yaojiayin_cinema_1_enemy_res_reduction: { stacks: 3, coverage: 1 } } } }, 2)
        const atZeroC1 = runZ([YC1, YCORE, YC2], { [YC1]: { effects: { yaojiayin_cinema_1_enemy_res_reduction: { stacks: 3, coverage: 0 } } } }, 2)
        approx(atFullC1.inCombat.panel.atk, atZeroC1.inCombat.panel.atk, "C1 coverage 0 does not alter core/C2 ATK gain")

        // Anti-double-dip on Yaojiayin main when self C1 and team C1 both selected.
        const ySelfOnly = calc({ cinemaLevel: 1, combatBuffs: { activeBuffIds: ["agent:yaojiayin.cinema.1"], runtimeInputs: {} }, damage: { target: targetY } })
        const ySelfPlusTeam = calc({ cinemaLevel: 1, combatBuffs: { activeBuffIds: ["agent:yaojiayin.cinema.1", YC1], runtimeInputs: {} }, damage: { target: targetY } })
        approx(ySelfPlusTeam.inCombat.buffTotals.enemyResReduction, ySelfOnly.inCombat.buffTotals.enemyResReduction, "Yaojiayin self C1 + team C1 not doubled")
        assert.deepEqual(ySelfPlusTeam.inCombat.panel, ySelfOnly.inCombat.panel, "Yaojiayin self C1 + team C1 panel identical")
    }

    // Scoring paths & Top 10 with linked C1 partial layers/coverage and linked core/C2 on Zhu Yuan.
    {
        const YC1 = "yaojiayin.cinema_1.enemy_res_reduction", YCORE = "yaojiayin.core_andante_atk", YC2 = "yaojiayin.cinema_2.core_andante_atk_bonus"
        const fourSet = "moonlight_lullaby", twoSet = "zzz_wiki_1001"
        const discs = [
            { partition: 1, setId: fourSet, mainStat: { stat: "hpFlat", value: 0 }, subStats: [{ stat: "atkPct", value: 12 }] },
            { partition: 2, setId: fourSet, mainStat: { stat: "atkFlat", value: 316 }, subStats: [{ stat: "critRate", value: 12 }] },
            { partition: 3, setId: fourSet, mainStat: { stat: "defFlat", value: 0 }, subStats: [{ stat: "atkFlat", value: 19 }] },
            { partition: 4, setId: fourSet, mainStat: { stat: "atkPct", value: 30 }, subStats: [] },
            { partition: 5, setId: twoSet, mainStat: { stat: "etherDmg", value: 30 }, subStats: [] },
            { partition: 6, setId: twoSet, mainStat: { stat: "energyRegen", value: 60 }, subStats: [] },
        ]
        const setIds = [fourSet, twoSet], setCounts = [4, 2], setIndexById = new Map([[fourSet, 0], [twoSet, 1]])
        const stats = ["atkPct", "atkFlat", "etherDmg", "energyRegen", "critRate"]
        const vals = stats.map(s => discs.reduce((sum, d) => sum + (d.mainStat.stat === s ? d.mainStat.value : 0) + (d.subStats ?? []).filter(x => x.stat === s).reduce((a, b) => a + b.value, 0), 0))
        const summary = new Map(stats.map((s, i) => [s, vals[i]]))
        const sets = new Map([[fourSet, 4], [twoSet, 2]])
        for (const coreCov of [0.5, 1]) {
            const payload = {
                agentId: "zhu_yuan", coreSkillLevel: "F", cinemaLevel: 0, wEngineId: "zzz_wiki_211",
                combatBuffs: {
                    activeBuffIds: [YC1, YCORE, YC2, `driveDisc4pc:${fourSet}.team`],
                    runtimeInputs: {
                        [YC1]: { effects: { yaojiayin_cinema_1_enemy_res_reduction: { stacks: 2, coverage: 0.5 } } },
                        [YCORE]: { effects: { yaojiayin_core_andante_atk_flat: { sourceValue: 3429, coverage: coreCov } } },
                    },
                    teammateCinemaLevels: { yaojiayin: 2 },
                },
                damage: { agentLevel: 60, skillLevelsByCategory: { ...baseSkillLevels }, target: targetY, events: [{ id: "zy_s", kind: "direct", count: 1, stunned: true, critMode: "expected", skillRef: yMove }] },
            }
            const truth = calculateInCombatPanel(catalog, { ...payload, driveDiscs: discs }).damage.totalFinalDamage
            approx(calculateInCombatPanel(catalog, { ...payload, driveDiscs: discs, includeWhiteBox: true }).damage.totalFinalDamage, truth, `Y 4E whitebox coreCov=${coreCov}`)
            const prep = createInCombatPanelCalculator(catalog, payload)
            approx(prep.calculate(discs).damage.totalFinalDamage, truth, "Y prepared parity")
            approx(prep.scoreOnlyFromSummaryLegacy(summary, sets).finalDamage, truth, "Y legacy parity")
            approx(prep.scoreOnlyFromSummary(summary, sets).finalDamage, truth, "Y compiled parity")
            approx(prep.scoreOnlyFromIndexedSummary(vals, stats, setCounts, setIds, setIndexById).finalDamage, truth, "Y indexed parity")
            const dense = prep.compileDensePanelScoreTarget({ statIds: stats, setIds, setIndexById })
            if (dense) approx(dense.scoreDense(vals, setCounts).finalDamage, truth, "Y dense parity")
        }

        const req4E = {
            ...smallReq,
            agentId: "zhu_yuan",
            wEngineId: "zzz_wiki_211",
            combatBuffs: {
                activeBuffIds: [...new Set([...smallReq.combatBuffs.activeBuffIds.filter(id => String(id).startsWith("driveDisc4pc:")), YC1, YCORE, YC2])],
                runtimeInputs: {
                    [YC1]: { effects: { yaojiayin_cinema_1_enemy_res_reduction: { stacks: 2, coverage: 0.5 } } },
                    [YCORE]: { effects: { yaojiayin_core_andante_atk_flat: { sourceValue: 3100, sourceManual: true, coverage: 0.5 } } },
                },
                teammateCinemaLevels: { yaojiayin: 2 },
            },
            damage: { agentLevel: 60, skillLevelsByCategory: { ...baseSkillLevels }, target: targetY, events: [{ id: "zy_t10", kind: "direct", count: 1, stunned: true, critMode: "expected", skillRef: yMove }] },
        }
        const localBuckets = Array.from({ length: 6 }, (_, i) => smallStore.driveDiscs.filter(d => d.partition === i + 1))
        const all = []
        const walk = (chosen, depth) => {
            if (depth === 6) {
                all.push({ ids: chosen.map(d => d.id), score: calculateInCombatPanel(catalog, { ...req4E, driveDiscs: chosen }).damage.totalFinalDamage })
                return
            }
            for (const d of localBuckets[depth]) walk([...chosen, d], depth + 1)
        }
        walk([], 0)
        all.sort((a, b) => b.score - a.score || a.ids.join("|").localeCompare(b.ids.join("|")))
        const check = (res, tag) => {
            assert.equal(res.results.length, 10, `Y 4E Top10 ${tag} len`)
            res.results.forEach((entry, i) => {
                assert.deepEqual(Object.values(entry.driveDiscIdsBySlot), all[i].ids, `Y 4E Top10 ${tag} rank ${i + 1} ids`)
                approx(entry.score, all[i].score, `Y 4E Top10 ${tag} rank ${i + 1} score`)
            })
        }
        check(optimizeDriveDiscs(catalog, smallStore, req4E), "sync")
        check(await createDriveDiscOptimizerRuntime().optimizeDriveDiscsAsync(catalog, smallStore, req4E), "browser-runtime")
        check(await optimizeDriveDiscsAsync(catalog, smallStore, { ...req4E, settings: { ...req4E.settings, algorithm: "exact-super-bound-parallel", workerCount: 2 } }), "node-worker")

        const ctxY = { combatBuffs: rawBuffsDoc, agentSkills: JSON.parse(readFileSync(new URL("../data/agent_skills.json", import.meta.url), "utf8")).agentSkills }
        assert.equal(validateMaintenanceItem("agents", structuredClone(rawY), ctxY).ok, true)
        const cleanedY = cleanMaintenanceItem("agents", structuredClone(rawY), {})
        assert.deepEqual(cleanedY.combatBuffs.sharedMechanisms, rawY.combatBuffs.sharedMechanisms)
        assert.equal(usesSharedMechanism(rawTeamC1), true)
        const broken = structuredClone(rawY)
        broken.combatBuffs.sharedMechanisms = broken.combatBuffs.sharedMechanisms.filter(m => m.id !== "cinema1_res_reduction")
        assert.ok(sharedMechanismCatalogReferenceIssues(rawAgentsDoc.agents.map(a => a.id === "yaojiayin" ? broken : a), rawBuffsDoc.teammates).length > 0, "deleting linked cinema1_res_reduction rejected")
    }
}
