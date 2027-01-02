import type { BuildSnapshot, CatalogAgent, CatalogMeta } from "@/types/calculation"
import { wEngineForTeamBuffId, defaultBuffIds } from "@/calculation/buffSelection"
import { clone } from "@/calculation/configValues"
import { normalizeBossBuffSelection } from "@/calculation/targetConfig"
import { configFingerprint } from "./anomalySnapshot"
import { normalizeWEngineBuffKey, normalizeWEngineKeyedRecord } from "@core/wEngineBuffKeys.js"
import { normalizeSkillTargetsInValue } from "@core/skillTargets.js"
import { teammateBuffCandidates } from "@/calculation/combatBuffCandidates"
import {
  clearLegacyTeammateSkillLevels,
  inferBuffPickerState,
  isTeammatePotentialBuff,
  shouldAutoSelectTeammateBuff,
  teammateRequirementsMet,
  teamSpecialtiesForSlots,
  ZHAO_ADDITIONAL_BUFF_ID,
  ZHAO_ADDITIONAL_EFFECT_ID,
  ZHAO_CORE_BUFF_ID,
} from "./teammateSelection"
import { normalizeBuffPickerState, normalizePersistedBuffPickerState, type BuffPickerState } from "./teammateState"
import {
  clampWEngineModificationLevel,
  extractLegacyZhaoAdditionalEffectRuntime,
  mergeBuffRuntimeInputs,
  mergeLegacySplitBuffRuntimeInput,
} from "@core/shared-combat.js"

function teammateDefaultFingerprint(agent: any, state: BuffPickerState | null, buffIds: string[]) {
  return configFingerprint({
    agentId: String(agent?.id ?? ''),
    teammateSlots: state?.teammateSlots ?? [null, null],
    buffIds: [...new Set(buffIds)].sort(),
  })
}

const ROXY_LEGACY_BUFF_IDS = new Set(["roxy.additional_stun", "roxy.additional_imbuement"])
const ROXY_CANONICAL_BUFF_ID = "roxy.additional_ability"

function normalizeTeammateBuffId(id: string) {
  return ROXY_LEGACY_BUFF_IDS.has(String(id)) ? ROXY_CANONICAL_BUFF_ID : id
}

function normalizeTeammateBuffState(ids: string[], runtimeInputs: Record<string, any>) {
  const normalizedIds = [...new Set(ids.map(normalizeTeammateBuffId))]
  const legacyRoxy = [...ROXY_LEGACY_BUFF_IDS].filter(id =>
    runtimeInputs[id] && (ids.includes(id) || ids.includes(ROXY_CANONICAL_BUFF_ID)))
  if (!legacyRoxy.length) {
    return { ids: normalizedIds, runtimeInputs }
  }
  // 旧存档可能只改了选中编号。合并残留的两项效果，新版手动值优先。
  const nextRuntimeInputs = { ...runtimeInputs }
  nextRuntimeInputs[ROXY_CANONICAL_BUFF_ID] = mergeBuffRuntimeInputs(
    ...legacyRoxy.map(id => runtimeInputs[id]),
    runtimeInputs[ROXY_CANONICAL_BUFF_ID],
  )
  for (const id of legacyRoxy) delete nextRuntimeInputs[id]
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
  const teamIds = new Set(normalized.filter((item: any) => item?.sourceKind === "wEngineTeam").map((item: any) => item.id))
  return normalized.flatMap((item: any) => {
    if (item?.sourceKind !== "wEngineTeam" || !item?.id) {
      return item
    }
    const wEngine = wEngineForTeamBuffId(meta, String(item.id))
    if (!wEngine) {
      return item
    }
    const id = normalizeWEngineBuffKey(meta, item.id)
    if (id !== item.id && teamIds.has(id)) return []
    return {
      ...item,
      id,
      sourceCategory: "wEngine",
      sourceKind: "wEngineTeam",
      wEngineModificationLevel: clampWEngineModificationLevel(item.wEngineModificationLevel, wEngine),
    }
  })
}

function stringArray(value: any): string[] {
  return Array.isArray(value) ? value.map(item => String(item)).filter(Boolean) : []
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
    const candidates = teammateBuffCandidates(meta)
    const slots = buffPickerState?.teammateSlots?.some(Boolean)
      ? buffPickerState.teammateSlots
      : inferBuffPickerState(candidates, nextSelectedIds).teammateSlots
    const cohesion = candidates.find(buff => buff.id === ZHAO_ADDITIONAL_BUFF_ID)
    const cinema = slots.find(slot => slot?.teammateId === "zhao")?.cinemaLevel ?? 0
    const specialties = teamSpecialtiesForSlots(agent?.specialty, slots, meta, candidates)
    if (cohesion && teammateRequirementsMet(cohesion, specialties, cinema)) {
      nextSelectedIds.push(ZHAO_ADDITIONAL_BUFF_ID)
    }
  }

  return {
    selectedIds: nextSelectedIds,
    runtimeInputs: normalizedRuntime,
    version: persistedVersion >= 1 || hasZhao ? Math.max(1, persistedVersion) : 0,
  }
}

