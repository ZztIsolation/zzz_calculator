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
const agent = catalog.agentsMap.get("zhao")
const skills = catalog.agentSkillsMap.get("zhao")
const signature = catalog.wEnginesMap.get("zzz_wiki_1753")
const fixture = JSON.parse(readFileSync(new URL("./fixtures/zhao-source-values.json", import.meta.url), "utf8"))

const approx = (actual, expected, label = "value") => {
    assert.ok(
        Number.isFinite(actual) && Math.abs(actual - expected) <= 1e-8 * Math.max(1, Math.abs(expected)),
        `${label}: ${actual} != ${expected}`,
    )
}

const baseSkillLevels = { basic: 12, dodge: 12, assist: 12, special: 12, chain: 12 }
// Legacy ATK-only baseline without HP skillBuff; HP tests add HP_BUFF explicitly.
const defaultActiveBuffIds = [
    "agent:zhao.corePassive",
    "agent:zhao.additionalAbility",
    "wEngine:zzz_wiki_1753.team",
]
const HP_BUFF = "agent:zhao.skill.charged_verdict"
const VERDICT_HP_EFF = "zhao-charge-basic_final_verdict"
const CHAIN_HP_EFF = "zhao-charge-chain_temporary_partnership"
const ASSIST_HP_EFF = "zhao-charge-assist_followup_frostlight_reflection"
const defaultObjectiveActiveBuffIds = [...defaultActiveBuffIds, HP_BUFF]

function buildInput(overrides = {}) {
    const cinemaLevel = overrides.cinemaLevel ?? 0
    const base = {
        agentId: "zhao",
        coreSkillLevel: "F",
        cinemaLevel,
        potentialLevel: 0,
        wEngineId: "zzz_wiki_1753",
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
        skillRef: { agentSkillId: "zhao", categoryId, moveId, rowId },
        ...extra,
    }
}

// 1. Catalog presence, maintenance validation & sanitizer roundtrip, signature link & preserved teammate IDs
assert.ok(agent, "zhao must exist in agents catalog")
assert.ok(skills, "zhao must exist in agent skills catalog")
assert.ok(agent.hidden !== true, "zhao must be visible in workbench and optimizer")
assert.equal(agent.images.portrait, "/assets/agents/zhao-0a972729.webp", "zhao portrait path")
assert.equal(agent.images.icon, undefined, "main agent entries must use images.portrait, not images.icon")
assert.equal(agent.defaultTeammates, undefined, "zhao must not preset default teammates")
assert.equal(agent.preferredDriveDiscs.defaultTwoPieceSetIds, undefined, "zhao should not preset extra 2pc drive disc restrictions")
assert.equal(signature.relatedAgentId, "zhao", "Half-Sugar Snow Bunny (zzz_wiki_1753) must link relatedAgentId to zhao")

const zhaoTeammateBuffIds = [
    "buff_7a09645b2f",
    "zhao.additional.cohesion",
    "zhao.cinema_1.off_field_res_ignore",
    "zhao.cinema_2.heal_team_atk_pct",
]
const zhaoTeammateGroup = catalog.teammateCombatBuffGroups.find(group => group.id === "zhao")
assert.ok(zhaoTeammateGroup, "zhao teammate group must remain in combat_buffs.json")
assert.deepEqual(
    zhaoTeammateGroup.buffs.map(buff => buff.id),
    zhaoTeammateBuffIds,
    "Existing Zhao teammate buff IDs (including split core & additional) must remain intact",
)
assert.equal(zhaoTeammateGroup.images.icon, agent.images.portrait, "Zhao teammate icon must equal main agent portrait")
for (const buff of zhaoTeammateGroup.buffs) {
    for (const effect of buff.effects) {
        assert.deepEqual(
            effect.requirement?.excludedAgentIds,
            ["zhao"],
            `${buff.id}/${effect.id} must exclude zhao as main agent`,
        )
    }
}

for (const cinemaBuff of agent.combatBuffs.cinemaBuffs) {
    assert.notEqual(cinemaBuff.defaultChecked, true, `cinema ${cinemaBuff.cinemaLevel} must not set defaultChecked: true`)
}

for (const [kind, item] of [["agents", agent], ["agentSkills", skills], ["w-engines", signature]]) {
    assert.deepEqual(validateMaintenanceItem(kind, item, catalog), { ok: true, errors: [] }, `${kind} validation`)
    const cleaned = cleanMaintenanceItem(kind, structuredClone(item), catalog)
    assert.deepEqual(validateMaintenanceItem(kind, cleaned, catalog), { ok: true, errors: [] }, `${kind} cleaned validation`)
}

// 2. Verify all 13 moves / 34 rows / 16 levels match pinned source fixture verbatim + split & typo calibration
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
assert.equal(checkedMoves, 13, "Zhao skill catalog must contain 13 moves")
assert.equal(checkedRows, 34, "Zhao skill catalog must contain 34 rows")
assert.equal(
    skills.categories.find(c => c.id === "special").moves.find(m => m.id === "special_shatter_ice_chill").rows.find(r => r.id === "damage").values[11],
    114.1,
    "Special Shatter Ice Chill L12 must use client 114.1% instead of HoYoWiki typo 141.1%",
)
assert.equal(
    skills.categories.find(c => c.id === "basic").moves.find(m => m.id === "basic_piercing_verdict_physical").damageElement,
    "physical",
    "Piercing Verdict hit 1 must be split as physical",
)
assert.equal(
    skills.categories.find(c => c.id === "basic").moves.find(m => m.id === "basic_piercing_verdict_ice").damageElement,
    "ice",
    "Piercing Verdict hits 2-5 must be split as ice",
)
assert.equal(
    skills.categories.find(c => c.id === "assist").moves.find(m => m.id === "assist_entry_frost_burst").name.zhCN,
    "登场技：霜迸",
    "Entry Skill name must preserve Nanoka title 霜迸",
)

// 3. Core skill none..F 7-step scaling, out-of-combat HP% (with/without discs & sig) and ATK base, ER unchanged
const coreExpected = [
    ["none", 0, 690, 0.8, 100],
    ["A", 0.06, 690, 0.9, 250],
    ["B", 0.06, 715, 1.0, 400],
    ["C", 0.12, 715, 1.1, 550],
    ["D", 0.12, 740, 1.2, 700],
    ["E", 0.18, 740, 1.3, 850],
    ["F", 0.18, 765, 1.4, 1000],
]
for (const [coreLevel, coreHpPct, agentAtkBase, critPer1000Pct, veilAtk] of coreExpected) {
    // 3a. Without signature HP% (Caesar sig Tusks of Fury / 奔袭獠牙 zzz_wiki_799 has impact 18% and atkBase 713)
    const noHpSig = calc({
        coreSkillLevel: coreLevel,
        wEngineId: "zzz_wiki_799",
        combatBuffs: { activeBuffIds: ["agent:zhao.corePassive"] },
        damage: { events: [skillEvent("chain", "ultimate_bunny_combo")] },
    })
    const expectedNoHpSigOutHp = Math.ceil(9117 * (1 + coreHpPct) - 1e-9)
    const expectedOutAtk = agentAtkBase + 713
    approx(noHpSig.outOfCombat.panel.hp, expectedNoHpSigOutHp, `Core ${coreLevel} (no HP% wEngine/discs) out-of-combat HP`)
    approx(noHpSig.outOfCombat.panel.atk, expectedOutAtk, `Core ${coreLevel} out-of-combat ATK`)
    approx(noHpSig.outOfCombat.panel.energyRegen, 1.2, `Core ${coreLevel} out-of-combat ER`)

    // 3b. With Half-Sugar Snow Bunny (hpPct +30%) and no discs
    const withSig = calc({
        coreSkillLevel: coreLevel,
        combatBuffs: { activeBuffIds: ["agent:zhao.corePassive"] },
        damage: { events: [skillEvent("chain", "ultimate_bunny_combo")] },
    })
    const expectedSigOutHp = Math.ceil(9117 * (1 + coreHpPct + 0.30) - 1e-9)
    approx(withSig.outOfCombat.panel.hp, expectedSigOutHp, `Core ${coreLevel} (with sig HP%+30%) out-of-combat HP`)
    approx(withSig.inCombat.panel.hp, expectedSigOutHp * 1.05, `Core ${coreLevel} in-combat HP (+5% Ether Veil)`)
    approx(withSig.inCombat.panel.atk, expectedOutAtk + veilAtk, `Core ${coreLevel} in-combat ATK (+${veilAtk})`)
    approx(
        withSig.inCombat.panel.critRate,
        0.05 + (expectedSigOutHp * critPer1000Pct) / 100000,
        `Core ${coreLevel} HP->CRIT Rate conversion`,
    )
}

// 3c. With drive disc HP% (Core F + sig 30% + 4pc Yunkui 2pc 10% + slots 4/5/6 HP% 90% = +148%)
{
    const hpDiscs = [
        { setId: "yunkui_tales", partition: 1, mainStat: { stat: "hpFlat", value: 0 } },
        { setId: "yunkui_tales", partition: 2, mainStat: { stat: "atkFlat", value: 0 } },
        { setId: "none", partition: 4, mainStat: { stat: "hpPct", value: 30 } },
        { setId: "none", partition: 5, mainStat: { stat: "hpPct", value: 30 } },
        { setId: "none", partition: 6, mainStat: { stat: "hpPct", value: 30 } },
    ]
    const res = calc({ driveDiscs: hpDiscs, combatBuffs: { activeBuffIds: [] }, damage: { events: [] } })
    approx(res.outOfCombat.panel.hp, Math.ceil(9117 * (1 + 0.18 + 0.30 + 0.10 + 0.90) - 1e-9), "Core F + sig + Yunkui 2pc + 3x HP% main out-of-combat HP = 22611")
}

// 3d. Cohesion (additionalAbility) threshold boundaries & non-feedback of in-combat HP%
for (const [hpFlat, expectedOutHp, expectedDmgBonus] of [
    [0, 13494, 0.10],
    [1505, 14999, 0.10],
    [1506, 15000, 0.10],
    [1905, 15399, 0.10],
    [1906, 15400, 0.11],
    [13505, 26999, 0.39],
    [13506, 27000, 0.40],
    [15000, 28494, 0.40],
]) {
    const res = calc({
        driveDiscs: [{ setId: "none", partition: 1, mainStat: { stat: "hpFlat", value: hpFlat } }],
        combatBuffs: { activeBuffIds: ["agent:zhao.corePassive", "agent:zhao.additionalAbility", "wEngine:zzz_wiki_1753.team"] },
        damage: { events: [skillEvent("chain", "ultimate_bunny_combo")] },
    })
    approx(res.outOfCombat.panel.hp, expectedOutHp, `Cohesion boundary hpFlat=${hpFlat} out-of-combat HP`)
    approx(res.inCombat.panel.dmgBonus, expectedDmgBonus, `Cohesion boundary outHp=${expectedOutHp} dmgBonus (in-combat HP% must NOT feed back)`)
    // Core HP -> CRIT Rate also reads out-of-combat HP (not boosted by +5% Veil or +10% sig team HP%)
    approx(
        res.inCombat.panel.critRate,
        0.05 + (expectedOutHp * 1.4) / 100000,
        `Core CRIT Rate boundary outHp=${expectedOutHp} must NOT feed back in-combat HP%`,
    )
}

