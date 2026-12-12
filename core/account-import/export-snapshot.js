import { enkaImportHistoryForOwner } from "../enka-import/import-plan.js"
import {
  agentGameId,
  buildDriveDiscEquipmentId,
  driveDiscSetGameId,
  propertyGameId,
  wEngineGameId,
} from "../game-id-mapping.js"
import { normalizeInventoryStore } from "../inventory-model.js"
import { readOwnerSelection } from "./agent-config-merge.js"
import {
  accountSnapshotImportHistoryForOwner,
  mergeTeammateImportHistories,
} from "./plan-import.js"
import {
  ACCOUNT_SNAPSHOT_FORMAT,
  ACCOUNT_SNAPSHOT_VERSION,
  SKILL_CATEGORY_KEYS,
} from "./schema.js"

function exportStat(stat, gameIdIndex) {
  const mappedPid = propertyGameId(gameIdIndex, stat?.stat)
  const fallbackPid = stat?.raw?.propertyId ?? stat?.propertyId
  const pid = mappedPid != null
    ? mappedPid
    : (fallbackPid != null && Number.isInteger(Number(fallbackPid)) && Number(fallbackPid) > 0 ? Number(fallbackPid) : null)
  return {
    ...(pid != null ? { propertyId: pid } : { stat: String(stat?.stat ?? "unknown") }),
    value: Number(stat?.value ?? 0),
    ...(Number.isInteger(stat?.rolls) && stat.rolls >= 1 && stat.rolls <= 6 ? { rolls: stat.rolls } : {}),
  }
}

function boundedInteger(value, min, max) {
  if (value == null || value === "") return null
  const num = Number(value)
  return Number.isInteger(num) && num >= min && num <= max ? num : null
}

function exportDriveDisc(disc, gameIdIndex) {
  const setGid = driveDiscSetGameId(gameIdIndex, disc?.setId)
  const equipmentId = setGid != null
    ? buildDriveDiscEquipmentId(setGid, disc?.rarity, disc?.partition)
    : null
  const instanceUid = disc?.provenance?.accountSnapshot?.instanceUid
    ?? disc?.provenance?.enkaZzz?.equipmentUid
    ?? null

  const entry = {
    id: String(disc.id),
    ...(instanceUid ? { uid: String(instanceUid) } : {}),
    ...(equipmentId != null ? { equipmentId } : {}),
    ...(setGid != null ? { setId: setGid } : { setId: String(disc.setId ?? "") }),
    slot: Number(disc.partition),
    rarity: String(disc.rarity ?? "S").toUpperCase(),
    level: Number(disc.level ?? 0),
    ...(disc.locked === true ? { locked: true } : { locked: false }),
    ...(typeof disc.trash === "boolean" ? { trash: disc.trash } : {}),
    mainStat: exportStat(disc.mainStat, gameIdIndex),
    subStats: (disc.subStats ?? []).map(stat => exportStat(stat, gameIdIndex)),
  }
  return entry
}

function resolveDriveDiscRefsFromSlots(rawBySlot, ownerDiscsById, claimedDiscIds) {
  if (!rawBySlot || typeof rawBySlot !== "object") return null
  const refs = {}
  for (const [rawSlot, discId] of Object.entries(rawBySlot)) {
    const slot = Number(rawSlot)
    if (!Number.isInteger(slot) || slot < 1 || slot > 6) continue
    const id = String(discId ?? "").trim()
    if (!id || claimedDiscIds.has(id)) continue
    const disc = ownerDiscsById.get(id)
    if (!disc || Number(disc.partition) !== slot) continue
    claimedDiscIds.add(id)
    refs[String(slot)] = id
  }
  return Object.keys(refs).length ? refs : null
}

