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
const agent = catalog.agentsMap.get("nicole")
const skills = catalog.agentSkillsMap.get("nicole")
const signature = catalog.wEnginesMap.get("zzz_wiki_217")
const fixture = JSON.parse(readFileSync(new URL("./fixtures/nicole-source-values.json", import.meta.url), "utf8"))

const approx = (actual, expected, label = "value") => {
    assert.ok(
        Number.isFinite(actual) && Math.abs(actual - expected) <= 1e-8 * Math.max(1, Math.abs(expected)),
        `${label}: ${actual} != ${expected}`,
    )
}

const baseSkillLevels = { basic: 12, dodge: 12, assist: 12, special: 12, chain: 12, cinema: 1 }
// Treasure Box (zzz_wiki_217) only declares teamBuff (no selfBuff); enable wEngine:zzz_wiki_217.team
// so Nicole's own damage reflects its "all units DMG +15%..24%" passive when selected.
const defaultActiveBuffIds = [
    "agent:nicole.corePassive",
    "agent:nicole.additionalAbility",
    "wEngine:zzz_wiki_217.team",
]

function buildInput(overrides = {}) {
    const base = {
        agentId: "nicole",
        coreSkillLevel: "F",
        cinemaLevel: 0,
        potentialLevel: 0,
        wEngineId: "zzz_wiki_217",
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
        skillRef: { agentSkillId: "nicole", categoryId, moveId, rowId },
        ...extra,
    }
}

// 1. Catalog presence, visibility, recommendations, signature link, preserved teammate IDs & maintenance validation roundtrip
assert.ok(agent, "nicole must exist in agents catalog")
assert.ok(skills, "nicole must exist in agent skills catalog")
assert.ok(signature, "Treasure Box (zzz_wiki_217) must exist in w-engines catalog")
assert.ok(agent.hidden !== true, "nicole must be visible in workbench and optimizer")
assert.deepEqual(agent.attackTypes, ["strike"], "nicole attackTypes must use canonical strike value")
assert.equal(agent.images.portrait, "/assets/agents/nicole-3c6e547b.webp", "nicole portrait path must match generated webp asset")
assert.equal(agent.defaultTeammates, undefined, "nicole must not preset default teammates")
assert.equal(agent.skillGroups, undefined, "nicole default EX-tap objective omits skillGroups")
assert.equal(agent.preferredDriveDiscs.defaultTwoPieceSetIds, undefined, "nicole should not preset extra 2pc drive disc restrictions")
assert.deepEqual(
    agent.preferredDriveDiscs.defaultSetIds,
    ["moonlight_lullaby"],
    "nicole recommended 4pc sets follow support毕业 priority",
)
assert.equal(signature.relatedAgentId, "nicole", "Treasure Box (zzz_wiki_217) must link relatedAgentId to nicole")
assert.equal(signature.effect.selfBuff ?? null, null, "Treasure Box currently models DMG bonus solely under teamBuff")
assert.deepEqual(
    signature.effect.teamBuff.effects.map(e => e.id),
    ["effect_wiki_217_target_dmg"],
    "Treasure Box teamBuff must retain stable effect ID",
)
const nicoleTeammateGroup = catalog.teammateCombatBuffGroups.find(group => group.id === "nicole")
assert.deepEqual(
    nicoleTeammateGroup?.buffs.map(buff => buff.id),
    ["nicole.core_def_reduction", "nicole.additional_ether_damage", "nicole.cinema_6.energy_field_crit_rate"],
    "Existing Nicole teammate buff IDs must remain intact",
)
assert.equal(nicoleTeammateGroup.images.icon, agent.images.portrait, "Nicole teammate icon must reuse the agent portrait")
for (const buff of nicoleTeammateGroup.buffs) {
    for (const effect of buff.effects) {
        assert.deepEqual(effect.requirement?.excludedAgentIds, ["nicole"], `${buff.id}/${effect.id} must exclude nicole as main agent`)
    }
}

for (const [kind, item] of [["agents", agent], ["agentSkills", skills], ["w-engines", signature]]) {
    assert.deepEqual(validateMaintenanceItem(kind, item, catalog), { ok: true, errors: [] }, `${kind} validation`)
    const cleaned = cleanMaintenanceItem(kind, structuredClone(item), catalog)
    assert.deepEqual(validateMaintenanceItem(kind, cleaned, catalog), { ok: true, errors: [] }, `${kind} cleaned validation`)
}

// 1b. New default axis: 0影点按强化E（炮击1＋能量场1，不含蓄力，非失衡），根方案沿用至 0–6 影；维护清洗回读不丢字段
{
    const expectedEvents = [
        { id: "nicole_ex_tap_blast", rowId: "blast" },
        { id: "nicole_ex_tap_energy_field", rowId: "energy_field" },
    ]
    for (let cinema = 0; cinema <= 6; cinema++) {
        const resolved = resolveDefaultCalculationConfig(agent.defaultCalculationConfig, cinema)
        assert.equal(resolved.mode, "custom", `C${cinema} default mode must be custom`)
        assert.equal(resolved.name.zhCN, "0影点按夹心糖衣炮弹", `C${cinema} default name`)
        assert.equal(resolved.selectedEventId, "nicole_ex_tap_blast", `C${cinema} selectedEventId`)
        assert.ok(resolved.events.some(ev => ev.id === resolved.selectedEventId), `C${cinema} selectedEventId must reference an existing event`)
        assert.equal(resolved.events.length, 2, `C${cinema} default must have only blast + energy_field (no charge)`)
        resolved.events.forEach((ev, idx) => {
            assert.equal(ev.id, expectedEvents[idx].id)
            assert.equal(ev.kind, "direct")
            assert.equal(ev.count, 1)
            assert.equal(ev.stunned, false)
            assert.equal(ev.critMode, "expected")
            assert.deepEqual(ev.skillRef, {
                agentSkillId: "nicole",
                categoryId: "special",
                moveId: "ex_special_stuffed_sugarcoated_bullet",
                rowId: expectedEvents[idx].rowId,
            })
        })
    }
    const cleanedAgent = cleanMaintenanceItem("agents", structuredClone(agent), catalog)
    assert.deepEqual(cleanedAgent.defaultCalculationConfig, agent.defaultCalculationConfig, "maintenance roundtrip preserves defaultCalculationConfig")
    assert.equal(cleanedAgent.verification.defaultObjective, agent.verification.defaultObjective, "maintenance roundtrip preserves verification.defaultObjective")
    assert.ok(agent.verification.defaultObjective.trim().length > 0)
}

