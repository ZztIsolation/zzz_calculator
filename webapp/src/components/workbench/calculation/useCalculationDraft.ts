import { computed, onBeforeUnmount, ref, toValue, watch, type MaybeRefOrGetter } from "vue"
import { cleanStoredReactiveEvent } from "@core/anomalySettlement.js"
import {
  anomalyReleaseProfile,
  isReleaseSettlement,
  normalizeAnomalyReleaseEventForAgent,
} from "@core/anomalyRelease.js"
import {
  defaultSkillGroupReferenceEvent,
  normalizeSkillGroupReferenceEvent,
  skillGroupById,
} from "@core/calculationSkillGroups.js"
import { normalizeElapsedSeconds } from "@core/damageEventMultipliers.js"
import { resolveDefaultCalculationConfig } from "@core/defaultCalculationConfig.js"
import { isLuminescenceSettlement } from "@core/luminescence.js"
import { damageElementForAgent } from "@core/shared-combat.js"
import type { SkillCatalogPickPayload } from "@/components/SkillCatalogPanel.vue"
import {
  defaultDamageConfig,
  hasAdminDefaultCalculation,
  isArmorerAgent,
  isDamageModeAllowedForAgent,
  isRuptureAgent,
  normalizeDamageModeForAgent,
} from "@/calculation/damageConfig"
import { defaultTargetConfig } from "@/calculation/targetConfig"
import { anomalyEffectLabel, damageEventKindLabel, labelOf } from "@/utils/format"
import { resolveLuminescenceParameters } from "@/utils/luminescenceParameters"
import { normalizeTurbulenceEditorEvent, turbulenceConfigurationWarning } from "@/utils/turbulence"
import {
  type ReleaseContext,
  eventCount,
  eventStunValue,
  isComplexDefaultEvent,
  isDirectSkillEvent,
  luminescenceFieldsToClear,
  normalizeEventCountRange,
  skillGroupStunSummary,
} from "./calculationConfigHelpers"
import { useEventBreakdown } from "./useEventBreakdown"

export type PendingConfirmAction = "" | "overwriteCustom" | "changeBoss" | "switchLuminescence"

export interface ModeDraftEntry {
  events: any[]
  selectedEventId: string | null
}

export interface LastAddedEventNotice {
  id: string
  advanceAnchor: boolean
  openEditIfNeeded: boolean
  nonce: number
}

export interface CalculationDraftOptions {
  show: MaybeRefOrGetter<boolean>
  damageConfig: MaybeRefOrGetter<any>
  skillCatalog: MaybeRefOrGetter<any>
  skillLevels: MaybeRefOrGetter<Record<string, any>>
  meta: MaybeRefOrGetter<any>
  agent?: MaybeRefOrGetter<any>
  cinemaLevel?: MaybeRefOrGetter<number>
  potentialLevel?: MaybeRefOrGetter<number>
  combatEffects?: MaybeRefOrGetter<readonly any[]>
  releaseContext?: MaybeRefOrGetter<ReleaseContext | undefined>
  sourceSnapshotProvider?: MaybeRefOrGetter<((agentId: string) => any) | undefined>
  targetConfig?: MaybeRefOrGetter<any>
  linkedBoss?: MaybeRefOrGetter<any | null>
  saveHandler?: MaybeRefOrGetter<((payload: { damageConfig: any, targetConfig?: any, detachBoss?: boolean }) => Promise<void> | void) | undefined>
  onSaveEmit: (damageConfig: any) => void
  onCloseEmit: () => void
  onChangeBossEmit: () => void
}

