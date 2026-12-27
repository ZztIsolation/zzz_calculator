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
import { storedEffectRuleText } from "../core/shared-combat.js"

const root = fileURLToPath(new URL("../", import.meta.url))
const catalog = await loadCalculatorContext(root)
const agent = catalog.agentsMap.get("qianxia")
const skills = catalog.agentSkillsMap.get("qianxia")
const signature = catalog.wEnginesMap.get("zzz_wiki_1826")
const fixture = JSON.parse(readFileSync(new URL("./fixtures/qianxia-source-values.json", import.meta.url), "utf8"))

const approx = (actual, expected, label = "value") => {
    assert.ok(
        Number.isFinite(actual) && Math.abs(actual - expected) <= 1e-8 * Math.max(1, Math.abs(expected)),
        `${label}: ${actual} != ${expected}`,
    )
}

const baseSkillLevels = { basic: 12, dodge: 12, assist: 12, special: 12, chain: 12 }
// Threading Song (zzz_wiki_1826) only declares teamBuff (no selfBuff); enable wEngine:zzz_wiki_1826.team
// so Qianxia's own damage reflects its 2-stack team dmgBonus (+25%) and atkPct (+10% outOfCombatAtk) at R1.
const defaultActiveBuffIds = [
    "agent:qianxia.corePassive",
    "agent:qianxia.additionalAbility",
    "agent:qianxia.skill.ether_veil_delusion_ensemble",
    "wEngine:zzz_wiki_1826.team",
]

