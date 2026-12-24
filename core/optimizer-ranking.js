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
function rankingScore(value) {
    const magnitude = Math.abs(value)
    if (magnitude < 10000) return Math.round(value * 1e8) / 1e8
    return Number(value.toPrecision(13))
}

export function compareTopResult(left, right) {
    const a = Number(left.score)
    const b = Number(right.score)
    if (a === b) return compareStable(left, right)
    if (Math.abs(b - a) > scoreTieEpsilon(a, b)) return b - a
    return rankingScore(b) - rankingScore(a) || compareStable(left, right)
}