export function useCalculationDraft(options: CalculationDraftOptions) {
  const show = computed(() => toValue(options.show))
  const damageConfigProp = computed(() => toValue(options.damageConfig))
  const skillCatalog = computed(() => toValue(options.skillCatalog))
  const skillLevels = computed(() => toValue(options.skillLevels) ?? {})
  const meta = computed(() => toValue(options.meta))
  const agent = computed(() => toValue(options.agent))
  const cinemaLevel = computed(() => toValue(options.cinemaLevel) ?? 0)
  const potentialLevel = computed(() => toValue(options.potentialLevel) ?? 0)
  const combatEffects = computed(() => toValue(options.combatEffects) ?? [])
  const releaseContext = computed(() => toValue(options.releaseContext))
  const sourceSnapshotProvider = computed(() => toValue(options.sourceSnapshotProvider))
  const targetConfigProp = computed(() => toValue(options.targetConfig))
  const linkedBossProp = computed(() => toValue(options.linkedBoss) ?? null)
  const saveHandler = computed(() => toValue(options.saveHandler))

  const draft = ref<any>(defaultDamageConfig())
  const draftTargetConfig = ref<any>(null)
  const draftDetachedBoss = ref(false)
  const modeDraftCache = ref<Record<string, ModeDraftEntry>>({})
  const customDraftTouched = ref(false)
  const pendingConfirmAction = ref<PendingConfirmAction>("")
  const forkNoticeVisible = ref(false)
  let forkNoticeTimer: ReturnType<typeof setTimeout> | null = null
  const initialDraftSnapshot = ref("")
  const saving = ref(false)
  const saveError = ref("")
  const releaseSnapshotError = ref("")
  const lastAddedEvent = ref<LastAddedEventNotice | null>(null)
  let addedNoticeNonce = 0
  let eventIdNonce = 0

  const selectedEvent = computed(() =>
    (draft.value.events ?? []).find((event: any) => event.id === draft.value.selectedEventId)
    ?? draft.value.events?.[0],
  )

  const breakdown = useEventBreakdown({
    agent,
    meta,
    skillCatalog,
    skillLevels,
    cinemaLevel,
    combatEffects,
    releaseContext,
    releaseSnapshotError,
    selectedEventId: () => selectedEvent.value?.id ?? null,
  })

  function clearForkNoticeTimer() {
    if (forkNoticeTimer !== null) {
      clearTimeout(forkNoticeTimer)
      forkNoticeTimer = null
    }
  }

  function triggerTransientForkNotice() {
    clearForkNoticeTimer()
    forkNoticeVisible.value = true
    forkNoticeTimer = setTimeout(() => {
      forkNoticeVisible.value = false
      forkNoticeTimer = null
    }, 3200)
  }

  onBeforeUnmount(() => {
    clearForkNoticeTimer()
  })

  const hasInlineTargetConfig = computed(() =>
    Boolean(targetConfigProp.value && typeof targetConfigProp.value === "object"),
  )

  const effectiveLinkedBoss = computed(() =>
    draftDetachedBoss.value ? null : linkedBossProp.value,
  )

  const resolvedDraftTarget = computed(() => {
    const fallback = defaultTargetConfig()
    const raw = draftTargetConfig.value ?? targetConfigProp.value ?? {}
    return {
      ...fallback,
      ...raw,
      resistanceByElement: {
        ...fallback.resistanceByElement,
        ...(raw?.resistanceByElement ?? {}),
      },
    }
  })

  function currentDraftSnapshot(): string {
    const comparableDraft = { ...draft.value, selectedEventId: undefined }
    return JSON.stringify({
      draft: comparableDraft,
      target: hasInlineTargetConfig.value ? draftTargetConfig.value : null,
      detachedBoss: draftDetachedBoss.value,
    })
  }

  const hasDraftChanges = computed(() =>
    Boolean(initialDraftSnapshot.value) && currentDraftSnapshot() !== initialDraftSnapshot.value,
  )

  const isAdminDefaultMode = computed(() => draft.value.mode === "adminDefault")
  const canEditEventStructure = computed(() => draft.value.mode === "custom")
  const isCustomRotationWorkbench = computed(() =>
    canEditEventStructure.value && !(draft.value.events ?? []).some(isLuminescenceSettlement),
  )
  const canUseSheerDamage = computed(() => isRuptureAgent(agent.value))
  const canUseSharpDamage = computed(() => isArmorerAgent(agent.value))
  const primarySkillEventKind = computed(() =>
    canUseSharpDamage.value ? "sharp" : canUseSheerDamage.value ? "sheer" : "direct",
  )
  const customAddSkillLabel = computed(() =>
    canUseSharpDamage.value ? "招式（锐化）" : canUseSheerDamage.value ? "招式（贯穿）" : "招式",
  )
  const canUseAdminDefault = computed(() =>
    hasAdminDefaultCalculation(agent.value, cinemaLevel.value, potentialLevel.value),
  )
  const adminCalculationConfig = computed(() => resolveDefaultCalculationConfig(
    agent.value?.defaultCalculationConfig,
    cinemaLevel.value,
    potentialLevel.value,
  ))

  const anomalyModeSubtitle = computed(() => {
    if (breakdown.isWindAgent.value) {
      return breakdown.supportsRelease.value ? "风化 / 异放" : "风化"
    }
    if (breakdown.supportsLuminescence.value) {
      return "属性异常 / 耀变等"
    }
    return breakdown.supportsRelease.value ? "属性异常 / 紊乱 / 异放" : "属性异常 / 紊乱 / 乱流"
  })

  const calculationModeOptions = computed(() => [
    {
      label: "默认方案",
      detail: canUseAdminDefault.value ? labelOf(adminCalculationConfig.value) : "暂未配置",
      value: "adminDefault",
      disabled: !canUseAdminDefault.value,
    },
    !canUseSheerDamage.value && !canUseSharpDamage.value
      ? { label: "单个技能伤害", detail: "直伤", value: "single" }
      : null,
    canUseSheerDamage.value ? { label: "单个技能伤害", detail: "贯穿伤害", value: "sheer" } : null,
    canUseSharpDamage.value ? { label: "单个技能伤害", detail: "锐化伤害", value: "sharp" } : null,
    { label: "异常伤害", detail: anomalyModeSubtitle.value, value: "anomaly" },
    { label: "自定义循环", detail: "自由组合技能与异常", value: "custom" },
  ].filter((option): option is { label: string, detail: string, value: string, disabled?: boolean } => Boolean(option)))

  const customAnomalyAddOptions = computed(() => [
    {
      value: "attribute",
      label: "属性异常",
      desc: `触发 ${anomalyEffectLabel(breakdown.defaultAgentEffectId("attribute"), meta.value) || "属性异常"} 伤害`,
    },
    !breakdown.isWindAgent.value ? { value: "disorder", label: "紊乱结算", desc: "结算残留异常的普通/极性紊乱" } : null,
    !breakdown.isWindAgent.value ? { value: "turbulence", label: "乱流", desc: "按剩余时长结算乱流伤害" } : null,
    breakdown.supportsRelease.value ? { value: "release", label: "异放", desc: "额外结算角色专属异放伤害" } : null,
  ].filter((item): item is { value: string, label: string, desc: string } => Boolean(item)))

  const isSingleEventEditMode = computed(() => !isAdminDefaultMode.value && !canEditEventStructure.value)
  const isSingleSkillCatalogMode = computed(() =>
    isSingleEventEditMode.value
    && isDirectSkillEvent(selectedEvent.value)
    && breakdown.skillCategoryOptions.value.length > 0,
  )
  const selectedDefaultHasExtraDetail = computed(() => isComplexDefaultEvent(selectedEvent.value))
  const hasEmptyCustomDraft = computed(() => canEditEventStructure.value && !(draft.value.events?.length > 0))
  const eventWarnings = computed(() => (selectedEvent.value ? breakdown.warningsForEvent(selectedEvent.value) : []))
  const turbulenceWarnings = computed(() => [...new Set<string>((draft.value.events ?? [])
    .map((event: any) => turbulenceConfigurationWarning(event, meta.value)).filter(Boolean))])

  const rotationOverview = computed(() => {
    const events = draft.value.events ?? []
    let totalHits = 0
    let stunnedCount = 0
    let nonStunnedCount = 0
    const kindCounts = new Map<string, number>()
    for (const event of events) {
      if (isLuminescenceSettlement(event)) continue
      totalHits += Number(eventCount(event)) || 0
      if (eventStunValue(event)) stunnedCount += 1
      else nonStunnedCount += 1
      const label = damageEventKindLabel(event)
      kindCounts.set(label, (kindCounts.get(label) ?? 0) + 1)
    }
    const kindBreakdown = [...kindCounts.entries()].map(([label, count]) => `${label} ${count} 项`).join(" · ")
    return {
      totalEvents: events.length,
      totalHits,
      stunnedCount,
      nonStunnedCount,
      kindBreakdown,
    }
  })

  function makeEventId(prefix: string) {
    eventIdNonce += 1
    return `${prefix}-${Date.now().toString(36)}-${eventIdNonce.toString(36)}`
  }

  function createSkillGroupEvent(groupId?: string) {
    const targetId = groupId || breakdown.skillGroups.value[0]?.id || ""
    const group = skillGroupById(agent.value, targetId) ?? breakdown.skillGroups.value[0] ?? null
    const stunInfo = skillGroupStunSummary(group)
    const base = defaultSkillGroupReferenceEvent(agent.value, group?.id, (draft.value.events?.length ?? 0) + 1)
    return {
      ...(base ?? { kind: "skillGroup", skillGroupId: targetId, count: 1 }),
      stunned: stunInfo.defaultStunned,
      id: makeEventId("skillGroup"),
    }
  }

  function createAnomalySettlementEvent(settlementType: string) {
    const id = makeEventId(settlementType === "attribute" ? "anomaly" : settlementType)
    if (settlementType === "disorder") {
      return {
        id,
        kind: "anomaly",
        settlementType: "disorder",
        disorderType: "normal",
        anomalyEffect: breakdown.defaultAgentEffectId("disorder"),
        elapsedSeconds: 0,
        count: 1,
        stunned: true,
      }
    }
    if (settlementType === "turbulence") {
      return {
        id,
        kind: "anomaly",
        settlementType: "turbulence",
        anomalyEffect: breakdown.defaultAgentEffectId("turbulence"),
        elapsedSeconds: 0,
        count: 1,
        stunned: true,
      }
    }
    if (settlementType === "release" && breakdown.supportsRelease.value) {
      const profile = anomalyReleaseProfile(agent.value, "", damageElementForAgent(agent.value), cinemaLevel.value)
        ?? breakdown.releaseProfiles.value[0]
      return normalizeAnomalyReleaseEventForAgent({
        id,
        kind: "anomaly",
        settlementType: "release",
        anomalyEffect: breakdown.defaultAgentEffectId("release"),
        ...(breakdown.releaseUi.value.isVelina ? { releaseSource: "broad_vortex" } : {}),
        count: 1,
        stunned: true,
        triggerActorRef: { agentId: String(agent.value?.id ?? ""), profileId: String(profile?.id ?? "") },
        anomalySource: { actorRef: { agentId: String(agent.value?.id ?? "") } },
      }, agent.value, { cinemaLevel: cinemaLevel.value })
    }
    return {
      id,
      kind: "anomaly",
      settlementType: "attribute",
      anomalyEffect: breakdown.defaultAgentEffectId("attribute"),
      procCount: 1,
      count: 1,
      stunned: true,
    }
  }

  function newEvent(kind: string) {
    const id = makeEventId(kind)
    if (kind === "skillGroup") {
      return createSkillGroupEvent()
    }
    if (kind === "anomaly") {
      const releaseProfile = breakdown.releaseUi.value.isVelina || !hasAdminDefaultCalculation(agent.value, cinemaLevel.value, potentialLevel.value)
        ? anomalyReleaseProfile(agent.value, "", damageElementForAgent(agent.value), cinemaLevel.value)
        : null
      if (releaseProfile) {
        return createAnomalySettlementEvent("release")
      }
      return createAnomalySettlementEvent("attribute")
    }
    if (kind === "disorder") {
      return createAnomalySettlementEvent("disorder")
    }
    if (kind === "turbulence") {
      return createAnomalySettlementEvent("turbulence")
    }
    const selection = breakdown.skillSelection()
    return {
      id,
      kind,
      ...(selection ? { skillRef: selection.skillRef } : {}),
      skillMultiplier: selection?.skillMultiplier ?? 100,
      critMode: "expected",
      count: 1,
      stunned: true,
    }
  }

  function eventForMode(mode: string) {
    if (mode === "sheer") return newEvent("sheer")
    if (mode === "anomaly") return newEvent("anomaly")
    if (mode === "sharp") return newEvent("sharp")
    return newEvent("direct")
  }

  function normalizeDraftForAgent(config: any) {
    const mode = normalizeDamageModeForAgent(config?.mode, agent.value, cinemaLevel.value, potentialLevel.value)
    if (mode === config?.mode) {
      return config
    }
    const event = eventForMode(mode)
    return {
      ...config,
      mode,
      selectedEventId: event.id,
      events: [event],
    }
  }

  function normalizeLuminescenceDraftEvent(event: any) {
    const parameters = resolveLuminescenceParameters(event)
    return {
      id: event?.id,
      kind: "anomaly",
      settlementType: "luminescence",
      triggerActorRef: { agentId: String(agent.value?.id ?? event?.triggerActorRef?.agentId ?? "") },
      teammateAttack: parameters.teammateAttack,
      luminescenceDamageSharePct: parameters.luminescenceDamageSharePct,
    }
  }

  function normalizeDraftSkillSelections() {
    draft.value.events = (draft.value.events ?? []).map((event: any) => breakdown.eventWithSkillSelection(event))
  }

  function normalizeEventElapsedSeconds(event: any) {
    if (event?.kind !== "disorder" && event?.settlementType !== "disorder"
      && event?.settlementType !== "turbulence") return event
    if (event?.settlementType === "turbulence" && !breakdown.turbulenceEffectFor(event)) return event
    const step = event?.settlementType === "turbulence"
      ? breakdown.turbulenceElapsedStep(event)
      : breakdown.disorderElapsedStep(event)
    return {
      ...event,
      elapsedSeconds: normalizeElapsedSeconds(event.elapsedSeconds, Number.POSITIVE_INFINITY, step),
    }
  }

  function normalizeDraftElapsedSeconds() {
    draft.value.events = (draft.value.events ?? []).map((event: any) => normalizeEventElapsedSeconds(event))
  }

  function normalizeDraftStunned() {
    draft.value.events = (draft.value.events ?? []).map((event: any) => ({
      ...event,
      stunned: eventStunValue(event),
    }))
  }

  function normalizeDraftAnomalyEffects() {
    draft.value.events = (draft.value.events ?? []).map((event: any) => {
      event = cleanStoredReactiveEvent(event, agent.value)
      if (!event) return null
      if (event?.kind !== "anomaly" && event?.kind !== "disorder") {
        return event
      }
      if (isLuminescenceSettlement(event)) {
        return normalizeLuminescenceDraftEvent(event)
      }
      const release = isReleaseSettlement(event)
      const settlementType = release
        ? "release"
        : event.settlementType === "turbulence"
          ? "turbulence"
          : event.kind === "disorder" || event.settlementType === "disorder" ? "disorder" : "attribute"
      if (breakdown.isWindAgent.value && (settlementType === "turbulence" || settlementType === "disorder")) {
        return null
      }
      const effectId = settlementType === "disorder"
        ? String(event?.anomalyEffect ?? event?.previousAnomalyEffect ?? "")
        : String(event?.anomalyEffect ?? "")
      const normalized: any = {
        ...event,
        settlementType,
        anomalyEffect: effectId && breakdown.isKnownEffect(settlementType, effectId)
          ? effectId
          : breakdown.defaultAgentEffectId(settlementType),
      }
      delete normalized.previousAnomalyEffect
      if (settlementType === "turbulence") {
        return cleanStoredReactiveEvent(normalizeTurbulenceEditorEvent(event, agent.value, meta.value), agent.value)
      }
      if (release) {
        return normalizeAnomalyReleaseEventForAgent(normalized, agent.value, { cinemaLevel: cinemaLevel.value })
      }
      return normalized
    }).filter(Boolean)
    if (!draft.value.events.some((event: any) => event.id === draft.value.selectedEventId)) {
      draft.value.selectedEventId = draft.value.events[0]?.id ?? null
    }
  }

  function resetDraftOnOpen() {
    releaseSnapshotError.value = ""
    saveError.value = ""
    draftDetachedBoss.value = false
    modeDraftCache.value = {}
    customDraftTouched.value = false
    pendingConfirmAction.value = ""
    lastAddedEvent.value = null
    clearForkNoticeTimer()
    forkNoticeVisible.value = false
    draftTargetConfig.value = hasInlineTargetConfig.value
      ? JSON.parse(JSON.stringify(targetConfigProp.value))
      : null
    const { target: _target, targetConfig: _targetConfig, ...damageConfig } = damageConfigProp.value ?? {}
    const fallback = defaultDamageConfig(agent.value, cinemaLevel.value, potentialLevel.value)
    const shouldUseFallbackEvents = damageConfig?.mode === "adminDefault"
      && Array.isArray(fallback.events)
      && fallback.events.length > 0
    const savedLuminescenceEvents = (damageConfig?.events ?? [])
      .filter((event: any) => isLuminescenceSettlement(event))
    const fallbackEvents = shouldUseFallbackEvents
      ? fallback.events.map((event: any) => {
          if (!isLuminescenceSettlement(event)) return event
          const saved = savedLuminescenceEvents.find((item: any) => item?.id === event?.id)
            ?? savedLuminescenceEvents[0]
          if (!saved) return event
          const parameters = resolveLuminescenceParameters(saved)
          return {
            ...event,
            teammateAttack: parameters.teammateAttack,
            luminescenceDamageSharePct: parameters.luminescenceDamageSharePct,
          }
        })
      : fallback.events
    draft.value = JSON.parse(JSON.stringify(normalizeDraftForAgent({
      ...fallback,
      ...damageConfig,
      ...(shouldUseFallbackEvents ? {
        selectedEventId: fallback.selectedEventId ?? fallback.events[0]?.id,
        events: fallbackEvents,
      } : {}),
    })))
    normalizeDraftAnomalyEffects()
    normalizeDraftElapsedSeconds()
    normalizeDraftSkillSelections()
    normalizeDraftStunned()
    customDraftTouched.value = draft.value.mode === "custom" && Boolean(draft.value.events?.length)
    initialDraftSnapshot.value = currentDraftSnapshot()
  }

  function cleanupDraftOnClose() {
    clearForkNoticeTimer()
  }

  watch([skillCatalog, skillLevels, potentialLevel], () => {
    if (show.value) {
      normalizeDraftSkillSelections()
    }
  }, { deep: true })

  function detachBossInDraft() {
    draftDetachedBoss.value = true
    if (draftTargetConfig.value && typeof draftTargetConfig.value === "object") {
      const presets = Array.isArray(meta.value?.damageTargetPresets) ? meta.value.damageTargetPresets : []
      const currentPresetId = String(draftTargetConfig.value.presetId ?? "")
      const isValidPreset = currentPresetId === "custom"
        || presets.some((preset: any) => String(preset?.id ?? "") === currentPresetId)
      if (currentPresetId === "boss" || !isValidPreset) {
        const defense = Number(draftTargetConfig.value.defense)
        const matchedPreset = Number.isFinite(defense)
          ? presets.find((preset: any) => preset?.id
              && Number.isFinite(Number(preset.defense))
              && Math.abs(Number(preset.defense) - defense) < 1e-6)
          : null
        draftTargetConfig.value = {
          ...draftTargetConfig.value,
          presetId: matchedPreset ? String(matchedPreset.id) : "custom",
        }
      }
    }
    if (pendingConfirmAction.value === "changeBoss") {
      pendingConfirmAction.value = ""
    }
  }

  function handleChangeBossRequest() {
    if (hasDraftChanges.value) {
      pendingConfirmAction.value = "changeBoss"
      return
    }
    pendingConfirmAction.value = ""
    options.onChangeBossEmit()
  }

  function confirmChangeBoss() {
    pendingConfirmAction.value = ""
    options.onChangeBossEmit()
  }

  function selectEvent(eventId: string) {
    draft.value.selectedEventId = eventId
  }

  function updateEventById(eventId: string, patch: any, updateOptions: { clearLabel?: boolean } = {}) {
    if (isAdminDefaultMode.value) return
    draft.value.events = (draft.value.events ?? []).map((event: any) => {
      if (event.id !== eventId) return event
      const merged = { ...event, ...patch }
      const next = isReleaseSettlement(merged)
        ? normalizeAnomalyReleaseEventForAgent(merged, agent.value, { cinemaLevel: cinemaLevel.value })
        : merged
      if (updateOptions.clearLabel) delete next.label
      for (const key of Object.keys(next)) {
        if (next[key] === undefined) delete next[key]
      }
      return next
    })
    if (draft.value.mode === "custom") {
      customDraftTouched.value = true
    }
  }

  function setEventCountById(event: any, value: unknown) {
    if (!event) return
    const limits = breakdown.selectedEventCountLimits(event)
    const count = Number(value)
    const normalized = Number.isFinite(count)
      ? Math.max(limits.min, limits.max === null ? count : Math.min(limits.max, count))
      : Math.max(limits.min, 1)
    updateEventById(event.id, { count: normalized })
  }

  function stepEventCount(event: any, delta: -1 | 1) {
    if (!event) return
    const limits = breakdown.selectedEventCountLimits(event)
    const next = Math.max(limits.min, Number(event.count ?? 1) + delta)
    const bounded = limits.max === null ? next : Math.min(limits.max, next)
    updateEventById(event.id, { count: bounded })
  }

  function toggleEventStun(event: any) {
    if (!event) return
    updateEventById(event.id, { stunned: !eventStunValue(event) })
  }

  function updateSelectedEvent(patch: any, updateOptions: { clearLabel?: boolean } = {}) {
    const current = selectedEvent.value
    if (!current) return
    if (isAdminDefaultMode.value && !isLuminescenceSettlement(current)) return
    draft.value.events = draft.value.events.map((event: any) => {
      if (event.id !== current.id) return event
      const merged = { ...event, ...patch }
      const next = isReleaseSettlement(merged)
        ? normalizeAnomalyReleaseEventForAgent(merged, agent.value, { cinemaLevel: cinemaLevel.value })
        : merged
      if (updateOptions.clearLabel) {
        delete next.label
      }
      for (const key of Object.keys(next)) {
        if (next[key] === undefined) {
          delete next[key]
        }
      }
      return next
    })
    if (draft.value.mode === "custom") {
      customDraftTouched.value = true
    }
  }

  function updateSelectedEventCount(value: unknown) {
    const limits = breakdown.selectedEventCountLimits(selectedEvent.value)
    const count = Number(value)
    const normalized = Number.isFinite(count)
      ? Math.max(limits.min, limits.max === null ? count : Math.min(limits.max, count))
      : Math.max(limits.min, 1)
    updateSelectedEvent({ count: normalized })
  }

  function notifyAddedEvent(id: string, advanceAnchor: boolean, openEditIfNeeded: boolean) {
    addedNoticeNonce += 1
    lastAddedEvent.value = { id, advanceAnchor, openEditIfNeeded, nonce: addedNoticeNonce }
  }

  function insertCustomEvent(
    event: any,
    insertOptions: { afterEventId?: string | null, openEditIfNeeded?: boolean } = {},
  ) {
    if (!canEditEventStructure.value) return null
    const events = [...(draft.value.events ?? [])]
    const anchorIdx = insertOptions.afterEventId
      ? events.findIndex((item: any) => item.id === insertOptions.afterEventId)
      : -1
    if (anchorIdx >= 0) {
      events.splice(anchorIdx + 1, 0, event)
    } else {
      events.push(event)
    }
    draft.value.events = events
    draft.value.mode = "custom"
    customDraftTouched.value = true
    notifyAddedEvent(event.id, anchorIdx >= 0, Boolean(insertOptions.openEditIfNeeded))
    return event
  }

  function addSkillFromCatalog(payload: SkillCatalogPickPayload, afterEventId: string | null = null) {
    const kind = primarySkillEventKind.value
    const event = {
      id: makeEventId(kind),
      kind,
      skillRef: payload.skillRef,
      skillMultiplier: payload.skillMultiplier,
      critMode: "expected",
      count: payload.eventCountRange?.default ?? 1,
      stunned: true,
    }
    return insertCustomEvent(event, { afterEventId })
  }

  function addAnomalyBySettlement(settlementType: string, afterEventId: string | null = null) {
    if (breakdown.isWindAgent.value && ["disorder", "turbulence"].includes(settlementType)) return null
    if (settlementType === "release" && !breakdown.supportsRelease.value) return null
    const event = createAnomalySettlementEvent(settlementType)
    return insertCustomEvent(event, { afterEventId, openEditIfNeeded: true })
  }

  function addPresetSkillGroup(groupId: string, afterEventId: string | null = null) {
    if (!breakdown.hasSkillGroups.value) return null
    const event = createSkillGroupEvent(groupId)
    return insertCustomEvent(event, { afterEventId })
  }

  function addEvent(kind: string, afterEventId: string | null = null) {
    if (breakdown.isWindAgent.value && ["disorder", "turbulence"].includes(kind)) return null
    if (!canEditEventStructure.value) return null
    const normalizedKind = kind === "direct" ? primarySkillEventKind.value : kind
    if (normalizedKind === "sheer" && !canUseSheerDamage.value) return null
    if (normalizedKind === "sharp" && !canUseSharpDamage.value) return null
    if (normalizedKind === "skillGroup" && !breakdown.hasSkillGroups.value) return null
    const event = newEvent(normalizedKind)
    const inserted = insertCustomEvent(event, { afterEventId })
    if (inserted) {
      draft.value.selectedEventId = inserted.id
    }
    return inserted
  }

  function moveEvent(eventId: string, delta: -1 | 1) {
    if (!canEditEventStructure.value) return
    const events = [...(draft.value.events ?? [])]
    const index = events.findIndex((item: any) => item.id === eventId)
    const targetIndex = index + delta
    if (index < 0 || targetIndex < 0 || targetIndex >= events.length) return
    const [moved] = events.splice(index, 1)
    events.splice(targetIndex, 0, moved)
    draft.value.events = events
    draft.value.mode = "custom"
    customDraftTouched.value = true
  }

  function setAllEventsStunned(stunned: boolean) {
    if (!canEditEventStructure.value) return
    draft.value.events = (draft.value.events ?? []).map((event: any) => (
      isLuminescenceSettlement(event) ? event : { ...event, stunned }
    ))
    customDraftTouched.value = true
  }

  function duplicateEvent(eventId = selectedEvent.value?.id) {
    if (!canEditEventStructure.value) return null
    const current = (draft.value.events ?? []).find((event: any) => event.id === eventId) ?? selectedEvent.value
    if (!current) return null
    const event = { ...JSON.parse(JSON.stringify(current)), id: makeEventId("copy") }
    const index = (draft.value.events ?? []).findIndex((item: any) => item.id === current.id)
    const events = [...(draft.value.events ?? [])]
    events.splice(index >= 0 ? index + 1 : events.length, 0, event)
    draft.value.events = events
    draft.value.mode = "custom"
    customDraftTouched.value = true
    notifyAddedEvent(event.id, false, false)
    return event
  }

  function removeEvent(eventId = selectedEvent.value?.id) {
    if (!canEditEventStructure.value) return
    const current = (draft.value.events ?? []).find((event: any) => event.id === eventId) ?? selectedEvent.value
    if (!current) return
    const currentIndex = (draft.value.events ?? []).findIndex((event: any) => event.id === current.id)
    const events = draft.value.events.filter((event: any) => event.id !== current.id)
    draft.value.events = events
    if (!events.length) {
      draft.value.selectedEventId = null
    } else if (draft.value.selectedEventId === current.id) {
      const nextIndex = Math.max(0, Math.min(currentIndex, events.length - 1))
      draft.value.selectedEventId = events[nextIndex]?.id ?? null
    }
    draft.value.mode = "custom"
    customDraftTouched.value = true
  }

  function applyMode(mode: string, modeOptions: { forceForkFromDefault?: boolean } = {}) {
    const nextMode = normalizeDamageModeForAgent(mode, agent.value, cinemaLevel.value, potentialLevel.value)
    const prevMode = String(draft.value.mode ?? "")
    if (prevMode === nextMode && !modeOptions.forceForkFromDefault) {
      return
    }
    pendingConfirmAction.value = ""

    if (prevMode && Array.isArray(draft.value.events)) {
      modeDraftCache.value = {
        ...modeDraftCache.value,
        [prevMode]: {
          events: JSON.parse(JSON.stringify(draft.value.events)),
          selectedEventId: draft.value.selectedEventId ?? draft.value.events[0]?.id ?? null,
        },
      }
    }

    draft.value.mode = nextMode
    clearForkNoticeTimer()
    forkNoticeVisible.value = false

    if (nextMode === "custom" && modeOptions.forceForkFromDefault) {
      const sourceEvents = JSON.parse(JSON.stringify(draft.value.events ?? [eventForMode(primarySkillEventKind.value)]))
      draft.value.events = sourceEvents
      draft.value.selectedEventId = draft.value.selectedEventId ?? sourceEvents[0]?.id ?? null
      modeDraftCache.value = {
        ...modeDraftCache.value,
        custom: {
          events: JSON.parse(JSON.stringify(sourceEvents)),
          selectedEventId: draft.value.selectedEventId,
        },
      }
      triggerTransientForkNotice()
      return
    }

    if (nextMode === "adminDefault") {
      const fallback = defaultDamageConfig(agent.value, cinemaLevel.value, potentialLevel.value)
      const cachedAdmin = modeDraftCache.value.adminDefault
      const savedLuminescenceEvents = (cachedAdmin?.events ?? [])
        .filter((event: any) => isLuminescenceSettlement(event))
      draft.value.events = JSON.parse(JSON.stringify(fallback.events ?? [newEvent("direct")])).map((event: any) => {
        if (!isLuminescenceSettlement(event)) return event
        const saved = savedLuminescenceEvents.find((item: any) => item?.id === event?.id) ?? savedLuminescenceEvents[0]
        if (!saved) return event
        const parameters = resolveLuminescenceParameters(saved)
        return {
          ...event,
          teammateAttack: parameters.teammateAttack,
          luminescenceDamageSharePct: parameters.luminescenceDamageSharePct,
        }
      })
      draft.value.selectedEventId = cachedAdmin?.selectedEventId ?? fallback.selectedEventId ?? draft.value.events[0]?.id
      draft.value.skillLevelsByCategory = JSON.parse(JSON.stringify(fallback.skillLevelsByCategory ?? {}))
      return
    }

    const cached = modeDraftCache.value[nextMode]
    if (cached && Array.isArray(cached.events) && (nextMode === "custom" || cached.events.length)) {
      draft.value.events = JSON.parse(JSON.stringify(cached.events))
      draft.value.selectedEventId = cached.selectedEventId ?? draft.value.events[0]?.id ?? null
      return
    }

    if (nextMode === "single") {
      draft.value.events = [newEvent("direct")]
      draft.value.selectedEventId = draft.value.events[0].id
    } else if (nextMode === "sheer") {
      draft.value.events = [newEvent("sheer")]
      draft.value.selectedEventId = draft.value.events[0].id
    } else if (nextMode === "sharp") {
      draft.value.events = [newEvent("sharp")]
      draft.value.selectedEventId = draft.value.events[0].id
    } else if (nextMode === "anomaly") {
      draft.value.events = [newEvent("anomaly")]
      draft.value.selectedEventId = draft.value.events[0].id
    } else if (nextMode === "custom") {
      if (prevMode === "adminDefault") {
        triggerTransientForkNotice()
      }
      if (!Array.isArray(draft.value.events) || !draft.value.events.length) {
        draft.value.events = []
        draft.value.selectedEventId = null
      }
    }
  }

  function forkDefaultToCustom() {
    if (!isAdminDefaultMode.value) return
    if (customDraftTouched.value && modeDraftCache.value.custom?.events?.length) {
      pendingConfirmAction.value = "overwriteCustom"
      return
    }
    pendingConfirmAction.value = ""
    applyMode("custom", { forceForkFromDefault: true })
  }

  function confirmOverwriteCustomFromDefault() {
    pendingConfirmAction.value = ""
    applyMode("custom", { forceForkFromDefault: true })
  }

  function resumeExistingCustomDraft() {
    pendingConfirmAction.value = ""
    applyMode("custom")
  }

  function applySkill(value: any) {
    const countRange = normalizeEventCountRange(value.eventCountRange)
    const current = selectedEvent.value
    const currentCount = Number(current?.count ?? 1)
    const nextCount = countRange
      ? (currentCount >= countRange.min && (countRange.max === null || currentCount <= countRange.max) ? currentCount : countRange.default)
      : undefined
    updateSelectedEvent({
      skillMultiplier: value.skillMultiplier,
      skillRef: value.skillRef,
      ...(nextCount !== undefined ? { count: nextCount } : {}),
    }, { clearLabel: true })
  }

  function updateSelectedSkillGroup(groupId: string) {
    const normalized = normalizeSkillGroupReferenceEvent({
      ...selectedEvent.value,
      skillGroupId: groupId,
    }, agent.value, 0)
    if (!normalized) return
    const group = skillGroupById(agent.value, normalized.skillGroupId)
    const stunInfo = skillGroupStunSummary(group)
    updateSelectedEvent({
      skillGroupId: normalized.skillGroupId,
      count: normalized.count,
      ...(stunInfo.state !== "mixed" ? { stunned: stunInfo.defaultStunned } : {}),
    }, { clearLabel: true })
  }

  function applySwitchLuminescence() {
    pendingConfirmAction.value = ""
    updateSelectedEvent({
      ...luminescenceFieldsToClear(),
      kind: "anomaly",
      settlementType: "luminescence",
      triggerActorRef: { agentId: String(agent.value?.id ?? "") },
      teammateAttack: 2800,
      luminescenceDamageSharePct: 50,
      anomalyEffect: undefined,
      anomalyVariant: undefined,
      previousAnomalyEffect: undefined,
      disorderType: undefined,
      polarizedRatioPct: undefined,
      additionalProficiencySkillRef: undefined,
      additionalProficiencyMultiplierPct: undefined,
      elapsedSeconds: undefined,
      procCount: undefined,
      buildupContributors: undefined,
      anomalySource: undefined,
    }, { clearLabel: true })
    draft.value.events = (draft.value.events ?? []).filter((event: any) => event.id === selectedEvent.value?.id)
  }

  function updateAnomalySettlementType(value: string) {
    releaseSnapshotError.value = ""
    if (breakdown.isWindAgent.value && ["disorder", "turbulence"].includes(value)) return
    if (value === "disorder") {
      const effectId = breakdown.defaultAgentEffectId("disorder")
      const nextEvent = { ...selectedEvent.value, anomalyEffect: effectId, settlementType: "disorder" }
      updateSelectedEvent({
        ...luminescenceFieldsToClear(),
        settlementType: "disorder",
        anomalyEffect: effectId,
        previousAnomalyEffect: undefined,
        disorderType: selectedEvent.value?.disorderType ?? "normal",
        elapsedSeconds: normalizeElapsedSeconds(selectedEvent.value?.elapsedSeconds, Number.POSITIVE_INFINITY, breakdown.disorderElapsedStep(nextEvent)),
        procCount: undefined,
        buildupContributors: undefined,
        releaseSource: undefined,
        triggerActorRef: undefined,
        anomalySource: undefined,
        windSource: undefined,
        secondaryAnomalyEffect: undefined,
        secondAnomalyEffect: undefined,
        secondaryAnomalyRemainingSeconds: undefined,
        turbulenceEffect: undefined,
        turbulenceVariant: undefined,
        turbulenceMultiplierStatus: undefined,
      }, { clearLabel: true })
      return
    }
    if (value === "turbulence") {
      if (selectedEvent.value?.settlementType === "turbulence") return
      const anomalyEffect = breakdown.defaultAgentEffectId("turbulence")
      const nextEvent = { ...selectedEvent.value, anomalyEffect }
      updateSelectedEvent({
        ...luminescenceFieldsToClear(),
        kind: "anomaly",
        settlementType: "turbulence",
        anomalyEffect,
        anomalyVariant: undefined,
        elapsedSeconds: normalizeElapsedSeconds(
          selectedEvent.value?.elapsedSeconds,
          Number.POSITIVE_INFINITY,
          breakdown.turbulenceElapsedStep(nextEvent),
        ),
        procCount: undefined,
        buildupContributors: undefined,
        releaseSource: undefined,
        triggerActorRef: undefined,
        disorderType: undefined,
        polarizedRatioPct: undefined,
        additionalProficiencySkillRef: undefined,
        additionalProficiencyMultiplierPct: undefined,
        previousAnomalyEffect: undefined,
        windSource: undefined,
        anomalySource: undefined,
        secondaryAnomalyEffect: undefined,
        secondAnomalyEffect: undefined,
        secondaryAnomalyRemainingSeconds: undefined,
        turbulenceEffect: undefined,
        turbulenceVariant: undefined,
        turbulenceMultiplierStatus: undefined,
      }, { clearLabel: true })
      return
    }
    if (value === "release") {
      if (!breakdown.supportsRelease.value) return
      const profile = anomalyReleaseProfile(agent.value, "", damageElementForAgent(agent.value), cinemaLevel.value)
        ?? breakdown.releaseProfiles.value[0]
      const releaseEvent = normalizeAnomalyReleaseEventForAgent({
        ...selectedEvent.value,
        settlementType: "release",
        anomalyEffect: breakdown.defaultAgentEffectId("release"),
        ...(breakdown.releaseUi.value.isVelina ? { releaseSource: "broad_vortex" } : {}),
        triggerActorRef: { agentId: String(agent.value?.id ?? ""), profileId: String(profile?.id ?? "") },
        anomalySource: { actorRef: { agentId: String(agent.value?.id ?? "") } },
      }, agent.value, { cinemaLevel: cinemaLevel.value })
      updateSelectedEvent({ ...releaseEvent, ...luminescenceFieldsToClear() }, { clearLabel: true })
      return
    }
    if (value === "luminescence") {
      if (!breakdown.supportsLuminescence.value) return
      if (draft.value.mode === "custom" && (draft.value.events?.length ?? 0) > 1) {
        modeDraftCache.value = {
          ...modeDraftCache.value,
          custom: {
            events: JSON.parse(JSON.stringify(draft.value.events ?? [])),
            selectedEventId: draft.value.selectedEventId ?? null,
          },
        }
        pendingConfirmAction.value = "switchLuminescence"
        return
      }
      applySwitchLuminescence()
      return
    }
    updateSelectedEvent({
      ...luminescenceFieldsToClear(),
      settlementType: "attribute",
      anomalyEffect: breakdown.defaultAgentEffectId("attribute"),
      previousAnomalyEffect: undefined,
      disorderType: undefined,
      polarizedRatioPct: undefined,
      additionalProficiencySkillRef: undefined,
      additionalProficiencyMultiplierPct: undefined,
      elapsedSeconds: undefined,
      procCount: selectedEvent.value?.procCount ?? 1,
      anomalyVariant: selectedEvent.value?.anomalyVariant === "polarizedAssault" ? "polarizedAssault" : "normal",
      releaseSource: undefined,
      triggerActorRef: undefined,
      anomalySource: undefined,
      windSource: undefined,
      secondaryAnomalyEffect: undefined,
      secondAnomalyEffect: undefined,
      secondaryAnomalyRemainingSeconds: undefined,
      turbulenceEffect: undefined,
      turbulenceVariant: undefined,
      turbulenceMultiplierStatus: undefined,
    }, { clearLabel: true })
  }

  function updateReleaseProfile(profileId: string) {
    const profile = anomalyReleaseProfile(agent.value, profileId, "", cinemaLevel.value)
    if (!profile || !selectedEvent.value) return
    updateSelectedEvent({
      triggerActorRef: { agentId: String(agent.value?.id ?? ""), profileId: profile.id },
      releaseSkillRef: profile.releaseSkillRef ? { ...profile.releaseSkillRef } : undefined,
    }, { clearLabel: true })
  }

  function updateReleaseSourceAgent(agentId: string) {
    if (breakdown.releaseUi.value.sourceLocked) return
    const currentAgentId = String(agent.value?.id ?? "")
    if (agentId === currentAgentId) {
      releaseSnapshotError.value = ""
      updateSelectedEvent({ anomalySource: { actorRef: { agentId } } })
      return
    }
    const snapshot = sourceSnapshotProvider.value?.(agentId)
    if (!snapshot || snapshot.agentId !== agentId) {
      releaseSnapshotError.value = "该角色暂无已保存的异常快照，请先使用该角色完成一次计算。"
      return
    }
    releaseSnapshotError.value = ""
    updateSelectedEvent({ anomalySource: { actorRef: { agentId }, snapshot: JSON.parse(JSON.stringify(snapshot)) } })
  }

  function refreshReleaseSourceSnapshot() {
    const agentId = String(selectedEvent.value?.anomalySource?.actorRef?.agentId ?? "")
    if (agentId) updateReleaseSourceAgent(agentId)
  }

  function updateTurbulenceEffect(anomalyEffect: string) {
    updateSelectedEvent(normalizeTurbulenceEditorEvent({ ...selectedEvent.value, anomalyEffect }, agent.value, meta.value))
  }

  function updateDisorderEffect(effectId: string) {
    const nextEvent = { ...selectedEvent.value, anomalyEffect: effectId }
    updateSelectedEvent({
      anomalyEffect: effectId,
      previousAnomalyEffect: undefined,
      elapsedSeconds: normalizeElapsedSeconds(selectedEvent.value?.elapsedSeconds, Number.POSITIVE_INFINITY, breakdown.disorderElapsedStep(nextEvent)),
    }, { clearLabel: true })
  }

  function updateDisorderType(value: string) {
    if (value !== "polarized") {
      updateSelectedEvent({
        disorderType: value,
        polarizedRatioPct: undefined,
        additionalProficiencySkillRef: undefined,
        additionalProficiencyMultiplierPct: undefined,
      })
      return
    }
    updateSelectedEvent({ disorderType: value })
  }

  function updatePolarizedRatioPct(value: number | null) {
    if (value === null || value === undefined || !Number.isFinite(Number(value)) || Number(value) <= 0) {
      updateSelectedEvent({ polarizedRatioPct: undefined })
      return
    }
    updateSelectedEvent({ polarizedRatioPct: Number(value) })
  }

  function updatePolarizedDisorderSkill(value: string | null) {
    const found = breakdown.polarizedDisorderSkillOptions.value.find((item: any) => item.value === value)
    if (found) {
      updateSelectedEvent({
        additionalProficiencySkillRef: { ...found.ref },
        additionalProficiencyMultiplierPct: undefined,
      })
      return
    }
    updateSelectedEvent({ additionalProficiencySkillRef: undefined })
  }

  function updateAdditionalProficiencyMultiplierPct(value: number | null) {
    if (value === null || value === undefined || !Number.isFinite(Number(value)) || Number(value) < 0) {
      updateSelectedEvent({ additionalProficiencyMultiplierPct: undefined })
      return
    }
    updateSelectedEvent({ additionalProficiencyMultiplierPct: Number(value) })
  }

  function updateElapsedSeconds(value: unknown) {
    updateSelectedEvent({
      elapsedSeconds: normalizeElapsedSeconds(value, Number.POSITIVE_INFINITY, breakdown.disorderElapsedStep(selectedEvent.value)),
    })
  }

  async function commitSave(damageConfig: any) {
    if (saving.value) return
    const handler = saveHandler.value
    if (handler) {
      saving.value = true
      saveError.value = ""
      try {
        await handler({
          damageConfig,
          ...(hasInlineTargetConfig.value ? { targetConfig: draftTargetConfig.value } : {}),
          ...(draftDetachedBoss.value ? { detachBoss: true } : {}),
        })
        options.onCloseEmit()
      } catch (error) {
        saveError.value = error instanceof Error ? error.message : "保存失败，请重试。"
      } finally {
        saving.value = false
      }
      return
    }
    options.onSaveEmit(damageConfig)
    options.onCloseEmit()
  }

  function save() {
    if (saving.value || turbulenceWarnings.value.length || hasEmptyCustomDraft.value) return
    if (draft.value.mode === "adminDefault") {
      const fallback = defaultDamageConfig(agent.value, cinemaLevel.value, potentialLevel.value)
      const draftLuminescenceEvents = (draft.value.events ?? [])
        .filter((event: any) => isLuminescenceSettlement(event))
      void commitSave({
        ...fallback,
        mode: "adminDefault",
        selectedEventId: fallback.selectedEventId ?? fallback.events?.[0]?.id,
        events: JSON.parse(JSON.stringify(fallback.events ?? [])).map((event: any) => {
          if (isLuminescenceSettlement(event)) {
            const draftEvent = draftLuminescenceEvents.find((item: any) => item?.id === event?.id)
              ?? draftLuminescenceEvents[0]
              ?? event
            return normalizeLuminescenceDraftEvent(draftEvent)
          }
          return {
            ...event,
            stunned: eventStunValue(event),
          }
        }),
      })
      return
    }
    normalizeDraftSkillSelections()
    normalizeDraftStunned()
    normalizeDraftAnomalyEffects()
    normalizeDraftElapsedSeconds()
    const normalizedDraft = isDamageModeAllowedForAgent(
      draft.value.mode,
      agent.value,
      cinemaLevel.value,
      potentialLevel.value,
    )
      ? draft.value
      : normalizeDraftForAgent(draft.value)
    const { target: _target, targetConfig: _targetConfig, ...damageConfig } = normalizedDraft
    void commitSave(damageConfig)
  }

  return {
    draft,
    draftTargetConfig,
    draftDetachedBoss,
    modeDraftCache,
    customDraftTouched,
    pendingConfirmAction,
    forkNoticeVisible,
    saving,
    saveError,
    releaseSnapshotError,
    lastAddedEvent,
    selectedEvent,
    hasInlineTargetConfig,
    effectiveLinkedBoss,
    resolvedDraftTarget,
    hasDraftChanges,
    isAdminDefaultMode,
    canEditEventStructure,
    isCustomRotationWorkbench,
    isSingleSkillCatalogMode,
    primarySkillEventKind,
    customAddSkillLabel,
    adminCalculationConfig,
    calculationModeOptions,
    customAnomalyAddOptions,
    selectedDefaultHasExtraDetail,
    hasEmptyCustomDraft,
    eventWarnings,
    turbulenceWarnings,
    rotationOverview,
    breakdown,
    resetDraftOnOpen,
    cleanupDraftOnClose,
    detachBossInDraft,
    handleChangeBossRequest,
    confirmChangeBoss,
    selectEvent,
    setEventCountById,
    stepEventCount,
    toggleEventStun,
    updateSelectedEvent,
    updateSelectedEventCount,
    addSkillFromCatalog,
    addAnomalyBySettlement,
    addPresetSkillGroup,
    addEvent,
    moveEvent,
    setAllEventsStunned,
    duplicateEvent,
    removeEvent,
    applyMode,
    forkDefaultToCustom,
    confirmOverwriteCustomFromDefault,
    resumeExistingCustomDraft,
    applySkill,
    updateSelectedSkillGroup,
    applySwitchLuminescence,
    updateAnomalySettlementType,
    updateReleaseProfile,
    updateReleaseSourceAgent,
    refreshReleaseSourceSnapshot,
    updateTurbulenceEffect,
    updateDisorderEffect,
    updateDisorderType,
    updatePolarizedRatioPct,
    updatePolarizedDisorderSkill,
    updateAdditionalProficiencyMultiplierPct,
    updateElapsedSeconds,
    save,
  }
}
