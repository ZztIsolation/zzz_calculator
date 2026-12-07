import {
  reconcileSelectionDriveDiscReferences,
  reconcileStoreDriveDiscReferences,
} from "../drive-disc-import/transaction-plan.js"
import {
  DRIVE_DISC_PROVENANCE_VERSION,
  mergeDriveDiscProvenance,
  normalizeInventoryStore,
  projectDriveDiscSource,
  withDriveDiscFingerprints,
  withDriveDiscProvenance,
} from "../inventory-model.js"
import {
  mergeImportedAgentConfig,
  readOwnerSelection,
  writeOwnerAgentConfigs,
} from "./agent-config-merge.js"
import { mapAccountSnapshotToCatalog } from "./map-snapshot.js"
import { parseAccountSnapshot } from "./schema.js"

function clone(value) {
  return JSON.parse(JSON.stringify(value ?? null))
}

function sameValue(left, right) {
  return JSON.stringify(left) === JSON.stringify(right)
}

export function snapshotLoadoutId(ownerId, agentId) {
  return `snapshot-loadout:${ownerId}:${agentId}`
}

function buildDiscCandidate(mappedDisc, { ownerId, importId, importedAt, source, accountUid, gameIdIndex }) {
  const baseId = mappedDisc.uid
    ? `snapshot-disc:${ownerId}:${mappedDisc.uid}`
    : `snapshot-disc-pending-${mappedDisc.id}`
  const disc = withDriveDiscProvenance({
    id: baseId,
    ownerId,
    setId: mappedDisc.setId,
    ...(mappedDisc.gameSetId != null ? { gameSetId: mappedDisc.gameSetId } : {}),
    setName: mappedDisc.setName,
    canonicalSetName: mappedDisc.canonicalSetName ? clone(mappedDisc.canonicalSetName) : null,
    partition: mappedDisc.partition,
    rarity: mappedDisc.rarity,
    level: mappedDisc.level,
    maxLevel: mappedDisc.maxLevel,
    statUnitVersion: 2,
    locked: mappedDisc.locked === true,
    ...(mappedDisc.trash != null ? { trash: mappedDisc.trash } : {}),
    equippedBy: null,
    reservedForAgentId: null,
    excludedForAgentIds: [],
    mainStat: clone(mappedDisc.mainStat),
    subStats: clone(mappedDisc.subStats),
    source: {
      type: "account-snapshot",
      importId,
      importedAt,
      sourceName: source?.name ?? "external-snapshot",
      sourceKind: source?.kind ?? "exporter",
      ...(accountUid ? { accountUid } : {}),
      ...(mappedDisc.uid ? { instanceUid: mappedDisc.uid } : {}),
      sourceRecordId: mappedDisc.id,
      ...(mappedDisc.equipmentId != null ? { equipmentId: String(mappedDisc.equipmentId) } : {}),
    },
  }, { gameIdIndex })

  if (!mappedDisc.uid) {
    return {
      ...disc,
      id: `snapshot-disc-${disc.contentFingerprint}`,
    }
  }
  return disc
}

function sameAccountUidCompatible(leftUid, rightUid) {
  const left = String(leftUid ?? "").trim()
  const right = String(rightUid ?? "").trim()
  return !left || !right || left === right
}

function findExistingByInstanceUid(ownerDiscs, consumedIds, instanceUid, accountUid) {
  if (!instanceUid) return null
  const uidText = String(instanceUid)
  const snapshotMatch = ownerDiscs.find(disc => (
    !consumedIds.has(disc.id)
    && String(disc?.provenance?.accountSnapshot?.instanceUid ?? "") === uidText
    && sameAccountUidCompatible(disc?.provenance?.accountSnapshot?.accountUid, accountUid)
  ))
  if (snapshotMatch) return snapshotMatch

  return ownerDiscs.find(disc => (
    !consumedIds.has(disc.id)
    && String(disc?.provenance?.enkaZzz?.equipmentUid ?? "") === uidText
    && sameAccountUidCompatible(disc?.provenance?.enkaZzz?.uid, accountUid)
  )) ?? null
}

function findExistingByContentFingerprint(ownerDiscs, consumedIds, candidate) {
  return ownerDiscs.find(disc => (
    !consumedIds.has(disc.id)
    && disc.contentFingerprint
    && disc.contentFingerprint === candidate.contentFingerprint
  )) ?? null
}

