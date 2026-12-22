import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

import {
    calculateInCombatPanel,
    createInCombatPanelCalculator,
    loadCalculatorContext,
} from "../backend/calculator.js"
import { resolveDefaultCalculationConfig } from "../core/defaultCalculationConfig.js"
import { createDriveDiscOptimizerRuntime, optimizeDriveDiscs } from "../core/driveDiscOptimizer-core.js"
import { optimizeDriveDiscsAsync } from "../backend/driveDiscOptimizer.js"
import { mapShowcaseToCatalog } from "../core/enka-import/entity-mapping.js"
import { cleanMaintenanceItem } from "../backend/server.js"
import { validateMaintenanceItem } from "../core/maintenanceValidation.js"

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const catalog = await loadCalculatorContext(rootDir)
const agent = catalog.agentsMap.get("xixifu")
const signature = catalog.wEnginesMap.get("zzz_wiki_1941")
const skills = catalog.agentSkillsMap.get("xixifu")
const fixture = JSON.parse(fs.readFileSync(path.join(rootDir, "tests/fixtures/xixifu-source-values.json"), "utf8"))
const enkaMapping = JSON.parse(fs.readFileSync(path.join(rootDir, "data/enka_zzz_mapping.json"), "utf8"))

function approx(actual, expected, message, epsilon = 1e-6) {
    assert.ok(Math.abs(Number(actual) - Number(expected)) <= epsilon, `${message}: expected ${expected}, got ${actual}`)
}

assert.ok(agent, "xixifu must exist in catalog")
assert.equal(agent.hidden, false)
assert.equal(agent.faction, "都市秩序部", "faction must be a plain string matching catalog convention")
assert.deepEqual(agent.attackTypes, ["slash"], "Xixifu attackTypes must be slash only")
assert.equal(signature?.relatedAgentId, "xixifu")
assert.deepEqual(validateMaintenanceItem("agents", cleanMaintenanceItem("agents", structuredClone(agent)), catalog), { ok: true, errors: [] })
assert.deepEqual(validateMaintenanceItem("agent-skills", cleanMaintenanceItem("agent-skills", structuredClone(skills)), catalog), { ok: true, errors: [] })
assert.equal(fixture.rows.length, 34)
assert.equal(enkaMapping?.agents?.["1521"]?.id, "xixifu")
assert.equal(enkaMapping?.wEngines?.["14152"]?.id, "zzz_wiki_1941")

const mappedShowcase = mapShowcaseToCatalog(
    { agents: [{ enkaId: "1521", level: 60, cinemaLevel: 0, coreSkillLevel: "F", wEngine: { enkaId: "14152", level: 60, modificationLevel: 1 }, driveDiscs: [] }] },
    catalog,
    enkaMapping,
)
assert.equal(mappedShowcase.mappedAgents.length, 1)
assert.equal(mappedShowcase.mappedAgents[0].agentId, "xixifu")
assert.equal(mappedShowcase.mappedAgents[0].wEngine?.id, "zzz_wiki_1941")
assert.equal(Boolean(mappedShowcase.mappedAgents[0].teammateOnly), false, "1521 must resolve as full playable agent, not teammateOnly")

// Verify key reconciled skill values
const basicCat = skills.categories.find(c => c.id === "basic")
assert.equal(basicCat.moves.find(m => m.id === "basic_snake_kiss").rows.find(r => r.id === "damage").values[11], 1009.1)
assert.equal(basicCat.moves.find(m => m.id === "basic_bone_erosion").rows.find(r => r.id === "damage").values[11], 254.4)
const exFang = skills.categories.find(c => c.id === "special").moves.find(m => m.id === "ex_venom_fang")
assert.equal(exFang.rows.find(r => r.id === "damage").values[11], 1339)
assert.equal(exFang.rows.find(r => r.id === "extra_damage").values[11], 401.7)

const target = {
    defense: 952.8,
    levelCoefficient: 794,
    stunMultiplierPercent: 150,
    resistanceByElement: { physical: 0, fire: 0, ice: 0, electric: 20, ether: 0, wind: 0 },
}

