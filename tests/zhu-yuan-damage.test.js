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
import { calculateCustomPanelInCombat } from "../core/customPanel-core.js"
import { createDriveDiscOptimizerRuntime } from "../core/driveDiscOptimizer-core.js"
import { validateMaintenanceItem } from "../core/maintenanceValidation.js"
import {
    GENERATED_HIT_TOTAL_ROW_ID,
    damageSkillRowsWithGeneratedTotals,
} from "../core/skillMultiplierCandidates.js"

const root = fileURLToPath(new URL("../", import.meta.url))
const catalog = await loadCalculatorContext(root)
const agent = catalog.agentsMap.get("zhu_yuan")
const skills = catalog.agentSkillsMap.get("zhu_yuan")
const signature = catalog.wEnginesMap.get("zzz_wiki_211")
assert.equal(agent.preferredDriveDiscs.defaultTwoPieceSetIds, undefined, "zhu_yuan should not preset extra 2pc drive disc restrictions")
const fixture = JSON.parse(readFileSync(new URL("./fixtures/zhu-yuan-source-values.json", import.meta.url), "utf8"))

const approx = (actual, expected, label = "value") => {
    assert.ok(
        Number.isFinite(actual) && Math.abs(actual - expected) <= 1e-8 * Math.max(1, Math.abs(expected)),
        `${label}: ${actual} != ${expected}`,
    )
}

const baseSkillLevels = { basic: 12, dodge: 12, assist: 12, special: 12, chain: 12, cinema: 1 }
const defaultActiveBuffIds = [
    "agent:zhu_yuan.corePassive",
    "agent:zhu_yuan.additionalAbility",
    "wEngine:zzz_wiki_211.self",
]

function buildInput(overrides = {}) {
    const base = {
        agentId: "zhu_yuan",
        coreSkillLevel: "F",
        cinemaLevel: 0,
        potentialLevel: 0,
        wEngineId: "zzz_wiki_211",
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
        skillRef: { agentSkillId: "zhu_yuan", categoryId, moveId, rowId },
        ...extra,
    }
}

// 1. Catalog presence, maintenance validation & sanitizer roundtrip, signature link & coverage check
assert.ok(agent, "zhu_yuan must exist in agents catalog")
assert.ok(skills, "zhu_yuan must exist in agent skills catalog")
assert.ok(agent.hidden !== true, "zhu_yuan must be visible in workbench and optimizer")
assert.equal(agent.defaultTeammates, undefined, "zhu_yuan must not preset default teammates")
assert.equal(catalog.teammateCombatBuffGroups.find(group => group.id === "zhu_yuan"), undefined, "zhu_yuan has no team-wide buffs and needs no teammate entry")
assert.equal(signature.relatedAgentId, "zhu_yuan", "Riot Suppressor Mark VI (zzz_wiki_211) must link relatedAgentId to zhu_yuan")
const chargedSignatureRule = signature.effect.selfBuff.effects.find(e => e.id === "effect_wiki_211_self_charged_ether_dmg")
assert.equal(chargedSignatureRule.type, "fixed", "Riot Suppressor 8 charges are available uses and must NOT multiply by 8")
assert.deepEqual(chargedSignatureRule.coverage, { default: 1, min: 0, max: 1, step: 0.1 }, "Riot Suppressor charged hit must expose adjustable coverage")

for (const [kind, item] of [["agents", agent], ["agentSkills", skills], ["w-engines", signature]]) {
    assert.deepEqual(validateMaintenanceItem(kind, item, catalog), { ok: true, errors: [] }, `${kind} validation`)
    const cleaned = cleanMaintenanceItem(kind, structuredClone(item), catalog)
    assert.deepEqual(validateMaintenanceItem(kind, cleaned, catalog), { ok: true, errors: [] }, `${kind} cleaned validation`)
}

// 2. Verify all 15 moves / 45 rows / 16 levels match pinned source fixture verbatim + 24 calibrated HoYoWiki diffs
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
assert.equal(checkedMoves, 15, "Zhu Yuan skill catalog must contain 15 moves")
assert.equal(checkedRows, 45, "Zhu Yuan skill catalog must contain 45 rows")
assert.equal(
    skills.categories.find(c => c.id === "assist").moves.find(m => m.id === "assist_quick_covering_shot").rows.find(r => r.id === "daze").values[7],
    68.2,
    "Covering Shot L8 daze must use verified 68.2% instead of HoYoWiki copy-paste typo 84.3%",
)
assert.equal(
    skills.categories.find(c => c.id === "chain").moves.find(m => m.id === "ultimate_eradication_mode_max").rows.find(r => r.id === "daze").values[11],
    194.07,
    "Ultimate L12 daze must preserve exact client 194.07% instead of truncated 194%",
)

// 3. Core skill none..F 7-step scaling & out-of-stun vs in-stun Enhanced Shotshell bonus
const coreExpected = [
    ["none", 844, 0.5, 0.2, 0.4],
    ["A", 844, 0.596, 0.233, 0.466],
    ["B", 869, 0.596, 0.266, 0.532],
    ["C", 869, 0.692, 0.3, 0.6],
    ["D", 894, 0.692, 0.333, 0.666],
    ["E", 894, 0.788, 0.366, 0.732],
    ["F", 919, 0.788, 0.4, 0.8],
]
for (const [coreLevel, agentAtkBase, outCritDmg, unstunnedBonus, stunnedBonus] of coreExpected) {
    const res = calc({
        coreSkillLevel: coreLevel,
        combatBuffs: { activeBuffIds: ["agent:zhu_yuan.corePassive"] },
        damage: {
            events: [
                skillEvent("basic", "basic_please_do_not_resist_enhanced", "hit_3", { stunned: false }),
                skillEvent("basic", "basic_please_do_not_resist_enhanced", "hit_3", { stunned: true }),
            ],
        },
    })
    approx(res.outOfCombat.panel.atk, agentAtkBase + 713, `Core ${coreLevel} out-of-combat ATK`)
    approx(res.outOfCombat.panel.critRate, 0.05, `Core ${coreLevel} out-of-combat CRIT Rate`)
    approx(res.outOfCombat.panel.critDmg, outCritDmg + 0.48, `Core ${coreLevel} out-of-combat CRIT DMG (+48% from Riot Suppressor)`)
    approx(res.damage.events[0].multipliers.dmg, 1 + unstunnedBonus, `Core ${coreLevel} unstunned Enhanced Shotshell dmg mult`)
    approx(res.damage.events[1].multipliers.dmg, 1 + stunnedBonus, `Core ${coreLevel} stunned Enhanced Shotshell dmg mult`)
}

