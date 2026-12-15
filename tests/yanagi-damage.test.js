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
import {
    disorderMultiplierScale,
    resolveDamageEventMultiplier,
    resolvePolarizedDisorderSkillRef,
} from "../core/damageEventMultipliers.js"
import { createDriveDiscOptimizerRuntime } from "../core/driveDiscOptimizer-core.js"
import { validateMaintenanceItem } from "../core/maintenanceValidation.js"
import { yanagiOptimizerInput, yanagiOptimizerStore } from "./fixtures/yanagi-optimizer.js"

const root = fileURLToPath(new URL("../", import.meta.url))
const catalog = await loadCalculatorContext(root)
const agent = catalog.agentsMap.get("tsukishiro_yanagi")
const skills = catalog.agentSkillsMap.get("tsukishiro_yanagi")
const signature = catalog.wEnginesMap.get("zzz_wiki_915")
const fixture = JSON.parse(readFileSync(new URL("./fixtures/yanagi-source-values.json", import.meta.url), "utf8"))

const approx = (actual, expected, label = "value") => {
    assert.ok(
        Number.isFinite(actual) && Math.abs(actual - expected) <= 1e-8 * Math.max(1, Math.abs(expected)),
        `${label}: ${actual} != ${expected}`,
    )
}

const base = yanagiOptimizerInput()
function buildInput(overrides = {}) {
    return {
        ...structuredClone(base),
        ...overrides,
        damage: { ...structuredClone(base.damage), ...(overrides.damage ?? {}) },
        combatBuffs: { ...structuredClone(base.combatBuffs), ...(overrides.combatBuffs ?? {}) },
    }
}
function calc(overrides = {}) {
    return calculateInCombatPanel(catalog, buildInput(overrides))
}

// 1. Catalog presence, maintenance validation & sanitizer roundtrip, signature link & teammate preservation
assert.ok(agent, "tsukishiro_yanagi must exist in agents catalog")
assert.ok(skills, "tsukishiro_yanagi must exist in agent skills catalog")
assert.equal(agent.hidden, undefined, "tsukishiro_yanagi should be visible")
assert.equal(signature.relatedAgentId, "tsukishiro_yanagi", "Timeweaver should link relatedAgentId to tsukishiro_yanagi")
assert.deepEqual(
    catalog.teammateCombatBuffGroups.find(group => group.id === "tsukishiro_yanagi")?.buffs.map(buff => buff.id),
    ["yanagi.core_disorder_multiplier_bonus", "yanagi.cinema_4.insight_pen_ratio"],
    "Existing teammate buff IDs must stay intact",
)

for (const [kind, item] of [["agents", agent], ["agentSkills", skills]]) {
    assert.deepEqual(validateMaintenanceItem(kind, item, catalog), { ok: true, errors: [] }, `${kind} validation`)
    const cleaned = cleanMaintenanceItem(kind, structuredClone(item), catalog)
    assert.deepEqual(validateMaintenanceItem(kind, cleaned, catalog), { ok: true, errors: [] }, `${kind} cleaned validation`)
}
const cleanedAgent = cleanMaintenanceItem("agents", structuredClone(agent), catalog)
assert.deepEqual(
    cleanedAgent.defaultCalculationConfig,
    agent.defaultCalculationConfig,
    "Maintenance sanitizer must preserve Polarized Disorder custom ratio, skillRef, and cinema variants",
)

// Validation must reject Polarized Disorder extras on normal disorder events and bad row kinds
const badNormalRatio = structuredClone(agent)
badNormalRatio.defaultCalculationConfig.events.find(e => e.id === "yanagi_ex_polarized_disorder").disorderType = "normal"
const badNormalValidation = validateMaintenanceItem("agents", badNormalRatio, catalog)
assert.equal(badNormalValidation.ok, false, "Normal disorder must reject polarizedRatioPct / additionalProficiencySkillRef")

