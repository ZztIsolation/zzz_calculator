import {
  reconcileSelectionDriveDiscReferences,
  reconcileStoreDriveDiscReferences,
} from "../drive-disc-import/transaction-plan.js"
import { recordNonEnkaBindingSessionChanges } from "../enka-import/binding-session.js"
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

export const ACCOUNT_SNAPSHOT_IMPORT_STATE_VERSION = 1

export function snapshotLoadoutId(ownerId, agentId) {
  return `snapshot-loadout:${ownerId}:${agentId}`
}

function normalizedLoadoutSlots(slots = {}) {
  return Object.fromEntries(
    Object.entries(slots ?? {})
      .filter(([, id]) => id != null && String(id).trim() !== "")
      .map(([slot, id]) => [String(slot), String(id)])
      .sort(([left], [right]) => Number(left) - Number(right) || left.localeCompare(right)),
  )
}

function isEnkaManagedLoadout(loadout) {
  const sourceType = String(loadout?.source?.type ?? "")
  return sourceType === "enka-zzz-showcase"
    || sourceType === "enka-showcase"
    || Boolean(loadout?.provenance?.enkaZzz)
    || String(loadout?.id ?? "").startsWith("enka-zzz:")
}

function findIdenticalEnkaLoadout(loadoutById, ownerId, agentId, resolvedSlots) {
  const targetSlots = normalizedLoadoutSlots(resolvedSlots)
  if (!Object.keys(targetSlots).length) return null
  for (const candidate of loadoutById.values()) {
    if (String(candidate?.ownerId ?? "default") !== ownerId) continue
    if (String(candidate?.agentId ?? "") !== agentId) continue
    if (!isEnkaManagedLoadout(candidate)) continue
    if (sameValue(normalizedLoadoutSlots(candidate?.driveDiscIdsBySlot), targetSlots)) {
      return candidate
    }
  }
  return null
}

function finiteHistoryNumber(value) {
  if (value == null || value === "") return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

function coreSkillHistoryNumber(value) {
  if (value === "none") return 0
  const grade = String(value ?? "").trim().toUpperCase()
  if (/^[A-F]$/.test(grade)) return grade.charCodeAt(0) - 64
  const numeric = finiteHistoryNumber(value)
  return numeric != null && Number.isInteger(numeric) && numeric >= 0 && numeric <= 6 ? numeric : null
}

function coreSkillGradeDisplay(value) {
  const numeric = coreSkillHistoryNumber(value)
  if (numeric == null) return "未设置"
  if (numeric === 0) return "none"
  return String.fromCharCode(64 + numeric)
}

function normalizeSnapshotHistoryPayload(value) {
  const source = value && typeof value === "object" && !Array.isArray(value) ? value : {}
  const driveDiscCount = Number(source.driveDiscCount)
  const driveDiscSourceCount = source.driveDiscSourceCount == null
    ? null
    : Number(source.driveDiscSourceCount)
  const skillLevels = Object.fromEntries(
    Object.entries(source.skillLevels ?? {})
      .filter(([, level]) => Number.isInteger(Number(level)) && Number(level) >= 1 && Number(level) <= 16)
      .map(([category, level]) => [category, Number(level)]),
  )
  const snapshot = {
    skillLevels,
    selectedLoadoutId: typeof source.selectedLoadoutId === "string" && source.selectedLoadoutId.trim()
      ? source.selectedLoadoutId.trim()
      : null,
    driveDiscCount: Number.isInteger(driveDiscCount) && driveDiscCount >= 0 ? driveDiscCount : 0,
    driveDiscSourceCount: Number.isInteger(driveDiscSourceCount) && driveDiscSourceCount >= 0
      ? driveDiscSourceCount
      : null,
  }
  for (const field of ["agentLevel", "cinemaLevel", "coreSkillLevel"]) {
    if (!Object.prototype.hasOwnProperty.call(source, field)) continue
    const number = field === "coreSkillLevel"
      ? coreSkillHistoryNumber(source[field])
      : finiteHistoryNumber(source[field])
    if (number != null) snapshot[field] = number
  }
  if (Object.prototype.hasOwnProperty.call(source, "wEngine")) {
    const engine = source.wEngine
    if (engine == null) {
      snapshot.wEngine = null
    } else if (engine && typeof engine === "object" && !Array.isArray(engine)) {
      const id = String(engine.id ?? "").trim()
      const name = String(engine.name ?? "").trim()
      const level = finiteHistoryNumber(engine.level)
      const modificationLevel = finiteHistoryNumber(engine.modificationLevel)
      if (id && name && modificationLevel != null && Number.isInteger(modificationLevel)) {
        snapshot.wEngine = {
          id,
          name,
          ...(level != null ? { level } : { level: null }),
          modificationLevel,
        }
      } else {
        snapshot.wEngine = null
      }
    } else {
      snapshot.wEngine = null
    }
  } else {
    snapshot.wEngine = null
  }
  return snapshot
}

function validAccountSnapshotHistoryRecord(value, agentId, ownerId) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const normalizedAgentId = String(value.agentId ?? "").trim()
  const agentName = String(value.agentName ?? "").trim()
  const completeness = value.completeness === "full" || value.completeness === "partial"
    ? value.completeness
    : null
  if (!normalizedAgentId || normalizedAgentId !== String(agentId) || !agentName || !completeness) {
    return null
  }
  if (!value.snapshot || typeof value.snapshot !== "object" || Array.isArray(value.snapshot)) return null
  const uid = value.uid != null && String(value.uid).trim() !== "" ? String(value.uid).trim() : null
  const sourceKind = String(value.sourceKind ?? "exporter").trim() || "exporter"
  const sourceName = String(value.sourceName ?? "external-snapshot").trim() || "external-snapshot"
  return {
    ...clone(value),
    agentId: normalizedAgentId,
    agentName,
    ownerId: String(value.ownerId ?? ownerId),
    sourceType: "account-snapshot",
    sourceKind,
    sourceName,
    uid,
    completeness,
    firstImportedAt: typeof value.firstImportedAt === "string" ? value.firstImportedAt : null,
    lastImportedAt: typeof value.lastImportedAt === "string" ? value.lastImportedAt : null,
    snapshot: normalizeSnapshotHistoryPayload(value.snapshot),
  }
}

