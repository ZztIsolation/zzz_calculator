import assert from "node:assert/strict"
import { chooseScoreKernel } from "../../core/fixed-score-capabilities.js"
import { compileFixedScoreBound } from "../../core/optimizer-linear-bound.js"
import { createInCombatPanelCalculator } from "../../core/calculator-core.js"
import { optimizeDriveDiscs, optimizeDriveDiscsAsync } from "../../backend/driveDiscOptimizer.js"
import { createDriveDiscOptimizerRuntime, OptimizerCancelledError } from "../../core/driveDiscOptimizer-core.js"
import { enumerateTopTen, assertOracleResult } from "./optimizer-oracle.js"

const setId = "bloodwing_nocturne"
const settings = {
    fourPieceSetIds: [setId], twoPieceSetIds: [], mainStatLimits: { 4: [], 5: [], 6: ["hpPct"] },
    seedAttempts: 20, algorithm: "exact-super-bound", objectiveMode: "damage", disableParallel: true,
}

// Reproduce the prototype's missed winner. The first disc in each slot is
// below the Sheer Force threshold. A mixture of HP and crit discs crosses it.
function inventory() {
    const mains = [["hpFlat", 2200], ["atkFlat", 316], ["defFlat", 184], ["critDmg", 48], ["etherDmg", 30], ["atkPct", 30]]
    const rolls = [
        [["defFlat", 15]],
        [["critRate", 12], ["critDmg", 24]],
        [["critRate", 9.6], ["critDmg", 24]],
        [["hpPct", 15], ["hpFlat", 448], ["critRate", 7.2]],
    ]
    const driveDiscs = mains.flatMap((main, i) => rolls.map((sub, j) => {
        const [stat, value] = i >= 3 && j === 3 ? ["hpPct", 30] : main
        return {
            id: `linear-${i}-${j}`, ownerId: "default", setId, partition: i + 1, rarity: "S", level: 15,
            mainStat: { stat, value }, subStats: sub.map(([stat, value]) => ({ stat, value })),
            source: { type: "scanner", sequence: 10 * i + j },
        }
    }))
    return { driveDiscs }
}

function checkPlanes(catalog, input) {
    const statIds = ["hpPct", "atkPct", "defPct", "critRate", "critDmg", "penRatio", "penFlat"]
    const panel = createInCombatPanelCalculator(catalog, input)
    const target = panel.compileDensePanelScoreTarget({
        statIds, setIds: [setId], candidateStatIndexes: statIds.map((_, i) => i),
    })
    const counts = new Int16Array([6])
    const kernel = target.compileForSetCounts(counts)
    const build = compileFixedScoreBound(kernel.fixedScore)
    assert.ok(build, input.agentId)
    // Clamping a negative panel value before a skill-specific bonus can
    // differ from clamping the sum. Keep both cases off the linear path.
    const sharp = input.agentId === "sunbringer"
    const stat = sharp ? "lacerationDmg" : "critRate"
    const kind = sharp ? "sharp" : input.agentId === "yixuan" ? "sheer" : "direct"
    const negative = createInCombatPanelCalculator(catalog, {
        ...input,
        combatBuffs: { manualEffects: [{
            id: "negative-panel", scope: "inCombat", effects: [
                { id: "negative", type: "fixed", stat, value: -200, mode: "flat", target: { kind: "default" } },
                { id: "targeted", type: "damageModifier", kind: stat, value: 250, mode: "flat", appliesTo: { damageKinds: [kind] } },
            ],
        }] },
    }).compileDensePanelScoreTarget({
        statIds, setIds: [setId], candidateStatIndexes: statIds.map((_, i) => i),
    })
    assert.equal(compileFixedScoreBound(negative.compileForSetCounts(counts)?.fixedScore), null)
    const min = new Float64Array(statIds.length)
    const max = Float64Array.of(60, 70, 80, 210, 240, 110, 400)
    for (const saturated of [false, true]) {
        const plane = build(min, max, max.map(x => x / 3), saturated)
        assert.ok(plane, input.agentId)
        for (const rate of [0, 45, 75, 99, 100, 145, 199, 210]) {
            for (const pen of [0, 20, 55, 95, 110]) {
                for (const dmg of [0, 55, 150, 240]) {
                    const x = Float64Array.of(30, 65, 20, rate, dmg, pen, 120)
                    const upper = Math.exp(x.reduce((v, stat, i) => v + stat * plane.w[i], plane.offset))
                    const exact = target.scoreDense(x, counts).finalDamage
                    assert.ok(exact > 0 && upper >= exact, `${input.agentId} ${x}: ${upper} vs ${exact}`)
                }
            }
        }
    }
}

