import { cleanStoredReactiveEvent } from "@core/anomalySettlement.js"
import { defineStore, getActivePinia } from "pinia"
import { ref, watch, type Ref } from "vue"
import { sharedExternalSyncConflict } from "@runtime/cross-tab-sync"
import {
  calculateInCombatPanel,
  calculateOutOfCombatPanel,
} from "@core/calculator-core.js"
import {
  calculationSkillGroups,
  defaultSkillGroupReferenceEvent,
  expandCalculationConfigSkillGroups,
  hasCalculationSkillGroups,
} from "@core/calculationSkillGroups.js"
import { resolveDefaultCalculationConfig } from "@core/defaultCalculationConfig.js"
import { normalizePotentialLevel } from "@core/potentialVision.js"
import { normalizeSharpCritMode } from "@core/sharpDamage.js"
import {
  damageSkillRowsWithGeneratedTotals,
  defaultSkillLevel,
  isSkillMoveUnlockedForCinema,
  normalizeSkillLevel,
  skillRowValue,
} from "@core/skillMultiplierCandidates.js"
import { normalizeSkillTargetsInValue } from "@core/skillTargets.js"
import {
  createAnomalySourceSnapshot,
  defaultAnomalyReleaseProfile,
  isVelinaReleaseAgent,
  isReleaseSettlement,
  normalizeAnomalyReleaseEventForAgent,
  normalizeAnomalySourceSnapshot,
} from "@core/anomalyRelease.js"
import { buildCombatBuffGroups, teammateDriveDiscSetIdsFromBuffIds, wEngineIdFromTeamBuffId } from "@/utils/combatBuffs"
import {
  inferBuffPickerState,
  isTeammatePotentialBuff,
  normalizeBuffPickerState,
  selectedTeammateOwnerIds,
  shouldAutoSelectTeammateBuff,
  teammateCinemaLevel,
  ZHAO_ADDITIONAL_BUFF_ID,
  ZHAO_ADDITIONAL_EFFECT_ID,
  ZHAO_CORE_BUFF_ID,
  zhaoAdditionalAbilityConditionMet,
  type BuffPickerState,
} from "@/utils/teammateBuffPicker"
import {
  clampWEngineModificationLevel,
  coreSkillDefaultLevel,
  defaultRuntimeForBuff,
  effectRules,
  extractLegacyZhaoAdditionalEffectRuntime,
  mergeLegacySplitBuffRuntimeInput,
  nameOf,
  normalizeCustomBuffEffect,
  normalizeCustomBuffStat,
  normalizeRuntimeForBuff,
  damageElementForAgent,
  defaultWEngineIdForAgent,
  sortWEnginesForAgent,
  synchronizeAgentSharedStackRuntimeInputs,
} from "@core/shared-combat.js"
import {
  currentAccountId,
  isAccountSwitchInFlight,
  loadCurrentOwnerSelection,
  readExplicitCurrentAccountId,
} from "@runtime/selection-storage.js"
import {
  APPLIED_DEFAULT_AGENT_STORAGE_KEY,
  clearAppliedDefaultAgentForOwner,
  readAppliedDefaultAgents,
  readBuildSelectionDocument,
  readLegacySelectionDocument,
  WEBAPP_BUILD_STORAGE_KEY,
  writeAppliedDefaultAgents,
  writeSelectionDocuments,
} from "@runtime/build-storage"
import { withDriveDiscImportOwnerLock } from "@runtime/drive-disc-import-lock"
import { readSafeJson } from "@runtime/storage-guard.js"

export { APPLIED_DEFAULT_AGENT_STORAGE_KEY, clearAppliedDefaultAgentForOwner }
export const STORAGE_KEY = WEBAPP_BUILD_STORAGE_KEY
const OLD_HOME_SELECTION_KEY = "zzz-calculator.homeSelection.v1"

let buildPersistQueue: Promise<void> = Promise.resolve()

type BuildPersistenceContext = {
  loadedOwnerId: Ref<string>
  externalSyncConflict: Ref<string>
  blocked: boolean
  pauseDepth: number
  generation: number
  baselines: Map<string, { build: string; legacy: string }>
}

const buildContexts = new WeakMap<object, BuildPersistenceContext>()

function contextForStore(store: object): BuildPersistenceContext {
  let ctx = buildContexts.get(store)
  if (!ctx) {
    const conflictRef = ref("")
    watch(conflictRef, value => {
      sharedExternalSyncConflict.value = value
    })
    ctx = {
      loadedOwnerId: ref(""),
      externalSyncConflict: conflictRef,
      blocked: false,
      pauseDepth: 0,
      generation: 0,
      baselines: new Map(),
    }
    buildContexts.set(store, ctx)
  }
  return ctx
}

function isLocalAccountSwitchPendingReinit(ctx?: BuildPersistenceContext): boolean {
  if (!ctx?.loadedOwnerId.value) return false
  const piniaAccount = (getActivePinia() as any)?._s?.get?.("account")
  const localOwnerId = String(piniaAccount?.currentOwnerId ?? "").trim()
  return Boolean(localOwnerId && localOwnerId !== ctx.loadedOwnerId.value)
}

function isStaleGeneration(ctx: BuildPersistenceContext | undefined, snapshotGeneration: number | undefined): boolean {
  return Boolean(ctx && snapshotGeneration !== undefined && ctx.generation !== snapshotGeneration)
}

export const ELEMENTS = ["physical", "fire", "ice", "electric", "ether", "wind"]
export const SKILL_CATEGORIES = ["basic", "dodge", "assist", "special", "chain"]
export const DISC_MODES = ["manual", "loadout", "optimized"] as const
type DiscMode = typeof DISC_MODES[number]

const TARGET_PRESET_DEFENSES: Record<string, number> = {
  "wandering-hunter": 1588,
  "taichu-nightmare": 476.4,
  "normal-boss": 952.8,
}

function roundTargetDefense(value: unknown, fallback = 952.8): number {
  const num = Math.max(0, numeric(value, fallback))
  return Math.round(num * 10) / 10
}

function readJson(key: string) {
  return readSafeJson(key, null)
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value ?? null))
}

function configFingerprint(value: any) {
  const text = JSON.stringify(value ?? {})
  let hash = 2166136261
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return `fnv1a-${(hash >>> 0).toString(16).padStart(8, "0")}`
}

function teammateDefaultFingerprint(agent: any, state: BuffPickerState | null, buffIds: string[]) {
  return configFingerprint({
    agentId: String(agent?.id ?? ''),
    teammateSlots: state?.teammateSlots ?? [null, null],
    buffIds: [...new Set(buffIds)].sort(),
  })
}

function normalizePersistedBuffPickerState(value: any) {
  const state = normalizeBuffPickerState(value)
  if (state && !state.origin) state.origin = 'legacyUser'
  return state
}

function wEngineForTeamBuffId(meta: any, id: string) {
  const wEngineId = wEngineIdFromTeamBuffId(id)
  return wEngineId
    ? (meta?.wEngines ?? []).find((item: any) => item?.id === wEngineId
      || (item?.legacyIds ?? []).includes(wEngineId)) ?? null
    : null
}

function canonicalWEngineId(meta: any, id: string) {
  const wEngine = (meta?.wEngines ?? []).find((item: any) => item?.id === id
    || (item?.legacyIds ?? []).includes(id))
  return String(wEngine?.id ?? id)
}

function normalizeWEngineBuffId(meta: any, id: string) {
  const match = /^wEngine:([^.]+)\.(self|team)$/.exec(String(id ?? ""))
  if (!match) return id
  return `wEngine:${canonicalWEngineId(meta, match[1])}.${match[2]}`
}

const ROXY_LEGACY_BUFF_IDS = new Set(["roxy.additional_stun", "roxy.additional_imbuement"])
const ROXY_CANONICAL_BUFF_ID = "roxy.additional_ability"

function normalizeTeammateBuffId(id: string) {
  return ROXY_LEGACY_BUFF_IDS.has(String(id)) ? ROXY_CANONICAL_BUFF_ID : id
}

function normalizeTeammateBuffState(ids: string[], runtimeInputs: Record<string, any>) {
  const normalizedIds = [...new Set(ids.map(normalizeTeammateBuffId))]
  const legacyRoxy = ids.filter(id => ROXY_LEGACY_BUFF_IDS.has(String(id)))
  if (!legacyRoxy.length) {
    return { ids: normalizedIds, runtimeInputs }
  }
  const mergedRuntime = {
    ...(runtimeInputs[ROXY_CANONICAL_BUFF_ID] ?? {}),
    effects: {
      ...(runtimeInputs[ROXY_CANONICAL_BUFF_ID]?.effects ?? {}),
    },
  }
  for (const legacyId of legacyRoxy) {
    const legacyRuntime = runtimeInputs[legacyId]
    if (!legacyRuntime) continue
    Object.assign(mergedRuntime.effects, legacyRuntime.effects ?? {})
    if (legacyRuntime.parameters) {
      mergedRuntime.parameters = { ...(mergedRuntime.parameters ?? {}), ...legacyRuntime.parameters }
    }
  }
  const nextRuntimeInputs = Object.fromEntries(
    Object.entries({ ...runtimeInputs, [ROXY_CANONICAL_BUFF_ID]: mergedRuntime })
      .filter(([id]) => !ROXY_LEGACY_BUFF_IDS.has(id)),
  )
  return { ids: normalizedIds, runtimeInputs: nextRuntimeInputs }
}

function fieldBuffIdSet(meta: any) {
  return new Set<string>((meta?.combatBuffs ?? [])
    .filter((buff: any) => buff?.sourceType === "field")
    .map((buff: any) => String(buff.id)))
}

function normalizeFieldBuffSelection(
  selectedIds: string[],
  runtimeInputs: Record<string, any>,
  meta: any,
) {
  const fieldIds = fieldBuffIdSet(meta)
  const selectedFieldIds = selectedIds.filter(id => fieldIds.has(id))
  if (selectedFieldIds.length <= 1) {
    return { selectedIds, runtimeInputs }
  }
  const normalizedRuntimeInputs = { ...(runtimeInputs ?? {}) }
  for (const id of fieldIds) {
    delete normalizedRuntimeInputs[id]
  }
  return {
    selectedIds: selectedIds.filter(id => !fieldIds.has(id)),
    runtimeInputs: normalizedRuntimeInputs,
  }
}

function normalizeAddedBuffs(value: any, meta: any = null): any[] {
  const normalized = Array.isArray(value) ? normalizeSkillTargetsInValue(clone(value)) : []
  return normalized.map((item: any) => {
    if (item?.sourceKind !== "wEngineTeam" || !item?.id) {
      return item
    }
    const wEngine = wEngineForTeamBuffId(meta, String(item.id))
    if (!wEngine) {
      return item
    }
    return {
      ...item,
      id: normalizeWEngineBuffId(meta, String(item.id)),
      sourceCategory: "wEngine",
      sourceKind: "wEngineTeam",
      wEngineModificationLevel: clampWEngineModificationLevel(item.wEngineModificationLevel, wEngine),
    }
  })
}

function numeric(value: unknown, fallback: number) {
  const number = Number(value)
  return Number.isFinite(number) ? number : fallback
}

