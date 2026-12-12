import { CORE_SKILL_LEVELS } from "../enka-import/constants.js"
import { cinemaSkillBonus } from "../enka-import/parse-enka.js"
import {
  DRIVE_DISC_RARITY_BY_LABEL,
  parseDriveDiscEquipmentId,
  parsePositiveGameId,
  resolvePropertyByGameId,
} from "../game-id-mapping.js"

export const ACCOUNT_SNAPSHOT_FORMAT = "zzz-calculator-account-snapshot"
export const ACCOUNT_SNAPSHOT_VERSION = 1

export const SKILL_CATEGORY_KEYS = Object.freeze(["basic", "dodge", "assist", "special", "chain"])
export const VALID_SKILL_LEVEL_MODES = Object.freeze(["base", "effective"])

const DEFAULT_S_RANK_SUBSTAT_STEP = Object.freeze({
  hpFlat: 112,
  atkFlat: 19,
  defFlat: 15,
  hpPct: 3,
  atkPct: 3,
  defPct: 4.8,
  critRate: 2.4,
  critDmg: 4.8,
  anomalyProficiency: 9,
  penFlat: 9,
})

const STAT_MODE_BY_KEY = Object.freeze({
  hpFlat: "flat",
  atkFlat: "flat",
  defFlat: "flat",
  hpPct: "pct",
  atkPct: "pct",
  defPct: "pct",
  critRate: "pct",
  critDmg: "pct",
  anomalyProficiency: "flat",
  anomalyMastery: "pct",
  impact: "pct",
  energyRegen: "pct",
  penFlat: "flat",
  penRatio: "pct",
  physicalDmg: "pct",
  fireDmg: "pct",
  iceDmg: "pct",
  electricDmg: "pct",
  etherDmg: "pct",
  windDmg: "pct",
})

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
}

function assertPlainObject(value, context) {
  if (!isPlainObject(value)) {
    throw new Error(`${context} 必须是对象。`)
  }
}

function rounded(value) {
  return Number(Number(value).toFixed(5))
}

function boundedInteger(value, min, max) {
  const numeric = Number(value)
  return Number.isInteger(numeric) && numeric >= min && numeric <= max ? numeric : null
}

export function isAccountSnapshotPayload(input) {
  return isPlainObject(input) && input.format === ACCOUNT_SNAPSHOT_FORMAT
}

function normalizeSource(rawSource) {
  if (typeof rawSource === "string") {
    const name = rawSource.trim()
    return { name: name || "external-snapshot", version: null, kind: "exporter" }
  }
  if (isPlainObject(rawSource)) {
    return {
      name: String(rawSource.name ?? "").trim() || "external-snapshot",
      version: rawSource.version != null ? String(rawSource.version).trim() || null : null,
      kind: String(rawSource.kind ?? "").trim() || "exporter",
    }
  }
  return { name: "external-snapshot", version: null, kind: "exporter" }
}

function normalizeAccountMeta(rawAccount) {
  if (!isPlainObject(rawAccount)) return { uid: null, server: null, label: null }
  const uid = rawAccount.uid != null ? String(rawAccount.uid).trim() || null : null
  const server = rawAccount.server != null ? String(rawAccount.server).trim() || null : null
  const label = rawAccount.label != null ? String(rawAccount.label).trim() || null : null
  return { uid, server, label }
}

function parseSkillLevelMode(rawMode, context, fallback = "base") {
  if (rawMode == null || rawMode === "") return fallback
  const mode = String(rawMode).trim()
  if (!VALID_SKILL_LEVEL_MODES.includes(mode)) {
    throw new Error(`${context} 仅支持 "base" 或 "effective"，收到 "${mode}"。`)
  }
  return mode
}

function parseCoreSkill(rawValue, context, warnings) {
  if (rawValue == null || rawValue === "") return null
  if (typeof rawValue === "number" || /^\d+$/.test(String(rawValue).trim())) {
    const index = boundedInteger(rawValue, 0, CORE_SKILL_LEVELS.length)
    if (index == null) {
      warnings.push(`${context} 核心技等级 "${rawValue}" 越界，保留原值。`)
      return null
    }
    return index === 0 ? "none" : CORE_SKILL_LEVELS[index - 1]
  }
  const text = String(rawValue).trim()
  if (text.toLowerCase() === "none") return "none"
  const upper = text.toUpperCase()
  if (CORE_SKILL_LEVELS.includes(upper)) return upper
  warnings.push(`${context} 核心技等级 "${rawValue}" 无效，保留原值。`)
  return null
}

