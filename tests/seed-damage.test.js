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
import { expandCalculationEvents } from "../core/calculationSkillGroups.js"
import { resolveDefaultCalculationConfig } from "../core/defaultCalculationConfig.js"
import { createDriveDiscOptimizerRuntime } from "../core/driveDiscOptimizer-core.js"
import { validateMaintenanceItem } from "../core/maintenanceValidation.js"
import {
    GENERATED_HIT_TOTAL_ROW_ID,
    damageSkillRowsWithGeneratedTotals,
} from "../core/skillMultiplierCandidates.js"

const root = fileURLToPath(new URL("../", import.meta.url))
const catalog = await loadCalculatorContext(root)
const agent = catalog.agentsMap.get("seed")
const skills = catalog.agentSkillsMap.get("seed")
const signature = catalog.wEnginesMap.get("zzz_wiki_1553")
assert.equal(agent.preferredDriveDiscs.defaultTwoPieceSetIds, undefined, "seed should not preset extra 2pc drive disc restrictions")
const fixture = JSON.parse(readFileSync(new URL("./fixtures/seed-source-values.json", import.meta.url), "utf8"))

const approx = (actual, expected, label = "value") => {
    assert.ok(
        Number.isFinite(actual) && Math.abs(actual - expected) <= 1e-8 * Math.max(1, Math.abs(expected)),
        `${label}: ${actual} != ${expected}`,
    )
}

const baseSkillLevels = { basic: 12, dodge: 12, assist: 12, special: 12, chain: 12, cinema: 1 }
const defaultActiveBuffIds = [
    "agent:seed.corePassive",
    "agent:seed.additionalAbility",
    "wEngine:zzz_wiki_1553.self",
]

function buildInput(overrides = {}) {
    const base = {
        agentId: "seed",
        coreSkillLevel: "F",
        cinemaLevel: 0,
        potentialLevel: 0,
        wEngineId: "zzz_wiki_1553",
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
        skillRef: { agentSkillId: "seed", categoryId, moveId, rowId },
        ...extra,
    }
}

// 1. Catalog presence, maintenance validation & sanitizer roundtrip, signature link & preserved teammate IDs
assert.ok(agent, "seed must exist in agents catalog")
assert.ok(skills, "seed must exist in agent skills catalog")
assert.ok(agent.hidden !== true, "seed must be visible in workbench and optimizer")
assert.equal(agent.defaultTeammates, undefined, "seed must not preset default teammates")
assert.equal(signature.relatedAgentId, "seed", "Cordis Germina (zzz_wiki_1553) must link relatedAgentId to seed")
assert.deepEqual(
    catalog.teammateCombatBuffGroups.find(group => group.id === "seed")?.buffs.map(buff => buff.id),
    ["seed.core_vanguard_bright_attack", "seed.cinema_2_encirclement_def_ignore"],
    "Existing Seed teammate buff IDs must remain intact",
)

for (const [kind, item] of [["agents", agent], ["agentSkills", skills], ["w-engines", signature]]) {
    assert.deepEqual(validateMaintenanceItem(kind, item, catalog), { ok: true, errors: [] }, `${kind} validation`)
    const cleaned = cleanMaintenanceItem(kind, structuredClone(item), catalog)
    assert.deepEqual(validateMaintenanceItem(kind, cleaned, catalog), { ok: true, errors: [] }, `${kind} cleaned validation`)
}

// 2. Verify all 16 moves / 40 rows / 16 levels match pinned source fixture verbatim + 8 calibrated HoYoWiki typos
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
assert.equal(checkedMoves, 16, "Seed skill catalog must contain 16 moves")
assert.equal(checkedRows, 40, "Seed skill catalog must contain 40 rows")
assert.deepEqual(
    skills.categories.find(c => c.id === "basic").moves.find(m => m.id === "basic_falling_petal_slaughter").rows[0].values,
    skills.categories.find(c => c.id === "basic").moves.find(m => m.id === "basic_falling_petal_slaughter").rows[1].values,
    "Slaughter normal and EX-chained rows must share identical base multipliers at L1-L16",
)
assert.equal(
    skills.categories.find(c => c.id === "assist").moves.find(m => m.id === "assist_followup_crimson_core_burst").rows.find(r => r.id === "daze").values[12],
    621.2,
    "Crimson Core Burst L13 daze must use verified 621.2% instead of HoYoWiki typo 61.2%",
)

