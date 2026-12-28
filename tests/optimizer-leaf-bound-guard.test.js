import assert from "node:assert/strict"
import {
    shouldPruneLeafDamage,
    shouldPruneLeafPriority,
    suffixTopKReachableBoundScore,
    superBoundScore,
    superBoundScoreDense,
} from "../core/driveDiscOptimizer-core.js"

const nonFiniteValues = [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]

// 1. Leaf reach tier: non-finite upper bound must return false (never prune, never fall through to next tier)
{
    const checks = [
        { type: "reach", stat: "hp", targetValue: 1000 },
        { type: "output" },
    ]
    for (const bad of [...nonFiniteValues, undefined, null, ""]) {
        const readUpper = () => bad
        // Unmet fast summary (aMet=0) vs met cutoff (bMet=1) with non-finite/missing upper bound
        assert.equal(
            shouldPruneLeafPriority(checks, [0, 0, 0], [1, 0, 9999], true, readUpper, null, null),
            false,
            `reach must not prune when upper bound is ${String(bad)} (aMet=0, bMet=1)`,
        )
        // Even when aMet=1 and next output tier would prune (0 < 9999), non-finite/missing reach upper bound must bail out
        assert.equal(
            shouldPruneLeafPriority(checks, [1, 0, 0], [1, 0, 9999], true, readUpper, null, null),
            false,
            `reach must not advance to next output tier when upper bound is ${String(bad)}`,
        )
        // Non-finite fastRanking / cutoffVec fields on reach tier must also bail out
        assert.equal(
            shouldPruneLeafPriority(checks, [bad, 0, 0], [1, 0, 9999], true, () => 500, null, null),
            false,
            `reach must not prune when aMet is ${bad}`,
        )
        assert.equal(
            shouldPruneLeafPriority(checks, [0, bad, 0], [1, 0, 9999], true, () => 500, null, null),
            false,
            `reach must not prune when aVal is ${bad}`,
        )
        assert.equal(
            shouldPruneLeafPriority(checks, [0, 500, 0], [1, bad, 9999], true, () => 500, null, null),
            false,
            `reach must not prune when cutoff bVal is ${bad}`,
        )
    }
    // Overflow guard: finite upperVal + statErr overflowing to Infinity must not be misread as unmet
    assert.equal(
        Number.isFinite(Number.MAX_VALUE + Number.MAX_VALUE * 1e-12),
        false,
        "overflow precondition: MAX_VALUE + MAX_VALUE * 1e-12 overflows to Infinity",
    )
    assert.equal(
        shouldPruneLeafPriority(checks, [0, Number.MAX_VALUE, 0], [1, 0, 9999], true, () => Number.MAX_VALUE, null, null),
        false,
        "reach must not prune when finite upperVal + statErr overflows to Infinity",
    )
    assert.equal(
        shouldPruneLeafPriority(checks, [1, Number.MAX_VALUE, 0], [1, 0, 9999], true, () => Number.MAX_VALUE, null, null),
        false,
        "reach must not advance to next output tier when finite upperVal + statErr overflows to Infinity",
    )
    // Normal prunable controls for reach
    assert.equal(
        shouldPruneLeafPriority(checks, [0, 500, 10000], [1, 0, 1], true, () => 500, null, null),
        true,
        "finite reach upper bound below target vs met cutoff must still prune",
    )
    assert.equal(
        shouldPruneLeafPriority(checks, [0, 500, 10000], [0, 900, 1], true, () => 500, null, null),
        true,
        "finite unmet reach upper bound below cutoff value must still prune",
    )
    assert.equal(
        shouldPruneLeafPriority(checks, [0, 500, 10000], [1, 0, 9999], true, () => 1200, null, null),
        false,
        "finite reach upper bound meeting target with better output must explore (not prune)",
    )
    assert.equal(
        shouldPruneLeafPriority(checks, [0, 500, 0], [1, 0, 9999], true, () => 1200, null, null),
        true,
        "finite reach upper bound meeting target still advances to output tier and prunes when output is worse",
    )
}

