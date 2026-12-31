import assert from "node:assert/strict"
import { fileURLToPath } from "node:url"
import { loadCalculatorContext } from "../backend/calculator.js"
import { optimizeDriveDiscs, optimizeDriveDiscsAsync } from "../backend/driveDiscOptimizer.js"
import { recommendedCases, safetyCases } from "./fixtures/optimizer-safety-cases.js"
import { enumerateTopTen, assertOracleResult } from "./fixtures/optimizer-oracle.js"
import { checkLinearSearch } from "./fixtures/optimizer-linear.js"

const catalog = await loadCalculatorContext(fileURLToPath(new URL("../", import.meta.url)))
await checkLinearSearch(catalog)
const cases = [...safetyCases(catalog), ...recommendedCases(catalog)]
let workers = 0
let combinations = 0
for (const sample of cases) {
    const { label, catalog, store, input } = sample
    const oracle = enumerateTopTen(sample)
    combinations += oracle.combinations
    for (const [algorithm, pruning] of [
        ["exact-super-bound", true],
        ["exact-super-bound", false],
        ["exact-legacy", false],
        ["exact-super-bound-parallel", true],
    ]) {
        const parallel = algorithm === "exact-super-bound-parallel"
        const request = { ...input, settings: {
            ...input.settings, algorithm, enableUpperBoundPruning: pruning, workerCount: 2,
        } }
        const result = parallel
            ? await optimizeDriveDiscsAsync(catalog, store, request)
            : optimizeDriveDiscs(catalog, store, request)
        const context = label + " " + algorithm + " pruning=" + pruning
        assertOracleResult(result, oracle, context)
        if (!pruning || sample.requiresFallback) {
            assert.equal(result.metrics.evaluated, oracle.combinations, context)
            assert.equal(result.metrics.prunedBySuperBound, 0, context)
            assert.equal(result.metrics.seededTopKAttempts, 0, context)
            assert.equal(result.metrics.superBoundChecks, 0, context)
            assert.equal(result.metrics.denseScoreCalls, 0, context)
            assert.equal(result.metrics.scoreKernel, "map", context)
            assert.equal(result.metrics.scoreKernelFallbackReason, pruning ? "unproven-bound" : "pruning-disabled", context)
        }
        if (parallel) {
            assert.equal(result.metrics.workerCount, 2, context)
            assert.ok(result.metrics.parallelTaskCount > 1, context)
            workers++
        }
    }
}
assert.equal(workers, cases.length, "Node workers must actually run")

// All visible catalog agents must stay on compiled-dense pruning in damage mode
// while matching independent brute-force enumeration exactly.
function smallDamageStore(fourSet, twoSet) {
    const mains = {
        1: ["hpFlat", 2200], 2: ["atkFlat", 316], 3: ["defFlat", 184],
        4: ["critRate", 24], 5: ["atkPct", 30], 6: ["atkPct", 30],
    }
    const discs = []
    let sequence = 1
    for (let slot = 1; slot <= 6; slot += 1) {
        const count = slot <= 2 ? 2 : 4
        const [stat, value] = mains[slot]
        for (let i = 0; i < count; i += 1) {
            const setId = slot <= 2 ? fourSet : (i % 2 === 0 ? fourSet : twoSet)
            discs.push({
                id: `all-${slot}-${i}`, ownerId: "default", setId, partition: slot, rarity: "S", level: 15,
                mainStat: { stat, value },
                subStats: [
                    { stat: "critRate", value: 2.4 * (1 + (i % 4)) },
                    { stat: "critDmg", value: 4.8 * (1 + ((i + 1) % 4)) },
                    { stat: "atkPct", value: 3 * (1 + ((i + 2) % 3)) },
                    { stat: "anomalyProficiency", value: 9 * (1 + ((i + 3) % 3)) },
                ],
                source: { type: "scanner", sequence: sequence++ },
            })
        }
    }
    return { version: 1, currentOwnerId: "default", owners: [{ id: "default", label: "default" }], driveDiscs: discs, imports: [], driveDiscLoadouts: [] }
}

const visibleAgents = catalog.agents.filter(agent => !agent.hidden)
for (const agent of visibleAgents) {
    const wEngine = catalog.wEngines.find(engine => engine.relatedAgentId === agent.id) ?? catalog.wEngines[0]
    const four = agent.preferredDriveDiscs?.defaultSetIds?.[0] ?? "woodpecker_electro"
    const two = four === "hormone_punk" ? "woodpecker_electro" : "hormone_punk"
    const activeBuffIds = [`agent:${agent.id}.corePassive`]
    if (agent.combatBuffs?.additionalAbility?.defaultChecked) activeBuffIds.push(`agent:${agent.id}.additionalAbility`)
    for (const buff of agent.combatBuffs?.skillBuffs ?? []) {
        if (buff.defaultChecked) activeBuffIds.push(`agent:${agent.id}.skill.${buff.id}`)
    }
    const store = smallDamageStore(four, two)
    const input = {
        agentId: agent.id, coreSkillLevel: "F", cinemaLevel: 0, potentialLevel: 0,
        wEngineId: wEngine?.id, wEngineModificationLevel: 1,
        damage: structuredClone(agent.defaultCalculationConfig),
        combatBuffs: { activeBuffIds },
        settings: {
            fourPieceSetIds: [four], twoPieceSetIds: [two], fourPieceBuffDefaultsResolved: true,
            mainStatLimits: { 4: [], 5: [], 6: [] }, minimums: {},
            objectiveMode: "damage", optimizationPriorities: [],
            disableParallel: true, algorithm: "exact-super-bound",
        },
    }
    const sample = { label: `visible ${agent.id} damage`, catalog, store, input, targets: {}, expectedCount: 10 }
    const oracle = enumerateTopTen(sample)
    combinations += oracle.combinations
    const prunedResult = optimizeDriveDiscs(catalog, store, { ...input, settings: { ...input.settings, enableUpperBoundPruning: true } })
    const exactResult = optimizeDriveDiscs(catalog, store, { ...input, settings: { ...input.settings, enableUpperBoundPruning: false } })
    assertOracleResult(prunedResult, oracle, sample.label + " pruned")
    assertOracleResult(exactResult, oracle, sample.label + " exact")
    assert.equal(prunedResult.metrics.scoreKernel, "compiled-dense", sample.label + " must stay compiled-dense")
    assert.ok(prunedResult.metrics.prunedBySuperBound > 0, sample.label + " must prune")
    assert.equal(
        prunedResult.metrics.scoredCombinationCount + prunedResult.metrics.prunedBySuperBound,
        prunedResult.metrics.estimatedCombinationCount,
        sample.label + " accounted combinations",
    )
}
console.log("optimizer-safety passed", { cases: cases.length, visibleAgents: visibleAgents.length, combinations, workers })
