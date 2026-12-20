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
import { cleanMaintenanceItem } from "../backend/server.js"
import { resolveDefaultCalculationConfig } from "../core/defaultCalculationConfig.js"
import { createDriveDiscOptimizerRuntime, optimizeDriveDiscs } from "../core/driveDiscOptimizer-core.js"
import { mapShowcaseToCatalog } from "../core/enka-import/entity-mapping.js"
import { validateMaintenanceItem } from "../core/maintenanceValidation.js"

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const catalog = await loadCalculatorContext(rootDir)
const agent = catalog.agentsMap.get("soldier_0_anby")
const signature = catalog.wEnginesMap.get("zzz_wiki_1197")
const skills = catalog.agentSkillsMap.get("soldier_0_anby")
const fixture = JSON.parse(fs.readFileSync(path.join(rootDir, "tests/fixtures/soldier-0-anby-source-values.json"), "utf8"))
const enkaMapping = JSON.parse(fs.readFileSync(path.join(rootDir, "data/enka_zzz_mapping.json"), "utf8"))

function approx(actual, expected, message, epsilon = 1e-6) {
    assert.ok(Math.abs(Number(actual) - Number(expected)) <= epsilon, `${message}: expected ${expected}, got ${actual}`)
}

// 1. Catalog, W-Engine binding, Enka non-teammateOnly mapping, and maintenance round-trip
assert.ok(agent, "soldier_0_anby must exist in catalog")
assert.equal(agent.hidden, false)
assert.equal(agent.faction, "新艾利都防卫军", "faction must be a plain string")
assert.deepEqual(agent.attackTypes, ["slash"])
assert.equal(signature?.relatedAgentId, "soldier_0_anby")
assert.equal(enkaMapping?.agents?.["1381"]?.id, "soldier_0_anby")
assert.equal(enkaMapping?.wEngines?.["14138"]?.id, "zzz_wiki_1197")
assert.deepEqual(validateMaintenanceItem("agents", cleanMaintenanceItem("agents", structuredClone(agent)), catalog), { ok: true, errors: [] })
assert.deepEqual(validateMaintenanceItem("agent-skills", cleanMaintenanceItem("agent-skills", structuredClone(skills)), catalog), { ok: true, errors: [] })

const mappedShowcase = mapShowcaseToCatalog(
    { agents: [{ enkaId: "1381", level: 60, cinemaLevel: 0, coreSkillLevel: "F", wEngine: { enkaId: "14138", level: 60, modificationLevel: 1 }, driveDiscs: [] }] },
    catalog,
    enkaMapping,
)
assert.equal(mappedShowcase.mappedAgents.length, 1)
assert.equal(mappedShowcase.mappedAgents[0].agentId, "soldier_0_anby")
assert.equal(mappedShowcase.mappedAgents[0].wEngine?.id, "zzz_wiki_1197")
assert.equal(Boolean(mappedShowcase.mappedAgents[0].teammateOnly), false, "1381 must resolve as playable agent")

// 2. Full cell-by-cell skill table verification against source fixture (41 rows x 16 levels = 656 cells)
assert.equal(fixture.rows.length, 41)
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
assert.equal(verifiedCells, 656)

const target = {
    defense: 952.8,
    levelCoefficient: 794,
    stunMultiplierPercent: 150,
    resistanceByElement: { physical: 0, fire: 0, ice: 0, electric: 20, ether: 0, wind: 0 },
}

const whiteThunderEv = {
    id: "ev-white", kind: "direct", damageElement: "electric", count: 1, stunned: true, critMode: "expected",
    skillRef: { agentSkillId: "soldier_0_anby", categoryId: "special", moveId: "special_white_thunder", rowId: "damage", level: 12 },
}
const azureSlashEv = {
    id: "ev-azure", kind: "direct", damageElement: "electric", count: 1, stunned: true, critMode: "expected",
    skillRef: { agentSkillId: "soldier_0_anby", categoryId: "special", moveId: "special_azure_flash", rowId: "damage", level: 12 },
}
const exBoltEv = {
    id: "ev-ex", kind: "direct", damageElement: "electric", count: 1, stunned: true, critMode: "expected",
    skillRef: { agentSkillId: "soldier_0_anby", categoryId: "special", moveId: "ex_sundering_bolt", rowId: "damage", level: 12 },
}
const c6VortexEv = {
    id: "ev-c6", kind: "direct", damageElement: "electric", count: 1, stunned: true, critMode: "expected",
    skillRef: { agentSkillId: "soldier_0_anby", categoryId: "cinema", moveId: "cinema6_electromagnetic_vortex", rowId: "damage", level: 1 },
}

