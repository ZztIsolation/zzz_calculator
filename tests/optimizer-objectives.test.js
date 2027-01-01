import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { loadCalculatorContext, calculateInCombatPanel } from "../backend/calculator.js"
import { createInCombatPanelCalculator } from "../core/calculator-core.js"
import { characterInput, characterStore } from "./fixtures/pr81-characters.js"
import { promeiaOptimizerInput, promeiaOptimizerStore } from "./fixtures/promeia-optimizer.js"
import { optimizeDriveDiscs, optimizeDriveDiscsAsync } from "../backend/driveDiscOptimizer.js"
import { createDriveDiscOptimizerRuntime } from "../core/driveDiscOptimizer-core.js"
import {
    defaultObjectiveModeForAgent,
    recommendedPrioritiesForAgent,
    resolveOptimizationPriorities,
    findUnresolvedPriorityRules,
    resolveMechanismCapTarget,
    listMechanismCapCandidates,
    evaluateObjectiveProgress,
    normalizeOptimizationPriorities,
    normalizePriorityTargetValue,
    sameOptimizationPriorities,
    buildRankingFromPanel,
    rankingVectorLength,
} from "../core/optimizer-objectives.js"
import { compareTopResult, rankingScore, compareUpperBoundScalar } from "../core/optimizer-ranking.js"
import { sharedMechanismCatalogReferenceIssues } from "../core/sharedMechanism.js"
import { validateMaintenanceItem } from "../core/maintenanceValidation.js"
import { cleanMaintenanceItem } from "../backend/server.js"

const root = fileURLToPath(new URL("../", import.meta.url))
const catalog = await loadCalculatorContext(root)
const robin = catalog.agentsMap.get("robin")

assert.ok(robin, "robin exists in catalog")
assert.equal(defaultObjectiveModeForAgent(robin), "priority", "robin defaults to priority objective mode")
assert.deepEqual(
    recommendedPrioritiesForAgent(robin),
    [
        { type: "reach", stat: "hp", value: 26000 },
        { type: "maximize", stat: "energyRegen" },
        { type: "output" },
    ],
    "robin recommended priorities match HP 26000 -> energyRegen -> output",
)

// Build synthetic 12-combination Robin store:
// 2 discs on slot 6 (one HP% for higher HP/damage, one energyRegen for higher ER),
// 3 discs on slot 4 (critDmg / critRate / hpPct), 2 discs on slot 5 (hpPct / etherDmg).
function makeDisc(id, partition, setId, mainStat, subStats, seq) {
    return {
        id,
        ownerId: "default",
        partition,
        setId,
        rarity: "S",
        level: 15,
        maxLevel: 15,
        mainStat,
        subStats,
        source: { type: "manual", sequence: seq },
    }
}

const robinStore = {
    version: 1,
    currentOwnerId: "default",
    owners: [{ id: "default", label: "测试账号" }],
    imports: [],
    driveDiscLoadouts: [],
    driveDiscs: [
        makeDisc("d1-a", 1, "zzz_wiki_1907", { stat: "hpFlat", value: 2200 }, [
            { stat: "hpPct", value: 12 }, { stat: "critRate", value: 7.2 }, { stat: "critDmg", value: 9.6 }, { stat: "hpFlat", value: 224 },
        ], 1),
        makeDisc("d2-a", 2, "zzz_wiki_1907", { stat: "atkFlat", value: 316 }, [
            { stat: "hpPct", value: 12 }, { stat: "critRate", value: 4.8 }, { stat: "critDmg", value: 14.4 }, { stat: "hpFlat", value: 224 },
        ], 2),
        makeDisc("d3-a", 3, "zzz_wiki_1907", { stat: "defFlat", value: 184 }, [
            { stat: "hpPct", value: 12 }, { stat: "critRate", value: 7.2 }, { stat: "critDmg", value: 9.6 }, { stat: "hpFlat", value: 224 },
        ], 3),
        makeDisc("d4-hp", 4, "yunkui_tales", { stat: "hpPct", value: 30 }, [
            { stat: "critRate", value: 7.2 }, { stat: "critDmg", value: 14.4 }, { stat: "hpFlat", value: 112 }, { stat: "atkPct", value: 3 },
        ], 4),
        makeDisc("d4-cd", 4, "yunkui_tales", { stat: "critDmg", value: 48 }, [
            { stat: "hpPct", value: 12 }, { stat: "critRate", value: 7.2 }, { stat: "hpFlat", value: 224 }, { stat: "atkPct", value: 3 },
        ], 5),
        makeDisc("d4-cr", 4, "yunkui_tales", { stat: "critRate", value: 24 }, [
            { stat: "hpPct", value: 9 }, { stat: "critDmg", value: 14.4 }, { stat: "hpFlat", value: 224 }, { stat: "atkPct", value: 3 },
        ], 6),
        makeDisc("d5-hp", 5, "yunkui_tales", { stat: "hpPct", value: 30 }, [
            { stat: "critRate", value: 7.2 }, { stat: "critDmg", value: 14.4 }, { stat: "hpFlat", value: 224 }, { stat: "atkPct", value: 3 },
        ], 7),
        makeDisc("d5-eth", 5, "yunkui_tales", { stat: "etherDmg", value: 30 }, [
            { stat: "hpPct", value: 12 }, { stat: "critRate", value: 7.2 }, { stat: "critDmg", value: 9.6 }, { stat: "hpFlat", value: 224 },
        ], 8),
        makeDisc("d6-er-1", 6, "zzz_wiki_1907", { stat: "energyRegen", value: 60 }, [
            { stat: "hpPct", value: 15 }, { stat: "critRate", value: 7.2 }, { stat: "critDmg", value: 9.6 }, { stat: "hpFlat", value: 112 },
        ], 9),
        makeDisc("d6-er-2", 6, "zzz_wiki_1907", { stat: "energyRegen", value: 60 }, [
            { stat: "hpPct", value: 15 }, { stat: "critRate", value: 4.8 }, { stat: "critDmg", value: 9.6 }, { stat: "hpFlat", value: 112 },
        ], 10),
        makeDisc("d6-hp-1", 6, "zzz_wiki_1907", { stat: "hpPct", value: 30 }, [
            { stat: "critRate", value: 9.6 }, { stat: "critDmg", value: 19.2 }, { stat: "atkPct", value: 6 }, { stat: "hpFlat", value: 112 },
        ], 11),
        makeDisc("d6-hp-2", 6, "zzz_wiki_1907", { stat: "hpPct", value: 30 }, [
            { stat: "critRate", value: 7.2 }, { stat: "critDmg", value: 19.2 }, { stat: "atkPct", value: 6 }, { stat: "hpFlat", value: 112 },
        ], 12),
        // Extra 2pc swing_jazz discs to test multi-combination & higher ER (2.16/s)
        makeDisc("d4-sj", 4, "swing_jazz", { stat: "hpPct", value: 30 }, [
            { stat: "hpPct", value: 0 }, { stat: "critRate", value: 4.8 }, { stat: "critDmg", value: 9.6 }, { stat: "hpFlat", value: 112 },
        ], 13),
        makeDisc("d5-sj", 5, "swing_jazz", { stat: "hpPct", value: 30 }, [
            { stat: "critRate", value: 4.8 }, { stat: "critDmg", value: 9.6 }, { stat: "hpFlat", value: 112 }, { stat: "atkPct", value: 3 },
        ], 14),
    ],
}

const baseInput = {
    ownerId: "default",
    agentId: "robin",
    coreSkillLevel: "F",
    cinemaLevel: 0,
    wEngineId: "zzz_wiki_2333",
    wEngineModificationLevel: 1,
    combatBuffs: {
        activeBuffIds: ["agent:robin.corePassive", "agent:robin.skill.guardian_aria", "agent:robin.skill.guardian_aria_beat"],
    },
    damage: {
        mode: "single",
        events: [
            {
                id: "robin_stun_ultimate",
                kind: "direct",
                count: 1,
                stunned: true,
                critMode: "expected",
                skillRef: {
                    agentSkillId: "robin",
                    categoryId: "chain",
                    moveId: "ultimate_starlight_concerto",
                    rowId: "damage",
                },
            },
        ],
    },
    settings: {
        fourPieceSetIds: ["zzz_wiki_1907"],
        twoPieceSetIds: [],
        mainStatLimits: { "4": [], "5": [], "6": [] },
        minimums: {},
    },
}

// 1. Damage mode puts highest damage (non-ER 6th slot) first
const damageRes = optimizeDriveDiscs(catalog, robinStore, {
    ...baseInput,
    settings: { ...baseInput.settings, objectiveMode: "damage" },
})
assert.ok(damageRes.results.length === 10, "damage mode returns 10 results")
const damageTopOut = damageRes.results[0].data.outOfCombat.panel
assert.ok(damageTopOut.energyRegen < 1.5, `damage mode top pick skips ER slot 6 (got ${damageTopOut.energyRegen})`)

// 2. Priority mode (HP 26000 -> ER max -> output) puts ER >= 1.92 & HP >= 26000 ahead of higher-damage builds
const priorityExact = optimizeDriveDiscs(catalog, robinStore, {
    ...baseInput,
    settings: {
        ...baseInput.settings,
        objectiveMode: "priority",
        optimizationPriorities: recommendedPrioritiesForAgent(robin),
        algorithm: "exact-super-bound",
        enableUpperBoundPruning: true,
    },
})
const priorityNoPrune = optimizeDriveDiscs(catalog, robinStore, {
    ...baseInput,
    settings: {
        ...baseInput.settings,
        objectiveMode: "priority",
        optimizationPriorities: recommendedPrioritiesForAgent(robin),
        algorithm: "exact-super-bound",
        enableUpperBoundPruning: false,
    },
})
const priorityLegacy = optimizeDriveDiscs(catalog, robinStore, {
    ...baseInput,
    settings: {
        ...baseInput.settings,
        objectiveMode: "priority",
        optimizationPriorities: recommendedPrioritiesForAgent(robin),
        algorithm: "exact-legacy",
        enableUpperBoundPruning: false,
    },
})
const priorityBrowserRuntime = await createDriveDiscOptimizerRuntime().optimizeDriveDiscsAsync(catalog, robinStore, {
    ...baseInput,
    settings: {
        ...baseInput.settings,
        objectiveMode: "priority",
        optimizationPriorities: recommendedPrioritiesForAgent(robin),
        algorithm: "exact-super-bound",
    },
})
const priorityParallel = await optimizeDriveDiscsAsync(catalog, robinStore, {
    ...baseInput,
    settings: {
        ...baseInput.settings,
        objectiveMode: "priority",
        optimizationPriorities: recommendedPrioritiesForAgent(robin),
        algorithm: "exact-super-bound-parallel",
        workerCount: 2,
    },
})

const sigOf = res => res.results.map(r => ({
    rank: r.rank,
    ids: r.driveDiscs.map(d => d.id),
    score: r.score,
    objectiveValues: r.objectiveValues ? { ...r.objectiveValues } : null,
    rankingValues: Array.isArray(r.rankingValues) ? [...r.rankingValues] : null,
}))

function assertSigClose(actual, expected, label) {
    assert.equal(actual.length, expected.length, `${label}: result count`)
    const floatClose = (a, b, field) => {
        assert.equal(typeof a, typeof b, `${label} ${field}: type`)
        if (typeof a === "number") {
            const tol = Math.max(1e-12, Math.abs(b) * 1e-14)
            assert.ok(
                a === b || (Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= tol),
                `${label} ${field}: expected ${b}, got ${a} (diff=${Math.abs(a - b)}, tol=${tol})`,
            )
        } else {
            assert.deepEqual(a, b, `${label} ${field}`)
        }
    }
    for (let i = 0; i < expected.length; i += 1) {
        const a = actual[i]
        const e = expected[i]
        assert.equal(a.rank, e.rank, `${label}[${i}].rank`)
        assert.deepEqual(a.ids, e.ids, `${label}[${i}].ids`)
        floatClose(a.score, e.score, `[${i}].score`)
        if (e.objectiveValues === null) {
            assert.equal(a.objectiveValues, null, `${label}[${i}].objectiveValues`)
        } else {
            assert.deepEqual(Object.keys(a.objectiveValues ?? {}).sort(), Object.keys(e.objectiveValues).sort(), `${label}[${i}].objectiveValues keys`)
            for (const [key, val] of Object.entries(e.objectiveValues)) {
                floatClose(a.objectiveValues[key], val, `[${i}].objectiveValues.${key}`)
            }
        }
        if (e.rankingValues === null) {
            assert.equal(a.rankingValues, null, `${label}[${i}].rankingValues`)
        } else {
            assert.equal(a.rankingValues?.length, e.rankingValues.length, `${label}[${i}].rankingValues.length`)
            for (let j = 0; j < e.rankingValues.length; j += 1) {
                floatClose(a.rankingValues[j], e.rankingValues[j], `[${i}].rankingValues[${j}]`)
            }
        }
    }
}

assertSigClose(sigOf(priorityExact), sigOf(priorityNoPrune), "pruned super-bound matches unpruned exact")
assertSigClose(sigOf(priorityExact), sigOf(priorityLegacy), "super-bound matches legacy brute-force")
assertSigClose(sigOf(priorityBrowserRuntime), sigOf(priorityExact), "browser runtime matches sync exact")
assertSigClose(sigOf(priorityParallel), sigOf(priorityExact), "node parallel worker matches sync exact")

const top1 = priorityExact.results[0]
assert.ok(top1.objectiveValues.hp >= 26000, `top1 meets HP 26000 (got ${top1.objectiveValues.hp})`)
assert.ok(top1.objectiveValues.energyRegen >= 1.9, `top1 maximizes ER (got ${top1.objectiveValues.energyRegen})`)
assert.ok(damageRes.results[0].score > top1.score, "damage mode top1 deals higher raw damage than support top1, proving priority ranking works")

// Verify strict monotonicity of compareTopResult on returned rows
for (let i = 1; i < priorityExact.results.length; i++) {
    assert.ok(compareTopResult(priorityExact.results[i - 1], priorityExact.results[i]) <= 0, `rank ${i} <= rank ${i + 1}`)
}

// 3. All builds fail an unreachable HP target (e.g. 99999) -> still returns closest HP builds instead of empty!
const unmetRes = optimizeDriveDiscs(catalog, robinStore, {
    ...baseInput,
    settings: {
        ...baseInput.settings,
        objectiveMode: "priority",
        optimizationPriorities: [
            { type: "reach", stat: "hp", value: 99999 },
            { type: "maximize", stat: "energyRegen" },
            { type: "output" },
        ],
    },
})
const unmetNoPrune = optimizeDriveDiscs(catalog, robinStore, {
    ...baseInput,
    settings: {
        ...baseInput.settings,
        objectiveMode: "priority",
        optimizationPriorities: [
            { type: "reach", stat: "hp", value: 99999 },
            { type: "maximize", stat: "energyRegen" },
            { type: "output" },
        ],
        enableUpperBoundPruning: false,
    },
})
assert.ok(unmetRes.results.length === 10, "unmet soft reach still returns Top 10 closest builds")
assertSigClose(sigOf(unmetRes), sigOf(unmetNoPrune), "unmet soft reach pruned matches unpruned")
assert.ok(unmetRes.results[0].objectiveValues.hp >= unmetRes.results[9].objectiveValues.hp, "sorted by highest HP when all unmet")

// 4. Same stat reach + later maximize (4-level Robin shield build: reach HP 26000 -> ER max -> HP max -> output)
const fourLevel = normalizeOptimizationPriorities([
    { type: "reach", stat: "hp", value: 26000 },
    { type: "maximize", stat: "energyRegen" },
    { type: "maximize", stat: "hp" },
    { type: "output" },
], { agent: robin })
assert.equal(fourLevel.length, 4, "allows reach then later maximize on same stat")
const fourLevelRes = optimizeDriveDiscs(catalog, robinStore, {
    ...baseInput,
    settings: { ...baseInput.settings, objectiveMode: "priority", optimizationPriorities: fourLevel },
})
const fourLevelNoPrune = optimizeDriveDiscs(catalog, robinStore, {
    ...baseInput,
    settings: { ...baseInput.settings, objectiveMode: "priority", optimizationPriorities: fourLevel, enableUpperBoundPruning: false },
})
assertSigClose(sigOf(fourLevelRes), sigOf(fourLevelNoPrune), "4-level pruned matches unpruned")

// 5. evaluateObjectiveProgress identifies exact first difference
const resolved = resolveOptimizationPriorities(recommendedPrioritiesForAgent(robin), { agent: robin })
const topProgress = evaluateObjectiveProgress(resolved, top1.data.outOfCombat.panel, top1.score, top1)
assert.equal(topProgress.allReached, true)
assert.equal(topProgress.firstDiff, null)

const lowerErScheme = priorityExact.results.find(item =>
    item.objectiveValues.hp >= 26000 && item.objectiveValues.energyRegen < top1.objectiveValues.energyRegen,
)
assert.ok(lowerErScheme, "synthetic pool includes an HP-met build with lower energyRegen")
const behindProgress = evaluateObjectiveProgress(resolved, lowerErScheme.data.outOfCombat.panel, lowerErScheme.score, top1)
assert.equal(behindProgress.allReached, true)
assert.equal(behindProgress.firstDiff?.stat, "energyRegen", "firstDiff identifies energyRegen gap vs top1")
assert.ok(behindProgress.firstDiff.diff < 0)

const unmetScheme = priorityExact.results.find(item => item.objectiveValues.hp < 26000)
if (unmetScheme) {
    const unmetProgress = evaluateObjectiveProgress(resolved, unmetScheme.data.outOfCombat.panel, unmetScheme.score, top1)
    assert.equal(unmetProgress.allReached, false)
    assert.equal(unmetProgress.firstDiff?.stat, "hp")
    assert.ok(unmetProgress.firstUnmet && unmetProgress.firstUnmet.gap > 0)
}

// 6. defaultObjectiveMode decoupling (e.g. damage-default agent with optional priority template)
const decoupledAgent = {
    id: "test_subdps",
    specialty: "anomaly",
    preferredDriveDiscs: {
        defaultObjectiveMode: "damage",
        optimizationPriorities: [
            { type: "reach", stat: "energyRegen", value: 2.88 },
            { type: "output" },
        ],
    },
}
assert.equal(defaultObjectiveModeForAgent(decoupledAgent), "damage", "explicit defaultObjectiveMode=damage wins over template")
assert.equal(recommendedPrioritiesForAgent(decoupledAgent).length, 2, "template priorities remain available when switching mode")

// 7. Lucy dynamic mechanismCap (special skill level 12 -> 2266, 14 -> 2083, 16 -> 1923)
const lucy = catalog.agentsMap.get("lucy")
assert.ok(lucy, "lucy exists in catalog")
assert.equal(defaultObjectiveModeForAgent(lucy), "priority", "lucy defaults to priority objective mode")
const lucyRec = recommendedPrioritiesForAgent(lucy)
assert.deepEqual(lucyRec, [
    { type: "reach", stat: "atk", targetSource: { kind: "mechanismCap", mechanismId: "cheer_on" } },
    { type: "maximize", stat: "energyRegen" },
    { type: "output" },
])
assert.equal(sameOptimizationPriorities(lucyRec, [
    { type: "reach", stat: "atk", targetSource: { kind: "mechanismCap", mechanismId: "cheer_on" } },
    { type: "maximize", stat: "energyRegen" },
    { type: "output" },
]), true)
assert.equal(sameOptimizationPriorities(lucyRec, [
    { type: "reach", stat: "atk", value: 2266 },
    { type: "maximize", stat: "energyRegen" },
    { type: "output" },
]), false, "dynamic mechanismCap differs from fixed value")

for (const [specialLevel, expectedAtk] of [[12, 2266], [14, 2083], [16, 1923]]) {
    const cap = resolveMechanismCapTarget(lucy, { kind: "mechanismCap", mechanismId: "cheer_on" }, {
        skillLevelsByCategory: { special: specialLevel },
    })
    assert.equal(cap?.value, expectedAtk, `lucy special lv${specialLevel} cheer_on cap should be ${expectedAtk}`)
    const resolvedLucy = resolveOptimizationPriorities(lucyRec, {
        agent: lucy,
        skillLevelsByCategory: { special: specialLevel },
    })
    assert.equal(resolvedLucy[0].value, expectedAtk)
    assert.equal(resolvedLucy[0].targetValue, expectedAtk)
    assert.equal(resolvedLucy[0].dynamic, true)
    assert.equal(resolvedLucy[0].mechanismName, "加油！")
}

// Synthetic Lucy store (60F + zzz_wiki_486 baseAtk=1282):
// l6-er gives 2021 ATK (meets lv16 1923, misses lv12 2266),
// l6-atk gives 2367 ATK (meets lv12 2266, lower ER).
const lucyStore = {
    version: 1,
    currentOwnerId: "default",
    owners: [{ id: "default", label: "测试账号" }],
    imports: [],
    driveDiscLoadouts: [],
    driveDiscs: [
        makeDisc("l1", 1, "moonlight_lullaby", { stat: "hpFlat", value: 2200 }, [
            { stat: "critRate", value: 4.8 }, { stat: "critDmg", value: 9.6 }, { stat: "hpFlat", value: 112 }, { stat: "defFlat", value: 15 },
        ], 1),
        makeDisc("l2", 2, "moonlight_lullaby", { stat: "atkFlat", value: 316 }, [
            { stat: "critRate", value: 4.8 }, { stat: "critDmg", value: 9.6 }, { stat: "hpFlat", value: 112 }, { stat: "defFlat", value: 15 },
        ], 2),
        makeDisc("l3", 3, "moonlight_lullaby", { stat: "defFlat", value: 184 }, [
            { stat: "critRate", value: 4.8 }, { stat: "critDmg", value: 9.6 }, { stat: "hpFlat", value: 112 }, { stat: "defFlat", value: 15 },
        ], 3),
        makeDisc("l4-cr", 4, "swing_jazz", { stat: "critRate", value: 24 }, [
            { stat: "critDmg", value: 9.6 }, { stat: "hpFlat", value: 112 }, { stat: "defFlat", value: 15 }, { stat: "penFlat", value: 9 },
        ], 4),
        makeDisc("l5-atk", 5, "swing_jazz", { stat: "atkPct", value: 30 }, [
            { stat: "critRate", value: 4.8 }, { stat: "critDmg", value: 9.6 }, { stat: "hpFlat", value: 112 }, { stat: "defFlat", value: 15 },
        ], 5),
        makeDisc("l6-er", 6, "moonlight_lullaby", { stat: "energyRegen", value: 60 }, [
            { stat: "atkPct", value: 3 }, { stat: "critRate", value: 4.8 }, { stat: "critDmg", value: 9.6 }, { stat: "hpFlat", value: 112 },
        ], 6),
        makeDisc("l6-atk", 6, "moonlight_lullaby", { stat: "atkPct", value: 30 }, [
            { stat: "critRate", value: 7.2 }, { stat: "critDmg", value: 14.4 }, { stat: "hpFlat", value: 112 }, { stat: "defFlat", value: 15 },
        ], 7),
    ],
}
const lucyBaseInput = {
    ownerId: "default",
    agentId: "lucy",
    coreSkillLevel: "F",
    cinemaLevel: 6,
    wEngineId: "zzz_wiki_486",
    wEngineModificationLevel: 1,
    combatBuffs: {
        activeBuffIds: ["agent:lucy.skill.cheer_on"],
    },
    damage: {
        mode: "single",
        skillLevelsByCategory: { special: 12 },
        events: [
            {
                id: "lucy_ult",
                kind: "direct",
                count: 1,
                stunned: true,
                critMode: "expected",
                skillRef: {
                    agentSkillId: "lucy",
                    categoryId: "chain",
                    moveId: "ultimate_walk_off_home_run",
                    rowId: "damage",
                },
            },
        ],
    },
    settings: {
        objectiveMode: "priority",
        optimizationPriorities: lucyRec,
        fourPieceSetIds: ["moonlight_lullaby"],
        twoPieceSetIds: [],
        mainStatLimits: { "4": ["critRate", "atkPct"], "5": ["atkPct"], "6": ["energyRegen", "atkPct"] },
        minimums: {},
    },
}
const lucyLv12Res = optimizeDriveDiscs(catalog, lucyStore, lucyBaseInput)
const lucyLv16Res = optimizeDriveDiscs(catalog, lucyStore, {
    ...lucyBaseInput,
    damage: { ...lucyBaseInput.damage, skillLevelsByCategory: { special: 16 } },
})
const lucyLv16NoPrune = optimizeDriveDiscs(catalog, lucyStore, {
    ...lucyBaseInput,
    damage: { ...lucyBaseInput.damage, skillLevelsByCategory: { special: 16 } },
    settings: { ...lucyBaseInput.settings, enableUpperBoundPruning: false },
})
assertSigClose(sigOf(lucyLv16Res), sigOf(lucyLv16NoPrune), "lucy lv16 pruned matches unpruned")
assert.ok(lucyLv12Res.results[0].driveDiscs.some(d => d.id === "l6-atk"), "lucy lv12 picks ATK slot 6 to reach 2266")
assert.ok(lucyLv12Res.results[0].objectiveValues.atk >= 2266, `lucy lv12 top1 atk >= 2266 (got ${lucyLv12Res.results[0].objectiveValues.atk})`)
assert.ok(lucyLv16Res.results[0].driveDiscs.some(d => d.id === "l6-er"), "lucy lv16 unlocks ER slot 6 because 1923 threshold is already met")
assert.ok(lucyLv16Res.results[0].objectiveValues.atk >= 1923 && lucyLv16Res.results[0].objectiveValues.atk < 2266,
    `lucy lv16 top1 atk in [1923, 2266) (got ${lucyLv16Res.results[0].objectiveValues.atk})`)

// 8. Yaojiayin dynamic mechanismCap (core skill + C2 buff toggle)
const yaojiayin = catalog.agentsMap.get("yaojiayin")
assert.ok(yaojiayin, "yaojiayin exists in catalog")
assert.equal(defaultObjectiveModeForAgent(yaojiayin), "priority", "yaojiayin defaults to priority objective mode")
const yaoRec = recommendedPrioritiesForAgent(yaojiayin)
assert.deepEqual(yaoRec, [
    { type: "reach", stat: "atk", targetSource: { kind: "mechanismCap", mechanismId: "core_andante_atk" } },
    { type: "maximize", stat: "energyRegen" },
    { type: "output" },
])
assert.equal(resolveOptimizationPriorities(yaoRec, { agent: yaojiayin, coreSkillLevel: "A", cinemaLevel: 0 })[0].value, 5000, "yaojiayin core A C0 -> 5000")
assert.equal(resolveOptimizationPriorities(yaoRec, { agent: yaojiayin, coreSkillLevel: "F", cinemaLevel: 0 })[0].value, 3429, "yaojiayin core F C0 -> 3429")
assert.equal(resolveOptimizationPriorities(yaoRec, { agent: yaojiayin, coreSkillLevel: "F", cinemaLevel: 2 })[0].value, 2963, "yaojiayin core F C2 -> 2963")
assert.equal(resolveOptimizationPriorities(yaoRec, {
    agent: yaojiayin,
    coreSkillLevel: "F",
    cinemaLevel: 2,
    activeBuffIds: ["agent:yaojiayin.corePassive"],
})[0].value, 3429, "yaojiayin C2 unchecked in activeBuffIds falls back to 3429")
assert.equal(resolveOptimizationPriorities(yaoRec, {
    agent: yaojiayin,
    coreSkillLevel: "F",
    cinemaLevel: 2,
    activeBuffIds: ["agent:yaojiayin.corePassive", "agent:yaojiayin.cinema.2"],
})[0].value, 2963, "yaojiayin C2 checked in activeBuffIds resolves to 2963")

// Synthetic Yaojiayin store:
// ER slot 6 hits ~3172 ATK (meets C2 2963, misses C0 3429); ATK slot 6 hits ~3600 ATK (meets C0 3429).
const yaoStore = {
    version: 1,
    currentOwnerId: "default",
    owners: [{ id: "default", label: "测试账号" }],
    imports: [],
    driveDiscLoadouts: [],
    driveDiscs: [
        makeDisc("y1", 1, "moonlight_lullaby", { stat: "hpFlat", value: 2200 }, [
            { stat: "critRate", value: 4.8 }, { stat: "critDmg", value: 9.6 }, { stat: "hpFlat", value: 112 }, { stat: "defFlat", value: 15 },
        ], 1),
        makeDisc("y2", 2, "moonlight_lullaby", { stat: "atkFlat", value: 316 }, [
            { stat: "critRate", value: 4.8 }, { stat: "critDmg", value: 9.6 }, { stat: "hpFlat", value: 112 }, { stat: "defFlat", value: 15 },
        ], 2),
        makeDisc("y3", 3, "moonlight_lullaby", { stat: "defFlat", value: 184 }, [
            { stat: "critRate", value: 4.8 }, { stat: "critDmg", value: 9.6 }, { stat: "hpFlat", value: 112 }, { stat: "defFlat", value: 15 },
        ], 3),
        makeDisc("y4-atk", 4, "zzz_wiki_1001", { stat: "atkPct", value: 30 }, [
            { stat: "critRate", value: 4.8 }, { stat: "critDmg", value: 9.6 }, { stat: "hpFlat", value: 112 }, { stat: "defFlat", value: 15 },
        ], 4),
        makeDisc("y5-atk", 5, "zzz_wiki_1001", { stat: "atkPct", value: 30 }, [
            { stat: "critRate", value: 4.8 }, { stat: "critDmg", value: 9.6 }, { stat: "hpFlat", value: 112 }, { stat: "defFlat", value: 15 },
        ], 5),
        makeDisc("y6-er", 6, "moonlight_lullaby", { stat: "energyRegen", value: 60 }, [
            { stat: "critRate", value: 4.8 }, { stat: "critDmg", value: 9.6 }, { stat: "hpFlat", value: 112 }, { stat: "defFlat", value: 15 },
        ], 6),
        makeDisc("y6-atk", 6, "moonlight_lullaby", { stat: "atkPct", value: 30 }, [
            { stat: "critRate", value: 7.2 }, { stat: "critDmg", value: 14.4 }, { stat: "hpFlat", value: 112 }, { stat: "defFlat", value: 15 },
        ], 7),
    ],
}
const yaoBaseInput = {
    ownerId: "default",
    agentId: "yaojiayin",
    coreSkillLevel: "F",
    cinemaLevel: 0,
    wEngineId: "zzz_wiki_1107",
    wEngineModificationLevel: 1,
    combatBuffs: {
        activeBuffIds: ["agent:yaojiayin.corePassive", "agent:yaojiayin.skill.aria_buff"],
    },
    damage: {
        mode: "single",
        events: [
            {
                id: "yao_ult",
                kind: "direct",
                count: 1,
                stunned: true,
                critMode: "expected",
                skillRef: {
                    agentSkillId: "yaojiayin",
                    categoryId: "chain",
                    moveId: "ultimate_fantasy_sonata",
                    rowId: "damage",
                },
            },
        ],
    },
    settings: {
        objectiveMode: "priority",
        optimizationPriorities: yaoRec,
        fourPieceSetIds: ["moonlight_lullaby"],
        twoPieceSetIds: [],
        mainStatLimits: { "4": ["atkPct"], "5": ["atkPct"], "6": ["atkPct", "energyRegen"] },
        minimums: {},
    },
}
const yaoC0Res = optimizeDriveDiscs(catalog, yaoStore, yaoBaseInput)
const yaoC2Res = optimizeDriveDiscs(catalog, yaoStore, {
    ...yaoBaseInput,
    cinemaLevel: 2,
    combatBuffs: { activeBuffIds: ["agent:yaojiayin.corePassive", "agent:yaojiayin.skill.aria_buff", "agent:yaojiayin.cinema.2"] },
})
const yaoC2NoPrune = optimizeDriveDiscs(catalog, yaoStore, {
    ...yaoBaseInput,
    cinemaLevel: 2,
    combatBuffs: { activeBuffIds: ["agent:yaojiayin.corePassive", "agent:yaojiayin.skill.aria_buff", "agent:yaojiayin.cinema.2"] },
    settings: { ...yaoBaseInput.settings, enableUpperBoundPruning: false },
})
const yaoC2Parallel = await optimizeDriveDiscsAsync(catalog, yaoStore, {
    ...yaoBaseInput,
    cinemaLevel: 2,
    combatBuffs: { activeBuffIds: ["agent:yaojiayin.corePassive", "agent:yaojiayin.skill.aria_buff", "agent:yaojiayin.cinema.2"] },
    settings: { ...yaoBaseInput.settings, algorithm: "exact-super-bound-parallel", workerCount: 2 },
})
assertSigClose(sigOf(yaoC2Res), sigOf(yaoC2NoPrune), "yaojiayin C2 pruned matches unpruned")
assertSigClose(sigOf(yaoC2Res), sigOf(yaoC2Parallel), "yaojiayin C2 parallel matches sync")
assert.ok(yaoC0Res.results[0].driveDiscs.some(d => d.id === "y6-atk"), "yaojiayin C0 picks ATK slot 6 to reach 3429")
assert.ok(yaoC0Res.results[0].objectiveValues.atk >= 3429, `yaojiayin C0 top1 atk >= 3429 (got ${yaoC0Res.results[0].objectiveValues.atk})`)
assert.ok(yaoC2Res.results[0].driveDiscs.some(d => d.id === "y6-er"), "yaojiayin C2 unlocks ER slot 6 because 2963 threshold is met")
assert.ok(yaoC2Res.results[0].objectiveValues.atk >= 2963 && yaoC2Res.results[0].objectiveValues.atk < 3429,
    `yaojiayin C2 top1 atk in [2963, 3429) (got ${yaoC2Res.results[0].objectiveValues.atk})`)

// 9. Maintenance validation & sharedMechanism reverse reference protection
const brokenLucy = JSON.parse(JSON.stringify(lucy))
brokenLucy.preferredDriveDiscs.optimizationPriorities[0].targetSource.mechanismId = "missing_mech"
const refIssues = sharedMechanismCatalogReferenceIssues([brokenLucy], [])
assert.ok(refIssues.some(msg => msg.includes("missing_mech")), "sharedMechanismCatalogReferenceIssues detects broken optimizationPriorities mechanism ref")
const valIssues = validateMaintenanceItem("agents", brokenLucy, { driveDiscSets: catalog.driveDiscSets, agentSkills: catalog.agentSkills })
assert.equal(valIssues.ok, false)
assert.ok(valIssues.errors.some(err => String(err).includes("targetSource.mechanismId")), "validateMaintenanceItem rejects missing targetSource.mechanismId")

const mismatchedStatLucy = JSON.parse(JSON.stringify(lucy))
mismatchedStatLucy.preferredDriveDiscs.optimizationPriorities[0].stat = "hp"
const mismatchIssues = validateMaintenanceItem("agents", mismatchedStatLucy, { driveDiscSets: catalog.driveDiscSets, agentSkills: catalog.agentSkills })
assert.equal(mismatchIssues.ok, false)
assert.ok(mismatchIssues.errors.some(err => String(err).includes("targetSource")), "validateMaintenanceItem rejects stat mismatch with mechanismCap")

// 10. PR #173 Phase 5 Batch 1 updated defaultSetIds + Batch 2 catalog defaults & resolution
assert.deepEqual(yaojiayin.preferredDriveDiscs?.defaultSetIds, ["zzz_wiki_1001"], "yaojiayin defaultSetIds updated")
assert.deepEqual(robin.preferredDriveDiscs?.defaultSetIds, ["zzz_wiki_1907"], "robin defaultSetIds updated")
assert.deepEqual(lucy.preferredDriveDiscs?.defaultSetIds, ["moonlight_lullaby", "zzz_wiki_1001", "swing_jazz"], "lucy defaultSetIds updated")

