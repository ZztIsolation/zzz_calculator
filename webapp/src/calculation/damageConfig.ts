import type { DamageConfig, DamageEvent, SkillLevels } from "@/types/calculation"
import { DAMAGE_EVENT_KINDS } from "@core/combatDefinitions.js"
import { SKILL_CATEGORY_KEYS as SKILL_CATEGORIES } from "@core/skillLevels.js"
import { cleanStoredReactiveEvent } from "@core/anomalySettlement.js"
import { calculationSkillGroups, defaultSkillGroupReferenceEvent, hasCalculationSkillGroups } from "@core/calculationSkillGroups.js"
import { resolveDefaultCalculationConfig } from "@core/defaultCalculationConfig.js"
import { normalizeSharpCritMode } from "@core/sharpDamage.js"
import {
  damageSkillRowsWithGeneratedTotals,
  defaultSkillLevel,
  isSkillMoveUnlockedForCinema,
  normalizeSkillLevel,
  skillRowValue,
} from "@core/skillMultiplierCandidates.js"
import {
  defaultAnomalyReleaseProfile,
  isVelinaReleaseAgent,
  isReleaseSettlement,
  normalizeAnomalyReleaseEventForAgent,
} from "@core/anomalyRelease.js"
import { damageElementForAgent } from "@core/shared-combat.js"
import { clone, damageConfigFields, numeric } from "./configValues"

export function defaultEvent(kind: DamageEvent["kind"] = "direct", id = `${kind}-1`): DamageEvent {
  if (kind === "anomaly") {
    return {
      id,
      kind: "anomaly",
      settlementType: "attribute",
      anomalyEffect: "assault",
      critMode: "expected",
      procCount: 1,
      count: 1,
      stunned: true,
    }
  }
  if (kind === "disorder") {
    return {
      id,
      kind: "disorder",
      disorderType: "normal",
      previousAnomalyEffect: "burn",
      elapsedSeconds: 0,
      count: 1,
      stunned: true,
    }
  }
  if (kind === "sharp") {
    return {
      id,
      kind: "sharp",
      critMode: "expected",
      count: 1,
      stunned: true,
    }
  }
  return {
    id,
    kind,
    skillMultiplier: 100,
    critMode: "expected",
    count: 1,
    stunned: true,
  }
}

export function isRuptureAgent(agent: any = null) {
  return agent?.specialty === "rupture"
}

export function isArmorerAgent(agent: any = null) {
  return agent?.specialty === "armorer"
}

export function primaryDamageModeForAgent(agent: any = null) {
  if (isRuptureAgent(agent)) return "sheer"
  if (isArmorerAgent(agent)) return "sharp"
  return "single"
}

export function hasAdminDefaultCalculation(agent: any = null, cinemaLevel = 0, potentialLevel = 0) {
  const config = resolveDefaultCalculationConfig(agent?.defaultCalculationConfig, cinemaLevel, potentialLevel)
  if (config?.events?.length) {
    return true
  }
  if (defaultReleaseDamageConfigForAgent(agent)) {
    return false
  }
  const options = { potentialLevel }
  return Boolean(hasCalculationSkillGroups(agent, options)
    || hasCalculationSkillGroups(config, options))
}

export function isDamageModeAllowedForAgent(mode: unknown, agent: any = null, cinemaLevel = 0, potentialLevel = 0): boolean {
  const value = String(mode ?? "")
  if (!agent && ["single", "sheer", "sharp"].includes(value)) {
    return true
  }
  if (value === "sheer") {
    return isRuptureAgent(agent)
  }
  if (value === "sharp") {
    return isArmorerAgent(agent)
  }
  if (value === "single") {
    return !isRuptureAgent(agent) && !isArmorerAgent(agent)
  }
  if (value === "adminDefault") {
    return hasAdminDefaultCalculation(agent, cinemaLevel, potentialLevel)
  }
  return ["anomaly", "custom"].includes(value)
}