function parseStatEntry(rawStat, context, { rarity, isSubStat, gameIdIndex, subStatSteps, warnings }) {
  assertPlainObject(rawStat, context)
  const rawPropertyId = rawStat.propertyId != null ? parsePositiveGameId(rawStat.propertyId) : null
  if (rawStat.propertyId != null && rawPropertyId == null) {
    throw new Error(`${context}.propertyId "${rawStat.propertyId}" 必须为正整数。`)
  }
  const property = rawPropertyId != null ? resolvePropertyByGameId(gameIdIndex, rawPropertyId) : null
  const explicitStat = String(rawStat.stat ?? "").trim()
  const stat = explicitStat || property?.stat || (rawPropertyId != null ? "unknown" : "")
  if (!stat) {
    throw new Error(`${context} 必须提供 propertyId 或 stat。`)
  }

  let rolls = null
  if (rawStat.rolls != null && rawStat.rolls !== "") {
    rolls = boundedInteger(rawStat.rolls, 1, 6)
    if (rolls == null) {
      throw new Error(`${context}.rolls 必须为 1 到 6 的整数。`)
    }
  }

  let value = rawStat.value != null && rawStat.value !== "" ? Number(rawStat.value) : null
  if (value != null && !Number.isFinite(value)) {
    throw new Error(`${context}.value 必须为有效数字。`)
  }
  if (value == null) {
    if (isSubStat && rolls != null && rarity === "S" && Number.isFinite(Number(subStatSteps[stat]))) {
      value = rounded(Number(subStatSteps[stat]) * rolls)
    } else {
      throw new Error(`${context}.value 缺失（仅 S 级驱动盘已知副词条支持仅凭 rolls 自动推算）。`)
    }
  } else {
    value = rounded(value)
  }

  if (stat === "unknown") {
    warnings.push(`${context} 使用了未知词条 PropertyId ${rawPropertyId}，已保留原始数据但不参与属性计算。`)
    return {
      stat: "unknown",
      value,
      mode: "unknown",
      label: String(rawStat.label ?? "").trim() || `PropertyId ${rawPropertyId}`,
      rawValue: rawStat.value ?? null,
      raw: {
        propertyId: String(rawPropertyId),
        ...(rolls != null ? { rolls } : {}),
        propertyValue: value,
      },
    }
  }

  const mode = String(rawStat.mode ?? property?.mode ?? STAT_MODE_BY_KEY[stat] ?? "").trim() || "flat"
  const label = String(rawStat.label ?? property?.label ?? stat).trim()
  return {
    stat,
    value,
    mode,
    label,
    ...(rawPropertyId != null ? { propertyId: rawPropertyId } : {}),
    ...(rolls != null ? { rolls } : {}),
  }
}

