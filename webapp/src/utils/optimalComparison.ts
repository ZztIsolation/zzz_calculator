import { sixSlotDiscMap } from "./optimizerDisc"

export const OPTIMAL_FLOAT_REL_TOLERANCE = 32 * Number.EPSILON
export const OPTIMAL_FLOAT_ABS_TOLERANCE = 1e-12

export interface OptimalDiscSlotLike {
  id?: unknown
  partition?: unknown
}

export interface OptimalSchemeLike {
  rank?: unknown
  score?: unknown
  driveDiscs?: OptimalDiscSlotLike[] | null
}

export interface ScoreComparisonResult {
  visible: boolean
  isOptimal: boolean
  percentage: number | null
  percentageText: string
  badgeText: string
  badgeTitle: string
  sameLoadout: boolean
  referenceScore: number | null
}

export function sameSixDiscLoadout(
  left: OptimalDiscSlotLike[] | null | undefined,
  right: OptimalDiscSlotLike[] | null | undefined,
): boolean {
  const leftMap = sixSlotDiscMap(left)
  const rightMap = sixSlotDiscMap(right)
  if (!leftMap || !rightMap) return false
  for (let slot = 1; slot <= 6; slot += 1) {
    if (leftMap.get(slot) !== rightMap.get(slot)) return false
  }
  return true
}

export function withinOptimalFloatTolerance(selectedScore: number, referenceScore: number): boolean {
  const tolerance = Math.max(
    OPTIMAL_FLOAT_ABS_TOLERANCE,
    Math.abs(referenceScore) * OPTIMAL_FLOAT_REL_TOLERANCE,
  )
  return Math.abs(selectedScore - referenceScore) <= tolerance
}

export function evaluateScoreComparison(
  selectedScore: number | null | undefined,
  referenceScore: number | null | undefined,
  options: { sameLoadout?: boolean } = {},
): ScoreComparisonResult {
  const current = Number(selectedScore)
  const reference = Number(referenceScore)
  const sameLoadout = options.sameLoadout === true
  if (!Number.isFinite(reference) || reference <= 0 || !Number.isFinite(current) || current <= 0) {
    return {
      visible: false,
      isOptimal: false,
      percentage: null,
      percentageText: "-",
      badgeText: "",
      badgeTitle: "",
      sameLoadout,
      referenceScore: null,
    }
  }

  const nearTie = withinOptimalFloatTolerance(current, reference)
  if (sameLoadout) {
    // Identical 6 discs with a material score discrepancy indicate a path or
    // input mismatch rather than a valid optimal badge; hide instead of masking.
    if (!nearTie) {
      return {
        visible: false,
        isOptimal: false,
        percentage: null,
        percentageText: "-",
        badgeText: "",
        badgeTitle: "",
        sameLoadout: true,
        referenceScore: null,
      }
    }
    return {
      visible: true,
      isOptimal: true,
      percentage: 100,
      percentageText: "100%",
      badgeText: "背包最优 100%",
      badgeTitle: "当前方案已达到本次优化第 1 套（背包最优）输出",
      sameLoadout: true,
      referenceScore: reference,
    }
  }

  if (current >= reference) {
    return {
      visible: true,
      isOptimal: true,
      percentage: 100,
      percentageText: "100%",
      badgeText: "背包最优 100%",
      badgeTitle: "当前方案已达到本次优化第 1 套（背包最优）输出",
      sameLoadout: false,
      referenceScore: reference,
    }
  }

  const percentage = Math.max(0, Math.min(100, (current / reference) * 100))
  const rounded = Math.round(percentage * 10) / 10
  const percentageText = rounded >= 100 ? "99.9%" : `${rounded.toFixed(1)}%`
  return {
    visible: true,
    isOptimal: false,
    percentage,
    percentageText,
    badgeText: `达最优 ${percentageText}`,
    badgeTitle: `当前方案输出达到本次优化第 1 套（背包最优）的 ${percentageText}`,
    sameLoadout: false,
    referenceScore: reference,
  }
}

export function evaluateOptimalComparison(input: {
  contextValid: boolean
  bestScheme: OptimalSchemeLike | null | undefined
  selectedDiscs: OptimalDiscSlotLike[] | null | undefined
  selectedScore: number | null | undefined
}): ScoreComparisonResult {
  if (!input.contextValid || !input.bestScheme || Number(input.bestScheme.rank) !== 1) {
    return {
      visible: false,
      isOptimal: false,
      percentage: null,
      percentageText: "-",
      badgeText: "",
      badgeTitle: "",
      sameLoadout: false,
      referenceScore: null,
    }
  }
  const sameLoadout = sameSixDiscLoadout(input.selectedDiscs, input.bestScheme.driveDiscs)
  return evaluateScoreComparison(input.selectedScore, Number(input.bestScheme.score), { sameLoadout })
}