export function normalizeDamageModeForAgent(mode: unknown, agent: any = null, cinemaLevel = 0, potentialLevel = 0): DamageConfig["mode"] {
  const value = String(mode ?? "")
  return isDamageModeAllowedForAgent(value, agent, cinemaLevel, potentialLevel) ? value as DamageConfig["mode"] : primaryDamageModeForAgent(agent)
}

function primaryDamageConfigForAgent(agent: any = null): DamageConfig {
  const mode = primaryDamageModeForAgent(agent)
  const kind = mode === "sheer" ? "sheer" : mode === "sharp" ? "sharp" : "direct"
  const eventId = `${kind}-1`
  return {
    mode,
    agentLevel: 60,
    skillLevelsByCategory: {},
    selectedEventId: eventId,
    events: [defaultEvent(kind, eventId)],
  }
}

const ATTRIBUTE_EFFECT_BY_ELEMENT: Record<string, string> = {
  physical: "assault",
  fire: "burn",
  ice: "shatter",
  electric: "shock",
  ether: "corruption",
  wind: "wind_corrosion",
}

function defaultReleaseDamageConfigForAgent(agent: any = null): DamageConfig | null {
  const agentId = String(agent?.id ?? "").trim()
  if (!agentId) {
    return null
  }
  const damageElement = damageElementForAgent(agent)
  const profile = defaultAnomalyReleaseProfile(agent, damageElement)
  const anomalyEffect = ATTRIBUTE_EFFECT_BY_ELEMENT[damageElement]
  if (!profile || !anomalyEffect) {
    return null
  }
  const eventId = `${agentId}-self-${anomalyEffect}-release`
  return {
    mode: "anomaly",
    agentLevel: 60,
    skillLevelsByCategory: {},
    selectedEventId: eventId,
    events: [
      {
        id: eventId,
        kind: "anomaly",
        settlementType: "release",
        anomalyEffect,
        count: 1,
        stunned: true,
        ...(isVelinaReleaseAgent(agent)
          ? { releaseSource: profile.id }
          : {
              triggerActorRef: { agentId, profileId: profile.id },
              anomalySource: { actorRef: { agentId } },
            }),
      },
    ],
  }
}

export function defaultDamageConfig(agent: any = null, cinemaLevel = 0, potentialLevel = 0): DamageConfig {
  const config = resolveDefaultCalculationConfig(agent?.defaultCalculationConfig, cinemaLevel, potentialLevel)
  if (config?.events?.length) {
    const configuredMode = config.mode ?? "custom"
    if (!isDamageModeAllowedForAgent(configuredMode, agent, cinemaLevel, potentialLevel)) {
      return primaryDamageConfigForAgent(agent)
    }
    return {
      mode: "adminDefault",
      agentLevel: 60,
      skillLevelsByCategory: clone(config.skillLevelsByCategory ?? {}),
      selectedEventId: config.selectedEventId ?? config.events[0]?.id,
      events: clone(config.events),
    }
  }
  const releaseConfig = defaultReleaseDamageConfigForAgent(agent)
  if (releaseConfig) {
    return releaseConfig
  }
  const options = { potentialLevel }
  const skillGroupSource = hasCalculationSkillGroups(agent, options) ? agent : config
  if (hasCalculationSkillGroups(skillGroupSource, options)) {
    const events = calculationSkillGroups(skillGroupSource, options)
      .map((group: any, index: number) => defaultSkillGroupReferenceEvent(skillGroupSource, group.id, index))
      .filter(event => event !== null)
    if (events.length) {
      return {
        mode: "custom",
        agentLevel: 60,
        skillLevelsByCategory: {},
        selectedEventId: events[0]?.id,
        events,
      }
    }
  }
  return primaryDamageConfigForAgent(agent)
}

function catalogAgentById(catalog: any = null, agentId = "") {
  if (!catalog || !agentId) {
    return null
  }
  const map = catalog.agentsMap
  if (map && typeof map.get === "function") {
    return map.get(agentId) ?? null
  }
  return Array.isArray(catalog.agents)
    ? catalog.agents.find((item: any) => item?.id === agentId) ?? null
    : null
}