function calc({
    coreSkillLevel = "F",
    cinemaLevel = 0,
    potentialLevel = 6,
    wEngineId = "zzz_wiki_1197",
    drives = [],
    buffs = ["agent:soldier_0_anby.corePassive", "agent:soldier_0_anby.additionalAbility", "wEngine:zzz_wiki_1197.self"],
    runtimeInputs = {},
    event = whiteThunderEv,
}) {
    return calculateInCombatPanel(catalog, {
        agentId: "soldier_0_anby",
        coreSkillLevel,
        cinemaLevel,
        potentialLevel,
        wEngineId,
        wEngineModificationLevel: 1,
        driveDiscs: drives,
        combatBuffs: { activeBuffIds: buffs, runtimeInputs },
        damage: {
            agentLevel: 60,
            selectedEventId: event.id,
            events: [event],
            target,
        },
    })
}

// 3. Core passive in-combat critDmg -> followUp critDmg conversion (P0=30%, P1..P6=35%, Core 0 P0=15%, Core 0 P6=20%)
// Base CD 50% + Sig adv 48% + Sig passive (30% + 3*10%) = 158% global in-combat CD (no feedback loop)
const fP6White = calc({ potentialLevel: 6, event: whiteThunderEv })
approx(fP6White.outOfCombat.panel.critRate, 0.05 + 0.144, "core F out-of-combat critRate = 19.4%")
approx(fP6White.outOfCombat.panel.critDmg, 0.50 + 0.48, "bare + sig out-of-combat critDmg = 98%")
approx(fP6White.inCombat.panel.critDmg, 1.58, "in-combat global critDmg = 158% (not inflated by followUp bonus)")
approx(fP6White.damage.multipliers.critDmg, 1.58 * 1.35, "Core F P6 White Thunder gets +35% of 158% critDmg")
approx(fP6White.damage.multipliers.dmg, 1 + 0.25 + 0.50 + 0.20, "Core F P6 White Thunder dmg = SilverStar 25% + Add 50% + Sig 20%")

// Non-followUp moves (Azure Flash slash & EX Sundering Bolt) MUST NOT receive followUp critDmg or followUp dmg
const fP6Azure = calc({ potentialLevel: 6, event: azureSlashEv })
approx(fP6Azure.damage.multipliers.critDmg, 1.58, "Azure Flash slash excluded from followUp critDmg")
approx(fP6Azure.damage.multipliers.dmg, 1 + 0.25 + 0.20, "Azure Flash slash excluded from 50% followUp dmg")
const fP6Ex = calc({ potentialLevel: 6, event: exBoltEv })
approx(fP6Ex.damage.multipliers.critDmg, 1.58, "EX Sundering Bolt excluded from followUp critDmg")

// Potential levels P0..P6 progression: P0(30%, +25%), P1(35%, +25%), P2(35%, +34%), P6(35%, +50%)
for (const [pot, expectedCdRatio, expectedFuDmg] of [[0, 0.30, 0.25], [1, 0.35, 0.25], [2, 0.35, 0.34], [4, 0.35, 0.42], [6, 0.35, 0.50]]) {
    const r = calc({ potentialLevel: pot, event: whiteThunderEv })
    approx(r.damage.multipliers.critDmg, 1.58 * (1 + expectedCdRatio), `P${pot} followUp critDmg ratio`)
    approx(r.damage.multipliers.dmg, 1 + 0.25 + expectedFuDmg + 0.20, `P${pot} followUp dmg`)
}
// Core 0 + P0 (15%, 12.5% Silver Star) vs Core 0 + P1 (20%, 12.5% Silver Star)
approx(calc({ coreSkillLevel: "none", potentialLevel: 0, event: whiteThunderEv }).damage.multipliers.critDmg, 1.58 * 1.15, "Core 0 P0 = 15% CD conversion")
approx(calc({ coreSkillLevel: "none", potentialLevel: 1, event: whiteThunderEv }).damage.multipliers.critDmg, 1.58 * 1.20, "Core 0 P1 = 20% CD conversion")