// lucia_elowen
const lucia = catalog.agentsMap.get("lucia_elowen")
assert.ok(lucia, "lucia_elowen exists in catalog")
assert.equal(defaultObjectiveModeForAgent(lucia), "priority")
assert.deepEqual(lucia.preferredDriveDiscs?.defaultSetIds, ["moonlight_lullaby"])
assert.deepEqual(recommendedPrioritiesForAgent(lucia), [
    { type: "reach", stat: "hp", targetSource: { kind: "mechanismCap", mechanismId: "darkbreaker" } },
    { type: "maximize", stat: "energyRegen" },
    { type: "output" },
])
assert.equal(resolveOptimizationPriorities(recommendedPrioritiesForAgent(lucia), { agent: lucia })[0].value, 24000)
assert.ok(
    listMechanismCapCandidates(lucia).some(c => c.mechanismId === "darkbreaker" && c.stat === "hp" && c.value === 24000),
    "listMechanismCapCandidates(lucia) includes darkbreaker -> hp 24000",
)

// zhao
const zhao = catalog.agentsMap.get("zhao")
assert.ok(zhao, "zhao exists in catalog")
assert.equal(defaultObjectiveModeForAgent(zhao), "priority")
assert.deepEqual(zhao.preferredDriveDiscs?.defaultSetIds, ["zzz_wiki_1907"])
assert.deepEqual(recommendedPrioritiesForAgent(zhao), [
    { type: "reach", stat: "hp", targetSource: { kind: "mechanismCap", mechanismId: "cohesion" } },
    { type: "maximize", stat: "energyRegen" },
    { type: "output" },
])
assert.equal(resolveOptimizationPriorities(recommendedPrioritiesForAgent(zhao), { agent: zhao })[0].value, 27000)

// soukaku
const soukaku = catalog.agentsMap.get("soukaku")
assert.ok(soukaku, "soukaku exists in catalog")
assert.equal(defaultObjectiveModeForAgent(soukaku), "priority")
assert.deepEqual(soukaku.preferredDriveDiscs?.defaultSetIds, ["moonlight_lullaby"])
const soukakuRec = recommendedPrioritiesForAgent(soukaku)
assert.deepEqual(soukakuRec, [
    { type: "reach", stat: "atk", targetSource: { kind: "mechanismCap", mechanismId: "fly_the_flag_atk" } },
    { type: "maximize", stat: "energyRegen" },
    { type: "output" },
])
for (const [coreLevel, expectedAtk] of [["none", 5000], ["A", 4000], ["F", 2500]]) {
    const resolvedCap = resolveOptimizationPriorities(soukakuRec, { agent: soukaku, coreSkillLevel: coreLevel })[0]
    assert.equal(resolvedCap.value, expectedAtk, `soukaku core ${coreLevel} fly_the_flag_atk -> ${expectedAtk}`)
    assert.equal(resolvedCap.dynamic, true)
}

// qianxia
const qianxia = catalog.agentsMap.get("qianxia")
assert.ok(qianxia, "qianxia exists in catalog")
assert.equal(defaultObjectiveModeForAgent(qianxia), "priority")
assert.deepEqual(qianxia.preferredDriveDiscs?.defaultSetIds, ["moonlight_lullaby"])
const qianxiaRec = recommendedPrioritiesForAgent(qianxia)
assert.deepEqual(qianxiaRec, [
    { type: "reach", stat: "atk", targetSource: { kind: "mechanismCap", mechanismId: "angelic_harmony_atk" } },
    { type: "maximize", stat: "energyRegen" },
    { type: "output" },
])
for (const [coreLevel, expectedAtk] of [["none", 1750], ["A", 2050], ["F", 3500]]) {
    const resolvedCap = resolveOptimizationPriorities(qianxiaRec, { agent: qianxia, coreSkillLevel: coreLevel })[0]
    assert.equal(resolvedCap.value, expectedAtk, `qianxia core ${coreLevel} angelic_harmony_atk -> ${expectedAtk}`)
    assert.equal(resolvedCap.dynamic, true)
}

// youye
const youye = catalog.agentsMap.get("youye")
assert.ok(youye, "youye exists in catalog")
assert.equal(defaultObjectiveModeForAgent(youye), "priority")
assert.deepEqual(youye.preferredDriveDiscs?.defaultSetIds, ["moonlight_lullaby"])
assert.deepEqual(youye.preferredDriveDiscs?.defaultTwoPieceSetIds, ["phaethons_melody"])
// Only the two support-specific main stats restrict the default candidate pool.
for (const id of [
    "nicole", "lucia_elowen", "lucy", "pan_yinhu", "caesar_king", "qianxia",
    "soukaku", "youye", "yaojiayin", "rina", "robin", "zhao", "kafka",
]) {
    const agent = catalog.agentsMap.get(id)
    const expected = id === "kafka"
        ? { 4: ["anomalyProficiency"], 5: ["electricDmg", "penRatio", "atkPct"], 6: ["energyRegen"] }
        : {
            rina: { 4: [], 5: ["penRatio"], 6: [] },
            youye: { 4: [], 5: [], 6: ["anomalyMastery"] },
        }[id]
    assert.deepEqual(agent.preferredDriveDiscs.mainStatLimits, expected, id)
    const cleaned = cleanMaintenanceItem("agents", structuredClone(agent), catalog)
    assert.deepEqual(cleaned.preferredDriveDiscs.mainStatLimits, expected, id + " maintenance round trip")
    assert.ok(validateMaintenanceItem("agents", cleaned, catalog).ok, id)
}
const youyeEvents = youye.defaultCalculationConfig.events
assert.deepEqual(youyeEvents.map(e => [e.skillRef?.moveId ?? e.anomalyEffect, e.count, e.stunned]), [
    ["ex_special_cavity_alert", 1, false],
    ["basic_sugar_spark", 40, false],
    ["basic_hard_candy_shot", 5, false],
    ["basic_sugar_spark_max", 5, false],
    ["assault", 1, false],
])
assert.equal(youyeEvents[4].kind, "anomaly")
assert.equal(youyeEvents[4].procCount, 1)
const youyeRec = recommendedPrioritiesForAgent(youye)
assert.deepEqual(youyeRec, [
    { type: "reach", stat: "atk", targetSource: { kind: "mechanismCap", mechanismId: "tanuki_wish" } },
    { type: "output" },
])
for (const [coreLevel, expectedAtk] of [["none", 1500], ["A", 1750], ["F", 3000]]) {
    const resolvedCap = resolveOptimizationPriorities(youyeRec, { agent: youye, coreSkillLevel: coreLevel })[0]
    assert.equal(resolvedCap.value, expectedAtk, `youye core ${coreLevel} tanuki_wish -> ${expectedAtk}`)
    assert.equal(resolvedCap.dynamic, true)
}

// pan_yinhu
const panYinhu = catalog.agentsMap.get("pan_yinhu")
assert.ok(panYinhu, "pan_yinhu exists in catalog")
assert.equal(defaultObjectiveModeForAgent(panYinhu), "priority")
assert.deepEqual(panYinhu.preferredDriveDiscs?.defaultSetIds, ["zzz_wiki_1907", "swing_jazz", "proto_punk"])
const panRec = recommendedPrioritiesForAgent(panYinhu)
assert.deepEqual(panRec, [
    { type: "reach", stat: "atk", targetSource: { kind: "mechanismCap", mechanismId: "open_meridians_sheer_force" } },
    { type: "maximize", stat: "energyRegen" },
    { type: "output" },
])
for (const [coreLevel, expectedAtk] of [
    ["none", 6000], ["A", 5143], ["B", 4500], ["C", 4000], ["D", 3600], ["E", 3273], ["F", 3000],
]) {
    const resolvedCap = resolveOptimizationPriorities(panRec, { agent: panYinhu, coreSkillLevel: coreLevel })[0]
    assert.equal(resolvedCap.value, expectedAtk, `pan_yinhu core ${coreLevel} open_meridians_sheer_force -> ${expectedAtk}`)
    assert.equal(resolvedCap.dynamic, true)
}
assert.ok(
    listMechanismCapCandidates(panYinhu).some(c => c.mechanismId === "open_meridians_sheer_force" && c.stat === "atk" && c.value === 3000),
    "listMechanismCapCandidates(panYinhu) discovers open_meridians_sheer_force with stat atk",
)

// rina
const rina = catalog.agentsMap.get("rina")
assert.ok(rina, "rina exists in catalog")
assert.equal(defaultObjectiveModeForAgent(rina), "priority")
assert.deepEqual(rina.preferredDriveDiscs?.defaultSetIds, ["moonlight_lullaby"])
const rinaRec = recommendedPrioritiesForAgent(rina)
assert.deepEqual(rinaRec, [
    { type: "reach", stat: "penRatio", value: 72 },
    { type: "maximize", stat: "energyRegen" },
    { type: "output" },
])
const rinaResolved = resolveOptimizationPriorities(rinaRec, { agent: rina })
assert.equal(rinaResolved[0].value, 72)
assert.equal(rinaResolved[0].targetValue, 0.72)

// caesar_king
const caesar = catalog.agentsMap.get("caesar_king")
assert.ok(caesar, "caesar_king exists in catalog")
assert.equal(defaultObjectiveModeForAgent(caesar), "priority")
assert.deepEqual(caesar.preferredDriveDiscs?.defaultSetIds, ["zzz_wiki_1907", "proto_punk"])
const caesarRec = recommendedPrioritiesForAgent(caesar)
assert.deepEqual(caesarRec, [
    { type: "maximize", stat: "impact" },
    { type: "output" },
])

// nicole
const nicole = catalog.agentsMap.get("nicole")
assert.ok(nicole, "nicole exists in catalog")
assert.equal(defaultObjectiveModeForAgent(nicole), "priority")
assert.deepEqual(nicole.preferredDriveDiscs?.defaultSetIds, ["moonlight_lullaby"])
assert.deepEqual(recommendedPrioritiesForAgent(nicole), [
    { type: "maximize", stat: "energyRegen" },
    { type: "output" },
])

// kafka
const kafka = catalog.agentsMap.get("kafka")
assert.ok(kafka, "kafka exists in catalog")
assert.equal(defaultObjectiveModeForAgent(kafka), "damage", "kafka decoupled to damage mode via defaultObjectiveMode")
assert.deepEqual(kafka.preferredDriveDiscs?.defaultSetIds, ["freedom_blues"])
assert.deepEqual(kafka.preferredDriveDiscs?.defaultTwoPieceSetIds, ["swing_jazz", "moonlight_lullaby", "bloodwing_nocturne"])
const kafkaRec = recommendedPrioritiesForAgent(kafka)
assert.deepEqual(kafkaRec, [
    { type: "reach", stat: "energyRegen", value: 2.88 },
    { type: "output" },
])

// 11. End-to-end optimizer tests & exact-super-bound === exact-legacy parity on 5 Batch 2 representatives

function makeStore(driveDiscs) {
    return {
        version: 1,
        currentOwnerId: "default",
        owners: [{ id: "default", label: "测试账号" }],
        imports: [],
        driveDiscLoadouts: [],
        driveDiscs,
    }
}

function assertExactLegacyParity(label, store, input) {
    const pruned = optimizeDriveDiscs(catalog, store, {
        ...input,
        settings: { ...input.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true },
    })
    const unpruned = optimizeDriveDiscs(catalog, store, {
        ...input,
        settings: { ...input.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: false },
    })
    const legacy = optimizeDriveDiscs(catalog, store, {
        ...input,
        settings: { ...input.settings, algorithm: "exact-legacy", enableUpperBoundPruning: false },
    })
    assertSigClose(sigOf(pruned), sigOf(unpruned), `${label}: pruned super-bound matches unpruned`)
    assertSigClose(sigOf(pruned), sigOf(legacy), `${label}: exact-super-bound matches exact-legacy`)
    return pruned
}

// 11a. Keep the isolated Assault fixture as a test of the ATK threshold,
// even when slot-4 anomalyProficiency with atk < 3000 deals higher Assault damage in damage mode.
const youyeStore = makeStore([
    makeDisc("yy1", 1, "moonlight_lullaby", { stat: "hpFlat", value: 2200 }, [
        { stat: "atkPct", value: 9 }, { stat: "anomalyProficiency", value: 18 }, { stat: "hpFlat", value: 112 }, { stat: "defFlat", value: 15 },
    ], 1),
    makeDisc("yy2", 2, "moonlight_lullaby", { stat: "atkFlat", value: 316 }, [
        { stat: "atkPct", value: 9 }, { stat: "anomalyProficiency", value: 18 }, { stat: "hpFlat", value: 112 }, { stat: "defFlat", value: 15 },
    ], 2),
    makeDisc("yy3", 3, "moonlight_lullaby", { stat: "defFlat", value: 184 }, [
        { stat: "atkPct", value: 9 }, { stat: "anomalyProficiency", value: 18 }, { stat: "hpFlat", value: 112 }, { stat: "defFlat", value: 15 },
    ], 3),
    makeDisc("yy4-ap", 4, "phaethons_melody", { stat: "anomalyProficiency", value: 92 }, [
        { stat: "atkPct", value: 6 }, { stat: "atkFlat", value: 38 }, { stat: "critRate", value: 2.4 }, { stat: "hpFlat", value: 112 },
    ], 4),
    makeDisc("yy4-atk-lo", 4, "phaethons_melody", { stat: "atkPct", value: 30 }, [
        { stat: "anomalyProficiency", value: 9 }, { stat: "critRate", value: 4.8 }, { stat: "hpFlat", value: 112 }, { stat: "defFlat", value: 15 },
    ], 5),
    makeDisc("yy4-atk-hi", 4, "phaethons_melody", { stat: "atkPct", value: 30 }, [
        { stat: "anomalyProficiency", value: 27 }, { stat: "critRate", value: 4.8 }, { stat: "hpFlat", value: 112 }, { stat: "defFlat", value: 15 },
    ], 6),
    makeDisc("yy5-atk", 5, "phaethons_melody", { stat: "atkPct", value: 30 }, [
        { stat: "atkFlat", value: 38 }, { stat: "anomalyProficiency", value: 9 }, { stat: "hpFlat", value: 112 }, { stat: "defFlat", value: 15 },
    ], 7),
    makeDisc("yy5-phys", 5, "phaethons_melody", { stat: "physicalDmg", value: 30 }, [
        { stat: "atkPct", value: 9 }, { stat: "anomalyProficiency", value: 36 }, { stat: "hpFlat", value: 112 }, { stat: "defFlat", value: 15 },
    ], 8),
    makeDisc("yy6-am", 6, "moonlight_lullaby", { stat: "anomalyMastery", value: 30 }, [
        { stat: "atkPct", value: 9 }, { stat: "anomalyProficiency", value: 18 }, { stat: "hpFlat", value: 112 }, { stat: "defFlat", value: 15 },
    ], 9),
])
const youyeBaseInput = {
    ownerId: "default",
    agentId: "youye",
    coreSkillLevel: "F",
    cinemaLevel: 0,
    wEngineId: "zzz_wiki_1463",
    wEngineModificationLevel: 1,
    combatBuffs: { activeBuffIds: ["agent:youye.corePassive", "agent:youye.additionalAbility"] },
    damage: {
        mode: "custom",
        events: [{ ...youyeEvents[4], stunned: true }],
    },
    settings: {
        fourPieceSetIds: ["moonlight_lullaby"],
        twoPieceSetIds: ["phaethons_melody"],
        mainStatLimits: { "4": ["atkPct", "anomalyProficiency"], "5": ["atkPct", "physicalDmg"], "6": ["anomalyMastery"] },
        minimums: {},
    },
}
const youyeDamageRes = assertExactLegacyParity("youye damage", youyeStore, {
    ...youyeBaseInput,
    settings: { ...youyeBaseInput.settings, objectiveMode: "damage" },
})
const youyePriorityRes = assertExactLegacyParity("youye priority F", youyeStore, {
    ...youyeBaseInput,
    settings: { ...youyeBaseInput.settings, objectiveMode: "priority", optimizationPriorities: youyeRec },
})
assert.ok(youyeDamageRes.results[0].driveDiscs.some(d => d.id === "yy4-ap"), "youye damage mode picks slot-4 anomalyProficiency for highest Assault damage")
assert.ok(youyeDamageRes.results[0].data.outOfCombat.panel.atk < 3000, `youye damage top1 has atk < 3000 (got ${youyeDamageRes.results[0].data.outOfCombat.panel.atk})`)
assert.ok(youyePriorityRes.results[0].objectiveValues.atk >= 3000, `youye priority top1 reaches atk >= 3000 (got ${youyePriorityRes.results[0].objectiveValues.atk})`)
assert.ok(youyePriorityRes.results[0].driveDiscs.some(d => d.id === "yy4-atk-hi"), "youye priority tie-breaks Assault damage among atk >= 3000 builds")
assert.ok(youyeDamageRes.results[0].score > youyePriorityRes.results[0].score, "youye damage top1 outdamages priority top1, confirming reach atk 3000 overrides AP damage gain")

// The selected event is Assault, but both modes score all five events.
for (const objectiveMode of ["damage", "priority"]) {
    const input = {
        ...youyeBaseInput,
        damage: structuredClone(youye.defaultCalculationConfig),
        settings: { ...youyeBaseInput.settings, objectiveMode, optimizationPriorities: youyeRec },
    }
    const { results } = assertExactLegacyParity(`youye 40s ${objectiveMode}`, youyeStore, input)
    assert.ok(results.length > 0)
    if (objectiveMode === "priority") assert.ok(results[0].objectiveValues.atk >= 3000)
    for (const row of results) {
        // This fixture always equips Moonlight Lullaby. Search activates its team effect automatically.
        const { damage } = calculateInCombatPanel(catalog, {
            ...input,
            driveDiscs: row.driveDiscs,
            combatBuffs: { activeBuffIds: [...input.combatBuffs.activeBuffIds, "driveDisc4pc:moonlight_lullaby.team"] },
        })
        assert.equal(damage.events.length, 5)
        const expected = damage.events.reduce((sum, event) => sum + event.finalDamage, 0)
        assert.ok(Math.abs(row.score - expected) < 1e-6, `youye ${objectiveMode} #${row.rank} must include direct damage and Assault`)
    }
}

// 11b. Pan Yinhu: Core F (3000 ATK) vs Core D (3600 ATK) shifts priority selection cleanly
const panStore = makeStore([
    makeDisc("py1", 1, "zzz_wiki_1907", { stat: "hpFlat", value: 2200 }, [
        { stat: "atkPct", value: 12 }, { stat: "atkFlat", value: 38 }, { stat: "critRate", value: 4.8 }, { stat: "defFlat", value: 15 },
    ], 1),
    makeDisc("py2", 2, "zzz_wiki_1907", { stat: "atkFlat", value: 316 }, [
        { stat: "atkPct", value: 12 }, { stat: "atkFlat", value: 38 }, { stat: "critRate", value: 4.8 }, { stat: "defFlat", value: 15 },
    ], 2),
    makeDisc("py3", 3, "zzz_wiki_1907", { stat: "defFlat", value: 184 }, [
        { stat: "atkPct", value: 12 }, { stat: "atkFlat", value: 38 }, { stat: "critRate", value: 4.8 }, { stat: "defFlat", value: 15 },
    ], 3),
    makeDisc("py4-atk", 4, "swing_jazz", { stat: "atkPct", value: 30 }, [
        { stat: "atkFlat", value: 19 }, { stat: "critRate", value: 4.8 }, { stat: "critDmg", value: 9.6 }, { stat: "defFlat", value: 15 },
    ], 4),
    makeDisc("py4-cr", 4, "swing_jazz", { stat: "critRate", value: 24 }, [
        { stat: "atkPct", value: 6 }, { stat: "critDmg", value: 14.4 }, { stat: "hpFlat", value: 112 }, { stat: "defFlat", value: 15 },
    ], 5),
    makeDisc("py5-atk", 5, "swing_jazz", { stat: "atkPct", value: 30 }, [
        { stat: "atkFlat", value: 19 }, { stat: "critRate", value: 4.8 }, { stat: "critDmg", value: 9.6 }, { stat: "defFlat", value: 15 },
    ], 6),
    makeDisc("py5-phys", 5, "swing_jazz", { stat: "physicalDmg", value: 30 }, [
        { stat: "atkPct", value: 6 }, { stat: "critRate", value: 7.2 }, { stat: "critDmg", value: 9.6 }, { stat: "defFlat", value: 15 },
    ], 7),
    makeDisc("py6-er", 6, "zzz_wiki_1907", { stat: "energyRegen", value: 60 }, [
        { stat: "atkPct", value: 9 }, { stat: "critRate", value: 4.8 }, { stat: "critDmg", value: 9.6 }, { stat: "defFlat", value: 15 },
    ], 8),
    makeDisc("py6-atk", 6, "zzz_wiki_1907", { stat: "atkPct", value: 30 }, [
        { stat: "critRate", value: 7.2 }, { stat: "critDmg", value: 14.4 }, { stat: "hpFlat", value: 112 }, { stat: "defFlat", value: 15 },
    ], 9),
])
const panBaseInput = {
    ownerId: "default",
    agentId: "pan_yinhu",
    coreSkillLevel: "F",
    cinemaLevel: 0,
    wEngineId: "zzz_wiki_1345",
    wEngineModificationLevel: 1,
    combatBuffs: { activeBuffIds: ["agent:pan_yinhu.corePassive"] },
    damage: {
        mode: panYinhu.defaultCalculationConfig.mode,
        events: panYinhu.defaultCalculationConfig.events,
    },
    settings: {
        objectiveMode: "priority",
        optimizationPriorities: panRec,
        fourPieceSetIds: ["zzz_wiki_1907"],
        twoPieceSetIds: ["swing_jazz"],
        mainStatLimits: { "4": ["atkPct", "critRate"], "5": ["atkPct", "physicalDmg"], "6": ["atkPct", "energyRegen"] },
        minimums: {},
    },
}
const panFRes = assertExactLegacyParity("pan_yinhu core F", panStore, panBaseInput)
const panDRes = assertExactLegacyParity("pan_yinhu core D", panStore, { ...panBaseInput, coreSkillLevel: "D" })
assert.ok(panFRes.results[0].driveDiscs.some(d => d.id === "py6-er"), "pan_yinhu core F unlocks ER slot 6 once 3000 ATK is met")
assert.ok(panFRes.results[0].objectiveValues.atk >= 3000 && panFRes.results[0].objectiveValues.atk < 3600,
    `pan_yinhu core F top1 atk in [3000, 3600) (got ${panFRes.results[0].objectiveValues.atk})`)
assert.ok(panDRes.results[0].driveDiscs.some(d => d.id === "py6-atk"), "pan_yinhu core D switches to ATK slot 6 to reach 3600")
assert.ok(panDRes.results[0].objectiveValues.atk >= 3600, `pan_yinhu core D top1 atk >= 3600 (got ${panDRes.results[0].objectiveValues.atk})`)

// 11c. Rina: max achievable penRatio is 70.4% (< 72% target); fallback picks 70.4% first, then max ER, then damage
const rinaStore = makeStore([
    makeDisc("rn1", 1, "moonlight_lullaby", { stat: "hpFlat", value: 2200 }, [
        { stat: "atkPct", value: 6 }, { stat: "critRate", value: 4.8 }, { stat: "critDmg", value: 9.6 }, { stat: "defFlat", value: 15 },
    ], 1),
    makeDisc("rn2", 2, "moonlight_lullaby", { stat: "atkFlat", value: 316 }, [
        { stat: "atkPct", value: 6 }, { stat: "critRate", value: 4.8 }, { stat: "critDmg", value: 9.6 }, { stat: "defFlat", value: 15 },
    ], 2),
    makeDisc("rn3", 3, "moonlight_lullaby", { stat: "defFlat", value: 184 }, [
        { stat: "atkPct", value: 6 }, { stat: "critRate", value: 4.8 }, { stat: "critDmg", value: 9.6 }, { stat: "defFlat", value: 15 },
    ], 3),
    makeDisc("rn4-pe", 4, "puffer_electro", { stat: "critRate", value: 24 }, [
        { stat: "atkPct", value: 3 }, { stat: "critDmg", value: 9.6 }, { stat: "hpFlat", value: 112 }, { stat: "defFlat", value: 15 },
    ], 4),
    makeDisc("rn4-sj", 4, "swing_jazz", { stat: "critRate", value: 24 }, [
        { stat: "atkPct", value: 9 }, { stat: "critDmg", value: 19.2 }, { stat: "hpFlat", value: 112 }, { stat: "defFlat", value: 15 },
    ], 5),
    makeDisc("rn5-pe-pen", 5, "puffer_electro", { stat: "penRatio", value: 24 }, [
        { stat: "critRate", value: 4.8 }, { stat: "critDmg", value: 9.6 }, { stat: "atkPct", value: 3 }, { stat: "defFlat", value: 15 },
    ], 6),
    makeDisc("rn5-pe-elec", 5, "puffer_electro", { stat: "electricDmg", value: 30 }, [
        { stat: "critRate", value: 9.6 }, { stat: "critDmg", value: 19.2 }, { stat: "atkPct", value: 9 }, { stat: "defFlat", value: 15 },
    ], 7),
    makeDisc("rn5-sj-pen", 5, "swing_jazz", { stat: "penRatio", value: 24 }, [
        { stat: "critRate", value: 9.6 }, { stat: "critDmg", value: 19.2 }, { stat: "atkPct", value: 9 }, { stat: "defFlat", value: 15 },
    ], 8),
    makeDisc("rn6-atk", 6, "moonlight_lullaby", { stat: "atkPct", value: 30 }, [
        { stat: "critRate", value: 9.6 }, { stat: "critDmg", value: 19.2 }, { stat: "hpFlat", value: 112 }, { stat: "defFlat", value: 15 },
    ], 9),
    makeDisc("rn6-er-lo", 6, "moonlight_lullaby", { stat: "energyRegen", value: 60 }, [
        { stat: "critRate", value: 2.4 }, { stat: "critDmg", value: 4.8 }, { stat: "hpFlat", value: 112 }, { stat: "defFlat", value: 15 },
    ], 10),
    makeDisc("rn6-er-hi", 6, "moonlight_lullaby", { stat: "energyRegen", value: 60 }, [
        { stat: "critRate", value: 7.2 }, { stat: "critDmg", value: 14.4 }, { stat: "atkPct", value: 6 }, { stat: "defFlat", value: 15 },
    ], 11),
])
const rinaBaseInput = {
    ownerId: "default",
    agentId: "rina",
    coreSkillLevel: "F",
    cinemaLevel: 0,
    wEngineId: "zzz_wiki_218",
    wEngineModificationLevel: 1,
    combatBuffs: { activeBuffIds: ["agent:rina.corePassive"] },
    damage: {
        mode: rina.defaultCalculationConfig.mode,
        events: rina.defaultCalculationConfig.events,
    },
    settings: {
        objectiveMode: "priority",
        optimizationPriorities: rinaRec,
        fourPieceSetIds: ["moonlight_lullaby"],
        twoPieceSetIds: [],
        mainStatLimits: { "4": ["critRate"], "5": ["penRatio", "electricDmg"], "6": ["energyRegen", "atkPct"] },
        minimums: {},
    },
}
const rinaRes = assertExactLegacyParity("rina unmet 72% penRatio", rinaStore, rinaBaseInput)
const rinaTop = rinaRes.results[0]
assert.ok(Math.abs(rinaTop.objectiveValues.penRatio - 0.704) < 1e-6, `rina top1 picks 70.4% penRatio fallback (got ${rinaTop.objectiveValues.penRatio})`)
assert.ok(rinaTop.driveDiscs.some(d => d.id === "rn5-pe-pen") && rinaTop.driveDiscs.some(d => d.id === "rn4-pe"),
    "rina top1 uses puffer_electro 2pc + slot-5 penRatio")
assert.ok(rinaTop.driveDiscs.some(d => d.id === "rn6-er-hi"),
    "rina top1 maximizes ER among 70.4% builds and tie-breaks damage to higher-crit ER disc")
assert.ok(rinaRes.results[1].driveDiscs.some(d => d.id === "rn6-er-lo"),
    "rina rank 2 keeps 70.4% penRatio + ER slot 6 before lower-ER or lower-penRatio builds")

// 11d. Caesar King: priority maximizes Impact (slot-6 impact + shockstar_disco 2pc) then damage
const caesarStore = makeStore([
    makeDisc("ck1", 1, "zzz_wiki_1907", { stat: "hpFlat", value: 2200 }, [
        { stat: "atkPct", value: 6 }, { stat: "critRate", value: 4.8 }, { stat: "critDmg", value: 9.6 }, { stat: "defFlat", value: 15 },
    ], 1),
    makeDisc("ck2", 2, "zzz_wiki_1907", { stat: "atkFlat", value: 316 }, [
        { stat: "atkPct", value: 6 }, { stat: "critRate", value: 4.8 }, { stat: "critDmg", value: 9.6 }, { stat: "defFlat", value: 15 },
    ], 2),
    makeDisc("ck3", 3, "zzz_wiki_1907", { stat: "defFlat", value: 184 }, [
        { stat: "atkPct", value: 6 }, { stat: "critRate", value: 4.8 }, { stat: "critDmg", value: 9.6 }, { stat: "defFlat", value: 15 },
    ], 3),
    makeDisc("ck4-sd", 4, "shockstar_disco", { stat: "critRate", value: 24 }, [
        { stat: "atkPct", value: 3 }, { stat: "critDmg", value: 9.6 }, { stat: "hpFlat", value: 112 }, { stat: "defFlat", value: 15 },
    ], 4),
    makeDisc("ck4-sj", 4, "swing_jazz", { stat: "critRate", value: 24 }, [
        { stat: "atkPct", value: 9 }, { stat: "critDmg", value: 19.2 }, { stat: "hpFlat", value: 112 }, { stat: "defFlat", value: 15 },
    ], 5),
    makeDisc("ck5-sd", 5, "shockstar_disco", { stat: "physicalDmg", value: 30 }, [
        { stat: "atkPct", value: 3 }, { stat: "critRate", value: 4.8 }, { stat: "critDmg", value: 9.6 }, { stat: "defFlat", value: 15 },
    ], 6),
    makeDisc("ck5-sj", 5, "swing_jazz", { stat: "physicalDmg", value: 30 }, [
        { stat: "atkPct", value: 9 }, { stat: "critRate", value: 9.6 }, { stat: "critDmg", value: 19.2 }, { stat: "defFlat", value: 15 },
    ], 7),
    makeDisc("ck6-imp-lo", 6, "zzz_wiki_1907", { stat: "impact", value: 18 }, [
        { stat: "critRate", value: 2.4 }, { stat: "critDmg", value: 4.8 }, { stat: "hpFlat", value: 112 }, { stat: "defFlat", value: 15 },
    ], 8),
    makeDisc("ck6-imp-hi", 6, "zzz_wiki_1907", { stat: "impact", value: 18 }, [
        { stat: "critRate", value: 9.6 }, { stat: "critDmg", value: 19.2 }, { stat: "atkPct", value: 6 }, { stat: "defFlat", value: 15 },
    ], 9),
    makeDisc("ck6-er", 6, "zzz_wiki_1907", { stat: "energyRegen", value: 60 }, [
        { stat: "critRate", value: 9.6 }, { stat: "critDmg", value: 19.2 }, { stat: "atkPct", value: 9 }, { stat: "defFlat", value: 15 },
    ], 10),
])
const caesarBaseInput = {
    ownerId: "default",
    agentId: "caesar_king",
    coreSkillLevel: "F",
    cinemaLevel: 0,
    wEngineId: "zzz_wiki_799",
    wEngineModificationLevel: 1,
    combatBuffs: { activeBuffIds: ["agent:caesar_king.corePassive"] },
    damage: {
        mode: caesar.defaultCalculationConfig.mode,
        events: caesar.defaultCalculationConfig.events,
    },
    settings: {
        objectiveMode: "priority",
        optimizationPriorities: caesarRec,
        fourPieceSetIds: ["zzz_wiki_1907", "proto_punk"],
        twoPieceSetIds: [],
        mainStatLimits: { "4": ["critRate"], "5": ["physicalDmg"], "6": ["impact", "energyRegen"] },
        minimums: {},
    },
}
const caesarRes = assertExactLegacyParity("caesar_king priority", caesarStore, caesarBaseInput)
const caesarTop = caesarRes.results[0]
assert.ok(caesarTop.driveDiscs.some(d => d.id === "ck6-imp-hi"), "caesar top1 picks highest-damage slot-6 impact disc")
assert.ok(caesarTop.driveDiscs.some(d => d.id === "ck4-sd") && caesarTop.driveDiscs.some(d => d.id === "ck5-sd"),
    "caesar top1 pairs slot-6 impact with shockstar_disco 2pc")
assert.ok(caesarRes.results[1].driveDiscs.some(d => d.id === "ck6-imp-lo"), "caesar rank 2 keeps max impact before lower-impact builds")
assert.ok(caesarTop.objectiveValues.impact > caesarRes.results[2].objectiveValues.impact,
    `caesar top1 impact (${caesarTop.objectiveValues.impact}) beats non-max impact rank 3 (${caesarRes.results[2].objectiveValues.impact})`)