export function calculationAgentFor(metaAgent: any = null, catalog: any = null, agentId = "") {
  const catalogAgent = catalogAgentById(catalog, agentId)
  if (hasCalculationSkillGroups(metaAgent)) {
    return metaAgent
  }
  if (hasCalculationSkillGroups(catalogAgent)) {
    return catalogAgent
  }
  return metaAgent ?? catalogAgent
}

export function normalizeDamageEvent(event: any, index = 0, fallbackStunned = true, agent: any = null, cinemaLevel = 0) {
  event = cleanStoredReactiveEvent(event, agent)
  if (!event) return null
  const stunned = event?.stunned === undefined ? fallbackStunned : Boolean(event.stunned)
  if (event?.kind === "skillGroup") {
    const id = String(event?.id ?? `skillGroup-${index + 1}`)
    return {
      id,
      kind: "skillGroup",
      skillGroupId: String(event?.skillGroupId ?? event?.groupId ?? ""),
      count: Math.max(0, numeric(event?.count, 1)),
      stunned,
    }
  }
  const rawKind = DAMAGE_EVENT_KINDS.includes(event?.kind) ? event.kind : "direct"
  const kind = rawKind === "direct"
    ? (isArmorerAgent(agent) ? "sharp" : isRuptureAgent(agent) ? "sheer" : "direct")
    : rawKind
  const fallback = defaultEvent(kind, `${kind}-${index + 1}`)
  const normalized = {
    ...fallback,
    ...clone(event ?? {}),
    id: String(event?.id ?? fallback.id),
    kind,
    ...(kind === "sharp" ? { critMode: normalizeSharpCritMode(event?.critMode ?? fallback.critMode) } : {}),
    count: Math.max(0, numeric(event?.count, fallback.count ?? 1)),
    stunned,
  }
  if (normalized.settlementType === "turbulence") return cleanStoredReactiveEvent(normalized, agent)
  if (kind === "anomaly" && normalized.settlementType === "luminescence") {
    const legacyRecord = Array.isArray(normalized.records)
      ? normalized.records.find((record: any) => record?.kind === "normal")
      : null
    const hasTeammateAttack = Object.prototype.hasOwnProperty.call(normalized, "teammateAttack")
    const hasLegacyAttack = legacyRecord && Object.prototype.hasOwnProperty.call(legacyRecord, "T")
    const hasLuminescenceDamageShare = Object.prototype.hasOwnProperty.call(normalized, "luminescenceDamageSharePct")
    return {
      id: normalized.id,
      kind: "anomaly",
      settlementType: "luminescence",
      triggerActorRef: {
        agentId: String(normalized.triggerActorRef?.agentId ?? agent?.id ?? ""),
      },
      teammateAttack: hasTeammateAttack
        ? normalized.teammateAttack
        : hasLegacyAttack ? legacyRecord.T : 2800,
      luminescenceDamageSharePct: hasLuminescenceDamageShare
        ? normalized.luminescenceDamageSharePct
        : 50,
    }
  }
  if (kind === "anomaly" && isReleaseSettlement(normalized)) {
    return normalizeAnomalyReleaseEventForAgent(normalized, agent, { cinemaLevel })
  }
  return normalized
}

function legacyTargetStunned(value: any = {}) {
  const target = value?.target ?? value?.targetConfig
  return target && Object.prototype.hasOwnProperty.call(target, "stunned")
    ? Boolean(target.stunned)
    : undefined
}

export function isSingleSkillDamageMode(mode: unknown) {
  return mode === "single" || mode === "sheer" || mode === "sharp"
}

function skillCatalogForAgent(meta: any, agent: any = null, preferredSkillId = "") {
  const rawSkills = meta?.agentSkills
  const list = Array.isArray(rawSkills)
    ? rawSkills
    : Array.isArray(rawSkills?.agentSkills)
      ? rawSkills.agentSkills
      : Array.isArray(meta?.displayAgentSkills)
        ? meta.displayAgentSkills
        : []
  if (!list.length) return null
  if (preferredSkillId) {
    const byPreferred = list.find((skill: any) => skill?.id === preferredSkillId)
    if (byPreferred) return byPreferred
  }
  const agentId = String(agent?.id ?? "")
  if (!agentId) return null
  return list.find((skill: any) => skill?.agentId === agentId)
    ?? list.find((skill: any) => skill?.id === agentId)
    ?? null
}