// Half coverage & disabled corePassive check
const halfCov = calc({
    potentialLevel: 6,
    event: whiteThunderEv,
    runtimeInputs: { "agent:soldier_0_anby.corePassive": { effects: { s0anby_core_followup_crit_dmg: { coverage: 0.5 } } } },
})
approx(halfCov.damage.multipliers.critDmg, 1.58 * (1 + 0.175), "half coverage = +17.5% of 158%")
const coreOff = calc({ potentialLevel: 6, buffs: ["agent:soldier_0_anby.additionalAbility", "wEngine:zzz_wiki_1197.self"], event: whiteThunderEv })
approx(coreOff.damage.multipliers.critDmg, 1.58, "corePassive off -> 0% followUp critDmg conversion")

// 4. Cinema 2 (+12% CR), Cinema 4 (+12% electricResIgnore), Cinema 6 (1000% followUp electromagnetic vortex)
const c6Buffs = [
    "agent:soldier_0_anby.corePassive",
    "agent:soldier_0_anby.additionalAbility",
    "agent:soldier_0_anby.cinema.2",
    "agent:soldier_0_anby.cinema.4",
    "wEngine:zzz_wiki_1197.self",
]
const c6Res = calc({ cinemaLevel: 6, potentialLevel: 6, buffs: c6Buffs, event: c6VortexEv })
approx(c6Res.inCombat.panel.critRate, 0.05 + 0.144 + 0.10 + 0.12, "C2 total in-combat CR = 41.4%")
approx(c6Res.damage.multipliers.resistance, 1 - (0.20 - 0.12), "C4 electricResIgnore = 12%")
approx(c6Res.damage.multipliers.skill, 10.0, "C6 electromagnetic vortex = 1000%")
approx(c6Res.damage.multipliers.critDmg, 1.58 * 1.35, "C6 vortex gets followUp critDmg conversion")

// 5. Teammate buffs (Orphie carrying Soldier 0 - Anby): followUp Flame Blade gets +70% CD & +50% dmg; Basic Hit 5 excluded
const orphieWithAnby = calculateInCombatPanel(catalog, {
    agentId: "orphie_magusa",
    coreSkillLevel: "F",
    wEngineId: "zzz_wiki_1586",
    driveDiscs: [],
    combatBuffs: {
        activeBuffIds: [
            "soldier_0_anby.core_followup_crit_dmg",
            "soldier_0_anby.additional_followup_dmg",
        ],
        runtimeInputs: {
            "soldier_0_anby.core_followup_crit_dmg": { effects: { s0anby_team_followup_crit_dmg: { sourceValue: 200 } } },
        },
    },
    damage: {
        agentLevel: 60,
        selectedEventId: "ev-blade",
        events: [
            { id: "ev-blade", kind: "direct", damageElement: "fire", count: 1, stunned: true, critMode: "expected", skillRef: { agentSkillId: "orphie_magusa", categoryId: "basic", moveId: "basic_flame_blade", rowId: "damage", level: 12 } },
            { id: "ev-hit5", kind: "direct", damageElement: "fire", count: 1, stunned: true, critMode: "expected", skillRef: { agentSkillId: "orphie_magusa", categoryId: "basic", moveId: "basic_high_pressure_flamethrower", rowId: "hit_5", level: 12 } },
        ],
        target,
    },
})
approx(orphieWithAnby.damage.events[0].multipliers.critDmg, 0.50 + 0.70, "teammate S0-Anby grants +70% followUp critDmg to Orphie Flame Blade")
approx(orphieWithAnby.damage.events[0].multipliers.dmg, 1 + 0.50, "teammate S0-Anby grants +50% followUp dmg to Orphie Flame Blade")
approx(orphieWithAnby.damage.events[1].multipliers.critDmg, 0.50, "teammate S0-Anby excludes non-followUp Basic Hit 5")
approx(orphieWithAnby.damage.events[1].multipliers.dmg, 1.0, "teammate S0-Anby excludes non-followUp Basic Hit 5 dmg")