const badSkillRef = structuredClone(agent)
badSkillRef.defaultCalculationConfig.events.find(e => e.id === "yanagi_ex_polarized_disorder").additionalProficiencySkillRef.rowId = "thrust_damage"
const badSkillRefValidation = validateMaintenanceItem("agents", badSkillRef, catalog)
assert.equal(badSkillRefValidation.ok, false, "additionalProficiencySkillRef must require polarizedDisorderMultiplier row kind")

// 2. Verify all 11 moves / 44 rows / 16 levels match pinned source fixture verbatim
let checkedMoves = 0
let checkedRows = 0
for (const [catId, movesMap] of Object.entries(fixture.skills)) {
    const category = skills.categories.find(item => item.id === catId)
    assert.ok(category, `missing category ${catId}`)
    for (const [moveId, rowsMap] of Object.entries(movesMap)) {
        const move = category.moves.find(item => item.id === moveId)
        assert.ok(move, `missing move ${catId}.${moveId}`)
        checkedMoves += 1
        for (const [rowId, expectedValues] of Object.entries(rowsMap)) {
            const row = move.rows.find(item => item.id === rowId)
            assert.ok(row, `missing row ${catId}.${moveId}.${rowId}`)
            assert.deepEqual(row.values, expectedValues, `${catId}.${moveId}.${rowId} 16-level values`)
            checkedRows += 1
        }
    }
}
assert.equal(checkedMoves, 11)
assert.equal(checkedRows, 44)

// Verify Basic Attack is split into Jougen & Kagen moves (both electric) and polarized_ap_bonus rows use polarizedDisorderMultiplier
assert.deepEqual(
    skills.categories.find(c => c.id === "basic").moves.map(m => [m.id, m.skillType, m.damageElement]),
    [
        ["basic_stance_jougen", "basic", "electric"],
        ["basic_stance_kagen", "basic", "electric"],
    ],
)
assert.equal(
    skills.categories.find(c => c.id === "special").moves.find(m => m.id === "special_lunar_eclipse")
        .rows.find(r => r.id === "polarized_ap_bonus").kind,
    "polarizedDisorderMultiplier",
)
assert.equal(
    skills.categories.find(c => c.id === "chain").moves.find(m => m.id === "ultimate_raiei_tenge")
        .rows.find(r => r.id === "polarized_ap_bonus").kind,
    "polarizedDisorderMultiplier",
)

// 3. Core Skill A-F nodes and 7-level Core Passive scaling (Lunar Eclipse)
const expectedDisorderBonus = [125, 145, 166, 188, 208, 230, 250]
const expectedElectricDmg = [10, 11.6, 13.3, 15, 16.6, 18.3, 20]
for (const [idx, coreLevel] of ["none", "A", "B", "C", "D", "E", "F"].entries()) {
    const r = calc({
        coreSkillLevel: coreLevel,
        combatBuffs: { activeBuffIds: ["agent:tsukishiro_yanagi.corePassive"] },
    })
    approx(r.outOfCombat.baseBreakdown.agent.atk + r.outOfCombat.baseBreakdown.coreSkill.atk, 797 + 25 * Math.floor(idx / 2), `Core ${coreLevel} ATK`)
    approx(r.outOfCombat.panel.anomalyMastery, 112 + 12 * Math.ceil(idx / 2), `Core ${coreLevel} AM`)
    approx(r.inCombat.panel.electricDmg, expectedElectricDmg[idx] / 100, `Core ${coreLevel} Electric DMG`)
    const polarizedHit = r.damage.events.find(e => e.id === "yanagi_ex_polarized_disorder")
    approx(polarizedHit.multipliers.disorderBaseMultiplierBonus, expectedDisorderBonus[idx] / 100, `Core ${coreLevel} disorder base bonus`)
}