function parseDriveDisc(rawItem, index, { gameIdIndex, subStatSteps, warnings }) {
  const context = `driveDiscs[${index}]`
  assertPlainObject(rawItem, context)
  const id = String(rawItem.id ?? "").trim()
  if (!id) throw new Error(`${context}.id 不能为空。`)
  const uid = rawItem.uid != null && String(rawItem.uid).trim() !== ""
    ? String(rawItem.uid).trim()
    : null

  let parsedEquip = null
  if (rawItem.equipmentId != null && String(rawItem.equipmentId).trim() !== "") {
    parsedEquip = parseDriveDiscEquipmentId(rawItem.equipmentId)
    if (!parsedEquip) {
      throw new Error(`${context}.equipmentId "${rawItem.equipmentId}" 不是有效的 5 位游戏驱动盘装备 ID。`)
    }
  }

  const rawSetId = rawItem.setId != null && String(rawItem.setId).trim() !== ""
    ? String(rawItem.setId).trim()
    : null
  const numericSetId = rawSetId != null ? parsePositiveGameId(rawSetId) : null
  if (parsedEquip && numericSetId != null && numericSetId !== parsedEquip.setGameId) {
    throw new Error(`${context}.setId (${numericSetId}) 与 equipmentId 推导的套装 (${parsedEquip.setGameId}) 不一致。`)
  }
  const setGameId = parsedEquip?.setGameId ?? numericSetId
  const internalSetId = rawSetId && numericSetId == null ? rawSetId : null
  const setName = String(rawItem.setName ?? "").trim()
  if (setGameId == null && !internalSetId && !setName) {
    throw new Error(`${context} 必须提供 equipmentId、setId 或 setName。`)
  }

  const rawSlot = rawItem.slot ?? rawItem.partition
  const slot = rawSlot != null && rawSlot !== "" ? boundedInteger(rawSlot, 1, 6) : parsedEquip?.slot ?? null
  if (slot == null) {
    throw new Error(`${context}.slot 必须为 1 到 6 的整数。`)
  }
  if (parsedEquip && slot !== parsedEquip.slot) {
    throw new Error(`${context}.slot (${slot}) 与 equipmentId 推导的槽位 (${parsedEquip.slot}) 不一致。`)
  }

  const rawRarity = rawItem.rarity != null && String(rawItem.rarity).trim() !== ""
    ? String(rawItem.rarity).trim().toUpperCase()
    : parsedEquip?.rarity ?? ""
  const rarityInfo = DRIVE_DISC_RARITY_BY_LABEL[rawRarity]
  if (!rarityInfo) {
    throw new Error(`${context}.rarity 必须为 S、A 或 B。`)
  }
  if (parsedEquip && rawRarity !== parsedEquip.rarity) {
    throw new Error(`${context}.rarity (${rawRarity}) 与 equipmentId 推导的稀有度 (${parsedEquip.rarity}) 不一致。`)
  }

  const maxLevel = rawItem.maxLevel != null && rawItem.maxLevel !== ""
    ? boundedInteger(rawItem.maxLevel, 0, 15)
    : rarityInfo.maxLevel
  if (maxLevel == null) {
    throw new Error(`${context}.maxLevel 必须为 0 到 15 的整数。`)
  }
  const level = boundedInteger(rawItem.level, 0, maxLevel)
  if (level == null) {
    throw new Error(`${context}.level 必须为 0 到 ${maxLevel} 的整数。`)
  }

  if (!Array.isArray(rawItem.subStats)) {
    throw new Error(`${context}.subStats 必须是数组。`)
  }
  if (rawItem.subStats.length > 4) {
    throw new Error(`${context}.subStats 最多包含 4 条副词条。`)
  }

  const mainStat = parseStatEntry(rawItem.mainStat, `${context}.mainStat`, {
    rarity: rawRarity,
    isSubStat: false,
    gameIdIndex,
    subStatSteps,
    warnings,
  })
  const subStats = rawItem.subStats.map((stat, statIndex) => parseStatEntry(
    stat,
    `${context}.subStats[${statIndex}]`,
    { rarity: rawRarity, isSubStat: true, gameIdIndex, subStatSteps, warnings },
  ))

  return {
    id,
    uid,
    equipmentId: parsedEquip?.equipmentId ?? null,
    setGameId,
    internalSetId,
    setName,
    partition: slot,
    rarity: rawRarity,
    level,
    maxLevel,
    locked: typeof rawItem.locked === "boolean" ? rawItem.locked : null,
    trash: typeof rawItem.trash === "boolean" ? rawItem.trash : null,
    mainStat,
    subStats,
  }
}

function parseWEngineEntry(rawItem, context, { requireId = true } = {}) {
  assertPlainObject(rawItem, context)
  const id = rawItem.id != null ? String(rawItem.id).trim() : ""
  if (requireId && !id) throw new Error(`${context}.id 不能为空。`)
  const uid = rawItem.uid != null && String(rawItem.uid).trim() !== ""
    ? String(rawItem.uid).trim()
    : null
  const rawWEngineId = rawItem.wEngineId ?? rawItem.templateId ?? (!requireId ? rawItem.id : null)
  const rawWEngineIdText = rawWEngineId != null ? String(rawWEngineId).trim() : ""
  if (!rawWEngineIdText) {
    throw new Error(`${context}.wEngineId 不能为空。`)
  }
  const wEngineGameId = parsePositiveGameId(rawWEngineIdText)
  const internalWEngineId = wEngineGameId == null ? rawWEngineIdText : null

  const level = rawItem.level != null && rawItem.level !== ""
    ? boundedInteger(rawItem.level, 0, 60)
    : null
  if (rawItem.level != null && rawItem.level !== "" && level == null) {
    throw new Error(`${context}.level 必须为 0 到 60 的整数。`)
  }
  const rawPhase = rawItem.phase ?? rawItem.refinement
  const modificationLevel = rawPhase != null && rawPhase !== ""
    ? boundedInteger(rawPhase, 1, 5)
    : null
  if (rawPhase != null && rawPhase !== "" && modificationLevel == null) {
    throw new Error(`${context}.phase 必须为 1 到 5 的整数。`)
  }
  const modification = rawItem.modification != null && rawItem.modification !== ""
    ? boundedInteger(rawItem.modification, 0, 5)
    : null
  if (rawItem.modification != null && rawItem.modification !== "" && modification == null) {
    throw new Error(`${context}.modification 必须为 0 到 5 的整数。`)
  }

  return {
    ...(id ? { id } : {}),
    uid,
    wEngineGameId,
    internalWEngineId,
    level,
    modificationLevel,
    phase: modificationLevel,
    modification,
    locked: typeof rawItem.locked === "boolean" ? rawItem.locked : null,
  }
}