// 3. Core skill none..F 7-step scaling & out-of-combat vs in-combat panel hand calculation
const coreExpected = [
    ["none", 854, 0.5, 100, 0.15, 0.125],
    ["A", 854, 0.596, 225, 0.175, 0.145],
    ["B", 879, 0.596, 350, 0.2, 0.165],
    ["C", 879, 0.692, 475, 0.225, 0.185],
    ["D", 904, 0.692, 600, 0.25, 0.205],
    ["E", 904, 0.788, 725, 0.275, 0.225],
    ["F", 929, 0.788, 1000, 0.3, 0.25],
]
for (const [coreLevel, agentAtkBase, outCritDmg, assaultAtk, assaultCritDmg, encirclementDmg] of coreExpected) {
    const res = calc({
        coreSkillLevel: coreLevel,
        combatBuffs: { activeBuffIds: ["agent:seed.corePassive"] },
        damage: { events: [skillEvent("basic", "basic_falling_petal_downfall_second")] },
    })
    approx(res.outOfCombat.panel.atk, agentAtkBase + 713, `Core ${coreLevel} out-of-combat ATK`)
    approx(res.outOfCombat.panel.critRate, 0.05 + 0.24, `Core ${coreLevel} out-of-combat CRIT Rate`)
    approx(res.outOfCombat.panel.critDmg, outCritDmg, `Core ${coreLevel} out-of-combat CRIT DMG`)
    approx(res.inCombat.panel.atk, agentAtkBase + 713 + assaultAtk, `Core ${coreLevel} in-combat ATK (only [强袭], never [明攻])`)
    approx(res.inCombat.panel.critDmg, outCritDmg + assaultCritDmg, `Core ${coreLevel} in-combat CRIT DMG`)
    approx(res.inCombat.panel.dmgBonus, encirclementDmg, `Core ${coreLevel} in-combat [围杀] DMG Bonus`)
}

// 4. Anti-double-dip & Teammate [正兵] specialty restriction
{
    const baseline = calc({
        cinemaLevel: 2,
        combatBuffs: { activeBuffIds: [...defaultActiveBuffIds, "agent:seed.cinema.1", "agent:seed.cinema.2"] },
        damage: { events: [skillEvent("basic", "basic_falling_petal_downfall_second")] },
    })
    const injectedSelfTeammate = calc({
        cinemaLevel: 2,
        combatBuffs: {
            activeBuffIds: [
                ...defaultActiveBuffIds,
                "agent:seed.cinema.1",
                "agent:seed.cinema.2",
                "seed.core_vanguard_bright_attack",
                "seed.cinema_2_encirclement_def_ignore",
            ],
        },
        damage: { events: [skillEvent("basic", "basic_falling_petal_downfall_second")] },
    })
    approx(injectedSelfTeammate.inCombat.panel.atk, baseline.inCombat.panel.atk, "Seed must not double-dip own teammate ATK")
    approx(injectedSelfTeammate.inCombat.panel.critDmg, baseline.inCombat.panel.critDmg, "Seed must not double-dip own teammate CRIT DMG")
    approx(injectedSelfTeammate.damage.totalFinalDamage, baseline.damage.totalFinalDamage, "Seed must not double-dip own teammate buffs")

    // Non-Attack main DPS (Anomaly Yanagi) must NOT receive [明攻]/[围杀]
    const yanagiWithoutSeed = calculateInCombatPanel(catalog, {
        agentId: "tsukishiro_yanagi",
        coreSkillLevel: "F",
        cinemaLevel: 0,
        wEngineId: "zzz_wiki_915",
        combatBuffs: { activeBuffIds: [] },
        damage: {
            agentLevel: 60,
            skillLevelsByCategory: { basic: 12, special: 12, dodge: 12, assist: 12, chain: 12 },
            events: [{ id: "y_ex", kind: "direct", count: 1, stunned: true, critMode: "expected", skillRef: { agentSkillId: "tsukishiro_yanagi", categoryId: "special", moveId: "special_lunar_eclipse", rowId: "plunge_damage" } }],
        },
    })
    const yanagiWithSeed = calculateInCombatPanel(catalog, {
        agentId: "tsukishiro_yanagi",
        coreSkillLevel: "F",
        cinemaLevel: 0,
        wEngineId: "zzz_wiki_915",
        combatBuffs: { activeBuffIds: ["seed.core_vanguard_bright_attack", "seed.cinema_2_encirclement_def_ignore"] },
        damage: {
            agentLevel: 60,
            skillLevelsByCategory: { basic: 12, special: 12, dodge: 12, assist: 12, chain: 12 },
            events: [{ id: "y_ex", kind: "direct", count: 1, stunned: true, critMode: "expected", skillRef: { agentSkillId: "tsukishiro_yanagi", categoryId: "special", moveId: "special_lunar_eclipse", rowId: "plunge_damage" } }],
        },
    })
    approx(yanagiWithSeed.inCombat.panel.atk, yanagiWithoutSeed.inCombat.panel.atk, "Anomaly agent must not become Seed's [正兵]")
    approx(yanagiWithSeed.damage.totalFinalDamage, yanagiWithoutSeed.damage.totalFinalDamage, "Anomaly agent must not receive Seed [明攻]/[围杀]")

    // Another Attack main DPS (Soldier 11) MUST receive [明攻] (+1000 ATK, +30% CRIT DMG) + [围杀] (+25% DMG, +20% C2 DEF Ignore)
    const s11Base = calculateInCombatPanel(catalog, {
        agentId: "soldier_11",
        coreSkillLevel: "F",
        cinemaLevel: 0,
        wEngineId: "zzz_wiki_223",
        combatBuffs: { activeBuffIds: [] },
        damage: {
            agentLevel: 60,
            skillLevelsByCategory: { basic: 12, special: 12, dodge: 12, assist: 12, chain: 12 },
            events: [{ id: "s11_hit", kind: "direct", count: 1, stunned: true, critMode: "expected", skillRef: { agentSkillId: "soldier_11", categoryId: "basic", moveId: "fire_suppression", rowId: "hit_4" } }],
        },
    })
    const s11WithSeed = calculateInCombatPanel(catalog, {
        agentId: "soldier_11",
        coreSkillLevel: "F",
        cinemaLevel: 0,
        wEngineId: "zzz_wiki_223",
        combatBuffs: { activeBuffIds: ["seed.core_vanguard_bright_attack", "seed.cinema_2_encirclement_def_ignore"] },
        damage: {
            agentLevel: 60,
            skillLevelsByCategory: { basic: 12, special: 12, dodge: 12, assist: 12, chain: 12 },
            events: [{ id: "s11_hit", kind: "direct", count: 1, stunned: true, critMode: "expected", skillRef: { agentSkillId: "soldier_11", categoryId: "basic", moveId: "fire_suppression", rowId: "hit_4" } }],
        },
    })
    approx(s11WithSeed.inCombat.panel.atk - s11Base.inCombat.panel.atk, 1000, "Attack teammate receives +1000 ATK [明攻]")
    approx(s11WithSeed.inCombat.panel.critDmg - s11Base.inCombat.panel.critDmg, 0.3, "Attack teammate receives +30% CRIT DMG [明攻]")
    approx(s11WithSeed.inCombat.panel.dmgBonus - s11Base.inCombat.panel.dmgBonus, 0.25, "Attack teammate receives +25% DMG [围杀]")
    approx(s11Base.damage.events[0].multipliers.defense, 794 / (794 + 952.8), "Attack teammate baseline defense multiplier")
    approx(s11WithSeed.damage.events[0].multipliers.defense, 794 / (794 + 952.8 * 0.8), "Attack teammate receives +20% C2 DEF Ignore [围杀]")
}