// 4. Stance skillBuffs independent toggling (Jougen +10% electricDmg, Kagen +10% penRatio)
const stanceNone = calc({ combatBuffs: { activeBuffIds: [] } })
const stanceJougen = calc({ combatBuffs: { activeBuffIds: ["agent:tsukishiro_yanagi.skill.stance_jougen"] } })
const stanceKagen = calc({ combatBuffs: { activeBuffIds: ["agent:tsukishiro_yanagi.skill.stance_kagen"] } })
const stanceBoth = calc({
    combatBuffs: { activeBuffIds: ["agent:tsukishiro_yanagi.skill.stance_jougen", "agent:tsukishiro_yanagi.skill.stance_kagen"] },
})
approx(stanceNone.inCombat.panel.electricDmg, 0)
approx(stanceNone.inCombat.panel.penRatio, 0)
approx(stanceJougen.inCombat.panel.electricDmg, 0.1)
approx(stanceJougen.inCombat.panel.penRatio, 0)
approx(stanceKagen.inCombat.panel.electricDmg, 0)
approx(stanceKagen.inCombat.panel.penRatio, 0.1)
approx(stanceBoth.inCombat.panel.electricDmg, 0.1)
approx(stanceBoth.inCombat.panel.penRatio, 0.1)

// 5. Independent mathematical oracle for Polarized Disorder (quadratic AP^2 scaling + skill level tracking + legacy 25% compat)
assert.equal(disorderMultiplierScale("normal"), 1)
assert.equal(disorderMultiplierScale("normal", 15), 1)
assert.equal(disorderMultiplierScale("polarized"), 0.25)
assert.equal(disorderMultiplierScale("polarized", 15), 0.15)
assert.equal(disorderMultiplierScale("polarized", 50), 0.5)
assert.equal(disorderMultiplierScale("polarized", 80), 0.8)

const exSkillRef = {
    agentSkillId: "tsukishiro_yanagi",
    categoryId: "special",
    moveId: "special_lunar_eclipse",
    rowId: "polarized_ap_bonus",
}
const ultSkillRef = {
    agentSkillId: "tsukishiro_yanagi",
    categoryId: "chain",
    moveId: "ultimate_raiei_tenge",
    rowId: "polarized_ap_bonus",
}

// Verify skill-level resolution for EX Special and Ultimate at L1 / L12 / L16
for (const [catId, ref] of [["special", exSkillRef], ["chain", ultSkillRef]]) {
    for (const [level, expectedPct] of [[1, 725], [12, 3200], [16, 4100]]) {
        const resolved = resolvePolarizedDisorderSkillRef(catalog, agent, ref, { skillLevelsByCategory: { [catId]: level } })
        assert.equal(resolved.additionalProficiencyMultiplierPct, expectedPct, `${catId} L${level} additional AP %`)
        approx(resolved.additionalProficiencyMultiplier, expectedPct / 100, `${catId} L${level} additional AP mult`)
    }
}