function parseAgentSkills(rawSkills, { mindscape, skillLevelMode, context, warnings }) {
  if (rawSkills == null) return {}
  assertPlainObject(rawSkills, `${context}.skills`)
  const bonus = skillLevelMode === "base" && mindscape != null ? cinemaSkillBonus(mindscape) : 0
  if (skillLevelMode === "base" && mindscape == null && Object.keys(rawSkills).length > 0) {
    warnings.push(`${context} 未提供影画等级，按 skillLevelMode="base" 不附加 3/5 影画技能加成。`)
  }
  const maxRaw = skillLevelMode === "base" ? 12 : 16
  const result = {}
  for (const category of SKILL_CATEGORY_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(rawSkills, category) || rawSkills[category] == null || rawSkills[category] === "") {
      continue
    }
    const rawLevel = boundedInteger(rawSkills[category], 1, maxRaw)
    if (rawLevel == null) {
      warnings.push(`${context}.skills.${category} 等级 "${rawSkills[category]}" 超出 1..${maxRaw}，保留原值。`)
      continue
    }
    result[category] = Math.min(16, rawLevel + bonus)
  }
  return result
}

function parseAgent(rawItem, index, { defaultSkillLevelMode, wEnginesByRef, discsByRef, hasDriveDiscs, warnings }) {
  const context = `agents[${index}]`
  assertPlainObject(rawItem, context)
  const rawAgentId = rawItem.agentId ?? rawItem.id
  const rawAgentIdText = rawAgentId != null ? String(rawAgentId).trim() : ""
  if (!rawAgentIdText) {
    throw new Error(`${context}.agentId 不能为空。`)
  }
  const agentGameId = parsePositiveGameId(rawAgentIdText)
  const internalAgentId = agentGameId == null ? rawAgentIdText : null

  const agentLevel = rawItem.level != null && rawItem.level !== ""
    ? boundedInteger(rawItem.level, 1, 60)
    : null
  if (rawItem.level != null && rawItem.level !== "" && agentLevel == null) {
    throw new Error(`${context}.level 必须为 1 到 60 的整数。`)
  }

  const promotion = rawItem.promotion != null && rawItem.promotion !== ""
    ? boundedInteger(rawItem.promotion, 0, 5)
    : null
  if (rawItem.promotion != null && rawItem.promotion !== "" && promotion == null) {
    throw new Error(`${context}.promotion 必须为 0 到 5 的整数。`)
  }

  const rawCinema = rawItem.mindscape ?? rawItem.cinemaLevel
  const cinemaLevel = rawCinema != null && rawCinema !== ""
    ? boundedInteger(rawCinema, 0, 6)
    : null
  if (rawCinema != null && rawCinema !== "" && cinemaLevel == null) {
    throw new Error(`${context}.mindscape 必须为 0 到 6 的整数。`)
  }

  const coreSkillLevel = parseCoreSkill(rawItem.coreSkill ?? rawItem.coreSkillLevel, context, warnings)

  const rawPotential = rawItem.potential ?? rawItem.potentialLevel
  let potentialLevel = null
  if (rawPotential != null && rawPotential !== "") {
    potentialLevel = boundedInteger(rawPotential, 0, 99)
    if (potentialLevel == null) {
      throw new Error(`${context}.potential 必须为非负整数。`)
    }
  }

  const skillLevelMode = parseSkillLevelMode(rawItem.skillLevelMode, `${context}.skillLevelMode`, defaultSkillLevelMode)
  const skillLevels = parseAgentSkills(rawItem.skills, {
    mindscape: cinemaLevel,
    skillLevelMode,
    context,
    warnings,
  })

  const rawEquipped = rawItem.equipped
  let wEngine = null
  let driveDiscRefs = null
  if (rawEquipped != null) {
    assertPlainObject(rawEquipped, `${context}.equipped`)
    if (rawEquipped.wEngine != null) {
      wEngine = parseWEngineEntry(rawEquipped.wEngine, `${context}.equipped.wEngine`, { requireId: false })
    } else if (rawEquipped.wEngineRef != null && String(rawEquipped.wEngineRef).trim() !== "") {
      const ref = String(rawEquipped.wEngineRef).trim()
      const matched = wEnginesByRef.get(ref)
      if (!matched) {
        throw new Error(`${context}.equipped.wEngineRef "${ref}" 在顶层 wEngines 中不存在。`)
      }
      wEngine = { ...matched }
    }

    if (rawEquipped.driveDiscRefs != null) {
      assertPlainObject(rawEquipped.driveDiscRefs, `${context}.equipped.driveDiscRefs`)
      driveDiscRefs = {}
      for (const [rawSlot, rawDiscRef] of Object.entries(rawEquipped.driveDiscRefs)) {
        const slot = boundedInteger(rawSlot, 1, 6)
        if (slot == null) {
          throw new Error(`${context}.equipped.driveDiscRefs 存在非法槽位 "${rawSlot}"（必须为 1 到 6）。`)
        }
        if (rawDiscRef == null || String(rawDiscRef).trim() === "") continue
        const ref = String(rawDiscRef).trim()
        if (!hasDriveDiscs) {
          throw new Error(`${context}.equipped.driveDiscRefs["${slot}"] 引用了驱动盘 "${ref}"，但顶层未提供 driveDiscs 数组。`)
        }
        const matchedDisc = discsByRef.get(ref)
        if (!matchedDisc) {
          throw new Error(`${context}.equipped.driveDiscRefs["${slot}"] 引用的驱动盘 "${ref}" 在 driveDiscs 中不存在。`)
        }
        if (matchedDisc.partition !== slot) {
          throw new Error(`${context}.equipped.driveDiscRefs["${slot}"] 引用的驱动盘 "${ref}" 实际为 ${matchedDisc.partition} 号位，槽位不匹配。`)
        }
        driveDiscRefs[String(slot)] = matchedDisc.id
      }
    }
  }

  return {
    agentKey: agentGameId != null ? `game:${agentGameId}` : `id:${internalAgentId}`,
    agentGameId,
    internalAgentId,
    agentLevel,
    promotion,
    cinemaLevel,
    coreSkillLevel,
    potentialLevel,
    skillLevelMode,
    skillLevels,
    wEngine,
    driveDiscRefs,
  }
}

