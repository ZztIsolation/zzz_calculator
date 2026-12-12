import { DRIVE_DISC_RARITIES, PROPERTY_MAPPINGS } from "./enka-import/constants.js"
import { ENKA_TEAMMATE_IDS } from "./enka-import/teammate-identities.js"

export const GAME_SET_ID_PREFIX = "game-set-"

const DEFAULT_PROPERTY_LABELS = Object.freeze({
  "11102": "生命值百分比",
  "11103": "生命值",
  "12102": "攻击力百分比",
  "12103": "攻击力",
  "12202": "冲击力",
  "13102": "防御力百分比",
  "13103": "防御力",
  "20103": "暴击率",
  "21103": "暴击伤害",
  "23103": "穿透率",
  "23203": "穿透值",
  "30502": "能量自动回复",
  "31203": "异常精通",
  "31402": "异常掌控",
  "31503": "物理伤害加成",
  "31603": "火属性伤害加成",
  "31703": "冰属性伤害加成",
  "31803": "电属性伤害加成",
  "31903": "以太伤害加成",
  "32303": "风属性伤害加成",
})

export const DRIVE_DISC_RARITY_BY_LABEL = Object.freeze({
  S: { digit: 4, label: "S", maxLevel: 15, levelScale: 0.2 },
  A: { digit: 3, label: "A", maxLevel: 12, levelScale: 0.25 },
  B: { digit: 2, label: "B", maxLevel: 9, levelScale: 0.3 },
})

export function parsePositiveGameId(value) {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value > 0 ? value : null
  }
  const text = String(value ?? "").trim()
  if (!/^\d+$/.test(text)) return null
  const numeric = Number(text)
  return Number.isSafeInteger(numeric) && numeric > 0 ? numeric : null
}

export function normalizeUnknownGameSetId(setGameId) {
  const numeric = parsePositiveGameId(setGameId)
  return numeric == null ? "" : `${GAME_SET_ID_PREFIX}${numeric}`
}

export function parseUnknownGameSetId(setId) {
  const text = String(setId ?? "").trim()
  if (!text.startsWith(GAME_SET_ID_PREFIX)) return null
  return parsePositiveGameId(text.slice(GAME_SET_ID_PREFIX.length))
}

export function parseDriveDiscEquipmentId(rawEquipmentId) {
  const equipmentId = parsePositiveGameId(rawEquipmentId)
  if (equipmentId == null || equipmentId < 10000) return null
  const slot = equipmentId % 10
  const rarityDigit = Math.floor(equipmentId / 10) % 10
  const setGameId = Math.floor(equipmentId / 100) * 100
  const rarityInfo = DRIVE_DISC_RARITIES[rarityDigit]
  if (slot < 1 || slot > 6 || !rarityInfo || setGameId <= 0) return null
  return {
    equipmentId,
    setGameId,
    slot,
    rarity: rarityInfo.label,
    maxLevel: rarityInfo.maxLevel,
    levelScale: rarityInfo.levelScale,
  }
}

export function buildDriveDiscEquipmentId(setGameId, rarity, slot) {
  const numericSetId = parsePositiveGameId(setGameId)
  const rarityInfo = DRIVE_DISC_RARITY_BY_LABEL[String(rarity ?? "").trim().toUpperCase()]
  const numericSlot = Number(slot)
  if (numericSetId == null || !rarityInfo || !Number.isInteger(numericSlot) || numericSlot < 1 || numericSlot > 6) {
    return null
  }
  if (numericSetId % 100 !== 0) return null
  return numericSetId + rarityInfo.digit * 10 + numericSlot
}

function localizedName(item) {
  if (typeof item === "string") return item.trim()
  if (!item || typeof item !== "object") return ""
  return String(item.zhCN ?? item.zhCn ?? item.en ?? "").trim()
}

function normalizedEntries(record = {}) {
  const output = {}
  for (const [rawKey, entry] of Object.entries(record ?? {})) {
    const gameId = parsePositiveGameId(rawKey)
    if (gameId == null) continue
    if (typeof entry === "string") {
      const id = entry.trim()
      if (id) output[String(gameId)] = { id, name: "" }
      continue
    }
    const id = String(entry?.id ?? "").trim()
    if (!id) continue
    output[String(gameId)] = {
      id,
      name: String(entry?.name ?? "").trim(),
    }
  }
  return output
}