// 2. Leaf maximize tier: non-finite upper bound must not prune; normal finite control still prunes
{
    const checks = [{ type: "maximize", stat: "energyRegen" }]
    for (const bad of [...nonFiniteValues, undefined, null, ""]) {
        assert.equal(
            shouldPruneLeafPriority(checks, [1], [2], true, () => bad, null, null),
            false,
            `maximize must not prune when upper bound is ${String(bad)}`,
        )
    }
    assert.equal(
        shouldPruneLeafPriority(checks, [0], [2], true, () => 0, null, null),
        true,
        "explicit zero maximize upper bound below cutoff must still prune",
    )
    assert.equal(
        shouldPruneLeafPriority(checks, [1], [2], true, () => 1, null, null),
        true,
        "finite maximize upper bound below cutoff must still prune",
    )
}

// 3. Leaf priority output tier & pure damage fast screen: non-finite (incl. -Infinity) must not prune
{
    const checks = [{ type: "output" }]
    for (const bad of [...nonFiniteValues, undefined, null, ""]) {
        assert.equal(
            shouldPruneLeafPriority(checks, [bad], [1000], true, null, null, null),
            false,
            `priority output must not prune when score is ${String(bad)}`,
        )
        assert.equal(
            shouldPruneLeafDamage(bad, 1000),
            false,
            `pure damage fast screen must not prune when fastScore is ${String(bad)}`,
        )
        assert.equal(
            shouldPruneLeafDamage(500, bad),
            false,
            `pure damage fast screen must not prune when cutoff is ${String(bad)}`,
        )
    }
    assert.equal(
        shouldPruneLeafDamage(0, 1000),
        true,
        "explicit zero fastScore below cutoff must still prune",
    )
    // Explicit rawFastDamage (uncoerced from fastSummary.finalDamage) prevents rankingFromSummary "" -> 0 bypass
    assert.equal(
        shouldPruneLeafPriority(checks, [0], [1000], true, null, null, null, ""),
        false,
        "raw empty-string fastSummary.finalDamage must not be bypassed by coerced 0 in fastRanking",
    )
    assert.equal(
        shouldPruneLeafPriority(checks, [0], [1000], true, null, null, null, null),
        false,
        "raw null fastSummary.finalDamage must not be bypassed by coerced 0 in fastRanking",
    )
    assert.equal(
        shouldPruneLeafPriority(checks, [0], [1000], true, null, null, null, undefined),
        false,
        "raw undefined fastSummary.finalDamage must not be bypassed by coerced 0 in fastRanking",
    )
    assert.equal(
        shouldPruneLeafPriority(checks, [0], [1000], true, null, null, null, 0),
        true,
        "explicit numeric zero rawFastDamage below cutoff must still prune",
    )
    assert.equal(
        shouldPruneLeafPriority(checks, [100], [1000], true, null, null, null),
        true,
        "finite priority output below cutoff must still prune",
    )
    assert.equal(
        shouldPruneLeafDamage(100, 1000),
        true,
        "finite pure damage below cutoff must still prune",
    )
}

const abnormalScores = [undefined, null, "", Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]
const finiteScores = [0, 42.5]

