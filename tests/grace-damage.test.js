import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

import {
    calculateInCombatPanel,
    createInCombatPanelCalculator,
    loadCalculatorContext,
} from "../backend/calculator.js"
import { optimizeDriveDiscsAsync } from "../backend/driveDiscOptimizer.js"
import { resolveDefaultCalculationConfig } from "../core/defaultCalculationConfig.js"
import { createDriveDiscOptimizerRuntime, optimizeDriveDiscs } from "../core/driveDiscOptimizer-core.js"
import { mapShowcaseToCatalog } from "../core/enka-import/entity-mapping.js"
import { applySystemManagedMaintenanceFields, validateMaintenanceItem } from "../core/maintenanceValidation.js"

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const catalog = await loadCalculatorContext(rootDir)
const agent = catalog.agentsMap.get("grace_howard")
const signature = catalog.wEnginesMap.get("zzz_wiki_214")
const skills = catalog.agentSkillsMap.get("grace_howard")
const fixture = JSON.parse(fs.readFileSync(path.join(rootDir, "tests/fixtures/grace-source-values.json"), "utf8"))
const enkaMapping = JSON.parse(fs.readFileSync(path.join(rootDir, "data/enka_zzz_mapping.json"), "utf8"))

function approx(actual, expected, message, epsilon = 1e-6) {
    assert.ok(Math.abs(Number(actual) - Number(expected)) <= epsilon, `${message}: expected ${expected}, got ${actual}`)
}

// 1. Catalog, W-Engine binding, Enka non-teammateOnly mapping, and maintenance round-trip
assert.ok(agent, "grace_howard must exist in catalog")
assert.equal(agent.hidden, false)
assert.equal(agent.faction, "白祇重工", "faction must be a plain string")
assert.deepEqual(agent.attackTypes, ["pierce"])
assert.equal(signature?.relatedAgentId, "grace_howard")
assert.equal(enkaMapping?.agents?.["1181"]?.id, "grace_howard")
assert.equal(enkaMapping?.wEngines?.["14118"]?.id, "zzz_wiki_214")
assert.deepEqual(validateMaintenanceItem("agents", applySystemManagedMaintenanceFields(structuredClone(agent)), catalog), { ok: true, errors: [] })
assert.deepEqual(validateMaintenanceItem("agent-skills", applySystemManagedMaintenanceFields(structuredClone(skills)), catalog), { ok: true, errors: [] })
assert.equal(agent.cinemaDescriptions?.length, 6, "6 cinemaDescriptions required")
assert.deepEqual(Object.keys(agent.preferredDriveDiscs?.mainStatLimits ?? {}).sort(), ["4", "5", "6"])
assert.equal(agent.preferredDriveDiscs?.defaultTwoPieceSetIds, undefined, "grace_howard should not preset extra 2pc drive disc restrictions")
assert.equal(catalog.teammateCombatBuffGroups.find(t => t.id === "grace_howard")?.images?.icon, "/assets/agents/grace_howard.png")
assert.equal(agent.coreSkill.corePassiveScaling.levels.find(l => l.level === 2)?.electricAnomalyBuildupPct, 86.6)
assert.equal(agent.coreSkill.corePassiveScaling.levels.find(l => l.level === 5)?.electricAnomalyBuildupPct, 119.1)

const mappedShowcase = mapShowcaseToCatalog(
    { agents: [{ enkaId: "1181", level: 60, cinemaLevel: 0, coreSkillLevel: "F", wEngine: { enkaId: "14118", level: 60, modificationLevel: 1 }, driveDiscs: [] }] },
    catalog,
    enkaMapping,
)
assert.equal(mappedShowcase.mappedAgents.length, 1)
assert.equal(mappedShowcase.mappedAgents[0].agentId, "grace_howard")
assert.equal(mappedShowcase.mappedAgents[0].wEngine?.id, "zzz_wiki_214")
assert.equal(Boolean(mappedShowcase.mappedAgents[0].teammateOnly), false, "1181 must resolve as playable agent")

// 2. Full cell-by-cell skill table verification against source fixture (32 rows x 16 levels = 512 cells)
assert.equal(fixture.rows.length, 32)
let verifiedCells = 0
for (const expectedRow of fixture.rows) {
    const cat = skills.categories.find(c => c.id === expectedRow.categoryId)
    assert.ok(cat, `missing category ${expectedRow.categoryId}`)
    const mv = cat.moves.find(m => m.id === expectedRow.moveId)
    assert.ok(mv, `missing move ${expectedRow.moveId}`)
    const row = mv.rows.find(r => r.id === expectedRow.rowId)
    assert.ok(row, `missing row ${expectedRow.moveId}.${expectedRow.rowId}`)
    assert.deepEqual(row.values, expectedRow.values, `values mismatch on ${expectedRow.moveId}.${expectedRow.rowId}`)
    verifiedCells += row.values.length
}
assert.equal(verifiedCells, 512)