// 5. Independent hand-calculated damage oracle + Physical/Electric split + Signature W-Engine shared 0/1/2 stacks & R1..R5
{
    const testEvents = [
        skillEvent("basic", "basic_chrysanthemum_wheel_dance_physical", "hit_1", { stunned: false }),
        skillEvent("basic", "basic_chrysanthemum_wheel_dance_electric", "hit_4", { stunned: false }),
        skillEvent("basic", "basic_falling_petal_downfall_second", "damage", { stunned: true }),
        skillEvent("special", "ex_special_iron_calyx_rain", "damage", { stunned: true }),
        skillEvent("chain", "chain_hail_storm", "damage", { stunned: true }),
        skillEvent("chain", "ultimate_clockwork_garden_bloom", "damage", { stunned: true }),
    ]
    const target = {
        defense: 952.8,
        levelCoefficient: 794,
        stunMultiplierPercent: 150,
        resistanceByElement: { physical: 20, electric: -20, fire: 0, ice: 0, ether: 0, wind: 0 },
    }
    const r1Stacks2 = calc({
        target,
        damage: { target, events: testEvents },
        includeWhiteBox: true,
    })
    // Base ATK = 929 + 713 = 1642; in-combat ATK = 1642 + 1000 = 2642
    // CRIT Rate = 0.05 + 0.24 + 0.15 = 0.44; CRIT DMG = 0.788 + 0.30 = 1.088 => critMult = 1 + 0.44 * 1.088 = 1.47872
    const atk = 2642
    const critMult = 1 + 0.44 * 1.088
    const defNoIgnore = 794 / (794 + 952.8)
    const defIgnore20 = 794 / (794 + 952.8 * 0.8)

    // Event 0: Physical Basic hit_1 L12 (93.8%), unstunned, gets [围杀] +25% dmgBonus, NO electricDmg, NO additional ability, YES 20% Basic DEF Ignore from 2-stack signature, Physical RES +20% => resMult 0.8
    const expectedPhysHit1 = atk * 0.938 * (1 + 0.25) * critMult * defIgnore20 * 0.8 * 1.0
    approx(r1Stacks2.damage.events[0].finalDamage, expectedPhysHit1, "Hand oracle: Physical Basic hit_1 (no electricDmg, yes 2-stack Basic DEF Ignore)")

    // Event 1: Electric Basic hit_4 L12 (717.2%), unstunned, gets [围杀] +25% + signature +25% electricDmg = +50%, NO additional ability (+30% / 25% resIgnore), YES 20% Basic DEF Ignore, Electric RES -20% => resMult 1.2
    const expectedElecHit4 = atk * 7.172 * (1 + 0.25 + 0.25) * critMult * defIgnore20 * 1.2 * 1.0
    approx(r1Stacks2.damage.events[1].finalDamage, expectedElecHit4, "Hand oracle: Electric Basic hit_4 (excludes Additional Ability)")

    // Event 2: Downfall 2nd L12 (1979.4%), stunned (1.5), gets [围杀] 25% + signature 25% + Additional 30% = +80%, YES 20% Basic DEF Ignore, Electric RES -20% & 25% RES Ignore => 1 - (-0.2 - 0.25) = 1.45
    const expectedDownfall2 = atk * 19.794 * (1 + 0.25 + 0.25 + 0.30) * critMult * defIgnore20 * 1.45 * 1.5
    approx(r1Stacks2.damage.events[2].finalDamage, expectedDownfall2, "Hand oracle: Downfall Second Form stunned")

    // Event 3: EX Special Iron Calyx Rain L12 (1367.6%), stunned (1.5), gets [围杀] 25% + signature 25% = +50%, NO Additional Ability, NO signature 2-stack DEF Ignore (only Basic & Ultimate!), resMult 1.2
    const expectedExRain = atk * 13.676 * (1 + 0.25 + 0.25) * critMult * defNoIgnore * 1.2 * 1.5
    approx(r1Stacks2.damage.events[3].finalDamage, expectedExRain, "Hand oracle: EX Special Iron Calyx Rain (no 2-stack DEF Ignore, no Additional Ability)")

    // Event 4: Chain Hail Storm L12 (1469%), stunned (1.5), gets [围杀] 25% + signature 25% = +50%, NO DEF Ignore, resMult 1.2
    const expectedChain = atk * 14.69 * (1 + 0.25 + 0.25) * critMult * defNoIgnore * 1.2 * 1.5
    approx(r1Stacks2.damage.events[4].finalDamage, expectedChain, "Hand oracle: Chain Attack Hail Storm (no Ultimate DEF Ignore)")

    // Event 5: Ultimate L12 (6500.2%), stunned (1.5), gets [围杀] 25% + signature 25% + Additional 30% = +80%, YES 20% Ultimate DEF Ignore, resMult 1.45
    const expectedUlt = atk * 65.002 * (1 + 0.80) * critMult * defIgnore20 * 1.45 * 1.5
    approx(r1Stacks2.damage.events[5].finalDamage, expectedUlt, "Hand oracle: Ultimate Clockwork Garden Bloom")

    // Shared stack control counterexample: setting shared cordis_germina stackGroup to 1 stack halves electricDmg to 12.5% AND drops Basic/Ultimate DEF Ignore to 0%
    const r1Stack1 = calc({
        target,
        damage: { target, events: testEvents },
        combatBuffs: {
            activeBuffIds: [...defaultActiveBuffIds],
            runtimeInputs: {
                "wEngine:zzz_wiki_1553.self": {
                    effects: {
                        effect_wiki_1553_self_electric_dmg: { stacks: 1 },
                        effect_wiki_1553_self_basic_ultimate_def_ignore: { stacks: 1 },
                    },
                },
            },
        },
    })
    approx(r1Stack1.inCombat.panel.electricDmg, 0.125, "1 stack of Cordis Germina gives 12.5% Electric DMG")
    approx(
        r1Stack1.damage.events[0].finalDamage,
        atk * 0.938 * 1.25 * critMult * defNoIgnore * 0.8,
        "1 stack of Cordis Germina removes Basic 20% DEF Ignore completely",
    )
    approx(
        r1Stack1.damage.events[5].finalDamage,
        atk * 65.002 * (1 + 0.25 + 0.125 + 0.30) * critMult * defNoIgnore * 1.45 * 1.5,
        "1 stack of Cordis Germina removes Ultimate 20% DEF Ignore completely",
    )

    // Refinement 5 check: +23% CRIT Rate (total 52%), +20%*2 = +40% Electric DMG, 32% DEF Ignore on Basic & Ultimate
    const r5Stacks2 = calc({
        wEngineModificationLevel: 5,
        target,
        damage: { target, events: [testEvents[5]] },
    })
    const critMultR5 = 1 + (0.05 + 0.24 + 0.23) * 1.088
    const defIgnore32 = 794 / (794 + 952.8 * (1 - 0.32))
    approx(
        r5Stacks2.damage.events[0].finalDamage,
        atk * 65.002 * (1 + 0.25 + 0.40 + 0.30) * critMultR5 * defIgnore32 * 1.45 * 1.5,
        "R5 Cordis Germina hand oracle on Ultimate",
    )
}