// 2. Verify all 12 moves / 44 rows / 16 levels match pinned source fixture verbatim + 7 calibrated HoYoWiki typos
assert.equal(fixture.corePassiveScaling.length, 7, "fixture corePassiveScaling must cover levels 1..7")
assert.equal(fixture.hoYoWikiKnownTypos.length, 7, "fixture must record all 7 HoYoWiki substantial diffs/typos")
assert.equal(fixture.hoYoWikiDisplayTruncations.length, 183, "fixture must record all 183 HoYoWiki display truncations/roundings")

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
assert.equal(checkedMoves, 12, "Nicole skill catalog must contain 12 moves")
assert.equal(checkedRows, 44, "Nicole skill catalog must contain 44 rows")

const moveRow = (categoryId, moveId, rowId) => skills.categories
    .find(c => c.id === categoryId).moves
    .find(m => m.id === moveId).rows
    .find(r => r.id === rowId)

assert.equal(moveRow("basic", "basic_cunning_hares_strike", "hit_3").values[7], 498.6, "Basic hit_3 L8 uses Nanoka 498.6% over wiki 497.3%")
assert.equal(moveRow("basic", "basic_cunning_hares_strike", "daze_3").values[6], 310.3, "Basic daze_3 L7 uses Nanoka 310.3% over wiki 307.1%")
assert.equal(moveRow("basic", "basic_do_as_i_please", "hit_3").values[7], 742.4, "Enhanced Basic hit_3 L8 uses Nanoka 742.4% over wiki 741.3%")
assert.equal(moveRow("assist", "assist_defensive_hares_strike", "daze_light").values[14], 404.9, "Defensive Assist daze_light L15 uses Nanoka 404.9% over wiki 404.8%")
assert.equal(moveRow("special", "ex_special_stuffed_sugarcoated_bullet", "daze_charge").values[3], 204.4, "EX Special daze_charge L4 uses Nanoka 204.4% over wiki 204.3%")
assert.equal(moveRow("special", "ex_special_stuffed_sugarcoated_bullet", "daze_blast").values[3], 204.4, "EX Special daze_blast L4 uses Nanoka 204.4% over wiki 204.3%")
assert.equal(moveRow("chain", "chain_ether_bomb", "blast").values[10], 401.6, "Chain blast L11 uses Nanoka 401.6% over wiki 401.5%")

// 3. Core skill none..F 7-step scaling (ATK base + DEF reduction)
const coreTarget = { defense: 952.8, levelCoefficient: 794, stunMultiplierPercent: 150 }
const coreExpected = [
    ["none", 574, 0.20],
    ["A", 574, 0.25],
    ["B", 599, 0.30],
    ["C", 599, 0.34],
    ["D", 624, 0.36],
    ["E", 624, 0.38],
    ["F", 649, 0.40],
]
for (const [coreLevel, agentAtkBase, defReduction] of coreExpected) {
    const res = calc({
        coreSkillLevel: coreLevel,
        target: coreTarget,
        combatBuffs: { activeBuffIds: ["agent:nicole.corePassive"] },
        damage: {
            target: coreTarget,
            events: [skillEvent("chain", "ultimate_ether_grenade", "energy_field", { stunned: true })],
        },
    })
    approx(res.outOfCombat.panel.atk, agentAtkBase + 624, `Core ${coreLevel} out-of-combat ATK (+624 Treasure Box)`)
    approx(res.outOfCombat.panel.critRate, 0.05, `Core ${coreLevel} out-of-combat CRIT Rate`)
    approx(res.outOfCombat.panel.critDmg, 0.50, `Core ${coreLevel} out-of-combat CRIT DMG`)
    approx(
        res.damage.events[0].multipliers.defense,
        794 / (794 + 952.8 * (1 - defReduction)),
        `Core ${coreLevel} DEF reduction ${defReduction * 100}%`,
    )
}