export function normalizeAccountSnapshotImportState(store) {
  const source = store?.accountSnapshotImportState
  return {
    version: ACCOUNT_SNAPSHOT_IMPORT_STATE_VERSION,
    byOwner: source?.version === ACCOUNT_SNAPSHOT_IMPORT_STATE_VERSION
      && source.byOwner && typeof source.byOwner === "object"
      ? clone(source.byOwner)
      : {},
  }
}

export function accountSnapshotImportHistoryForOwner(store, ownerId) {
  const normalizedOwnerId = String(ownerId ?? "default")
  const ownerState = normalizeAccountSnapshotImportState(store).byOwner?.[normalizedOwnerId] ?? {}
  const source = ownerState.history
  const rawByAgent = source?.version === 1 && source?.byAgent && typeof source.byAgent === "object"
    ? source.byAgent
    : {}
  const byAgent = {}
  for (const [agentId, value] of Object.entries(rawByAgent)) {
    const record = validAccountSnapshotHistoryRecord(value, agentId, normalizedOwnerId)
    if (record) byAgent[agentId] = record
  }
  return {
    version: 1,
    byAgent,
  }
}

function parseHistoryTimestamp(record) {
  const raw = record?.lastImportedAt ?? record?.firstImportedAt
  if (!raw) return Number.NEGATIVE_INFINITY
  const parsed = Date.parse(String(raw))
  return Number.isFinite(parsed) ? parsed : Number.NEGATIVE_INFINITY
}

export function mergeTeammateImportHistories(enkaByAgent = {}, snapshotByAgent = {}) {
  const merged = {}
  for (const [agentId, record] of Object.entries(enkaByAgent ?? {})) {
    if (!record || typeof record !== "object") continue
    merged[agentId] = { ...clone(record), sourceType: record.sourceType ?? "enka" }
  }
  for (const [agentId, snapshotRecord] of Object.entries(snapshotByAgent ?? {})) {
    if (!snapshotRecord || typeof snapshotRecord !== "object") continue
    const normalizedSnapshot = { ...clone(snapshotRecord), sourceType: "account-snapshot" }
    const existing = merged[agentId]
    if (!existing) {
      merged[agentId] = normalizedSnapshot
      continue
    }
    const existingFull = existing.completeness === "full"
    const snapshotFull = normalizedSnapshot.completeness === "full"
    if (!existingFull && snapshotFull) {
      merged[agentId] = normalizedSnapshot
      continue
    }
    if (existingFull && !snapshotFull) {
      continue
    }
    if (parseHistoryTimestamp(normalizedSnapshot) >= parseHistoryTimestamp(existing)) {
      merged[agentId] = normalizedSnapshot
    }
  }
  return merged
}

function buildAgentHistorySnapshot(agent, driveResult, existingSnapshot, loadoutById, { authoritativeFull = false } = {}) {
  const hasExplicitDiscRefs = agent.driveDiscRefs != null || Boolean(driveResult?.cleared)
  const preservedLoadoutId = !hasExplicitDiscRefs
    && existingSnapshot?.selectedLoadoutId
    && loadoutById.has(String(existingSnapshot.selectedLoadoutId))
    ? String(existingSnapshot.selectedLoadoutId)
    : null
  const selectedLoadoutId = driveResult?.hasUsableLoadout
    ? driveResult.loadoutId
    : preservedLoadoutId
  const driveDiscCount = driveResult?.hasUsableLoadout
    ? Object.keys(driveResult.driveDiscIdsBySlot ?? {}).length
    : (preservedLoadoutId ? Number(existingSnapshot?.driveDiscCount ?? 0) : 0)
  const driveDiscSourceCount = driveResult?.cleared
    ? 0
    : hasExplicitDiscRefs
      ? Object.keys(agent.driveDiscRefs ?? {}).length
      : (existingSnapshot?.driveDiscSourceCount ?? null)

  const agentLevel = agent.agentLevel != null ? agent.agentLevel : existingSnapshot?.agentLevel
  const cinemaLevel = agent.cinemaLevel != null ? agent.cinemaLevel : existingSnapshot?.cinemaLevel
  const coreSkillLevel = agent.coreSkillLevel != null ? agent.coreSkillLevel : existingSnapshot?.coreSkillLevel
  const incomingSkills = agent.skillLevels && Object.keys(agent.skillLevels).length > 0 ? agent.skillLevels : null
  const skillLevels = incomingSkills
    ? (authoritativeFull ? incomingSkills : { ...(existingSnapshot?.skillLevels ?? {}), ...incomingSkills })
    : (existingSnapshot?.skillLevels ?? {})
  const wEngine = agent.wEngine
    ? {
        id: agent.wEngine.id,
        name: agent.wEngine.name,
        level: agent.wEngine.level,
        modificationLevel: agent.wEngine.modificationLevel,
      }
    : (authoritativeFull ? null : (existingSnapshot?.wEngine ?? null))

  return normalizeSnapshotHistoryPayload({
    ...(agentLevel != null ? { agentLevel } : {}),
    ...(cinemaLevel != null ? { cinemaLevel } : {}),
    ...(coreSkillLevel != null ? { coreSkillLevel } : {}),
    skillLevels,
    wEngine,
    selectedLoadoutId,
    driveDiscCount,
    driveDiscSourceCount,
  })
}