// 11e. Kafka: Freedom Blues + ER, manual sets and optional ER 2.88 priority.
const kafkaStore = makeStore([
    makeDisc("kf1", 1, "chaos_jazz", { stat: "hpFlat", value: 2200 }, [
        { stat: "atkPct", value: 6 }, { stat: "anomalyProficiency", value: 18 }, { stat: "critRate", value: 2.4 }, { stat: "defFlat", value: 15 },
    ], 1),
    makeDisc("kf2", 2, "chaos_jazz", { stat: "atkFlat", value: 316 }, [
        { stat: "atkPct", value: 6 }, { stat: "anomalyProficiency", value: 18 }, { stat: "critRate", value: 2.4 }, { stat: "defFlat", value: 15 },
    ], 2),
    makeDisc("kf3", 3, "chaos_jazz", { stat: "defFlat", value: 184 }, [
        { stat: "atkPct", value: 6 }, { stat: "anomalyProficiency", value: 18 }, { stat: "critRate", value: 2.4 }, { stat: "defFlat", value: 15 },
    ], 3),
    makeDisc("kf4-sj", 4, "swing_jazz", { stat: "anomalyProficiency", value: 92 }, [
        { stat: "atkPct", value: 6 }, { stat: "critRate", value: 2.4 }, { stat: "hpFlat", value: 112 }, { stat: "defFlat", value: 15 },
    ], 4),
    makeDisc("kf4-fb", 4, "freedom_blues", { stat: "anomalyProficiency", value: 92 }, [
        { stat: "atkPct", value: 9 }, { stat: "atkFlat", value: 38 }, { stat: "hpFlat", value: 112 }, { stat: "defFlat", value: 15 },
    ], 5),
    makeDisc("kf5-sj", 5, "swing_jazz", { stat: "electricDmg", value: 30 }, [
        { stat: "anomalyProficiency", value: 18 }, { stat: "atkPct", value: 6 }, { stat: "hpFlat", value: 112 }, { stat: "defFlat", value: 15 },
    ], 6),
    makeDisc("kf5-fb", 5, "freedom_blues", { stat: "electricDmg", value: 30 }, [
        { stat: "anomalyProficiency", value: 27 }, { stat: "atkPct", value: 9 }, { stat: "hpFlat", value: 112 }, { stat: "defFlat", value: 15 },
    ], 7),
    makeDisc("kf6-atk", 6, "chaos_jazz", { stat: "atkPct", value: 30 }, [
        { stat: "anomalyProficiency", value: 27 }, { stat: "atkFlat", value: 38 }, { stat: "hpFlat", value: 112 }, { stat: "defFlat", value: 15 },
    ], 8),
    makeDisc("kf6-am", 6, "chaos_jazz", { stat: "anomalyMastery", value: 30 }, [
        { stat: "anomalyProficiency", value: 18 }, { stat: "atkPct", value: 6 }, { stat: "hpFlat", value: 112 }, { stat: "defFlat", value: 15 },
    ], 9),
    makeDisc("kf6-er-lo", 6, "chaos_jazz", { stat: "energyRegen", value: 60 }, [
        { stat: "anomalyProficiency", value: 9 }, { stat: "critRate", value: 2.4 }, { stat: "hpFlat", value: 112 }, { stat: "defFlat", value: 15 },
    ], 10),
    makeDisc("kf6-er-hi", 6, "chaos_jazz", { stat: "energyRegen", value: 60 }, [
        { stat: "anomalyProficiency", value: 27 }, { stat: "atkPct", value: 9 }, { stat: "hpFlat", value: 112 }, { stat: "defFlat", value: 15 },
    ], 11),
])
const kafkaBaseInput = {
    ownerId: "default",
    agentId: "kafka",
    coreSkillLevel: "F",
    cinemaLevel: 0,
    wEngineId: "zzz_wiki_14165",
    wEngineModificationLevel: 1,
    combatBuffs: { activeBuffIds: ["agent:kafka.corePassive"] },
    damage: {
        mode: kafka.defaultCalculationConfig.mode,
        events: kafka.defaultCalculationConfig.events,
    },
    settings: { fourPieceSetIds: ["chaos_jazz", "freedom_blues", "zzz_wiki_2116"], twoPieceSetIds: [] },
}
// The old set choices remain usable. Reuse their substats to test each recommended pair.
for (const pair of ["swing_jazz", "moonlight_lullaby", "bloodwing_nocturne"]) {
    const sets = { chaos_jazz: "freedom_blues", swing_jazz: pair, freedom_blues: "chaos_jazz" }
    const recommendedStore = makeStore(kafkaStore.driveDiscs.map(disc => ({
        ...disc, setId: sets[disc.setId],
    })))
    const result = assertExactLegacyParity("kafka defaults " + pair, recommendedStore, { ...kafkaBaseInput, settings: {} })
    assert.equal(result.results.length, 2)
    for (const build of result.results) {
        assert.equal(build.driveDiscs.filter(d => d.setId === "freedom_blues").length, 4)
        assert.equal(build.driveDiscs.filter(d => d.setId === pair).length, 2)
        assert.ok(Math.abs(build.data.outOfCombat.panel.energyRegen - 2.88) < 1e-9)
    }
}
const kafkaCustomSetsRes = assertExactLegacyParity("kafka manual sets (damage)", kafkaStore, kafkaBaseInput)
const kafkaManualRes = assertExactLegacyParity("kafka saved slot 6 choices", kafkaStore, {
    ...kafkaBaseInput,
    settings: { ...kafkaBaseInput.settings, mainStatLimits: { 6: ["energyRegen", "anomalyMastery", "atkPct"] } },
})
const kafkaPriorityRes = assertExactLegacyParity("kafka priority (ER 2.88)", kafkaStore, {
    ...kafkaBaseInput,
    settings: { ...kafkaBaseInput.settings, objectiveMode: "priority", optimizationPriorities: kafkaRec },
})
assert.ok(kafkaCustomSetsRes.results.every(r => r.driveDiscIdsBySlot[6].startsWith("kf6-er")),
    "kafka inherits only ER for slot 6")
assert.equal(kafkaManualRes.results[0].driveDiscIdsBySlot[6], "kf6-atk")
assert.ok(kafkaManualRes.results[0].score > kafkaCustomSetsRes.results[0].score,
    "manual slot 6 choices can favor ATK on a fixed rotation")
assert.ok(kafkaCustomSetsRes.results[0].data.outOfCombat.panel.energyRegen < 2.88,
    "kafka can select a non-ER pair when unrestricted")
assert.ok(kafkaPriorityRes.results[0].objectiveValues.energyRegen >= 2.88 - 1e-9,
    `kafka priority top1 reaches ER >= 2.88 (got ${kafkaPriorityRes.results[0].objectiveValues.energyRegen})`)
assert.ok(kafkaPriorityRes.results[0].driveDiscs.some(d => d.id === "kf6-er-hi"),
    "kafka priority top1 tie-breaks damage to higher-AP/ATK ER disc")
assert.ok(kafkaCustomSetsRes.results[0].score > kafkaPriorityRes.results[0].score,
    "kafka damage top1 outdamages ER 2.88 priority top1")

console.log("optimizer-objectives.test.js PASSED", {
    damageTop1: { hp: damageTopOut.hp, er: damageTopOut.energyRegen, dmg: Math.round(damageRes.results[0].score) },
    supportTop1: { hp: top1.objectiveValues.hp, er: top1.objectiveValues.energyRegen, dmg: Math.round(top1.score) },
    lucy: { lv12Atk: lucyLv12Res.results[0].objectiveValues.atk, lv16Atk: lucyLv16Res.results[0].objectiveValues.atk },
    yaojiayin: { c0Atk: yaoC0Res.results[0].objectiveValues.atk, c2Atk: yaoC2Res.results[0].objectiveValues.atk },
    youye: { dmgAtk: youyeDamageRes.results[0].data.outOfCombat.panel.atk, prioAtk: youyePriorityRes.results[0].objectiveValues.atk },
    panYinhu: { fAtk: panFRes.results[0].objectiveValues.atk, dAtk: panDRes.results[0].objectiveValues.atk },
    rina: { penRatio: rinaTop.objectiveValues.penRatio, er: rinaTop.objectiveValues.energyRegen },
    caesar: { impact: caesarTop.objectiveValues.impact },
    kafka: { manualSetsEr: kafkaCustomSetsRes.results[0].data.outOfCombat.panel.energyRegen, prioEr: kafkaPriorityRes.results[0].objectiveValues.energyRegen },
})

// 12. Independent brute-force helper for strict Top-10 parity verification
function bruteForceTop10(store, input) {
    const bySlot = new Map()
    for (const slot of [1, 2, 3, 4, 5, 6]) bySlot.set(slot, [])
    for (const disc of store.driveDiscs) bySlot.get(disc.partition).push(disc)

    const fourAllowed = new Set(input.settings.fourPieceSetIds ?? [])
    const twoAllowed = new Set(input.settings.twoPieceSetIds ?? [])
    const limits = input.settings.mainStatLimits ?? {}
    const resolved = resolveOptimizationPriorities(input.settings.optimizationPriorities ?? [], {
        agent: catalog.agentsMap.get(input.agentId),
        coreSkillLevel: input.coreSkillLevel,
        cinemaLevel: input.cinemaLevel,
        skillLevelsByCategory: input.damage?.skillLevelsByCategory,
        activeBuffIds: input.combatBuffs?.activeBuffIds,
    })

    const rows = []
    const walk = (slotIndex, picked) => {
        if (slotIndex === 6) {
            const counts = new Map()
            for (const disc of picked) counts.set(disc.setId, (counts.get(disc.setId) ?? 0) + 1)
            const fourSets = [...counts.entries()].filter(([, c]) => c >= 4).map(([id]) => id)
            if (!fourSets.length) return
            if (fourAllowed.size && !fourSets.some(id => fourAllowed.has(id))) return
            if (twoAllowed.size) {
                const ok = fourSets.some(fourId => {
                    if (counts.get(fourId) === 6 && twoAllowed.has(fourId)) return true
                    return [...counts.entries()].some(([id, c]) => id !== fourId && c >= 2 && twoAllowed.has(id))
                })
                if (!ok) return
            } else {
                const ok = fourSets.some(fourId =>
                    counts.get(fourId) === 6 || [...counts.entries()].some(([id, c]) => id !== fourId && c >= 2))
                if (!ok) return
            }

            const fourId = fourAllowed.size
                ? fourSets.find(id => fourAllowed.has(id))
                : fourSets[0]
            const setDef = catalog.driveDiscSetsMap?.get(fourId)
            const hasRules = eff => Boolean(eff && (
                (Array.isArray(eff.effects) && eff.effects.length)
                || (Array.isArray(eff.stats) && eff.stats.length)
                || (Array.isArray(eff.damageModifiers) && eff.damageModifiers.length)
                || eff.statsByPhase
            ))
            const autoFourIds = []
            if (setDef?.fourPiece) {
                if (hasRules(setDef.fourPiece.selfBuff) || (!setDef.fourPiece.selfBuff && hasRules(setDef.fourPiece))) {
                    autoFourIds.push(`driveDisc4pc:${fourId}.self`)
                }
                if (hasRules(setDef.fourPiece.teamBuff)) {
                    autoFourIds.push(`driveDisc4pc:${fourId}.team`)
                }
            }
            const baseActive = Array.isArray(input.combatBuffs?.activeBuffIds)
                ? input.combatBuffs.activeBuffIds.filter(id => !String(id).startsWith("driveDisc4pc:"))
                : []
            const calc = calculateInCombatPanel(catalog, {
                agentId: input.agentId,
                coreSkillLevel: input.coreSkillLevel,
                cinemaLevel: input.cinemaLevel,
                wEngineId: input.wEngineId,
                wEngineModificationLevel: input.wEngineModificationLevel,
                driveDiscs: picked,
                combatBuffs: {
                    ...(input.combatBuffs ?? {}),
                    activeBuffIds: [...new Set([...baseActive, ...autoFourIds])],
                },
                damage: input.damage,
            })
            const score = Number(Number(calc.damage.totalFinalDamage ?? calc.damage.finalDamage ?? Number.NEGATIVE_INFINITY).toFixed(12))
            const panel = calc.outOfCombat.panel
            // Independent ranking vector construction (no production buildRankingFromPanel)
            const independentRankingValues = []
            const independentObjectiveValues = {}
            if (!resolved.length) {
                independentRankingValues.push(score)
            }
            for (const rule of resolved) {
                if (rule.type === "output") {
                    independentRankingValues.push(score)
                    continue
                }
                const actual = Number(panel[rule.stat] ?? 0)
                independentObjectiveValues[rule.stat] = actual
                if (rule.type === "reach") {
                    const met = Number.isFinite(actual) && Number.isFinite(rule.targetValue) && actual + 1e-11 >= rule.targetValue
                    independentRankingValues.push(met ? 1 : 0, met ? 0 : actual)
                } else {
                    independentRankingValues.push(actual)
                }
            }
            rows.push({
                score,
                objectiveValues: independentObjectiveValues,
                rankingValues: independentRankingValues,
                driveDiscs: picked,
                panel,
            })
            return
        }
        const slot = slotIndex + 1
        const allowedMains = Array.isArray(limits[String(slot)]) ? limits[String(slot)] : []
        for (const disc of bySlot.get(slot)) {
            if (allowedMains.length && !allowedMains.includes(disc.mainStat.stat)) continue
            walk(slotIndex + 1, [...picked, disc])
        }
    }
    walk(0, [])
    // Independent lexicographic comparator (no production compareTopResult)
    const independentBucket = v => (Math.abs(v) < 10000 ? Math.round(v * 1e8) / 1e8 : Number(v.toPrecision(13)))
    const independentScalarCmp = (a, b) => {
        if (a === b) return 0
        const scale = Math.max(1, Math.abs(a), Math.abs(b))
        if (Math.abs(b - a) > Math.max(1e-8, scale * 1e-12)) return b - a
        return independentBucket(b) - independentBucket(a)
    }
    const discKey = discs => discs.map(d => `${String(Number(d?.source?.sequence ?? Number.MAX_SAFE_INTEGER)).padStart(8, "0")}:${d.id}`).join("|")
    rows.sort((left, right) => {
        for (let i = 0; i < left.rankingValues.length; i += 1) {
            const diff = independentScalarCmp(left.rankingValues[i], right.rankingValues[i])
            if (diff !== 0) return diff
        }
        const aKey = discKey(left.driveDiscs)
        const bKey = discKey(right.driveDiscs)
        return aKey.localeCompare(bKey) || (aKey < bKey ? -1 : aKey > bKey ? 1 : 0)
    })
    return { total: rows.length, rows, top10: rows.slice(0, 10) }
}

const bfSig = rows => rows.map((r, idx) => ({
    rank: idx + 1,
    ids: r.driveDiscs.map(d => d.id),
    score: r.score,
    objectiveValues: r.objectiveValues ? { ...r.objectiveValues } : null,
    rankingValues: [...r.rankingValues],
}))

// 13a. Blocker 1 Counterexample A: Yaojiayin 7 discs, reach energyRegen 1.872000001 -> output
// Met build (ER = 2.808, lower damage) MUST strictly outrank unmet build (ER = 1.872, higher damage).
{
    const blocker1AInput = {
        ...yaoBaseInput,
        cinemaLevel: 0,
        settings: {
            ...yaoBaseInput.settings,
            objectiveMode: "priority",
            optimizationPriorities: [
                { type: "reach", stat: "energyRegen", value: 1.872000001 },
                { type: "output" },
            ],
        },
    }
    const bf = bruteForceTop10(yaoStore, blocker1AInput)
    assert.equal(bf.total, 2, "yaoStore has 2 legal combinations")
    assert.equal(bf.top10[0].rankingValues[0], 1, "blocker 1A brute-force #1 met bit === 1")
    assert.equal(bf.top10[0].rankingValues[1], 0, "blocker 1A brute-force #1 unmet slot === 0")
    assert.ok(Math.abs(bf.top10[0].panel.energyRegen - 2.808) < 1e-9, `blocker 1A #1 ER is 2.808 (got ${bf.top10[0].panel.energyRegen})`)
    assert.equal(bf.top10[1].rankingValues[0], 0, "blocker 1A brute-force #2 met bit === 0")
    assert.ok(Math.abs(bf.top10[1].panel.energyRegen - 1.872) < 1e-9, `blocker 1A #2 ER is 1.872 (got ${bf.top10[1].panel.energyRegen})`)
    assert.ok(bf.top10[1].score > bf.top10[0].score, "blocker 1A #2 (unmet 1.872) has higher raw damage than #1 (met 2.808)")

    const expectedSig = bfSig(bf.top10)
    const resPruned = optimizeDriveDiscs(catalog, yaoStore, {
        ...blocker1AInput,
        settings: { ...blocker1AInput.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true },
    })
    const resNoPrune = optimizeDriveDiscs(catalog, yaoStore, {
        ...blocker1AInput,
        settings: { ...blocker1AInput.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: false },
    })
    const resLegacy = optimizeDriveDiscs(catalog, yaoStore, {
        ...blocker1AInput,
        settings: { ...blocker1AInput.settings, algorithm: "exact-legacy", enableUpperBoundPruning: false },
    })
    const resBrowser = await createDriveDiscOptimizerRuntime().optimizeDriveDiscsAsync(catalog, yaoStore, {
        ...blocker1AInput,
        settings: { ...blocker1AInput.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true },
    })
    const resParallel = await optimizeDriveDiscsAsync(catalog, yaoStore, {
        ...blocker1AInput,
        settings: { ...blocker1AInput.settings, algorithm: "exact-super-bound-parallel", workerCount: 2 },
    })
    for (const [label, res] of [
        ["pruned", resPruned],
        ["unpruned", resNoPrune],
        ["legacy", resLegacy],
        ["browser", resBrowser],
        ["parallel", resParallel],
    ]) {
        assertSigClose(sigOf(res), expectedSig, `blocker 1A [${label}] matches brute-force exactly`)
    }
}

// 13b. Blocker 1 Counterexample B: 28 combos (26 high-dmg ER=1.92 + 2 low-dmg swing_jazz ER=2.16),
// reach energyRegen 1.920000001 -> output. Top 2 MUST be the 2 met ER=2.16 swing_jazz builds.
{
    const reach28Discs = [
        makeDisc("r1", 1, "zzz_wiki_1907", { stat: "hpFlat", value: 2200 }, [
            { stat: "hpPct", value: 12 }, { stat: "critRate", value: 7.2 }, { stat: "critDmg", value: 14.4 }, { stat: "hpFlat", value: 224 },
        ], 1),
        makeDisc("r2", 2, "zzz_wiki_1907", { stat: "atkFlat", value: 316 }, [
            { stat: "hpPct", value: 12 }, { stat: "critRate", value: 7.2 }, { stat: "critDmg", value: 14.4 }, { stat: "hpFlat", value: 224 },
        ], 2),
        makeDisc("r3", 3, "zzz_wiki_1907", { stat: "defFlat", value: 184 }, [
            { stat: "hpPct", value: 12 }, { stat: "critRate", value: 7.2 }, { stat: "critDmg", value: 14.4 }, { stat: "hpFlat", value: 224 },
        ], 3),
        makeDisc("r6", 6, "zzz_wiki_1907", { stat: "energyRegen", value: 60 }, [
            { stat: "hpPct", value: 15 }, { stat: "critRate", value: 7.2 }, { stat: "critDmg", value: 14.4 }, { stat: "hpFlat", value: 112 },
        ], 4),
        makeDisc("r4-yk-1", 4, "yunkui_tales", { stat: "critDmg", value: 48 }, [
            { stat: "hpPct", value: 15 }, { stat: "critRate", value: 12 }, { stat: "hpFlat", value: 224 }, { stat: "atkPct", value: 9 },
        ], 5),
        makeDisc("r4-yk-2", 4, "yunkui_tales", { stat: "critRate", value: 24 }, [
            { stat: "hpPct", value: 15 }, { stat: "critDmg", value: 24 }, { stat: "hpFlat", value: 224 }, { stat: "atkPct", value: 9 },
        ], 6),
        ...Array.from({ length: 13 }, (_, idx) =>
            makeDisc(`r5-yk-${idx + 1}`, 5, "yunkui_tales", { stat: "etherDmg", value: 30 }, [
                { stat: "hpPct", value: 12 }, { stat: "critRate", value: 7.2 + (idx % 5) * 2.4 }, { stat: "critDmg", value: 9.6 + Math.floor(idx / 5) * 4.8 }, { stat: "hpFlat", value: 112 },
            ], 7 + idx)),
        makeDisc("r4-sj", 4, "swing_jazz", { stat: "defPct", value: 30 }, [
            { stat: "defFlat", value: 15 }, { stat: "penFlat", value: 9 }, { stat: "anomalyProficiency", value: 9 }, { stat: "atkFlat", value: 19 },
        ], 20),
        makeDisc("r5-sj-1", 5, "swing_jazz", { stat: "defPct", value: 30 }, [
            { stat: "defFlat", value: 15 }, { stat: "penFlat", value: 9 }, { stat: "anomalyProficiency", value: 9 }, { stat: "atkFlat", value: 19 },
        ], 21),
        makeDisc("r5-sj-2", 5, "swing_jazz", { stat: "defPct", value: 30 }, [
            { stat: "defFlat", value: 30 }, { stat: "penFlat", value: 9 }, { stat: "anomalyProficiency", value: 9 }, { stat: "atkFlat", value: 19 },
        ], 22),
    ]
    const reach28Store = makeStore(reach28Discs)
    const reach28Input = {
        ...baseInput,
        settings: {
            ...baseInput.settings,
            objectiveMode: "priority",
            optimizationPriorities: [
                { type: "reach", stat: "energyRegen", value: 1.920000001 },
                { type: "output" },
            ],
            fourPieceSetIds: ["zzz_wiki_1907"],
            twoPieceSetIds: [],
        },
    }
    const bf = bruteForceTop10(reach28Store, reach28Input)
    assert.equal(bf.total, 28, "blocker 1B exact 28 legal combos")
    assert.equal(bf.top10[0].rankingValues[0], 1, "blocker 1B #1 met bit === 1")
    assert.equal(bf.top10[1].rankingValues[0], 1, "blocker 1B #2 met bit === 1")
    assert.equal(bf.top10[2].rankingValues[0], 0, "blocker 1B #3 met bit === 0")
    assert.ok(Math.abs(bf.top10[0].panel.energyRegen - 2.16) < 1e-9, "blocker 1B #1 ER === 2.16")
    assert.ok(Math.abs(bf.top10[1].panel.energyRegen - 2.16) < 1e-9, "blocker 1B #2 ER === 2.16")
    assert.ok(bf.top10[0].driveDiscs.some(d => d.id === "r4-sj") && bf.top10[1].driveDiscs.some(d => d.id === "r4-sj"))
    assert.ok(bf.top10[2].score > bf.top10[0].score, "blocker 1B #3 (unmet 1.92) outdamages #1 (met 2.16)")

    const expectedSig = bfSig(bf.top10)
    const resPruned = optimizeDriveDiscs(catalog, reach28Store, {
        ...reach28Input,
        settings: { ...reach28Input.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true },
    })
    const resNoPrune = optimizeDriveDiscs(catalog, reach28Store, {
        ...reach28Input,
        settings: { ...reach28Input.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: false },
    })
    const resLegacy = optimizeDriveDiscs(catalog, reach28Store, {
        ...reach28Input,
        settings: { ...reach28Input.settings, algorithm: "exact-legacy", enableUpperBoundPruning: false },
    })
    const resBrowser = await createDriveDiscOptimizerRuntime().optimizeDriveDiscsAsync(catalog, reach28Store, {
        ...reach28Input,
        settings: { ...reach28Input.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true },
    })
    const resParallel = await optimizeDriveDiscsAsync(catalog, reach28Store, {
        ...reach28Input,
        settings: { ...reach28Input.settings, algorithm: "exact-super-bound-parallel", workerCount: 2 },
    })
    for (const [label, res] of [
        ["pruned", resPruned],
        ["unpruned", resNoPrune],
        ["legacy", resLegacy],
        ["browser", resBrowser],
        ["parallel", resParallel],
    ]) {
        assertSigClose(sigOf(res), expectedSig, `blocker 1B [${label}] matches brute-force exactly`)
    }
}

// 13c. Blocker 2 Counterexample: 8-decimal rankingScore bucket boundary pruning bug
{
    assert.equal(rankingScore(1.9200000049995), 1.92)
    assert.equal(rankingScore(1.9200000050004997), 1.92000001)
    assert.equal(
        compareUpperBoundScalar(1.9200000050004997, 1.9200000049995, 1e-11),
        "explore",
        "compareUpperBoundScalar never prunes across 8-decimal rankingScore bucket boundary",
    )

    const boundaryDiscs = [
        makeDisc("b1", 1, "zzz_wiki_1907", { stat: "hpFlat", value: 2200 }, [
            { stat: "hpPct", value: 12 }, { stat: "critRate", value: 7.2 }, { stat: "critDmg", value: 14.4 }, { stat: "hpFlat", value: 224 },
        ], 1),
        makeDisc("b2", 2, "zzz_wiki_1907", { stat: "atkFlat", value: 316 }, [
            { stat: "hpPct", value: 12 }, { stat: "critRate", value: 7.2 }, { stat: "critDmg", value: 14.4 }, { stat: "hpFlat", value: 224 },
        ], 2),
        makeDisc("b3", 3, "zzz_wiki_1907", { stat: "defFlat", value: 184 }, [
            { stat: "hpPct", value: 12 }, { stat: "critRate", value: 7.2 }, { stat: "critDmg", value: 14.4 }, { stat: "hpFlat", value: 224 },
        ], 3),
        makeDisc("m6", 6, "zzz_wiki_1907", { stat: "energyRegen", value: 60 + 4.9995e-9 / 0.012 }, [
            { stat: "hpPct", value: 15 }, { stat: "critRate", value: 7.2 }, { stat: "critDmg", value: 14.4 }, { stat: "hpFlat", value: 112 },
        ], 4),
        makeDisc("b4-yk-1", 4, "yunkui_tales", { stat: "critDmg", value: 48 }, [
            { stat: "hpPct", value: 15 }, { stat: "critRate", value: 12 }, { stat: "hpFlat", value: 224 }, { stat: "atkPct", value: 9 },
        ], 5),
        makeDisc("b4-yk-2", 4, "yunkui_tales", { stat: "critRate", value: 24 }, [
            { stat: "hpPct", value: 15 }, { stat: "critDmg", value: 24 }, { stat: "hpFlat", value: 224 }, { stat: "atkPct", value: 9 },
        ], 6),
        ...Array.from({ length: 13 }, (_, idx) =>
            makeDisc(`b5-yk-${idx + 1}`, 5, "yunkui_tales", { stat: "etherDmg", value: 30 }, [
                { stat: "hpPct", value: 12 }, { stat: "critRate", value: 7.2 + (idx % 5) * 2.4 }, { stat: "critDmg", value: 9.6 + Math.floor(idx / 5) * 4.8 }, { stat: "hpFlat", value: 112 },
            ], 7 + idx)),
        makeDisc("m4-wp-tiny", 4, "woodpecker_electro", { stat: "defPct", value: 30 }, [
            { stat: "energyRegen", value: 1e-12 / 0.012 }, { stat: "defFlat", value: 15 }, { stat: "penFlat", value: 9 }, { stat: "anomalyProficiency", value: 9 },
        ], 20),
        makeDisc("b5-wp-1", 5, "woodpecker_electro", { stat: "defPct", value: 30 }, [
            { stat: "defFlat", value: 15 }, { stat: "penFlat", value: 9 }, { stat: "anomalyProficiency", value: 9 }, { stat: "atkFlat", value: 19 },
        ], 21),
        makeDisc("b5-wp-2", 5, "woodpecker_electro", { stat: "defPct", value: 30 }, [
            { stat: "defFlat", value: 30 }, { stat: "penFlat", value: 9 }, { stat: "anomalyProficiency", value: 9 }, { stat: "atkFlat", value: 19 },
        ], 22),
    ]
    const boundaryStore = makeStore(boundaryDiscs)
    const boundaryInput = {
        ...baseInput,
        settings: {
            ...baseInput.settings,
            objectiveMode: "priority",
            optimizationPriorities: [
                { type: "maximize", stat: "energyRegen" },
                { type: "output" },
            ],
            fourPieceSetIds: ["zzz_wiki_1907"],
            twoPieceSetIds: [],
        },
    }
    const resPruned = optimizeDriveDiscs(catalog, boundaryStore, {
        ...boundaryInput,
        settings: { ...boundaryInput.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true },
    })
    const resNoPrune = optimizeDriveDiscs(catalog, boundaryStore, {
        ...boundaryInput,
        settings: { ...boundaryInput.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: false },
    })
    const resLegacy = optimizeDriveDiscs(catalog, boundaryStore, {
        ...boundaryInput,
        settings: { ...boundaryInput.settings, algorithm: "exact-legacy", enableUpperBoundPruning: false },
    })
    const resBrowser = await createDriveDiscOptimizerRuntime().optimizeDriveDiscsAsync(catalog, boundaryStore, {
        ...boundaryInput,
        settings: { ...boundaryInput.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true },
    })
    const resParallel = await optimizeDriveDiscsAsync(catalog, boundaryStore, {
        ...boundaryInput,
        settings: { ...boundaryInput.settings, algorithm: "exact-super-bound-parallel", workerCount: 2 },
    })

    // Note: calculateInCombatPanel rounds outOfCombat.panel to 12 decimals, which collapses
    // 1.9200000049995 and 1.9200000050004997 to 1.920000005. Optimizer scoreOnly uses raw
    // IEEE-754 floats where the two sit on opposite sides of the 8-decimal rankingScore bucket.
    const bf = bruteForceTop10(boundaryStore, boundaryInput)
    assert.equal(bf.total, 28, "blocker 2 exact 28 legal combos")
    assert.equal(resLegacy.results.length, 10, "blocker 2 returns top 10")
    assert.ok(resLegacy.results[0].driveDiscs.some(d => d.id === "m4-wp-tiny"), "blocker 2 #1 contains m4-wp-tiny")
    assert.ok(resLegacy.results[1].driveDiscs.some(d => d.id === "m4-wp-tiny"), "blocker 2 #2 contains m4-wp-tiny")
    assert.equal(rankingScore(resLegacy.results[0].rankingValues[0]), 1.92000001, "blocker 2 #1 bucket is 1.92000001")
    assert.equal(rankingScore(resLegacy.results[2].rankingValues[0]), 1.92, "blocker 2 #3 bucket is 1.92")
    assert.ok(Math.abs(resLegacy.results[0].rankingValues[0] - 1.9200000050004997) < 1e-13,
        `blocker 2 #1 ER is ~1.9200000050004997 (got ${resLegacy.results[0].rankingValues[0]})`)
    assert.ok(resLegacy.results[2].score > resLegacy.results[0].score, "blocker 2 #3 has higher raw damage than #1")

    // The 1e-11 minimum tolerance places the effective cutoff between the
    // raw values. Checking the rounded combat panel would admit all 28.
    for (const [algorithm, enableUpperBoundPruning] of [
        ["exact-legacy", false], ["exact-super-bound", false],
        ["exact-super-bound", true], ["exact-super-bound-parallel", true],
    ]) {
        const request = { ...boundaryInput, settings: {
            ...boundaryInput.settings, algorithm, enableUpperBoundPruning,
            workerCount: 2, minimums: { energyRegen: 1.92000000501 },
        } }
        const limited = algorithm === "exact-super-bound-parallel"
            ? await optimizeDriveDiscsAsync(catalog, boundaryStore, request)
            : optimizeDriveDiscs(catalog, boundaryStore, request)
        assert.equal(limited.results.length, 2)
        assert.deepEqual(limited.results.map(r => r.driveDiscIdsBySlot), resLegacy.results.slice(0, 2).map(r => r.driveDiscIdsBySlot))
        for (const row of limited.results) {
            assert.ok(row.objectiveValues.energyRegen > 1.920000005)
            assert.equal(row.data.outOfCombat.panel.energyRegen, 1.920000005)
        }
    }

    const expectedSig = sigOf(resLegacy)
    for (const [label, res] of [
        ["pruned", resPruned],
        ["unpruned", resNoPrune],
        ["legacy", resLegacy],
        ["browser", resBrowser],
        ["parallel", resParallel],
    ]) {
        assertSigClose(sigOf(res), expectedSig, `blocker 2 [${label}] matches exact-legacy Top 10`)
    }
}

