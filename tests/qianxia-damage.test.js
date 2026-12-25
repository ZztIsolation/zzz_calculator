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
assert.equal(agent.skillGroups, undefined, "qianxia default single-Ultimate objective omits skillGroups")
assert.equal(agent.preferredDriveDiscs.defaultTwoPieceSetIds, undefined, "qianxia should not preset extra 2pc drive disc restrictions")
assert.deepEqual(
    agent.preferredDriveDiscs.defaultSetIds,
    ["moonlight_lullaby", "zzz_wiki_1001", "swing_jazz"],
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

// 5. Independent hand-calculated damage matrix: C0 default Ultimate (stunned vs unstunned), C1 stacks, C2/C4/C6, sig R5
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

    // Default calculation config: 0影单次失衡终结技 (4182% at Lv12)
    const defaultRes = calc({
        target,
        damage: { target },
        includeWhiteBox: true,
    })
    assert.equal(defaultRes.damage.events.length, 1, "default objective has exactly 1 event")
    approx(defaultRes.inCombat.panel.atk, inAtkC0, "C0 empty sig in-combat ATK = 2528")
    approx(defaultRes.damage.events[0].multipliers.stun, 1.80, "Default stunned Ultimate gets +30% additional stun mult bonus")
    approx(
        defaultRes.damage.events[0].finalDamage,
        inAtkC0 * 41.82 * 1.25 * critMultC0 * defMult0 * resMult0 * 1.80,
        "Default Ultimate L12 at C0",
    )
    assert.ok(Array.isArray(defaultRes.damage.whiteBoxRows) && defaultRes.damage.whiteBoxRows.length > 0, "defaultRes must include whiteBoxRows")
    const whiteSkillRow = defaultRes.damage.whiteBoxRows.find(row => row.label === "技能倍率")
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
        damage: { target },
    })
    approx(c1One.damage.events[0].multipliers.defense, defMultC1One, "C1 1 stack DEF reduction = 7%")
    const c1Three = calc({
        cinemaLevel: 1,
        target,
        combatBuffs: { activeBuffIds: [...defaultActiveBuffIds, "agent:qianxia.cinema.1"] },
        damage: { target },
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
        damage: { target },
    })
    approx(c6Res.inCombat.panel.atk, inAtkC2, "C6 empty sig in-combat ATK = 2705")
    approx(c6Res.inCombat.panel.dmgBonus, 0.25 + 0.18, "C6 dmgBonus = 25% sig + 18% C4")
    approx(c6Res.damage.events[0].multipliers.crit, critMultC6, "C6 effective crit multiplier clamped to 100% crit rate")
    approx(
        c6Res.damage.events[0].finalDamage,
        inAtkC2 * 41.82 * 1.43 * critMultC6 * defMultC1Three * resMult0 * 1.80,
        "Default Ultimate L12 at C6",
    )

    // Signature Threading Song R5: 2 stacks * 20% = +40% dmgBonus, +16% outOfCombatAtk
    const r5Res = calc({
        wEngineModificationLevel: 5,
        target,
        combatBuffs: {
            activeBuffIds: [...defaultActiveBuffIds],
            wEngineTeamModificationLevels: { "wEngine:zzz_wiki_1826.team": 5 },
        },
        damage: { target },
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
for (const cinema of [0, 1, 2, 4, 6]) {
    const resolved = resolveDefaultCalculationConfig(agent.defaultCalculationConfig, cinema)
    assert.equal(resolved.mode, "single", `C${cinema} default mode must be single`)
    assert.equal(resolved.name.zhCN, "0影单次失衡终结技", `C${cinema} default config name`)
    assert.equal(resolved.events.length, 1, `C${cinema} default config has exactly 1 event`)
    assert.equal(resolved.events[0].skillRef.moveId, "ultimate_smash_everything", `C${cinema} default event is Ultimate`)
}

const statIds = ["atkPct", "atkFlat", "physicalDmg", "penRatio", "penFlat", "critRate", "critDmg", "energyRegen"]
for (const [label, cinemaLevel, extraBuffs, fourSetId, withCorePassive] of [
    ["Ultimate C0 Moonlight Lullaby (with Core)", 0, [], "moonlight_lullaby", true],
    ["Ultimate C4 Astral Voice (with Core)", 4, ["agent:qianxia.cinema.1", "agent:qianxia.cinema.2", "agent:qianxia.cinema.4"], "zzz_wiki_1001", true],
    ["Ultimate C6 Swing Jazz (with Core + C6 formula)", 6, ["agent:qianxia.cinema.1", "agent:qianxia.cinema.2", "agent:qianxia.cinema.4", "agent:qianxia.cinema.6"], "swing_jazz", true],
    ["Ultimate C0 Moonlight Lullaby (no Core, dense-ready)", 0, [], "moonlight_lullaby", false],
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
    if (withCorePassive) {
        // Angelic Harmony is an out-of-combat ATK -> atkFlat formula (and C6 adds ATK -> critDmg);
        // neither is supported by the dense kernel, so dense declines and optimizer falls back to compiled scoring.
        assert.equal(dense, null, `${label} dense compile returns null (out-of-combat ATK formula)`)
    } else {
        assert.ok(dense, `${label} dense kernel must compile when out-of-combat ATK formulas are off`)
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

    // C6 targeted critRate: global panel critRate stays at base 60%, fixture pins half-coverage limitation.
    const critLimit = JSON.parse(readFileSync(new URL("./fixtures/qianxia-c6-crit-coverage-limit.json", import.meta.url), "utf8"))
    const discs60 = [{ setId: "none", partition: 4, mainStat: { stat: "critRate", value: 55 } }]
    for (const c of critLimit.cases) {
        const res = calc({
            cinemaLevel: 6,
            driveDiscs: discs60,
            combatBuffs: {
                activeBuffIds: ["agent:qianxia.cinema.6"],
                runtimeInputs: { "agent:qianxia.cinema.6": { effects: { [critLimit.critRateEffectId]: { coverage: c.coverage }, [critLimit.critDmgEffectId]: { coverage: 1 } } } },
            },
            damage: { events: [skillEvent("chain", "ultimate_smash_everything", "damage", { critMode: "expected" })] },
        })
        approx(res.outOfCombat.panel.critRate, 0.6, `Q C6 out crit cov=${c.coverage}`)
        approx(res.inCombat.panel.critRate, 0.6, `Q C6 inCombat.panel.critRate unpolluted cov=${c.coverage}`)
        approx(res.damage.events[0].multipliers.critRate * 100, c.kernelCritRatePercent, `Q C6 effective crit rate pinned at cov=${c.coverage}`)

        // Prepared compiled scoring parity for C6 active at partial & full coverage.
        const payload = buildInput({
            cinemaLevel: 6,
            combatBuffs: {
                activeBuffIds: ["agent:qianxia.cinema.6"],
                runtimeInputs: { "agent:qianxia.cinema.6": { effects: { [critLimit.critRateEffectId]: { coverage: c.coverage }, [critLimit.critDmgEffectId]: { coverage: 1 } } } },
            },
            damage: { events: [skillEvent("chain", "ultimate_smash_everything", "damage", { critMode: "expected" })] },
        })
        const prepared = createInCombatPanelCalculator(catalog, payload)
        const normalWithDiscs = calculateInCombatPanel(catalog, { ...payload, driveDiscs: discs60 })
        approx(prepared.scoreOnlyFromSummary(new Map([["critRate", 55]]), new Map()).finalDamage, normalWithDiscs.damage.totalFinalDamage, `Q C6 compiled score parity cov=${c.coverage}`)
    }
    assert.equal(critLimit.cases[1].theoreticalExpectedCritRatePercent, 80, "theoretical two-state half-coverage crit rate is 80%")
}