// Independent formula oracle on a full Polarized Disorder event (with Core F +250% disorder base, +20% electric, Jougen +10% electric, Kagen +10% penRatio, Timeweaver R1 +75 AP +25% disorderDmg, Chaos Jazz +15% electric)
{
    const singlePolarized = calc({
        damage: {
            skillLevelsByCategory: { special: 12, chain: 12 },
            events: [
                {
                    id: "oracle_polarized",
                    kind: "anomaly",
                    settlementType: "disorder",
                    anomalyEffect: "shock",
                    disorderType: "polarized",
                    polarizedRatioPct: 15,
                    additionalProficiencySkillRef: exSkillRef,
                    elapsedSeconds: 0,
                    count: 1,
                    stunned: true,
                },
            ],
        },
        driveDiscs: [
            { setId: "chaos_jazz", mainStat: { stat: "anomalyProficiency", value: 92 }, subStats: [{ stat: "atkPct", value: 18 }] },
            { setId: "chaos_jazz", mainStat: { stat: "electricDmg", value: 30 } },
            { setId: "chaos_jazz", mainStat: { stat: "atkPct", value: 30 } },
            { setId: "chaos_jazz", mainStat: { stat: "atkFlat", value: 316 } },
        ],
    })
    const panel = singlePolarized.inCombat.panel
    const hit = singlePolarized.damage.events[0]
    // Shock disorder at elapsed=0s: fixed 4.5 + 10 * 1.25 = 17.0; Core F adds +2.5 => 19.5; polarized 15% => 2.925
    const expectedEffectiveBaseMult = (4.5 + 10 * 1.25 + 2.5) * 0.15
    const expectedAdditionalBaseDmg = panel.anomalyProficiency * 32
    const expectedBaseDmg = panel.atk * expectedEffectiveBaseMult + expectedAdditionalBaseDmg
    const effectiveDef = 952.8 * (1 - panel.penRatio)
    const defMult = 794 / (794 + effectiveDef)
    const dmgMult = 1 + panel.dmgBonus + panel.electricDmg
    const disorderDmgMult = 1 + 0.25 // Timeweaver R1
    const expectedFinal = expectedBaseDmg * dmgMult * defMult * 1 * 1.5 * (panel.anomalyProficiency / 100) * 2 * disorderDmgMult

    approx(hit.multipliers.anomaly, expectedEffectiveBaseMult, "oracle effectiveBaseMultiplier")
    approx(hit.multipliers.baseMultiplierScale, 0.15, "oracle polarized scale")
    approx(hit.multipliers.additionalProficiencyMultiplier, 32, "oracle additional AP mult")
    approx(hit.multipliers.additionalBaseDamage, expectedAdditionalBaseDmg, "oracle additional base dmg")
    approx(hit.multipliers.baseDamage, expectedBaseDmg, "oracle total base dmg")
    approx(hit.finalDamage, expectedFinal, "independent Polarized Disorder oracle finalDamage")

    // White-box must expose both Polarized Disorder rows and match final damage
    const rowLabels = hit.whiteBoxRows.map(r => r.label)
    assert.ok(rowLabels.includes("极性紊乱附加伤害"), "white-box must include 极性紊乱附加伤害")
    assert.ok(rowLabels.includes("极性紊乱基础伤害"), "white-box must include 极性紊乱基础伤害")
    approx(hit.whiteBoxRows.find(r => r.label === "极性紊乱附加伤害").value, expectedAdditionalBaseDmg, "white-box additional damage")
    approx(hit.whiteBoxRows.find(r => r.label === "极性紊乱基础伤害").value, expectedBaseDmg, "white-box base damage")

    // Verify L16 Special skill scaling jumps additional AP multiplier from 3200% -> 4100%
    const lv16Polarized = calc({
        damage: {
            skillLevelsByCategory: { special: 16, chain: 12 },
            events: [
                {
                    id: "oracle_polarized_l16",
                    kind: "anomaly",
                    settlementType: "disorder",
                    anomalyEffect: "shock",
                    disorderType: "polarized",
                    polarizedRatioPct: 15,
                    additionalProficiencySkillRef: exSkillRef,
                    elapsedSeconds: 0,
                    count: 1,
                    stunned: true,
                },
            ],
        },
        driveDiscs: [
            { setId: "chaos_jazz", mainStat: { stat: "anomalyProficiency", value: 92 }, subStats: [{ stat: "atkPct", value: 18 }] },
            { setId: "chaos_jazz", mainStat: { stat: "electricDmg", value: 30 } },
            { setId: "chaos_jazz", mainStat: { stat: "atkPct", value: 30 } },
            { setId: "chaos_jazz", mainStat: { stat: "atkFlat", value: 316 } },
        ],
    })
    approx(lv16Polarized.damage.events[0].multipliers.additionalProficiencyMultiplier, 41, "L16 additional AP mult")
    assert.ok(lv16Polarized.damage.totalFinalDamage > singlePolarized.damage.totalFinalDamage, "L16 must strictly exceed L12")

    // Verify Ultimate Polarized Disorder tracks chain skill level independently and stays 15%
    const ultPolarized = calc({
        damage: {
            skillLevelsByCategory: { special: 1, chain: 16 },
            events: [
                {
                    id: "ult_polarized",
                    kind: "anomaly",
                    settlementType: "disorder",
                    anomalyEffect: "shock",
                    disorderType: "polarized",
                    polarizedRatioPct: 15,
                    additionalProficiencySkillRef: ultSkillRef,
                    elapsedSeconds: 0,
                    count: 1,
                    stunned: true,
                },
            ],
        },
    })
    approx(ultPolarized.damage.events[0].multipliers.baseMultiplierScale, 0.15, "Ultimate Polarized ratio stays 15%")
    approx(ultPolarized.damage.events[0].multipliers.additionalProficiencyMultiplier, 41, "Ultimate tracks chain level 16")

    // Verify legacy polarized disorder (omitted polarizedRatioPct & no additional AP mult) remains exact 25% & 0 AP bonus
    const legacyPolarized = calc({
        damage: {
            events: [
                {
                    id: "legacy_polarized",
                    kind: "anomaly",
                    settlementType: "disorder",
                    anomalyEffect: "shock",
                    disorderType: "polarized",
                    elapsedSeconds: 0,
                    count: 1,
                    stunned: true,
                },
            ],
        },
    })
    const legacyHit = legacyPolarized.damage.events[0]
    approx(legacyHit.multipliers.baseMultiplierScale, 0.25, "legacy polarized scale defaults to 25%")
    approx(legacyHit.multipliers.additionalProficiencyMultiplier, 0, "legacy polarized AP bonus defaults to 0")
    assert.equal(legacyHit.whiteBoxRows.some(r => r.label === "极性紊乱附加伤害"), false, "legacy polarized omits additional damage row")
    approx(
        resolveDamageEventMultiplier({ kind: "anomaly", settlementType: "disorder", anomalyEffect: "shock", disorderType: "polarized", polarizedRatioPct: 50, elapsedSeconds: 0 }, catalog),
        17 * 0.5,
        "resolveDamageEventMultiplier honors custom polarizedRatioPct",
    )
}

