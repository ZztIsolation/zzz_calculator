import { upgradeSelection, type OwnerSelection } from "@core/ownerSelection.js"

interface SelectionDocument extends OwnerSelection {
  currentOwnerId?: string
  byOwner?: Record<string, OwnerSelection>
}

interface BuildSnapshot {
  ownerId: string
  agentId: string
  agentLevel: number
  coreSkillLevel: number
  cinemaLevel: number
  potentialLevel: number
  skillLevels: Record<string, number>
  wEngineId: string | null
  wEngineLevel: number
  wEngineModificationLevel: number
  selectedLoadoutId: string | null
  selectedOptimizedRank: number
  lastAnomalySourceSnapshot?: object | null
  discMode: string
  manualDriveDiscIdsBySlot: Record<string, string | null>
  targetConfig: object
  buffPickerState: object
  damageConfig: Record<string, unknown> & { skillLevelsByCategory?: Record<string, number> }
  selectedBuffIds: string[]
  addedBuffs: unknown[]
  runtimeInputs: Record<string, unknown>
  manuallyUncheckedDefaultBuffIds: string[]
  janeFrenzySplitVersion: number
  zhaoAdditionalSplitVersion: number
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value ?? null))
}

export function damageConfigFields(value: Record<string, unknown> = {}) {
  const cloned = clone(value ?? {})
  if (!cloned || typeof cloned !== "object" || Array.isArray(cloned)) {
    return {}
  }
  const { target: _target, targetConfig: _targetConfig, ...damage } = cloned
  return damage
}

export function selectionForOwner(document: SelectionDocument | null | undefined, ownerId: string) {
  if (document?.byOwner && typeof document.byOwner === "object") {
    return document.byOwner[ownerId] ?? { currentAgentId: null, byAgent: {} }
  }
  if (ownerId === "default" && document?.byAgent && typeof document.byAgent === "object") {
    return { currentAgentId: document.currentAgentId ?? null, byAgent: document.byAgent }
  }
  return { currentAgentId: null, byAgent: {} }
}

export function buildPersistenceDocuments(
  snapshot: BuildSnapshot, buildSelection: SelectionDocument | null, legacySelection: SelectionDocument | null,
  explicitOwner: string | null, activeAgentForOwner: string,
) {
  const { ownerId, agentId } = snapshot
  buildSelection = upgradeSelection(buildSelection, ownerId)
  legacySelection = upgradeSelection(legacySelection, ownerId)
  const buildOwner = selectionForOwner(buildSelection, ownerId)
  const buildByAgent = { ...(buildOwner.byAgent ?? {}) }
  const previousConfig = buildByAgent[agentId] ?? {}
  const previousSnapshot = previousConfig.lastAnomalySourceSnapshot
  const persistedConfig = {
    ...previousConfig,
    agentLevel: snapshot.agentLevel,
    coreSkillLevel: snapshot.coreSkillLevel,
    cinemaLevel: snapshot.cinemaLevel,
    potentialLevel: snapshot.potentialLevel,
    skillLevels: snapshot.skillLevels,
    wEngineId: snapshot.wEngineId,
    wEngineLevel: snapshot.wEngineLevel,
    wEngineModificationLevel: snapshot.wEngineModificationLevel,
    selectedLoadoutId: snapshot.selectedLoadoutId,
    selectedOptimizedRank: snapshot.selectedOptimizedRank,
    lastAnomalySourceSnapshot: snapshot.lastAnomalySourceSnapshot
      ?? (previousSnapshot && typeof previousSnapshot === "object" && !Array.isArray(previousSnapshot)
        ? clone(previousSnapshot)
        : null),
    discMode: snapshot.discMode,
    manualDriveDiscIdsBySlot: snapshot.manualDriveDiscIdsBySlot,
    targetConfig: snapshot.targetConfig,
    buffPickerState: snapshot.buffPickerState,
    damage: {
      ...damageConfigFields(snapshot.damageConfig),
      skillLevelsByCategory: {
        ...(snapshot.damageConfig.skillLevelsByCategory ?? {}),
        ...snapshot.skillLevels,
      },
    },
    combat: {
      activeBuffIds: snapshot.selectedBuffIds,
      addedBuffs: snapshot.addedBuffs,
      runtimeInputs: snapshot.runtimeInputs,
      manuallyUncheckedDefaultBuffIds: snapshot.manuallyUncheckedDefaultBuffIds,
      ...(agentId === "jane_doe" && snapshot.janeFrenzySplitVersion >= 1
        ? { janeFrenzySplitVersion: snapshot.janeFrenzySplitVersion } : {}),
      ...(snapshot.zhaoAdditionalSplitVersion >= 1
        ? { zhaoAdditionalSplitVersion: snapshot.zhaoAdditionalSplitVersion } : {}),
    },
  }
  buildByAgent[agentId] = persistedConfig
  const nextBuildSelection = {
    ...buildSelection,
    version: 2,
    currentOwnerId: explicitOwner || buildSelection?.currentOwnerId || ownerId,
    byOwner: {
      ...(buildSelection?.byOwner ?? {}),
      [ownerId]: { ...buildOwner, currentAgentId: activeAgentForOwner, byAgent: buildByAgent },
    },
  }

  const legacyOwner = selectionForOwner(legacySelection, ownerId)
  const legacyByAgent = { ...(legacyOwner.byAgent ?? {}) }
  legacyByAgent[agentId] = {
    ...(legacyByAgent[agentId] ?? {}),
    ...persistedConfig,
    damage: {
      ...(persistedConfig.damage ?? {}),
      target: clone(snapshot.targetConfig),
    },
  }
  const nextLegacySelection = {
    ...legacySelection,
    version: 2,
    currentOwnerId: explicitOwner || legacySelection?.currentOwnerId || ownerId,
    byOwner: {
      ...(legacySelection?.byOwner ?? {}),
      [ownerId]: { ...legacyOwner, currentAgentId: activeAgentForOwner, byAgent: legacyByAgent },
    },
  }
  return {
    nextBuildSelection, nextLegacySelection,
    baseline: { build: JSON.stringify(persistedConfig), legacy: JSON.stringify(legacyByAgent[agentId]) },
  }
}
