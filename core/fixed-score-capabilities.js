// Apply only after both scorers agree and return finite results. Single-score
// timings cannot measure the search branches lost by switching to maps.
export function chooseScoreKernel(denseMs, mapMs, retried, keepSpecializedSearch) {
    if (denseMs <= mapMs * 1.15) return "dense"
    if (!retried) return "retry"
    return keepSpecializedSearch ? "dense" : "map"
}

// A scalar score evaluates one candidate. A finite Release bound additionally
// requires both a proof from the compiler and the combined-vector evaluator.
export function fixedScoreCapabilities(baseCompiled, enabled, minimumCount) {
    if (typeof baseCompiled?.scoreScalar !== "function") return null
    const useObjectiveScalar = enabled
        && minimumCount === 0
        && typeof baseCompiled.scoreObjectiveScalar === "function"
    const useMinimumAwareCombinedBound = !useObjectiveScalar
        && enabled
        && minimumCount > 0
        && typeof baseCompiled.scoreCombinedScalar === "function"
        && typeof baseCompiled.outOfCombatPanelValue === "function"
    const compiled = useObjectiveScalar
        ? {
            ...baseCompiled,
            scoreKernel: "objective-scalar",
            scoreScalar: (statValues = [], upperBoundRounding = false) =>
                baseCompiled.scoreObjectiveScalar(statValues, null, null, null, upperBoundRounding === true),
            scoreCombinedScalar: baseCompiled.scoreCombinedScalar,
        }
        : useMinimumAwareCombinedBound
            ? {
                ...baseCompiled,
                releaseIntervalBound: baseCompiled.releaseIntervalBound === true,
                releaseIntervalBoundReason: baseCompiled.releaseIntervalBound === true
                    ? null
                    : (baseCompiled?.releaseIntervalBoundReason ?? "fixed-kernel-unavailable"),
                scoreCombinedScalar: baseCompiled.scoreCombinedScalar,
            }
            : {
                ...baseCompiled,
                releaseIntervalBound: false,
                releaseIntervalBoundReason: minimumCount
                    ? "minimum-panel"
                    : (baseCompiled?.releaseIntervalBoundReason ?? "fixed-kernel-unavailable"),
                scoreCombinedScalar: null,
                scoreUpperBoundScalar: null,
            }
    if (typeof compiled.scoreCombinedScalar !== "function") {
        compiled.scoreUpperBoundScalar = null
        if (compiled.releaseIntervalBound === true) {
            compiled.releaseIntervalBound = false
            compiled.releaseIntervalBoundReason = "fixed-kernel-unavailable"
        }
    }
    return { compiled, useObjectiveScalar }
}
