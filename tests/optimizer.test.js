import { EventEmitter } from "node:events"
import { syncBuiltinESMExports } from "node:module"
import threads from "node:worker_threads"
import { fixedScoreCapabilities } from "../core/fixed-score-capabilities.js"
import assert from "node:assert/strict"
import { mock } from "node:test"
import { mkdtemp } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import {
    calculateInCombatPanel,
    createInCombatPanelCalculator,
    loadCalculatorContext,
} from "../backend/calculator.js"
import {
    optimizeDriveDiscs,
    optimizeDriveDiscsAsync,
    previewDriveDiscOptimization,
} from "../backend/driveDiscOptimizer.js"
import { mergeCompletedTask, compileSpecializedPlanScoreKernel, createDriveDiscOptimizerRuntime, createDriveDiscOptimizerWorkerSession } from "../core/driveDiscOptimizer-core.js"
import { compileMonotonicOutOfCombatFormula } from "../core/effectFormula.js"
import { resolveDefaultCalculationConfig } from "../core/defaultCalculationConfig.js"
import {
    clearUserDriveDiscStore,
    deleteDriveDiscLoadout,
    loadUserDriveDiscStore,
    toCalculatorDriveDisc,
    upsertDriveDiscLoadout,
} from "../backend/driveDiscInventory.js"
import { migrateDriveDiscSetAliases } from "../core/inventory-model.js"
import { applyPreferredMainStatLimits, buildEnumerationPlans, collectCandidates } from "../core/optimizer-candidates.js"

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const catalog = await loadCalculatorContext(rootDir)
const exampleInput = catalog.examples.yeShunguang.input

function disc(id, setId, partition, mainStat, subStats = []) {
    return {
        id,
        ownerId: "default",
        setId,
        setName: catalog.driveDiscSetsMap.get(setId)?.name?.zhCN ?? setId,
        partition,
        rarity: "S",
        level: 15,
        maxLevel: 15,
        locked: false,
        equippedBy: null,
        mainStat: {
            ...mainStat,
            mode: mainStat.mode ?? "flat",
            label: mainStat.stat,
        },
        subStats: subStats.map(stat => ({
            ...stat,
            mode: stat.mode ?? "flat",
            label: stat.stat,
        })),
        source: {
            type: "test",
            sequence: Number(id.replace(/\D/g, "")) || 999,
        },
    }
}

const fourSet = "woodpecker_electro"
const twoSet = "hormone_punk"
const thirdSet = catalog.driveDiscSets.find(set => ![fourSet, twoSet].includes(set.id))?.id ?? twoSet
const slotMain = {
    1: { stat: "hpFlat", value: 2200 },
    2: { stat: "atkFlat", value: 316 },
    3: { stat: "defFlat", value: 184 },
    4: { stat: "critRate", value: 24, mode: "pct" },
    5: { stat: "physicalDmg", value: 30, mode: "pct" },
    6: { stat: "atkPct", value: 30, mode: "pct" },
}
const store = {
    version: 1,
    owners: [{ id: "default", label: "默认用户" }],
    imports: [],
    driveDiscLoadouts: [],
    driveDiscs: [
        ...[1, 2, 3, 4, 5, 6].map(slot => disc(`f${slot}`, fourSet, slot, slotMain[slot], [
            { stat: "critRate", value: slot === 4 ? 2.4 : 4.8, mode: "pct" },
            { stat: "critDmg", value: 9.6 + slot, mode: "pct" },
            { stat: "atkPct", value: 3 + slot, mode: "pct" },
        ])),
        ...[1, 2, 3, 4, 5, 6].map(slot => disc(`h${slot}`, twoSet, slot, slotMain[slot], [
            { stat: "critRate", value: 2.4, mode: "pct" },
            { stat: "critDmg", value: 4.8 + slot, mode: "pct" },
            { stat: "atkPct", value: 6, mode: "pct" },
        ])),
        ...[1, 2, 3, 4, 5, 6].map(slot => disc(`t${slot}`, thirdSet, slot, slotMain[slot], [
            { stat: "critRate", value: 1.2, mode: "pct" },
            { stat: "critDmg", value: 2.4 + slot, mode: "pct" },
            { stat: "atkPct", value: 2, mode: "pct" },
        ])),
        disc("f4-atk", fourSet, 4, { stat: "atkPct", value: 30, mode: "pct" }, [
            { stat: "critDmg", value: 24, mode: "pct" },
            { stat: "atkPct", value: 9, mode: "pct" },
        ]),
    ],
}

// Compare the entire legal space, including copies below the top ten.
// Ten identical slot-one discs may each complete a six-piece or a 4+2.
{
    const copies = Array.from({ length: 10 }, (_, i) => disc("copy" + i, fourSet, 1, slotMain[1]))
    const driveDiscs = [
        ...copies,
        ...store.driveDiscs.filter(d => ["f2", "f3", "f4", "f5", "f6", "h5", "h6", "t5"].includes(d.id)),
        { ...disc("other", thirdSet, 6, slotMain[6]), ownerId: "elsewhere" },
        { ...disc("reserved", thirdSet, 6, slotMain[6]), reservedForAgentId: "other" },
        { ...disc("excluded", thirdSet, 6, slotMain[6]), excludedForAgentIds: ["lucy"] },
    ]
    for (const twoPieceSetIds of [[], [twoSet], [fourSet], [twoSet, fourSet]]) {
        const settings = applyPreferredMainStatLimits({
            ownerId: "default", agentId: "lucy", fourPieceSetId: fourSet, twoPieceSetIds,
        })
        const { bySlot, possibleTwoPieceSetIds } = collectCandidates({ driveDiscs }, settings)
        assert.deepEqual(possibleTwoPieceSetIds, twoPieceSetIds[0] === fourSet ? [fourSet] : [fourSet, twoSet])
        const plans = buildEnumerationPlans(bySlot, settings)
        const ids = plans.flatMap(({ slotCandidates }) =>
            slotCandidates.reduce((rows, slot) => rows.flatMap(row => slot.map(d => row + "/" + d.id)), [""]))
        const expected = copies.flatMap(d => [
            ...(!twoPieceSetIds.length || twoPieceSetIds.includes(fourSet) ? ["/" + d.id + "/f2/f3/f4/f5/f6"] : []),
            ...(!twoPieceSetIds.length || twoPieceSetIds.includes(twoSet) ? ["/" + d.id + "/f2/f3/f4/h5/h6"] : []),
        ])
        assert.deepEqual(ids.sort(), expected.sort())
    }
}

function storeWithFourPieceSet(setId) {
    const setName = catalog.driveDiscSetsMap.get(setId)?.name?.zhCN ?? setId
    return {
        ...store,
        driveDiscs: store.driveDiscs.map(item => item.setId === fourSet
            ? {
                ...item,
                setId,
                setName,
            }
            : item),
    }
}

function optimizerInput(overrides = {}) {
    const { settings: settingsOverride = {}, ...rest } = overrides
    return {
        agentId: exampleInput.agentId,
        coreSkillLevel: exampleInput.coreSkillLevel,
        wEngineId: exampleInput.wEngineId,
        combatBuffs: {
            activeBuffIds: [],
        },
        damage: exampleInput.damage,
        settings: {
            fourPieceSetId: fourSet,
            objective: "damage",
            ...settingsOverride,
        },
        ...rest,
    }
}

function fourPieceIds(setId) {
    return [`driveDisc4pc:${setId}.self`, `driveDisc4pc:${setId}.team`]
}

function bruteForce(input) {
    const rawTwoPieceSetIds = input.settings.twoPieceSetIds
        ?? input.settings.twoPieceSetId
        ?? []
    const twoPieceSetIds = [
        ...new Set((Array.isArray(rawTwoPieceSetIds) ? rawTwoPieceSetIds : [rawTwoPieceSetIds])
            .map(item => String(item ?? "").trim())
            .filter(Boolean)),
    ]
    const bySlot = [1, 2, 3, 4, 5, 6].map(slot =>
        store.driveDiscs.filter(disc => {
            if (Number(disc.partition) !== slot) {
                return false
            }
            const limits = input.settings.mainStatLimits?.[slot] ?? input.settings.mainStatLimits?.[String(slot)] ?? []
            if (limits.length && !limits.includes(disc.mainStat.stat)) {
                return false
            }
            if (twoPieceSetIds.length) {
                return disc.setId === input.settings.fourPieceSetId || twoPieceSetIds.includes(disc.setId)
            }
            return true
        })
    )
    const results = []
    const selected = []

    function walk(index) {
        if (index === bySlot.length) {
            const counts = selected.reduce((map, item) => map.set(item.setId, (map.get(item.setId) ?? 0) + 1), new Map())
            if ((counts.get(input.settings.fourPieceSetId) ?? 0) < 4) {
                return
            }
            if (!twoPieceSetIds.length) {
                const fourPieceCount = counts.get(input.settings.fourPieceSetId) ?? 0
                const hasCompleteExtraSet = [...counts.entries()].some(([setId, count]) =>
                    setId !== input.settings.fourPieceSetId && count === 2
                )
                if (fourPieceCount !== 6 && !(fourPieceCount === 4 && hasCompleteExtraSet)) {
                    return
                }
            }
            if (twoPieceSetIds.length === 1 && twoPieceSetIds[0] === input.settings.fourPieceSetId && (counts.get(input.settings.fourPieceSetId) ?? 0) < 6) {
                return
            }
            if (twoPieceSetIds.some(setId => setId !== input.settings.fourPieceSetId)
                && !twoPieceSetIds.some(setId => setId !== input.settings.fourPieceSetId && (counts.get(setId) ?? 0) >= 2)) {
                return
            }

            const data = calculateInCombatPanel(catalog, {
                ...input,
                driveDiscs: selected.map(toCalculatorDriveDisc),
                combatBuffs: {
                    ...input.combatBuffs,
                    activeBuffIds: fourPieceIds(input.settings.fourPieceSetId),
                },
            })
            const panel = data.outOfCombat.panel
            if (input.settings.minimums?.critRate && panel.critRate < input.settings.minimums.critRate / 100) {
                return
            }
            results.push({
                ids: selected.map(item => item.id).join("|"),
                score: data.damage.totalFinalDamage ?? data.damage.finalDamage,
                appliedTwoPieceCount: data.outOfCombat.appliedEffects.filter(item => item.key.endsWith(".twoPiece")).length,
            })
            return
        }

        for (const item of bySlot[index]) {
            selected.push(item)
            walk(index + 1)
            selected.pop()
        }
    }

    walk(0)
    return results
        .sort((left, right) => right.score - left.score || left.ids.localeCompare(right.ids))
        .slice(0, 10)
}

function resultIds(result) {
    return result.results.map(item => item.driveDiscs.map(disc => disc.id).join("|"))
}

function resultScores(result) {
    return result.results.map(item => Number(item.score.toFixed(6)))
}

function strictFixtureStore({ setId = fourSet, slotOneValues = [100, 50], equalIdentityOrder = false, excludedIndex = -1 } = {}) {
    const mains = slotMain
    const slotOne = slotOneValues.map((value, index) => {
        const id = equalIdentityOrder
            ? (index === 0 ? "z-equal-late-id" : "a-equal-early-id")
            : `fixture-slot1-${index}`
        const sequence = equalIdentityOrder
            ? (index === 0 ? 2 : 1)
            : index + 1
        const item = disc(id, setId, 1, mains[1], [{ stat: "atkFlat", value }])
        item.source.sequence = sequence
        if (index === excludedIndex) item.excludedForAgentIds = [exampleInput.agentId]
        return item
    })
    return {
        version: 1,
        owners: [{ id: "default", label: "默认用户" }],
        imports: [],
        driveDiscLoadouts: [],
        driveDiscs: [
            ...slotOne,
            ...[2, 3, 4, 5, 6].map(slot => disc(`fixture-slot${slot}`, setId, slot, mains[slot])),
        ],
    }
}

function strictFixtureInput({ event = null, algorithm = "exact-super-bound", settings = {} } = {}) {
    return optimizerInput({
        damage: event ? {
            agentLevel: 60,
            selectedEventId: event.id,
            events: [event],
            target: {
                defense: 953,
                levelCoefficient: 794,
                resistanceByElement: { ether: 0 },
            },
        } : exampleInput.damage,
        settings: {
            algorithm,
            fourPieceSetId: fourSet,
            twoPieceSetId: fourSet,
            ...settings,
        },
    })
}

function bruteForceStrictFixture(input, fixtureStore) {
    const bySlot = [1, 2, 3, 4, 5, 6].map(slot =>
        fixtureStore.driveDiscs.filter(item => Number(item.partition) === slot)
            .filter(item => {
                const limits = input.settings.mainStatLimits?.[slot]
                    ?? input.settings.mainStatLimits?.[String(slot)]
                    ?? []
                return !limits.length || limits.includes(item.mainStat.stat)
            })
            .filter(item => !item.excludedForAgentIds?.includes(input.agentId))
    )
    const results = []
    const selected = []
    function walk(index) {
        if (index >= bySlot.length) {
            const data = calculateInCombatPanel(catalog, {
                ...input,
                driveDiscs: selected.map(toCalculatorDriveDisc),
                combatBuffs: {
                    ...input.combatBuffs,
                    activeBuffIds: [
                        ...(input.combatBuffs?.activeBuffIds ?? [])
                            .filter(id => !String(id).startsWith("driveDisc4pc:")),
                        ...fourPieceIds(input.settings.fourPieceSetId),
                    ],
                },
            })
            results.push({
                ids: selected.map(item => item.id).join("|"),
                stableKey: selected.map(item => `${String(item.source?.sequence ?? Number.MAX_SAFE_INTEGER).padStart(8, "0")}:${item.id}`).join("|"),
                score: data.damage.totalFinalDamage ?? data.damage.finalDamage,
            })
            return
        }
        for (const item of bySlot[index]) {
            selected.push(item)
            walk(index + 1)
            selected.pop()
        }
    }
    walk(0)
    return results.sort((left, right) => right.score - left.score || left.stableKey.localeCompare(right.stableKey)).slice(0, 10)
}

function assertStrictFixtureMatchesBrute({ label, input, fixtureStore, expectedCount = null }) {
    const brute = bruteForceStrictFixture(input, fixtureStore)
    const exact = optimizeDriveDiscs(catalog, fixtureStore, input)
    const legacy = optimizeDriveDiscs(catalog, fixtureStore, {
        ...input,
        settings: { ...input.settings, algorithm: "exact-legacy", enableUpperBoundPruning: false },
    })
    const expectedIds = brute.map(item => item.ids)
    const expectedScores = brute.map(item => Number(item.score.toFixed(6)))
    assert.equal(exact.metrics.strictExact, true, `${label} exact-super-bound should remain strict`)
    assert.equal(legacy.metrics.strictExact, true, `${label} exact-legacy should remain strict`)
    assert.deepEqual(resultIds(exact), expectedIds, `${label} super-bound IDs should match independent brute force`)
    assert.deepEqual(resultIds(legacy), expectedIds, `${label} legacy IDs should match independent brute force`)
    assert.deepEqual(resultScores(exact), expectedScores, `${label} super-bound scores should match independent brute force`)
    assert.deepEqual(resultScores(legacy), expectedScores, `${label} legacy scores should match independent brute force`)
    if (expectedCount !== null) {
        assert.equal(exact.results.length, expectedCount, `${label} should return every legal result when fewer than Top 10 exist`)
        assert.equal(legacy.results.length, expectedCount, `${label} legacy should return every legal result when fewer than Top 10 exist`)
    }
    return { brute, exact, legacy }
}

