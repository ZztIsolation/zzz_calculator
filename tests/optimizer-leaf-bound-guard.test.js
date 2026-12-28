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

// 5. Static external negative debuffs (Boss encounters) and runtimeParameter teammate buffs
// must preserve safeForSuperBound pruning and exact Top-10 parity, while manual negative buffs
// and monotonicity-inverting debuffs must remain fail-closed.
{
    const { fileURLToPath } = await import("node:url")
    const { loadCalculatorContext, createInCombatPanelCalculator } = await import("../backend/calculator.js")
    const { createDriveDiscOptimizerRuntime, optimizeDriveDiscs } = await import("../core/driveDiscOptimizer-core.js")
    const { resolveDefaultCalculationConfig } = await import("../core/defaultCalculationConfig.js")

    const catalog = await loadCalculatorContext(fileURLToPath(new URL("../", import.meta.url)))
    const sunbringer = catalog.agentsMap.get("sunbringer")
    assert.ok(sunbringer, "sunbringer agent must exist in catalog")
    const sunbringerWEngine = catalog.wEngines.find(w => w.specialty === sunbringer.specialty)?.id ?? catalog.wEngines[0].id
    const sunbringerCalc = resolveDefaultCalculationConfig(sunbringer.defaultCalculationConfig, 0, 0)
    const [fourA, fourB] = sunbringer.preferredDriveDiscs.defaultSetIds

    // Verify all catalog Boss encounters & runtimeParameter teammate buffs stay safeForSuperBound=true
    const mustStaySafeBuffIds = [
        "boss_encounter.newborn_knot_nameless_vessel.v3_4.p1",
        "boss_encounter.kusariku.v3_4.p3",
        "boss_encounter.scorched_horizon_phaethon.v3_4.p1",
        "boss_encounter.molten_hunt.v3_3.p3",
        "juhufu.potential.fierce_tiger",
        "rina.potential.perfect_service",
        "koleda.potential.demolition_operation",
        "remielle_dan.core_passive.alienation",
        "remielle_dan.additional.fragrant_invitation",
        "kafka.additional.forgiveness_not_mercy",
    ]
    for (const buffId of mustStaySafeBuffIds) {
        assert.ok(catalog.combatBuffs.some(b => b.id === buffId), `catalog buff must exist: ${buffId}`)
        const calc = createInCombatPanelCalculator(catalog, {
            agentId: "sunbringer", coreSkillLevel: "F", cinemaLevel: 0, potentialLevel: 0,
            wEngineId: sunbringerWEngine, wEngineModificationLevel: 1,
            combatBuffs: { activeBuffIds: [buffId, `driveDisc4pc:${fourA}.self`] },
            damage: sunbringerCalc,
        })
        const meta = calc.optimizerStatMetadata({ minimums: {} })
        assert.equal(meta.safeForSuperBound, true, `buff ${buffId} must keep safeForSuperBound=true`)
    }

    // Manual negative buffs must remain fail-closed (regression contract)
    {
        const calc = createInCombatPanelCalculator(catalog, {
            agentId: "sunbringer", coreSkillLevel: "F", cinemaLevel: 0, potentialLevel: 0,
            wEngineId: sunbringerWEngine, wEngineModificationLevel: 1,
            combatBuffs: {
                activeBuffIds: [`driveDisc4pc:${fourA}.self`],
                manualStats: [{ id: "neg-manual", stat: "critDmg", value: -10, mode: "flat" }],
            },
            damage: sunbringerCalc,
        })
        const meta = calc.optimizerStatMetadata({ minimums: {} })
        assert.equal(meta.safeForSuperBound, false, "manual negative buff must remain fail-closed")
        assert.equal(meta.strictMonotonic, false, "manual negative buff must disable strictMonotonic")
    }

    // Extreme monotonicity-inverting static boss debuffs must also fail-closed
    for (const [stat, value] of [["critDmg", -80], ["anomalyDamageBonus", -150]]) {
        const fakeBoss = {
            id: `boss_encounter.synthetic_invert_${stat}`,
            name: { zhCN: "反号测试敌情" },
            sourceType: "boss",
            scope: "inCombat",
            effects: [{ id: "inv", type: "fixed", stat, mode: "flat", value, target: { kind: "default" } }],
        }
        const syntheticCatalog = {
            ...catalog,
            combatBuffs: [...catalog.combatBuffs, fakeBoss],
            combatBuffsMap: new Map(catalog.combatBuffsMap).set(fakeBoss.id, fakeBoss),
        }
        const calc = createInCombatPanelCalculator(syntheticCatalog, {
            agentId: "sunbringer", coreSkillLevel: "F", cinemaLevel: 0, potentialLevel: 0,
            wEngineId: sunbringerWEngine, wEngineModificationLevel: 1,
            combatBuffs: { activeBuffIds: [fakeBoss.id, `driveDisc4pc:${fourA}.self`] },
            damage: sunbringerCalc,
        })
        const meta = calc.optimizerStatMetadata({ minimums: {} })
        assert.equal(meta.safeForSuperBound, false, `inverting boss debuff (${stat}=${value}) must fail-closed`)
    }

    // Sunbringer multi-4pc + free-2pc + Boss + minimums: sync, iterative async, and brute-force must match Top-10 identically
    const smallDiscs = []
    let seq = 1
    const mains = { 1: ["hpFlat", 2200], 2: ["atkFlat", 316], 3: ["defFlat", 184], 4: ["critDmg", 48], 5: ["fireDmg", 30], 6: ["defPct", 30] }
    for (const setId of [fourA, fourB, "woodpecker_electro"]) {
        for (let slot = 1; slot <= 6; slot += 1) {
            const count = setId === "woodpecker_electro" ? 1 : 2
            for (let i = 0; i < count; i += 1) {
                smallDiscs.push({
                    id: `sb-parity-${seq}`, ownerId: "default", setId, partition: slot, rarity: "S", level: 15,
                    mainStat: { stat: mains[slot][0], value: mains[slot][1] },
                    subStats: [
                        { stat: "defPct", value: 4.8 * (1 + ((seq + slot) % 3)) },
                        { stat: "critRate", value: 2.4 * (1 + ((seq + i) % 4)) },
                        { stat: "critDmg", value: 4.8 * (1 + ((seq * 2) % 4)) },
                        { stat: "penFlat", value: 9 * (1 + (seq % 3)) },
                    ],
                    source: { type: "test", sequence: seq++ },
                })
            }
        }
    }
    const store = { version: 1, currentOwnerId: "default", owners: [{ id: "default" }], driveDiscs: smallDiscs, imports: [], driveDiscLoadouts: [] }
    const baseInput = {
        agentId: "sunbringer", coreSkillLevel: "F", cinemaLevel: 0, potentialLevel: 0,
        wEngineId: sunbringerWEngine, wEngineModificationLevel: 1,
        combatBuffs: { activeBuffIds: ["boss_encounter.newborn_knot_nameless_vessel.v3_4.p1", "juhufu.potential.fierce_tiger"] },
        damage: sunbringerCalc,
        settings: {
            fourPieceSetIds: [fourA, fourB], twoPieceSetIds: [],
            minimums: { critRate: 50 }, minimumPercentUnit: "percent",
            algorithm: "exact-super-bound", disableParallel: true,
        },
    }
    const brute = optimizeDriveDiscs(catalog, store, { ...baseInput, settings: { ...baseInput.settings, enableUpperBoundPruning: false } })
    const prunedSync = optimizeDriveDiscs(catalog, store, { ...baseInput, settings: { ...baseInput.settings, enableUpperBoundPruning: true } })
    const runtime = createDriveDiscOptimizerRuntime({ yieldControl: () => Promise.resolve() })
    const prunedAsync = await runtime.createJob(catalog, store, { ...baseInput, settings: { ...baseInput.settings, enableUpperBoundPruning: true } }).run({ chunkSize: 16, yieldIntervalMs: 0 })

    const sigOf = res => res.results.map(r => `${r.fourPieceSetId}:${r.driveDiscs.map(d => d.id).join(",")}:${r.score.toFixed(6)}`)
    assert.ok(brute.results.length === 10, "sunbringer parity store must produce 10 results")
    assert.ok(prunedSync.metrics.prunedBySuperBound > 0, "sunbringer with boss+teammate buffs must prune")
    assert.ok(prunedAsync.metrics.prunedBySuperBound > 0, "sunbringer async with boss+teammate buffs must prune")
    assert.deepEqual(sigOf(prunedSync), sigOf(brute), "sunbringer pruned sync must match brute-force Top-10")
    assert.deepEqual(sigOf(prunedAsync), sigOf(brute), "sunbringer iterative async must match brute-force Top-10")
}

console.log("optimizer-leaf-bound-guard passed")
