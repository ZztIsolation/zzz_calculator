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
const defaultActiveBuffIds = [
    "agent:zhao.corePassive",
    "agent:zhao.additionalAbility",
    "wEngine:zzz_wiki_1753.team",
]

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

    // 4a. C0 default Ultimate independent hand calculation
    const c0 = calc({
        target,
        damage: { target, events: [matrixEvents[0]] },
        includeWhiteBox: true,
    })
    const outHp = 13494
    const outAtk = 1478
    const c0InAtk = outAtk * 1.10 + 1000
    const c0CritRate = 0.05 + (outHp * 1.4) / 100000
    const c0CritMult = 1 + c0CritRate * 0.80
    const defMult = 794 / (794 + 952.8)
    approx(c0.inCombat.panel.hp, outHp * 1.15, "C0 in-combat HP")
    approx(c0.inCombat.panel.atk, c0InAtk, "C0 in-combat ATK")
    approx(c0.inCombat.panel.critRate, c0CritRate, "C0 in-combat CRIT Rate")
    approx(c0.inCombat.panel.critDmg, 0.80, "C0 in-combat CRIT DMG")
    approx(c0.inCombat.panel.dmgBonus, 0.10, "C0 in-combat dmgBonus")
    approx(c0.damage.events[0].finalDamage, c0InAtk * 43.752 * 1.10 * c0CritMult * defMult * 0.80 * 1.5, "C0 default Ult hand calculation")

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
    assert.ok(selfOnly.damage.totalFinalDamage > 0, "default Ultimate deals damage")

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

// 5. Default calculation config resolution (0/1/2/4/6) & scoring paths consistency (dense declines outOfCombat formula -> critRate / dmgBonus)
for (const cinema of [0, 1, 2, 4, 6]) {
    const resolved = resolveDefaultCalculationConfig(agent.defaultCalculationConfig, cinema)
    assert.equal(resolved.mode, "single", `C${cinema} default mode must be single`)
    assert.equal(resolved.name.zhCN, "0影单次失衡终结技", `C${cinema} default config name`)
    assert.equal(resolved.events.length, 1, `C${cinema} default config has exactly 1 event`)
    assert.equal(resolved.events[0].skillRef.moveId, "ultimate_bunny_combo", `C${cinema} default event is Ultimate`)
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
            activeBuffIds: [...defaultActiveBuffIds, ...extraBuffs, `driveDisc4pc:${fourSetId}.team`],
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
    // Core passive HP -> critRate and Additional Cohesion HP -> dmgBonus omit source.min/max and their
    // expressions are not in compileMonotonicOutOfCombatFormula's whitelist, so dense compilation returns
    // null (no dense.compileForSetCounts fixed-set kernel exists) and the optimizer falls back to compiled scoring.
    assert.equal(
        prepared.compileDensePanelScoreTarget({ statIds, setIds, setIndexById }),
        null,
        `${label} dense compile returns null (outOfCombat HP formulas)`,
    )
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
            activeBuffIds: [...defaultActiveBuffIds, "driveDisc4pc:zzz_wiki_1907.team"],
        },
    }),
    settings: {
        algorithm: "exact-super-bound",
        enableUpperBoundPruning: true,
        fourPieceSetIds: ["zzz_wiki_1907"],
        twoPieceSetIds: ["yunkui_tales"],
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

console.log("Zhao: 13 moves/34 rows source check, teammate icon & exclusions (preserving split core/additional), Core none-F HP%/ATK & Cohesion 13494..27000 boundaries, C0-C6 matrix & off-core C6, teammate coexistence, single-Ultimate default, PR #159 rounding, prepared/map scoring paths (dense returns null), and exhaustive/Node Worker/minimums.hp=27000 passed")


// 4E Zhao: C1 shared with legacy effect ID & allResIgnore stat; buff_7a09645b2f core inline (no HP->crit leak), C6 inline non-leak, parity & Top 10.
{
    const { usesSharedMechanism, sharedMechanismCatalogReferenceIssues } = await import("../core/sharedMechanism.js")
    const { normalizeRuntimeForBuff } = await import("../core/shared-combat.js")

    const rawAgentsDoc = JSON.parse(readFileSync(new URL("../data/agents.json", import.meta.url), "utf8"))
    const rawBuffsDoc = JSON.parse(readFileSync(new URL("../data/combat_buffs.json", import.meta.url), "utf8"))
    const rawZ = rawAgentsDoc.agents.find(a => a.id === "zhao")
    const rawGroup = rawBuffsDoc.teammates.find(g => g.id === "zhao")

    assert.deepEqual(rawZ.combatBuffs.sharedMechanisms.map(m => m.id), ["cohesion", "cinema2_heal_atk", "off_field_all_res_ignore"])
    assert.equal(rawZ.combatBuffs.corePassive.mechanismRef, undefined, "Zhao self corePassive stays inline (HP->crit + veil 2 rules)")
    assert.deepEqual(rawZ.combatBuffs.corePassive.effects.map(e => e.id), ["zhao-core-hp-to-crit-rate", "zhao-core-ether-veil-hp-pct", "zhao-core-ether-veil-atk-flat"])
    const selfC6 = rawZ.combatBuffs.cinemaBuffs.find(b => b.cinemaLevel === 6)
    assert.equal(selfC6.mechanismRef, undefined, "Zhao C6 stays inline")
    assert.equal(selfC6.buffModifiers.length, 1)
    assert.equal(selfC6.buffModifiers[0].id, "zhao-c6-core-crit-rate-amplify")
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