// 13. Blocker regression: exact 1.92005 ER vs 1.92 ER across 28+ combinations (only 2 reach 1.92005 with lower damage)
{
    const erDelta = 0.0041666667 // 1.2 * 0.00004166667 = 0.00005 -> 1.92005 vs 1.92
    const tinyErDiscs = [
        // Slot 1: 2 discs (both identical ER, one lower dmg)
        makeDisc("er1-hi", 1, "zzz_wiki_1907", { stat: "hpFlat", value: 2200 }, [
            { stat: "hpPct", value: 12 }, { stat: "critRate", value: 9.6 }, { stat: "critDmg", value: 19.2 }, { stat: "hpFlat", value: 224 },
        ], 1),
        makeDisc("er1-lo", 1, "zzz_wiki_1907", { stat: "hpFlat", value: 2200 }, [
            { stat: "hpPct", value: 12 }, { stat: "critRate", value: 2.4 }, { stat: "critDmg", value: 4.8 }, { stat: "hpFlat", value: 112 },
        ], 2),
        // Slot 2: 2 discs (low/hi dmg)
        makeDisc("er2-hi", 2, "zzz_wiki_1907", { stat: "atkFlat", value: 316 }, [
            { stat: "hpPct", value: 12 }, { stat: "critRate", value: 9.6 }, { stat: "critDmg", value: 19.2 }, { stat: "hpFlat", value: 224 },
        ], 3),
        makeDisc("er2-lo", 2, "zzz_wiki_1907", { stat: "atkFlat", value: 316 }, [
            { stat: "hpPct", value: 12 }, { stat: "critRate", value: 2.4 }, { stat: "critDmg", value: 4.8 }, { stat: "hpFlat", value: 112 },
        ], 4),
        // Slot 3: 1 disc
        makeDisc("er3", 3, "zzz_wiki_1907", { stat: "defFlat", value: 184 }, [
            { stat: "hpPct", value: 12 }, { stat: "critRate", value: 7.2 }, { stat: "critDmg", value: 14.4 }, { stat: "hpFlat", value: 224 },
        ], 5),
        // Slot 4: 2 discs
        makeDisc("er4-hi", 4, "yunkui_tales", { stat: "critDmg", value: 48 }, [
            { stat: "hpPct", value: 12 }, { stat: "critRate", value: 9.6 }, { stat: "hpFlat", value: 224 }, { stat: "atkPct", value: 6 },
        ], 6),
        makeDisc("er4-lo", 4, "yunkui_tales", { stat: "hpPct", value: 30 }, [
            { stat: "critRate", value: 2.4 }, { stat: "critDmg", value: 4.8 }, { stat: "hpFlat", value: 112 }, { stat: "atkPct", value: 3 },
        ], 7),
        // Slot 5: 2 discs (one with +0.00005 ER on only 1 combo? Put +erDelta on slot 6 paired with specific slot 5)
        makeDisc("er5-a", 5, "yunkui_tales", { stat: "etherDmg", value: 30 }, [
            { stat: "hpPct", value: 12 }, { stat: "critRate", value: 9.6 }, { stat: "critDmg", value: 19.2 }, { stat: "hpFlat", value: 224 },
        ], 8),
        makeDisc("er5-b", 5, "yunkui_tales", { stat: "hpPct", value: 30 }, [
            { stat: "critRate", value: 7.2 }, { stat: "critDmg", value: 14.4 }, { stat: "hpFlat", value: 224 }, { stat: "atkPct", value: 3 },
        ], 9),
        // Slot 6: 2 discs: er6-base (60% -> 1.92, high dmg) and er6-tiny (60.0041666667% -> 1.92005, very low dmg)
        makeDisc("er6-base", 6, "zzz_wiki_1907", { stat: "energyRegen", value: 60 }, [
            { stat: "hpPct", value: 18 }, { stat: "critRate", value: 12 }, { stat: "critDmg", value: 24 }, { stat: "hpFlat", value: 336 },
        ], 10),
        makeDisc("er6-tiny", 6, "zzz_wiki_1907", { stat: "energyRegen", value: 60 + erDelta }, [
            { stat: "defFlat", value: 15 }, { stat: "penFlat", value: 9 }, { stat: "anomalyProficiency", value: 9 }, { stat: "atkFlat", value: 19 },
        ], 11),
    ]
    // Constrain to make exact 2 combinations use er6-tiny? Actually with 2x2x1x2x2x2 = 32 combos,
    // half use er6-tiny. Instead, give 28 combos at 1.92 and exactly 2 at 1.92005 via 6th-slot set synergy:
    // Use 4pc zzz_wiki_1907 on 1/2/3/6, plus 2pc yunkui_tales on 4/5 -> 2x2x1x2x2 = 16 combos on 4/5.
    // Put 2 extra 1-slot + 1 extra 5-slot (wait: even simpler, put 1-slot with 60 -> 1*2*1*2*2 = 8, or just use 32 combos with 2 combos exceeding 1.92 via 2pc swing_jazz? No, swing_jazz is 2.16).
    // With a custom base-disc setup:
    // 1(2) x 2(2) x 3(1) x 4(2) x 5(2) x 6(2) gives 32. We want EXACTLY 2 combos with 1.92005 and 26+ with 1.92!
    // Easy: use 4pc zzz_wiki_1907 with free 2pc!
    // Slot 1: 1 disc (1907), Slot 2: 1 disc (1907), Slot 3: 1 disc (1907), Slot 6: 2 discs (1907, one base 60, one 60)
    // Wait: use 2pc yunkui_tales (normal ER) + 2pc zzz_wiki_custom? No, use 1907 on 1/2/3/4 (4pc) and 5/6 free 2pc?
    // Even simpler: keep 1(1), 2(1), 3(1), 4(3 yunkui_tales), 5(2 yunkui_tales), 6(1 er6-base 1907) -> that's 6.
    // Use 1(1), 2(1), 3(1), 4(7 yunkui_tales), 5(4 yunkui_tales) = 28 combos with er=1.92, AND add 1 disc on 4 (er4-tiny-a, swing_jazz? no, yunkui_tales with +erDelta)!
    // Wait: putting +erDelta on 1 disc in slot 4 (with 1 disc in slot 5? No, slot 4 pairs with all 4 in slot 5 -> 4 combos).
    // How about 1(2 yunkui? No, 1/2/3 1907):
    // 1: [d1-a (1907), d1-b (1907)] -> 2
    // 2: [d2-a (1907), d2-b (1907)] -> 2
    // 3: [d3-a (1907)] -> 1
    // 4: [d4-a (1907), d4-b (1907)] -> 2 (4pc 1907 already covered on 1,2,3,4!)
    // Wait, with 1/2/3/6 = 1907 and 4/5 = yunkui_tales (normal):
    //   Wait: if we allow 6x 1907 or 4x 1907 + 2x yunkui_tales:
    //   We want EXACTLY 2 combos with er=1.92005!
    //   Suppose:
    //   - 1 has 1 disc (1907, base)
    //   - 2 has 1 disc (1907, base)
    //   - 3 has 1 disc (1907, base)
    //   - 6 has 1 disc (1907, er=60, high dmg)
    //   - 4 has 2 discs (yunkui_tales, high dmg) + 1 disc (woodpecker_electro, +erDelta, LOW dmg)
    //   - 5 has 13 discs (yunkui_tales, high dmg) + 2 discs (woodpecker_electro, base, LOW dmg)
    //   With 4pc=1907 and free 2pc:
    //   - 2 x 13 = 26 legal combos (4pc 1907 + 2pc yunkui_tales) with ER = 1.92 and HIGH damage!
    //   - 1 x 2 = 2 legal combos (4pc 1907 + 2pc woodpecker_electro) with ER = 1.92005 and LOW damage!
    //   Total = EXACTLY 28 legal combos!
    void tinyErDiscs
    const exact28Discs = [
        makeDisc("m1", 1, "zzz_wiki_1907", { stat: "hpFlat", value: 2200 }, [
            { stat: "hpPct", value: 12 }, { stat: "critRate", value: 7.2 }, { stat: "critDmg", value: 14.4 }, { stat: "hpFlat", value: 224 },
        ], 1),
        makeDisc("m2", 2, "zzz_wiki_1907", { stat: "atkFlat", value: 316 }, [
            { stat: "hpPct", value: 12 }, { stat: "critRate", value: 7.2 }, { stat: "critDmg", value: 14.4 }, { stat: "hpFlat", value: 224 },
        ], 2),
        makeDisc("m3", 3, "zzz_wiki_1907", { stat: "defFlat", value: 184 }, [
            { stat: "hpPct", value: 12 }, { stat: "critRate", value: 7.2 }, { stat: "critDmg", value: 14.4 }, { stat: "hpFlat", value: 224 },
        ], 3),
        makeDisc("m6", 6, "zzz_wiki_1907", { stat: "energyRegen", value: 60 }, [
            { stat: "hpPct", value: 15 }, { stat: "critRate", value: 7.2 }, { stat: "critDmg", value: 14.4 }, { stat: "hpFlat", value: 112 },
        ], 4),
        // 2x 13 = 26 high-damage yunkui_tales 2pc combos with ER = 1.92
        makeDisc("m4-yk-1", 4, "yunkui_tales", { stat: "critDmg", value: 48 }, [
            { stat: "hpPct", value: 15 }, { stat: "critRate", value: 12 }, { stat: "hpFlat", value: 224 }, { stat: "atkPct", value: 9 },
        ], 5),
        makeDisc("m4-yk-2", 4, "yunkui_tales", { stat: "critRate", value: 24 }, [
            { stat: "hpPct", value: 15 }, { stat: "critDmg", value: 24 }, { stat: "hpFlat", value: 224 }, { stat: "atkPct", value: 9 },
        ], 6),
        ...Array.from({ length: 13 }, (_, idx) =>
            makeDisc(`m5-yk-${idx + 1}`, 5, "yunkui_tales", { stat: "etherDmg", value: 30 }, [
                { stat: "hpPct", value: 12 }, { stat: "critRate", value: 7.2 + (idx % 5) * 2.4 }, { stat: "critDmg", value: 9.6 + Math.floor(idx / 5) * 4.8 }, { stat: "hpFlat", value: 112 },
            ], 7 + idx)),
        // 1x 2 = 2 low-damage woodpecker_electro 2pc combos with ER = 1.92005
        makeDisc("m4-wp-tiny", 4, "woodpecker_electro", { stat: "defPct", value: 30 }, [
            { stat: "energyRegen", value: erDelta }, { stat: "defFlat", value: 15 }, { stat: "penFlat", value: 9 }, { stat: "anomalyProficiency", value: 9 },
        ], 20),
        makeDisc("m5-wp-1", 5, "woodpecker_electro", { stat: "defPct", value: 30 }, [
            { stat: "defFlat", value: 15 }, { stat: "penFlat", value: 9 }, { stat: "anomalyProficiency", value: 9 }, { stat: "atkFlat", value: 19 },
        ], 21),
        makeDisc("m5-wp-2", 5, "woodpecker_electro", { stat: "defPct", value: 30 }, [
            { stat: "defFlat", value: 30 }, { stat: "penFlat", value: 9 }, { stat: "anomalyProficiency", value: 9 }, { stat: "atkFlat", value: 19 },
        ], 22),
    ]
    const exact28Store = makeStore(exact28Discs)
    const exact28Input = {
        ...baseInput,
        settings: {
            ...baseInput.settings,
            objectiveMode: "priority",
            optimizationPriorities: [
                { type: "maximize", stat: "energyRegen" },
                { type: "output" },
            ],
            fourPieceSetIds: ["zzz_wiki_1907"],
            twoPieceSetIds: [],
        },
    }
    const bf = bruteForceTop10(exact28Store, exact28Input)
    assert.equal(bf.total, 28, "exact 28 legal combinations")
    const highErCount = bf.rows.filter(r => r.panel.energyRegen > 1.92001).length
    assert.equal(highErCount, 2, `exactly 2 combos exceed 1.92 ER (got ${highErCount})`)
    assert.ok(Math.abs(bf.top10[0].panel.energyRegen - 1.92005) < 1e-6, `top1 ER is 1.92005 (got ${bf.top10[0].panel.energyRegen})`)
    assert.ok(Math.abs(bf.top10[1].panel.energyRegen - 1.92005) < 1e-6, `top2 ER is 1.92005 (got ${bf.top10[1].panel.energyRegen})`)
    assert.ok(bf.top10[2].score > bf.top10[0].score, "rank 3 (ER 1.92) has strictly higher damage than rank 1 (ER 1.92005)")

    const expectedSig = bfSig(bf.top10)
    const resPruned = optimizeDriveDiscs(catalog, exact28Store, {
        ...exact28Input,
        settings: { ...exact28Input.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true },
    })
    const resNoPrune = optimizeDriveDiscs(catalog, exact28Store, {
        ...exact28Input,
        settings: { ...exact28Input.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: false },
    })
    const resLegacy = optimizeDriveDiscs(catalog, exact28Store, {
        ...exact28Input,
        settings: { ...exact28Input.settings, algorithm: "exact-legacy", enableUpperBoundPruning: false },
    })
    const resBrowser = await createDriveDiscOptimizerRuntime().optimizeDriveDiscsAsync(catalog, exact28Store, {
        ...exact28Input,
        settings: { ...exact28Input.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true },
    })
    const resParallel = await optimizeDriveDiscsAsync(catalog, exact28Store, {
        ...exact28Input,
        settings: { ...exact28Input.settings, algorithm: "exact-super-bound-parallel", workerCount: 2 },
    })

    for (const [label, res] of [
        ["pruned", resPruned],
        ["unpruned", resNoPrune],
        ["legacy", resLegacy],
        ["browser", resBrowser],
        ["parallel", resParallel],
    ]) {
        assert.equal(res.results.length, 10, `1.92005 ER [${label}] returns exactly 10 results`)
        assertSigClose(sigOf(res), expectedSig, `1.92005 ER [${label}] matches brute-force Top 10 exactly`)
    }
}

// 14. Deterministic randomized small-scale exhaustive fuzz suite (24 cases across Robin/Yaojiayin/Lucy/Rina)
{
    function createRng(seed) {
        let s = seed >>> 0
        return () => {
            s = (s * 1664525 + 1013904223) >>> 0
            return s / 0x100000000
        }
    }
    const pick = (rng, list) => list[Math.floor(rng() * list.length)]

    const fuzzAgents = [
        {
            id: "robin",
            wEngineId: "zzz_wiki_2333",
            fourSet: "zzz_wiki_1907",
            altSets: ["yunkui_tales", "swing_jazz", "woodpecker_electro"],
            combatBuffs: { activeBuffIds: ["agent:robin.corePassive", "agent:robin.skill.guardian_aria", "agent:robin.skill.guardian_aria_beat"] },
            damage: baseInput.damage,
            stats: ["hp", "energyRegen"],
            subStats: ["hpPct", "hpFlat", "critRate", "critDmg", "atkPct", "defFlat"],
            slot4Mains: [{ stat: "hpPct", value: 30 }, { stat: "critDmg", value: 48 }, { stat: "critRate", value: 24 }],
            slot5Mains: [{ stat: "hpPct", value: 30 }, { stat: "etherDmg", value: 30 }],
            slot6Mains: [{ stat: "energyRegen", value: 60 }, { stat: "hpPct", value: 30 }],
            microStat: "energyRegen",
        },
        {
            id: "yaojiayin",
            wEngineId: "zzz_wiki_1107",
            fourSet: "moonlight_lullaby",
            altSets: ["zzz_wiki_1001", "swing_jazz"],
            combatBuffs: { activeBuffIds: ["agent:yaojiayin.corePassive", "agent:yaojiayin.skill.aria_buff"] },
            damage: yaoBaseInput.damage,
            stats: ["atk", "energyRegen"],
            subStats: ["atkPct", "atkFlat", "critRate", "critDmg", "hpFlat", "defFlat"],
            slot4Mains: [{ stat: "atkPct", value: 30 }, { stat: "critRate", value: 24 }],
            slot5Mains: [{ stat: "atkPct", value: 30 }, { stat: "etherDmg", value: 30 }],
            slot6Mains: [{ stat: "atkPct", value: 30 }, { stat: "energyRegen", value: 60 }],
            microStat: "energyRegen",
        },
        {
            id: "lucy",
            wEngineId: "zzz_wiki_486",
            fourSet: "moonlight_lullaby",
            altSets: ["swing_jazz", "zzz_wiki_1001"],
            combatBuffs: { activeBuffIds: ["agent:lucy.skill.cheer_on"] },
            damage: lucyBaseInput.damage,
            stats: ["atk", "energyRegen"],
            subStats: ["atkPct", "atkFlat", "critRate", "critDmg", "hpFlat", "defFlat"],
            slot4Mains: [{ stat: "atkPct", value: 30 }, { stat: "critRate", value: 24 }],
            slot5Mains: [{ stat: "atkPct", value: 30 }, { stat: "fireDmg", value: 30 }],
            slot6Mains: [{ stat: "atkPct", value: 30 }, { stat: "energyRegen", value: 60 }],
            microStat: "energyRegen",
        },
        {
            id: "rina",
            wEngineId: "zzz_wiki_218",
            fourSet: "moonlight_lullaby",
            altSets: ["puffer_electro", "swing_jazz"],
            combatBuffs: { activeBuffIds: ["agent:rina.corePassive"] },
            damage: rinaBaseInput.damage,
            stats: ["penRatio", "energyRegen"],
            subStats: ["atkPct", "critRate", "critDmg", "hpFlat", "defFlat"],
            slot4Mains: [{ stat: "critRate", value: 24 }, { stat: "critDmg", value: 48 }],
            slot5Mains: [{ stat: "penRatio", value: 24 }, { stat: "electricDmg", value: 30 }],
            slot6Mains: [{ stat: "energyRegen", value: 60 }, { stat: "atkPct", value: 30 }],
            microStat: "penRatio",
        },
    ]

    const toUiTarget = (stat, rawPanelVal) => stat === "penRatio" ? rawPanelVal * 100 : rawPanelVal

    // 14. Decoupled 4-agent x 4-mode cross-product exhaustive fuzz suite (24 cases)
    for (let caseIdx = 0; caseIdx < 24; caseIdx += 1) {
        const rng = createRng(20261226 + caseIdx * 97)
        const agentIdx = Math.floor(caseIdx / 4) % fuzzAgents.length
        const cfg = fuzzAgents[agentIdx]
        const mode = caseIdx % 4
        const discs = []
        let seq = 1
        // Guarantee a healthy 4+2 pool of ~16–32 legal builds
        const addRandomSubs = (includeMicro) => {
            const subs = []
            const pool = [...cfg.subStats]
            for (let k = 0; k < 3; k++) {
                const stat = pool.splice(Math.floor(rng() * pool.length), 1)[0]
                const mult = 1 + Math.floor(rng() * 4)
                const baseVal = stat === "hpPct" || stat === "atkPct" ? 3
                    : stat === "critRate" ? 2.4
                    : stat === "critDmg" ? 4.8
                    : stat === "hpFlat" ? 112
                    : stat === "atkFlat" ? 19
                    : 15
                subs.push({ stat, value: baseVal * mult })
            }
            if (includeMicro) {
                // Inject sub-1e-4 panel delta (e.g. 0.00003 on ER or 0.00004 on penRatio)
                subs.push({ stat: cfg.microStat, value: 0.002 + Math.floor(rng() * 6) * 0.0008 })
            } else {
                const stat = pool[Math.floor(rng() * pool.length)]
                subs.push({ stat, value: stat === "defFlat" ? 15 : 19 })
            }
            return subs
        }

        discs.push(makeDisc(`f-${caseIdx}-1`, 1, cfg.fourSet, { stat: "hpFlat", value: 2200 }, addRandomSubs(false), seq++))
        discs.push(makeDisc(`f-${caseIdx}-2`, 2, cfg.fourSet, { stat: "atkFlat", value: 316 }, addRandomSubs(false), seq++))
        discs.push(makeDisc(`f-${caseIdx}-3`, 3, cfg.fourSet, { stat: "defFlat", value: 184 }, addRandomSubs(false), seq++))
        const altSet = pick(rng, cfg.altSets)
        for (let i = 0; i < 2; i++) {
            discs.push(makeDisc(`f-${caseIdx}-4a-${i}`, 4, cfg.fourSet, pick(rng, cfg.slot4Mains), addRandomSubs(i === 0), seq++))
            discs.push(makeDisc(`f-${caseIdx}-4b-${i}`, 4, altSet, pick(rng, cfg.slot4Mains), addRandomSubs(i === 1), seq++))
        }
        for (let i = 0; i < 2; i++) {
            discs.push(makeDisc(`f-${caseIdx}-5a-${i}`, 5, cfg.fourSet, pick(rng, cfg.slot5Mains), addRandomSubs(false), seq++))
            discs.push(makeDisc(`f-${caseIdx}-5b-${i}`, 5, altSet, pick(rng, cfg.slot5Mains), addRandomSubs(true), seq++))
        }
        for (let i = 0; i < 2; i++) {
            discs.push(makeDisc(`f-${caseIdx}-6-${i}`, 6, cfg.fourSet, pick(rng, cfg.slot6Mains), addRandomSubs(i === 1), seq++))
        }

        const store = makeStore(discs)
        const probeInput = {
            ownerId: "default",
            agentId: cfg.id,
            coreSkillLevel: "F",
            cinemaLevel: 0,
            wEngineId: cfg.wEngineId,
            wEngineModificationLevel: 1,
            combatBuffs: cfg.combatBuffs,
            damage: cfg.damage,
            settings: {
                objectiveMode: "priority",
                optimizationPriorities: [{ type: "maximize", stat: cfg.stats[0] }, { type: "output" }],
                fourPieceSetIds: [cfg.fourSet],
                twoPieceSetIds: [],
                mainStatLimits: { "4": [], "5": [], "6": [] },
                minimums: {},
            },
        }
        const probe = bruteForceTop10(store, probeInput)
        assert.ok(probe.total >= 12, `fuzz case ${caseIdx} (${cfg.id}) has >= 12 legal combos (got ${probe.total})`)

        const distinctFor = (stat) => [...new Set(probe.rows.map(r => Number(r.panel[stat] ?? 0)))].sort((a, b) => a - b)
        const midpointOf = (stat) => {
            const vals = distinctFor(stat)
            if (vals.length < 2) return toUiTarget(stat, vals[0] ?? 1)
            // Prefer the closest adjacent pair (< 1e-4 if available) half the time!
            let pairIdx = Math.floor(rng() * (vals.length - 1))
            if (caseIdx % 2 === 0) {
                let bestGap = Number.POSITIVE_INFINITY
                for (let j = 0; j < vals.length - 1; j++) {
                    const gap = vals[j + 1] - vals[j]
                    if (gap > 1e-9 && gap < bestGap) {
                        bestGap = gap
                        pairIdx = j
                    }
                }
            }
            const mid = (vals[pairIdx] + vals[pairIdx + 1]) / 2
            return toUiTarget(stat, mid)
        }

        const [s1, s2] = cfg.stats
        const priorities = mode === 0
            ? [{ type: "reach", stat: s1, value: midpointOf(s1) }, { type: "maximize", stat: s2 }, { type: "output" }]
            : mode === 1
                ? [{ type: "reach", stat: s1, value: midpointOf(s1) }, { type: "reach", stat: s2, value: midpointOf(s2) }, { type: "output" }]
                : mode === 2
                    ? [{ type: "maximize", stat: s2 }, { type: "reach", stat: s1, value: midpointOf(s1) }, { type: "output" }]
                    : [{ type: "reach", stat: s2, value: midpointOf(s2) }, { type: "output" }]

        const testInput = {
            ...probeInput,
            settings: { ...probeInput.settings, optimizationPriorities: priorities },
        }
        const bf = bruteForceTop10(store, testInput)
        const expected = bfSig(bf.top10)

        const pruned = optimizeDriveDiscs(catalog, store, {
            ...testInput,
            settings: { ...testInput.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true },
        })
        const unpruned = optimizeDriveDiscs(catalog, store, {
            ...testInput,
            settings: { ...testInput.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: false },
        })
        const legacy = optimizeDriveDiscs(catalog, store, {
            ...testInput,
            settings: { ...testInput.settings, algorithm: "exact-legacy", enableUpperBoundPruning: false },
        })
        const browser = await createDriveDiscOptimizerRuntime().optimizeDriveDiscsAsync(catalog, store, {
            ...testInput,
            settings: { ...testInput.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true },
        })
        assertSigClose(sigOf(pruned), expected, `fuzz case ${caseIdx} (${cfg.id} mode ${mode}): pruned matches brute-force`)
        assertSigClose(sigOf(unpruned), expected, `fuzz case ${caseIdx} (${cfg.id} mode ${mode}): unpruned matches brute-force`)
        assertSigClose(sigOf(legacy), expected, `fuzz case ${caseIdx} (${cfg.id} mode ${mode}): legacy matches brute-force`)
        assertSigClose(sigOf(browser), expected, `fuzz case ${caseIdx} (${cfg.id} mode ${mode}): browser matches brute-force`)
        if (caseIdx < 16 && caseIdx % 4 === agentIdx) {
            const parallel = await optimizeDriveDiscsAsync(catalog, store, {
                ...testInput,
                settings: { ...testInput.settings, algorithm: "exact-super-bound-parallel", workerCount: 2 },
            })
            assertSigClose(sigOf(parallel), expected, `fuzz case ${caseIdx} (${cfg.id} mode ${mode}): parallel matches brute-force`)
        }
    }
}

// 15. Normalization, validation (items 3 & 4), dynamic percent unit (item 5), and narrow catch (items 8 & 9)
{
    // Item 4: normalizeOptimizationPriorities forces output strictly to tail
    assert.deepEqual(
        normalizeOptimizationPriorities([
            { type: "output" },
            { type: "maximize", stat: "hp" },
        ]),
        [
            { type: "maximize", stat: "hp" },
            { type: "output" },
        ],
        "normalizeOptimizationPriorities moves leading output to tail",
    )
    assert.deepEqual(
        normalizeOptimizationPriorities([
            { type: "output" },
            { type: "maximize", stat: "hp" },
            { type: "maximize", stat: "atk" },
            { type: "maximize", stat: "def" },
            { type: "maximize", stat: "energyRegen" },
            { type: "maximize", stat: "critRate" },
        ]),
        [
            { type: "maximize", stat: "hp" },
            { type: "maximize", stat: "atk" },
            { type: "maximize", stat: "def" },
            { type: "maximize", stat: "energyRegen" },
            { type: "output" },
        ],
        "normalizeOptimizationPriorities caps stat rules at MAX-1 and keeps unique output at tail",
    )

    // Item 4 validation: output not at last index rejected
    const badOutputOrderAgent = JSON.parse(JSON.stringify(robin))
    badOutputOrderAgent.preferredDriveDiscs.optimizationPriorities = [
        { type: "output" },
        { type: "maximize", stat: "hp" },
    ]
    const badOrderResult = validateMaintenanceItem("agents", badOutputOrderAgent, {
        driveDiscSets: catalog.driveDiscSets,
        agentSkills: catalog.agentSkills,
    })
    assert.equal(badOrderResult.ok, false)
    assert.ok(
        badOrderResult.errors.some(err => String(err).includes("输出最大化目标必须放在优先级列表最后一位。")),
        "validateMaintenanceItem rejects output target before last index",
    )

    // Item 3 validation: defaultObjectiveMode="priority" requires >= 1 valid stat rule
    for (const badPriorities of [[], [{ type: "output" }], undefined]) {
        const badPriorityAgent = JSON.parse(JSON.stringify(robin))
        badPriorityAgent.preferredDriveDiscs.defaultObjectiveMode = "priority"
        if (badPriorities === undefined) {
            delete badPriorityAgent.preferredDriveDiscs.optimizationPriorities
        } else {
            badPriorityAgent.preferredDriveDiscs.optimizationPriorities = badPriorities
        }
        const res = validateMaintenanceItem("agents", badPriorityAgent, {
            driveDiscSets: catalog.driveDiscSets,
            agentSkills: catalog.agentSkills,
        })
        assert.equal(res.ok, false)
        assert.ok(
            res.errors.some(err => String(err).includes("默认优化模式为属性优先时，至少需要配置 1 项局外属性目标。")),
            `validateMaintenanceItem rejects priority mode with ${JSON.stringify(badPriorities)}`,
        )
    }

    // Item 5: dynamic penRatio formula in valid maintenance units ("storedValue" and "storedPercent")
    const makePenAgent = (sourceUnit, expression) => {
        const clone = JSON.parse(JSON.stringify(rina))
        clone.combatBuffs.sharedMechanisms = [
            ...(Array.isArray(clone.combatBuffs.sharedMechanisms) ? clone.combatBuffs.sharedMechanisms : []),
            {
                id: "pen_share",
                name: { zhCN: "穿透共享" },
                effects: [
                    {
                        id: "pen_share_rule",
                        type: "formula",
                        stat: "penRatio",
                        source: {
                            kind: "outOfCombatStat",
                            stat: "penRatio",
                            unit: sourceUnit,
                            variable: "x",
                            label: { zhCN: "局外穿透率" },
                        },
                        formula: { expression, parameters: {} },
                    },
                ],
            },
        ]
        clone.preferredDriveDiscs = {
            ...(clone.preferredDriveDiscs ?? {}),
            defaultObjectiveMode: "priority",
            optimizationPriorities: [
                { type: "reach", stat: "penRatio", targetSource: { kind: "mechanismCap", mechanismId: "pen_share" } },
                { type: "output" },
            ],
        }
        return clone
    }
    const decimalAgent = makePenAgent("storedValue", "clamp(x * 0.25 + 0.12, 0, 0.30)")
    const percentAgent = makePenAgent("storedPercent", "clamp(x * 0.25 + 12, 0, 30)")
    assert.equal(
        validateMaintenanceItem("agents", decimalAgent, { driveDiscSets: catalog.driveDiscSets, agentSkills: catalog.agentSkills }).ok,
        true,
        "storedValue penRatio test agent passes validateMaintenanceItem",
    )
    assert.equal(
        validateMaintenanceItem("agents", percentAgent, { driveDiscSets: catalog.driveDiscSets, agentSkills: catalog.agentSkills }).ok,
        true,
        "storedPercent penRatio test agent passes validateMaintenanceItem",
    )
    const decCap = resolveMechanismCapTarget(decimalAgent, { kind: "mechanismCap", mechanismId: "pen_share" }, { stat: "penRatio" })
    const pctCap = resolveMechanismCapTarget(percentAgent, { kind: "mechanismCap", mechanismId: "pen_share" }, { stat: "penRatio" })
    assert.equal(decCap?.value, 72, "storedValue formula penRatio solves to UI 72%")
    assert.equal(pctCap?.value, 72, "storedPercent formula penRatio solves to UI 72%")
    const decResolved = resolveOptimizationPriorities(decimalAgent.preferredDriveDiscs.optimizationPriorities, { agent: decimalAgent })
    const pctResolved = resolveOptimizationPriorities(percentAgent.preferredDriveDiscs.optimizationPriorities, { agent: percentAgent })
    assert.equal(decResolved[0].value, 72)
    assert.equal(decResolved[0].targetValue, 0.72, "storedValue formula targetValue is 0.72 (not 0.0072)")
    assert.equal(pctResolved[0].value, 72)
    assert.equal(pctResolved[0].targetValue, 0.72, "storedPercent formula targetValue is 0.72 (not 0.0072)")
    assert.equal(rankingVectorLength(decResolved), 3, "reach(2) + output(1) === 3")

    // P2-1: Unified main-agent formula vs cap-inversion semantics (distinguishing teammate-only input limits)
    // (a) Self-consumed mechanism: projectRuleSource(..., "self") strips source.integer/min/max (teammate manual-input only),
    //     so BOTH calculateInCombatPanel AND resolveMechanismCapTarget evaluate the continuous unclipped out-of-combat panel stat.
    {
        const qianxiaEr = cleanMaintenanceItem("agents", JSON.parse(JSON.stringify(qianxia)), {})
        const erMech = qianxiaEr.combatBuffs.sharedMechanisms.find(m => m.id === "angelic_harmony_atk")
        erMech.effects[0].source = {
            ...erMech.effects[0].source,
            kind: "outOfCombatStat",
            stat: "energyRegen",
            unit: "storedValue",
            integer: true,
        }
        erMech.effects[0].formula = { expression: "clamp(x, 0, 2)", parameters: {} }
        qianxiaEr.preferredDriveDiscs.optimizationPriorities = [
            { type: "reach", stat: "energyRegen", targetSource: { kind: "mechanismCap", mechanismId: "angelic_harmony_atk" } },
            { type: "output" },
        ]
        const cleanedQianxiaEr = cleanMaintenanceItem("agents", qianxiaEr, {})
        assert.equal(
            validateMaintenanceItem("agents", cleanedQianxiaEr, { driveDiscSets: catalog.driveDiscSets, agentSkills: catalog.agentSkills }).ok,
            true,
            "self-consumed Qianxia energyRegen mechanism with integer=true passes clean + validation",
        )
        const selfErCap = resolveMechanismCapTarget(cleanedQianxiaEr, { kind: "mechanismCap", mechanismId: "angelic_harmony_atk" }, {
            stat: "energyRegen",
            coreSkillLevel: "F",
        })
        assert.equal(selfErCap?.value, 2, "self-consumed mechanism ignores teammate-only source.integer and solves cap to 2.0 (not 1.5)")

        const customCatalog = {
            ...catalog,
            agents: catalog.agents.map(a => a.id === "qianxia" ? cleanedQianxiaEr : a),
            agentsMap: new Map([...catalog.agentsMap.entries(), ["qianxia", cleanedQianxiaEr]]),
        }
        const calcAt16 = calculateInCombatPanel(customCatalog, {
            agentId: "qianxia",
            coreSkillLevel: "F",
            cinemaLevel: 0,
            wEngineId: "zzz_wiki_1826",
            wEngineModificationLevel: 1,
            driveDiscs: [],
            combatBuffs: { activeBuffIds: ["agent:qianxia.corePassive"] },
        })
        assert.ok(Math.abs(calcAt16.outOfCombat.panel.energyRegen - 1.6) < 1e-6, "Qianxia + zzz_wiki_1826 has 1.6 out-of-combat ER")
        const addedAtkAt16 = calcAt16.inCombat.panel.atk - calcAt16.outOfCombat.panel.atk
        assert.ok(Math.abs(addedAtkAt16 - 1.6) < 1e-6, `self calculateInCombatPanel adds +1.6 (not +2), matching cap=2.0 (got ${addedAtkAt16})`)

        // Self-consumed source.max=3000 is also teammate-only UI limit; self calculation still reaches 1050 at 3500 ATK
        const selfMaxQianxia = JSON.parse(JSON.stringify(qianxia))
        selfMaxQianxia.combatBuffs.sharedMechanisms.find(m => m.id === "angelic_harmony_atk").effects[0].source.max = 3000
        const selfMaxCap = resolveMechanismCapTarget(selfMaxQianxia, { kind: "mechanismCap", mechanismId: "angelic_harmony_atk" }, {
            stat: "atk",
            coreSkillLevel: "F",
        })
        assert.equal(selfMaxCap?.value, 3500, "self-consumed mechanism ignores teammate-only source.max and solves 3500 matching self calc")
    }
    // (b) Teammate-only mechanism (no self consumer): teammate projection retains source.integer/min/max,
    //     so resolveMechanismCapTarget honors them consistently with teammate calculation.
    {
        const teamOnlyQianxia = cleanMaintenanceItem("agents", JSON.parse(JSON.stringify(qianxia)), {})
        teamOnlyQianxia.combatBuffs.sharedMechanisms.push(
            {
                id: "team_only_capped",
                name: { zhCN: "纯队友上限机制" },
                effects: [{
                    id: "team_only_capped_atk",
                    type: "formula",
                    stat: "atkFlat",
                    source: { kind: "outOfCombatStat", stat: "atk", unit: "storedValue", variable: "x", label: { zhCN: "初始攻击" }, defaultValue: 3000, min: 0, max: 3000 },
                    formula: { expression: "clamp(x * 0.3, 0, 1050)", parameters: {} },
                }],
            },
            {
                id: "team_only_integer",
                name: { zhCN: "纯队友整数机制" },
                effects: [{
                    id: "team_only_integer_atk",
                    type: "formula",
                    stat: "atkFlat",
                    source: { kind: "outOfCombatStat", stat: "energyRegen", unit: "storedValue", variable: "x", label: { zhCN: "初始回能" }, defaultValue: 1.5, min: 0, integer: true },
                    formula: { expression: "clamp(x, 0, 2)", parameters: {} },
                }],
            },
        )
        assert.equal(
            resolveMechanismCapTarget(teamOnlyQianxia, { kind: "mechanismCap", mechanismId: "team_only_capped" }, { stat: "atk", coreSkillLevel: "F" }),
            null,
            "teammate-only mechanism with source.max=3000 rejects unreachable cap (900 < 1050)",
        )
        teamOnlyQianxia.preferredDriveDiscs.optimizationPriorities = [
            { type: "reach", stat: "atk", targetSource: { kind: "mechanismCap", mechanismId: "team_only_capped" } },
            { type: "output" },
        ]
        assert.equal(
            validateMaintenanceItem("agents", teamOnlyQianxia, { driveDiscSets: catalog.driveDiscSets, agentSkills: catalog.agentSkills }).ok,
            false,
            "validateMaintenanceItem rejects teammate-only mechanism whose source.max prevents reaching cap",
        )
        const teamIntCap = resolveMechanismCapTarget(teamOnlyQianxia, { kind: "mechanismCap", mechanismId: "team_only_integer" }, { stat: "energyRegen", coreSkillLevel: "F" })
        assert.equal(teamIntCap?.value, 1.5, "teammate-only mechanism honors source.integer=true (Math.round(1.5) === 2)")
    }

    // Finding 4: 5 maximize rules without output rejected by validateMaintenanceItem
    const fiveMaximizeAgent = JSON.parse(JSON.stringify(robin))
    fiveMaximizeAgent.preferredDriveDiscs.optimizationPriorities = [
        { type: "maximize", stat: "hp" },
        { type: "maximize", stat: "atk" },
        { type: "maximize", stat: "def" },
        { type: "maximize", stat: "energyRegen" },
        { type: "maximize", stat: "critRate" },
    ]
    const fiveMaxValidation = validateMaintenanceItem("agents", fiveMaximizeAgent, {
        driveDiscSets: catalog.driveDiscSets,
        agentSkills: catalog.agentSkills,
    })
    assert.equal(fiveMaxValidation.ok, false, "validateMaintenanceItem rejects 5 maximize rules without output")
    assert.ok(
        fiveMaxValidation.errors.some(err => String(err).includes("最多配置 4 项局外属性目标")),
        "error message states at most 4 out-of-combat stat rules",
    )

    // Finding 4: reach.value must be strictly typeof number (reject boolean true and numeric string)
    for (const badVal of [true, "72"]) {
        const badReachValAgent = JSON.parse(JSON.stringify(robin))
        badReachValAgent.preferredDriveDiscs.optimizationPriorities = [
            { type: "reach", stat: "hp", value: badVal },
            { type: "output" },
        ]
        const badReachRes = validateMaintenanceItem("agents", badReachValAgent, {
            driveDiscSets: catalog.driveDiscSets,
            agentSkills: catalog.agentSkills,
        })
        assert.equal(badReachRes.ok, false, `validateMaintenanceItem rejects reach.value=${JSON.stringify(badVal)}`)
    }

    // Finding 1: findUnresolvedPriorityRules surfaces stale effectId
    const stalePriorities = [
        { type: "reach", stat: "atk", targetSource: { kind: "mechanismCap", mechanismId: "cheer_on", effectId: "stale_id" } },
        { type: "output" },
    ]
    assert.equal(resolveOptimizationPriorities(stalePriorities, { agent: lucy }).length, 1, "default resolution drops unresolved reach rule")
    const unresolved = findUnresolvedPriorityRules(stalePriorities, { agent: lucy })
    assert.equal(unresolved.length, 1, "findUnresolvedPriorityRules finds stale effectId rule")
    assert.equal(unresolved[0].unresolved, true)
    assert.equal(unresolved[0].targetSource.effectId, "stale_id")

    // evaluateObjectiveProgress missing panel semantics (met: null, gap: null)
    const missingProgress = evaluateObjectiveProgress(resolved, null, 12345, top1)
    assert.equal(missingProgress.items[0].met, null, "reach item met is null when panel is null")
    assert.equal(missingProgress.items[0].gap, null, "reach item gap is null when panel is null")
    assert.equal(missingProgress.allReached, false, "allReached is false when reach item met is null")
    assert.equal(missingProgress.firstUnmet, null, "firstUnmet skips met===null items")

    // evaluateObjectiveProgress rebuilds refVec from reference.objectiveValues when rankingValues absent
    const rebuiltRefProgress = evaluateObjectiveProgress(
        resolved,
        lowerErScheme.data.outOfCombat.panel,
        lowerErScheme.score,
        { objectiveValues: top1.objectiveValues, score: top1.score },
    )
    assert.equal(rebuiltRefProgress.firstDiff?.stat, "energyRegen", "firstDiff works when reference provides only objectiveValues")

    // Items 8 & 9: narrow catch & projectedAgent reuse
    const unrelatedBrokenLucy = JSON.parse(JSON.stringify(lucy))
    unrelatedBrokenLucy.combatBuffs.skillBuffs.push({
        id: "broken_other",
        name: { zhCN: "无关坏引用" },
        mechanismRef: { mechanismId: "nonexistent_other_mech" },
    })
    const isolatedCap = resolveMechanismCapTarget(unrelatedBrokenLucy, { kind: "mechanismCap", mechanismId: "cheer_on" }, {
        skillLevelsByCategory: { special: 12 },
    })
    assert.equal(isolatedCap?.value, 2266, "unrelated broken self-buff still isolates to target synthetic template")

    const brokenTargetLucy = JSON.parse(JSON.stringify(lucy))
    const cheerOnMech = brokenTargetLucy.combatBuffs.sharedMechanisms.find(m => m.id === "cheer_on")
    cheerOnMech.effects[0].formula.expression = "invalid_syntax((("
    const brokenCap = resolveMechanismCapTarget(brokenTargetLucy, { kind: "mechanismCap", mechanismId: "cheer_on" }, {
        skillLevelsByCategory: { special: 12 },
    })
    assert.equal(brokenCap, null, "broken target mechanism itself returns null cleanly")

    const reusedCap = resolveMechanismCapTarget(lucy, { kind: "mechanismCap", mechanismId: "cheer_on" }, {
        skillLevelsByCategory: { special: 14 },
        projectedAgent: lucy,
    })
    assert.equal(reusedCap?.value, 2083, "options.projectedAgent reuse works cleanly")
}