function materialDiscState(disc) {
  return {
    setId: disc?.setId ?? "",
    gameSetId: disc?.gameSetId ?? null,
    setName: disc?.setName ?? "",
    partition: disc?.partition ?? 0,
    rarity: disc?.rarity ?? "",
    level: disc?.level ?? 0,
    maxLevel: disc?.maxLevel ?? 0,
    locked: Boolean(disc?.locked),
    trash: disc?.trash ?? null,
    mainStat: disc?.mainStat ?? null,
    subStats: disc?.subStats ?? [],
  }
}

function mergeIncomingDiscWithExisting(existing, incoming, mappedDisc, importedAt) {
  const mergedProvenance = mergeDriveDiscProvenance(existing.provenance, incoming.provenance)
  const nextLocked = mappedDisc.locked != null ? mappedDisc.locked : Boolean(existing.locked)
  const nextTrash = mappedDisc.trash != null ? mappedDisc.trash : existing.trash
  const upgraded = withDriveDiscFingerprints({
    ...clone(existing),
    setId: incoming.setId,
    ...(incoming.gameSetId != null ? { gameSetId: incoming.gameSetId } : {}),
    setName: incoming.setName,
    canonicalSetName: incoming.canonicalSetName ? clone(incoming.canonicalSetName) : existing.canonicalSetName ?? null,
    partition: incoming.partition,
    rarity: incoming.rarity,
    level: incoming.level,
    maxLevel: incoming.maxLevel,
    statUnitVersion: 2,
    locked: nextLocked,
    ...(nextTrash !== undefined ? { trash: nextTrash } : {}),
    mainStat: clone(incoming.mainStat),
    subStats: clone(incoming.subStats),
    provenance: mergedProvenance,
    source: projectDriveDiscSource(mergedProvenance, existing.source),
  })
  const changed = !sameValue(materialDiscState(existing), materialDiscState(upgraded))
  return {
    disc: changed ? { ...upgraded, updatedAt: importedAt } : upgraded,
    changed,
  }
}

function reconcileDriveDiscs({
  ownerDiscs,
  mappedDriveDiscs,
  ownerId,
  importId,
  importedAt,
  source,
  accountUid,
  removeMissing,
  gameIdIndex,
}) {
  const consumedIds = new Set()
  const updatedById = new Map()
  const addedDiscs = []
  const usedNewIds = new Set(ownerDiscs.map(disc => String(disc.id)))
  const refToStoredDiscId = new Map()
  const stats = { added: 0, updated: 0, skipped: 0, removed: 0 }

  for (const mappedDisc of mappedDriveDiscs) {
    const candidate = buildDiscCandidate(mappedDisc, {
      ownerId,
      importId,
      importedAt,
      source,
      accountUid,
      gameIdIndex,
    })

    const matched = findExistingByInstanceUid(ownerDiscs, consumedIds, mappedDisc.uid, accountUid)
      ?? findExistingByContentFingerprint(ownerDiscs, consumedIds, candidate)

    if (matched) {
      consumedIds.add(matched.id)
      const { disc, changed } = mergeIncomingDiscWithExisting(matched, candidate, mappedDisc, importedAt)
      updatedById.set(matched.id, disc)
      if (changed) stats.updated += 1
      else stats.skipped += 1
      refToStoredDiscId.set(mappedDisc.id, disc.id)
      if (mappedDisc.uid) refToStoredDiscId.set(mappedDisc.uid, disc.id)
    } else {
      let finalId = candidate.id
      if (usedNewIds.has(finalId)) {
        let suffix = 2
        while (usedNewIds.has(`${finalId}-${suffix}`)) suffix += 1
        finalId = `${finalId}-${suffix}`
      }
      usedNewIds.add(finalId)
      const created = {
        ...candidate,
        id: finalId,
        createdAt: importedAt,
        updatedAt: importedAt,
      }
      addedDiscs.push(created)
      stats.added += 1
      refToStoredDiscId.set(mappedDisc.id, finalId)
      if (mappedDisc.uid) refToStoredDiscId.set(mappedDisc.uid, finalId)
    }
  }

  const deletedDriveDiscIds = []
  const nextOwnerDiscs = []
  for (const existing of ownerDiscs) {
    if (updatedById.has(existing.id)) {
      nextOwnerDiscs.push(updatedById.get(existing.id))
    } else if (removeMissing) {
      deletedDriveDiscIds.push(existing.id)
      stats.removed += 1
    } else {
      nextOwnerDiscs.push(clone(existing))
    }
  }
  nextOwnerDiscs.push(...addedDiscs)

  return {
    nextOwnerDiscs,
    refToStoredDiscId,
    deletedDriveDiscIds,
    stats,
  }
}

