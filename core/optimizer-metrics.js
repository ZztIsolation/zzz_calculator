import { RESULT_LIMIT } from "./optimizer-ranking.js"

// Generic and linear traversal report the same checks and the same number of
// excluded physical combinations. Subtotals describe why a branch was skipped.
export function recordBoundCheck(metrics, count = 1) {
    metrics.superBoundChecks += count
    metrics.upperBoundChecks += count
}

export function recordBoundPrune(metrics, count, kind) {
    metrics.prunedBySuperBound += count
    metrics.prunedByUpperBound += count
    if (kind === "chunk") metrics.prunedByChunkBound += count
}

export const MULTI_SET_SUM_METRIC_KEYS = [
    "estimatedCombinationCount",
    "enumerationPlanCount",
    "linearBoundPlans",
    "evaluated",
    "scoredCombinationCount",
    "processedCombinationCount",
    "rejectedByMinimums",
    "prunedBySetFeasibility",
    "prunedByUpperBound",
    "prunedBySuperBound",
    "prunedByChunkBound",
    "prunedBySuffixTopKBound",
    "prunedByGlobalCutoff",
    "upperBoundChecks",
    "superBoundChecks",
    "seededTopKAttempts",
    "seedBudgetUsed",
    "seedPlanCount",
]

export function mergeReleaseBoundDiagnostics(target, source) {
    if (source?.releaseBoundFallbackReason && !target.releaseBoundFallbackReason) {
        target.releaseBoundFallbackReason = source.releaseBoundFallbackReason
    }
    if (source?.releaseIntervalBoundEnabled === true) {
        target.releaseIntervalBoundEnabled = true
    }
}

export const PARALLEL_SUM_METRIC_KEYS = [
    "evaluated",
    "scoredCombinationCount",
    "processedCombinationCount",
    "boundCheckMs",
    "scoreOnlyMs",
    "fullResultMs",
    "taskStateBuildMs",
    "warmupMs",
    "seededTopKAttempts",
    "seedBudgetUsed",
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

export function addParallelMetricSnapshot(target, source) {
    if (!source) {
        return target
    }
    for (const key of PARALLEL_SUM_METRIC_KEYS) {
        target[key] = Number(target[key] ?? 0) + Number(source?.[key] ?? 0)
    }
    target.seededTopKCount = Math.min(
        RESULT_LIMIT,
        Math.max(Number(target.seededTopKCount ?? 0), Number(source?.seededTopKCount ?? 0)),
    )
    target.seedBeamWidth = Math.max(Number(target.seedBeamWidth ?? 0), Number(source?.seedBeamWidth ?? 0))
    if (Array.isArray(source?._seededPlanKeys) && source._seededPlanKeys.length) {
        const mergedKeys = new Set(Array.isArray(target._seededPlanKeys) ? target._seededPlanKeys : [])
        for (const key of source._seededPlanKeys) {
            mergedKeys.add(key)
        }
        target._seededPlanKeys = [...mergedKeys]
        target.seedPlanCount = mergedKeys.size
    } else {
        target.seedPlanCount = Math.max(Number(target.seedPlanCount ?? 0), Number(source?.seedPlanCount ?? 0))
    }
    mergeReleaseBoundDiagnostics(target, source)
    return target
}

export function mergeParallelMetricSnapshots(...items) {
    const merged = {}
    for (const item of items) {
        addParallelMetricSnapshot(merged, item)
    }
    return merged
}