// 16. P1 Path B Core / Runtime / Parallel guard: unresolved dynamic targets MUST refuse to run in priority mode,
//     while damage mode with dormant stale priorities still succeeds cleanly.
{
    const invalidPriorityVariants = [
        [
            "deleted_mech solo",
            [
                { type: "reach", stat: "atk", targetSource: { kind: "mechanismCap", mechanismId: "deleted_mech" } },
                { type: "output" },
            ],
        ],
        [
            "deleted_mech mixed",
            [
                { type: "reach", stat: "atk", targetSource: { kind: "mechanismCap", mechanismId: "deleted_mech" } },
                { type: "maximize", stat: "energyRegen" },
                { type: "output" },
            ],
        ],
        [
            "stale_id solo",
            [
                { type: "reach", stat: "atk", targetSource: { kind: "mechanismCap", mechanismId: "core_andante_atk", effectId: "stale_id" } },
                { type: "output" },
            ],
        ],
        [
            "stale_id mixed",
            [
                { type: "reach", stat: "atk", targetSource: { kind: "mechanismCap", mechanismId: "core_andante_atk", effectId: "stale_id" } },
                { type: "maximize", stat: "energyRegen" },
                { type: "output" },
            ],
        ],
    ]
    for (const [label, priorities] of invalidPriorityVariants) {
        const req = {
            ...yaoBaseInput,
            settings: {
                ...yaoBaseInput.settings,
                objectiveMode: "priority",
                optimizationPriorities: priorities,
            },
        }
        assert.throws(
            () => optimizeDriveDiscs(catalog, yaoStore, req),
            /已失效的动态优化目标/,
            `sync optimizeDriveDiscs rejects ${label}`,
        )
        await assert.rejects(
            () => createDriveDiscOptimizerRuntime().optimizeDriveDiscsAsync(catalog, yaoStore, req),
            /已失效的动态优化目标/,
            `browser runtime rejects ${label}`,
        )
        await assert.rejects(
            () => optimizeDriveDiscsAsync(catalog, yaoStore, {
                ...req,
                settings: { ...req.settings, algorithm: "exact-super-bound-parallel", workerCount: 2 },
            }),
            /已失效的动态优化目标/,
            `node parallel rejects ${label}`,
        )
        // Damage mode ignores dormant stale priorities and completes normally
        const dmgRes = optimizeDriveDiscs(catalog, yaoStore, {
            ...yaoBaseInput,
            settings: {
                ...yaoBaseInput.settings,
                objectiveMode: "damage",
                optimizationPriorities: priorities,
            },
        })
        assert.equal(dmgRes.results.length, 2, `damage mode succeeds with dormant ${label}`)
    }
}