const exact = optimizeDriveDiscs(catalog, store, optimizerInput())
const exactAlias = optimizeDriveDiscs(catalog, store, optimizerInput({ settings: { algorithm: "exact" } }))
const exactLegacy = optimizeDriveDiscs(catalog, store, optimizerInput({ settings: { algorithm: "exact-legacy" } }))
const exactNoPrune = optimizeDriveDiscs(catalog, store, optimizerInput({ settings: { enableUpperBoundPruning: false } }))
const brute = bruteForce(optimizerInput())

const strictTwoCandidateStore = strictFixtureStore()
const strictTargetCases = [
    ["direct damage", strictFixtureInput()],
    ["attribute anomaly", strictFixtureInput({
        event: {
            id: "strict-attribute-anomaly",
            kind: "anomaly",
            settlementType: "attribute",
            anomalyEffect: "shatter",
            procCount: 1,
            count: 1,
        },
    })],
    ["disorder", strictFixtureInput({
        event: {
            id: "strict-disorder",
            kind: "anomaly",
            settlementType: "disorder",
            anomalyEffect: "frost_frozen",
            elapsedSeconds: 0,
            durationSeconds: 20,
            count: 1,
        },
    })],
]
for (const [label, input] of strictTargetCases) {
    const { exact: strictResult, legacy: strictLegacy } = assertStrictFixtureMatchesBrute({
        label,
        input,
        fixtureStore: strictTwoCandidateStore,
        expectedCount: 2,
    })
    assert.equal(strictResult.metrics.estimatedCombinationCount, 2, `${label} estimate should include both legal candidates`)
    assert.equal(strictLegacy.metrics.estimatedCombinationCount, 2, `${label} legacy estimate should include both legal candidates`)
}

const vivianStrictInput = {
    agentId: "vivian",
    coreSkillLevel: "F",
    cinemaLevel: 2,
    wEngineId: "zzz_wiki_1277",
    wEngineModificationLevel: 1,
    combatBuffs: {
        activeBuffIds: [
            "agent:vivian.corePassive",
            "agent:vivian.additionalAbility",
            "wEngine:zzz_wiki_1277.self",
            "agent:vivian.cinema.2",
        ],
    },
    damage: {
        mode: "anomaly",
        selectedEventId: "strict-vivian-release",
        events: [{
            id: "strict-vivian-release",
            kind: "anomaly",
            settlementType: "release",
            anomalyEffect: "corruption",
            count: 1,
            stunned: true,
            triggerActorRef: { agentId: "vivian", profileId: "core_passive" },
            anomalySource: { actorRef: { agentId: "vivian" } },
        }],
        target: {
            defense: 953,
            levelCoefficient: 794,
            resistanceByElement: { ether: 0 },
        },
    },
    settings: {
        algorithm: "exact-super-bound",
        objective: "damage",
        fourPieceSetId: fourSet,
        twoPieceSetId: fourSet,
        mainStatLimits: {
            4: [slotMain[4].stat],
            5: [slotMain[5].stat],
            6: [slotMain[6].stat],
        },
    },
}
const vivianStrict = assertStrictFixtureMatchesBrute({
    label: "Vivian release",
    input: vivianStrictInput,
    fixtureStore: strictTwoCandidateStore,
    expectedCount: 2,
})
assert.equal(vivianStrict.exact.metrics.estimatedCombinationCount, 2,
    "Vivian Release estimate should include the full legal candidate space")

const strictTopTenStore = strictFixtureStore({
    slotOneValues: Array.from({ length: 11 }, (_, index) => 110 - index * 10),
})
const strictTopTen = assertStrictFixtureMatchesBrute({
    label: "eleven legal candidates",
    input: strictFixtureInput(),
    fixtureStore: strictTopTenStore,
})
assert.equal(strictTopTen.exact.results.length, 10)
assert.equal(strictTopTen.legacy.results.length, 10)
assert.equal(strictTopTen.exact.metrics.estimatedCombinationCount, 11)
assert.equal(strictTopTen.legacy.metrics.estimatedCombinationCount, 11)
const strictTopTenParallel = await optimizeDriveDiscsAsync(catalog, strictTopTenStore, {
    ...strictFixtureInput(),
    settings: {
        ...strictFixtureInput().settings,
        algorithm: "exact-super-bound-parallel",
        workerCount: 2,
    },
})
assert.equal(strictTopTenParallel.metrics.strictExact, true)
assert.deepEqual(resultIds(strictTopTenParallel), strictTopTen.brute.map(item => item.ids),
    "Node parallel strict Top 10 should match independent brute force after retaining all legal candidates")
assert.deepEqual(resultScores(strictTopTenParallel), strictTopTen.brute.map(item => Number(item.score.toFixed(6))))
assert.equal(strictTopTenParallel.metrics.estimatedCombinationCount, 11)

const equalCandidateStore = strictFixtureStore({ slotOneValues: [50, 50], equalIdentityOrder: true })
const equalStrict = assertStrictFixtureMatchesBrute({
    label: "equal-stat cross-ordered candidates",
    input: strictFixtureInput(),
    fixtureStore: equalCandidateStore,
    expectedCount: 2,
})
assert.equal(equalStrict.exact.metrics.candidateCountsBySlot["1"], 2)
const equalHeuristic = optimizeDriveDiscs(catalog, equalCandidateStore, strictFixtureInput({
    algorithm: "heuristic-potential",
}))
assert.ok(equalHeuristic.results.length > 0,
    "Heuristic dominance must not delete every equal-stat candidate when source and ID order disagree")
assert.ok(equalHeuristic.metrics.candidateCountsBySlot["1"] > 0)

const excludedStrongStore = strictFixtureStore({ excludedIndex: 0 })
const excludedStrong = assertStrictFixtureMatchesBrute({
    label: "explicitly excluded stronger candidate",
    input: strictFixtureInput(),
    fixtureStore: excludedStrongStore,
    expectedCount: 1,
})
assert.ok(resultIds(excludedStrong.exact)[0].startsWith("fixture-slot1-1|"))
assert.equal(excludedStrong.exact.metrics.excludedByExclusion, 1)

const currentSkillDamage = level => ({
    skillLevelsByCategory: { basic: level },
    selectedEventId: "current-basic",
    events: [{
        id: "current-basic",
        kind: "direct",
        critMode: "expected",
        count: 1,
        skillRef: {
            agentSkillId: "ye_shunguang",
            categoryId: "basic",
            moveId: "quick_sword",
            rowId: "hit_1",
            level: level === 1 ? 12 : 1,
        },
    }],
})
const currentSkillLevelOneInput = optimizerInput({ damage: currentSkillDamage(1) })
const currentSkillLevelTwelveInput = optimizerInput({ damage: currentSkillDamage(12) })
const currentSkillLevelOne = optimizeDriveDiscs(catalog, store, currentSkillLevelOneInput)
const currentSkillLevelTwelve = optimizeDriveDiscs(catalog, store, currentSkillLevelTwelveInput)
assert.deepEqual(resultScores(currentSkillLevelOne), bruteForce(currentSkillLevelOneInput).map(item => Number(item.score.toFixed(6))), "Optimizer LV1 scores should match full recalculation")
assert.deepEqual(resultScores(currentSkillLevelTwelve), bruteForce(currentSkillLevelTwelveInput).map(item => Number(item.score.toFixed(6))), "Optimizer LV12 scores should match full recalculation")
assert.ok(currentSkillLevelTwelve.results[0].score > currentSkillLevelOne.results[0].score, "Optimizer scores should change with the current skill level")
assert.equal(exact.metrics.algorithmId, "exact-super-bound")
assert.equal(exact.metrics.algorithmLabel, "精准 · 推荐")
assert.equal(exact.metrics.strictExact, true)
assert.equal(exact.metrics.pruningStrategy, "super-bound")
assert.equal(exact.metrics.processedCombinationCount, exact.metrics.evaluated + exact.metrics.prunedBySuperBound)
assert.equal(exact.metrics.processedCombinationCount, exact.metrics.estimatedCombinationCount)
assert.equal(exactAlias.metrics.algorithmId, "exact-super-bound")
assert.equal(exactLegacy.metrics.algorithmId, "exact-legacy")
assert.equal(exactLegacy.metrics.strictExact, true)
assert.equal(exact.results.length, 10)
assert.equal(exact.results.length, brute.length)
assert.equal(exact.results[0].driveDiscs.map(item => item.id).join("|"), brute[0].ids)
assert.ok(Math.abs(exact.results[0].score - brute[0].score) < 1e-9)
assert.deepEqual(
    exact.results.map(result => result.driveDiscs.map(item => item.id).join("|")),
    exactLegacy.results.map(result => result.driveDiscs.map(item => item.id).join("|")),
)
assert.deepEqual(
    exact.results.map(result => result.driveDiscs.map(item => item.id).join("|")),
    exactNoPrune.results.map(result => result.driveDiscs.map(item => item.id).join("|")),
)
assert.equal(exact.metrics.complexity.level, "low")
assert.equal(exact.metrics.freeTwoPieceAutoSetCount, 2)
assert.ok(exact.metrics.freeFourTwoPlanCount > 0)
assert.equal(exact.metrics.freeSixPiecePlanCount, 1)
assert.ok(exact.metrics.freeFourTwoCombinationCount > 0)
assert.ok(exact.metrics.freeSixPieceCombinationCount > 0)
if (exact.metrics.scoreKernel === "compiled-dense") {
    assert.ok(exact.metrics.freeSpecializedScorePlanCount > 0)
} else {
    assert.equal(exact.metrics.freeSpecializedScorePlanCount, 0)
}
assert.ok(exact.results.every(result => {
    const counts = result.driveDiscs.reduce((map, item) => map.set(item.setId, (map.get(item.setId) ?? 0) + 1), new Map())
    const fourPieceCount = counts.get(fourSet) ?? 0
    return fourPieceCount === 6
        || (fourPieceCount === 4 && [...counts.entries()].some(([setId, count]) => setId !== fourSet && count === 2))
}))

const currentAgentReservedStore = {
    ...store,
    driveDiscs: store.driveDiscs.map(item => ({ ...item, reservedForAgentId: exampleInput.agentId })),
}
const currentAgentReserved = optimizeDriveDiscs(catalog, currentAgentReservedStore, optimizerInput())
assert.deepEqual(resultIds(currentAgentReserved), resultIds(exact), "Current-agent reservations must remain eligible")
assert.deepEqual(resultScores(currentAgentReserved), resultScores(exact), "Current-agent reservations must preserve scores")
assert.equal(currentAgentReserved.metrics.excludedByReservation, 0)

const otherAgentReservedStore = {
    ...store,
    driveDiscs: store.driveDiscs.map(item => item.id === "f1"
        ? { ...item, reservedForAgentId: "alice_thymefield" }
        : item),
}
const manuallyFilteredStore = {
    ...store,
    driveDiscs: store.driveDiscs.filter(item => item.id !== "f1"),
}
const otherAgentReserved = optimizeDriveDiscs(catalog, otherAgentReservedStore, optimizerInput())
const manuallyFiltered = optimizeDriveDiscs(catalog, manuallyFilteredStore, optimizerInput())
assert.equal(otherAgentReserved.metrics.excludedByReservation, 1)
assert.equal(otherAgentReserved.metrics.excludedByReservationBySlot[1], 1)
assert.ok(otherAgentReserved.results.every(result => result.driveDiscs.every(item => item.id !== "f1")))
assert.deepEqual(resultIds(otherAgentReserved), resultIds(manuallyFiltered), "Reservation filtering must preserve ordered Top 10 IDs")
assert.deepEqual(resultScores(otherAgentReserved), resultScores(manuallyFiltered), "Reservation filtering must preserve ordered Top 10 scores")

const explicitlyExcludedStore = {
    ...store,
    driveDiscs: store.driveDiscs.map(item => item.id === "f1"
        ? { ...item, excludedForAgentIds: [exampleInput.agentId] }
        : item),
}
const explicitlyExcluded = optimizeDriveDiscs(catalog, explicitlyExcludedStore, optimizerInput())
assert.equal(explicitlyExcluded.metrics.excludedByReservation, 0)
assert.equal(explicitlyExcluded.metrics.excludedByExclusion, 1)
assert.equal(explicitlyExcluded.metrics.excludedByExclusionBySlot[1], 1)
assert.deepEqual(resultIds(explicitlyExcluded), resultIds(manuallyFiltered), "Exclusion filtering must preserve ordered Top 10 IDs")
assert.deepEqual(resultScores(explicitlyExcluded), resultScores(manuallyFiltered), "Exclusion filtering must preserve ordered Top 10 scores")

const overlappingRestrictionStore = {
    ...store,
    driveDiscs: store.driveDiscs.map(item => item.id === "f1"
        ? { ...item, reservedForAgentId: "alice_thymefield", excludedForAgentIds: [exampleInput.agentId] }
        : item),
}
const overlappingRestriction = optimizeDriveDiscs(catalog, overlappingRestrictionStore, optimizerInput())
assert.equal(overlappingRestriction.metrics.excludedByReservation, 1)
assert.equal(overlappingRestriction.metrics.excludedByExclusion, 0, "Reservation must own the effective exclusion count")

const fullyReservedOtherStore = {
    ...store,
    driveDiscs: [1, 2, 3, 4, 5, 6].map(slot => ({
        ...disc(`reserved-f${slot}`, fourSet, slot, slotMain[slot]),
        reservedForAgentId: "alice_thymefield",
    })),
}
const fullyReservedOther = optimizeDriveDiscs(catalog, fullyReservedOtherStore, optimizerInput({
    settings: { twoPieceSetId: fourSet },
}))
assert.equal(fullyReservedOther.results.length, 0)
assert.equal(fullyReservedOther.metrics.excludedByReservation, 6)
assert.match(fullyReservedOther.error.reason, /专属其他角色/)

const fullyExcludedStore = {
    ...store,
    driveDiscs: [1, 2, 3, 4, 5, 6].map(slot => ({
        ...disc(`excluded-f${slot}`, fourSet, slot, slotMain[slot]),
        excludedForAgentIds: [exampleInput.agentId],
    })),
}
const fullyExcluded = optimizeDriveDiscs(catalog, fullyExcludedStore, optimizerInput({
    settings: { twoPieceSetId: fourSet },
}))
assert.equal(fullyExcluded.results.length, 0)
assert.equal(fullyExcluded.metrics.excludedByExclusion, 6)
assert.match(fullyExcluded.error.reason, /当前角色排除/)

const mixedRestrictedStore = {
    ...fullyExcludedStore,
    driveDiscs: fullyExcludedStore.driveDiscs.map((item, index) => index % 2 === 0
        ? { ...item, reservedForAgentId: "alice_thymefield", excludedForAgentIds: [exampleInput.agentId] }
        : item),
}
const mixedRestricted = optimizeDriveDiscs(catalog, mixedRestrictedStore, optimizerInput({
    settings: { twoPieceSetId: fourSet },
}))
assert.equal(mixedRestricted.metrics.excludedByReservation, 3)
assert.equal(mixedRestricted.metrics.excludedByExclusion, 3)
assert.match(mixedRestricted.error.reason, /专属或当前角色主动排除/)