function fallbackUnlockedSingleSkillEvent(
  event: any,
  agent: any,
  meta: any,
  cinemaLevel: number,
  skillLevels: Record<string, any> = {},
) {
  if (!event || !["direct", "sheer", "sharp"].includes(String(event.kind ?? ""))) {
    return event
  }
  const ref = event.skillRef
  if (!ref?.categoryId || !ref?.moveId) {
    return event
  }
  const catalog = skillCatalogForAgent(meta, agent, String(ref.agentSkillId ?? ""))
  if (!catalog || !Array.isArray(catalog.categories)) {
    return event
  }
  const currentCategory = catalog.categories.find((item: any) => item?.id === ref.categoryId)
  const currentMove = (currentCategory?.moves ?? []).find((item: any) => item?.id === ref.moveId)
  if (!currentMove || isSkillMoveUnlockedForCinema(currentMove, cinemaLevel)) {
    return event
  }

  const pickUnlockedFromCategory = (category: any) => {
    for (const move of category?.moves ?? []) {
      if (!isSkillMoveUnlockedForCinema(move, cinemaLevel)) continue
      const rows = damageSkillRowsWithGeneratedTotals(category, move)
      if (rows.length) {
        return { category, move, row: rows[0] }
      }
    }
    return null
  }

  const candidate = pickUnlockedFromCategory(currentCategory)
    ?? catalog.categories.map(pickUnlockedFromCategory).find(Boolean)
    ?? null
  if (!candidate) {
    return event
  }

  const { category, move, row } = candidate
  const level = normalizeSkillLevel(
    category,
    move,
    row,
    skillLevels?.[category.id] ?? defaultSkillLevel(category, move, row),
  )
  const skillMultiplier = skillRowValue(category, move, row, level)
  if (!Number.isFinite(skillMultiplier)) {
    return event
  }
  const nextEvent: any = {
    ...event,
    skillMultiplier,
    skillRef: {
      agentSkillId: catalog.id,
      categoryId: category.id,
      moveId: move.id,
      rowId: row.id,
      level,
    },
  }
  delete nextEvent.label
  const rawRange = row.eventCountRange
  if (rawRange && typeof rawRange === "object" && !Array.isArray(rawRange)) {
    const min = Number.isFinite(Number(rawRange.min)) ? Number(rawRange.min) : 0
    const max = Number.isFinite(Number(rawRange.max)) ? Math.max(min, Number(rawRange.max)) : null
    const fallbackDefault = Number.isFinite(Number(rawRange.default)) ? Number(rawRange.default) : min
    const rangeDefault = Math.max(min, max === null ? fallbackDefault : Math.min(max, fallbackDefault))
    const currentCount = Number(nextEvent.count ?? 1)
    if (!Number.isFinite(currentCount) || currentCount < min || (max !== null && currentCount > max)) {
      nextEvent.count = rangeDefault
    }
  }
  return nextEvent
}

export function ensureSingleSkillEventsUnlocked(
  damageConfig: any,
  agent: any,
  meta: any,
  cinemaLevel: number,
  skillLevels: Record<string, any> = {},
) {
  if (!damageConfig || !isSingleSkillDamageMode(damageConfig.mode) || !Array.isArray(damageConfig.events)) {
    return damageConfig
  }
  let changed = false
  const events = damageConfig.events.map((event: any) => {
    const nextEvent = fallbackUnlockedSingleSkillEvent(event, agent, meta, cinemaLevel, skillLevels)
    if (nextEvent !== event) changed = true
    return nextEvent
  })
  return changed ? { ...damageConfig, events } : damageConfig
}