// 17. P2-2 Integer panel stat tie pruning performance & rounding-boundary soundness
{
    // Exact 15,625-combo (5^6) Robin HP-tie benchmark (all combos have HP === 16907, ER === 1.92)
    const tieBaseDiscs = [
        { slot: 1, setId: "zzz_wiki_1907", main: { stat: "hpFlat", value: 2200 } },
        { slot: 2, setId: "zzz_wiki_1907", main: { stat: "atkFlat", value: 316 } },
        { slot: 3, setId: "zzz_wiki_1907", main: { stat: "defFlat", value: 184 } },
        { slot: 4, setId: "yunkui_tales", main: { stat: "critDmg", value: 48 } },
        { slot: 5, setId: "yunkui_tales", main: { stat: "etherDmg", value: 30 } },
        { slot: 6, setId: "zzz_wiki_1907", main: { stat: "energyRegen", value: 60 } },
    ]
    const tieDiscs = []
    let tieSeq = 1
    for (const base of tieBaseDiscs) {
        for (let i = 0; i < 5; i += 1) {
            tieDiscs.push(makeDisc(
                `tie-${base.slot}-${i}`,
                base.slot,
                base.setId,
                base.main,
                [
                    { stat: "atkPct", value: 3 * (i + 1) },
                    { stat: "defPct", value: 4.8 * (5 - i) },
                    { stat: "penFlat", value: 9 },
                    { stat: "anomalyProficiency", value: 9 },
                ],
                tieSeq++,
            ))
        }
    }
    const tieStore = makeStore(tieDiscs)
    const runTie = (priorities, enableUpperBoundPruning = true) => optimizeDriveDiscs(catalog, tieStore, {
        ...baseInput,
        settings: {
            ...baseInput.settings,
            objectiveMode: "priority",
            optimizationPriorities: priorities,
            fourPieceSetIds: ["zzz_wiki_1907"],
            twoPieceSetIds: [],
            enableUpperBoundPruning,
        },
    })

    const metRef = runTie([{ type: "reach", stat: "hp", value: 10000 }, { type: "maximize", stat: "energyRegen" }, { type: "output" }], true)
    const unmetTie = runTie([{ type: "reach", stat: "hp", value: 26000 }, { type: "maximize", stat: "energyRegen" }, { type: "output" }], true)
    const maxTie = runTie([{ type: "maximize", stat: "hp" }, { type: "maximize", stat: "energyRegen" }, { type: "output" }], true)
    const unmetNoPrune = runTie([{ type: "reach", stat: "hp", value: 26000 }, { type: "maximize", stat: "energyRegen" }, { type: "output" }], false)

    assert.equal(unmetTie.results.length, 10)
    assert.equal(unmetTie.results[0].objectiveValues.hp, 16907, "all tie-benchmark combos share exact integer HP 16907")
    assert.deepEqual(
        unmetTie.results.map(r => r.driveDiscs.map(d => d.id)),
        metRef.results.map(r => r.driveDiscs.map(d => d.id)),
        "unmet HP tie Top 10 matches met HP=10000 Top 10",
    )
    assert.deepEqual(
        maxTie.results.map(r => r.driveDiscs.map(d => d.id)),
        metRef.results.map(r => r.driveDiscs.map(d => d.id)),
        "maximize HP tie Top 10 matches met HP=10000 Top 10",
    )
    assertSigClose(sigOf(unmetTie), sigOf(unmetNoPrune), "unmet HP tie pruned matches unpruned exactly")
    assert.ok(
        unmetTie.metrics.prunedBySuperBound > 15000 && unmetTie.metrics.evaluated < 500,
        `unmet HP tie restores >96% pruning (pruned=${unmetTie.metrics.prunedBySuperBound}, evaluated=${unmetTie.metrics.evaluated})`,
    )
    assert.ok(
        maxTie.metrics.prunedBySuperBound > 15000 && maxTie.metrics.evaluated < 500,
        `maximize HP tie restores >96% pruning (pruned=${maxTie.metrics.prunedBySuperBound}, evaluated=${maxTie.metrics.evaluated})`,
    )

    // Soundness check that genuinely crosses integer ceil (HP) and floor (ATK) rounding boundaries
    const hpBoundaryDiscs = [
        makeDisc("b1", 1, "zzz_wiki_1907", { stat: "hpFlat", value: 2200 }, [{ stat: "atkPct", value: 3 }, { stat: "critRate", value: 4.8 }], 1),
        makeDisc("b2", 2, "zzz_wiki_1907", { stat: "atkFlat", value: 316 }, [{ stat: "atkPct", value: 3 }, { stat: "critRate", value: 4.8 }], 2),
        makeDisc("b3", 3, "zzz_wiki_1907", { stat: "defFlat", value: 184 }, [{ stat: "atkPct", value: 3 }, { stat: "critRate", value: 4.8 }], 3),
        makeDisc("b6", 6, "zzz_wiki_1907", { stat: "energyRegen", value: 60 }, [{ stat: "atkPct", value: 3 }, { stat: "critRate", value: 4.8 }], 4),
        // rawHp crosses 16907 + 1e-9 -> ceilPanelStatInteger yields 16907 (b4-lo) vs 16908 (b4-hi)
        makeDisc("b4-lo", 4, "yunkui_tales", { stat: "critDmg", value: 48 }, [{ stat: "hpFlat", value: 0.28 + 5e-10 }, { stat: "critRate", value: 12 }], 5),
        makeDisc("b4-hi", 4, "yunkui_tales", { stat: "defPct", value: 30 }, [{ stat: "hpFlat", value: 0.28 + 2e-9 }, { stat: "defFlat", value: 15 }], 6),
        ...Array.from({ length: 12 }, (_, idx) =>
            makeDisc(`b5-${idx}`, 5, "yunkui_tales", { stat: "etherDmg", value: 30 }, [
                { stat: "critRate", value: 2.4 + (idx % 4) * 2.4 }, { stat: "critDmg", value: 4.8 + Math.floor(idx / 4) * 4.8 },
            ], 7 + idx)),
    ]
    const boundaryStore = makeStore(hpBoundaryDiscs)
    const boundaryInput = {
        ...baseInput,
        settings: {
            ...baseInput.settings,
            objectiveMode: "priority",
            optimizationPriorities: [{ type: "maximize", stat: "hp" }, { type: "output" }],
            fourPieceSetIds: ["zzz_wiki_1907"],
            twoPieceSetIds: [],
        },
    }
    const boundaryBf = bruteForceTop10(boundaryStore, boundaryInput)
    const boundaryPruned = optimizeDriveDiscs(catalog, boundaryStore, {
        ...boundaryInput,
        settings: { ...boundaryInput.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true },
    })
    const boundaryUnpruned = optimizeDriveDiscs(catalog, boundaryStore, {
        ...boundaryInput,
        settings: { ...boundaryInput.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: false },
    })
    assertSigClose(sigOf(boundaryPruned), bfSig(boundaryBf.top10), "HP ceil boundary pruned === brute-force")
    assertSigClose(sigOf(boundaryUnpruned), bfSig(boundaryBf.top10), "HP ceil boundary unpruned === brute-force")
    {
        const allHps = new Set(boundaryBf.rows.map(entry => entry.panel.hp))
        assert.ok(allHps.has(16907) && allHps.has(16908), `HP ceil boundary must cross 16907/16908 (got ${[...allHps].sort().join(",")})`)
        const prunedHps = boundaryPruned.results.map(r => r.objectiveValues.hp)
        assert.equal(prunedHps[0], 16908, "HP ceil boundary #1 is 16908")
        assert.ok(prunedHps.every(v => v === 16908), "all 10 Top builds from HP ceil boundary are 16908")
        // Also assert 16907 appears strictly after 16908 across the full brute-force ranking
        const first16907Idx = boundaryBf.rows.findIndex(entry => entry.panel.hp === 16907)
        const last16908Idx = boundaryBf.rows.reduce((last, entry, idx) => entry.panel.hp === 16908 ? idx : last, -1)
        assert.ok(last16908Idx >= 0 && first16907Idx > last16908Idx, "every 16908 build strictly precedes every 16907 build")
    }

    // ATK floor boundary: rawAtk crosses 1955 - 1e-9 -> floorPanelStatInteger yields 1954 (b4-lo) vs 1955 (b4-hi)
    const atkBoundaryStore = structuredClone(boundaryStore)
    for (const d of atkBoundaryStore.driveDiscs.filter(disc => disc.partition === 4)) {
        d.subStats[0] = { stat: "atkFlat", value: d.id === "b4-lo" ? 0.44 - 2e-9 : 0.44 - 5e-10 }
    }
    const atkBoundaryInput = {
        ...boundaryInput,
        settings: {
            ...boundaryInput.settings,
            optimizationPriorities: [{ type: "maximize", stat: "atk" }, { type: "output" }],
        },
    }
    const atkBf = bruteForceTop10(atkBoundaryStore, atkBoundaryInput)
    const atkPruned = optimizeDriveDiscs(catalog, atkBoundaryStore, {
        ...atkBoundaryInput,
        settings: { ...atkBoundaryInput.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true },
    })
    const atkUnpruned = optimizeDriveDiscs(catalog, atkBoundaryStore, {
        ...atkBoundaryInput,
        settings: { ...atkBoundaryInput.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: false },
    })
    assertSigClose(sigOf(atkPruned), bfSig(atkBf.top10), "ATK floor boundary pruned === brute-force")
    assertSigClose(sigOf(atkUnpruned), bfSig(atkBf.top10), "ATK floor boundary unpruned === brute-force")
    {
        const allAtks = new Set(atkBf.rows.map(entry => entry.panel.atk))
        assert.ok(allAtks.has(1954) && allAtks.has(1955), `ATK floor boundary must cross 1954/1955 (got ${[...allAtks].sort().join(",")})`)
        const first1954Idx = atkBf.rows.findIndex(entry => entry.panel.atk === 1954)
        const last1955Idx = atkBf.rows.reduce((last, entry, idx) => entry.panel.atk === 1955 ? idx : last, -1)
        assert.ok(last1955Idx >= 0 && first1954Idx > last1955Idx, "every 1955 build strictly precedes every 1954 build")
        assert.equal(atkPruned.results[0].objectiveValues.atk, 1955, "ATK floor boundary #1 is 1955")
    }

    // 18. P1 Seed-cutoff regression: 44-combo high-precision stress fixture where dense fast score
    // inflates b4-hi+b5-1 to HP=17129 while exact slot-order scoring gives HP=17128 for every combo.
    const seedStressStore = structuredClone(boundaryStore)
    seedStressStore.driveDiscs = seedStressStore.driveDiscs.filter(d => d.partition !== 5 || d.id === "b5-0" || d.id === "b5-1")
    seedStressStore.driveDiscs.find(d => d.id === "b2").subStats.push({ stat: "hpPct", value: 2.387 })
    for (const d of seedStressStore.driveDiscs.filter(d => d.partition === 4)) {
        d.subStats[0].value = d.id === "b4-lo" ? 11.072020001001874 : 11.322020001001874
    }
    for (const d of seedStressStore.driveDiscs.filter(d => d.partition === 5)) {
        const hi = d.id === "b5-1"
        d.subStats = [{ stat: "hpFlat", value: hi ? 1 : 0.75 }, { stat: "critRate", value: hi ? 2.4 : 12 }]
    }
    for (let n = 1; n < 11; n += 1) {
        const d = structuredClone(seedStressStore.driveDiscs[0])
        d.id = `d1-${n}`
        d.source.sequence = 100 + n
        seedStressStore.driveDiscs.push(d)
    }
    for (const [label, priorities] of [
        ["maximize hp -> output", [{ type: "maximize", stat: "hp" }, { type: "output" }]],
        ["robin default reach hp 26000 -> maximize er -> output", [{ type: "reach", stat: "hp", value: 26000 }, { type: "maximize", stat: "energyRegen" }, { type: "output" }]],
    ]) {
        const stressInput = {
            ...boundaryInput,
            settings: { ...boundaryInput.settings, objectiveMode: "priority", optimizationPriorities: priorities },
        }
        const bf = bruteForceTop10(seedStressStore, stressInput)
        assert.equal(bf.total, 44, `seed stress (${label}) has 44 legal combos`)
        assert.ok(bf.rows.every(entry => entry.panel.hp === 17128), `seed stress (${label}) exact panel HP is 17128 for all 44 combos`)
        const expected = bfSig(bf.top10)
        const pruned = optimizeDriveDiscs(catalog, seedStressStore, {
            ...stressInput,
            settings: { ...stressInput.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true },
        })
        const unpruned = optimizeDriveDiscs(catalog, seedStressStore, {
            ...stressInput,
            settings: { ...stressInput.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: false },
        })
        const legacy = optimizeDriveDiscs(catalog, seedStressStore, {
            ...stressInput,
            settings: { ...stressInput.settings, algorithm: "exact-legacy", enableUpperBoundPruning: false },
        })
        const browser = await createDriveDiscOptimizerRuntime().optimizeDriveDiscsAsync(catalog, seedStressStore, {
            ...stressInput,
            settings: { ...stressInput.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true },
        })
        const parallel = await optimizeDriveDiscsAsync(catalog, seedStressStore, {
            ...stressInput,
            settings: { ...stressInput.settings, algorithm: "exact-super-bound-parallel", workerCount: 2 },
        })
        for (const [modeName, res] of [
            ["pruned", pruned],
            ["unpruned", unpruned],
            ["legacy", legacy],
            ["browser", browser],
            ["parallel", parallel],
        ]) {
            assertSigClose(sigOf(res), expected, `seed stress (${label}) [${modeName}] === brute-force`)
            assert.equal(res.results.length, 10)
            for (const row of res.results) {
                assert.equal(row.objectiveValues.hp, 17128, `seed stress (${label}) [${modeName}] hp === 17128`)
                assert.equal(row.driveDiscIdsBySlot["4"], "b4-lo", `seed stress (${label}) [${modeName}] picks b4-lo`)
                assert.equal(row.driveDiscIdsBySlot["5"], "b5-0", `seed stress (${label}) [${modeName}] picks b5-0`)
                assert.ok(Math.abs(row.score - 150424.70054591124) < 1e-6, `seed stress (${label}) [${modeName}] score=${row.score}`)
            }
        }
    }

    // 19. P1 Hard-minimum (minimums: { hp: 16908 }) ceil rounding-boundary regression:
    //     44-combo hardStore (11 legal HP=16908, 33 HP=16907) & 66-combo plusStore (22 legal HP=16908),
    //     where orderedSlots accumulation yields fast HP=16907 while exact 1..6 slot-order yields 16908.
    const hardStore = structuredClone(seedStressStore)
    for (const d of hardStore.driveDiscs) {
        if (d.id === "b2") d.subStats = d.subStats.filter(x => x.stat !== "hpPct")
        if (d.partition === 4) d.subStats[0].value = d.id === "b4-lo" ? 0.005 : 0.01
        if (d.partition === 5) d.subStats[0].value = d.id === "b5-0" ? 0.1350000005012495 : 0.270000001002499
    }
    const plusStore = structuredClone(hardStore)
    const plusHi = plusStore.driveDiscs.find(d => d.id === "b4-hi")
    const plusAddon = structuredClone(plusHi)
    plusAddon.id = "b4-addon"
    plusAddon.source.sequence = 120
    plusAddon.subStats = [{ stat: "hpFlat", value: 0.02 }]
    plusStore.driveDiscs.push(plusAddon)
    plusHi.subStats[1] = { stat: "critRate", value: 9.6 }

    const hardMinCases = [
        {
            storeName: "hardStore-44",
            storeObj: hardStore,
            expectedTotal: 44,
            expectedLegal: 11,
            expectedSlot4: "b4-hi",
            expectedSlot5: "b5-1",
            expectedScore: 115753.7461752,
        },
        {
            storeName: "plusStore-66",
            storeObj: plusStore,
            expectedTotal: 66,
            expectedLegal: 22,
            expectedSlot4: "b4-hi",
            expectedSlot5: "b5-1",
            expectedScore: 120657.70011730908,
        },
    ]
    const hardMinModes = [
        { label: "maximize hp -> output", objectiveMode: "priority", priorities: [{ type: "maximize", stat: "hp" }, { type: "output" }] },
        { label: "robin default", objectiveMode: "priority", priorities: [{ type: "reach", stat: "hp", value: 26000 }, { type: "maximize", stat: "energyRegen" }, { type: "output" }] },
        { label: "damage mode", objectiveMode: "damage", priorities: [{ type: "output" }] },
    ]
    for (const tc of hardMinCases) {
        for (const mode of hardMinModes) {
            const req = {
                ...boundaryInput,
                settings: {
                    ...boundaryInput.settings,
                    objectiveMode: mode.objectiveMode,
                    optimizationPriorities: mode.objectiveMode === "priority" ? mode.priorities : [],
                    minimums: { hp: 16908 },
                },
            }
            const bfReq = {
                ...req,
                settings: { ...req.settings, optimizationPriorities: mode.priorities },
            }
            const bfAll = bruteForceTop10(tc.storeObj, bfReq)
            assert.equal(bfAll.total, tc.expectedTotal, `${tc.storeName} (${mode.label}) total combos`)
            const legalRows = bfAll.rows.filter(r => r.panel.hp >= 16908)
            assert.equal(legalRows.length, tc.expectedLegal, `${tc.storeName} (${mode.label}) legal HP>=16908 count`)
            const expectedTop10 = legalRows.slice(0, 10)
            const expectedSig = bfSig(expectedTop10)

            const legacy = optimizeDriveDiscs(catalog, tc.storeObj, {
                ...req,
                settings: { ...req.settings, algorithm: "exact-legacy", enableUpperBoundPruning: false },
            })
            const pruned = optimizeDriveDiscs(catalog, tc.storeObj, {
                ...req,
                settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true },
            })
            const unpruned = optimizeDriveDiscs(catalog, tc.storeObj, {
                ...req,
                settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: false },
            })
            const browserPruned = await createDriveDiscOptimizerRuntime().optimizeDriveDiscsAsync(catalog, tc.storeObj, {
                ...req,
                settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true },
            })
            const browserUnpruned = await createDriveDiscOptimizerRuntime().optimizeDriveDiscsAsync(catalog, tc.storeObj, {
                ...req,
                settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: false },
            })
            const parallel = await optimizeDriveDiscsAsync(catalog, tc.storeObj, {
                ...req,
                settings: { ...req.settings, algorithm: "exact-super-bound-parallel", workerCount: 2 },
            })
            for (const [engine, res] of [
                ["legacy", legacy],
                ["pruned", pruned],
                ["unpruned", unpruned],
                ["browser-pruned", browserPruned],
                ["browser-unpruned", browserUnpruned],
                ["parallel", parallel],
            ]) {
                assert.equal(res.results.length, 10, `${tc.storeName} (${mode.label}) [${engine}] returns 10 results`)
                if (mode.objectiveMode === "priority") {
                    assertSigClose(sigOf(res), expectedSig, `${tc.storeName} (${mode.label}) [${engine}] === brute-force`)
                } else {
                    res.results.forEach((row, idx) => {
                        assert.deepEqual(
                            row.driveDiscs.map(d => d.id),
                            expectedTop10[idx].driveDiscs.map(d => d.id),
                            `${tc.storeName} (${mode.label}) [${engine}] rank ${idx + 1} ids`,
                        )
                        assert.ok(Math.abs(row.score - expectedTop10[idx].score) < 1e-6, `${tc.storeName} (${mode.label}) [${engine}] rank ${idx + 1} score`)
                    })
                }
                for (const row of res.results) {
                    const hp = mode.objectiveMode === "priority" ? row.objectiveValues.hp : row.data.outOfCombat.panel.hp
                    assert.equal(hp, 16908, `${tc.storeName} (${mode.label}) [${engine}] hp === 16908`)
                    assert.equal(row.driveDiscIdsBySlot["4"], tc.expectedSlot4, `${tc.storeName} (${mode.label}) [${engine}] slot4`)
                    assert.equal(row.driveDiscIdsBySlot["5"], tc.expectedSlot5, `${tc.storeName} (${mode.label}) [${engine}] slot5`)
                    assert.ok(Math.abs(row.score - tc.expectedScore) < 1e-6, `${tc.storeName} (${mode.label}) [${engine}] score=${row.score}`)
                }
            }
        }
    }

    // 20. P1 ATK hard-minimum (minimums: { atk: 1955 }) + damage upper-bound rounding-boundary regression:
    //     slot-order 1..6 yields atk=1955 & dmg=115812.985554, while search-order accumulation yields
    //     rawAtk=1954.9999999989998 -> ordinary atk=1954 & dmg=115753.7461752.
    //     Verify 9 / 10 / 11 feasible combinations across all 3 modes & all engines.
    const atkMinBaseStore = structuredClone(hardStore)
    const atkMinSlot2 = atkMinBaseStore.driveDiscs.find(d => d.id === "b2")
    const atkA = 0.0101
    const atkB = 0.4298999989996772
    for (const d of atkMinBaseStore.driveDiscs) {
        if (d.id.startsWith("d1-")) {
            d.partition = 2
            d.mainStat = structuredClone(atkMinSlot2.mainStat)
            d.subStats = structuredClone(atkMinSlot2.subStats)
        }
        if (d.partition === 4) d.subStats[0] = { stat: "atkFlat", value: d.id === "b4-lo" ? atkA * 0.5 : atkA }
        if (d.partition === 5) d.subStats[0] = { stat: "atkFlat", value: d.id === "b5-0" ? atkB * 0.5 : atkB }
    }
    const atkMinModes = [
        { label: "maximize atk -> output", objectiveMode: "priority", priorities: [{ type: "maximize", stat: "atk" }, { type: "output" }] },
        { label: "robin default", objectiveMode: "priority", priorities: [{ type: "reach", stat: "hp", value: 26000 }, { type: "maximize", stat: "energyRegen" }, { type: "output" }] },
        { label: "damage mode", objectiveMode: "damage", priorities: [{ type: "output" }] },
    ]
    for (const slot2Count of [9, 10, 11]) {
        const atkMinStore = structuredClone(atkMinBaseStore)
        const extraToKeep = slot2Count - 1
        atkMinStore.driveDiscs = atkMinStore.driveDiscs.filter(d => {
            if (!d.id.startsWith("d1-")) return true
            return Number(d.id.slice(3)) <= extraToKeep
        })
        const expectedCount = Math.min(10, slot2Count)
        for (const mode of atkMinModes) {
            const req = {
                ...boundaryInput,
                settings: {
                    ...boundaryInput.settings,
                    objectiveMode: mode.objectiveMode,
                    optimizationPriorities: mode.objectiveMode === "priority" ? mode.priorities : [],
                    minimums: { atk: 1955 },
                },
            }
            const bfReq = {
                ...req,
                settings: { ...req.settings, optimizationPriorities: mode.priorities },
            }
            const bfAll = bruteForceTop10(atkMinStore, bfReq)
            assert.equal(bfAll.total, slot2Count * 4, `atkMin-${slot2Count} (${mode.label}) total combos`)
            const legalRows = bfAll.rows.filter(r => r.panel.atk >= 1955)
            assert.equal(legalRows.length, slot2Count, `atkMin-${slot2Count} (${mode.label}) legal ATK>=1955 count`)
            const expectedTop = legalRows.slice(0, expectedCount)
            const expectedSig = bfSig(expectedTop)

            const legacy = optimizeDriveDiscs(catalog, atkMinStore, {
                ...req,
                settings: { ...req.settings, algorithm: "exact-legacy", enableUpperBoundPruning: false },
            })
            const pruned = optimizeDriveDiscs(catalog, atkMinStore, {
                ...req,
                settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true },
            })
            const unpruned = optimizeDriveDiscs(catalog, atkMinStore, {
                ...req,
                settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: false },
            })
            const browserPruned = await createDriveDiscOptimizerRuntime().optimizeDriveDiscsAsync(catalog, atkMinStore, {
                ...req,
                settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true },
            })
            const browserUnpruned = await createDriveDiscOptimizerRuntime().optimizeDriveDiscsAsync(catalog, atkMinStore, {
                ...req,
                settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: false },
            })
            const parallel = await optimizeDriveDiscsAsync(catalog, atkMinStore, {
                ...req,
                settings: { ...req.settings, algorithm: "exact-super-bound-parallel", workerCount: 2 },
            })
            for (const [engine, res] of [
                ["legacy", legacy],
                ["pruned", pruned],
                ["unpruned", unpruned],
                ["browser-pruned", browserPruned],
                ["browser-unpruned", browserUnpruned],
                ["parallel", parallel],
            ]) {
                assert.equal(res.results.length, expectedCount, `atkMin-${slot2Count} (${mode.label}) [${engine}] count`)
                if (mode.objectiveMode === "priority") {
                    assertSigClose(sigOf(res), expectedSig, `atkMin-${slot2Count} (${mode.label}) [${engine}] === brute-force`)
                } else {
                    res.results.forEach((row, idx) => {
                        assert.deepEqual(
                            row.driveDiscs.map(d => d.id),
                            expectedTop[idx].driveDiscs.map(d => d.id),
                            `atkMin-${slot2Count} (${mode.label}) [${engine}] rank ${idx + 1} ids`,
                        )
                        assert.ok(Math.abs(row.score - expectedTop[idx].score) < 1e-6, `atkMin-${slot2Count} (${mode.label}) [${engine}] rank ${idx + 1} score`)
                    })
                }
                for (const row of res.results) {
                    assert.equal(row.data.outOfCombat.panel.atk, 1955, `atkMin-${slot2Count} (${mode.label}) [${engine}] atk === 1955`)
                    assert.equal(row.driveDiscIdsBySlot["4"], "b4-hi", `atkMin-${slot2Count} (${mode.label}) [${engine}] slot4`)
                    assert.equal(row.driveDiscIdsBySlot["5"], "b5-1", `atkMin-${slot2Count} (${mode.label}) [${engine}] slot5`)
                    assert.ok(Math.abs(row.score - 115812.985554) < 1e-4, `atkMin-${slot2Count} (${mode.label}) [${engine}] score=${row.score}`)
                }
            }
        }
    }

    // 21. P1-1 No-minimum damage-mode regression (fixed-score-capabilities 2->5 arg forwarding):
    //     (a) atkMin-9/10/11 with minimums: {} + objectiveMode: "damage"
    //     (b) suffixTopK + objective-scalar fixture where b4-hi+b5-1 beats b4-mid+b5-0 only at atk=1955.
    for (const slot2Count of [9, 10, 11]) {
        const atkNoMinStore = structuredClone(atkMinBaseStore)
        const extraToKeep = slot2Count - 1
        atkNoMinStore.driveDiscs = atkNoMinStore.driveDiscs.filter(d => {
            if (!d.id.startsWith("d1-")) return true
            return Number(d.id.slice(3)) <= extraToKeep
        })
        const expectedCount = Math.min(10, slot2Count * 4)
        const req = {
            ...boundaryInput,
            settings: {
                ...boundaryInput.settings,
                objectiveMode: "damage",
                optimizationPriorities: [],
                minimums: {},
            },
        }
        const bfAll = bruteForceTop10(atkNoMinStore, {
            ...req,
            settings: { ...req.settings, optimizationPriorities: [{ type: "output" }] },
        })
        assert.equal(bfAll.total, slot2Count * 4, `atkNoMin-${slot2Count} total combos`)
        const expectedTop = bfAll.rows.slice(0, expectedCount)

        const legacy = optimizeDriveDiscs(catalog, atkNoMinStore, {
            ...req,
            settings: { ...req.settings, algorithm: "exact-legacy", enableUpperBoundPruning: false },
        })
        const pruned = optimizeDriveDiscs(catalog, atkNoMinStore, {
            ...req,
            settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true },
        })
        const unpruned = optimizeDriveDiscs(catalog, atkNoMinStore, {
            ...req,
            settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: false },
        })
        const browserPruned = await createDriveDiscOptimizerRuntime().optimizeDriveDiscsAsync(catalog, atkNoMinStore, {
            ...req,
            settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true },
        })
        const browserUnpruned = await createDriveDiscOptimizerRuntime().optimizeDriveDiscsAsync(catalog, atkNoMinStore, {
            ...req,
            settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: false },
        })
        const parallel = await optimizeDriveDiscsAsync(catalog, atkNoMinStore, {
            ...req,
            settings: { ...req.settings, algorithm: "exact-super-bound-parallel", workerCount: 2 },
        })
        for (const [engine, res] of [
            ["legacy", legacy],
            ["pruned", pruned],
            ["unpruned", unpruned],
            ["browser-pruned", browserPruned],
            ["browser-unpruned", browserUnpruned],
            ["parallel", parallel],
        ]) {
            assert.equal(res.results.length, expectedCount, `atkNoMin-${slot2Count} [${engine}] count`)
            res.results.forEach((row, idx) => {
                assert.deepEqual(
                    row.driveDiscs.map(d => d.id),
                    expectedTop[idx].driveDiscs.map(d => d.id),
                    `atkNoMin-${slot2Count} [${engine}] rank ${idx + 1} ids`,
                )
                assert.ok(Math.abs(row.score - expectedTop[idx].score) < 1e-6, `atkNoMin-${slot2Count} [${engine}] rank ${idx + 1} score`)
            })
        }
    }

    // 21b. Synthetic legal S pieces (constructed, not user inventory): fixed 12 slot-6 discs in 6 HP tiers
    //      with tier sizes [1,1,1,3,3,3]. Cutting below tier 0/1/2 removes 1/2/3 discs to leave K = 11/10/9.
    {
        const discRules = JSON.parse(fs.readFileSync(path.join(root, "data/stat_rules.json"), "utf8")).driveDisc
        const steps = discRules.sRankSubStatBaseStep
        const maxMain = discRules.sRankMaxMainStat
        const sub = (stat, rolls) => ({ stat, value: Math.round(steps[stat] * rolls * 100) / 100 })
        const assertLegalS = disc => {
            assert.equal(disc.rarity, "S")
            assert.equal(disc.level, 15)
            assert.equal(disc.mainStat.value, maxMain[disc.mainStat.stat], `${disc.id} level-15 S max main`)
            assert.equal(disc.subStats.length, 4, `${disc.id} four substat lines`)
            const names = disc.subStats.map(s => s.stat)
            assert.equal(new Set(names).size, 4, `${disc.id} distinct substats`)
            assert.ok(!names.includes(disc.mainStat.stat), `${disc.id} no main/sub overlap`)
            const rolls = disc.subStats.map(s => Math.round(s.value / steps[s.stat]))
            assert.ok(rolls.every(r => r >= 1 && r <= 6), `${disc.id} per-line rolls 1..6`)
            assert.equal(rolls.reduce((a, b) => a + b, 0), 9, `${disc.id} total 9 rolls`)
            disc.subStats.forEach((s, i) => assert.deepEqual(s, sub(s.stat, rolls[i]), `${disc.id} exact step multiple`))
        }
        const four = "zzz_wiki_1907"
        const two = "yunkui_tales"
        const fixedSpecs = [
            [1, four, "hpFlat", [["atkFlat", 1], ["critRate", 2], ["defFlat", 3], ["defPct", 3]]],
            [2, four, "atkFlat", [["hpPct", 2], ["critRate", 2], ["critDmg", 2], ["defFlat", 3]]],
            [3, four, "defFlat", [["hpPct", 2], ["critRate", 2], ["critDmg", 3], ["atkFlat", 2]]],
            [4, four, "critRate", [["hpFlat", 2], ["atkFlat", 2], ["critDmg", 3], ["defFlat", 2]]],
            [5, two, "hpPct", [["hpFlat", 2], ["atkFlat", 2], ["defFlat", 3], ["critRate", 2]]],
        ]
        const fixedDiscs = fixedSpecs.map(([slot, setId, mainStat, spec], idx) => makeDisc(
            `fixed-s${slot}`, slot, setId, { stat: mainStat, value: maxMain[mainStat] },
            spec.map(([stat, r]) => sub(stat, r)), 10 + idx,
        ))
        const tierRolls = [
            [1, 1, 4, 3], [1, 2, 3, 3], [2, 2, 2, 3],
            [2, 3, 2, 2], [3, 3, 2, 1], [4, 3, 1, 1],
        ]
        const tierStats = ["hpFlat", "hpPct", "defFlat", "defPct"]
        const tierCounts = [1, 1, 1, 3, 3, 3]
        const slotSixDiscs = []
        tierRolls.forEach((spec, tier) => {
            assert.ok(spec[0] >= 1 && spec[0] <= 4 && spec[1] >= 1 && spec[1] <= 4)
            for (let n = 0; n < tierCounts[tier]; n += 1) {
                const idx = slotSixDiscs.length
                slotSixDiscs.push(makeDisc(
                    `tie6-${String(idx).padStart(2, "0")}`, 6, two, { stat: "energyRegen", value: maxMain.energyRegen },
                    tierStats.map((stat, k) => sub(stat, spec[k])), 1000 - idx * 13,
                ))
            }
        })
        const fixedTwelveStore = makeStore([...fixedDiscs, ...slotSixDiscs])
        assert.equal(fixedTwelveStore.driveDiscs.length, 17)
        for (const disc of fixedTwelveStore.driveDiscs) assertLegalS(disc)
        const baseReq = {
            ...baseInput,
            settings: {
                ...baseInput.settings,
                fourPieceSetIds: [four], twoPieceSetIds: [two], mainStatLimits: { 4: [], 5: [], 6: [] },
                minimums: {}, objectiveMode: "damage", optimizationPriorities: [],
                disableParallel: true, algorithm: "exact-super-bound", enableUpperBoundPruning: true,
            },
        }
        const preBf = bruteForceTop10(fixedTwelveStore, baseReq)
        assert.equal(preBf.total, 12, "12 set-eligible combinations before HP minimum")
        assert.equal(new Set(preBf.rows.map(r => r.score)).size, 1, "all 12 share one damage score (tie order test)")
        const tierHp = [...new Set(preBf.rows.map(r => r.panel.hp))].sort((a, b) => a - b)
        assert.equal(tierHp.length, 6, "six distinct legal HP tiers")

        for (const k of [9, 10, 11]) {
            const cutTier = 11 - k
            const hpThreshold = (tierHp[cutTier] + tierHp[cutTier + 1]) / 2
            const reachTarget = (tierHp[3] + tierHp[4]) / 2
            for (const mode of [
                { label: "damage", objectiveMode: "damage", optimizationPriorities: [] },
                { label: "priority", objectiveMode: "priority", optimizationPriorities: [
                    { type: "reach", stat: "hp", value: reachTarget },
                    { type: "maximize", stat: "energyRegen" },
                    { type: "output" },
                ] },
            ]) {
                const req = { ...baseReq, settings: { ...baseReq.settings, ...mode, minimums: { hp: hpThreshold } } }
                const bfAll = bruteForceTop10(fixedTwelveStore, req)
                assert.equal(bfAll.total, 12, `hpTier-${k} legal space before minimum`)
                const legalRows = bfAll.rows.filter(r => r.panel.hp >= hpThreshold)
                assert.equal(legalRows.length, k, `hpTier-${k} (${mode.label}) independent feasible count`)
                assert.equal(bfAll.rows.length - legalRows.length, 12 - k, `hpTier-${k} eliminated by HP minimum`)
                const expectedTop = legalRows.slice(0, 10)
                for (const [engine, res] of [
                    ["pruned", optimizeDriveDiscs(catalog, fixedTwelveStore, {
                        ...req, settings: { ...req.settings, enableUpperBoundPruning: true },
                    })],
                    ["unpruned", optimizeDriveDiscs(catalog, fixedTwelveStore, {
                        ...req, settings: { ...req.settings, enableUpperBoundPruning: false },
                    })],
                    ["node-2w", await optimizeDriveDiscsAsync(catalog, fixedTwelveStore, {
                        ...req, settings: { ...req.settings, disableParallel: false, algorithm: "exact-super-bound-parallel", workerCount: 2 },
                    })],
                ]) {
                    const tag = `hpTier12-${k} (${mode.label}) [${engine}]`
                    assert.equal(res.metrics.strictExact, true, `${tag} strictExact`)
                    assert.equal(res.results.length, expectedTop.length, `${tag} result count`)
                    if (engine === "node-2w") {
                        assert.equal(res.metrics.workerCount, 2, `${tag} real two-worker execution`)
                        assert.ok(res.metrics.parallelTaskCount > 1, `${tag} split parallel tasks`)
                    }
                    if (mode.objectiveMode === "priority") {
                        assertSigClose(sigOf(res), bfSig(expectedTop), tag)
                    } else {
                        res.results.forEach((row, idx) => {
                            assert.deepEqual(row.driveDiscs.map(d => d.id), expectedTop[idx].driveDiscs.map(d => d.id), `${tag} #${idx + 1} entity order`)
                            assert.ok(Math.abs(row.score - expectedTop[idx].score) < 1e-6, `${tag} #${idx + 1} score`)
                        })
                    }
                    for (const row of res.results) assert.ok(row.data.outOfCombat.panel.hp >= hpThreshold, `${tag} returned row meets HP minimum`)
                }
            }
        }
    }
    {
        const suffixAtkDiscs = [
            makeDisc("b1", 1, "zzz_wiki_1907", { stat: "hpFlat", value: 2200 }, [{ stat: "atkPct", value: 3 }, { stat: "critRate", value: 4.8 }], 1),
            makeDisc("b2", 2, "zzz_wiki_1907", { stat: "atkFlat", value: 316 }, [{ stat: "atkPct", value: 3 }, { stat: "critRate", value: 4.8 }], 2),
            makeDisc("b3", 3, "zzz_wiki_1907", { stat: "defFlat", value: 184 }, [{ stat: "atkPct", value: 3 }, { stat: "critRate", value: 4.8 }], 3),
            makeDisc("b6", 6, "zzz_wiki_1907", { stat: "energyRegen", value: 60 }, [{ stat: "atkPct", value: 3 }, { stat: "critRate", value: 4.8 }], 4),
            makeDisc("b4-lo", 4, "yunkui_tales", { stat: "defPct", value: 30 }, [{ stat: "atkFlat", value: 0.0101 * 0.5 }, { stat: "defFlat", value: 15 }], 5),
            makeDisc("b4-hi", 4, "yunkui_tales", { stat: "defPct", value: 30 }, [{ stat: "atkFlat", value: 0.0101 }, { stat: "defFlat", value: 15 }, { stat: "critRate", value: 0.01 }], 6),
            makeDisc("b4-mid", 4, "yunkui_tales", { stat: "defPct", value: 30 }, [{ stat: "atkFlat", value: 0.5 }, { stat: "defFlat", value: 15 }], 7),
            makeDisc("b5-0", 5, "yunkui_tales", { stat: "etherDmg", value: 30 }, [{ stat: "atkFlat", value: 0.4298999989996772 * 0.5 }, { stat: "critRate", value: 2.4 }], 8),
            makeDisc("b5-1", 5, "yunkui_tales", { stat: "etherDmg", value: 30 }, [{ stat: "atkFlat", value: 0.4298999989996772 }, { stat: "critRate", value: 2.4 }], 9),
        ]
        for (let n = 1; n < 11; n += 1) {
            const d = structuredClone(suffixAtkDiscs[1])
            d.id = `d1-${n}`
            d.source.sequence = 100 + n
            suffixAtkDiscs.push(d)
        }
        const suffixAtkStore = makeStore(suffixAtkDiscs)
        const req = {
            ...boundaryInput,
            settings: {
                ...boundaryInput.settings,
                objectiveMode: "damage",
                optimizationPriorities: [],
                minimums: {},
            },
        }
        const bfAll = bruteForceTop10(suffixAtkStore, {
            ...req,
            settings: { ...req.settings, optimizationPriorities: [{ type: "output" }] },
        })
        assert.equal(bfAll.total, 66, "suffixAtkStore total combos")
        const expectedTop = bfAll.top10
        assert.equal(expectedTop[0].driveDiscs.find(d => d.partition === 4)?.id, "b4-hi")
        assert.equal(expectedTop[0].driveDiscs.find(d => d.partition === 5)?.id, "b5-1")

        const legacy = optimizeDriveDiscs(catalog, suffixAtkStore, {
            ...req,
            settings: { ...req.settings, algorithm: "exact-legacy", enableUpperBoundPruning: false },
        })
        const pruned = optimizeDriveDiscs(catalog, suffixAtkStore, {
            ...req,
            settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true },
        })
        const unpruned = optimizeDriveDiscs(catalog, suffixAtkStore, {
            ...req,
            settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: false },
        })
        const browserPruned = await createDriveDiscOptimizerRuntime().optimizeDriveDiscsAsync(catalog, suffixAtkStore, {
            ...req,
            settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true },
        })
        const browserUnpruned = await createDriveDiscOptimizerRuntime().optimizeDriveDiscsAsync(catalog, suffixAtkStore, {
            ...req,
            settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: false },
        })
        const parallel = await optimizeDriveDiscsAsync(catalog, suffixAtkStore, {
            ...req,
            settings: { ...req.settings, algorithm: "exact-super-bound-parallel", workerCount: 2 },
        })
        for (const [engine, res] of [
            ["legacy", legacy],
            ["pruned", pruned],
            ["unpruned", unpruned],
            ["browser-pruned", browserPruned],
            ["browser-unpruned", browserUnpruned],
            ["parallel", parallel],
        ]) {
            assert.equal(res.results.length, 10, `suffixAtkStore [${engine}] count`)
            res.results.forEach((row, idx) => {
                assert.deepEqual(
                    row.driveDiscs.map(d => d.id),
                    expectedTop[idx].driveDiscs.map(d => d.id),
                    `suffixAtkStore [${engine}] rank ${idx + 1} ids`,
                )
                assert.ok(Math.abs(row.score - expectedTop[idx].score) < 1e-6, `suffixAtkStore [${engine}] rank ${idx + 1} score`)
            })
            assert.equal(res.results[0].data.outOfCombat.panel.atk, 1955, `suffixAtkStore [${engine}] top1 atk === 1955`)
            assert.equal(res.results[0].driveDiscIdsBySlot["4"], "b4-hi", `suffixAtkStore [${engine}] top1 slot4`)
            assert.equal(res.results[0].driveDiscIdsBySlot["5"], "b5-1", `suffixAtkStore [${engine}] top1 slot5`)
            assert.ok(Math.abs(res.results[0].score - 115818.096454) < 1e-3, `suffixAtkStore [${engine}] top1 score=${res.results[0].score}`)
        }
    }

    // 22. P1-2 Rupture sheerForce rounding-boundary regression across all 3 priority modes:
    //     search-order float drift drops atk from 1904 to 1903 -> sheerForce 2465 to 2464 unless
    //     all upper-bound reads use outOfCombatPanelUpperBoundValue (not only strict integer hp/atk).
    {
        const yixuanDiscs = [
            makeDisc("s1", 1, "yunkui_tales", { stat: "hpFlat", value: 2200 }, [], 1),
            ...Array.from({ length: 11 }, (_, idx) => makeDisc(`s2-${idx}`, 2, "yunkui_tales", { stat: "atkFlat", value: 316 }, [], 10 + idx)),
            makeDisc("s3", 3, "yunkui_tales", { stat: "defFlat", value: 184 }, [], 2),
            makeDisc("s4-seed", 4, "woodpecker_electro", { stat: "critRate", value: 24 }, [{ stat: "atkFlat", value: 0.05 }], 3),
            makeDisc("s4-hi", 4, "woodpecker_electro", { stat: "critRate", value: 24 }, [{ stat: "atkFlat", value: 0.0101 }, { stat: "critDmg", value: 48 }], 4),
            makeDisc("s5-0", 5, "woodpecker_electro", { stat: "hpPct", value: 30 }, [{ stat: "atkFlat", value: 0 }], 5),
            makeDisc("s5-1", 5, "woodpecker_electro", { stat: "hpPct", value: 30 }, [{ stat: "atkFlat", value: 2.989899998999846 }, { stat: "critDmg", value: 48 }], 6),
            makeDisc("s6", 6, "yunkui_tales", { stat: "hpPct", value: 30 }, [], 7),
        ]
        const yixuanStore = makeStore(yixuanDiscs)
        const yixuanBase = {
            ownerId: "default",
            agentId: "yixuan",
            coreSkillLevel: "F",
            cinemaLevel: 0,
            wEngineId: "zzz_wiki_2002",
            wEngineModificationLevel: 1,
            combatBuffs: { activeBuffIds: [] },
            damage: { enemyLevel: 70, enemyStunned: false },
            settings: {
                fourPieceSetIds: ["yunkui_tales"],
                twoPieceSetIds: ["woodpecker_electro"],
                mainStatLimits: { "4": [], "5": [], "6": [] },
                minimums: {},
            },
        }
        const sheerModes = [
            { label: "maximize sheerForce -> output", priorities: [{ type: "maximize", stat: "sheerForce" }, { type: "output" }] },
            { label: "reach sheerForce 2500 (unmet) -> output", priorities: [{ type: "reach", stat: "sheerForce", value: 2500 }, { type: "output" }] },
            { label: "reach sheerForce 2465 (met) -> output", priorities: [{ type: "reach", stat: "sheerForce", value: 2465 }, { type: "output" }] },
        ]
        for (const mode of sheerModes) {
            const req = {
                ...yixuanBase,
                settings: {
                    ...yixuanBase.settings,
                    objectiveMode: "priority",
                    optimizationPriorities: mode.priorities,
                },
            }
            const bf = bruteForceTop10(yixuanStore, req)
            assert.equal(bf.total, 44, `yixuan sheerForce (${mode.label}) total combos`)
            const expectedSig = bfSig(bf.top10)

            const legacy = optimizeDriveDiscs(catalog, yixuanStore, {
                ...req,
                settings: { ...req.settings, algorithm: "exact-legacy", enableUpperBoundPruning: false },
            })
            const pruned = optimizeDriveDiscs(catalog, yixuanStore, {
                ...req,
                settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true },
            })
            const unpruned = optimizeDriveDiscs(catalog, yixuanStore, {
                ...req,
                settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: false },
            })
            const browserPruned = await createDriveDiscOptimizerRuntime().optimizeDriveDiscsAsync(catalog, yixuanStore, {
                ...req,
                settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true },
            })
            const browserUnpruned = await createDriveDiscOptimizerRuntime().optimizeDriveDiscsAsync(catalog, yixuanStore, {
                ...req,
                settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: false },
            })
            const parallel = await optimizeDriveDiscsAsync(catalog, yixuanStore, {
                ...req,
                settings: { ...req.settings, algorithm: "exact-super-bound-parallel", workerCount: 2 },
            })
            for (const [engine, res] of [
                ["legacy", legacy],
                ["pruned", pruned],
                ["unpruned", unpruned],
                ["browser-pruned", browserPruned],
                ["browser-unpruned", browserUnpruned],
                ["parallel", parallel],
            ]) {
                assert.equal(res.results.length, 10, `yixuan sheerForce (${mode.label}) [${engine}] count`)
                assertSigClose(sigOf(res), expectedSig, `yixuan sheerForce (${mode.label}) [${engine}] === brute-force`)
                assert.equal(res.results[0].objectiveValues.sheerForce, 2465, `yixuan sheerForce (${mode.label}) [${engine}] top1 sf === 2465`)
                assert.equal(res.results[0].driveDiscIdsBySlot["4"], "s4-hi", `yixuan sheerForce (${mode.label}) [${engine}] top1 slot4`)
                assert.equal(res.results[0].driveDiscIdsBySlot["5"], "s5-1", `yixuan sheerForce (${mode.label}) [${engine}] top1 slot5`)
                assert.ok(Math.abs(res.results[0].score - 2499.830836) < 1e-3, `yixuan sheerForce (${mode.label}) [${engine}] top1 score=${res.results[0].score}`)
            }
        }
    }

    // 23. Plan A discrete step-threshold upper-bound guards (exact path unchanged, upper bound conservative):
    //     (a) Thorned Rose 4pc DEF >= 1800 threshold at 1800 - 1e-12
    //     (b) Alice AM -> AP conversion above 140 at 145 - 1e-13
    //     (c) Aria C1 AM -> release anomaly crit rate above 100 at 145 - 1e-13
    {
        const thornCalc = createInCombatPanelCalculator(catalog, {
            ownerId: "default",
            agentId: "robin",
            coreSkillLevel: "F",
            cinemaLevel: 0,
            wEngineId: "zzz_wiki_2333",
            wEngineModificationLevel: 1,
            combatBuffs: { activeBuffIds: ["agent:robin.corePassive", "driveDisc4pc:zzz_wiki_2121.self"] },
            damage: baseInput.damage,
        })
        const thornDense = thornCalc.compileDensePanelScoreTarget({
            statIds: ["defFlat"],
            setIds: ["zzz_wiki_2121"],
            setIndexById: new Map([["zzz_wiki_2121", 0]]),
        })
        const thornFixed = thornDense.compileForSetCounts(Int16Array.from([4]))
        const baseDef = thornFixed.outOfCombatPanelValue("def", Float64Array.from([0]))
        const defBelow = Float64Array.from([1800 - baseDef - 1e-12])
        const defExact = Float64Array.from([1800 - baseDef])
        const thornDenseExact = thornDense.scoreDense(defBelow, Int16Array.from([4]), true, null, null, null, null, false).finalDamage
        const thornDenseUpper = thornDense.scoreDense(defBelow, Int16Array.from([4]), true, null, null, null, null, true).finalDamage
        const thornFixedExact = thornFixed.scoreScalar(defBelow, false).finalDamage
        const thornFixedUpper = thornFixed.scoreScalar(defBelow, true).finalDamage
        const thornObjExact = thornFixed.scoreObjectiveScalar(defBelow).finalDamage
        const thornObjUpper = thornFixed.scoreUpperBoundScalar(defBelow).finalDamage
        const thornAtExact = thornFixed.scoreScalar(defExact, false).finalDamage
        assert.ok(thornAtExact > thornDenseExact + 1e-3, "Thorned Rose DEF=1800 strictly exceeds DEF=1800-1e-12")
        assert.ok(Math.abs(thornFixedExact - thornDenseExact) < 1e-6, "Thorned Rose exact fixed === dense")
        assert.ok(Math.abs(thornObjExact - thornDenseExact) < 1e-6, "Thorned Rose exact objective === dense")
        assert.ok(Math.abs(thornDenseUpper - thornAtExact) < 1e-6, "Thorned Rose upper dense triggers DEF>=1800")
        assert.ok(Math.abs(thornFixedUpper - thornAtExact) < 1e-6, "Thorned Rose upper fixed triggers DEF>=1800")
        assert.ok(Math.abs(thornObjUpper - thornAtExact) < 1e-6, "Thorned Rose upper objective triggers DEF>=1800")

        const aliceCalc = createInCombatPanelCalculator(catalog, {
            ownerId: "default",
            agentId: "alice_thymefield",
            coreSkillLevel: "F",
            cinemaLevel: 0,
            wEngineId: "hailfall_star_palace",
            wEngineModificationLevel: 1,
            combatBuffs: { activeBuffIds: ["agent:alice_thymefield.additionalAbility"] },
            damage: {
                mode: "single",
                events: [{
                    id: "alice_anomaly",
                    kind: "anomaly",
                    anomalyEffect: "assault",
                    count: 1,
                    stunned: false,
                    critMode: "expected",
                    damageElement: "physical",
                }],
            },
        })
        const aliceDense = aliceCalc.compileDensePanelScoreTarget({
            statIds: ["anomalyMasteryFlat"],
            setIds: [],
            setIndexById: new Map(),
        })
        const aliceFixed = aliceDense.compileForSetCounts(new Int16Array())
        const aliceBaseAm = aliceFixed.outOfCombatPanelValue("anomalyMastery", Float64Array.from([0]))
        const aliceBelow = Float64Array.from([145 - aliceBaseAm - 1e-13])
        const aliceExact = Float64Array.from([145 - aliceBaseAm])
        const aliceDenseExact = aliceDense.scoreDense(aliceBelow, new Int16Array(), true, null, null, null, null, false).finalDamage
        const aliceDenseUpper = aliceDense.scoreDense(aliceBelow, new Int16Array(), true, null, null, null, null, true).finalDamage
        const aliceFixedExact = aliceFixed.scoreScalar(aliceBelow, false).finalDamage
        const aliceFixedUpper = aliceFixed.scoreScalar(aliceBelow, true).finalDamage
        const aliceObjExact = aliceFixed.scoreObjectiveScalar(aliceBelow).finalDamage
        const aliceObjUpper = aliceFixed.scoreUpperBoundScalar(aliceBelow).finalDamage
        const aliceAtExact = aliceDense.scoreDense(aliceExact, new Int16Array(), true, null, null, null, null, false).finalDamage
        assert.ok(aliceAtExact > aliceDenseExact + 1e-3, "Alice AM=145 strictly exceeds AM=145-1e-13")
        assert.ok(Math.abs(aliceFixedExact - aliceDenseExact) < 1e-6, "Alice exact fixed === dense")
        assert.ok(Math.abs(aliceObjExact - aliceDenseExact) < 1e-6, "Alice exact objective === dense")
        assert.ok(Math.abs(aliceDenseUpper - aliceAtExact) < 1e-6, "Alice upper dense triggers AM>=145")
        assert.ok(Math.abs(aliceFixedUpper - aliceAtExact) < 1e-6, "Alice upper fixed triggers AM>=145")
        assert.ok(Math.abs(aliceObjUpper - aliceAtExact) < 1e-6, "Alice upper objective triggers AM>=145")

        const ariaAgent = catalog.agentsMap.get("aria")
        const ariaCalc = createInCombatPanelCalculator(catalog, {
            ownerId: "default",
            agentId: "aria",
            coreSkillLevel: "F",
            cinemaLevel: 1,
            wEngineId: "zzz_wiki_212",
            wEngineModificationLevel: 1,
            combatBuffs: { activeBuffIds: ["agent:aria.corePassive", "agent:aria.cinema.1"] },
            damage: {
                mode: "single",
                events: [structuredClone(ariaAgent.defaultCalculationConfig.events[0])],
            },
        })
        const ariaDense = ariaCalc.compileDensePanelScoreTarget({
            statIds: ["anomalyMasteryFlat"],
            setIds: [],
            setIndexById: new Map(),
        })
        const ariaFixed = ariaDense.compileForSetCounts(new Int16Array())
        const ariaBaseAm = ariaFixed.outOfCombatPanelValue("anomalyMastery", Float64Array.from([0]))
        const ariaBelow = Float64Array.from([145 - ariaBaseAm - 1e-13])
        const ariaExact = Float64Array.from([145 - ariaBaseAm])
        const ariaDenseExact = ariaDense.scoreDense(ariaBelow, new Int16Array(), true, null, null, null, null, false).finalDamage
        const ariaDenseUpper = ariaDense.scoreDense(ariaBelow, new Int16Array(), true, null, null, null, null, true).finalDamage
        const ariaFixedExact = ariaFixed.scoreScalar(ariaBelow, false).finalDamage
        const ariaFixedUpper = ariaFixed.scoreScalar(ariaBelow, true).finalDamage
        const ariaObjExact = ariaFixed.scoreObjectiveScalar(ariaBelow).finalDamage
        const ariaObjUpper = ariaFixed.scoreUpperBoundScalar(ariaBelow).finalDamage
        const ariaAtExact = ariaDense.scoreDense(ariaExact, new Int16Array(), true, null, null, null, null, false).finalDamage
        assert.ok(ariaAtExact > ariaDenseExact + 1e-3, "Aria C1 AM=145 strictly exceeds AM=145-1e-13")
        assert.ok(Math.abs(ariaFixedExact - ariaDenseExact) < 1e-6, "Aria C1 exact fixed === dense")
        assert.ok(Math.abs(ariaObjExact - ariaDenseExact) < 1e-6, "Aria C1 exact objective === dense")
        assert.ok(Math.abs(ariaDenseUpper - ariaAtExact) < 1e-6, "Aria C1 upper dense triggers AM>=145")
        assert.ok(Math.abs(ariaFixedUpper - ariaAtExact) < 1e-6, "Aria C1 upper fixed triggers AM>=145")
        assert.ok(Math.abs(ariaObjUpper - ariaAtExact) < 1e-6, "Aria C1 upper objective triggers AM>=145")
        const ariaMapExact = ariaCalc.scoreOnlyFromSummary(
            new Map([["anomalyMasteryFlat", 145 - ariaBaseAm - 1e-13]]),
            new Map(),
            { upperBoundRounding: false },
        ).finalDamage
        const ariaMapUpper = ariaCalc.scoreOnlyFromSummary(
            new Map([["anomalyMasteryFlat", 145 - ariaBaseAm - 1e-13]]),
            new Map(),
            { upperBoundRounding: true },
        ).finalDamage
        assert.ok(Math.abs(ariaMapExact - ariaDenseExact) < 1e-6, `Aria C1 exact map === dense (${ariaMapExact} vs ${ariaDenseExact})`)
        assert.ok(Math.abs(ariaMapUpper - ariaAtExact) < 1e-6, `Aria C1 upper map triggers AM>=145 (${ariaMapUpper} vs ${ariaAtExact})`)
    }

    // 24. P1-A Counterexample 1 (Evelyn): in-combat critRate -> floor(x / 80) * 25 skill multiplier step
    {
        const evelynInputBase = characterInput(catalog, "evelyn_chevalier", 0)
        const evelynInput = {
            ...evelynInputBase,
            combatBuffs: {
                activeBuffIds: ["agent:evelyn_chevalier.additionalAbility"],
                manualStats: [{ id: "m-cr", stat: "critRate", value: 17.4, mode: "flat" }],
            },
            damage: {
                mode: "single",
                events: [{
                    id: "evelyn_ult",
                    kind: "direct",
                    count: 1,
                    stunned: true,
                    critMode: "expected",
                    skillRef: {
                        agentSkillId: "evelyn_chevalier",
                        categoryId: "chain",
                        moveId: "ultimate_nocturne",
                        rowId: "damage",
                    },
                }],
            },
            settings: {
                fourPieceSetIds: ["puffer_electro"],
                twoPieceSetIds: ["hormone_punk"],
                mainStatLimits: { "4": [], "5": [], "6": [] },
                minimums: {},
            },
        }
        const evelynStore = characterStore(1, "puffer_electro")
        const critRates = [2.4, 2.4, 2.4, 2.4, 7.2, 2.4]
        for (const d of evelynStore.driveDiscs) {
            const slot = Number(d.partition)
            d.subStats = [
                { stat: "critRate", value: critRates[slot - 1] },
                { stat: "critDmg", value: 9.6 },
                { stat: "defPct", value: 9.6 },
                { stat: "anomalyProficiency", value: slot === 5 ? 9 : 27 },
            ]
        }
        const slot1 = evelynStore.driveDiscs.find(d => Number(d.partition) === 1)
        for (let i = 1; i < 10; i += 1) {
            const copy = structuredClone(slot1)
            copy.id = `evelyn-s1-copy-${i}`
            copy.source = { ...(copy.source ?? { type: "manual" }), sequence: 100 + i }
            evelynStore.driveDiscs.push(copy)
        }
        for (const mode of [
            { label: "damage", objectiveMode: "damage", priorities: [] },
            { label: "maximize hp -> output", objectiveMode: "priority", priorities: [{ type: "maximize", stat: "hp" }, { type: "output" }] },
            { label: "reach hp=1 -> output", objectiveMode: "priority", priorities: [{ type: "reach", stat: "hp", value: 1 }, { type: "output" }] },
        ]) {
            const req = {
                ...evelynInput,
                settings: { ...evelynInput.settings, objectiveMode: mode.objectiveMode, optimizationPriorities: mode.priorities },
            }
            const legacy = optimizeDriveDiscs(catalog, evelynStore, { ...req, settings: { ...req.settings, algorithm: "exact-legacy", enableUpperBoundPruning: false } })
            const pruned = optimizeDriveDiscs(catalog, evelynStore, { ...req, settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true } })
            const unpruned = optimizeDriveDiscs(catalog, evelynStore, { ...req, settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: false } })
            const browserPruned = await createDriveDiscOptimizerRuntime().optimizeDriveDiscsAsync(catalog, evelynStore, { ...req, settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true } })
            const parallel = await optimizeDriveDiscsAsync(catalog, evelynStore, { ...req, settings: { ...req.settings, algorithm: "exact-super-bound-parallel", workerCount: 2 } })
            for (const [engine, res] of [
                ["legacy", legacy],
                ["pruned", pruned],
                ["unpruned", unpruned],
                ["browser-pruned", browserPruned],
                ["parallel", parallel],
            ]) {
                assert.equal(res.results.length, 10, `Evelyn (${mode.label}) [${engine}] returns 10 results`)
                assert.ok(Math.abs(res.results[0].score - legacy.results[0].score) < 1e-6 && res.results[0].score > 400000, `Evelyn (${mode.label}) [${engine}] score=${res.results[0].score}`)
                assert.deepEqual(
                    res.results.map(r => r.driveDiscs.map(d => d.id)),
                    legacy.results.map(r => r.driveDiscs.map(d => d.id)),
                    `Evelyn (${mode.label}) [${engine}] matches legacy order`,
                )
            }
        }
    }

    // 25. P1-A Counterexample 2 (Promeia): out-of-combat AM -> floor(x) - 150 release dmg/AP step
    {
        const promeiaInputBase = promeiaOptimizerInput()
        const promeiaInput = {
            ...promeiaInputBase,
            combatBuffs: {
                activeBuffIds: ["agent:promeia.corePassive"],
            },
            settings: {
                ...promeiaInputBase.settings,
                minimums: {},
            },
        }
        const promeiaStore = promeiaOptimizerStore({ variants: 1 })
        const amBySlot = { 1: 8.13, 2: 8.21, 3: 0.42 }
        for (const d of promeiaStore.driveDiscs) {
            const slot = Number(d.partition)
            d.subStats = amBySlot[slot] !== undefined ? [{ stat: "anomalyMasteryFlat", value: amBySlot[slot] }] : []
        }
        const slot1 = promeiaStore.driveDiscs.find(d => Number(d.partition) === 1)
        for (let i = 1; i < 10; i += 1) {
            const copy = structuredClone(slot1)
            copy.id = `promeia-s1-copy-${i}`
            copy.source = { ...(copy.source ?? { type: "manual" }), sequence: 100 + i }
            promeiaStore.driveDiscs.push(copy)
        }
        for (const mode of [
            { label: "damage", objectiveMode: "damage", priorities: [] },
            { label: "maximize hp -> output", objectiveMode: "priority", priorities: [{ type: "maximize", stat: "hp" }, { type: "output" }] },
            { label: "reach hp=1 -> output", objectiveMode: "priority", priorities: [{ type: "reach", stat: "hp", value: 1 }, { type: "output" }] },
        ]) {
            const req = {
                ...promeiaInput,
                settings: { ...promeiaInput.settings, objectiveMode: mode.objectiveMode, optimizationPriorities: mode.priorities },
            }
            const legacy = optimizeDriveDiscs(catalog, promeiaStore, { ...req, settings: { ...req.settings, algorithm: "exact-legacy", enableUpperBoundPruning: false } })
            const pruned = optimizeDriveDiscs(catalog, promeiaStore, { ...req, settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true } })
            const unpruned = optimizeDriveDiscs(catalog, promeiaStore, { ...req, settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: false } })
            const browserPruned = await createDriveDiscOptimizerRuntime().optimizeDriveDiscsAsync(catalog, promeiaStore, { ...req, settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true } })
            const parallel = await optimizeDriveDiscsAsync(catalog, promeiaStore, { ...req, settings: { ...req.settings, algorithm: "exact-super-bound-parallel", workerCount: 2 } })
            for (const [engine, res] of [
                ["legacy", legacy],
                ["pruned", pruned],
                ["unpruned", unpruned],
                ["browser-pruned", browserPruned],
                ["parallel", parallel],
            ]) {
                assert.equal(res.results.length, 10, `Promeia (${mode.label}) [${engine}] returns 10 results`)
                assert.ok(Math.abs(res.results[0].score - 146254.383513) < 1e-2, `Promeia (${mode.label}) [${engine}] score=${res.results[0].score}`)
                assert.deepEqual(
                    res.results.map(r => r.driveDiscs.map(d => d.id)),
                    legacy.results.map(r => r.driveDiscs.map(d => d.id)),
                    `Promeia (${mode.label}) [${engine}] matches legacy order`,
                )
            }
        }
    }

    // 26. P1-B Counterexample (Robin + Thorned Rose 4pc + unsupported manualEffect fallback path):
    //     scoreOnlyFromSummary / scoreOnlyFromIndexedSummary must forward upperBoundRounding into prepared layer.
    {
        const pickIds = new Set(["b1", "b2", "b3", "b4-lo", "b5-0", "b6"])
        const thornDiscs = hpBoundaryDiscs
            .filter(d => pickIds.has(d.id))
            .map(d => {
                const copy = structuredClone(d)
                const slot = Number(copy.partition)
                if (copy.setId === "zzz_wiki_1907") copy.setId = "zzz_wiki_2121"
                copy.subStats = slot === 1
                    ? [{ stat: "defFlat", value: 285.1 }]
                    : slot === 2
                        ? [{ stat: "defFlat", value: 511.9399999999999 }]
                        : []
                return copy
            })
        const s1 = thornDiscs.find(d => Number(d.partition) === 1)
        for (let i = 1; i < 10; i += 1) {
            const copy = structuredClone(s1)
            copy.id = `thorn-s1-copy-${i}`
            copy.source = { ...(copy.source ?? { type: "manual" }), sequence: 100 + i }
            thornDiscs.push(copy)
        }
        const thornStore = makeStore(thornDiscs)
        const thornInput = {
            ...baseInput,
            combatBuffs: {
                activeBuffIds: ["agent:robin.corePassive", "driveDisc4pc:zzz_wiki_2121.self"],
                manualEffects: [{
                    id: "manual-hp-to-atk",
                    name: { zhCN: "手动生命转攻击" },
                    scope: "inCombat",
                    effects: [{
                        id: "manual-hp-to-atk-rule",
                        type: "formula",
                        scope: "inCombat",
                        stat: "atkFlat",
                        mode: "flat",
                        source: { kind: "outOfCombatStat", stat: "hp", unit: "storedValue", variable: "x" },
                        formula: { expression: "x * 0.01", valueUnit: "storedValue" },
                        requirement: { outOfCombatStat: { stat: "def", min: 500 } },
                    }],
                }],
            },
            settings: {
                ...baseInput.settings,
                fourPieceSetIds: ["zzz_wiki_2121"],
                twoPieceSetIds: ["yunkui_tales"],
                minimums: {},
            },
        }
        for (const indexedMode of ["force", false]) {
            for (const mode of [
                { label: "damage", objectiveMode: "damage", priorities: [] },
                { label: "reach hp=1 -> output", objectiveMode: "priority", priorities: [{ type: "reach", stat: "hp", value: 1 }, { type: "output" }] },
            ]) {
                const req = {
                    ...thornInput,
                    settings: {
                        ...thornInput.settings,
                        useIndexedScoreOnly: indexedMode,
                        objectiveMode: mode.objectiveMode,
                        optimizationPriorities: mode.priorities,
                    },
                }
                const legacy = optimizeDriveDiscs(catalog, thornStore, { ...req, settings: { ...req.settings, algorithm: "exact-legacy", enableUpperBoundPruning: false } })
                const pruned = optimizeDriveDiscs(catalog, thornStore, { ...req, settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true } })
                const unpruned = optimizeDriveDiscs(catalog, thornStore, { ...req, settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: false } })
                const browserPruned = await createDriveDiscOptimizerRuntime().optimizeDriveDiscsAsync(catalog, thornStore, { ...req, settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true } })
                for (const [engine, res] of [
                    ["legacy", legacy],
                    ["pruned", pruned],
                    ["unpruned", unpruned],
                    ["browser-pruned", browserPruned],
                ]) {
                    assert.equal(res.results.length, 10, `Thorned fallback (indexed=${indexedMode}, ${mode.label}) [${engine}] returns 10 results`)
                    assert.ok(Math.abs(res.results[0].score - 120082.578332) < 1e-2, `Thorned fallback (indexed=${indexedMode}, ${mode.label}) [${engine}] score=${res.results[0].score}`)
                }
            }
        }
    }

    // 27. P2-2 Counterexample: non-monotone narrow-spike formula must be rejected statically
    const rawAgentsJson = JSON.parse(fs.readFileSync(path.join(root, "data/agents.json"), "utf8"))
    const rawRobin = rawAgentsJson.agents.find(item => item.id === "robin")
    const maintenanceCtx = {
        agentSkills: JSON.parse(fs.readFileSync(path.join(root, "data/agent_skills.json"), "utf8")).agentSkills,
        driveDiscSets: JSON.parse(fs.readFileSync(path.join(root, "data/drive_disc_sets.json"), "utf8")).sets,
    }
    assert.ok(rawRobin, "raw robin exists in data/agents.json")
    {
        const cleanValidation = validateMaintenanceItem("agents", structuredClone(rawRobin), maintenanceCtx)
        assert.deepEqual(cleanValidation, { ok: true, errors: [] }, "raw Robin passes validateMaintenanceItem('agents', ...)")

        const clonedRobin = structuredClone(rawRobin)
        const mech = (clonedRobin.combatBuffs?.sharedMechanisms ?? []).find(item => item.id === "guardian_aria")
        assert.ok(mech, "cloned Robin has guardian_aria shared mechanism")
        const formulaRule = (mech.effects ?? []).find(rule => rule.type === "formula")
        assert.ok(formulaRule, "guardian_aria has formula rule")
        formulaRule.formula.expression = "clamp(floor((x - 16000) / 1000) * rate + max(0, min(x - 16500, 17500 - x)) * 2, 0, cap)"
        formulaRule.formula.parameters = { ...(formulaRule.formula.parameters ?? {}), rate: 80, cap: 800 }
        clonedRobin.preferredDriveDiscs.optimizationPriorities = [
            { type: "reach", stat: "hp", targetSource: { kind: "mechanismCap", mechanismId: "guardian_aria" } },
            { type: "maximize", stat: "energyRegen" },
            { type: "output" },
        ]
        const resolved = resolveMechanismCapTarget(clonedRobin, { kind: "mechanismCap", mechanismId: "guardian_aria" }, { stat: "hp" })
        assert.equal(resolved, null, "non-monotone spike mechanismCap formula must return null instead of 26000")
        const validation = validateMaintenanceItem("agents", clonedRobin, maintenanceCtx)
        assert.equal(validation.ok, false, "maintenance validation rejects non-monotone mechanismCap target")
        assert.ok(
            validation.errors.some(msg => msg.startsWith("preferredDriveDiscs.optimizationPriorities[0].targetSource:")),
            `expected targetSource error, got: ${JSON.stringify(validation.errors)}`,
        )
    }

    // 28. P1-2 Counterexamples: conditional monotone formula that can return negative values must disable damage upper-bound pruning
    {
        const commonSubs = [
            { stat: "critRate", value: 4.8 },
            { stat: "anomalyProficiency", value: 18 },
            { stat: "penFlat", value: 18 },
            { stat: "hpPct", value: 9 },
        ]
        const negBaseDiscs = [
            makeDisc("neg-s1-0", 1, "zzz_wiki_1907", { stat: "hpFlat", value: 2200 }, structuredClone(commonSubs), 1),
            makeDisc("neg-s2", 2, "zzz_wiki_1907", { stat: "atkFlat", value: 316 }, structuredClone(commonSubs), 20),
            makeDisc("neg-s3", 3, "zzz_wiki_1907", { stat: "defFlat", value: 184 }, structuredClone(commonSubs), 21),
            makeDisc("neg-s4", 4, "yunkui_tales", { stat: "critDmg", value: 48 }, structuredClone(commonSubs), 22),
            makeDisc("neg-s5", 5, "yunkui_tales", { stat: "etherDmg", value: 30 }, structuredClone(commonSubs), 23),
            makeDisc("neg-s6", 6, "zzz_wiki_1907", { stat: "energyRegen", value: 60 }, structuredClone(commonSubs), 24),
        ]
        for (let i = 1; i < 10; i += 1) {
            negBaseDiscs.push(makeDisc(`neg-s1-${i}`, 1, "zzz_wiki_1907", { stat: "hpFlat", value: 2200 }, structuredClone(commonSubs), 1 + i))
        }
        negBaseDiscs.push(makeDisc(
            "neg-s1-highdef",
            1,
            "zzz_wiki_1907",
            { stat: "hpFlat", value: 2200 },
            [...commonSubs.slice(0, 3).map(s => structuredClone(s)), { stat: "defPct", value: 14.4 }],
            11,
        ))
        const negStore = makeStore(negBaseDiscs)
        const negRuleBase = {
            id: "cond-hp-to-atk-neg",
            type: "formula",
            scope: "inCombat",
            stat: "atkFlat",
            mode: "flat",
            source: { kind: "outOfCombatStat", stat: "hp", unit: "storedValue", variable: "x", label: { zhCN: "初始最大生命值" } },
            formula: { expression: "x * 0.01 - 500", valueUnit: "storedValue" },
            requirement: { outOfCombatStat: { stat: "def", min: 950 } },
        }
        const negInput = {
            ...baseInput,
            combatBuffs: {
                activeBuffIds: ["agent:robin.corePassive"],
                manualEffects: [{
                    id: "manual-cond-neg",
                    name: { zhCN: "条件负收益公式" },
                    scope: "inCombat",
                    effects: [structuredClone(negRuleBase)],
                }],
            },
            settings: {
                ...baseInput.settings,
                fourPieceSetIds: ["zzz_wiki_1907"],
                twoPieceSetIds: ["yunkui_tales"],
                minimums: {},
            },
        }
        const negCalc = createInCombatPanelCalculator(catalog, negInput)
        assert.equal(negCalc.optimizerStatMetadata().safeForSuperBound, false, "negative conditional formula disables safeForSuperBound")

        // 28a. 11-combo DEF>=950 x*0.01-500 across auto/force/false, damage & reach hp=1 -> output
        for (const indexedMode of ["auto", "force", false]) {
            for (const mode of [
                { label: "damage", objectiveMode: "damage", priorities: [] },
                { label: "reach hp=1 -> output", objectiveMode: "priority", priorities: [{ type: "reach", stat: "hp", value: 1 }, { type: "output" }] },
            ]) {
                const req = {
                    ...negInput,
                    settings: {
                        ...negInput.settings,
                        useIndexedScoreOnly: indexedMode,
                        objectiveMode: mode.objectiveMode,
                        optimizationPriorities: mode.priorities,
                    },
                }
                const legacy = optimizeDriveDiscs(catalog, negStore, { ...req, settings: { ...req.settings, algorithm: "exact-legacy", enableUpperBoundPruning: false } })
                const pruned = optimizeDriveDiscs(catalog, negStore, { ...req, settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true } })
                const unpruned = optimizeDriveDiscs(catalog, negStore, { ...req, settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: false } })
                const browserPruned = await createDriveDiscOptimizerRuntime().optimizeDriveDiscsAsync(catalog, negStore, { ...req, settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true } })
                for (const [engine, res] of [
                    ["legacy", legacy],
                    ["pruned", pruned],
                    ["unpruned", unpruned],
                    ["browser-pruned", browserPruned],
                ]) {
                    assert.equal(res.results.length, 10, `P1-2 11-combo (indexed=${indexedMode}, ${mode.label}) [${engine}] returns 10 results`)
                    assert.ok(Math.abs(res.results[0].score - 131986.68476071133) < 1e-2, `P1-2 11-combo (${engine}) score=${res.results[0].score}`)
                }
                if (mode.objectiveMode === "damage") {
                    assert.equal(pruned.metrics.prunedBySuperBound, 0, `P1-2 damage mode (indexed=${indexedMode}) must not super-bound prune`)
                }
            }
        }

        // 28b. Cloned Robin skillBuff passing validateMaintenanceItem("agents", ...)
        const robinWithNegSkill = structuredClone(rawRobin)
        robinWithNegSkill.combatBuffs.skillBuffs.push({
            id: "test_cond_neg_formula",
            name: { zhCN: "条件负收益测试" },
            description: { zhCN: "防御力达到950时触发条件公式测试。" },
            sourceSkillRef: {
                agentSkillId: "robin",
                categoryId: "special",
                moveId: "special_all_sing_with_me",
            },
            scope: "inCombat",
            defaultChecked: false,
            effects: [structuredClone(negRuleBase)],
            buffModifiers: [],
        })
        const negSkillValidation = validateMaintenanceItem("agents", robinWithNegSkill, maintenanceCtx)
        assert.deepEqual(negSkillValidation, { ok: true, errors: [] }, "cloned Robin with conditional negative skillBuff validates cleanly")
        const clonedCatalog = {
            ...catalog,
            agents: catalog.agents.map(a => (a.id === "robin" ? robinWithNegSkill : a)),
            agentsMap: new Map(catalog.agentsMap).set("robin", robinWithNegSkill),
        }
        const skillNegReq = {
            ...baseInput,
            combatBuffs: {
                activeBuffIds: ["agent:robin.corePassive", "agent:robin.skill.test_cond_neg_formula"],
            },
            settings: {
                ...baseInput.settings,
                fourPieceSetIds: ["zzz_wiki_1907"],
                twoPieceSetIds: ["yunkui_tales"],
                minimums: {},
            },
        }
        const skillNegCalc = createInCombatPanelCalculator(clonedCatalog, skillNegReq)
        assert.equal(skillNegCalc.optimizerStatMetadata().safeForSuperBound, false, "skillBuff conditional negative formula disables safeForSuperBound")
        const skillNegPruned = optimizeDriveDiscs(clonedCatalog, negStore, {
            ...skillNegReq,
            settings: { ...skillNegReq.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true },
        })
        assert.equal(skillNegPruned.results.length, 10, "cloned Robin skillBuff returns all 10 valid builds")
        assert.ok(Math.abs(skillNegPruned.results[0].score - 131986.68476071133) < 1e-2, `cloned Robin skillBuff top score=${skillNegPruned.results[0].score}`)

        // 28c. 10-combo Thorned Rose defFlat - 1e-10 + x*0.01-500 min=1800 (Node sync & parallel)
        const pickIds = new Set(["b1", "b2", "b3", "b4-lo", "b5-0", "b6"])
        const thornNegDiscs = hpBoundaryDiscs
            .filter(d => pickIds.has(d.id))
            .map(d => {
                const copy = structuredClone(d)
                const slot = Number(copy.partition)
                if (copy.setId === "zzz_wiki_1907") copy.setId = "zzz_wiki_2121"
                copy.subStats = slot === 1
                    ? [{ stat: "defFlat", value: 285.1 }]
                    : slot === 2
                        ? [{ stat: "defFlat", value: 511.9399999999999 - 1e-10 }]
                        : []
                return copy
            })
        const thornNegS1 = thornNegDiscs.find(d => Number(d.partition) === 1)
        for (let i = 1; i < 10; i += 1) {
            const copy = structuredClone(thornNegS1)
            copy.id = `thorn-neg-s1-${i}`
            copy.source = { ...(copy.source ?? { type: "manual" }), sequence: 200 + i }
            thornNegDiscs.push(copy)
        }
        const thornNegStore = makeStore(thornNegDiscs)
        const thornNegInput = {
            ...baseInput,
            combatBuffs: {
                activeBuffIds: ["agent:robin.corePassive", "driveDisc4pc:zzz_wiki_2121.self"],
                manualEffects: [{
                    id: "manual-thorn-cond-neg",
                    name: { zhCN: "荆棘边界负收益" },
                    scope: "inCombat",
                    effects: [{
                        ...structuredClone(negRuleBase),
                        requirement: { outOfCombatStat: { stat: "def", min: 1800 } },
                    }],
                }],
            },
            settings: {
                ...baseInput.settings,
                fourPieceSetIds: ["zzz_wiki_2121"],
                twoPieceSetIds: ["yunkui_tales"],
                minimums: {},
            },
        }
        for (const mode of [
            { label: "damage", objectiveMode: "damage", priorities: [] },
            { label: "reach hp=1 -> output", objectiveMode: "priority", priorities: [{ type: "reach", stat: "hp", value: 1 }, { type: "output" }] },
        ]) {
            const req = {
                ...thornNegInput,
                settings: { ...thornNegInput.settings, objectiveMode: mode.objectiveMode, optimizationPriorities: mode.priorities },
            }
            const legacy = optimizeDriveDiscs(catalog, thornNegStore, { ...req, settings: { ...req.settings, algorithm: "exact-legacy", enableUpperBoundPruning: false } })
            const pruned = optimizeDriveDiscs(catalog, thornNegStore, { ...req, settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true } })
            const unpruned = optimizeDriveDiscs(catalog, thornNegStore, { ...req, settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: false } })
            const parallel = await optimizeDriveDiscsAsync(catalog, thornNegStore, { ...req, settings: { ...req.settings, algorithm: "exact-super-bound-parallel", workerCount: 2 } })
            for (const [engine, res] of [["legacy", legacy], ["pruned", pruned], ["unpruned", unpruned], ["parallel", parallel]]) {
                assert.equal(res.results.length, 10, `Thorned neg boundary (${mode.label}) [${engine}] returns 10 results`)
                assert.ok(Math.abs(res.results[0].score - legacy.results[0].score) < 1e-4, `Thorned neg boundary (${mode.label}) [${engine}] score=${res.results[0].score}`)
            }
        }

        // 28d. Controls: positive x * 0.01 stays safeForSuperBound=true; unprovable 500 - 0.01 * x stays false
        const posInput = structuredClone(negInput)
        posInput.combatBuffs.manualEffects[0].effects[0].formula.expression = "x * 0.01"
        assert.equal(createInCombatPanelCalculator(catalog, posInput).optimizerStatMetadata().safeForSuperBound, true, "positive conditional formula keeps safeForSuperBound=true")
        const posRes = optimizeDriveDiscs(catalog, negStore, { ...posInput, settings: { ...posInput.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true } })
        assert.equal(posRes.results.length, 10, "positive conditional formula returns 10 results")

        const decInput = structuredClone(negInput)
        decInput.combatBuffs.manualEffects[0].effects[0].formula.expression = "500 - 0.01 * x"
        assert.equal(createInCombatPanelCalculator(catalog, decInput).optimizerStatMetadata().safeForSuperBound, false, "non-monotone 500 - 0.01*x disables safeForSuperBound")
        const decRes = optimizeDriveDiscs(catalog, negStore, { ...decInput, settings: { ...decInput.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true } })
        assert.equal(decRes.results.length, 10, "non-monotone 500 - 0.01*x returns 10 results")

        // 29. Review sm-7277eb7a8ec14759 regressions:
        //     29a: P1-A teammate 4pc swing_jazz max:950 and negRuleBase (def>=950, x*0.01-500)
        //     29b: P1-A 2pc combat buff yunkui_tales max:950
        //     29c: P1-B buffModifiers addValue:-500 on positive x*0.01 / fixed rule + integer/clamp order boundary
        //     29d: Multi-event bruteForceTop10 totalFinalDamage check on Nicole and Kafka
        const rawSetsJson = JSON.parse(fs.readFileSync(path.join(root, "data/drive_disc_sets.json"), "utf8"))
        const rawSwing = rawSetsJson.sets.find(item => item.id === "swing_jazz")
        const rawYunkui = rawSetsJson.sets.find(item => item.id === "yunkui_tales")
        const cloneCatalogWithSet = (setObj) => {
            const nextSets = catalog.driveDiscSets.map(s => (s.id === setObj.id ? setObj : s))
            const nextMap = catalog.driveDiscSetsMap instanceof Map
                ? new Map(catalog.driveDiscSetsMap).set(setObj.id, setObj)
                : catalog.driveDiscSetsMap
            return {
                ...catalog,
                driveDiscSets: nextSets,
                ...(nextMap ? { driveDiscSetsMap: nextMap } : {}),
            }
        }
        const assertSetValid = (setObj, label) => {
            const cleaned = cleanMaintenanceItem("drive-disc-sets", structuredClone(setObj))
            const validation = validateMaintenanceItem("driveDiscSets", cleaned, maintenanceCtx)
            assert.deepEqual(validation, { ok: true, errors: [] }, `${label} passes clean & validate`)
            return cleaned
        }

        // 29a. Teammate 4pc swing_jazz
        const baseNoManual = {
            ...negInput,
            combatBuffs: {
                activeBuffIds: ["agent:robin.corePassive"],
                teammateDriveDiscSetIds: ["swing_jazz"],
            },
        }
        const nativeSwingMeta = createInCombatPanelCalculator(catalog, baseNoManual).optimizerStatMetadata({
            candidateSetIds: ["zzz_wiki_1907", "yunkui_tales"],
        })
        assert.equal(nativeSwingMeta.safeForSuperBound, true, "native swing_jazz keeps safeForSuperBound=true")
        assert.equal(nativeSwingMeta.strictMonotonic, true, "native swing_jazz keeps strictMonotonic=true")

        const swingMaxSet = structuredClone(rawSwing)
        swingMaxSet.fourPiece.teamBuff.effects = [{
            id: "cond-neg",
            type: "fixed",
            stat: "atkFlat",
            mode: "flat",
            value: 300,
            requirement: { outOfCombatStat: { stat: "def", max: 950 } },
        }]
        const swingMaxClean = assertSetValid(swingMaxSet, "swing_jazz teamBuff max:950")
        const swingMaxCatalog = cloneCatalogWithSet(swingMaxClean)
        const swingMaxMeta = createInCombatPanelCalculator(swingMaxCatalog, baseNoManual).optimizerStatMetadata({
            candidateSetIds: ["zzz_wiki_1907", "yunkui_tales"],
        })
        assert.equal(swingMaxMeta.safeForSuperBound, false, "swing_jazz max:950 disables safeForSuperBound")
        assert.equal(swingMaxMeta.strictMonotonic, false, "swing_jazz max:950 disables strictMonotonic")
        for (const mode of [
            { label: "damage", objectiveMode: "damage", priorities: [] },
            { label: "reach hp=1", objectiveMode: "priority", priorities: [{ type: "reach", stat: "hp", value: 1 }, { type: "output" }] },
            { label: "maximize hp", objectiveMode: "priority", priorities: [{ type: "maximize", stat: "hp" }, { type: "output" }] },
        ]) {
            const req = { ...baseNoManual, settings: { ...baseNoManual.settings, objectiveMode: mode.objectiveMode, optimizationPriorities: mode.priorities } }
            const pruned = optimizeDriveDiscs(swingMaxCatalog, negStore, { ...req, settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true } })
            const unpruned = optimizeDriveDiscs(swingMaxCatalog, negStore, { ...req, settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: false } })
            const browser = await createDriveDiscOptimizerRuntime().optimizeDriveDiscsAsync(swingMaxCatalog, negStore, { ...req, settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true } })
            for (const [engine, res] of [["pruned", pruned], ["unpruned", unpruned], ["browser", browser]]) {
                assert.equal(res.results.length, 10, `29a swing_jazz max:950 (${mode.label}) [${engine}] returns 10`)
                assert.ok(Math.abs(res.results[0].score - 154244.13581648053) < 1e-2, `29a swing_jazz max:950 (${mode.label}) [${engine}] score=${res.results[0].score}`)
            }
            if (mode.objectiveMode === "damage") {
                assert.equal(pruned.metrics.prunedBySuperBound, 0, "29a swing_jazz max:950 damage prunedBySuperBound === 0")
            }
        }

        const swingNegFormulaSet = structuredClone(rawSwing)
        swingNegFormulaSet.fourPiece.teamBuff.effects = [structuredClone(negRuleBase)]
        const swingNegFormulaClean = assertSetValid(swingNegFormulaSet, "swing_jazz teamBuff neg formula")
        const swingNegFormulaCatalog = cloneCatalogWithSet(swingNegFormulaClean)
        for (const mode of [
            { label: "damage", objectiveMode: "damage", priorities: [] },
            { label: "reach hp=1", objectiveMode: "priority", priorities: [{ type: "reach", stat: "hp", value: 1 }, { type: "output" }] },
        ]) {
            const req = { ...baseNoManual, settings: { ...baseNoManual.settings, objectiveMode: mode.objectiveMode, optimizationPriorities: mode.priorities } }
            const pruned = optimizeDriveDiscs(swingNegFormulaCatalog, negStore, { ...req, settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true } })
            assert.equal(pruned.results.length, 10, `29a swing_jazz neg formula (${mode.label}) returns 10`)
            assert.ok(Math.abs(pruned.results[0].score - 131986.68476071133) < 1e-2, `29a swing_jazz neg formula score=${pruned.results[0].score}`)
        }

        const swingPosMinSet = structuredClone(rawSwing)
        swingPosMinSet.fourPiece.teamBuff.effects = [{
            id: "cond-pos",
            type: "fixed",
            stat: "atkFlat",
            mode: "flat",
            value: 300,
            requirement: { outOfCombatStat: { stat: "def", min: 950 } },
        }]
        const swingPosMinCatalog = cloneCatalogWithSet(assertSetValid(swingPosMinSet, "swing_jazz teamBuff min:950 positive"))
        assert.equal(
            createInCombatPanelCalculator(swingPosMinCatalog, baseNoManual).optimizerStatMetadata({
                candidateSetIds: ["zzz_wiki_1907", "yunkui_tales"],
            }).safeForSuperBound,
            true,
            "positive swing_jazz min:950 keeps safeForSuperBound=true",
        )

        // 29b. 2pc combat buff yunkui_tales max:950
        const yunkuiMaxSet = structuredClone(rawYunkui)
        yunkuiMaxSet.twoPiece.effects.push({
            id: "test-2pc",
            type: "fixed",
            stat: "dmgBonus",
            mode: "flat",
            value: 30,
            target: { kind: "skill", skillTargets: [{ kind: "skillType", skillType: "ultimate" }] },
            requirement: { outOfCombatStat: { stat: "def", max: 950 } },
        })
        const yunkuiMaxCatalog = cloneCatalogWithSet(assertSetValid(yunkuiMaxSet, "yunkui_tales 2pc max:950"))
        const yunkuiInput = { ...negInput, combatBuffs: { activeBuffIds: ["agent:robin.corePassive"] } }
        const yunkuiMeta = createInCombatPanelCalculator(yunkuiMaxCatalog, yunkuiInput).optimizerStatMetadata({
            candidateSetIds: ["zzz_wiki_1907", "yunkui_tales"],
        })
        assert.equal(yunkuiMeta.safeForSuperBound, false, "yunkui_tales 2pc max:950 disables safeForSuperBound")
        assert.equal(yunkuiMeta.strictMonotonic, false, "yunkui_tales 2pc max:950 disables strictMonotonic")
        for (const mode of [
            { label: "damage", objectiveMode: "damage", priorities: [] },
            { label: "reach hp=1", objectiveMode: "priority", priorities: [{ type: "reach", stat: "hp", value: 1 }, { type: "output" }] },
            { label: "maximize hp", objectiveMode: "priority", priorities: [{ type: "maximize", stat: "hp" }, { type: "output" }] },
        ]) {
            const req = { ...yunkuiInput, settings: { ...yunkuiInput.settings, objectiveMode: mode.objectiveMode, optimizationPriorities: mode.priorities } }
            const pruned = optimizeDriveDiscs(yunkuiMaxCatalog, negStore, { ...req, settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true } })
            const unpruned = optimizeDriveDiscs(yunkuiMaxCatalog, negStore, { ...req, settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: false } })
            const browser = await createDriveDiscOptimizerRuntime().optimizeDriveDiscsAsync(yunkuiMaxCatalog, negStore, { ...req, settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true } })
            for (const [engine, res] of [["pruned", pruned], ["unpruned", unpruned], ["browser", browser]]) {
                assert.equal(res.results.length, 10, `29b yunkui_tales 2pc max:950 (${mode.label}) [${engine}] returns 10`)
                assert.ok(Math.abs(res.results[0].score - 155555.73561083837) < 1e-2, `29b yunkui_tales 2pc max:950 (${mode.label}) [${engine}] score=${res.results[0].score}`)
            }
            if (mode.objectiveMode === "damage") {
                assert.equal(pruned.metrics.prunedBySuperBound, 0, "29b yunkui_tales 2pc max:950 damage prunedBySuperBound === 0")
            }
        }

        // 29c. P1-B buffModifiers addValue:-500 on positive x*0.01 & fixed rule + integer/clamp order boundary
        const robinWithModNeg = structuredClone(rawRobin)
        const posRule = structuredClone(negRuleBase)
        posRule.formula.expression = "x * 0.01"
        robinWithModNeg.combatBuffs.skillBuffs.push(
            {
                id: "test_cond_neg_formula",
                name: { zhCN: "条件公式正基础测试" },
                description: { zhCN: "防御力达到950时触发条件公式测试。" },
                sourceSkillRef: { agentSkillId: "robin", categoryId: "special", moveId: "special_all_sing_with_me" },
                scope: "inCombat",
                defaultChecked: false,
                effects: [posRule],
                buffModifiers: [],
            },
            {
                id: "modifier",
                name: { zhCN: "负修饰器测试" },
                description: { zhCN: "对测试条件公式追加负值修正。" },
                sourceSkillRef: { agentSkillId: "robin", categoryId: "special", moveId: "special_all_sing_with_me" },
                scope: "inCombat",
                defaultChecked: false,
                effects: [],
                buffModifiers: [{
                    id: "test-change",
                    operation: "addValue",
                    targetBuffIds: ["agent:robin.skill.test_cond_neg_formula"],
                    targetEffectIds: ["cond-hp-to-atk-neg"],
                    value: -500,
                }],
            },
        )
        const cleanedModRobin = cleanMaintenanceItem("agents", robinWithModNeg)
        assert.deepEqual(validateMaintenanceItem("agents", cleanedModRobin, maintenanceCtx), { ok: true, errors: [] }, "modified Robin validates cleanly")
        const modCatalog = {
            ...catalog,
            agents: catalog.agents.map(a => (a.id === "robin" ? cleanedModRobin : a)),
            agentsMap: new Map(catalog.agentsMap).set("robin", cleanedModRobin),
        }
        const modReq = {
            ...baseInput,
            combatBuffs: {
                activeBuffIds: ["agent:robin.corePassive", "agent:robin.skill.test_cond_neg_formula", "agent:robin.skill.modifier"],
            },
            settings: { ...baseInput.settings, fourPieceSetIds: ["zzz_wiki_1907"], twoPieceSetIds: ["yunkui_tales"], minimums: {} },
        }
        assert.equal(createInCombatPanelCalculator(modCatalog, modReq).optimizerStatMetadata().safeForSuperBound, false, "buffModifier addValue:-500 disables safeForSuperBound")
        for (const mode of [
            { label: "damage", objectiveMode: "damage", priorities: [] },
            { label: "reach hp=1", objectiveMode: "priority", priorities: [{ type: "reach", stat: "hp", value: 1 }, { type: "output" }] },
        ]) {
            const req = { ...modReq, settings: { ...modReq.settings, objectiveMode: mode.objectiveMode, optimizationPriorities: mode.priorities } }
            const pruned = optimizeDriveDiscs(modCatalog, negStore, { ...req, settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true } })
            assert.equal(pruned.results.length, 10, `29c buffModifier neg (${mode.label}) returns 10`)
            assert.ok(Math.abs(pruned.results[0].score - 131986.68476071133) < 1e-2, `29c buffModifier neg score=${pruned.results[0].score}`)
            if (mode.objectiveMode === "damage") {
                assert.equal(pruned.metrics.prunedBySuperBound, 0, "29c buffModifier neg damage prunedBySuperBound === 0")
            }
        }

        const robinWithFixedMod = structuredClone(rawRobin)
        robinWithFixedMod.combatBuffs.skillBuffs.push(
            {
                id: "test_fixed_pos",
                name: { zhCN: "固定正基础测试" },
                description: { zhCN: "固定增益测试。" },
                sourceSkillRef: { agentSkillId: "robin", categoryId: "special", moveId: "special_all_sing_with_me" },
                scope: "inCombat",
                defaultChecked: false,
                effects: [{ id: "fixed-pos-rule", type: "fixed", stat: "atkFlat", mode: "flat", value: 100 }],
                buffModifiers: [],
            },
            {
                id: "modifier_fixed",
                name: { zhCN: "固定负修饰器测试" },
                description: { zhCN: "对固定增益追加负值修正。" },
                sourceSkillRef: { agentSkillId: "robin", categoryId: "special", moveId: "special_all_sing_with_me" },
                scope: "inCombat",
                defaultChecked: false,
                effects: [],
                buffModifiers: [{
                    id: "test-fixed-change",
                    operation: "addValue",
                    targetBuffIds: ["agent:robin.skill.test_fixed_pos"],
                    targetEffectIds: ["fixed-pos-rule"],
                    value: -500,
                }],
            },
        )
        const fixedModCatalog = {
            ...catalog,
            agents: catalog.agents.map(a => (a.id === "robin" ? robinWithFixedMod : a)),
            agentsMap: new Map(catalog.agentsMap).set("robin", robinWithFixedMod),
        }
        assert.equal(
            createInCombatPanelCalculator(fixedModCatalog, {
                ...baseInput,
                combatBuffs: { activeBuffIds: ["agent:robin.corePassive", "agent:robin.skill.test_fixed_pos", "agent:robin.skill.modifier_fixed"] },
            }).optimizerStatMetadata().safeForSuperBound,
            false,
            "fixed rule + addValue:-500 modifier disables safeForSuperBound",
        )

        const intOrderInput = structuredClone(negInput)
        intOrderInput.combatBuffs.manualEffects[0].effects[0].source = {
            kind: "outOfCombatStat",
            stat: "hp",
            unit: "storedValue",
            variable: "x",
            integer: true,
            min: 22000.6,
        }
        intOrderInput.combatBuffs.manualEffects[0].effects[0].formula.expression = "(x - 22001) * 500"
        assert.equal(createInCombatPanelCalculator(catalog, intOrderInput).optimizerStatMetadata().safeForSuperBound, false, "integer:true min:22000.6 order boundary disables safeForSuperBound")
        const intOrderPruned = optimizeDriveDiscs(catalog, negStore, { ...intOrderInput, settings: { ...intOrderInput.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true } })
        const intOrderUnpruned = optimizeDriveDiscs(catalog, negStore, { ...intOrderInput, settings: { ...intOrderInput.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: false } })
        assert.equal(intOrderPruned.results.length, 10, "integer/clamp order boundary pruned returns 10")
        assertSigClose(sigOf(intOrderPruned), sigOf(intOrderUnpruned), "integer/clamp order boundary pruned === unpruned")

        // 29d. Multi-event bruteForceTop10 check (totalFinalDamage) on Nicole and Kafka with native teammate swing_jazz
        for (const agentId of ["nicole", "kafka"]) {
            const ag = catalog.agentsMap.get(agentId)
            const set4 = (Array.isArray(ag.preferredDriveDiscs?.defaultSetIds) ? ag.preferredDriveDiscs.defaultSetIds[0] : ag.preferredDriveDiscs?.defaultSetId) ?? "swing_jazz"
            const multiStore = characterStore(1, set4)
            const multiInputBase = characterInput(catalog, agentId, 0)
            const fallbackWEngineId = catalog.wEngines.find(w => w.specialty === ag.specialty)?.id ?? catalog.wEngines[0].id
            const recPriorities = recommendedPrioritiesForAgent(ag)
            const objMode = recPriorities.some(rule => rule.type !== "output") ? "priority" : "damage"
            const multiInput = {
                ...multiInputBase,
                wEngineId: multiInputBase.wEngineId || fallbackWEngineId,
                damage: ag.defaultCalculationConfig ? structuredClone(ag.defaultCalculationConfig) : multiInputBase.damage,
                combatBuffs: {
                    ...(multiInputBase.combatBuffs ?? {}),
                    teammateDriveDiscSetIds: ["swing_jazz"],
                },
                settings: {
                    ...(multiInputBase.settings ?? {}),
                    fourPieceSetIds: [set4],
                    twoPieceSetIds: ["hormone_punk"],
                    mainStatLimits: { "4": [], "5": [], "6": [] },
                    minimums: {},
                    objectiveMode: objMode,
                    optimizationPriorities: objMode === "priority" ? recPriorities : [],
                },
            }
            const bf = bruteForceTop10(multiStore, multiInput)
            const pruned = optimizeDriveDiscs(catalog, multiStore, { ...multiInput, settings: { ...multiInput.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true } })
            const unpruned = optimizeDriveDiscs(catalog, multiStore, { ...multiInput, settings: { ...multiInput.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: false } })
            assertSigClose(sigOf(pruned), bfSig(bf.top10), `29d multi-event ${agentId} pruned === bruteForceTop10`)
            assertSigClose(sigOf(unpruned), bfSig(bf.top10), `29d multi-event ${agentId} unpruned === bruteForceTop10`)
        }

        // 30. Review sm-748aba58170c4c30 regressions:
        //     30a: P1-A1 in-combat storedPercent formula + addValue:-0.5 (calc-unit /100 before add)
        //          plus initial-mastery release formula & ordinary non-deferred out-of-combat formula controls
        //     30b: P1-A2 zero-stack activation (activationStacks:0, defaultStacks:0, value:-300)
        //     30c: P1-A3 same-Buff stackGroup sync via normalizeEffectRuntimeInput
        //     30d: P1-B dense 2pc combat buff runtimeInput (N=10, 15, 64)
        const cloneCatalogWithRobin = (robinObj) => ({
            ...catalog,
            agents: catalog.agents.map(a => (a.id === "robin" ? robinObj : a)),
            agentsMap: new Map(catalog.agentsMap).set("robin", robinObj),
        })
        const assertRobinValid = (robinObj, label) => {
            const cleaned = cleanMaintenanceItem("agents", structuredClone(robinObj))
            const validation = validateMaintenanceItem("agents", cleaned, maintenanceCtx)
            assert.deepEqual(validation, { ok: true, errors: [] }, `${label} passes clean & validate`)
            return cleaned
        }
        const threeCondModes = [
            { label: "damage", objectiveMode: "damage", priorities: [] },
            { label: "reach hp=1", objectiveMode: "priority", priorities: [{ type: "reach", stat: "hp", value: 1 }, { type: "output" }] },
            { label: "maximize hp", objectiveMode: "priority", priorities: [{ type: "maximize", stat: "hp" }, { type: "output" }] },
        ]
        const def950Req = { outOfCombatStat: { stat: "def", min: 950 } }
        const makeSkillBuff = (id, name, effects, buffModifiers = []) => ({
            id,
            name: { zhCN: name },
            description: { zhCN: `${name}回归测试。` },
            sourceSkillRef: { agentSkillId: "robin", categoryId: "special", moveId: "special_all_sing_with_me" },
            scope: "inCombat",
            defaultChecked: false,
            effects,
            buffModifiers,
        })

        // 30a. A1: storedPercent in-combat formula 10 + x * 0.01 with addValue:-0.5
        {
            const a1Rule = {
                id: "cond-hp-to-atk-neg",
                type: "formula",
                scope: "inCombat",
                stat: "dmgBonus",
                mode: "flat",
                target: { kind: "default" },
                source: { kind: "inCombatStat", stat: "critRate", unit: "storedPercent", variable: "x", label: { zhCN: "局内暴击率" } },
                formula: { expression: "10 + x * 0.01", valueUnit: "storedPercent" },
                requirement: structuredClone(def950Req),
            }
            const buildA1Scenario = (addValue) => {
                const r = structuredClone(rawRobin)
                r.combatBuffs.skillBuffs.push(makeSkillBuff("test_cond_neg_formula", "百分比修饰测试", [structuredClone(a1Rule)]))
                const activeIds = ["agent:robin.corePassive", "agent:robin.skill.test_cond_neg_formula"]
                if (addValue !== null) {
                    r.combatBuffs.skillBuffs.push(makeSkillBuff("modifier", "负修正器", [], [{
                        id: "test-change",
                        operation: "addValue",
                        targetBuffIds: ["agent:robin.skill.test_cond_neg_formula"],
                        targetEffectIds: ["cond-hp-to-atk-neg"],
                        value: addValue,
                    }]))
                    activeIds.push("agent:robin.skill.modifier")
                }
                const cleanR = assertRobinValid(r, `30a A1 addValue=${addValue}`)
                const cat = cloneCatalogWithRobin(cleanR)
                const req = {
                    ...baseInput,
                    combatBuffs: { activeBuffIds: activeIds },
                    settings: { ...baseInput.settings, fourPieceSetIds: ["zzz_wiki_1907"], twoPieceSetIds: ["yunkui_tales"], minimums: {} },
                }
                return { cat, req }
            }
            const a1Neg = buildA1Scenario(-0.5)
            assert.equal(createInCombatPanelCalculator(a1Neg.cat, a1Neg.req).optimizerStatMetadata().safeForSuperBound, false, "30a A1 addValue=-0.5 disables safeForSuperBound")
            for (const mode of threeCondModes) {
                const req = { ...a1Neg.req, settings: { ...a1Neg.req.settings, objectiveMode: mode.objectiveMode, optimizationPriorities: mode.priorities } }
                const legacy = optimizeDriveDiscs(a1Neg.cat, negStore, { ...req, settings: { ...req.settings, algorithm: "exact-legacy", enableUpperBoundPruning: false } })
                const pruned = optimizeDriveDiscs(a1Neg.cat, negStore, { ...req, settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true } })
                const unpruned = optimizeDriveDiscs(a1Neg.cat, negStore, { ...req, settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: false } })
                const browser = await createDriveDiscOptimizerRuntime().optimizeDriveDiscsAsync(a1Neg.cat, negStore, { ...req, settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true } })
                for (const [engine, res] of [["legacy", legacy], ["pruned", pruned], ["unpruned", unpruned], ["browser", browser]]) {
                    assert.equal(res.results.length, 10, `30a A1 (${mode.label}) [${engine}] returns 10`)
                    assert.ok(Math.abs(res.results[0].score - 131986.68476071133) < 1e-2, `30a A1 (${mode.label}) [${engine}] score=${res.results[0].score}`)
                }
                if (mode.objectiveMode === "damage") assert.equal(pruned.metrics.prunedBySuperBound, 0, "30a A1 damage prunedBySuperBound === 0")
            }
            for (const okAdd of [null, -0.05]) {
                const okCase = buildA1Scenario(okAdd)
                assert.equal(createInCombatPanelCalculator(okCase.cat, okCase.req).optimizerStatMetadata().safeForSuperBound, true, `30a A1 control addValue=${okAdd} stays safeForSuperBound=true`)
                const p = optimizeDriveDiscs(okCase.cat, negStore, { ...okCase.req, settings: { ...okCase.req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true } })
                const u = optimizeDriveDiscs(okCase.cat, negStore, { ...okCase.req, settings: { ...okCase.req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: false } })
                assertSigClose(sigOf(p), sigOf(u), `30a A1 control addValue=${okAdd} pruned === unpruned`)
            }

            // Initial-mastery deferred release formula (always /100) vs ordinary non-deferred out-of-combat formula (raw unit before toCalcValue)
            const rRelease = structuredClone(rawRobin)
            rRelease.combatBuffs.skillBuffs.push(
                makeSkillBuff("test_rel_mod", "初始掌控异放公式测试", [{
                    id: "rel-dmg-rule",
                    type: "formula",
                    scope: "inCombat",
                    stat: "anomalyDamageBonus",
                    mode: "flat",
                    target: { kind: "anomaly", settlementTypes: ["attribute", "turbulence", "release"] },
                    source: { kind: "outOfCombatStat", stat: "anomalyMastery", unit: "storedValue", variable: "x", label: { zhCN: "初始异常掌控" } },
                    formula: { expression: "max(floor(x) - 150, 0) * 0.35", valueUnit: "storedPercent" },
                    requirement: structuredClone(def950Req),
                }]),
                makeSkillBuff("modifier_rel", "异放负修正", [], [{
                    id: "rel-add-neg",
                    operation: "addValue",
                    targetBuffIds: ["agent:robin.skill.test_rel_mod"],
                    targetEffectIds: ["rel-dmg-rule"],
                    value: -0.1,
                }]),
            )
            const relCat = cloneCatalogWithRobin(rRelease)
            assert.equal(
                createInCombatPanelCalculator(relCat, {
                    ...baseInput,
                    combatBuffs: { activeBuffIds: ["agent:robin.corePassive", "agent:robin.skill.test_rel_mod", "agent:robin.skill.modifier_rel"] },
                }).optimizerStatMetadata().safeForSuperBound,
                false,
                "30a initial-mastery deferred release formula + addValue:-0.1 disables safeForSuperBound",
            )
            const buildOocControl = (addValue) => {
                const rOoc = structuredClone(rawRobin)
                rOoc.combatBuffs.skillBuffs.push(
                    makeSkillBuff("test_ooc_pct", "普通局外百分比公式测试", [{
                        id: "ooc-pct-rule",
                        type: "formula",
                        scope: "inCombat",
                        stat: "dmgBonus",
                        mode: "flat",
                        target: { kind: "default" },
                        source: { kind: "outOfCombatStat", stat: "hp", unit: "storedValue", variable: "x", label: { zhCN: "初始最大生命值" } },
                        formula: { expression: "10 + x * 0.01", valueUnit: "storedPercent" },
                        requirement: structuredClone(def950Req),
                    }]),
                    makeSkillBuff("modifier_ooc", "局外百分比修正", [], [{
                        id: "ooc-add",
                        operation: "addValue",
                        targetBuffIds: ["agent:robin.skill.test_ooc_pct"],
                        targetEffectIds: ["ooc-pct-rule"],
                        value: addValue,
                    }]),
                )
                return createInCombatPanelCalculator(cloneCatalogWithRobin(rOoc), {
                    ...baseInput,
                    combatBuffs: { activeBuffIds: ["agent:robin.corePassive", "agent:robin.skill.test_ooc_pct", "agent:robin.skill.modifier_ooc"] },
                }).optimizerStatMetadata().safeForSuperBound
            }
            assert.equal(buildOocControl(-5), true, "30a ordinary non-deferred out-of-combat storedPercent (10 - 5 >= 0) stays safeForSuperBound=true")
            assert.equal(buildOocControl(-15), false, "30a ordinary non-deferred out-of-combat storedPercent (10 - 15 < 0) disables safeForSuperBound")
        }

        // 30b. A2: zero-stack activation (activationStacks:0, defaultStacks:0, value:-300)
        {
            const a2Rule = {
                id: "stack-penalty",
                type: "stacked",
                stat: "atkFlat",
                mode: "flat",
                value: -300,
                defaultStacks: 0,
                activationStacks: 0,
                maxStacks: 5,
                requirement: structuredClone(def950Req),
            }
            const rA2 = structuredClone(rawRobin)
            rA2.combatBuffs.skillBuffs.push(makeSkillBuff("test_cond_neg_formula", "零层激活负收益测试", [structuredClone(a2Rule)]))
            const a2Cat = cloneCatalogWithRobin(assertRobinValid(rA2, "30b A2 skillBuff"))
            const a2SkillReq = {
                ...baseInput,
                combatBuffs: { activeBuffIds: ["agent:robin.corePassive", "agent:robin.skill.test_cond_neg_formula"] },
                settings: { ...baseInput.settings, fourPieceSetIds: ["zzz_wiki_1907"], twoPieceSetIds: ["yunkui_tales"], minimums: {} },
            }
            const a2ManualReq = {
                ...baseInput,
                combatBuffs: {
                    activeBuffIds: ["agent:robin.corePassive"],
                    manualEffects: [{ id: "manual-a2", name: { zhCN: "零层负收益" }, scope: "inCombat", effects: [structuredClone(a2Rule)] }],
                },
                settings: { ...baseInput.settings, fourPieceSetIds: ["zzz_wiki_1907"], twoPieceSetIds: ["yunkui_tales"], minimums: {} },
            }
            for (const [label, cat, baseReq] of [["skillBuff", a2Cat, a2SkillReq], ["manualEffect", catalog, a2ManualReq]]) {
                assert.equal(createInCombatPanelCalculator(cat, baseReq).optimizerStatMetadata().safeForSuperBound, false, `30b A2 ${label} disables safeForSuperBound`)
                for (const mode of threeCondModes) {
                    const req = { ...baseReq, settings: { ...baseReq.settings, objectiveMode: mode.objectiveMode, optimizationPriorities: mode.priorities } }
                    const legacy = optimizeDriveDiscs(cat, negStore, { ...req, settings: { ...req.settings, algorithm: "exact-legacy", enableUpperBoundPruning: false } })
                    const pruned = optimizeDriveDiscs(cat, negStore, { ...req, settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true } })
                    const browser = await createDriveDiscOptimizerRuntime().optimizeDriveDiscsAsync(cat, negStore, { ...req, settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true } })
                    for (const [engine, res] of [["legacy", legacy], ["pruned", pruned], ["browser", browser]]) {
                        assert.equal(res.results.length, 10, `30b A2 ${label} (${mode.label}) [${engine}] returns 10`)
                        assert.ok(Math.abs(res.results[0].score - 131986.68476071133) < 1e-2, `30b A2 ${label} (${mode.label}) [${engine}] score=${res.results[0].score}`)
                    }
                    if (mode.objectiveMode === "damage") assert.equal(pruned.metrics.prunedBySuperBound, 0, `30b A2 ${label} damage prunedBySuperBound === 0`)
                }
            }
            for (const [ctrlLabel, patch] of [["activationStacks:1", { activationStacks: 1 }], ["value:300", { value: 300 }]]) {
                const ctrlReq = structuredClone(a2ManualReq)
                Object.assign(ctrlReq.combatBuffs.manualEffects[0].effects[0], patch)
                assert.equal(createInCombatPanelCalculator(catalog, ctrlReq).optimizerStatMetadata().safeForSuperBound, true, `30b A2 control ${ctrlLabel} stays safeForSuperBound=true`)
                const p = optimizeDriveDiscs(catalog, negStore, { ...ctrlReq, settings: { ...ctrlReq.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true } })
                const u = optimizeDriveDiscs(catalog, negStore, { ...ctrlReq, settings: { ...ctrlReq.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: false } })
                assertSigClose(sigOf(p), sigOf(u), `30b A2 control ${ctrlLabel} pruned === unpruned`)
            }
        }

        // 30c. A3: same-Buff stackGroup sync via normalizeEffectRuntimeInput
        {
            const a3Rules = [
                { id: "group-one", type: "stacked", mode: "flat", stackGroup: "g", defaultStacks: 0, maxStacks: 5, stat: "hpFlat", valuePerStack: 5 },
                { id: "group-two", type: "stacked", mode: "flat", stackGroup: "g", defaultStacks: 0, maxStacks: 5, stat: "atkFlat", valuePerStack: -300, requirement: structuredClone(def950Req) },
            ]
            const a3Runtime = { effects: { "group-one": { stacks: 1 } } }
            const rA3 = structuredClone(rawRobin)
            rA3.combatBuffs.skillBuffs.push(makeSkillBuff("test_cond_neg_formula", "同组共享层数测试", structuredClone(a3Rules)))
            const a3Cat = cloneCatalogWithRobin(assertRobinValid(rA3, "30c A3 skillBuff"))
            const a3SkillReq = {
                ...baseInput,
                combatBuffs: {
                    activeBuffIds: ["agent:robin.corePassive", "agent:robin.skill.test_cond_neg_formula"],
                    runtimeInputs: { "agent:robin.skill.test_cond_neg_formula": structuredClone(a3Runtime) },
                },
                settings: { ...baseInput.settings, fourPieceSetIds: ["zzz_wiki_1907"], twoPieceSetIds: ["yunkui_tales"], minimums: {} },
            }
            const a3ManualReq = {
                ...baseInput,
                combatBuffs: {
                    activeBuffIds: ["agent:robin.corePassive"],
                    manualEffects: [{
                        id: "manual-a3",
                        name: { zhCN: "同组共享层数" },
                        scope: "inCombat",
                        runtimeInput: structuredClone(a3Runtime),
                        effects: structuredClone(a3Rules),
                    }],
                },
                settings: { ...baseInput.settings, fourPieceSetIds: ["zzz_wiki_1907"], twoPieceSetIds: ["yunkui_tales"], minimums: {} },
            }
            for (const [label, cat, baseReq] of [["skillBuff", a3Cat, a3SkillReq], ["manualEffect", catalog, a3ManualReq]]) {
                assert.equal(createInCombatPanelCalculator(cat, baseReq).optimizerStatMetadata().safeForSuperBound, false, `30c A3 ${label} disables safeForSuperBound`)
                for (const mode of threeCondModes) {
                    const req = { ...baseReq, settings: { ...baseReq.settings, objectiveMode: mode.objectiveMode, optimizationPriorities: mode.priorities } }
                    const legacy = optimizeDriveDiscs(cat, negStore, { ...req, settings: { ...req.settings, algorithm: "exact-legacy", enableUpperBoundPruning: false } })
                    const pruned = optimizeDriveDiscs(cat, negStore, { ...req, settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true } })
                    const browser = await createDriveDiscOptimizerRuntime().optimizeDriveDiscsAsync(cat, negStore, { ...req, settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true } })
                    for (const [engine, res] of [["legacy", legacy], ["pruned", pruned], ["browser", browser]]) {
                        assert.equal(res.results.length, 10, `30c A3 ${label} (${mode.label}) [${engine}] returns 10`)
                        assert.ok(Math.abs(res.results[0].score - 131986.68476071133) < 1e-2, `30c A3 ${label} (${mode.label}) [${engine}] score=${res.results[0].score}`)
                    }
                    if (mode.objectiveMode === "damage") assert.equal(pruned.metrics.prunedBySuperBound, 0, `30c A3 ${label} damage prunedBySuperBound === 0`)
                }
            }
        }

        // 30d. P1-B: dense 2pc combat buff runtimeInput (N=10, 15, 64)
        {
            const make2pcStore = (nLow) => {
                const nonS1 = negStore.driveDiscs.filter(d => d.partition !== 1).map(d => structuredClone(d))
                const lowBase = negStore.driveDiscs.find(d => d.id === "neg-s1-0")
                const hiBase = negStore.driveDiscs.find(d => d.id === "neg-s1-highdef")
                const discs = [...nonS1]
                for (let i = 0; i < nLow; i += 1) {
                    const copy = structuredClone(lowBase)
                    copy.id = `p1b-low-${nLow}-${i}`
                    copy.source = { ...(copy.source ?? { type: "manual" }), sequence: i + 1 }
                    discs.push(copy)
                }
                for (let i = 0; i < 10; i += 1) {
                    const copy = structuredClone(hiBase)
                    copy.id = `p1b-hi-${nLow}-${i}`
                    copy.subStats = copy.subStats.map(s => (s.stat === "critRate" ? { ...s, value: 2.4 } : s))
                    copy.source = { ...(copy.source ?? { type: "manual" }), sequence: nLow + i + 1 }
                    discs.push(copy)
                }
                return makeStore(discs)
            }
            const makeYunkui2pcCatalog = (defaultStacks = 0) => {
                const setObj = structuredClone(rawYunkui)
                setObj.twoPiece.effects.push({
                    id: "two-ult",
                    type: "stacked",
                    stat: "dmgBonus",
                    mode: "flat",
                    defaultStacks,
                    maxStacks: 2,
                    valuePerStack: 30,
                    target: { kind: "skill", skillTargets: [{ kind: "skillType", skillType: "ultimate" }] },
                    requirement: structuredClone(def950Req),
                })
                return cloneCatalogWithSet(assertSetValid(setObj, `30d yunkui 2pc defaultStacks=${defaultStacks}`))
            }
            const p1bCat = makeYunkui2pcCatalog(0)
            const p1bReqBase = {
                ...baseInput,
                combatBuffs: {
                    activeBuffIds: ["agent:robin.corePassive"],
                    runtimeInputs: { "driveDisc2pc:yunkui_tales": { effects: { "two-ult": { stacks: 1 } } } },
                },
                settings: { ...baseInput.settings, fourPieceSetIds: ["zzz_wiki_1907"], twoPieceSetIds: ["yunkui_tales"], minimums: {} },
            }
            for (const nLow of [10, 15, 64]) {
                const store = make2pcStore(nLow)
                for (const mode of threeCondModes.slice(0, 2)) {
                    const req = { ...p1bReqBase, settings: { ...p1bReqBase.settings, objectiveMode: mode.objectiveMode, optimizationPriorities: mode.priorities } }
                    const legacy = optimizeDriveDiscs(p1bCat, store, { ...req, settings: { ...req.settings, algorithm: "exact-legacy", enableUpperBoundPruning: false } })
                    const pruned = optimizeDriveDiscs(p1bCat, store, { ...req, settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true } })
                    const unpruned = optimizeDriveDiscs(p1bCat, store, { ...req, settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: false } })
                    const browser = await createDriveDiscOptimizerRuntime().optimizeDriveDiscsAsync(p1bCat, store, { ...req, settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true } })
                    for (const [engine, res] of [["legacy", legacy], ["pruned", pruned], ["unpruned", unpruned], ["browser", browser]]) {
                        assert.equal(res.results.length, 10, `30d P1-B N=${nLow} (${mode.label}) [${engine}] returns 10`)
                        assert.ok(res.results.every(r => r.driveDiscIdsBySlot["1"].startsWith(`p1b-hi-${nLow}-`)), `30d P1-B N=${nLow} (${mode.label}) [${engine}] selects all high-DEF`)
                        assert.ok(Math.abs(res.results[0].score - 152807.417575) < 1e-2, `30d P1-B N=${nLow} (${mode.label}) [${engine}] score=${res.results[0].score}`)
                    }
                }
            }
            // Controls: defaultStacks=1 aligned, or omitting runtimeInputs
            const ctrlStore = make2pcStore(64)
            const alignedCat = makeYunkui2pcCatalog(1)
            for (const [ctrlLabel, cat, req] of [
                ["defaultStacks:1", alignedCat, p1bReqBase],
                ["no runtimeInputs", p1bCat, { ...p1bReqBase, combatBuffs: { activeBuffIds: ["agent:robin.corePassive"] } }],
            ]) {
                const p = optimizeDriveDiscs(cat, ctrlStore, { ...req, settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: true } })
                const u = optimizeDriveDiscs(cat, ctrlStore, { ...req, settings: { ...req.settings, algorithm: "exact-super-bound", enableUpperBoundPruning: false } })
                assertSigClose(sigOf(p), sigOf(u), `30d P1-B control ${ctrlLabel} pruned === unpruned`)
            }
        }
    }
}

