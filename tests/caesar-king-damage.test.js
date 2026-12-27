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
import { GENERATED_HIT_TOTAL_ROW_ID, damageSkillRowsWithGeneratedTotals } from "../core/skillMultiplierCandidates.js"

const root = fileURLToPath(new URL("../", import.meta.url))
const catalog = await loadCalculatorContext(root)
const agent = catalog.agentsMap.get("caesar_king")
const skills = catalog.agentSkillsMap.get("caesar_king")
const signature = catalog.wEnginesMap.get("zzz_wiki_799")
const fixture = JSON.parse(readFileSync(new URL("./fixtures/caesar-king-source-values.json", import.meta.url), "utf8"))

const approx = (actual, expected, label = "value") => {
    assert.ok(
        Number.isFinite(actual) && Math.abs(actual - expected) <= 1e-8 * Math.max(1, Math.abs(expected)),
        `${label}: ${actual} != ${expected}`,
    )
}

const baseSkillLevels = { basic: 12, dodge: 12, assist: 12, special: 12, chain: 12 }
const defaultActiveBuffIds = [
    "agent:caesar_king.corePassive",
    "agent:caesar_king.additionalAbility",
    "wEngine:zzz_wiki_799.team",
]
const caesarTeammateBuffIds = [
    "caesar.core_radiant_aegis_atk",
    "caesar.additional_battle_spirit_dmg",
    "caesar.cinema_1_aegis_res_reduction",
    "caesar.cinema_2_core_atk_amplify",
]