const target = {
    defense: 952.8,
    levelCoefficient: 794,
    stunMultiplierPercent: 150,
    resistanceByElement: { physical: 0, fire: 0, ice: 0, electric: 20, ether: 0, wind: 0 },
}

const shockEv = {
    id: "ev-shock", kind: "anomaly", settlementType: "attribute", anomalyEffect: "shock",
    anomalyVariant: "normal", procCount: 4, count: 1, stunned: true, critMode: "expected",
}
const burnEv = {
    id: "ev-burn", kind: "anomaly", settlementType: "attribute", anomalyEffect: "burn",
    anomalyVariant: "normal", procCount: 4, count: 1, stunned: true, critMode: "expected",
}
const exEv = {
    id: "ev-ex", kind: "direct", damageElement: "electric", count: 1, stunned: true, critMode: "expected",
    skillRef: { agentSkillId: "grace_howard", categoryId: "special", moveId: "ex_super_obstruction_removal", rowId: "damage", level: 12 },
}
const vortexEv = {
    id: "ev-vortex", kind: "direct", damageElement: "electric", count: 1, stunned: true, critMode: "expected",
    skillRef: { agentSkillId: "grace_howard", categoryId: "special", moveId: "ex_vortex_cluster_grenade", rowId: "damage", level: 12 },
}

function calc({
    coreSkillLevel = "F",
    cinemaLevel = 0,
    potentialLevel = 6,
    wEngineId = "zzz_wiki_214",
    drives = [],
    buffs = ["agent:grace_howard.corePassive", "agent:grace_howard.additionalAbility", "wEngine:zzz_wiki_214.self"],
    event = shockEv,
}) {
    return calculateInCombatPanel(catalog, {
        agentId: "grace_howard",
        coreSkillLevel,
        cinemaLevel,
        potentialLevel,
        wEngineId,
        wEngineModificationLevel: 1,
        driveDiscs: drives,
        combatBuffs: { activeBuffIds: buffs },
        damage: {
            agentLevel: 60,
            selectedEventId: event.id,
            events: [event],
            target,
        },
    })
}

// 3. Base stats, Potential P0..P6 electricDmg (+0/0/10/15/20/25/30%), and Shock-only +36% isolation
const fP6Shock = calc({ potentialLevel: 6, event: shockEv })
approx(fP6Shock.outOfCombat.panel.anomalyMastery, 115 + 36, "core F anomalyMastery = 151")
approx(fP6Shock.outOfCombat.panel.penRatio, 0.24, "sig penRatio = 24%")
approx(fP6Shock.inCombat.panel.anomalyProficiency, 116 + 75, "sig 3 stacks AP = 191")
approx(fP6Shock.inCombat.panel.electricDmg, 0.30, "P6 electricDmg = +30%")
approx(fP6Shock.damage.multipliers.dmg, 1.30, "Shock gets P6 30% electricDmg")
approx(fP6Shock.damage.multipliers.attributeAnomalyDamage, 1.36, "Shock gets 2-stack +36% attributeAnomalyDamage")

// Non-Shock anomaly (Burn) MUST NOT get the 36% Shock bonus or electricDmg
const fP6Burn = calc({ potentialLevel: 6, event: burnEv })
approx(fP6Burn.damage.multipliers.dmg, 1.0, "Burn excluded from electricDmg")
approx(fP6Burn.damage.multipliers.attributeAnomalyDamage, 1.0, "Burn excluded from Shock +36%")

// Potential level scaling P0..P6
for (const [pot, expectedElec] of [[0, 0], [1, 0], [2, 0.10], [3, 0.15], [4, 0.20], [5, 0.25], [6, 0.30]]) {
    approx(calc({ potentialLevel: pot, event: exEv }).inCombat.panel.electricDmg, expectedElec, `P${pot} electricDmg`)
}

// 4. Pulse Grenade fixed 357% Abloom across all 6 elements (wiki rev 1797594875)
for (const [el, anomalyEffect] of [
    ["ether", "corruption"],
    ["electric", "shock"],
    ["fire", "burn"],
    ["physical", "assault"],
    ["ice", "shatter"],
    ["wind", "wind_corrosion"],
]) {
    const relEv = {
        id: `rel-${el}`,
        kind: "anomaly",
        settlementType: "release",
        anomalyEffect,
        triggerActorRef: { agentId: "grace_howard", profileId: "pulse_grenade_release" },
        anomalySource: { actorRef: { agentId: "grace_howard" } },
        count: 1,
        stunned: true,
        critMode: "expected",
    }
    const res = calc({ potentialLevel: 6, event: relEv })
    approx(res.damage.multipliers.baseMultiplier, 3.57, `Grace Pulse Abloom ${el} (${anomalyEffect}) fixed = 357%`)
}