// ST08: solveRuleCapThreshold unified source bounds (single-sided min/max, null, explicit 0, illegal bounds, storedPercent vs decimal, integer)
{
    const makeCapAgent = (mechId, source, expression, selfConsumed = false) => {
        const base = JSON.parse(JSON.stringify(catalog.agentsMap.get("qianxia")))
        base.combatBuffs.sharedMechanisms.push({
            id: mechId,
            name: { zhCN: mechId },
            effects: [{
                id: `${mechId}_eff`,
                type: "formula",
                stat: "atkFlat",
                source: {
                    kind: "outOfCombatStat",
                    unit: "storedValue",
                    variable: "x",
                    label: { zhCN: "来源" },
                    ...source,
                },
                formula: { expression, parameters: {} },
            }],
        })
        if (selfConsumed) {
            base.combatBuffs.skillBuffs = base.combatBuffs.skillBuffs ?? []
            base.combatBuffs.skillBuffs.push({
                id: `${mechId}_self_consumer`,
                name: { zhCN: mechId },
                description: { zhCN: "self" },
                defaultChecked: true,
                sourceSkillRef: { agentSkillId: base.id, categoryId: "special" },
                mechanismRef: { mechanismId: mechId, beneficiary: "self" },
            })
        }
        return base
    }
    const solveCap = (agent, mechId, stat) => resolveMechanismCapTarget(
        agent,
        { kind: "mechanismCap", mechanismId: mechId },
        { stat, coreSkillLevel: "F" },
    )
    // Single-sided max=10000 reachable exactly at 10000 (team-only)
    assert.equal(solveCap(makeCapAgent("cap_max_ok", { stat: "hp", max: 10000 }, "clamp(x * 0.02, 0, 200)"), "cap_max_ok", "hp")?.value, 10000)
    // Single-sided max=10000 unreachable when cap requires 15000 (team-only)
    assert.equal(solveCap(makeCapAgent("cap_max_no", { stat: "hp", max: 10000 }, "clamp(x * 0.02, 0, 300)"), "cap_max_no", "hp"), null)
    // Self-consumed strips teammate-only max=10000 so cap requiring 15000 IS solvable
    assert.equal(solveCap(makeCapAgent("cap_self_strip", { stat: "hp", max: 10000 }, "clamp(x * 0.02, 0, 300)", true), "cap_self_strip", "hp")?.value, 15000)
    // Single-sided min=100 with max=null must NOT coerce max=null to 0
    assert.equal(solveCap(makeCapAgent("cap_min_null_max", { stat: "hp", min: 100, max: null }, "clamp(x * 0.02, 0, 200)"), "cap_min_null_max", "hp")?.value, 10000)
    // Explicit max=0 makes cap unreachable
    assert.equal(solveCap(makeCapAgent("cap_max_zero", { stat: "hp", max: 0 }, "clamp(x * 0.02, 0, 200)"), "cap_max_zero", "hp"), null)
    // Explicit min=0 with max=null solves cleanly
    assert.equal(solveCap(makeCapAgent("cap_min_zero", { stat: "hp", min: 0, max: null }, "clamp(x * 0.02, 0, 200)"), "cap_min_zero", "hp")?.value, 10000)
    // Illegal bounds rejected (NaN/Infinity strings survive JSON clone in sharedMechanism projection)
    for (const bad of [true, false, [], [100], {}, "NaN", "Infinity", "-Infinity", "abc"]) {
        assert.equal(solveCap(makeCapAgent("cap_bad", { stat: "hp", max: bad }, "clamp(x * 0.02, 0, 200)"), "cap_bad", "hp"), null, `reject bad max=${JSON.stringify(bad)}`)
    }
    assert.equal(solveCap(makeCapAgent("cap_inverted", { stat: "hp", min: 20000, max: 10000 }, "clamp(x * 0.02, 0, 200)"), "cap_inverted", "hp"), null)
    // storedPercent vs decimal percent unit consistency
    assert.equal(solveCap(makeCapAgent("cap_pct_stored", { stat: "penRatio", unit: "storedPercent", max: 72 }, "clamp(x * 0.5, 0, 36)"), "cap_pct_stored", "penRatio")?.value, 72)
    assert.equal(solveCap(makeCapAgent("cap_pct_decimal", { stat: "penRatio", unit: "storedValue", max: 0.72 }, "clamp(x * 50, 0, 36)"), "cap_pct_decimal", "penRatio")?.value, 72)
    // integer: true with min: null
    assert.equal(solveCap(makeCapAgent("cap_int_null_min", { stat: "energyRegen", min: null, integer: true }, "clamp(x, 0, 2)"), "cap_int_null_min", "energyRegen")?.value, 1.5)

    // Real catalog Rina manual penetration source: UI percent points stay 72 / 0.72 (must NOT scale x100 to 7200 / 72).
    // Only outOfCombatStat percent sources without unit="storedPercent" solve in decimal space and scale x100.
    const rinaCatalogCap = resolveMechanismCapTarget(
        rina,
        { kind: "mechanismCap", mechanismId: "core_pen_ratio_to_others" },
        { stat: "penRatio", coreSkillLevel: "F" },
    )
    assert.equal(rinaCatalogCap?.value, 72, "rina manual core_pen_ratio_to_others solves to 72 (not 7200)")
    assert.equal(rinaCatalogCap?.capValue, 30, "rina manual core_pen_ratio_to_others capValue is 30")
    const rinaCatalogPriorities = resolveOptimizationPriorities(
        [
            { type: "reach", stat: "penRatio", targetSource: { kind: "mechanismCap", mechanismId: "core_pen_ratio_to_others" } },
            { type: "output" },
        ],
        { agent: rina, coreSkillLevel: "F" },
    )
    assert.equal(rinaCatalogPriorities[0]?.value, 72, "rina manual priority value is 72")
    assert.equal(rinaCatalogPriorities[0]?.targetValue, 0.72, "rina manual priority targetValue is 0.72")
    // Candidate without explicit stat must NOT infer input stat from output rule.stat.
    assert.equal(
        resolveMechanismCapTarget(rina, { kind: "mechanismCap", mechanismId: "core_pen_ratio_to_others" }, { coreSkillLevel: "F" }),
        null,
        "manual mechanism without expected stat must not guess input stat from output penRatio",
    )
    assert.equal(
        listMechanismCapCandidates(rina, { coreSkillLevel: "F" }).some(c => c.mechanismId === "core_pen_ratio_to_others"),
        false,
        "listMechanismCapCandidates must not infer manual penRatio mechanism without source stat",
    )
}