// 6. Strict optimizer vs unpruned brute-force across C0 and C6 with independent mainStat x set crossing
const optStore = { version: 1, currentOwnerId: "default", owners: [{ id: "default", label: "S0Anby" }], imports: [], driveDiscLoadouts: [], driveDiscs: [] }
const slotMains = [null, ["hpFlat", 2200], ["atkFlat", 316], ["defFlat", 184], ["critDmg", 48], ["electricDmg", 30], ["atkPct", 30]]
let seq = 1
const BRANCH_SET = "scanner-set-48ee0a14625f"
for (let slot = 1; slot <= 3; slot += 1) {
    for (const [v, setId] of ["shadow_harmony", BRANCH_SET].entries()) {
        const [stat, value] = slotMains[slot]
        optStore.driveDiscs.push({
            id: `sa-${slot}-${v}`, ownerId: "default", partition: slot, setId, rarity: "S", level: 15, maxLevel: 15,
            mainStat: { stat, value },
            subStats: [
                { stat: "critRate", value: 2.4 * (1 + (slot + v) % 3) },
                { stat: "critDmg", value: 4.8 * (1 + (v + 1) % 3) },
                { stat: "atkPct", value: 3 * (1 + v) },
            ],
            source: { type: "test", sequence: seq++ },
        })
    }
}
// Slot 4 crosses critDmg vs critRate independently across shadow_harmony, branch_and_blade, woodpecker_electro
for (const [stat, value] of [["critDmg", 48], ["critRate", 24]]) {
    for (const [si, setId] of ["shadow_harmony", BRANCH_SET, "woodpecker_electro"].entries()) {
        optStore.driveDiscs.push({
            id: `sa-4-${stat}-${si}`, ownerId: "default", partition: 4, setId, rarity: "S", level: 15, maxLevel: 15,
            mainStat: { stat, value },
            subStats: [
                { stat: stat === "critRate" ? "critDmg" : "critRate", value: stat === "critRate" ? 9.6 + si * 4.8 : 4.8 + si * 2.4 },
                { stat: "atkPct", value: 3 + (2 - si) * 3 },
            ],
            source: { type: "test", sequence: seq++ },
        })
    }
}
for (const [si, setId] of ["shadow_harmony", BRANCH_SET, "woodpecker_electro"].entries()) {
    optStore.driveDiscs.push({
        id: `sa-5-${si}`, ownerId: "default", partition: 5, setId, rarity: "S", level: 15, maxLevel: 15,
        mainStat: { stat: si === 2 ? "penRatio" : "electricDmg", value: si === 2 ? 24 : 30 },
        subStats: [{ stat: "critRate", value: 4.8 + si * 2.4 }, { stat: "critDmg", value: 9.6 + (2 - si) * 4.8 }],
        source: { type: "test", sequence: seq++ },
    })
    optStore.driveDiscs.push({
        id: `sa-6-${si}`, ownerId: "default", partition: 6, setId, rarity: "S", level: 15, maxLevel: 15,
        mainStat: { stat: "atkPct", value: 30 },
        subStats: [{ stat: "critRate", value: 2.4 + si * 2.4 }, { stat: "critDmg", value: 14.4 - si * 4.8 }],
        source: { type: "test", sequence: seq++ },
    })
}