// 5. Cinema 2 (-8.5% enemy electric RES) & Cinema 6 (+100% grenade multiplier strictly on special/ex, NOT vortex)
const c6Buffs = [
    "agent:grace_howard.corePassive",
    "agent:grace_howard.additionalAbility",
    "agent:grace_howard.cinema.2",
    "agent:grace_howard.cinema.6",
    "wEngine:zzz_wiki_214.self",
]
const c6Ex = calc({ cinemaLevel: 6, buffs: c6Buffs, event: exEv })
const c6Vortex = calc({ cinemaLevel: 6, buffs: c6Buffs, event: vortexEv })
approx(c6Ex.damage.multipliers.resistance, 1 - (0.20 - 0.085), "C2 reduces enemy electric RES by 8.5%")
approx(c6Ex.damage.multipliers.skill, (668.2 / 100) * 2, "C6 doubles EX Super Obstruction Removal multiplier to 200%")
approx(c6Vortex.damage.multipliers.skill, 175.5 / 100, "C6 excludes Vortex Cluster Grenade")

// 6. Teammate buffs (Yanagi carrying Grace): Shock gets +36% dmg & -8.5% enemy electric RES
const yanagiWithGrace = calculateInCombatPanel(catalog, {
    agentId: "tsukishiro_yanagi",
    coreSkillLevel: "F",
    wEngineId: "zzz_wiki_214",
    driveDiscs: [],
    combatBuffs: {
        activeBuffIds: [
            "grace_howard.additional_shock_dmg",
            "grace_howard.cinema2_electric_res_reduction",
        ],
    },
    damage: {
        agentLevel: 60,
        selectedEventId: "ev-shock",
        events: [shockEv, burnEv],
        target,
    },
})
approx(yanagiWithGrace.damage.events[0].multipliers.attributeAnomalyDamage, 1.36, "teammate Grace grants +36% Shock dmg to Yanagi")
approx(yanagiWithGrace.damage.events[0].multipliers.resistance, 1 - (0.20 - 0.085), "teammate Grace C2 grants -8.5% enemy electric RES")
approx(yanagiWithGrace.damage.events[1].multipliers.attributeAnomalyDamage, 1.0, "teammate Grace excludes Burn")

// 7. Strict optimizer vs unpruned brute-force across C0 and C6 with independent mainStat x set crossing
const optStore = { version: 1, currentOwnerId: "default", owners: [{ id: "default", label: "Grace" }], imports: [], driveDiscLoadouts: [], driveDiscs: [] }
let seq = 1
for (let slot = 1; slot <= 3; slot += 1) {
    const main = slot === 1 ? ["hpFlat", 2200] : (slot === 2 ? ["atkFlat", 316] : ["defFlat", 184])
    for (const [v, setId] of ["freedom_blues", "chaos_jazz"].entries()) {
        optStore.driveDiscs.push({
            id: `gr-${slot}-${v}`, ownerId: "default", partition: slot, setId, rarity: "S", level: 15, maxLevel: 15,
            mainStat: { stat: main[0], value: main[1] },
            subStats: [
                { stat: "anomalyProficiency", value: 9 * (2 + ((slot + v) % 3)) },
                { stat: "atkPct", value: 3 * (1 + v) },
                { stat: "penFlat", value: 9 * (1 + (slot % 2)) },
            ],
            source: { type: "test", sequence: seq++ },
        })
    }
}
for (const [si, setId] of ["freedom_blues", "chaos_jazz", "puffer_electro"].entries()) {
    optStore.driveDiscs.push({
        id: `gr-4-${si}`, ownerId: "default", partition: 4, setId, rarity: "S", level: 15, maxLevel: 15,
        mainStat: { stat: "anomalyProficiency", value: 92 },
        subStats: [{ stat: "atkPct", value: 3 + si * 3 }, { stat: "penFlat", value: 9 * (3 - si) }],
        source: { type: "test", sequence: seq++ },
    })
}
// Slot 5 crosses electricDmg vs penRatio independently across freedom_blues, chaos_jazz, puffer_electro
for (const [stat, value] of [["electricDmg", 30], ["penRatio", 24]]) {
    for (const [si, setId] of ["freedom_blues", "chaos_jazz", "puffer_electro"].entries()) {
        optStore.driveDiscs.push({
            id: `gr-5-${stat}-${si}`, ownerId: "default", partition: 5, setId, rarity: "S", level: 15, maxLevel: 15,
            mainStat: { stat, value },
            subStats: [{ stat: "anomalyProficiency", value: 18 + si * 9 }, { stat: "atkPct", value: 3 + (2 - si) * 3 }],
            source: { type: "test", sequence: seq++ },
        })
    }
}
for (const [si, setId] of ["freedom_blues", "chaos_jazz", "puffer_electro"].entries()) {
    optStore.driveDiscs.push({
        id: `gr-6-${si}`, ownerId: "default", partition: 6, setId, rarity: "S", level: 15, maxLevel: 15,
        mainStat: { stat: si === 0 ? "anomalyMastery" : "atkPct", value: 30 },
        subStats: [{ stat: "anomalyProficiency", value: 27 - si * 9 }, { stat: "penFlat", value: 9 + si * 9 }],
        source: { type: "test", sequence: seq++ },
    })
}

