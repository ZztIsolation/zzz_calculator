export function coverageToPercent(value: unknown): number {
  const numeric = Number(value ?? 0)
  if (!Number.isFinite(numeric)) return 0
  return Number((numeric * 100).toFixed(4))
}

export function coverageMinPercent(coverage: any): number {
  const min = Number(coverage?.min)
  return Number.isFinite(min) ? Number((min * 100).toFixed(4)) : 0
}

export function coverageMaxPercent(coverage: any): number {
  const max = Number(coverage?.max)
  return Number.isFinite(max) ? Number((max * 100).toFixed(4)) : 100
}

export function coverageStepPercent(coverage: any): number {
  const step = Number(coverage?.step)
  return Number.isFinite(step) && step > 0 ? Number((step * 100).toFixed(4)) : 10
}

export function percentToCoverage(rawPercent: number | null | undefined, coverage?: any): number {
  const minPct = coverageMinPercent(coverage)
  const maxPct = coverageMaxPercent(coverage)
  const numeric = Number(rawPercent)
  const fallback = Number.isFinite(numeric) ? numeric : 0
  const clampedPct = Math.max(minPct, Math.min(maxPct, fallback))
  return Number((clampedPct / 100).toFixed(6))
}

export function stripTrailingCoverageText(
  rawText: unknown,
  options: { hasCoverage?: boolean, hasStacks?: boolean, allRulesStacked?: boolean } = {},
): string {
  let text = String(rawText ?? "")
  if (options.hasCoverage) {
    text = text.replace(/（覆盖率\s*[0-9.]+%?）$/u, "")
  }
  if (options.hasStacks) {
    if (options.allRulesStacked) {
      text = text.replace(/（\d+\/\d+\s*层(?:，覆盖率\s*[0-9.]+%?)?）$/u, "")
    } else if (options.hasCoverage) {
      text = text.replace(/（(\d+\/\d+\s*层)，覆盖率\s*[0-9.]+%?）$/u, "（$1）")
    }
  }
  return text
}
