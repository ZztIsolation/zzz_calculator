function clone(value) {
  if (value === null || value === undefined || typeof value !== "object") {
    return value ?? null
  }
  if (typeof structuredClone === "function") {
    try {
      return structuredClone(value)
    } catch {
      // Fall back to JSON clone for reactive Proxies or non-cloneable wrappers.
    }
  }
  return JSON.parse(JSON.stringify(value))
}

function sameValue(left, right) {
  return JSON.stringify(left) === JSON.stringify(right)
}

function fieldDisplay(value) {
  if (value == null || value === "") return "未设置"
  if (typeof value === "object") return JSON.stringify(value)
  return String(value)
}

function configuredManualDriveDiscIdsBySlot(config) {
  return config?.manualDriveDiscIdsBySlot
    ?? config?.manualDriveDiscsBySlot
    ?? config?.driveDiscIdsBySlot
    ?? {}
}

function cleanIdsBySlot(value) {
  return Object.fromEntries(Object.entries(value ?? {})
    .map(([slot, id]) => [String(slot), String(id ?? "").trim()])
    .filter(([, id]) => Boolean(id)))
}

function slotCount(value) {
  return Object.keys(cleanIdsBySlot(value)).length
}

/**
 * Partially merges imported agent progression, W-Engine, and equipped drive disc
 * loadout into an existing per-agent build config while strictly preserving
 * user-authored teammates, combat buffs, calculation events, enemy settings,
 * and unknown forward-compatible fields.
 */
export function mergeImportedAgentConfig(currentConfig, agent, driveResult = null, { sourceLabel = "导入" } = {}) {
  const current = clone(currentConfig ?? {}) ?? {}
  const next = clone(current)
  const changes = []
  const applyField = (field, label, value) => {
    if (value == null || sameValue(current[field], value)) return
    next[field] = clone(value)
    changes.push({ field, label, before: fieldDisplay(current[field]), after: fieldDisplay(value) })
  }

  applyField("agentLevel", "角色等级", agent.agentLevel)
  applyField("cinemaLevel", "影画", agent.cinemaLevel)
  applyField("coreSkillLevel", "核心技", agent.coreSkillLevel)
  applyField("potentialLevel", "潜能", agent.potentialLevel)

  const skillEntries = Object.entries(agent.skillLevels ?? {}).filter(([, value]) => value != null)
  if (skillEntries.length) {
    const nextSkills = {
      ...(current.skillLevels
        ?? current.skillLevelsByCategory
        ?? current.damage?.skillLevelsByCategory
        ?? current.damageConfig?.skillLevelsByCategory
        ?? {}),
    }
    for (const [category, level] of skillEntries) nextSkills[category] = level
    let skillChangeRecorded = false
    if (!sameValue(current.skillLevels ?? current.skillLevelsByCategory ?? {}, nextSkills)) {
      next.skillLevels = nextSkills
      changes.push({
        field: "skillLevels",
        label: "技能等级",
        before: fieldDisplay(current.skillLevels ?? current.skillLevelsByCategory ?? {}),
        after: fieldDisplay(nextSkills),
      })
      skillChangeRecorded = true
    }
    if (Object.prototype.hasOwnProperty.call(current, "skillLevelsByCategory")) {
      next.skillLevelsByCategory = clone(nextSkills)
    }
    const currentDamage = current.damage ?? current.damageConfig ?? {}
    next.damage = {
      ...(clone(currentDamage) ?? {}),
      skillLevelsByCategory: {
        ...(clone(currentDamage.skillLevelsByCategory ?? {}) ?? {}),
        ...Object.fromEntries(skillEntries),
      },
    }
    if (current.damageConfig && typeof current.damageConfig === "object") {
      next.damageConfig = {
        ...clone(current.damageConfig),
        skillLevelsByCategory: clone(next.damage.skillLevelsByCategory),
      }
    }
    const mirrorsChanged = !sameValue(
      currentDamage.skillLevelsByCategory ?? {},
      next.damage.skillLevelsByCategory,
    ) || (current.damageConfig && typeof current.damageConfig === "object" && !sameValue(
      current.damageConfig.skillLevelsByCategory ?? {},
      next.damageConfig.skillLevelsByCategory,
    ))
    if (!skillChangeRecorded && mirrorsChanged) {
      changes.push({
        field: "skillLevels",
        label: "技能等级同步",
        before: fieldDisplay(currentDamage.skillLevelsByCategory ?? {}),
        after: fieldDisplay(next.damage.skillLevelsByCategory),
      })
    }
  }

  if (agent.wEngine) {
    applyField("wEngineId", "音擎", agent.wEngine.id)
    applyField("wEngineLevel", "音擎等级", agent.wEngine.level)
    applyField("wEngineModificationLevel", "音擎精炼", agent.wEngine.modificationLevel)
  }

  if (driveResult?.hasUsableLoadout) {
    applyField("discMode", "驱动盘模式", "loadout")
    const selectedLoadoutChanged = !sameValue(current.selectedLoadoutId, driveResult.loadoutId)
    applyField("selectedLoadoutId", "驱动盘配装", driveResult.loadoutId)
    if (Object.prototype.hasOwnProperty.call(current, "loadoutId")
      && !sameValue(current.loadoutId, driveResult.loadoutId)) {
      next.loadoutId = clone(driveResult.loadoutId)
      if (!selectedLoadoutChanged) {
        changes.push({
          field: "loadoutId",
          label: "驱动盘配装同步",
          before: fieldDisplay(current.loadoutId),
          after: fieldDisplay(driveResult.loadoutId),
        })
      }
    }
    const currentManualIds = cleanIdsBySlot(configuredManualDriveDiscIdsBySlot(current))
    const nextManualIds = cleanIdsBySlot(driveResult.driveDiscIdsBySlot)
    const mirrorsChanged = !sameValue(current.manualDriveDiscIdsBySlot ?? null, nextManualIds)
      || (Object.prototype.hasOwnProperty.call(current, "manualDriveDiscsBySlot")
        && !sameValue(current.manualDriveDiscsBySlot, nextManualIds))
      || (Object.prototype.hasOwnProperty.call(current, "driveDiscIdsBySlot")
        && !sameValue(current.driveDiscIdsBySlot, nextManualIds))
    next.manualDriveDiscIdsBySlot = clone(nextManualIds)
    if (Object.prototype.hasOwnProperty.call(current, "manualDriveDiscsBySlot")) {
      next.manualDriveDiscsBySlot = clone(nextManualIds)
    }
    if (Object.prototype.hasOwnProperty.call(current, "driveDiscIdsBySlot")) {
      next.driveDiscIdsBySlot = clone(nextManualIds)
    }
    if (mirrorsChanged) {
      const clearedSlots = [1, 2, 3, 4, 5, 6]
        .filter(slot => currentManualIds[String(slot)] && !nextManualIds[String(slot)])
      changes.push({
        field: "manualDriveDiscIdsBySlot",
        label: "自选套装",
        before: `原 ${slotCount(currentManualIds)}/6`,
        after: `${sourceLabel} ${slotCount(nextManualIds)}/6${clearedSlots.length ? `（清空 ${clearedSlots.join("、")} 号位）` : ""}`,
        clearedSlots,
      })
    }
    if (driveResult.changed) {
      changes.push({
        field: "driveDiscLoadout",
        label: "已装备驱动盘",
        before: driveResult.before,
        after: driveResult.after,
      })
    }
  } else if (driveResult?.cleared) {
    const clearedIds = new Set(
      [driveResult.loadoutId, ...(driveResult.clearedLoadoutIds ?? [])]
        .filter(id => id != null && String(id).trim() !== "")
        .map(id => String(id)),
    )
    const selectedMatched = Boolean(current.selectedLoadoutId && clearedIds.has(String(current.selectedLoadoutId)))
    const legacyMatched = Object.prototype.hasOwnProperty.call(current, "loadoutId")
      && Boolean(current.loadoutId && clearedIds.has(String(current.loadoutId)))
    if (selectedMatched) {
      next.selectedLoadoutId = null
    }
    if (legacyMatched) {
      next.loadoutId = null
    }
    let manualCleared = false
    const currentManualIds = cleanIdsBySlot(configuredManualDriveDiscIdsBySlot(current))
    if ((selectedMatched || legacyMatched) && slotCount(currentManualIds) > 0) {
      manualCleared = true
      next.manualDriveDiscIdsBySlot = {}
      if (Object.prototype.hasOwnProperty.call(current, "manualDriveDiscsBySlot")) {
        next.manualDriveDiscsBySlot = {}
      }
      if (Object.prototype.hasOwnProperty.call(current, "driveDiscIdsBySlot")) {
        next.driveDiscIdsBySlot = {}
      }
    }
    if (driveResult.changed || selectedMatched || legacyMatched || manualCleared) {
      changes.push({
        field: "driveDiscLoadout",
        label: "已装备驱动盘",
        before: driveResult.changed
          ? driveResult.before
          : (slotCount(currentManualIds) > 0 ? `${slotCount(currentManualIds)}/6 个驱动盘` : fieldDisplay(current.selectedLoadoutId ?? current.loadoutId)),
        after: driveResult.after ?? "未装备",
      })
    }
  }

  return { config: next, changes }
}