// 6. Cinema 1 / 2 / 4 / 6 directional isolation + C2 EX-chained Slaughter anti-spillover + SkillGroup sum identity
{
    // C1 +30% CRIT DMG hits Downfall 1 & 2, NOT Slaughter or Ultimate
    const c1Res = calc({
        cinemaLevel: 1,
        combatBuffs: { activeBuffIds: [...defaultActiveBuffIds, "agent:seed.cinema.1"] },
        damage: {
            events: [
                skillEvent("basic", "basic_falling_petal_downfall_first"),
                skillEvent("basic", "basic_falling_petal_downfall_second"),
                skillEvent("basic", "basic_falling_petal_slaughter", "damage"),
                skillEvent("chain", "ultimate_clockwork_garden_bloom"),
            ],
        },
    })
    const c0Res = calc({
        cinemaLevel: 0,
        damage: {
            events: [
                skillEvent("basic", "basic_falling_petal_downfall_first"),
                skillEvent("basic", "basic_falling_petal_downfall_second"),
                skillEvent("basic", "basic_falling_petal_slaughter", "damage"),
                skillEvent("chain", "ultimate_clockwork_garden_bloom"),
            ],
        },
    })
    const expectedC1CritRatio = (1 + 0.44 * (1.088 + 0.3)) / (1 + 0.44 * 1.088)
    approx(c1Res.damage.events[0].finalDamage / c0Res.damage.events[0].finalDamage, expectedC1CritRatio, "C1 +30% CRIT DMG hits Downfall 1")
    approx(c1Res.damage.events[1].finalDamage / c0Res.damage.events[1].finalDamage, expectedC1CritRatio, "C1 +30% CRIT DMG hits Downfall 2")
    approx(c1Res.damage.events[2].finalDamage, c0Res.damage.events[2].finalDamage, "C1 does NOT spill over to Slaughter")
    approx(c1Res.damage.events[3].finalDamage, c0Res.damage.events[3].finalDamage, "C1 does NOT spill over to Ultimate")

    // C2: 20% encirclement DEF Ignore hits all moves (stacking with 20% signature on Basic to 40%), while 12*5%=60% (or 24*5%=120%) ONLY hits ex_chained_damage and NEVER hits normal damage!
    const c2Default12 = calc({
        cinemaLevel: 2,
        combatBuffs: { activeBuffIds: [...defaultActiveBuffIds, "agent:seed.cinema.1", "agent:seed.cinema.2"] },
        damage: {
            events: [
                skillEvent("basic", "basic_falling_petal_slaughter", "damage"),
                skillEvent("basic", "basic_falling_petal_slaughter", "ex_chained_damage"),
            ],
        },
    })
    // Normal Slaughter has +80% dmgBonus (1.8); EX-chained Slaughter at 12 stacks (60 energy) has +80% + 60% = +140% dmgBonus (2.4)
    approx(
        c2Default12.damage.events[1].finalDamage / c2Default12.damage.events[0].finalDamage,
        2.4 / 1.8,
        "C2 12-stack (60 energy) boosts EX-chained Slaughter by +60% dmgBonus while normal Slaughter stays untouched",
    )
    const c2Full24 = calc({
        cinemaLevel: 2,
        combatBuffs: {
            activeBuffIds: [...defaultActiveBuffIds, "agent:seed.cinema.1", "agent:seed.cinema.2"],
            runtimeInputs: {
                "agent:seed.cinema.2": {
                    effects: { "seed-c2-ex-chained-slaughter-dmg": { stacks: 24 } },
                },
            },
        },
        damage: {
            events: [
                skillEvent("basic", "basic_falling_petal_slaughter", "damage"),
                skillEvent("basic", "basic_falling_petal_slaughter", "ex_chained_damage"),
            ],
        },
    })
    approx(c2Full24.damage.events[0].finalDamage, c2Default12.damage.events[0].finalDamage, "Raising C2 energy stacks to 24 does NOT affect non-EX Slaughter")
    approx(
        c2Full24.damage.events[1].finalDamage / c2Default12.damage.events[0].finalDamage,
        3.0 / 1.8,
        "C2 24-stack (120 energy) boosts EX-chained Slaughter by +120% dmgBonus",
    )

    // C4 +20% Ultimate DMG hits Ultimate and NOT Chain Attack
    const c4Res = calc({
        cinemaLevel: 4,
        combatBuffs: { activeBuffIds: [...defaultActiveBuffIds, "agent:seed.cinema.4"] },
        damage: {
            events: [
                skillEvent("chain", "ultimate_clockwork_garden_bloom"),
                skillEvent("chain", "chain_hail_storm"),
            ],
        },
    })
    const c0ChainUlt = calc({
        cinemaLevel: 0,
        damage: {
            events: [
                skillEvent("chain", "ultimate_clockwork_garden_bloom"),
                skillEvent("chain", "chain_hail_storm"),
            ],
        },
    })
    approx(c4Res.damage.events[0].finalDamage / c0ChainUlt.damage.events[0].finalDamage, 2.0 / 1.8, "C4 +20% DMG hits Ultimate")
    approx(c4Res.damage.events[1].finalDamage, c0ChainUlt.damage.events[1].finalDamage, "C4 +20% DMG does NOT hit Chain Attack")

    // C6: +50% global CRIT DMG + 3 * single_laser (165%) === 1 * three_lasers (495%), and C6 laser does not eat Additional Ability or Dawn's Bloom Basic DMG
    const dawnsBloom4pc = [
        { setId: "zzz_wiki_1552", mainStat: { stat: "hpFlat", value: 2200 } },
        { setId: "zzz_wiki_1552", mainStat: { stat: "atkFlat", value: 316 } },
        { setId: "zzz_wiki_1552", mainStat: { stat: "defFlat", value: 184 } },
        { setId: "zzz_wiki_1552", mainStat: { stat: "critRate", value: 24 } },
    ]
    const c6Lasers = calc({
        cinemaLevel: 6,
        driveDiscs: dawnsBloom4pc,
        combatBuffs: {
            activeBuffIds: [...defaultActiveBuffIds, "agent:seed.cinema.6", "driveDisc4pc:zzz_wiki_1552.self"],
        },
        damage: {
            events: [
                skillEvent("cinema", "cinema_6_heart_theory_laser", "single_laser", { count: 3 }),
                skillEvent("cinema", "cinema_6_heart_theory_laser", "three_lasers", { count: 1 }),
            ],
        },
    })
    approx(c6Lasers.damage.events[0].finalDamage, c6Lasers.damage.events[1].finalDamage, "3x single_laser (165%) must equal 1x three_lasers (495%)")
    approx(c6Lasers.damage.events[0].multipliers.dmg, 1 + 0.25 + 0.25, "C6 cinema laser eats [围杀] +25% and signature +25% electricDmg, excluding Dawn's Bloom and Additional Ability")

    // SkillGroup sum identity across all 4 skill groups in both stunned and unstunned states, and count=2 scaling
    for (const group of agent.skillGroups) {
        for (const stunned of [true, false]) {
            const groupCalc = calc({
                cinemaLevel: 2,
                combatBuffs: { activeBuffIds: [...defaultActiveBuffIds, "agent:seed.cinema.1", "agent:seed.cinema.2"] },
                damage: {
                    events: [{ id: `ref_${group.id}`, kind: "skillGroup", skillGroupId: group.id, count: 1, stunned }],
                },
            })
            const expandedAtomicEvents = group.events.map((sub, idx) => ({ ...structuredClone(sub), id: `atomic_${idx}`, stunned }))
            const atomicCalc = calc({
                cinemaLevel: 2,
                combatBuffs: { activeBuffIds: [...defaultActiveBuffIds, "agent:seed.cinema.1", "agent:seed.cinema.2"] },
                damage: { events: expandedAtomicEvents },
            })
            approx(groupCalc.damage.totalFinalDamage, atomicCalc.damage.totalFinalDamage, `SkillGroup ${group.id} (stunned=${stunned}) equals sum of sub-events`)

            const groupCount2 = calc({
                cinemaLevel: 2,
                combatBuffs: { activeBuffIds: [...defaultActiveBuffIds, "agent:seed.cinema.1", "agent:seed.cinema.2"] },
                damage: {
                    events: [{ id: `ref2_${group.id}`, kind: "skillGroup", skillGroupId: group.id, count: 2, stunned }],
                },
            })
            approx(groupCount2.damage.totalFinalDamage, 2 * atomicCalc.damage.totalFinalDamage, `SkillGroup ${group.id} count=2 equals 2x atomic sum`)
        }
    }

    // Player-selectable __generated_hit_total candidate check on Seed's split Physical/Electric Basic & non-merge of Slaughter rows
    const basicCategory = skills.categories.find(c => c.id === "basic")
    const physWheel = basicCategory.moves.find(m => m.id === "basic_chrysanthemum_wheel_dance_physical")
    const elecWheel = basicCategory.moves.find(m => m.id === "basic_chrysanthemum_wheel_dance_electric")
    const slaughter = basicCategory.moves.find(m => m.id === "basic_falling_petal_slaughter")

    const physWheelTotal = damageSkillRowsWithGeneratedTotals(basicCategory, physWheel).find(r => r.id === GENERATED_HIT_TOTAL_ROW_ID)
    const elecWheelTotal = damageSkillRowsWithGeneratedTotals(basicCategory, elecWheel).find(r => r.id === GENERATED_HIT_TOTAL_ROW_ID)
    assert.deepEqual(physWheelTotal?.generatedFromRowIds, ["hit_1", "hit_2"])
    assert.deepEqual(elecWheelTotal?.generatedFromRowIds, ["hit_3", "hit_4"])
    assert.equal(
        damageSkillRowsWithGeneratedTotals(basicCategory, slaughter).some(r => r.id === GENERATED_HIT_TOTAL_ROW_ID),
        false,
        "Slaughter mutually-exclusive normal vs EX-chained rows must never merge into __generated_hit_total",
    )
    for (let lv = 1; lv <= 16; lv++) {
        approx(physWheelTotal.values[lv - 1], physWheel.rows[0].values[lv - 1] + physWheel.rows[1].values[lv - 1], `Seed L${lv} Physical Wheel total`)
        approx(elecWheelTotal.values[lv - 1], elecWheel.rows[0].values[lv - 1] + elecWheel.rows[1].values[lv - 1], `Seed L${lv} Electric Wheel total`)
    }
    const wheelTotalsPlusSlaughter = calc({
        damage: {
            events: [
                skillEvent("basic", "basic_chrysanthemum_wheel_dance_physical", GENERATED_HIT_TOTAL_ROW_ID, { stunned: false }),
                skillEvent("basic", "basic_chrysanthemum_wheel_dance_electric", GENERATED_HIT_TOTAL_ROW_ID, { stunned: false }),
                skillEvent("basic", "basic_falling_petal_slaughter", "damage", { stunned: false }),
            ],
        },
    })
    const wheelGroup = calc({
        damage: {
            events: [{ id: "wheel_grp", kind: "skillGroup", skillGroupId: "basic_wheel_dance_full_slaughter", count: 1, stunned: false }],
        },
    })
    approx(wheelTotalsPlusSlaughter.damage.totalFinalDamage, wheelGroup.damage.totalFinalDamage, "Seed Physical+Electric __generated_hit_total + Slaughter === full wheel group")
}

