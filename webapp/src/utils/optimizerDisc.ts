export function isFiniteOptimizerNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value)
}

export function isPositiveSafeRank(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0
}

export function normalizedOptimizerDiscId(id: unknown): string {
  if (typeof id === "string") return id.trim() ? id : ""
  return Number.isSafeInteger(id) ? String(id) : ""
}

export function normalizedOptimizerSlot(partition: unknown): number | null {
  if (typeof partition === "number") {
    return Number.isInteger(partition) && partition >= 1 && partition <= 6 ? partition : null
  }
  if (typeof partition === "string" && /^[1-6]$/.test(partition.trim())) {
    return Number(partition.trim())
  }
  return null
}

/** A complete scheme must use six distinct discs in six different slots.
 * If an old cache includes the optional slot index it must agree with the row. */
export function sixSlotDiscMap(discs: unknown, mapping?: unknown): Map<number, string> | null {
  if (!Array.isArray(discs) || discs.length !== 6) return null
  if (mapping !== undefined && (mapping === null || typeof mapping !== "object"
    || Array.isArray(mapping) || Object.keys(mapping).length !== 6)) return null
  const bySlot = new Map<number, string>()
  const seen = new Set<string>()
  for (const disc of discs) {
    if (!disc || typeof disc !== "object" || Array.isArray(disc)) return null
    const slot = normalizedOptimizerSlot(disc.partition)
    const id = normalizedOptimizerDiscId(disc.id)
    if (slot === null || !id || bySlot.has(slot) || seen.has(id)) return null
    if (mapping && normalizedOptimizerDiscId(Reflect.get(mapping, String(slot))) !== id) return null
    bySlot.set(slot, id)
    seen.add(id)
  }
  return bySlot
}
