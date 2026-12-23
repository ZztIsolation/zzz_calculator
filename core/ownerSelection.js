function clone(value) {
  if (value === undefined) return undefined
  return JSON.parse(JSON.stringify(value))
}

export function ownerSelection(document, ownerId) {
  if (document?.byOwner && typeof document.byOwner === "object") {
    return document.byOwner[ownerId] ?? { currentAgentId: null, byAgent: {} }
  }
  if (ownerId === "default" && document && typeof document === "object" && !Array.isArray(document)) {
    return { currentAgentId: document.currentAgentId ?? null, byAgent: document.byAgent ?? {} }
  }
  return { currentAgentId: null, byAgent: {} }
}

// Legacy top-level selections always belong to default, even when the
// first writer is importing a different account. Migrate only on write.
export function upgradeSelection(document, ownerId) {
  const source = document && typeof document === "object" && !Array.isArray(document) ? document : {}
  if (source.byOwner && typeof source.byOwner === "object") return source
  const { byAgent, currentAgentId, ...rest } = source
  const legacy = byAgent && typeof byAgent === "object" || currentAgentId != null
  return {
    ...rest,
    version: 2,
    currentOwnerId: source.currentOwnerId ?? ownerId,
    byOwner: legacy ? { default: { currentAgentId: currentAgentId ?? null, byAgent: byAgent ?? {} } } : {},
  }
}

export function withOwnerSelection(document, ownerId, selection, upgrade = false) {
  if (!upgrade && ownerId === "default" && !document?.byOwner) {
    const source = document && typeof document === "object" && !Array.isArray(document) ? clone(document) : {}
    return { ...source, currentAgentId: selection.currentAgentId ?? null, byAgent: clone(selection.byAgent ?? {}) }
  }
  const result = clone(upgradeSelection(document, ownerId))
  if (upgrade) {
    result.version = 2
    result.currentOwnerId ??= ownerId
  }
  result.byOwner = {
    ...result.byOwner,
    [ownerId]: { ...result.byOwner[ownerId], ...clone(selection) },
  }
  return result
}