// 7. Cinema variants (0/1/6) resolution & All 8 scoring paths parity (including Dawn's Bloom 2pc+4pc directional Basic bonus)
for (const [cinema, expectedName, expectedExpandedLen] of [
    [0, "0影双强攻轮切单轮个人输出", 16],
    [1, "1影双强攻轮切单轮个人输出", 18],
    [2, "1影双强攻轮切单轮个人输出", 18],
    [5, "1影双强攻轮切单轮个人输出", 18],
    [6, "6影双强攻轮切单轮个人输出", 20],
]) {
    const resolved = resolveDefaultCalculationConfig(agent.defaultCalculationConfig, cinema)
    assert.equal(resolved.name.zhCN, expectedName, `C${cinema} variant name`)
    const expanded = expandCalculationEvents(resolved.events, agent, { strict: true }).events
    assert.equal(expanded.length, expectedExpandedLen, `C${cinema} expanded event length`)
}

const statIds = ["atkPct", "atkFlat", "electricDmg", "physicalDmg", "penRatio", "penFlat", "critRate", "critDmg"]
for (const [label, cinemaLevel, extraBuffs] of [
    ["Default Dual-Attack C0", 0, []],
    ["Default Dual-Attack C1", 1, ["agent:seed.cinema.1"]],
    ["Default Dual-Attack C2", 2, ["agent:seed.cinema.1", "agent:seed.cinema.2"]],
    ["Default Dual-Attack C6", 6, ["agent:seed.cinema.1", "agent:seed.cinema.2", "agent:seed.cinema.4", "agent:seed.cinema.6"]],
]) {
    const payload = buildInput({
        cinemaLevel,
        combatBuffs: {
            activeBuffIds: [...defaultActiveBuffIds, ...extraBuffs, "driveDisc4pc:zzz_wiki_1552.self"],
        },
        damage: {
            events: resolveDefaultCalculationConfig(agent.defaultCalculationConfig, cinemaLevel).events,
        },
    })
    const prepared = createInCombatPanelCalculator(catalog, payload)
    const values = [36, 316, 30, 0, 24, 18, 24, 48]
    const summary = new Map(statIds.map((stat, i) => [stat, values[i]]))
    const setIds = ["zzz_wiki_1552", "scanner-set-48ee0a14625f"]
    const setCounts = [4, 2]
    const sets = new Map([["zzz_wiki_1552", 4], ["scanner-set-48ee0a14625f", 2]])
    const setIndexById = new Map([["zzz_wiki_1552", 0], ["scanner-set-48ee0a14625f", 1]])
    const discs = [
        { setId: "zzz_wiki_1552", mainStat: { stat: "atkFlat", value: 316 }, subStats: [{ stat: "atkPct", value: 36 }] },
        { setId: "zzz_wiki_1552", mainStat: { stat: "critRate", value: 24 }, subStats: [{ stat: "critDmg", value: 48 }] },
        { setId: "zzz_wiki_1552", mainStat: { stat: "electricDmg", value: 30 }, subStats: [{ stat: "penFlat", value: 18 }] },
        { setId: "zzz_wiki_1552", mainStat: { stat: "penRatio", value: 24 } },
        { setId: "scanner-set-48ee0a14625f", mainStat: { stat: "hpFlat", value: 0 } },
        { setId: "scanner-set-48ee0a14625f", mainStat: { stat: "defFlat", value: 0 } },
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
    assert.ok(dense, `${label} dense kernel`)
    approx(dense.scoreDense(values, setCounts).finalDamage, truth, `${label} dense`)
    const fixed = dense.compileForSetCounts(setCounts)
    approx(fixed.scoreScalar(values).finalDamage, truth, `${label} fixed`)
    approx(fixed.scoreObjectiveScalar(values).finalDamage, truth, `${label} objectiveScalar`)
    approx(fixed.scoreCombinedScalar(values).finalDamage, truth, `${label} combinedScalar`)
}

// 8. Independent exhaustive Cartesian Top-10 oracle + browser runtime + Node Worker + 1458 dual-set pruning parity
function makeSeedInventory({ variants = 2, dualSets = false } = {}) {
    const sets4 = dualSets ? ["zzz_wiki_1552", "woodpecker_electro"] : ["zzz_wiki_1552"]
    const set2 = "scanner-set-48ee0a14625f"
    const slotMains = {
        1: ["hpFlat"],
        2: ["atkFlat"],
        3: ["defFlat"],
        4: ["critRate", "critDmg"],
        5: ["electricDmg", "penRatio"],
        6: ["atkPct"],
    }
    const maxMain = catalog.statRules.driveDisc.sRankMaxMainStat
    const discs = []
    let seq = 1
    for (let slot = 1; slot <= 6; slot++) {
        const setPool = slot <= 4 ? sets4 : [set2]
        const mains = slotMains[slot]
        for (const setId of setPool) {
            for (let v = 0; v < variants; v++) {
                const main = mains[v % mains.length]
                discs.push({
                    id: `seed_disc_${slot}_${setId}_${v + 1}`,
                    ownerId: "default",
                    setId,
                    partition: slot,
                    rarity: "S",
                    level: 15,
                    maxLevel: 15,
                    mainStat: { stat: main, value: maxMain[main] },
                    subStats: [
                        { stat: main === "critRate" ? "atkFlat" : "critRate", value: main === "critRate" ? 19 * (v + 1) : 2.4 * (v + 1) },
                        { stat: main === "critDmg" ? "penFlat" : "critDmg", value: main === "critDmg" ? 9 * (v + 1) : 4.8 * (3 - (v % 3)) },
                        { stat: main === "atkPct" ? "hpPct" : "atkPct", value: 3 * (v + 1) },
                    ],
                    source: { type: "test", sequence: seq++ },
                })
            }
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

function makeOptimizerRequest(cinemaLevel = 0, fourPieceSetIds = ["zzz_wiki_1552"]) {
    const extraCinemaBuffs = [1, 2, 4, 6]
        .filter(lv => lv <= cinemaLevel)
        .map(lv => `agent:seed.cinema.${lv}`)
    return {
        ...buildInput({
            cinemaLevel,
            combatBuffs: {
                activeBuffIds: [
                    ...defaultActiveBuffIds,
                    ...extraCinemaBuffs,
                    ...fourPieceSetIds.map(id => `driveDisc4pc:${id}.self`),
                ],
            },
        }),
        settings: {
            algorithm: "exact-super-bound",
            enableUpperBoundPruning: true,
            fourPieceSetIds,
            twoPieceSetIds: ["scanner-set-48ee0a14625f"],
            mainStatLimits: agent.preferredDriveDiscs.mainStatLimits,
            topN: 10,
        },
    }
}

const smallStore = makeSeedInventory({ variants: 2, dualSets: false })
const smallReq = makeOptimizerRequest(0, ["zzz_wiki_1552"])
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

// 1458 dual-set strict pruning vs exact-legacy at Cinema 2
const dualStore = makeSeedInventory({ variants: 3, dualSets: true })
const dualReq = makeOptimizerRequest(2, ["zzz_wiki_1552", "woodpecker_electro"])
const dualLegacy = optimizeDriveDiscs(catalog, dualStore, {
    ...dualReq,
    settings: { ...dualReq.settings, algorithm: "exact-legacy", enableUpperBoundPruning: false },
})
const dualSuperBound = optimizeDriveDiscs(catalog, dualStore, dualReq)
assert.equal(dualSuperBound.metrics.estimatedCombinationCount, 1458, "2 * 3^6 = 1458 legal dual-set combinations")
assert.equal(dualSuperBound.metrics.strictExact, true, "strictExact must be true")
assert.ok(Number(dualSuperBound.metrics.prunedBySuperBound ?? 0) > 0, "super-bound pruning must prune combinations")
assert.equal(
    Number(dualSuperBound.metrics.scoredCombinationCount ?? 0) + Number(dualSuperBound.metrics.prunedBySuperBound ?? 0),
    1458,
    "scored + pruned === 1458",
)
const topSig = res => res.results.map(r => ({ ids: Object.values(r.driveDiscIdsBySlot), score: Number(r.score.toFixed(6)) }))
assert.deepEqual(topSig(dualSuperBound), topSig(dualLegacy), "dual-set Top 10 exact parity")

// 9. Cinema-gated move suppression: C6 laser deals 0 across all scoring paths below C6 and positive damage at C6
{
    const laserEvents = [{
        id: "seed_c6_laser_gate",
        kind: "direct",
        damageElement: "electric",
        skillRef: {
            agentSkillId: "seed",
            categoryId: "cinema",
            moveId: "cinema_6_heart_theory_laser",
            rowId: "three_lasers",
            level: 1,
        },
        critMode: "expected",
        count: 1,
        stunned: true,
    }]
    const c0Payload = buildInput({ cinemaLevel: 0, damage: { events: laserEvents } })
    const c0Prepared = createInCombatPanelCalculator(catalog, c0Payload)
    const values = [36, 316, 30, 0, 24, 18, 24, 48]
    const summary = new Map(statIds.map((stat, i) => [stat, values[i]]))
    const setIds = ["zzz_wiki_1552", "scanner-set-48ee0a14625f"]
    const setCounts = [4, 2]
    const sets = new Map([["zzz_wiki_1552", 4], ["scanner-set-48ee0a14625f", 2]])
    const setIndexById = new Map([["zzz_wiki_1552", 0], ["scanner-set-48ee0a14625f", 1]])

    assert.equal(calculateInCombatPanel(catalog, c0Payload).damage.totalFinalDamage, 0, "Seed C6 laser at C0 normal === 0")
    assert.equal(calculateInCombatPanel(catalog, { ...c0Payload, includeWhiteBox: true }).damage.totalFinalDamage, 0, "Seed C6 laser at C0 whiteBox === 0")
    assert.equal(c0Prepared.calculate([]).damage.totalFinalDamage, 0, "Seed C6 laser at C0 prepared === 0")
    assert.equal(c0Prepared.scoreOnlyFromSummary(summary, sets).finalDamage, 0, "Seed C6 laser at C0 compiled === 0")
    assert.equal(c0Prepared.scoreOnlyFromIndexedSummary(values, statIds, setCounts, setIds, setIndexById).finalDamage, 0, "Seed C6 laser at C0 indexed === 0")
    const dense = c0Prepared.compileDensePanelScoreTarget({ statIds, setIds, setIndexById })
    assert.equal(dense.scoreDense(values, setCounts).finalDamage, 0, "Seed C6 laser at C0 dense === 0")
    assert.equal(dense.compileForSetCounts(setCounts).scoreScalar(values).finalDamage, 0, "Seed C6 laser at C0 fixed === 0")

    const c6Res = calculateInCombatPanel(catalog, buildInput({ cinemaLevel: 6, damage: { events: laserEvents } }))
    assert.ok(c6Res.damage.totalFinalDamage > 0, "Seed C6 laser at C6 must deal positive damage")
}

console.log("Seed: 16 moves/40 rows source check, Core A-F, Vanguard anti-double-dip, Physical/Electric & Cordis Germina 0/1/2 stack isolation, C1/C2/C4/C6 & SkillGroup sums, cinema lock gate, all 8 scoring paths and exhaustive/Node Worker Top 10 passed")