const incompleteFreeStore = {
    ...store,
    driveDiscs: [
        ...[1, 2, 3, 4, 5, 6].map(slot => disc(`free-f${slot}`, fourSet, slot, slotMain[slot], [
            { stat: "critRate", value: 1.2, mode: "pct" },
        ])),
        disc("free-h5", twoSet, 5, slotMain[5], [
            { stat: "critRate", value: 48, mode: "pct" },
            { stat: "critDmg", value: 96, mode: "pct" },
        ]),
        disc("free-t6", thirdSet, 6, slotMain[6], [
            { stat: "critRate", value: 48, mode: "pct" },
            { stat: "critDmg", value: 96, mode: "pct" },
        ]),
    ],
}
const incompleteFree = optimizeDriveDiscs(catalog, incompleteFreeStore, optimizerInput())
assert.equal(incompleteFree.results.length, 1)
assert.ok(incompleteFree.results.every(result => result.driveDiscs.every(item => item.setId === fourSet)))
assert.equal(incompleteFree.metrics.freeFourTwoPlanCount, 0)
assert.equal(incompleteFree.metrics.freeSixPiecePlanCount, 1)

const tooSmallFreeStore = {
    ...store,
    driveDiscs: [1, 2, 3, 4, 5].map(slot => disc(`small-f${slot}`, fourSet, slot, slotMain[slot])),
}
const tooSmallFree = optimizeDriveDiscs(catalog, tooSmallFreeStore, optimizerInput())
assert.equal(tooSmallFree.results.length, 0)
assert.equal(tooSmallFree.error.reason, "已有驱动盘太少，无法组成 4+2 或 6 件同套。")

const legacyVowSetId = "scanner-set-62cbf3b10eb2"
const officialVowSetId = "zzz_wiki_2116"
const legacyVowStore = {
    ...store,
    driveDiscs: [1, 2, 3, 4, 5, 6].map(slot => ({
        ...disc(`legacy-vow-${slot}`, legacyVowSetId, slot, slotMain[slot]),
        setName: "谶羽之誓",
    })),
}
const legacyVowInput = optimizerInput({
    settings: { fourPieceSetId: officialVowSetId },
})
const beforeVowMigration = optimizeDriveDiscs(catalog, legacyVowStore, legacyVowInput)
assert.equal(beforeVowMigration.results.length, 0)
assert.equal(beforeVowMigration.error.reason, "已有驱动盘太少，无法组成 4+2 或 6 件同套。")

const migratedVowStore = migrateDriveDiscSetAliases(legacyVowStore)
assert.notStrictEqual(migratedVowStore, legacyVowStore)
assert.deepEqual(
    migratedVowStore.driveDiscs.map(item => item.id),
    legacyVowStore.driveDiscs.map(item => item.id),
    "Set alias migration must preserve Drive Disc ids",
)
assert.ok(migratedVowStore.driveDiscs.every(item => item.setId === officialVowSetId))
assert.strictEqual(migrateDriveDiscSetAliases(migratedVowStore), migratedVowStore)

const afterVowMigration = optimizeDriveDiscs(catalog, migratedVowStore, legacyVowInput)
assert.deepEqual(afterVowMigration.error, { isError: false, reason: null })
assert.equal(afterVowMigration.results.length, 1)
assert.equal(afterVowMigration.metrics.freeFourTwoPlanCount, 0)
assert.equal(afterVowMigration.metrics.freeSixPiecePlanCount, 1)
assert.ok(afterVowMigration.results[0].driveDiscs.every(item => item.setId === officialVowSetId))

const impossibleMinimum = optimizeDriveDiscs(catalog, store, optimizerInput({
    settings: { minimums: { critRate: 999 } },
}))
assert.equal(impossibleMinimum.results.length, 0)
assert.equal(impossibleMinimum.error.reason, "没有符合限定条件和最小面板要求的驱动盘套装。")

const customDamageInput = optimizerInput({
    damage: {
        ...exampleInput.damage,
        selectedEventId: "direct-hit",
        events: [
            {
                id: "direct-hit",
                kind: "direct",
                skillMultiplier: 100,
                critMode: "expected",
                count: 2,
            },
            {
                id: "assault-hit",
                kind: "anomaly",
                anomalyEffect: "assault",
                procCount: 1,
                count: 1,
            },
        ],
    },
})
const customDamage = optimizeDriveDiscs(catalog, store, customDamageInput)
const customDamageLegacy = optimizeDriveDiscs(catalog, store, {
    ...customDamageInput,
    settings: {
        ...customDamageInput.settings,
        algorithm: "exact-legacy",
    },
})
const customDamageNoPrune = optimizeDriveDiscs(catalog, store, {
    ...customDamageInput,
    settings: {
        ...customDamageInput.settings,
        enableUpperBoundPruning: false,
    },
})
const customDamageGenericKernel = optimizeDriveDiscs(catalog, store, {
    ...customDamageInput,
    settings: {
        ...customDamageInput.settings,
        enableObjectiveScalarKernel: false,
    },
})
const customDamageBrute = bruteForce(customDamageInput)
assert.equal(customDamage.results[0].driveDiscs.map(item => item.id).join("|"), customDamageBrute[0].ids)
assert.deepEqual(
    customDamage.results.map(result => result.driveDiscs.map(item => item.id).join("|")),
    customDamageLegacy.results.map(result => result.driveDiscs.map(item => item.id).join("|")),
)
assert.deepEqual(
    customDamage.results.map(result => result.driveDiscs.map(item => item.id).join("|")),
    customDamageNoPrune.results.map(result => result.driveDiscs.map(item => item.id).join("|")),
)
assert.ok(Math.abs(customDamage.results[0].score - customDamage.results[0].data.damage.totalFinalDamage) < 1e-9)
assert.ok(customDamage.results[0].data.damage.totalFinalDamage > customDamage.results[0].data.damage.finalDamage)
assert.deepEqual(
    customDamage.results.map(result => [result.driveDiscs.map(item => item.id).join("|"), result.score]),
    customDamageGenericKernel.results.map(result => [result.driveDiscs.map(item => item.id).join("|"), result.score]),
)
// Real timings can legitimately select the map scorer. Any other fallback
// (including a numerical mismatch) still fails this fixture.
if (customDamage.metrics.scoreKernel === "map") {
    assert.equal(customDamage.metrics.scoreKernelFallbackReason, "notFaster")
    assert.ok(customDamage.metrics.scoreKernelDenseProbeMs > customDamage.metrics.scoreKernelMapProbeMs * 1.15)
    assert.equal(customDamage.metrics.objectiveScalarCalls, 0)
} else {
    assert.equal(customDamage.metrics.scoreKernel, "compiled-dense")
    assert.ok(customDamage.metrics.objectiveScalarCalls > 0, JSON.stringify(customDamage.metrics))
}
assert.equal(customDamageGenericKernel.metrics.objectiveScalarCalls, 0)

// Exercise both dense scorers on every runner, regardless of the real timing
// above. Only the clock is controlled: probe agreement and scoring still run.
{
    let tick = 0
    const clock = mock.method(performance, "now", () => ++tick)
    try {
        for (const enableObjectiveScalarKernel of [true, false]) {
            const result = optimizeDriveDiscs(catalog, store, {
                ...customDamageInput,
                settings: { ...customDamageInput.settings, enableObjectiveScalarKernel },
            })
            assert.equal(result.metrics.scoreKernel, "compiled-dense")
            assert.ok(result.metrics.denseScoreCalls > 0)
            assert.equal(result.metrics.objectiveScalarCalls > 0, enableObjectiveScalarKernel)
            assert.deepEqual(resultIds(result), resultIds(customDamage))
            assert.deepEqual(result.results.map(item => item.score), customDamage.results.map(item => item.score))
        }
    } finally {
        clock.mock.restore()
    }
}

const groupedDamageAgent = catalog.agentsMap.get(exampleInput.agentId)
const originalGroupedDamageSkillGroups = groupedDamageAgent.skillGroups
groupedDamageAgent.skillGroups = [
    {
        id: "loop",
        defaultCount: 2,
        minCount: 0,
        step: 1,
        events: [
            {
                id: "direct-hit",
                kind: "direct",
                skillMultiplier: 100,
                critMode: "expected",
                count: 1,
            },
        ],
    },
    {
        id: "anomaly",
        defaultCount: 1,
        minCount: 0,
        step: 1,
        events: [
            {
                id: "assault-hit",
                kind: "anomaly",
                anomalyEffect: "assault",
                procCount: 1,
                count: 1,
            },
        ],
    },
]
const groupedDamage = optimizeDriveDiscs(catalog, store, optimizerInput({
    damage: {
        ...exampleInput.damage,
        selectedEventId: "loop-ref",
        events: [
            {
                id: "loop-ref",
                kind: "skillGroup",
                skillGroupId: "loop",
                count: 2,
            },
            {
                id: "anomaly-ref",
                kind: "skillGroup",
                skillGroupId: "anomaly",
                count: 1,
            },
        ],
    },
}))
groupedDamageAgent.skillGroups = originalGroupedDamageSkillGroups
assert.equal(groupedDamage.results[0].driveDiscs.map(item => item.id).join("|"), customDamage.results[0].driveDiscs.map(item => item.id).join("|"))
assert.ok(Math.abs(groupedDamage.results[0].score - customDamage.results[0].score) < 1e-9)

const anomalyObjective = optimizeDriveDiscs(catalog, store, optimizerInput({
    damage: {
        agentLevel: 60,
        selectedEventId: "shatter-hit",
        events: [
            {
                id: "shatter-hit",
                kind: "anomaly",
                anomalyEffect: "shatter",
                procCount: 1,
                count: 1,
            },
        ],
    },
}))
assert.ok(anomalyObjective.results.length > 0)
assert.ok(Math.abs(
    anomalyObjective.results[0].score - anomalyObjective.results[0].data.damage.totalFinalDamage,
) < 1e-9)

const heuristic = optimizeDriveDiscs(catalog, store, optimizerInput({ settings: { algorithm: "heuristic-potential" } }))
assert.equal(heuristic.metrics.algorithmId, "heuristic-potential")
assert.equal(heuristic.metrics.strictExact, false)
assert.ok(heuristic.results.length > 0)

const ordinaryRelevanceStore = {
    version: 1,
    owners: [{ id: "default", label: "默认用户" }],
    imports: [],
    driveDiscLoadouts: [],
    driveDiscs: [
        ...[1, 2, 3, 4, 5, 6].flatMap(slot => {
            const ordinaryMainStat = slot === 5
                ? { stat: "fireDmg", value: 30, mode: "pct" }
                : slotMain[slot]
            const useful = disc(
                `soldier-atk-${slot}`,
                fourSet,
                slot,
                ordinaryMainStat,
                [{ stat: "atkFlat", value: 100 }],
            )
            const irrelevant = disc(
                `soldier-sharp-${slot}`,
                fourSet,
                slot,
                ordinaryMainStat,
                [
                    { stat: "atkFlat", value: 99 },
                    // Keep a tiny relevant dimension so dominance does not
                    // remove this candidate before heuristic potential runs.
                    { stat: "penRatio", value: 0.01, mode: "pct" },
                    { stat: "defPct", value: 30, mode: "pct" },
                    { stat: "sharpDmgBonus", value: 100, mode: "pct" },
                    { stat: "lacerationDmg", value: 100, mode: "pct" },
                ],
            )
            useful.source.sequence = slot * 2 - 1
            irrelevant.source.sequence = slot * 2
            return [useful, irrelevant]
        }),
    ],
}
const ordinaryRelevanceInput = {
    agentId: "soldier_11",
    coreSkillLevel: "F",
    wEngineId: "zzz_wiki_223",
    combatBuffs: { activeBuffIds: [] },
    damage: {
        mode: "custom",
        selectedEventId: "soldier-relevance-hit",
        events: [{
            id: "soldier-relevance-hit",
            kind: "direct",
            skillMultiplier: 100,
            damageElement: "fire",
            critMode: "nonCrit",
            count: 1,
            stunned: true,
        }],
    },
    settings: {
        objective: "damage",
        fourPieceSetId: fourSet,
        twoPieceSetId: fourSet,
    },
}
const ordinaryCalculator = createInCombatPanelCalculator(catalog, ordinaryRelevanceInput)
const ordinaryMetadata = ordinaryCalculator.optimizerStatMetadata()
assert.ok(ordinaryMetadata.relevantStatIds.includes("atkFlat"))
for (const irrelevantStat of ["defFlat", "defPct", "sharpDmgBonus", "lacerationDmg"]) {
    assert.equal(
        ordinaryMetadata.relevantStatIds.includes(irrelevantStat),
        false,
        `ordinary direct damage must not mark ${irrelevantStat} as relevant`,
    )
}
const ordinaryExact = optimizeDriveDiscs(catalog, ordinaryRelevanceStore, {
    ...ordinaryRelevanceInput,
    settings: {
        ...ordinaryRelevanceInput.settings,
        algorithm: "exact-super-bound",
        enableUpperBoundPruning: false,
    },
})
const ordinaryHeuristic = optimizeDriveDiscs(catalog, ordinaryRelevanceStore, {
    ...ordinaryRelevanceInput,
    settings: {
        ...ordinaryRelevanceInput.settings,
        algorithm: "heuristic-potential",
    },
})
assert.deepEqual(
    ordinaryExact.metrics.candidateCountsBySlot,
    { 1: 2, 2: 2, 3: 2, 4: 2, 5: 2, 6: 2 },
    "strict exact should retain both ordinary-role candidates in every slot",
)
assert.equal(ordinaryExact.metrics.estimatedCombinationCount, 64)
assert.ok(ordinaryHeuristic.results.length > 0)
assert.deepEqual(
    ordinaryHeuristic.metrics.candidateCountsBySlot,
    { 1: 1, 2: 1, 3: 1, 4: 1, 5: 1, 6: 1 },
    "heuristic should retain the relevant ordinary-role candidate in every slot",
)
assert.equal(ordinaryHeuristic.metrics.estimatedCombinationCount, 1)
assert.deepEqual(
    ordinaryHeuristic.results[0].driveDiscs.map(item => item.id),
    ordinaryExact.results[0].driveDiscs.map(item => item.id),
    "heuristic should keep the useful ordinary-role candidate instead of irrelevant sharp stats",
)
assert.ok(ordinaryHeuristic.results[0].driveDiscs.every(item => item.id.startsWith("soldier-atk-")))
assert.ok(Math.abs(ordinaryHeuristic.results[0].score - ordinaryExact.results[0].score) < 1e-9)

const asyncProgressSnapshots = []
const progressProbe = await optimizeDriveDiscsAsync(catalog, store, optimizerInput(), {
    onProgress: progress => asyncProgressSnapshots.push(progress),
})
assert.ok(progressProbe.results.length > 0)
const provisionalTop = asyncProgressSnapshots.find(progress => Array.isArray(progress.currentResults) && progress.currentResults.length)
assert.ok(provisionalTop, "async progress must expose the current top results")
assert.ok(provisionalTop.currentResults.every(row => Array.isArray(row.driveDiscs)), "provisional top results must include drive disc snapshots")
assert.ok(provisionalTop.currentResults[0].rank >= 1)

const parallel = await optimizeDriveDiscsAsync(catalog, store, optimizerInput({
    settings: {
        algorithm: "exact-super-bound-parallel",
        workerCount: 2,
    },
}))
assert.equal(parallel.metrics.algorithmId, "exact-super-bound-parallel")
assert.equal(parallel.metrics.strictExact, true)
assert.equal(parallel.metrics.workerCount, 2)
assert.ok(parallel.metrics.parallelTaskCount > 0)
assert.equal(parallel.metrics.completedTaskCount, parallel.metrics.parallelTaskCount)
assert.equal(parallel.metrics.freeTwoPieceAutoSetCount, exact.metrics.freeTwoPieceAutoSetCount)
assert.equal(parallel.metrics.freeFourTwoPlanCount, exact.metrics.freeFourTwoPlanCount)
assert.equal(parallel.metrics.freeSixPiecePlanCount, exact.metrics.freeSixPiecePlanCount)
assert.deepEqual(
    parallel.results.map(result => Number(result.score.toFixed(6))),
    exact.results.map(result => Number(result.score.toFixed(6))),
)
assert.deepEqual(
    parallel.results.map(result => result.driveDiscs.map(item => item.id).join("|")).sort(),
    exact.results.map(result => result.driveDiscs.map(item => item.id).join("|")).sort(),
)