export function parseAccountSnapshot(input, { gameIdIndex = null, statRules = null } = {}) {
  assertPlainObject(input, "账号快照")
  if (input.format !== ACCOUNT_SNAPSHOT_FORMAT) {
    throw new Error(`不支持的导入格式 "${input.format}"，期望 "${ACCOUNT_SNAPSHOT_FORMAT}"。`)
  }
  if (input.version !== ACCOUNT_SNAPSHOT_VERSION) {
    throw new Error(`不支持的账号快照版本 "${input.version}"，当前仅支持版本 ${ACCOUNT_SNAPSHOT_VERSION}。`)
  }
  if (input.exportedAt != null && String(input.exportedAt).trim() !== "" && !Number.isFinite(Date.parse(String(input.exportedAt)))) {
    throw new Error(`exportedAt "${input.exportedAt}" 不是有效的 ISO 时间字符串。`)
  }

  const defaultSkillLevelMode = parseSkillLevelMode(input.skillLevelMode, "skillLevelMode", "base")
  const source = normalizeSource(input.source)
  const account = normalizeAccountMeta(input.account)
  const warnings = []
  const subStatSteps = {
    ...DEFAULT_S_RANK_SUBSTAT_STEP,
    ...(statRules?.driveDisc?.sRankSubStatBaseStep ?? {}),
  }

  const hasDriveDiscs = Object.prototype.hasOwnProperty.call(input, "driveDiscs") && input.driveDiscs !== undefined
  const hasWEngines = Object.prototype.hasOwnProperty.call(input, "wEngines") && input.wEngines !== undefined
  const hasAgents = Object.prototype.hasOwnProperty.call(input, "agents") && input.agents !== undefined
  if (!hasDriveDiscs && !hasAgents) {
    throw new Error("账号快照至少需要包含 driveDiscs 或 agents 数组。")
  }

  const driveDiscs = []
  const discsByRef = new Map()
  if (hasDriveDiscs) {
    if (!Array.isArray(input.driveDiscs)) throw new Error("driveDiscs 必须是数组。")
    const seenIds = new Set()
    const seenUids = new Set()
    for (let index = 0; index < input.driveDiscs.length; index += 1) {
      const disc = parseDriveDisc(input.driveDiscs[index], index, { gameIdIndex, subStatSteps, warnings })
      if (seenIds.has(disc.id)) {
        throw new Error(`driveDiscs 存在重复 id "${disc.id}"。`)
      }
      seenIds.add(disc.id)
      discsByRef.set(disc.id, disc)
      if (disc.uid) {
        if (seenUids.has(disc.uid)) {
          throw new Error(`driveDiscs 存在重复游戏实例 uid "${disc.uid}"。`)
        }
        seenUids.add(disc.uid)
        if (!discsByRef.has(disc.uid)) discsByRef.set(disc.uid, disc)
      }
      driveDiscs.push(disc)
    }
  }

  const wEngines = []
  const wEnginesByRef = new Map()
  if (hasWEngines) {
    if (!Array.isArray(input.wEngines)) throw new Error("wEngines 必须是数组。")
    const seenIds = new Set()
    const seenUids = new Set()
    for (let index = 0; index < input.wEngines.length; index += 1) {
      const engine = parseWEngineEntry(input.wEngines[index], `wEngines[${index}]`, { requireId: true })
      if (seenIds.has(engine.id)) {
        throw new Error(`wEngines 存在重复 id "${engine.id}"。`)
      }
      seenIds.add(engine.id)
      wEnginesByRef.set(engine.id, engine)
      if (engine.uid) {
        if (seenUids.has(engine.uid)) {
          throw new Error(`wEngines 存在重复游戏实例 uid "${engine.uid}"。`)
        }
        seenUids.add(engine.uid)
        if (!wEnginesByRef.has(engine.uid)) wEnginesByRef.set(engine.uid, engine)
      }
      wEngines.push(engine)
    }
  }

  const agents = []
  if (hasAgents) {
    if (!Array.isArray(input.agents)) throw new Error("agents 必须是数组。")
    const seenAgents = new Set()
    const equippedDiscOwner = new Map()
    for (let index = 0; index < input.agents.length; index += 1) {
      const agent = parseAgent(input.agents[index], index, {
        defaultSkillLevelMode,
        wEnginesByRef,
        discsByRef,
        hasDriveDiscs,
        warnings,
      })
      if (seenAgents.has(agent.agentKey)) {
        throw new Error(`agents 存在重复角色 "${agent.agentGameId ?? agent.internalAgentId}"。`)
      }
      seenAgents.add(agent.agentKey)
      for (const [slot, discId] of Object.entries(agent.driveDiscRefs ?? {})) {
        const previousOwner = equippedDiscOwner.get(discId)
        if (previousOwner) {
          throw new Error(`驱动盘 "${discId}" 同时被角色 ${previousOwner} 与角色 ${agent.agentGameId ?? agent.internalAgentId}（${slot} 号位）装备，请检查导出数据。`)
        }
        equippedDiscOwner.set(discId, String(agent.agentGameId ?? agent.internalAgentId))
      }
      agents.push(agent)
    }
  }

  return {
    format: ACCOUNT_SNAPSHOT_FORMAT,
    version: ACCOUNT_SNAPSHOT_VERSION,
    exportedAt: input.exportedAt ? String(input.exportedAt) : null,
    source,
    account,
    skillLevelMode: defaultSkillLevelMode,
    hasDriveDiscs,
    hasWEngines,
    hasAgents,
    driveDiscs,
    wEngines,
    agents,
    warnings,
  }
}