// 4. Independent hand-calculated matrix: Default Ult, C1 allResIgnore, C2 self +20% ATK, C4 target isolation, C6 x1.25 core CRIT Rate (and off-core = 0)
{
    const target = {
        defense: 952.8,
        levelCoefficient: 794,
        stunMultiplierPercent: 150,
        resistanceByElement: { physical: 20, ice: 20, fire: 0, electric: 0, ether: 0, wind: 0 },
    }
    const matrixEvents = [
        skillEvent("chain", "ultimate_bunny_combo", "damage", { stunned: true }),               // 0: Ult (YES C4)
        skillEvent("chain", "chain_temporary_partnership", "damage", { stunned: true }),        // 1: Chain (YES C4)
        skillEvent("basic", "basic_final_verdict", "damage", { stunned: true }),                // 2: Final Verdict (YES C4)
        skillEvent("basic", "basic_piercing_verdict_physical", "hit_1", { stunned: true }),     // 3: Physical Basic (NO C4)
        skillEvent("basic", "basic_piercing_verdict_ice", "hit_4", { stunned: true }),          // 4: Ice Basic hit 5 (NO C4)
        skillEvent("dodge", "dodge_hopping_dash", "damage", { stunned: true }),                 // 5: Dash Attack (NO C4)
        skillEvent("dodge", "dodge_counter_fleeting_flash", "damage", { stunned: true }),       // 6: Dodge Counter (NO C4)
        skillEvent("assist", "assist_entry_frost_burst", "damage", { stunned: true }),          // 7: Entry Skill (NO C4)
        skillEvent("assist", "assist_quick_fill_in", "damage", { stunned: true }),              // 8: Quick Assist (NO C4)
        skillEvent("assist", "assist_followup_frostlight_reflection", "damage", { stunned: true }), // 9: Assist Follow-up (NO C4)
        skillEvent("special", "special_shatter_ice_chill", "damage", { stunned: false }),       // 10: Special unstunned (NO C4)
        skillEvent("special", "ex_special_flowing_frost", "damage", { stunned: true }),         // 11: EX Special (NO C4)
    ]

    // 4a. Explicit C0 Ultimate pure-ATK control + new default 2-event (Frost Burst + Final Verdict) HP-off / HP-on hand calculations
    const outHp = 13494
    const outAtk = 1478
    const c0InAtk = outAtk * 1.10 + 1000
    const c0CritRate = 0.05 + (outHp * 1.4) / 100000
    const c0CritMult = 1 + c0CritRate * 0.80
    const defMult = 794 / (794 + 952.8)
    const c0 = calc({
        target,
        damage: { target, events: [matrixEvents[0]] },
        includeWhiteBox: true,
    })
    approx(c0.inCombat.panel.hp, outHp * 1.15, "C0 in-combat HP")
    approx(c0.inCombat.panel.atk, c0InAtk, "C0 in-combat ATK")
    approx(c0.inCombat.panel.critRate, c0CritRate, "C0 in-combat CRIT Rate")
    approx(c0.inCombat.panel.critDmg, 0.80, "C0 in-combat CRIT DMG")
    approx(c0.inCombat.panel.dmgBonus, 0.10, "C0 in-combat dmgBonus")
    approx(c0.damage.events[0].finalDamage, c0InAtk * 43.752 * 1.10 * c0CritMult * defMult * 0.80 * 1.5, "C0 explicit Ult hand calculation (HP buff off)")
    approx(c0.damage.events[0].multipliers.hpDamageMultiplier, 0, "Explicit Ult never gets HP bonus")

    const inHpC0 = outHp * 1.15
    const c0Off = calc({
        target,
        damage: { target },
        combatBuffs: { activeBuffIds: [...defaultActiveBuffIds], runtimeInputs: {} },
        includeWhiteBox: true,
    })
    assert.equal(c0Off.damage.events.length, 2, "HP-off default objective has 2 events (Frost Burst + Final Verdict)")
    const c0FrostSingle = c0InAtk * 13.612 * 1.10 * c0CritMult * defMult * 0.80 * 1.0
    const c0VerdictAtkSingle = c0InAtk * 1.401 * 1.10 * c0CritMult * defMult * 0.80 * 1.0
    approx(c0Off.damage.events[0].multipliers.stun, 1.0, "Frost Burst non-stunned stun = 1.0")
    approx(c0Off.damage.events[0].finalDamage, c0FrostSingle, "HP-off Frost Burst L12 hand calculation (no HP bonus)")
    approx(c0Off.damage.events[1].multipliers.stun, 1.0, "Final Verdict non-stunned stun = 1.0")
    approx(c0Off.damage.events[1].finalDamage, c0VerdictAtkSingle, "HP-off Final Verdict L12 pure ATK hand calculation")
    approx(c0Off.damage.totalFinalDamage, c0FrostSingle + c0VerdictAtkSingle, "HP-off default total hand calculation")
    for (let i = 0; i < 2; i++) approx(c0Off.damage.events[i].multipliers.hpDamageMultiplier, 0, `HP-off default event #${i} hpDamageMultiplier = 0`)

    const c0Hp = calc({
        target,
        damage: { target },
        combatBuffs: { activeBuffIds: [...defaultObjectiveActiveBuffIds], runtimeInputs: {} },
        includeWhiteBox: true,
    })
    const c0VerdictHpSingle = (c0InAtk * 1.401 + inHpC0 * 1.20) * 1.10 * c0CritMult * defMult * 0.80 * 1.0
    approx(c0Hp.damage.events[0].multipliers.hpDamageMultiplier, 0, "Default Frost Burst never gets charge HP bonus")
    approx(c0Hp.damage.events[0].finalDamage, c0FrostSingle, "Default HP-on Frost Burst unchanged (no HP bonus on 霜迸)")
    approx(c0Hp.damage.events[1].multipliers.hpDamageMultiplier, 1.20, "Default Final Verdict full 5s L12 HP multiplier = 120% = 1.2")
    approx(c0Hp.damage.events[1].multipliers.skill, 1.401, "HP bonus does not fold into multipliers.skill")
    approx(c0Hp.damage.events[1].multipliers.additionalHpDamage ?? c0Hp.damage.events[1].additionalHpDamage, inHpC0 * 1.2, "Default Verdict additionalHpDamage = inCombatHp * 1.2")
    approx(c0Hp.damage.events[1].singleDamage, c0VerdictHpSingle, "Default HP-on Final Verdict L12 full-5s hand calculation")
    approx(c0Hp.damage.events[1].finalDamage, c0VerdictHpSingle, "Default Final Verdict count=1 finalDamage")
    approx(c0Hp.damage.totalFinalDamage, c0FrostSingle + c0VerdictHpSingle, "Default HP-on total = Frost Burst + Verdict(HP)")
    assert.ok(c0Hp.damage.events[1].whiteBoxRows.length > 0, "whiteBox rows present for HP-on Verdict")

    // 4b. C6 full matrix
    const c6 = calc({
        cinemaLevel: 6,
        target,
        combatBuffs: {
            activeBuffIds: [
                ...defaultActiveBuffIds,
                "agent:zhao.cinema.1",
                "agent:zhao.cinema.2",
                "agent:zhao.cinema.4",
                "agent:zhao.cinema.6",
            ],
        },
        damage: { target, events: matrixEvents },
    })
    const c6InAtk = outAtk * 1.30 + 1000 // +10% sig team + +20% C2 self
    const c6CritRate = 0.05 + (outHp * 1.4 * 1.25) / 100000
    const baseCritMult = 1 + c6CritRate * 0.80
    const c4CritMult = 1 + c6CritRate * 1.20
    const resMult = 1 - (0.20 - 0.15) // 0.85 for both physical and ice thanks to C1 allResIgnore 15%
    approx(c6.inCombat.panel.atk, c6InAtk, "C6 in-combat ATK (C2 self +20%)")
    approx(c6.inCombat.panel.critRate, c6CritRate, "C6 in-combat CRIT Rate (core x1.25)")
    approx(c6.inCombat.panel.allResIgnore, 0.15, "C6 allResIgnore from C1")
    approx(c6.damage.events[0].multipliers.resistance, resMult, "C1 allResIgnore lifts resistance mult to 0.85")
    approx(c6.damage.targetBreakdown.enemyResReduction, 0, "C1 must be allResIgnore, not enemyResReduction")

    approx(c6.damage.events[0].finalDamage, c6InAtk * 43.752 * 1.10 * c4CritMult * defMult * resMult * 1.5, "0: Ult (YES C4)")
    approx(c6.damage.events[1].finalDamage, c6InAtk * 15.419 * 1.10 * c4CritMult * defMult * resMult * 1.5, "1: Chain (YES C4)")
    approx(c6.damage.events[2].finalDamage, c6InAtk * 1.401 * 1.10 * c4CritMult * defMult * resMult * 1.5, "2: Final Verdict (YES C4)")
    approx(c6.damage.events[3].finalDamage, c6InAtk * 1.471 * 1.10 * baseCritMult * defMult * resMult * 1.5, "3: Physical Basic hit 1 (NO C4)")
    approx(c6.damage.events[4].finalDamage, c6InAtk * 7.736 * 1.10 * baseCritMult * defMult * resMult * 1.5, "4: Ice Basic hit 5 (NO C4)")
    approx(c6.damage.events[5].finalDamage, c6InAtk * 1.732 * 1.10 * baseCritMult * defMult * resMult * 1.5, "5: Dash Attack (NO C4)")
    approx(c6.damage.events[6].finalDamage, c6InAtk * 6.776 * 1.10 * baseCritMult * defMult * resMult * 1.5, "6: Dodge Counter (NO C4)")
    approx(c6.damage.events[7].finalDamage, c6InAtk * 13.612 * 1.10 * baseCritMult * defMult * resMult * 1.5, "7: Entry Skill (NO C4)")
    approx(c6.damage.events[8].finalDamage, c6InAtk * 3.52 * 1.10 * baseCritMult * defMult * resMult * 1.5, "8: Quick Assist (NO C4)")
    approx(c6.damage.events[9].finalDamage, c6InAtk * 7.324 * 1.10 * baseCritMult * defMult * resMult * 1.5, "9: Assist Follow-up (NO C4)")
    approx(c6.damage.events[10].finalDamage, c6InAtk * 1.141 * 1.10 * baseCritMult * defMult * resMult * 1.0, "10: Unstunned Special (NO C4)")
    approx(c6.damage.events[11].finalDamage, c6InAtk * 24.219 * 1.10 * baseCritMult * defMult * resMult * 1.5, "11: EX Special (NO C4)")
    for (let i = 0; i < matrixEvents.length; i++) {
        approx(c6.damage.events[i].multipliers.hpDamageMultiplier, 0, `legacy C6 matrix (HP buff off) #${i} hpDamageMultiplier = 0`)
    }

    // Default-on HP buff at C6: only Final Verdict gets full-5s HP bonus (1.2 * 1.4 = 1.68); chain & assist rules default coverage 0.
    const c6Hp = calc({
        cinemaLevel: 6,
        target,
        combatBuffs: {
            activeBuffIds: [...defaultObjectiveActiveBuffIds, "agent:zhao.cinema.1", "agent:zhao.cinema.2", "agent:zhao.cinema.4", "agent:zhao.cinema.6"],
        },
        damage: { target, events: matrixEvents },
    })
    approx(c6Hp.inCombat.panel.hp, outHp * 1.15, "C6 in-combat HP unchanged by HP bonus")
    approx(c6Hp.damage.events[1].multipliers.hpDamageMultiplier, 0, "Chain HP rule default coverage 0 -> 0 HP multiplier")
    approx(c6Hp.damage.events[9].multipliers.hpDamageMultiplier, 0, "Assist Follow-up HP rule default coverage 0 -> 0 HP multiplier")
    approx(c6Hp.damage.events[2].multipliers.hpDamageMultiplier, 1.68, "Final Verdict C6 full-5s HP multiplier = 120% * 1.4 = 168% = 1.68")
    approx(c6Hp.damage.events[1].finalDamage, c6InAtk * 15.419 * 1.10 * c4CritMult * defMult * resMult * 1.5, "Chain default coverage 0 keeps ATK-only damage (still C4 critDmg)")
    approx(c6Hp.damage.events[9].finalDamage, c6InAtk * 7.324 * 1.10 * baseCritMult * defMult * resMult * 1.5, "Assist Follow-up default coverage 0 keeps ATK-only damage")
    approx(c6Hp.damage.events[2].finalDamage, (c6InAtk * 1.401 + outHp * 1.15 * 1.68) * 1.10 * c4CritMult * defMult * resMult * 1.5, "C6 Final Verdict ATK + HP term shared C4 crit & multipliers")
    for (const idx of [0, 3, 4, 5, 6, 7, 8, 10, 11]) {
        approx(c6Hp.damage.events[idx].multipliers.hpDamageMultiplier, 0, `C6 HP-on non-charge target #${idx} gets 0 HP bonus (incl. 霜迸 #7 and 快速支援 #8)`)
    }

    // Manual coverage on all 3 rules: verdict 0.4 (=2s), chain 0.4 (=2s), assist 0.6 (=3s) — independent per-rule control
    const manualRt = {
        [HP_BUFF]: {
            effects: {
                ["zhao-charge-basic_final_verdict"]: { coverage: 0.4 },
                ["zhao-charge-chain_temporary_partnership"]: { coverage: 0.4 },
                ["zhao-charge-assist_followup_frostlight_reflection"]: { coverage: 0.6 },
            },
        },
    }
    const c6Manual = calc({
        cinemaLevel: 6,
        target,
        combatBuffs: {
            activeBuffIds: [...defaultObjectiveActiveBuffIds, "agent:zhao.cinema.1", "agent:zhao.cinema.2", "agent:zhao.cinema.4", "agent:zhao.cinema.6"],
            runtimeInputs: manualRt,
        },
        damage: { target, events: matrixEvents },
    })
    const mInHp = outHp * 1.15
    approx(c6Manual.damage.events[2].multipliers.hpDamageMultiplier, 1.2 * 0.4 * 1.4, "Manual Verdict 2s (0.4) C6 HP mult = 1.2*0.4*1.4")
    approx(c6Manual.damage.events[1].multipliers.hpDamageMultiplier, 1.2 * 0.4 * 1.4, "Manual Chain 2s (0.4) C6 HP mult = 1.2*0.4*1.4")
    approx(c6Manual.damage.events[9].multipliers.hpDamageMultiplier, 1.2 * 0.6 * 1.4, "Manual Assist 3s (0.6) C6 HP mult = 1.2*0.6*1.4")
    approx(c6Manual.damage.events[2].finalDamage, (c6InAtk * 1.401 + mInHp * 1.2 * 0.4 * 1.4) * 1.10 * c4CritMult * defMult * resMult * 1.5, "Manual Verdict C6 hand calc")
    approx(c6Manual.damage.events[1].finalDamage, (c6InAtk * 15.419 + mInHp * 1.2 * 0.4 * 1.4) * 1.10 * c4CritMult * defMult * resMult * 1.5, "Manual Chain C6 hand calc (C4 crit applies to combined base)")
    approx(c6Manual.damage.events[9].finalDamage, (c6InAtk * 7.324 + mInHp * 1.2 * 0.6 * 1.4) * 1.10 * baseCritMult * defMult * resMult * 1.5, "Manual Assist C6 hand calc (no C4 critDmg on assist)")

    // 4c. Turning off corePassive removes C6 x1.25 CRIT Rate amplification cleanly (no phantom CRIT Rate)
    const c6NoCore = calc({
        cinemaLevel: 6,
        combatBuffs: {
            activeBuffIds: ["agent:zhao.cinema.6"],
        },
        damage: { events: [matrixEvents[0]] },
    })
    approx(c6NoCore.inCombat.panel.critRate, 0.05, "C6 modifier without corePassive must yield 0 extra CRIT Rate")

    // 4d. Half-Sugar Snow Bunny R5 teamBuff scales properly
    const r5 = calc({ wEngineModificationLevel: 5, damage: { events: [matrixEvents[0]] } })
    approx(r5.inCombat.panel.hp, outHp * 1.21, "R5 sig (+16% HP) + Veil (+5% HP)")
    approx(r5.inCombat.panel.atk, outAtk * 1.16 + 1000, "R5 sig (+16% ATK) + Veil (+1000 ATK)")
    approx(r5.inCombat.panel.critDmg, 0.50 + 0.48, "R5 sig (+48% CRIT DMG)")
}