const fangedSet = "fanged_metal"
const fangedStore = storeWithFourPieceSet(fangedSet)
const fangedAuto = optimizeDriveDiscs(catalog, fangedStore, optimizerInput({
    settings: {
        fourPieceSetId: fangedSet,
    },
}))
const fangedManualZeroInput = optimizerInput({
    settings: {
        fourPieceSetId: fangedSet,
        fourPieceBuffMode: "manual",
        fourPieceBuffRuntimeInputs: {
            [`driveDisc4pc:${fangedSet}.self`]: {
                coverage: 0,
            },
        },
    },
})
const fangedManualZero = optimizeDriveDiscs(catalog, fangedStore, fangedManualZeroInput)
const fangedManualZeroLegacy = optimizeDriveDiscs(catalog, fangedStore, {
    ...fangedManualZeroInput,
    settings: {
        ...fangedManualZeroInput.settings,
        algorithm: "exact-legacy",
    },
})
const fangedManualZeroNoPrune = optimizeDriveDiscs(catalog, fangedStore, {
    ...fangedManualZeroInput,
    settings: {
        ...fangedManualZeroInput.settings,
        enableUpperBoundPruning: false,
    },
})
const fangedZeroEffect = fangedManualZero.results[0].data.inCombat.activeEffects
    .find(item => item.key === `driveDisc4pc:${fangedSet}.self`)
assert.ok(fangedAuto.results[0].score > fangedManualZero.results[0].score)
assert.equal(fangedManualZero.settings.fourPieceBuffMode, "manual")
assert.equal(fangedZeroEffect?.runtime?.coverage, undefined)
assert.equal(fangedZeroEffect?.runtime?.effects?.effect_03c221a712?.coverage, 0)
assert.equal(fangedZeroEffect?.resolvedStats?.find(item => item.stat === "dmgBonus")?.value, 0)
assert.deepEqual(resultIds(fangedManualZero), resultIds(fangedManualZeroLegacy))
assert.deepEqual(resultScores(fangedManualZero), resultScores(fangedManualZeroLegacy))
assert.deepEqual(resultIds(fangedManualZero), resultIds(fangedManualZeroNoPrune))
assert.deepEqual(resultScores(fangedManualZero), resultScores(fangedManualZeroNoPrune))

// Subsequent catalog changes must not replace settings already resolved by the browser.
const changedPreferences = { ...catalog, agentsMap: new Map(catalog.agentsMap) }
const currentAgent = catalog.agentsMap.get(exampleInput.agentId)
changedPreferences.agentsMap.set(exampleInput.agentId, {
    ...currentAgent,
    preferredDriveDiscs: {
        ...currentAgent.preferredDriveDiscs,
        defaultFourPieceBuffRuntimeInputs: fangedManualZeroInput.settings.fourPieceBuffRuntimeInputs,
    },
})
for (const [resolved, expected] of [[true, fangedAuto], [false, fangedManualZero]]) {
    const result = optimizeDriveDiscs(changedPreferences, fangedStore, optimizerInput({
        settings: { fourPieceSetId: fangedSet, fourPieceBuffMode: "manual", fourPieceBuffDefaultsResolved: resolved },
    }))
    assert.deepEqual(resultScores(result), resultScores(expected))
}

const branchBladeSet = "scanner-set-48ee0a14625f"
const branchBladeStore = storeWithFourPieceSet(branchBladeSet)
const branchBladeCritDmgDisabledInput = optimizerInput({
    settings: {
        fourPieceSetId: branchBladeSet,
        fourPieceBuffMode: "manual",
        fourPieceBuffRuntimeInputs: {
            [`driveDisc4pc:${branchBladeSet}.self`]: {
                coverage: 1,
                effects: {
                    effect_d8w3n6px: {
                        enabled: false,
                    },
                    effect_l5c9r2qa: {
                        enabled: true,
                    },
                },
            },
        },
    },
})
const branchBladeCritDmgDisabled = optimizeDriveDiscs(catalog, branchBladeStore, branchBladeCritDmgDisabledInput)
const branchBladeCritDmgDisabledLegacy = optimizeDriveDiscs(catalog, branchBladeStore, {
    ...branchBladeCritDmgDisabledInput,
    settings: {
        ...branchBladeCritDmgDisabledInput.settings,
        algorithm: "exact-legacy",
    },
})
const branchBladeEffect = branchBladeCritDmgDisabled.results[0].data.inCombat.activeEffects
    .find(item => item.key === `driveDisc4pc:${branchBladeSet}.self`)
assert.equal(branchBladeEffect?.resolvedStats?.find(item => item.stat === "critDmg"), undefined)
assert.equal(branchBladeEffect?.resolvedStats?.find(item => item.stat === "critRate")?.value, 0.12)
assert.deepEqual(resultIds(branchBladeCritDmgDisabled), resultIds(branchBladeCritDmgDisabledLegacy))
assert.deepEqual(resultScores(branchBladeCritDmgDisabled), resultScores(branchBladeCritDmgDisabledLegacy))

const yunkuiSet = "yunkui_tales"
const yunkuiStore = storeWithFourPieceSet(yunkuiSet)
const yunkuiManualZeroStackInput = optimizerInput({
    settings: {
        fourPieceSetId: yunkuiSet,
        fourPieceBuffMode: "manual",
        fourPieceBuffRuntimeInputs: {
            [`driveDisc4pc:${yunkuiSet}.self`]: {
                coverage: 1,
                effects: {
                    effect_yunkui_tales_4pc_crit_rate: {
                        stacks: 0,
                    },
                },
            },
        },
    },
})
const yunkuiManualZeroStack = optimizeDriveDiscs(catalog, yunkuiStore, yunkuiManualZeroStackInput)
const yunkuiManualMaxStack = optimizeDriveDiscs(catalog, yunkuiStore, optimizerInput({
    settings: {
        fourPieceSetId: yunkuiSet,
        fourPieceBuffMode: "manual",
        fourPieceBuffRuntimeInputs: {
            [`driveDisc4pc:${yunkuiSet}.self`]: {
                coverage: 1,
                effects: {
                    effect_yunkui_tales_4pc_crit_rate: {
                        stacks: 3,
                    },
                },
            },
        },
    },
}))
const yunkuiManualZeroStackLegacy = optimizeDriveDiscs(catalog, yunkuiStore, {
    ...yunkuiManualZeroStackInput,
    settings: {
        ...yunkuiManualZeroStackInput.settings,
        algorithm: "exact-legacy",
    },
})
const yunkuiManualZeroStackParallel = await optimizeDriveDiscsAsync(catalog, yunkuiStore, {
    ...yunkuiManualZeroStackInput,
    settings: {
        ...yunkuiManualZeroStackInput.settings,
        algorithm: "exact-super-bound-parallel",
        workerCount: 2,
    },
})
const yunkuiZeroStackEffect = yunkuiManualZeroStack.results[0].data.inCombat.activeEffects
    .find(item => item.key === `driveDisc4pc:${yunkuiSet}.self`)
assert.ok(yunkuiManualMaxStack.results[0].score > yunkuiManualZeroStack.results[0].score)
assert.equal(
    yunkuiZeroStackEffect?.runtime?.effects?.effect_yunkui_tales_4pc_crit_rate?.stacks,
    0,
)
assert.equal(
    yunkuiZeroStackEffect?.resolvedStats?.find(item => item.stat === "critRate")?.value,
    0,
)
assert.deepEqual(resultIds(yunkuiManualZeroStack), resultIds(yunkuiManualZeroStackLegacy))
assert.deepEqual(resultScores(yunkuiManualZeroStack), resultScores(yunkuiManualZeroStackLegacy))
assert.deepEqual(resultIds(yunkuiManualZeroStackParallel).sort(), resultIds(yunkuiManualZeroStack).sort())
assert.deepEqual(resultScores(yunkuiManualZeroStackParallel), resultScores(yunkuiManualZeroStack))

const miyabi = catalog.agentsMap.get("hoshimi_miyabi")
assert.ok(miyabi.defaultCalculationConfig, "Miyabi should expose an admin default calculation config")
const miyabiDefaultDamage = calculateInCombatPanel(catalog, {
    agentId: "hoshimi_miyabi",
    coreSkillLevel: "F",
    wEngineId: "hailfall_star_palace",
    wEngineModificationLevel: 1,
    driveDiscs: [],
    combatBuffs: { activeBuffIds: [] },
    damage: miyabi.defaultCalculationConfig,
})
assert.equal(miyabiDefaultDamage.damage.events.length, 8)
const miyabiDisorder = miyabiDefaultDamage.damage.events.find(event => event.id === "miyabi_frozen_disorder")
assert.equal(miyabiDisorder?.kind, "anomaly")
assert.equal(miyabiDisorder?.settlementType, "disorder")
assert.equal(miyabiDisorder?.input?.anomalyEffect, "frost_frozen")
assert.equal(miyabiDisorder?.input?.durationSeconds, 20)
assert.equal(miyabiDisorder?.input?.count, 2)
assert.ok(miyabiDefaultDamage.damage.events.some(event => event.id === "miyabi_shatter" && event.kind === "anomaly"))
assert.ok(miyabiDefaultDamage.damage.events.some(event => event.id === "direct-7" && event.input?.skillSource?.moveId === "quick_support_flower_wind"))
assert.ok(miyabiDefaultDamage.damage.events.some(event => event.id === "direct-8" && event.input?.skillSource?.moveId === "frostburn_break"))

const preview = previewDriveDiscOptimization(catalog, store, optimizerInput())
assert.equal(preview.metrics.estimatedCombinationCount, exact.metrics.estimatedCombinationCount)
assert.deepEqual(preview.metrics.candidateCountsBySlot, exact.metrics.candidateCountsBySlot)

const set22Input = optimizerInput({ settings: { twoPieceSetId: twoSet } })
const set22 = optimizeDriveDiscs(catalog, store, set22Input)
const set22GenericKernel = optimizeDriveDiscs(catalog, store, {
    ...set22Input,
    settings: {
        ...set22Input.settings,
        enableSpecializedScoreKernel: false,
        enableSuffixFrontierCache: false,
    },
})
const set22Brute = bruteForce(set22Input)
assert.equal(set22.results[0].driveDiscs.map(item => item.id).join("|"), set22Brute[0].ids)
assert.deepEqual(resultIds(set22), resultIds(set22GenericKernel))
assert.deepEqual(resultScores(set22), resultScores(set22GenericKernel))
if (set22.metrics.scoreKernel === "compiled-dense") {
    assert.ok(Number(set22.metrics.specializedScorePlanCount ?? 0) > 0)
    assert.ok(Number(set22.metrics.specializedScoreCalls ?? 0) > 0)
} else {
    assert.equal(Number(set22.metrics.specializedScorePlanCount ?? 0), 0)
    assert.equal(Number(set22.metrics.specializedScoreCalls ?? 0), 0)
}
assert.ok(Number(set22.metrics.suffixFrontierRawCount ?? 0) >= Number(set22.metrics.suffixFrontierCompressedCount ?? 0))
assert.equal(
    set22.results[0].data.outOfCombat.appliedEffects.filter(item => item.key.endsWith(".twoPiece")).length,
    2,
    "4+2 candidates should activate both set 2-piece effects",
)
assert.ok(
    set22.results[0].data.inCombat.activeEffects.some(item => item.key === `driveDisc4pc:${fourSet}.self`),
    "4+2 candidates should automatically apply the wearer 4-piece Buff",
)

const multiTwoPieceInput = optimizerInput({ settings: { twoPieceSetIds: [twoSet, thirdSet] } })
const multiTwoPiece = optimizeDriveDiscs(catalog, store, multiTwoPieceInput)
const multiTwoPieceBrute = bruteForce(multiTwoPieceInput)
assert.equal(multiTwoPiece.results[0].driveDiscs.map(item => item.id).join("|"), multiTwoPieceBrute[0].ids)
assert.deepEqual(multiTwoPiece.settings.twoPieceSetIds, [twoSet, thirdSet])
assert.equal(
    multiTwoPiece.metrics.seedPlanCount,
    Math.min(multiTwoPiece.metrics.enumerationPlanCount, 768),
    "seed search should cover every eligible fixed-set plan before exact enumeration",
)
assert.ok(multiTwoPiece.results.every(result => {
    const counts = result.driveDiscs.reduce((map, item) => map.set(item.setId, (map.get(item.setId) ?? 0) + 1), new Map())
    return (counts.get(fourSet) ?? 0) >= 4
        && ((counts.get(twoSet) ?? 0) >= 2 || (counts.get(thirdSet) ?? 0) >= 2)
}))

const limitedInput = optimizerInput({
    settings: {
        mainStatLimits: {
            4: ["critRate"],
        },
        minimums: {
            critRate: 50,
        },
    },
})
const limited = optimizeDriveDiscs(catalog, store, limitedInput)
assert.ok(limited.results.length > 0)
assert.ok(limited.results.every(result => result.driveDiscs.find(disc => disc.partition === 4).mainStat.stat === "critRate"))
assert.ok(limited.results.every(result => result.data.outOfCombat.panel.critRate >= 0.5))

const panelConstraintStore = {
    ...store,
    driveDiscs: store.driveDiscs.filter(item => /^f[1-6]$/.test(item.id)),
}
const panelConstraintManualStats = [
    { id: "constraint-atk", stat: "atkFlat", value: 1000, mode: "flat" },
    { id: "constraint-proficiency", stat: "anomalyProficiency", value: 100, mode: "flat" },
    { id: "constraint-crit-rate", stat: "critRate", value: 30, mode: "pct" },
    { id: "constraint-crit-dmg", stat: "critDmg", value: 60, mode: "pct" },
]
const panelConstraintStats = ["atk", "anomalyProficiency", "critRate", "critDmg"]
const panelConstraintAlgorithms = ["exact-super-bound", "heuristic-potential", "exact-legacy"]
const displayMinimumValue = (stat, value) => ["critRate", "critDmg"].includes(stat) ? value * 100 : value
const panelConstraintInput = (algorithm, minimums = {}) => optimizerInput({
    combatBuffs: {
        activeBuffIds: [],
        manualStats: panelConstraintManualStats,
    },
    settings: {
        algorithm,
        minimums,
    },
})
const panelConstraintBaseline = optimizeDriveDiscs(
    catalog,
    panelConstraintStore,
    panelConstraintInput("exact-super-bound"),
)
assert.equal(panelConstraintBaseline.results.length, 1, "Panel constraint fixture should have one legal combination")
const panelConstraintOutOfCombat = panelConstraintBaseline.results[0].data.outOfCombat.panel
const panelConstraintInCombat = panelConstraintBaseline.results[0].data.inCombat.panel
for (const stat of panelConstraintStats) {
    assert.ok(
        panelConstraintInCombat[stat] > panelConstraintOutOfCombat[stat],
        `${stat} fixture should gain an in-combat-only bonus`,
    )
}
// Use values typed in the browser, not a threshold derived from the computed float.
const decimalStore = {
    ...store,
    driveDiscs: [1, 2, 3, 4, 5, 6].map(slot => disc(`decimal-${slot}`, slot <= 4 ? fourSet : twoSet, slot, slotMain[slot], [
        ...(slot === 4 ? [] : [{ stat: "critRate", value: 9.6, mode: "pct" }]),
        { stat: "critDmg", value: slot <= 2 ? 9.6 : 4.8, mode: "pct" },
    ])),
}
for (const algorithm of panelConstraintAlgorithms) {
    for (const [critRate, critDmg, count] of [[99.4, 136.4, 1], [99.5, 136.4, 0], [99.4, 136.5, 0]]) {
        const input = panelConstraintInput(algorithm, { critRate, critDmg })
        input.settings.minimumPercentUnit = "percent"
        const result = optimizeDriveDiscs(catalog, decimalStore, input)
        assert.equal(result.results.length, count, `${algorithm} decimal limits ${critRate}/${critDmg}`)
    }
}

