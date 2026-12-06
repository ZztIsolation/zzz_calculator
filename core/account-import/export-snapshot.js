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
  ACCOUNT_SNAPSHOT_FORMAT,
  ACCOUNT_SNAPSHOT_VERSION,
  SKILL_CATEGORY_KEYS,
} from "./schema.js"

function exportStat(stat, gameIdIndex) {
  const pid = propertyGameId(gameIdIndex, stat?.stat)
  return {
    ...(pid != null ? { propertyId: pid } : { stat: String(stat?.stat ?? "unknown") }),
    value: Number(stat?.value ?? 0),
    ...(Number.isInteger(stat?.rolls) && stat.rolls >= 1 && stat.rolls <= 6 ? { rolls: stat.rolls } : {}),
  }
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

function resolveAgentDriveDiscRefs(config, ownerLoadoutsById, ownerDiscIds) {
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
  if (!rawBySlot || typeof rawBySlot !== "object") return null
  const refs = {}
  for (const [slot, discId] of Object.entries(rawBySlot)) {
    const id = String(discId ?? "").trim()
    if (!id || !ownerDiscIds.has(id)) continue
    refs[String(slot)] = id
  }
  return Object.keys(refs).length ? refs : null
}

/**
 * Exports the current account's drive discs and configured agents as a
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
  const ownerDiscIds = new Set(ownerDiscs.map(item => String(item.id)))
  const ownerLoadoutsById = new Map(
    (normalizedStore.driveDiscLoadouts ?? [])
      .filter(item => String(item?.ownerId ?? "default") === targetOwnerId)
      .map(item => [String(item.id), item]),
  )

  const driveDiscs = ownerDiscs.map(disc => exportDriveDisc(disc, gameIdIndex))
  const ownerSelection = readOwnerSelection(buildSelection, targetOwnerId)
  const catalogAgentsById = new Map((catalog?.agents ?? []).map(item => [String(item.id), item]))
  const claimedDiscIds = new Set()
  const agents = []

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
      const value = Number(rawSkills?.[category])
      if (Number.isInteger(value) && value >= 1 && value <= 16) {
        skills[category] = value
      }
    }

    const wEngineInternalId = String(config.wEngineId ?? "").trim()
    const wEngineGid = wEngineInternalId ? wEngineGameId(gameIdIndex, wEngineInternalId) : null
    const equipped = {}
    if (wEngineInternalId) {
      equipped.wEngine = {
        wEngineId: wEngineGid ?? wEngineInternalId,
        ...(Number.isInteger(Number(config.wEngineLevel)) ? { level: Number(config.wEngineLevel) } : {}),
        ...(Number.isInteger(Number(config.wEngineModificationLevel))
          ? { modification: Number(config.wEngineModificationLevel) }
          : {}),
      }
    }

    const candidateRefs = resolveAgentDriveDiscRefs(config, ownerLoadoutsById, ownerDiscIds)
    if (candidateRefs) {
      const nonConflictingRefs = {}
      for (const [slot, discId] of Object.entries(candidateRefs)) {
        if (claimedDiscIds.has(discId)) continue
        claimedDiscIds.add(discId)
        nonConflictingRefs[slot] = discId
      }
      if (Object.keys(nonConflictingRefs).length) {
        equipped.driveDiscRefs = nonConflictingRefs
      }
    }

    const hasPotential = Boolean(agentCatalogItem?.potentialVision)
      && config.potentialLevel != null
      && Number.isInteger(Number(config.potentialLevel))
    const entry = {
      agentId: gid ?? internalAgentId,
      ...(Number.isInteger(Number(config.agentLevel)) ? { level: Number(config.agentLevel) } : {}),
      ...(Number.isInteger(Number(config.cinemaLevel)) ? { mindscape: Number(config.cinemaLevel) } : {}),
      ...(config.coreSkillLevel != null && config.coreSkillLevel !== ""
        ? { coreSkill: String(config.coreSkillLevel) }
        : {}),
      ...(hasPotential ? { potential: Number(config.potentialLevel) } : {}),
      ...(Object.keys(skills).length ? { skills } : {}),
      ...(Object.keys(equipped).length ? { equipped } : {}),
    }
    agents.push(entry)
  }

  const bindingUid = normalizedStore.enkaImportState?.byOwner?.[targetOwnerId]?.binding?.uid ?? null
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
      ...(bindingUid ? { uid: String(bindingUid) } : {}),
      label: owner.label,
    },
    skillLevelMode: "effective",
    driveDiscs,
    agents,
  }
}