export function readOwnerSelection(document, ownerId) {
  if (!document || typeof document !== "object" || Array.isArray(document)) {
    return { currentAgentId: null, byAgent: {} }
  }
  if (document.byOwner && typeof document.byOwner === "object") {
    const ownerEntry = document.byOwner[ownerId]
    return ownerEntry && typeof ownerEntry === "object"
      ? { currentAgentId: ownerEntry.currentAgentId ?? null, byAgent: ownerEntry.byAgent ?? {} }
      : { currentAgentId: null, byAgent: {} }
  }
  if (ownerId === "default") {
    return { currentAgentId: document.currentAgentId ?? null, byAgent: document.byAgent ?? {} }
  }
  return { currentAgentId: null, byAgent: {} }
}

export function writeOwnerAgentConfigs(document, ownerId, updatedByAgent) {
  const hasUpdates = Object.keys(updatedByAgent ?? {}).length > 0
  if (!hasUpdates) return clone(document)
  const base = document && typeof document === "object" && !Array.isArray(document)
    ? clone(document)
    : { version: 2, currentOwnerId: ownerId, byOwner: {} }

  if (base.byOwner && typeof base.byOwner === "object") {
    const currentOwner = base.byOwner[ownerId] && typeof base.byOwner[ownerId] === "object"
      ? base.byOwner[ownerId]
      : { currentAgentId: null, byAgent: {} }
    base.byOwner[ownerId] = {
      ...currentOwner,
      byAgent: {
        ...(currentOwner.byAgent ?? {}),
        ...clone(updatedByAgent),
      },
    }
    return base
  }
  if (ownerId === "default") {
    return {
      ...base,
      byAgent: {
        ...(base.byAgent ?? {}),
        ...clone(updatedByAgent),
      },
    }
  }
  return {
    version: 2,
    currentOwnerId: base.currentOwnerId ?? ownerId,
    byOwner: {
      default: base,
      [ownerId]: {
        currentAgentId: null,
        byAgent: clone(updatedByAgent),
      },
    },
  }
}