let totalPruned = 0
for (const cinemaLevel of [0, 6]) {
    const defDamage = resolveDefaultCalculationConfig(agent.defaultCalculationConfig, cinemaLevel, 6)
    const activeBuffIds = [
        "agent:soldier_0_anby.corePassive",
        "agent:soldier_0_anby.additionalAbility",
        "wEngine:zzz_wiki_1197.self",
        ...(cinemaLevel >= 2 ? ["agent:soldier_0_anby.cinema.2"] : []),
        ...(cinemaLevel >= 4 ? ["agent:soldier_0_anby.cinema.4"] : []),
    ]
    const optInput = {
        agentId: "soldier_0_anby",
        coreSkillLevel: "F",
        cinemaLevel,
        potentialLevel: 6,
        wEngineId: "zzz_wiki_1197",
        wEngineModificationLevel: 1,
        driveDiscs: [],
        combatBuffs: { activeBuffIds },
        damage: { agentLevel: 60, ...defDamage, target },
        settings: {
            fourPieceSetId: "shadow_harmony",
            twoPieceSetId: "",
            mainStatLimits: { 4: ["critDmg", "critRate"], 5: ["electricDmg", "penRatio"], 6: ["atkPct"] },
            objective: "damage",
            topN: 10,
            disableParallel: true,
        },
    }
    const exact = optimizeDriveDiscs(catalog, optStore, { ...optInput, settings: { ...optInput.settings, algorithm: "exact-super-bound" } })
    const brute = optimizeDriveDiscs(catalog, optStore, { ...optInput, settings: { ...optInput.settings, algorithm: "exact-legacy", enableUpperBoundPruning: false } })
    assert.equal(exact.metrics.strictExact, true, `S0-Anby C${cinemaLevel} strictExact`)
    assert.equal(exact.results.length, 10, `S0-Anby C${cinemaLevel} full Top-10`)
    totalPruned += exact.metrics.prunedBySuperBound ?? 0
    assert.deepEqual(
        exact.results.map(r => r.driveDiscs.map(d => d.id).join(",")),
        brute.results.map(r => r.driveDiscs.map(d => d.id).join(",")),
        `S0-Anby C${cinemaLevel} Top-10 exact vs brute`,
    )
    exact.results.forEach((entry, idx) => {
        approx(entry.score, brute.results[idx].score, `S0-Anby C${cinemaLevel} rank ${idx + 1} score`)
        const fullRank = calculateInCombatPanel(catalog, {
            ...optInput,
            driveDiscs: entry.driveDiscs,
            combatBuffs: { activeBuffIds: [...activeBuffIds, "driveDisc4pc:shadow_harmony.self"] },
        })
        approx(fullRank.damage.totalFinalDamage, entry.score, `S0-Anby C${cinemaLevel} rank ${idx + 1} full oracle`)
    })

    if (cinemaLevel === 6) {
        const nodeWorker = await optimizeDriveDiscsAsync(catalog, optStore, {
            ...optInput,
            settings: { ...optInput.settings, disableParallel: false, algorithm: "exact-super-bound-parallel", workerCount: 2 },
        })
        assert.deepEqual(
            nodeWorker.results.map(r => r.driveDiscs.map(d => d.id).join(",")),
            brute.results.map(r => r.driveDiscs.map(d => d.id).join(",")),
            "S0-Anby C6 Node worker Top-10 parity",
        )
        const browserRuntime = createDriveDiscOptimizerRuntime({ yieldControl: () => Promise.resolve() })
        const browserRes = await browserRuntime.optimizeDriveDiscsAsync(catalog, optStore, optInput, { chunkSize: 16, yieldIntervalMs: 0, progressIntervalMs: 0 })
        assert.deepEqual(
            browserRes.results.map(r => r.driveDiscs.map(d => d.id).join(",")),
            brute.results.map(r => r.driveDiscs.map(d => d.id).join(",")),
            "S0-Anby C6 browser runtime Top-10 parity",
        )
    }
}
assert.ok(totalPruned > 0, `S0-Anby optimizer must actively prune (got ${totalPruned})`)

// 7. Subtree upper-bound soundness check across randomized critDmg/critRate/atkPct trees
{
    const defDamage = resolveDefaultCalculationConfig(agent.defaultCalculationConfig, 6, 6)
    const req = {
        agentId: "soldier_0_anby",
        coreSkillLevel: "F",
        cinemaLevel: 6,
        potentialLevel: 6,
        wEngineId: "zzz_wiki_1197",
        wEngineModificationLevel: 1,
        driveDiscs: [],
        combatBuffs: { activeBuffIds: c6Buffs },
        damage: { agentLevel: 60, ...defDamage, target },
    }
    const prep = createInCombatPanelCalculator(catalog, req)
    const ids = ["critRate", "critDmg", "atkPct", "penRatio"]
    const fixed = prep.compileDensePanelScoreTarget({ statIds: ids }).compileForSetCounts([])
    for (let seed = 1; seed <= 8; seed += 1) {
        let state = seed * 193
        const rand = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32)
        const slots = Array.from({ length: 6 }, () => Array.from({ length: 2 }, () => [rand() * 14, rand() * 32, rand() * 18, rand() * 12]))
        const suffix = Array.from({ length: 7 }, () => [0, 0, 0, 0])
        for (let i = 5; i >= 0; i -= 1) suffix[i] = ids.map((_, j) => suffix[i + 1][j] + Math.max(...slots[i].map(v => v[j])))
        function walk(depth, vals) {
            if (depth === 6) return prep.scoreOnlyFromSummaryLegacy(new Map(ids.map((id, i) => [id, vals[i]])), new Map()).finalDamage
            const bound = fixed.scoreCombinedScalar(vals, null, suffix[depth]).finalDamage
            const max = Math.max(...slots[depth].map(opt => walk(depth + 1, vals.map((v, i) => v + opt[i]))))
            assert.ok(bound + 1e-6 >= max, `S0-Anby subtree bound seed ${seed} depth ${depth}: ${bound} < ${max}`)
            return max
        }
        walk(0, [0, 0, 0, 0])
    }
}

console.log(`soldier-0-anby damage tests passed (${verifiedCells} cells, pruned ${totalPruned} combinations)`)
