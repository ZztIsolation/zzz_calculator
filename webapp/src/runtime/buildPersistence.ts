import { normalizePersistedBuffPickerState } from "@/calculation/teammateState"
import { clone, damageConfigFields } from "@/calculation/configValues"
import type { BuildSnapshot } from "@/types/calculation"
import { upgradeSelection, type OwnerSelection } from "@core/ownerSelection.js"

export interface SelectionDocument extends OwnerSelection {
  currentOwnerId?: string
  byOwner?: Record<string, OwnerSelection>
}

export { damageConfigFields }

export function selectionForOwner(document: SelectionDocument | null | undefined, ownerId: string) {
  if (document?.byOwner && typeof document.byOwner === "object") {
    return document.byOwner[ownerId] ?? { currentAgentId: null, byAgent: {} }
  }
  if (ownerId === "default" && document?.byAgent && typeof document.byAgent === "object") {
    return { currentAgentId: document.currentAgentId ?? null, byAgent: document.byAgent }
  }
  return { currentAgentId: null, byAgent: {} }
}

export function captureBuild(state: Omit<BuildSnapshot, "ownerId">, ownerId: string): BuildSnapshot {
  return {
    ownerId,
    agentId: state.agentId,
    agentLevel: state.agentLevel,
    coreSkillLevel: state.coreSkillLevel,
    cinemaLevel: state.cinemaLevel,
    potentialLevel: state.potentialLevel,
    skillLevels: clone(state.skillLevels),
    wEngineId: state.wEngineId,
    wEngineLevel: state.wEngineLevel,
    wEngineModificationLevel: state.wEngineModificationLevel,
    selectedLoadoutId: state.selectedLoadoutId,
    selectedOptimizedRank: state.selectedOptimizedRank,
    lastAnomalySourceSnapshot: clone(state.lastAnomalySourceSnapshot),
    discMode: state.discMode,
    manualDriveDiscIdsBySlot: clone(state.manualDriveDiscIdsBySlot),
    targetConfig: clone(state.targetConfig),
    damageConfig: clone(state.damageConfig),
    selectedBuffIds: clone(state.selectedBuffIds),
    addedBuffs: clone(state.addedBuffs),
    runtimeInputs: clone(state.runtimeInputs),
    manuallyUncheckedDefaultBuffIds: clone(state.manuallyUncheckedDefaultBuffIds),
    janeFrenzySplitVersion: state.janeFrenzySplitVersion,
    zhaoAdditionalSplitVersion: state.zhaoAdditionalSplitVersion,
    buffPickerState: normalizePersistedBuffPickerState(state.buffPickerState),
  }
}

// 回读排队中的角色与写入两份文档共用同一种配装格式。
export function persistedBuildConfig(snapshot: BuildSnapshot, previousConfig: Record<string, any> = {}) {
  const { agentId } = snapshot
  const previousSnapshot = previousConfig.lastAnomalySourceSnapshot
  return {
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
}

export function buildPersistenceDocuments(
  snapshot: BuildSnapshot, buildSelection: SelectionDocument | null, legacySelection: SelectionDocument | null,
  explicitOwner: string | null, activeAgentForOwner: string, currentAgentOnly = false,
) {
  const { ownerId, agentId } = snapshot
  buildSelection = upgradeSelection(buildSelection, ownerId)
  legacySelection = upgradeSelection(legacySelection, ownerId)
  const buildOwner = selectionForOwner(buildSelection, ownerId)
  const buildByAgent = { ...(buildOwner.byAgent ?? {}) }
  const legacyOwner = selectionForOwner(legacySelection, ownerId)
  const legacyByAgent = { ...(legacyOwner.byAgent ?? {}) }
  // 换人时榜单可能还在等待验证。仅切换角色指针，不补写或迁移该角色的配装。
  if (!currentAgentOnly) {
    const persistedConfig = persistedBuildConfig(snapshot, buildByAgent[agentId] ?? {})
    buildByAgent[agentId] = persistedConfig
    legacyByAgent[agentId] = {
      ...(legacyByAgent[agentId] ?? {}),
      ...persistedConfig,
      damage: {
        ...(persistedConfig.damage ?? {}),
        target: clone(snapshot.targetConfig),
      },
    }
  }
  const nextBuildSelection = {
    ...buildSelection,
    version: 2,
    currentOwnerId: explicitOwner || buildSelection?.currentOwnerId || ownerId,
    byOwner: {
      ...(buildSelection?.byOwner ?? {}),
      [ownerId]: { ...buildOwner, currentAgentId: activeAgentForOwner, byAgent: buildByAgent },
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
    baseline: { build: JSON.stringify(buildByAgent[agentId] ?? null), legacy: JSON.stringify(legacyByAgent[agentId] ?? null) },
  }
}