export function normalizeDamageConfig(value: any, agent: any = null, cinemaLevel = 0, potentialLevel = 0): DamageConfig {
  const fallback = defaultDamageConfig(agent, cinemaLevel, potentialLevel)
  const rawMode = value?.mode ?? fallback.mode
  const modeAllowed = isDamageModeAllowedForAgent(rawMode, agent, cinemaLevel, potentialLevel)
  const mode = normalizeDamageModeForAgent(rawMode, agent, cinemaLevel, potentialLevel)
  const eventFallback = modeAllowed ? fallback : primaryDamageConfigForAgent(agent)
  const usesAdminDefault = mode === "adminDefault"
  const fallbackStunned = usesAdminDefault ? true : (legacyTargetStunned(value) ?? true)
  const savedEvents = Array.isArray(value?.events) ? value.events : []
  const savedLuminescenceEvents = savedEvents
    .filter((event: any) => event?.kind === "anomaly" && event?.settlementType === "luminescence")
  const eventSource = usesAdminDefault
    ? eventFallback.events.map((event: any) => {
        if (event?.kind !== "anomaly" || event?.settlementType !== "luminescence") return event
        const saved = savedLuminescenceEvents.find((item: any) => item?.id === event?.id)
          ?? savedLuminescenceEvents[0]
        if (!saved) return event
        const legacyRecord = Array.isArray(saved.records)
          ? saved.records.find((record: any) => record?.kind === "normal")
          : null
        const merged = { ...event }
        if (Object.prototype.hasOwnProperty.call(saved, "teammateAttack")) {
          merged.teammateAttack = saved.teammateAttack
        } else if (legacyRecord && Object.prototype.hasOwnProperty.call(legacyRecord, "T")) {
          merged.teammateAttack = legacyRecord.T
        }
        if (Object.prototype.hasOwnProperty.call(saved, "luminescenceDamageSharePct")) {
          merged.luminescenceDamageSharePct = saved.luminescenceDamageSharePct
        }
        return merged
      })
    : modeAllowed && savedEvents.length ? savedEvents : eventFallback.events
  let events = Array.isArray(eventSource) && eventSource.length
    ? eventSource.map((event: any, index: number) => normalizeDamageEvent(event, index, fallbackStunned, agent, cinemaLevel))
    : eventFallback.events.map((event: any, index: number) => normalizeDamageEvent(event, index, fallbackStunned, agent, cinemaLevel))
  events = events.filter(Boolean)
  if (!events.length) {
    events = eventFallback.events.map((event: any, index: number) => normalizeDamageEvent(event, index, fallbackStunned, agent, cinemaLevel)).filter(Boolean)
    if (!events.length) events = primaryDamageConfigForAgent(agent).events
  }
  const selectedEventId = events.some((event: any) => event.id === value?.selectedEventId)
    ? String(value.selectedEventId)
    : events[0]?.id
  return {
    ...eventFallback,
    ...(!usesAdminDefault ? damageConfigFields(value) : {}),
    mode,
    agentLevel: numeric(value?.agentLevel, fallback.agentLevel),
    skillLevelsByCategory: {
      ...(fallback.skillLevelsByCategory ?? {}),
      ...(value?.skillLevelsByCategory ?? value?.skillLevels ?? {}),
    },
    selectedEventId,
    events,
  }
}

export function defaultSkillLevels(): SkillLevels {
  return Object.fromEntries(SKILL_CATEGORIES.map(category => [category, 12]))
}

export function authoredSkillLevels(agent: any, cinemaLevel = 0, potentialLevel = 0) {
  return defaultDamageConfig(agent, cinemaLevel, potentialLevel)?.skillLevelsByCategory ?? {}
}

export function shouldAdoptAuthoredSkillLevels(current: Record<string, any>, agent: any, cinemaLevel: number, potentialLevel: number) {
  const expected = {
    ...defaultSkillLevels(),
    ...authoredSkillLevels(agent, cinemaLevel, potentialLevel),
  }
  return SKILL_CATEGORIES.every(category => Number(current?.[category] ?? 12) === Number(expected[category] ?? 12))
}
