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
            scoreScalar: baseCompiled.scoreObjectiveScalar,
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
            }
    if (compiled.releaseIntervalBound === true && typeof compiled.scoreCombinedScalar !== "function") {
        compiled.releaseIntervalBound = false
        compiled.releaseIntervalBoundReason = "fixed-kernel-unavailable"
    }
    return { compiled, useObjectiveScalar }
}