// A browser input of 1 means 1%, while an unmarked Node ratio of 1 still means 100%.
assert.ok(panelConstraintOutOfCombat.critRate > 0.02 && panelConstraintOutOfCombat.critRate < 1)
for (const algorithm of panelConstraintAlgorithms) {
    for (const [critRate, expected] of [[0.5, 1], [1, 1], [2, 1], [100, 0]]) {
        const input = panelConstraintInput(algorithm, { critRate })
        input.settings.minimumPercentUnit = "percent"
        assert.equal(optimizeDriveDiscs(catalog, panelConstraintStore, input).results.length, expected, algorithm + " " + critRate + "%")
    }
    assert.equal(optimizeDriveDiscs(catalog, panelConstraintStore, panelConstraintInput(algorithm, { critRate: 1 })).results.length, 0)
}
// Panel points use the final panel's unit even when their disc main stat is a percentage.
// Both the full scorer and the pruned search must reject this single legal set just above its actual value.
for (const stat of ["hp", "def", "impact", "anomalyMastery", "energyRegen", "penFlat", "penRatio"]) {
    const value = panelConstraintOutOfCombat[stat]
    assert.ok(Number.isFinite(value), stat)
    const threshold = stat === "penRatio" ? value * 100 : value
    for (const algorithm of panelConstraintAlgorithms) {
        const passing = panelConstraintInput(algorithm, { [stat]: threshold })
        passing.settings.minimumPercentUnit = "percent"
        assert.equal(optimizeDriveDiscs(catalog, panelConstraintStore, passing).results.length, 1, stat + " at threshold")
        const rejected = panelConstraintInput(algorithm, { [stat]: threshold + 0.1 })
        rejected.settings.minimumPercentUnit = "percent"
        assert.equal(optimizeDriveDiscs(catalog, panelConstraintStore, rejected).results.length, 0, stat + " above threshold")
    }
}
for (const stat of ["impact", "anomalyMastery", "energyRegen"]) {
    const above = panelConstraintOutOfCombat[stat] + 0.1
    assert.equal(optimizeDriveDiscs(catalog, panelConstraintStore, panelConstraintInput("exact-super-bound", { [stat]: above })).results.length, 0)
}

const passingPanelMinimums = Object.fromEntries(panelConstraintStats.map(stat => [
    stat,
    displayMinimumValue(stat, panelConstraintOutOfCombat[stat]),
]))
for (const algorithm of panelConstraintAlgorithms) {
    const passing = optimizeDriveDiscs(
        catalog,
        panelConstraintStore,
        panelConstraintInput(algorithm, passingPanelMinimums),
    )
    assert.equal(passing.results.length, 1, `${algorithm} should accept all four exact out-of-combat panel minimums`)
    for (const stat of panelConstraintStats) {
        const inCombatOnlyMinimum = displayMinimumValue(
            stat,
            (panelConstraintOutOfCombat[stat] + panelConstraintInCombat[stat]) / 2,
        )
        const rejected = optimizeDriveDiscs(
            catalog,
            panelConstraintStore,
            panelConstraintInput(algorithm, { [stat]: inCombatOnlyMinimum }),
        )
        assert.equal(
            rejected.results.length,
            0,
            `${algorithm} ${stat} minimum should ignore in-combat-only bonuses`,
        )
    }
}

const preferredCatalog = {
    ...catalog,
    agents: catalog.agents.map(agent => agent.id === exampleInput.agentId
        ? {
            ...agent,
            preferredDriveDiscs: {
                mainStatLimits: {
                    4: ["critRate"],
                },
            },
        }
        : agent),
}
preferredCatalog.agentsMap = new Map(preferredCatalog.agents.map(agent => [agent.id, agent]))
const preferredLimited = optimizeDriveDiscs(preferredCatalog, store, optimizerInput())
assert.ok(preferredLimited.results.length > 0)
assert.ok(preferredLimited.results.every(result => result.driveDiscs.find(disc => disc.partition === 4).mainStat.stat === "critRate"))
assert.equal(preferredLimited.settings.preferredMainStatLimits["4"][0], "critRate")
const explicitOverridesPreferred = optimizeDriveDiscs(preferredCatalog, store, optimizerInput({
    settings: {
        mainStatLimits: {
            4: ["atkPct"],
        },
    },
}))
assert.ok(explicitOverridesPreferred.results.length > 0)
assert.ok(explicitOverridesPreferred.results.every(result => result.driveDiscs.find(disc => disc.partition === 4).mainStat.stat === "atkPct"))

// Empty is a player choice; only an omitted slot inherits a recommendation.
for (const algorithm of ["exact-legacy", "exact-super-bound"]) {
    const input = optimizerInput({ settings: { algorithm, mainStatLimits: { 4: [] } } })
    const cleared = optimizeDriveDiscs(preferredCatalog, store, input)
    const unrestricted = optimizeDriveDiscs(catalog, store, input)
    assert.deepEqual(cleared.settings.mainStatLimits["4"], [])
    assert.deepEqual(cleared.settings.appliedPreferredMainStatLimits["4"], [])
    assert.deepEqual(cleared.results.map(row => [row.driveDiscs.map(disc => disc.id), row.score]),
        unrestricted.results.map(row => [row.driveDiscs.map(disc => disc.id), row.score]))
    assert.ok(cleared.metrics.candidateCountsBySlot["4"] > preferredLimited.metrics.candidateCountsBySlot["4"])
    const asyncCleared = await optimizeDriveDiscsAsync(preferredCatalog, store, input)
    assert.deepEqual(asyncCleared.results.map(row => [row.driveDiscs.map(disc => disc.id), row.score]),
        cleared.results.map(row => [row.driveDiscs.map(disc => disc.id), row.score]))
}

const preferredRanking = preferredLimited.results.map(row => [row.driveDiscs.map(disc => disc.id), row.score])
for (const legacyPreferredDriveDiscs of [
    { mainStats: { 4: ["critRate"] } },
    { 4: ["critRate"] },
    { mainStatLimits: { 4: "critRate" } },
]) {
    const legacyCatalog = {
        ...catalog,
        agents: catalog.agents.map(agent => agent.id === exampleInput.agentId
            ? { ...agent, preferredDriveDiscs: legacyPreferredDriveDiscs }
            : agent),
    }
    legacyCatalog.agentsMap = new Map(legacyCatalog.agents.map(agent => [agent.id, agent]))
    const legacyResult = optimizeDriveDiscs(legacyCatalog, store, optimizerInput())
    assert.deepEqual(legacyResult.settings.mainStatLimits["4"], ["critRate"])
    assert.deepEqual(legacyResult.results.map(row => [row.driveDiscs.map(disc => disc.id), row.score]), preferredRanking)
}
for (const equivalentSettings of [
    { mainStatLimits: { 4: null } },
    { mainStatLimits: { 4: "critRate" } },
    { mainStats: { 4: ["critRate"] } },
    { mainStatLimits: { 4: ["critRate", "critRate"] } },
]) {
    const equivalentResult = optimizeDriveDiscs(preferredCatalog, store, optimizerInput({ settings: equivalentSettings }))
    assert.equal(equivalentResult.metrics.candidateCountsBySlot["4"], preferredLimited.metrics.candidateCountsBySlot["4"])
    assert.deepEqual(equivalentResult.results.map(row => [row.driveDiscs.map(disc => disc.id), row.score]), preferredRanking)
}

const preferredDefaultSetCatalog = {
    ...catalog,
    agents: catalog.agents.map(agent => agent.id === exampleInput.agentId
        ? {
            ...agent,
            preferredDriveDiscs: {
                defaultSetId: thirdSet,
            },
        }
        : agent),
}
preferredDefaultSetCatalog.agentsMap = new Map(preferredDefaultSetCatalog.agents.map(agent => [agent.id, agent]))
const defaultSetLimited = optimizeDriveDiscs(preferredDefaultSetCatalog, store, optimizerInput({
    settings: {
        fourPieceSetId: undefined,
    },
}))
assert.equal(defaultSetLimited.settings.fourPieceSetId, thirdSet)
assert.ok(defaultSetLimited.results.length > 0)
assert.ok(defaultSetLimited.results.every(result => {
    const counts = result.driveDiscs.reduce((map, disc) => map.set(disc.setId, (map.get(disc.setId) ?? 0) + 1), new Map())
    return (counts.get(thirdSet) ?? 0) >= 4
}))

const allSame = optimizeDriveDiscs(catalog, store, optimizerInput({ settings: { twoPieceSetId: fourSet } }))
assert.ok(allSame.results.length > 0)
assert.equal(
    allSame.results[0].data.outOfCombat.appliedEffects.filter(item => item.key === `${fourSet}.twoPiece`).length,
    1,
    "6 same-set discs should activate the 2-piece effect only once",
)

const aliceFourSet = "fanged_metal"
const aliceTwoSet = "phaethons_melody"
const aliceSlotMain = {
    1: { stat: "hpFlat", value: 2200 },
    2: { stat: "atkFlat", value: 316 },
    3: { stat: "defFlat", value: 184 },
    4: { stat: "anomalyProficiency", value: 92 },
}
const aliceStore = {
    ...store,
    driveDiscs: [
        ...[1, 2, 3, 4].flatMap(slot => [
            disc(`alice-ap-${slot}`, aliceFourSet, slot, aliceSlotMain[slot], [
                { stat: "anomalyProficiency", value: 9 },
            ]),
            disc(`alice-atk-${slot}`, aliceFourSet, slot, aliceSlotMain[slot], [
                { stat: "atkPct", value: 6, mode: "pct" },
            ]),
        ]),
        disc("alice-physical-5", aliceTwoSet, 5, { stat: "physicalDmg", value: 30, mode: "pct" }),
        disc("alice-mastery-6", aliceTwoSet, 6, { stat: "anomalyMastery", value: 30, mode: "pct" }),
        disc("alice-atk-6", aliceTwoSet, 6, { stat: "atkPct", value: 30, mode: "pct" }),
    ],
}
const aliceOptimizerInput = {
    agentId: "alice_thymefield",
    coreSkillLevel: "F",
    wEngineId: "tenfold_starforge",
    wEngineModificationLevel: 1,
    combatBuffs: {
        activeBuffIds: [
            "agent:alice_thymefield.corePassive",
            "agent:alice_thymefield.additionalAbility",
        ],
    },
    damage: catalog.agentsMap.get("alice_thymefield").defaultCalculationConfig,
    settings: {
        objective: "damage",
        fourPieceSetId: aliceFourSet,
        twoPieceSetId: aliceTwoSet,
        mainStatLimits: {
            6: ["anomalyMastery", "atkPct"],
        },
        algorithm: "exact-super-bound",
    },
}
const aliceExact = optimizeDriveDiscs(catalog, aliceStore, aliceOptimizerInput)
const aliceLegacy = optimizeDriveDiscs(catalog, aliceStore, {
    ...aliceOptimizerInput,
    settings: {
        ...aliceOptimizerInput.settings,
        algorithm: "exact-legacy",
    },
})
assert.equal(aliceExact.results.length, 10, "Alice strict optimizer fixture should return a full Top 10")
assert.deepEqual(resultIds(aliceExact), resultIds(aliceLegacy), "Alice strict and legacy Top 10 IDs should match")
assert.deepEqual(resultScores(aliceExact), resultScores(aliceLegacy), "Alice strict and legacy Top 10 scores should match")
assert.equal(
    aliceExact.results[0].driveDiscs.find(item => Number(item.partition) === 6)?.mainStat?.stat,
    "anomalyMastery",
    "Corrected mastery scaling should let Alice select the mastery slot 6 when it scores higher",
)
assert.equal(aliceExact.results[0].data.outOfCombat.panel.anomalyMastery, 195.96)
assert.equal(aliceExact.results[0].data.outOfCombat.bonusTotals.anomalyMasteryPct, 0.38)

const noResult = optimizeDriveDiscs(catalog, store, optimizerInput({ settings: { fourPieceSetId: "shadow_harmony" } }))
assert.equal(noResult.results.length, 0)
assert.equal(noResult.error.isError, true)

const tempDir = await mkdtemp(path.join(os.tmpdir(), "zzz-loadout-"))
const saved = await upsertDriveDiscLoadout(tempDir, {
    agentId: "ye_shunguang",
    name: "测试套装",
    driveDiscIdsBySlot: {
        1: "f1",
        2: "f2",
        3: "f3",
        4: "f4",
        5: "f5",
        6: "f6",
    },
})
assert.equal(saved.loadout.agentId, "ye_shunguang")
assert.equal((await loadUserDriveDiscStore(tempDir)).driveDiscLoadouts.length, 1)
const deleted = await deleteDriveDiscLoadout(tempDir, saved.loadout.id)
assert.equal(deleted.deleted, true)
assert.equal((await loadUserDriveDiscStore(tempDir)).driveDiscLoadouts.length, 0)

await upsertDriveDiscLoadout(tempDir, {
    agentId: "ye_shunguang",
    name: "待清空套装",
    driveDiscIdsBySlot: {
        1: "f1",
        2: "f2",
        3: "f3",
        4: "f4",
        5: "f5",
        6: "f6",
    },
})
const cleared = await clearUserDriveDiscStore(tempDir)
assert.deepEqual(cleared.previous, {
    imports: 0,
    driveDiscs: 0,
    driveDiscLoadouts: 1,
})
assert.equal(cleared.store.owners.length, 1)
assert.equal(cleared.store.driveDiscLoadouts.length, 0)
assert.equal(cleared.store.driveDiscs.length, 0)
assert.equal(cleared.store.imports.length, 0)