// 4e. Teammate entry coexistence & split regression guard: Zhao main ignores her own teammate buffs; Miyabi still receives them
{
    const selfIds = [
        ...defaultActiveBuffIds,
        "agent:zhao.cinema.1",
        "agent:zhao.cinema.2",
    ]
    const selfOnly = calc({ cinemaLevel: 2, combatBuffs: { activeBuffIds: selfIds } })
    const selfPlusTeammate = calc({
        cinemaLevel: 2,
        combatBuffs: { activeBuffIds: [...selfIds, ...zhaoTeammateBuffIds] },
    })
    approx(selfPlusTeammate.inCombat.panel.hp, selfOnly.inCombat.panel.hp, "Zhao main must not add teammate +5% HP")
    approx(selfPlusTeammate.inCombat.panel.atk, selfOnly.inCombat.panel.atk, "Zhao main must not add teammate +1000 ATK or +15% C2 ATK")
    approx(selfPlusTeammate.inCombat.panel.dmgBonus, selfOnly.inCombat.panel.dmgBonus, "Zhao main must not add teammate Cohesion dmgBonus")
    approx(selfPlusTeammate.inCombat.panel.allResIgnore, selfOnly.inCombat.panel.allResIgnore, "Zhao main must not add teammate C1 allResIgnore")
    approx(selfPlusTeammate.damage.totalFinalDamage, selfOnly.damage.totalFinalDamage, "Zhao main total damage unchanged with own teammate buffs")
    assert.ok(selfOnly.damage.totalFinalDamage > 0, "default Frost Burst and Final Verdict deal damage")

    const miyabiEvent = {
        id: "miyabi_chain",
        kind: "direct",
        count: 1,
        stunned: true,
        critMode: "expected",
        skillRef: { agentSkillId: "hoshimi_miyabi", categoryId: "chain", moveId: "chain_spring_arrival", rowId: "damage" },
    }
    const miyabi = activeBuffIds => calculateInCombatPanel(catalog, {
        agentId: "hoshimi_miyabi",
        coreSkillLevel: "F",
        cinemaLevel: 0,
        wEngineId: "hailfall_star_palace",
        driveDiscs: [],
        combatBuffs: { activeBuffIds, runtimeInputs: {} },
        damage: { agentLevel: 60, skillLevelsByCategory: { ...baseSkillLevels }, events: [miyabiEvent] },
    })
    const miyabiBase = miyabi([])
    const miyabiBuffed = miyabi(zhaoTeammateBuffIds)
    approx(miyabiBuffed.inCombat.panel.hp / miyabiBase.outOfCombat.panel.hp, 1.05, "Miyabi receives teammate +5% out-of-combat HP")
    approx(
        miyabiBuffed.inCombat.panel.atk - miyabiBase.inCombat.panel.atk,
        1000 + miyabiBase.outOfCombat.panel.atk * 0.15,
        "Miyabi receives teammate +1000 ATK and +15% C2 ATK",
    )
    approx(miyabiBuffed.inCombat.panel.dmgBonus - miyabiBase.inCombat.panel.dmgBonus, 0.40, "Miyabi receives teammate Cohesion +40% dmgBonus (default 27000 HP)")
    approx(miyabiBuffed.inCombat.panel.allResIgnore - miyabiBase.inCombat.panel.allResIgnore, 0.15, "Miyabi receives teammate C1 +15% allResIgnore")
}