function buildInput(overrides = {}) {
    const base = {
        agentId: "caesar_king",
        coreSkillLevel: "F",
        cinemaLevel: 0,
        potentialLevel: 0,
        wEngineId: "zzz_wiki_799",
        wEngineModificationLevel: 1,
        driveDiscs: [],
        combatBuffs: {
            activeBuffIds: [...defaultActiveBuffIds],
            runtimeInputs: {},
        },
        damage: {
            agentLevel: 60,
            skillLevelsByCategory: { ...baseSkillLevels },
            events: resolveDefaultCalculationConfig(agent.defaultCalculationConfig, overrides.cinemaLevel ?? 0).events,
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
        skillRef: { agentSkillId: "caesar_king", categoryId, moveId, rowId },
        ...extra,
    }
}

// 1. Catalog presence, visibility, avatar, signature link, cinema defaults, teammate exclusions & maintenance validation
assert.ok(agent, "caesar_king must exist in agents catalog")
assert.ok(skills, "caesar_king must exist in agent skills catalog")
assert.ok(agent.hidden !== true, "caesar_king must be visible in workbench and optimizer")
assert.equal(agent.images.portrait, "/assets/agents/caesar_king-9f58cc82.webp", "portrait path")
assert.equal(agent.images.icon, undefined, "agent entry must not set images.icon")
assert.equal(agent.defaultTeammates, undefined, "caesar_king must not preset default teammates")
assert.equal(agent.skillGroups, undefined, "caesar_king must not define skillGroups")
assert.equal(agent.preferredDriveDiscs.defaultTwoPieceSetIds, undefined, "no extra 2pc restriction")
assert.equal(
    agent.combatBuffs.cinemaBuffs.some(buff => buff.defaultChecked === true),
    false,
    "cinemaBuffs must never set defaultChecked: true",
)
assert.equal(signature.relatedAgentId, "caesar_king", "Tusks of Fury (zzz_wiki_799) must link relatedAgentId to caesar_king")

const caesarTeammateGroup = catalog.teammateCombatBuffGroups.find(group => group.id === "caesar_king")
assert.deepEqual(
    caesarTeammateGroup?.buffs.map(buff => buff.id),
    caesarTeammateBuffIds,
    "Existing Caesar teammate buff IDs must remain intact",
)
assert.equal(caesarTeammateGroup.images.icon, agent.images.portrait, "Caesar teammate icon must equal agent portrait")
for (const buff of caesarTeammateGroup.buffs) {
    for (const effect of buff.effects ?? []) {
        assert.deepEqual(
            effect.requirement?.excludedAgentIds,
            ["caesar_king"],
            `${buff.id}/${effect.id} must exclude caesar_king as main agent`,
        )
    }
    // A modifier only rescales the teammate effects it targets; those effects are
    // excluded for Caesar as main, so the modifier cannot reach her own buffs.
    for (const modifier of buff.buffModifiers ?? []) {
        for (const effectId of modifier.targetEffectIds ?? []) {
            const target = caesarTeammateGroup.buffs.flatMap(item => item.effects ?? []).find(effect => effect.id === effectId)
            assert.deepEqual(
                target?.requirement?.excludedAgentIds,
                ["caesar_king"],
                `${buff.id}/${modifier.id} targets ${effectId}, which must exclude caesar_king as main agent`,
            )
        }
    }
}

for (const [kind, item] of [["agents", agent], ["agentSkills", skills], ["w-engines", signature]]) {
    assert.deepEqual(validateMaintenanceItem(kind, item, catalog), { ok: true, errors: [] }, `${kind} validation`)
    const cleaned = cleanMaintenanceItem(kind, structuredClone(item), catalog)
    assert.deepEqual(validateMaintenanceItem(kind, cleaned, catalog), { ok: true, errors: [] }, `${kind} cleaned validation`)
}

// 2. Verify all 14 moves / 49 rows / 16 levels match pinned source fixture verbatim + HoYoWiki typo calibrations & hit total skip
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
assert.equal(checkedMoves, 14, "Caesar skill catalog must contain 14 moves")
assert.equal(checkedRows, 49, "Caesar skill catalog must contain 49 rows")

// Spot-check calibrated HoYoWiki diffs/typos (Nanoka client values take precedence)
const ultMove = skills.categories.find(c => c.id === "chain").moves.find(m => m.id === "ultimate_tyrant_smash")
assert.equal(ultMove.rows.find(r => r.id === "damage").values[14], 4574.3, "Ultimate L15 damage keeps Nanoka 4574.3 (wiki raw L15 is 4574.3; L16 tab mislabeled as '15' overwrites when keyed by name)")
assert.equal(ultMove.rows.find(r => r.id === "damage").values[15], 4757.3, "Ultimate L16 damage keeps Nanoka 4757.3 (wiki raw L16 is 4757.3; tab mislabeled as '15')")
assert.equal(ultMove.rows.find(r => r.id === "daze").values[14], 456.5, "Ultimate L15 daze keeps Nanoka 456.5 (wiki raw L15 is 456.5; L16 tab mislabeled as '15' overwrites when keyed by name)")
assert.equal(ultMove.rows.find(r => r.id === "daze").values[15], 469.2, "Ultimate L16 daze keeps Nanoka 469.2 (wiki raw L16 is 469.2; tab mislabeled as '15')")
assert.equal(
    skills.categories.find(c => c.id === "assist").moves.find(m => m.id === "assist_counter_iron_wall").rows.find(r => r.id === "daze").values[9],
    1021.4,
    "Counter Assist L10 daze keeps Nanoka 1021.4 (wiki raw typo '1021..4%' double dot)",
)
assert.equal(
    skills.categories.find(c => c.id === "dodge").moves.find(m => m.id === "dodge_roaring_rush").rows.find(r => r.id === "daze").values[10],
    46.2,
    "Dash Attack L11 daze keeps Nanoka 46.2 (wiki 44.7)",
)
assert.equal(
    skills.categories.find(c => c.id === "special").moves.find(m => m.id === "ex_special_parry_counter").rows.find(r => r.id === "daze_counter").values[0],
    252.6,
    "EX Special parry counter L1 daze keeps Nanoka 252.6 (wiki 253)",
)

// __generated_hit_total on basic_rampaging_slash must skip hit_3_derived
const basicCat = skills.categories.find(c => c.id === "basic")
const basicMove = basicCat.moves.find(m => m.id === "basic_rampaging_slash")
const generatedRows = damageSkillRowsWithGeneratedTotals(basicCat, basicMove)
const totalRow = generatedRows.find(r => r.id === GENERATED_HIT_TOTAL_ROW_ID)
assert.ok(totalRow, "basic_rampaging_slash must produce __generated_hit_total")
assert.deepEqual(
    totalRow.generatedFromRowIds,
    ["hit_1", "hit_2", "hit_3", "hit_4", "hit_5", "hit_6"],
    "__generated_hit_total must exclude hit_3_derived",
)
approx(totalRow.values[11], 94.5 + 82.7 + 296.8 + 158 + 397.7 + 800.3, "basic_rampaging_slash L12 hit total = 1830.0")

// 3. Core skill none..F scaling & out-of-combat panel (base ATK + base Impact multiplied by Impact% sources)
const coreExpected = [
    // [coreLevel, atkBase, bareImpact, aegisAtk]
    // Nanoka 1071: level60 atkBase 636 (+25 at B/D/F), level60 impact 105 (+6 base at A/C/E),
    // corePassiveScaling aegisAtkBonus = [40, 135, 240, 400, 650, 900, 1000]
    ["none", 636, 105, 40],
    ["A", 636, 111, 135],
    ["B", 661, 111, 240],
    ["C", 661, 117, 400],
    ["D", 686, 117, 650],
    ["E", 686, 123, 900],
    ["F", 711, 123, 1000],
]
const impactDisc = {
    id: "caesar_impact_disc",
    ownerId: "default",
    setId: "none",
    partition: 6,
    rarity: "S",
    level: 15,
    maxLevel: 15,
    mainStat: { stat: "impact", value: 18 },
    subStats: [],
    source: { type: "test", sequence: 1 },
}
for (const [coreLevel, atkBase, bareImpact, aegisAtk] of coreExpected) {
    // Time Slice (zzz_wiki_216, Support) is used cross-specialty solely as a zero-Impact%, passive-free W-Engine placeholder.
    const res = calc({
        coreSkillLevel: coreLevel,
        wEngineId: "zzz_wiki_216",
        combatBuffs: { activeBuffIds: ["agent:caesar_king.corePassive"] },
        damage: { events: [skillEvent("chain", "ultimate_tyrant_smash")] },
    })
    approx(
        res.outOfCombat.baseBreakdown.agent.atk + res.outOfCombat.baseBreakdown.coreSkill.atk,
        atkBase,
        `Core ${coreLevel} agent+core atkBase`,
    )
    approx(res.outOfCombat.panel.impact, bareImpact, `Core ${coreLevel} bare Impact (no impact% sources)`)
    approx(res.inCombat.panel.atk - res.outOfCombat.panel.atk, aegisAtk, `Core ${coreLevel} Radiant Aegis ATK bonus`)

    // With slot-6 Impact +18%, Impact% multiplies (level60.impact + core base Impact):
    // e.g. Core none = 105 * 1.18 = 123.9, Core F = (105 + 18) * 1.18 = 145.14.
    const withDisc = calc({
        coreSkillLevel: coreLevel,
        wEngineId: "zzz_wiki_216",
        driveDiscs: [impactDisc],
        combatBuffs: { activeBuffIds: [] },
        damage: { events: [] },
    })
    approx(withDisc.outOfCombat.panel.impact, bareImpact * 1.18, `Core ${coreLevel} Impact * 1.18 (slot-6 disc)`)
}

// Impact% interaction: Core A/C/E nodes use { stat: "impact", mode: "flat", target: "base" } (Nanoka prop 12201),
// added to base Impact before multiplying by Impact%: panel.impact = (level60.impact + core) * (1 + impactPct) + impactFlat.
assert.equal(signature.level60.advancedStat.stat, "impact", "Tusks of Fury advanced stat is Impact%")
{
    const res = calc({ driveDiscs: [impactDisc], combatBuffs: { activeBuffIds: [] }, damage: { events: [] } })
    approx(res.outOfCombat.panel.atk, 711 + 713, "Core F + Tusks of Fury out-of-combat ATK = 1424")
    approx(
        res.outOfCombat.panel.impact,
        (105 + 18) * (1 + 0.18 + 0.18),
        "Core F + Tusks of Fury 18% + slot-6 Impact 18% = 123 * 1.36 = 167.28",
    )
    const withShockstar = calc({
        driveDiscs: [
            impactDisc,
            { setId: "shockstar_disco", partition: 1, mainStat: { stat: "hpFlat", value: 2200 } },
            { setId: "shockstar_disco", partition: 2, mainStat: { stat: "atkFlat", value: 316 } },
        ],
        combatBuffs: { activeBuffIds: [] },
        damage: { events: [] },
    })
    approx(
        withShockstar.outOfCombat.panel.impact,
        (105 + 18) * (1 + 0.18 + 0.18 + 0.06),
        "Core F + 42% Impact (signature 18% + slot-6 18% + Shockstar 2pc 6%) = 123 * 1.42 = 174.66",
    )
}

// 4. Independent hand-calculated matrix: C0/C1/C2/C6, R1 vs R5 Tusks of Fury, C6 target isolation & coverage
{
    const target = {
        defense: 952.8,
        levelCoefficient: 794,
        stunMultiplierPercent: 150,
        resistanceByElement: { physical: 20, ice: 0, fire: 0, electric: 0, ether: 0, wind: 0 },
    }
    const oocAtk = 711 + 713 // 1424
    const defMult = 794 / (794 + 952.8)
    const baseDmgMult = 1 + 0.25 + 0.18 // additionalAbility +25% + R1 signature team +18% = 1.43
    const baseCritMult = 1 + 0.05 * 0.5 // 1.025

    // C0 explicit Ultimate (preserves original Ultimate hand calc)
    const c0 = calc({ target, damage: { target, events: [skillEvent("chain", "ultimate_tyrant_smash")] } })
    approx(c0.inCombat.panel.atk, oocAtk + 1000, "C0 in-combat ATK = 2424")
    approx(
        c0.damage.events[0].finalDamage,
        (oocAtk + 1000) * 40.253 * baseDmgMult * baseCritMult * defMult * 0.8 * 1.5,
        "C0 explicit stunned Ultimate L12",
    )

    // New default parry combo: damage_counter x1 (774.4%) + overpowered shield bash damage x1 (851.4%), non-stunned, no normal damage row stacked
    const defaultParry = calc({ target, damage: { target }, includeWhiteBox: true })
    assert.equal(defaultParry.damage.events.length, 2, "default parry combo has exactly 2 events")
    assert.deepEqual(defaultParry.damage.events.map(ev => ev.count), [1, 1], "default parry combo counts are 1 and 1")
    assert.equal(agent.defaultCalculationConfig.events[0].skillRef.rowId, "damage_counter", "first default event uses damage_counter row, not normal damage")
    assert.equal(agent.defaultCalculationConfig.events[0].skillRef.moveId, "ex_special_parry_counter")
    assert.equal(agent.defaultCalculationConfig.events[1].skillRef.moveId, "ex_special_overpowered_shield_bash")
    assert.equal(agent.defaultCalculationConfig.events[1].skillRef.rowId, "damage")
    approx(defaultParry.damage.events[0].multipliers.stun, 1.0, "default damage_counter non-stunned stun mult = 1.0")
    approx(defaultParry.damage.events[1].multipliers.stun, 1.0, "default overpowered shield bash non-stunned stun mult = 1.0")
    approx(defaultParry.damage.events[0].finalDamage, (oocAtk + 1000) * 7.744 * baseDmgMult * baseCritMult * defMult * 0.8 * 1.0, "C0 default damage_counter L12 non-stun hand calc")
    approx(defaultParry.damage.events[1].finalDamage, (oocAtk + 1000) * 8.514 * baseDmgMult * baseCritMult * defMult * 0.8 * 1.0, "C0 default overpowered shield bash L12 non-stun hand calc")
    approx(defaultParry.damage.totalFinalDamage, (oocAtk + 1000) * 16.258 * baseDmgMult * baseCritMult * defMult * 0.8 * 1.0, "C0 default parry combo total hand calc")

    // C1 adds -15% all-RES -> 0.8 becomes 0.95
    const c1 = calc({
        cinemaLevel: 1,
        target,
        combatBuffs: { activeBuffIds: [...defaultActiveBuffIds, "agent:caesar_king.cinema.1"] },
        damage: { target, events: [skillEvent("chain", "ultimate_tyrant_smash")] },
    })
    approx(c1.damage.events[0].multipliers.resistance, 0.95, "C1 resistance multiplier = 0.95")
    approx(
        c1.damage.events[0].finalDamage,
        (oocAtk + 1000) * 40.253 * baseDmgMult * baseCritMult * defMult * 0.95 * 1.5,
        "C1 explicit Ultimate L12",
    )

    // C2 amplifies Radiant Aegis ATK bonus to 150% (1000 -> 1500)
    const c2 = calc({
        cinemaLevel: 2,
        target,
        combatBuffs: { activeBuffIds: [...defaultActiveBuffIds, "agent:caesar_king.cinema.1", "agent:caesar_king.cinema.2"] },
        damage: { target, events: [skillEvent("chain", "ultimate_tyrant_smash")] },
    })
    approx(c2.inCombat.panel.atk, oocAtk + 1500, "C2 in-combat ATK = 2924 (1000 * 1.5 = 1500)")
    approx(
        c2.damage.events[0].finalDamage,
        (oocAtk + 1500) * 40.253 * baseDmgMult * baseCritMult * defMult * 0.95 * 1.5,
        "C2 explicit Ultimate L12",
    )

    // C6 matrix: target isolation between Overpowered Shield Bash / Aiding Blade and all other moves
    const c6Events = [
        skillEvent("chain", "ultimate_tyrant_smash", "damage", { stunned: true }),               // 0: NO C6 skill-target bonus
        skillEvent("special", "ex_special_parry_counter", "damage", { stunned: true }),          // 1: NO C6 skill-target bonus
        skillEvent("chain", "chain_road_rage", "damage", { stunned: true }),                     // 2: NO C6 skill-target bonus
        skillEvent("special", "ex_special_overpowered_shield_bash", "damage", { stunned: true }),// 3: YES C6 forced crit + 50% + 50%
        skillEvent("assist", "assist_followup_aiding_blade", "damage", { stunned: true }),       // 4: YES C6 forced crit + 50% + 50%
        skillEvent("special", "special_shockwave_shield_bash", "damage", { stunned: false }),    // 5: NO C6 skill-target, unstunned
    ]
    const c6 = calc({
        cinemaLevel: 6,
        target,
        combatBuffs: {
            activeBuffIds: [...defaultActiveBuffIds, "agent:caesar_king.cinema.1", "agent:caesar_king.cinema.2", "agent:caesar_king.cinema.6"],
        },
        damage: { target, events: c6Events },
        includeWhiteBox: true,
    })
    const c6Atk = oocAtk + 1500 // 2924
    const globalCritMult = 1 + 0.35 * 1.1 // C6 global +30% CR / +60% CD
    const forcedCritMult = 1 + 1.0 * 1.1 // C6 skill-target +100% CR clamped to 100%
    approx(c6.inCombat.panel.critRate, 0.35, "C6 global panel CRIT Rate = 35%")
    approx(c6.inCombat.panel.critDmg, 1.1, "C6 global panel CRIT DMG = 110%")
    approx(c6.damage.events[0].finalDamage, c6Atk * 40.253 * baseDmgMult * globalCritMult * defMult * 0.95 * 1.5, "0: Ultimate gets C6 global only")
    approx(c6.damage.events[1].finalDamage, c6Atk * 7.744 * baseDmgMult * globalCritMult * defMult * 0.95 * 1.5, "1: Parry Counter gets C6 global only")
    approx(c6.damage.events[2].finalDamage, c6Atk * 12.779 * baseDmgMult * globalCritMult * defMult * 0.95 * 1.5, "2: Chain gets C6 global only")
    approx(c6.damage.events[3].finalDamage, c6Atk * 8.514 * (baseDmgMult + 1.0) * forcedCritMult * defMult * 0.95 * 1.5, "3: Overpowered Shield Bash gets C6 forced crit + 50% + 50%")
    approx(c6.damage.events[4].finalDamage, c6Atk * 8.153 * (baseDmgMult + 1.0) * forcedCritMult * defMult * 0.95 * 1.5, "4: Aiding Blade gets C6 forced crit + 50% + 50%")
    approx(c6.damage.events[5].finalDamage, c6Atk * 1.072 * baseDmgMult * globalCritMult * defMult * 0.95 * 1.0, "5: Unstunned Normal Special gets C6 global only")

    // C6 on new default parry combo: shield bash gets C6 bonus, damage_counter row of parry counter gets global C6 crit only, both non-stunned
    const c6DefaultParry = calc({
        cinemaLevel: 6,
        target,
        combatBuffs: {
            activeBuffIds: [...defaultActiveBuffIds, "agent:caesar_king.cinema.1", "agent:caesar_king.cinema.2", "agent:caesar_king.cinema.6"],
        },
        damage: { target },
    })
    approx(c6DefaultParry.damage.events[0].finalDamage, c6Atk * 7.744 * baseDmgMult * globalCritMult * defMult * 0.95 * 1.0, "C6 default damage_counter gets global crit only & stun 1.0")
    approx(c6DefaultParry.damage.events[1].finalDamage, c6Atk * 8.514 * (baseDmgMult + 1.0) * forcedCritMult * defMult * 0.95 * 1.0, "C6 default shield bash gets C6 bonus & stun 1.0")

    // C6 primary-target coverage 0 removes only the extra +50% dmgBonus
    const c6SecondaryTarget = calc({
        cinemaLevel: 6,
        target,
        combatBuffs: {
            activeBuffIds: [...defaultActiveBuffIds, "agent:caesar_king.cinema.1", "agent:caesar_king.cinema.2", "agent:caesar_king.cinema.6"],
            runtimeInputs: {
                "agent:caesar_king.cinema.6": {
                    effects: { "caesar-c6-ex-assist-primary-dmg": { coverage: 0 } },
                },
            },
        },
        damage: { target, events: [c6Events[3]] },
    })
    approx(c6SecondaryTarget.damage.events[0].multipliers.dmg, baseDmgMult + 0.5, "C6 non-primary target gets +50% dmgBonus instead of +100%")

    // Coverage 0.5 halves core ATK bonus, additional dmgBonus, and C1 RES reduction
    const halfCov = calc({
        cinemaLevel: 1,
        target,
        combatBuffs: {
            activeBuffIds: [...defaultActiveBuffIds, "agent:caesar_king.cinema.1"],
            runtimeInputs: {
                "agent:caesar_king.corePassive": { effects: { "caesar-core-radiant-aegis-atk": { coverage: 0.5 } } },
                "agent:caesar_king.additionalAbility": { effects: { "caesar-additional-battle-spirit-dmg": { coverage: 0.5 } } },
                "agent:caesar_king.cinema.1": { effects: { "caesar-c1-enemy-res-reduction": { coverage: 0.5 } } },
            },
        },
        damage: { target, events: [c6Events[0]] },
    })
    approx(halfCov.inCombat.panel.atk, oocAtk + 500, "coverage=0.5 halves core ATK bonus 1000 -> 500")
    approx(halfCov.damage.events[0].multipliers.dmg, 1 + 0.125 + 0.18, "coverage=0.5 halves additional dmgBonus 25% -> 12.5%")
    approx(halfCov.damage.events[0].multipliers.resistance, 1 - 0.2 + 0.075, "coverage=0.5 halves C1 RES shred 15% -> 7.5%")

    // Tusks of Fury R5 teamBuff gives +36% dmgBonus
    const r5 = calc({
        wEngineModificationLevel: 5,
        target,
        combatBuffs: {
            activeBuffIds: [...defaultActiveBuffIds],
            wEngineTeamModificationLevels: { "wEngine:zzz_wiki_799.team": 5 },
        },
        damage: { target, events: [c6Events[0]] },
    })
    approx(r5.damage.events[0].multipliers.dmg, 1 + 0.25 + 0.36, "Tusks of Fury R5 gives +36% dmgBonus alongside +25% additionalAbility")
}

// 5. Anti-double-count with existing teammate buffs: Caesar main ignores all 4; another main (Zhu Yuan) still receives them
{
    const selfIds = [...defaultActiveBuffIds, "agent:caesar_king.cinema.1", "agent:caesar_king.cinema.2"]
    const selfOnly = calc({ cinemaLevel: 2, combatBuffs: { activeBuffIds: selfIds } })
    const selfPlusTeammate = calc({ cinemaLevel: 2, combatBuffs: { activeBuffIds: [...selfIds, ...caesarTeammateBuffIds] } })
    approx(selfPlusTeammate.inCombat.panel.atk, selfOnly.inCombat.panel.atk, "Caesar main must not double-dip own teammate ATK or C2 amplify")
    approx(selfPlusTeammate.damage.events[0].multipliers.dmg, selfOnly.damage.events[0].multipliers.dmg, "Caesar main must not double-dip teammate +25% dmgBonus")
    approx(selfPlusTeammate.damage.events[0].multipliers.resistance, selfOnly.damage.events[0].multipliers.resistance, "Caesar main must not double-dip teammate C1 RES reduction")
    approx(selfPlusTeammate.damage.totalFinalDamage, selfOnly.damage.totalFinalDamage, "Caesar main total damage unchanged with own teammate buffs enabled")

    const zhuYuan = activeBuffIds => calculateInCombatPanel(catalog, {
        agentId: "zhu_yuan",
        coreSkillLevel: "F",
        cinemaLevel: 0,
        wEngineId: "zzz_wiki_211",
        driveDiscs: [],
        combatBuffs: { activeBuffIds, runtimeInputs: {} },
        damage: {
            agentLevel: 60,
            skillLevelsByCategory: { ...baseSkillLevels },
            events: [{
                id: "zy_ult",
                kind: "direct",
                count: 1,
                stunned: true,
                critMode: "expected",
                skillRef: { agentSkillId: "zhu_yuan", categoryId: "chain", moveId: "ultimate_eradication_mode_max", rowId: "damage" },
            }],
        },
    })
    const zyBase = zhuYuan([])
    const zyNoC2 = zhuYuan(caesarTeammateBuffIds.slice(0, 3))
    const zyWithC2 = zhuYuan(caesarTeammateBuffIds)
    approx(zyNoC2.inCombat.panel.atk - zyBase.inCombat.panel.atk, 1000, "Zhu Yuan receives +1000 ATK from Caesar teammate core")
    approx(zyWithC2.inCombat.panel.atk - zyBase.inCombat.panel.atk, 1500, "Zhu Yuan receives +1500 ATK with Caesar teammate C2")
    approx(zyWithC2.damage.events[0].multipliers.dmg - zyBase.damage.events[0].multipliers.dmg, 0.25, "Zhu Yuan receives +25% dmgBonus from Caesar teammate additionalAbility")
    approx(zyWithC2.damage.events[0].multipliers.resistance - zyBase.damage.events[0].multipliers.resistance, 0.15, "Zhu Yuan receives -15% all-RES from Caesar teammate C1")
}

// 6. Default calculation config resolution (0/1/2/6) & all scoring paths parity (including explicit non-null dense kernel)
{
    const expectedDefaultEvents = [
        { id: "caesar_parry_counter_damage_counter", moveId: "ex_special_parry_counter", rowId: "damage_counter" },
        { id: "caesar_overpowered_shield_bash", moveId: "ex_special_overpowered_shield_bash", rowId: "damage" },
    ]
    for (let cinema = 0; cinema <= 6; cinema++) {
        const resolved = resolveDefaultCalculationConfig(agent.defaultCalculationConfig, cinema)
        assert.equal(resolved.mode, "custom", `C${cinema} default mode must be custom`)
        assert.equal(resolved.name.zhCN, "0影精准格挡＋超强力盾击", `C${cinema} default config name`)
        assert.equal(resolved.selectedEventId, "caesar_parry_counter_damage_counter", `C${cinema} selectedEventId`)
        assert.ok(resolved.events.some(ev => ev.id === resolved.selectedEventId), `C${cinema} selectedEventId must reference an existing event`)
        assert.equal(resolved.events.length, 2, `C${cinema} default config has 2 events`)
        resolved.events.forEach((ev, idx) => {
            assert.equal(ev.id, expectedDefaultEvents[idx].id)
            assert.equal(ev.kind, "direct")
            assert.equal(ev.count, 1)
            assert.equal(ev.stunned, false)
            assert.equal(ev.critMode, "expected")
            assert.deepEqual(ev.skillRef, { agentSkillId: "caesar_king", categoryId: "special", moveId: expectedDefaultEvents[idx].moveId, rowId: expectedDefaultEvents[idx].rowId })
        })
    }
    const cleanedAgent = cleanMaintenanceItem("agents", structuredClone(agent), catalog)
    assert.deepEqual(cleanedAgent.defaultCalculationConfig, agent.defaultCalculationConfig, "maintenance roundtrip preserves defaultCalculationConfig")
    assert.equal(cleanedAgent.verification.defaultObjective, agent.verification.defaultObjective, "maintenance roundtrip preserves verification.defaultObjective")
    assert.ok(agent.verification.defaultObjective.trim().length > 0)
}

const statIds = ["atkPct", "atkFlat", "physicalDmg", "penRatio", "penFlat", "critRate", "critDmg", "energyRegen", "impact"]
for (const [label, cinemaLevel, extraBuffs, fourSetId, fourSetSuffix, twoSetId, slot5Stat, penRatioVal, physDmgVal] of [
    ["Parry combo C0 Proto Punk", 0, [], "proto_punk", "team", "shockstar_disco", "physicalDmg", 0, 30],
    ["Parry combo C1 Snow Bunny", 1, ["agent:caesar_king.cinema.1"], "zzz_wiki_1907", "team", "shockstar_disco", "penRatio", 24, 0],
    ["Parry combo C2 Swing Jazz", 2, ["agent:caesar_king.cinema.1", "agent:caesar_king.cinema.2"], "swing_jazz", "team", "woodpecker_electro", "physicalDmg", 0, 30],
    ["Parry combo C6 Fanged Metal", 6, ["agent:caesar_king.cinema.1", "agent:caesar_king.cinema.2", "agent:caesar_king.cinema.6"], "fanged_metal", "self", "shockstar_disco", "penRatio", 24, 0],
]) {
    const payload = buildInput({
        cinemaLevel,
        combatBuffs: {
            activeBuffIds: [...defaultActiveBuffIds, ...extraBuffs, `driveDisc4pc:${fourSetId}.${fourSetSuffix}`],
        },
        damage: {
            events: resolveDefaultCalculationConfig(agent.defaultCalculationConfig, cinemaLevel).events,
        },
    })
    const prepared = createInCombatPanelCalculator(catalog, payload)
    const values = [30, 316, physDmgVal, penRatioVal, 18, 24, 48, 0, 18]
    const summary = new Map(statIds.map((stat, i) => [stat, values[i]]))
    const setIds = [fourSetId, twoSetId]
    const setCounts = [4, 2]
    const sets = new Map([[fourSetId, 4], [twoSetId, 2]])
    const setIndexById = new Map([[fourSetId, 0], [twoSetId, 1]])
    const discs = [
        { partition: 1, setId: fourSetId, mainStat: { stat: "hpFlat", value: 0 }, subStats: [{ stat: "atkPct", value: 30 }] },
        { partition: 2, setId: fourSetId, mainStat: { stat: "atkFlat", value: 316 }, subStats: [{ stat: "critRate", value: 24 }] },
        { partition: 3, setId: fourSetId, mainStat: { stat: "defFlat", value: 0 }, subStats: [{ stat: "penFlat", value: 18 }] },
        { partition: 4, setId: fourSetId, mainStat: { stat: "critDmg", value: 48 } },
        { partition: 5, setId: twoSetId, mainStat: { stat: slot5Stat, value: slot5Stat === "penRatio" ? 24 : 30 } },
        { partition: 6, setId: twoSetId, mainStat: { stat: "impact", value: 18 } },
    ]
    const normal = calculateInCombatPanel(catalog, { ...payload, driveDiscs: discs })
    const truth = normal.damage.totalFinalDamage
    const white = calculateInCombatPanel(catalog, { ...payload, driveDiscs: discs, includeWhiteBox: true })
    approx(white.damage.totalFinalDamage, truth, `${label} whiteBox`)
    approx(prepared.calculate(discs).damage.totalFinalDamage, truth, `${label} prepared`)
    approx(prepared.scoreOnlyFromSummaryLegacy(summary, sets).finalDamage, truth, `${label} legacy`)
    approx(prepared.scoreOnlyFromSummary(summary, sets).finalDamage, truth, `${label} compiled`)
    approx(prepared.scoreOnlyFromIndexedSummary(values, statIds, setCounts, setIds, setIndexById).finalDamage, truth, `${label} indexed`)
    const dense = prepared.compileDensePanelScoreTarget({ statIds, setIds, setIndexById })
    assert.ok(dense, `${label} dense kernel must compile (no outOfCombatStat formulas)`)
    approx(dense.scoreDense(values, setCounts).finalDamage, truth, `${label} dense`)
    const fixed = dense.compileForSetCounts(setCounts)
    approx(fixed.scoreScalar(values).finalDamage, truth, `${label} fixed`)
    approx(fixed.scoreObjectiveScalar(values).finalDamage, truth, `${label} objectiveScalar`)
    approx(fixed.scoreCombinedScalar(values).finalDamage, truth, `${label} combinedScalar`)
}

// C6 mixed-event scoring path parity + independent hand calc covering directed forced crit & primary-target dmgBonus
{
    const mixedTarget = {
        defense: 952.8,
        levelCoefficient: 794,
        stunMultiplierPercent: 150,
        resistanceByElement: { physical: 20, ice: 0, fire: 0, electric: 0, ether: 0, wind: 0 },
    }
    const label = "C6 Directed Crit Mixed (Shield Bash + Aiding Blade + Ultimate)"
    const payload = buildInput({
        cinemaLevel: 6,
        target: mixedTarget,
        combatBuffs: {
            activeBuffIds: [
                ...defaultActiveBuffIds,
                "agent:caesar_king.cinema.1",
                "agent:caesar_king.cinema.2",
                "agent:caesar_king.cinema.6",
                "driveDisc4pc:fanged_metal.self",
            ],
        },
        damage: {
            target: mixedTarget,
            events: [
                skillEvent("special", "ex_special_overpowered_shield_bash", "damage", { stunned: true }),
                skillEvent("assist", "assist_followup_aiding_blade", "damage", { stunned: true }),
                skillEvent("chain", "ultimate_tyrant_smash", "damage", { stunned: true }),
            ],
        },
    })
    const prepared = createInCombatPanelCalculator(catalog, payload)
    // atkPct 25% gives exact integer out-of-combat ATK: (711 + 713) * 1.25 + 316 = 1780 + 316 = 2096
    const values = [25, 316, 0, 24, 18, 24, 48, 0, 18]
    const summary = new Map(statIds.map((stat, i) => [stat, values[i]]))
    const setIds = ["fanged_metal", "shockstar_disco"]
    const setCounts = [4, 2]
    const sets = new Map([["fanged_metal", 4], ["shockstar_disco", 2]])
    const setIndexById = new Map([["fanged_metal", 0], ["shockstar_disco", 1]])
    const discs = [
        { partition: 1, setId: "fanged_metal", mainStat: { stat: "hpFlat", value: 0 }, subStats: [{ stat: "atkPct", value: 25 }] },
        { partition: 2, setId: "fanged_metal", mainStat: { stat: "atkFlat", value: 316 }, subStats: [{ stat: "critRate", value: 24 }] },
        { partition: 3, setId: "fanged_metal", mainStat: { stat: "defFlat", value: 0 }, subStats: [{ stat: "penFlat", value: 18 }] },
        { partition: 4, setId: "fanged_metal", mainStat: { stat: "critDmg", value: 48 } },
        { partition: 5, setId: "shockstar_disco", mainStat: { stat: "penRatio", value: 24 } },
        { partition: 6, setId: "shockstar_disco", mainStat: { stat: "impact", value: 18 } },
    ]
    const inCombatAtk = (711 + 713) * 1.25 + 316 + 1500 // 2096 + 1500 = 3596
    const effectiveDef = 952.8 * (1 - 0.24) - 18 // 706.128
    const defMult = 794 / (794 + effectiveDef)
    const baseDmgMult = 1 + 0.25 + 0.18 + 0.1 + 0.35 // additional +25%, R1 sig +18%, Fanged 2pc +10%, Fanged 4pc +35% = 1.88
    const globalCritMult = 1 + (0.05 + 0.24 + 0.3) * (0.5 + 0.48 + 0.6) // 1 + 0.59 * 1.58 = 1.9322
    const forcedCritMult = 1 + 1.0 * (0.5 + 0.48 + 0.6) // 1 + 1.0 * 1.58 = 2.58
    const expectedMixedTotal = inCombatAtk * defMult * 0.95 * 1.5 * (
        (8.514 + 8.153) * (baseDmgMult + 1.0) * forcedCritMult
        + 40.253 * baseDmgMult * globalCritMult
    )
    const normal = calculateInCombatPanel(catalog, { ...payload, driveDiscs: discs })
    const truth = normal.damage.totalFinalDamage
    approx(normal.outOfCombat.panel.atk, 2096, `${label} exact integer out-of-combat ATK`)
    approx(truth, expectedMixedTotal, `${label} independent hand-calculated total`)
    const white = calculateInCombatPanel(catalog, { ...payload, driveDiscs: discs, includeWhiteBox: true })
    approx(white.damage.totalFinalDamage, truth, `${label} whiteBox`)
    approx(prepared.calculate(discs).damage.totalFinalDamage, truth, `${label} prepared`)
    approx(prepared.scoreOnlyFromSummaryLegacy(summary, sets).finalDamage, truth, `${label} legacy`)
    approx(prepared.scoreOnlyFromSummary(summary, sets).finalDamage, truth, `${label} compiled`)
    approx(prepared.scoreOnlyFromIndexedSummary(values, statIds, setCounts, setIds, setIndexById).finalDamage, truth, `${label} indexed`)
    const dense = prepared.compileDensePanelScoreTarget({ statIds, setIds, setIndexById })
    assert.ok(dense, `${label} dense kernel must compile`)
    approx(dense.scoreDense(values, setCounts).finalDamage, truth, `${label} dense`)
    const fixed = dense.compileForSetCounts(setCounts)
    approx(fixed.scoreScalar(values).finalDamage, truth, `${label} fixed`)
    approx(fixed.scoreObjectiveScalar(values).finalDamage, truth, `${label} objectiveScalar`)
    approx(fixed.scoreCombinedScalar(values).finalDamage, truth, `${label} combinedScalar`)
}

// 7. Independent exhaustive Cartesian Top-10 oracle + browser runtime + Node Worker parity
function makeCaesarInventory() {
    const set4 = "proto_punk"
    const set2 = "shockstar_disco"
    const slotMains = {
        1: ["hpFlat", "hpFlat"],
        2: ["atkFlat", "atkFlat"],
        3: ["defFlat", "defFlat"],
        4: ["critRate", "critDmg"],
        5: ["physicalDmg", "penRatio"],
        6: ["impact", "energyRegen"],
    }
    const maxMain = catalog.statRules.driveDisc.sRankMaxMainStat
    const discs = []
    let seq = 1
    for (let slot = 1; slot <= 6; slot++) {
        const setId = slot <= 4 ? set4 : set2
        for (let v = 0; v < 2; v++) {
            const main = slotMains[slot][v]
            discs.push({
                id: `ck_disc_${slot}_${v + 1}`,
                ownerId: "default",
                setId,
                partition: slot,
                rarity: "S",
                level: 15,
                maxLevel: 15,
                mainStat: { stat: main, value: maxMain[main] },
                subStats: [
                    { stat: main === "atkPct" ? "atkFlat" : "atkPct", value: main === "atkPct" ? 19 * (v + 1) : 3 * (v + 1) },
                    { stat: main === "critRate" ? "atkFlat" : "critRate", value: main === "critRate" ? 19 * (v + 1) : 2.4 * (v + 1) },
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

const smallStore = makeCaesarInventory()
const smallReq = {
    ...buildInput({
        cinemaLevel: 0,
        combatBuffs: {
            // Optimizer automatically enables fixed 4pc team/self buffs, so oracle must enable proto_punk.team too.
            activeBuffIds: [...defaultActiveBuffIds, "driveDisc4pc:proto_punk.team"],
        },
    }),
    settings: {
        algorithm: "exact-super-bound",
        enableUpperBoundPruning: true,
        fourPieceSetIds: ["proto_punk"],
        twoPieceSetIds: ["shockstar_disco"],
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

// Minimum out-of-combat Impact threshold check (exercises panelBaseAdditions.impact x Impact% under optimizer filtering):
// With Core F (123 base) + Tusks of Fury (18%) + Shockstar 2pc (6%):
//   slot-6 energyRegen -> 123 * (1 + 0.18 + 0.06) = 123 * 1.24 = 152.52
//   slot-6 impact (18%) -> 123 * (1 + 0.18 + 0.18 + 0.06) = 123 * 1.42 = 174.66
// Using 160 cleanly separates slot-6 impact from slot-6 energyRegen.
const impactThreshold = 160
const impactFilteredOracle = oracle.filter(entry => entry.ids[5] === "ck_disc_6_1")
const impactFilteredResult = optimizeDriveDiscs(catalog, smallStore, {
    ...smallReq,
    settings: {
        ...smallReq.settings,
        minimums: { impact: impactThreshold },
    },
})
assert.equal(impactFilteredResult.results.length, 10, "minimums.impact=160 must return Top 10 eligible combinations")
impactFilteredResult.results.forEach((entry, idx) => {
    const discs = Object.values(entry.driveDiscIdsBySlot).map(id => smallStore.driveDiscs.find(d => d.id === id))
    const panel = calculateInCombatPanel(catalog, { ...smallReq, driveDiscs: discs })
    assert.ok(
        panel.outOfCombat.panel.impact >= impactThreshold,
        `minimums.impact rank ${idx + 1}: expected >= ${impactThreshold}, got ${panel.outOfCombat.panel.impact}`,
    )
    approx(panel.outOfCombat.panel.impact, 123 * 1.42, `minimums.impact rank ${idx + 1} panel.impact = 174.66`)
    assert.equal(entry.driveDiscIdsBySlot[6], "ck_disc_6_1", `minimums.impact rank ${idx + 1} must pick slot-6 impact disc`)
    assert.deepEqual(Object.values(entry.driveDiscIdsBySlot), impactFilteredOracle[idx].ids, `minimums.impact rank ${idx + 1} ids`)
    approx(entry.score, impactFilteredOracle[idx].score, `minimums.impact rank ${idx + 1} score`)
})

// 8. PR #159 out-of-combat ATK integer rounding & crit/expected displaySingleDamage contract
{
    const sampleDiscs = [
        { setId: "proto_punk", partition: 1, mainStat: { stat: "hpFlat", value: 2200 }, subStats: [{ stat: "atkPct", value: 6 }] },
        { setId: "proto_punk", partition: 2, mainStat: { stat: "atkFlat", value: 316 }, subStats: [{ stat: "critRate", value: 4.8 }] },
        { setId: "proto_punk", partition: 3, mainStat: { stat: "defFlat", value: 184 }, subStats: [{ stat: "critDmg", value: 9.6 }] },
        { setId: "proto_punk", partition: 4, mainStat: { stat: "critRate", value: 24 }, subStats: [{ stat: "atkFlat", value: 19 }] },
        { setId: "shockstar_disco", partition: 5, mainStat: { stat: "physicalDmg", value: 30 }, subStats: [{ stat: "critDmg", value: 9.6 }] },
        { setId: "shockstar_disco", partition: 6, mainStat: { stat: "impact", value: 18 }, subStats: [{ stat: "atkPct", value: 6 }] },
    ]
    const makeShot = critMode => calculateInCombatPanel(catalog, buildInput({
        driveDiscs: sampleDiscs,
        damage: {
            events: [skillEvent("chain", "ultimate_tyrant_smash", "damage", { critMode, stunned: true })],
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

console.log("Caesar King: 14 moves/49 rows source check, teammate icon & exclusions, Core none-F ATK/base Impact x Impact%, C0/C1/C2/C6 & R1/R5 & target isolation matrix, anti-double-count (Zhu Yuan receives buffs), default parry damage_counter+shield bash combo (0-6) & explicit Ultimate coverage, PR #159 rounding, all scoring paths on default combo (incl. C6 directed crit mixed & dense non-null), and exhaustive/Node Worker/minimums.impact=160 optimizer passed")