function normalizedProperties(record = {}) {
  const output = {}
  for (const [rawKey, fallback] of Object.entries(PROPERTY_MAPPINGS)) {
    const entry = record?.[rawKey]
    output[rawKey] = {
      stat: String(entry?.stat ?? fallback.stat),
      mode: String(entry?.mode ?? fallback.mode),
      label: String(entry?.label ?? DEFAULT_PROPERTY_LABELS[rawKey] ?? fallback.stat),
    }
  }
  for (const [rawKey, entry] of Object.entries(record ?? {})) {
    if (Object.prototype.hasOwnProperty.call(output, rawKey)) continue
    const gameId = parsePositiveGameId(rawKey)
    const stat = String(entry?.stat ?? "").trim()
    const mode = String(entry?.mode ?? "").trim()
    if (gameId == null || !stat || !mode) continue
    output[String(gameId)] = {
      stat,
      mode,
      label: String(entry?.label ?? stat),
    }
  }
  return output
}

export function compactGameIdMapping(enkaMapping, { teammateIds = ENKA_TEAMMATE_IDS, catalog = null } = {}) {
  if (!enkaMapping || typeof enkaMapping !== "object") return null
  const teammateNameById = new Map(
    (catalog?.teammateCombatBuffGroups ?? []).map(group => [String(group?.id ?? ""), localizedName(group?.name)]),
  )
  const teammates = {}
  for (const [rawKey, internalId] of Object.entries(enkaMapping.teammates ?? teammateIds ?? {})) {
    const gameId = parsePositiveGameId(rawKey)
    const id = typeof internalId === "string" ? internalId.trim() : String(internalId?.id ?? "").trim()
    if (gameId == null || !id) continue
    const explicitName = typeof internalId === "object" ? String(internalId?.name ?? "").trim() : ""
    teammates[String(gameId)] = {
      id,
      name: explicitName || teammateNameById.get(id) || "",
    }
  }

  return {
    version: 1,
    source: enkaMapping.source ? { ...enkaMapping.source } : null,
    agents: normalizedEntries(enkaMapping.agents),
    teammates,
    wEngines: normalizedEntries(enkaMapping.wEngines),
    driveDiscSuits: normalizedEntries(enkaMapping.driveDiscSuits),
    properties: normalizedProperties(enkaMapping.properties),
  }
}

export function buildGameIdIndex(gameIdMapping = null, catalog = null) {
  const agentByGameId = new Map()
  const agentGameIdById = new Map()
  const teammateByGameId = new Map()
  const teammateGameIdById = new Map()
  const wEngineByGameId = new Map()
  const wEngineGameIdById = new Map()
  const setByGameId = new Map()
  const setGameIdById = new Map()
  const propertyByGameId = new Map()
  const propertyGameIdByStat = new Map()

  const catalogAgentsById = new Map((catalog?.agents ?? []).map(item => [String(item?.id ?? ""), item]))
  const catalogWEnginesById = new Map((catalog?.wEngines ?? []).map(item => [String(item?.id ?? ""), item]))
  const catalogSetsById = new Map((catalog?.driveDiscSets ?? []).map(item => [String(item?.id ?? ""), item]))
  const catalogTeammatesById = new Map((catalog?.teammateCombatBuffGroups ?? []).map(item => [String(item?.id ?? ""), item]))

  const addPairs = (entries, byGameId, gameIdById, catalogMap) => {
    for (const [rawGameId, entry] of Object.entries(entries ?? {})) {
      const gameId = parsePositiveGameId(rawGameId)
      const id = typeof entry === "string" ? entry.trim() : String(entry?.id ?? "").trim()
      if (gameId == null || !id) continue
      const catalogItem = catalogMap.get(id) ?? null
      const nameObj = catalogItem?.name && typeof catalogItem.name === "object"
        ? { ...catalogItem.name }
        : (entry?.name ? { zhCN: String(entry.name) } : null)
      const name = localizedName(nameObj) || String(entry?.name ?? "").trim() || id
      const record = { gameId, id, name, canonicalName: nameObj }
      byGameId.set(gameId, record)
      if (!gameIdById.has(id)) gameIdById.set(id, gameId)
    }
  }

  addPairs(gameIdMapping?.agents, agentByGameId, agentGameIdById, catalogAgentsById)
  addPairs(gameIdMapping?.teammates ?? ENKA_TEAMMATE_IDS, teammateByGameId, teammateGameIdById, catalogTeammatesById)
  addPairs(gameIdMapping?.wEngines, wEngineByGameId, wEngineGameIdById, catalogWEnginesById)
  addPairs(gameIdMapping?.driveDiscSuits, setByGameId, setGameIdById, catalogSetsById)

  const properties = normalizedProperties(gameIdMapping?.properties)
  for (const [rawPropertyId, entry] of Object.entries(properties)) {
    const propertyId = parsePositiveGameId(rawPropertyId)
    if (propertyId == null) continue
    const record = { propertyId, stat: entry.stat, mode: entry.mode, label: entry.label }
    propertyByGameId.set(propertyId, record)
    if (!propertyGameIdByStat.has(entry.stat)) propertyGameIdByStat.set(entry.stat, propertyId)
  }

  return {
    agentByGameId,
    agentGameIdById,
    teammateByGameId,
    teammateGameIdById,
    wEngineByGameId,
    wEngineGameIdById,
    setByGameId,
    setGameIdById,
    propertyByGameId,
    propertyGameIdByStat,
  }
}