// 5. Default calculation config resolution (0/1/2/4/6) & scoring paths consistency (default 2 events, HP bonus buff active)
for (let cinema = 0; cinema <= 6; cinema++) {
    const resolved = resolveDefaultCalculationConfig(agent.defaultCalculationConfig, cinema)
    assert.equal(resolved.mode, "custom", `C${cinema} default mode must be custom`)
    assert.equal(resolved.name.zhCN, "0影霜迸＋满蓄最终裁决", `C${cinema} default config name`)
    assert.equal(resolved.selectedEventId, "zhao_final_verdict", `C${cinema} selectedEventId`)
    assert.equal(resolved.events.length, 2, `C${cinema} default config has exactly 2 events`)
    assert.equal(resolved.events[0].skillRef.moveId, "assist_entry_frost_burst", `C${cinema} default event 0 is 霜迸`)
    assert.equal(resolved.events[1].skillRef.moveId, "basic_final_verdict", `C${cinema} default event 1 is 最终裁决`)
    resolved.events.forEach(ev => {
        assert.equal(ev.skillRef.rowId, "damage")
        assert.equal(ev.count, 1)
        assert.equal(ev.stunned, false)
        assert.equal(ev.critMode, "expected")
    })
}
{
    const cleanedZhaoCfg = cleanMaintenanceItem("agents", structuredClone(agent), catalog)
    assert.deepEqual(cleanedZhaoCfg.defaultCalculationConfig, agent.defaultCalculationConfig, "maintenance clean preserves Zhao defaultCalculationConfig")
}