const erodeEv = {
    id: "ev-erode", kind: "direct", damageElement: "electric", count: 1, stunned: true, critMode: "expected",
    skillRef: { agentSkillId: "xixifu", categoryId: "basic", moveId: "basic_bone_erosion", rowId: "damage", level: 12 },
}
const snakeKissEv = {
    id: "ev-kiss", kind: "direct", damageElement: "electric", count: 1, stunned: true, critMode: "expected",
    skillRef: { agentSkillId: "xixifu", categoryId: "basic", moveId: "basic_snake_kiss", rowId: "damage", level: 12 },
}
const dashBiteEv = {
    id: "ev-dash", kind: "direct", count: 1, stunned: true, critMode: "expected",
    skillRef: { agentSkillId: "xixifu", categoryId: "dodge", moveId: "dash_bite_mark", rowId: "damage", level: 12 },
}
const syntheticPhysEv = {
    id: "ev-phys-neg", kind: "direct", damageElement: "physical", skillMultiplier: 300, count: 1, stunned: true, critMode: "expected",
}

function calc({
    coreSkillLevel = "F",
    cinemaLevel = 0,
    wEngineId = "zzz_wiki_1941",
    drives = [],
    buffs = ["agent:xixifu.corePassive", "agent:xixifu.additionalAbility"],
    runtimeInputs = {},
    event = erodeEv,
}) {
    return calculateInCombatPanel(catalog, {
        agentId: "xixifu",
        coreSkillLevel,
        cinemaLevel,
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

const erFull = [
    { id: "x5", setId: "swing_jazz", partition: 5, rarity: "S", level: 15, maxLevel: 15, mainStat: { stat: "electricDmg", value: 30 }, subStats: [] },
    { id: "x6", setId: "swing_jazz", partition: 6, rarity: "S", level: 15, maxLevel: 15, mainStat: { stat: "energyRegen", value: 60 }, subStats: [] },
]

// 1. Base Energy Regen & Core Passive defIgnore + Erode extra multiplier (+335% on 254.4% = 589.4%)
const bareNoEr = calc({ wEngineId: "zzz_wiki_1553", event: erodeEv })
approx(bareNoEr.outOfCombat.panel.energyRegen, 1.56, "bare core F ER = 1.56")
// ER 1.56 -> floor((1.56 - 1.4)/0.12) = 1 step -> 6 + 1 = 7% electricDefIgnore
approx(bareNoEr.damage.multipliers.defense, 794 / (794 + 952.8 * (1 - 0.07)), "ER 1.56 -> 7% electricDefIgnore")
approx(bareNoEr.damage.multipliers.skill, (254.4 + 335) / 100, "Erode L12 + Core F extra = 589.4%")
// Additional Ability: 40% team + 10% self = +50% critDmg
approx(bareNoEr.inCombat.panel.critDmg, 0.50 + 0.50, "Additional Ability grants +50% critDmg to Xixifu")

// Core F + 140% ER = 3.744 >= 3.68 -> capped 25% electricDefIgnore
const fullErC0 = calc({ drives: erFull, event: erodeEv })
approx(fullErC0.outOfCombat.panel.energyRegen, 3.744, "full ER = 3.744")
approx(fullErC0.damage.multipliers.defense, 794 / (794 + 952.8 * (1 - 0.25)), "C0 full ER -> 25% electricDefIgnore")
// Dash Attack: Bite Mark is natively electric (no damageElement override) -> gets electricDefIgnore, excludes Erode extra mult
const dashRes = calc({ drives: erFull, event: dashBiteEv })
assert.equal(dashRes.damage.events[0].input.damageElement, "electric", "dash_bite_mark must resolve natively as electric")
approx(dashRes.damage.multipliers.resistance, 0.80, "Electric dash uses target electric resistance (20%)")
approx(dashRes.damage.multipliers.defense, 794 / (794 + 952.8 * (1 - 0.25)), "Electric dash receives 25% electricDefIgnore")
approx(dashRes.damage.multipliers.skill, 294.7 / 100, "Electric dash excluded from Erode extra mult")
// Explicit physical direct event must NOT receive electricDefIgnore
const physRes = calc({ drives: erFull, event: syntheticPhysEv })
approx(physRes.damage.multipliers.defense, 794 / (794 + 952.8), "Physical event excluded from electricDefIgnore")

// 2. Cinema 1 coupling: 25% * 1.4 = 35% full, 17.5% half coverage, 0% when corePassive disabled; RES ignore 5% global + 10% Erode-only = 15%
const c1Buffs = ["agent:xixifu.corePassive", "agent:xixifu.additionalAbility", "agent:xixifu.cinema.1"]
const c1Full = calc({ cinemaLevel: 1, drives: erFull, buffs: c1Buffs, event: erodeEv })
approx(c1Full.damage.multipliers.defense, 794 / (794 + 952.8 * (1 - 0.35)), "C1 full ER -> 35% electricDefIgnore")
approx(c1Full.damage.multipliers.resistance, 1 - (0.20 - 0.15), "C1 Erode gets 5% + 10% = 15% electricResIgnore")
const c1Kiss = calc({ cinemaLevel: 1, drives: erFull, buffs: c1Buffs, event: snakeKissEv })
approx(c1Kiss.damage.multipliers.resistance, 1 - (0.20 - 0.05), "C1 Snake Kiss gets only 5% electricResIgnore")
approx(c1Kiss.damage.multipliers.skill, 1009.1 / 100, "Snake Kiss excluded from Erode +335% extra mult")
const c1Half = calc({
    cinemaLevel: 1, drives: erFull, buffs: c1Buffs, event: erodeEv,
    runtimeInputs: { "agent:xixifu.corePassive": { effects: { xixifu_core_electric_def_ignore: { coverage: 0.5 } } } },
})
approx(c1Half.damage.multipliers.defense, 794 / (794 + 952.8 * (1 - 0.175)), "C1 half coverage -> 17.5% electricDefIgnore")
const c1CoreOff = calc({ cinemaLevel: 1, drives: erFull, buffs: ["agent:xixifu.cinema.1"], event: erodeEv })
approx(c1CoreOff.damage.multipliers.defense, 794 / (794 + 952.8), "C1 without corePassive gives 0% defIgnore")
approx(c1CoreOff.damage.multipliers.resistance, 1 - (0.20 - 0.15), "C1 without corePassive keeps 15% electricResIgnore")

// 3. Cinema 2 (35% dmg strictly on Snake Kiss) + Skill Buffs (Erode 18% CR + Ult Veil 5% CD)
const c2Buffs = [...c1Buffs, "agent:xixifu.cinema.2", "agent:xixifu.skill.xixifu_erode_crit_rate", "agent:xixifu.skill.xixifu_ult_cold_blood_veil"]
const c2Kiss = calc({ cinemaLevel: 2, buffs: c2Buffs, event: snakeKissEv })
const c2Erode = calc({ cinemaLevel: 2, buffs: c2Buffs, event: erodeEv })
approx(c2Kiss.damage.multipliers.dmg, 1.35, "C2 35% dmg hits Snake Kiss")
approx(c2Erode.damage.multipliers.dmg, 1.0, "C2 35% dmg excludes Erode")
approx(c2Erode.inCombat.panel.critRate, 0.05 + 0.18, "Erode skill buff adds +18% critRate")
approx(c2Erode.inCombat.panel.critDmg, 0.50 + 0.50 + 0.05, "Ult Cold Blood Veil adds independent +5% critDmg")

// 4. Teammate buffs (Seed carrying Xixifu): FP boundary 1.76 -> 9% defIgnore; C1 *1.4 -> 35% at 3.68; Ult veil +5% CD
const seedWithXixifu = calculateInCombatPanel(catalog, {
    agentId: "seed",
    coreSkillLevel: "F",
    wEngineId: "zzz_wiki_1553",
    driveDiscs: [],
    combatBuffs: {
        activeBuffIds: [
            "xixifu.core_electric_def_ignore",
            "xixifu.additional_toxin_crit_dmg",
            "xixifu.ultimate_cold_blood_veil",
        ],
        runtimeInputs: {
            "xixifu.core_electric_def_ignore": { effects: { xixifu_core_electric_def_ignore: { sourceValue: 1.76 } } },
        },
    },
    damage: {
        agentLevel: 60,
        selectedEventId: "seed-elec",
        events: [{ id: "seed-elec", kind: "direct", damageElement: "electric", skillMultiplier: 1000, count: 1, stunned: true, critMode: "expected" }],
        target,
    },
})
approx(seedWithXixifu.damage.multipliers.defense, 794 / (794 + 952.8 * (1 - 0.09)), "teammate Xixifu at ER=1.76 gives exact 9% (FP tolerance)")
approx(seedWithXixifu.inCombat.panel.critDmg - seedWithXixifu.outOfCombat.panel.critDmg, 0.45, "teammate Xixifu grants 40% + 5% veil = 45% critDmg")
// Micro-threshold precision check around 1.76 and 3.68 ER (1.759995 -> 8%, 1.76 -> 9%, 1.760005 -> 9%, 3.679995 -> 24%, 3.68 -> 25%)
for (const [erVal, expectedDefPct] of [[1.759995, 8], [1.76, 9], [1.760005, 9], [3.679995, 24], [3.68, 25]]) {
    const probe = calculateInCombatPanel(catalog, {
        agentId: "seed",
        coreSkillLevel: "F",
        wEngineId: "zzz_wiki_1553",
        driveDiscs: [],
        combatBuffs: {
            activeBuffIds: ["xixifu.core_electric_def_ignore"],
            runtimeInputs: { "xixifu.core_electric_def_ignore": { effects: { xixifu_core_electric_def_ignore: { sourceValue: erVal } } } },
        },
        damage: {
            agentLevel: 60,
            selectedEventId: "seed-elec",
            events: [{ id: "seed-elec", kind: "direct", damageElement: "electric", skillMultiplier: 1000, count: 1, stunned: true, critMode: "expected" }],
            target,
        },
    })
    approx(probe.damage.multipliers.defense, 794 / (794 + 952.8 * (1 - expectedDefPct / 100)), `Xixifu ER threshold ${erVal} -> ${expectedDefPct}% electricDefIgnore`)
}

// 5. Exact optimizer vs unpruned brute-force across C0, C1, C2, and C6 with independent Slot 6 mainStat x set crossing
const optStore = { version: 1, currentOwnerId: "default", owners: [{ id: "default", label: "Syn" }], imports: [], driveDiscLoadouts: [], driveDiscs: [] }
const slotMains = [null, ["hpFlat", 2200], ["atkFlat", 316], ["defFlat", 184], ["critDmg", 48], ["electricDmg", 30], ["energyRegen", 60]]
let seq = 1
for (let slot = 1; slot <= 5; slot += 1) {
    const sets = slot <= 4 ? ["zzz_wiki_1552", "swing_jazz"] : ["zzz_wiki_1552", "swing_jazz", "woodpecker_electro"]
    for (let v = 0; v < sets.length; v += 1) {
        const [stat, value] = slotMains[slot]
        optStore.driveDiscs.push({
            id: `x-${slot}-${v}`, ownerId: "default", partition: slot, setId: sets[v], rarity: "S", level: 15, maxLevel: 15,
            mainStat: { stat, value },
            subStats: [
                { stat: "critRate", value: 2.4 * (1 + (v % 3)) },
                { stat: "critDmg", value: 4.8 * (1 + ((slot + v) % 3)) },
                { stat: "atkPct", value: 3 * (1 + ((v + 1) % 2)) },
            ].filter(s => s.stat !== stat),
            source: { type: "test", sequence: seq++ },
        })
    }
}
// Slot 6 crosses BOTH energyRegen and atkPct independently across Dawn's Bloom, Swing Jazz, and Woodpecker
for (const [stat, value] of [["energyRegen", 60], ["atkPct", 30]]) {
    for (const [setIdx, setId] of ["zzz_wiki_1552", "swing_jazz", "woodpecker_electro"].entries()) {
        optStore.driveDiscs.push({
            id: `x-6-${stat}-${setIdx}`, ownerId: "default", partition: 6, setId, rarity: "S", level: 15, maxLevel: 15,
            mainStat: { stat, value },
            subStats: [
                { stat: "critRate", value: 4.8 + setIdx * 2.4 },
                { stat: "critDmg", value: 9.6 + (stat === "atkPct" ? 4.8 : 9.6) },
            ],
            source: { type: "test", sequence: seq++ },
        })
    }
}

let totalPruned = 0
for (const cinemaLevel of [0, 1, 2, 6]) {
    const defDamage = resolveDefaultCalculationConfig(agent.defaultCalculationConfig, cinemaLevel, 0)
    const activeBuffIds = [
        "agent:xixifu.corePassive",
        "agent:xixifu.additionalAbility",
        "agent:xixifu.skill.xixifu_erode_crit_rate",
        "agent:xixifu.skill.xixifu_ult_cold_blood_veil",
        "wEngine:zzz_wiki_1941.self",
        ...(cinemaLevel >= 1 ? ["agent:xixifu.cinema.1"] : []),
        ...(cinemaLevel >= 2 ? ["agent:xixifu.cinema.2"] : []),
    ]
    const optInput = {
        agentId: "xixifu",
        coreSkillLevel: "F",
        cinemaLevel,
        wEngineId: "zzz_wiki_1941",
        wEngineModificationLevel: 1,
        driveDiscs: [],
        combatBuffs: { activeBuffIds },
        damage: { agentLevel: 60, ...defDamage, target },
        settings: {
            fourPieceSetId: "zzz_wiki_1552",
            twoPieceSetId: "",
            mainStatLimits: { 4: ["critDmg"], 5: ["electricDmg"], 6: ["energyRegen", "atkPct"] },
            objective: "damage",
            topN: 10,
            disableParallel: true,
        },
    }
    const exact = optimizeDriveDiscs(catalog, optStore, { ...optInput, settings: { ...optInput.settings, algorithm: "exact-super-bound" } })
    const brute = optimizeDriveDiscs(catalog, optStore, { ...optInput, settings: { ...optInput.settings, algorithm: "exact-legacy", enableUpperBoundPruning: false } })
    assert.equal(exact.metrics.strictExact, true, `Xixifu C${cinemaLevel} strictExact`)
    assert.equal(exact.results.length, 10, `Xixifu C${cinemaLevel} full Top-10`)
    totalPruned += exact.metrics.prunedBySuperBound ?? 0
    assert.deepEqual(
        exact.results.map(r => r.driveDiscs.map(d => d.id).join(",")),
        brute.results.map(r => r.driveDiscs.map(d => d.id).join(",")),
        `Xixifu C${cinemaLevel} Top-10 exact vs brute`,
    )
    exact.results.forEach((entry, idx) => {
        approx(entry.score, brute.results[idx].score, `Xixifu C${cinemaLevel} rank ${idx + 1} score`)
        const fullRank = calculateInCombatPanel(catalog, {
            ...optInput,
            driveDiscs: entry.driveDiscs,
            combatBuffs: { activeBuffIds: [...activeBuffIds, "driveDisc4pc:zzz_wiki_1552.self"] },
        })
        approx(fullRank.damage.totalFinalDamage, entry.score, `Xixifu C${cinemaLevel} rank ${idx + 1} full-result oracle`)
    })

    if (cinemaLevel === 1) {
        const nodeWorker = await optimizeDriveDiscsAsync(catalog, optStore, {
            ...optInput,
            settings: { ...optInput.settings, disableParallel: false, algorithm: "exact-super-bound-parallel", workerCount: 2 },
        })
        assert.deepEqual(
            nodeWorker.results.map(r => r.driveDiscs.map(d => d.id).join(",")),
            brute.results.map(r => r.driveDiscs.map(d => d.id).join(",")),
            "Xixifu C1 Node worker Top-10 parity",
        )
        const browserRuntime = createDriveDiscOptimizerRuntime({ yieldControl: () => Promise.resolve() })
        const browserRes = await browserRuntime.optimizeDriveDiscsAsync(catalog, optStore, optInput, { chunkSize: 16, yieldIntervalMs: 0, progressIntervalMs: 0 })
        assert.deepEqual(
            browserRes.results.map(r => r.driveDiscs.map(d => d.id).join(",")),
            brute.results.map(r => r.driveDiscs.map(d => d.id).join(",")),
            "Xixifu C1 browser runtime Top-10 parity",
        )
    }

    const best = exact.results[0]
    const bestInput = {
        ...optInput,
        driveDiscs: best.driveDiscs,
        combatBuffs: { activeBuffIds: [...activeBuffIds, "driveDisc4pc:zzz_wiki_1552.self"] },
    }
    const full = calculateInCombatPanel(catalog, bestInput)
    const prepared = createInCombatPanelCalculator(catalog, bestInput)
    const statTotals = new Map()
    const setCounts = new Map()
    for (const d of best.driveDiscs) {
        statTotals.set(d.mainStat.stat, (statTotals.get(d.mainStat.stat) ?? 0) + Number(d.mainStat.value))
        for (const s of d.subStats) statTotals.set(s.stat, (statTotals.get(s.stat) ?? 0) + Number(s.value))
        setCounts.set(d.setId, (setCounts.get(d.setId) ?? 0) + 1)
    }
    const statIds = [...statTotals.keys()]
    const statValues = Float64Array.from(statIds, k => statTotals.get(k))
    const setIds = [...setCounts.keys()]
    const setIndexById = new Map(setIds.map((id, i) => [id, i]))
    const setCountValues = Int16Array.from(setIds, id => setCounts.get(id))
    const dense = prepared.compileDensePanelScoreTarget({ statIds, setIds, setIndexById })
    const fixed = dense.compileForSetCounts(setCountValues)
    approx(full.damage.totalFinalDamage, best.score, `Xixifu C${cinemaLevel} full vs opt`)
    approx(dense.scoreDense(statValues, setCountValues).finalDamage, best.score, `Xixifu C${cinemaLevel} dense vs opt`)
    approx(fixed.scoreObjectiveScalar(statValues).finalDamage, best.score, `Xixifu C${cinemaLevel} scoreObjectiveScalar vs opt`)
    approx(fixed.scoreCombinedScalar(statValues).finalDamage, best.score, `Xixifu C${cinemaLevel} scoreCombinedScalar vs opt`)
}
assert.ok(totalPruned > 0, `Xixifu optimizer must actively prune combinations (got ${totalPruned})`)

// 6. Subtree upper-bound soundness check across randomized energyRegen/crit/atk trees
{
    const defDamage = resolveDefaultCalculationConfig(agent.defaultCalculationConfig, 1, 0)
    const req = {
        agentId: "xixifu",
        coreSkillLevel: "F",
        cinemaLevel: 1,
        wEngineId: "zzz_wiki_1941",
        wEngineModificationLevel: 1,
        driveDiscs: [],
        combatBuffs: { activeBuffIds: ["agent:xixifu.corePassive", "agent:xixifu.additionalAbility", "agent:xixifu.cinema.1", "agent:xixifu.skill.xixifu_erode_crit_rate", "agent:xixifu.skill.xixifu_ult_cold_blood_veil", "wEngine:zzz_wiki_1941.self"] },
        damage: { agentLevel: 60, ...defDamage, target },
    }
    const prep = createInCombatPanelCalculator(catalog, req)
    const ids = ["energyRegen", "atkPct", "critRate", "critDmg"]
    const fixed = prep.compileDensePanelScoreTarget({ statIds: ids }).compileForSetCounts([])
    for (let seed = 1; seed <= 8; seed += 1) {
        let state = seed * 131
        const rand = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32)
        const slots = Array.from({ length: 6 }, (_, s) => Array.from({ length: 2 }, () => [s === 5 ? (rand() > 0.5 ? 60 : 0) : 0, rand() * 15, rand() * 12, rand() * 24]))
        const suffix = Array.from({ length: 7 }, () => [0, 0, 0, 0])
        for (let i = 5; i >= 0; i -= 1) suffix[i] = ids.map((_, j) => suffix[i + 1][j] + Math.max(...slots[i].map(v => v[j])))
        function walk(depth, vals) {
            if (depth === 6) return prep.scoreOnlyFromSummaryLegacy(new Map(ids.map((id, i) => [id, vals[i]])), new Map()).finalDamage
            const bound = fixed.scoreCombinedScalar(vals, null, suffix[depth]).finalDamage
            const max = Math.max(...slots[depth].map(opt => walk(depth + 1, vals.map((v, i) => v + opt[i]))))
            assert.ok(bound + 1e-6 >= max, `Xixifu subtree bound seed ${seed} depth ${depth}: ${bound} < ${max}`)
            return max
        }
        walk(0, [0, 0, 0, 0])
    }
}

console.log(`xixifu damage tests passed (pruned ${totalPruned} combinations)`)