// 4. Independent hand-calculated counterexample matrix: Assault vs Suppression, Physical vs Ether, Dash vs Basic, Stunned vs Unstunned, Signature 8-charge non-mult & coverage
{
    const target = {
        defense: 952.8,
        levelCoefficient: 794,
        stunMultiplierPercent: 150,
        resistanceByElement: { physical: 20, ether: -20, fire: 0, ice: 0, electric: 0, wind: 0 },
    }
    const matrixEvents = [
        // 0: Suppression Enhanced Basic hit_3 (Ether, stunned=false): Core F +40%, Signature +35% => +75%
        skillEvent("basic", "basic_please_do_not_resist_enhanced", "hit_3", { stunned: false }),
        // 1: Suppression Enhanced Basic hit_3 (Ether, stunned=true): Core F +80%, Signature +35% => +115%
        skillEvent("basic", "basic_please_do_not_resist_enhanced", "hit_3", { stunned: true }),
        // 2: Suppression Enhanced Dash (Ether, stunned=true): Core F +80%, Signature +35% => +115%
        skillEvent("dodge", "dodge_firepower_offensive_enhanced", "damage", { stunned: true }),
        // 3: Suppression Normal Shell Basic hit_3 (Physical, stunned=true): NO Core Passive, NO Signature etherDmg => +0%, Physical RES +20%
        skillEvent("basic", "basic_please_do_not_resist_physical", "hit_3", { stunned: true }),
        // 4: Suppression Normal Shell Dash (Physical, stunned=true): NO Core Passive, NO Signature etherDmg => +0%, Physical RES +20%
        skillEvent("dodge", "dodge_firepower_offensive_physical", "damage", { stunned: true }),
        // 5: Assault Mode Basic hit_1 (Physical, stunned=false): NO Core Passive, NO Signature etherDmg => +0%, Physical RES +20%
        skillEvent("basic", "basic_dont_move_physical", "hit_1", { stunned: false }),
        // 6: Assault Mode Basic 5th stage (rowId hit_3 on ether branch, stunned=true): NO Core Passive (no shell consumed!), YES Signature +35% (Ether Basic!) => +35%
        skillEvent("basic", "basic_dont_move_ether", "hit_3", { stunned: true }),
        // 7: Assault Mode Dash Firepower Surprise (Ether, stunned=true): NO Core Passive (Assault Mode!), YES Signature +35% (Ether Dash!) => +35%
        skillEvent("dodge", "dodge_firepower_surprise", "damage", { stunned: true }),
        // 8: EX Special Full Barrage (Ether, stunned=true): NO Core Passive, NO Signature Basic/Dash bonus => +0%
        skillEvent("special", "ex_special_full_barrage", "damage", { stunned: true }),
        // 9: Ultimate Eradication Mode MAX (Ether, stunned=true): NO Core Passive, NO Signature Basic/Dash bonus => +0%
        skillEvent("chain", "ultimate_eradication_mode_max", "damage", { stunned: true }),
    ]

    const res = calc({
        target,
        damage: { target, events: matrixEvents },
        includeWhiteBox: true,
    })

    // Base ATK = 919 + 713 = 1632
    // CRIT Rate = 0.05 (base) + 0.30 (Armed Coordination) + 0.15 (Riot Suppressor R1) = 0.50
    // CRIT DMG = 0.788 (Core F) + 0.48 (Riot Suppressor adv stat) = 1.268 => critMult = 1 + 0.50 * 1.268 = 1.634
    const atk = 1632
    const critMult = 1 + 0.5 * 1.268
    const defMult = 794 / (794 + 952.8)

    approx(res.inCombat.panel.atk, atk, "Zhu Yuan in-combat ATK")
    approx(res.inCombat.panel.critRate, 0.5, "Zhu Yuan in-combat CRIT Rate (5% + 30% + 15%)")
    approx(res.inCombat.panel.critDmg, 1.268, "Zhu Yuan in-combat CRIT DMG (78.8% + 48%)")

    // Verify all 10 counterexample events against independent hand calculation
    approx(res.damage.events[0].finalDamage, atk * 8.158 * 1.75 * critMult * defMult * 1.2 * 1.0, "0: Unstunned Enhanced Basic hit_3 (+40% Core + 35% Sig)")
    approx(res.damage.events[1].finalDamage, atk * 8.158 * 2.15 * critMult * defMult * 1.2 * 1.5, "1: Stunned Enhanced Basic hit_3 (+80% Core + 35% Sig)")
    approx(res.damage.events[2].finalDamage, atk * 2.723 * 2.15 * critMult * defMult * 1.2 * 1.5, "2: Stunned Enhanced Dash (+80% Core + 35% Sig)")
    approx(res.damage.events[3].finalDamage, atk * 3.226 * 1.0 * critMult * defMult * 0.8 * 1.5, "3: Stunned Physical Normal Shell Basic hit_3 (0% bonus)")
    approx(res.damage.events[4].finalDamage, atk * 1.076 * 1.0 * critMult * defMult * 0.8 * 1.5, "4: Stunned Physical Normal Shell Dash (0% bonus)")
    approx(res.damage.events[5].finalDamage, atk * 0.871 * 1.0 * critMult * defMult * 0.8 * 1.0, "5: Unstunned Assault Physical Basic hit_1 (0% bonus)")
    approx(res.damage.events[6].finalDamage, atk * 3.25 * 1.35 * critMult * defMult * 1.2 * 1.5, "6: Stunned Assault Ether Basic hit_5 (YES +35% Sig, NO Core)")
    approx(res.damage.events[7].finalDamage, atk * 1.112 * 1.35 * critMult * defMult * 1.2 * 1.5, "7: Stunned Assault Ether Dash (YES +35% Sig, NO Core)")
    approx(res.damage.events[8].finalDamage, atk * 11.748 * 1.0 * critMult * defMult * 1.2 * 1.5, "8: Stunned EX Special (0% Core/Sig)")
    approx(res.damage.events[9].finalDamage, atk * 39.554 * 1.0 * critMult * defMult * 1.2 * 1.5, "9: Stunned Ultimate (0% Core/Sig)")

    // Riot Suppressor charge coverage=0.5 halves +35% -> +17.5% without touching +15% CRIT Rate, and R5 gives +30% CRIT Rate & +70% charged etherDmg
    const halfChargeCoverage = calc({
        target,
        damage: { target, events: [matrixEvents[1]] },
        combatBuffs: {
            activeBuffIds: [...defaultActiveBuffIds],
            runtimeInputs: {
                "wEngine:zzz_wiki_211.self": {
                    effects: { effect_wiki_211_self_charged_ether_dmg: { coverage: 0.5 } },
                },
            },
        },
    })
    approx(halfChargeCoverage.inCombat.panel.critRate, 0.5, "Charge coverage=0.5 keeps +15% CRIT Rate unchanged")
    approx(halfChargeCoverage.damage.events[0].multipliers.dmg, 1 + 0.8 + 0.175, "Charge coverage=0.5 halves +35% to +17.5%")

    const r5Full = calc({
        wEngineModificationLevel: 5,
        target,
        damage: { target, events: [matrixEvents[1]] },
    })
    approx(r5Full.inCombat.panel.critRate, 0.65, "R5 Riot Suppressor raises CRIT Rate to 65%")
    approx(r5Full.damage.events[0].multipliers.dmg, 1 + 0.8 + 0.7, "R5 Riot Suppressor gives +70% charged Ether DMG (never 8x)")

    // Overcap CRIT Rate check: adding +60% CRIT Rate from discs clamps effective event critRate at 100% (1.0)
    const overcapCrit = calc({
        driveDiscs: [
            { setId: "woodpecker_electro", mainStat: { stat: "critRate", value: 24 }, subStats: [{ stat: "critRate", value: 36 }] },
            { setId: "woodpecker_electro", mainStat: { stat: "atkFlat", value: 0 } },
        ],
        damage: { events: [matrixEvents[1]] },
    })
    approx(overcapCrit.damage.events[0].multipliers.critRate, 1.0, "Direct damage CRIT Rate clamps cleanly at 100%")
}