const statIds = ["hpPct", "hpFlat", "atkPct", "atkFlat", "iceDmg", "penRatio", "penFlat", "critRate", "critDmg"]
for (const [label, cinemaLevel, extraBuffs, fourSetId] of [
    ["Single-Ult C0 Bunny in Wonderland", 0, [], "zzz_wiki_1907"],
    ["Single-Ult C4 Swing Jazz", 4, ["agent:zhao.cinema.1", "agent:zhao.cinema.2", "agent:zhao.cinema.4"], "swing_jazz"],
    ["Single-Ult C6 Bunny in Wonderland", 6, ["agent:zhao.cinema.1", "agent:zhao.cinema.2", "agent:zhao.cinema.4", "agent:zhao.cinema.6"], "zzz_wiki_1907"],
]) {
    const payload = buildInput({
        cinemaLevel,
        combatBuffs: {
            activeBuffIds: [...defaultObjectiveActiveBuffIds, ...extraBuffs, `driveDisc4pc:${fourSetId}.team`],
        },
        damage: {
            events: resolveDefaultCalculationConfig(agent.defaultCalculationConfig, cinemaLevel).events,
        },
    })
    const prepared = createInCombatPanelCalculator(catalog, payload)
    const values = [60, 2200, 12, 316, 30, 0, 18, 12, 24]
    const summary = new Map(statIds.map((stat, i) => [stat, values[i]]))
    const setIds = [fourSetId, "yunkui_tales"]
    const setCounts = [4, 2]
    const sets = new Map([[fourSetId, 4], ["yunkui_tales", 2]])
    const setIndexById = new Map([[fourSetId, 0], ["yunkui_tales", 1]])
    const discs = [
        { setId: fourSetId, mainStat: { stat: "hpFlat", value: 2200 }, subStats: [{ stat: "critRate", value: 12 }] },
        { setId: fourSetId, mainStat: { stat: "atkFlat", value: 316 }, subStats: [{ stat: "critDmg", value: 24 }] },
        { setId: fourSetId, mainStat: { stat: "hpPct", value: 30 }, subStats: [{ stat: "atkPct", value: 12 }] },
        { setId: fourSetId, mainStat: { stat: "iceDmg", value: 30 }, subStats: [{ stat: "penFlat", value: 18 }] },
        { setId: "yunkui_tales", mainStat: { stat: "defFlat", value: 0 } },
        { setId: "yunkui_tales", mainStat: { stat: "hpPct", value: 30 } },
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
    assert.ok(dense, `${label} dense kernel compiles for monotone outOfCombat HP formulas`)
    approx(dense.scoreDense(values, setCounts).finalDamage, truth, `${label} dense`)
    const fixed = dense.compileForSetCounts(setCounts)
    approx(fixed.scoreScalar(values).finalDamage, truth, `${label} fixed`)
    approx(fixed.scoreObjectiveScalar(values).finalDamage, truth, `${label} objectiveScalar`)
    approx(fixed.scoreCombinedScalar(values).finalDamage, truth, `${label} combinedScalar`)
}

// 6. Independent exhaustive Cartesian Top-10 oracle + browser runtime + Node Worker + minimums.hp=27000 threshold filter
function makeZhaoInventory() {
    const set4 = "zzz_wiki_1907"
    const set2 = "yunkui_tales"
    const slotMains = {
        1: ["hpFlat", "hpFlat"],
        2: ["atkFlat", "atkFlat"],
        3: ["defFlat", "defFlat"],
        4: ["hpPct", "critDmg"],
        5: ["hpPct", "iceDmg"],
        6: ["hpPct", "energyRegen"],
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
                    { stat: "hpPct", value: 3 * (v + 1) },
                    { stat: "critRate", value: 2.4 * (v + 1) },
                    { stat: "critDmg", value: 4.8 * (3 - v) },
                ]
                : [
                    ...(main === "hpPct" ? [] : [{ stat: "hpPct", value: 6 }]),
                    { stat: "critRate", value: 4.8 },
                    ...(main === "critDmg" ? [] : [{ stat: "critDmg", value: 4.8 }]),
                    { stat: "atkPct", value: 6 },
                ]
            discs.push({
                id: `zh_disc_${slot}_${v + 1}`,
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

const smallStore = makeZhaoInventory()
const smallReq = {
    ...buildInput({
        cinemaLevel: 0,
        combatBuffs: {
            activeBuffIds: [...defaultObjectiveActiveBuffIds, "driveDisc4pc:zzz_wiki_1907.team"],
        },
    }),
    settings: {
        algorithm: "exact-super-bound",
        enableUpperBoundPruning: true,
        fourPieceSetIds: ["zzz_wiki_1907"],
        twoPieceSetIds: ["yunkui_tales"],
        // The same exhaustive pool is reused for Zhu Yuan, whose own defaults would filter it.
        mainStatLimits: { 4: [], 5: [], 6: [] },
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

// Minimum out-of-combat HP=27000 threshold filter check (only 4 of 64 combos reach >=27000 HP)
const cappedResult = optimizeDriveDiscs(catalog, smallStore, {
    ...smallReq,
    settings: {
        ...smallReq.settings,
        minimums: { hp: 27000 },
    },
})
assert.equal(cappedResult.results.length, 4, "Exactly 4 combinations in test inventory reach >= 27000 out-of-combat HP")
const smallReqNoCohesion = {
    ...smallReq,
    combatBuffs: {
        ...smallReq.combatBuffs,
        activeBuffIds: smallReq.combatBuffs.activeBuffIds.filter(id => id !== "agent:zhao.additionalAbility"),
    },
}
for (const entry of cappedResult.results) {
    const discs = Object.values(entry.driveDiscIdsBySlot).map(id => smallStore.driveDiscs.find(d => d.id === id))
    const panel = calculateInCombatPanel(catalog, { ...smallReq, driveDiscs: discs })
    const panelNoCohesion = calculateInCombatPanel(catalog, { ...smallReqNoCohesion, driveDiscs: discs })
    assert.ok(panel.outOfCombat.panel.hp >= 27000, `Expected out-of-combat HP >= 27000, got ${panel.outOfCombat.panel.hp}`)
    // Total dmgBonus = Cohesion cap 40% (clamp(floor((HP - 15000) / 400) + 10, 10, 40) = 40 at HP >= 27000)
    // + Bunny in Wonderland (zzz_wiki_1907) 4pc teamBuff (3 default stacks * 6% = 18%) = 58%.
    approx(panel.inCombat.panel.dmgBonus, 0.40 + 0.18, "Total dmgBonus caps at 40% Cohesion + 18% Bunny in Wonderland 4pc once HP >= 27000")
    // Delta with additionalAbility toggled off isolates Cohesion's own contribution (0.58 - 0.18 = 0.40).
    approx(
        panel.inCombat.panel.dmgBonus - panelNoCohesion.inCombat.panel.dmgBonus,
        0.40,
        "Cohesion dmgBonus contribution caps at 40% once HP >= 27000",
    )
}

// 7. PR #159 out-of-combat integer rounding + crit/expected displayDamage contract
{
    const sampleDiscs = [
        { setId: "zzz_wiki_1907", partition: 1, mainStat: { stat: "hpFlat", value: 2200 }, subStats: [{ stat: "hpPct", value: 6 }] },
        { setId: "zzz_wiki_1907", partition: 2, mainStat: { stat: "atkFlat", value: 316 }, subStats: [{ stat: "critRate", value: 4.8 }] },
        { setId: "zzz_wiki_1907", partition: 3, mainStat: { stat: "defFlat", value: 184 }, subStats: [{ stat: "critDmg", value: 9.6 }] },
        { setId: "zzz_wiki_1907", partition: 4, mainStat: { stat: "hpPct", value: 30 }, subStats: [{ stat: "critRate", value: 4.8 }] },
        { setId: "yunkui_tales", partition: 5, mainStat: { stat: "hpPct", value: 30 }, subStats: [{ stat: "critDmg", value: 9.6 }] },
        { setId: "yunkui_tales", partition: 6, mainStat: { stat: "hpPct", value: 30 }, subStats: [{ stat: "atkPct", value: 6 }] },
    ]
    const makeShot = critMode => calculateInCombatPanel(catalog, buildInput({
        driveDiscs: sampleDiscs,
        damage: {
            events: [skillEvent("chain", "ultimate_bunny_combo", "damage", { critMode, stunned: true })],
        },
    }))
    const critRes = makeShot("crit")
    const expectedRes = makeShot("expected")
    assert.ok(Number.isInteger(critRes.outOfCombat.panel.hp), "Out-of-combat HP must be integer-rounded (ceil)")
    assert.ok(Number.isInteger(critRes.outOfCombat.panel.atk), "Out-of-combat ATK must be integer-rounded (floor)")
    assert.equal(
        critRes.damage.events[0].displaySingleDamage,
        Math.ceil(critRes.damage.events[0].singleDamage),
        "Crit mode must attach ceiled displaySingleDamage",
    )
    assert.equal(expectedRes.damage.events[0].displayDamage, undefined, "Expected mode must not attach deterministic displayDamage")
    assert.equal(expectedRes.damage.displayTotalDamage, undefined, "Expected mode must not attach deterministic displayTotalDamage")
}

// 4E Zhao: C1 shared with legacy effect ID & allResIgnore stat; buff_7a09645b2f core inline (no HP->crit leak), C6 inline non-leak, parity & Top 10.
{
    const { usesSharedMechanism, sharedMechanismCatalogReferenceIssues } = await import("../core/sharedMechanism.js")
    const { normalizeRuntimeForBuff } = await import("../core/shared-combat.js")

    const rawAgentsDoc = JSON.parse(readFileSync(new URL("../data/agents.json", import.meta.url), "utf8"))
    const rawBuffsDoc = JSON.parse(readFileSync(new URL("../data/combat_buffs.json", import.meta.url), "utf8"))
    const rawZ = rawAgentsDoc.agents.find(a => a.id === "zhao")
    const rawGroup = rawBuffsDoc.teammates.find(g => g.id === "zhao")

    assert.deepEqual(rawZ.combatBuffs.sharedMechanisms.map(m => m.id), ["cohesion", "cinema2_heal_atk", "off_field_all_res_ignore", "charged_verdict"])
    assert.equal(rawZ.combatBuffs.corePassive.mechanismRef, undefined, "Zhao self corePassive stays inline (HP->crit + veil 2 rules)")
    assert.deepEqual(rawZ.combatBuffs.corePassive.effects.map(e => e.id), ["zhao-core-hp-to-crit-rate", "zhao-core-ether-veil-hp-pct", "zhao-core-ether-veil-atk-flat"])
    const selfC6 = rawZ.combatBuffs.cinemaBuffs.find(b => b.cinemaLevel === 6)
    assert.equal(selfC6.mechanismRef, undefined, "Zhao C6 stays inline")
    assert.equal(selfC6.buffModifiers.length, 2)
    assert.equal(selfC6.buffModifiers[0].id, "zhao-c6-core-crit-rate-amplify")
    assert.equal(selfC6.buffModifiers[1].id, "zhao-c6-charge-amplify")
    assert.equal(selfC6.buffModifiers[1].operation, "multiplyResolvedValue")
    assert.equal(selfC6.buffModifiers[1].factor, 1.4)
    assert.deepEqual(selfC6.buffModifiers[1].targetBuffIds, [HP_BUFF])
    assert.deepEqual(selfC6.buffModifiers[1].targetEffectIds, [VERDICT_HP_EFF, CHAIN_HP_EFF, ASSIST_HP_EFF])
    assert.equal(selfC6.buffModifiers[0].factor, 1.25)
    assert.deepEqual(selfC6.buffModifiers[0].targetBuffIds, ["agent:zhao.corePassive"])
    assert.deepEqual(selfC6.buffModifiers[0].targetEffectIds, ["zhao-core-hp-to-crit-rate"])

    const rawTeamC1 = rawGroup.buffs.find(b => b.id === "zhao.cinema_1.off_field_res_ignore")
    assert.deepEqual(rawTeamC1.mechanismRef, { agentId: "zhao", mechanismId: "off_field_all_res_ignore" })
    assert.deepEqual(rawTeamC1.effectIds, { c1_all_res_ignore: "zhao_cinema_1_res_ignore_as_res_reduction" })
    assert.deepEqual(rawTeamC1.effects, [])
    assert.deepEqual(rawTeamC1.buffModifiers, [])

    const rawTeamCore = rawGroup.buffs.find(b => b.id === "buff_7a09645b2f")
    assert.equal(rawTeamCore.mechanismRef, undefined, "buff_7a09645b2f remains inline independent")
    assert.deepEqual(rawTeamCore.effects.map(e => [e.id, e.stat, e.value]), [["effect_2b727bb5b2", "hpPct", 5], ["effect_0400b55f89", "atkFlat", 1000]])
    assert.equal(rawZ.combatBuffs.cinemaBuffs.find(b => b.cinemaLevel === 1).mechanismRef.mechanismId, "off_field_all_res_ignore")
    assert.equal(rawZ.combatBuffs.additionalAbility.mechanismRef.mechanismId, "cohesion")
    assert.equal(rawZ.combatBuffs.cinemaBuffs.find(b => b.cinemaLevel === 2).mechanismRef.mechanismId, "cinema2_heal_atk")
    assert.deepEqual(sharedMechanismCatalogReferenceIssues(rawAgentsDoc.agents, rawBuffsDoc.teammates), [])

    const targetZ = { defense: 952.8, levelCoefficient: 794, stunMultiplierPercent: 150, resistanceByElement: { ice: 20, physical: 20, ether: 20 } }
    // Self C1 & team C1 on beneficiary: allResIgnore 15% (not enemyResReduction), coverage 0/0.5/1, independent of core switch.
    for (const cov of [0, 0.5, 1]) {
        const rSelf = calc({ cinemaLevel: 1, combatBuffs: { activeBuffIds: ["agent:zhao.cinema.1"], runtimeInputs: { "agent:zhao.cinema.1": { effects: { "zhao-c1-all-res-ignore": { coverage: cov } } } } }, damage: { target: targetZ, events: [skillEvent("chain", "ultimate_bunny_combo")] } })
        approx(rSelf.damage.events[0].multipliers.resistance, 0.8 + 0.15 * cov, `Zhao self C1 allResIgnore resistance multiplier cov=${cov}`)
        approx(rSelf.inCombat.buffTotals.enemyResReduction, 0, "Zhao self C1 not enemyResReduction")
        const tcId = "zhao.cinema_1.off_field_res_ignore"
        const rTeam = calculateInCombatPanel(catalog, {
            agentId: "zhu_yuan", coreSkillLevel: "none", wEngineId: "zzz_wiki_211", driveDiscs: [],
            combatBuffs: { activeBuffIds: [tcId], runtimeInputs: { [tcId]: { effects: { zhao_cinema_1_res_ignore_as_res_reduction: { coverage: cov } } } } },
            damage: { agentLevel: 60, skillLevelsByCategory: { ...baseSkillLevels }, target: targetZ, events: [{ id: "z_tc", kind: "direct", count: 1, stunned: true, critMode: "expected", skillRef: { agentSkillId: "zhu_yuan", categoryId: "chain", moveId: "ultimate_eradication_mode_max", rowId: "damage" } }] },
        })
        approx(rTeam.damage.events[0].multipliers.resistance, 0.8 + 0.15 * cov, `Zhao team C1 allResIgnore on beneficiary (no core buff) cov=${cov}`)
        approx(rTeam.inCombat.buffTotals.enemyResReduction, 0, "Zhao team C1 not enemyResReduction")
        const norm = normalizeRuntimeForBuff(zhaoTeammateGroup.buffs.find(b => b.id === tcId), { effects: { zhao_cinema_1_res_ignore_as_res_reduction: { coverage: 0 } } })
        assert.equal(norm.effects.zhao_cinema_1_res_ignore_as_res_reduction.coverage, 0, "team C1 explicit coverage 0 preserved")
    }
    assert.equal(zhaoTeammateGroup.buffs.find(b => b.id === "zhao.cinema_1.off_field_res_ignore").effects[0].stat, "allResIgnore")
    assert.equal(zhaoTeammateGroup.buffs.find(b => b.id === "zhao.cinema_1.off_field_res_ignore").effects[0].id, "zhao_cinema_1_res_ignore_as_res_reduction")

    // HP->crit NEVER leaks to teammates: Zhu Yuan gets veil HP & +1000 ATK from buff_7a09645b2f but 0 critRate conversion.
    {
        const zyBase = calculateInCombatPanel(catalog, { agentId: "zhu_yuan", coreSkillLevel: "F", wEngineId: "zzz_wiki_211", driveDiscs: [], combatBuffs: { activeBuffIds: [], runtimeInputs: {} }, damage: { target: targetZ, events: [{ id: "z0", kind: "direct", count: 1, stunned: true, critMode: "expected", skillRef: { agentSkillId: "zhu_yuan", categoryId: "chain", moveId: "ultimate_eradication_mode_max", rowId: "damage" } }] } })
        const zyTeamCore = calculateInCombatPanel(catalog, { agentId: "zhu_yuan", coreSkillLevel: "F", wEngineId: "zzz_wiki_211", driveDiscs: [], combatBuffs: { activeBuffIds: ["buff_7a09645b2f"], runtimeInputs: {} }, damage: { target: targetZ, events: [{ id: "z1", kind: "direct", count: 1, stunned: true, critMode: "expected", skillRef: { agentSkillId: "zhu_yuan", categoryId: "chain", moveId: "ultimate_eradication_mode_max", rowId: "damage" } }] } })
        approx(zyTeamCore.inCombat.panel.critRate, zyBase.inCombat.panel.critRate, "Zhao HP->crit never leaks to Zhu Yuan via buff_7a09645b2f")
        approx(zyTeamCore.inCombat.panel.atk - zyTeamCore.outOfCombat.panel.atk, 1000, "Beneficiary still gets +1000 veil ATK")
        approx(zyTeamCore.inCombat.panel.hp - zyTeamCore.outOfCombat.panel.hp, zyTeamCore.outOfCombat.panel.hp * 0.05, "Beneficiary gets +5% outOfCombatHp veil HP")
        // All 4 Zhao team buffs on Zhao main give no extra critRate/ATK (anti-double-dip), already covered in existing tests.
    }

    // Zhao C6 only amplifies her own HP->crit by 1.25 when core passive active; never touches veil ATK or HP, and alone gives 0.
    {
        const coreOn = calc({ cinemaLevel: 6, combatBuffs: { activeBuffIds: ["agent:zhao.corePassive"], runtimeInputs: {} }, damage: { events: [] } })
        const coreAndC6 = calc({ cinemaLevel: 6, combatBuffs: { activeBuffIds: ["agent:zhao.corePassive", "agent:zhao.cinema.6"], runtimeInputs: {} }, damage: { events: [] } })
        const c6Alone = calc({ cinemaLevel: 6, combatBuffs: { activeBuffIds: ["agent:zhao.cinema.6"], runtimeInputs: {} }, damage: { events: [] } })
        const outHp = coreOn.outOfCombat.panel.hp
        approx(coreOn.inCombat.panel.critRate, 0.05 + outHp * 1.4 / 1000 / 100, "core F HP->crit rate without C6")
        approx(coreAndC6.inCombat.panel.critRate, 0.05 + outHp * (1.4 * 1.25) / 1000 / 100, "core F HP->crit amplified to 1.75% per 1000 HP at C6")
        approx(coreAndC6.inCombat.panel.atk - coreAndC6.outOfCombat.panel.atk, 1000, "C6 does NOT multiply veil +1000 ATK")
        approx(coreAndC6.inCombat.panel.atk, coreOn.inCombat.panel.atk, "C6 leaves in-combat ATK identical to core only")
        approx(coreAndC6.inCombat.panel.hp, coreOn.inCombat.panel.hp, "C6 leaves veil HP% identical")
        approx(c6Alone.inCombat.panel.critRate, 0.05, "C6 alone without core switch gives ZERO extra critRate")
        approx(c6Alone.inCombat.panel.atk, c6Alone.outOfCombat.panel.atk, "C6 alone without core switch gives ZERO veil ATK")
        // Self C6 plus all 4 Zhao team buffs on Zhao main still doesn't double or leak C6 to teammates.
        const zAllTeam = calc({ cinemaLevel: 6, combatBuffs: { activeBuffIds: ["agent:zhao.corePassive", "agent:zhao.cinema.6", ...zhaoTeammateBuffIds], runtimeInputs: {} }, damage: { events: [] } })
        approx(zAllTeam.inCombat.panel.critRate, coreAndC6.inCombat.panel.critRate, "Zhao self C6 + team entries critRate unchanged")
        // Projected Zhao team buffs carry NO modifiers touching HP->crit and NO C6 entries in group:
        for (const tb of zhaoTeammateGroup.buffs) {
            assert.ok((tb.buffModifiers ?? []).length === 0 || tb.id !== "buff_7a09645b2f")
        }
    }

    // Scoring parity + exhaustive Top 10 with linked C1 partial coverage + linked cohesion/C2 + inline core/C6.
    {
        const fourSet = "zzz_wiki_1907", twoSet = "yunkui_tales"
        const discs = [
            { partition: 1, setId: fourSet, mainStat: { stat: "hpFlat", value: 0 }, subStats: [{ stat: "hpPct", value: 6 }] },
            { partition: 2, setId: fourSet, mainStat: { stat: "hpFlat", value: 3160 }, subStats: [{ stat: "critDmg", value: 19.2 }] },
            { partition: 3, setId: fourSet, mainStat: { stat: "defFlat", value: 0 }, subStats: [{ stat: "atkPct", value: 6 }] },
            { partition: 4, setId: fourSet, mainStat: { stat: "hpPct", value: 30 }, subStats: [] },
            { partition: 5, setId: twoSet, mainStat: { stat: "iceDmg", value: 30 }, subStats: [] },
            { partition: 6, setId: twoSet, mainStat: { stat: "hpPct", value: 30 }, subStats: [] },
        ]
        const stats = ["hpFlat", "hpPct", "iceDmg", "atkPct", "critDmg"]
        const vals = stats.map(s => discs.reduce((sum, d) => sum + (d.mainStat.stat === s ? d.mainStat.value : 0) + (d.subStats ?? []).filter(x => x.stat === s).reduce((a, b) => a + b.value, 0), 0))
        const setIds = [fourSet, twoSet], setCounts = [4, 2], setIndexById = new Map([[fourSet, 0], [twoSet, 1]])
        const sets = new Map([[fourSet, 4], [twoSet, 2]])
        const summary = new Map(stats.map((s, i) => [s, vals[i]]))
        for (const c1Cov of [0, 0.5, 1]) {
            const payload = buildInput({
                cinemaLevel: 6,
                combatBuffs: {
                    activeBuffIds: [...defaultActiveBuffIds, "agent:zhao.cinema.1", "agent:zhao.cinema.2", "agent:zhao.cinema.6", `driveDisc4pc:${fourSet}.team`],
                    runtimeInputs: { "agent:zhao.cinema.1": { effects: { "zhao-c1-all-res-ignore": { coverage: c1Cov } } } },
                },
            })
            const truth = calculateInCombatPanel(catalog, { ...payload, driveDiscs: discs }).damage.totalFinalDamage
            approx(calculateInCombatPanel(catalog, { ...payload, driveDiscs: discs, includeWhiteBox: true }).damage.totalFinalDamage, truth, `Z 4E whitebox c1Cov=${c1Cov}`)
            const prep = createInCombatPanelCalculator(catalog, payload)
            approx(prep.calculate(discs).damage.totalFinalDamage, truth, "Z prepared parity")
            approx(prep.scoreOnlyFromSummaryLegacy(summary, sets).finalDamage, truth, "Z legacy parity")
            approx(prep.scoreOnlyFromSummary(summary, sets).finalDamage, truth, "Z compiled parity")
            approx(prep.scoreOnlyFromIndexedSummary(vals, stats, setCounts, setIds, setIndexById).finalDamage, truth, "Z indexed parity")
        }

        const req4E = {
            ...smallReq,
            cinemaLevel: 1,
            combatBuffs: {
                activeBuffIds: [...new Set([...smallReq.combatBuffs.activeBuffIds.filter(id => String(id).startsWith("driveDisc4pc:")), "agent:zhao.cinema.1", "zhao.cinema_1.off_field_res_ignore"])].filter(id => id !== "zhao.cinema_1.off_field_res_ignore" || true),
                runtimeInputs: { "agent:zhao.cinema.1": { effects: { "zhao-c1-all-res-ignore": { coverage: 0.5 } } } },
            },
        }
        void req4E
        // Beneficiary Zhu Yuan Top 10 with linked Zhao team C1 + inline team core veil + linked cohesion/C2 (core excluded on zhao, C1 team only once).
        const zyEv = { id: "z_top_ev", kind: "direct", count: 1, stunned: true, critMode: "expected", skillRef: { agentSkillId: "zhu_yuan", categoryId: "chain", moveId: "ultimate_eradication_mode_max", rowId: "damage" } }
        const zyReq = {
            ...smallReq,
            agentId: "zhu_yuan",
            wEngineId: "zzz_wiki_211",
            cinemaLevel: 0,
            combatBuffs: {
                activeBuffIds: [...new Set([...smallReq.combatBuffs.activeBuffIds.filter(id => String(id).startsWith("driveDisc4pc:")), "zhao.cinema_1.off_field_res_ignore", "buff_7a09645b2f", "zhao.additional.cohesion"])],
                runtimeInputs: { "zhao.cinema_1.off_field_res_ignore": { effects: { zhao_cinema_1_res_ignore_as_res_reduction: { coverage: 0.5 } } } },
            },
            damage: { agentLevel: 60, skillLevelsByCategory: { ...baseSkillLevels }, target: targetZ, events: [zyEv] },
        }
        const localBuckets = Array.from({ length: 6 }, (_, i) => smallStore.driveDiscs.filter(d => d.partition === i + 1))
        const all = []
        const walk = (chosen, depth) => {
            if (depth === 6) {
                all.push({ ids: chosen.map(d => d.id), score: calculateInCombatPanel(catalog, { ...zyReq, driveDiscs: chosen }).damage.totalFinalDamage })
                return
            }
            for (const d of localBuckets[depth]) walk([...chosen, d], depth + 1)
        }
        walk([], 0)
        all.sort((a, b) => b.score - a.score || a.ids.join("|").localeCompare(b.ids.join("|")))
        const check = (res, tag) => {
            assert.equal(res.results.length, 10, `Z 4E Top10 ${tag} len`)
            res.results.forEach((entry, i) => {
                assert.deepEqual(Object.values(entry.driveDiscIdsBySlot), all[i].ids, `Z 4E Top10 ${tag} rank ${i + 1} ids`)
                approx(entry.score, all[i].score, `Z 4E Top10 ${tag} rank ${i + 1} score`)
            })
        }
        check(optimizeDriveDiscs(catalog, smallStore, zyReq), "sync")
        check(await createDriveDiscOptimizerRuntime().optimizeDriveDiscsAsync(catalog, smallStore, zyReq), "browser-runtime")
        check(await optimizeDriveDiscsAsync(catalog, smallStore, { ...zyReq, settings: { ...zyReq.settings, algorithm: "exact-super-bound-parallel", workerCount: 2 } }), "node-worker")

        const ctxZ = { combatBuffs: rawBuffsDoc, agentSkills: JSON.parse(readFileSync(new URL("../data/agent_skills.json", import.meta.url), "utf8")).agentSkills }
        assert.equal(validateMaintenanceItem("agents", structuredClone(rawZ), ctxZ).ok, true)
        const cleanedZ = cleanMaintenanceItem("agents", structuredClone(rawZ), {})
        assert.deepEqual(cleanedZ.combatBuffs.sharedMechanisms, rawZ.combatBuffs.sharedMechanisms)
        assert.equal(usesSharedMechanism(rawTeamC1), true)
        const broken = structuredClone(rawZ)
        broken.combatBuffs.sharedMechanisms = broken.combatBuffs.sharedMechanisms.filter(m => m.id !== "off_field_all_res_ignore")
        assert.ok(sharedMechanismCatalogReferenceIssues(rawAgentsDoc.agents.map(a => a.id === "zhao" ? broken : a), rawBuffsDoc.teammates).length > 0, "deleting linked Zhao C1 mechanism rejected")
    }
}

// 8. Zhao charge HP bonus: data contract (one skillBuff, 3 rules, default coverage 1/0/0), L1-16 basic scaling,
//    all-damage-row target sweep, HP delta with core/crit/cohesion oracle, switch-off no residue, scoring & save roundtrip.
{
    const { materializeSelfMechanismSkillBuff } = await import("../core/sharedMechanism.js")
    const { normalizeRuntimeForBuff } = await import("../core/shared-combat.js")

    const diskZhao = JSON.parse(readFileSync(new URL("../data/agents.json", import.meta.url), "utf8")).agents.find(a => a.id === "zhao")
    assert.equal(diskZhao.combatBuffs.skillBuffs.length, 1, "Zhao has exactly one skillBuff (charged_verdict)")
    const diskBuff = diskZhao.combatBuffs.skillBuffs[0]
    assert.equal(diskBuff.id, "charged_verdict")
    assert.equal(diskBuff.defaultChecked, true)
    assert.equal(diskBuff.scope, "inCombat")
    assert.deepEqual(diskBuff.effects, [])
    assert.deepEqual(diskBuff.buffModifiers, [])
    assert.deepEqual(diskBuff.mechanismRef, { mechanismId: "charged_verdict" })
    assert.deepEqual(diskBuff.effectIds, {
        basic_final_verdict: VERDICT_HP_EFF,
        chain_temporary_partnership: CHAIN_HP_EFF,
        assist_followup_frostlight_reflection: ASSIST_HP_EFF,
    })

    const mechanism = agent.combatBuffs.sharedMechanisms.find(m => m.id === "charged_verdict")
    assert.ok(mechanism, "charged_verdict mechanism exists")
    assert.deepEqual(mechanism.skillScaling, {
        categoryId: "basic",
        parameters: { rate: Array.from({ length: 16 }, (_, i) => 5 * (12 + (i + 1))) },
    })
    assert.equal(mechanism.effects.length, 3)
    const expectedRuleRows = [
        ["basic_final_verdict", VERDICT_HP_EFF, "basic", "basic_final_verdict", 1],
        ["chain_temporary_partnership", CHAIN_HP_EFF, "chain", "chain_temporary_partnership", 0],
        ["assist_followup_frostlight_reflection", ASSIST_HP_EFF, "assist", "assist_followup_frostlight_reflection", 0],
    ]
    expectedRuleRows.forEach(([tplId, projId, cat, move, defCov], i) => {
        const r = mechanism.effects[i]
        assert.equal(r.id, tplId)
        assert.equal(r.type, "fixed")
        assert.equal(r.stat, "hpDamageMultiplier")
        assert.equal(r.mode, "flat")
        assert.equal(r.value, 120)
        assert.equal(r.skillScalingField, "rate")
        assert.deepEqual(r.target, {
            kind: "skill",
            skillTargets: [{ kind: "specific", agentSkillId: "zhao", categoryId: cat, skillType: cat, moveId: move, rowId: "damage" }],
        })
        assert.deepEqual(r.coverage, { default: defCov, min: 0, max: 1, step: 0.1 })
    })

    for (const level of [1, 12, 16]) {
        const mat = materializeSelfMechanismSkillBuff(agent.combatBuffs.skillBuffs.find(b => b.id === "charged_verdict"), { basic: level })
        assert.equal(mat.name.zhCN, `蓄力附伤（${level}级）`)
        assert.deepEqual(mat.effects.map(e => e.value), [5 * (12 + level), 5 * (12 + level), 5 * (12 + level)])
    }

    const cleanRaw = cleanMaintenanceItem("agents", structuredClone(diskZhao), catalog)
    assert.deepEqual(cleanRaw.defaultCalculationConfig, agent.defaultCalculationConfig)
    assert.deepEqual(cleanRaw.combatBuffs.skillBuffs, diskZhao.combatBuffs.skillBuffs, "maintenance clean preserves disk skillBuff verbatim")
    assert.deepEqual(cleanRaw.combatBuffs.sharedMechanisms.at(-1), mechanism, "maintenance clean preserves charge mechanism verbatim")

    const target = {
        defense: 952.8,
        levelCoefficient: 794,
        stunMultiplierPercent: 150,
        resistanceByElement: { physical: 20, ice: 20, fire: 0, electric: 0, ether: 0, wind: 0 },
    }
    const defMult = 794 / (794 + 952.8)
    const verdictRowValues = skills.categories.find(c => c.id === "basic").moves.find(m => m.id === "basic_final_verdict").rows.find(r => r.id === "damage").values
    const frostRowValues = skills.categories.find(c => c.id === "assist").moves.find(m => m.id === "assist_entry_frost_burst").rows.find(r => r.id === "damage").values
    const chainRowValues = skills.categories.find(c => c.id === "chain").moves.find(m => m.id === "chain_temporary_partnership").rows.find(r => r.id === "damage").values

    // L1..16 sample x C0 / C4 / C6 default objective hand calculations
    for (const level of [1, 3, 8, 11, 12, 14, 16]) {
        for (const [cinema, extraBuffs] of [
            [0, []],
            [4, ["agent:zhao.cinema.4"]],
            [6, ["agent:zhao.cinema.6"]],
        ]) {
            const c4Active = extraBuffs.includes("agent:zhao.cinema.4")
            const ratio = (5 * (12 + level) / 100) * (cinema >= 6 ? 1.4 : 1)
            const res = calc({
                cinemaLevel: cinema,
                target,
                combatBuffs: { activeBuffIds: [...defaultObjectiveActiveBuffIds, ...extraBuffs], runtimeInputs: {} },
                damage: { target, skillLevelsByCategory: { ...baseSkillLevels, basic: level }, events: resolveDefaultCalculationConfig(agent.defaultCalculationConfig, cinema).events },
            })
            const inAtk = 1478 * 1.10 + 1000
            const inHp = 13494 * 1.15
            const critRate = 0.05 + (13494 * 1.4 * (cinema >= 6 ? 1.25 : 1)) / 100000
            const baseCrit = 1 + critRate * 0.80
            const verdictCrit = 1 + critRate * (0.80 + (c4Active ? 0.40 : 0))
            const frostExpected = inAtk * (frostRowValues[11] / 100) * 1.10 * baseCrit * defMult * 0.80 * 1.0
            const verdictExpected = (inAtk * (verdictRowValues[level - 1] / 100) + inHp * ratio) * 1.10 * verdictCrit * defMult * 0.80 * 1.0
            approx(res.damage.events[0].multipliers.hpDamageMultiplier, 0, `C${cinema} L${level} Frost Burst 0 HP bonus`)
            approx(res.damage.events[0].finalDamage, frostExpected, `C${cinema} L${level} Frost Burst hand calc (assist stays L12, unaffected by basic level L)`)
            approx(res.damage.events[1].multipliers.hpDamageMultiplier, ratio, `C${cinema} L${level} Verdict HP ratio`)
            approx(res.damage.events[1].finalDamage, verdictExpected, `C${cinema} L${level} Verdict ATK+HP hand calc`)
        }
    }

    // All 15 damageMultiplier rows: default coverages hit ONLY basic_final_verdict.damage; manual chain/assist coverage hits only their damage rows
    const allRows = []
    const allMeta = []
    for (const cat of skills.categories) {
        for (const move of cat.moves) {
            for (const row of move.rows) {
                if (row.kind !== "damageMultiplier") continue
                allRows.push({
                    id: `zrow_${allRows.length}`,
                    kind: "direct",
                    count: 1,
                    stunned: false,
                    critMode: "expected",
                    skillRef: { agentSkillId: "zhao", categoryId: cat.id, moveId: move.id, rowId: row.id },
                })
                allMeta.push({ key: `${cat.id}.${move.id}.${row.id}`, mult: row.values[11] / 100 })
            }
        }
    }
    assert.equal(allMeta.length, 15, "sweeps all 15 Zhao damageMultiplier rows")
    {
        const defRes = calc({ target, combatBuffs: { activeBuffIds: defaultObjectiveActiveBuffIds, runtimeInputs: {} }, damage: { target, events: allRows } })
        allMeta.forEach((m, i) => {
            const isVerdict = m.key === "basic.basic_final_verdict.damage"
            approx(defRes.damage.events[i].multipliers.hpDamageMultiplier, isVerdict ? 1.2 : 0, `default coverages row ${m.key} HP ratio`)
        })
        const customRt = { [HP_BUFF]: { effects: { [VERDICT_HP_EFF]: { coverage: 0 }, [CHAIN_HP_EFF]: { coverage: 0.4 }, [ASSIST_HP_EFF]: { coverage: 0.2 } } } }
        const customRes = calc({ target, combatBuffs: { activeBuffIds: defaultObjectiveActiveBuffIds, runtimeInputs: customRt }, damage: { target, events: allRows } })
        const cInHp = customRes.inCombat.panel.hp
        const cAtk = customRes.inCombat.panel.atk
        allMeta.forEach((m, i) => {
            const expectedRatio = m.key === "chain.chain_temporary_partnership.damage" ? 1.2 * 0.4
                : m.key === "assist.assist_followup_frostlight_reflection.damage" ? 1.2 * 0.2
                    : 0
            const ev = customRes.damage.events[i]
            approx(ev.multipliers.hpDamageMultiplier, expectedRatio, `custom coverages row ${m.key} HP ratio (chain/assist strict, verdict 0)`)
            const expectedFinal = (cAtk * m.mult + cInHp * expectedRatio) * ev.multipliers.dmg * ev.multipliers.crit * ev.multipliers.defense * ev.multipliers.resistance * ev.multipliers.stun
            approx(ev.finalDamage, expectedFinal, `custom coverages row ${m.key} shared multipliers`)
        })
    }

    // HP increase oracle including Core HP->crit, Cohesion dmgBonus and in-combat HP (all derived independently from outHp)
    for (const [cinema, extraBuffs] of [[0, []], [6, ["agent:zhao.cinema.6"]]]) {
        const hpRatio = cinema >= 6 ? 1.2 * 1.4 : 1.2
        const ev = [skillEvent("basic", "basic_final_verdict", "damage", { stunned: false })]
        for (const hpFlat of [0, 2200, 14000]) {
            const driveDiscs = hpFlat > 0 ? [{ setId: "none", partition: 1, mainStat: { stat: "hpFlat", value: hpFlat } }] : []
            const on = calc({ cinemaLevel: cinema, driveDiscs, target, combatBuffs: { activeBuffIds: [...defaultObjectiveActiveBuffIds, ...extraBuffs], runtimeInputs: {} }, damage: { target, events: ev } })
            const off = calc({ cinemaLevel: cinema, driveDiscs, target, combatBuffs: { activeBuffIds: [...defaultActiveBuffIds, ...extraBuffs], runtimeInputs: {} }, damage: { target, events: ev } })
            const expectedOutHp = 13494 + hpFlat
            const expectedInHp = expectedOutHp * 1.15
            const cohesionDmg = Math.min(40, Math.max(10, Math.floor((expectedOutHp - 15000) / 400) + 10)) / 100
            const critRate = 0.05 + (expectedOutHp * 1.4 * (cinema >= 6 ? 1.25 : 1)) / 100000
            const critMult = 1 + critRate * 0.80
            const inAtk = 1478 * 1.10 + 1000
            approx(on.outOfCombat.panel.hp, expectedOutHp, `HP disc ${hpFlat} outHp`)
            approx(on.inCombat.panel.hp, expectedInHp, `HP disc ${hpFlat} inHp = outHp*1.15`)
            approx(on.inCombat.panel.atk, off.inCombat.panel.atk, "Zhao HP disc does not change in-combat ATK")
            approx(on.inCombat.panel.critRate, critRate, "core HP->crit uses outHp with C6 x1.25 when active (unaffected by HP bonus buff)")
            approx(on.damage.events[0].multipliers.hpDamageMultiplier, hpRatio, "HP disc does not change HP multiplier")
            approx(off.damage.events[0].finalDamage, inAtk * 1.401 * (1 + cohesionDmg) * critMult * defMult * 0.8 * 1.0, `HP-off Verdict C${cinema} hpFlat ${hpFlat} pure ATK formula`)
            approx(on.damage.events[0].finalDamage, (inAtk * 1.401 + expectedInHp * hpRatio) * (1 + cohesionDmg) * critMult * defMult * 0.8 * 1.0, `HP-on Verdict C${cinema} hpFlat ${hpFlat} full independent formula`)
        }
    }

    // Switch-off no residue at C6 (C6 modifier present but buff off / coverage 0 / chain default 0); C6 modifier never touches core crit rule twice
    {
        const ev = [skillEvent("basic", "basic_final_verdict", "damage", { stunned: false })]
        const activeOff = [...defaultActiveBuffIds, "agent:zhao.cinema.6"]
        const off = calc({ cinemaLevel: 6, target, combatBuffs: { activeBuffIds: activeOff, runtimeInputs: {} }, damage: { target, events: ev } })
        const covZero = calc({ cinemaLevel: 6, target, combatBuffs: { activeBuffIds: [...activeOff, HP_BUFF], runtimeInputs: { [HP_BUFF]: { effects: { [VERDICT_HP_EFF]: { coverage: 0 } } } } }, damage: { target, events: ev } })
        approx(covZero.damage.totalFinalDamage, off.damage.totalFinalDamage, "C6 coverage 0 on Verdict leaves zero C6 x1.4 residue")
        const onlyChainManual = calc({
            cinemaLevel: 6,
            target,
            combatBuffs: { activeBuffIds: [...activeOff, HP_BUFF], runtimeInputs: { [HP_BUFF]: { effects: { [VERDICT_HP_EFF]: { coverage: 0 }, [CHAIN_HP_EFF]: { coverage: 1 } } } } },
            damage: { target, events: [skillEvent("chain", "chain_temporary_partnership", "damage", { stunned: false }), skillEvent("basic", "basic_final_verdict", "damage", { stunned: false })] },
        })
        approx(onlyChainManual.damage.events[0].multipliers.hpDamageMultiplier, 1.2 * 1.4, "Chain manually set to 100% gets C6 x1.4")
        approx(onlyChainManual.damage.events[1].multipliers.hpDamageMultiplier, 0, "Verdict set to 0% stays 0 while Chain is 100% (independent rules under one buff)")

        // Projected C6 buffModifiers point to 3 skillBuff effect IDs only; corePassive critRate modifier untouched
        assert.equal(agent.combatBuffs.cinemaBuffs.find(b => b.cinemaLevel === 6).buffModifiers.length, 2)
        approx(off.inCombat.panel.critRate, 0.05 + 13494 * 1.4 * 1.25 / 100000, "C6 core crit x1.25 unchanged when HP skillBuff off")

        // Save/reload via normalizeRuntimeForBuff and JSON
        const projectedBuff = agent.combatBuffs.skillBuffs.find(b => b.id === "charged_verdict")
        const norm = normalizeRuntimeForBuff(projectedBuff, { effects: { [VERDICT_HP_EFF]: { coverage: 0.4 }, [CHAIN_HP_EFF]: { coverage: 0.2 }, [ASSIST_HP_EFF]: { coverage: 0.6 } } })
        approx(norm.effects[VERDICT_HP_EFF].coverage, 0.4, "normalizeRuntimeForBuff keeps verdict coverage 0.4")
        approx(norm.effects[CHAIN_HP_EFF].coverage, 0.2, "normalizeRuntimeForBuff keeps chain coverage 0.2")
        approx(norm.effects[ASSIST_HP_EFF].coverage, 0.6, "normalizeRuntimeForBuff keeps assist coverage 0.6")
        const events = [
            skillEvent("basic", "basic_final_verdict", "damage", { stunned: false }),
            skillEvent("chain", "chain_temporary_partnership", "damage", { stunned: false }),
            skillEvent("assist", "assist_followup_frostlight_reflection", "damage", { stunned: false }),
        ]
        const saved = JSON.parse(JSON.stringify(buildInput({
            cinemaLevel: 6,
            target,
            combatBuffs: { activeBuffIds: [...activeOff, HP_BUFF], runtimeInputs: { [HP_BUFF]: norm } },
            damage: { target, events },
        })))
        const direct = calc({ cinemaLevel: 6, target, combatBuffs: { activeBuffIds: [...activeOff, HP_BUFF], runtimeInputs: { [HP_BUFF]: norm } }, damage: { target, events } })
        approx(calc(saved).damage.totalFinalDamage, direct.damage.totalFinalDamage, "JSON save/reload preserves runtime coverage behavior")
        // Reloaded custom coverages with verdict 0.4 must NOT equal default verdict 1.0 damage (proves roundtrip actually carries state)
        assert.ok(Math.abs(calc(saved).damage.totalFinalDamage - calc({ cinemaLevel: 6, target, combatBuffs: { activeBuffIds: [...activeOff, HP_BUFF], runtimeInputs: {} }, damage: { target, events } }).damage.totalFinalDamage) > 1, "reloaded custom coverage state is effective")
    }

    // Scoring parity with non-default coverages on 3 charge moves + Frost Burst
    {
        const rt = { [HP_BUFF]: { effects: { [VERDICT_HP_EFF]: { coverage: 0.6 }, [CHAIN_HP_EFF]: { coverage: 0.4 }, [ASSIST_HP_EFF]: { coverage: 0.2 } } } }
        const events = [
            skillEvent("assist", "assist_entry_frost_burst", "damage", { stunned: false }),
            skillEvent("basic", "basic_final_verdict", "damage", { stunned: false }),
            skillEvent("chain", "chain_temporary_partnership", "damage", { stunned: true }),
            skillEvent("assist", "assist_followup_frostlight_reflection", "damage", { stunned: true }),
        ]
        const payload = buildInput({
            cinemaLevel: 6,
            target,
            combatBuffs: { activeBuffIds: [...defaultObjectiveActiveBuffIds, "agent:zhao.cinema.1", "agent:zhao.cinema.2", "agent:zhao.cinema.4", "agent:zhao.cinema.6", "driveDisc4pc:zzz_wiki_1907.team"], runtimeInputs: rt },
            damage: { target, events },
        })
        const fourSetId = "zzz_wiki_1907"
        const discs = [
            { setId: fourSetId, mainStat: { stat: "hpFlat", value: 2200 }, subStats: [{ stat: "critRate", value: 12 }] },
            { setId: fourSetId, mainStat: { stat: "atkFlat", value: 316 }, subStats: [{ stat: "critDmg", value: 24 }] },
            { setId: fourSetId, mainStat: { stat: "hpPct", value: 30 }, subStats: [{ stat: "atkPct", value: 12 }] },
            { setId: fourSetId, mainStat: { stat: "iceDmg", value: 30 }, subStats: [{ stat: "penFlat", value: 18 }] },
            { setId: "yunkui_tales", mainStat: { stat: "defFlat", value: 0 } },
            { setId: "yunkui_tales", mainStat: { stat: "hpPct", value: 30 } },
        ]
        const statIdsLocal = ["hpPct", "hpFlat", "atkPct", "atkFlat", "iceDmg", "penRatio", "penFlat", "critRate", "critDmg"]
        const values = statIdsLocal.map(s => discs.reduce((sum, d) => sum + (d.mainStat.stat === s ? d.mainStat.value : 0) + (d.subStats ?? []).filter(x => x.stat === s).reduce((a, b) => a + b.value, 0), 0))
        const summary = new Map(statIdsLocal.map((s, i) => [s, values[i]]))
        const setIds = [fourSetId, "yunkui_tales"], setCounts = [4, 2], setIndexById = new Map(setIds.map((s, i) => [s, i]))
        const sets = new Map([[fourSetId, 4], ["yunkui_tales", 2]])
        const truth = calculateInCombatPanel(catalog, { ...payload, driveDiscs: discs }).damage.totalFinalDamage
        approx(calculateInCombatPanel(catalog, { ...payload, driveDiscs: discs, includeWhiteBox: true }).damage.totalFinalDamage, truth, "Zhao HP custom coverage whiteBox parity")
        const prepared = createInCombatPanelCalculator(catalog, payload)
        approx(prepared.calculate(discs).damage.totalFinalDamage, truth, "Zhao HP custom coverage prepared parity")
        approx(prepared.scoreFromPreparedPanel(prepared.calculate(discs, { round: false }).outOfCombat, sets).finalDamage, truth, "Zhao HP custom coverage scoreFromPreparedPanel parity")
        approx(prepared.scoreOnlyFromSummaryLegacy(summary, sets).finalDamage, truth, "Zhao HP custom coverage legacy parity")
        approx(prepared.scoreOnlyFromSummary(summary, sets).finalDamage, truth, "Zhao HP custom coverage compiled parity")
        approx(prepared.scoreOnlyFromIndexedSummary(values, statIdsLocal, setCounts, setIds, setIndexById).finalDamage, truth, "Zhao HP custom coverage indexed parity")
        const dense = prepared.compileDensePanelScoreTarget({ statIds: statIdsLocal, setIds, setIndexById })
        assert.ok(dense, "Zhao HP custom coverage dense compiles")
        approx(dense.scoreDense(values, setCounts).finalDamage, truth, "Zhao HP custom coverage dense parity")
        const fixed = dense.compileForSetCounts(setCounts)
        approx(fixed.scoreScalar(values).finalDamage, truth, "Zhao HP custom coverage fixed scalar parity")
        approx(fixed.scoreObjectiveScalar(values).finalDamage, truth, "Zhao HP custom coverage objectiveScalar parity")
        approx(fixed.scoreCombinedScalar(values).finalDamage, truth, "Zhao HP custom coverage combinedScalar parity")
    }
}

// One charge, three alternative consumers. Do not count it again on other attacks.
{
    const finishers = [
        skillEvent("basic", "basic_final_verdict"),
        skillEvent("chain", "chain_temporary_partnership"),
        skillEvent("assist", "assist_followup_frostlight_reflection"),
    ]
    const events = [...finishers, skillEvent("chain", "ultimate_bunny_combo"), skillEvent("assist", "assist_entry_frost_burst")]
    for (const cinemaLevel of [0, 6]) for (const basic of [1, 12, 16]) for (const selected of finishers) {
        const buffs = [HP_BUFF, ...(cinemaLevel === 6 ? ["agent:zhao.cinema.6"] : [])]
        const effects = Object.fromEntries(finishers.map(e => ["zhao-charge-" + e.skillRef.moveId,
            { coverage: e === selected ? 0.6 : 0 }]))
        const result = calc({
            cinemaLevel, combatBuffs: { activeBuffIds: buffs, runtimeInputs: { [HP_BUFF]: { effects } } },
            damage: { events, skillLevelsByCategory: { ...baseSkillLevels, basic } },
        })
        const ratio = 3 * (12 + basic) / 100 * (cinemaLevel === 6 ? 1.4 : 1)
        result.damage.events.forEach((e, i) => {
            approx(e.multipliers.additionalHpDamage, selected === events[i] ? 13494 * ratio : 0, "three seconds consumed once by " + selected.id)
        })
    }
}

console.log("Zhao: 13 moves/34 rows source check, teammate icon & exclusions (preserving split core/additional), Core none-F HP%/ATK & Cohesion 13494..27000 boundaries, C0-C6 matrix & off-core C6, teammate coexistence, non-stunned Frost Burst + full-charge Final Verdict default & charge HP bonus (3-rule coverage, C6 x1.4, no-residue, HP oracle, scoring & roundtrip), PR #159 rounding, prepared/map scoring paths (dense non-null with HP on/off), and exhaustive/Node Worker/minimums.hp=27000 passed")