let totalPruned = 0
for (const cinemaLevel of [0, 6]) {
    const defDamage = resolveDefaultCalculationConfig(agent.defaultCalculationConfig, cinemaLevel, 6)
    const activeBuffIds = [
        "agent:grace_howard.corePassive",
        "agent:grace_howard.additionalAbility",
        "wEngine:zzz_wiki_214.self",
        ...(cinemaLevel >= 2 ? ["agent:grace_howard.cinema.2"] : []),
        ...(cinemaLevel >= 6 ? ["agent:grace_howard.cinema.6"] : []),
    ]
    const optInput = {
        agentId: "grace_howard",
        coreSkillLevel: "F",
        cinemaLevel,
        potentialLevel: 6,
        wEngineId: "zzz_wiki_214",
        wEngineModificationLevel: 1,
        driveDiscs: [],
        combatBuffs: { activeBuffIds },
        damage: { agentLevel: 60, ...defDamage, target },
        settings: {
            fourPieceSetId: "freedom_blues",
            twoPieceSetId: "",
            mainStatLimits: { 4: ["anomalyProficiency"], 5: ["electricDmg", "penRatio"], 6: ["anomalyMastery", "atkPct"] },
            objective: "damage",
            topN: 10,
            disableParallel: true,
        },
    }
    const exact = optimizeDriveDiscs(catalog, optStore, { ...optInput, settings: { ...optInput.settings, algorithm: "exact-super-bound" } })
    const brute = optimizeDriveDiscs(catalog, optStore, { ...optInput, settings: { ...optInput.settings, algorithm: "exact-legacy", enableUpperBoundPruning: false } })
    assert.equal(exact.metrics.strictExact, true, `Grace C${cinemaLevel} strictExact`)
    assert.equal(exact.results.length, 10, `Grace C${cinemaLevel} full Top-10`)
    totalPruned += exact.metrics.prunedBySuperBound ?? 0
    assert.deepEqual(
        exact.results.map(r => r.driveDiscs.map(d => d.id).join(",")),
        brute.results.map(r => r.driveDiscs.map(d => d.id).join(",")),
        `Grace C${cinemaLevel} Top-10 exact vs brute`,
    )
    exact.results.forEach((entry, idx) => {
        approx(entry.score, brute.results[idx].score, `Grace C${cinemaLevel} rank ${idx + 1} score`)
        const fullRank = calculateInCombatPanel(catalog, {
            ...optInput,
            driveDiscs: entry.driveDiscs,
            combatBuffs: { activeBuffIds: [...activeBuffIds, "driveDisc4pc:freedom_blues.self"] },
        })
        approx(fullRank.damage.totalFinalDamage, entry.score, `Grace C${cinemaLevel} rank ${idx + 1} full oracle`)
    })

    if (cinemaLevel === 6) {
        const nodeWorker = await optimizeDriveDiscsAsync(catalog, optStore, {
            ...optInput,
            settings: { ...optInput.settings, disableParallel: false, algorithm: "exact-super-bound-parallel", workerCount: 2 },
        })
        assert.deepEqual(
            nodeWorker.results.map(r => r.driveDiscs.map(d => d.id).join(",")),
            brute.results.map(r => r.driveDiscs.map(d => d.id).join(",")),
            "Grace C6 Node worker Top-10 parity",
        )
        const browserRuntime = createDriveDiscOptimizerRuntime({ yieldControl: () => Promise.resolve() })
        const browserRes = await browserRuntime.optimizeDriveDiscsAsync(catalog, optStore, optInput, { chunkSize: 16, yieldIntervalMs: 0, progressIntervalMs: 0 })
        assert.deepEqual(
            browserRes.results.map(r => r.driveDiscs.map(d => d.id).join(",")),
            brute.results.map(r => r.driveDiscs.map(d => d.id).join(",")),
            "Grace C6 browser runtime Top-10 parity",
        )
    }
}
assert.ok(totalPruned > 0, `Grace optimizer must actively prune (got ${totalPruned})`)