function checkAnomalyBound(catalog, input, event) {
    // A missing multiplier can preserve the order of every score yet lower the
    // bound enough to drop a winning branch. Check the bound itself.
    const panel = createInCombatPanelCalculator(catalog, {
        ...input,
        damage: { events: [{ ...event, stunned: true, count: 2, damageRatioPct: 137 }] },
    })
    const statIds = ["atkFlat", "anomalyProficiency", "iceDmg"]
    const target = panel.compileDensePanelScoreTarget({ statIds, setIds: [setId], candidateStatIndexes: [0, 1, 2] })
    const counts = Int16Array.of(6)
    const kernel = target.compileForSetCounts(counts)
    const build = compileFixedScoreBound(kernel.fixedScore)
    assert.ok(build, event.settlementType)
    const min = Float64Array.of(0, 0, 0)
    const max = Float64Array.of(95, 90, 30)
    const ref = Float64Array.of(38, 36, 15)
    const plane = build(min, max, ref)
    assert.ok(plane, event.settlementType)
    for (const x of [min, ref, max]) {
        const exact = target.scoreDense(x, counts).finalDamage
        const fixed = kernel.scoreObjectiveScalar(x).finalDamage
        const upper = Math.exp(x.reduce((v, stat, i) => v + stat * plane.w[i], plane.offset))
        assert.ok(exact > 0 && Math.abs(fixed - exact) <= 1e-8, event.settlementType)
        assert.ok(upper >= exact, `${event.settlementType}: ${upper} vs ${exact}`)
    }
}

async function checkMixedDamage(catalog, store) {
    const agentId = "hoshimi_miyabi"
    const input = {
        agentId, coreSkillLevel: "F", settings,
        wEngineId: catalog.wEngines.find(w => w.relatedAgentId === agentId).id,
        damage: catalog.agentsMap.get(agentId).defaultCalculationConfig,
    }
    // Keep the six-slot search large enough to exercise the mixed bound.
    // Vary proficiency independently of attack, crit and the main stats.
    const discs = store.driveDiscs.map((disc, i) => ({
        ...disc,
        subStats: [...disc.subStats, { stat: "anomalyProficiency", value: 9 * (i % 5 + 1) }],
    }))
    const mixed = { driveDiscs: discs }
    await checkAgainstEnumeration(catalog, mixed, input, { expectPruning: true })
    for (const type of ["attribute", "disorder"]) {
        const event = input.damage.events.find(e => e.kind === "anomaly" && e.settlementType === type)
        assert.ok(event)
        checkAnomalyBound(catalog, input, event)
        await checkAgainstEnumeration(catalog, mixed, { ...input, damage: { events: [event] } })
    }

    // A second four-piece set changes the calculator for each winning row.
    const second = "hormone_punk"
    const small = discs.filter((d, i) => d.partition === 6 ? i % 4 === 3 : i % 4 < 2)
    const both = { driveDiscs: [...small, ...small.map(d => ({ ...d, id: d.id + "-alt", setId: second }))] }
    const request = { ...input, settings: { ...settings, fourPieceSetIds: [setId, second] } }
    const results = optimizeDriveDiscs(catalog, both, {
        ...request, settings: { ...request.settings, algorithm: "exact-legacy" },
    }).results
    for (const run of [optimizeDriveDiscs, optimizeDriveDiscsAsync]) {
        const result = await run(catalog, both, request)
        assert.deepEqual(result.results, results)
        assert.equal(result.metrics.fullResultMs,
            result.metrics.fourPieceSets.reduce((sum, b) => sum + b.metrics.fullResultMs, 0))
    }

    // Simulate a Worker cancellation delivered on the next event-loop turn.
    let pending = false, cancelled = false
    const job = createDriveDiscOptimizerRuntime({
        yieldControl: async () => { if (pending) cancelled = true },
    }).createJob(catalog, both, request)
    await assert.rejects(job.run({
        onProgress: p => { if (p.fourPieceSetId === second && p.percent >= 99) pending = true },
        shouldCancel: () => cancelled,
    }), OptimizerCancelledError)
    assert.ok(cancelled)
}