function stringRecord(value: any): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {}
  }
  return Object.fromEntries(
    Object.entries(value)
      .map(([key, raw]) => [String(key), String(raw ?? "")])
      .filter(([key, raw]) => key && raw),
  )
}

function stringArray(value: any): string[] {
  return Array.isArray(value) ? value.map(item => String(item)).filter(Boolean) : []
}

function normalizeDiscMode(value: unknown): DiscMode {
  return DISC_MODES.includes(value as DiscMode) ? value as DiscMode : "manual"
}

export function defaultTargetConfig() {
  return {
    presetId: "normal-boss",
    defense: 952.8,
    levelCoefficient: 794,
    stunMultiplierPercent: 150,
    resistanceByElement: Object.fromEntries(ELEMENTS.map(element => [element, 0])),
  }
}

export function resolveBossTargetConfig(bossBuff: any, baseTargetConfig: any = {}) {
  const base = normalizeTargetConfig(baseTargetConfig)
  const bossTarget = bossBuff?.target ?? {}
  const defense = roundTargetDefense(bossTarget.defense, base.defense)
  const weakness = Array.isArray(bossTarget.weaknessElements) ? bossTarget.weaknessElements : []
  const resistance = Array.isArray(bossTarget.resistanceElements) ? bossTarget.resistanceElements : []
  const overrides = bossTarget.resistanceOverrides && typeof bossTarget.resistanceOverrides === "object"
    ? bossTarget.resistanceOverrides
    : {}
  const resistanceByElement: Record<string, number> = {}
  for (const element of ELEMENTS) {
    const raw = overrides[element]
    const hasOverride = raw !== undefined && raw !== null && (typeof raw !== "string" || raw.trim() !== "")
    const override = hasOverride ? Number(raw) : Number.NaN
    if (Number.isFinite(override)) {
      resistanceByElement[element] = Math.round(Math.min(100, Math.max(-100, override)))
    } else if (weakness.includes(element)) {
      resistanceByElement[element] = -20
    } else if (resistance.includes(element)) {
      resistanceByElement[element] = 20
    } else {
      resistanceByElement[element] = 0
    }
  }
  return {
    presetId: "boss",
    defense,
    levelCoefficient: base.levelCoefficient,
    stunMultiplierPercent: base.stunMultiplierPercent,
    resistanceByElement,
  }
}

function normalizeTargetConfig(value: any = {}) {
  const fallback = defaultTargetConfig()
  const requestedPresetId = String(value?.presetId ?? "")
  const parsedDefense = roundTargetDefense(value?.defense, fallback.defense)
  const matchingPresetId = Object.entries(TARGET_PRESET_DEFENSES)
    .find(([, defense]) => Math.abs(defense - parsedDefense) < 1e-9)?.[0]
  const presetId = requestedPresetId === "custom" || TARGET_PRESET_DEFENSES[requestedPresetId] !== undefined
    ? requestedPresetId
    : matchingPresetId ?? fallback.presetId
  const resistanceByElement = { ...fallback.resistanceByElement }
  for (const element of ELEMENTS) {
    resistanceByElement[element] = numeric(value?.resistanceByElement?.[element], resistanceByElement[element])
  }
  return {
    presetId,
    defense: presetId === "custom"
      ? parsedDefense
      : TARGET_PRESET_DEFENSES[presetId] ?? fallback.defense,
    levelCoefficient: numeric(value?.levelCoefficient, fallback.levelCoefficient),
    stunMultiplierPercent: Math.max(0, numeric(value?.stunMultiplierPercent, fallback.stunMultiplierPercent)),
    resistanceByElement,
  }
}

function bossBuffList(meta: any) {
  const byId = new Map<string, any>()
  for (const buff of meta?.combatBuffs ?? []) {
    if (buff?.sourceType === "boss" && buff?.id) byId.set(String(buff.id), buff)
  }
  for (const buff of meta?.bossCombatBuffs ?? []) {
    if (buff?.id) byId.set(String(buff.id), buff)
  }
  return [...byId.values()]
}

function bossBuffIdSet(meta: any) {
  return new Set<string>(bossBuffList(meta).map((buff: any) => String(buff.id)))
}

function normalizeBossBuffSelection(selectedIds: string[], runtimeInputs: Record<string, any>, meta: any, preferredBossId = "") {
  const bossIds = bossBuffIdSet(meta)
  const winner = preferredBossId && bossIds.has(preferredBossId)
    ? preferredBossId
    : selectedIds.find(id => bossIds.has(id)) ?? ""
  const normalizedIds = selectedIds.filter(id => !bossIds.has(id) || id === winner)
  const normalizedRuntimeInputs = { ...(runtimeInputs ?? {}) }
  for (const id of bossIds) {
    if (id !== winner) delete normalizedRuntimeInputs[id]
  }
  if (preferredBossId && preferredBossId !== winner) delete normalizedRuntimeInputs[preferredBossId]
  return { selectedIds: normalizedIds, runtimeInputs: normalizedRuntimeInputs, winner }
}

const SIGRID_TEMPERING_BUFF_ID = "agent:sigrid.skill.tempering"
const SIGRID_CORE_PASSIVE_BUFF_ID = "agent:sigrid.corePassive"
const SIGRID_TEMPERING_EFFECT_ID = "tempering-sheathed-spear-damage"
const PYROIS_CORE_PASSIVE_BUFF_ID = "agent:pyrois.corePassive"
const PYROIS_LEGACY_SKILL_BUFF_IDS = new Set([
  "agent:pyrois.skill.mirage",
  "agent:pyrois.skill.sunflare",
  "agent:pyrois.skill.contamination",
])

function normalizePyroisBuffSelection(agent: any, selectedIds: string[], runtimeInputs: Record<string, any>) {
  if (agent?.id !== "pyrois") {
    return { selectedIds, runtimeInputs, migrated: false }
  }
  const migrated = selectedIds.some(id => PYROIS_LEGACY_SKILL_BUFF_IDS.has(id))
  if (!migrated) {
    return { selectedIds, runtimeInputs, migrated: false }
  }
  const normalizedRuntimeInputs = { ...(runtimeInputs ?? {}) }
  for (const id of PYROIS_LEGACY_SKILL_BUFF_IDS) {
    delete normalizedRuntimeInputs[id]
  }
  const normalizedIds = selectedIds.filter(id => !PYROIS_LEGACY_SKILL_BUFF_IDS.has(id))
  if (!normalizedIds.includes(PYROIS_CORE_PASSIVE_BUFF_ID)) {
    normalizedIds.push(PYROIS_CORE_PASSIVE_BUFF_ID)
  }
  return { selectedIds: normalizedIds, runtimeInputs: normalizedRuntimeInputs, migrated: true }
}

function normalizeJaneFrenzySplit(agent: any, config: any, selectedIds: string[], runtimeInputs: Record<string, any>, uncheckedIds: string[]) {
  const version = Number(config.combat?.janeFrenzySplitVersion ?? 0)
  if (agent?.id !== "jane_doe" || !(agent.combatBuffs?.skillBuffs ?? []).some((buff: any) => buff.id === "frenzy")) {
    return { runtimeInputs, uncheckedIds, version: 0 }
  }
  if (version >= 1) return { runtimeInputs, uncheckedIds, version }

  const coreId = "agent:jane_doe.corePassive"
  const frenzyId = "agent:jane_doe.skill.frenzy"
  const effectId = "jane-frenzy-atk-from-proficiency"
  const normalized = clone(runtimeInputs ?? {})
  const hasNewRuntime = Object.prototype.hasOwnProperty.call(normalized, frenzyId)
  const hasNewSelection = selectedIds.includes(frenzyId) || uncheckedIds.includes(frenzyId) || hasNewRuntime
  const unchecked = [...uncheckedIds]
  // Old defaults were implicit: selected IDs alone do not describe the state.
  const coreActive = selectedIds.includes(coreId) || (agent.combatBuffs.corePassive?.scope === "inCombat"
    && agent.combatBuffs.corePassive.defaultChecked !== false && !uncheckedIds.includes(coreId))
  if (Object.keys(config).length && !hasNewSelection && !coreActive) unchecked.push(frenzyId)

  const legacy = normalized[coreId]
  if (legacy && typeof legacy === "object" && !Array.isArray(legacy)) {
    const oldEffect = legacy.effects?.[effectId] ?? legacy[effectId]
    if (!hasNewRuntime) {
      const moved = oldEffect && typeof oldEffect === "object" && !Array.isArray(oldEffect) ? { ...oldEffect } : {}
      if (moved.coverage === undefined && legacy.coverage !== undefined) moved.coverage = legacy.coverage
      if (Object.keys(moved).length) normalized[frenzyId] = { effects: { [effectId]: moved } }
    }
    if (legacy.effects && typeof legacy.effects === "object" && !Array.isArray(legacy.effects)) {
      delete legacy.effects[effectId]
      if (!Object.keys(legacy.effects).length) delete legacy.effects
    }
    delete legacy[effectId]
    if (!Object.keys(legacy).length) delete normalized[coreId]
  }
  return { runtimeInputs: normalized, uncheckedIds: unchecked, version: 1 }
}

function hasZhaoBuffReference(
  selectedIds: string[] = [],
  runtimeInputs: Record<string, any> = {},
  buffPickerState: BuffPickerState | null = null,
): boolean {
  return selectedIds.includes(ZHAO_CORE_BUFF_ID)
    || selectedIds.includes(ZHAO_ADDITIONAL_BUFF_ID)
    || Object.prototype.hasOwnProperty.call(runtimeInputs ?? {}, ZHAO_CORE_BUFF_ID)
    || Object.prototype.hasOwnProperty.call(runtimeInputs ?? {}, ZHAO_ADDITIONAL_BUFF_ID)
    || Boolean(buffPickerState?.teammateSlots?.some(slot => slot?.teammateId === "zhao"))
}

function teamSpecialtiesForZhaoMigration(
  agent: any,
  meta: any,
  selectedIds: string[],
  buffPickerState: BuffPickerState | null,
): string[] {
  const specialties: string[] = []
  if (agent?.specialty) specialties.push(String(agent.specialty))
  const groups = Array.isArray(meta?.teammateCombatBuffGroups) ? meta.teammateCombatBuffGroups : []
  const agents = Array.isArray(meta?.agents) ? meta.agents : []
  const teammateBuffs = groups.flatMap((group: any) =>
    (group?.buffs ?? []).map((buff: any) => ({ ...buff, ownerId: group.id, teammateId: group.id })),
  )
  const effectiveSlots = buffPickerState?.teammateSlots?.some(Boolean)
    ? buffPickerState.teammateSlots
    : inferBuffPickerState(teammateBuffs, selectedIds).teammateSlots
  for (const slot of effectiveSlots) {
    if (!slot?.teammateId) continue
    const group = groups.find((item: any) => item?.id === slot.teammateId)
    const matchedAgent = agents.find((item: any) => item?.id === slot.teammateId)
    const specialty = String(group?.specialty ?? matchedAgent?.specialty ?? "").trim()
    if (specialty) specialties.push(specialty)
  }
  return specialties
}