// 6. Cinema variants (0/2/6) in defaultCalculationConfig and Cinema Buff isolation (C1/C4/C6)
for (const [cinema, expectedRatio, expectedThrustCount] of [[0, 15, 2], [1, 15, 2], [2, 50, 6], [5, 50, 6], [6, 80, 10]]) {
    const resolved = resolveDefaultCalculationConfig(agent.defaultCalculationConfig, cinema)
    assert.equal(resolved.events.length, 6, `C${cinema} default config has 6 events`)
    assert.deepEqual(
        resolved.events.map(e => e.id),
        [
            "yanagi_shock_disorder",
            "yanagi_ex_thrust",
            "yanagi_ex_plunge",
            "yanagi_ultimate_direct",
            "yanagi_ex_polarized_disorder",
            "yanagi_ult_polarized_disorder",
        ],
        `C${cinema} event ids`,
    )
    assert.equal(resolved.events[0].disorderType, "normal")
    assert.equal(resolved.events[0].elapsedSeconds, 0)
    assert.equal(resolved.events[1].count, expectedThrustCount, `C${cinema} thrust count`)
    assert.equal(resolved.events[2].count, 2, `C${cinema} plunge count`)
    assert.equal(resolved.events[3].count, 1, `C${cinema} ultimate direct count`)
    assert.equal(resolved.events[4].disorderType, "polarized")
    assert.equal(resolved.events[4].polarizedRatioPct, expectedRatio, `C${cinema} EX polarizedRatioPct`)
    assert.equal(resolved.events[4].elapsedSeconds, 2, `C${cinema} EX polarized elapsedSeconds`)
    assert.equal(resolved.events[4].count, 2)
    assert.equal(resolved.events[5].disorderType, "polarized")
    assert.equal(resolved.events[5].polarizedRatioPct, 15, `C${cinema} Ult polarizedRatioPct stays 15%`)
    assert.equal(resolved.events[5].elapsedSeconds, 2, `C${cinema} Ult polarized elapsedSeconds`)
    assert.equal(resolved.events[5].count, 1)
}