async function checkAgainstEnumeration(catalog, store, input, { enabled = true, expectPruning = false } = {}) {
    // Legacy shares candidate selection and ranking with the linear search.
    // Check the pruned rotations against ordinary calculations as well.
    const label = input.agentId + " linear search"
    const oracle = expectPruning && enumerateTopTen({
        catalog, store, input, label, expectedCombinations: 1024, expectedCount: 10,
    })
    const reference = optimizeDriveDiscs(catalog, store, {
        ...input, settings: { ...input.settings, algorithm: "exact-legacy" },
    })
    for (const run of [optimizeDriveDiscs, optimizeDriveDiscsAsync]) {
        const actual = await run(catalog, store, input)
        assert.equal(actual.metrics.linearBoundPlans, enabled ? 1 : 0, input.agentId)
        if (expectPruning) {
            assert.ok(actual.metrics.prunedBySuperBound > 0, label)
            assertOracleResult(actual, oracle, label)
        }
        assert.equal(actual.metrics.processedCombinationCount, 1024)
        assert.deepEqual(actual.results, reference.results)
        assert.deepEqual(actual.error, reference.error)
    }
    return reference.results
}

async function checkThresholds(catalog, store, input, reference) {
    const atk = reference[0].data.outOfCombat.panel.atk
    const scores = []
    for (const min of [atk, atk + 1]) {
        const requirement = { outOfCombatStat: { stat: "atk", min } }
        const withBuff = {
            ...input,
            combatBuffs: { manualEffects: [{
                id: "threshold", scope: "inCombat", effects: [{
                    id: "bonus", type: "fixed", stat: "critDmg", value: 75, mode: "flat",
                    target: { kind: "default" }, requirement,
                }],
            }] },
            settings: { ...settings, minimums: { atk, critRate: 0.1 } },
        }
        const winners = await checkAgainstEnumeration(catalog, store, withBuff)
        assert.ok(winners.every(r => r.data.outOfCombat.panel.atk >= atk))
        scores.push(winners[0].score)
    }
    assert.ok(scores[0] > scores[1], "crossing the ATK threshold must affect the actual score")
    const none = await checkAgainstEnumeration(catalog, store, {
        ...input, settings: { ...settings, minimums: { atk: 99999 } },
    }, { enabled: false })
    assert.equal(none.length, 0)
}

async function checkDynamicAndPriority(catalog, store) {
    // Keep the earlier slots rich in proficiency but leave the low end
    // below the point where the conversion saturates.
    const mixed = { driveDiscs: store.driveDiscs.map((d, i) => ({
        ...d, subStats: [...d.subStats, { stat: "anomalyProficiency", value: 9 * (i % 4 + 1) }],
    })) }
    const inputFor = agentId => ({
        agentId, settings, wEngineId: catalog.wEngines.find(w => w.relatedAgentId === agentId).id,
        coreSkillLevel: "F", damage: catalog.agentsMap.get(agentId).defaultCalculationConfig,
    })
    const jane = inputFor("jane_doe")
    for (const coreSkillLevel of ["A", "F"]) {
        const rows = await checkAgainstEnumeration(catalog, mixed, {
            ...jane, coreSkillLevel,
            combatBuffs: { activeBuffIds: ["agent:jane_doe.corePassive", "agent:jane_doe.skill.frenzy"] },
        })
        assert.equal(rows.length, 10)
    }

    // The priority cutoff changes as new rows enter the top ten. Reaching
    // the threshold must take precedence over all subsequent objectives.
    const lucy = inputFor("lucy")
    const first = optimizeDriveDiscs(catalog, store, lucy).results[0]
    for (const delta of [0, 1]) {
        await checkAgainstEnumeration(catalog, store, {
            ...lucy,
            settings: {
                ...settings, objectiveMode: "priority",
                optimizationPriorities: [
                    { type: "reach", stat: "atk", value: first.data.outOfCombat.panel.atk + delta },
                    { type: "maximize", stat: "critRate" }, { type: "output" },
                ],
            },
        }, { enabled: false })
    }
}