function normalizeSkillBuffRuntimeInputs(agent: any, runtimeInputs: Record<string, any>, meta: any, picker: BuffPickerState | null) {
  const normalized = clone(normalizeWEngineKeyedRecord(meta, runtimeInputs)) as Record<string, any>
  clearLegacyTeammateSkillLevels(teammateBuffCandidates(meta), normalized, picker?.enka)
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

function defaultTeammates(agent: CatalogAgent, meta: CatalogMeta, config: any) {
  const combat = config.combat ?? {}
  const useDefaultTeammates = config.buffPickerState === undefined
    && config.selectedBuffIds === undefined && combat.activeBuffIds === undefined
  const defaultTeammateState = useDefaultTeammates && agent.defaultTeammates?.length
    ? normalizeBuffPickerState({ teammateSlots: agent.defaultTeammates ?? [] })
    : null
  const defaultTeamSpecialties = teamSpecialtiesForSlots(
    agent.specialty, defaultTeammateState?.teammateSlots ?? [null, null], meta,
  )
  const defaultTeammateBuffIds = (defaultTeammateState?.teammateSlots ?? []).flatMap(slot => {
    if (!slot) return []
    const group = (meta.teammateCombatBuffGroups ?? []).find((item) => item.id === slot.teammateId)
    return (group?.buffs ?? []).filter((buff: any) => !isTeammatePotentialBuff(buff)
      && shouldAutoSelectTeammateBuff(buff, defaultTeamSpecialties, slot.cinemaLevel)).map(buff => buff.id)
  })
  if (defaultTeammateState) {
    defaultTeammateState.origin = 'adminDefault'
    defaultTeammateState.defaultFingerprint = teammateDefaultFingerprint(agent, defaultTeammateState, defaultTeammateBuffIds)
  }

  return { defaultTeammateState, defaultTeammateBuffIds }
}

// 只在读取配装时迁移历史字段，选择器已确认的草稿不应重新套用默认队友。
export function restoreBuffConfig(agent: CatalogAgent, meta: CatalogMeta, config: any, legacyBossEncounterId: string) {
  const combat = config.combat ?? {}
  const { defaultTeammateState, defaultTeammateBuffIds } = defaultTeammates(agent, meta, config)
  const rawSelectedBuffIds = stringArray(combat.activeBuffIds ?? config.selectedBuffIds ?? defaultTeammateBuffIds)
    .map(id => normalizeWEngineBuffKey(meta, id))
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
  const buffPickerState = normalizePersistedBuffPickerState(config.buffPickerState) ?? defaultTeammateState
  const runtime = normalizeSkillBuffRuntimeInputs(agent, normalizedBossSelection.runtimeInputs, meta, buffPickerState)
  const unchecked = stringArray(combat.manuallyUncheckedDefaultBuffIds).map(id => normalizeWEngineBuffKey(meta, id))
  const frenzy = normalizeJaneFrenzySplit(
    agent, config, normalizedBossSelection.selectedIds, runtime,
    normalizedPyroisSelection.migrated ? unchecked.filter(id => id !== PYROIS_CORE_PASSIVE_BUFF_ID) : unchecked,
  )
  const zhao = normalizeZhaoAdditionalAbilitySplit(
    agent, meta, config, normalizedBossSelection.selectedIds, frenzy.runtimeInputs, buffPickerState,
  )
  return {
    selectedBuffIds: zhao.selectedIds,
    addedBuffs: normalizeAddedBuffs(combat.addedBuffs ?? config.addedBuffs, meta),
    buffPickerState,
    runtimeInputs: zhao.runtimeInputs,
    manuallyUncheckedDefaultBuffIds: frenzy.uncheckedIds,
    janeFrenzySplitVersion: frenzy.version,
    zhaoAdditionalSplitVersion: zhao.version,
  }
}

export function buffDraftPatch(config: Omit<BuildSnapshot, "ownerId">, payload: any, meta: CatalogMeta) {
  const selectedIds = stringArray(payload?.selectedBuffIds).map(id => normalizeWEngineBuffKey(meta, id))
  const defaults = defaultBuffIds(config, meta)
  const agent = meta?.agents?.find((item: any) => item.id === config.agentId)
  const pyrois = normalizePyroisBuffSelection(agent, selectedIds, payload.runtimeInputs ?? {})
  const boss = normalizeBossBuffSelection(pyrois.selectedIds, pyrois.runtimeInputs, meta)
  const skillLevelsPatch = payload?.skillLevels && typeof payload.skillLevels === "object"
    ? {
        skillLevels: {
          ...config.skillLevels,
          ...Object.fromEntries(
            Object.entries(payload.skillLevels)
              .filter(([, level]) => Number.isFinite(Number(level)))
              .map(([key, level]) => [key, Number(level)]),
          ),
        },
      }
    : {}
  const nextSelectedBuffIds = boss.selectedIds.filter(id => !defaults.includes(id))
  const nextBuffPickerState = normalizePersistedBuffPickerState(payload.buffPickerState)
  const nextRuntimeInputs = normalizeSkillBuffRuntimeInputs(agent, boss.runtimeInputs, meta, nextBuffPickerState)
  return {
    selectedBuffIds: nextSelectedBuffIds,
    addedBuffs: normalizeAddedBuffs(payload.addedBuffs, meta),
    runtimeInputs: nextRuntimeInputs,
    manuallyUncheckedDefaultBuffIds: defaults.filter(id => !pyrois.selectedIds.includes(id)),
    buffPickerState: nextBuffPickerState,
    zhaoAdditionalSplitVersion: hasZhaoBuffReference(nextSelectedBuffIds, nextRuntimeInputs, nextBuffPickerState)
      ? Math.max(1, config.zhaoAdditionalSplitVersion)
      : config.zhaoAdditionalSplitVersion,
    ...skillLevelsPatch,
  }
}