// 5. Cinema 2 per-fire stacks (0..5), Cinema 4 25% Ether RES Ignore target isolation, Cinema 6 4x220% === 880%, and mutually exclusive SkillGroup sum identity
{
    const target = {
        defense: 952.8,
        levelCoefficient: 794,
        stunMultiplierPercent: 150,
        resistanceByElement: { physical: 0, ether: 20, fire: 0, ice: 0, electric: 0, wind: 0 },
    }
    const c2c4Events = [
        skillEvent("basic", "basic_please_do_not_resist_enhanced", "hit_3"),
        skillEvent("dodge", "dodge_firepower_offensive_enhanced", "damage"),
        skillEvent("basic", "basic_please_do_not_resist_physical", "hit_3"),
        skillEvent("basic", "basic_dont_move_ether", "hit_3"),
        skillEvent("dodge", "dodge_firepower_surprise", "damage"),
        skillEvent("special", "ex_special_full_barrage", "damage"),
        skillEvent("chain", "ultimate_eradication_mode_max", "damage"),
        skillEvent("cinema", "cinema_6_ether_afterglow_buckshot", "single_buckshot", { count: 4 }),
        skillEvent("cinema", "cinema_6_ether_afterglow_buckshot", "four_buckshots", { count: 1 }),
    ]

    const c4Full = calc({
        cinemaLevel: 6,
        target,
        combatBuffs: { activeBuffIds: [...defaultActiveBuffIds, "agent:zhu_yuan.cinema.2", "agent:zhu_yuan.cinema.4"] },
        damage: { target, events: c2c4Events },
    })
    // Events 0 & 1 (Enhanced Shotshell Basic & Dash): Core +80% + Sig +35% + C2 5*10%=+50% => +165% (2.65), Ether RES 20% - 25% Ignore => resMult 1.05
    approx(c4Full.damage.events[0].multipliers.dmg, 2.65, "C2 5-stack +50% hits Enhanced Basic")
    approx(c4Full.damage.events[0].multipliers.resistance, 1.05, "C4 25% Ether RES Ignore hits Enhanced Basic")
    approx(c4Full.damage.events[1].multipliers.dmg, 2.65, "C2 5-stack +50% hits Enhanced Dash")
    approx(c4Full.damage.events[1].multipliers.resistance, 1.05, "C4 25% Ether RES Ignore hits Enhanced Dash")

    // Counterexamples: NO spillover to Physical Suppression (2), Assault Ether Basic (3), Assault Ether Dash (4), EX Special (5), Ultimate (6), or C6 extra buckshots (7, 8)
    approx(c4Full.damage.events[2].multipliers.dmg, 1.0, "C2 does NOT spill over to Physical Suppression")
    approx(c4Full.damage.events[2].multipliers.resistance, 1.0, "C4 does NOT spill over to Physical Suppression")
    approx(c4Full.damage.events[3].multipliers.dmg, 1.35, "C2 does NOT spill over to Assault Ether Basic (only +35% Sig)")
    approx(c4Full.damage.events[3].multipliers.resistance, 0.8, "C4 does NOT spill over to Assault Ether Basic")
    approx(c4Full.damage.events[4].multipliers.dmg, 1.35, "C2 does NOT spill over to Assault Ether Dash (only +35% Sig)")
    approx(c4Full.damage.events[4].multipliers.resistance, 0.8, "C4 does NOT spill over to Assault Ether Dash")
    approx(c4Full.damage.events[5].multipliers.dmg, 1.0, "C2 does NOT spill over to EX Special")
    approx(c4Full.damage.events[5].multipliers.resistance, 0.8, "C4 does NOT spill over to EX Special")
    approx(c4Full.damage.events[6].multipliers.resistance, 0.8, "C4 does NOT spill over to Ultimate")
    approx(c4Full.damage.events[7].multipliers.resistance, 0.8, "C4 does NOT spill over to C6 extra buckshots")
    approx(c4Full.damage.events[7].finalDamage, c4Full.damage.events[8].finalDamage, "C6 4x single_buckshot (220%) must equal 1x four_buckshots (880%)")

    // C2 partial 2-stack check (e.g. first 2 trigger pulls = +20%)
    const c2TwoStacks = calc({
        cinemaLevel: 2,
        combatBuffs: {
            activeBuffIds: [...defaultActiveBuffIds, "agent:zhu_yuan.cinema.2"],
            runtimeInputs: {
                "agent:zhu_yuan.cinema.2": {
                    effects: { "zhu-yuan-c2-ether-ember-dmg": { stacks: 2 } },
                },
            },
        },
        damage: { events: [c2c4Events[0]] },
    })
    approx(c2TwoStacks.damage.events[0].multipliers.dmg, 1 + 0.8 + 0.35 + 0.2, "C2 2 stacks adds +20% etherDmg")

    // Mutually exclusive branch sum identity across all 4 SkillGroups
    for (const group of agent.skillGroups) {
        for (const stunned of [true, false]) {
            const groupCalc = calc({
                cinemaLevel: 4,
                combatBuffs: { activeBuffIds: [...defaultActiveBuffIds, "agent:zhu_yuan.cinema.2", "agent:zhu_yuan.cinema.4"] },
                damage: {
                    events: [{ id: `ref_${group.id}`, kind: "skillGroup", skillGroupId: group.id, count: 1, stunned }],
                },
            })
            const atomicEvents = group.events.map((sub, idx) => ({ ...structuredClone(sub), id: `atomic_${idx}`, stunned }))
            const atomicCalc = calc({
                cinemaLevel: 4,
                combatBuffs: { activeBuffIds: [...defaultActiveBuffIds, "agent:zhu_yuan.cinema.2", "agent:zhu_yuan.cinema.4"] },
                damage: { events: atomicEvents },
            })
            approx(groupCalc.damage.totalFinalDamage, atomicCalc.damage.totalFinalDamage, `SkillGroup ${group.id} (stunned=${stunned}) equals sum of sub-events`)

            const groupCount3 = calc({
                cinemaLevel: 4,
                combatBuffs: { activeBuffIds: [...defaultActiveBuffIds, "agent:zhu_yuan.cinema.2", "agent:zhu_yuan.cinema.4"] },
                damage: {
                    events: [{ id: `ref3_${group.id}`, kind: "skillGroup", skillGroupId: group.id, count: 3, stunned }],
                },
            })
            approx(groupCount3.damage.totalFinalDamage, 3 * atomicCalc.damage.totalFinalDamage, `SkillGroup ${group.id} count=3 equals 3x atomic sum`)
        }
    }

    // Player-selectable __generated_hit_total candidate verification across L1..L16 & anti-omission damage parity
    const basicCategory = skills.categories.find(c => c.id === "basic")
    const moveById = id => basicCategory.moves.find(m => m.id === id)

    const physDontMove = moveById("basic_dont_move_physical")
    const physDontMoveCandidates = damageSkillRowsWithGeneratedTotals(basicCategory, physDontMove)
    const physDontMoveTotal = physDontMoveCandidates.find(r => r.id === GENERATED_HIT_TOTAL_ROW_ID)
    assert.ok(physDontMoveTotal, "basic_dont_move_physical must expose __generated_hit_total for 1st + 3rd physical stages")
    assert.deepEqual(physDontMoveTotal.generatedFromRowIds, ["hit_1", "hit_2"], "Physical Don't Move total must include both 1st and 3rd stages")

    const etherDontMove = moveById("basic_dont_move_ether")
    const etherDontMoveCandidates = damageSkillRowsWithGeneratedTotals(basicCategory, etherDontMove)
    const etherDontMoveTotal = etherDontMoveCandidates.find(r => r.id === GENERATED_HIT_TOTAL_ROW_ID)
    assert.ok(etherDontMoveTotal, "basic_dont_move_ether must expose __generated_hit_total for 2nd + 4th + 5th ether stages")
    assert.deepEqual(etherDontMoveTotal.generatedFromRowIds, ["hit_1", "hit_2", "hit_3"], "Ether Don't Move total must include 2nd, 4th, and 5th stages (must NEVER drop 2nd stage)")
    approx(etherDontMoveTotal.values[11], 880.7, "L12 Ether Don't Move total must be 252.9 + 302.8 + 325.0 = 880.7% (not 627.8%)")
    approx(physDontMoveTotal.values[11], 361.9, "L12 Physical Don't Move total must be 87.1 + 274.8 = 361.9%")

    const physResist = moveById("basic_please_do_not_resist_physical")
    const physResistTotal = damageSkillRowsWithGeneratedTotals(basicCategory, physResist).find(r => r.id === GENERATED_HIT_TOTAL_ROW_ID)
    assert.deepEqual(physResistTotal.generatedFromRowIds, ["hit_1", "hit_2", "hit_3"])
    approx(physResistTotal.values[11], 537.8, "L12 Physical Please Do Not Resist total must be 537.8%")

    const enhResist = moveById("basic_please_do_not_resist_enhanced")
    const enhResistTotal = damageSkillRowsWithGeneratedTotals(basicCategory, enhResist).find(r => r.id === GENERATED_HIT_TOTAL_ROW_ID)
    assert.deepEqual(enhResistTotal.generatedFromRowIds, ["hit_1", "hit_2", "hit_3"])
    approx(enhResistTotal.values[11], 1360.4, "L12 Enhanced Please Do Not Resist total must be 1360.4%")

    for (let lv = 1; lv <= 16; lv++) {
        const idx = lv - 1
        approx(
            physDontMoveTotal.values[idx],
            physDontMove.rows[0].values[idx] + physDontMove.rows[1].values[idx],
            `L${lv} Physical Don't Move __generated_hit_total === stage 1 + stage 3`,
        )
        approx(
            etherDontMoveTotal.values[idx],
            etherDontMove.rows[0].values[idx] + etherDontMove.rows[1].values[idx] + etherDontMove.rows[2].values[idx],
            `L${lv} Ether Don't Move __generated_hit_total === stage 2 + stage 4 + stage 5`,
        )
        assert.ok(
            etherDontMoveTotal.values[idx] > etherDontMove.rows[1].values[idx] + etherDontMove.rows[2].values[idx] + 100,
            `L${lv} Ether Don't Move total must never omit stage 2`,
        )
        approx(
            physResistTotal.values[idx],
            physResist.rows[0].values[idx] + physResist.rows[1].values[idx] + physResist.rows[2].values[idx],
            `L${lv} Physical Please Do Not Resist __generated_hit_total`,
        )
        approx(
            enhResistTotal.values[idx],
            enhResist.rows[0].values[idx] + enhResist.rows[1].values[idx] + enhResist.rows[2].values[idx],
            `L${lv} Enhanced Please Do Not Resist __generated_hit_total`,
        )
    }

    // Verify calculateInCombatPanel on __generated_hit_total across L1, L12, L16 under asymmetric RES + Riot Suppressor + Dawn's Bloom 4pc
    const dawnsBloomDiscs = [
        { setId: "zzz_wiki_1552", mainStat: { stat: "hpFlat", value: 2200 } },
        { setId: "zzz_wiki_1552", mainStat: { stat: "atkFlat", value: 316 } },
        { setId: "zzz_wiki_1552", mainStat: { stat: "defFlat", value: 184 } },
        { setId: "zzz_wiki_1552", mainStat: { stat: "critDmg", value: 48 } },
    ]
    for (const lv of [1, 12, 16]) {
        for (const stunned of [false, true]) {
            const common = {
                target,
                driveDiscs: dawnsBloomDiscs,
                combatBuffs: {
                    activeBuffIds: [...defaultActiveBuffIds, "agent:zhu_yuan.cinema.2", "agent:zhu_yuan.cinema.4", "driveDisc4pc:zzz_wiki_1552.self"],
                },
            }
            const generatedBothBranches = calc({
                ...common,
                cinemaLevel: 4,
                damage: {
                    target,
                    skillLevelsByCategory: { ...baseSkillLevels, basic: lv },
                    events: [
                        skillEvent("basic", "basic_dont_move_physical", GENERATED_HIT_TOTAL_ROW_ID, { stunned }),
                        skillEvent("basic", "basic_dont_move_ether", GENERATED_HIT_TOTAL_ROW_ID, { stunned }),
                    ],
                },
            })
            const atomicPhys = calc({
                ...common,
                cinemaLevel: 4,
                damage: {
                    target,
                    skillLevelsByCategory: { ...baseSkillLevels, basic: lv },
                    events: [
                        skillEvent("basic", "basic_dont_move_physical", "hit_1", { stunned }),
                        skillEvent("basic", "basic_dont_move_physical", "hit_2", { stunned }),
                    ],
                },
            })
            const atomicEtherAllThree = calc({
                ...common,
                cinemaLevel: 4,
                damage: {
                    target,
                    skillLevelsByCategory: { ...baseSkillLevels, basic: lv },
                    events: [
                        skillEvent("basic", "basic_dont_move_ether", "hit_1", { stunned }),
                        skillEvent("basic", "basic_dont_move_ether", "hit_2", { stunned }),
                        skillEvent("basic", "basic_dont_move_ether", "hit_3", { stunned }),
                    ],
                },
            })
            const atomicEtherOmittedStage2 = calc({
                ...common,
                cinemaLevel: 4,
                damage: {
                    target,
                    skillLevelsByCategory: { ...baseSkillLevels, basic: lv },
                    events: [
                        skillEvent("basic", "basic_dont_move_ether", "hit_2", { stunned }),
                        skillEvent("basic", "basic_dont_move_ether", "hit_3", { stunned }),
                    ],
                },
            })
            const fullAssaultGroup = calc({
                ...common,
                cinemaLevel: 4,
                damage: {
                    target,
                    skillLevelsByCategory: { ...baseSkillLevels, basic: lv },
                    events: [{ id: "assault_grp", kind: "skillGroup", skillGroupId: "assault_basic_full_string", count: 1, stunned }],
                },
            })

            approx(generatedBothBranches.damage.events[0].finalDamage, atomicPhys.damage.totalFinalDamage, `L${lv} stunned=${stunned} Physical Don't Move __generated_hit_total damage`)
            approx(generatedBothBranches.damage.events[1].finalDamage, atomicEtherAllThree.damage.totalFinalDamage, `L${lv} stunned=${stunned} Ether Don't Move __generated_hit_total damage`)
            assert.ok(
                generatedBothBranches.damage.events[1].finalDamage > atomicEtherOmittedStage2.damage.totalFinalDamage * 1.35,
                `L${lv} stunned=${stunned} Ether Don't Move __generated_hit_total must strictly include stage 2 damage`,
            )
            approx(generatedBothBranches.damage.totalFinalDamage, fullAssaultGroup.damage.totalFinalDamage, `L${lv} stunned=${stunned} Physical+Ether __generated_hit_total === assault_basic_full_string`)

            // Also verify Please Do Not Resist __generated_hit_total vs its respective SkillGroups
            const genSuppression = calc({
                ...common,
                cinemaLevel: 4,
                damage: {
                    target,
                    skillLevelsByCategory: { ...baseSkillLevels, basic: lv },
                    events: [
                        skillEvent("basic", "basic_please_do_not_resist_physical", GENERATED_HIT_TOTAL_ROW_ID, { stunned }),
                        skillEvent("basic", "basic_please_do_not_resist_enhanced", GENERATED_HIT_TOTAL_ROW_ID, { stunned }),
                    ],
                },
            })
            const grpPhysSuppression = calc({
                ...common,
                cinemaLevel: 4,
                damage: {
                    target,
                    skillLevelsByCategory: { ...baseSkillLevels, basic: lv },
                    events: [{ id: "sup_p", kind: "skillGroup", skillGroupId: "suppression_physical_full_string", count: 1, stunned }],
                },
            })
            const grpEnhSuppression = calc({
                ...common,
                cinemaLevel: 4,
                damage: {
                    target,
                    skillLevelsByCategory: { ...baseSkillLevels, basic: lv },
                    events: [{ id: "sup_e", kind: "skillGroup", skillGroupId: "suppression_enhanced_full_string", count: 1, stunned }],
                },
            })
            approx(genSuppression.damage.events[0].finalDamage, grpPhysSuppression.damage.totalFinalDamage, `L${lv} stunned=${stunned} Physical Suppression __generated_hit_total === group`)
            approx(genSuppression.damage.events[1].finalDamage, grpEnhSuppression.damage.totalFinalDamage, `L${lv} stunned=${stunned} Enhanced Suppression __generated_hit_total === group`)
        }
    }
}