function resolveAgentDriveDiscRefs(config, ownerLoadoutsById, ownerDiscsById, claimedDiscIds) {
  let rawBySlot = null
  if (config?.discMode === "loadout" && config?.selectedLoadoutId) {
    const loadout = ownerLoadoutsById.get(String(config.selectedLoadoutId))
    if (loadout?.driveDiscIdsBySlot) rawBySlot = loadout.driveDiscIdsBySlot
  }
  if (!rawBySlot) {
    rawBySlot = config?.manualDriveDiscIdsBySlot
      ?? config?.manualDriveDiscsBySlot
      ?? config?.driveDiscIdsBySlot
      ?? null
  }
  return resolveDriveDiscRefsFromSlots(rawBySlot, ownerDiscsById, claimedDiscIds)
}

function exportCoreSkillValue(rawValue) {
  if (rawValue == null || rawValue === "") return null
  if (typeof rawValue === "number" || /^\d+$/.test(String(rawValue).trim())) {
    const numeric = Number(rawValue)
    if (!Number.isInteger(numeric) || numeric < 0 || numeric > 6) return null
    return numeric === 0 ? "none" : String.fromCharCode(64 + numeric)
  }
  const text = String(rawValue).trim()
  if (text.toLowerCase() === "none") return "none"
  const upper = text.toUpperCase()
  return /^[A-F]$/.test(upper) ? upper : null
}

function exportHistoryAgentEntry(internalAgentId, record, {
  gameIdIndex,
  ownerLoadoutsById,
  ownerDiscsById,
  claimedDiscIds,
}) {
  const snapshot = record?.snapshot
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) return null

  const gid = agentGameId(gameIdIndex, internalAgentId)
  const level = snapshot.agentLevel != null && snapshot.agentLevel !== "" ? Number(snapshot.agentLevel) : null
  const mindscape = snapshot.cinemaLevel != null && snapshot.cinemaLevel !== "" ? Number(snapshot.cinemaLevel) : null
  const coreSkill = exportCoreSkillValue(snapshot.coreSkillLevel)

  const skills = {}
  for (const category of SKILL_CATEGORY_KEYS) {
    const value = Number(snapshot.skillLevels?.[category])
    if (Number.isInteger(value) && value >= 1 && value <= 16) {
      skills[category] = value
    }
  }

  const equipped = {}
  const wEngineId = String(snapshot.wEngine?.id ?? "").trim()
  if (wEngineId) {
    const wEngineGid = wEngineGameId(gameIdIndex, wEngineId)
    const engineLevel = snapshot.wEngine?.level != null && snapshot.wEngine?.level !== ""
      ? Number(snapshot.wEngine.level)
      : null
    const enginePhase = snapshot.wEngine?.modificationLevel != null && snapshot.wEngine?.modificationLevel !== ""
      ? Number(snapshot.wEngine.modificationLevel)
      : null
    equipped.wEngine = {
      wEngineId: wEngineGid ?? wEngineId,
      ...(Number.isInteger(engineLevel) && engineLevel >= 0 && engineLevel <= 60 ? { level: engineLevel } : {}),
      ...(Number.isInteger(enginePhase) && enginePhase >= 1 && enginePhase <= 5 ? { phase: enginePhase } : {}),
    }
  }

  const selectedLoadoutId = String(snapshot.selectedLoadoutId ?? "").trim()
  if (selectedLoadoutId) {
    const loadout = ownerLoadoutsById.get(selectedLoadoutId)
    if (loadout && String(loadout.agentId ?? "") === internalAgentId) {
      const refs = resolveDriveDiscRefsFromSlots(loadout.driveDiscIdsBySlot, ownerDiscsById, claimedDiscIds)
      if (refs) {
        equipped.driveDiscRefs = refs
      }
    }
  }

  const entry = {
    agentId: gid ?? internalAgentId,
    ...(Number.isInteger(level) && level >= 1 && level <= 60 ? { level } : {}),
    ...(Number.isInteger(mindscape) && mindscape >= 0 && mindscape <= 6 ? { mindscape } : {}),
    ...(coreSkill ? { coreSkill } : {}),
    ...(Object.keys(skills).length ? { skills } : {}),
    ...(Object.keys(equipped).length ? { equipped } : {}),
  }

  // Never emit a hollow agent entry containing only agentId.
  return Object.keys(entry).length > 1 ? entry : null
}