function buildInput(overrides = {}) {
    const cinemaLevel = overrides.cinemaLevel ?? 0
    const base = {
        agentId: "qianxia",
        coreSkillLevel: "F",
        cinemaLevel,
        potentialLevel: 0,
        wEngineId: "zzz_wiki_1826",
        wEngineModificationLevel: 1,
        driveDiscs: [],
        combatBuffs: {
            activeBuffIds: [...defaultActiveBuffIds],
            runtimeInputs: {},
        },
        damage: {
            agentLevel: 60,
            skillLevelsByCategory: { ...baseSkillLevels },
            events: resolveDefaultCalculationConfig(agent.defaultCalculationConfig, cinemaLevel).events,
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
        skillRef: { agentSkillId: "qianxia", categoryId, moveId, rowId },
        ...extra,
    }
}

// 1. Catalog presence, visibility, recommendations, signature link, preserved teammate IDs & maintenance validation roundtrip
assert.ok(agent, "qianxia must exist in agents catalog")
assert.ok(skills, "qianxia must exist in agent skills catalog")
assert.ok(signature, "Threading Song (zzz_wiki_1826) must exist in w-engines catalog")
assert.ok(agent.hidden !== true, "qianxia must be visible in workbench and optimizer")
assert.equal(agent.specialty, "support", "qianxia specialty must be support")
assert.equal(agent.attribute, "physical", "qianxia attribute must be physical")
assert.equal(agent.images.portrait, "/assets/agents/qianxia-ee254274.webp", "qianxia portrait path must match generated webp asset")
assert.equal(agent.images.icon, undefined, "qianxia agent entry must not duplicate images.icon")
assert.equal(agent.defaultTeammates, undefined, "qianxia must not preset default teammates")
assert.equal(agent.skillGroups, undefined, "qianxia default combo objective omits skillGroups")
assert.equal(agent.preferredDriveDiscs.defaultTwoPieceSetIds, undefined, "qianxia should not preset extra 2pc drive disc restrictions")
assert.deepEqual(
    agent.preferredDriveDiscs.defaultSetIds,
    ["moonlight_lullaby"],
    "qianxia recommended 4pc sets follow support priority",
)
assert.equal(signature.relatedAgentId, "qianxia", "Threading Song (zzz_wiki_1826) must link relatedAgentId to qianxia")
for (const buff of agent.combatBuffs.cinemaBuffs ?? []) {
    assert.notEqual(buff.defaultChecked, true, `cinema ${buff.cinemaLevel} buff must not set defaultChecked: true`)
}

const qianxiaTeammateBuffIds = [
    "buff_j8kf2r9m4q",
    "buff_23620b7000",
    "buff_v6p3n8x2la",
    "qianxia.cinema_1.cat_gaze_def_reduction",
    "qianxia.cinema_2.aether_curtain_atk_pct",
    "qianxia.cinema_4.ultimate_team_dmg_bonus",
]
const qianxiaTeammateGroup = catalog.teammateCombatBuffGroups.find(group => group.id === "qianxia")
assert.ok(qianxiaTeammateGroup, "qianxia teammate group must remain in combat_buffs.json")
assert.deepEqual(
    qianxiaTeammateGroup.buffs.map(buff => buff.id),
    qianxiaTeammateBuffIds,
    "Existing Qianxia teammate buff IDs (including legacy hashed IDs) must remain intact",
)
assert.equal(qianxiaTeammateGroup.images.icon, agent.images.portrait, "Qianxia teammate icon must equal main agent portrait")
for (const buff of qianxiaTeammateGroup.buffs) {
    for (const effect of buff.effects) {
        assert.deepEqual(
            effect.requirement?.excludedAgentIds,
            ["qianxia"],
            `${buff.id}/${effect.id} must exclude qianxia as main agent`,
        )
    }
}

for (const [kind, item] of [["agents", agent], ["agentSkills", skills], ["w-engines", signature]]) {
    assert.deepEqual(validateMaintenanceItem(kind, item, catalog), { ok: true, errors: [] }, `${kind} validation`)
    const cleaned = cleanMaintenanceItem(kind, structuredClone(item), catalog)
    assert.deepEqual(validateMaintenanceItem(kind, cleaned, catalog), { ok: true, errors: [] }, `${kind} cleaned validation`)
}

// 2. Verify all 12 moves / 35 rows / 16 levels match pinned source fixture verbatim + calibrated HoYoWiki typos & unaligned notes
assert.equal(fixture.corePassiveScaling.length, 7, "fixture corePassiveScaling must cover levels 1..7")
assert.equal(fixture.hoYoWikiKnownTypos.length, 13, "fixture must record all 13 HoYoWiki substantial diffs/typos")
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
assert.equal(checkedMoves, 12, "Qianxia skill catalog must contain 12 moves")
assert.equal(checkedRows, 35, "Qianxia skill catalog must contain 35 rows")

const moveOf = (categoryId, moveId) => skills.categories
    .find(c => c.id === categoryId).moves
    .find(m => m.id === moveId)
const moveRow = (categoryId, moveId, rowId) => moveOf(categoryId, moveId).rows.find(r => r.id === rowId)

assert.equal(moveRow("basic", "basic_bad_cat_prowl", "damage").values[11], 417, "Bad Cat Prowl L12 uses Nanoka 417% over HoYoWiki flat 390%")
assert.equal(moveRow("assist", "assist_quick_wild_beat", "daze").values[5], 89.7, "Quick Assist daze L6 uses Nanoka 89.7% over wiki 59.7%")
assert.equal(moveRow("chain", "chain_dont_mess_with_cat", "damage").values[14], 1844.5, "Chain damage L15 uses Nanoka 1844.5% over wiki 1884.5%")
assert.equal(moveRow("chain", "ultimate_smash_everything", "damage").values[11], 4182, "Ultimate damage L12 is 4182%")
assert.doesNotMatch(
    moveOf("chain", "ultimate_smash_everything").description.zhCN,
    /\{CAL:/,
    "Ultimate description must replace client {CAL:...} placeholder with readable text",
)

// No move explicitly says "为追加攻击" in Qianxia's kit
for (const category of skills.categories) {
    for (const move of category.moves) {
        assert.equal((move.skillTags ?? []).includes("followUp"), false, `${move.id} must not carry followUp tag`)
    }
}

// 3. Core skill none..F 7-step scaling (ATK% additive panel nodes + atkBase + angelicAtkCap), ER base 1.0/s, & non-feedback
const coreExpected = [
    ["none", 0, 675, 525],
    ["A", 0.07, 675, 615],
    ["B", 0.07, 700, 705],
    ["C", 0.14, 700, 795],
    ["D", 0.14, 725, 885],
    ["E", 0.21, 725, 975],
    ["F", 0.21, 750, 1050],
]
for (const [coreLevel, coreAtkPct, agentAtkBase, angelicCap] of coreExpected) {
    // 3a. Non-ATK% W-Engine (Treasure Box zzz_wiki_217, atkBase 624, ER +50%)
    const nonSig = calc({
        coreSkillLevel: coreLevel,
        wEngineId: "zzz_wiki_217",
        combatBuffs: { activeBuffIds: ["agent:qianxia.corePassive"] },
        damage: { events: [skillEvent("chain", "ultimate_smash_everything")] },
    })
    const expectedNonSigOutAtk = Math.floor((agentAtkBase + 624) * (1 + coreAtkPct) + 1e-9)
    approx(nonSig.outOfCombat.panel.atk, expectedNonSigOutAtk, `Core ${coreLevel} ATK without ATK% W-Engine`)
    approx(nonSig.outOfCombat.panel.energyRegen, 1.0 * 1.5, `Core ${coreLevel} ER (+50% from Treasure Box, base 1.0/s)`)
    approx(
        nonSig.inCombat.panel.atk,
        expectedNonSigOutAtk + Math.min(expectedNonSigOutAtk * 0.3, angelicCap),
        `Core ${coreLevel} Angelic Harmony ATK cap=${angelicCap}`,
    )

    // 3b. Signature Threading Song (zzz_wiki_1826, atkBase 713, ER +60%) empty discs
    const withSig = calc({
        coreSkillLevel: coreLevel,
        combatBuffs: { activeBuffIds: ["agent:qianxia.corePassive"] },
        damage: { events: [skillEvent("chain", "ultimate_smash_everything")] },
    })
    const expectedSigOutAtk = Math.floor((agentAtkBase + 713) * (1 + coreAtkPct) + 1e-9)
    approx(withSig.outOfCombat.panel.atk, expectedSigOutAtk, `Core ${coreLevel} ATK with signature empty discs`)
    approx(withSig.outOfCombat.panel.energyRegen, 1.0 * 1.6, `Core ${coreLevel} ER with signature (+60%, base 1.0/s)`)
    approx(
        withSig.inCombat.panel.atk,
        expectedSigOutAtk + Math.min(expectedSigOutAtk * 0.3, angelicCap),
        `Core ${coreLevel} sig empty Angelic Harmony ATK`,
    )
}

// Hand-calculated out-of-combat ATK confirming Core F +21% atkPct adds to W-Engine / Drive Disc atkPct pool (never multiplicative)
{
    // Bashful Demon (zzz_wiki_215): atkBase 624, advancedStat atkPct +25%
    // base = 750 + 624 = 1374; total atkPct = 0.21 + 0.25 = 0.46; floor(1374 * 1.46) = floor(2006.04) = 2006
    const withAtkPctSig = calc({
        wEngineId: "zzz_wiki_215",
        combatBuffs: { activeBuffIds: [] },
        damage: { events: [] },
    })
    approx(withAtkPctSig.outOfCombat.panel.atk, 2006, "Core F +21% + Bashful Demon +25% ATK% = floor(1374 * 1.46) = 2006")

    // Core F + signature (base = 1463) + 2pc Hormone Punk (+10%) + slot 2 atkFlat (316) + slots 4/5/6 atkPct (+90%)
    // floor(1463 * (1 + 0.21 + 0.10 + 0.90) + 316) = floor(1463 * 2.21 + 316) = floor(3549.23) = 3549
    const fullAtkDiscs = [
        { setId: "hormone_punk", partition: 1, mainStat: { stat: "hpFlat", value: 2200 } },
        { setId: "hormone_punk", partition: 2, mainStat: { stat: "atkFlat", value: 316 } },
        { setId: "moonlight_lullaby", partition: 3, mainStat: { stat: "defFlat", value: 184 } },
        { setId: "moonlight_lullaby", partition: 4, mainStat: { stat: "atkPct", value: 30 } },
        { setId: "moonlight_lullaby", partition: 5, mainStat: { stat: "atkPct", value: 30 } },
        { setId: "moonlight_lullaby", partition: 6, mainStat: { stat: "atkPct", value: 30 } },
    ]
    const fullAtkRes = calc({ driveDiscs: fullAtkDiscs, combatBuffs: { activeBuffIds: [] }, damage: { events: [] } })
    approx(fullAtkRes.outOfCombat.panel.atk, 3549, "Core F + sig + 2pc ATK% + 4/5/6 ATK% = 3549")

    // ER base 1.0/s + sig +60% + slot 6 ER +60% + 2pc Moonlight Lullaby +20% = 2.4/s
    const erDiscs = [
        { setId: "moonlight_lullaby", partition: 1, mainStat: { stat: "hpFlat", value: 0 } },
        { setId: "moonlight_lullaby", partition: 6, mainStat: { stat: "energyRegen", value: 60 } },
    ]
    const erRes = calc({ driveDiscs: erDiscs, combatBuffs: { activeBuffIds: [] }, damage: { events: [] } })
    approx(erRes.outOfCombat.panel.energyRegen, 2.4, "ER = 1.0 * (1 + 0.60 + 0.60 + 0.20) = 2.4/s")
    const erSlot6Only = calc({
        driveDiscs: [{ setId: "none", partition: 6, mainStat: { stat: "energyRegen", value: 60 } }],
        combatBuffs: { activeBuffIds: [] },
        damage: { events: [] },
    })
    approx(erSlot6Only.outOfCombat.panel.energyRegen, 2.2, "ER = 1.0 * (1 + 0.60 + 0.60) = 2.2/s")
}

// 4. Angelic Harmony ATK cap (3500) & C6 ATK -> CRIT DMG cap (3500) boundaries + non-feedback of in-combat atkPct
for (const [flatBonus, expectedOutAtk, expectedAngelic, expectedC6CritDmg] of [
    [0, 1770, 531, 0.531],
    [1729, 3499, 1049.7, 1.0497],
    [1730, 3500, 1050, 1.05],
    [1830, 3600, 1050, 1.05],
]) {
    const disc = flatBonus > 0 ? [{ setId: "none", partition: 2, mainStat: { stat: "atkFlat", value: flatBonus } }] : []
    const c0 = calc({
        driveDiscs: disc,
        combatBuffs: { activeBuffIds: ["agent:qianxia.corePassive", "wEngine:zzz_wiki_1826.team"] },
        damage: { events: [skillEvent("chain", "ultimate_smash_everything")] },
    })
    approx(c0.outOfCombat.panel.atk, expectedOutAtk, `Boundary flat=${flatBonus} out-of-combat ATK`)
    // sig team +10% outOfCombatAtk must NOT feed back into Angelic Harmony
    approx(
        c0.inCombat.panel.atk,
        expectedOutAtk + expectedAngelic + expectedOutAtk * 0.10,
        `Boundary flat=${flatBonus} Angelic Harmony (${expectedAngelic}) + sig +10% (no feedback)`,
    )

    const c6 = calc({
        cinemaLevel: 6,
        driveDiscs: disc,
        combatBuffs: {
            activeBuffIds: ["agent:qianxia.corePassive", "agent:qianxia.cinema.2", "agent:qianxia.cinema.6", "wEngine:zzz_wiki_1826.team"],
        },
        damage: { events: [skillEvent("chain", "ultimate_smash_everything")] },
    })
    approx(
        c6.inCombat.panel.atk,
        expectedOutAtk + expectedAngelic + expectedOutAtk * 0.10 + expectedOutAtk * 0.10,
        `Boundary flat=${flatBonus} C2 + sig +20% total in-combat atkPct (no feedback)`,
    )
    approx(
        c6.inCombat.panel.critDmg,
        0.50 + expectedC6CritDmg,
        `Boundary flat=${flatBonus} C6 ATK->CRIT DMG (${expectedC6CritDmg}) must NOT feed back C2/sig atkPct`,
    )
}

// 5. Independent hand-calculated damage matrix: new C0 default combo & explicit Ultimate (stunned vs unstunned), C1 stacks, C2/C4/C6, sig R5
{
    const target = {
        defense: 952.8,
        levelCoefficient: 794,
        stunMultiplierPercent: 150,
        resistanceByElement: { physical: 20, ether: 20, fire: 0, ice: 0, electric: 0, wind: 0 },
    }
    const outAtk = 1770 // floor((750 + 713) * 1.21)
    const inAtkC0 = outAtk + 531 + 50 + 177 // 2528
    const inAtkC2 = inAtkC0 + 177 // 2705
    const critMultC0 = 1 + 0.05 * 0.50 // 1.025
    const critMultC6 = 1 + 1.0 * (0.50 + 1770 * 0.0003) // 2.031
    const defMult0 = 794 / (794 + 952.8)
    const defMultC1One = 794 / (794 + 952.8 * 0.93)
    const defMultC1Three = 794 / (794 + 952.8 * 0.79)
    const resMult0 = 0.80

    const explicitUltEvents = [skillEvent("chain", "ultimate_smash_everything", "damage", { stunned: true })]

    // New default combo: quick_chain_damage x1 (1588.3%) + normal photo trick damage x1 (1656.4%), non-stunned, no Cat's Gaze / synergy_damage
    const defaultRes = calc({
        target,
        damage: { target },
        includeWhiteBox: true,
    })
    assert.equal(defaultRes.damage.events.length, 2, "default objective has 2 events (quick_chain + photo trick damage)")
    assert.deepEqual(defaultRes.damage.events.map(ev => ev.id), ["qianxia_ex_bubblegum_quick_chain", "qianxia_ex_photo_trick_damage"])
    assert.deepEqual(defaultRes.damage.events.map(ev => ev.count), [1, 1], "default combo counts are 1 and 1")
    approx(defaultRes.inCombat.panel.atk, inAtkC0, "C0 empty sig in-combat ATK = 2528")
    for (let i = 0; i < 2; i++) {
        approx(defaultRes.damage.events[i].multipliers.stun, 1.0, `default event ${i} non-stunned stun mult = 1.0 (additional +30% stun bonus inactive)`)
        approx(defaultRes.damage.events[i].multipliers.dmg, 1.25, `default event ${i} dmg mult = 1.25 (Threading Song 2 stacks)`)
    }
    approx(defaultRes.damage.events[0].finalDamage, inAtkC0 * 15.883 * 1.25 * critMultC0 * defMult0 * resMult0 * 1.0, "Default quick_chain_damage L12 non-stun hand calc")
    approx(defaultRes.damage.events[1].finalDamage, inAtkC0 * 16.564 * 1.25 * critMultC0 * defMult0 * resMult0 * 1.0, "Default photo trick damage L12 non-stun hand calc")
    approx(defaultRes.damage.totalFinalDamage, inAtkC0 * 32.447 * 1.25 * critMultC0 * defMult0 * resMult0 * 1.0, "Default combo L12 total hand calc (3244.7% MV)")

    // Explicit Ultimate coverage (original stunned Ultimate hand-calc & whitebox assertions preserved)
    const ultRes = calc({
        target,
        damage: { target, events: explicitUltEvents },
        includeWhiteBox: true,
    })
    assert.equal(ultRes.damage.events.length, 1, "explicit Ultimate has exactly 1 event")
    approx(ultRes.damage.events[0].multipliers.stun, 1.80, "Explicit stunned Ultimate gets +30% additional stun mult bonus")
    approx(
        ultRes.damage.events[0].finalDamage,
        inAtkC0 * 41.82 * 1.25 * critMultC0 * defMult0 * resMult0 * 1.80,
        "Explicit Ultimate L12 at C0",
    )
    assert.ok(Array.isArray(ultRes.damage.whiteBoxRows) && ultRes.damage.whiteBoxRows.length > 0, "ultRes must include whiteBoxRows")
    const whiteSkillRow = ultRes.damage.whiteBoxRows.find(row => row.label === "技能倍率")
    assert.ok(whiteSkillRow, "whiteBoxRows must include 技能倍率")
    assert.match(whiteSkillRow.formula ?? "", /LV12/, "技能倍率 whitebox row should reference LV12")

    // Unstunned check: additional ability stunDmgMultiplierBonus (+30%) must NOT apply outside stun
    const unstunnedRes = calc({
        target,
        damage: { target, events: [skillEvent("chain", "ultimate_smash_everything", "damage", { stunned: false })] },
    })
    approx(unstunnedRes.damage.events[0].multipliers.stun, 1.0, "Unstunned Ultimate must NOT receive +30% stunDmgMultiplierBonus")
    approx(
        unstunnedRes.damage.events[0].finalDamage,
        inAtkC0 * 41.82 * 1.25 * critMultC0 * defMult0 * resMult0 * 1.0,
        "Unstunned Ultimate L12 at C0",
    )

    // C1 1 stack (-7% DEF) vs 3 stacks (-21% DEF)
    const c1One = calc({
        cinemaLevel: 1,
        target,
        combatBuffs: {
            activeBuffIds: [...defaultActiveBuffIds, "agent:qianxia.cinema.1"],
            runtimeInputs: { "agent:qianxia.cinema.1": { effects: { "qianxia-c1-cat-gaze-def-reduction": { stacks: 1 } } } },
        },
        damage: { target, events: explicitUltEvents },
    })
    approx(c1One.damage.events[0].multipliers.defense, defMultC1One, "C1 1 stack DEF reduction = 7%")
    const c1Three = calc({
        cinemaLevel: 1,
        target,
        combatBuffs: { activeBuffIds: [...defaultActiveBuffIds, "agent:qianxia.cinema.1"] },
        damage: { target, events: explicitUltEvents },
    })
    approx(c1Three.damage.events[0].multipliers.defense, defMultC1Three, "C1 default 3 stacks DEF reduction = 21%")

    // C6 full matrix: C1 (-21% DEF), C2 (+10% outOfCombatAtk), C4 (+18% dmgBonus), C6 (guaranteed crit + 53.1% critDmg)
    const c6Res = calc({
        cinemaLevel: 6,
        target,
        combatBuffs: {
            activeBuffIds: [
                ...defaultActiveBuffIds,
                "agent:qianxia.cinema.1",
                "agent:qianxia.cinema.2",
                "agent:qianxia.cinema.4",
                "agent:qianxia.cinema.6",
            ],
        },
        damage: { target, events: explicitUltEvents },
    })
    approx(c6Res.inCombat.panel.atk, inAtkC2, "C6 empty sig in-combat ATK = 2705")
    approx(c6Res.inCombat.panel.dmgBonus, 0.25 + 0.18, "C6 dmgBonus = 25% sig + 18% C4")
    approx(c6Res.damage.events[0].multipliers.crit, critMultC6, "C6 effective crit multiplier clamped to 100% crit rate")
    approx(
        c6Res.damage.events[0].finalDamage,
        inAtkC2 * 41.82 * 1.43 * critMultC6 * defMultC1Three * resMult0 * 1.80,
        "Explicit Ultimate L12 at C6",
    )

    // Signature Threading Song R5: 2 stacks * 20% = +40% dmgBonus, +16% outOfCombatAtk
    const r5Res = calc({
        wEngineModificationLevel: 5,
        target,
        combatBuffs: {
            activeBuffIds: [...defaultActiveBuffIds],
            wEngineTeamModificationLevels: { "wEngine:zzz_wiki_1826.team": 5 },
        },
        damage: { target, events: explicitUltEvents },
    })
    approx(r5Res.damage.events[0].multipliers.dmg, 1.40, "R5 Threading Song 2-stack team dmgBonus (+40%)")
    approx(r5Res.inCombat.panel.atk, outAtk + 531 + 50 + outAtk * 0.16, "R5 Threading Song 2-stack team atkPct (+16%)")
}

// 6. Anti-double-dip with Qianxia's existing teammate entry (all 6 effects carry excludedAgentIds: ["qianxia"])
{
    const selfIds = [
        ...defaultActiveBuffIds,
        "agent:qianxia.cinema.1",
        "agent:qianxia.cinema.2",
        "agent:qianxia.cinema.4",
        "agent:qianxia.cinema.6",
    ]
    const selfOnly = calc({ cinemaLevel: 6, combatBuffs: { activeBuffIds: selfIds } })
    const selfPlusTeammate = calc({
        cinemaLevel: 6,
        combatBuffs: { activeBuffIds: [...selfIds, ...qianxiaTeammateBuffIds] },
    })
    approx(selfPlusTeammate.inCombat.panel.atk, selfOnly.inCombat.panel.atk, "Qianxia main must not double-dip teammate ATK")
    approx(selfPlusTeammate.inCombat.panel.dmgBonus, selfOnly.inCombat.panel.dmgBonus, "Qianxia main must not double-dip teammate dmgBonus")
    approx(selfPlusTeammate.inCombat.panel.critDmg, selfOnly.inCombat.panel.critDmg, "Qianxia main must not double-dip critDmg")
    approx(selfPlusTeammate.damage.events[0].multipliers.stun, selfOnly.damage.events[0].multipliers.stun, "Qianxia main must not double-dip teammate stun mult bonus")
    approx(selfPlusTeammate.damage.events[0].multipliers.defense, selfOnly.damage.events[0].multipliers.defense, "Qianxia main must not double-dip teammate C1 DEF reduction")
    approx(selfPlusTeammate.damage.events[0].multipliers.dmg, selfOnly.damage.events[0].multipliers.dmg, "Qianxia main must not double-dip event dmg multiplier")
    approx(selfPlusTeammate.damage.events[0].multipliers.crit, selfOnly.damage.events[0].multipliers.crit, "Qianxia main must not double-dip event crit multiplier")
    approx(selfPlusTeammate.damage.totalFinalDamage, selfOnly.damage.totalFinalDamage, "Qianxia main must not double-dip own teammate buffs")

    // Another main agent (Zhu Yuan) still receives all 6 teammate buffs:
    // +1050 (core default 3500*30%), +30% stun mult, +50 (ether veil), -21% DEF (C1 3 stacks), +10% outOfCombatAtk (C2), +18% dmgBonus (C4).
    const zyEvent = {
        id: "zy_ult",
        kind: "direct",
        count: 1,
        stunned: true,
        critMode: "expected",
        skillRef: { agentSkillId: "zhu_yuan", categoryId: "chain", moveId: "ultimate_eradication_mode_max", rowId: "damage" },
    }
    const zyCalc = activeBuffIds => calculateInCombatPanel(catalog, {
        agentId: "zhu_yuan",
        coreSkillLevel: "F",
        cinemaLevel: 0,
        wEngineId: "zzz_wiki_211",
        driveDiscs: [],
        combatBuffs: { activeBuffIds, runtimeInputs: {} },
        damage: { agentLevel: 60, skillLevelsByCategory: { ...baseSkillLevels }, events: [zyEvent] },
    })
    const zyBase = zyCalc([])
    const zyWithQianxia = zyCalc(qianxiaTeammateBuffIds)
    const zyOutAtk = zyBase.outOfCombat.panel.atk
    approx(
        zyWithQianxia.inCombat.panel.atk - zyBase.inCombat.panel.atk,
        1050 + 50 + zyOutAtk * 0.10,
        "Zhu Yuan receives +1050 core ATK, +50 Ether Veil ATK, and +10% C2 ATK from Qianxia teammate",
    )
    approx(
        zyWithQianxia.inCombat.panel.dmgBonus - zyBase.inCombat.panel.dmgBonus,
        0.18,
        "Zhu Yuan receives +18% dmgBonus from Qianxia teammate C4",
    )
    approx(
        zyWithQianxia.damage.events[0].multipliers.stun - zyBase.damage.events[0].multipliers.stun,
        0.30,
        "Zhu Yuan receives +30% stunDmgMultiplierBonus from Qianxia teammate additional ability",
    )
    approx(
        zyWithQianxia.damage.events[0].multipliers.defense,
        794 / (794 + 952.8 * 0.79),
        "Zhu Yuan receives 21% DEF reduction from Qianxia teammate C1",
    )
}

// 7. Default calculation config resolution (0/1/2/4/6) & scoring paths consistency
{
    const expectedDefaultEvents = [
        { id: "qianxia_ex_bubblegum_quick_chain", moveId: "ex_special_bubblegum_bomb", rowId: "quick_chain_damage" },
        { id: "qianxia_ex_photo_trick_damage", moveId: "ex_special_photo_trick", rowId: "damage" },
    ]
    for (let cinema = 0; cinema <= 6; cinema++) {
        const resolved = resolveDefaultCalculationConfig(agent.defaultCalculationConfig, cinema)
        assert.equal(resolved.mode, "custom", `C${cinema} default mode must be custom`)
        assert.equal(resolved.name.zhCN, "0影轰炸快接特别拍照技巧", `C${cinema} default config name`)
        assert.equal(resolved.selectedEventId, "qianxia_ex_bubblegum_quick_chain", `C${cinema} selectedEventId`)
        assert.ok(resolved.events.some(ev => ev.id === resolved.selectedEventId), `C${cinema} selectedEventId must reference an existing event`)
        assert.equal(resolved.events.length, 2, `C${cinema} default config has exactly 2 events`)
        resolved.events.forEach((ev, idx) => {
            assert.equal(ev.id, expectedDefaultEvents[idx].id)
            assert.equal(ev.kind, "direct")
            assert.equal(ev.count, 1)
            assert.equal(ev.stunned, false)
            assert.equal(ev.critMode, "expected")
            assert.deepEqual(ev.skillRef, { agentSkillId: "qianxia", categoryId: "special", moveId: expectedDefaultEvents[idx].moveId, rowId: expectedDefaultEvents[idx].rowId })
        })
        assert.ok(resolved.events.every(ev => ev.skillRef.rowId !== "synergy_damage"), `C${cinema} default excludes team synergy_damage row`)
    }
    const cleanedAgent = cleanMaintenanceItem("agents", structuredClone(agent), catalog)
    assert.deepEqual(cleanedAgent.defaultCalculationConfig, agent.defaultCalculationConfig, "maintenance roundtrip preserves defaultCalculationConfig")
    assert.equal(cleanedAgent.verification.defaultObjective, agent.verification.defaultObjective, "maintenance roundtrip preserves verification.defaultObjective")
    assert.ok(agent.verification.defaultObjective.trim().length > 0)
}

const statIds = ["atkPct", "atkFlat", "physicalDmg", "penRatio", "penFlat", "critRate", "critDmg", "energyRegen"]
for (const [label, cinemaLevel, extraBuffs, fourSetId, withCorePassive] of [
    ["Default combo C0 Moonlight Lullaby (with Core)", 0, [], "moonlight_lullaby", true],
    ["Default combo C4 Astral Voice (with Core)", 4, ["agent:qianxia.cinema.1", "agent:qianxia.cinema.2", "agent:qianxia.cinema.4"], "zzz_wiki_1001", true],
    ["Default combo C6 Swing Jazz (with Core + C6 formula)", 6, ["agent:qianxia.cinema.1", "agent:qianxia.cinema.2", "agent:qianxia.cinema.4", "agent:qianxia.cinema.6"], "swing_jazz", true],
    ["Default combo C0 Moonlight Lullaby (no Core, dense-ready)", 0, [], "moonlight_lullaby", false],
]) {
    const activeBuffIds = [
        ...(withCorePassive ? ["agent:qianxia.corePassive"] : []),
        "agent:qianxia.additionalAbility",
        "agent:qianxia.skill.ether_veil_delusion_ensemble",
        "wEngine:zzz_wiki_1826.team",
        ...extraBuffs,
        `driveDisc4pc:${fourSetId}.team`,
    ]
    const payload = buildInput({
        cinemaLevel,
        combatBuffs: { activeBuffIds },
        damage: { events: resolveDefaultCalculationConfig(agent.defaultCalculationConfig, cinemaLevel).events },
    })
    const prepared = createInCombatPanelCalculator(catalog, payload)
    const values = [60, 316, 0, 0, 18, 16.8, 28.8, 60]
    const summary = new Map(statIds.map((stat, i) => [stat, values[i]]))
    const setIds = [fourSetId, "hormone_punk"]
    const setCounts = [4, 2]
    const sets = new Map([[fourSetId, 4], ["hormone_punk", 2]])
    const setIndexById = new Map([[fourSetId, 0], ["hormone_punk", 1]])
    const discs = [
        { partition: 1, setId: fourSetId, mainStat: { stat: "hpFlat", value: 0 }, subStats: [{ stat: "critRate", value: 16.8 }] },
        { partition: 2, setId: fourSetId, mainStat: { stat: "atkFlat", value: 316 }, subStats: [{ stat: "critDmg", value: 28.8 }] },
        { partition: 3, setId: fourSetId, mainStat: { stat: "defFlat", value: 0 }, subStats: [{ stat: "penFlat", value: 18 }] },
        { partition: 4, setId: fourSetId, mainStat: { stat: "atkPct", value: 30 } },
        { partition: 5, setId: "hormone_punk", mainStat: { stat: "atkPct", value: 30 } },
        { partition: 6, setId: "hormone_punk", mainStat: { stat: "energyRegen", value: 60 } },
    ]
    const normal = calculateInCombatPanel(catalog, { ...payload, driveDiscs: discs })
    if (cinemaLevel === 6) {
        // outAtk = floor(1463 * (1 + 0.21 + 0.10 + 0.60) + 316) = 3110; C6 critDmg = 3110 * 0.03 = 93.3%; total critDmg = 50% + 28.8% + 93.3% = 172.1%
        approx(normal.outOfCombat.panel.atk, 3110, `${label} out-of-combat ATK = 3110`)
        approx(normal.damage.events[0].multipliers.crit, 2.721, `${label} C6 guaranteed crit mult = 2.721`)
    }
    const truth = normal.damage.totalFinalDamage
    const white = calculateInCombatPanel(catalog, { ...payload, driveDiscs: discs, includeWhiteBox: true })
    approx(white.damage.totalFinalDamage, truth, `${label} whiteBox`)
    approx(prepared.calculate(discs).damage.totalFinalDamage, truth, `${label} prepared`)
    approx(prepared.scoreOnlyFromSummaryLegacy(summary, sets).finalDamage, truth, `${label} legacy`)
    approx(prepared.scoreOnlyFromSummary(summary, sets).finalDamage, truth, `${label} compiled`)
    approx(prepared.scoreOnlyFromIndexedSummary(values, statIds, setCounts, setIds, setIndexById).finalDamage, truth, `${label} indexed`)
    const dense = prepared.compileDensePanelScoreTarget({ statIds, setIds, setIndexById })
    if (cinemaLevel === 6) {
        // C6 pairs guaranteed crit with an out-of-combat ATK -> critDmg formula; dense safely declines paired dynamic windows.
        assert.equal(dense, null, `${label} dense compile returns null (paired C6 guaranteed-crit + ATK->CD formula)`)
    } else {
        assert.ok(dense, `${label} dense kernel compiles for monotone out-of-combat ATK formula`)
        approx(dense.scoreDense(values, setCounts).finalDamage, truth, `${label} dense`)
        const fixed = dense.compileForSetCounts(setCounts)
        approx(fixed.scoreScalar(values).finalDamage, truth, `${label} fixed`)
        approx(fixed.scoreObjectiveScalar(values).finalDamage, truth, `${label} objectiveScalar`)
        approx(fixed.scoreCombinedScalar(values).finalDamage, truth, `${label} combinedScalar`)
    }
}

// 8. Independent exhaustive Cartesian Top-10 oracle + browser runtime + Node Worker + minimums.atk=3500 threshold filter
function makeQianxiaInventory() {
    const set4 = "moonlight_lullaby"
    const set2 = "hormone_punk"
    const slotMains = {
        1: ["hpFlat", "hpFlat"],
        2: ["atkFlat", "atkFlat"],
        3: ["defFlat", "defFlat"],
        4: ["atkPct", "critDmg"],
        5: ["atkPct", "physicalDmg"],
        6: ["atkPct", "energyRegen"],
    }
    const maxMain = catalog.statRules.driveDisc.sRankMaxMainStat
    const discs = []
    let seq = 1
    for (let slot = 1; slot <= 6; slot++) {
        const setId = slot <= 4 ? set4 : set2
        for (let v = 0; v < 2; v++) {
            const main = slotMains[slot][v]
            discs.push({
                id: `qx_disc_${slot}_${v + 1}`,
                ownerId: "default",
                setId,
                partition: slot,
                rarity: "S",
                level: 15,
                maxLevel: 15,
                mainStat: { stat: main, value: maxMain[main] },
                subStats: [
                    { stat: main === "atkPct" ? "atkFlat" : "atkPct", value: main === "atkPct" ? 19 * (v + 1) : 6 * (v + 1) },
                    { stat: "critRate", value: 2.4 * (v + 1) },
                    { stat: main === "critDmg" ? "penFlat" : "critDmg", value: main === "critDmg" ? 9 * (v + 1) : 4.8 * (3 - v) },
                ],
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

const smallStore = makeQianxiaInventory()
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
        twoPieceSetIds: ["hormone_punk"],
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

// Minimum out-of-combat ATK=3500 threshold filter check (caps Core F Angelic Harmony +1050 ATK and C6 +105% CRIT DMG)
const cappedResult = optimizeDriveDiscs(catalog, smallStore, {
    ...smallReq,
    settings: {
        ...smallReq.settings,
        minimums: { atk: 3500 },
    },
})
assert.ok(
    cappedResult.results.length > 0 && cappedResult.results.length < oracle.length,
    "minimums.atk=3500 must filter test inventory non-trivially",
)
for (const entry of cappedResult.results) {
    const discs = Object.values(entry.driveDiscIdsBySlot).map(id => smallStore.driveDiscs.find(d => d.id === id))
    const panel = calculateInCombatPanel(catalog, { ...smallReq, driveDiscs: discs })
    assert.ok(panel.outOfCombat.panel.atk >= 3500, `Expected out-of-combat ATK >= 3500, got ${panel.outOfCombat.panel.atk}`)
    approx(
        panel.inCombat.panel.atk,
        panel.outOfCombat.panel.atk + 1050 + 50 + panel.outOfCombat.panel.atk * 0.10,
        "Passing ATK >= 3500 maxes Core F Angelic Harmony (+1050) on top of +50 Ether Veil and +10% sig ATK",
    )
}

// 9. PR #159 out-of-combat rounding + crit/expected displayDamage contract
{
    const sampleDiscs = [
        { setId: "moonlight_lullaby", partition: 1, mainStat: { stat: "hpFlat", value: 2200 }, subStats: [{ stat: "atkPct", value: 6 }] },
        { setId: "moonlight_lullaby", partition: 2, mainStat: { stat: "atkFlat", value: 316 }, subStats: [{ stat: "critRate", value: 4.8 }] },
        { setId: "moonlight_lullaby", partition: 3, mainStat: { stat: "defFlat", value: 184 }, subStats: [{ stat: "critDmg", value: 9.6 }] },
        { setId: "moonlight_lullaby", partition: 4, mainStat: { stat: "atkPct", value: 30 }, subStats: [{ stat: "critRate", value: 4.8 }] },
        { setId: "hormone_punk", partition: 5, mainStat: { stat: "atkPct", value: 30 }, subStats: [{ stat: "critDmg", value: 9.6 }] },
        { setId: "hormone_punk", partition: 6, mainStat: { stat: "energyRegen", value: 60 }, subStats: [{ stat: "atkFlat", value: 19 }] },
    ]
    const makeShot = critMode => calculateInCombatPanel(catalog, buildInput({
        driveDiscs: sampleDiscs,
        damage: {
            events: [skillEvent("chain", "ultimate_smash_everything", "damage", { critMode, stunned: true })],
        },
    }))
    const critRes = makeShot("crit")
    const expectedRes = makeShot("expected")
    assert.ok(Number.isInteger(critRes.outOfCombat.panel.atk), "Out-of-combat ATK must be integer-rounded per PR #159")
    assert.equal(
        critRes.damage.events[0].displaySingleDamage,
        Math.ceil(critRes.damage.events[0].singleDamage),
        "Crit mode must attach ceiled displaySingleDamage",
    )
    assert.equal(expectedRes.damage.events[0].displayDamage, undefined, "Expected mode must not attach deterministic displayDamage")
    assert.equal(expectedRes.damage.displayTotalDamage, undefined, "Expected mode must not attach deterministic displayTotalDamage")
}

console.log("Qianxia: 12 moves/35 rows source check, teammate icon & exclusions, Core none-F ATK%/ATK base & ER 1.0/s, Angelic Harmony/C6 3500 ATK caps, C0 unstunned/C1/C2/C4/C6 & Threading Song R1/R5 matrix, anti-double-dip & Zhu Yuan teammate check, PR #159 rounding, scoring paths (dense null with Core / compiled without), and exhaustive/Node Worker/minimums.atk=3500 passed")

// 10. 4C shared mechanism links, targeted C6 critRate non-pollution & pinned partial-coverage kernel limit fixture
{
    assert.equal(agent.combatBuffs.sharedMechanisms.length, 6)
    for (const id of qianxiaTeammateBuffIds) {
        const rawGroup = JSON.parse(readFileSync(new URL("../data/combat_buffs.json", import.meta.url), "utf8")).teammates.find(g => g.id === "qianxia")
        const rawBuff = rawGroup.buffs.find(b => b.id === id)
        assert.equal(rawBuff.mechanismRef.agentId, "qianxia", `${id} mechanismRef owner`)
        assert.deepEqual(rawBuff.effects, [], `${id} raw effects empty (linked)`)
        for (const effect of qianxiaTeammateGroup.buffs.find(b => b.id === id).effects) {
            assert.deepEqual(effect.requirement?.excludedAgentIds, ["qianxia"], `${id}/${effect.id} projected exclusion kept`)
        }
    }

    // Linked teammate core default 3500 -> 1050 and manual sourceValue preserved; C1 default stacks 3 preserved.
    const zyEvent = {
        id: "zy_4c", kind: "direct", count: 1, stunned: true, critMode: "expected",
        skillRef: { agentSkillId: "zhu_yuan", categoryId: "chain", moveId: "ultimate_eradication_mode_max", rowId: "damage" },
    }
    const zyBase = calcForZy([])
    const zyDefaultCore = calcForZy(["buff_j8kf2r9m4q"])
    approx(zyDefaultCore.inCombat.panel.atk - zyBase.inCombat.panel.atk, 1050, "Linked Qianxia team core default 3500 -> +1050")
    const zyManual = calculateInCombatPanel(catalog, {
        agentId: "zhu_yuan", coreSkillLevel: "F", wEngineId: "zzz_wiki_211", driveDiscs: [],
        combatBuffs: {
            activeBuffIds: ["buff_j8kf2r9m4q"],
            runtimeInputs: { buff_j8kf2r9m4q: { effects: { effect_d4n8q2lm: { sourceValue: 3499, sourceManual: true, coverage: 0.5 } } } },
        },
        damage: { agentLevel: 60, skillLevelsByCategory: { ...baseSkillLevels }, events: [zyEvent] },
    })
    approx(zyManual.inCombat.panel.atk - zyManual.outOfCombat.panel.atk, 1049.7 * 0.5, "Linked Qianxia team core manual 3499 & 50% coverage preserved")

    function calcForZy(activeBuffIds) {
        return calculateInCombatPanel(catalog, {
            agentId: "zhu_yuan", coreSkillLevel: "F", wEngineId: "zzz_wiki_211", driveDiscs: [],
            combatBuffs: { activeBuffIds, runtimeInputs: {} },
            damage: { agentLevel: 60, skillLevelsByCategory: { ...baseSkillLevels }, events: [zyEvent] },
        })
    }

    // C6 targeted guaranteed-crit state: explicit markers keep global panel critRate clean and match exact partial-coverage & min(p,q) overlap math.
    const c6Buff = agent.combatBuffs.cinemaBuffs.find(b => b.cinemaLevel === 6)
    const c6GuaranteedRule = c6Buff.effects.find(e => e.id === "qianxia-c6-guaranteed-crit")
    assert.equal(c6GuaranteedRule.guaranteedCrit, true, "Qianxia C6 guaranteed-crit rule must declare guaranteedCrit: true")
    assert.deepEqual(c6GuaranteedRule.pairedCritDmgEffectIds, ["qianxia-c6-atk-to-crit-dmg"], "Qianxia C6 guaranteed-crit rule must pair same-state critDmg rule")
    assert.match(storedEffectRuleText(c6GuaranteedRule, { effects: { "qianxia-c6-guaranteed-crit": { coverage: 0.5 } } }, c6Buff), /必定暴击.*覆盖率 0\.5/, "Guaranteed-crit rule summary renders 必定暴击 with coverage")

    const critLimit = JSON.parse(readFileSync(new URL("./fixtures/qianxia-c6-crit-coverage-limit.json", import.meta.url), "utf8"))
    assert.equal(critLimit.modelingStatus, "modeled-targeted-guaranteed-crit-state")
    const discs60 = [{ setId: "none", partition: 4, mainStat: { stat: "critRate", value: 55 } }]
    const ultEv = skillEvent("chain", "ultimate_smash_everything", "damage", { critMode: "expected" })
    const runC6Coverage = (p, q, extra = {}) => calc({
        cinemaLevel: 6,
        driveDiscs: extra.driveDiscs ?? discs60,
        combatBuffs: {
            activeBuffIds: extra.activeBuffIds ?? ["agent:qianxia.cinema.6"],
            runtimeInputs: {
                "agent:qianxia.cinema.6": {
                    effects: {
                        [critLimit.critRateEffectId]: { coverage: p },
                        [critLimit.critDmgEffectId]: { coverage: q, ...(extra.critDmgEnabled === false ? { enabled: false } : {}) },
                    },
                },
                ...(extra.runtimeInputs ?? {}),
            },
        },
        damage: { events: extra.events ?? [ultEv] },
        includeWhiteBox: Boolean(extra.includeWhiteBox),
    })

    // 10a. Four exact pure corner states for independent two-state mixture verification: (G, B) in {0,1} x {0,1}
    const corner00 = runC6Coverage(0, 0)
    const corner10 = runC6Coverage(1, 0)
    const corner01 = runC6Coverage(0, 1)
    const corner11 = runC6Coverage(1, 1)
    const baseOutAtkC6 = corner00.outOfCombat.panel.atk
    const fullB = Math.min(1.05, baseOutAtkC6 * 0.0003) // 1770 * 0.0003 = 0.531
    approx(corner00.inCombat.panel.critDmg, 0.50, "C6 corner (0,0) panel critDmg = base 50%")
    approx(corner11.inCombat.panel.critDmg, 0.50 + fullB, "C6 corner (1,1) panel critDmg = base + fullB")

    // 10b. Fixture cases: p=0/0.5/1 with q=1 -> effective critRate 60/80/100%, global panel critRate stays 60%
    for (const c of critLimit.cases) {
        assert.equal(c.matchesTheory, true, `fixture case cov=${c.coverage} must match theory`)
        const res = runC6Coverage(c.coverage, 1, { includeWhiteBox: true })
        approx(res.outOfCombat.panel.critRate, 0.6, `Q C6 out crit cov=${c.coverage}`)
        approx(res.inCombat.panel.critRate, 0.6, `Q C6 inCombat.panel.critRate unpolluted cov=${c.coverage}`)
        approx(res.damage.events[0].multipliers.critRate * 100, c.kernelCritRatePercent, `Q C6 effective crit rate cov=${c.coverage}`)
        approx(res.damage.events[0].multipliers.critRate * 100, c.theoreticalExpectedCritRatePercent, `Q C6 matches theory cov=${c.coverage}`)
        const expectedTwoStateDmg = c.coverage * corner11.damage.totalFinalDamage + (1 - c.coverage) * corner01.damage.totalFinalDamage
        approx(res.damage.totalFinalDamage, expectedTwoStateDmg, `Q C6 q=1 matches two-state mix cov=${c.coverage}`)

        // All scoring paths parity at cov=0/0.5/1
        const payload = buildInput({
            cinemaLevel: 6,
            combatBuffs: {
                activeBuffIds: ["agent:qianxia.cinema.6"],
                runtimeInputs: { "agent:qianxia.cinema.6": { effects: { [critLimit.critRateEffectId]: { coverage: c.coverage }, [critLimit.critDmgEffectId]: { coverage: 1 } } } },
            },
            damage: { events: [ultEv] },
        })
        const prepared = createInCombatPanelCalculator(catalog, payload)
        const normalWithDiscs = calculateInCombatPanel(catalog, { ...payload, driveDiscs: discs60 })
        const summaryMap = new Map([["critRate", 55]])
        approx(prepared.calculate(discs60).damage.totalFinalDamage, normalWithDiscs.damage.totalFinalDamage, `Q C6 prepared parity cov=${c.coverage}`)
        approx(prepared.scoreOnlyFromSummaryLegacy(summaryMap, new Map()).finalDamage, normalWithDiscs.damage.totalFinalDamage, `Q C6 legacy parity cov=${c.coverage}`)
        approx(prepared.scoreOnlyFromSummary(summaryMap, new Map()).finalDamage, normalWithDiscs.damage.totalFinalDamage, `Q C6 compiled parity cov=${c.coverage}`)
        approx(prepared.scoreOnlyFromIndexedSummary([55], ["critRate"], [], [], new Map()).finalDamage, normalWithDiscs.damage.totalFinalDamage, `Q C6 indexed parity cov=${c.coverage}`)
        assert.equal(prepared.compileDensePanelScoreTarget({ statIds: ["critRate"], setIds: [], setIndexById: new Map() }), null, `Q C6 with ATK->CD formula safely declines dense cov=${c.coverage}`)
    }
    assert.equal(critLimit.cases[1].theoreticalExpectedCritRatePercent, 80, "theoretical two-state half-coverage crit rate is 80%")
    assert.equal(critLimit.cases[1].kernelCritRatePercent, 80, "kernel half-coverage crit rate is now exact 80%")

    // 10c. Same-state extra critDmg overlap min(p, q): every (p, q) pair matches exact 4-region window mixture & preserves panel critDmg = base + q*B
    for (const oc of critLimit.overlapCases) {
        const p = oc.critRateCoverage
        const q = oc.critDmgCoverage
        const m = Math.min(p, q)
        assert.equal(m, oc.overlapCoverage, `overlap fixture p=${p}, q=${q}`)
        const res = runC6Coverage(p, q, { includeWhiteBox: true })
        approx(res.inCombat.panel.critRate, 0.6, `overlap p=${p}, q=${q} panel critRate stays 60%`)
        approx(res.inCombat.panel.critDmg, 0.50 + q * fullB, `overlap p=${p}, q=${q} panel critDmg stays base + q*B`)
        approx(res.damage.events[0].multipliers.critRate * 100, oc.expectedCritRatePercent, `overlap p=${p}, q=${q} effective critRate`)
        const exactWindowMix = m * corner11.damage.totalFinalDamage
            + (p - m) * corner10.damage.totalFinalDamage
            + (q - m) * corner01.damage.totalFinalDamage
            + (1 - p - q + m) * corner00.damage.totalFinalDamage
        approx(res.damage.totalFinalDamage, exactWindowMix, `overlap p=${p}, q=${q} damage equals exact window mixture`)

        // Compiled / legacy / indexed / whiteBox parity for every (p, q) pair
        const payload = buildInput({
            cinemaLevel: 6,
            combatBuffs: {
                activeBuffIds: ["agent:qianxia.cinema.6"],
                runtimeInputs: { "agent:qianxia.cinema.6": { effects: { [critLimit.critRateEffectId]: { coverage: p }, [critLimit.critDmgEffectId]: { coverage: q } } } },
            },
            damage: { events: [ultEv] },
        })
        const prepared = createInCombatPanelCalculator(catalog, payload)
        approx(prepared.scoreOnlyFromSummary(new Map([["critRate", 55]]), new Map()).finalDamage, exactWindowMix, `overlap p=${p}, q=${q} compiled parity`)
        approx(prepared.scoreOnlyFromSummaryLegacy(new Map([["critRate", 55]]), new Map()).finalDamage, exactWindowMix, `overlap p=${p}, q=${q} legacy parity`)
        approx(prepared.scoreOnlyFromIndexedSummary([55], ["critRate"], [], [], new Map()).finalDamage, exactWindowMix, `overlap p=${p}, q=${q} indexed parity`)
    }

    // Check p=q=0.5 specifically: whiteBox formula, sourceGroups separation (no false 110% cap warning), and disabled paired critDmg
    {
        const halfBothWb = runC6Coverage(0.5, 0.5, { includeWhiteBox: true })
        const critRow = halfBothWb.damage.events[0].whiteBoxRows.find(row => row.key === "crit.ordinary")
        assert.ok(critRow, "C6 p=q=0.5 whiteBox must contain crit.ordinary row")
        approx(critRow.value, 0.5 * corner11.damage.events[0].multipliers.crit + 0.5 * corner00.damage.events[0].multipliers.crit, "whiteBox crit row matches exact two-state crit multiplier")
        assert.match(critRow.formula ?? "", /基础暴击率 60%.*定向必暴覆盖 50%.*有效暴击率 80%.*同状态暴伤窗口重叠修正/, "whiteBox crit formula explains base CR + guaranteed coverage + overlap adjustment")
        const critRateGroup = critRow.sourceGroups.find(g => g.key === "critRate")
        const guaranteedGroup = critRow.sourceGroups.find(g => g.key === "guaranteedCritState")
        approx(critRateGroup.totalValue, 0.6, "whiteBox critRate group stays at base 60% without summing guaranteed-crit 50%")
        assert.equal(critRateGroup.note, undefined, "whiteBox critRate group must not show bogus 100% cap overflow at base 60%")
        assert.ok(guaranteedGroup && guaranteedGroup.items.some(i => i.displayValue === "50%"), "whiteBox lists 50% guaranteed-crit coverage separately")

        // Paired critDmg disabled -> panel critDmg stays 50%, effective critRate 80%, critMultiplier = 1 + 0.8 * 0.5 = 1.4
        const cdDisabled = runC6Coverage(0.5, 0.5, { critDmgEnabled: false })
        approx(cdDisabled.inCombat.panel.critDmg, 0.50, "Disabled paired critDmg leaves panel critDmg at base 50%")
        approx(cdDisabled.damage.events[0].multipliers.critRate, 0.8, "Disabled paired critDmg still yields 80% effective critRate")
        approx(cdDisabled.damage.events[0].multipliers.crit, 1 + 0.8 * 0.5, "Disabled paired critDmg yields critMult = 1.4")

        // When paired ATK->CD formula is disabled and core passive is off, dense & fixed-set kernels compile and match truth!
        const densePayload = buildInput({
            cinemaLevel: 6,
            combatBuffs: {
                activeBuffIds: ["agent:qianxia.cinema.6"],
                runtimeInputs: { "agent:qianxia.cinema.6": { effects: { [critLimit.critRateEffectId]: { coverage: 0.5 }, [critLimit.critDmgEffectId]: { enabled: false } } } },
            },
            damage: { events: [ultEv] },
        })
        const densePrep = createInCombatPanelCalculator(catalog, densePayload)
        const denseKernel = densePrep.compileDensePanelScoreTarget({ statIds: ["critRate"], setIds: [], setIndexById: new Map() })
        assert.ok(denseKernel, "Dense kernel compiles when guaranteedCrit has no out-of-combat formula")
        approx(denseKernel.scoreDense([55], []).finalDamage, cdDisabled.damage.totalFinalDamage, "Q C6 guaranteed-only dense parity")
        const fixedKernel = denseKernel.compileForSetCounts([])
        approx(fixedKernel.scoreScalar([55]).finalDamage, cdDisabled.damage.totalFinalDamage, "Q C6 guaranteed-only fixed scoreScalar parity")
        approx(fixedKernel.scoreObjectiveScalar([55]).finalDamage, cdDisabled.damage.totalFinalDamage, "Q C6 guaranteed-only fixed scoreObjectiveScalar parity")
        approx(fixedKernel.scoreCombinedScalar([55]).finalDamage, cdDisabled.damage.totalFinalDamage, "Q C6 guaranteed-only fixed scoreCombinedScalar parity")
    }

    // 10d. Base r=60% composed of global 40% + another ordinary skill-targeted +20% critRate bonus, plus ordinary "+100% critRate" non-guessing guard
    {
        const customCatalog = {
            ...catalog,
            combatBuffs: [
                ...catalog.combatBuffs,
                {
                    id: "test.ordinary_targeted_cr_20",
                    name: { zhCN: "普通定向暴击20%" },
                    scope: "inCombat",
                    effects: [{
                        id: "ord_cr_20",
                        type: "fixed",
                        stat: "critRate",
                        mode: "flat",
                        value: 20,
                        target: { kind: "skill", skillTargets: [{ kind: "skillType", skillType: "ultimate" }] },
                    }],
                },
                {
                    id: "test.ordinary_targeted_cr_100_unmarked",
                    name: { zhCN: "未标记+100普通暴击" },
                    scope: "inCombat",
                    effects: [{
                        id: "ord_cr_100",
                        type: "fixed",
                        stat: "critRate",
                        mode: "flat",
                        value: 100,
                        target: { kind: "skill", skillTargets: [{ kind: "skillType", skillType: "ultimate" }] },
                        coverage: { default: 1, min: 0, max: 1, step: 0.1 },
                    }],
                },
            ],
            combatBuffsMap: new Map([
                ...catalog.combatBuffsMap.entries(),
                ["test.ordinary_targeted_cr_20", {
                    id: "test.ordinary_targeted_cr_20",
                    name: { zhCN: "普通定向暴击20%" },
                    scope: "inCombat",
                    effects: [{
                        id: "ord_cr_20",
                        type: "fixed",
                        stat: "critRate",
                        mode: "flat",
                        value: 20,
                        target: { kind: "skill", skillTargets: [{ kind: "skillType", skillType: "ultimate" }] },
                    }],
                }],
                ["test.ordinary_targeted_cr_100_unmarked", {
                    id: "test.ordinary_targeted_cr_100_unmarked",
                    name: { zhCN: "未标记+100普通暴击" },
                    scope: "inCombat",
                    effects: [{
                        id: "ord_cr_100",
                        type: "fixed",
                        stat: "critRate",
                        mode: "flat",
                        value: 100,
                        target: { kind: "skill", skillTargets: [{ kind: "skillType", skillType: "ultimate" }] },
                        coverage: { default: 1, min: 0, max: 1, step: 0.1 },
                    }],
                }],
            ]),
        }
        const discs40 = [{ setId: "none", partition: 4, mainStat: { stat: "critRate", value: 35 } }] // 5% + 35% = 40% global
        for (const [p, expectedEff] of [[0, 0.6], [0.5, 0.8], [1, 1.0]]) {
            const r = calculateInCombatPanel(customCatalog, buildInput({
                cinemaLevel: 6,
                driveDiscs: discs40,
                combatBuffs: {
                    activeBuffIds: ["agent:qianxia.cinema.6", "test.ordinary_targeted_cr_20"],
                    runtimeInputs: { "agent:qianxia.cinema.6": { effects: { [critLimit.critRateEffectId]: { coverage: p }, [critLimit.critDmgEffectId]: { coverage: p } } } },
                },
                damage: { events: [ultEv] },
            }))
            approx(r.inCombat.panel.critRate, 0.4, `global 40% + targeted 20% leaves panel critRate at 40% (p=${p})`)
            approx(r.damage.events[0].multipliers.critRate, expectedEff, `global 40% + targeted 20% (r=60%) + guaranteed p=${p} -> ${expectedEff * 100}%`)
            // Matches exact two-state mix with r=60%
            const expectedCritMult = p * (1 + 0.50 + fullB) + (1 - p) * (1 + 0.6 * 0.50)
            approx(r.damage.events[0].multipliers.crit, expectedCritMult, `global 40% + targeted 20% + guaranteed p=q=${p} matches two-state mix`)
        }

        // Unmarked ordinary +100% critRate at coverage=0.5 with base 60% MUST stay linear (clamp(60% + 50%, 0, 100%) = 100%)
        const unmarked = calculateInCombatPanel(customCatalog, buildInput({
            cinemaLevel: 0,
            driveDiscs: discs60,
            combatBuffs: {
                activeBuffIds: ["test.ordinary_targeted_cr_100_unmarked"],
                runtimeInputs: { "test.ordinary_targeted_cr_100_unmarked": { effects: { ord_cr_100: { coverage: 0.5 } } } },
            },
            damage: { events: [ultEv] },
        }))
        approx(unmarked.damage.events[0].multipliers.critRate, 1.0, "Ordinary unmarked +100% critRate at cov=0.5 keeps general linear+clamp behavior (100%)")
    }

    // 10e. Explicit forced crit / nonCrit modes, anomaly, sharp & teammate isolation
    {
        for (const mode of ["crit", "nonCrit"]) {
            const evMode = skillEvent("chain", "ultimate_smash_everything", "damage", { critMode: mode })
            const m0 = runC6Coverage(0, 0.5, { events: [evMode] })
            const mHalf = runC6Coverage(0.5, 0.5, { events: [evMode] })
            const m1 = runC6Coverage(1, 0.5, { events: [evMode] })
            const expectedMult = mode === "crit" ? 1 + 0.50 + 0.5 * fullB : 1
            approx(m0.damage.events[0].multipliers.crit, expectedMult, `forced ${mode} p=0`)
            approx(mHalf.damage.events[0].multipliers.crit, expectedMult, `forced ${mode} p=0.5 unchanged by guaranteed crit`)
            approx(m1.damage.events[0].multipliers.crit, expectedMult, `forced ${mode} p=1 unchanged by guaranteed crit`)
            approx(mHalf.damage.totalFinalDamage, m0.damage.totalFinalDamage, `forced ${mode} finalDamage invariant to p`)
        }

        // Anomaly (attribute assault & disorder) completely unaffected by Qianxia C6 guaranteed crit
        const anomEvents = [
            { id: "qx_assault", kind: "anomaly", settlementType: "attribute", anomalyEffect: "assault", damageElement: "physical", count: 1, stunned: true },
            { id: "qx_disorder", kind: "anomaly", settlementType: "disorder", anomalyEffect: "burn", disorderType: "normal", damageElement: "fire", elapsedSeconds: 4, count: 1, stunned: true },
        ]
        const anomBase = calc({ cinemaLevel: 6, driveDiscs: discs60, combatBuffs: { activeBuffIds: [] }, damage: { events: anomEvents } })
        const anomC6Half = runC6Coverage(0.5, 0.5, { events: anomEvents })
        approx(anomC6Half.damage.events[0].finalDamage, anomBase.damage.events[0].finalDamage, "Attribute anomaly unaffected by C6 guaranteed crit")
        approx(anomC6Half.damage.events[1].finalDamage, anomBase.damage.events[1].finalDamage, "Disorder unaffected by C6 guaranteed crit")

        // Synthetic sharp event unaffected by guaranteedCrit: true
        const sharpCatalog = {
            ...catalog,
            combatBuffs: [...catalog.combatBuffs, {
                id: "test.sharp_gc",
                name: { zhCN: "锐化不吃定向必暴测试" },
                scope: "inCombat",
                effects: [{
                    id: "sharp_gc_rule",
                    type: "fixed",
                    stat: "critRate",
                    mode: "flat",
                    value: 100,
                    guaranteedCrit: true,
                    target: { kind: "skill", skillTargets: [{ kind: "skillType", skillType: "basic" }] },
                    coverage: { default: 0.5, min: 0, max: 1, step: 0.1 },
                }],
            }],
        }
        sharpCatalog.combatBuffsMap = new Map(sharpCatalog.combatBuffs.map(b => [b.id, b]))
        const sbMove = catalog.agentSkillsMap.get("sunbringer").categories.find(c => c.id === "basic").moves[0]
        const sbEvent = { id: "sb_sharp_gc", kind: "sharp", damageElement: "fire", count: 1, stunned: true, critMode: "expected", skillRef: { agentSkillId: "sunbringer", categoryId: "basic", moveId: sbMove.id, rowId: sbMove.rows[0].id } }
        const sbWithout = calculateInCombatPanel(sharpCatalog, { agentId: "sunbringer", coreSkillLevel: "F", cinemaLevel: 0, wEngineId: "zzz_wiki_2330", driveDiscs: [], combatBuffs: { activeBuffIds: [] }, damage: { agentLevel: 60, skillLevelsByCategory: { ...baseSkillLevels }, events: [sbEvent] } })
        const sbWith = calculateInCombatPanel(sharpCatalog, { agentId: "sunbringer", coreSkillLevel: "F", cinemaLevel: 0, wEngineId: "zzz_wiki_2330", driveDiscs: [], combatBuffs: { activeBuffIds: ["test.sharp_gc"] }, damage: { agentLevel: 60, skillLevelsByCategory: { ...baseSkillLevels }, events: [sbEvent] } })
        approx(sbWith.damage.totalFinalDamage, sbWithout.damage.totalFinalDamage, "Sharp damage event must not be altered by guaranteedCrit state")
    }

    // 10f. Sheer damage event + static paired critDmg: normal, whiteBox, compiled, dense, fixed kernels & exact-super-bound Top-10 / Worker parity
    {
        const sheerBuff = {
            id: "test.sheer_guaranteed_crit",
            name: { zhCN: "贯穿定向必暴状态测试" },
            scope: "inCombat",
            effects: [
                {
                    id: "sheer_gc",
                    type: "fixed",
                    stat: "critRate",
                    mode: "flat",
                    value: 100,
                    guaranteedCrit: true,
                    pairedCritDmgEffectIds: ["sheer_gc_cd"],
                    target: { kind: "skill", skillTargets: [{ kind: "skillType", skillType: "ultimate" }] },
                    coverage: { default: 1, min: 0, max: 1, step: 0.1 },
                },
                {
                    id: "sheer_gc_cd",
                    type: "fixed",
                    stat: "critDmg",
                    mode: "flat",
                    value: 80,
                    target: { kind: "default" },
                    coverage: { default: 1, min: 0, max: 1, step: 0.1 },
                },
            ],
        }
        const sheerOrdCrBuff = {
            id: "test.sheer_ord_cr",
            name: { zhCN: "贯穿普通定向暴击测试" },
            scope: "inCombat",
            effects: [{
                id: "sheer_ord_cr_20",
                type: "fixed",
                stat: "critRate",
                mode: "flat",
                value: 20,
                target: { kind: "skill", skillTargets: [{ kind: "skillType", skillType: "ultimate" }] },
            }],
        }
        const sheerCatalog = {
            ...catalog,
            combatBuffs: [...catalog.combatBuffs, sheerBuff, sheerOrdCrBuff],
            combatBuffsMap: new Map([...catalog.combatBuffsMap.entries(), [sheerBuff.id, sheerBuff], [sheerOrdCrBuff.id, sheerOrdCrBuff]]),
        }
        const yxMove = catalog.agentSkillsMap.get("yixuan").categories.find(c => c.id === "chain").moves.find(m => m.skillType === "ultimate")
        const yxSheerEv = {
            id: "yx_sheer_gc",
            kind: "sheer",
            damageElement: "ether",
            count: 1,
            stunned: true,
            critMode: "expected",
            skillRef: { agentSkillId: "yixuan", categoryId: "chain", moveId: yxMove.id, rowId: yxMove.rows.find(r => r.kind === "damageMultiplier").id },
        }
        // Yixuan core F base critRate = 19.4% (5% + 14.4%); add 20.6% disc + 20% ordinary targeted -> base r = 60%
        const yxDiscs = [{ setId: "none", partition: 4, mainStat: { stat: "critRate", value: 20.6 } }]
        const makeYxReq = (p, q) => ({
            agentId: "yixuan",
            coreSkillLevel: "F",
            cinemaLevel: 0,
            wEngineId: "zzz_wiki_211",
            driveDiscs: yxDiscs,
            combatBuffs: {
                activeBuffIds: [sheerBuff.id, sheerOrdCrBuff.id],
                runtimeInputs: { [sheerBuff.id]: { effects: { sheer_gc: { coverage: p }, sheer_gc_cd: { coverage: q } } } },
            },
            damage: { agentLevel: 60, skillLevelsByCategory: { ...baseSkillLevels }, events: [yxSheerEv] },
        })
        const yx00 = calculateInCombatPanel(sheerCatalog, makeYxReq(0, 0))
        const yx11 = calculateInCombatPanel(sheerCatalog, makeYxReq(1, 1))
        const yxHalf = calculateInCombatPanel(sheerCatalog, { ...makeYxReq(0.5, 0.5), includeWhiteBox: true })
        approx(yxHalf.inCombat.panel.critRate, 0.4, "Sheer base panel critRate stays 40%")
        approx(yxHalf.damage.events[0].multipliers.critRate, 0.8, "Sheer r=60% (40%+20%) + p=0.5 -> 80%")
        approx(yxHalf.damage.totalFinalDamage, 0.5 * yx11.damage.totalFinalDamage + 0.5 * yx00.damage.totalFinalDamage, "Sheer p=q=0.5 equals two-state mixed damage")

        // Verify sheer dense + fixed-set objectiveScalar / combinedScalar / scoreScalar parity!
        const yxPrep = createInCombatPanelCalculator(sheerCatalog, { ...makeYxReq(0.5, 0.5), driveDiscs: [] })
        const yxTruth = yxHalf.damage.totalFinalDamage
        approx(yxPrep.scoreOnlyFromSummary(new Map([["critRate", 20.6]]), new Map()).finalDamage, yxTruth, "Sheer compiled parity")
        approx(yxPrep.scoreOnlyFromSummaryLegacy(new Map([["critRate", 20.6]]), new Map()).finalDamage, yxTruth, "Sheer legacy parity")
        approx(yxPrep.scoreOnlyFromIndexedSummary([20.6], ["critRate"], [], [], new Map()).finalDamage, yxTruth, "Sheer indexed parity")
        const yxDense = yxPrep.compileDensePanelScoreTarget({ statIds: ["critRate"], setIds: [], setIndexById: new Map() })
        assert.ok(yxDense, "Sheer static guaranteedCrit + paired critDmg compiles dense kernel")
        approx(yxDense.scoreDense([20.6], []).finalDamage, yxTruth, "Sheer dense parity")
        const yxFixed = yxDense.compileForSetCounts([])
        approx(yxFixed.scoreScalar([20.6]).finalDamage, yxTruth, "Sheer fixed scoreScalar parity")
        approx(yxFixed.scoreObjectiveScalar([20.6]).finalDamage, yxTruth, "Sheer fixed scoreObjectiveScalar parity")
        approx(yxFixed.scoreCombinedScalar([20.6]).finalDamage, yxTruth, "Sheer fixed scoreCombinedScalar parity")
    }

    // 10g. Exhaustive Cartesian Top-10 vs sync exact-super-bound, browser-core runtime & Node Worker for Qianxia C6 at p=q=0.5 AND synthetic dense-enabled direct guaranteedCrit+pairedCD!
    for (const [label, qCov] of [["Qianxia C6 p=q=0.5", 0.5], ["Qianxia C6 p=0.5, q=1", 1]]) {
        const c6OptReq = {
            ...buildInput({
                cinemaLevel: 6,
                combatBuffs: {
                    activeBuffIds: [...defaultActiveBuffIds, "agent:qianxia.cinema.1", "agent:qianxia.cinema.2", "agent:qianxia.cinema.4", "agent:qianxia.cinema.6", "driveDisc4pc:moonlight_lullaby.team"],
                    runtimeInputs: { "agent:qianxia.cinema.6": { effects: { [critLimit.critRateEffectId]: { coverage: 0.5 }, [critLimit.critDmgEffectId]: { coverage: qCov } } } },
                },
            }),
            settings: {
                algorithm: "exact-super-bound",
                enableUpperBoundPruning: true,
                fourPieceSetIds: ["moonlight_lullaby"],
                twoPieceSetIds: ["hormone_punk"],
                mainStatLimits: agent.preferredDriveDiscs.mainStatLimits,
                topN: 10,
            },
        }
        const c6Oracle = []
        function enumC6(chosen) {
            if (chosen.length === 6) {
                c6Oracle.push({
                    ids: chosen.map(d => d.id),
                    score: calculateInCombatPanel(catalog, { ...c6OptReq, driveDiscs: chosen }).damage.totalFinalDamage,
                })
                return
            }
            for (const d of buckets[chosen.length]) enumC6([...chosen, d])
        }
        enumC6([])
        c6Oracle.sort((a, b) => b.score - a.score || a.ids.join("|").localeCompare(b.ids.join("|")))
        const checkC6Oracle = (result, tag) => {
            assert.equal(result.results.length, 10, `${label} ${tag}: Top 10 length`)
            result.results.forEach((entry, idx) => {
                assert.deepEqual(Object.values(entry.driveDiscIdsBySlot), c6Oracle[idx].ids, `${label} ${tag}: rank ${idx + 1} ids`)
                approx(entry.score, c6Oracle[idx].score, `${label} ${tag}: rank ${idx + 1} score`)
            })
        }
        checkC6Oracle(optimizeDriveDiscs(catalog, smallStore, c6OptReq), "sync exact-super-bound")
        checkC6Oracle(await createDriveDiscOptimizerRuntime().optimizeDriveDiscsAsync(catalog, smallStore, c6OptReq), "browser-core runtime")
        checkC6Oracle(
            await optimizeDriveDiscsAsync(catalog, smallStore, {
                ...c6OptReq,
                settings: { ...c6OptReq.settings, algorithm: "exact-super-bound-parallel", workerCount: 2 },
            }),
            "node worker parallel",
        )
    }

    // 10h. Dense-enabled & super-bound-pruned direct guaranteed-crit + static paired critDmg Top-10 oracle parity (verifies upper-bound pruning safety!)
    {
        const staticGcBuff = {
            id: "test.direct_static_gc",
            name: { zhCN: "直伤静态定向必暴+暴伤" },
            scope: "inCombat",
            effects: [
                {
                    id: "direct_gc",
                    type: "fixed",
                    stat: "critRate",
                    mode: "flat",
                    value: 100,
                    guaranteedCrit: true,
                    pairedCritDmgEffectIds: ["direct_gc_cd"],
                    target: { kind: "skill", skillTargets: [{ kind: "skillType", skillType: "ultimate" }] },
                    coverage: { default: 0.5, min: 0, max: 1, step: 0.1 },
                },
                {
                    id: "direct_gc_cd",
                    type: "fixed",
                    stat: "critDmg",
                    mode: "flat",
                    value: 80,
                    target: { kind: "default" },
                    coverage: { default: 0.5, min: 0, max: 1, step: 0.1 },
                },
            ],
        }
        const staticGcCatalog = {
            ...catalog,
            combatBuffs: [...catalog.combatBuffs, staticGcBuff],
            combatBuffsMap: new Map([...catalog.combatBuffsMap.entries(), [staticGcBuff.id, staticGcBuff]]),
        }
        const staticGcReq = {
            ...buildInput({
                cinemaLevel: 0,
                combatBuffs: {
                    activeBuffIds: [staticGcBuff.id, "driveDisc4pc:moonlight_lullaby.team"],
                    runtimeInputs: { [staticGcBuff.id]: { effects: { direct_gc: { coverage: 0.5 }, direct_gc_cd: { coverage: 0.5 } } } },
                },
            }),
            settings: {
                algorithm: "exact-super-bound",
                enableUpperBoundPruning: true,
                fourPieceSetIds: ["moonlight_lullaby"],
                twoPieceSetIds: ["hormone_punk"],
                mainStatLimits: agent.preferredDriveDiscs.mainStatLimits,
                topN: 10,
            },
        }
        const staticPrep = createInCombatPanelCalculator(staticGcCatalog, staticGcReq)
        const staticMeta = staticPrep.optimizerStatMetadata()
        assert.equal(staticMeta.safeForSuperBound, true, "Static guaranteedCrit + positive paired critDmg remains safeForSuperBound")
        const staticDense = staticPrep.compileDensePanelScoreTarget({
            statIds,
            setIds: ["moonlight_lullaby", "hormone_punk"],
            setIndexById: new Map([["moonlight_lullaby", 0], ["hormone_punk", 1]]),
        })
        assert.ok(staticDense, "Static guaranteedCrit + positive paired critDmg compiles dense kernel")
        const staticFixed = staticDense.compileForSetCounts([4, 2])
        const sampleVals = [60, 316, 0, 0, 18, 16.8, 28.8, 60]
        const sampleDiscs = [
            { partition: 1, setId: "moonlight_lullaby", mainStat: { stat: "hpFlat", value: 0 }, subStats: [{ stat: "critRate", value: 16.8 }] },
            { partition: 2, setId: "moonlight_lullaby", mainStat: { stat: "atkFlat", value: 316 }, subStats: [{ stat: "critDmg", value: 28.8 }] },
            { partition: 3, setId: "moonlight_lullaby", mainStat: { stat: "defFlat", value: 0 }, subStats: [{ stat: "penFlat", value: 18 }] },
            { partition: 4, setId: "moonlight_lullaby", mainStat: { stat: "atkPct", value: 30 } },
            { partition: 5, setId: "hormone_punk", mainStat: { stat: "atkPct", value: 30 } },
            { partition: 6, setId: "hormone_punk", mainStat: { stat: "energyRegen", value: 60 } },
        ]
        const staticTruth = calculateInCombatPanel(staticGcCatalog, { ...staticGcReq, driveDiscs: sampleDiscs }).damage.totalFinalDamage
        approx(staticDense.scoreDense(sampleVals, [4, 2]).finalDamage, staticTruth, "Static guaranteedCrit+pairedCD dense parity")
        approx(staticFixed.scoreScalar(sampleVals).finalDamage, staticTruth, "Static guaranteedCrit+pairedCD fixed scoreScalar parity")
        approx(staticFixed.scoreObjectiveScalar(sampleVals).finalDamage, staticTruth, "Static guaranteedCrit+pairedCD fixed scoreObjectiveScalar parity")
        approx(staticFixed.scoreCombinedScalar(sampleVals).finalDamage, staticTruth, "Static guaranteedCrit+pairedCD fixed scoreCombinedScalar parity")

        const staticOracle = []
        function enumStatic(chosen) {
            if (chosen.length === 6) {
                staticOracle.push({
                    ids: chosen.map(d => d.id),
                    score: calculateInCombatPanel(staticGcCatalog, { ...staticGcReq, driveDiscs: chosen }).damage.totalFinalDamage,
                })
                return
            }
            for (const d of buckets[chosen.length]) enumStatic([...chosen, d])
        }
        enumStatic([])
        staticOracle.sort((a, b) => b.score - a.score || a.ids.join("|").localeCompare(b.ids.join("|")))
        const checkStatic = (res, tag) => {
            assert.equal(res.results.length, 10, `static GC ${tag}: Top 10 length`)
            res.results.forEach((entry, idx) => {
                assert.deepEqual(Object.values(entry.driveDiscIdsBySlot), staticOracle[idx].ids, `static GC ${tag}: rank ${idx + 1} ids`)
                approx(entry.score, staticOracle[idx].score, `static GC ${tag}: rank ${idx + 1} score`)
            })
        }
        checkStatic(optimizeDriveDiscs(staticGcCatalog, smallStore, staticGcReq), "sync exact-super-bound")
        checkStatic(await createDriveDiscOptimizerRuntime().optimizeDriveDiscsAsync(staticGcCatalog, smallStore, staticGcReq), "browser-core runtime")
        checkStatic(
            await optimizeDriveDiscsAsync(staticGcCatalog, smallStore, {
                ...staticGcReq,
                settings: { ...staticGcReq.settings, algorithm: "exact-super-bound-parallel", workerCount: 2 },
            }),
            "node worker parallel",
        )
    }
}