// 4. Super-bound combined kernel path: abnormal/missing score abandons to +Infinity; hard minimum keeps -Infinity
{
    for (const raw of [...abnormalScores, ...finiteScores]) {
        const state = {
            settings: {},
            metrics: {},
            selectedStatValues: new Float64Array([0]),
        }
        const plan = {
            specializedScoreKernel: {
                scoreCombinedScalar: () => ({ finalDamage: raw }),
            },
        }
        const actual = superBoundScoreDense(state, plan, 0)
        if (Number.isFinite(raw)) {
            assert.equal(actual, raw, `dense kernel bound must preserve finite score ${raw}`)
        } else {
            assert.equal(actual, Number.POSITIVE_INFINITY, `dense kernel bound must abandon on ${String(raw)}`)
        }
    }
    // Dedicated scoreUpperBoundScalar takes precedence over scoreCombinedScalar
    assert.equal(
        superBoundScoreDense(
            { settings: {}, metrics: {}, selectedStatValues: new Float64Array([0]) },
            {
                specializedScoreKernel: {
                    scoreUpperBoundScalar: () => ({ finalDamage: 7 }),
                    scoreCombinedScalar: () => ({ finalDamage: Number.NaN }),
                },
            },
            0,
        ),
        7,
        "scoreUpperBoundScalar must be preferred when present",
    )
    // Hard minimum failure keeps -Infinity sentinel even when score is abnormal or above target
    for (const raw of [Number.NaN, Number.POSITIVE_INFINITY, 99999]) {
        const state = {
            settings: {},
            metrics: {},
            selectedStatValues: new Float64Array([0]),
            minimumPanelChecks: [{ stat: "hp", minimum: 1000 }],
        }
        const plan = {
            specializedScoreKernel: {
                scoreCombinedScalar: () => ({ finalDamage: raw }),
                outOfCombatPanelUpperBoundValue: () => 10,
            },
        }
        assert.equal(
            superBoundScoreDense(state, plan, 0),
            Number.NEGATIVE_INFINITY,
            `dense hard minimum failure must return -Infinity sentinel (raw=${String(raw)})`,
        )
    }
}

// 5. Fixed-set map bound paths (superBoundScore map branch & dense map fallback) with fixed completeSetCounts
{
    const completeSetCounts = new Map([["set-a", 4]])
    for (const raw of [...abnormalScores, ...finiteScores]) {
        let receivedSetCounts = null
        const state = {
            settings: {},
            metrics: {},
            useCompiledDenseScore: false,
            useIndexedSearch: false,
            selected: [],
            panelCalculator: {
                scoreOnlyFromSummary: (statTotals, setCounts, options) => {
                    receivedSetCounts = setCounts
                    assert.equal(options?.upperBoundRounding, true)
                    return { finalDamage: raw, outOfCombatPanel: { hp: 1500 } }
                },
            },
        }
        const plan = {
            completeSetCounts,
            suffixSuperVectors: [new Map([["atk", 5]])],
        }
        const actual = superBoundScore(state, plan, 0)
        assert.equal(receivedSetCounts, completeSetCounts, "map bound must score the plan's fixed completeSetCounts")
        if (Number.isFinite(raw)) {
            assert.equal(actual, raw, `map bound must preserve finite score ${raw}`)
        } else {
            assert.equal(actual, Number.POSITIVE_INFINITY, `map bound must abandon on ${String(raw)}`)
        }
    }
    // Hard minimum failure on map path keeps -Infinity (not converted to +Infinity), including non-finite panel stat optimism
    assert.equal(
        superBoundScore(
            {
                settings: {},
                metrics: {},
                useCompiledDenseScore: false,
                useIndexedSearch: false,
                selected: [],
                minimumPanelChecks: [{ stat: "hp", minimum: 1000 }],
                panelCalculator: {
                    scoreOnlyFromSummary: () => ({ finalDamage: Number.NaN, outOfCombatPanel: { hp: 500 } }),
                },
            },
            { completeSetCounts, suffixSuperVectors: [new Map()] },
            0,
        ),
        Number.NEGATIVE_INFINITY,
        "map hard minimum failure must return -Infinity even when score is NaN",
    )
    // Dense map fallback (kernel without scoreCombinedScalar / scoreScalar)
    for (const raw of [...abnormalScores, ...finiteScores]) {
        const state = {
            settings: {},
            metrics: {},
            statIds: ["atk"],
            selectedStatValues: new Float64Array([1]),
            panelCalculator: {
                scoreOnlyFromSummary: statTotals => {
                    assert.equal(statTotals.get("atk"), 3, "dense fallback must accumulate suffix vector into stat totals")
                    return { finalDamage: raw }
                },
            },
        }
        const plan = {
            completeSetCountsArray: new Int16Array([4]),
            suffixIndexedSuperVectors: [new Float64Array([2])],
            specializedScoreKernel: {},
        }
        const actual = superBoundScoreDense(state, plan, 0)
        if (Number.isFinite(raw)) {
            assert.equal(actual, raw, `dense map fallback must preserve finite score ${raw}`)
        } else {
            assert.equal(actual, Number.POSITIVE_INFINITY, `dense map fallback must abandon on ${String(raw)}`)
        }
    }
}