console.log("optimizer-objectives.test.js EXTRA SUITE PASSED (1.92005 ER + 24 fuzz + P1/P2-1/P2-2 + 44-combo seed cutoff + 44/66 HP & 9/10/11 ATK hard/no-min + suffixTopK + yixuan sheerForce + step thresholds + Evelyn/Promeia/Thorned fallback + non-monotone cap guard + negative conditional formula guard + set effects & buffModifiers guard + multi-event bruteForce + A1/A2/A3/P1-B guards)")

// 18. R07 compatibility: priority units, unknown mechanismCap sources, and hard-minimum units
{
    // Handwritten unit table: [0, 0.1, 0.72, 1, 72, 1.92005] in UI percent points ("percent") vs legacy unmarked ratio ("ratio").
    const unitInputs = [0, 0.1, 0.72, 1, 72, 1.92005]
    const unitExpectations = [
        ["penRatio", "percent", [null, 0.001, 0.0072, 0.01, 0.72, 0.0192005]],
        ["penRatio", "ratio", [null, 0.1, 0.72, 1, 0.72, 0.0192005]],
        ["energyRegen", "percent", [null, 0.1, 0.72, 1, 72, 1.92005]],
        ["energyRegen", "ratio", [null, 0.1, 0.72, 1, 72, 1.92005]],
    ]
    for (const [stat, unit, expectedValues] of unitExpectations) {
        assert.deepEqual(unitInputs.map(value => normalizePriorityTargetValue(stat, value, unit)), expectedValues)
    }
    for (const empty of [null, undefined, ""]) {
        assert.equal(normalizePriorityTargetValue("penRatio", empty, "percent"), null)
        assert.equal(normalizePriorityTargetValue("energyRegen", empty, "ratio"), null)
    }
    assert.equal(normalizePriorityTargetValue("penRatio", 1), 0.01, "priority target defaults to percent unit")

    const penOneRule = [{ type: "reach", stat: "penRatio", value: 1 }, { type: "output" }]
    assert.equal(resolveOptimizationPriorities(penOneRule, { agent: rina })[0].targetValue, 0.01)
    assert.equal(resolveOptimizationPriorities(penOneRule, { agent: rina, percentUnit: "percent" })[0].targetValue, 0.01)
    assert.equal(resolveOptimizationPriorities(penOneRule, { agent: rina, percentUnit: "ratio" })[0].targetValue, 1)
    // Priority reach drops non-positive 0 even though hard minimums below keep 0.
    assert.deepEqual(resolveOptimizationPriorities([{ type: "reach", stat: "penRatio", value: 0 }], { agent: rina }), [])

    // Unknown mechanismCap source: edit/submit settings preserve targetSource (asserted in optimizer-preferences.test.ts),
    // whereas non-preserved core normalization falls back to positive legacy value or drops the rule.
    const unknownWithValue = [
        { type: "reach", stat: "atk", value: 1234, targetSource: { kind: "mechanismCap", mechanismId: "r07_missing_mechanism" } },
        { type: "output" },
    ]
    const unknownNoValue = [
        { type: "reach", stat: "atk", targetSource: { kind: "mechanismCap", mechanismId: "r07_missing_mechanism" } },
        { type: "output" },
    ]
    assert.deepEqual(normalizeOptimizationPriorities(unknownWithValue, { agent: lucy }), [
        { type: "reach", stat: "atk", value: 1234 },
        { type: "output" },
    ])
    assert.deepEqual(normalizeOptimizationPriorities(unknownWithValue, { agent: lucy, preserveUnknownSources: true }), [
        { type: "reach", stat: "atk", targetSource: { kind: "mechanismCap", mechanismId: "r07_missing_mechanism" } },
        { type: "output" },
    ])
    assert.deepEqual(normalizeOptimizationPriorities(unknownNoValue, { agent: lucy }), [])
    assert.deepEqual(resolveOptimizationPriorities(unknownNoValue, { agent: lucy }), [])
    for (const raw of [unknownWithValue, unknownNoValue]) {
        const unresolved = findUnresolvedPriorityRules(raw, { agent: lucy })
        assert.equal(unresolved.length, 1)
        assert.equal(unresolved[0].unresolved, true)
        assert.equal(unresolved[0].targetValue, null)
        assert.equal(unresolved[0].targetSource.mechanismId, "r07_missing_mechanism")
    }

    // Hard minimum unit conversion and filtering: one legal 6-disc build (slot-5 penRatio main stat 24%),
    // panel penRatio = 0.24 and ER = 2.808. Core keeps minimum 0, unlike positive-only priority reach.
    const unitMinDiscs = [
        makeDisc("u1", 1, "woodpecker_electro", { stat: "hpFlat", value: 2200 }, [], 101),
        makeDisc("u2", 2, "woodpecker_electro", { stat: "atkFlat", value: 316 }, [], 102),
        makeDisc("u3", 3, "woodpecker_electro", { stat: "defFlat", value: 184 }, [], 103),
        makeDisc("u4", 4, "woodpecker_electro", { stat: "critRate", value: 24 }, [], 104),
        makeDisc("u5", 5, "moonlight_lullaby", { stat: "penRatio", value: 24 }, [], 105),
        makeDisc("u6", 6, "moonlight_lullaby", { stat: "energyRegen", value: 60 }, [], 106),
    ]
    const unitMinStore = {
        version: 1,
        currentOwnerId: "default",
        owners: [{ id: "default", label: "R07" }],
        imports: [],
        driveDiscLoadouts: [],
        driveDiscs: unitMinDiscs,
    }
    const unitMinBaseInput = {
        ownerId: "default",
        agentId: "lucy",
        coreSkillLevel: "F",
        cinemaLevel: 0,
        wEngineId: "zzz_wiki_2333",
        wEngineModificationLevel: 1,
        damage: lucy.defaultCalculationConfig,
        settings: {
            objectiveMode: "damage",
            algorithm: "exact-legacy",
            enableUpperBoundPruning: false,
            fourPieceSetIds: ["woodpecker_electro"],
            twoPieceSetIds: ["moonlight_lullaby"],
            mainStatLimits: { "4": [], "5": [], "6": [] },
            minimums: {},
        },
    }
    const unitMinBaseline = optimizeDriveDiscs(catalog, unitMinStore, unitMinBaseInput)
    assert.equal(unitMinBaseline.results.length, 1)
    assert.ok(Math.abs(unitMinBaseline.results[0].data.outOfCombat.panel.penRatio - 0.24) < 1e-12)
    assert.ok(Math.abs(unitMinBaseline.results[0].data.outOfCombat.panel.energyRegen - 2.808) < 1e-12)

    const legacyPenMinimumCounts = [1, 1, 0, 0, 0, 1]
    const percentPenMinimumCounts = [1, 1, 1, 1, 0, 1]
    for (let i = 0; i < unitInputs.length; i += 1) {
        const legacyCount = optimizeDriveDiscs(catalog, unitMinStore, {
            ...unitMinBaseInput,
            settings: { ...unitMinBaseInput.settings, minimums: { penRatio: unitInputs[i] } },
        }).results.length
        const percentCount = optimizeDriveDiscs(catalog, unitMinStore, {
            ...unitMinBaseInput,
            settings: { ...unitMinBaseInput.settings, minimumPercentUnit: "percent", minimums: { penRatio: unitInputs[i] } },
        }).results.length
        assert.equal(legacyCount, legacyPenMinimumCounts[i], `legacy unmarked minimum penRatio=${unitInputs[i]}`)
        assert.equal(percentCount, percentPenMinimumCounts[i], `percent-unit minimum penRatio=${unitInputs[i]}`)
    }
    for (const unitSettings of [{}, { minimumPercentUnit: "percent" }]) {
        assert.equal(optimizeDriveDiscs(catalog, unitMinStore, {
            ...unitMinBaseInput,
            settings: { ...unitMinBaseInput.settings, ...unitSettings, minimums: { energyRegen: 1.92005 } },
        }).results.length, 1, "energyRegen 1.92005 is an absolute panel threshold on 2.808 ER")
    }
    const lowerErStore = {
        ...unitMinStore,
        driveDiscs: unitMinDiscs.map(disc => disc.id === "u6" ? { ...disc, mainStat: { stat: "atkPct", value: 30 } } : disc),
    }
    for (const unitSettings of [{}, { minimumPercentUnit: "percent" }]) {
        const lowErPanel = optimizeDriveDiscs(catalog, lowerErStore, {
            ...unitMinBaseInput,
            settings: { ...unitMinBaseInput.settings, ...unitSettings },
        })
        assert.ok(Math.abs(lowErPanel.results[0].data.outOfCombat.panel.energyRegen - 1.872) < 1e-12)
        assert.equal(optimizeDriveDiscs(catalog, lowerErStore, {
            ...unitMinBaseInput,
            settings: { ...unitMinBaseInput.settings, ...unitSettings, minimums: { energyRegen: 1.92005 } },
        }).results.length, 0, "energyRegen 1.92005 is not divided by 100 on 1.872 ER")
    }

    // R09 minimum validity differs from priority targets: empty/NaN inputs skip filtering and negative/0 limits are kept.
    for (const unitSettings of [{}, { minimumPercentUnit: "percent" }]) {
        for (const nonMinimum of [null, undefined, "", "  ", "not-a-number", NaN, Infinity]) {
            assert.equal(optimizeDriveDiscs(catalog, unitMinStore, {
                ...unitMinBaseInput,
                settings: { ...unitMinBaseInput.settings, ...unitSettings, minimums: { penRatio: nonMinimum } },
            }).results.length, 1, `minimum ignores non-finite/blank value ${String(nonMinimum)}`)
        }
        for (const allowedZeroOrNegative of [0, -5]) {
            assert.equal(optimizeDriveDiscs(catalog, unitMinStore, {
                ...unitMinBaseInput,
                settings: { ...unitMinBaseInput.settings, ...unitSettings, minimums: { penRatio: allowedZeroOrNegative } },
            }).results.length, 1, `minimum keeps non-positive value ${allowedZeroOrNegative}`)
        }
        // Numeric strings use Number() after blank-string rejection.
        assert.equal(optimizeDriveDiscs(catalog, unitMinStore, {
            ...unitMinBaseInput,
            settings: { ...unitMinBaseInput.settings, ...unitSettings, minimums: { penRatio: "0.5" } },
        }).results.length, unitSettings.minimumPercentUnit === "percent" ? 1 : 0)
    }

    // Submit path refuses unknown dynamic targets even when a legacy numeric value is present (throws before search).
    assert.throws(() => optimizeDriveDiscs(catalog, unitMinStore, {
        ...unitMinBaseInput,
        settings: {
            ...unitMinBaseInput.settings,
            objectiveMode: "priority",
            optimizationPriorities: [
                { type: "reach", stat: "atk", value: 1234, targetSource: { kind: "mechanismCap", mechanismId: "r07_missing_mechanism" } },
                { type: "output" },
            ],
        },
    }), /已失效的动态优化目标/)
}