const noCinema = calc({ cinemaLevel: 0, combatBuffs: { activeBuffIds: [] } })
const c1 = calc({ cinemaLevel: 1, combatBuffs: { activeBuffIds: ["agent:tsukishiro_yanagi.cinema.1"] } })
approx(c1.inCombat.panel.anomalyProficiency - noCinema.inCombat.panel.anomalyProficiency, 80, "C1 +80 AP")

const c4 = calc({ cinemaLevel: 4, combatBuffs: { activeBuffIds: ["agent:tsukishiro_yanagi.cinema.4"] } })
approx(c4.inCombat.panel.penRatio - noCinema.inCombat.panel.penRatio, 0.16, "C4 +16% penRatio")

// C6 +20% dmgBonus MUST hit exSpecial (special_lunar_eclipse) and MUST NOT hit normal special_ruten, basic, ultimate, or disorder
const c6Check = (event) => calc({
    cinemaLevel: 6,
    combatBuffs: { activeBuffIds: ["agent:tsukishiro_yanagi.cinema.6"] },
    damage: { events: [event] },
}).damage.events[0].multipliers.dmg
approx(c6Check({ id: "ex", kind: "direct", skillRef: { agentSkillId: "tsukishiro_yanagi", categoryId: "special", moveId: "special_lunar_eclipse", rowId: "plunge_damage" } }), 1.2, "C6 hits EX Special")
approx(c6Check({ id: "sp", kind: "direct", skillRef: { agentSkillId: "tsukishiro_yanagi", categoryId: "special", moveId: "special_ruten", rowId: "damage" } }), 1.0, "C6 excludes normal Special")
approx(c6Check({ id: "ba", kind: "direct", skillRef: { agentSkillId: "tsukishiro_yanagi", categoryId: "basic", moveId: "basic_stance_jougen", rowId: "hit_5" } }), 1.0, "C6 excludes Basic")
approx(c6Check({ id: "ult", kind: "direct", skillRef: { agentSkillId: "tsukishiro_yanagi", categoryId: "chain", moveId: "ultimate_raiei_tenge", rowId: "damage" } }), 1.0, "C6 excludes Ultimate")
approx(c6Check({ id: "dis", kind: "anomaly", settlementType: "disorder", anomalyEffect: "shock", disorderType: "polarized", polarizedRatioPct: 80, additionalProficiencySkillRef: exSkillRef, elapsedSeconds: 0 }), 1.0, "C6 excludes Polarized Disorder")

// Verify C6 +20% exSpecial dmgBonus actually improves the 6-event C6 default rotation via EX thrust & plunge direct hits
const c6DefaultEvents = resolveDefaultCalculationConfig(agent.defaultCalculationConfig, 6).events
const c6DefaultWithoutBuff = calc({
    cinemaLevel: 6,
    combatBuffs: { activeBuffIds: [...base.combatBuffs.activeBuffIds, "agent:tsukishiro_yanagi.cinema.1", "agent:tsukishiro_yanagi.cinema.4"] },
    damage: { events: c6DefaultEvents },
})
const c6DefaultWithBuff = calc({
    cinemaLevel: 6,
    combatBuffs: { activeBuffIds: [...base.combatBuffs.activeBuffIds, "agent:tsukishiro_yanagi.cinema.1", "agent:tsukishiro_yanagi.cinema.4", "agent:tsukishiro_yanagi.cinema.6"] },
    damage: { events: c6DefaultEvents },
})
assert.ok(c6DefaultWithBuff.damage.totalFinalDamage > c6DefaultWithoutBuff.damage.totalFinalDamage, "C6 +20% exSpecial dmgBonus must increase C6 default rotation total damage")

// 7. All 8 scoring paths parity (prepared, legacy, compiled, indexed, dense, fixed, objectiveScalar, combinedScalar)
const statIds = ["atkPct", "atkFlat", "anomalyProficiency", "electricDmg", "penRatio", "penFlat", "critRate", "critDmg"]
const shockEvent = {
    id: "yanagi_shock_standalone",
    kind: "anomaly",
    settlementType: "attribute",
    anomalyEffect: "shock",
    anomalyVariant: "normal",
    procCount: 10,
    count: 1,
    stunned: true,
}
const defaultC0Events = resolveDefaultCalculationConfig(agent.defaultCalculationConfig, 0).events
const defaultC2Events = resolveDefaultCalculationConfig(agent.defaultCalculationConfig, 2).events
const polarizedC0 = defaultC0Events.find(e => e.id === "yanagi_ex_polarized_disorder")
const polarizedC6 = c6DefaultEvents.find(e => e.id === "yanagi_ex_polarized_disorder")

