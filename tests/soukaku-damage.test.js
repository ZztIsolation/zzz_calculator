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
const agent = catalog.agentsMap.get("soukaku")
const skills = catalog.agentSkillsMap.get("soukaku")
const signature = catalog.wEnginesMap.get("zzz_wiki_215")
const fixture = JSON.parse(readFileSync(new URL("./fixtures/soukaku-source-values.json", import.meta.url), "utf8"))

const approx = (actual, expected, label = "value") => {
    assert.ok(
        Number.isFinite(actual) && Math.abs(actual - expected) <= 1e-8 * Math.max(1, Math.abs(expected)),
        `${label}: ${actual} != ${expected}`,
    )
}

const baseSkillLevels = { basic: 12, dodge: 12, assist: 12, special: 12, chain: 12 }
const defaultActiveBuffIds = [
    "agent:soukaku.corePassive",
    "agent:soukaku.additionalAbility",
    "agent:soukaku.skill.soukaku-ultimate-oni-mask-crit-rate",
    "wEngine:zzz_wiki_215.self",
    "wEngine:zzz_wiki_215.team",
]

function buildInput(overrides = {}) {
    const base = {
        agentId: "soukaku",
        coreSkillLevel: "F",
        cinemaLevel: 0,
        potentialLevel: 0,
        wEngineId: "zzz_wiki_215",
        wEngineModificationLevel: 1,
        driveDiscs: [],
        combatBuffs: {
            activeBuffIds: [...defaultActiveBuffIds],
            runtimeInputs: {},
        },
        damage: {
            agentLevel: 60,
            skillLevelsByCategory: { ...baseSkillLevels },
            events: resolveDefaultCalculationConfig(agent.defaultCalculationConfig, overrides.cinemaLevel ?? 0, overrides.potentialLevel ?? 0).events,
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
        skillRef: { agentSkillId: "soukaku", categoryId, moveId, rowId },
        ...extra,
    }
}

// 1. Catalog presence, maintenance validation & sanitizer roundtrip, signature link & preserved teammate IDs
assert.ok(agent, "soukaku must exist in agents catalog")
assert.ok(skills, "soukaku must exist in agent skills catalog")
assert.ok(agent.hidden !== true, "soukaku must be visible in workbench and optimizer")
assert.equal(agent.defaultTeammates, undefined, "soukaku must not preset default teammates")
assert.equal(agent.preferredDriveDiscs.defaultTwoPieceSetIds, undefined, "soukaku should not preset extra 2pc drive disc restrictions")
assert.equal(signature.relatedAgentId, "soukaku", "Bashful Demon (zzz_wiki_215) must link relatedAgentId to soukaku")
const soukakuTeammateBuffIds = [
    "soukaku.core_fly_the_flag_atk",
    "soukaku.additional_ice_damage",
    "soukaku.cinema_4.fly_the_flag_ice_res_reduction",
]
const soukakuTeammateGroup = catalog.teammateCombatBuffGroups.find(group => group.id === "soukaku")
assert.deepEqual(
    soukakuTeammateGroup?.buffs.map(buff => buff.id),
    soukakuTeammateBuffIds,
    "Existing Soukaku teammate buff IDs must remain intact",
)
assert.equal(soukakuTeammateGroup.images.icon, agent.images.portrait, "Soukaku teammate icon must reuse the agent portrait")
for (const buff of soukakuTeammateGroup.buffs) {
    assert.equal(buff.effects.length, 1, `${buff.id} has a single effect`)
    for (const effect of buff.effects) {
        assert.deepEqual(effect.requirement?.excludedAgentIds, ["soukaku"], `${buff.id}/${effect.id} must exclude soukaku as main agent`)
    }
}

for (const [kind, item] of [["agents", agent], ["agentSkills", skills], ["w-engines", signature]]) {
    assert.deepEqual(validateMaintenanceItem(kind, item, catalog), { ok: true, errors: [] }, `${kind} validation`)
    const cleaned = cleanMaintenanceItem(kind, structuredClone(item), catalog)
    assert.deepEqual(validateMaintenanceItem(kind, cleaned, catalog), { ok: true, errors: [] }, `${kind} cleaned validation`)
}
assert.deepEqual(
    cleanMaintenanceItem("agents", structuredClone(agent), catalog).defaultCalculationConfig,
    agent.defaultCalculationConfig,
    "maintenance save roundtrip must preserve soukaku defaultCalculationConfig",
)

// 2. Verify all 13 moves / 44 rows / 16 levels match pinned source fixture verbatim + calibrated diffs & element conflicts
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
assert.equal(checkedMoves, 13, "Soukaku skill catalog must contain 13 moves")
assert.equal(checkedRows, 44, "Soukaku skill catalog must contain 44 rows")
assert.equal(
    skills.categories.find(c => c.id === "special").moves.find(m => m.id === "ex_special_fanning_mosquitoes").rows.find(r => r.id === "combo").values[11],
    262.65,
    "EX Special L12 combo must preserve exact client 262.65% instead of truncated 262.6%",
)
assert.equal(
    skills.categories.find(c => c.id === "special").moves.find(m => m.id === "ex_special_fanning_mosquitoes").rows.find(r => r.id === "daze_combo").values[11],
    169.55,
    "EX Special L12 daze_combo must preserve exact client 169.55% instead of truncated 169.5%",
)
assert.equal(
    skills.categories.find(c => c.id === "special").moves.find(m => m.id === "special_gather_round").rows.find(r => r.id === "flag_recall").values[11],
    490.3,
    "Gather Round L12 flag_recall must preserve Nanoka-only 490.3%",
)
assert.equal(
    skills.categories.find(c => c.id === "basic").moves.find(m => m.id === "basic_making_rice_cakes_frosted_banner").damageElement,
    "ice",
    "Frosted Banner Basic Attack must deal ice damage",
)
assert.equal(
    skills.categories.find(c => c.id === "dodge").moves.find(m => m.id === "dodge_50_50_split_frosted_banner").damageElement,
    "ice",
    "Frosted Banner Dash Attack must deal ice damage",
)

// 3. Core skill none..F 7-step scaling, floor rounding of out-of-combat ATK, 2500 ATK cap boundary, and non-feedback of in-combat atkPct
const coreExpected = [
    ["none", 590, 1.2, 0.2],
    ["A", 590, 1.32, 0.25],
    ["B", 615, 1.32, 0.3],
    ["C", 615, 1.44, 0.34],
    ["D", 640, 1.44, 0.36],
    ["E", 640, 1.56, 0.38],
    ["F", 665, 1.56, 0.4],
]
for (const [coreLevel, agentAtkBase, expectedER, vortexRatio] of coreExpected) {
    const res = calc({
        coreSkillLevel: coreLevel,
        combatBuffs: { activeBuffIds: ["agent:soukaku.corePassive"] },
        damage: { events: [skillEvent("chain", "ultimate_jumbo_geese_and_duck")] },
    })
    const expectedOutAtk = Math.floor((agentAtkBase + 624) * 1.25 + 1e-9)
    approx(res.outOfCombat.panel.atk, expectedOutAtk, `Core ${coreLevel} floored out-of-combat ATK`)
    approx(res.outOfCombat.panel.energyRegen, expectedER, `Core ${coreLevel} out-of-combat ER`)
    approx(
        res.inCombat.panel.atk,
        expectedOutAtk + Math.min(expectedOutAtk * vortexRatio, 1000),
        `Core ${coreLevel} in-combat ATK from Fly the Flag (Vortex)`,
    )
}

// Energy Regen: Core A/C/E add +0.12/s flat base each (asserted above with no ER% source; Bashful Demon's advanced
// stat is ATK%), and an ER% source multiplies the whole base: Core F + slot-6 ER 60% disc = 1.56 * 1.6 = 2.496.
assert.equal(signature.level60.advancedStat.stat, "atkPct", "Bashful Demon advanced stat is ATK%, not Energy Regen")
{
    const erDisc = {
        id: "soukaku_er_disc",
        ownerId: "default",
        setId: "none",
        partition: 6,
        rarity: "S",
        level: 15,
        maxLevel: 15,
        mainStat: { stat: "energyRegen", value: 60 },
        subStats: [],
        source: { type: "test", sequence: 1 },
    }
    const res = calc({ driveDiscs: [erDisc], combatBuffs: { activeBuffIds: [] }, damage: { events: [] } })
    approx(res.outOfCombat.panel.energyRegen, 1.56 * 1.6, "Core F + slot-6 ER 60% disc = 2.496")
}

// 2500 ATK cap boundary check at Core F (base+sig = 1289, *1.25 = 1611.25)
for (const [flatBonus, expectedOutAtk, expectedCoreAtk] of [
    [888, 2499, 999.6],
    [889, 2500, 1000],
    [900, 2511, 1000],
]) {
    const res = calc({
        driveDiscs: [{ setId: "swing_jazz", partition: 2, mainStat: { stat: "atkFlat", value: flatBonus } }],
        combatBuffs: { activeBuffIds: ["agent:soukaku.corePassive"] },
        damage: { events: [skillEvent("chain", "ultimate_jumbo_geese_and_duck")] },
    })
    approx(res.outOfCombat.panel.atk, expectedOutAtk, `Boundary flat=${flatBonus} out-of-combat ATK`)
    approx(res.inCombat.panel.atk, expectedOutAtk + expectedCoreAtk, `Boundary flat=${flatBonus} Core F ATK cap`)
}

// Half coverage approximates non-Vortex Fly the Flag (50% of doubled ratio => 20% initial ATK at Core F)
{
    const halfCore = calc({
        combatBuffs: {
            activeBuffIds: ["agent:soukaku.corePassive"],
            runtimeInputs: {
                "agent:soukaku.corePassive": {
                    effects: { "soukaku-core-fly-the-flag-atk": { coverage: 0.5 } },
                },
            },
        },
        damage: { events: [skillEvent("chain", "ultimate_jumbo_geese_and_duck")] },
    })
    approx(halfCore.inCombat.panel.atk, 1611 + 1611 * 0.2, "Core F coverage=0.5 gives half of Vortex bonus")
}

// In-combat team atkPct (Bashful Demon R1 4 stacks = +8%) multiplies out-of-combat ATK and does NOT feed back into Core Passive
{
    const withTeamAtk = calc({
        combatBuffs: { activeBuffIds: ["agent:soukaku.corePassive", "wEngine:zzz_wiki_215.team"] },
        damage: { events: [skillEvent("chain", "ultimate_jumbo_geese_and_duck")] },
    })
    approx(withTeamAtk.outOfCombat.panel.atk, 1611, "Empty discs out-of-combat ATK = 1611")
    approx(
        withTeamAtk.inCombat.panel.atk,
        1611 + 1611 * 0.4 + 1611 * 0.08,
        "Bashful Demon team atkPct must NOT feed back into Core Passive outOfCombatStat ATK",
    )
}

// 4. Independent hand-calculated matrix: Ice vs Physical, C4 Ice RES reduction, C6 Frosted Banner isolation, Oni Mask toggle, Bashful Demon R1 vs R5
{
    const target = {
        defense: 952.8,
        levelCoefficient: 794,
        stunMultiplierPercent: 150,
        resistanceByElement: { physical: 20, ice: 20, fire: 0, electric: 0, ether: 0, wind: 0 },
    }
    const matrixEvents = [
        skillEvent("chain", "ultimate_jumbo_geese_and_duck", "damage", { stunned: true }),          // 0: Ice Ult (NO C6)
        skillEvent("special", "ex_special_fanning_mosquitoes", "combo", { stunned: true }),          // 1: Ice EX Special (NO C6)
        skillEvent("basic", "basic_making_rice_cakes_frosted_banner", "hit_3", { stunned: true }),   // 2: Ice Frosted Basic (YES C6)
        skillEvent("dodge", "dodge_50_50_split_frosted_banner", "damage", { stunned: true }),        // 3: Ice Frosted Dash (YES C6)
        skillEvent("dodge", "dodge_counter_hands_off_my_snacks", "damage", { stunned: true }),       // 4: Ice Dodge Counter (NO C6)
        skillEvent("special", "special_gather_round", "flag_plant", { stunned: false }),             // 5: Ice Special unstunned (NO C6)
        skillEvent("chain", "chain_geese_and_duck", "damage", { stunned: true }),                    // 6: Ice Chain (NO C6)
        skillEvent("basic", "basic_making_rice_cakes", "hit_3", { stunned: true }),                  // 7: Physical Basic (NO ice/C4/C6)
        skillEvent("dodge", "dodge_50_50_split", "damage", { stunned: true }),                       // 8: Physical Dash (NO ice/C4/C6)
    ]

    const res = calc({
        cinemaLevel: 6,
        target,
        combatBuffs: { activeBuffIds: [...defaultActiveBuffIds, "agent:soukaku.cinema.4", "agent:soukaku.cinema.6"] },
        damage: { target, events: matrixEvents },
        includeWhiteBox: true,
    })

    const inAtk = 1611 + 1611 * 0.4 + 1611 * 0.08
    const critMult = 1 + 0.2 * 0.5
    const defMult = 794 / (794 + 952.8)
    approx(res.inCombat.panel.atk, inAtk, "Soukaku in-combat ATK")
    approx(res.inCombat.panel.critRate, 0.2, "Soukaku in-combat CRIT Rate (5% + 15% Oni Mask)")
    approx(res.inCombat.panel.iceDmg, 0.35, "Soukaku in-combat Ice DMG (15% sig + 20% additional)")

    approx(res.damage.events[0].finalDamage, inAtk * 39.797 * 1.35 * critMult * defMult * 0.9 * 1.5, "0: Ice Ultimate (NO C6)")
    approx(res.damage.events[1].finalDamage, inAtk * 2.6265 * 1.35 * critMult * defMult * 0.9 * 1.5, "1: Ice EX Special combo (NO C6)")
    approx(res.damage.events[2].finalDamage, inAtk * 10.229 * 1.8 * critMult * defMult * 0.9 * 1.5, "2: Ice Frosted Basic hit_3 (YES C6 +45%)")
    approx(res.damage.events[3].finalDamage, inAtk * 2.635 * 1.8 * critMult * defMult * 0.9 * 1.5, "3: Ice Frosted Dash (YES C6 +45%)")
    approx(res.damage.events[4].finalDamage, inAtk * 4.948 * 1.35 * critMult * defMult * 0.9 * 1.5, "4: Ice Dodge Counter (NO C6)")
    approx(res.damage.events[5].finalDamage, inAtk * 5.009 * 1.35 * critMult * defMult * 0.9 * 1.0, "5: Unstunned Ice Flag Plant (NO C6)")
    approx(res.damage.events[6].finalDamage, inAtk * 14.916 * 1.35 * critMult * defMult * 0.9 * 1.5, "6: Ice Chain (NO C6)")
    approx(res.damage.events[7].finalDamage, inAtk * 5.868 * 1.0 * critMult * defMult * 0.8 * 1.5, "7: Physical Basic hit_3 (NO ice/C4/C6)")
    approx(res.damage.events[8].finalDamage, inAtk * 1.537 * 1.0 * critMult * defMult * 0.8 * 1.5, "8: Physical Dash (NO ice/C4/C6)")

    // Toggle off Oni Mask skill buff -> CRIT Rate reverts to 5%
    const noOniMask = calc({
        combatBuffs: {
            activeBuffIds: defaultActiveBuffIds.filter(id => id !== "agent:soukaku.skill.soukaku-ultimate-oni-mask-crit-rate"),
        },
        damage: { events: [matrixEvents[0]] },
    })
    approx(noOniMask.inCombat.panel.critRate, 0.05, "Disabling Oni Mask reverts CRIT Rate to 5%")

    // Bashful Demon R5: +24% Ice DMG, team 4 stacks = +12.8% out-of-combat ATK
    const r5 = calc({
        wEngineModificationLevel: 5,
        damage: { events: [matrixEvents[0]] },
    })
    approx(r5.inCombat.panel.iceDmg, 0.44, "R5 Bashful Demon + additional = 44% Ice DMG")
    approx(r5.inCombat.panel.atk, 1611 + 1611 * 0.4 + 1611 * 0.128, "R5 Bashful Demon 4-stack team atkPct = +12.8%")
}

// 4b. Teammate entry coexistence: Soukaku main ignores her own teammate entry; another Ice main still receives it
{
    const selfIds = [...defaultActiveBuffIds, "agent:soukaku.cinema.4"]
    const selfOnly = calc({ cinemaLevel: 4, combatBuffs: { activeBuffIds: selfIds } })
    const selfPlusTeammate = calc({ cinemaLevel: 4, combatBuffs: { activeBuffIds: [...selfIds, ...soukakuTeammateBuffIds] } })
    approx(selfPlusTeammate.inCombat.panel.atk, selfOnly.inCombat.panel.atk, "Soukaku main must not add teammate Fly the Flag ATK")
    approx(selfPlusTeammate.inCombat.panel.iceDmg, selfOnly.inCombat.panel.iceDmg, "Soukaku main must not add teammate +20% Ice DMG")
    approx(selfPlusTeammate.damage.totalFinalDamage, selfOnly.damage.totalFinalDamage, "Soukaku main must not add teammate C4 Ice RES reduction")
    assert.ok(selfOnly.damage.totalFinalDamage > 0, "default EX+flag+disorder axis deals damage")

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
    const miyabiBuffed = miyabi(soukakuTeammateBuffIds)
    // Teammate Fly the Flag uses a manual Soukaku initial ATK (default 2500) * 40% = +1000, capped at 1000
    approx(miyabiBuffed.inCombat.panel.atk - miyabiBase.inCombat.panel.atk, 1000, "Miyabi receives teammate Fly the Flag +1000 ATK")
    approx(miyabiBuffed.inCombat.panel.iceDmg - miyabiBase.inCombat.panel.iceDmg, 0.2, "Miyabi receives teammate +20% Ice DMG")
    approx(
        miyabiBuffed.damage.events[0].multipliers.resistance - miyabiBase.damage.events[0].multipliers.resistance,
        0.1,
        "Miyabi receives teammate C4 -10% Ice RES",
    )
}

// 5. Default calculation config resolution (0-6影) & independent hand calculation & Scoring paths consistency
const expectedDefaultAxis = {
    mode: "custom",
    cinemaLevel: 0,
    name: { zhCN: "0影三扇展旗＋霜寒紊乱" },
    selectedEventId: "soukaku_default_ex_combo",
}
assert.equal(agent.defaultCalculationConfig.variants, undefined, "0影 default axis extends to 6影 without variants")
for (const cinema of [0, 1, 4, 6]) {
    const resolved = resolveDefaultCalculationConfig(agent.defaultCalculationConfig, cinema, 0)
    assert.equal(resolved.mode, expectedDefaultAxis.mode, `C${cinema} default mode must be custom`)
    assert.equal(resolved.cinemaLevel, 0, `C${cinema} resolved base cinemaLevel stays 0`)
    assert.equal(resolved.name.zhCN, expectedDefaultAxis.name.zhCN, `C${cinema} default config name`)
    assert.equal(resolved.selectedEventId, expectedDefaultAxis.selectedEventId, `C${cinema} selectedEventId`)
    assert.equal(resolved.events.length, 4, `C${cinema} default config has 4 events (combo, wind field, quick flag, disorder)`)
    const [combo, windField, quickFlag, disorder] = resolved.events
    for (const [idx, ev] of resolved.events.entries()) {
        assert.equal(ev.stunned, false, `C${cinema} default event ${idx} must be non-stunned`)
        assert.equal(ev.count, [3, 3, 1, 1][idx], `C${cinema} default event ${idx} count`)
    }
    assert.deepEqual(combo.skillRef, { agentSkillId: "soukaku", categoryId: "special", moveId: "ex_special_fanning_mosquitoes", rowId: "combo" })
    assert.deepEqual(windField.skillRef, { agentSkillId: "soukaku", categoryId: "special", moveId: "ex_special_fanning_mosquitoes", rowId: "wind_field" })
    assert.deepEqual(quickFlag.skillRef, { agentSkillId: "soukaku", categoryId: "special", moveId: "special_gather_round", rowId: "quick_flag_plant" })
    for (const ev of [combo, windField, quickFlag]) {
        assert.equal(ev.kind, "direct")
        assert.equal(ev.critMode, "expected")
    }
    assert.equal(disorder.id, "soukaku_default_frozen_disorder")
    assert.equal(disorder.kind, "anomaly")
    assert.equal(disorder.settlementType, "disorder")
    assert.equal(disorder.anomalyEffect, "frozen", "disorder must be normal frozen, not frost_frozen or shatter")
    assert.equal(disorder.disorderType, "normal", "disorderType normal (non-polarized)")
    assert.equal(disorder.elapsedSeconds, 0)
}

// Independent hand calculation of the default non-stunned axis at 0影 (L12 multipliers from skill catalog)
{
    const target = {
        defense: 952.8,
        levelCoefficient: 794,
        stunMultiplierPercent: 150,
        resistanceByElement: { physical: 20, ice: 20, fire: 0, electric: 0, ether: 0, wind: 0 },
    }
    const defaultRes = calc({ cinemaLevel: 0, target, damage: { target }, includeWhiteBox: true })
    const inAtk = 1611 * 1.48 // 2384.28: Core F 40% Vortex flag ATK + Bashful Demon R1 4-stack 8% out-of-combat atkPct
    const defMult = 794 / (794 + 952.8)
    approx(defaultRes.inCombat.panel.atk, inAtk, "default axis C0 in-combat ATK")
    approx(defaultRes.damage.events[0].finalDamage, inAtk * 2.6265 * 1.35 * 1.1 * defMult * 0.8 * 1.0 * 3, "default combo x3 hand calc (unstunned stun=1)")
    approx(defaultRes.damage.events[1].finalDamage, inAtk * 2.044 * 1.35 * 1.1 * defMult * 0.8 * 1.0 * 3, "default wind_field x3 hand calc (unstunned)")
    approx(defaultRes.damage.events[2].finalDamage, inAtk * 2.809 * 1.35 * 1.1 * defMult * 0.8 * 1.0 * 1, "default quick_flag_plant x1 hand calc (unstunned)")
    const disorderEv = defaultRes.damage.events[3]
    assert.equal(disorderEv.label, "霜寒紊乱", "default disorder label is normal 霜寒紊乱")
    assert.equal(disorderEv.input.anomalyEffect, "frozen", "default disorder input anomalyEffect is frozen (not frost_frozen)")
    assert.equal(disorderEv.input.disorderType, "normal", "default disorder input disorderType is normal")
    assert.equal(disorderEv.input.damageElement, "ice", "frozen disorder deals Ice damage")
    approx(disorderEv.multipliers.baseMultiplier, 4.5 + 0.075 * 10, "frozen disorder at elapsedSeconds=0 base multiplier = fixed 4.5 + 0.075*10s")
    approx(disorderEv.multipliers.stun, 1, "anomaly disorder settlement ignores stun multiplier")
    approx(disorderEv.multipliers.dmg, 1.35, "frozen disorder inherits +35% Ice DMG (15% sig + 20% additional)")
    assert.ok(disorderEv.finalDamage > 0, "frozen disorder deals positive damage")
    approx(
        defaultRes.damage.totalFinalDamage,
        defaultRes.damage.events.reduce((sum, ev) => sum + ev.finalDamage, 0),
        "default totalFinalDamage equals sum of event finalDamage (including counts)",
    )
    assert.ok(Array.isArray(defaultRes.damage.whiteBoxRows) && defaultRes.damage.whiteBoxRows.length > 0, "default axis includes whiteBoxRows")

    // Explicit test-only single Ultimate keeps stunned burst coverage independent of the default config
    const explicitUlt = calc({
        target,
        damage: { target, events: [skillEvent("chain", "ultimate_jumbo_geese_and_duck", "damage", { stunned: true })] },
    })
    approx(explicitUlt.damage.events[0].finalDamage, inAtk * 39.797 * 1.35 * 1.1 * defMult * 0.8 * 1.5, "explicit stunned Ultimate still matches L12 hand calc")
}

const statIds = ["atkPct", "atkFlat", "iceDmg", "physicalDmg", "penRatio", "penFlat", "critRate", "critDmg"]
for (const [label, cinemaLevel, extraBuffs, fourSetId, eventsOverride] of [
    ["Default axis C0 Moonlight Lullaby", 0, [], "moonlight_lullaby"],
    ["Default axis C4 Astral Voice", 4, ["agent:soukaku.cinema.4"], "zzz_wiki_1001"],
    ["Default axis C6 Swing Jazz", 6, ["agent:soukaku.cinema.4", "agent:soukaku.cinema.6"], "swing_jazz"],
    ["Explicit stunned Ultimate C0 Moonlight Lullaby", 0, [], "moonlight_lullaby", [skillEvent("chain", "ultimate_jumbo_geese_and_duck", "damage")]],
]) {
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
    const values = [60, 316, 0, 0, 0, 18, 16.8, 28.8]
    const summary = new Map(statIds.map((stat, i) => [stat, values[i]]))
    const setIds = [fourSetId, "hormone_punk"]
    const setCounts = [4, 2]
    const sets = new Map([[fourSetId, 4], ["hormone_punk", 2]])
    const setIndexById = new Map([[fourSetId, 0], ["hormone_punk", 1]])
    const discs = [
        { setId: fourSetId, mainStat: { stat: "atkFlat", value: 316 }, subStats: [{ stat: "critRate", value: 16.8 }] },
        { setId: fourSetId, mainStat: { stat: "atkPct", value: 30 }, subStats: [{ stat: "critDmg", value: 28.8 }] },
        { setId: fourSetId, mainStat: { stat: "atkPct", value: 30 }, subStats: [{ stat: "penFlat", value: 18 }] },
        { setId: fourSetId, mainStat: { stat: "hpFlat", value: 0 } },
        { setId: "hormone_punk", mainStat: { stat: "defFlat", value: 0 } },
        { setId: "hormone_punk", mainStat: { stat: "energyRegen", value: 60 } },
    ]
    const normal = calculateInCombatPanel(catalog, { ...payload, driveDiscs: discs })
    const truth = normal.damage.totalFinalDamage
    const white = calculateInCombatPanel(catalog, { ...payload, driveDiscs: discs, includeWhiteBox: true })
    approx(white.damage.totalFinalDamage, truth, `${label} whiteBox`)
    approx(prepared.calculate(discs).damage.totalFinalDamage, truth, `${label} prepared`)
    approx(prepared.scoreOnlyFromSummaryLegacy(summary, sets).finalDamage, truth, `${label} legacy`)
    approx(prepared.scoreOnlyFromSummary(summary, sets).finalDamage, truth, `${label} compiled`)
    approx(prepared.scoreOnlyFromIndexedSummary(values, statIds, setCounts, setIds, setIndexById).finalDamage, truth, `${label} indexed`)
    // Core passive Fly the Flag is an out-of-combat ATK -> atkFlat formula, which the dense kernel supports.
    const dense = prepared.compileDensePanelScoreTarget({ statIds, setIds, setIndexById })
    assert.ok(dense, `${label} dense compile`)
    approx(dense.scoreDense(values, setCounts).finalDamage, truth, `${label} dense`)
    const fixed = dense.compileForSetCounts(setCounts)
    assert.ok(fixed, `${label} fixed-set compile`)
    approx(fixed.scoreObjectiveScalar(values).finalDamage, truth, `${label} objectiveScalar`)
}

// 6. Independent exhaustive Cartesian Top-10 oracle + browser runtime + Node Worker + minimums.atk=2500 threshold filter
function makeSoukakuInventory() {
    const set4 = "moonlight_lullaby"
    const set2 = "hormone_punk"
    const slotMains = {
        1: ["hpFlat", "hpFlat"],
        2: ["atkFlat", "atkFlat"],
        3: ["defFlat", "defFlat"],
        4: ["atkPct", "critDmg"],
        5: ["atkPct", "iceDmg"],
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
                id: `sk_disc_${slot}_${v + 1}`,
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

const smallStore = makeSoukakuInventory()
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

// Minimum out-of-combat ATK=2500 threshold filter check
const cappedResult = optimizeDriveDiscs(catalog, smallStore, {
    ...smallReq,
    settings: {
        ...smallReq.settings,
        minimums: { atk: 2500 },
    },
})
assert.ok(cappedResult.results.length > 0, "At least one combination in test inventory must reach 2500 out-of-combat ATK")
for (const entry of cappedResult.results) {
    const discs = Object.values(entry.driveDiscIdsBySlot).map(id => smallStore.driveDiscs.find(d => d.id === id))
    const panel = calculateInCombatPanel(catalog, { ...smallReq, driveDiscs: discs })
    assert.ok(panel.outOfCombat.panel.atk >= 2500, `Expected out-of-combat ATK >= 2500, got ${panel.outOfCombat.panel.atk}`)
}

// 7. PR #159 out-of-combat rounding + Bashful Demon team atkPct + crit/expected displayDamage contract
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
            events: [skillEvent("chain", "ultimate_jumbo_geese_and_duck", "damage", { critMode, stunned: true })],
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

console.log("Soukaku: 13 moves/44 rows source check, teammate icon & exclusions, Core none-F ATK/ER (flat base x ER%) & 2500 ATK cap, Ice/Physical & C4/C6 & Oni Mask & Bashful Demon R1/R5 matrix, teammate entry ignored for Soukaku but applied to Miyabi, default 3x EX fan combo+wind / 1x quick flag / 1x frozen disorder axis (non-stunned, hand calc + maintenance roundtrip) and explicit Ultimate, PR #159 rounding, map scoring paths (dense compiled and consistent), and exhaustive/Node Worker/minimums.atk=2500 passed")