// 1. Cleared minimums ({ atk: null, critRate: "" }) must NOT trigger minimum-panel fallback
//    or disable objectiveScalar / releaseIntervalBound; real minimums on Release must still
//    use true interval bounds and prune infeasible/suboptimal subtrees while matching brute force.
{
    const aria = catalog.agentsMap.get("aria")
    const ariaWeapon = catalog.wEngines.find(w => w.relatedAgentId === "aria")
    const ariaFour = "aria_of_the_shining"
    const ariaTwo = "hormone_punk"
    const ariaResolved = resolveDefaultCalculationConfig(aria.defaultCalculationConfig, 0, 0)
    const ariaDiscs = [
        ...[1, 2, 3].flatMap(slot => [
            disc(`ar-f-${slot}-a`, ariaFour, slot, slot === 1 ? { stat: "hpFlat", value: 2200 } : slot === 2 ? { stat: "atkFlat", value: 316 } : { stat: "defFlat", value: 184 }, [
                { stat: "anomalyProficiency", value: 27 }, { stat: "atkPct", value: 9, mode: "pct" },
            ]),
            disc(`ar-f-${slot}-b`, ariaFour, slot, slot === 1 ? { stat: "hpFlat", value: 2200 } : slot === 2 ? { stat: "atkFlat", value: 316 } : { stat: "defFlat", value: 184 }, [
                { stat: "anomalyProficiency", value: 9 }, { stat: "atkFlat", value: 19 },
            ]),
            disc(`ar-t-${slot}-a`, ariaTwo, slot, slot === 1 ? { stat: "hpFlat", value: 2200 } : slot === 2 ? { stat: "atkFlat", value: 316 } : { stat: "defFlat", value: 184 }, [
                { stat: "anomalyProficiency", value: 18 }, { stat: "atkPct", value: 6, mode: "pct" },
            ]),
        ]),
        disc("ar-f-4-a", ariaFour, 4, { stat: "anomalyProficiency", value: 92 }, [{ stat: "atkPct", value: 9, mode: "pct" }]),
        disc("ar-f-4-b", ariaFour, 4, { stat: "atkPct", value: 30, mode: "pct" }, [{ stat: "anomalyProficiency", value: 18 }]),
        disc("ar-t-4-a", ariaTwo, 4, { stat: "anomalyProficiency", value: 92 }, [{ stat: "atkPct", value: 6, mode: "pct" }]),
        disc("ar-f-5-a", ariaFour, 5, { stat: "etherDmg", value: 30, mode: "pct" }, [{ stat: "anomalyProficiency", value: 27 }]),
        disc("ar-f-5-b", ariaFour, 5, { stat: "atkPct", value: 30, mode: "pct" }, [{ stat: "anomalyProficiency", value: 9 }]),
        disc("ar-t-5-a", ariaTwo, 5, { stat: "penRatio", value: 24, mode: "pct" }, [{ stat: "anomalyProficiency", value: 18 }]),
        disc("ar-f-6-a", ariaFour, 6, { stat: "anomalyMastery", value: 30, mode: "pct" }, [{ stat: "atkPct", value: 9, mode: "pct" }]),
        disc("ar-f-6-b", ariaFour, 6, { stat: "atkPct", value: 30, mode: "pct" }, [{ stat: "anomalyProficiency", value: 18 }]),
        disc("ar-t-6-a", ariaTwo, 6, { stat: "anomalyMastery", value: 30, mode: "pct" }, [{ stat: "atkPct", value: 6, mode: "pct" }]),
    ]
    const ariaStore = { ...store, driveDiscs: ariaDiscs }
    const ariaBaseInput = {
        agentId: "aria",
        coreSkillLevel: "F",
        cinemaLevel: 0,
        wEngineId: ariaWeapon.id,
        wEngineModificationLevel: 1,
        combatBuffs: {
            activeBuffIds: [
                "agent:aria.corePassive",
                "agent:aria.additionalAbility",
                `wEngine:${ariaWeapon.id}.self`,
                `driveDisc4pc:${ariaFour}.self`,
            ],
        },
        damage: {
            agentLevel: 60,
            mode: ariaResolved.mode ?? "custom",
            events: ariaResolved.events,
            target: { presetId: "deadly_assault" },
        },
        settings: {
            fourPieceSetId: ariaFour,
            twoPieceSetIds: [ariaTwo],
            mainStatLimits: { 4: [], 5: [], 6: [] },
            objective: "damage",
            algorithm: "exact-super-bound",
            disableParallel: true,
        },
    }
    const clearedMinRes = optimizeDriveDiscs(catalog, ariaStore, {
        ...ariaBaseInput,
        settings: { ...ariaBaseInput.settings, minimums: { atk: null, critRate: "" } },
    })
    assert.ok(clearedMinRes.metrics.objectiveScalarPlanCount > 0, "Cleared null/blank minimums must not disable objectiveScalar")
    assert.equal(clearedMinRes.metrics.objectiveScalarFallbackReason, null)
    assert.equal(clearedMinRes.metrics.releaseIntervalBoundEnabled, true)

    const realMinExact = optimizeDriveDiscs(catalog, ariaStore, {
        ...ariaBaseInput,
        settings: { ...ariaBaseInput.settings, minimums: { atk: 2400 } },
    })
    const realMinBrute = optimizeDriveDiscs(catalog, ariaStore, {
        ...ariaBaseInput,
        settings: { ...ariaBaseInput.settings, minimums: { atk: 2400 }, algorithm: "exact-legacy", enableUpperBoundPruning: false },
    })
    assert.ok(realMinExact.results.length > 0, "Aria real minimum fixture should have feasible builds")
    assert.equal(realMinExact.metrics.releaseIntervalBoundEnabled, true, "Aria with real minimums should keep interval-bound safety enabled")
    assert.ok(realMinExact.metrics.prunedBySuperBound > 0, "Aria with real minimums should prune infeasible/suboptimal subtrees")
    assert.deepEqual(resultIds(realMinExact), resultIds(realMinBrute))
    assert.deepEqual(resultScores(realMinExact), resultScores(realMinBrute))

    // An empty branch must not hide the bound actually used on a later branch.
    for (const fourPieceSetIds of [["woodpecker_electro", ariaFour], [ariaFour, "woodpecker_electro"]]) {
        const combined = optimizeDriveDiscs(catalog, ariaStore, {
            ...ariaBaseInput,
            settings: { ...ariaBaseInput.settings, fourPieceSetIds, minimums: { atk: 2400 } },
        })
        assert.equal(combined.metrics.fourPieceSetCount, 2)
        assert.equal(combined.metrics.releaseIntervalBoundEnabled, true)
        assert.ok(combined.metrics.prunedBySuperBound > 0)
        assert.deepEqual(resultIds(combined), resultIds(realMinBrute))
        assert.deepEqual(resultScores(combined), resultScores(realMinBrute))
    }
}

// 2. External anomaly source snapshot on Release must disable unsafe upper-bound pruning and match brute force.
{
    const vivian = catalog.agentsMap.get("vivian")
    const vivianWeapon = catalog.wEngines.find(w => w.relatedAgentId === "vivian")
    const vivFour = "phaethons_melody"
    const vivTwo = "hormone_punk"
    const vivDiscs = [1, 2, 3, 4, 5, 6].flatMap(slot => {
        const main = slot === 1 ? { stat: "hpFlat", value: 2200 }
            : slot === 2 ? { stat: "atkFlat", value: 316 }
                : slot === 3 ? { stat: "defFlat", value: 184 }
                    : slot === 4 ? { stat: "anomalyProficiency", value: 92 }
                        : slot === 5 ? { stat: "etherDmg", value: 30, mode: "pct" }
                            : { stat: "anomalyMastery", value: 30, mode: "pct" }
        return [
            disc(`vf-${slot}-a`, vivFour, slot, main, [{ stat: "anomalyProficiency", value: 27 }]),
            disc(`vf-${slot}-b`, vivFour, slot, main, [{ stat: "anomalyProficiency", value: 9 }]),
            disc(`vt-${slot}-a`, vivTwo, slot, main, [{ stat: "anomalyProficiency", value: 18 }]),
        ]
    })
    const vivStore = { ...store, driveDiscs: vivDiscs }
    const extReleaseInput = {
        agentId: "vivian",
        coreSkillLevel: "F",
        cinemaLevel: 0,
        wEngineId: vivianWeapon.id,
        wEngineModificationLevel: 1,
        combatBuffs: {
            activeBuffIds: [
                "agent:vivian.corePassive",
                "agent:vivian.additionalAbility",
                `wEngine:${vivianWeapon.id}.self`,
                `driveDisc4pc:${vivFour}.self`,
            ],
        },
        damage: {
            agentLevel: 60,
            mode: "anomaly",
            selectedEventId: "ext-rel",
            events: [{
                id: "ext-rel",
                kind: "anomaly",
                settlementType: "release",
                anomalyEffect: "burn",
                triggerActorRef: { agentId: "vivian", profileId: vivian.anomalyReleaseProfiles[0].id },
                anomalySource: {
                    actorRef: { agentId: "burnice_white" },
                    snapshot: {
                        schemaVersion: 1,
                        agentId: "burnice_white",
                        agentLevel: 60,
                        panel: { atk: 2800, anomalyProficiency: 380, anomalyMastery: 160, dmgBonus: 0.3, fireDmg: 0.3, penRatio: 0, penFlat: 0 },
                        outOfCombatPanel: { atk: 2400, anomalyProficiency: 350, anomalyMastery: 160 },
                        buffTotals: { damageModifiers: [] },
                    },
                },
                count: 1,
                stunned: true,
            }],
            target: { presetId: "deadly_assault" },
        },
        settings: {
            fourPieceSetId: vivFour,
            twoPieceSetIds: [vivTwo],
            mainStatLimits: { 4: [], 5: [], 6: [] },
            objective: "damage",
            disableParallel: true,
        },
    }
    const extExact = optimizeDriveDiscs(catalog, vivStore, {
        ...extReleaseInput,
        settings: { ...extReleaseInput.settings, algorithm: "exact-super-bound" },
    })
    const extBrute = optimizeDriveDiscs(catalog, vivStore, {
        ...extReleaseInput,
        settings: { ...extReleaseInput.settings, algorithm: "exact-legacy", enableUpperBoundPruning: false },
    })
    assert.equal(extExact.metrics.releaseIntervalBoundEnabled, false)
    assert.equal(extExact.metrics.prunedBySuperBound, 0, "External-source release without interval bound must not prune")
    assert.deepEqual(resultIds(extExact), resultIds(extBrute))
    assert.deepEqual(resultScores(extExact), resultScores(extBrute))
}

// 3. Non-monotonic outOfCombatStat.max manual effect must disable super-bound pruning and match brute force.
{
    const nonMonoDiscs = [
        ...[1, 2, 3].flatMap(slot => {
            const main = slot === 1 ? { stat: "hpFlat", value: 2200 } : slot === 2 ? { stat: "atkFlat", value: 316 } : { stat: "defFlat", value: 184 }
            return [
                disc(`nm-f-${slot}-low`, "woodpecker_electro", slot, main, [{ stat: "critRate", value: 7.2, mode: "pct" }, { stat: "critDmg", value: 14.4, mode: "pct" }]),
                disc(`nm-f-${slot}-hi`, "woodpecker_electro", slot, main, [{ stat: "atkPct", value: 15, mode: "pct" }, { stat: "atkFlat", value: 76 }]),
            ]
        }),
        disc("nm-f-4-low", "woodpecker_electro", 4, { stat: "critDmg", value: 48, mode: "pct" }, [{ stat: "critRate", value: 7.2, mode: "pct" }]),
        disc("nm-f-4-hi", "woodpecker_electro", 4, { stat: "atkPct", value: 30, mode: "pct" }, [{ stat: "atkFlat", value: 76 }]),
        disc("nm-t-5-low", "hormone_punk", 5, { stat: "electricDmg", value: 30, mode: "pct" }, [{ stat: "critRate", value: 7.2, mode: "pct" }]),
        disc("nm-t-5-hi", "hormone_punk", 5, { stat: "atkPct", value: 30, mode: "pct" }, [{ stat: "atkFlat", value: 76 }]),
        disc("nm-t-6-low", "hormone_punk", 6, { stat: "impact", value: 18, mode: "pct" }, [{ stat: "critDmg", value: 14.4, mode: "pct" }]),
        disc("nm-t-6-hi", "hormone_punk", 6, { stat: "atkPct", value: 30, mode: "pct" }, [{ stat: "atkFlat", value: 76 }]),
    ]
    const nonMonoStore = { ...store, driveDiscs: nonMonoDiscs }
    const nonMonoInput = {
        agentId: "anby_demara",
        coreSkillLevel: "F",
        wEngineId: catalog.wEngines[0].id,
        combatBuffs: {
            activeBuffIds: [],
            manualEffects: [{
                id: "cap-atk-bonus",
                effects: [{
                    id: "cap-dmg",
                    type: "fixed",
                    target: { kind: "default" },
                    stat: "dmgBonus",
                    mode: "pct",
                    value: 500,
                    requirement: { outOfCombatStat: { stat: "atk", max: 2100 } },
                }],
            }],
        },
        damage: {
            agentLevel: 60,
            mode: "single",
            events: [{ id: "d1", kind: "direct", skillMultiplier: 500, critMode: "expected", count: 1, stunned: true }],
            target: { presetId: "deadly_assault" },
        },
        settings: {
            fourPieceSetId: "woodpecker_electro",
            twoPieceSetIds: ["hormone_punk"],
            mainStatLimits: { 4: [], 5: [], 6: [] },
            objective: "damage",
            disableParallel: true,
        },
    }
    const nmExact = optimizeDriveDiscs(catalog, nonMonoStore, {
        ...nonMonoInput,
        settings: { ...nonMonoInput.settings, algorithm: "exact-super-bound" },
    })
    const nmBrute = optimizeDriveDiscs(catalog, nonMonoStore, {
        ...nonMonoInput,
        settings: { ...nonMonoInput.settings, algorithm: "exact-legacy", enableUpperBoundPruning: false },
    })
    assert.equal(nmExact.metrics.prunedBySuperBound, 0, "Non-monotonic outOfCombatStat.max must disable super-bound pruning")
    assert.deepEqual(resultIds(nmExact), resultIds(nmBrute))
    assert.deepEqual(resultScores(nmExact), resultScores(nmBrute))
}

// 4. Multi-4pc job preview() + run() must reuse prepared branches cleanly and match brute force.
{
    const multiFourInput = optimizerInput({
        settings: {
            fourPieceSetIds: [fourSet, thirdSet],
            twoPieceSetIds: [twoSet],
            algorithm: "exact-super-bound",
            disableParallel: true,
        },
    })
    const job = createDriveDiscOptimizerRuntime().createJob(catalog, store, multiFourInput)
    const jobPreview = job.preview()
    const jobResult = await job.run()
    const legacyMulti = optimizeDriveDiscs(catalog, store, {
        ...multiFourInput,
        settings: { ...multiFourInput.settings, algorithm: "exact-legacy", enableUpperBoundPruning: false },
    })
    assert.equal(jobPreview.metrics.estimatedCombinationCount, jobResult.metrics.estimatedCombinationCount)
    assert.deepEqual(resultIds(jobResult), resultIds(legacyMulti))
    assert.deepEqual(resultScores(jobResult), resultScores(legacyMulti))

    // globalCutoffScore: null / "" must NOT coerce to 0.
    const singleJob = createDriveDiscOptimizerRuntime().createJob(catalog, store, optimizerInput({
        settings: { algorithm: "exact-super-bound", disableParallel: true },
    }))
    const singleRes = await singleJob.run({ globalCutoffScore: null })
    assert.equal(singleRes.metrics.globalCutoffScore ?? null, null, "null globalCutoffScore must not coerce to 0")
}

