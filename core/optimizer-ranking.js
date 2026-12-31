export const RESULT_LIMIT = 10

export const SCORE_TIE_EPSILON = 1e-8
const SCORE_TIE_RELATIVE_EPSILON = 1e-12

export function scoreTieEpsilon(left = 0, right = 0) {
    const leftNum = Number(left)
    const rightNum = Number(right)
    const scale = Math.max(
        1,
        Number.isFinite(leftNum) ? Math.abs(leftNum) : 0,
        Number.isFinite(rightNum) ? Math.abs(rightNum) : 0,
    )
    return Math.max(SCORE_TIE_EPSILON, scale * SCORE_TIE_RELATIVE_EPSILON)
}

export function sourceOrder(disc) {
    return Number.isFinite(Number(disc?.source?.sequence))
        ? Number(disc.source.sequence)
        : Number.MAX_SAFE_INTEGER
}

export function stableDiscSignature(discs) {
    return discs
        .map(disc => `${String(sourceOrder(disc)).padStart(8, "0")}:${disc.id}`)
        .join("|")
}

// Distinct instance IDs can collate equally (e.g. composed vs decomposed Unicode).
// Preserve the established collation and make those rare ties deterministic.
export function compareSignature(a, b) {
    return a.localeCompare(b) || (a < b ? -1 : a > b ? 1 : 0)
}

function compareStable(left, right) {
    const order = compareSignature(stableDiscSignature(left.driveDiscs), stableDiscSignature(right.driveDiscs))
    if (order) return order
    // A legacy disc ID may contain the delimiter itself. Only compare per-slot
    // keys when the joined keys collide, preserving the normal ordering.
    for (let i = 0; i < Math.min(left.driveDiscs.length, right.driveDiscs.length); i++) {
        const slotOrder = compareStableDiscs(left.driveDiscs[i], right.driveDiscs[i])
        if (slotOrder) return slotOrder
    }
    return left.driveDiscs.length - right.driveDiscs.length
}

export function compareStableDiscs(left, right) {
    return compareSignature(stableDiscSignature([left]), stableDiscSignature([right]))
}

// Pairwise approximate equality is not transitive. Assign each score a fixed
// bucket narrower than the pruning margin, retaining the original reported score.
export function rankingScore(value) {
    const magnitude = Math.abs(value)
    if (magnitude < 10000) return Math.round(value * 1e8) / 1e8
    return Number(value.toPrecision(13))
}

export function compareRankingScalar(leftValue, rightValue) {
    const a = Number(leftValue)
    const b = Number(rightValue)
    if (a === b) return 0
    if (!Number.isFinite(a) || !Number.isFinite(b)) {
        return b > a ? 1 : -1
    }
    if (Math.abs(b - a) > scoreTieEpsilon(a, b)) return b - a
    return rankingScore(b) - rankingScore(a)
}

export function compareUpperBoundScalar(upperVal, cutoffVal, errorMargin = 0) {
    const upper = Number(upperVal)
    const cutoff = Number(cutoffVal)
    if (!Number.isFinite(upper) || !Number.isFinite(cutoff)) {
        return "explore"
    }
    const optimistic = upper + Math.max(0, Number(errorMargin) || 0)
    const cmp = compareRankingScalar(optimistic, cutoff)
    if (cmp > 0) return "prune"
    if (cmp === 0) return "tied"
    return "explore"
}

export function compareRankingVectors(leftValues, rightValues) {
    const len = Math.min(leftValues.length, rightValues.length)
    for (let index = 0; index < len; index += 1) {
        const diff = compareRankingScalar(leftValues[index], rightValues[index])
        if (diff !== 0) return diff
    }
    return rightValues.length - leftValues.length
}

export function compareTopResult(left, right) {
    const leftVec = Array.isArray(left?.rankingValues) && left.rankingValues.length ? left.rankingValues : null
    const rightVec = Array.isArray(right?.rankingValues) && right.rankingValues.length ? right.rankingValues : null
    if (leftVec && rightVec && leftVec.length === rightVec.length) {
        const vectorOrder = compareRankingVectors(leftVec, rightVec)
        if (vectorOrder !== 0) return vectorOrder
        return compareStable(left, right)
    }
    const a = Number(left.score)
    const b = Number(right.score)
    if (a === b) return compareStable(left, right)
    if (Math.abs(b - a) > scoreTieEpsilon(a, b)) return b - a
    return rankingScore(b) - rankingScore(a) || compareStable(left, right)
}

// No cutoff exists until the list is full. In priority mode the entire
// ranking vector, not the damage of this row, is the threshold to beat.
export function topResultCutoff(results) {
    return results.length >= RESULT_LIMIT ? results[results.length - 1] : null
}

export function insertTopResult(results, candidate) {
    results.push(candidate)
    results.sort(compareTopResult)
    if (results.length > RESULT_LIMIT) results.length = RESULT_LIMIT
}