// 8. Subtree upper-bound soundness check across randomized AP/atkPct/penRatio trees
{
    const defDamage = resolveDefaultCalculationConfig(agent.defaultCalculationConfig, 6, 6)
    const req = {
        agentId: "grace_howard",
        coreSkillLevel: "F",
        cinemaLevel: 6,
        potentialLevel: 6,
        wEngineId: "zzz_wiki_214",
        wEngineModificationLevel: 1,
        driveDiscs: [],
        combatBuffs: { activeBuffIds: c6Buffs },
        damage: { agentLevel: 60, ...defDamage, target },
    }
    const prep = createInCombatPanelCalculator(catalog, req)
    const ids = ["anomalyProficiency", "atkPct", "penRatio", "penFlat"]
    const fixed = prep.compileDensePanelScoreTarget({ statIds: ids }).compileForSetCounts([])
    for (let seed = 1; seed <= 8; seed += 1) {
        let state = seed * 211
        const rand = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32)
        const slots = Array.from({ length: 6 }, () => Array.from({ length: 2 }, () => [Math.floor(rand() * 36), rand() * 18, rand() * 12, Math.floor(rand() * 27)]))
        const suffix = Array.from({ length: 7 }, () => [0, 0, 0, 0])
        for (let i = 5; i >= 0; i -= 1) suffix[i] = ids.map((_, j) => suffix[i + 1][j] + Math.max(...slots[i].map(v => v[j])))
        function walk(depth, vals) {
            if (depth === 6) return prep.scoreOnlyFromSummaryLegacy(new Map(ids.map((id, i) => [id, vals[i]])), new Map()).finalDamage
            const bound = fixed.scoreCombinedScalar(vals, null, suffix[depth]).finalDamage
            const max = Math.max(...slots[depth].map(opt => walk(depth + 1, vals.map((v, i) => v + opt[i]))))
            assert.ok(bound + 1e-6 >= max, `Grace subtree bound seed ${seed} depth ${depth}: ${bound} < ${max}`)
            return max
        }
        walk(0, [0, 0, 0, 0])
    }
}

// 9. P0 vs P1+ default config & pulse grenade direct hit ledger closure
{
    const p0C0 = resolveDefaultCalculationConfig(agent.defaultCalculationConfig, 0, 0)
    const p0C6 = resolveDefaultCalculationConfig(agent.defaultCalculationConfig, 6, 0)
    const p6C0 = resolveDefaultCalculationConfig(agent.defaultCalculationConfig, 0, 6)
    const p6C6 = resolveDefaultCalculationConfig(agent.defaultCalculationConfig, 6, 6)
    for (const [label, cfg] of [["P0 C0", p0C0], ["P0 C6", p0C6]]) {
        assert.equal(cfg.events.some(e => e.skillRef?.moveId === "ex_vortex_cluster_grenade"), false, `${label} must exclude P1 vortex move`)
        assert.equal(cfg.events.some(e => e.skillRef?.moveId === "special_pulse_grenade"), false, `${label} must exclude P1 pulse grenade direct hit`)
        assert.equal(cfg.events.some(e => e.settlementType === "release"), false, `${label} must exclude P1 pulse release`)
    }
    for (const [label, cfg] of [["P6 C0", p6C0], ["P6 C6", p6C6]]) {
        const pulseDirect = cfg.events.filter(e => e.skillRef?.moveId === "special_pulse_grenade")
        const pulseRelease = cfg.events.filter(e => e.settlementType === "release")
        assert.equal(pulseDirect.reduce((s, e) => s + e.count, 0), 3, `${label} must include 3 pulse grenade direct hits`)
        assert.equal(pulseRelease.reduce((s, e) => s + e.count, 0), 3, `${label} must include 3 pulse grenade releases`)
        assert.equal(pulseDirect.filter(e => !e.stunned).reduce((s, e) => s + e.count, 0), 2, `${label} 2 non-stun pulse grenade direct hits`)
        assert.equal(pulseDirect.filter(e => e.stunned).reduce((s, e) => s + e.count, 0), 1, `${label} 1 stun pulse grenade direct hit`)
    }
}

console.log(`grace damage tests passed (${verifiedCells} cells, pruned ${totalPruned} combinations)`)