export function resolveAgentByGameId(gameIdIndex, rawAgentId) {
  const gameId = parsePositiveGameId(rawAgentId)
  if (gameId == null || !gameIdIndex) return null
  return gameIdIndex.agentByGameId?.get(gameId) ?? null
}

export function resolveTeammateByGameId(gameIdIndex, rawAgentId) {
  const gameId = parsePositiveGameId(rawAgentId)
  if (gameId == null || !gameIdIndex) return null
  return gameIdIndex.teammateByGameId?.get(gameId) ?? null
}

export function resolveWEngineByGameId(gameIdIndex, rawWEngineId) {
  const gameId = parsePositiveGameId(rawWEngineId)
  if (gameId == null || !gameIdIndex) return null
  return gameIdIndex.wEngineByGameId?.get(gameId) ?? null
}

export function resolveDriveDiscSetByGameId(gameIdIndex, rawSetId) {
  const gameId = parsePositiveGameId(rawSetId)
  if (gameId == null || !gameIdIndex) return null
  return gameIdIndex.setByGameId?.get(gameId) ?? null
}

export function resolveDriveDiscEquipment(gameIdIndex, rawEquipmentId) {
  const parsed = parseDriveDiscEquipmentId(rawEquipmentId)
  if (!parsed) return null
  const knownSet = resolveDriveDiscSetByGameId(gameIdIndex, parsed.setGameId)
  return {
    ...parsed,
    known: Boolean(knownSet),
    setId: knownSet?.id ?? normalizeUnknownGameSetId(parsed.setGameId),
    setName: knownSet?.name ?? `套装 #${parsed.setGameId}`,
    canonicalSetName: knownSet?.canonicalName ?? null,
  }
}

export function resolvePropertyByGameId(gameIdIndex, rawPropertyId) {
  const propertyId = parsePositiveGameId(rawPropertyId)
  if (propertyId == null) return null
  const fromIndex = gameIdIndex?.propertyByGameId?.get(propertyId)
  if (fromIndex) return fromIndex
  const fallback = PROPERTY_MAPPINGS[String(propertyId)]
  if (!fallback) return null
  return {
    propertyId,
    stat: fallback.stat,
    mode: fallback.mode,
    label: DEFAULT_PROPERTY_LABELS[String(propertyId)] ?? fallback.stat,
  }
}

export function driveDiscSetGameId(gameIdIndex, internalSetId) {
  const text = String(internalSetId ?? "").trim()
  if (!text) return null
  const fromUnknown = parseUnknownGameSetId(text)
  if (fromUnknown != null) return fromUnknown
  const directNumeric = parsePositiveGameId(text)
  if (directNumeric != null) return directNumeric
  return gameIdIndex?.setGameIdById?.get(text) ?? null
}

export function agentGameId(gameIdIndex, internalAgentId) {
  const text = String(internalAgentId ?? "").trim()
  if (!text) return null
  const directNumeric = parsePositiveGameId(text)
  if (directNumeric != null) return directNumeric
  return gameIdIndex?.agentGameIdById?.get(text) ?? gameIdIndex?.teammateGameIdById?.get(text) ?? null
}

export function wEngineGameId(gameIdIndex, internalWEngineId) {
  const text = String(internalWEngineId ?? "").trim()
  if (!text) return null
  const directNumeric = parsePositiveGameId(text)
  if (directNumeric != null) return directNumeric
  return gameIdIndex?.wEngineGameIdById?.get(text) ?? null
}

export function propertyGameId(gameIdIndex, statKey) {
  const text = String(statKey ?? "").trim()
  if (!text) return null
  const fromIndex = gameIdIndex?.propertyGameIdByStat?.get(text)
  if (fromIndex != null) return fromIndex
  for (const [key, entry] of Object.entries(PROPERTY_MAPPINGS)) {
    if (entry.stat === text) return Number(key)
  }
  return null
}