// 5. Independent code review regressions:
//    - unsupported outOfCombatStat formula output stat (atkFlat) + minimums must not drop stat or prune valid builds
//    - non-monotonic manual outOfCombatStat formula & negative derived rule must set safeForSuperBound=false
//    - monotonic manual outOfCombatStat.min must set strictMonotonic=false
//    - source.max: null in outOfCombatStat formula must not coerce to 0
{
    assert.equal(
        compileMonotonicOutOfCombatFormula({
            type: "formula",
            scope: "inCombat",
            stat: "dmgBonus",
            source: { kind: "outOfCombatStat", stat: "anomalyMastery", max: null },
            formula: { expression: "max(x - 100, 0)" },
        }),
        null,
        "source.max: null must not coerce to 0 in compileMonotonicOutOfCombatFormula",
    )

    const reviewDiscs = [
        ...[1, 2, 3].flatMap(slot => {
            const main = slot === 1 ? { stat: "hpFlat", value: 2200 } : slot === 2 ? { stat: "atkFlat", value: 316 } : { stat: "defFlat", value: 184 }
            return [
                disc(`rv-f-${slot}-a`, "woodpecker_electro", slot, main, [{ stat: "critRate", value: 7.2, mode: "pct" }, { stat: "atkPct", value: 9, mode: "pct" }]),
                disc(`rv-f-${slot}-b`, "woodpecker_electro", slot, main, [{ stat: "atkPct", value: 15, mode: "pct" }, { stat: "atkFlat", value: 76 }]),
            ]
        }),
        disc("rv-f-4-a", "woodpecker_electro", 4, { stat: "critRate", value: 24, mode: "pct" }, [{ stat: "critDmg", value: 14.4, mode: "pct" }]),
        disc("rv-f-4-b", "woodpecker_electro", 4, { stat: "atkPct", value: 30, mode: "pct" }, [{ stat: "atkFlat", value: 76 }]),
        disc("rv-t-5-a", "hormone_punk", 5, { stat: "electricDmg", value: 30, mode: "pct" }, [{ stat: "critRate", value: 7.2, mode: "pct" }]),
        disc("rv-t-5-b", "hormone_punk", 5, { stat: "atkPct", value: 30, mode: "pct" }, [{ stat: "atkFlat", value: 76 }]),
        disc("rv-t-6-a", "hormone_punk", 6, { stat: "anomalyMastery", value: 30, mode: "pct" }, [{ stat: "critDmg", value: 14.4, mode: "pct" }]),
        disc("rv-t-6-b", "hormone_punk", 6, { stat: "atkPct", value: 30, mode: "pct" }, [{ stat: "atkFlat", value: 76 }]),
    ]
    const reviewStore = { ...store, driveDiscs: reviewDiscs }
    const makeReviewInput = (manualEffects, minimums = {}) => ({
        agentId: "anby_demara",
        coreSkillLevel: "F",
        wEngineId: catalog.wEngines[0].id,
        combatBuffs: { activeBuffIds: [], manualEffects },
        damage: {
            agentLevel: 60,
            mode: "single",
            events: [{ id: "d1", kind: "direct", skillMultiplier: 500, critMode: "expected", count: 1, stunned: true }],
            target: { presetId: "deadly_assault" },
        },
        settings: {
            fourPieceSetId: "woodpecker_electro",
            twoPieceSetIds: ["hormone_punk"],
            mainStatLimits: { 4: [], 5: [], 6: [] },
            minimums,
            objective: "damage",
            disableParallel: true,
        },
    })

    // 5a. outOfCombatStat formula outputting atkFlat + active minimums
    const atkFlatFormulaInput = makeReviewInput([{
        id: "ooc-atk-flat",
        effects: [{
            id: "ooc-atk-flat-rule",
            type: "formula",
            scope: "inCombat",
            stat: "atkFlat",
            mode: "flat",
            target: { kind: "default" },
            source: { kind: "outOfCombatStat", stat: "anomalyMastery", unit: "storedValue" },
            formula: { expression: "clamp(max(x - 100, 0) * 80, 0, 5000)", valueUnit: "storedValue" },
        }],
    }], { atk: 1000 })
    const atkFlatExact = optimizeDriveDiscs(catalog, reviewStore, {
        ...atkFlatFormulaInput,
        settings: { ...atkFlatFormulaInput.settings, algorithm: "exact-super-bound" },
    })
    const atkFlatBrute = optimizeDriveDiscs(catalog, reviewStore, {
        ...atkFlatFormulaInput,
        settings: { ...atkFlatFormulaInput.settings, algorithm: "exact-legacy", enableUpperBoundPruning: false },
    })
    assert.ok(atkFlatExact.results.length > 0, "atkFlat outOfCombatStat formula + minimums must find valid builds")
    assert.deepEqual(resultIds(atkFlatExact), resultIds(atkFlatBrute))
    assert.deepEqual(resultScores(atkFlatExact), resultScores(atkFlatBrute))

    // 5b. Non-monotonic manual outOfCombatStat formula must disable safeForSuperBound and match brute force
    const nonMonoManualFormula = makeReviewInput([{
        id: "manual-dec-formula",
        effects: [{
            id: "dec-rule",
            type: "formula",
            scope: "inCombat",
            stat: "atkFlat",
            mode: "flat",
            target: { kind: "default" },
            source: { kind: "outOfCombatStat", stat: "atk", unit: "storedValue" },
            formula: { expression: "max(3000 - x, 0)", valueUnit: "storedValue" },
        }],
    }])
    const decCalc = createInCombatPanelCalculator(catalog, nonMonoManualFormula)
    assert.equal(decCalc.optimizerStatMetadata().safeForSuperBound, false)
    const decExact = optimizeDriveDiscs(catalog, reviewStore, {
        ...nonMonoManualFormula,
        settings: { ...nonMonoManualFormula.settings, algorithm: "exact-super-bound" },
    })
    const decBrute = optimizeDriveDiscs(catalog, reviewStore, {
        ...nonMonoManualFormula,
        settings: { ...nonMonoManualFormula.settings, algorithm: "exact-legacy", enableUpperBoundPruning: false },
    })
    assert.equal(decExact.metrics.prunedBySuperBound, 0)
    assert.deepEqual(resultIds(decExact), resultIds(decBrute))
    assert.deepEqual(resultScores(decExact), resultScores(decBrute))

    // 5c. Negative derived rule on manualEffects must disable safeForSuperBound and match brute force
    const negDerivedInput = makeReviewInput([{
        id: "manual-neg-derived",
        effects: [{
            id: "neg-derived-rule",
            type: "derived",
            scope: "inCombat",
            stat: "atkFlat",
            mode: "flat",
            ratioPct: -10,
            source: { kind: "outOfCombatStat", stat: "atk" },
            requirement: { outOfCombatStat: { stat: "atk", min: 1500 } },
        }],
    }])
    assert.equal(createInCombatPanelCalculator(catalog, negDerivedInput).optimizerStatMetadata().safeForSuperBound, false)
    const negExact = optimizeDriveDiscs(catalog, reviewStore, {
        ...negDerivedInput,
        settings: { ...negDerivedInput.settings, algorithm: "exact-super-bound" },
    })
    const negBrute = optimizeDriveDiscs(catalog, reviewStore, {
        ...negDerivedInput,
        settings: { ...negDerivedInput.settings, algorithm: "exact-legacy", enableUpperBoundPruning: false },
    })
    assert.equal(negExact.metrics.prunedBySuperBound, 0)
    assert.deepEqual(resultIds(negExact), resultIds(negBrute))

    // 5d. Monotonic manual outOfCombatStat.min must set strictMonotonic=false while keeping safeForSuperBound=true
    const monoMinManual = makeReviewInput([{
        id: "manual-min-req",
        effects: [{
            id: "min-req-rule",
            type: "fixed",
            scope: "inCombat",
            stat: "dmgBonus",
            mode: "pct",
            value: 20,
            requirement: { outOfCombatStat: { stat: "atk", min: 2000 } },
        }],
    }])
    const monoMeta = createInCombatPanelCalculator(catalog, monoMinManual).optimizerStatMetadata()
    assert.equal(monoMeta.strictMonotonic, false, "Monotonic manual outOfCombatStat.min must set strictMonotonic=false")
    assert.equal(monoMeta.safeForSuperBound, true, "Monotonic manual outOfCombatStat.min should keep safeForSuperBound=true")
}

// 6. Extended out-of-combat minimums (hp, penRatio, anomalyMastery, energyRegen, impact)
//    must compare in actual panel units (no /100 bug on anomalyMastery/impact/energyRegen)
//    and preserve existing 6-key behavior across exact-super-bound and exact-legacy.
{
    const extBase = optimizeDriveDiscs(catalog, panelConstraintStore, optimizerInput({
        settings: { algorithm: "exact-super-bound" },
    }))
    assert.equal(extBase.results.length, 1)
    const extPanel = extBase.results[0].data.outOfCombat.panel
    assert.ok(Number.isInteger(extPanel.hp) && extPanel.hp > 1000)
    assert.ok(extPanel.impact > 1)
    assert.ok(extPanel.def > 100)

    for (const algorithm of ["exact-super-bound", "exact-legacy"]) {
        // hp (integer points)
        assert.equal(
            optimizeDriveDiscs(catalog, panelConstraintStore, optimizerInput({
                settings: { algorithm, minimums: { hp: extPanel.hp } },
            })).results.length,
            1,
            `${algorithm} hp minimum at exact out-of-combat value should pass`,
        )
        assert.equal(
            optimizeDriveDiscs(catalog, panelConstraintStore, optimizerInput({
                settings: { algorithm, minimums: { hp: extPanel.hp + 1 } },
            })).results.length,
            0,
            `${algorithm} hp minimum above out-of-combat value should reject`,
        )

        // impact (points, must NOT be divided by 100 when > 1)
        assert.equal(
            optimizeDriveDiscs(catalog, panelConstraintStore, optimizerInput({
                settings: { algorithm, minimums: { impact: extPanel.impact } },
            })).results.length,
            1,
            `${algorithm} impact minimum at exact out-of-combat value should pass`,
        )
        assert.equal(
            optimizeDriveDiscs(catalog, panelConstraintStore, optimizerInput({
                settings: { algorithm, minimums: { impact: extPanel.impact + 1 } },
            })).results.length,
            0,
            `${algorithm} impact minimum above out-of-combat value should reject`,
        )

        // Existing def & lacerationDmg regression
        assert.equal(
            optimizeDriveDiscs(catalog, panelConstraintStore, optimizerInput({
                settings: { algorithm, minimums: { def: extPanel.def } },
            })).results.length,
            1,
            `${algorithm} def minimum at exact out-of-combat value should pass`,
        )
        assert.equal(
            optimizeDriveDiscs(catalog, panelConstraintStore, optimizerInput({
                settings: { algorithm, minimums: { def: extPanel.def + 1 } },
            })).results.length,
            0,
            `${algorithm} def minimum above out-of-combat value should reject`,
        )
        assert.equal(
            optimizeDriveDiscs(catalog, panelConstraintStore, optimizerInput({
                settings: { algorithm, minimums: { lacerationDmg: 0 } },
            })).results.length,
            1,
            `${algorithm} lacerationDmg minimum 0 should pass`,
        )
        assert.equal(
            optimizeDriveDiscs(catalog, panelConstraintStore, optimizerInput({
                settings: { algorithm, minimums: { lacerationDmg: 10 } },
            })).results.length,
            0,
            `${algorithm} lacerationDmg minimum above 0 should reject`,
        )
    }

    // impact with 6-slot main stat (points with decimals)
    const impactDiscStore = {
        ...panelConstraintStore,
        driveDiscs: panelConstraintStore.driveDiscs.map(item => Number(item.partition) === 6
            ? disc("imp-f6", fourSet, 6, { stat: "impact", value: 18, mode: "pct" }, item.subStats)
            : item),
    }
    const unrestrictedMains = { 4: [], 5: [], 6: [] }
    const impactDiscBase = optimizeDriveDiscs(catalog, impactDiscStore, optimizerInput({
        settings: { mainStatLimits: unrestrictedMains },
    }))
    const impactDiscVal = impactDiscBase.results[0].data.outOfCombat.panel.impact
    assert.ok(impactDiscVal > extPanel.impact)
    for (const algorithm of ["exact-super-bound", "exact-legacy"]) {
        assert.equal(
            optimizeDriveDiscs(catalog, impactDiscStore, optimizerInput({
                settings: { algorithm, mainStatLimits: unrestrictedMains, minimums: { impact: Math.floor(impactDiscVal) } },
            })).results.length,
            1,
            `${algorithm} impact minimum at floor should pass`,
        )
        assert.equal(
            optimizeDriveDiscs(catalog, impactDiscStore, optimizerInput({
                settings: { algorithm, mainStatLimits: unrestrictedMains, minimums: { impact: Math.floor(impactDiscVal) + 1 } },
            })).results.length,
            0,
            `${algorithm} impact minimum above value should reject`,
        )
    }

    // energyRegen (points/sec, must NOT be divided by 100 when > 1, e.g. 1.56)
    const energyMinStore = {
        ...panelConstraintStore,
        driveDiscs: panelConstraintStore.driveDiscs.map(item => Number(item.partition) === 6
            ? disc("er-f6", fourSet, 6, { stat: "energyRegen", value: 30, mode: "pct" }, item.subStats)
            : item),
    }
    const energyMinBase = optimizeDriveDiscs(catalog, energyMinStore, optimizerInput({
        settings: { mainStatLimits: unrestrictedMains },
    }))
    const energyVal = energyMinBase.results[0].data.outOfCombat.panel.energyRegen
    assert.ok(energyVal > 1 && Math.abs(energyVal - 1.56) < 1e-9, `Expected energyRegen 1.56, got ${energyVal}`)
    for (const algorithm of ["exact-super-bound", "exact-legacy"]) {
        assert.equal(
            optimizeDriveDiscs(catalog, energyMinStore, optimizerInput({
                settings: { algorithm, mainStatLimits: unrestrictedMains, minimums: { energyRegen: 1.56 } },
            })).results.length,
            1,
            `${algorithm} energyRegen 1.56 should pass`,
        )
        assert.equal(
            optimizeDriveDiscs(catalog, energyMinStore, optimizerInput({
                settings: { algorithm, mainStatLimits: unrestrictedMains, minimums: { energyRegen: 1.57 } },
            })).results.length,
            0,
            `${algorithm} energyRegen 1.57 should reject`,
        )
    }

    // penRatio (decimal 0.72 and percent-point 72 must both normalize to 0.72)
    const penMinStore = {
        ...panelConstraintStore,
        driveDiscs: panelConstraintStore.driveDiscs.map(item => Number(item.partition) === 5
            ? disc("pen-f5", fourSet, 5, { stat: "penRatio", value: 72, mode: "pct" }, item.subStats)
            : item),
    }
    const penMinBase = optimizeDriveDiscs(catalog, penMinStore, optimizerInput({
        settings: { mainStatLimits: unrestrictedMains },
    }))
    const penVal = penMinBase.results[0].data.outOfCombat.panel.penRatio
    assert.ok(Math.abs(penVal - 0.72) < 1e-9, `Expected penRatio 0.72, got ${penVal}`)
    for (const algorithm of ["exact-super-bound", "exact-legacy"]) {
        for (const [min, expected, label] of [
            [0.72, 1, "decimal 0.72 pass"],
            [0.73, 0, "decimal 0.73 reject"],
            [72, 1, "percent 72 pass"],
            [73, 0, "percent 73 reject"],
        ]) {
            assert.equal(
                optimizeDriveDiscs(catalog, penMinStore, optimizerInput({
                    settings: { algorithm, mainStatLimits: unrestrictedMains, minimums: { penRatio: min } },
                })).results.length,
                expected,
                `${algorithm} penRatio ${label}`,
            )
        }
    }

    // anomalyMastery (points, must NOT be divided by 100 when > 1, e.g. 200)
    for (const algorithm of ["exact-super-bound", "exact-legacy"]) {
        const amPass = optimizeDriveDiscs(catalog, aliceStore, {
            ...aliceOptimizerInput,
            settings: { ...aliceOptimizerInput.settings, algorithm, minimums: { anomalyMastery: 195 } },
        })
        assert.ok(amPass.results.length > 0, `${algorithm} anomalyMastery 195 should pass for 195.96`)
        assert.ok(amPass.results.every(row => row.data.outOfCombat.panel.anomalyMastery >= 195))
        const amFail = optimizeDriveDiscs(catalog, aliceStore, {
            ...aliceOptimizerInput,
            settings: { ...aliceOptimizerInput.settings, algorithm, minimums: { anomalyMastery: 200 } },
        })
        assert.equal(amFail.results.length, 0, `${algorithm} anomalyMastery 200 should reject 195.96`)
    }
    const aliceHighMasteryCatalog = {
        ...catalog,
        agents: catalog.agents.map(agent => agent.id === "alice_thymefield"
            ? {
                ...agent,
                level60: {
                    ...agent.level60,
                    anomalyMastery: Number(agent.level60.anomalyMastery ?? 0) + 10,
                },
            }
            : agent),
    }
    aliceHighMasteryCatalog.agentsMap = new Map(aliceHighMasteryCatalog.agents.map(agent => [agent.id, agent]))
    const highAmExact = optimizeDriveDiscs(aliceHighMasteryCatalog, aliceStore, {
        ...aliceOptimizerInput,
        settings: { ...aliceOptimizerInput.settings, algorithm: "exact-super-bound", minimums: { anomalyMastery: 200 } },
    })
    const highAmLegacy = optimizeDriveDiscs(aliceHighMasteryCatalog, aliceStore, {
        ...aliceOptimizerInput,
        settings: { ...aliceOptimizerInput.settings, algorithm: "exact-legacy", minimums: { anomalyMastery: 200 } },
    })
    assert.ok(highAmExact.results.length > 0, "anomalyMastery 200 should pass when panel >= 200")
    assert.ok(highAmExact.results.every(row => row.data.outOfCombat.panel.anomalyMastery >= 200))
    assert.deepEqual(resultIds(highAmExact), resultIds(highAmLegacy))
    assert.deepEqual(resultScores(highAmExact), resultScores(highAmLegacy))
    const highAmCeiling = Math.floor(highAmExact.results[0].data.outOfCombat.panel.anomalyMastery) + 1
    assert.equal(
        optimizeDriveDiscs(aliceHighMasteryCatalog, aliceStore, {
            ...aliceOptimizerInput,
            settings: { ...aliceOptimizerInput.settings, algorithm: "exact-super-bound", minimums: { anomalyMastery: highAmCeiling } },
        }).results.length,
        0,
        `anomalyMastery ${highAmCeiling} should reject`,
    )
}