function summarizeLoadoutSlots(idsBySlot) {
  const count = Object.values(idsBySlot ?? {}).filter(Boolean).length
  return count ? `${count}/6 个驱动盘` : "未装备"
}

export function buildAccountSnapshotImportPlan({
  store,
  buildSelection,
  legacySelection,
  ownerId = null,
  input,
  catalog,
  selectedAgentIds = null,
  includeDriveDiscs = true,
  removeMissing = false,
  importedAt = new Date().toISOString(),
  importId = `account-snapshot-${Date.now()}`,
} = {}) {
  const normalizedStore = normalizeInventoryStore(store, { gameIdIndex: catalog?.gameIdIndex })
  const targetOwnerId = String(ownerId ?? normalizedStore.currentOwnerId ?? "default")
  if (!normalizedStore.owners.some(owner => owner.id === targetOwnerId)) {
    throw new Error(`目标账号 "${targetOwnerId}" 不存在。`)
  }

  const parsed = parseAccountSnapshot(input, {
    gameIdIndex: catalog?.gameIdIndex ?? null,
    statRules: catalog?.statRules ?? null,
  })
  const mapped = mapAccountSnapshotToCatalog(parsed, catalog, {
    gameIdIndex: catalog?.gameIdIndex ?? null,
  })

  const selectedSet = Array.isArray(selectedAgentIds)
    ? new Set(selectedAgentIds.map(id => String(id)))
    : null
  const activeAgents = selectedSet
    ? mapped.mappedAgents.filter(agent => selectedSet.has(agent.agentId))
    : mapped.mappedAgents

  const shouldImportDriveDiscs = Boolean(includeDriveDiscs && mapped.hasDriveDiscs)
  const ownerDiscs = (normalizedStore.driveDiscs ?? []).filter(item => String(item?.ownerId ?? "default") === targetOwnerId)
  const otherOwnerDiscs = (normalizedStore.driveDiscs ?? []).filter(item => String(item?.ownerId ?? "default") !== targetOwnerId)

  let nextOwnerDiscs = ownerDiscs.map(clone)
  let refToStoredDiscId = new Map()
  let deletedDriveDiscIds = []
  let discStats = { added: 0, updated: 0, skipped: 0, removed: 0 }

  if (shouldImportDriveDiscs) {
    const discPlan = reconcileDriveDiscs({
      ownerDiscs,
      mappedDriveDiscs: mapped.mappedDriveDiscs,
      ownerId: targetOwnerId,
      importId,
      importedAt,
      source: mapped.source,
      accountUid: mapped.account?.uid ?? null,
      removeMissing: Boolean(removeMissing),
      gameIdIndex: catalog?.gameIdIndex ?? null,
    })
    nextOwnerDiscs = discPlan.nextOwnerDiscs
    refToStoredDiscId = discPlan.refToStoredDiscId
    deletedDriveDiscIds = discPlan.deletedDriveDiscIds
    discStats = discPlan.stats
  }

  const ownerDiscById = new Map(nextOwnerDiscs.map(disc => [String(disc.id), disc]))
  const ownerLoadouts = (normalizedStore.driveDiscLoadouts ?? [])
    .filter(item => String(item?.ownerId ?? "default") === targetOwnerId)
    .map(clone)
  const otherOwnerLoadouts = (normalizedStore.driveDiscLoadouts ?? [])
    .filter(item => String(item?.ownerId ?? "default") !== targetOwnerId)
    .map(clone)

  // Clean dangling references when removeMissing removed discs
  let nextStoreBeforeAgents = {
    ...clone(normalizedStore),
    driveDiscs: [...otherOwnerDiscs.map(clone), ...nextOwnerDiscs],
    driveDiscLoadouts: [...otherOwnerLoadouts, ...ownerLoadouts],
  }
  let nextBuildSelection = clone(buildSelection)
  let nextLegacySelection = clone(legacySelection)
  if (deletedDriveDiscIds.length) {
    const storeCleanup = reconcileStoreDriveDiscReferences(nextStoreBeforeAgents, {
      ownerId: targetOwnerId,
      deletedDriveDiscIds,
    })
    nextStoreBeforeAgents = storeCleanup.store
    nextBuildSelection = reconcileSelectionDriveDiscReferences(nextBuildSelection, {
      ownerId: targetOwnerId,
      deletedDriveDiscIds,
    }).document
    nextLegacySelection = reconcileSelectionDriveDiscReferences(nextLegacySelection, {
      ownerId: targetOwnerId,
      deletedDriveDiscIds,
    }).document
  }

  const currentOwnerDiscs = nextStoreBeforeAgents.driveDiscs
    .filter(item => String(item?.ownerId ?? "default") === targetOwnerId)
  const currentOwnerLoadouts = nextStoreBeforeAgents.driveDiscLoadouts
    .filter(item => String(item?.ownerId ?? "default") === targetOwnerId)
  const loadoutById = new Map(currentOwnerLoadouts.map(item => [String(item.id), item]))
  const currentBuildOwner = readOwnerSelection(nextBuildSelection, targetOwnerId)
  const currentLegacyOwner = readOwnerSelection(nextLegacySelection, targetOwnerId)

  const updatedBuildByAgent = {}
  const updatedLegacyByAgent = {}
  const agentPreviews = []
  const warnings = [...mapped.warnings]

  for (const agent of activeAgents) {
    let driveResult = null
    if (agent.driveDiscRefs != null) {
      const resolvedSlots = {}
      const missingRefs = []
      for (const [slot, ref] of Object.entries(agent.driveDiscRefs)) {
        const storedId = shouldImportDriveDiscs
          ? refToStoredDiscId.get(ref)
          : (ownerDiscById.has(ref) ? ref : null)
        if (!storedId || !ownerDiscById.has(storedId)) {
          missingRefs.push(`${slot}号位(${ref})`)
          continue
        }
        resolvedSlots[String(slot)] = storedId
      }
      if (missingRefs.length) {
        warnings.push(`${agent.agentName} 未能关联驱动盘 ${missingRefs.join("、")}（可能未开启驱动盘导入），已跳过缺失槽位。`)
      }

      const loadoutId = snapshotLoadoutId(targetOwnerId, agent.agentId)
      const existingLoadout = loadoutById.get(loadoutId) ?? null
      const hasAnyDisc = Object.keys(resolvedSlots).length > 0
      if (hasAnyDisc) {
        const previousSlots = existingLoadout?.driveDiscIdsBySlot ?? {}
        const loadoutChanged = !existingLoadout || !sameValue(previousSlots, resolvedSlots)
        if (loadoutChanged) {
          const nextLoadout = {
            ...(existingLoadout ? clone(existingLoadout) : {}),
            id: loadoutId,
            ownerId: targetOwnerId,
            name: existingLoadout?.name || `导入配装 · ${agent.agentName}`,
            agentId: agent.agentId,
            driveDiscIdsBySlot: clone(resolvedSlots),
            source: {
              type: "account-snapshot",
              importId,
              importedAt,
              sourceName: mapped.source?.name ?? "external-snapshot",
              agentId: agent.agentId,
            },
            createdAt: existingLoadout?.createdAt ?? importedAt,
            updatedAt: importedAt,
          }
          loadoutById.set(loadoutId, nextLoadout)
        }

        // Update equippedBy on owner discs for this agent
        const nextEquippedSet = new Set(Object.values(resolvedSlots))
        for (const disc of currentOwnerDiscs) {
          if (nextEquippedSet.has(disc.id)) {
            if (disc.equippedBy !== agent.agentId) {
              disc.equippedBy = agent.agentId
              disc.updatedAt = importedAt
            }
          } else if (disc.equippedBy === agent.agentId) {
            disc.equippedBy = null
            disc.updatedAt = importedAt
          }
        }

        driveResult = {
          hasUsableLoadout: true,
          loadoutId,
          driveDiscIdsBySlot: resolvedSlots,
          changed: loadoutChanged,
          before: summarizeLoadoutSlots(previousSlots),
          after: summarizeLoadoutSlots(resolvedSlots),
        }
      }
    }

    const currentConfig = currentBuildOwner.byAgent?.[agent.agentId] ?? {}
    const mergedBuild = mergeImportedAgentConfig(currentConfig, agent, driveResult, {
      sourceLabel: "快照导入",
    })
    if (mergedBuild.changes.length) {
      updatedBuildByAgent[agent.agentId] = mergedBuild.config
      const currentLegacyConfig = currentLegacyOwner.byAgent?.[agent.agentId] ?? {}
      const mergedLegacy = mergeImportedAgentConfig(currentLegacyConfig, agent, driveResult, {
        sourceLabel: "快照导入",
      })
      updatedLegacyByAgent[agent.agentId] = mergedLegacy.config
    }

    agentPreviews.push({
      agentId: agent.agentId,
      agentGameId: agent.agentGameId,
      agentName: agent.agentName,
      changes: mergedBuild.changes,
      hasChanges: mergedBuild.changes.length > 0,
      wEngine: agent.wEngine,
      potentialLevel: agent.potentialLevel,
      cinemaLevel: agent.cinemaLevel,
      coreSkillLevel: agent.coreSkillLevel,
      agentLevel: agent.agentLevel,
      skillLevels: agent.skillLevels,
      equippedSlotCount: driveResult?.hasUsableLoadout ? Object.keys(driveResult.driveDiscIdsBySlot).length : 0,
    })
  }

  nextBuildSelection = writeOwnerAgentConfigs(nextBuildSelection, targetOwnerId, updatedBuildByAgent)
  nextLegacySelection = writeOwnerAgentConfigs(nextLegacySelection, targetOwnerId, updatedLegacyByAgent)

  const finalLoadouts = [
    ...nextStoreBeforeAgents.driveDiscLoadouts.filter(item => String(item?.ownerId ?? "default") !== targetOwnerId),
    ...loadoutById.values(),
  ]
  const finalDiscs = [
    ...nextStoreBeforeAgents.driveDiscs.filter(item => String(item?.ownerId ?? "default") !== targetOwnerId),
    ...currentOwnerDiscs,
  ]

  const changedDiscs = discStats.added > 0 || discStats.updated > 0 || discStats.removed > 0
    || !sameValue(
      ownerDiscs.map(d => ({ id: d.id, equippedBy: d.equippedBy })),
      currentOwnerDiscs.map(d => ({ id: d.id, equippedBy: d.equippedBy })),
    )
  const changedLoadouts = !sameValue(ownerLoadouts, [...loadoutById.values()])
  const changedAgents = Object.keys(updatedBuildByAgent).length > 0
  const hasChanges = changedDiscs || changedLoadouts || changedAgents

  const importRecord = {
    id: importId,
    type: "account-snapshot",
    ownerId: targetOwnerId,
    sourceName: mapped.source?.name ?? "external-snapshot",
    sourceKind: mapped.source?.kind ?? "exporter",
    sourceAccountUid: mapped.account?.uid ?? null,
    importedAt,
    itemCount: shouldImportDriveDiscs ? mapped.mappedDriveDiscs.length : 0,
    agentCount: activeAgents.length,
    warnings,
    removeMissing: Boolean(removeMissing),
  }

  const nextStore = {
    ...clone(store ?? normalizedStore),
    ...nextStoreBeforeAgents,
    ...(hasChanges ? { updatedAt: importedAt } : {}),
    driveDiscs: finalDiscs,
    driveDiscLoadouts: finalLoadouts,
    imports: hasChanges
      ? [...(normalizedStore.imports ?? []), importRecord]
      : clone(store?.imports ?? normalizedStore.imports ?? []),
  }
  if (!hasChanges && !Object.prototype.hasOwnProperty.call(store ?? {}, "updatedAt")) {
    delete nextStore.updatedAt
  }

  return {
    ownerId: targetOwnerId,
    importId,
    importedAt,
    hasChanges,
    currentStore: clone(store ?? normalizedStore),
    nextStore,
    currentBuildSelection: clone(buildSelection),
    nextBuildSelection,
    currentLegacySelection: clone(legacySelection),
    nextLegacySelection,
    deletedDriveDiscIds,
    affectedAgentIds: Object.keys(updatedBuildByAgent),
    mapped,
    preview: {
      format: mapped.format,
      version: mapped.version,
      source: mapped.source,
      account: mapped.account,
      exportedAt: mapped.exportedAt,
      skillLevelMode: mapped.skillLevelMode,
      includeDriveDiscs: shouldImportDriveDiscs,
      removeMissing: Boolean(removeMissing),
      driveDiscs: {
        currentCount: ownerDiscs.length,
        nextCount: currentOwnerDiscs.length,
        summary: discStats,
        unknownSetGameIds: mapped.unknownSetGameIds,
      },
      agents: agentPreviews,
      allMappedAgents: mapped.mappedAgents.map(agent => ({
        agentId: agent.agentId,
        agentGameId: agent.agentGameId,
        agentName: agent.agentName,
      })),
      skippedAgents: mapped.skippedAgents,
      warnings,
      hasChanges,
    },
  }
}