// 3b. Energy Regen: Core A/C/E each add +0.12/s to base Energy Regen (Nanoka prop 30501), and every ER%
// source multiplies the whole base: panel ER = (1.2 + 0.12 * n) * (1 + ER%).
// Time Slice (zzz_wiki_216) carries a PEN Ratio advanced stat, so it isolates the core nodes from any ER%.
{
    const erDisc = {
        id: "nicole_er_disc",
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
    const nodesReached = [["none", 0], ["A", 1], ["B", 1], ["C", 2], ["D", 2], ["E", 3], ["F", 3]]
    for (const [coreLevel, nodes] of nodesReached) {
        const res = calc({ coreSkillLevel: coreLevel, wEngineId: "zzz_wiki_216", combatBuffs: { activeBuffIds: [] } })
        approx(res.outOfCombat.panel.energyRegen, 1.2 + 0.12 * nodes, `Core ${coreLevel} ER without ER% sources`)
    }
    assert.equal(signature.level60.advancedStat.stat, "energyRegen", "Treasure Box advanced stat is Energy Regen")
    assert.equal(signature.level60.advancedStat.value, 50, "Treasure Box Lv60 Energy Regen +50%")
    const coreFDisc = calc({ wEngineId: "zzz_wiki_216", driveDiscs: [erDisc], combatBuffs: { activeBuffIds: [] } })
    approx(coreFDisc.outOfCombat.panel.energyRegen, 1.56 * 1.6, "Core F + slot-6 ER 60% disc = 1.56 * 1.6 = 2.496")
    const coreFSignature = calc({ combatBuffs: { activeBuffIds: [] } })
    approx(coreFSignature.outOfCombat.panel.energyRegen, 1.56 * 1.5, "Core F + Treasure Box ER 50% = 1.56 * 1.5 = 2.34")
    const coreFBoth = calc({ driveDiscs: [erDisc], combatBuffs: { activeBuffIds: [] } })
    approx(coreFBoth.outOfCombat.panel.energyRegen, 1.56 * (1 + 0.5 + 0.6), "Core F + Treasure Box 50% + disc 60% = 1.56 * 2.1 = 3.276")
}

// 4. Independent hand-calculated damage oracle, target isolation matrix, coverage scaling, C6 stacks & Treasure Box R5
{
    const target = {
        defense: 952.8,
        levelCoefficient: 794,
        stunMultiplierPercent: 150,
        resistanceByElement: { physical: 20, ether: -20, fire: 0, ice: 0, electric: 0, wind: 0 },
    }
    const atk = 649 + 624 // 1273
    const critMult = 1 + 0.05 * 0.50 // 1.025
    const defMult = 794 / (794 + 952.8 * 0.6)
    const etherResMult = 1.2
    const physResMult = 0.8

    // Default calculation config: 0影点按夹心糖衣炮弹: blast 430.6% + energy_field 774.2% = 1204.8% at Lv12, non-stunned
    const defaultRes = calc({
        target,
        damage: { target },
        includeWhiteBox: true,
    })
    assert.equal(defaultRes.damage.events.length, 2, "default objective must have blast + energy_field events")
    assert.deepEqual(defaultRes.damage.events.map(ev => ev.id), ["nicole_ex_tap_blast", "nicole_ex_tap_energy_field"], "default objective uses tap EX Special blast + energy_field, never Ultimate or charge")
    approx(defaultRes.damage.events[0].multipliers.stun, 1.0, "Default EX blast non-stunned stun multiplier = 1.0")
    approx(defaultRes.damage.events[1].multipliers.stun, 1.0, "Default EX energy_field non-stunned stun multiplier = 1.0")
    approx(defaultRes.damage.events[0].finalDamage, atk * 4.306 * 1.40 * critMult * defMult * etherResMult * 1.0, "Default EX blast L12 non-stunned")
    approx(defaultRes.damage.events[1].finalDamage, atk * 7.742 * 1.40 * critMult * defMult * etherResMult * 1.0, "Default EX energy_field L12 non-stunned")
    approx(defaultRes.damage.totalFinalDamage, atk * 12.048 * 1.40 * critMult * defMult * etherResMult * 1.0, "Default EX combo total L12 non-stunned")

    // C1 +16% exSpecial bonus now applies to default EX events; explicit Ultimate keeps stunned hand-calc coverage
    const defaultC1 = calc({
        cinemaLevel: 1,
        target,
        combatBuffs: { activeBuffIds: [...defaultActiveBuffIds, "agent:nicole.cinema.1"] },
        damage: { target },
    })
    approx(defaultC1.damage.events[0].multipliers.dmg, 1.40 + 0.16, "Default EX blast receives C1 +16% dmgBonus")
    approx(defaultC1.damage.events[1].multipliers.dmg, 1.40 + 0.16, "Default EX energy_field receives C1 +16% dmgBonus")
    const explicitUltBlast = calc({ target, damage: { target, events: [skillEvent("chain", "ultimate_ether_grenade", "blast", { stunned: true })] } })
    approx(explicitUltBlast.damage.events[0].finalDamage, atk * 12.936 * 1.40 * critMult * defMult * etherResMult * 1.5, "Explicit Ultimate blast L12 stunned hand calc")

    // Counterexample matrix with C1 enabled: physical vs ether, exSpecial vs special/chain/ultimate
    const matrixEvents = [
        // 0: Physical Basic hit_3 (L12 609.4%, stunned=false): NO +25% etherDmg, NO C1 +16%, YES +15% Treasure Box dmgBonus
        skillEvent("basic", "basic_cunning_hares_strike", "hit_3", { stunned: false }),
        // 1: Physical Enhanced Basic hit_3 (L12 907.6%, stunned=false): NO +25% etherDmg, NO C1 +16%, YES +15% dmgBonus
        skillEvent("basic", "basic_do_as_i_please", "hit_3", { stunned: false }),
        // 2: Physical Dash forward (L12 318%, stunned=false): NO +25% etherDmg, NO C1 +16%, YES +15% dmgBonus
        skillEvent("dodge", "dodge_surprise_box", "dash_forward", { stunned: false }),
        // 3: Ether Enhanced Dash forward (L12 318%, stunned=false): YES +25% etherDmg, NO C1 +16%, YES +15% dmgBonus => 1.40
        skillEvent("dodge", "dodge_do_as_i_please", "dash_forward", { stunned: false }),
        // 4: Normal Special (L12 105.4%, stunned=true): YES +25% etherDmg, NO C1 +16%, YES +15% dmgBonus => 1.40
        skillEvent("special", "special_sugarcoated_bullet", "damage", { stunned: true }),
        // 5: EX Special blast (L12 430.6%, stunned=true): YES +25% etherDmg + C1 +16% + 15% dmgBonus => 1.56
        skillEvent("special", "ex_special_stuffed_sugarcoated_bullet", "blast", { stunned: true }),
        // 6: EX Special energy_field (L12 774.2%, stunned=true): YES +25% + C1 +16% + 15% => 1.56
        skillEvent("special", "ex_special_stuffed_sugarcoated_bullet", "energy_field", { stunned: true }),
        // 7: Chain Attack blast (L12 420.8%, stunned=true): NO C1 +16% => 1.40
        skillEvent("chain", "chain_ether_bomb", "blast", { stunned: true }),
        // 8: Ultimate energy_field (L12 1746.6%, stunned=true): NO C1 +16% => 1.40
        skillEvent("chain", "ultimate_ether_grenade", "energy_field", { stunned: true }),
    ]
    const matrixRes = calc({
        cinemaLevel: 1,
        target,
        combatBuffs: { activeBuffIds: [...defaultActiveBuffIds, "agent:nicole.cinema.1"] },
        damage: { target, events: matrixEvents },
    })
    approx(matrixRes.damage.events[0].finalDamage, atk * 6.094 * 1.15 * critMult * defMult * physResMult * 1.0, "0: Physical Basic hit_3 excludes +25% etherDmg & C1")
    approx(matrixRes.damage.events[1].finalDamage, atk * 9.076 * 1.15 * critMult * defMult * physResMult * 1.0, "1: Physical Enhanced Basic hit_3 excludes +25% etherDmg & C1")
    approx(matrixRes.damage.events[2].finalDamage, atk * 3.180 * 1.15 * critMult * defMult * physResMult * 1.0, "2: Physical Dash forward excludes +25% etherDmg & C1")
    approx(matrixRes.damage.events[3].finalDamage, atk * 3.180 * 1.40 * critMult * defMult * etherResMult * 1.0, "3: Ether Enhanced Dash forward gets +25% etherDmg, excludes C1")
    approx(matrixRes.damage.events[4].finalDamage, atk * 1.054 * 1.40 * critMult * defMult * etherResMult * 1.5, "4: Normal Special excludes C1 +16%")
    approx(matrixRes.damage.events[5].finalDamage, atk * 4.306 * 1.56 * critMult * defMult * etherResMult * 1.5, "5: EX Special blast gets C1 +16%")
    approx(matrixRes.damage.events[6].finalDamage, atk * 7.742 * 1.56 * critMult * defMult * etherResMult * 1.5, "6: EX Special energy_field gets C1 +16%")
    approx(matrixRes.damage.events[7].finalDamage, atk * 4.208 * 1.40 * critMult * defMult * etherResMult * 1.5, "7: Chain Attack excludes C1 +16%")
    approx(matrixRes.damage.events[8].finalDamage, atk * 17.466 * 1.40 * critMult * defMult * etherResMult * 1.5, "8: Ultimate excludes C1 +16%")

    // Coverage 0.5 halves core DEF shred, additional Ether DMG, and C6 CRIT Rate
    const halfCoverage = calc({
        cinemaLevel: 6,
        target,
        combatBuffs: {
            activeBuffIds: [...defaultActiveBuffIds, "agent:nicole.cinema.6"],
            runtimeInputs: {
                "agent:nicole.corePassive": { effects: { "nicole-core-def-reduction": { coverage: 0.5 } } },
                "agent:nicole.additionalAbility": { effects: { "nicole-additional-ether-dmg": { coverage: 0.5 } } },
                "agent:nicole.cinema.6": { effects: { "nicole-c6-energy-field-crit-rate": { stacks: 10, coverage: 0.5 } } },
            },
        },
        damage: { target, events: [matrixEvents[8]] },
    })
    approx(halfCoverage.damage.events[0].multipliers.defense, 794 / (794 + 952.8 * 0.8), "coverage=0.5 halves core DEF reduction 40% -> 20%")
    approx(halfCoverage.damage.events[0].multipliers.dmg, 1 + 0.125 + 0.15, "coverage=0.5 halves additional etherDmg 25% -> 12.5%")
    approx(halfCoverage.inCombat.panel.critRate, 0.05 + 0.075, "coverage=0.5 halves C6 full-stack critRate 15% -> 7.5%")

    // C6 stack checks: default=10 (+15%), explicit 0 / 5 / 10 stacks
    const c6Default = calc({
        cinemaLevel: 6,
        combatBuffs: { activeBuffIds: [...defaultActiveBuffIds, "agent:nicole.cinema.6"] },
    })
    approx(c6Default.inCombat.panel.critRate, 0.20, "C6 defaults to 10 stacks (+15% CRIT Rate)")
    for (const [stacks, expectedCritRate] of [[0, 0.05], [5, 0.125], [10, 0.20]]) {
        const res = calc({
            cinemaLevel: 6,
            combatBuffs: {
                activeBuffIds: [...defaultActiveBuffIds, "agent:nicole.cinema.6"],
                runtimeInputs: {
                    "agent:nicole.cinema.6": { effects: { "nicole-c6-energy-field-crit-rate": { stacks } } },
                },
            },
        })
        approx(res.inCombat.panel.critRate, expectedCritRate, `C6 ${stacks} stacks CRIT Rate`)
    }

    // Treasure Box R5 gives +24% dmgBonus (wEngineTeamModificationLevels for teamBuff)
    const r5Res = calc({
        wEngineModificationLevel: 5,
        target,
        combatBuffs: {
            activeBuffIds: [...defaultActiveBuffIds],
            wEngineTeamModificationLevels: { "wEngine:zzz_wiki_217.team": 5 },
        },
        damage: { target, events: [matrixEvents[8]] },
    })
    approx(r5Res.damage.events[0].multipliers.dmg, 1 + 0.25 + 0.24, "Treasure Box R5 gives +24% dmgBonus alongside +25% etherDmg")
}

// 5. Coexistence & anti-double-dip with Nicole's existing teammate entry (every effect carries excludedAgentIds: ["nicole"])
{
    const teammateBuffIds = [
        "nicole.core_def_reduction",
        "nicole.additional_ether_damage",
        "nicole.cinema_6.energy_field_crit_rate",
    ]
    const selfBase = calc({
        cinemaLevel: 6,
        combatBuffs: { activeBuffIds: [...defaultActiveBuffIds, "agent:nicole.cinema.6"] },
    })
    const selfWithOwnTeammate = calc({
        cinemaLevel: 6,
        combatBuffs: { activeBuffIds: [...defaultActiveBuffIds, "agent:nicole.cinema.6", ...teammateBuffIds] },
    })
    approx(selfWithOwnTeammate.inCombat.panel.critRate, selfBase.inCombat.panel.critRate, "Nicole must not double-dip own teammate C6 CRIT Rate")
    approx(selfWithOwnTeammate.damage.totalFinalDamage, selfBase.damage.totalFinalDamage, "Nicole must not double-dip own teammate buffs")

    // Another Ether main DPS (Zhu Yuan) still receives all 3 teammate buffs normally
    const zyBase = calculateInCombatPanel(catalog, {
        agentId: "zhu_yuan",
        coreSkillLevel: "F",
        cinemaLevel: 0,
        wEngineId: "zzz_wiki_211",
        combatBuffs: { activeBuffIds: [] },
        damage: {
            agentLevel: 60,
            skillLevelsByCategory: { ...baseSkillLevels },
            events: [{ id: "zy_ult", kind: "direct", count: 1, stunned: true, critMode: "expected", skillRef: { agentSkillId: "zhu_yuan", categoryId: "chain", moveId: "ultimate_eradication_mode_max", rowId: "damage" } }],
        },
    })
    const zyWithNicole = calculateInCombatPanel(catalog, {
        agentId: "zhu_yuan",
        coreSkillLevel: "F",
        cinemaLevel: 0,
        wEngineId: "zzz_wiki_211",
        combatBuffs: { activeBuffIds: teammateBuffIds },
        damage: {
            agentLevel: 60,
            skillLevelsByCategory: { ...baseSkillLevels },
            events: [{ id: "zy_ult", kind: "direct", count: 1, stunned: true, critMode: "expected", skillRef: { agentSkillId: "zhu_yuan", categoryId: "chain", moveId: "ultimate_eradication_mode_max", rowId: "damage" } }],
        },
    })
    approx(zyWithNicole.inCombat.panel.critRate - zyBase.inCombat.panel.critRate, 0.15, "Zhu Yuan receives +15% CRIT Rate from Nicole teammate C6")
    approx(zyWithNicole.damage.events[0].multipliers.dmg - zyBase.damage.events[0].multipliers.dmg, 0.25, "Zhu Yuan receives +25% etherDmg from Nicole teammate additional")
    approx(zyWithNicole.damage.events[0].multipliers.defense, 794 / (794 + 952.8 * 0.6), "Zhu Yuan receives 40% DEF reduction from Nicole teammate core")
}

// 6. All 8 scoring paths parity across recommended support sets (teamBuff) and Dawn Journey (selfBuff)
const statIds = ["atkPct", "atkFlat", "etherDmg", "physicalDmg", "penRatio", "penFlat", "critRate", "critDmg", "energyRegen"]
for (const [label, cinemaLevel, extraBuffs, fourSetId, fourSetSuffix, slot5Stat, penRatioVal, etherDmgVal] of [
    ["Default EX tap C0 Moonlight Lullaby", 0, [], "moonlight_lullaby", "team", "etherDmg", 0, 30],
    ["Default EX tap C1 Astral Voice", 1, ["agent:nicole.cinema.1"], "zzz_wiki_1001", "team", "penRatio", 24, 0],
    ["Default EX tap C6 Swing Jazz", 6, ["agent:nicole.cinema.6"], "swing_jazz", "team", "etherDmg", 0, 30],
    ["Default EX tap C6 Dawn Journey", 6, ["agent:nicole.cinema.6"], "zzz_wiki_2029", "self", "penRatio", 24, 0],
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
    const values = [30, 316, etherDmgVal, 0, penRatioVal, 18, 24, 48, 60]
    const summary = new Map(statIds.map((stat, i) => [stat, values[i]]))
    const twoSetId = "woodpecker_electro"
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
        { partition: 6, setId: twoSetId, mainStat: { stat: "energyRegen", value: 60 } },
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
function makeNicoleInventory({ variants = 2, dualSets = false } = {}) {
    const sets4 = dualSets ? ["moonlight_lullaby", "swing_jazz"] : ["moonlight_lullaby"]
    const set2 = "woodpecker_electro"
    const slotMains = {
        1: ["hpFlat"],
        2: ["atkFlat"],
        3: ["defFlat"],
        4: ["critRate", "critDmg"],
        5: ["etherDmg", "penRatio"],
        6: ["energyRegen", "atkPct"],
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
                    id: `nic_disc_${slot}_${setId}_${v + 1}`,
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
                        { stat: main === "atkPct" ? "anomalyProficiency" : "atkPct", value: main === "atkPct" ? 9 * (v + 1) : 3 * (v + 1) },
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

function makeOptimizerRequest(cinemaLevel = 0, fourPieceSetIds = ["moonlight_lullaby"]) {
    const extraCinemaBuffs = cinemaLevel >= 6 ? ["agent:nicole.cinema.6"] : []
    return {
        ...buildInput({
            cinemaLevel,
            combatBuffs: {
                activeBuffIds: [
                    ...defaultActiveBuffIds,
                    ...extraCinemaBuffs,
                    ...fourPieceSetIds.map(id => `driveDisc4pc:${id}.team`),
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

const smallStore = makeNicoleInventory({ variants: 2, dualSets: false })
const smallReq = makeOptimizerRequest(0, ["moonlight_lullaby"])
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

// 1458 dual-set strict pruning vs exact-legacy at Cinema 6
const dualStore = makeNicoleInventory({ variants: 3, dualSets: true })
const dualReq = makeOptimizerRequest(6, ["moonlight_lullaby", "swing_jazz"])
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

// 8. Out-of-combat ATK rounding + Dawn Journey 4pc in-combat +10% atkPct + crit/expected displayDamage contract
{
    const sampleDiscs = [
        { setId: "zzz_wiki_2029", partition: 1, mainStat: { stat: "hpFlat", value: 2200 }, subStats: [{ stat: "atkPct", value: 9 }, { stat: "critRate", value: 7.2 }] },
        { setId: "zzz_wiki_2029", partition: 2, mainStat: { stat: "atkFlat", value: 316 }, subStats: [{ stat: "critDmg", value: 14.4 }, { stat: "atkPct", value: 6 }] },
        { setId: "zzz_wiki_2029", partition: 3, mainStat: { stat: "defFlat", value: 184 }, subStats: [{ stat: "critRate", value: 4.8 }, { stat: "critDmg", value: 9.6 }] },
        { setId: "zzz_wiki_2029", partition: 4, mainStat: { stat: "critDmg", value: 48 }, subStats: [{ stat: "atkPct", value: 9 }, { stat: "critRate", value: 4.8 }] },
        { setId: "woodpecker_electro", partition: 5, mainStat: { stat: "etherDmg", value: 30 }, subStats: [{ stat: "atkFlat", value: 38 }, { stat: "critDmg", value: 9.6 }] },
        { setId: "woodpecker_electro", partition: 6, mainStat: { stat: "energyRegen", value: 60 }, subStats: [{ stat: "critRate", value: 7.2 }, { stat: "critDmg", value: 9.6 }] },
    ]
    const makeSingleUltimate = critMode => calculateInCombatPanel(catalog, buildInput({
        cinemaLevel: 0,
        driveDiscs: sampleDiscs,
        combatBuffs: {
            activeBuffIds: [...defaultActiveBuffIds, "driveDisc4pc:zzz_wiki_2029.self"],
        },
        damage: {
            events: [skillEvent("chain", "ultimate_ether_grenade", "energy_field", { critMode, stunned: true })],
        },
    }))
    const critRes = makeSingleUltimate("crit")
    const expectedRes = makeSingleUltimate("expected")
    assert.ok(Number.isInteger(critRes.outOfCombat.panel.atk), "Out-of-combat ATK must be integer-rounded")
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

console.log("Nicole: 12 moves/44 rows source check, teammate icon & exclusions, Core A-F ATK/DEF reduction, Energy Regen flat base x ER%, target isolation & coverage, C1/C6 & Treasure Box R5, anti-double-dip, all 8 scoring paths, rounding contract, and exhaustive/Node Worker Top 10 passed")


// 8. 4D Nicole: 3 shared mechanisms linked with exact IDs and scaling/core-level projection, independent C1 inline, row-level domains & Top 10.
{
    const { sharedMechanismCatalogReferenceIssues, usesSharedMechanism } = await import("../core/sharedMechanism.js")

    const rawAgentsDoc = JSON.parse(readFileSync(new URL("../data/agents.json", import.meta.url), "utf8"))
    const rawBuffsDoc = JSON.parse(readFileSync(new URL("../data/combat_buffs.json", import.meta.url), "utf8"))
    const rawNicole = rawAgentsDoc.agents.find(item => item.id === "nicole")
    const rawGroup = rawBuffsDoc.teammates.find(item => item.id === "nicole")

    assert.deepEqual(rawNicole.combatBuffs.sharedMechanisms.map(m => m.id), ["def_reduction_core", "ether_dmg_additional", "cinema_6_energy_crit"])
    assert.equal(rawNicole.combatBuffs.corePassive.mechanismRef.mechanismId, "def_reduction_core")
    assert.equal(rawNicole.combatBuffs.additionalAbility.mechanismRef.mechanismId, "ether_dmg_additional")
    assert.equal(rawNicole.combatBuffs.cinemaBuffs.find(b => b.cinemaLevel === 6).mechanismRef.mechanismId, "cinema_6_energy_crit")
    assert.equal(rawNicole.combatBuffs.cinemaBuffs.find(b => b.cinemaLevel === 1).mechanismRef, undefined, "Nicole C1 stays inline (self-only targeted exSpecial)")
    assert.deepEqual(rawNicole.combatBuffs.cinemaBuffs.find(b => b.cinemaLevel === 1).effects[0].target, {
        kind: "skill", skillTargets: [{ kind: "skillTag", skillTag: "exSpecial" }],
    })

    const expectedLinks = {
        "nicole.core_def_reduction": { mechanismId: "def_reduction_core", effectIds: { core_def_reduction: "nicole_core_def_reduction" } },
        "nicole.additional_ether_damage": { mechanismId: "ether_dmg_additional", effectIds: { ether_dmg_bonus: "nicole_additional_ether_damage" } },
        "nicole.cinema_6.energy_field_crit_rate": { mechanismId: "cinema_6_energy_crit", effectIds: { energy_field_crit_rate: "nicole_cinema_6_crit_rate" } },
    }
    for (const [buffId, exp] of Object.entries(expectedLinks)) {
        const rawB = rawGroup.buffs.find(b => b.id === buffId)
        assert.deepEqual(rawB.mechanismRef, { agentId: "nicole", mechanismId: exp.mechanismId })
        assert.deepEqual(rawB.effectIds, exp.effectIds)
        assert.deepEqual(rawB.effects, [])
        assert.deepEqual(rawB.buffModifiers, [])
        const projB = nicoleTeammateGroup.buffs.find(b => b.id === buffId)
        for (const r of projB.effects) assert.deepEqual(r.requirement.excludedAgentIds, ["nicole"])
    }
    assert.deepEqual(sharedMechanismCatalogReferenceIssues(rawAgentsDoc.agents, rawBuffsDoc.teammates), [])

    // Projected self rule keeps valueSource corePassiveScaling; projected team rule fixed F value 40 with no valueSource.
    assert.deepEqual(agent.combatBuffs.corePassive.effects[0].valueSource, { kind: "corePassiveScaling", field: "defReductionPct" })
    const projTeamCore = nicoleTeammateGroup.buffs.find(b => b.id === "nicole.core_def_reduction").effects[0]
    assert.equal(projTeamCore.value, 40)
    assert.equal(projTeamCore.valueSource, undefined, "team projected core rule strips valueSource and fixes F cap value")
    assert.equal(projTeamCore.id, "nicole_core_def_reduction")

    // Core level scaling on self vs fixed 40 on team (team stays 40 even if beneficiary config core differs and stacks/coverage inputs vary).
    const defMultAt = (coreLevel, discs = []) => {
        const ev = skillEvent("chain", "ultimate_ether_grenade", "blast")
        const r = calc({ coreSkillLevel: coreLevel, driveDiscs: discs, combatBuffs: { activeBuffIds: ["agent:nicole.corePassive"], runtimeInputs: {} }, damage: { events: [ev] } })
        return r.damage.events[0].multipliers.defense
    }
    const baseDef = defMultAt("F") // with default 40%? calc overrides activeBuffIds so only core on:
    for (const [level, pct] of [["none", 20], ["A", 25], ["B", 30], ["C", 34], ["D", 36], ["E", 38], ["F", 40]]) {
        const m = defMultAt(level)
        approx(m, 794 / (794 + 952.8 * (1 - pct / 100)), `linked self core defReduction at ${level} = ${pct}%`)
    }
    void baseDef
    {
        const ev = skillEvent("chain", "ultimate_ether_grenade", "blast")
        const teamAtNoneCore = calculateInCombatPanel(catalog, {
            agentId: "zhu_yuan", coreSkillLevel: "none", wEngineId: "zzz_wiki_211", driveDiscs: [],
            combatBuffs: { activeBuffIds: ["nicole.core_def_reduction"], runtimeInputs: {} },
            damage: { target: { defense: 952.8, levelCoefficient: 794, stunMultiplierPercent: 150, resistanceByElement: { physical: 20 } }, events: [{ id: "zy_nicole_core", kind: "direct", count: 1, stunned: true, critMode: "expected", skillRef: { agentSkillId: "zhu_yuan", categoryId: "chain", moveId: "ultimate_eradication_mode_max", rowId: "damage" } }] },
        })
        approx(teamAtNoneCore.damage.events[0].multipliers.defense, 794 / (794 + 952.8 * 0.6), "team core rule fixed 40% on beneficiary (excluded on Nicole self)")
        const nicoleSelfTeamOnly = calc({ coreSkillLevel: "none", combatBuffs: { activeBuffIds: ["nicole.core_def_reduction"], runtimeInputs: {} }, damage: { events: [ev] } })
        approx(nicoleSelfTeamOnly.damage.events[0].multipliers.defense, 794 / (794 + 952.8), "team core rule excluded on Nicole main gives 0 def reduction")

        // Team C6 stack & coverage inputs preserved on projected rule IDs.
        const c6Id = "nicole.cinema_6.energy_field_crit_rate"
        for (const [stacks, cov] of [[0, 1], [5, 1], [10, 1], [10, 0.5], [3, 0]]) {
            const r = calculateInCombatPanel(catalog, {
                agentId: "zhu_yuan", coreSkillLevel: "F", wEngineId: "zzz_wiki_211", driveDiscs: [],
                combatBuffs: { activeBuffIds: [c6Id], runtimeInputs: { [c6Id]: { effects: { nicole_cinema_6_crit_rate: { stacks, coverage: cov } } } } },
                damage: { agentLevel: 60, skillLevelsByCategory: { ...baseSkillLevels }, events: [] },
            })
            approx(r.inCombat.panel.critRate - r.outOfCombat.panel.critRate, 0.015 * stacks * cov, `team linked C6 on Zhu Yuan stacks=${stacks} cov=${cov}`)
            const onNicole = calculateInCombatPanel(catalog, {
                ...buildInput({ combatBuffs: { activeBuffIds: [c6Id], runtimeInputs: { [c6Id]: { effects: { nicole_cinema_6_crit_rate: { stacks, coverage: cov } } } } } }),
            })
            approx(onNicole.inCombat.panel.critRate - onNicole.outOfCombat.panel.critRate, 0, `team linked C6 excluded on Nicole herself at stacks=${stacks}`)
        }
    }

    // Row-level domains: 炮击 (blast) & 能量场 (energy_field) of exSpecial get core DEF reduction, additional etherDmg and C1 +16%; chain blast/energy_field excludes C1; physical excludes etherDmg.
    {
        const domainTarget = { defense: 952.8, levelCoefficient: 794, stunMultiplierPercent: 150, resistanceByElement: { ether: 20, physical: 20 } }
        const events = [
            skillEvent("special", "ex_special_stuffed_sugarcoated_bullet", "blast"),
            skillEvent("special", "ex_special_stuffed_sugarcoated_bullet", "energy_field"),
            skillEvent("chain", "chain_ether_bomb", "blast"),
            skillEvent("chain", "chain_ether_bomb", "energy_field"),
            skillEvent("basic", "basic_cunning_hares_strike", "hit_1"),
        ]
        const runWith = (ids, rt = {}) => calc({ cinemaLevel: 1, combatBuffs: { activeBuffIds: ids, runtimeInputs: rt }, damage: { target: domainTarget, events } }).damage.events
        const base = runWith([])
        const full = runWith(["agent:nicole.corePassive", "agent:nicole.additionalAbility", "agent:nicole.cinema.1"])
        const expectedDefMult = 794 / (794 + 952.8 * (1 - 0.40))
        approx(base[0].multipliers.defense, 794 / (794 + 952.8), "base defense multiplier with 0 def reduction")
        const expectedDmgDeltas = [0.41, 0.41, 0.25, 0.25, 0]
        for (let i = 0; i < events.length; i++) {
            approx(full[i].multipliers.dmg - base[i].multipliers.dmg, expectedDmgDeltas[i], `dmg bonus delta on row ${i}`)
            approx(full[i].multipliers.defense, expectedDefMult, `core def reduction on row ${i} (applies to physical too)`)
        }
        // Coverage 0 and 0.5 on linked self additionalAbility and corePassive scale their own rules without touching inline C1.
        for (const cov of [0, 0.5]) {
            const rt = {
                "agent:nicole.corePassive": { effects: { "nicole-core-def-reduction": { coverage: cov } } },
                "agent:nicole.additionalAbility": { effects: { "nicole-additional-ether-dmg": { coverage: cov } } },
            }
            const partial = runWith(["agent:nicole.corePassive", "agent:nicole.additionalAbility", "agent:nicole.cinema.1"], rt)
            approx(partial[0].multipliers.dmg - base[0].multipliers.dmg, 0.25 * cov + 0.16, `partial additional cov=${cov} leaves C1 intact`)
            const expectedDef = 794 / (794 + 952.8 * (1 - 0.4 * cov))
            approx(partial[0].multipliers.defense, expectedDef, `partial core def reduction cov=${cov}`)
            approx(partial[4].multipliers.dmg - base[4].multipliers.dmg, 0, "physical still excludes etherDmg at partial coverage")
        }

        // Beneficiary (Zhu Yuan) gets linked core def reduction 40%, linked etherDmg +25% and linked C6 crit rate without Nicole self buffs.
        const zyEv = { id: "zy_blast", kind: "direct", count: 1, stunned: true, critMode: "expected", skillRef: { agentSkillId: "zhu_yuan", categoryId: "chain", moveId: "ultimate_eradication_mode_max", rowId: "damage" } }
        const zyBase = calculateInCombatPanel(catalog, { agentId: "zhu_yuan", coreSkillLevel: "F", wEngineId: "zzz_wiki_211", driveDiscs: [], combatBuffs: { activeBuffIds: [], runtimeInputs: {} }, damage: { target: domainTarget, events: [zyEv] } })
        const zyNicole = calculateInCombatPanel(catalog, { agentId: "zhu_yuan", coreSkillLevel: "F", wEngineId: "zzz_wiki_211", driveDiscs: [], combatBuffs: { activeBuffIds: ["nicole.core_def_reduction", "nicole.additional_ether_damage", "nicole.cinema_6.energy_field_crit_rate"], runtimeInputs: {} }, damage: { target: { ...domainTarget, resistanceByElement: { ...domainTarget.resistanceByElement, physical: 20 } }, events: [{ ...zyEv, skillRef: { ...zyEv.skillRef } }] } })
        void zyNicole
        const zyEthEvent = { ...zyEv, id: "zy_eth" }
        void zyEthEvent
        const ethBase = calculateInCombatPanel(catalog, { agentId: "zhu_yuan", coreSkillLevel: "F", wEngineId: "zzz_wiki_211", driveDiscs: [], combatBuffs: { activeBuffIds: [], runtimeInputs: {} }, damage: { target: { ...domainTarget, resistanceByElement: { physical: 20, ether: 20 } }, events: [{ id: "e0", kind: "anomaly", settlementType: "attribute", anomalyEffect: "corruption", damageElement: "ether", count: 1 }] } })
        const ethBuffed = calculateInCombatPanel(catalog, { agentId: "zhu_yuan", coreSkillLevel: "F", wEngineId: "zzz_wiki_211", driveDiscs: [], combatBuffs: { activeBuffIds: ["nicole.core_def_reduction", "nicole.additional_ether_damage", "nicole.cinema_6.energy_field_crit_rate"], runtimeInputs: {} }, damage: { target: { ...domainTarget, resistanceByElement: { physical: 20, ether: 20 } }, events: [{ id: "e1", kind: "anomaly", settlementType: "attribute", anomalyEffect: "corruption", damageElement: "ether", count: 1 }] } })
        approx(ethBuffed.damage.events[0].multipliers.disorderDamage, ethBase.damage.events[0].multipliers.disorderDamage, "attribute corruption ignores disorderDamageBonus")
        // Simpler direct beneficiary checks on Zhu Yuan critRate & physical event def:
        const zyDirectBase = calculateInCombatPanel(catalog, { agentId: "zhu_yuan", coreSkillLevel: "F", wEngineId: "zzz_wiki_211", driveDiscs: [], combatBuffs: { activeBuffIds: [], runtimeInputs: {} }, damage: { target: domainTarget, events: [zyEv] } })
        const zyDirectBuffed = calculateInCombatPanel(catalog, { agentId: "zhu_yuan", coreSkillLevel: "F", wEngineId: "zzz_wiki_211", driveDiscs: [], combatBuffs: { activeBuffIds: ["nicole.core_def_reduction", "nicole.cinema_6.energy_field_crit_rate"], runtimeInputs: {} }, damage: { target: domainTarget, events: [zyEv] } })
        approx(zyDirectBuffed.inCombat.panel.critRate - zyDirectBase.inCombat.panel.critRate, 0.15, "beneficiary gets linked Nicole C6 default 10 stacks +15% critRate")
        approx(zyDirectBuffed.damage.events[0].multipliers.defense, expectedDefMult, "beneficiary gets linked Nicole core 40% def reduction")
        void zyBase
    }

    // Top 10 exhaustive oracle with linked Nicole C6 partial stacks and coverage 0.5 on Nicole self.
    {
        const topStore = makeNicoleInventory({ variants: 2, dualSets: false })
        const topReq = {
            ...makeOptimizerRequest(6, ["moonlight_lullaby"]),
            cinemaLevel: 6,
            combatBuffs: {
                activeBuffIds: [...defaultActiveBuffIds, "agent:nicole.cinema.6", "driveDisc4pc:moonlight_lullaby.team"],
                runtimeInputs: { "agent:nicole.cinema.6": { effects: { "nicole-c6-energy-field-crit-rate": { stacks: 4, coverage: 0.5 } } } },
            },
        }
        const slotBuckets = Array.from({ length: 6 }, (_, i) => topStore.driveDiscs.filter(d => d.partition === i + 1))
        const all = []
        const walk = (chosen, depth) => {
            if (depth === 6) {
                all.push({ ids: chosen.map(d => d.id), score: calculateInCombatPanel(catalog, { ...topReq, driveDiscs: chosen }).damage.totalFinalDamage })
                return
            }
            for (const item of slotBuckets[depth]) walk([...chosen, item], depth + 1)
        }
        walk([], 0)
        all.sort((a, b) => b.score - a.score || a.ids.join("|").localeCompare(b.ids.join("|")))
        const check = (res, tag) => {
            assert.equal(res.results.length, 10, `Nicole 4D Top10 ${tag} len`)
            res.results.forEach((entry, i) => {
                assert.deepEqual(Object.values(entry.driveDiscIdsBySlot), all[i].ids, `Nicole 4D Top10 ${tag} rank ${i + 1} ids`)
                approx(entry.score, all[i].score, `Nicole 4D Top10 ${tag} rank ${i + 1} score`)
            })
        }
        check(optimizeDriveDiscs(catalog, topStore, topReq), "sync")
        check(await createDriveDiscOptimizerRuntime().optimizeDriveDiscsAsync(catalog, topStore, topReq), "browser-runtime")
        check(await optimizeDriveDiscsAsync(catalog, topStore, { ...topReq, settings: { ...topReq.settings, algorithm: "exact-super-bound-parallel", workerCount: 2 } }), "node-worker")
    }

    // Reverse-reference checks for linked mechanisms and validation negatives.
    {
        assert.equal(usesSharedMechanism(rawGroup.buffs.find(b => b.id === "nicole.core_def_reduction")), true)
        const brokenAgent = structuredClone(rawNicole)
        brokenAgent.combatBuffs.sharedMechanisms = brokenAgent.combatBuffs.sharedMechanisms.filter(m => m.id !== "ether_dmg_additional")
        assert.ok(sharedMechanismCatalogReferenceIssues(rawAgentsDoc.agents.map(a => a.id === "nicole" ? brokenAgent : a), rawBuffsDoc.teammates).length > 0, "deleting linked Nicole ether mechanism rejected")

        const badRawAgent = structuredClone(rawNicole)
        badRawAgent.combatBuffs.corePassive.effectIds.extra_key = "x"
        assert.equal(validateMaintenanceItem("agents", badRawAgent, { combatBuffs: rawBuffsDoc, agentSkills: skills }).ok, false, "unknown effectIds template key rejected")
    }
}