function determineAgentHistoryCompleteness(snapshot, { authoritativeFull = false, existingCompleteness = null } = {}) {
  if (authoritativeFull || existingCompleteness === "full") return "full"
  const hasCoreStats = snapshot?.agentLevel != null && snapshot?.cinemaLevel != null
  const hasBuildDetail = snapshot?.coreSkillLevel != null
    || Object.keys(snapshot?.skillLevels ?? {}).length > 0
    || snapshot?.wEngine != null
    || Number(snapshot?.driveDiscCount ?? 0) > 0
  return hasCoreStats && hasBuildDetail ? "full" : "partial"
}

function materialAccountSnapshotHistoryRecord(record) {
  if (!record) return null
  return {
    agentId: record.agentId,
    agentName: record.agentName,
    sourceKind: record.sourceKind,
    uid: record.uid ?? null,
    completeness: record.completeness,
    snapshot: normalizeSnapshotHistoryPayload(record.snapshot),
  }
}

function formatWEngineHistoryDisplay(engine) {
  if (!engine) return "未装备"
  const mod = engine.modificationLevel != null ? `（精${engine.modificationLevel}）` : ""
  return `${engine.name || engine.id}${mod}`
}

function buildTeammateOnlyChanges(existingRecord, nextSnapshot, driveResult) {
  const prev = existingRecord?.snapshot ?? null
  const changes = []
  if (nextSnapshot.cinemaLevel != null && prev?.cinemaLevel !== nextSnapshot.cinemaLevel) {
    changes.push({
      field: "cinemaLevel",
      label: "影画",
      before: prev?.cinemaLevel != null ? `${prev.cinemaLevel} 影` : "未导入",
      after: `${nextSnapshot.cinemaLevel} 影`,
    })
  }
  if (nextSnapshot.coreSkillLevel != null && prev?.coreSkillLevel !== nextSnapshot.coreSkillLevel) {
    changes.push({
      field: "coreSkillLevel",
      label: "核心技",
      before: prev?.coreSkillLevel != null ? coreSkillGradeDisplay(prev.coreSkillLevel) : "未导入",
      after: coreSkillGradeDisplay(nextSnapshot.coreSkillLevel),
    })
  }
  const prevWEngine = prev?.wEngine ?? null
  const nextWEngine = nextSnapshot.wEngine ?? null
  if (!sameValue(prevWEngine, nextWEngine) && (prev || nextWEngine)) {
    changes.push({
      field: "wEngine",
      label: "团队音擎",
      before: prev ? formatWEngineHistoryDisplay(prevWEngine) : "未导入",
      after: formatWEngineHistoryDisplay(nextWEngine),
    })
  }
  if (!sameValue(prev?.skillLevels ?? {}, nextSnapshot.skillLevels ?? {}) && Object.keys(nextSnapshot.skillLevels ?? {}).length) {
    changes.push({
      field: "skillLevels",
      label: "技能等级",
      before: prev && Object.keys(prev.skillLevels ?? {}).length ? JSON.stringify(prev.skillLevels) : "未导入",
      after: JSON.stringify(nextSnapshot.skillLevels),
    })
  }
  if (driveResult?.changed
    || (prev && (prev.selectedLoadoutId !== nextSnapshot.selectedLoadoutId || prev.driveDiscCount !== nextSnapshot.driveDiscCount))
    || (!prev && nextSnapshot.driveDiscCount > 0)) {
    changes.push({
      field: "selectedLoadoutId",
      label: "驱动盘配装",
      before: driveResult?.changed && prev ? driveResult.before : (prev ? `${prev.driveDiscCount ?? 0} 件` : "未导入"),
      after: driveResult?.hasUsableLoadout ? driveResult.after : `${nextSnapshot.driveDiscCount ?? 0} 件`,
    })
  }
  return changes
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

function appendToBucket(map, key, disc) {
  let bucket = map.get(key)
  if (!bucket) {
    bucket = { discs: [], cursor: 0 }
    map.set(key, bucket)
  }
  bucket.discs.push(disc)
}

function createExistingDiscIndex(ownerDiscs, accountUid) {
  const bySnapshotUid = new Map()
  const byEnkaUid = new Map()
  const byFingerprint = new Map()

  for (const disc of ownerDiscs) {
    const snapshotUid = String(disc?.provenance?.accountSnapshot?.instanceUid ?? "")
    if (snapshotUid && sameAccountUidCompatible(disc?.provenance?.accountSnapshot?.accountUid, accountUid)) {
      appendToBucket(bySnapshotUid, snapshotUid, disc)
    }
    const enkaUid = String(disc?.provenance?.enkaZzz?.equipmentUid ?? "")
    if (enkaUid && sameAccountUidCompatible(disc?.provenance?.enkaZzz?.uid, accountUid)) {
      appendToBucket(byEnkaUid, enkaUid, disc)
    }
    const fingerprint = disc?.contentFingerprint
    if (fingerprint) {
      appendToBucket(byFingerprint, fingerprint, disc)
    }
  }

  return { bySnapshotUid, byEnkaUid, byFingerprint }
}

function takeFirstUnconsumed(bucket, consumedIds) {
  if (!bucket) return null
  while (bucket.cursor < bucket.discs.length && consumedIds.has(bucket.discs[bucket.cursor].id)) {
    bucket.cursor += 1
  }
  return bucket.cursor < bucket.discs.length ? bucket.discs[bucket.cursor] : null
}

function findExistingByInstanceUid(index, consumedIds, instanceUid) {
  if (!instanceUid) return null
  const uidText = String(instanceUid)
  return takeFirstUnconsumed(index.bySnapshotUid.get(uidText), consumedIds)
    ?? takeFirstUnconsumed(index.byEnkaUid.get(uidText), consumedIds)
}

function hasConflictingStrongInstanceUid(existing, candidate) {
  const incomingUid = String(candidate?.provenance?.accountSnapshot?.instanceUid ?? "").trim()
  if (!incomingUid) return false
  const incomingAccountUid = candidate?.provenance?.accountSnapshot?.accountUid ?? null
  const existingSnapshotUid = String(existing?.provenance?.accountSnapshot?.instanceUid ?? "").trim()
  if (existingSnapshotUid) {
    if (!sameAccountUidCompatible(existing?.provenance?.accountSnapshot?.accountUid, incomingAccountUid)) return true
    if (existingSnapshotUid !== incomingUid) return true
  }
  const existingEnkaUid = String(existing?.provenance?.enkaZzz?.equipmentUid ?? "").trim()
  if (existingEnkaUid) {
    if (!sameAccountUidCompatible(existing?.provenance?.enkaZzz?.uid, incomingAccountUid)) return true
    if (existingEnkaUid !== incomingUid) return true
  }
  return false
}

function findExistingByContentFingerprint(index, consumedIds, candidate) {
  if (!candidate?.contentFingerprint) return null
  const bucket = index.byFingerprint.get(candidate.contentFingerprint)
  if (!bucket) return null
  while (bucket.cursor < bucket.discs.length && consumedIds.has(bucket.discs[bucket.cursor].id)) {
    bucket.cursor += 1
  }
  for (let i = bucket.cursor; i < bucket.discs.length; i += 1) {
    const disc = bucket.discs[i]
    if (consumedIds.has(disc.id)) continue
    if (hasConflictingStrongInstanceUid(disc, candidate)) continue
    return disc
  }
  return null
}

export function latestPacketCaptureWatermark(store, ownerId) {
  let latestMs = null
  let latestIso = null
  const consider = value => {
    if (value == null || String(value).trim() === "") return
    const iso = String(value).trim()
    const parsedMs = Date.parse(iso)
    if (!Number.isFinite(parsedMs)) return
    if (latestMs === null || parsedMs > latestMs) {
      latestMs = parsedMs
      latestIso = iso
    }
  }

  for (const record of store?.imports ?? []) {
    if (String(record?.ownerId ?? "default") !== ownerId) continue
    if (record?.sourceKind !== "packet-capture") continue
    consider(record?.exportedAt)
  }

  const ownerImportState = store?.driveDiscImportState?.byOwner?.[ownerId]
  consider(ownerImportState?.packetCaptureWatermark?.exportedAt)
  consider(ownerImportState?.lastPacketCaptureExportedAt)

  return latestMs === null ? null : { ms: latestMs, exportedAt: latestIso }
}

function assertSafePacketCaptureOverwrite({ store, ownerId, mapped, shouldImportDriveDiscs, removeMissing }) {
  if (!removeMissing) return
  if (shouldImportDriveDiscs && mapped.mappedDriveDiscs.length === 0) {
    if (mapped?.source?.kind === "packet-capture") {
      const error = new Error("抓包快照不包含任何驱动盘，已拒绝执行覆盖清空，避免误删当前账号库存。")
      error.code = "PACKET_CAPTURE_EMPTY_OVERWRITE_REJECTED"
      throw error
    }
    const error = new Error("该账号文件不包含任何驱动盘，已拒绝执行同步移除，避免清空当前账号库存。如需清空数据请前往设置页。")
    error.code = "ACCOUNT_SNAPSHOT_EMPTY_OVERWRITE_REJECTED"
    throw error
  }
  if (mapped?.source?.kind !== "packet-capture") return
  const watermark = latestPacketCaptureWatermark(store, ownerId)
  if (!watermark) return
  const incomingIso = mapped?.exportedAt ? String(mapped.exportedAt).trim() : ""
  const incomingMs = incomingIso ? Date.parse(incomingIso) : NaN
  if (Number.isFinite(incomingMs) && incomingMs < watermark.ms) {
    const error = new Error(
      `检测到旧抓包快照（${incomingIso} 早于当前账号已入库抓包时间 ${watermark.exportedAt}），已拒绝覆盖写入以防数据倒灌。`,
    )
    error.code = "PACKET_CAPTURE_STALE_SNAPSHOT"
    throw error
  }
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
  const existingIndex = createExistingDiscIndex(ownerDiscs, accountUid)
  const touchedDriveDiscIds = new Set()
  let provenanceAttached = false

  // Build candidates once so we can run a two-pass reconciliation:
  // Pass 1 claims all exact strong-UID matches first;
  // Pass 2 falls back to contentFingerprint matching so an earlier UID-less
  // or new-UID disc cannot steal a slot that belongs to a later strong-UID disc.
  const preparedEntries = mappedDriveDiscs.map(mappedDisc => ({
    mappedDisc,
    candidate: buildDiscCandidate(mappedDisc, {
      ownerId,
      importId,
      importedAt,
      source,
      accountUid,
      gameIdIndex,
    }),
  }))

  const matchedByIndex = new Map()
  for (let i = 0; i < preparedEntries.length; i += 1) {
    const { mappedDisc } = preparedEntries[i]
    if (!mappedDisc.uid) continue
    const uidMatch = findExistingByInstanceUid(existingIndex, consumedIds, mappedDisc.uid)
    if (uidMatch) {
      consumedIds.add(uidMatch.id)
      matchedByIndex.set(i, uidMatch)
    }
  }

  for (let i = 0; i < preparedEntries.length; i += 1) {
    const { mappedDisc, candidate } = preparedEntries[i]
    let matched = matchedByIndex.get(i) ?? null
    if (!matched) {
      matched = findExistingByContentFingerprint(existingIndex, consumedIds, candidate)
      if (matched) {
        consumedIds.add(matched.id)
      }
    }

    if (matched) {
      const hadSnapshotProvenance = Boolean(matched?.provenance?.accountSnapshot)
      const { disc, changed } = mergeIncomingDiscWithExisting(matched, candidate, mappedDisc, importedAt)
      updatedById.set(matched.id, disc)
      if (!hadSnapshotProvenance && Boolean(disc?.provenance?.accountSnapshot)) {
        provenanceAttached = true
      }
      if (changed || !hadSnapshotProvenance) {
        touchedDriveDiscIds.add(String(disc.id))
      }
      if (changed) stats.updated += 1
      else stats.skipped += 1
      refToStoredDiscId.set(mappedDisc.id, disc.id)
      if (mappedDisc.uid && !refToStoredDiscId.has(mappedDisc.uid)) {
        refToStoredDiscId.set(mappedDisc.uid, disc.id)
      }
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
      touchedDriveDiscIds.add(String(finalId))
      stats.added += 1
      refToStoredDiscId.set(mappedDisc.id, finalId)
      if (mappedDisc.uid && !refToStoredDiscId.has(mappedDisc.uid)) {
        refToStoredDiscId.set(mappedDisc.uid, finalId)
      }
    }
  }

  const deletedDriveDiscIds = []
  const nextOwnerDiscs = []
  for (const existing of ownerDiscs) {
    if (updatedById.has(existing.id)) {
      nextOwnerDiscs.push(updatedById.get(existing.id))
    } else if (removeMissing) {
      deletedDriveDiscIds.push(existing.id)
      touchedDriveDiscIds.add(String(existing.id))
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
    touchedDriveDiscIds,
    provenanceAttached,
    stats,
  }
}

function detectOwnerUidMismatch(store, ownerId, ownerDiscs, incomingUid) {
  const incoming = String(incomingUid ?? "").trim()
  if (!incoming) return null

  const enkaUid = String(store?.enkaImportState?.byOwner?.[ownerId]?.binding?.uid ?? "").trim() || null
  const knownUids = new Set()
  if (enkaUid) knownUids.add(enkaUid)

  for (const record of store?.imports ?? []) {
    if (String(record?.ownerId ?? "default") !== ownerId) continue
    const uid = String(record?.sourceAccountUid ?? "").trim()
    if (uid) knownUids.add(uid)
  }

  for (const disc of ownerDiscs ?? []) {
    const snapUid = String(disc?.provenance?.accountSnapshot?.accountUid ?? "").trim()
    if (snapUid) knownUids.add(snapUid)
    const discEnkaUid = String(disc?.provenance?.enkaZzz?.uid ?? "").trim()
    if (discEnkaUid) knownUids.add(discEnkaUid)
  }

  const conflictingUids = [...knownUids].filter(uid => uid !== incoming)
  if (!conflictingUids.length) return null

  return {
    incomingUid: incoming,
    existingUids: conflictingUids,
    enkaUid: enkaUid && enkaUid !== incoming ? enkaUid : null,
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
  assertSafePacketCaptureOverwrite({
    store: normalizedStore,
    ownerId: targetOwnerId,
    mapped,
    shouldImportDriveDiscs,
    removeMissing: Boolean(removeMissing),
  })
  const ownerDiscs = (normalizedStore.driveDiscs ?? []).filter(item => String(item?.ownerId ?? "default") === targetOwnerId)
  const otherOwnerDiscs = (normalizedStore.driveDiscs ?? []).filter(item => String(item?.ownerId ?? "default") !== targetOwnerId)

  let nextOwnerDiscs = ownerDiscs.map(clone)
  let refToStoredDiscId = new Map()
  let deletedDriveDiscIds = []
  let touchedDriveDiscIds = new Set()
  let provenanceAttached = false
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
    touchedDriveDiscIds = discPlan.touchedDriveDiscIds
    provenanceAttached = discPlan.provenanceAttached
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
  const currentOwnerDiscById = new Map(currentOwnerDiscs.map(disc => [String(disc.id), disc]))
  const discsEquippedByAgent = new Map()
  for (const disc of currentOwnerDiscs) {
    if (!disc.equippedBy) continue
    let equippedSet = discsEquippedByAgent.get(disc.equippedBy)
    if (!equippedSet) {
      equippedSet = new Set()
      discsEquippedByAgent.set(disc.equippedBy, equippedSet)
    }
    equippedSet.add(disc)
  }
  const currentOwnerLoadouts = nextStoreBeforeAgents.driveDiscLoadouts
    .filter(item => String(item?.ownerId ?? "default") === targetOwnerId)
  const loadoutById = new Map(currentOwnerLoadouts.map(item => [String(item.id), item]))
  const currentBuildOwner = readOwnerSelection(nextBuildSelection, targetOwnerId)
  const currentLegacyOwner = readOwnerSelection(nextLegacySelection, targetOwnerId)

  const updatedBuildByAgent = {}
  const updatedLegacyByAgent = {}
  const agentPreviews = []
  const warnings = [...mapped.warnings]
  const existingSnapshotHistory = accountSnapshotImportHistoryForOwner(normalizedStore, targetOwnerId).byAgent
  const existingEnkaHistory = normalizedStore?.enkaImportState?.version === 1
    ? (normalizedStore.enkaImportState.byOwner?.[targetOwnerId]?.history?.byAgent ?? {})
    : {}
  const nextHistoryByAgent = { ...clone(existingSnapshotHistory) }
  const changedHistoryAgentIds = []
  const deletedLoadoutIds = []
  const reusedEnkaLoadoutIds = new Set()
  const authoritativeFullSnapshot = mapped.source?.kind === "packet-capture"
  const uidMismatch = detectOwnerUidMismatch(
    normalizedStore,
    targetOwnerId,
    ownerDiscs,
    mapped.account?.uid ?? null,
  )

  if (removeMissing && deletedDriveDiscIds.length > 0) {
    const deletedSet = new Set(deletedDriveDiscIds.map(String))
    let deletedManualCount = 0
    let deletedScannerOnlyCount = 0
    for (const disc of ownerDiscs) {
      if (!deletedSet.has(String(disc.id))) continue
      const hasSnapshot = Boolean(disc?.provenance?.accountSnapshot)
      const isManual = Boolean(disc?.provenance?.manual) || String(disc?.source?.type ?? "").toLowerCase() === "manual"
      const isScanner = Boolean(disc?.provenance?.scanner) || ["zzz-scanner", "scanner"].includes(String(disc?.source?.type ?? "").toLowerCase())
      if (isManual && !hasSnapshot) {
        deletedManualCount += 1
      } else if (isScanner && !hasSnapshot) {
        deletedScannerOnlyCount += 1
      }
    }
    if (deletedManualCount > 0) {
      warnings.push(`本次「与游戏背包保持一致」将同时移除 ${deletedManualCount} 张手动录入的驱动盘，如需保留请切回「保留旧盘，只补新盘」。`)
    } else if (deletedScannerOnlyCount > 0) {
      warnings.push(`本次「与游戏背包保持一致」将同时清理 ${deletedScannerOnlyCount} 张旧屏幕扫描盘（如已强化升级或分解），确认后仍可一键撤销。`)
    }
  }

  for (const agent of activeAgents) {
    let driveResult = null
    // Reconcile equipped drive discs when the snapshot explicitly provides
    // `driveDiscRefs` (including `{}` for "unequipped all") or comes from a
    // full packet capture with driveDiscs where omitted `equipped` means 0 discs.
    const shouldReconcileDiscEquipment = agent.driveDiscRefs != null
      || (shouldImportDriveDiscs && mapped.source?.kind === "packet-capture")
    if (shouldReconcileDiscEquipment) {
      const resolvedSlots = {}
      const missingRefs = []
      for (const [slot, ref] of Object.entries(agent.driveDiscRefs ?? {})) {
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
        const reusedEnkaLoadout = !existingLoadout
          ? findIdenticalEnkaLoadout(loadoutById, targetOwnerId, agent.agentId, resolvedSlots)
          : null
        if (reusedEnkaLoadout) {
          reusedEnkaLoadoutIds.add(String(reusedEnkaLoadout.id))
        }
        const effectiveLoadoutId = reusedEnkaLoadout ? String(reusedEnkaLoadout.id) : loadoutId
        const previousSlots = existingLoadout?.driveDiscIdsBySlot ?? reusedEnkaLoadout?.driveDiscIdsBySlot ?? {}
        const loadoutChanged = reusedEnkaLoadout
          ? false
          : (!existingLoadout || !sameValue(normalizedLoadoutSlots(previousSlots), normalizedLoadoutSlots(resolvedSlots)))
        if (!reusedEnkaLoadout && loadoutChanged) {
          const missingSlots = [1, 2, 3, 4, 5, 6].filter(slot => !resolvedSlots[String(slot)])
          const nextLoadout = {
            ...(existingLoadout ? clone(existingLoadout) : {}),
            id: loadoutId,
            ownerId: targetOwnerId,
            name: existingLoadout?.name || `导入配装 · ${agent.agentName}`,
            agentId: agent.agentId,
            driveDiscIdsBySlot: clone(resolvedSlots),
            status: missingSlots.length ? "incomplete" : "complete",
            missingSlots,
            missingDriveDiscIds: [],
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

        // Update equippedBy on owner discs for this agent in O(slots)
        const nextEquippedSet = new Set(Object.values(resolvedSlots))
        const previouslyEquipped = discsEquippedByAgent.get(agent.agentId)
        if (previouslyEquipped) {
          for (const disc of [...previouslyEquipped]) {
            if (!nextEquippedSet.has(disc.id)) {
              disc.equippedBy = null
              disc.updatedAt = importedAt
              touchedDriveDiscIds.add(String(disc.id))
              previouslyEquipped.delete(disc)
            }
          }
        }
        let agentEquippedSet = discsEquippedByAgent.get(agent.agentId)
        if (!agentEquippedSet) {
          agentEquippedSet = new Set()
          discsEquippedByAgent.set(agent.agentId, agentEquippedSet)
        }
        for (const discId of nextEquippedSet) {
          const disc = currentOwnerDiscById.get(String(discId))
          if (!disc) continue
          if (disc.equippedBy !== agent.agentId) {
            if (disc.equippedBy) {
              discsEquippedByAgent.get(disc.equippedBy)?.delete(disc)
            }
            disc.equippedBy = agent.agentId
            disc.updatedAt = importedAt
            touchedDriveDiscIds.add(String(disc.id))
          }
          agentEquippedSet.add(disc)
        }

        driveResult = {
          hasUsableLoadout: true,
          loadoutId: effectiveLoadoutId,
          driveDiscIdsBySlot: resolvedSlots,
          changed: loadoutChanged,
          reusedEnkaLoadout: Boolean(reusedEnkaLoadout),
          before: summarizeLoadoutSlots(previousSlots),
          after: summarizeLoadoutSlots(resolvedSlots),
        }
      } else if (missingRefs.length === 0) {
        // Agent explicitly wears zero drive discs in this snapshot: clear stale
        // `equippedBy` pointers, remove stale auto-generated snapshot loadout, and
        // signal config merge to deselect either snapshot-loadout or a Scheme-A reused Enka loadout.
        const previousSlots = existingLoadout?.driveDiscIdsBySlot ?? {}
        let clearedDiscCount = 0
        const previouslyEquipped = discsEquippedByAgent.get(agent.agentId)
        if (previouslyEquipped && previouslyEquipped.size > 0) {
          for (const disc of [...previouslyEquipped]) {
            disc.equippedBy = null
            disc.updatedAt = importedAt
            touchedDriveDiscIds.add(String(disc.id))
            previouslyEquipped.delete(disc)
            clearedDiscCount += 1
          }
        }
        const enkaLoadoutIdsForAgent = [...loadoutById.values()]
          .filter(item => String(item?.ownerId ?? "default") === targetOwnerId
            && String(item?.agentId ?? "") === agent.agentId
            && isEnkaManagedLoadout(item))
          .map(item => String(item.id))
        const clearedLoadoutIds = [...new Set([loadoutId, ...enkaLoadoutIdsForAgent])]
        const removedLoadout = Boolean(existingLoadout && loadoutById.delete(loadoutId))
        if (removedLoadout) {
          deletedLoadoutIds.push(loadoutId)
        }
        driveResult = {
          hasUsableLoadout: false,
          cleared: true,
          loadoutId,
          clearedLoadoutIds,
          driveDiscIdsBySlot: {},
          changed: Boolean(removedLoadout || clearedDiscCount > 0),
          before: removedLoadout
            ? summarizeLoadoutSlots(previousSlots)
            : (clearedDiscCount > 0 ? `${clearedDiscCount}/6 个驱动盘` : "未装备"),
          after: "未装备",
        }
      }
    }

    const existingHistory = existingSnapshotHistory[agent.agentId] ?? null
    const nextHistorySnapshot = buildAgentHistorySnapshot(
      agent,
      driveResult,
      existingHistory?.snapshot ?? null,
      loadoutById,
      { authoritativeFull: authoritativeFullSnapshot },
    )
    const completeness = determineAgentHistoryCompleteness(nextHistorySnapshot, {
      authoritativeFull: authoritativeFullSnapshot,
      existingCompleteness: existingHistory?.completeness ?? null,
    })
    const desiredHistoryRecord = {
      agentId: agent.agentId,
      agentName: agent.agentName,
      ownerId: targetOwnerId,
      sourceType: "account-snapshot",
      sourceKind: mapped.source?.kind ?? "exporter",
      sourceName: mapped.source?.name ?? "external-snapshot",
      uid: mapped.account?.uid ?? null,
      completeness,
      snapshot: nextHistorySnapshot,
    }
    const opposingEnkaRecord = existingEnkaHistory[agent.agentId] ?? null
    const opposingEnkaIsNewer = Boolean(
      opposingEnkaRecord
      && existingHistory
      && parseHistoryTimestamp(opposingEnkaRecord) > parseHistoryTimestamp(existingHistory),
    )
    const historyEntryChanged = !sameValue(
      materialAccountSnapshotHistoryRecord(existingHistory),
      materialAccountSnapshotHistoryRecord(desiredHistoryRecord),
    ) || opposingEnkaIsNewer
    if (historyEntryChanged) {
      nextHistoryByAgent[agent.agentId] = {
        ...desiredHistoryRecord,
        firstImportedAt: existingHistory?.firstImportedAt ?? importedAt,
        lastImportedAt: importedAt,
      }
      changedHistoryAgentIds.push(agent.agentId)
    }

    if (agent.teammateOnly) {
      const teammateChanges = buildTeammateOnlyChanges(existingHistory, nextHistorySnapshot, driveResult)
      if (!teammateChanges.length && historyEntryChanged) {
        teammateChanges.push({
          field: "teammateHistory",
          label: "队友资料",
          before: existingHistory ? "旧资料" : "未导入",
          after: "已同步",
        })
      }
      agentPreviews.push({
        agentId: agent.agentId,
        agentGameId: agent.agentGameId,
        agentName: agent.agentName,
        teammateOnly: true,
        changes: teammateChanges,
        hasChanges: teammateChanges.length > 0 || historyEntryChanged,
        wEngine: agent.wEngine,
        potentialLevel: null,
        cinemaLevel: agent.cinemaLevel,
        coreSkillLevel: agent.coreSkillLevel,
        agentLevel: agent.agentLevel,
        skillLevels: agent.skillLevels,
        equippedSlotCount: driveResult?.hasUsableLoadout ? Object.keys(driveResult.driveDiscIdsBySlot).length : 0,
      })
      continue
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
      teammateOnly: false,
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
    || provenanceAttached
    || !sameValue(
      ownerDiscs.map(d => ({ id: d.id, equippedBy: d.equippedBy })),
      currentOwnerDiscs.map(d => ({ id: d.id, equippedBy: d.equippedBy })),
    )
  const changedLoadouts = !sameValue(ownerLoadouts, [...loadoutById.values()])
  const changedAgents = Object.keys(updatedBuildByAgent).length > 0
  const changedHistory = changedHistoryAgentIds.length > 0
  const hasChanges = changedDiscs || changedLoadouts || changedAgents || changedHistory

  const nextAccountSnapshotImportState = changedHistory
    ? (() => {
        const prevState = normalizeAccountSnapshotImportState(store ?? normalizedStore)
        return {
          ...prevState,
          byOwner: {
            ...prevState.byOwner,
            [targetOwnerId]: {
              ...(prevState.byOwner?.[targetOwnerId] ?? {}),
              history: {
                version: 1,
                byAgent: nextHistoryByAgent,
              },
            },
          },
        }
      })()
    : null

  const importRecord = {
    id: importId,
    type: "account-snapshot",
    ownerId: targetOwnerId,
    sourceName: mapped.source?.name ?? "external-snapshot",
    sourceKind: mapped.source?.kind ?? "exporter",
    sourceAccountUid: mapped.account?.uid ?? null,
    ...(mapped.exportedAt ? { exportedAt: mapped.exportedAt } : {}),
    importedAt,
    itemCount: shouldImportDriveDiscs ? mapped.mappedDriveDiscs.length : 0,
    agentCount: activeAgents.length,
    warnings,
    removeMissing: Boolean(removeMissing),
  }

  let nextStore = {
    ...clone(store ?? normalizedStore),
    ...nextStoreBeforeAgents,
    ...(nextAccountSnapshotImportState ? { accountSnapshotImportState: nextAccountSnapshotImportState } : {}),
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
  if (hasChanges && touchedDriveDiscIds.size > 0) {
    nextStore = recordNonEnkaBindingSessionChanges({
      storeBefore: normalizedStore,
      storeAfter: nextStore,
      ownerId: targetOwnerId,
      touchedDriveDiscIds: [...touchedDriveDiscIds],
    })
  }

  const allAffectedAgentIds = [...new Set([
    ...Object.keys(updatedBuildByAgent),
    ...changedHistoryAgentIds,
  ])]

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
    deletedLoadoutIds,
    reusedLoadoutIds: [...reusedEnkaLoadoutIds],
    affectedAgentIds: allAffectedAgentIds,
    mapped,
    preview: {
      format: mapped.format,
      version: mapped.version,
      source: mapped.source,
      account: mapped.account,
      uidMismatch,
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
        teammateOnly: Boolean(agent.teammateOnly),
      })),
      skippedAgents: mapped.skippedAgents,
      warnings,
      hasChanges,
    },
  }
}
