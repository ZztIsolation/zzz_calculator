export function normalizeEventCountRange(value: { min?: unknown; max?: unknown; default?: unknown } | null | undefined) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const min = Number.isFinite(Number(value.min)) ? Number(value.min) : 0
  // The catalog and the editor can both normalize the same selection.
  const requestedMax = value.max == null ? NaN : Number(value.max)
  const max = Number.isFinite(requestedMax) ? Math.max(min, requestedMax) : null
  const requestedDefault = Number(value.default)
  const fallbackDefault = Number.isFinite(requestedDefault) ? requestedDefault : min
  return {
    min,
    max,
    default: Math.max(min, max === null ? fallbackDefault : Math.min(max, fallbackDefault)),
  }
}