// 6. Suffix top-K reachable bound: frontier loop and walk branch both return null (and count fallback) on abnormal leaf scores
{
    function makeSuffixFixture({ frontier }) {
        const leafLow = { id: "low", setId: "s" }
        const leafHigh = { id: "high", setId: "s" }
        const state = {
            settings: { enableSuffixFrontierCache: frontier },
            metrics: { safeBoundFallbacks: 0 },
            useDenseSearchState: true,
            selectedStatValuesStack: null,
            selectedStatValues: new Float64Array([0]),
            selectedSetCountValues: new Int16Array([0]),
            selected: [],
            setIndexById: new Map(),
            statIds: ["atk"],
            indexedVectorById: new Map([
                [leafLow.id, { indexes: [0], values: [10] }],
                [leafHigh.id, { indexes: [0], values: [20] }],
            ]),
        }
        const plan = {
            completeSetCountsArray: new Int16Array([0]),
            specializedScoreKernel: {
                // Leaf 1 always scores a valid 10; leaf 2 carries the injected value so partial best cannot hide failure
                scoreScalar: values => ({ finalDamage: values[0] === 20 ? makeSuffixFixture.currentRaw : 10 }),
            },
            suffixCandidateProducts: [2],
            suffixFrontierCache: new Map([[0, [new Float64Array([10]), new Float64Array([20])]]]),
            orderedSlots: [{ groups: [{ discs: [leafLow, leafHigh] }] }],
        }
        return { state, plan }
    }

    for (const frontier of [true, false]) {
        for (const raw of abnormalScores) {
            makeSuffixFixture.currentRaw = raw
            const { state, plan } = makeSuffixFixture({ frontier })
            const actual = suffixTopKReachableBoundScore(state, plan, 0)
            assert.equal(
                actual,
                null,
                `suffix bound (${frontier ? "frontier" : "walk"}) must return null when second leaf score is ${String(raw)}`,
            )
            assert.equal(state.metrics.safeBoundFallbacks, 1, "suffix fallback metric must increment once")
            assert.equal(state.selected.length, 0, "suffix walk must restore selected discs on fallback")
            assert.equal(state.selectedStatValues[0], 0, "suffix walk must restore selected stat totals on fallback")
        }
        for (const raw of [0, 42.5]) {
            makeSuffixFixture.currentRaw = raw
            const { state, plan } = makeSuffixFixture({ frontier })
            const actual = suffixTopKReachableBoundScore(state, plan, 0)
            const expectedBest = Math.max(10, raw)
            assert.ok(
                Number.isFinite(actual) && actual >= expectedBest && actual < expectedBest + 1e-3,
                `suffix bound (${frontier ? "frontier" : "walk"}) must stay a tight valid upper bound for finite scores (raw=${raw}, actual=${actual})`,
            )
            assert.equal(state.metrics.safeBoundFallbacks, 0)
        }
        // Leaf budget overflow must also abandon via null rather than return a partial best
        makeSuffixFixture.currentRaw = 20
        const { state, plan } = makeSuffixFixture({ frontier })
        if (!frontier) {
            assert.equal(suffixTopKReachableBoundScore(state, plan, 0, 1), null, "walk exceeding leaf budget must return null")
            assert.equal(state.metrics.safeBoundFallbacks, 1)
            assert.equal(state.selected.length, 0)
        }
    }
}

console.log("optimizer-leaf-bound-guard passed")