// 6. Cinema variants (0/1/6) resolution & All 8 scoring paths parity across 拂晓行纪 (zzz_wiki_2029) & 拂晓生花 (zzz_wiki_1552)
for (const [cinema, expectedName, expectedRepeats, expectedExpandedLen] of [
    [0, "0影单次失衡满弹爆发", 2, 9],
    [1, "1影单次失衡快速装填爆发", 3, 9],
    [2, "1影单次失衡快速装填爆发", 3, 9],
    [4, "1影单次失衡快速装填爆发", 3, 9],
    [6, "6影单次失衡余温鹿弹爆发", 3, 10],
]) {
    const resolved = resolveDefaultCalculationConfig(agent.defaultCalculationConfig, cinema)
    assert.equal(resolved.name.zhCN, expectedName, `C${cinema} variant name`)
    assert.equal(resolved.events.find(e => e.id === "zhu_yuan_stun_suppression_string").count, expectedRepeats, `C${cinema} magazine repeats`)
    const expanded = expandCalculationEvents(resolved.events, agent, { strict: true }).events
    assert.equal(expanded.length, expectedExpandedLen, `C${cinema} expanded event length`)
}

const statIds = ["atkPct", "atkFlat", "etherDmg", "physicalDmg", "penRatio", "penFlat", "critRate", "critDmg"]
for (const [label, cinemaLevel, extraBuffs, fourSetId] of [
    ["Single-Stun C0 Dawn Journey", 0, [], "zzz_wiki_2029"],
    ["Single-Stun C1 Dawn Bloom", 1, [], "zzz_wiki_1552"],
    ["Single-Stun C2 Dawn Journey", 2, ["agent:zhu_yuan.cinema.2"], "zzz_wiki_2029"],
    ["Single-Stun C6 Chaotic Metal", 6, ["agent:zhu_yuan.cinema.2", "agent:zhu_yuan.cinema.4"], "chaotic_metal"],
]) {
    const payload = buildInput({
        cinemaLevel,
        combatBuffs: {
            activeBuffIds: [...defaultActiveBuffIds, ...extraBuffs, `driveDisc4pc:${fourSetId}.self`],
        },
        damage: {
            events: resolveDefaultCalculationConfig(agent.defaultCalculationConfig, cinemaLevel).events,
        },
    })
    const prepared = createInCombatPanelCalculator(catalog, payload)
    const values = [36, 316, 30, 0, 24, 18, 24, 48]
    const summary = new Map(statIds.map((stat, i) => [stat, values[i]]))
    const setIds = [fourSetId, "scanner-set-48ee0a14625f"]
    const setCounts = [4, 2]
    const sets = new Map([[fourSetId, 4], ["scanner-set-48ee0a14625f", 2]])
    const setIndexById = new Map([[fourSetId, 0], ["scanner-set-48ee0a14625f", 1]])
    const discs = [
        { setId: fourSetId, mainStat: { stat: "atkFlat", value: 316 }, subStats: [{ stat: "atkPct", value: 36 }] },
        { setId: fourSetId, mainStat: { stat: "critDmg", value: 48 }, subStats: [{ stat: "critRate", value: 24 }] },
        { setId: fourSetId, mainStat: { stat: "etherDmg", value: 30 }, subStats: [{ stat: "penFlat", value: 18 }] },
        { setId: fourSetId, mainStat: { stat: "penRatio", value: 24 } },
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

// 7. Independent exhaustive Cartesian Top-10 oracle + browser runtime + Node Worker + 1458 dual-set pruning parity
function makeZhuYuanInventory({ variants = 2, dualSets = false } = {}) {
    const sets4 = dualSets ? ["zzz_wiki_2029", "zzz_wiki_1552"] : ["zzz_wiki_2029"]
    const set2 = "woodpecker_electro"
    const slotMains = {
        1: ["hpFlat"],
        2: ["atkFlat"],
        3: ["defFlat"],
        4: ["critDmg", "atkPct"],
        5: ["etherDmg", "penRatio"],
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
                    id: `zy_disc_${slot}_${setId}_${v + 1}`,
                    ownerId: "default",
                    setId,
                    partition: slot,
                    rarity: "S",
                    level: 15,
                    maxLevel: 15,
                    mainStat: { stat: main, value: maxMain[main] },
                    subStats: [
                        { stat: "critRate", value: 2.4 * (v + 1) },
                        { stat: main === "critDmg" ? "penFlat" : "critDmg", value: main === "critDmg" ? 9 * (v + 1) : 4.8 * (3 - (v % 3)) },
                        { stat: main === "atkPct" ? "atkFlat" : "atkPct", value: main === "atkPct" ? 19 * (v + 1) : 3 * (v + 1) },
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

function makeOptimizerRequest(cinemaLevel = 0, fourPieceSetIds = ["zzz_wiki_2029"]) {
    const extraCinemaBuffs = [2, 4]
        .filter(lv => lv <= cinemaLevel)
        .map(lv => `agent:zhu_yuan.cinema.${lv}`)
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
            twoPieceSetIds: ["woodpecker_electro"],
            mainStatLimits: agent.preferredDriveDiscs.mainStatLimits,
            topN: 10,
        },
    }
}

const smallStore = makeZhuYuanInventory({ variants: 2, dualSets: false })
const smallReq = makeOptimizerRequest(0, ["zzz_wiki_2029"])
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

// 1458 dual-set strict pruning vs exact-legacy at Cinema 4
const dualStore = makeZhuYuanInventory({ variants: 3, dualSets: true })
const dualReq = makeOptimizerRequest(4, ["zzz_wiki_2029", "zzz_wiki_1552"])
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

// 8. Auto 4+2 (unrestricted twoPieceSetIds) exhaustive Top-10 parity
{
    const auto2Store = makeZhuYuanInventory({ variants: 2, dualSets: false })
    const maxMain = catalog.statRules.driveDisc.sRankMaxMainStat
    // Add competing 2pc set discs on slots 5 and 6 so optimizer chooses between two 2pc bonuses automatically
    auto2Store.driveDiscs.push(
        {
            id: "zy_disc_5_branch_1",
            ownerId: "default",
            setId: "scanner-set-48ee0a14625f",
            partition: 5,
            rarity: "S",
            level: 15,
            maxLevel: 15,
            mainStat: { stat: "etherDmg", value: maxMain.etherDmg },
            subStats: [{ stat: "critRate", value: 4.8 }, { stat: "critDmg", value: 14.4 }, { stat: "atkPct", value: 6 }],
            source: { type: "test", sequence: 901 },
        },
        {
            id: "zy_disc_6_branch_1",
            ownerId: "default",
            setId: "scanner-set-48ee0a14625f",
            partition: 6,
            rarity: "S",
            level: 15,
            maxLevel: 15,
            mainStat: { stat: "atkPct", value: maxMain.atkPct },
            subStats: [{ stat: "critRate", value: 4.8 }, { stat: "critDmg", value: 14.4 }, { stat: "atkFlat", value: 38 }],
            source: { type: "test", sequence: 902 },
        },
    )
    const auto2Req = {
        ...makeOptimizerRequest(0, ["zzz_wiki_2029"]),
        settings: {
            algorithm: "exact-super-bound",
            enableUpperBoundPruning: true,
            fourPieceSetIds: ["zzz_wiki_2029"],
            mainStatLimits: agent.preferredDriveDiscs.mainStatLimits,
            topN: 10,
        },
    }
    const auto2Buckets = Array.from({ length: 6 }, (_, i) => auto2Store.driveDiscs.filter(d => d.partition === i + 1))
    const auto2Oracle = []
    function enumAuto2(chosen) {
        if (chosen.length === 6) {
            const counts = new Map()
            for (const d of chosen) counts.set(d.setId, (counts.get(d.setId) ?? 0) + 1)
            if ((counts.get("zzz_wiki_2029") ?? 0) >= 4) {
                auto2Oracle.push({
                    ids: chosen.map(d => d.id),
                    score: calculateInCombatPanel(catalog, { ...auto2Req, driveDiscs: chosen }).damage.totalFinalDamage,
                })
            }
            return
        }
        for (const d of auto2Buckets[chosen.length]) enumAuto2([...chosen, d])
    }
    enumAuto2([])
    auto2Oracle.sort((a, b) => b.score - a.score || a.ids.join("|").localeCompare(b.ids.join("|")))
    const auto2Result = optimizeDriveDiscs(catalog, auto2Store, auto2Req)
    assert.equal(auto2Result.results.length, 10, "auto 4+2 Top 10 length")
    auto2Result.results.forEach((entry, idx) => {
        assert.deepEqual(Object.values(entry.driveDiscIdsBySlot), auto2Oracle[idx].ids, `auto 4+2 rank ${idx + 1} ids`)
        approx(entry.score, auto2Oracle[idx].score, `auto 4+2 rank ${idx + 1} score`)
    })
}

// 9. PR #159 out-of-combat rounding + in-combat atkPct (Dawn Journey 4pc) + crit/expected displayDamage contract
{
    const sampleDiscs = [
        { setId: "zzz_wiki_2029", partition: 1, mainStat: { stat: "hpFlat", value: 2200 }, subStats: [{ stat: "atkPct", value: 9 }, { stat: "critRate", value: 7.2 }] },
        { setId: "zzz_wiki_2029", partition: 2, mainStat: { stat: "atkFlat", value: 316 }, subStats: [{ stat: "critDmg", value: 14.4 }, { stat: "atkPct", value: 6 }] },
        { setId: "zzz_wiki_2029", partition: 3, mainStat: { stat: "defFlat", value: 184 }, subStats: [{ stat: "critRate", value: 4.8 }, { stat: "critDmg", value: 9.6 }] },
        { setId: "zzz_wiki_2029", partition: 4, mainStat: { stat: "critDmg", value: 48 }, subStats: [{ stat: "atkPct", value: 9 }, { stat: "critRate", value: 4.8 }] },
        { setId: "woodpecker_electro", partition: 5, mainStat: { stat: "etherDmg", value: 30 }, subStats: [{ stat: "atkFlat", value: 38 }, { stat: "critDmg", value: 9.6 }] },
        { setId: "woodpecker_electro", partition: 6, mainStat: { stat: "atkPct", value: 30 }, subStats: [{ stat: "critRate", value: 7.2 }, { stat: "critDmg", value: 9.6 }] },
    ]
    const makeSingleShot = critMode => calculateInCombatPanel(catalog, buildInput({
        cinemaLevel: 0,
        driveDiscs: sampleDiscs,
        combatBuffs: {
            activeBuffIds: [...defaultActiveBuffIds, "driveDisc4pc:zzz_wiki_2029.self"],
        },
        damage: {
            events: [skillEvent("basic", "basic_please_do_not_resist_enhanced", "hit_3", { critMode, stunned: true })],
        },
    }))
    const critRes = makeSingleShot("crit")
    const expectedRes = makeSingleShot("expected")
    assert.ok(Number.isInteger(critRes.outOfCombat.panel.atk), "Out-of-combat ATK must be integer-rounded per PR #159")
    approx(
        critRes.inCombat.panel.atk,
        critRes.outOfCombat.panel.atk * (1 + 0.10),
        "Dawn Journey 4pc in-combat +10% atkPct must multiply rounded out-of-combat ATK",
    )
    assert.equal(
        critRes.damage.events[0].displaySingleDamage,
        Math.ceil(critRes.damage.events[0].singleDamage),
        "Crit mode must attach ceiled displaySingleDamage",
    )
    assert.equal(expectedRes.damage.events[0].displayDamage, undefined, "Expected mode must not attach deterministic displayDamage")
    assert.equal(expectedRes.damage.displayTotalDamage, undefined, "Expected mode must not attach deterministic displayTotalDamage")
}

// 10. Cinema-gated move suppression: C6 buckshot deals 0 across all scoring paths + custom panel below C6 and positive at C6
{
    const buckshotEvents = [{
        id: "zy_c6_buckshot_gate",
        kind: "direct",
        damageElement: "ether",
        skillRef: {
            agentSkillId: "zhu_yuan",
            categoryId: "cinema",
            moveId: "cinema_6_ether_afterglow_buckshot",
            rowId: "four_buckshots",
            level: 1,
        },
        critMode: "expected",
        count: 1,
        stunned: true,
    }]
    const c0Payload = buildInput({ cinemaLevel: 0, damage: { events: buckshotEvents } })
    const c0Prepared = createInCombatPanelCalculator(catalog, c0Payload)
    const values = [36, 316, 30, 0, 24, 18, 24, 48]
    const summary = new Map(statIds.map((stat, i) => [stat, values[i]]))
    const setIds = ["zzz_wiki_2029", "scanner-set-48ee0a14625f"]
    const setCounts = [4, 2]
    const sets = new Map([["zzz_wiki_2029", 4], ["scanner-set-48ee0a14625f", 2]])
    const setIndexById = new Map([["zzz_wiki_2029", 0], ["scanner-set-48ee0a14625f", 1]])

    assert.equal(calculateInCombatPanel(catalog, c0Payload).damage.totalFinalDamage, 0, "Zhu Yuan C6 buckshot at C0 normal === 0")
    assert.equal(calculateInCombatPanel(catalog, { ...c0Payload, includeWhiteBox: true }).damage.totalFinalDamage, 0, "Zhu Yuan C6 buckshot at C0 whiteBox === 0")
    assert.equal(c0Prepared.calculate([]).damage.totalFinalDamage, 0, "Zhu Yuan C6 buckshot at C0 prepared === 0")
    assert.equal(c0Prepared.scoreOnlyFromSummary(summary, sets).finalDamage, 0, "Zhu Yuan C6 buckshot at C0 compiled === 0")
    assert.equal(c0Prepared.scoreOnlyFromIndexedSummary(values, statIds, setCounts, setIds, setIndexById).finalDamage, 0, "Zhu Yuan C6 buckshot at C0 indexed === 0")
    const dense = c0Prepared.compileDensePanelScoreTarget({ statIds, setIds, setIndexById })
    assert.equal(dense.scoreDense(values, setCounts).finalDamage, 0, "Zhu Yuan C6 buckshot at C0 dense === 0")
    assert.equal(dense.compileForSetCounts(setCounts).scoreScalar(values).finalDamage, 0, "Zhu Yuan C6 buckshot at C0 fixed === 0")
    assert.equal(
        calculateCustomPanelInCombat(catalog, {
            ...c0Payload,
            customPanelConfig: {
                panel: { atk: 3000, critRate: 50, critDmg: 150, etherDmg: 30 },
                fourPieceSetId: "zzz_wiki_2029",
                twoPieceSetId: "woodpecker_electro",
            },
        }).damage.totalFinalDamage,
        0,
        "Zhu Yuan C6 buckshot at C0 customPanel === 0",
    )

    const c6Res = calculateInCombatPanel(catalog, buildInput({ cinemaLevel: 6, damage: { events: buckshotEvents } }))
    assert.ok(c6Res.damage.totalFinalDamage > 0, "Zhu Yuan C6 buckshot at C6 must deal positive damage")
}

console.log("Zhu Yuan: 15 moves/45 rows source check, Core A-F stun/unstunned, Assault/Suppression & Physical/Ether & Riot Suppressor 8-charge matrix, C1/C2/C4/C6 & SkillGroup sums, cinema lock gate, auto 4+2, PR #159 rounding, all 8 scoring paths and exhaustive/Node Worker Top 10 passed")