function normalizeZhaoAdditionalAbilitySplit(
  agent: any,
  meta: any,
  config: any,
  selectedIds: string[],
  runtimeInputs: Record<string, any>,
  buffPickerState: BuffPickerState | null,
) {
  const persistedVersion = Number(config?.combat?.zhaoAdditionalSplitVersion ?? 0)
  const nextSelectedIds = [...selectedIds]
  const normalizedRuntime = clone(runtimeInputs ?? {}) as Record<string, any>
  const { effect: legacyEffect, wasExplicitlyDisabled } = extractLegacyZhaoAdditionalEffectRuntime(normalizedRuntime)

  if (legacyEffect) {
    normalizedRuntime[ZHAO_ADDITIONAL_BUFF_ID] = mergeLegacySplitBuffRuntimeInput(
      ZHAO_ADDITIONAL_BUFF_ID,
      normalizedRuntime,
    )
  }

  const legacyCoreRuntime = normalizedRuntime[ZHAO_CORE_BUFF_ID]
  if (legacyCoreRuntime && typeof legacyCoreRuntime === "object" && !Array.isArray(legacyCoreRuntime)) {
    if (legacyCoreRuntime.effects && typeof legacyCoreRuntime.effects === "object" && !Array.isArray(legacyCoreRuntime.effects)) {
      delete legacyCoreRuntime.effects[ZHAO_ADDITIONAL_EFFECT_ID]
      if (!Object.keys(legacyCoreRuntime.effects).length) delete legacyCoreRuntime.effects
    }
    delete legacyCoreRuntime[ZHAO_ADDITIONAL_EFFECT_ID]
    delete legacyCoreRuntime.sourceValue
    if (!Object.keys(legacyCoreRuntime).length) {
      delete normalizedRuntime[ZHAO_CORE_BUFF_ID]
    }
  }

  const hasZhao = hasZhaoBuffReference(nextSelectedIds, normalizedRuntime, buffPickerState)
  const hasExplicitAdditionalChoice = nextSelectedIds.includes(ZHAO_ADDITIONAL_BUFF_ID)
    || Boolean(buffPickerState?.manualKeys?.includes(`enabled:${ZHAO_ADDITIONAL_BUFF_ID}`))
  if (persistedVersion < 1
    && nextSelectedIds.includes(ZHAO_CORE_BUFF_ID)
    && !hasExplicitAdditionalChoice
    && !wasExplicitlyDisabled) {
    const teamSpecialties = teamSpecialtiesForZhaoMigration(agent, meta, nextSelectedIds, buffPickerState)
    if (zhaoAdditionalAbilityConditionMet(teamSpecialties)) {
      nextSelectedIds.push(ZHAO_ADDITIONAL_BUFF_ID)
    }
  }

  return {
    selectedIds: nextSelectedIds,
    runtimeInputs: normalizedRuntime,
    version: persistedVersion >= 1 || hasZhao ? Math.max(1, persistedVersion) : 0,
  }
}

function normalizeAgentSkillBuffRuntimeInputs(agent: any, runtimeInputs: Record<string, any>) {
  const normalized = clone(runtimeInputs ?? {}) as Record<string, any>
  const hasTemperingBuff = agent?.id === "sigrid"
    && (agent?.combatBuffs?.skillBuffs ?? []).some((buff: any) => buff?.id === "tempering")
  if (!hasTemperingBuff) {
    return normalized
  }

  const legacyRuntime = normalized[SIGRID_CORE_PASSIVE_BUFF_ID]
  if (!legacyRuntime || typeof legacyRuntime !== "object" || Array.isArray(legacyRuntime)) {
    return normalized
  }

  if (!Object.prototype.hasOwnProperty.call(normalized, SIGRID_TEMPERING_BUFF_ID)) {
    const legacyEffectRuntime = legacyRuntime.effects?.[SIGRID_TEMPERING_EFFECT_ID]
      ?? legacyRuntime[SIGRID_TEMPERING_EFFECT_ID]
    const migratedEffectRuntime = legacyEffectRuntime && typeof legacyEffectRuntime === "object" && !Array.isArray(legacyEffectRuntime)
      ? { ...legacyEffectRuntime }
      : {}
    if (migratedEffectRuntime.coverage === undefined && legacyRuntime.coverage !== undefined) {
      migratedEffectRuntime.coverage = legacyRuntime.coverage
    }
    if (Object.keys(migratedEffectRuntime).length) {
      normalized[SIGRID_TEMPERING_BUFF_ID] = {
        effects: {
          [SIGRID_TEMPERING_EFFECT_ID]: migratedEffectRuntime,
        },
      }
    }
  }

  const remainingLegacyRuntime = { ...legacyRuntime }
  if (remainingLegacyRuntime.effects && typeof remainingLegacyRuntime.effects === "object" && !Array.isArray(remainingLegacyRuntime.effects)) {
    const remainingEffects = { ...remainingLegacyRuntime.effects }
    delete remainingEffects[SIGRID_TEMPERING_EFFECT_ID]
    if (Object.keys(remainingEffects).length) remainingLegacyRuntime.effects = remainingEffects
    else delete remainingLegacyRuntime.effects
  }
  delete remainingLegacyRuntime[SIGRID_TEMPERING_EFFECT_ID]
  if (Object.keys(remainingLegacyRuntime).length) normalized[SIGRID_CORE_PASSIVE_BUFF_ID] = remainingLegacyRuntime
  else delete normalized[SIGRID_CORE_PASSIVE_BUFF_ID]
  return normalized
}

