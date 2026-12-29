import { scoreTieEpsilon, compareUpperBoundScalar } from "./optimizer-ranking.js"
import { meetsReachTarget } from "./optimizer-objectives.js"

export function finiteScalarOrFallback(value, fallback) {
    return typeof value === "number" && Number.isFinite(value) ? value : fallback
}

const CONSERVATIVE_INTEGER_MINIMUM_STATS = new Set(["hp", "atk", "sheerForce"])

export function isConservativeIntegerMinimumStat(stat) {
    return CONSERVATIVE_INTEGER_MINIMUM_STATS.has(stat)
}

export function shouldPruneLeafPriority(
    priorityPanelChecks,
    fastRanking,
    cutoffVec,
    useUpperBoundLeaf,
    readLeafUpper,
    isStrictIntegerStat,
    statValues,
    rawFastDamage,
) {
    if (!Array.isArray(cutoffVec) || !Array.isArray(fastRanking) || cutoffVec.length !== fastRanking.length) {
        return false
    }
    const hasRawFastDamage = arguments.length >= 8
    let slotOffset = 0
    for (let tier = 0; tier < priorityPanelChecks.length; tier += 1) {
        const rule = priorityPanelChecks[tier]
        if (rule?.type === "reach") {
            const aMet = finiteScalarOrFallback(fastRanking[slotOffset], Number.NaN)
            const aVal = finiteScalarOrFallback(fastRanking[slotOffset + 1], Number.NaN)
            const bMet = finiteScalarOrFallback(cutoffVec[slotOffset], Number.NaN)
            const bVal = finiteScalarOrFallback(cutoffVec[slotOffset + 1], Number.NaN)
            slotOffset += 2
            const discreteInteger = typeof isStrictIntegerStat === "function"
                && isStrictIntegerStat(rule.stat) === true
                && typeof readLeafUpper === "function"
            const upperVal = typeof readLeafUpper === "function"
                ? finiteScalarOrFallback(readLeafUpper(rule.stat, statValues), Number.NaN)
                : aVal
            if (!Number.isFinite(upperVal)
                || !Number.isFinite(aMet)
                || !Number.isFinite(aVal)
                || !Number.isFinite(bMet)
                || !Number.isFinite(bVal)) {
                return false
            }
            const roundedPanelFallback = typeof readLeafUpper !== "function"
                && CONSERVATIVE_INTEGER_MINIMUM_STATS.has(rule?.stat)
            const statErr = discreteInteger
                ? 0
                : roundedPanelFallback
                    ? Math.max(1, Math.max(Math.abs(aVal), Math.abs(bVal)) * 1e-12)
                    : Math.max(1e-12, Math.max(Math.abs(aVal), Math.abs(bVal)) * 1e-12)
            const optimisticReach = upperVal + statErr
            if (!Number.isFinite(optimisticReach)) {
                return false
            }
            const upperMet = (aMet === 1 || meetsReachTarget(optimisticReach, rule.targetValue)) ? 1 : 0
            if (upperMet < bMet) {
                return true
            }
            if (upperMet > bMet) {
                return false
            }
            if (upperMet === 1 && bMet === 1) {
                continue
            }
            const cmp = compareUpperBoundScalar(upperVal, bVal, statErr)
            if (cmp === "prune") {
                return true
            }
            if (cmp === "explore") {
                return false
            }
            continue
        }
        const rawA = fastRanking[slotOffset]
        const rawB = cutoffVec[slotOffset]
        slotOffset += 1
        if (rule?.type === "output") {
            const effectiveRawA = hasRawFastDamage ? rawFastDamage : rawA
            const a = finiteScalarOrFallback(effectiveRawA, Number.NaN)
            const b = finiteScalarOrFallback(rawB, Number.NaN)
            if (!useUpperBoundLeaf || !Number.isFinite(a) || !Number.isFinite(b)) {
                return false
            }
            const dmgErr = Math.max(1e-4, scoreTieEpsilon(a, b) * 1000)
            const cmp = compareUpperBoundScalar(a, b, dmgErr)
            if (cmp === "prune") {
                return true
            }
            if (cmp === "explore") {
                return false
            }
            continue
        }
        const a = finiteScalarOrFallback(rawA, Number.NaN)
        const b = finiteScalarOrFallback(rawB, Number.NaN)
        const discreteInteger = typeof isStrictIntegerStat === "function"
            && isStrictIntegerStat(rule?.stat) === true
            && typeof readLeafUpper === "function"
        const upperVal = typeof readLeafUpper === "function"
            ? finiteScalarOrFallback(readLeafUpper(rule.stat, statValues), Number.NaN)
            : a
        const roundedPanelFallback = typeof readLeafUpper !== "function"
            && CONSERVATIVE_INTEGER_MINIMUM_STATS.has(rule?.stat)
        const statErr = discreteInteger
            ? 0
            : roundedPanelFallback
                ? Math.max(1, Math.max(Math.abs(a), Math.abs(b)) * 1e-12)
                : Math.max(1e-12, Math.max(Math.abs(a), Math.abs(b)) * 1e-12)
        const cmp = compareUpperBoundScalar(upperVal, b, statErr)
        if (cmp === "prune") {
            return true
        }
        if (cmp === "explore") {
            return false
        }
    }
    return false
}

export function shouldPruneLeafDamage(fastScore, cutoff) {
    const score = finiteScalarOrFallback(fastScore, Number.NaN)
    const threshold = finiteScalarOrFallback(cutoff, Number.NaN)
    if (!Number.isFinite(score) || !Number.isFinite(threshold)) {
        return false
    }
    const margin = Math.max(1e-4, scoreTieEpsilon(score, threshold) * 1000)
    return score + margin < threshold
}