export async function checkLinearSearch(catalog) {
    // Keep a slow per-score kernel only when its specialized search can
    // avoid whole branches. A first loss must still trigger a longer probe.
    for (const keep of [true, false]) {
        assert.equal(chooseScoreKernel(110, 100, false, keep), "dense")
        assert.equal(chooseScoreKernel(130, 100, false, keep), "retry")
        assert.equal(chooseScoreKernel(130, 100, true, keep), keep ? "dense" : "map")
    }
    const store = inventory()
    await checkDynamicAndPriority(catalog, store)
    await checkMixedDamage(catalog, store)
    const base = { agentId: "yixuan", coreSkillLevel: "F", wEngineId: "zzz_wiki_2002", settings }
    const conditional = {
        ...base,
        combatBuffs: { manualEffects: [{
            id: "conditional-sheer", scope: "inCombat", effects: [{
                id: "crit-bonus", type: "fixed", stat: "critDmg", value: 150, mode: "flat",
                target: { kind: "default" }, requirement: { outOfCombatStat: { stat: "sheerForce", min: 2837 } },
            }],
        }] },
    }
    const oracle = enumerateTopTen({
        catalog, store, input: conditional, label: "Sheer Force condition",
        expectedCombinations: 1024, expectedCount: 10, expectedScore: 5603.223422727272,
    })
    const fallback = optimizeDriveDiscs(catalog, store, conditional)
    assert.equal(fallback.metrics.linearBoundPlans, 0)
    assertOracleResult(fallback, oracle, "Sheer Force condition")

    for (const agentId of ["yixuan", "sunbringer", "ellen_joe"]) {
        const input = {
            ...base, agentId, wEngineId: catalog.wEngines.find(w => w.relatedAgentId === agentId).id,
            damage: catalog.agentsMap.get(agentId).defaultCalculationConfig,
        }
        checkPlanes(catalog, input)
        const reference = await checkAgainstEnumeration(catalog, store, input, { expectPruning: true })
        assert.equal(reference.length, 10)
        if (agentId === "ellen_joe") await checkThresholds(catalog, store, input, reference)
        const critMode = agentId === "sunbringer" ? "lacerationCrit" : agentId === "yixuan" ? "nonCrit" : "crit"
        const event = input.damage.events.find(e => ["direct", "sharp", "sheer"].includes(e.kind))
        assert.ok(event)
        await checkAgainstEnumeration(catalog, store, {
            ...input, damage: { events: [{ ...event, critMode, count: 1 }] },
        })
        for (const change of [{ seedAttempts: 4 }, { enableObjectiveScalarKernel: false }]) {
            const result = optimizeDriveDiscs(catalog, store, { ...input, settings: { ...settings, ...change } })
            assert.equal(result.metrics.linearBoundPlans, 0)
            assert.ok(result.metrics.seededTopKAttempts <= (change.seedAttempts ?? settings.seedAttempts))
            assert.deepEqual(result.results, reference)
        }
        const small = { driveDiscs: store.driveDiscs.slice(1) }
        for (const run of [optimizeDriveDiscs, optimizeDriveDiscsAsync]) {
            const boundary = await run(catalog, small, input)
            assert.equal(boundary.metrics.estimatedCombinationCount, 768)
            assert.equal(boundary.metrics.linearBoundPlans, 0)
        }
    }
}