{
    const candidates = Array.from({ length: 12 }, (_, index) => ({
        score: 100 - index, driveDiscs: [{ id: String(index) }],
    }))
    const partial = []
    assert.equal(mergeCompletedTask(partial, { results: candidates.slice(3) }, -Infinity), null)
    assert.equal(mergeCompletedTask(partial, { results: candidates.slice(1, 3) }, -Infinity), 90)
    assert.equal(mergeCompletedTask(partial, { results: [candidates[0]] }, 95), null)
    assert.deepEqual(partial.map(item => item.score), candidates.slice(0, 10).map(item => item.score))
    const reversed = []
    assert.equal(mergeCompletedTask(reversed, { results: [...candidates].reverse() }, -Infinity), 91)
    assert.deepEqual(reversed, partial)
    assert.equal(mergeCompletedTask(reversed, { results: [] }, 91), null)

    // A compiler claim alone does not enable the bound. Exercise the real plan
    // probes, including failed probes cached for a repeated set combination.
    for (const [failure, expected] of [
        ["none", null], ["scalar", "mismatch"], ["combined", "combined-mismatch"],
        ["minimum", "minimum-panel-mismatch"], ["throw", "fixed-kernel-error"],
    ]) {
        const reference = () => ({ finalDamage: 10, outOfCombatPanelValues: [11] })
        const state = {
            optimizerStatMetadata: { requiresReleaseIntervalBound: true },
            useCompiledDenseScore: true,
            settings: { enableSpecializedScoreKernel: true, enableObjectiveScalarKernel: true },
            minimumPanelChecks: failure === "minimum" ? [{ stat: "atk", index: 0 }] : [],
            densePanelScoreTarget: {
                scoreDense: reference,
                compileForSetCounts: () => ({
                    releaseIntervalBound: true, scoreScalar: reference,
                    scoreObjectiveScalar: () => failure === "scalar" ? { finalDamage: 9 } : reference(),
                    scoreCombinedScalar: () => {
                        if (failure === "throw") throw new Error("probe failure")
                        return failure === "combined" ? { finalDamage: 15 } : reference()
                    },
                    outOfCombatPanelValue: () => 5,
                }),
            },
            specializedScoreKernelCache: new Map(),
            metrics: {
                releaseIntervalBoundEnabled: false, releaseBoundFallbackReason: null,
                specializedScoreFallbacks: 0, specializedScorePlanCount: 0,
                specializedScoreKernelCount: 0, specializedScoreKernelCacheHits: 0,
                objectiveScalarPlanCount: 0, objectiveScalarFallbacks: 0,
            },
        }
        for (let repeat = 0; repeat < 2; repeat++) {
            const kernel = compileSpecializedPlanScoreKernel(state, [4, 2], [])
            assert.equal(Boolean(kernel), !expected, failure)
            assert.equal(state.metrics.releaseIntervalBoundEnabled, !expected, failure)
            assert.equal(state.metrics.releaseBoundFallbackReason, expected, failure)
        }
        assert.equal(state.metrics.specializedScoreKernelCacheHits, 1)
        assert.equal(state.metrics.specializedScoreFallbacks, expected ? 1 : 0)
    }

    const objectiveCalls = []
    const base = Object.freeze({
        scoreScalar() {},
        scoreObjectiveScalar(...args) { objectiveCalls.push(args) },
        scoreCombinedScalar() {},
        scoreUpperBoundScalar() {},
        outOfCombatPanelValue() {},
        releaseIntervalBound: true,
    })
    assert.equal(fixedScoreCapabilities({}, true, 0), null)
    for (const [patch, enabled, minimums, objective, bound, reason] of [
        [{}, true, 0, true, true, null],
        [{}, true, 1, false, true, null],
        [{ scoreCombinedScalar: null }, true, 0, true, false, "fixed-kernel-unavailable"],
        [{ outOfCombatPanelValue: null }, true, 1, false, false, "minimum-panel"],
        [{ releaseIntervalBound: false, releaseIntervalBoundReason: "external" }, true, 0, true, false, "external"],
        [{}, false, 0, false, false, "fixed-kernel-unavailable"],
    ]) {
        const result = fixedScoreCapabilities({ ...base, ...patch }, enabled, minimums)
        assert.equal(result.useObjectiveScalar, objective)
        if (objective) {
            objectiveCalls.length = 0
            result.compiled.scoreScalar([1, 2])
            result.compiled.scoreScalar([1, 2], true)
            assert.deepEqual(objectiveCalls, [
                [[1, 2], null, null, null, false],
                [[1, 2], null, null, null, true],
            ])
        } else {
            assert.equal(result.compiled.scoreScalar, base.scoreScalar)
        }
        if (result.compiled.scoreCombinedScalar === null) {
            assert.equal(result.compiled.scoreUpperBoundScalar, null)
        }
        assert.equal(result.compiled.releaseIntervalBound, bound)
        assert.equal(result.compiled.releaseIntervalBoundReason ?? null, reason)
    }
}

// Starting the second worker fails. The first must be released without
// publishing any notifications after the rejected run has settled.
{
    const originalWorker = threads.Worker
    const created = []
    let reports = 0
    try {
        threads.Worker = class extends EventEmitter {
            constructor() {
                super()
                if (created.length) throw new Error("second worker unavailable")
                created.push(this)
            }
            terminate() { this.terminated = true }
        }
        syncBuiltinESMExports()
        const request = optimizerInput({ settings: { algorithm: "exact-super-bound-parallel", workerCount: 2 } })
        await assert.rejects(optimizeDriveDiscsAsync(catalog, store, request, {
            onProgress: () => { reports++ },
        }), /second worker unavailable/)
        assert.equal(created[0].terminated, true)
        const before = reports
        created[0].emit("message", { type: "progress", index: 0, progress: {} })
        assert.equal(reports, before)
    } finally {
        threads.Worker = originalWorker
        syncBuiltinESMExports()
    }
}

{
    for (const base of [100, 100_000_000]) {
        const step = base === 100 ? 0.75e-8 : 0.000075
        const hit = (id, score) => ({ score, driveDiscs: [{ id }] })
        const reference = []
        for (const order of ["ABC", "CBA", "ACB", "BAC", "BCA", "CAB"]) {
            const ranks = Array.from({ length: 8 }, (_, i) => hit("fixed-" + i, base * 2 - i))
            for (const letter of order) {
                const score = base + "ABC".indexOf(letter) * step
                mergeCompletedTask(ranks, { results: [hit(letter, score)] }, -Infinity)
            }
            if (!reference.length) reference.push(...ranks)
            assert.deepEqual(ranks, reference)
        }
    }
    const request = optimizerInput({ settings: { algorithm: "exact-super-bound-parallel", workerCount: 2 } })
    let cancelled = false
    const messages = []
    await assert.rejects(optimizeDriveDiscsAsync(catalog, store, request, {
        shouldCancel: () => cancelled,
        onProgress(event) {
            messages.push(event.status)
            if (event.status === "running" && event.metrics.completedTaskCount === event.metrics.parallelTaskCount
                && event.metrics.completedTaskCount > 0) cancelled = true
        },
    }), error => error.name === "OptimizerCancelledError")
    assert.equal(cancelled, true)
    assert.ok(!messages.includes("complete"))
}

{
    // Distinct Unicode IDs that collate identically must not inherit arrival order.
    const retained = []
    for (const ids of [["é", "e\u0301"], ["e\u0301", "é"]]) {
        const rows = Array.from({ length: 9 }, (_, i) => ({ score: 20 - i, driveDiscs: [{ id: String(i) }] }))
        for (const id of ids) mergeCompletedTask(rows, { results: [{ score: 10, driveDiscs: [{ id }] }] }, -Infinity)
        retained.push(rows.at(-1).driveDiscs[0].id)
    }
    assert.equal(retained[0], retained[1])
    const collision = [["a|00000002:b", "c"], ["a", "b|00000002:c"]].map(ids => ({
        score: 1, driveDiscs: ids.map((id, index) => ({ id, source: { sequence: index + 1 } })),
    }))
    const forward = []
    const backward = []
    mergeCompletedTask(forward, { results: collision }, -Infinity)
    mergeCompletedTask(backward, { results: [...collision].reverse() }, -Infinity)
    assert.deepEqual(forward, backward)

    for (const workerCount of [1, 2]) {
        const settings = { algorithm: "exact-super-bound-parallel", fourPieceSetIds: [fourSet, twoSet], workerCount }
        let cancelled = false
        let completed = false
        let previousComplete = false
        await assert.rejects(optimizeDriveDiscsAsync(catalog, store, optimizerInput({ settings }), {
            shouldCancel: () => cancelled,
            onProgress(event) {
                if (event.status === "running" && event.fourPieceSetId === twoSet && event.percent === 100) {
                    if (workerCount === 1 || previousComplete) cancelled = true
                    const branch = event.metrics.fourPieceSets.at(-1).metrics
                    previousComplete = branch.completedTaskCount === branch.parallelTaskCount
                }
                if (event.status === "complete") completed = true
            },
        }), error => error.name === "OptimizerCancelledError")
        assert.ok(cancelled)
        assert.ok(!completed)
    }
}

// Parallel metrics must stay finite (no NaN from uninitialized task state keys)
// and combineParallelMetrics must reset every PARALLEL_SUM_METRIC_KEYS entry
// instead of double-counting baseMetrics.
{
    const parallelSumMetricKeys = [
        "evaluated",
        "scoredCombinationCount",
        "processedCombinationCount",
        "boundCheckMs",
        "scoreOnlyMs",
        "fullResultMs",
        "taskStateBuildMs",
        "warmupMs",
        "seededTopKCount",
        "seededTopKAttempts",
        "seedBudgetUsed",
        "seedPlanCount",
        "skippedDiscBoundChecks",
        "skippedDiscBoundChecksByPolicy",
        "groupBoundChecks",
        "chunkBoundChecks",
        "discBoundChecks",
        "suffixTopKBoundChecks",
        "boundOracleChecks",
        "safeBoundFallbacks",
        "rejectedByMinimums",
        "prunedBySetFeasibility",
        "prunedByUpperBound",
        "upperBoundChecks",
        "prunedBySuperBound",
        "prunedByChunkBound",
        "prunedBySuffixTopKBound",
        "prunedByGlobalCutoff",
        "superBoundChecks",
        "denseScoreCalls",
        "denseScoreMs",
        "denseScoreMsSamples",
        "specializedScoreCalls",
        "specializedScoreFallbacks",
        "objectiveScalarCalls",
        "objectiveScalarPlanCount",
        "objectiveScalarFallbacks",
        "boundCheckMsSamples",
        "suffixFrontierBuildMs",
        "suffixFrontierRawCount",
        "suffixFrontierCompressedCount",
        "suffixFrontierScoreCalls",
        "scratchBufferReuses",
        "vectorScoreCalls",
        "vectorScoreFallbacks",
        "vectorScoreMs",
    ]
    const parallelResult = await optimizeDriveDiscsAsync(catalog, store, optimizerInput({
        settings: { algorithm: "exact-super-bound-parallel", workerCount: 2 },
    }))
    for (const key of parallelSumMetricKeys) {
        assert.ok(
            Number.isFinite(parallelResult.metrics[key]),
            `parallel metric ${key} should be finite, got ${parallelResult.metrics[key]}`,
        )
    }

    const customParallelRuntime = createDriveDiscOptimizerRuntime({
        availableParallelism: () => 2,
        runParallel: ({ hooks }) => hooks.combineParallelMetrics(
            {
                denseScoreMsSamples: 10,
                objectiveScalarCalls: 20,
                objectiveScalarPlanCount: 3,
                objectiveScalarFallbacks: 1,
                boundCheckMsSamples: 7,
                evaluated: 99,
            },
            [
                {
                    denseScoreMsSamples: 2,
                    objectiveScalarCalls: 5,
                    objectiveScalarPlanCount: 1,
                    objectiveScalarFallbacks: 0,
                    boundCheckMsSamples: 3,
                    evaluated: 4,
                },
                {
                    denseScoreMsSamples: 3,
                    objectiveScalarCalls: 6,
                    objectiveScalarPlanCount: 2,
                    objectiveScalarFallbacks: 1,
                    boundCheckMsSamples: 4,
                    evaluated: 5,
                },
            ],
        ),
    })
    const combined = await customParallelRuntime.optimizeDriveDiscsAsync(catalog, store, optimizerInput({
        settings: { algorithm: "exact-super-bound-parallel", workerCount: 2, parallelThreshold: 0 },
    }))
    assert.equal(combined.denseScoreMsSamples, 5)
    assert.equal(combined.objectiveScalarCalls, 11)
    assert.equal(combined.objectiveScalarPlanCount, 3)
    assert.equal(combined.objectiveScalarFallbacks, 1)
    assert.equal(combined.boundCheckMsSamples, 7)
    assert.equal(combined.evaluated, 9)

    // Node parallel worker sessions are trusted internal branch runners and MUST preserve
    // _optimizerFourPieceBranch so multi-branch workers evaluate their assigned set rather
    // than collapsing back to fourPieceSetIds[0].
    const session = createDriveDiscOptimizerWorkerSession(catalog, store, optimizerInput({
        _optimizerFourPieceBranch: true,
        settings: { fourPieceSetId: twoSet, fourPieceSetIds: [fourSet, twoSet] },
    }))
    assert.deepEqual(session.baseState.settings.fourPieceSetIds, [twoSet])
}