function defaultEvent(kind = "direct", id = `${kind}-1`) {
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

export function isDamageModeAllowedForAgent(mode: unknown, agent: any = null, cinemaLevel = 0, potentialLevel = 0) {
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

export function normalizeDamageModeForAgent(mode: unknown, agent: any = null, cinemaLevel = 0, potentialLevel = 0) {
  const value = String(mode ?? "")
  return isDamageModeAllowedForAgent(value, agent, cinemaLevel, potentialLevel) ? value : primaryDamageModeForAgent(agent)
}

function primaryDamageConfigForAgent(agent: any = null) {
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

function defaultReleaseDamageConfigForAgent(agent: any = null) {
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

export function defaultDamageConfig(agent: any = null, cinemaLevel = 0, potentialLevel = 0) {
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
      .filter(Boolean)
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

function calculationAgentFor(metaAgent: any = null, catalog: any = null, agentId = "") {
  const catalogAgent = catalogAgentById(catalog, agentId)
  if (hasCalculationSkillGroups(metaAgent)) {
    return metaAgent
  }
  if (hasCalculationSkillGroups(catalogAgent)) {
    return catalogAgent
  }
  return metaAgent ?? catalogAgent
}

function normalizeDamageEvent(event: any, index = 0, fallbackStunned = true, agent: any = null, cinemaLevel = 0) {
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
  const rawKind = ["direct", "sheer", "sharp", "anomaly", "disorder"].includes(event?.kind) ? event.kind : "direct"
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

function damageConfigFields(value: any = {}) {
  const cloned = clone(value ?? {})
  if (!cloned || typeof cloned !== "object" || Array.isArray(cloned)) {
    return {}
  }
  const { target: _target, targetConfig: _targetConfig, ...damage } = cloned
  return damage
}

function isSingleSkillDamageMode(mode: unknown) {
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

function ensureSingleSkillEventsUnlocked(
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

function normalizeDamageConfig(value: any, agent: any = null, cinemaLevel = 0, potentialLevel = 0) {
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

function activeOwnerId() {
  try {
    return String(currentAccountId?.() || "default")
  } catch {
    return "default"
  }
}

function ownerSelectionFromRaw(value: any, ownerId = activeOwnerId()) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null
  }
  if (value.byOwner && typeof value.byOwner === "object") {
    return value.byOwner[ownerId] ?? null
  }
  if (value.byAgent && typeof value.byAgent === "object") {
    return ownerId === "default"
      ? {
          currentAgentId: value.currentAgentId ?? null,
          byAgent: value.byAgent,
        }
      : null
  }
  return null
}

function isOwnerScopedSelection(value: any) {
  return value?.byOwner && typeof value.byOwner === "object"
}

function webappOwnerSelection(ownerId = activeOwnerId()) {
  const saved = readJson(STORAGE_KEY)
  return isOwnerScopedSelection(saved) ? ownerSelectionFromRaw(saved, ownerId) : null
}

function webappFallbackSelection(ownerId = activeOwnerId()) {
  return ownerSelectionFromRaw(readJson(STORAGE_KEY), ownerId)
}

function legacyOwnerSelection(ownerId = activeOwnerId()) {
  try {
    return loadCurrentOwnerSelection(ownerId)
  } catch {
    return ownerSelectionFromRaw(readJson(OLD_HOME_SELECTION_KEY), ownerId)
  }
}

function selectionForOwner(document: any, ownerId: string) {
  if (document?.byOwner && typeof document.byOwner === "object") {
    return document.byOwner[ownerId] ?? { currentAgentId: null, byAgent: {} }
  }
  if (ownerId === "default" && document?.byAgent && typeof document.byAgent === "object") {
    return { currentAgentId: document.currentAgentId ?? null, byAgent: document.byAgent }
  }
  return { currentAgentId: null, byAgent: {} }
}

function selectionDocumentFingerprint(document: any) {
  return JSON.stringify(document ?? null)
}

function agentBaselineFingerprint(document: any, ownerId: string, agentId: string): string {
  const ownerDoc = selectionForOwner(document, ownerId)
  return JSON.stringify(ownerDoc?.byAgent?.[agentId] ?? null)
}

function recordLoadedAgentBaseline(ctx: BuildPersistenceContext, ownerId: string, agentId: string) {
  if (!ownerId || !agentId) return
  try {
    ctx.baselines.set(`${ownerId}::${agentId}`, {
      build: agentBaselineFingerprint(readBuildSelectionDocument(), ownerId, agentId),
      legacy: agentBaselineFingerprint(readLegacySelectionDocument(), ownerId, agentId),
    })
  } catch {
    // Broken JSON documents are surfaced by storage-guard during read/write.
  }
}

function buildPersistSnapshotFor(state: any) {
  const ctx = state && typeof state === "object" ? buildContexts.get(state) : undefined
  const boundOwnerId = ctx?.loadedOwnerId.value || activeOwnerId()
  return {
    ownerId: boundOwnerId,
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
    selectedBuffIds: clone(state.selectedBuffIds) as string[],
    addedBuffs: clone(state.addedBuffs),
    runtimeInputs: clone(state.runtimeInputs) as Record<string, any>,
    manuallyUncheckedDefaultBuffIds: clone(state.manuallyUncheckedDefaultBuffIds),
    janeFrenzySplitVersion: state.janeFrenzySplitVersion,
    zhaoAdditionalSplitVersion: state.zhaoAdditionalSplitVersion,
    buffPickerState: normalizePersistedBuffPickerState(state.buffPickerState),
  }
}

type BuildPersistOptions = {
  rollbackOnFailure?: boolean
  expectedBuild?: any
  expectedLegacy?: any
  validate?: () => Promise<void>
}

function writeBuildPersistSnapshot(
  snapshot: any,
  options: BuildPersistOptions = {},
  activeCtx?: BuildPersistenceContext,
  activeStore?: any,
) {
  const { ownerId, agentId } = snapshot
  const buildSelection = readBuildSelectionDocument()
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
  const explicitOwner = readExplicitCurrentAccountId()
  const activeAgentForOwner = activeStore && activeCtx?.loadedOwnerId.value === ownerId && activeStore.agentId
    ? String(activeStore.agentId)
    : agentId
  const nextBuildSelection = {
    version: 2,
    currentOwnerId: explicitOwner || buildSelection?.currentOwnerId || ownerId,
    byOwner: {
      ...(buildSelection?.byOwner ?? {}),
      [ownerId]: { currentAgentId: activeAgentForOwner, byAgent: buildByAgent },
    },
  }

  const legacySelection = readLegacySelectionDocument()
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
    version: 2,
    currentOwnerId: explicitOwner || legacySelection?.currentOwnerId || ownerId,
    byOwner: {
      ...(legacySelection?.byOwner ?? {}),
      [ownerId]: { currentAgentId: activeAgentForOwner, byAgent: legacyByAgent },
    },
  }
  const advanceBaseline = () => {
    if (!activeCtx) return
    activeCtx.baselines.set(`${ownerId}::${agentId}`, {
      build: JSON.stringify(persistedConfig),
      legacy: JSON.stringify(legacyByAgent[agentId]),
    })
  }
  const previousDocuments = [STORAGE_KEY, OLD_HOME_SELECTION_KEY]
    .map(key => [key, localStorage.getItem(key)] as const)
  try {
    writeSelectionDocuments(nextBuildSelection, nextLegacySelection)
    advanceBaseline()
  } catch (error) {
    try {
      for (const [key, previous] of previousDocuments) {
        if (localStorage.getItem(key) === previous) continue
        if (previous === null) localStorage.removeItem(key)
        else localStorage.setItem(key, previous)
      }
    } catch (rollbackError) {
      throw new AggregateError([error, rollbackError], "配置保存失败，恢复原配置时也失败，请刷新后检查。")
    }
    throw error
  }
}

function assertSnapshotFence(snapshot: any, options: BuildPersistOptions, ctx?: BuildPersistenceContext) {
  if (ctx?.blocked) {
    throw new Error(ctx.externalSyncConflict.value || "配置已被其他页面更新，请刷新后再保存。")
  }
  const explicitOwner = readExplicitCurrentAccountId()
  const externalAccountSwitched = isAccountSwitchInFlight()
    || (explicitOwner !== null && explicitOwner !== snapshot.ownerId)
    || (explicitOwner === null && snapshot.ownerId !== "default")
  if (externalAccountSwitched) {
    if (ctx) {
      ctx.blocked = true
      ctx.externalSyncConflict.value = "其他页面已切换当前账号，未保存修改已保留，请刷新或核对账号后再试。"
    }
    throw new Error("其他页面已切换当前账号，草稿已保留，请刷新或核对后再保存。")
  }
  if (!options.validate && ctx) {
    const baseline = ctx.baselines.get(`${snapshot.ownerId}::${snapshot.agentId}`)
    if (baseline) {
      const liveBuild = agentBaselineFingerprint(readBuildSelectionDocument(), snapshot.ownerId, snapshot.agentId)
      const liveLegacy = agentBaselineFingerprint(readLegacySelectionDocument(), snapshot.ownerId, snapshot.agentId)
      if (liveBuild !== baseline.build || liveLegacy !== baseline.legacy) {
        ctx.blocked = true
        ctx.externalSyncConflict.value = "当前角色配置已被其他页面或导入更新，未保存修改已保留，请刷新后再试。"
        throw new Error("当前角色配置已被其他页面或导入更新，请刷新后再保存。")
      }
    }
  }
}

function persistBuildSnapshot(
  snapshot: any,
  options: BuildPersistOptions = {},
  activeCtx?: BuildPersistenceContext,
  activeStore?: any,
): Promise<void> {
  const snapshotGeneration = activeCtx?.generation
  if (activeCtx && activeCtx.pauseDepth > 0) {
    return Promise.reject(new Error("正在切换账号或导入数据，已暂停配置写入。"))
  }
  try {
    assertSnapshotFence(snapshot, options, activeCtx)
  } catch (error) {
    return Promise.reject(error)
  }

  const locks = typeof navigator !== "undefined" ? (navigator as any).locks : null
  if (!locks?.request && !options.validate) {
    try {
      writeBuildPersistSnapshot(snapshot, options, activeCtx, activeStore)
      return Promise.resolve()
    } catch (error) {
      return Promise.reject(error)
    }
  }

  const operation = buildPersistQueue.then(async () => {
    if (isStaleGeneration(activeCtx, snapshotGeneration)) return
    assertSnapshotFence(snapshot, options, activeCtx)
    const expectedBuild = selectionDocumentFingerprint(options.validate ? options.expectedBuild : readBuildSelectionDocument())
    const expectedLegacy = selectionDocumentFingerprint(options.validate ? options.expectedLegacy : readLegacySelectionDocument())
    const write = async () => {
      if (isStaleGeneration(activeCtx, snapshotGeneration)) return
      await options.validate?.()
      if (isStaleGeneration(activeCtx, snapshotGeneration)) return
      assertSnapshotFence(snapshot, options, activeCtx)
      const currentBuild = selectionDocumentFingerprint(readBuildSelectionDocument())
      const currentLegacy = selectionDocumentFingerprint(readLegacySelectionDocument())
      if (currentBuild !== expectedBuild || currentLegacy !== expectedLegacy) {
        if (!options.validate && activeCtx) {
          activeCtx.blocked = true
          activeCtx.externalSyncConflict.value = "配置在保存期间被导入或其他页面更新，请刷新后重试。"
        }
        throw new Error("配置在保存期间被导入或其他页面更新，请刷新后重试。")
      }
      writeBuildPersistSnapshot(snapshot, options, activeCtx, activeStore)
    }
    await withDriveDiscImportOwnerLock(snapshot.ownerId, write)
  })
  buildPersistQueue = operation.then(() => undefined, () => undefined)
  return operation
}

function savedConfigForAgent(agentId: string, ownerId = activeOwnerId()) {
  const saved = webappOwnerSelection(ownerId)
  const legacy = legacyOwnerSelection(ownerId)
  const fallback = webappFallbackSelection(ownerId)
  return saved?.byAgent?.[agentId] ?? legacy?.byAgent?.[agentId] ?? fallback?.byAgent?.[agentId] ?? {}
}

export function savedAnomalySourceSnapshotForAgent(agentId: string) {
  return normalizeAnomalySourceSnapshot(savedConfigForAgent(agentId)?.lastAnomalySourceSnapshot)
}

function configuredDefaultAgentId(meta: any, catalog: any = null, agents: any[] = displayAgents(meta)) {
  const candidate = String(meta?.defaultAgentId ?? catalog?.defaultAgentId ?? "").trim()
  if (!candidate) return ""
  return agents.some((item: any) => item?.id === candidate) ? candidate : ""
}

function appliedDefaultAgentIdForOwner(ownerId = activeOwnerId()) {
  return readAppliedDefaultAgents()[ownerId] ?? ""
}

function markDefaultAgentApplied(agentId: string, ownerId = activeOwnerId()) {
  const normalized = String(agentId ?? "").trim()
  if (!normalized || !ownerId) return
  const byOwner = readAppliedDefaultAgents()
  if (byOwner[ownerId] === normalized) return
  writeAppliedDefaultAgents({ ...byOwner, [ownerId]: normalized })
}

export function markDefaultAgentAppliedForMeta(meta: any, ownerId = activeOwnerId(), catalog: any = null) {
  const defaultAgentId = configuredDefaultAgentId(meta, catalog, displayAgents(meta))
  if (defaultAgentId) {
    markDefaultAgentApplied(defaultAgentId, ownerId)
  }
}

function savedCurrentAgentId(ownerId = activeOwnerId()) {
  const saved = webappOwnerSelection(ownerId)
  const legacy = legacyOwnerSelection(ownerId)
  const fallback = webappFallbackSelection(ownerId)
  return saved?.currentAgentId ?? legacy?.currentAgentId ?? fallback?.currentAgentId ?? ""
}

function displayAgents(meta: any = null) {
  return meta?.displayAgents ?? meta?.agents ?? []
}

function displayWEngines(meta: any = null) {
  return meta?.displayWEngines ?? meta?.wEngines ?? []
}

export function defaultBuffIdsFor(agent: any, cinemaLevel: number, wEngine: any) {
  const ids: string[] = []
  if (agent?.combatBuffs?.corePassive?.scope === "inCombat" && agent.combatBuffs.corePassive.defaultChecked !== false) {
    ids.push(`agent:${agent.id}.corePassive`)
  }
  if (agent?.combatBuffs?.additionalAbility?.scope === "inCombat" && agent.combatBuffs.additionalAbility.defaultChecked !== false) {
    ids.push(`agent:${agent.id}.additionalAbility`)
  }
  for (const buff of Array.isArray(agent?.combatBuffs?.skillBuffs) ? agent.combatBuffs.skillBuffs : []) {
    if (buff?.id && buff?.scope === "inCombat" && buff?.defaultChecked === true) {
      ids.push(`agent:${agent.id}.skill.${buff.id}`)
    }
  }
  for (const buff of agent?.combatBuffs?.cinemaBuffs ?? []) {
    if (buff?.scope === "inCombat" && Number(cinemaLevel) >= Number(buff?.cinemaLevel ?? 99)) {
      ids.push(`agent:${agent.id}.cinema.${buff.cinemaLevel}`)
    }
  }
  const wEngineSelfBuff = wEngine?.effect?.selfBuff ?? wEngine?.selfBuff ?? wEngine?.effect?.buff ?? wEngine?.passive
  const wEngineTeamBuff = wEngine?.effect?.teamBuff ?? wEngine?.teamBuff
  if (wEngineSelfBuff?.scope === "inCombat") {
    ids.push(`wEngine:${wEngine.id}.self`)
  }
  if (wEngineTeamBuff?.scope === "inCombat") {
    ids.push(`wEngine:${wEngine.id}.team`)
  }
  return ids
}

function defaultSkillLevels() {
  return Object.fromEntries(SKILL_CATEGORIES.map(category => [category, 12]))
}

function authoredSkillLevels(agent: any, cinemaLevel = 0, potentialLevel = 0) {
  return defaultDamageConfig(agent, cinemaLevel, potentialLevel)?.skillLevelsByCategory ?? {}
}

function shouldAdoptAuthoredSkillLevels(current: Record<string, any>, agent: any, cinemaLevel: number, potentialLevel: number) {
  const expected = {
    ...defaultSkillLevels(),
    ...authoredSkillLevels(agent, cinemaLevel, potentialLevel),
  }
  return SKILL_CATEGORIES.every(category => Number(current?.[category] ?? 12) === Number(expected[category] ?? 12))
}

function normalizeStoredMode(mode: any) {
  return mode === "percent" ? "pct" : mode ?? "flat"
}

function customAddedBuffs(addedBuffs: any[] = []) {
  return (Array.isArray(addedBuffs) ? addedBuffs : []).filter(item => item?.sourceKind === "custom")
}

function customManualStats(addedBuffs: any[] = [], meta: any = null) {
  return customAddedBuffs(addedBuffs).flatMap(item =>
    (item.stats ?? [])
      .map((stat: any, index: number) => normalizeCustomBuffStat({
        ...stat,
        id: stat?.id ?? `${item.id}.${index + 1}`,
        label: stat?.label ?? item.label,
        mode: normalizeStoredMode(stat?.mode),
      }, meta))
      .filter(Boolean),
  )
}

function customManualEffects(addedBuffs: any[] = []) {
  return customAddedBuffs(addedBuffs).flatMap(item =>
    (item.effects ?? [])
      .map((effect: any, index: number) => normalizeCustomBuffEffect({
        ...effect,
        id: effect?.id ?? `${item.id}.${index + 1}`,
        mode: normalizeStoredMode(effect?.mode),
      }))
      .filter(Boolean)
      .map((effect: any, index: number) => ({
        id: `${item.id}.${index + 1}`,
        label: `${nameOf(item) || item.label || "自定义 Buff"}｜${effect.label ?? effect.stat ?? effect.kind ?? "效果"}`,
        effects: [effect],
      })),
  )
}

function addedBuffRuntimeInputs(addedBuffs: any[] = []) {
  const entries: Array<[string, any]> = []
  for (const item of Array.isArray(addedBuffs) ? addedBuffs : []) {
    if (item?.runtime && typeof item.runtime === "object" && !Array.isArray(item.runtime)) {
      if (item.sourceKind === "teammateDriveDisc4pc" && item.setId) {
        entries.push([`teammateDriveDisc4pc:${item.setId}`, clone(item.runtime)])
      } else if (item.id) {
        entries.push([String(item.id), clone(item.runtime)])
      }
    }
  }
  return Object.fromEntries(entries)
}

function activeWEngineTeamReferences(addedBuffs: any[] = [], meta: any = null) {
  return (Array.isArray(addedBuffs) ? addedBuffs : []).filter(item => {
    if (item?.sourceKind !== "wEngineTeam" || !item?.id) {
      return false
    }
    return Boolean(wEngineForTeamBuffId(meta, String(item.id)))
  })
}

function wEngineTeamModificationLevelsFromAddedBuffs(addedBuffs: any[] = [], meta: any = null) {
  return Object.fromEntries(
    (Array.isArray(addedBuffs) ? addedBuffs : [])
      .filter(item => item?.sourceKind === "wEngineTeam" && item?.id)
      .map(item => {
        const wEngine = wEngineForTeamBuffId(meta, String(item.id))
        return [
          String(item.id),
          clampWEngineModificationLevel(item.wEngineModificationLevel, wEngine ?? {}),
        ]
      }),
  )
}

function driveDiscSetById(catalog: any, setId: string) {
  if (!setId) {
    return null
  }
  const map = catalog?.driveDiscSetsMap
  if (map && typeof map.get === "function") {
    return map.get(setId) ?? null
  }
  return (catalog?.driveDiscSets ?? []).find((set: any) => set?.id === setId) ?? null
}

function legacyDriveDiscFourPieceBuff(fourPiece: any) {
  if (!fourPiece || fourPiece.selfBuff || !effectRules(fourPiece).length) {
    return null
  }
  return {
    scope: "inCombat",
    condition: fourPiece.condition ?? null,
    durationSeconds: fourPiece.durationSeconds ?? null,
    cooldownSeconds: fourPiece.cooldownSeconds ?? null,
    appliesToOutOfCombatPanel: false,
    ...(fourPiece.coverage ? { coverage: fourPiece.coverage } : {}),
    effects: effectRules(fourPiece),
  }
}

function driveDiscFourPieceSelfBuff(set: any) {
  const fourPiece = set?.fourPiece
  const buff = fourPiece?.selfBuff ?? legacyDriveDiscFourPieceBuff(fourPiece)
  return effectRules(buff).length ? { ...buff, scope: "inCombat" } : null
}

function driveDiscFourPieceTeamBuff(set: any) {
  const buff = set?.fourPiece?.teamBuff ?? null
  return effectRules(buff).length ? { ...buff, scope: "inCombat" } : null
}

export function activeDriveDisc4pcBuffIds(catalog: any, driveDiscs: any[] = []) {
  const counts = new Map<string, number>()
  for (const disc of driveDiscs ?? []) {
    const setId = String(disc?.setId ?? "")
    if (setId) {
      counts.set(setId, (counts.get(setId) ?? 0) + 1)
    }
  }
  const ids: string[] = []
  for (const [setId, count] of counts.entries()) {
    if (count < 4) {
      continue
    }
    const set = driveDiscSetById(catalog, setId)
    if (driveDiscFourPieceSelfBuff(set)) {
      ids.push(`driveDisc4pc:${setId}.self`)
    }
    if (driveDiscFourPieceTeamBuff(set)) {
      ids.push(`driveDisc4pc:${setId}.team`)
    }
  }
  return ids
}

export function activeDriveDisc4pcRuntimeInputs(catalog: any, driveDiscs: any[] = [], settings: any = {}) {
  if (settings?.fourPieceBuffMode !== "manual") {
    return {}
  }
  const source = settings?.fourPieceBuffRuntimeInputs
  if (!source || typeof source !== "object" || Array.isArray(source)) {
    return {}
  }
  return Object.fromEntries(
    activeDriveDisc4pcBuffIds(catalog, driveDiscs)
      .map(id => [id, source[id]] as [string, any])
      .filter(([, runtime]) => runtime && typeof runtime === "object" && !Array.isArray(runtime))
      .map(([id, runtime]) => [id, JSON.parse(JSON.stringify(runtime))]),
  )
}

export const useBuildStore = defineStore("build", {
  state: () => ({
    agentId: "",
    agentLevel: 60,
    coreSkillLevel: "none" as string | number,
    cinemaLevel: 0,
    potentialLevel: 0,
    skillLevels: defaultSkillLevels() as Record<string, any>,
    wEngineId: "",
    wEngineLevel: 60,
    wEngineModificationLevel: 1,
    selectedBuffIds: [] as string[],
    addedBuffs: [] as any[],
    runtimeInputs: {} as Record<string, any>,
    manuallyUncheckedDefaultBuffIds: [] as string[],
    janeFrenzySplitVersion: 0,
    zhaoAdditionalSplitVersion: 0,
    buffPickerState: null as BuffPickerState | null,
    targetConfig: defaultTargetConfig() as any,
    damageConfig: defaultDamageConfig() as any,
    discMode: "manual" as DiscMode,
    manualDriveDiscIdsBySlot: {} as Record<string, string>,
    selectedLoadoutId: "",
    selectedOptimizedRank: 0,
    result: null as any,
    outOfCombat: null as any,
    lastAnomalySourceSnapshot: null as any,
    error: "",
  }),
  getters: {
    title(state) {
      return state.agentId || "未选择角色"
    },
    loadedOwnerId(): string {
      return contextForStore(this).loadedOwnerId.value
    },
    externalSyncConflict(): string {
      return contextForStore(this).externalSyncConflict.value
    },
  },
  actions: {
    initialize(catalog: any, meta: any, options: { preserveSavedSelection?: boolean; ownerId?: string | null } = {}) {
      const ctx = contextForStore(this)
      const agents = displayAgents(meta)
      const ownerId = String(options.ownerId || activeOwnerId() || "default")
      ctx.loadedOwnerId.value = ownerId
      ctx.externalSyncConflict.value = ""
      ctx.blocked = false
      ctx.generation += 1
      ctx.baselines.clear()
      const savedAgentId = savedCurrentAgentId(ownerId)
      const defaultAgentId = configuredDefaultAgentId(meta, catalog, agents)
      const shouldApplyFeaturedDefault = Boolean(
        !options.preserveSavedSelection
        && defaultAgentId
        && appliedDefaultAgentIdForOwner(ownerId) !== defaultAgentId,
      )
      const initialAgentId = shouldApplyFeaturedDefault
        ? defaultAgentId
        : (savedAgentId || defaultAgentId || agents[0]?.id || "")
      const agent = agents.find((item: any) => item.id === initialAgentId)
        ?? (defaultAgentId ? agents.find((item: any) => item.id === defaultAgentId) : null)
        ?? agents[0]
      if (!agent) {
        this.agentId = ""
        this.wEngineId = ""
        this.result = null
        this.outOfCombat = null
        return
      }
      if (defaultAgentId) {
        markDefaultAgentApplied(defaultAgentId, ownerId)
      }
      this.applyAgentConfig(agent.id, meta, savedConfigForAgent(agent.id, ownerId))
    },
    applyAgentConfig(agentId: string, meta: any, config: any = {}) {
      const ctx = contextForStore(this)
      const agents = displayAgents(meta)
      const agent = agents.find((item: any) => item.id === agentId)
      if (!agent) {
        return
      }
      const ownerId = ctx.loadedOwnerId.value || activeOwnerId()
      if (!ctx.loadedOwnerId.value) {
        ctx.loadedOwnerId.value = ownerId
      }
      const defaultAgentId = configuredDefaultAgentId(meta, null, agents)
      if (defaultAgentId) {
        markDefaultAgentApplied(defaultAgentId, ownerId)
      }
      const availableWEngines = displayWEngines(meta)
      const wEngineId = defaultWEngineIdForAgent(availableWEngines, agentId, config.wEngineId)
      const wEngine = availableWEngines.find((item: any) => item.id === wEngineId)
      const combat = config.combat ?? {}
      const rawDamageConfig = config.damage ?? config.damageConfig
      const useDefaultTeammates = config.buffPickerState === undefined
        && config.selectedBuffIds === undefined && combat.activeBuffIds === undefined
      const defaultTeammateState = useDefaultTeammates && agent.defaultTeammates?.length
        ? normalizeBuffPickerState({ teammateSlots: agent.defaultTeammates ?? [] })
        : null
      const defaultTeamSpecialties = [
        agent?.specialty,
        ...(defaultTeammateState?.teammateSlots ?? []).map(slot => {
          if (!slot) return ""
          const group = (meta.teammateCombatBuffGroups ?? []).find((item: any) => item.id === slot.teammateId)
          return group?.specialty ?? ""
        }),
      ]
      const defaultTeammateBuffIds = (defaultTeammateState?.teammateSlots ?? []).flatMap(slot => {
        if (!slot) return []
        const group = (meta.teammateCombatBuffGroups ?? []).find((item: any) => item.id === slot.teammateId)
        return (group?.buffs ?? []).filter((buff: any) => !isTeammatePotentialBuff(buff)
          && (teammateCinemaLevel(buff) ?? 0) <= slot.cinemaLevel
          && (teammateCinemaLevel(buff) !== null || shouldAutoSelectTeammateBuff(buff, defaultTeamSpecialties))).map((buff: any) => buff.id)
      })
      if (defaultTeammateState) {
        defaultTeammateState.origin = 'adminDefault'
        defaultTeammateState.defaultFingerprint = teammateDefaultFingerprint(agent, defaultTeammateState, defaultTeammateBuffIds)
      }

      this.agentId = agent.id
      this.agentLevel = numeric(config.agentLevel, 60)
      this.coreSkillLevel = config.coreSkillLevel ?? coreSkillDefaultLevel(agent)
      this.cinemaLevel = numeric(config.cinemaLevel, 0)
      this.potentialLevel = normalizePotentialLevel(
        agent,
        config.potentialLevel,
        agent?.potentialVision?.defaultLevel ?? 0,
      )
      const authoredLevels = authoredSkillLevels(agent, this.cinemaLevel, this.potentialLevel)
      const explicitLevels = config.skillLevels
        ?? config.skillLevelsByCategory
        ?? config.damage?.skillLevelsByCategory
        ?? {}
      const legacyDefaultLevels = rawDamageConfig?.mode === "adminDefault"
        && Object.keys(authoredLevels).length > 0
        && Object.keys(explicitLevels).length > 0
        && Object.values(explicitLevels).every(value => Number(value) === 12)
      this.skillLevels = {
        ...defaultSkillLevels(),
        ...authoredLevels,
        ...(legacyDefaultLevels ? {} : explicitLevels),
      }
      this.wEngineId = wEngineId
      this.wEngineLevel = numeric(config.wEngineLevel, 60)
      this.wEngineModificationLevel = clampWEngineModificationLevel(config.wEngineModificationLevel ?? 1, wEngine)
      const rawTargetConfig = config.targetConfig ?? rawDamageConfig?.target ?? rawDamageConfig?.targetConfig ?? {}
      const legacyBossEncounterId = String(rawTargetConfig?.bossEncounterId ?? "")
      const rawSelectedBuffIds = stringArray(combat.activeBuffIds ?? config.selectedBuffIds ?? defaultTeammateBuffIds)
        .map(id => normalizeTeammateBuffId(normalizeWEngineBuffId(meta, id)))
      const normalizedTeammateState = normalizeTeammateBuffState(
        rawSelectedBuffIds,
        combat.runtimeInputs ?? config.runtimeInputs ?? {},
      )
      const normalizedFieldSelection = normalizeFieldBuffSelection(
        normalizedTeammateState.ids,
        normalizedTeammateState.runtimeInputs,
        meta,
      )
      const selectedWithLegacyBoss = legacyBossEncounterId && !normalizedFieldSelection.selectedIds.includes(legacyBossEncounterId)
        ? [...normalizedFieldSelection.selectedIds, legacyBossEncounterId]
        : normalizedFieldSelection.selectedIds
      const normalizedPyroisSelection = normalizePyroisBuffSelection(
        agent,
        selectedWithLegacyBoss,
        normalizedFieldSelection.runtimeInputs,
      )
      const normalizedBossSelection = normalizeBossBuffSelection(
        normalizedPyroisSelection.selectedIds,
        normalizedPyroisSelection.runtimeInputs,
        meta,
        legacyBossEncounterId,
      )
      this.selectedBuffIds = normalizedBossSelection.selectedIds
      this.addedBuffs = normalizeAddedBuffs(combat.addedBuffs ?? config.addedBuffs, meta)
      this.runtimeInputs = normalizeAgentSkillBuffRuntimeInputs(agent, normalizedBossSelection.runtimeInputs)
      const manuallyUncheckedDefaultBuffIds = stringArray(combat.manuallyUncheckedDefaultBuffIds)
      this.manuallyUncheckedDefaultBuffIds = normalizedPyroisSelection.migrated
        ? manuallyUncheckedDefaultBuffIds.filter(id => id !== PYROIS_CORE_PASSIVE_BUFF_ID)
        : manuallyUncheckedDefaultBuffIds
      const frenzy = normalizeJaneFrenzySplit(agent, config, this.selectedBuffIds, this.runtimeInputs, this.manuallyUncheckedDefaultBuffIds)
      this.runtimeInputs = frenzy.runtimeInputs
      this.manuallyUncheckedDefaultBuffIds = frenzy.uncheckedIds
      this.janeFrenzySplitVersion = frenzy.version
      this.buffPickerState = normalizePersistedBuffPickerState(config.buffPickerState) ?? defaultTeammateState
      const zhaoSplit = normalizeZhaoAdditionalAbilitySplit(
        agent,
        meta,
        config,
        this.selectedBuffIds,
        this.runtimeInputs,
        this.buffPickerState,
      )
      this.selectedBuffIds = zhaoSplit.selectedIds
      this.runtimeInputs = zhaoSplit.runtimeInputs
      this.zhaoAdditionalSplitVersion = zhaoSplit.version
      this.damageConfig = ensureSingleSkillEventsUnlocked(
        normalizeDamageConfig({
          ...(rawDamageConfig ?? {}),
          target: rawDamageConfig?.target ?? rawTargetConfig,
          ...(legacyDefaultLevels ? { skillLevelsByCategory: authoredLevels } : {}),
        }, agent, this.cinemaLevel, this.potentialLevel),
        agent,
        meta,
        this.cinemaLevel,
        this.skillLevels,
      )
      this.targetConfig = normalizeTargetConfig(legacyBossEncounterId ? {
        ...rawTargetConfig,
        presetId: "normal-boss",
        defense: 952.8,
        resistanceByElement: Object.fromEntries(ELEMENTS.map(element => [element, 0])),
      } : rawTargetConfig)
      this.discMode = normalizeDiscMode(config.discMode ?? config.driveDiscMode ?? config.mode)
      this.manualDriveDiscIdsBySlot = stringRecord(
        config.manualDriveDiscIdsBySlot
          ?? config.manualDriveDiscsBySlot
          ?? config.driveDiscIdsBySlot,
      )
      this.selectedLoadoutId = String(config.selectedLoadoutId ?? config.loadoutId ?? "")
      this.selectedOptimizedRank = numeric(config.selectedOptimizedRank, 0)
      this.lastAnomalySourceSnapshot = normalizeAnomalySourceSnapshot(config.lastAnomalySourceSnapshot)
      recordLoadedAgentBaseline(ctx, ownerId, agent.id)
    },
    wEnginesForAgent(meta: any) {
      const agent = displayAgents(meta).find((item: any) => item.id === this.agentId)
      return sortWEnginesForAgent(displayWEngines(meta), agent)
    },
    selectAgent(agentId: string, meta: any) {
      const ctx = contextForStore(this)
      const ownerId = ctx.loadedOwnerId.value || activeOwnerId()
      this.applyAgentConfig(agentId, meta, savedConfigForAgent(agentId, ownerId))
      this.persist()
    },
    setCinemaLevel(level: number, meta: any = null) {
      const nextLevel = Math.max(0, Math.min(6, Math.trunc(numeric(level, 0))))
      const previousLevel = this.cinemaLevel
      const agent = meta?.agents?.find((item: any) => item.id === this.agentId)
      const adoptAuthoredLevels = shouldAdoptAuthoredSkillLevels(
        this.skillLevels,
        agent,
        previousLevel,
        this.potentialLevel,
      )
      this.cinemaLevel = nextLevel
      if (this.damageConfig?.mode === "adminDefault") {
        const nextAuthoredLevels = authoredSkillLevels(agent, this.cinemaLevel, this.potentialLevel)
        const sourceConfig = adoptAuthoredLevels && Object.keys(nextAuthoredLevels).length
          ? { ...this.damageConfig, skillLevelsByCategory: nextAuthoredLevels }
          : this.damageConfig
        this.damageConfig = normalizeDamageConfig(sourceConfig, agent, this.cinemaLevel, this.potentialLevel)
        if (adoptAuthoredLevels) {
          this.skillLevels = {
            ...this.skillLevels,
            ...this.damageConfig.skillLevelsByCategory,
          }
        }
      } else if (isSingleSkillDamageMode(this.damageConfig?.mode)) {
        this.damageConfig = ensureSingleSkillEventsUnlocked(
          this.damageConfig,
          agent,
          meta,
          this.cinemaLevel,
          this.skillLevels,
        )
      } else if (Array.isArray(this.damageConfig?.events) && this.damageConfig.events.some((event: any) => isReleaseSettlement(event))) {
        this.damageConfig = normalizeDamageConfig(this.damageConfig, agent, this.cinemaLevel, this.potentialLevel)
      }
      this.persist()
    },
    setPotentialLevel(level: number, meta: any = null) {
      const agent = meta?.agents?.find((item: any) => item.id === this.agentId)
      this.potentialLevel = normalizePotentialLevel(agent, level, 0)
      if (this.damageConfig?.mode === "adminDefault") {
        this.damageConfig = normalizeDamageConfig(this.damageConfig, agent, this.cinemaLevel, this.potentialLevel)
      }
      this.persist()
    },
    selectWEngine(id: string, meta: any) {
      const wEngine = displayWEngines(meta).find((item: any) => item.id === id)
      if (!wEngine) {
        return
      }
      this.wEngineId = id
      this.wEngineModificationLevel = clampWEngineModificationLevel(this.wEngineModificationLevel, wEngine)
      this.persist()
    },
    updateSkillLevel(categoryId: string, level: any) {
      this.skillLevels = {
        ...this.skillLevels,
        [categoryId]: level,
      }
      this.damageConfig = {
        ...this.damageConfig,
        skillLevelsByCategory: {
          ...(this.damageConfig.skillLevelsByCategory ?? {}),
          [categoryId]: level,
        },
      }
      this.persist()
    },
    /** 一次设置多个技能类别的等级，只持久化一次 */
    updateSkillLevels(levels: Record<string, any>) {
      if (!Object.keys(levels).length) return
      this.skillLevels = {
        ...this.skillLevels,
        ...levels,
      }
      this.damageConfig = {
        ...this.damageConfig,
        skillLevelsByCategory: {
          ...(this.damageConfig.skillLevelsByCategory ?? {}),
          ...levels,
        },
      }
      this.persist()
    },
    setDamageConfig(config: any, agent: any = null) {
      const hasTargetConfig = Object.prototype.hasOwnProperty.call(config ?? {}, "target")
        || Object.prototype.hasOwnProperty.call(config ?? {}, "targetConfig")
      if (hasTargetConfig) {
        this.targetConfig = normalizeTargetConfig(config.target ?? config.targetConfig)
      }
      this.damageConfig = normalizeDamageConfig(config, agent, this.cinemaLevel, this.potentialLevel)
      if (this.damageConfig.mode === "adminDefault"
        && Object.keys(this.damageConfig.skillLevelsByCategory ?? {}).length > 0) {
        this.skillLevels = {
          ...this.skillLevels,
          ...this.damageConfig.skillLevelsByCategory,
        }
      }
      this.persist()
    },
    setTargetConfig(target: any) {
      this.targetConfig = normalizeTargetConfig(target)
      this.persist()
    },
    activeBossBuff(meta: any) {
      const bosses = bossBuffList(meta)
      const byId = new Map(bosses.map((buff: any) => [String(buff.id), buff]))
      const selectedId = this.selectedBuffIds.find(id => byId.has(String(id)))
      return selectedId ? (byId.get(String(selectedId)) ?? null) : null
    },
    effectiveTargetConfig(meta: any) {
      const boss = this.activeBossBuff(meta)
      if (boss?.target && typeof boss.target === "object") {
        return resolveBossTargetConfig(boss, this.targetConfig)
      }
      return clone(this.targetConfig)
    },
    exitBossTargetToCustom(meta: any, nextCustomTarget?: any) {
      const boss = this.activeBossBuff(meta)
      const seed = nextCustomTarget ?? (boss?.target ? resolveBossTargetConfig(boss, this.targetConfig) : this.targetConfig)
      const matchingPresetId = Object.entries(TARGET_PRESET_DEFENSES)
        .find(([, defense]) => Math.abs(defense - roundTargetDefense(seed?.defense, 952.8)) < 1e-9)?.[0]
      this.targetConfig = normalizeTargetConfig({
        ...seed,
        presetId: seed?.presetId && seed.presetId !== "boss" ? seed.presetId : (matchingPresetId ?? "custom"),
      })
      if (boss) {
        this.selectedBuffIds = this.selectedBuffIds.filter(id => id !== boss.id)
        if (this.runtimeInputs && Object.prototype.hasOwnProperty.call(this.runtimeInputs, boss.id)) {
          const nextRuntime = { ...this.runtimeInputs }
          delete nextRuntime[boss.id]
          this.runtimeInputs = nextRuntime
        }
      }
      this.persist()
    },
    async applyCalculationAndTargetConfig(
      payload: { damageConfig: any; targetConfig?: any; detachBoss?: boolean },
      agent: any = null,
      meta: any = null,
    ): Promise<void> {
      const nextDamageConfig = normalizeDamageConfig(
        payload?.damageConfig,
        agent,
        this.cinemaLevel,
        this.potentialLevel,
      )
      const nextSkillLevels = nextDamageConfig.mode === "adminDefault"
        && Object.keys(nextDamageConfig.skillLevelsByCategory ?? {}).length > 0
        ? {
            ...this.skillLevels,
            ...nextDamageConfig.skillLevelsByCategory,
          }
        : clone(this.skillLevels)
      const boss = meta ? this.activeBossBuff(meta) : null
      let nextTargetConfig = clone(this.targetConfig)
      let nextSelectedBuffIds = clone(this.selectedBuffIds) as string[]
      let nextAddedBuffs = clone(this.addedBuffs)
      let nextRuntimeInputs = clone(this.runtimeInputs) as Record<string, any>
      let nextManuallyUncheckedDefaultBuffIds = clone(this.manuallyUncheckedDefaultBuffIds) as string[]

      if (payload?.detachBoss) {
        const seed = payload.targetConfig
          ?? (boss?.target ? resolveBossTargetConfig(boss, this.targetConfig) : this.targetConfig)
        const matchingPresetId = Object.entries(TARGET_PRESET_DEFENSES)
          .find(([, defense]) => Math.abs(defense - roundTargetDefense(seed?.defense, 952.8)) < 1e-9)?.[0]
        nextTargetConfig = normalizeTargetConfig({
          ...seed,
          presetId: seed?.presetId && seed.presetId !== "boss" ? seed.presetId : (matchingPresetId ?? "custom"),
        })
        if (boss) {
          const bossId = String(boss.id)
          nextSelectedBuffIds = nextSelectedBuffIds.filter(id => id !== bossId)
          nextAddedBuffs = nextAddedBuffs.filter((item: any) => String(item?.id ?? "") !== bossId)
          nextManuallyUncheckedDefaultBuffIds = nextManuallyUncheckedDefaultBuffIds.filter(id => id !== bossId)
          if (nextRuntimeInputs && Object.prototype.hasOwnProperty.call(nextRuntimeInputs, bossId)) {
            delete nextRuntimeInputs[bossId]
          }
        }
      } else if (payload?.targetConfig) {
        if (boss?.target && typeof boss.target === "object") {
          nextTargetConfig = normalizeTargetConfig({
            ...this.targetConfig,
            stunMultiplierPercent: payload.targetConfig.stunMultiplierPercent ?? this.targetConfig.stunMultiplierPercent,
          })
        } else {
          nextTargetConfig = normalizeTargetConfig(payload.targetConfig)
        }
      }

      const patch: Record<string, any> = {
        damageConfig: nextDamageConfig,
        skillLevels: nextSkillLevels,
        targetConfig: nextTargetConfig,
        ...(payload?.detachBoss ? {
          selectedBuffIds: nextSelectedBuffIds,
          addedBuffs: nextAddedBuffs,
          runtimeInputs: nextRuntimeInputs,
          manuallyUncheckedDefaultBuffIds: nextManuallyUncheckedDefaultBuffIds,
        } : {}),
      }
      const ctx = contextForStore(this)
      const startGeneration = ctx.generation
      const snapshot = { ...buildPersistSnapshotFor(this), ...patch }
      if (this.agentId) {
        await persistBuildSnapshot(snapshot, { rollbackOnFailure: true }, ctx, this)
      }
      if (
        ctx.generation === startGeneration
        && (!this.agentId || (
          ctx.loadedOwnerId.value === snapshot.ownerId
          && activeOwnerId() === snapshot.ownerId
          && this.agentId === snapshot.agentId
        ))
      ) {
        this.$patch(state => {
          state.damageConfig = nextDamageConfig
          state.skillLevels = nextSkillLevels
          state.targetConfig = nextTargetConfig
          if (payload?.detachBoss) {
            state.selectedBuffIds = nextSelectedBuffIds
            state.addedBuffs = nextAddedBuffs
            state.runtimeInputs = nextRuntimeInputs
            state.manuallyUncheckedDefaultBuffIds = nextManuallyUncheckedDefaultBuffIds
          }
        })
      }
    },
    setRuntimeInputs(runtimeInputs: Record<string, any>) {
      this.runtimeInputs = runtimeInputs && typeof runtimeInputs === "object" ? runtimeInputs : {}
      this.persist()
    },
    upsertDamageEvent(event: any) {
      const next = normalizeDamageEvent(event)
      if (!next) return
      const events = [...(this.damageConfig.events ?? [])]
      const index = events.findIndex((item: any) => item.id === next.id)
      if (index >= 0) {
        events[index] = next
      } else {
        events.push(next)
      }
      this.setDamageConfig({
        ...this.damageConfig,
        selectedEventId: next.id,
        events,
      })
    },
    removeDamageEvent(id: string) {
      const events = (this.damageConfig.events ?? []).filter((event: any) => event.id !== id)
      const fallbackKind = this.damageConfig?.mode === "sharp"
        ? "sharp"
        : this.damageConfig?.mode === "sheer" ? "sheer" : "direct"
      this.setDamageConfig({
        ...this.damageConfig,
        selectedEventId: events[0]?.id,
        events: events.length ? events : [defaultEvent(fallbackKind, `${fallbackKind}-1`)],
      })
    },
    applyBuffState(payload: any, meta: any) {
      const selectedIds = stringArray(payload?.selectedBuffIds ?? payload?.activeBuffIds)
      const normalizedTeammateState = normalizeTeammateBuffState(
        selectedIds,
        payload?.runtimeInputs && typeof payload.runtimeInputs === "object"
          ? payload.runtimeInputs
          : this.runtimeInputs,
      )
      const normalizedFieldSelection = normalizeFieldBuffSelection(
        normalizedTeammateState.ids,
        normalizedTeammateState.runtimeInputs,
        meta,
      )
      const addedBuffs = Array.isArray(payload?.addedBuffs) ? normalizeAddedBuffs(payload.addedBuffs, meta) : this.addedBuffs
      const defaultIds = this.defaultBuffIds(meta)
      const agent = meta?.agents?.find((item: any) => item.id === this.agentId)
      const normalizedPyroisSelection = normalizePyroisBuffSelection(agent, normalizedFieldSelection.selectedIds, normalizedFieldSelection.runtimeInputs)
      const normalizedBossSelection = normalizeBossBuffSelection(
        normalizedPyroisSelection.selectedIds,
        normalizedPyroisSelection.runtimeInputs,
        meta,
      )
      this.selectedBuffIds = normalizedBossSelection.selectedIds.filter(id => !defaultIds.includes(id))
      this.addedBuffs = addedBuffs
      this.runtimeInputs = normalizeAgentSkillBuffRuntimeInputs(agent, normalizedBossSelection.runtimeInputs)
      this.manuallyUncheckedDefaultBuffIds = defaultIds.filter(id => !normalizedPyroisSelection.selectedIds.includes(id))
      if (Object.prototype.hasOwnProperty.call(payload ?? {}, "buffPickerState")) {
        this.buffPickerState = normalizeBuffPickerState(payload.buffPickerState)
      }
      this.persist()
    },
    buffSaveFingerprint(): string {
      return JSON.stringify(buildPersistSnapshotFor(this))
    },
    async saveBuffState(payload: any, meta: any, options: BuildPersistOptions) {
      const selectedIds = stringArray(payload?.selectedBuffIds)
      const defaults = this.defaultBuffIds(meta)
      const agent = meta?.agents?.find((item: any) => item.id === this.agentId)
      const pyrois = normalizePyroisBuffSelection(agent, selectedIds, payload.runtimeInputs ?? {})
      const boss = normalizeBossBuffSelection(pyrois.selectedIds, pyrois.runtimeInputs, meta)
      const skillLevelsPatch = payload?.skillLevels && typeof payload.skillLevels === "object"
        ? {
            skillLevels: {
              ...this.skillLevels,
              ...Object.fromEntries(
                Object.entries(payload.skillLevels)
                  .filter(([, level]) => Number.isFinite(Number(level)))
                  .map(([key, level]) => [key, Number(level)]),
              ),
            },
          }
        : {}
      const nextSelectedBuffIds = boss.selectedIds.filter(id => !defaults.includes(id))
      const nextRuntimeInputs = normalizeAgentSkillBuffRuntimeInputs(agent, boss.runtimeInputs)
      const nextBuffPickerState = normalizePersistedBuffPickerState(payload.buffPickerState)
      const patch = {
        selectedBuffIds: nextSelectedBuffIds,
        addedBuffs: normalizeAddedBuffs(payload.addedBuffs, meta),
        runtimeInputs: nextRuntimeInputs,
        manuallyUncheckedDefaultBuffIds: defaults.filter(id => !pyrois.selectedIds.includes(id)),
        buffPickerState: nextBuffPickerState,
        zhaoAdditionalSplitVersion: hasZhaoBuffReference(nextSelectedBuffIds, nextRuntimeInputs, nextBuffPickerState)
          ? Math.max(1, this.zhaoAdditionalSplitVersion)
          : this.zhaoAdditionalSplitVersion,
        ...skillLevelsPatch,
      }
      const snapshot = { ...buildPersistSnapshotFor(this), ...patch }
      const ctx = contextForStore(this)
      const startGeneration = ctx.generation
      await persistBuildSnapshot(snapshot, { ...options, rollbackOnFailure: true }, ctx, this)
      if (ctx.generation === startGeneration && ctx.loadedOwnerId.value === snapshot.ownerId && activeOwnerId() === snapshot.ownerId && this.agentId === snapshot.agentId) {
        // Replace nested Buff documents: a deep merge would retain overrides
        // and runtime fields that an explicit resync has just removed.
        this.$patch(state => { Object.assign(state, patch) })
      }
    },
    needsLegacyTeammateReset(meta: any): boolean {
      if (!this.agentId || this.buffPickerState) return false
      const groups = buildCombatBuffGroups({
        meta,
        agentId: this.agentId,
        coreSkillLevel: String(this.coreSkillLevel),
        cinemaLevel: this.cinemaLevel,
        potentialLevel: this.potentialLevel,
        wEngineId: this.wEngineId,
        wEngineModificationLevel: this.wEngineModificationLevel,
        addedBuffs: this.addedBuffs,
      })
      const activeIds = this.activeBuffIds(meta)
      return selectedTeammateOwnerIds(groups.teammate, activeIds).size >= 3
    },
    async prepareBuffPicker(meta: any): Promise<boolean> {
      if (!this.needsLegacyTeammateReset(meta)) return false
      const groups = buildCombatBuffGroups({
        meta,
        agentId: this.agentId,
        coreSkillLevel: String(this.coreSkillLevel),
        cinemaLevel: this.cinemaLevel,
        potentialLevel: this.potentialLevel,
        wEngineId: this.wEngineId,
        wEngineModificationLevel: this.wEngineModificationLevel,
        addedBuffs: this.addedBuffs,
      })
      const activeIds = this.activeBuffIds(meta)

      const defaultIds = new Set(this.defaultBuffIds(meta))
      const preservedIds = new Set([
        ...groups.self.map(buff => String(buff.id)),
        ...groups.selfWEngine.map(buff => String(buff.id)),
        ...defaultIds,
      ])
      const snapshot = buildPersistSnapshotFor(this)
      const uncheckedDefaults = new Set(snapshot.manuallyUncheckedDefaultBuffIds)
      // A legacy added-only reference may activate the equipped engine's team
      // effect. Keep that selection before removing all added references.
      snapshot.selectedBuffIds = [...new Set([
        ...snapshot.selectedBuffIds.filter(id => preservedIds.has(id)),
        ...activeIds.filter(id => preservedIds.has(id) && (!defaultIds.has(id) || uncheckedDefaults.has(id))),
      ])]
      snapshot.runtimeInputs = Object.fromEntries(Object.entries({
        ...addedBuffRuntimeInputs(snapshot.addedBuffs),
        ...snapshot.runtimeInputs,
      })
        .filter(([id]) => preservedIds.has(id)))
      snapshot.addedBuffs = []
      snapshot.buffPickerState = { teammateSlots: [null, null] }

      // Persist the reset before changing the visible build. Failed saves leave
      // the previous selection intact so opening the picker can be retried.
      const ctx = contextForStore(this)
      const startGeneration = ctx.generation
      await persistBuildSnapshot(snapshot, { rollbackOnFailure: true }, ctx, this)
      if (ctx.generation !== startGeneration || ctx.loadedOwnerId.value !== snapshot.ownerId || activeOwnerId() !== snapshot.ownerId || this.agentId !== snapshot.agentId) return false
      this.$patch(state => {
        state.selectedBuffIds = snapshot.selectedBuffIds
        state.addedBuffs = snapshot.addedBuffs
        state.runtimeInputs = snapshot.runtimeInputs
        state.manuallyUncheckedDefaultBuffIds = snapshot.manuallyUncheckedDefaultBuffIds
        state.buffPickerState = snapshot.buffPickerState
      })
      return true
    },
    defaultBuffIds(meta: any) {
      const agent = meta?.agents?.find((item: any) => item.id === this.agentId)
      const wEngine = meta?.wEngines?.find((item: any) => item.id === this.wEngineId)
      return defaultBuffIdsFor(agent, this.cinemaLevel, wEngine)
    },
    activeBuffIds(meta: any, catalog: any = null, driveDiscs: any[] = []) {
      const unchecked = new Set(this.manuallyUncheckedDefaultBuffIds)
      const defaults = this.defaultBuffIds(meta).filter(id => !unchecked.has(id))
      const legacyWEngineTeamIds = activeWEngineTeamReferences(this.addedBuffs, meta).map(item => String(item.id))
      const driveDiscBuffIds = catalog ? activeDriveDisc4pcBuffIds(catalog, driveDiscs) : []
      return [...new Set([...defaults, ...this.selectedBuffIds, ...legacyWEngineTeamIds, ...driveDiscBuffIds])]
    },
    setDiscMode(mode: DiscMode) {
      this.discMode = normalizeDiscMode(mode)
      this.persist()
    },
    setManualDriveDisc(slot: number | string, id: string) {
      const key = String(Number(slot))
      const next = { ...this.manualDriveDiscIdsBySlot }
      if (id) {
        next[key] = id
      } else {
        delete next[key]
      }
      this.manualDriveDiscIdsBySlot = next
      this.discMode = "manual"
      this.persist()
    },
    selectLoadout(id: string) {
      this.selectedLoadoutId = id
      this.discMode = id ? "loadout" : this.discMode
      this.persist()
    },
    selectOptimizedRank(rank: number) {
      this.selectedOptimizedRank = rank
      this.discMode = "optimized"
      this.persist()
    },
    buildInput(catalog: any, meta: any, driveDiscs: any[], options: { runtimeInputs?: Record<string, any> } = {}) {
      const agent = meta?.agents?.find((item: any) => item.id === this.agentId)
      const damageAgent = calculationAgentFor(agent, catalog, this.agentId)
      const wEngine = meta?.wEngines?.find((item: any) => item.id === this.wEngineId)
      const runtimeDefaults = Object.fromEntries([
        ...(meta?.combatBuffs ?? []),
        ...this.addedBuffs,
      ].map((buff: any) => [buff.id, defaultRuntimeForBuff(buff)]))
      const normalizedRuntimeInputs = {
        ...runtimeDefaults,
        ...addedBuffRuntimeInputs(this.addedBuffs),
        ...this.runtimeInputs,
        ...(options.runtimeInputs ?? {}),
      }
      for (const buff of [...(meta?.combatBuffs ?? []), ...this.addedBuffs]) {
        if (buff?.id) {
          normalizedRuntimeInputs[buff.id] = normalizeRuntimeForBuff(buff, normalizedRuntimeInputs[buff.id])
        }
      }
      const untouchedFallbackDamage = this.damageConfig?.mode === "single"
        && damageAgent?.id !== "velina"
        && this.damageConfig?.selectedEventId === "direct-1"
        && this.damageConfig?.events?.length === 1
        && this.damageConfig?.events?.[0]?.id === "direct-1"
        && hasAdminDefaultCalculation(damageAgent, this.cinemaLevel, this.potentialLevel)
      const sourceDamageConfig = untouchedFallbackDamage
        ? defaultDamageConfig(damageAgent, this.cinemaLevel, this.potentialLevel)
        : this.damageConfig
      const damage = normalizeDamageConfig({
        ...sourceDamageConfig,
        agentLevel: this.agentLevel,
        skillLevelsByCategory: {
          ...(sourceDamageConfig.skillLevelsByCategory ?? {}),
          ...this.skillLevels,
        },
      }, damageAgent, this.cinemaLevel, this.potentialLevel)
      const expandedDamage = expandCalculationConfigSkillGroups(damage, damageAgent, {
        strict: true,
        potentialLevel: this.potentialLevel,
      })
      const activeBuffIds = this.activeBuffIds(meta, catalog, driveDiscs)
      const synchronizedRuntimeInputs = synchronizeAgentSharedStackRuntimeInputs(
        damageAgent ?? agent,
        normalizedRuntimeInputs,
        activeBuffIds,
      )
      return {
        agentId: this.agentId,
        agentLevel: this.agentLevel,
        coreSkillLevel: this.coreSkillLevel,
        cinemaLevel: this.cinemaLevel,
        potentialLevel: this.potentialLevel,
        wEngineId: this.wEngineId,
        wEngineLevel: this.wEngineLevel,
        wEngineModificationLevel: this.wEngineModificationLevel,
        driveDiscs,
        combatBuffs: {
          activeBuffIds,
          teammateDriveDiscSetIds: teammateDriveDiscSetIdsFromBuffIds(activeBuffIds),
          manualStats: customManualStats(this.addedBuffs, meta),
          manualEffects: customManualEffects(this.addedBuffs),
          runtimeInputs: synchronizedRuntimeInputs,
          wEngineTeamModificationLevels: wEngineTeamModificationLevelsFromAddedBuffs(this.addedBuffs, meta),
        },
        damage: {
          ...expandedDamage,
          target: clone(this.effectiveTargetConfig(meta)),
        },
        label: `${nameOf(agent)} / ${nameOf(wEngine)}`,
      }
    },
    calculate(catalog: any, meta: any, driveDiscs: any[], options: { runtimeInputs?: Record<string, any> } = {}) {
      if (!catalog || !meta || !this.agentId || !this.wEngineId) {
        return
      }
      try {
        const input = this.buildInput(catalog, meta, driveDiscs, options)
        const outOfCombat = calculateOutOfCombatPanel(catalog, input)
        const result = calculateInCombatPanel(catalog, input)
        const previousSnapshot = this.lastAnomalySourceSnapshot
        const anomalySourceSnapshot = createAnomalySourceSnapshot({
          agentId: this.agentId,
          agentLevel: this.agentLevel,
          outOfCombatPanel: result?.outOfCombat?.panel,
          inCombatPanel: result?.inCombat?.panel,
          buffTotals: result?.inCombat?.buffTotals,
          sourceConfigHash: configFingerprint(input),
        })
        if (previousSnapshot && anomalySourceSnapshot) {
          const { capturedAt: previousCapturedAt, ...previousBody } = previousSnapshot
          const { capturedAt: _nextCapturedAt, ...nextBody } = anomalySourceSnapshot
          if (previousCapturedAt && JSON.stringify(previousBody) === JSON.stringify(nextBody)) {
            anomalySourceSnapshot.capturedAt = previousCapturedAt
          }
        }
        this.outOfCombat = outOfCombat
        this.result = result
        this.lastAnomalySourceSnapshot = anomalySourceSnapshot
        this.error = ""
        this.persist()
      } catch (error) {
        this.error = error instanceof Error ? error.message : String(error)
      }
    },
    async suspendPersistence(): Promise<() => void> {
      const ctx = contextForStore(this)
      ctx.pauseDepth += 1
      let released = false
      const release = () => {
        if (released) return
        released = true
        ctx.pauseDepth = Math.max(0, ctx.pauseDepth - 1)
      }
      try {
        await buildPersistQueue
      } catch {
        // Pending queue already settled; caller holds the pause lease until release().
      }
      return release
    },
    refreshMountedBaselines(ownerId?: string) {
      const ctx = contextForStore(this)
      const loadedOwner = ctx.loadedOwnerId.value
      if (!loadedOwner) return
      if (ownerId && ownerId !== loadedOwner) return
      try {
        const buildDoc = readBuildSelectionDocument()
        const legacyDoc = readLegacySelectionDocument()
        const agentIds = new Set<string>()
        if (this.agentId) agentIds.add(this.agentId)
        const prefix = `${loadedOwner}::`
        for (const key of ctx.baselines.keys()) {
          if (key.startsWith(prefix)) {
            agentIds.add(key.slice(prefix.length))
          }
        }
        for (const agentId of agentIds) {
          if (!agentId) continue
          ctx.baselines.set(`${loadedOwner}::${agentId}`, {
            build: agentBaselineFingerprint(buildDoc, loadedOwner, agentId),
            legacy: agentBaselineFingerprint(legacyDoc, loadedOwner, agentId),
          })
        }
      } catch {
        // Broken JSON documents remain surfaced by storage-guard during read/write.
      }
    },
    clearExternalSyncConflict() {
      const ctx = contextForStore(this)
      ctx.externalSyncConflict.value = ""
      ctx.blocked = false
    },
    persist() {
      if (!this.agentId) {
        return Promise.resolve()
      }
      const ctx = contextForStore(this)
      if (ctx.pauseDepth > 0 || isLocalAccountSwitchPendingReinit(ctx)) {
        return Promise.resolve()
      }
      const request = persistBuildSnapshot(buildPersistSnapshotFor(this), {}, ctx, this)
      void request.catch(error => {
        this.error = error instanceof Error ? error.message : String(error)
      })
      return request
    },
  },
})