/**
 * Exports the current account's drive discs, configured playable agents, and
 * imported Class-A teammate records (teammate Buff catalog members) as a
 * game-numeric-ID `zzz-calculator-account-snapshot` v1 JSON document.
 */
export function createAccountSnapshotExport({
  store,
  buildSelection = null,
  catalog = null,
  ownerId = null,
  exportedAt = new Date().toISOString(),
  sourceVersion = null,
} = {}) {
  const gameIdIndex = catalog?.gameIdIndex ?? null
  const normalizedStore = normalizeInventoryStore(store, { gameIdIndex })
  const targetOwnerId = String(ownerId ?? normalizedStore.currentOwnerId ?? "default")
  const owner = normalizedStore.owners.find(item => item.id === targetOwnerId)
  if (!owner) {
    throw new Error(`无法导出未知账号 "${targetOwnerId}"。`)
  }

  const ownerDiscs = (normalizedStore.driveDiscs ?? [])
    .filter(item => String(item?.ownerId ?? "default") === targetOwnerId)
  const ownerDiscsById = new Map(ownerDiscs.map(disc => [String(disc.id), disc]))
  const ownerLoadoutsById = new Map(
    (normalizedStore.driveDiscLoadouts ?? [])
      .filter(item => String(item?.ownerId ?? "default") === targetOwnerId)
      .map(item => [String(item.id), item]),
  )

  const driveDiscs = ownerDiscs.map(disc => exportDriveDisc(disc, gameIdIndex))
  const ownerSelection = readOwnerSelection(buildSelection, targetOwnerId)
  const visibleAgents = Array.isArray(catalog?.displayAgents)
    ? catalog.displayAgents
    : Array.isArray(catalog?.agents)
      ? catalog.agents.filter(item => item?.hidden !== true)
      : []
  const catalogAgentsById = new Map((catalog?.agents ?? []).map(item => [String(item.id), item]))
  const visibleAgentIds = new Set(visibleAgents.map(item => String(item.id)))
  const rawTeammates = Array.isArray(catalog?.displayTeammateCombatBuffGroups)
    ? catalog.displayTeammateCombatBuffGroups
    : Array.isArray(catalog?.teammateCombatBuffGroups)
      ? catalog.teammateCombatBuffGroups.filter(item => item?.hidden !== true)
      : Array.isArray(catalog?.combatBuffs?.teammates)
        ? catalog.combatBuffs.teammates.filter(item => item?.hidden !== true)
        : null
  const allowedHistoryAgentIds = rawTeammates
    ? new Set([...visibleAgentIds, ...rawTeammates.map(item => String(item.id))])
    : (visibleAgentIds.size ? visibleAgentIds : null)

  const claimedDiscIds = new Set()
  const exportedAgentIds = new Set()
  const agents = []

  // Pass 1: Configured playable agents (priority for drive disc ownership)
  for (const [internalAgentId, config] of Object.entries(ownerSelection.byAgent ?? {})) {
    if (!config || typeof config !== "object") continue
    const gid = agentGameId(gameIdIndex, internalAgentId)
    const agentCatalogItem = catalogAgentsById.get(internalAgentId) ?? null
    const rawSkills = config.skillLevels
      ?? config.skillLevelsByCategory
      ?? config.damage?.skillLevelsByCategory
      ?? {}
    const skills = {}
    for (const category of SKILL_CATEGORY_KEYS) {
      const value = boundedInteger(rawSkills?.[category], 1, 16)
      if (value != null) {
        skills[category] = value
      }
    }

    const wEngineInternalId = String(config.wEngineId ?? "").trim()
    const wEngineGid = wEngineInternalId ? wEngineGameId(gameIdIndex, wEngineInternalId) : null
    const equipped = {}
    if (wEngineInternalId) {
      const engineLevel = boundedInteger(config.wEngineLevel, 0, 60)
      const enginePhase = boundedInteger(config.wEngineModificationLevel, 1, 5)
      equipped.wEngine = {
        wEngineId: wEngineGid ?? wEngineInternalId,
        ...(engineLevel != null ? { level: engineLevel } : {}),
        ...(enginePhase != null ? { phase: enginePhase } : {}),
      }
    }

    const refs = resolveAgentDriveDiscRefs(config, ownerLoadoutsById, ownerDiscsById, claimedDiscIds)
    if (refs) {
      equipped.driveDiscRefs = refs
    }

    const level = boundedInteger(config.agentLevel, 1, 60)
    const mindscape = boundedInteger(config.cinemaLevel, 0, 6)
    const coreSkill = exportCoreSkillValue(config.coreSkillLevel)
    const potential = agentCatalogItem?.potentialVision
      ? boundedInteger(config.potentialLevel, 0, 6)
      : null
    const entry = {
      agentId: gid ?? internalAgentId,
      ...(level != null ? { level } : {}),
      ...(mindscape != null ? { mindscape } : {}),
      ...(coreSkill ? { coreSkill } : {}),
      ...(potential != null ? { potential } : {}),
      ...(Object.keys(skills).length ? { skills } : {}),
      ...(Object.keys(equipped).length ? { equipped } : {}),
    }
    if (Object.keys(entry).length <= 1) continue
    exportedAgentIds.add(internalAgentId)
    agents.push(entry)
  }

  // Pass 2: Imported Class-A teammates (and imported playable agents without build configs yet)
  const mergedHistory = mergeTeammateImportHistories(
    enkaImportHistoryForOwner(normalizedStore, targetOwnerId).byAgent,
    accountSnapshotImportHistoryForOwner(normalizedStore, targetOwnerId).byAgent,
  )
  for (const internalAgentId of Object.keys(mergedHistory).sort()) {
    if (exportedAgentIds.has(internalAgentId)) continue
    if (allowedHistoryAgentIds && !allowedHistoryAgentIds.has(internalAgentId)) continue
    const record = mergedHistory[internalAgentId]
    if (record?.completeness !== "full") continue
    const entry = exportHistoryAgentEntry(internalAgentId, record, {
      gameIdIndex,
      ownerLoadoutsById,
      ownerDiscsById,
      claimedDiscIds,
    })
    if (!entry) continue
    exportedAgentIds.add(internalAgentId)
    agents.push(entry)
  }

  let accountUid = String(normalizedStore.enkaImportState?.byOwner?.[targetOwnerId]?.binding?.uid ?? "").trim() || null
  if (!accountUid) {
    const ownerImports = (normalizedStore.imports ?? [])
      .filter(record => String(record?.ownerId ?? "default") === targetOwnerId)
    for (let i = ownerImports.length - 1; i >= 0; i -= 1) {
      const candidate = String(ownerImports[i]?.sourceAccountUid ?? "").trim()
      if (candidate) {
        accountUid = candidate
        break
      }
    }
  }
  if (!accountUid) {
    const discUids = new Set(
      ownerDiscs
        .map(disc => String(disc?.provenance?.accountSnapshot?.accountUid ?? "").trim())
        .filter(Boolean),
    )
    if (discUids.size === 1) {
      accountUid = [...discUids][0]
    }
  }
  return {
    format: ACCOUNT_SNAPSHOT_FORMAT,
    version: ACCOUNT_SNAPSHOT_VERSION,
    exportedAt,
    source: {
      name: "zzz-calculator",
      ...(sourceVersion ? { version: sourceVersion } : {}),
      kind: "calculator-export",
    },
    account: {
      ...(accountUid ? { uid: accountUid } : {}),
      label: owner.label,
    },
    skillLevelMode: "effective",
    driveDiscs,
    agents,
  }
}