for (const [label, events, cinemaLevel, extraBuffs] of [
    ["shock only", [shockEvent], 0, []],
    ["polarized C0 (15% + 3200% AP)", [polarizedC0], 0, []],
    ["polarized C6 (80% + 3200% AP)", [polarizedC6], 6, ["agent:tsukishiro_yanagi.cinema.1", "agent:tsukishiro_yanagi.cinema.4", "agent:tsukishiro_yanagi.cinema.6"]],
    ["Default 6-event rotation C0", defaultC0Events, 0, []],
    ["Default 6-event rotation C2", defaultC2Events, 2, ["agent:tsukishiro_yanagi.cinema.1"]],
    ["Default 6-event rotation C6", c6DefaultEvents, 6, ["agent:tsukishiro_yanagi.cinema.1", "agent:tsukishiro_yanagi.cinema.4", "agent:tsukishiro_yanagi.cinema.6"]],
]) {
    const payload = buildInput({
        cinemaLevel,
        combatBuffs: { activeBuffIds: [...base.combatBuffs.activeBuffIds, ...extraBuffs] },
        damage: { events },
    })
    const prepared = createInCombatPanelCalculator(catalog, payload)
    const values = [36, 316, 146, 30, 24, 18, 12, 24]
    const summary = new Map(statIds.map((stat, i) => [stat, values[i]]))
    const sets = new Map([["chaos_jazz", 4], ["freedom_blues", 2]])
    const setIds = ["chaos_jazz", "freedom_blues"]
    const setCounts = [4, 2]
    const discs = [
        { setId: "chaos_jazz", mainStat: { stat: "atkFlat", value: 316 }, subStats: [{ stat: "atkPct", value: 36 }] },
        { setId: "chaos_jazz", mainStat: { stat: "anomalyProficiency", value: 92 }, subStats: [{ stat: "anomalyProficiency", value: 54 }] },
        { setId: "chaos_jazz", mainStat: { stat: "electricDmg", value: 30 }, subStats: [{ stat: "critRate", value: 12 }] },
        { setId: "chaos_jazz", mainStat: { stat: "penRatio", value: 24 }, subStats: [{ stat: "penFlat", value: 18 }, { stat: "critDmg", value: 24 }] },
        { setId: "freedom_blues", mainStat: { stat: "hpFlat", value: 0 } },
        { setId: "freedom_blues", mainStat: { stat: "defFlat", value: 0 } },
    ]
    const truth = calculateInCombatPanel(catalog, { ...payload, driveDiscs: discs }).damage.totalFinalDamage
    approx(prepared.calculate(discs).damage.totalFinalDamage, truth, `${label} prepared`)
    approx(prepared.scoreOnlyFromSummaryLegacy(summary, sets).finalDamage, truth, `${label} legacy`)
    approx(prepared.scoreOnlyFromSummary(summary, sets).finalDamage, truth, `${label} compiled`)
    const setIndexById = new Map([["chaos_jazz", 0], ["freedom_blues", 1]])
    approx(prepared.scoreOnlyFromIndexedSummary(values, statIds, setCounts, setIds, setIndexById).finalDamage, truth, `${label} indexed`)
    const dense = prepared.compileDensePanelScoreTarget({ statIds, setIds, setIndexById })
    assert.ok(dense, `${label} dense kernel`)
    approx(dense.scoreDense(values, setCounts).finalDamage, truth, `${label} dense`)
    const fixed = dense.compileForSetCounts(setCounts)
    approx(fixed.scoreScalar(values).finalDamage, truth, `${label} fixed`)
    assert.equal(typeof fixed.scoreObjectiveScalar, "function", `${label} objective scalar`)
    approx(fixed.scoreObjectiveScalar(values).finalDamage, truth, `${label} objectiveScalar`)
    approx(fixed.scoreCombinedScalar(values).finalDamage, truth, `${label} combinedScalar`)

    const meta = prepared.optimizerStatMetadata()
    assert.equal(meta.strictMonotonic, true, `${label} strictMonotonic`)
    assert.ok(meta.relevantStatIds.includes("anomalyProficiency"), `${label} tracks anomalyProficiency`)
    assert.ok(meta.relevantStatIds.includes("atkPct"), `${label} tracks atkPct`)
}

