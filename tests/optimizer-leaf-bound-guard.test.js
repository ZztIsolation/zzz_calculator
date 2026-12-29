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

// Plan 1 regression gates: turbulence negative stacking monotonicity, full-catalog bound safety,
// and minimum-aware prewarm / multi-set progress / heuristic dominance contracts.
{
    const { fileURLToPath } = await import("node:url")
    const { loadCalculatorContext, createInCombatPanelCalculator } = await import("../backend/calculator.js")
    const { createDriveDiscOptimizerRuntime, optimizeDriveDiscs } = await import("../core/driveDiscOptimizer-core.js")
    const { resolveDefaultCalculationConfig } = await import("../core/defaultCalculationConfig.js")

    const catalog = await loadCalculatorContext(fileURLToPath(new URL("../", import.meta.url)))
    const defaultDamageFor = (agent, cinemaLevel = 0, potentialLevel = 0) =>
        resolveDefaultCalculationConfig(agent.defaultCalculationConfig, cinemaLevel, potentialLevel)
        ?? { mode: "custom", agentLevel: 60, target: { stunned: true } }
    const wEngineFor = agent => catalog.wEngines.find(engine => engine.relatedAgentId === agent.id)
        ?? catalog.wEngines.find(engine => engine.specialty === agent.specialty)
        ?? catalog.wEngines[0]
    const fourSetFor = agent => agent.preferredDriveDiscs?.defaultSetIds?.[0]
        ?? agent.preferredDriveDiscs?.defaultSetId
        ?? catalog.driveDiscSets[0].id
    const hasBuffRules = effect => Boolean(effect?.effects?.length || effect?.stats?.length)
    const fourPieceBuffIdsFor = setId => {
        const set = catalog.driveDiscSetsMap.get(setId) ?? catalog.driveDiscSets.find(item => item.id === setId)
        const fourPiece = set?.fourPiece
        if (!fourPiece) return []
        const ids = []
        if (hasBuffRules(fourPiece.selfBuff) || (!fourPiece.selfBuff && hasBuffRules(fourPiece))) {
            ids.push(`driveDisc4pc:${setId}.self`)
        }
        if (hasBuffRules(fourPiece.teamBuff)) ids.push(`driveDisc4pc:${setId}.team`)
        return ids
    }
    const defaultOwnBuffIds = agent => {
        const buffs = agent.combatBuffs ?? {}
        const ids = []
        if (buffs.corePassive?.scope === "inCombat" && buffs.corePassive.defaultChecked !== false) {
            ids.push(`agent:${agent.id}.corePassive`)
        }
        if (buffs.additionalAbility?.scope === "inCombat" && buffs.additionalAbility.defaultChecked !== false) {
            ids.push(`agent:${agent.id}.additionalAbility`)
        }
        for (const buff of buffs.skillBuffs ?? []) {
            if (buff?.id && buff.scope === "inCombat" && buff.defaultChecked === true) ids.push(`agent:${agent.id}.skill.${buff.id}`)
        }
        for (const buff of buffs.cinemaBuffs ?? []) {
            if (buff?.scope === "inCombat" && Number(buff.cinemaLevel) <= 0) ids.push(`agent:${agent.id}.cinema.${buff.cinemaLevel}`)
        }
        return ids
    }
    const allOwnBuffIds = agent => {
        const buffs = agent.combatBuffs ?? {}
        const ids = []
        if (buffs.corePassive) ids.push(`agent:${agent.id}.corePassive`)
        if (buffs.additionalAbility) ids.push(`agent:${agent.id}.additionalAbility`)
        for (const buff of buffs.skillBuffs ?? []) {
            if (buff?.id) ids.push(`agent:${agent.id}.skill.${buff.id}`)
        }
        for (const buff of buffs.cinemaBuffs ?? []) {
            if (buff?.cinemaLevel !== undefined) ids.push(`agent:${agent.id}.cinema.${buff.cinemaLevel}`)
        }
        // Potential effects materialize into the entries above via potentialLevel; also cover an
        // explicit potentialBuffs list if a future catalog version adds one.
        for (const buff of buffs.potentialBuffs ?? []) {
            if (buff?.id) ids.push(buff.activeBuffId ?? `agent:${agent.id}.skill.${buff.id}`)
        }
        return ids
    }
    const makeDisc = (id, setId, partition, mainStat, mainValue, subStats, sequence = 1) => ({
        id,
        ownerId: "default",
        setId,
        partition,
        rarity: "S",
        level: 15,
        mainStat: { stat: mainStat, value: mainValue },
        subStats,
        source: { type: "test", sequence },
    })
    const makeStore = driveDiscs => ({
        version: 1,
        currentOwnerId: "default",
        owners: [{ id: "default", label: "default" }],
        driveDiscs,
        imports: [],
        driveDiscLoadouts: [],
    })
    const discOrderOf = result => result.results.map(item => `${item.fourPieceSetId}:${item.driveDiscs.map(disc => disc.id).join(",")}`)
    const assertTop10Equal = (actual, expected, label) => {
        assert.deepEqual(discOrderOf(actual), discOrderOf(expected), `${label} Top-10 order must match`)
        assert.equal(actual.results.length, expected.results.length, `${label} result count must match`)
        for (let index = 0; index < actual.results.length; index += 1) {
            const left = actual.results[index]
            const right = expected.results[index]
            assert.ok(
                Number.isFinite(left.score) && Math.abs(left.score - right.score) <= Math.max(1, Math.abs(right.score)) * 1e-9,
                `${label} result ${index} score must match (${left.score} vs ${right.score})`,
            )
            if (Array.isArray(right.rankingValues)) {
                assert.ok(Array.isArray(left.rankingValues), `${label} result ${index} must include rankingValues`)
                assert.equal(left.rankingValues.length, right.rankingValues.length, `${label} result ${index} rankingValues length must match`)
                for (let k = 0; k < right.rankingValues.length; k += 1) {
                    assert.ok(
                        Math.abs(left.rankingValues[k] - right.rankingValues[k]) <= Math.max(1, Math.abs(right.rankingValues[k])) * 1e-9,
                        `${label} result ${index} rankingValues[${k}] must match (${left.rankingValues[k]} vs ${right.rankingValues[k]})`,
                    )
                }
            }
            if (right.objectiveValues && typeof right.objectiveValues === "object") {
                assert.ok(left.objectiveValues && typeof left.objectiveValues === "object", `${label} result ${index} must include objectiveValues`)
                assert.deepEqual(
                    Object.keys(left.objectiveValues).sort(),
                    Object.keys(right.objectiveValues).sort(),
                    `${label} result ${index} objectiveValues keys must match`,
                )
                for (const key of Object.keys(right.objectiveValues)) {
                    assert.ok(
                        Math.abs(Number(left.objectiveValues[key]) - Number(right.objectiveValues[key]))
                            <= Math.max(1, Math.abs(Number(right.objectiveValues[key]))) * 1e-9,
                        `${label} result ${index} objectiveValues.${key} must match`,
                    )
                }
            }
        }
    }

    // A. Turbulence negative stacking monotonicity guard
    {
        const syntheticBuff = (id, sourceType, stat, value) => ({
            id,
            name: { zhCN: id },
            sourceType,
            scope: "inCombat",
            effects: [{ id: `${id}-effect`, type: "fixed", stat, mode: "flat", value, target: { kind: "default" } }],
        })
        const bossAnomalyNeg60 = syntheticBuff("synthetic.boss.anomaly_neg60", "boss", "anomalyDamageBonus", -60)
        const fieldTurbNeg60 = syntheticBuff("synthetic.field.turbulence_neg60", "field", "turbulenceDamageBonus", -60)
        const bossAnomalyNeg40 = syntheticBuff("synthetic.boss.anomaly_neg40", "boss", "anomalyDamageBonus", -40)
        const syntheticCatalog = {
            ...catalog,
            combatBuffs: [...catalog.combatBuffs, bossAnomalyNeg60, fieldTurbNeg60, bossAnomalyNeg40],
            combatBuffsMap: new Map(catalog.combatBuffsMap),
        }
        for (const buff of [bossAnomalyNeg60, fieldTurbNeg60, bossAnomalyNeg40]) {
            syntheticCatalog.combatBuffsMap.set(buff.id, buff)
        }

        const jane = catalog.agentsMap.get("jane_doe")
        const wEngine = wEngineFor(jane)
        const four = fourSetFor(jane)
        const two = four === "hormone_punk" ? "woodpecker_electro" : "hormone_punk"
        const turbulenceDamage = {
            mode: "custom",
            agentLevel: 60,
            name: { zhCN: "简乱流负值叠加测试" },
            target: { stunned: true },
            events: [{
                id: "jane-turbulence-guard",
                kind: "anomaly",
                settlementType: "turbulence",
                anomalyEffect: "assault",
                elapsedSeconds: 0,
                count: 1,
                stunned: true,
            }],
            selectedEventId: "jane-turbulence-guard",
        }
        const metadataFor = activeBuffIds => createInCombatPanelCalculator(syntheticCatalog, {
            agentId: jane.id,
            coreSkillLevel: "F",
            cinemaLevel: 0,
            potentialLevel: 0,
            wEngineId: wEngine.id,
            wEngineModificationLevel: 1,
            damage: turbulenceDamage,
            combatBuffs: { activeBuffIds },
        }).optimizerStatMetadata({ minimums: {} })

        const combinedMeta = metadataFor([bossAnomalyNeg60.id, fieldTurbNeg60.id])
        assert.equal(combinedMeta.safeForSuperBound, false, "-60% anomaly + -60% turbulence debuffs must disable safeForSuperBound")
        assert.equal(combinedMeta.strictMonotonic, false, "-60% anomaly + -60% turbulence debuffs must disable strictMonotonic")

        const singleMeta = metadataFor([bossAnomalyNeg40.id])
        assert.equal(singleMeta.safeForSuperBound, true, "single -40% anomalyDamageBonus must stay safeForSuperBound")

        const critDebuff35 = syntheticBuff("synthetic.boss.critd_neg35", "boss", "critDmg", -35)
        const critBuffCatalog = {
            ...catalog,
            combatBuffs: [...catalog.combatBuffs, critDebuff35],
            combatBuffsMap: new Map(catalog.combatBuffsMap).set(critDebuff35.id, critDebuff35),
        }
        const lowBaseCritJane = { ...jane, level60: { ...jane.level60, critDmg: 30 } }
        const lowBaseCritCatalog = {
            ...critBuffCatalog,
            agents: catalog.agents.map(agent => (agent.id === jane.id ? lowBaseCritJane : agent)),
            agentsMap: new Map(catalog.agentsMap).set(jane.id, lowBaseCritJane),
        }
        const critMetaFor = catalogArg => createInCombatPanelCalculator(catalogArg, {
            agentId: jane.id,
            coreSkillLevel: "F",
            cinemaLevel: 0,
            potentialLevel: 0,
            wEngineId: wEngine.id,
            wEngineModificationLevel: 1,
            damage: turbulenceDamage,
            combatBuffs: { activeBuffIds: [critDebuff35.id] },
        }).optimizerStatMetadata({ minimums: {} })
        assert.equal(critMetaFor(lowBaseCritCatalog).safeForSuperBound, false, "base critDmg 0.3 with -0.35 critDmg offset must fail safeForSuperBound")
        assert.equal(critMetaFor(critBuffCatalog).safeForSuperBound, true, "base critDmg 0.5 with -0.35 critDmg offset must stay safeForSuperBound")

        const discs = []
        let sequence = 1
        const mains = { 1: ["hpFlat", 2200], 2: ["atkFlat", 316], 3: ["defFlat", 184], 4: ["critDmg", 48], 5: ["physicalDmg", 30], 6: ["atkPct", 30] }
        for (const [setId, perSlot] of [[four, 2], [two, 1]]) {
            for (let slot = 1; slot <= 6; slot += 1) {
                for (let index = 0; index < perSlot; index += 1) {
                    discs.push(makeDisc(`turb-${sequence}`, setId, slot, mains[slot][0], mains[slot][1], [
                        { stat: "anomalyProficiency", value: 9 + (sequence % 4) },
                        { stat: "atkPct", value: 3 + (sequence % 3) },
                    ], sequence++))
                }
            }
        }
        const store = makeStore(discs)
        const input = {
            agentId: jane.id,
            coreSkillLevel: "F",
            cinemaLevel: 0,
            potentialLevel: 0,
            wEngineId: wEngine.id,
            wEngineModificationLevel: 1,
            damage: turbulenceDamage,
            combatBuffs: { activeBuffIds: [bossAnomalyNeg60.id, fieldTurbNeg60.id] },
            settings: {
                fourPieceSetIds: [four],
                twoPieceSetIds: [two],
                minimums: {},
                mainStatLimits: { 4: [], 5: [], 6: [] },
                algorithm: "exact-super-bound",
                disableParallel: true,
            },
        }
        const pruned = optimizeDriveDiscs(syntheticCatalog, store, { ...input, settings: { ...input.settings, enableUpperBoundPruning: true } })
        const exhaustive = optimizeDriveDiscs(syntheticCatalog, store, { ...input, settings: { ...input.settings, enableUpperBoundPruning: false } })
        assert.equal(pruned.metrics.prunedBySuperBound, 0, "unsafe turbulence stacking must fall back to conservative enumeration")
        assert.ok(pruned.results.length >= 10, "turbulence fallback fixture must yield a full Top-10")
        assertTop10Equal(pruned, exhaustive, "turbulence fallback")
    }

    // B. Full catalog pruning safety gate
    {
        const visibleAgents = catalog.agents.filter(agent => !agent.hidden)
        assert.ok(visibleAgents.length > 0, "visible agent catalog must not be empty")
        for (const agent of visibleAgents) {
            const wEngine = wEngineFor(agent)
            const four = fourSetFor(agent)
            const wEngineSelfIds = wEngine.effect?.selfBuff?.scope === "inCombat" ? [`wEngine:${wEngine.id}.self`] : []
            const defaultMeta = createInCombatPanelCalculator(catalog, {
                agentId: agent.id,
                coreSkillLevel: "F",
                cinemaLevel: 0,
                potentialLevel: 0,
                wEngineId: wEngine.id,
                wEngineModificationLevel: 1,
                damage: defaultDamageFor(agent, 0, 0),
                combatBuffs: {
                    activeBuffIds: [...new Set([...defaultOwnBuffIds(agent), ...wEngineSelfIds, ...fourPieceBuffIdsFor(four)])],
                },
            }).optimizerStatMetadata({ minimums: {} })
            assert.equal(defaultMeta.safeForSuperBound, true, `${agent.id} default config must stay safeForSuperBound`)

            const maxMeta = createInCombatPanelCalculator(catalog, {
                agentId: agent.id,
                coreSkillLevel: "F",
                cinemaLevel: 6,
                potentialLevel: 6,
                wEngineId: wEngine.id,
                wEngineModificationLevel: 1,
                damage: defaultDamageFor(agent, 6, 6),
                combatBuffs: { activeBuffIds: [...new Set(allOwnBuffIds(agent))] },
            }).optimizerStatMetadata({ minimums: {} })
            assert.equal(maxMeta.safeForSuperBound, true, `${agent.id} cinema 6 / potential 6 all self buffs must stay safeForSuperBound`)
        }

        const representativeIds = ["ellen_joe", "sunbringer", "yixuan", "hoshimi_miyabi", "jane_doe", "aria", "yaojiayin", "vivian"]
        for (const agentId of representativeIds) {
            const agent = catalog.agentsMap.get(agentId)
            assert.ok(agent, `representative agent must exist: ${agentId}`)
            const wEngine = wEngineFor(agent)
            const damage = defaultDamageFor(agent, 0, 0)
            for (const buff of catalog.combatBuffs) {
                const meta = createInCombatPanelCalculator(catalog, {
                    agentId: agent.id,
                    coreSkillLevel: "F",
                    cinemaLevel: 0,
                    potentialLevel: 0,
                    wEngineId: wEngine.id,
                    wEngineModificationLevel: 1,
                    damage,
                    combatBuffs: { activeBuffIds: [buff.id] },
                }).optimizerStatMetadata({ minimums: {} })
                assert.equal(meta.safeForSuperBound, true, `catalog buff ${buff.id} on ${agentId} must stay safeForSuperBound`)
            }
        }

        for (const wEngine of catalog.wEngines) {
            const wearer = catalog.agents.find(agent => !agent.hidden && agent.specialty === wEngine.specialty) ?? catalog.agents[0]
            const damage = defaultDamageFor(wearer, 0, 0)
            for (const modificationLevel of [1, 5]) {
                const meta = createInCombatPanelCalculator(catalog, {
                    agentId: wearer.id,
                    coreSkillLevel: "F",
                    cinemaLevel: 0,
                    potentialLevel: 0,
                    wEngineId: wEngine.id,
                    wEngineModificationLevel: modificationLevel,
                    damage,
                    combatBuffs: { activeBuffIds: [`wEngine:${wEngine.id}.self`] },
                }).optimizerStatMetadata({ minimums: {} })
                assert.equal(meta.safeForSuperBound, true, `wEngine ${wEngine.id} mod ${modificationLevel} must stay safeForSuperBound`)
            }
        }

        const setProbeAgent = catalog.agentsMap.get("sunbringer")
        for (const set of catalog.driveDiscSets) {
            const meta = createInCombatPanelCalculator(catalog, {
                agentId: setProbeAgent.id,
                coreSkillLevel: "F",
                cinemaLevel: 0,
                potentialLevel: 0,
                wEngineId: wEngineFor(setProbeAgent).id,
                wEngineModificationLevel: 1,
                damage: defaultDamageFor(setProbeAgent, 0, 0),
                combatBuffs: { activeBuffIds: fourPieceBuffIdsFor(set.id) },
            }).optimizerStatMetadata({ minimums: {} })
            assert.equal(meta.safeForSuperBound, true, `driveDiscSet ${set.id} 4pc buff must stay safeForSuperBound`)
        }
    }

    // C1. Unreachable panel minimums must prune the whole search at depth 0 without scoring leaves
    {
        const sunbringer = catalog.agentsMap.get("sunbringer")
        const [fourA] = sunbringer.preferredDriveDiscs.defaultSetIds
        const twoSet = fourA === "woodpecker_electro" ? "hormone_punk" : "woodpecker_electro"
        const discs = []
        let sequence = 1
        const mains = { 1: ["hpFlat", 2200], 2: ["atkFlat", 316], 3: ["defFlat", 184], 4: ["critDmg", 48], 5: ["atkPct", 30], 6: ["atkPct", 30] }
        for (let slot = 1; slot <= 6; slot += 1) {
            for (let index = 0; index < 3; index += 1) {
                const setId = index < 2 ? fourA : twoSet
                discs.push(makeDisc(`unreach-${sequence}`, setId, slot, mains[slot][0], mains[slot][1], [
                    { stat: "critRate", value: 2.4 },
                    { stat: "critDmg", value: 4.8 + index },
                    { stat: "hpFlat", value: 200 + index * 50 },
                ], sequence++))
            }
        }
        const store = makeStore(discs)

        const sunInput = {
            agentId: sunbringer.id,
            coreSkillLevel: "F",
            cinemaLevel: 0,
            potentialLevel: 0,
            wEngineId: wEngineFor(sunbringer).id,
            wEngineModificationLevel: 1,
            damage: defaultDamageFor(sunbringer, 0, 0),
            combatBuffs: { activeBuffIds: [] },
            settings: {
                fourPieceSetIds: [fourA],
                twoPieceSetIds: [twoSet],
                minimums: { hp: 30000 },
                minimumPercentUnit: "percent",
                objectiveMode: "damage",
                optimizationPriorities: [],
                mainStatLimits: { 4: [], 5: [], 6: [] },
                algorithm: "exact-super-bound",
                disableParallel: true,
                enableUpperBoundPruning: true,
            },
        }
        const sunResult = optimizeDriveDiscs(catalog, store, sunInput)
        assert.ok(sunResult.metrics.estimatedCombinationCount > 0, "sunbringer unreachable fixture must have combinations")
        assert.equal(sunResult.results.length, 0, "unreachable hp minimum must return zero results")
        assert.equal(sunResult.metrics.evaluated, 0, "unreachable hp minimum must score zero combinations")
        assert.equal(
            sunResult.metrics.prunedBySuperBound,
            sunResult.metrics.estimatedCombinationCount,
            "unreachable hp minimum must prune every estimated combination",
        )

        const yaojiayin = catalog.agentsMap.get("yaojiayin")
        const yyFour = fourSetFor(yaojiayin)
        const yyTwo = yyFour === twoSet ? fourA : twoSet
        const yyStore = makeStore(discs.map(disc => ({
            ...disc,
            setId: disc.setId === fourA ? yyFour : yyTwo,
        })))
        const yyResult = optimizeDriveDiscs(catalog, yyStore, {
            agentId: yaojiayin.id,
            coreSkillLevel: "F",
            cinemaLevel: 0,
            potentialLevel: 0,
            wEngineId: wEngineFor(yaojiayin).id,
            wEngineModificationLevel: 1,
            damage: defaultDamageFor(yaojiayin, 0, 0),
            combatBuffs: { activeBuffIds: [] },
            settings: {
                fourPieceSetIds: [yyFour],
                twoPieceSetIds: [yyTwo],
                objectiveMode: "priority",
                optimizationPriorities: [{ type: "reach", stat: "atk", value: 3429 }, { type: "output" }],
                minimums: { hp: 30000 },
                minimumPercentUnit: "percent",
                mainStatLimits: { 4: [], 5: [], 6: [] },
                algorithm: "exact-super-bound",
                disableParallel: true,
                enableUpperBoundPruning: true,
            },
        })
        assert.equal(yyResult.settings.objectiveMode, "priority", "C1 yaojiayin fixture must actually run in priority mode")
        assert.ok(
            Array.isArray(yyResult.settings.optimizationPriorities) && yyResult.settings.optimizationPriorities.length >= 2,
            "C1 yaojiayin fixture must retain normalized optimizationPriorities",
        )
        assert.ok(yyResult.metrics.estimatedCombinationCount > 0, "yaojiayin unreachable fixture must have combinations")
        assert.equal(yyResult.results.length, 0, "priority mode unreachable hp minimum must return zero results")
        assert.equal(yyResult.metrics.evaluated, 0, "priority mode unreachable hp minimum must score zero combinations")
        assert.equal(
            yyResult.metrics.prunedBySuperBound,
            yyResult.metrics.estimatedCombinationCount,
            "priority mode unreachable hp minimum must prune every estimated combination",
        )
    }

    // C2. Strict reachable off-meta minimum (hp >= 13200 on Ellen where HP has 0 damage weight):
    // 25 god-roll critDmg slot-4 discs all miss hp >= 13200 (Pass 1 damage beam finds 0 feasible seeds),
    // while 12 hpPct slot-4 discs yield 10+ feasible builds (Pass 2 minimum-biased seeding finds 10 feasible seeds).
    {
        const ellen = catalog.agentsMap.get("ellen_joe")
        const fourA = "hormone_punk"
        const twoSet = "woodpecker_electro"
        const discs = []
        let sequence = 1
        const fixedMains = { 1: ["hpFlat", 2200], 2: ["atkFlat", 316], 3: ["defFlat", 184], 5: ["iceDmg", 30], 6: ["atkPct", 30] }
        for (const slot of [1, 2, 3, 5, 6]) {
            const setId = slot <= 3 ? fourA : twoSet
            const [stat, value] = fixedMains[slot]
            const count = slot <= 3 ? 2 : 1
            for (let i = 0; i < count; i += 1) {
                discs.push(makeDisc(`reachmin-${sequence}`, setId, slot, stat, value, [
                    { stat: "critRate", value: 4.8 + i * 2.4 },
                    { stat: "critDmg", value: 9.6 + i * 4.8 },
                    { stat: "atkPct", value: 3 + i * 3 },
                ], sequence++))
            }
        }
        // 25 high-damage critDmg slot-4 discs (0 HP -> fail hp >= 13200; top 96 Pass-1 beam is 100% these discs)
        for (let index = 0; index < 25; index += 1) {
            discs.push(makeDisc(`reachmin-cd-${sequence}`, fourA, 4, "critDmg", 48, [
                { stat: "critRate", value: 12 + (index % 5) * 2.4 },
                { stat: "atkPct", value: 12 + index * 0.6 },
                { stat: "atkFlat", value: 38 + index * 2 },
            ], sequence++))
        }
        // 12 hpPct slot-4 discs (10 of 12 pass hp >= 13200, lower damage weight so Pass 1 misses them)
        for (let index = 0; index < 12; index += 1) {
            discs.push(makeDisc(`reachmin-hp-${sequence}`, fourA, 4, "hpPct", 30, [
                { stat: "hpFlat", value: 336 + index * 56 },
                { stat: "hpPct", value: 6 + (index % 3) * 3 },
                { stat: "critRate", value: 2.4 * (1 + (index % 3)) },
                { stat: "critDmg", value: 4.8 * (1 + (index % 2)) },
            ], sequence++))
        }
        const store = makeStore(discs)
        const baseInput = {
            agentId: ellen.id,
            coreSkillLevel: "F",
            cinemaLevel: 0,
            potentialLevel: 0,
            wEngineId: wEngineFor(ellen).id,
            wEngineModificationLevel: 1,
            damage: defaultDamageFor(ellen, 0, 0),
            combatBuffs: { activeBuffIds: [] },
            settings: {
                fourPieceSetIds: [fourA],
                twoPieceSetIds: [twoSet],
                minimums: { hp: 13200 },
                minimumPercentUnit: "percent",
                mainStatLimits: { 4: [], 5: [], 6: [] },
                algorithm: "exact-super-bound",
                disableParallel: true,
            },
        }
        for (const [objectiveMode, optimizationPriorities] of [
            ["damage", []],
            ["priority", [{ type: "maximize", stat: "atk" }, { type: "output" }]],
        ]) {
            const label = `reachable minimum ${objectiveMode}`
            const exhaustive = optimizeDriveDiscs(catalog, store, {
                ...baseInput,
                settings: { ...baseInput.settings, objectiveMode, optimizationPriorities, enableUpperBoundPruning: false },
            })
            const pruned = optimizeDriveDiscs(catalog, store, {
                ...baseInput,
                settings: { ...baseInput.settings, objectiveMode, optimizationPriorities, enableUpperBoundPruning: true },
            })
            assert.equal(exhaustive.results.length, 10, `${label} must have enough eligible builds for Top-10`)
            assert.ok(
                exhaustive.metrics.rejectedByMinimums >= 150,
                `${label} must have a large infeasible majority so Pass 1 damage beam misses the minimum (got ${exhaustive.metrics.rejectedByMinimums})`,
            )
            assert.ok(
                pruned.metrics.seededTopKCount >= 10,
                `${label} Pass-2 minimum-biased seeding must discover at least 10 feasible seeds (got ${pruned.metrics.seededTopKCount})`,
            )
            assertTop10Equal(pruned, exhaustive, label)
            assert.ok(pruned.metrics.prunedBySuperBound > 0, `${label} must prune infeasible/low-cutoff branches`)
            assert.equal(
                pruned.metrics.evaluated + pruned.metrics.prunedBySuperBound,
                pruned.metrics.estimatedCombinationCount,
                `${label} evaluated + prunedBySuperBound must equal estimatedCombinationCount`,
            )
        }
    }

    // C3. Multi-4pc progress contract, protocol validation (blank vs integer 0 disc IDs), preview completed count,
    // preparing fields, and mid-seed cancellation
    {
        const sunbringer = catalog.agentsMap.get("sunbringer")
        const [fourA, fourB] = sunbringer.preferredDriveDiscs.defaultSetIds
        const twoSet = "woodpecker_electro" === fourA || "woodpecker_electro" === fourB ? "hormone_punk" : "woodpecker_electro"
        const discs = []
        let sequence = 1
        for (let slot = 1; slot <= 6; slot += 1) {
            const mainStat = slot === 1 ? "hpFlat" : slot === 2 ? "atkFlat" : slot === 3 ? "defFlat" : slot === 4 ? "critDmg" : "atkPct"
            const mainValue = slot === 1 ? 2200 : slot === 2 ? 316 : slot === 3 ? 184 : slot === 4 ? 48 : 30
            for (let index = 0; index < 2; index += 1) {
                discs.push(makeDisc(`multi-a-${sequence++}`, fourA, slot, mainStat, mainValue, [
                    { stat: "critRate", value: 5 + index },
                    { stat: "critDmg", value: 12 + index * 2 },
                    { stat: "atkPct", value: 6 + index },
                ], sequence))
            }
            for (let index = 0; index < 1; index += 1) {
                discs.push(makeDisc(`multi-b-${sequence++}`, fourB, slot, mainStat, mainValue, [
                    { stat: "defPct", value: 4 + index },
                    { stat: "hpFlat", value: 100 + index * 10 },
                    { stat: "penFlat", value: 9 },
                ], sequence))
            }
            discs.push(makeDisc(`multi-t-${sequence++}`, twoSet, slot, mainStat, mainValue, [
                { stat: "critRate", value: 3 },
                { stat: "critDmg", value: 6 },
            ], sequence))
        }
        const store = makeStore(discs)
        const baseInput = {
            agentId: sunbringer.id,
            coreSkillLevel: "F",
            cinemaLevel: 0,
            potentialLevel: 0,
            wEngineId: wEngineFor(sunbringer).id,
            wEngineModificationLevel: 1,
            damage: defaultDamageFor(sunbringer, 0, 0),
            combatBuffs: { activeBuffIds: [] },
            settings: {
                fourPieceSetIds: [fourA, fourB],
                twoPieceSetIds: [twoSet],
                minimums: {},
                mainStatLimits: { 4: [], 5: [], 6: [] },
                algorithm: "exact-super-bound",
                disableParallel: true,
            },
        }
        const exhaustive = optimizeDriveDiscs(catalog, store, {
            ...baseInput,
            settings: { ...baseInput.settings, enableUpperBoundPruning: false },
        })
        const prunedSync = optimizeDriveDiscs(catalog, store, {
            ...baseInput,
            settings: { ...baseInput.settings, enableUpperBoundPruning: true },
        })
        assert.equal(exhaustive.results.length, 10, "multi-4pc baseline must return Top-10")
        assertTop10Equal(prunedSync, exhaustive, "multi-4pc sync pruned")

        const runtime = createDriveDiscOptimizerRuntime({ yieldControl: () => Promise.resolve() })
        const progressEvents = []
        const onProgress = event => progressEvents.push(event)
        const job = runtime.createJob(
            catalog,
            store,
            { ...baseInput, settings: { ...baseInput.settings, enableUpperBoundPruning: true } },
            { onProgress },
        )
        const preview = job.preview()
        assert.equal(preview.metrics.completedFourPieceSetCount, 0, "multi-4pc preview must report 0 completed branches")
        const prunedAsync = await job.run({
            onProgress,
            chunkSize: 16,
            yieldIntervalMs: 0,
            progressIntervalMs: 0,
        })
        assertTop10Equal(prunedAsync, exhaustive, "multi-4pc async pruned")

        const prepEvents = progressEvents.filter(event => event.status === "preparing")
        assert.ok(prepEvents.length >= 2, "multi-4pc job must emit preparing heartbeat per branch")
        assert.ok(
            prepEvents.every(event => event.prepareStage === "four-piece-branch" && Boolean(event.prepareStageLabel)),
            "preparing heartbeats must populate prepareStage and prepareStageLabel",
        )
        const runningSnapshots = progressEvents.filter(event => event.status === "running")
        assert.ok(runningSnapshots.length > 0, "multi-4pc job must emit running progress snapshots")
        let sawNonEmptyCurrentResults = false
        for (const snapshot of runningSnapshots) {
            assert.ok(
                Number(snapshot.metrics?.completedFourPieceSetCount) < baseInput.settings.fourPieceSetIds.length,
                `running snapshot must not count in-progress branch as completed (got ${snapshot.metrics?.completedFourPieceSetCount})`,
            )
            if (Array.isArray(snapshot.currentResults) && snapshot.currentResults.length > 0) {
                sawNonEmptyCurrentResults = true
                for (let idx = 0; idx < snapshot.currentResults.length; idx += 1) {
                    const item = snapshot.currentResults[idx]
                    assert.equal(item.rank, idx + 1, "currentResults rank must be contiguous 1..N")
                    assert.ok(typeof item.score === "number" && Number.isFinite(item.score), "currentResults score must be finite")
                    assert.ok(Array.isArray(item.driveDiscs) && item.driveDiscs.length === 6, "currentResults must carry 6 drive discs")
                    assert.ok(baseInput.settings.fourPieceSetIds.includes(item.fourPieceSetId), "currentResults must carry a valid fourPieceSetId")
                    for (const disc of item.driveDiscs) {
                        const validId = typeof disc?.id === "string" ? disc.id.trim().length > 0 : Number.isSafeInteger(disc?.id)
                        assert.ok(validId, `provisional disc id must satisfy optimizerProtocol (${String(disc?.id)})`)
                    }
                }
            }
        }
        assert.ok(sawNonEmptyCurrentResults, "multi-4pc running snapshots must include non-empty valid currentResults")

        // Protocol edge case: blank disc ID must be filtered out of provisional currentResults while integer ID 0 is preserved
        for (const [idKind, patchedId, expectFiltered] of [
            ["integer-0", 0, false],
            ["blank-string", "   ", true],
        ]) {
            const mutatedDiscs = discs.map((disc, idx) => (idx === 0 ? { ...disc, id: patchedId } : disc))
            const protoEvents = []
            const protoJob = runtime.createJob(
                catalog,
                makeStore(mutatedDiscs),
                {
                    ...baseInput,
                    settings: {
                        ...baseInput.settings,
                        fourPieceSetIds: [fourB, fourA],
                        enableUpperBoundPruning: true,
                    },
                },
            )
            await protoJob.run({
                onProgress: event => protoEvents.push(event),
                chunkSize: 16,
                yieldIntervalMs: 0,
                progressIntervalMs: 0,
            })
            for (const event of protoEvents) {
                for (const row of event.currentResults ?? []) {
                    for (const disc of row.driveDiscs ?? []) {
                        const validId = typeof disc?.id === "string" ? disc.id.trim().length > 0 : Number.isSafeInteger(disc?.id)
                        assert.ok(validId, `protocol edge (${idKind}) must never emit invalid disc id in currentResults`)
                    }
                }
            }
            if (!expectFiltered) {
                const sawZero = protoEvents.some(event =>
                    (event.currentResults ?? []).some(row => (row.driveDiscs ?? []).some(disc => disc.id === 0)),
                )
                assert.ok(sawZero, "integer disc id 0 must remain valid and appear in provisional currentResults")
            }
        }

        // Mid-seed cancellation (triggers inside seedTopKCutoffForSuperBound after startup checks pass)
        let cancelChecks = 0
        const cancelJob = runtime.createJob(catalog, store, {
            ...baseInput,
            settings: { ...baseInput.settings, fourPieceSetIds: [fourA], enableUpperBoundPruning: true },
        })
        await assert.rejects(
            cancelJob.run({
                shouldCancel: () => {
                    cancelChecks += 1
                    return cancelChecks >= 4
                },
            }),
            error => error?.name === "OptimizerCancelledError" || error?.code === "OPTIMIZER_CANCELLED",
            "mid-seed shouldCancel must reject with OptimizerCancelledError",
        )
        assert.ok(cancelChecks >= 4, "mid-seed cancellation must execute past startup into seedTopKCutoffForSuperBound")
    }

    // C4. Codex P0/P1 counterexample regressions:
    // (1) Float-associativity near 99.4% critRate minimum (exact panel 0.9939999999900001 vs branch 0.99399999999):
    //     slot-4 main stat MUST be atkPct (NOT critRate) so total critRate sits directly on the 99.4% boundary.
    {
        const ellen = catalog.agentsMap.get("ellen_joe")
        const critSubs = [7.2, 7.2, 7.2, 11.999999999000002, 7.2, 7.2]
        const mains = { 1: ["hpFlat", 2200], 2: ["atkFlat", 316], 3: ["defFlat", 184], 4: ["atkPct", 30], 5: ["iceDmg", 30], 6: ["atkPct", 30] }
        const discs = [1, 2, 3, 4, 5, 6].map((slot, idx) => makeDisc(
            `float-min-${slot}`,
            slot <= 4 ? "hormone_punk" : "woodpecker_electro",
            slot,
            mains[slot][0],
            mains[slot][1],
            [{ stat: "critRate", value: critSubs[idx] }],
            slot,
        ))
        const store = makeStore(discs)
        const baseInput = {
            agentId: ellen.id,
            coreSkillLevel: "F",
            cinemaLevel: 0,
            potentialLevel: 0,
            wEngineId: wEngineFor(ellen).id,
            wEngineModificationLevel: 1,
            damage: defaultDamageFor(ellen, 0, 0),
            combatBuffs: { activeBuffIds: [] },
            settings: {
                fourPieceSetIds: ["hormone_punk"],
                twoPieceSetIds: ["woodpecker_electro"],
                minimums: { critRate: 99.4 },
                minimumPercentUnit: "percent",
                mainStatLimits: { 4: [], 5: [], 6: [] },
                disableParallel: true,
            },
        }
        const legacy = optimizeDriveDiscs(catalog, store, {
            ...baseInput,
            settings: { ...baseInput.settings, algorithm: "exact-legacy", enableUpperBoundPruning: false },
        })
        assert.equal(legacy.results.length, 1, "float-min fixture must have 1 exact feasible build")
        const exactCr = legacy.results[0]?.data?.outOfCombat?.panel?.critRate
        assert.ok(
            Number.isFinite(exactCr) && Math.abs(exactCr - 0.994) < 1e-9,
            `float-min fixture must sit on the 99.4% boundary (got ${exactCr})`,
        )
        for (const [mode, priorities] of [
            ["damage", []],
            ["priority", [{ type: "maximize", stat: "atk" }, { type: "output" }]],
        ]) {
            const res = optimizeDriveDiscs(catalog, store, {
                ...baseInput,
                settings: {
                    ...baseInput.settings,
                    objectiveMode: mode,
                    optimizationPriorities: priorities,
                    algorithm: "exact-super-bound",
                    enableUpperBoundPruning: true,
                },
            })
            assert.equal(res.results.length, 1, `float-min (${mode}) must not falsely prune unique feasible build`)
            assert.equal(res.metrics.prunedBySuperBound, 0, `float-min (${mode}) must not prune unique feasible build`)
        }
    }

    // (2) Disabling objective scalar kernel must NEVER fall back to unrounded scoreObjectiveScalar:
    //     exact Robin 1954/1955 ATK floor rounding-boundary fixture (11 combos: search-order atk=1954 dmg=115753.75 vs exact atk=1955 dmg=115812.99)
    {
        const robin = catalog.agentsMap.get("robin")
        const robinWEngine = wEngineFor(robin)
        const atkA = 0.0101
        const atkB = 0.4298999989996772
        const discs = [
            makeDisc("b1", "zzz_wiki_1907", 1, "hpFlat", 2200, [{ stat: "atkPct", value: 3 }, { stat: "critRate", value: 4.8 }], 1),
            makeDisc("b2", "zzz_wiki_1907", 2, "atkFlat", 316, [{ stat: "atkPct", value: 3 }, { stat: "critRate", value: 4.8 }], 2),
            makeDisc("b3", "zzz_wiki_1907", 3, "defFlat", 184, [{ stat: "atkPct", value: 3 }, { stat: "critRate", value: 4.8 }], 3),
            makeDisc("b6", "zzz_wiki_1907", 6, "energyRegen", 60, [{ stat: "atkPct", value: 3 }, { stat: "critRate", value: 4.8 }], 4),
            makeDisc("b4-hi", "yunkui_tales", 4, "defPct", 30, [{ stat: "atkFlat", value: atkA }, { stat: "defFlat", value: 15 }], 6),
            makeDisc("b5-1", "yunkui_tales", 5, "etherDmg", 30, [{ stat: "atkFlat", value: atkB }, { stat: "critRate", value: 2.4 }], 8),
            ...Array.from({ length: 10 }, (_, idx) => makeDisc(
                `d1-${idx + 1}`,
                "zzz_wiki_1907",
                2,
                "atkFlat",
                316,
                [{ stat: "atkPct", value: 3 }, { stat: "critRate", value: 4.8 }],
                101 + idx,
            )),
        ]
        const store = makeStore(discs)
        const baseInput = {
            agentId: robin.id,
            coreSkillLevel: "F",
            cinemaLevel: 0,
            potentialLevel: 0,
            wEngineId: robinWEngine.id,
            wEngineModificationLevel: 1,
            damage: defaultDamageFor(robin, 0, 0),
            combatBuffs: { activeBuffIds: defaultOwnBuffIds(robin) },
            settings: {
                fourPieceSetIds: ["zzz_wiki_1907"],
                twoPieceSetIds: [],
                mainStatLimits: { 4: [], 5: [], 6: [] },
                algorithm: "exact-super-bound",
                enableObjectiveScalarKernel: false,
                disableParallel: true,
            },
        }
        for (const [label, extraSettings] of [
            ["scalar-off priority (1954/1955 ATK)", { objectiveMode: "priority", optimizationPriorities: [{ type: "maximize", stat: "atk" }, { type: "output" }], minimums: {} }],
            ["scalar-off damage+hp1000 (1954/1955 ATK)", { objectiveMode: "damage", optimizationPriorities: [], minimums: { hp: 1000 } }],
        ]) {
            const brute = optimizeDriveDiscs(catalog, store, {
                ...baseInput,
                settings: { ...baseInput.settings, ...extraSettings, enableUpperBoundPruning: false },
            })
            const pruned = optimizeDriveDiscs(catalog, store, {
                ...baseInput,
                settings: { ...baseInput.settings, ...extraSettings, enableUpperBoundPruning: true },
            })
            assert.equal(brute.results.length, 10, `${label} brute baseline must return 10 results`)
            assert.equal(brute.results[0]?.data?.outOfCombat?.panel?.atk, 1955, `${label} exact panel ATK must sit at 1955 boundary`)
            assertTop10Equal(pruned, brute, label)
        }
    }

    // (3) Partial-coverage negative buffs must NOT double-multiply coverage; missing/NaN/negative-equipment critDmg must fail-closed;
    //     non-turbulence direct agents must NOT degrade on unrelated turbulence negative stacking
    {
        const jane = catalog.agentsMap.get("jane_doe")
        const ellen = catalog.agentsMap.get("ellen_joe")
        const makeCovBuff = (id, sourceType, stat, value, defaultCov) => ({
            id,
            name: { zhCN: id },
            sourceType,
            scope: "inCombat",
            effects: [{
                id: `${id}-eff`,
                type: "fixed",
                stat,
                mode: "flat",
                value,
                target: { kind: "default" },
                coverage: { default: defaultCov, min: 0, max: 1, step: 0.1 },
            }],
        })
        const bAnom80 = makeCovBuff("syn.boss.anom_neg80_c70", "boss", "anomalyDamageBonus", -80, 0.7)
        const bTurb80 = makeCovBuff("syn.field.turb_neg80_c70", "field", "turbulenceDamageBonus", -80, 0.7)
        const bAnom60 = makeCovBuff("syn.boss.anom_neg60_c100", "boss", "anomalyDamageBonus", -60, 1)
        const bTurb60 = makeCovBuff("syn.field.turb_neg60_c100", "field", "turbulenceDamageBonus", -60, 1)
        const bCd90 = makeCovBuff("syn.boss.cd_neg90_c80", "boss", "critDmg", -90, 0.8)
        const bCd55 = makeCovBuff("syn.boss.cd_neg55_c100", "boss", "critDmg", -55, 1)
        const bCd35 = makeCovBuff("syn.boss.cd_neg35_c100", "boss", "critDmg", -35, 1)
        const syntheticBuffs = [bAnom80, bTurb80, bAnom60, bTurb60, bCd90, bCd55, bCd35]
        const baseWEngine = wEngineFor(ellen)
        const negCdWEngine = {
            ...baseWEngine,
            id: "syn_wengine_neg_cd10",
            level60: { ...baseWEngine.level60, advancedStat: { stat: "critDmg", value: -10, mode: "flat" } },
        }
        const synCat = {
            ...catalog,
            combatBuffs: [...catalog.combatBuffs, ...syntheticBuffs],
            combatBuffsMap: new Map(catalog.combatBuffsMap),
        }
        for (const b of syntheticBuffs) synCat.combatBuffsMap.set(b.id, b)

        const turbDmg = {
            mode: "custom",
            agentLevel: 60,
            target: { stunned: true },
            events: [{
                id: "jane-turb-cov",
                kind: "anomaly",
                count: 1,
                stunned: true,
                settlementType: "turbulence",
                anomalyEffect: "assault",
                anomalyVariant: "normal",
                procCount: 1,
            }],
        }
        // -80% * 0.7 = -56% each => 1 - 0.56 - 0.56 = -0.12 < 0 (must fail-closed!)
        const turbCovMeta = createInCombatPanelCalculator(synCat, {
            agentId: jane.id,
            coreSkillLevel: "F",
            cinemaLevel: 0,
            potentialLevel: 0,
            wEngineId: wEngineFor(jane).id,
            wEngineModificationLevel: 1,
            damage: turbDmg,
            combatBuffs: { activeBuffIds: [bAnom80.id, bTurb80.id] },
        }).optimizerStatMetadata({ minimums: {} })
        assert.equal(turbCovMeta.safeForSuperBound, false, "partial-coverage turbulence -56% + -56% must fail-closed")

        // Ellen direct damage (no turbulence event) with -60% anomaly + -60% turbulence must stay safe
        const ellenDirectMeta = createInCombatPanelCalculator(synCat, {
            agentId: ellen.id,
            coreSkillLevel: "F",
            cinemaLevel: 0,
            potentialLevel: 0,
            wEngineId: baseWEngine.id,
            wEngineModificationLevel: 1,
            damage: defaultDamageFor(ellen, 0, 0),
            combatBuffs: { activeBuffIds: [bAnom60.id, bTurb60.id] },
        }).optimizerStatMetadata({ minimums: {} })
        assert.equal(ellenDirectMeta.safeForSuperBound, true, "direct-only agent must stay safeForSuperBound=true on unrelated turbulence stacking")

        const synCatWithEllenCrit = (critDmgValue, extraWEngine = null) => {
            const patchedEllen = { ...ellen, level60: { ...ellen.level60, critDmg: critDmgValue } }
            return {
                ...synCat,
                agents: synCat.agents.map(a => (a.id === ellen.id ? patchedEllen : a)),
                agentsMap: new Map(synCat.agentsMap).set(ellen.id, patchedEllen),
                ...(extraWEngine ? {
                    wEngines: [...synCat.wEngines, extraWEngine],
                    wEnginesMap: new Map(synCat.wEnginesMap).set(extraWEngine.id, extraWEngine),
                } : {}),
            }
        }
        // Base critDmg 60% with -90% * 0.8 = -72% => -12% < 0 (must fail-closed!)
        assert.equal(
            createInCombatPanelCalculator(synCatWithEllenCrit(60), {
                agentId: ellen.id, coreSkillLevel: "F", cinemaLevel: 0, potentialLevel: 0,
                wEngineId: baseWEngine.id, wEngineModificationLevel: 1,
                damage: defaultDamageFor(ellen, 0, 0),
                combatBuffs: { activeBuffIds: [bCd90.id] },
            }).optimizerStatMetadata({ minimums: {} }).safeForSuperBound,
            false,
            "partial-coverage critDmg -72% on 60% base must fail-closed",
        )
        // Null base critDmg (panel uses 0) with -35% => -35% < 0 (must fail-closed!)
        assert.equal(
            createInCombatPanelCalculator(synCatWithEllenCrit(null), {
                agentId: ellen.id, coreSkillLevel: "F", cinemaLevel: 0, potentialLevel: 0,
                wEngineId: baseWEngine.id, wEngineModificationLevel: 1,
                damage: defaultDamageFor(ellen, 0, 0),
                combatBuffs: { activeBuffIds: [bCd35.id] },
            }).optimizerStatMetadata({ minimums: {} }).safeForSuperBound,
            false,
            "null base critDmg (0) with -35% debuff must fail-closed",
        )
        // NaN base critDmg must fail-closed
        assert.equal(
            createInCombatPanelCalculator(synCatWithEllenCrit(Number.NaN), {
                agentId: ellen.id, coreSkillLevel: "F", cinemaLevel: 0, potentialLevel: 0,
                wEngineId: baseWEngine.id, wEngineModificationLevel: 1,
                damage: defaultDamageFor(ellen, 0, 0),
                combatBuffs: { activeBuffIds: [] },
            }).optimizerStatMetadata({ minimums: {} }).safeForSuperBound,
            false,
            "NaN base critDmg must fail-closed",
        )
        // Base 60% + W-Engine advancedStat -10% + boss -55% => -5% < 0 (must fail-closed!)
        assert.equal(
            createInCombatPanelCalculator(synCatWithEllenCrit(60, negCdWEngine), {
                agentId: ellen.id, coreSkillLevel: "F", cinemaLevel: 0, potentialLevel: 0,
                wEngineId: negCdWEngine.id, wEngineModificationLevel: 1,
                damage: defaultDamageFor(ellen, 0, 0),
                combatBuffs: { activeBuffIds: [bCd55.id] },
            }).optimizerStatMetadata({ minimums: {} }).safeForSuperBound,
            false,
            "negative W-Engine advancedStat critDmg combined with boss debuff must fail-closed",
        )
    }

    // (4) Missing/null/non-numeric panel summary on fallback path must stay conservative (not coerce to 0 and prune)
    {
        const completeSetCounts = new Map([["s", 4]])
        for (const [label, summary, expected] of [
            ["empty summary", { finalDamage: 100 }, 100],
            ["null hp summary", { finalDamage: 100, outOfCombatPanel: { hp: null } }, 100],
            ["whitespace hp summary", { finalDamage: 100, outOfCombatPanel: { hp: "   " } }, 100],
            ["boolean false hp summary", { finalDamage: 100, outOfCombatPanel: { hp: false } }, 100],
            ["empty array hp summary", { finalDamage: 100, outOfCombatPanel: { hp: [] } }, 100],
            ["explicit zero hp summary", { finalDamage: 100, outOfCombatPanel: { hp: 0 } }, Number.NEGATIVE_INFINITY],
        ]) {
            const actual = superBoundScore(
                {
                    settings: {},
                    metrics: {},
                    useCompiledDenseScore: false,
                    useIndexedSearch: false,
                    selected: [],
                    minimumPanelChecks: [{ stat: "hp", minimum: 1000 }],
                    panelCalculator: {
                        scoreOnlyFromSummary: () => summary,
                    },
                },
                { completeSetCounts, suffixSuperVectors: [new Map()] },
                0,
            )
            assert.equal(actual, expected, `fallback minimum bound (${label}) must return ${expected}`)
        }
        // Specialized scalar upper-bound path must also reject non-numeric values ("   ", false, []) without coercing to 0
        for (const badScalar of ["   ", false, []]) {
            assert.equal(
                shouldPruneLeafPriority(
                    [{ type: "maximize", stat: "atk" }, { type: "output" }],
                    [2000, 100],
                    [3000, 200],
                    true,
                    () => badScalar,
                    null,
                    null,
                    100,
                ),
                false,
                `shouldPruneLeafPriority must not coerce ${JSON.stringify(badScalar)} to 0`,
            )
            assert.equal(
                shouldPruneLeafDamage(badScalar, 1000),
                false,
                `shouldPruneLeafDamage must not coerce ${JSON.stringify(badScalar)} to 0`,
            )
            assert.equal(
                superBoundScoreDense(
                    {
                        settings: {},
                        metrics: {},
                        selectedStatValues: new Float64Array([0]),
                        minimumPanelChecks: [{ stat: "hp", minimum: 1000 }],
                    },
                    {
                        completeSetCountsArray: new Int16Array([4]),
                        suffixIndexedSuperVectors: [new Float64Array([0])],
                        specializedScoreKernel: {
                            outOfCombatPanelUpperBoundValue: () => badScalar,
                            scoreCombinedScalar: () => ({ finalDamage: 100 }),
                        },
                    },
                    0,
                ),
                100,
                `superBoundScoreDense minimum check must not coerce ${JSON.stringify(badScalar)} to 0`,
            )
        }
    }

    // (5) Explicit seedAttempts (0, -1, 0.5, 1.9, NaN) vs unset default must behave consistently across sync and async
    //     on a 64-combo store without changing exact Top-10 results
    {
        const ellen = catalog.agentsMap.get("ellen_joe")
        const four = fourSetFor(ellen)
        const two = four === "woodpecker_electro" ? "hormone_punk" : "woodpecker_electro"
        const mains = { 1: ["hpFlat", 2200], 2: ["atkFlat", 316], 3: ["defFlat", 184], 4: ["critDmg", 48], 5: ["iceDmg", 30], 6: ["atkPct", 30] }
        const discs = []
        let seq = 1
        for (let slot = 1; slot <= 6; slot += 1) {
            const setId = slot <= 4 ? four : two
            for (let variant = 0; variant < 2; variant += 1) {
                discs.push(makeDisc(
                    `seedbudget-${slot}-${variant}`,
                    setId,
                    slot,
                    mains[slot][0],
                    mains[slot][1],
                    [
                        { stat: "critRate", value: 2.4 * (1 + variant) },
                        { stat: "critDmg", value: 4.8 * (2 - variant) },
                        { stat: "atkPct", value: 3 * (1 + ((slot + variant) % 2)) },
                    ],
                    seq++,
                ))
            }
        }
        const seedStore = makeStore(discs)
        const runtime = createDriveDiscOptimizerRuntime({ yieldControl: () => Promise.resolve() })
        const makeBudgetInput = seedAttempts => ({
            agentId: ellen.id, coreSkillLevel: "F", cinemaLevel: 0, potentialLevel: 0,
            wEngineId: wEngineFor(ellen).id, wEngineModificationLevel: 1,
            damage: defaultDamageFor(ellen, 0, 0),
            combatBuffs: { activeBuffIds: [] },
            settings: {
                fourPieceSetIds: [four], twoPieceSetIds: [two],
                mainStatLimits: { 4: [], 5: [], 6: [] },
                algorithm: "exact-super-bound", disableParallel: true,
                ...(seedAttempts !== undefined ? { seedAttempts } : {}),
            },
        })
        const defaultSync = optimizeDriveDiscs(catalog, seedStore, makeBudgetInput(undefined))
        const defaultAsync = await runtime.createJob(catalog, seedStore, makeBudgetInput(undefined)).run()
        assert.equal(defaultSync.metrics.estimatedCombinationCount, 64, "seed budget fixture must have 64 combinations")
        assert.equal(defaultSync.results.length, 10, "default unset sync must return Top-10")
        assert.ok(defaultSync.metrics.seededTopKAttempts > 1, "default unset sync must run default warmup seeding")
        assert.ok(defaultAsync.metrics.seededTopKAttempts > 1, "default unset async must run default warmup seeding")
        assertTop10Equal(defaultAsync, defaultSync, "default unset async vs sync Top-10")

        for (const [label, budget, expectedAttempts] of [
            ["0", 0, 0],
            ["-1", -1, 0],
            ["0.5", 0.5, 0],
            ["NaN", Number.NaN, 0],
            ["1.9", 1.9, 1],
        ]) {
            const syncRes = optimizeDriveDiscs(catalog, seedStore, makeBudgetInput(budget))
            const asyncRes = await runtime.createJob(catalog, seedStore, makeBudgetInput(budget)).run()
            for (const [modeName, res] of [["sync", syncRes], ["async", asyncRes]]) {
                assert.equal(
                    res.metrics.seededTopKAttempts,
                    expectedAttempts,
                    `${modeName} settings.seedAttempts=${label} must do ${expectedAttempts} attempts`,
                )
                assert.equal(
                    res.metrics.seedBudgetUsed,
                    expectedAttempts,
                    `${modeName} settings.seedAttempts=${label} must report ${expectedAttempts} budget used`,
                )
                assertTop10Equal(res, defaultSync, `${modeName} settings.seedAttempts=${label} vs default Top-10`)
            }
        }
    }

    // (6) Multi-4pc + real Node 2-Worker plan count aggregation:
    //     - Single plan split across 2 workers must NOT sum enumerationPlanCount or seedPlanCount by worker/shard count.
    //     - Dual 4pc branches (15 plans each with explicit twoSet) must sum enumerationPlanCount across branches (30),
    //       keeping seedPlanCount <= enumerationPlanCount and preserving worker seededTopKCount without leaking internal keys.
    {
        const { optimizeDriveDiscsAsync: optimizeNodeAsync } = await import("../backend/driveDiscOptimizer.js")
        const ellen = catalog.agentsMap.get("ellen_joe")
        const wEngine = wEngineFor(ellen)
        const fourA = "polar_metal"
        const fourB = "hormone_punk"
        const twoSet = "woodpecker_electro"
        const mains = { 1: ["hpFlat", 2200], 2: ["atkFlat", 316], 3: ["defFlat", 184], 4: ["critDmg", 48], 5: ["iceDmg", 30], 6: ["atkPct", 30] }

        // 6a. Single enumeration plan split across 2 workers (slot 1..4 fourA, slot 5..6 twoSet, 1 plan, 256 combos -> multiple parallel tasks)
        const singlePlanDiscs = []
        let seq = 1
        for (let slot = 1; slot <= 6; slot += 1) {
            const setId = slot <= 4 ? fourA : twoSet
            const count = slot <= 4 ? 2 : 4
            for (let i = 0; i < count; i += 1) {
                singlePlanDiscs.push(makeDisc(`par1-${slot}-${i}`, setId, slot, mains[slot][0], mains[slot][1], [
                    { stat: "critRate", value: 2.4 * (1 + (i % 4)) },
                    { stat: "critDmg", value: 4.8 * (1 + ((slot + i) % 3)) },
                    { stat: "atkPct", value: 3 * (1 + (i % 2)) },
                ], seq++))
            }
        }
        const singlePlanRes = await optimizeNodeAsync(catalog, makeStore(singlePlanDiscs), {
            agentId: ellen.id, coreSkillLevel: "F", cinemaLevel: 0, potentialLevel: 0,
            wEngineId: wEngine.id, wEngineModificationLevel: 1,
            damage: defaultDamageFor(ellen, 0, 0),
            combatBuffs: { activeBuffIds: [] },
            settings: {
                fourPieceSetIds: [fourA], twoPieceSetIds: [twoSet],
                mainStatLimits: { 4: [], 5: [], 6: [] },
                algorithm: "exact-super-bound-parallel", workerCount: 2, parallelPrewarmAttempts: 0,
            },
        })
        assert.equal(singlePlanRes.metrics.workerCount, 2, "single-plan parallel fixture must run 2 workers")
        assert.ok(singlePlanRes.metrics.parallelTaskCount > 1, "single-plan parallel fixture must split into >1 shard tasks")
        assert.equal(singlePlanRes.metrics.enumerationPlanCount, 1, "single plan split across workers must keep enumerationPlanCount=1")
        assert.ok(
            singlePlanRes.metrics.seedPlanCount <= singlePlanRes.metrics.enumerationPlanCount,
            `single plan seedPlanCount (${singlePlanRes.metrics.seedPlanCount}) must not exceed enumerationPlanCount (1)`,
        )
        assert.ok(singlePlanRes.metrics.seededTopKCount > 0, "worker seeding with parallelPrewarmAttempts=0 must preserve seededTopKCount")
        assert.equal("_seededPlanKeys" in singlePlanRes.metrics, false, "internal _seededPlanKeys must not leak")

        // 6b. Dual 4pc branches with explicit twoSet across all 6 slots (15 plans per branch -> 30 total across 2 branches)
        const dualPlanDiscs = []
        seq = 1
        for (let slot = 1; slot <= 6; slot += 1) {
            for (const setId of [fourA, fourB]) {
                for (let i = 0; i < (slot === 6 ? 3 : 2); i += 1) {
                    dualPlanDiscs.push(makeDisc(`par2-${setId}-${slot}-${i}`, setId, slot, mains[slot][0], mains[slot][1], [
                        { stat: "critRate", value: 2.4 * (1 + ((seq + i) % 4)) },
                        { stat: "critDmg", value: 4.8 * (1 + ((seq + slot) % 3)) },
                        { stat: "atkPct", value: 3 * (1 + (i % 2)) },
                    ], seq++))
                }
            }
            dualPlanDiscs.push(makeDisc(`par2-two-${slot}`, twoSet, slot, mains[slot][0], mains[slot][1], [
                { stat: "critRate", value: 4.8 }, { stat: "critDmg", value: 9.6 },
            ], seq++))
        }
        const dualPlanRes = await optimizeNodeAsync(catalog, makeStore(dualPlanDiscs), {
            agentId: ellen.id, coreSkillLevel: "F", cinemaLevel: 0, potentialLevel: 0,
            wEngineId: wEngine.id, wEngineModificationLevel: 1,
            damage: defaultDamageFor(ellen, 0, 0),
            combatBuffs: { activeBuffIds: [] },
            settings: {
                fourPieceSetIds: [fourA, fourB], twoPieceSetIds: [twoSet],
                mainStatLimits: { 4: [], 5: [], 6: [] },
                algorithm: "exact-super-bound-parallel", workerCount: 2,
            },
        })
        assert.equal(dualPlanRes.metrics.fourPieceSets.length, 2, "dual-4pc parallel fixture must report 2 branches")
        const branchPlanSum = dualPlanRes.metrics.fourPieceSets.reduce(
            (total, branch) => total + Number(branch.metrics?.enumerationPlanCount ?? 0),
            0,
        )
        assert.equal(branchPlanSum, 30, "each 4+2 branch with explicit twoSet has 15 plans (total 30)")
        assert.equal(
            dualPlanRes.metrics.enumerationPlanCount,
            branchPlanSum,
            "multi-4pc combined enumerationPlanCount must sum distinct branch plan counts",
        )
        assert.ok(
            dualPlanRes.metrics.seedPlanCount > 15 && dualPlanRes.metrics.seedPlanCount <= dualPlanRes.metrics.enumerationPlanCount,
            `multi-4pc seedPlanCount (${dualPlanRes.metrics.seedPlanCount}) must span both branches (>15) and never exceed total enumerationPlanCount (${dualPlanRes.metrics.enumerationPlanCount})`,
        )
        assert.equal("_seededPlanKeys" in dualPlanRes.metrics, false, "multi-4pc metrics must not leak _seededPlanKeys")
    }
}

console.log("optimizer-leaf-bound-guard passed")