// 8. Independent exhaustive Cartesian Top-10 oracle + browser runtime + Node Worker + dual-set pruning parity
const smallStore = yanagiOptimizerStore({ variants: 2, dualSets: false })
const smallRequest = yanagiOptimizerInput({ cinemaLevel: 0 })
const buckets = Array.from({ length: 6 }, (_, i) => smallStore.driveDiscs.filter(d => d.partition === i + 1))
const oracle = []
function enumerate(discs) {
    if (discs.length === 6) {
        oracle.push({
            ids: discs.map(d => d.id),
            score: calculateInCombatPanel(catalog, { ...smallRequest, driveDiscs: discs }).damage.totalFinalDamage,
        })
        return
    }
    for (const d of buckets[discs.length]) enumerate([...discs, d])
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
assertMatchesOracle(optimizeDriveDiscs(catalog, smallStore, smallRequest), "sync exact-super-bound")
assertMatchesOracle(await createDriveDiscOptimizerRuntime().optimizeDriveDiscsAsync(catalog, smallStore, smallRequest), "browser-core runtime")
assertMatchesOracle(
    await optimizeDriveDiscsAsync(catalog, smallStore, {
        ...smallRequest,
        settings: { ...smallRequest.settings, algorithm: "exact-super-bound-parallel", workerCount: 2 },
    }),
    "node worker parallel",
)

// Larger dual-set inventory: strict pruning must match exact-legacy 100%
function topSignature(result) {
    return result.results.map(r => ({ ids: Object.values(r.driveDiscIdsBySlot), score: Number(r.score.toFixed(6)) }))
}
const pruneStore = yanagiOptimizerStore({ variants: 3, dualSets: true })
const pruneRequest = yanagiOptimizerInput({ cinemaLevel: 2 })
const pruneLegacy = optimizeDriveDiscs(catalog, pruneStore, {
    ...pruneRequest,
    settings: { ...pruneRequest.settings, algorithm: "exact-legacy", enableUpperBoundPruning: false },
})
const pruneSuperBound = optimizeDriveDiscs(catalog, pruneStore, pruneRequest)
assert.equal(pruneSuperBound.metrics.estimatedCombinationCount, 10935, "10935 legal dual-set combinations")
assert.equal(pruneSuperBound.metrics.strictExact, true, "strictExact must be true")
assert.ok(Number(pruneSuperBound.metrics.prunedBySuperBound ?? 0) > 0, "super-bound pruning must prune combinations")
assert.equal(
    Number(pruneSuperBound.metrics.scoredCombinationCount ?? 0) + Number(pruneSuperBound.metrics.prunedBySuperBound ?? 0),
    10935,
    "scored + pruned accounting",
)
assert.deepEqual(topSignature(pruneSuperBound), topSignature(pruneLegacy), "dual-set Top 10 exact parity")
approx(
    pruneSuperBound.results[0].score,
    calculateInCombatPanel(catalog, { ...pruneRequest, driveDiscs: pruneSuperBound.results[0].driveDiscs }).damage.totalFinalDamage,
    "dual-set winner score parity",
)

console.log("Yanagi: 11 moves/44 rows source check, Core A-F, Stances, Polarized Disorder AP^2 oracle, Cinema 0/2/6 variants, all 8 scoring paths and exhaustive/Node Worker Top 10 passed")
