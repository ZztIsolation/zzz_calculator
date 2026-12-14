<script setup lang="ts">
import { cleanStoredReactiveEvent, isWindAgent as hasWindAttribute, WIND_TURBULENCE_NOTICE } from "@core/anomalySettlement.js"
import { computed, ref, watch } from "vue"
import { NButton, NInput, NInputNumber, NModal, NRadioButton, NRadioGroup, NSelect, NSwitch, NTag } from "naive-ui"
import { Copy, Info, Lock, RefreshCcw, Trash2 } from "lucide-vue-next"
import SkillPickerModal from "@/components/SkillPickerModal.vue"
import EnemyTargetConfigPanel from "@/components/EnemyTargetConfigPanel.vue"
import LuminescenceEventEditor from "@/components/LuminescenceEventEditor.vue"
import { resolveLuminescenceParameters } from "@/utils/luminescenceParameters"
import {
  ELEMENTS,
  defaultDamageConfig,
  defaultTargetConfig,
  hasAdminDefaultCalculation,
  isDamageModeAllowedForAgent,
  isArmorerAgent,
  isRuptureAgent,
  normalizeDamageModeForAgent,
} from "@/stores/build"
import {
  anomalyEffectLabel,
  damageEventKindLabel,
  damageEventNeedsSkillMultiplier,
  damageEventSubjectLabel,
  damageSkillRefPathLabel,
  disorderEffectLabel,
  formatPercent,
  labelOf,
  textOf,
  skillCategoryLabel,
  skillRowLabel,
} from "@/utils/format"
import {
  damageSkillRowsWithGeneratedTotals,
  defaultSkillLevel,
  normalizeSkillLevel,
  skillRowValue,
} from "@core/skillMultiplierCandidates.js"
import { damageModifierAppliesTo, isTeamAnomalyDamageModifier, resolveAnomalyCritForEvent } from "@core/calculator-core.js"
import {
  calculationSkillGroups,
  defaultSkillGroupReferenceEvent,
  hasCalculationSkillGroups,
  normalizeSkillGroupReferenceEvent,
  skillGroupById,
  skillGroupCountLimits,
} from "@core/calculationSkillGroups.js"
import { resolveDefaultCalculationConfig } from "@core/defaultCalculationConfig.js"
import {
    disorderBaseMultiplier,
    disorderElapsedStepSeconds,
    disorderMultiplierScale,
    normalizeElapsedSeconds,
    normalizeDamageScale,
    resolveDamageEventMultiplier,
    resolvePolarizedDisorderSkillRef,
    turbulenceBaseMultiplier,
    turbulenceElapsedStepSeconds,
} from "@core/damageEventMultipliers.js"
import { damageElementForAgent } from "@core/shared-combat.js"
import { corePassiveScalingRow } from "@core/corePassiveScaling.js"
import {
  anomalyReleaseProfile,
  anomalyReleaseProfiles,
  evaluateAnomalyReleaseProfile,
  resolveReleaseSkillRef,
  isAriaReleaseSourceLocked,
  isFioniReleaseSourceLocked,
  isVelinaReleaseAgent,
  isReleaseSettlement,
  normalizeAnomalyReleaseEventForAgent,
  VELINA_RELEASE_SOURCES,
} from "@core/anomalyRelease.js"
import { isLuminescenceSettlement } from "@core/luminescence.js"
import { defaultTurbulenceEffectId, normalizeTurbulenceEditorEvent, turbulenceConfigurationWarning, turbulenceEffectLabel, turbulenceEffectsFor, turbulenceSourceOptions } from "@/utils/turbulence"

const props = defineProps<{
  show: boolean
  damageConfig: any
  skillCatalog: any
  skillLevels: Record<string, any>
  meta: any
  agent?: any
  cinemaLevel?: number
  potentialLevel?: number
  combatEffects?: any[]
  releaseContext?: {
    inCombatPanel?: any
    outOfCombatPanel?: any
    outOfCombatBaseAtk?: number
    coreSkillLevel?: string | number
    luminescenceDamageMultiplier?: number
    teamAnomalyDamageMultiplier?: number
  }
  sourceSnapshotProvider?: (agentId: string) => any
  targetConfig?: any
  damageElement?: string
  saveHandler?: (payload: { damageConfig: any, targetConfig?: any }) => Promise<void> | void
}>()

const emit = defineEmits<{
  "update:show": [value: boolean]
  save: [value: any]
}>()

const draft = ref<any>(defaultDamageConfig())
const draftTargetConfig = ref<any>(null)
const targetEditorOpen = ref(false)
const saving = ref(false)
const saveError = ref("")
const showSkillPicker = ref(false)
const releaseSnapshotError = ref("")

const targetElementLabels: Record<string, string> = {
  physical: "物理",
  fire: "火",
  ice: "冰",
  electric: "电",
  ether: "以太",
  wind: "风",
}
const hasInlineTargetConfig = computed(() => Boolean(props.targetConfig && typeof props.targetConfig === "object"))
const resolvedDraftTarget = computed(() => {
  const fallback = defaultTargetConfig()
  const raw = draftTargetConfig.value ?? props.targetConfig ?? {}
  return {
    ...fallback,
    ...raw,
    resistanceByElement: {
      ...fallback.resistanceByElement,
      ...(raw?.resistanceByElement ?? {}),
    },
  }
})
const inlineTargetSummaryText = computed(() => {
  const target = resolvedDraftTarget.value
  const presets = Array.isArray(props.meta?.damageTargetPresets) ? props.meta.damageTargetPresets : []
  const preset = presets.find((item: any) => item.id === target.presetId)
  const presetName = preset ? labelOf(preset) : "自定义敌方"
  const defense = preset && Number.isFinite(Number(preset.defense)) ? Number(preset.defense) : target.defense
  const element = String(props.damageElement ?? "")
  const resText = ELEMENTS.includes(element)
    ? ` · ${targetElementLabels[element] ?? element}抗 ${Number(target.resistanceByElement?.[element] ?? 0)}%`
    : ""
  return `${presetName} · 防御 ${defense} · 失衡 ${target.stunMultiplier}%${resText}`
})
const isAdminDefaultMode = computed(() => draft.value.mode === "adminDefault")
const canEditEventStructure = computed(() => draft.value.mode === "custom")
const canUseSheerDamage = computed(() => isRuptureAgent(props.agent))
const canUseSharpDamage = computed(() => isArmorerAgent(props.agent))
const primarySkillEventKind = computed(() =>
  canUseSharpDamage.value ? "sharp" : canUseSheerDamage.value ? "sheer" : "direct",
)
const primarySkillButtonLabel = computed(() =>
  canUseSharpDamage.value ? "添加技能（锐化）" : canUseSheerDamage.value ? "添加技能（贯穿）" : "添加技能",
)
const canUseAdminDefault = computed(() => hasAdminDefaultCalculation(props.agent, props.cinemaLevel ?? 0, props.potentialLevel ?? 0))
const adminCalculationConfig = computed(() => resolveDefaultCalculationConfig(
  props.agent?.defaultCalculationConfig,
  props.cinemaLevel ?? 0,
  props.potentialLevel ?? 0,
))
const skillGroups = computed(() => calculationSkillGroups(props.agent))
const hasSkillGroups = computed(() => skillGroups.value.length > 0)
const skillGroupOptions = computed(() => skillGroups.value.map((group: any) => ({
  label: skillGroupLabel(group),
  value: group.id,
})))
const calculationModeOptions = computed(() => [
  !canUseSheerDamage.value && !canUseSharpDamage.value ? { label: "最大化单个技能伤害", value: "single" } : null,
  canUseSheerDamage.value ? { label: "最大化贯穿伤害", value: "sheer" } : null,
  canUseSharpDamage.value ? { label: "最大化锐化伤害", value: "sharp" } : null,
  { label: "最大化异常伤害", value: "anomaly" },
  { label: canUseAdminDefault.value ? labelOf(adminCalculationConfig.value) : "管理员默认循环（未配置）", value: "adminDefault", disabled: !canUseAdminDefault.value },
  { label: "自定义", value: "custom" },
].filter((option): option is { label: string, value: string, disabled?: boolean } => Boolean(option)))
const critModeOptions = [
  { label: "期望", value: "expected" },
  { label: "暴击", value: "crit" },
  { label: "非暴击", value: "nonCrit" },
]
const sharpCritModeOptions = [
  { label: "期望", value: "expected" },
  { label: "不触发锐暴", value: "nonCrit" },
  { label: "一次锐暴", value: "sharpCrit" },
  { label: "二次锐暴", value: "lacerationCrit" },
]
const releaseProfiles = computed(() => anomalyReleaseProfiles(props.agent, props.cinemaLevel ?? 0))
const supportsRelease = computed(() => releaseProfiles.value.length > 0)
const supportsLuminescence = computed(() => props.agent?.id === "remielle_dan" || props.agent?.luminescenceModel?.status === "implemented")
const releaseSourceLocked = computed(() => isAriaReleaseSourceLocked(props.agent))
const releaseSourceReadOnly = computed(() => releaseSourceLocked.value || isFioniReleaseSourceLocked(props.agent))
const releaseProfileOptions = computed(() => releaseProfiles.value.map((profile: any) => ({
  label: textOf(profile.name) || profile.id,
  value: profile.id,
})))
const isVelinaRelease = computed(() => isVelinaReleaseAgent(props.agent))
const isWindAgent = computed(() => hasWindAttribute(props.agent))
const velinaReleaseSourceOptions = computed(() => VELINA_RELEASE_SOURCES.map(source => ({
  label: source.label,
  value: source.value,
})))
type SettlementOption = { label: string, value: string, disabled?: boolean, title?: string }
const anomalySettlementOptions = computed<SettlementOption[]>(() => {
  const options: Array<SettlementOption | null> = [
    { label: "属性异常", value: "attribute" },
    !isWindAgent.value ? { label: "乱流", value: "turbulence" } : null,
    !isWindAgent.value ? { label: "紊乱结算", value: "disorder" } : null,
    { label: "异放", value: "release", disabled: !supportsRelease.value, title: supportsRelease.value ? "" : "暂不支持" },
    supportsLuminescence.value ? { label: "耀变", value: "luminescence" } : null,
  ]
  return options.filter((item): item is SettlementOption => item !== null)
})
const disorderTypeOptions = [
  { label: "普通紊乱", value: "normal" },
  { label: "极性紊乱", value: "polarized" },
]
const anomalyVariantOptions = [
  { label: "普通异常", value: "normal" },
  { label: "极性强击", value: "polarizedAssault" },
]

function eventForMode(mode: string) {
  if (mode === "sheer") return newEvent("sheer")
  if (mode === "anomaly") return newEvent("anomaly")
  if (mode === "sharp") return newEvent("sharp")
  return newEvent("direct")
}

function normalizeDraftForAgent(config: any) {
  const mode = normalizeDamageModeForAgent(config?.mode, props.agent, props.cinemaLevel ?? 0, props.potentialLevel ?? 0)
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

watch(() => props.show, value => {
  if (value) {
    releaseSnapshotError.value = ""
    saveError.value = ""
    targetEditorOpen.value = false
    draftTargetConfig.value = hasInlineTargetConfig.value
      ? JSON.parse(JSON.stringify(props.targetConfig))
      : null
    const { target: _target, targetConfig: _targetConfig, ...damageConfig } = props.damageConfig ?? {}
    const fallback = defaultDamageConfig(props.agent, props.cinemaLevel ?? 0, props.potentialLevel ?? 0)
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
  }
})

watch([() => props.skillCatalog, () => props.skillLevels, () => props.potentialLevel], () => {
  if (props.show) {
    normalizeDraftSkillSelections()
  }
}, { deep: true })

const anomalyOptions = computed(() => (props.meta?.anomalyEffects ?? [])
  .filter((effect: any) => effect.settlementType === "attribute")
  .map((effect: any) => ({
  label: anomalyEffectLabel(effect.id, props.meta),
  value: effect.id,
})))

const disorderOptions = computed(() => (props.meta?.disorderEffects ?? []).map((effect: any) => ({
  label: disorderEffectLabel(effect.id, props.meta),
  value: effect.id,
})))

const turbulenceEffects = computed(() => turbulenceEffectsFor(props.meta))
const turbulenceOptions = computed(() => turbulenceSourceOptions(props.meta))
const turbulenceWarnings = computed(() => [...new Set<string>((draft.value.events ?? [])
  .map((event: any) => turbulenceConfigurationWarning(event, props.meta)).filter(Boolean))])

function agentLabel(agentId: string) {
  return labelOf((props.meta?.agents ?? []).find((agent: any) => agent?.id === agentId)) || agentId || "未配置"
}

const releaseSourceOptions = computed(() => (props.meta?.agents ?? []).map((agent: any) => ({
  label: labelOf(agent) || agent.id,
  value: agent.id,
})))

const selectedEvent = computed(() => (draft.value.events ?? []).find((event: any) => event.id === draft.value.selectedEventId) ?? draft.value.events?.[0])
const skillCategories = computed(() => props.skillCatalog?.categories ?? [])
const skillCategoryOptions = computed(() => skillCategories.value.map((category: any) => ({
    label: skillCategoryLabel(category.id, category),
    value: category.id,
  })))

function luminescencePreviewEvent(event: any) {
  return {
    ...event,
    kind: "anomaly",
    settlementType: "luminescence",
    triggerActorRef: { agentId: String(props.agent?.id ?? event?.triggerActorRef?.agentId ?? "") },
    damageElement: props.agent?.damageElement ?? props.agent?.attribute,
    anomalyVariant: "normal",
  }
}

function luminescenceDamageMultipliersFromEffects(event: any) {
  const previewEvent = luminescencePreviewEvent(event)
  let luminescenceDamageBonus = 0
  let teamAnomalyDamageBonus = 0
  for (const combatEffect of props.combatEffects ?? []) {
    for (const modifier of combatEffect?.resolvedDamageModifiers ?? []) {
      if (modifier?.kind !== "anomalyDamageBonus" || !damageModifierAppliesTo(modifier, previewEvent)) continue
      const value = Number(modifier?.value ?? 0)
      if (!Number.isFinite(value)) continue
      luminescenceDamageBonus += value
      if (isTeamAnomalyDamageModifier(modifier)) {
        teamAnomalyDamageBonus += value
      }
    }
  }
  return {
    luminescenceDamageMultiplier: Math.max(0, 1 + luminescenceDamageBonus),
    teamAnomalyDamageMultiplier: Math.max(0, 1 + teamAnomalyDamageBonus),
  }
}

function explicitNonNegativeMultiplier(raw: unknown) {
  if (raw !== undefined && raw !== null && raw !== "") {
    const explicit = Number(raw)
    if (Number.isFinite(explicit) && explicit >= 0) {
      return explicit
    }
  }
  return null
}

const luminescencePreviewMultipliers = computed(() => {
  const derived = luminescenceDamageMultipliersFromEffects(selectedEvent.value)
  return {
    luminescenceDamageMultiplier: explicitNonNegativeMultiplier(props.releaseContext?.luminescenceDamageMultiplier)
      ?? derived.luminescenceDamageMultiplier,
    teamAnomalyDamageMultiplier: explicitNonNegativeMultiplier(props.releaseContext?.teamAnomalyDamageMultiplier)
      ?? derived.teamAnomalyDamageMultiplier,
  }
})

function eventTitle(event: any) {
  if (isLuminescenceSettlement(event)) {
    return "队伍异常评分"
  }
  if (event?.kind === "skillGroup") {
    return `技能组 · ${skillGroupLabel(selectedSkillGroup(event))}`
  }
  const displayEvent = eventWithSkillSelection(event)
  return `${damageEventKindLabel(displayEvent)} · ${damageEventSubjectLabel(displayEvent, props.meta, props.skillCatalog)}`
}

function eventListTitle(event: any) {
  const displayEvent = eventWithSkillSelection(event)
  if (isDirectSkillEvent(displayEvent)) {
    const selection = selectedSkillSelection(displayEvent)
    const subject = selection
      ? `${labelOf(selection.move)} / ${skillRowLabel(selection.row)}`
      : damageEventSubjectLabel(displayEvent, props.meta, props.skillCatalog)
    return subject
  }
  return eventTitle(event)
}

function releaseEffect(event: any) {
  const effectId = String(event?.anomalyEffect ?? "")
  return (props.meta?.anomalyEffects ?? []).find((effect: any) => effect?.id === effectId) ?? null
}

function releaseModifierValues(event: any, effect: any) {
  const previewEvent = {
    ...event,
    kind: "anomaly",
    settlementType: "release",
    anomalyVariant: "release",
    damageElement: effect?.element ?? event?.damageElement,
  }
  let releaseProficiencyYieldBonus = 0
  for (const combatEffect of props.combatEffects ?? []) {
    for (const modifier of combatEffect?.resolvedDamageModifiers ?? []) {
      if (modifier?.kind !== "releaseProficiencyYieldBonus" || !damageModifierAppliesTo(modifier, previewEvent)) continue
      const value = Number(modifier?.value ?? 0)
      if (Number.isFinite(value)) releaseProficiencyYieldBonus += value
    }
  }
  return { releaseProficiencyYieldBonus }
}

function releaseBreakdown(event: any) {
  if (!isReleaseSettlement(event)) return null
  const effect = releaseEffect(event)
  const profileId = isVelinaReleaseAgent(props.agent)
    ? event?.releaseSource
    : event?.triggerActorRef?.profileId
  const profile = anomalyReleaseProfile(props.agent, profileId, effect?.element, props.cinemaLevel ?? 0)
  if (!effect || !profile) return null
  try {
    const releaseModifiers = releaseModifierValues(event, effect)
    const evaluated = evaluateAnomalyReleaseProfile(profile, {
      cinemaLevel: props.cinemaLevel ?? 0,
      originalBaseMultiplier: Number(effect.baseMultiplier ?? 0),
      trigger: {
        inCombatPanel: props.releaseContext?.inCombatPanel ?? {},
        outOfCombatPanel: props.releaseContext?.outOfCombatPanel ?? {},
      },
      releaseModifiers,
      coreScalingRow: corePassiveScalingRow(props.agent, props.releaseContext?.coreSkillLevel),
      releaseSkillMultiplier: releaseSkillMultiplierFor(profile, event),
      event,
      eventElement: effect.element,
    })
    const conversionSource = releaseTraceNode(evaluated.trace, (trace: any) => trace.whiteBoxRole === "conversionSource")
    const stunnedCondition = releaseTraceNode(evaluated.trace, (trace: any) => trace.kind === "condition")
    const proficiencyYieldModifier = releaseTraceNode(
      evaluated.trace,
      (trace: any) => trace.kind === "releaseModifier" && trace.modifier === "releaseProficiencyYieldBonus",
    )
    return {
      ...evaluated,
      currentMultiplier: evaluated.finalBaseMultiplier * normalizeDamageScale(event),
      effectLabel: anomalyEffectLabel(effect.id, props.meta),
      triggerLabel: labelOf(props.agent),
      sourceLabel: isVelinaReleaseAgent(props.agent)
        ? labelOf(props.agent)
        : agentLabel(event?.anomalySource?.actorRef?.agentId),
      snapshot: event?.anomalySource?.snapshot ?? null,
      conversionSourceLabel: conversionSource?.label ?? "转换数据来源",
      conversionSourceValue: Number(conversionSource?.rawValue ?? conversionSource?.value ?? 0),
      conversionSourceUnit: conversionSource?.unit,
      hasStunnedRatio: Boolean(stunnedCondition),
      stunnedRatio: stunnedCondition ? Number(stunnedCondition.value ?? 1) : 1,
      hasProficiencyYieldModifier: Number(proficiencyYieldModifier?.modifierBonus ?? 0) !== 0,
      proficiencyYieldFactor: Number(proficiencyYieldModifier?.modifierFactor ?? 1),
    }
  } catch {
    return null
  }
}

function releaseSkillMultiplierFor(profile: any, event: any) {
  return resolveReleaseSkillRef({ agentSkills: props.skillCatalog ? [props.skillCatalog] : [] }, props.agent,
    profile?.releaseSkillRef ?? event?.releaseSkillRef, { skillLevelsByCategory: props.skillLevels, coreSkillLevel: props.releaseContext?.coreSkillLevel })?.releaseSkillMultiplier
}

function updateReleaseProfile(profileId: string) {
  const profile = anomalyReleaseProfile(props.agent, profileId, "", props.cinemaLevel ?? 0)
  if (!profile || !selectedEvent.value) return
  updateSelectedEvent({
    triggerActorRef: { agentId: String(props.agent?.id ?? ""), profileId: profile.id },
    releaseSkillRef: profile.releaseSkillRef ? { ...profile.releaseSkillRef } : undefined,
  }, { clearLabel: true })
}

function releaseTraceNode(trace: any, predicate: (value: any) => boolean): any | null {
  if (!trace) return null
  if (predicate(trace)) return trace
  for (const child of trace.children ?? []) {
    const match = releaseTraceNode(child, predicate)
    if (match) return match
  }
  return null
}

function formatReleaseValue(value: unknown) {
  const numeric = Number(value)
  if (!Number.isFinite(numeric)) return "-"
  return numeric.toLocaleString("zh-CN", { maximumFractionDigits: 6, useGrouping: false })
}

const ARIA_RELEASE_CORE_DESCRIPTION = "爱芮的第三段[普通攻击：绝对音准]重击命中处于以太异常状态、电属性异常状态、火属性异常状态、物理属性异常状态、冰属性异常状态的目标时，触发一次[异放]：额外结算一次属性异常伤害，相对于原属性异常伤害的比例为每10点初始异常掌控27.5%/14.3%/35.7%/2.5%/3.6%，当目标处于失衡状态下时，该伤害比例额外提升50%。"

const selectedReleaseBreakdown = computed(() => releaseBreakdown(selectedEvent.value))

function eventMultiplier(event: any) {
  const release = releaseBreakdown(event)
  if (release) return release.currentMultiplier
  const disorder = disorderBreakdown(event)
  if (disorder) {
    return disorder.currentMultiplier
  }
  if (event?.settlementType === "turbulence") {
    return turbulencePreview(event)?.currentMultiplier ?? null
  }
  return resolveDamageEventMultiplier(eventWithSkillSelection(event), props.meta)
}

function eventMultiplierText(event: any) {
  const multiplier = eventMultiplier(event)
  return multiplier === null ? "-" : formatPercent(multiplier, 3)
}

function skillGroupLabel(group: any) {
  return labelOf(group) || group?.id || "技能组"
}

function skillGroupEventCount(group: any) {
  return Array.isArray(group?.events) ? group.events.length : 0
}

function selectedSkillGroup(event: any = selectedEvent.value) {
  return skillGroupById(props.agent, event?.skillGroupId)
}

function skillGroupChildEvents(group: any = selectedSkillGroup()) {
  return Array.isArray(group?.events) ? group.events : []
}

function eventCount(event: any) {
  const count = Number(event?.count ?? 1)
  return Number.isFinite(count) ? count : 1
}

function eventStunLabel(event: any) {
  return event?.stunned === false ? "未失衡" : "失衡"
}

function eventStunValue(event: any) {
  return event?.stunned !== false
}

function critOptionsForEvent(event: any) {
  return event?.kind === "sharp" ? sharpCritModeOptions : critModeOptions
}

function anomalyCritPreviewEvent(event: any) {
  if (event?.kind !== "anomaly") return null
  const settlementType = event.settlementType ?? "attribute"
  if (!["attribute", "release", "turbulence"].includes(settlementType)) return null
  const effect = settlementType === "turbulence"
    ? turbulenceEffectFor(event)
    : releaseEffect(event)
  return {
    ...event,
    kind: "anomaly",
    settlementType,
    damageElement: effect?.element ?? damageElementForAgent(props.agent),
    stunned: eventStunValue(event),
    releaseProfile: settlementType === "release"
      ? anomalyReleaseProfile(props.agent, isVelinaRelease.value ? event.releaseSource : event.triggerActorRef?.profileId, effect?.element, props.cinemaLevel ?? 0)
      : undefined,
    releaseCoreScalingRow: settlementType === "release" ? corePassiveScalingRow(props.agent, props.releaseContext?.coreSkillLevel) : undefined,
    ...(settlementType === "release" ? {
      cinemaLevel: props.cinemaLevel ?? 0,
      releaseSkillMultiplier: releaseSkillMultiplierFor(
        anomalyReleaseProfile(props.agent, event.triggerActorRef?.profileId, effect?.element, props.cinemaLevel ?? 0),
        event,
      ),
      releaseAnomalyCritDmgBonus: Number(anomalyReleaseProfile(props.agent, event.triggerActorRef?.profileId, effect?.element, props.cinemaLevel ?? 0)?.critDmgBonus ?? 0),
    } : {}),
  }
}

function anomalyCritState(event: any) {
  const preview = anomalyCritPreviewEvent(event)
  if (!preview) return null
  const modifiers = (props.combatEffects ?? []).flatMap((combatEffect: any) => combatEffect?.resolvedDamageModifiers ?? [])
  return resolveAnomalyCritForEvent(
    preview,
    { damageModifiers: modifiers },
    props.releaseContext?.inCombatPanel ?? {},
    props.releaseContext?.outOfCombatPanel ?? props.releaseContext?.inCombatPanel ?? {},
  )
}

function anomalyCritModeAvailable(event: any) {
  return Boolean(anomalyCritState(event)?.available)
}

function skillGroupChildTotalCount(childEvent: any, groupEvent: any = selectedEvent.value) {
  return eventCount(childEvent) * eventCount(groupEvent)
}

function skillGroupChildTitle(childEvent: any) {
  const displayEvent = eventWithSkillSelection(childEvent)
  return `${damageEventKindLabel(displayEvent)} · ${damageEventSubjectLabel(displayEvent, props.meta, props.skillCatalog)}`
}

function selectedEventCountLimits(event: any = selectedEvent.value) {
  if (event?.kind !== "skillGroup") {
    const range = normalizeEventCountRange(selectedRow(event)?.eventCountRange)
    return range ? { min: range.min, max: range.max, step: 1 } : { min: 0, max: null, step: 1 }
  }
  return { ...skillGroupCountLimits(selectedSkillGroup(event) ?? {}), max: null }
}

function normalizeEventCountRange(value: any) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const min = Number.isFinite(Number(value.min)) ? Number(value.min) : 0
  const requestedMax = Number(value.max)
  const max = Number.isFinite(requestedMax) ? Math.max(min, requestedMax) : null
  const requestedDefault = Number(value.default)
  const fallbackDefault = Number.isFinite(requestedDefault) ? requestedDefault : min
  return {
    min,
    max,
    default: Math.max(min, max === null ? fallbackDefault : Math.min(max, fallbackDefault)),
  }
}

function normalizedCountForRange(value: unknown, range: any) {
  const numeric = Number(value)
  const fallback = range?.default ?? 1
  const count = Number.isFinite(numeric) ? numeric : fallback
  if (!range) return Math.max(0, count)
  return Math.max(range.min, range.max === null ? count : Math.min(range.max, count))
}

function normalizeSkillGroupEvent(event: any, index = 0) {
  return normalizeSkillGroupReferenceEvent(event, props.agent, index)
}

function updateSelectedSkillGroup(groupId: string) {
  const normalized = normalizeSkillGroupEvent({
    ...selectedEvent.value,
    skillGroupId: groupId,
  })
  if (!normalized) {
    return
  }
  updateSelectedEvent({
    skillGroupId: normalized.skillGroupId,
    count: normalized.count,
  }, { clearLabel: true })
}

function selectEvent(eventId: string) {
  draft.value.selectedEventId = eventId
}

function isEventActive(event: any) {
  return selectedEvent.value?.id === event?.id
}

function skillRows(category: any, move: any) {
  return damageSkillRowsWithGeneratedTotals(category ?? {}, move ?? {})
}

function isDirectSkillEvent(event: any) {
  return event?.kind === "direct" || event?.kind === "sheer" || event?.kind === "sharp"
}

function firstCategoryWithDamageRows() {
  return skillCategories.value.find((category: any) => (category?.moves ?? [])
    .some((move: any) => skillRows(category, move).length))
}

function skillSelection(categoryId?: string, moveId?: string, rowId?: string) {
  const category = skillCategories.value.find((item: any) => item.id === categoryId)
    ?? firstCategoryWithDamageRows()
    ?? null
  const move = (category?.moves ?? []).find((item: any) => item.id === moveId && skillRows(category, item).length)
    ?? (category?.moves ?? []).find((item: any) => skillRows(category, item).length)
    ?? null
  const row = skillRows(category, move).find((item: any) => item.id === rowId)
    ?? skillRows(category, move)[0]
    ?? null
  if (!props.skillCatalog?.id || !category || !move || !row) {
    return null
  }
  const level = normalizeSkillLevel(
    category,
    move,
    row,
    props.skillLevels?.[category.id] ?? defaultSkillLevel(category, move, row),
  )
  const skillMultiplier = skillRowValue(category, move, row, level)
  if (!Number.isFinite(skillMultiplier)) {
    return null
  }
  const eventCountRange = normalizeEventCountRange(row.eventCountRange)
  return {
    category,
    move,
    row,
    skillMultiplier,
    skillRef: {
      agentSkillId: props.skillCatalog.id,
      categoryId: category.id,
      moveId: move.id,
      rowId: row.id,
      level,
    },
    eventCountRange,
  }
}

function selectedSkillSelection(event: any) {
  return skillSelection(event?.skillRef?.categoryId, event?.skillRef?.moveId, event?.skillRef?.rowId)
}

function stripLegacySharpFields(event: any) {
  if (event?.kind !== "sharp") return event
  const {
    sharpProfileId: _sharpProfileId,
    sharpComponent: _sharpComponent,
    maimTrigger: _maimTrigger,
    sharpScenario: _sharpScenario,
    ...cleanEvent
  } = event
  return cleanEvent
}

function eventWithSkillSelection(event: any) {
  if (!isDirectSkillEvent(event)) {
    return stripLegacySharpFields(event)
  }
  const selection = selectedSkillSelection(event)
  if (!selection) {
    return stripLegacySharpFields(event)
  }
  return stripLegacySharpFields({
    ...event,
    skillMultiplier: selection.skillMultiplier,
    skillRef: selection.skillRef,
    ...(selection.eventCountRange
      ? { count: normalizedCountForRange(event?.count, selection.eventCountRange) }
      : {}),
  })
}

function normalizeDraftSkillSelections() {
  draft.value.events = (draft.value.events ?? []).map((event: any) => eventWithSkillSelection(event))
}

function disorderElapsedStep(event: any) {
  return disorderElapsedStepSeconds(event, props.meta)
}

function disorderElapsedPrecision(event: any) {
  return Number.isInteger(disorderElapsedStep(event)) ? 0 : 1
}

function selectedDisorderEffect(event: any) {
  const effectId = selectedDisorderEffectId(event)
  return (props.meta?.disorderEffects ?? []).find((effect: any) => String(effect?.id ?? "") === effectId) ?? null
}

function disorderPreviewEvent(event: any, effect: any) {
  return {
    ...event,
    kind: "anomaly",
    settlementType: "disorder",
    anomalyEffect: effect?.id ?? event?.anomalyEffect,
    previousAnomalyEffect: undefined,
    damageElement: effect?.element ?? event?.damageElement,
  }
}

function matchingDisorderModifiers(event: any, effect: any, kind: string) {
  const previewEvent = disorderPreviewEvent(event, effect)
  return (props.combatEffects ?? []).flatMap((combatEffect: any) => {
    const sourceLabel = labelOf(combatEffect) || combatEffect?.conditionLabel || combatEffect?.key || "局内 Buff"
    return (combatEffect?.resolvedDamageModifiers ?? [])
      .filter((modifier: any) => modifier?.kind === kind && damageModifierAppliesTo(modifier, previewEvent))
      .map((modifier: any) => ({
        sourceLabel,
        value: Number(modifier?.value ?? 0),
      }))
  }).filter((modifier: any) => Number.isFinite(modifier.value) && Math.abs(modifier.value) > 1e-9)
}

function aggregateModifierSources(modifiers: Array<{ sourceLabel: string, value: number }>) {
  const totals = new Map<string, number>()
  for (const modifier of modifiers) {
    totals.set(modifier.sourceLabel, (totals.get(modifier.sourceLabel) ?? 0) + modifier.value)
  }
  return [...totals].map(([sourceLabel, value]) => ({ sourceLabel, value }))
}

function disorderEffectShortLabel(effect: any) {
  return disorderEffectLabel(effect?.id, props.meta).replace(/紊乱(?:（.*）)?$/, "") || "异常"
}

const polarizedDisorderSkillOptions = computed(() => {
  const skill = props.skillCatalog
  if (!skill) return []
  return (skill.categories ?? []).flatMap((category: any) => (category.moves ?? []).flatMap((move: any) => (move.rows ?? [])
    .filter((row: any) => row.kind === "polarizedDisorderMultiplier")
    .map((row: any) => ({
      value: `${category.id}:${move.id}:${row.id}`,
      label: `${textOf(move.name) || move.id} / ${textOf(row.label) || row.id}`,
      ref: { agentSkillId: skill.id, categoryId: category.id, moveId: move.id, rowId: row.id },
    }))))
})

function polarizedDisorderSkillValue(event: any) {
  const ref = event?.additionalProficiencySkillRef
  return ref?.categoryId && ref?.moveId && ref?.rowId ? `${ref.categoryId}:${ref.moveId}:${ref.rowId}` : null
}

function resolvedPolarizedAdditionalFor(event: any) {
  if (!event || event.disorderType !== "polarized") {
    return { multiplier: 0, multiplierPct: 0, sourceLabel: "" }
  }
  if (event.additionalProficiencySkillRef && props.skillCatalog) {
    try {
      const resolved = resolvePolarizedDisorderSkillRef(
        { agentSkills: [props.skillCatalog] },
        props.agent,
        event.additionalProficiencySkillRef,
        {
          skillLevelsByCategory: props.skillLevels,
          coreSkillLevel: props.releaseContext?.coreSkillLevel,
        },
      )
      if (resolved) {
        return {
          multiplier: resolved.additionalProficiencyMultiplier,
          multiplierPct: resolved.additionalProficiencyMultiplierPct,
          sourceLabel: `${resolved.additionalProficiencySkillSource.label}（${resolved.additionalProficiencySkillSource.levelLabel}）`,
        }
      }
    } catch {
      // Fall back to explicit percentage if skill ref cannot resolve in draft state.
    }
  }
  const pct = Number(event.additionalProficiencyMultiplierPct ?? 0)
  if (Number.isFinite(pct) && pct > 0) {
    return { multiplier: pct / 100, multiplierPct: pct, sourceLabel: "" }
  }
  return { multiplier: 0, multiplierPct: 0, sourceLabel: "" }
}

function disorderBreakdown(event: any) {
  if (!event || (event.kind !== "disorder" && event.settlementType !== "disorder")) {
    return null
  }
  const effect = selectedDisorderEffect(event)
  if (!effect) {
    return null
  }

  const durationModifiers = matchingDisorderModifiers(event, effect, "anomalyDurationBonusSeconds")
  const baseMultiplierModifiers = matchingDisorderModifiers(event, effect, "disorderBaseMultiplierBonus")
  const durationBonus = Math.max(0, durationModifiers.reduce((total: number, modifier: any) => total + modifier.value, 0))
  const baseMultiplierBonus = baseMultiplierModifiers.reduce((total: number, modifier: any) => total + modifier.value, 0)
  const base = disorderBaseMultiplier(effect, event.elapsedSeconds, durationBonus)
  const fixedMultiplier = Math.max(0, Number(effect.fixedMultiplier ?? 4.5))
  const tickMultiplier = Math.max(0, Number(effect.tickMultiplier ?? 0))
  const typeScale = disorderMultiplierScale(event.disorderType, event.polarizedRatioPct)
  const polarizedAdditional = resolvedPolarizedAdditionalFor(event)
  const damageScale = normalizeDamageScale(event)
  const effectiveBaseMultiplier = Math.max(0, base.baseMultiplier + baseMultiplierBonus)
  const typeAdjustedMultiplier = effectiveBaseMultiplier * typeScale
  const durationSources = aggregateModifierSources(durationModifiers)
  const baseMultiplierSources = aggregateModifierSources(baseMultiplierModifiers)
  const effectLabel = disorderEffectShortLabel(effect)

  return {
    ...base,
    fixedMultiplier,
    tickMultiplier,
    typeScale,
    damageScale,
    baseMultiplierBonus,
    effectiveBaseMultiplier,
    typeAdjustedMultiplier,
    currentMultiplier: typeAdjustedMultiplier * damageScale,
    polarizedAdditionalMultiplier: polarizedAdditional.multiplier,
    polarizedAdditionalMultiplierPct: polarizedAdditional.multiplierPct,
    polarizedAdditionalSourceLabel: polarizedAdditional.sourceLabel,
    hasPolarizedAdditional: polarizedAdditional.multiplier > 0,
    durationSources,
    baseMultiplierSources,
    modifierNotes: [
      ...durationSources.map(source => `${source.sourceLabel}：${effectLabel}持续时间 ${source.value >= 0 ? "+" : ""}${formatDisorderSeconds(source.value)} 秒（${formatDisorderSeconds(base.baseDuration)} → ${formatDisorderSeconds(base.duration)} 秒）`),
      ...baseMultiplierSources.map(source => `${source.sourceLabel}：紊乱倍率 ${source.value >= 0 ? "+" : ""}${formatDisorderMultiplier(source.value)}`),
    ],
    hasBaseMultiplierBonus: Math.abs(baseMultiplierBonus) > 1e-9,
    hasTypeScale: Math.abs(typeScale - 1) > 1e-9,
    hasDamageScale: Math.abs(damageScale - 1) > 1e-9,
  }
}

const selectedDisorderBreakdown = computed(() => disorderBreakdown(selectedEvent.value))
const selectedTurbulenceBreakdown = computed(() => selectedEvent.value?.settlementType === "turbulence"
  ? turbulencePreview(selectedEvent.value)
  : null)

function formatDisorderSeconds(value: unknown) {
  return Number(value).toFixed(1)
}

function formatDisorderMultiplier(value: unknown) {
  return formatPercent(value, 3)
}

function disorderTickFormula(breakdown: any) {
  const remaining = formatDisorderSeconds(breakdown.remaining)
  if (Math.abs(breakdown.tickIntervalSeconds - 1) < 1e-9) {
    return `floor(T) = floor(${remaining}) = ${breakdown.tickCount} 段`
  }
  const interval = formatDisorderSeconds(breakdown.tickIntervalSeconds)
  return `floor(T / ${interval}) = floor(${remaining} / ${interval}) = ${breakdown.tickCount} 段`
}

function normalizeEventElapsedSeconds(event: any) {
  if (event?.kind !== "disorder" && event?.settlementType !== "disorder"
    && event?.settlementType !== "turbulence") return event
  if (event?.settlementType === "turbulence" && !turbulenceEffectFor(event)) return event
  const step = event?.settlementType === "turbulence"
    ? turbulenceElapsedStep(event)
    : disorderElapsedStep(event)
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

function selectedCategory(event: any) {
  return selectedSkillSelection(event)?.category ?? null
}

function selectedMove(event: any) {
  return selectedSkillSelection(event)?.move ?? null
}

function selectedRow(event: any) {
  return selectedSkillSelection(event)?.row ?? null
}

function selectedCategoryId(event: any) {
  return selectedCategory(event)?.id ?? null
}

function selectedMoveId(event: any) {
  return selectedMove(event)?.id ?? null
}

function selectedRowId(event: any) {
  return selectedRow(event)?.id ?? null
}

function optionLabel(options: Array<{ label: string, value: string }>, value: unknown, fallback = "未配置") {
  const option = options.find(item => String(item.value) === String(value ?? ""))
  return option?.label || fallback
}

function selectedSkillCategoryLabel(event: any) {
  const category = selectedCategory(event)
  return category ? skillCategoryLabel(category.id, category) : "未配置"
}

function selectedSkillMoveLabel(event: any) {
  return labelOf(selectedMove(event)) || "未配置"
}

function selectedSkillRowLabel(event: any) {
  const row = selectedRow(event)
  return row ? skillRowLabel(row) : "未配置"
}

function selectedSkillGroupLabel(event: any) {
  return skillGroupLabel(selectedSkillGroup(event))
}

function moveOptions(event: any) {
  const category = selectedCategory(event)
  return (category?.moves ?? []).map((move: any) => ({
    label: labelOf(move),
    value: move.id,
  }))
}

function rowOptions(event: any) {
  const category = selectedCategory(event)
  const move = selectedMove(event)
  return skillRows(category, move).map((row: any) => ({
    label: skillRowLabel(row),
    value: row.id,
  }))
}

function selectedSkillSummary(event: any) {
  const displayEvent = eventWithSkillSelection(event)
  return damageSkillRefPathLabel(displayEvent?.skillRef, props.meta, props.skillCatalog)
    || (Number.isFinite(Number(displayEvent?.skillMultiplier)) ? `手填倍率 ${Number(displayEvent.skillMultiplier)}%` : "未选择技能倍率")
}

function selectedAnomalyEffectId(event: any) {
  return String(event?.anomalyEffect ?? "")
}

function selectedDisorderEffectId(event: any) {
  return String(event?.anomalyEffect ?? event?.previousAnomalyEffect ?? "")
}

function selectedTurbulenceEffectId(event: any) {
  return String(event?.anomalyEffect ?? "")
}

function turbulenceEffectFor(event: any) {
  const id = selectedTurbulenceEffectId(event)
  return turbulenceEffects.value.find((effect: any) => String(effect?.sourceAnomalyEffect ?? effect?.id ?? "") === id)
    ?? turbulenceEffects.value.find((effect: any) => String(effect?.id ?? "") === id)
    ?? null
}

function turbulenceElapsedStep(event: any) {
  return turbulenceElapsedStepSeconds(event, { turbulenceEffects: turbulenceEffects.value })
}

function turbulenceElapsedPrecision(event: any) {
  const step = turbulenceElapsedStep(event)
  const normalized = Number(step).toFixed(10).replace(/0+$/, "")
  const decimalIndex = normalized.indexOf(".")
  return decimalIndex < 0 ? 0 : normalized.length - decimalIndex - 1
}

function turbulencePreview(event: any) {
  const effect = turbulenceEffectFor(event)
  if (!effect) return null
  const modifiers = (props.combatEffects ?? []).flatMap((combatEffect: any) => combatEffect?.resolvedDamageModifiers ?? [])
    .filter((modifier: any) => damageModifierAppliesTo(modifier, { ...event, damageElement: effect.element }))
  const durationBonus = modifiers
    .filter((modifier: any) => modifier?.kind === "anomalyDurationBonusSeconds")
    .reduce((total: number, modifier: any) => total + Number(modifier?.value ?? 0), 0)
  const baseMultiplierBonus = modifiers
    .filter((modifier: any) => modifier?.kind === "turbulenceBaseMultiplierBonus")
    .reduce((total: number, modifier: any) => total + Number(modifier?.value ?? 0), 0)
  const timing = turbulenceBaseMultiplier(effect, event?.elapsedSeconds, durationBonus)
  return {
    ...timing,
    fixedMultiplier: Number(effect.fixedMultiplier),
    tickMultiplier: Number(effect.tickMultiplier),
    damageScale: normalizeDamageScale(event),
    baseMultiplierBonus,
    currentMultiplier: Math.max(0, timing.baseMultiplier + baseMultiplierBonus) * normalizeDamageScale(event),
  }
}

function turbulencePreviewText(event: any) {
  const preview = turbulencePreview(event)
  return preview ? formatPercent(preview.currentMultiplier, 3) : "-"
}

const ATTRIBUTE_EFFECT_BY_ELEMENT: Record<string, string> = {
  physical: "assault",
  fire: "burn",
  ice: "shatter",
  electric: "shock",
  ether: "corruption",
  wind: "wind_corrosion",
}

const DISORDER_EFFECT_BY_ELEMENT: Record<string, string> = {
  physical: "flinch",
  fire: "burn",
  ice: "frozen",
  electric: "shock",
  ether: "corruption",
}

function effectOptionsForSettlement(settlementType: string) {
  if (settlementType === "disorder") return disorderOptions.value
  if (settlementType === "turbulence") return turbulenceOptions.value
  return anomalyOptions.value
}

function isKnownEffect(settlementType: string, effectId: string) {
  const options = effectOptionsForSettlement(settlementType)
  if (settlementType === "turbulence") return Boolean(effectId) && options.some((option: { value: string }) => option.value === effectId)
  return !effectId || !options.length || options.some((option: { value: string }) => String(option.value) === effectId)
}

function defaultAgentEffectId(settlementType: string) {
  if (settlementType === "turbulence") return defaultTurbulenceEffectId(props.agent)
  const options = effectOptionsForSettlement(settlementType)
  const element = damageElementForAgent(props.agent)
  const fallback = settlementType === "disorder" ? "burn" : "assault"
  const preferred = settlementType === "disorder" && props.agent?.attribute === "frost"
    ? "frost_frozen"
    : settlementType === "disorder"
      ? DISORDER_EFFECT_BY_ELEMENT[element] ?? fallback
      : ATTRIBUTE_EFFECT_BY_ELEMENT[element] ?? fallback
  return options.some((option: { value: string }) => String(option.value) === preferred)
    ? preferred
    : options[0]?.value ?? fallback
}

function luminescenceFieldsToClear() {
  return {
    teammateAttack: undefined,
    luminescenceDamageSharePct: undefined,
    referenceAnomalyProficiency: undefined,
    referenceLuminescenceDamageMultiplier: undefined,
    moveRef: undefined,
    anomalyAgentCount: undefined,
    additionalAbilityActive: undefined,
    records: undefined,
    specialRecordBaseStrength: undefined,
    m4MultiplierMode: undefined,
    resistanceMode: undefined,
    skillLevel: undefined,
    coreSkillLevel: undefined,
    cinemaLevel: undefined,
    danInitialAtk: undefined,
    danAnomalyProficiency: undefined,
  }
}

function normalizeLuminescenceDraftEvent(event: any) {
  const parameters = resolveLuminescenceParameters(event)
  return {
    id: event?.id,
    kind: "anomaly",
    settlementType: "luminescence",
    triggerActorRef: { agentId: String(props.agent?.id ?? event?.triggerActorRef?.agentId ?? "") },
    teammateAttack: parameters.teammateAttack,
    luminescenceDamageSharePct: parameters.luminescenceDamageSharePct,
  }
}

function normalizeDraftAnomalyEffects() {
  draft.value.events = (draft.value.events ?? []).map((event: any) => {
    event = cleanStoredReactiveEvent(event, props.agent)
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
    if (isWindAgent.value && (settlementType === "turbulence" || settlementType === "disorder")) {
      return null
    }
    const effectId = settlementType === "disorder" ? selectedDisorderEffectId(event) : selectedAnomalyEffectId(event)
    const normalized: any = {
      ...event,
      settlementType,
      anomalyEffect: effectId && isKnownEffect(settlementType, effectId) ? effectId : defaultAgentEffectId(settlementType),
    }
    delete normalized.previousAnomalyEffect
    if (settlementType === "turbulence") {
      return cleanStoredReactiveEvent(normalizeTurbulenceEditorEvent(event, props.agent, props.meta), props.agent)
    }
    if (release) {
      return normalizeAnomalyReleaseEventForAgent(normalized, props.agent, { cinemaLevel: props.cinemaLevel ?? 0 })
    }
    return normalized
  }).filter(Boolean)
  if (!draft.value.events.some((event: any) => event.id === draft.value.selectedEventId)) {
    draft.value.selectedEventId = draft.value.events[0]?.id ?? null
  }
}

function withSelectedEffectOption(
  options: Array<{ label: string, value: string }>,
  selected: string,
  labelFor: (value: string, meta?: any) => string = anomalyEffectLabel,
) {
  if (!selected || options.some(option => String(option.value) === selected)) {
    return options
  }
  return [...options, { label: labelFor(selected, props.meta), value: selected }]
}

function anomalyOptionsFor(event: any) {
  return withSelectedEffectOption(anomalyOptions.value, selectedAnomalyEffectId(event))
}

function disorderOptionsFor(event: any) {
  return withSelectedEffectOption(disorderOptions.value, selectedDisorderEffectId(event), disorderEffectLabel)
}

function turbulenceOptionsFor(event: any) {
  return turbulenceSourceOptions(props.meta, selectedTurbulenceEffectValue(event))
}

function selectedAnomalyEffectValue(event: any) {
  const effectId = selectedAnomalyEffectId(event)
  return effectId && isKnownEffect("attribute", effectId) ? effectId : defaultAgentEffectId("attribute")
}

function selectedDisorderEffectValue(event: any) {
  const effectId = selectedDisorderEffectId(event)
  return effectId && isKnownEffect("disorder", effectId) ? effectId : defaultAgentEffectId("disorder")
}

function selectedAnomalyEffectLabel(event: any) {
  const value = selectedAnomalyEffectValue(event)
  return optionLabel(anomalyOptionsFor(event), value, anomalyEffectLabel(value, props.meta) || "未配置")
}

function selectedDisorderEffectLabel(event: any) {
  const value = selectedDisorderEffectValue(event)
  return optionLabel(disorderOptionsFor(event), value, disorderEffectLabel(value, props.meta) || "未配置")
}

function updateTurbulenceEffect(anomalyEffect: string) {
  updateSelectedEvent(normalizeTurbulenceEditorEvent({ ...selectedEvent.value, anomalyEffect }, props.agent, props.meta))
}

function selectedTurbulenceEffectValue(event: any) {
  const effectId = selectedTurbulenceEffectId(event)
  return effectId || defaultAgentEffectId("turbulence")
}

function selectedTurbulenceEffectLabel(event: any) {
  const value = selectedTurbulenceEffectValue(event)
  return turbulenceEffectLabel(value, props.meta)
}

function isKnownDisorderEffect(effectId: string) {
  return isKnownEffect("disorder", effectId)
}

function updateSelectedEvent(patch: any, options: { clearLabel?: boolean } = {}) {
  const current = selectedEvent.value
  if (!current) {
    return
  }
  if (isAdminDefaultMode.value && !isLuminescenceSettlement(current)) {
    return
  }
  draft.value.events = draft.value.events.map((event: any) => {
    if (event.id !== current.id) {
      return event
    }
    const merged = { ...event, ...patch }
    const next = isReleaseSettlement(merged)
      ? normalizeAnomalyReleaseEventForAgent(merged, props.agent, { cinemaLevel: props.cinemaLevel ?? 0 })
      : merged
    if (options.clearLabel) {
      delete next.label
    }
    for (const key of Object.keys(next)) {
      if (next[key] === undefined) {
        delete next[key]
      }
    }
    return next
  })
}

function updateSelectedEventCount(value: unknown) {
  const limits = selectedEventCountLimits()
  const count = Number(value)
  const normalized = Number.isFinite(count)
    ? Math.max(limits.min, limits.max === null ? count : Math.min(limits.max, count))
    : Math.max(limits.min, 1)
  updateSelectedEvent({ count: normalized })
}

function newEvent(kind: string) {
  const id = `${kind}-${Date.now().toString(36)}`
  if (kind === "skillGroup") {
    const event = defaultSkillGroupReferenceEvent(props.agent, skillGroups.value[0]?.id, (draft.value.events?.length ?? 0) + 1)
    return {
      ...(event ?? { kind: "skillGroup", skillGroupId: "", count: 1, stunned: true }),
      id,
    }
  }
  if (kind === "anomaly") {
    const releaseProfile = isVelinaRelease.value || !hasAdminDefaultCalculation(props.agent, props.cinemaLevel ?? 0, props.potentialLevel ?? 0)
      ? anomalyReleaseProfile(props.agent, "", damageElementForAgent(props.agent), props.cinemaLevel ?? 0)
      : null
    if (releaseProfile) {
      return normalizeAnomalyReleaseEventForAgent({
        id,
        kind,
        settlementType: "release",
        anomalyEffect: defaultAgentEffectId("release"),
        count: 1,
        stunned: true,
        triggerActorRef: { agentId: String(props.agent?.id ?? ""), profileId: releaseProfile.id },
        anomalySource: { actorRef: { agentId: String(props.agent?.id ?? "") } },
      }, props.agent, { cinemaLevel: props.cinemaLevel ?? 0 })
    }
    return { id, kind, settlementType: "attribute", anomalyEffect: defaultAgentEffectId("attribute"), procCount: 1, count: 1, stunned: true }
  }
  if (kind === "disorder") {
    return { id, kind: "anomaly", settlementType: "disorder", disorderType: "normal", anomalyEffect: defaultAgentEffectId("disorder"), elapsedSeconds: 0, count: 1, stunned: true }
  }
  if (kind === "turbulence") {
    return {
      id,
      kind: "anomaly",
      settlementType: "turbulence",
      anomalyEffect: defaultAgentEffectId("turbulence"),
      elapsedSeconds: 0,
      count: 1,
      stunned: true,
    }
  }
  const selection = skillSelection()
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

function addEvent(kind: string) {
  if (isWindAgent.value && ["disorder", "turbulence"].includes(kind)) return
  if (!canEditEventStructure.value) {
    return
  }
  const normalizedKind = kind === "direct" ? primarySkillEventKind.value : kind
  if (normalizedKind === "sheer" && !canUseSheerDamage.value) {
    return
  }
  if (normalizedKind === "sharp" && !canUseSharpDamage.value) {
    return
  }
  if (normalizedKind === "skillGroup" && !hasSkillGroups.value) {
    return
  }
  const event = newEvent(normalizedKind)
  draft.value.events = [...(draft.value.events ?? []), event]
  draft.value.selectedEventId = event.id
  draft.value.mode = "custom"
}

function duplicateEvent(eventId = selectedEvent.value?.id) {
  if (!canEditEventStructure.value) {
    return
  }
  const current = (draft.value.events ?? []).find((event: any) => event.id === eventId) ?? selectedEvent.value
  if (!current) {
    return
  }
  const event = { ...JSON.parse(JSON.stringify(current)), id: `${current.id}-copy-${Date.now().toString(36)}` }
  const index = (draft.value.events ?? []).findIndex((item: any) => item.id === current.id)
  const events = [...(draft.value.events ?? [])]
  events.splice(index >= 0 ? index + 1 : events.length, 0, event)
  draft.value.events = events
  draft.value.selectedEventId = event.id
  draft.value.mode = "custom"
}

function removeEvent(eventId = selectedEvent.value?.id) {
  if (!canEditEventStructure.value) {
    return
  }
  const current = (draft.value.events ?? []).find((event: any) => event.id === eventId) ?? selectedEvent.value
  if (!current) {
    return
  }
  const currentIndex = (draft.value.events ?? []).findIndex((event: any) => event.id === current.id)
  const events = draft.value.events.filter((event: any) => event.id !== current.id)
  const fallbackKind = canUseSharpDamage.value ? "sharp" : canUseSheerDamage.value ? "sheer" : "direct"
  draft.value.events = events.length ? events : [newEvent(fallbackKind)]
  const nextIndex = Math.max(0, Math.min(currentIndex, draft.value.events.length - 1))
  draft.value.selectedEventId = draft.value.events[nextIndex]?.id
  draft.value.mode = "custom"
}

function applyMode(mode: string) {
  const nextMode = normalizeDamageModeForAgent(mode, props.agent, props.cinemaLevel ?? 0, props.potentialLevel ?? 0)
  draft.value.mode = nextMode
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
  } else if (nextMode === "adminDefault") {
    const fallback = defaultDamageConfig(props.agent, props.cinemaLevel ?? 0, props.potentialLevel ?? 0)
    draft.value.events = JSON.parse(JSON.stringify(fallback.events ?? [newEvent("direct")]))
    draft.value.selectedEventId = fallback.selectedEventId ?? draft.value.events[0]?.id
    draft.value.skillLevelsByCategory = JSON.parse(JSON.stringify(fallback.skillLevelsByCategory ?? {}))
  }
}

const eventWarnings = computed(() => {
  const event = selectedEvent.value
  if (!event) {
    return ["请选择一个事件"]
  }
  const warnings: string[] = []
  if (!isLuminescenceSettlement(event) && (!Number.isFinite(Number(event.count)) || Number(event.count) <= 0)) {
    warnings.push("次数需要大于 0")
  }
  const countLimits = selectedEventCountLimits(event)
  if (Number.isFinite(Number(event.count))
    && (Number(event.count) < countLimits.min
      || (countLimits.max !== null && Number(event.count) > countLimits.max))) {
    warnings.push(`次数范围应为 ${countLimits.min}-${countLimits.max ?? "不限"}`)
  }
  if (event.kind === "skillGroup") {
    if (!event.skillGroupId) {
      warnings.push("技能组事件需要选择技能组")
    } else if (!selectedSkillGroup(event)) {
      warnings.push("技能组不存在")
    }
    return warnings
  }
  if (damageEventNeedsSkillMultiplier(event, props.meta, props.skillCatalog)) {
    warnings.push("技能伤害事件需要技能倍率")
  }
  if (isReleaseSettlement(event)) {
    if (!supportsRelease.value) warnings.push("当前角色暂不支持异放")
    if (isVelinaRelease.value) {
      if (!event.releaseSource) warnings.push("异放来源未配置")
      else if (!releaseProfiles.value.some((profile: any) => profile?.id === event.releaseSource)) warnings.push("异放来源不存在")
      if (event.anomalyEffect !== "wind_corrosion") warnings.push("维琳娜异放原异常必须是风化")
    } else {
      if (event.triggerActorRef?.agentId !== props.agent?.id) warnings.push("异放触发者必须是当前角色")
      if (!event.triggerActorRef?.profileId) warnings.push("异放倍率方案未配置")
      if (!event.anomalySource?.actorRef?.agentId) warnings.push("原异常施加者未配置")
    }
    if (releaseSnapshotError.value) warnings.push(releaseSnapshotError.value)
  }
  if (isLuminescenceSettlement(event)) {
    if (event.triggerActorRef?.agentId !== props.agent?.id) warnings.push("耀变触发者必须是当前角色")
    warnings.push(...resolveLuminescenceParameters(event).errors)
  }
  if (event.kind === "anomaly" && !["disorder", "turbulence"].includes(event.settlementType) && !isLuminescenceSettlement(event)) {
    if (!event.anomalyEffect) {
      warnings.push("属性异常事件需要选择异常类型")
    } else if (!isKnownEffect("attribute", selectedAnomalyEffectId(event))) {
      warnings.push("属性异常事件需要选择有效的异常类型")
    }
  }
  if (event.kind === "anomaly" && event.settlementType === "turbulence") {
    if (isWindAgent.value) warnings.push("风属性角色不能配置乱流事件")
    const warning = turbulenceConfigurationWarning(event, props.meta)
    if (warning) warnings.push(warning)
    if (!Number.isFinite(Number(event.elapsedSeconds)) || Number(event.elapsedSeconds) < 0) warnings.push("乱流已流逝时间无效")
  }
  const disorderEffectId = selectedDisorderEffectId(event)
  if ((event.kind === "disorder" || event.settlementType === "disorder") && !disorderEffectId) {
    warnings.push("紊乱事件需要选择原异常")
  } else if ((event.kind === "disorder" || event.settlementType === "disorder") && !isKnownDisorderEffect(disorderEffectId)) {
    warnings.push("紊乱事件需要选择有效的原异常")
  }
  return warnings
})
function applySkill(value: any) {
  const countRange = normalizeEventCountRange(value.eventCountRange)
  const selection = skillSelection(value.skillRef?.categoryId, value.skillRef?.moveId, value.skillRef?.rowId)
  updateSelectedEvent({
    skillMultiplier: value.skillMultiplier,
    skillRef: value.skillRef,
    ...(countRange ? { count: countRange.default } : {}),
  }, { clearLabel: true })
}

function updateSkillRef(categoryId: string, moveId?: string, rowId?: string) {
  const selection = skillSelection(categoryId, moveId, rowId)
  if (!selection) {
    return
  }
  updateSelectedEvent({
    skillMultiplier: selection.skillMultiplier,
    skillRef: selection.skillRef,
    ...(selection.eventCountRange ? { count: selection.eventCountRange.default } : {}),
  }, { clearLabel: true })
}

function updateSkillCategory(categoryId: string) {
  updateSkillRef(categoryId)
}

function updateSkillMove(moveId: string) {
  updateSkillRef(selectedCategoryId(selectedEvent.value) ?? "", moveId)
}

function updateSkillRow(rowId: string) {
  updateSkillRef(selectedCategoryId(selectedEvent.value) ?? "", selectedMoveId(selectedEvent.value) ?? "", rowId)
}

function updateAnomalySettlementType(value: string) {
  releaseSnapshotError.value = ""
  if (isWindAgent.value && ["disorder", "turbulence"].includes(value)) return
  if (value === "disorder") {
    const effectId = defaultAgentEffectId("disorder")
    const nextEvent = { ...selectedEvent.value, anomalyEffect: effectId, settlementType: "disorder" }
    updateSelectedEvent({
      ...luminescenceFieldsToClear(),
      settlementType: "disorder",
      anomalyEffect: effectId,
      previousAnomalyEffect: undefined,
      disorderType: selectedEvent.value?.disorderType ?? "normal",
      elapsedSeconds: normalizeElapsedSeconds(selectedEvent.value?.elapsedSeconds, Number.POSITIVE_INFINITY, disorderElapsedStep(nextEvent)),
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
    const anomalyEffect = defaultAgentEffectId("turbulence")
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
        turbulenceElapsedStep(nextEvent),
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
    if (!supportsRelease.value) return
    const profile = anomalyReleaseProfile(props.agent, "", damageElementForAgent(props.agent), props.cinemaLevel ?? 0) ?? releaseProfiles.value[0]
    const releaseEvent = normalizeAnomalyReleaseEventForAgent({
      ...selectedEvent.value,
      settlementType: "release",
      anomalyEffect: defaultAgentEffectId("release"),
      ...(isVelinaRelease.value ? { releaseSource: "broad_vortex" } : {}),
      triggerActorRef: { agentId: String(props.agent?.id ?? ""), profileId: String(profile?.id ?? "") },
      anomalySource: { actorRef: { agentId: String(props.agent?.id ?? "") } },
    }, props.agent, { cinemaLevel: props.cinemaLevel ?? 0 })
    updateSelectedEvent({ ...releaseEvent, ...luminescenceFieldsToClear() }, { clearLabel: true })
    return
  }
  if (value === "luminescence") {
    if (!supportsLuminescence.value) return
    updateSelectedEvent({
      ...luminescenceFieldsToClear(),
      kind: "anomaly",
      settlementType: "luminescence",
      triggerActorRef: { agentId: String(props.agent?.id ?? "") },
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
    return
  }
  updateSelectedEvent({
    ...luminescenceFieldsToClear(),
    settlementType: "attribute",
    anomalyEffect: defaultAgentEffectId("attribute"),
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

function updateReleaseSourceAgent(agentId: string) {
  if (releaseSourceLocked.value) return
  const currentAgentId = String(props.agent?.id ?? "")
  if (agentId === currentAgentId) {
    releaseSnapshotError.value = ""
    updateSelectedEvent({ anomalySource: { actorRef: { agentId } } })
    return
  }
  const snapshot = props.sourceSnapshotProvider?.(agentId)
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

function releaseSnapshotTime(snapshot: any) {
  if (!snapshot?.capturedAt) return "当前面板实时读取"
  const date = new Date(snapshot.capturedAt)
  return Number.isNaN(date.getTime()) ? "已冻结" : date.toLocaleString("zh-CN", { hour12: false })
}

function updateDisorderEffect(effectId: string) {
  const nextEvent = { ...selectedEvent.value, anomalyEffect: effectId }
  updateSelectedEvent({
    anomalyEffect: effectId,
    previousAnomalyEffect: undefined,
    elapsedSeconds: normalizeElapsedSeconds(selectedEvent.value?.elapsedSeconds, Number.POSITIVE_INFINITY, disorderElapsedStep(nextEvent)),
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
  const found = polarizedDisorderSkillOptions.value.find((item: any) => item.value === value)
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
    elapsedSeconds: normalizeElapsedSeconds(value, Number.POSITIVE_INFINITY, disorderElapsedStep(selectedEvent.value)),
  })
}

function close() {
  if (saving.value) return
  emit("update:show", false)
}

async function commitSave(damageConfig: any) {
  if (saving.value) return
  if (props.saveHandler) {
    saving.value = true
    saveError.value = ""
    try {
      await props.saveHandler({
        damageConfig,
        ...(hasInlineTargetConfig.value ? { targetConfig: draftTargetConfig.value } : {}),
      })
      emit("update:show", false)
    } catch (error) {
      saveError.value = error instanceof Error ? error.message : "保存失败，请重试。"
    } finally {
      saving.value = false
    }
    return
  }
  emit("save", damageConfig)
  close()
}

function save() {
  if (saving.value || turbulenceWarnings.value.length) return
  if (draft.value.mode === "adminDefault") {
    const fallback = defaultDamageConfig(props.agent, props.cinemaLevel ?? 0, props.potentialLevel ?? 0)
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
    props.agent,
    props.cinemaLevel ?? 0,
    props.potentialLevel ?? 0,
  )
    ? draft.value
    : normalizeDraftForAgent(draft.value)
  const { target: _target, targetConfig: _targetConfig, ...damageConfig } = normalizedDraft
  void commitSave(damageConfig)
}
</script>

<template>
  <NModal
    :show="show"
    preset="card"
    title="配置技能循环与目标"
    :mask-closable="!saving"
    :close-on-esc="!saving"
    :closable="!saving"
    class="calculation-modal calculation-config-modal"
    style="width: min(1080px, calc(100vw - 24px)); max-width: 1080px"
    @update:show="value => { if (!saving) emit('update:show', value) }"
  >
    <div :inert="saving || undefined" class="calculation-modal-body ui-layout-scope" data-layout-surface="calculation-config">
    <p v-if="saveError" class="calculation-save-error" role="alert">{{ saveError }}</p>
    <div v-if="hasInlineTargetConfig" class="calculation-target-inline" data-testid="calculation-inline-target">
      <div class="calculation-target-summary-bar">
        <span class="calculation-target-summary-copy">
          <strong>敌方目标</strong>
          <span>{{ inlineTargetSummaryText }}</span>
        </span>
        <NButton
          size="tiny"
          secondary
          :type="targetEditorOpen ? 'primary' : 'default'"
          data-testid="calculation-target-toggle"
          @click="targetEditorOpen = !targetEditorOpen"
        >{{ targetEditorOpen ? "收起目标 ▴" : "调整目标 ▾" }}</NButton>
      </div>
      <div v-if="targetEditorOpen" class="calculation-target-editor-panel" data-testid="calculation-target-editor">
        <EnemyTargetConfigPanel
          :target-config="resolvedDraftTarget"
          :meta="meta"
          :damage-element="damageElement"
          hide-header
          @update:target-config="draftTargetConfig = $event"
        />
      </div>
    </div>
    <div class="calculation-grid ui-master-detail">
      <aside class="section-band">
        <div class="metric">
          <span class="metric-title">计算方式</span>
          <div class="metric-value">
            <NSelect
              :value="draft.mode"
              :options="calculationModeOptions"
              aria-label="计算方式"
              @update:value="applyMode(String($event))"
            />
          </div>
        </div>
        <div class="panel">
          <div class="panel-header">
            <h3 class="panel-title">目标事件</h3>
            <NTag round>{{ draft.events?.length ?? 0 }} 项</NTag>
          </div>
          <div class="panel-body section-band">
            <div v-if="draft.events?.length" class="calculation-event-list">
              <article
                v-for="(event, index) in draft.events"
                :key="event.id"
                class="calculation-event-list-item"
                :class="{ active: isEventActive(event), readonly: !canEditEventStructure }"
              >
                <button type="button" class="calculation-event-select" @click="selectEvent(event.id)">
                  <span class="calculation-event-order">#{{ index + 1 }}</span>
                  <span class="calculation-event-copy">
                    <strong>{{ eventListTitle(event) }}</strong>
                    <small v-if="isLuminescenceSettlement(event)">队友初始攻击力 {{ Number(event.teammateAttack ?? 2800).toLocaleString('zh-CN') }} · 耀变在队伍总伤害中的占比 {{ Number(event.luminescenceDamageSharePct ?? 50).toLocaleString('zh-CN') }}%</small>
                    <small v-else-if="event.kind === 'skillGroup'">次数 ×{{ event.count ?? 1 }} · {{ eventStunLabel(event) }}</small>
                    <small v-else>当前倍率 {{ eventMultiplierText(event) }} · 次数 ×{{ event.count ?? 1 }} · {{ eventStunLabel(event) }}</small>
                  </span>
                </button>
                <div v-if="canEditEventStructure" class="calculation-event-inline-actions">
                  <NButton v-if="!isLuminescenceSettlement(event)" circle quaternary size="tiny" title="复制目标事件" aria-label="复制目标事件" @click="duplicateEvent(event.id)">
                    <template #icon><Copy :size="14" /></template>
                  </NButton>
                  <NButton circle quaternary size="tiny" type="error" title="删除目标事件" aria-label="删除目标事件" @click="removeEvent(event.id)">
                    <template #icon><Trash2 :size="14" /></template>
                  </NButton>
                </div>
              </article>
            </div>
            <div v-else class="calculation-event-empty">还没有目标事件</div>
            <div v-if="canEditEventStructure && !(draft.events ?? []).some(isLuminescenceSettlement)" class="toolbar calculation-add-toolbar">
              <NButton class="calculation-add-button" size="medium" @click="addEvent(primarySkillEventKind)">{{ primarySkillButtonLabel }}</NButton>
              <NButton class="calculation-add-button" size="medium" @click="addEvent('anomaly')">添加异常事件</NButton>
              <NButton v-if="!isWindAgent" class="calculation-add-button" size="medium" @click="addEvent('turbulence')">添加乱流事件</NButton>
              <NButton v-if="hasSkillGroups" class="calculation-add-button" size="medium" @click="addEvent('skillGroup')">添加技能组</NButton>
            </div>
          </div>
        </div>
      </aside>

      <section class="section-band calculation-editor-column">
        <div class="panel calculation-editor-panel">
          <div class="panel-header">
            <h3 class="panel-title">{{ eventTitle(selectedEvent) }}</h3>
            <div class="calculation-editor-status">
              <NTag round>{{ damageEventKindLabel(selectedEvent) }}</NTag>
              <NTag v-if="isAdminDefaultMode" type="info" round>
                <span class="calculation-readonly-tag"><Lock :size="13" />{{ isLuminescenceSettlement(selectedEvent) ? '固定评分模型' : '默认循环 · 只读' }}</span>
              </NTag>
            </div>
          </div>
          <div class="panel-body section-band">
            <div v-if="isVelinaRelease && ['anomaly', 'custom'].includes(draft.mode)" class="calculation-turbulence-note" data-testid="velina-turbulence-note">
              {{ WIND_TURBULENCE_NOTICE }}
            </div>
            <div
              v-if="selectedEvent?.kind === 'anomaly'"
              class="calculation-settlement-selector"
              data-testid="anomaly-settlement-selector"
            >
              <strong class="calculation-settlement-label">结算类型</strong>
              <span v-if="isAdminDefaultMode" class="calculation-readonly-value calculation-settlement-readonly">
                {{ optionLabel(anomalySettlementOptions, selectedEvent?.settlementType ?? 'attribute') }}
              </span>
              <NRadioGroup
                v-else
                class="calculation-settlement-options"
                :value="selectedEvent?.settlementType ?? 'attribute'"
                aria-label="结算类型"
              >
                <NRadioButton
                  v-for="option in anomalySettlementOptions"
                  :key="option.value"
                  :value="option.value"
                  :label="option.label"
                  :disabled="option.disabled"
                  :title="option.title"
                  @click="updateAnomalySettlementType(option.value)"
                />
              </NRadioGroup>
            </div>
            <div
              v-if="!isLuminescenceSettlement(selectedEvent)"
              class="metric-grid calculation-editor-grid ui-field-grid"
              :class="{ 'calculation-editor-grid--release': isReleaseSettlement(selectedEvent) }"
              data-layout-surface="calculation-fields"
            >
              <div
                class="metric calculation-editor-field calculation-editor-field-short ui-field"
                :class="{ 'calculation-skill-group-count-field': selectedEvent?.kind === 'skillGroup' }"
                data-layout-field
              >
                <span class="metric-title">次数</span>
                <div class="metric-value">
                  <span v-if="isAdminDefaultMode" class="calculation-readonly-value">{{ eventCount(selectedEvent) }}</span>
                  <NInputNumber
                    v-else
                    :value="selectedEvent?.count ?? 1"
                    :min="selectedEventCountLimits().min"
                    :max="selectedEventCountLimits().max ?? undefined"
                    :step="selectedEventCountLimits().step"
                    aria-label="事件次数"
                    @update:value="updateSelectedEventCount($event)"
                  />
                </div>
              </div>
              <div class="metric calculation-editor-field calculation-editor-field-short ui-field" data-layout-field="event-stunned">
                <span class="metric-title">是否失衡</span>
                <div class="metric-value calculation-event-stun-value">
                  <span v-if="isAdminDefaultMode" class="calculation-readonly-value">{{ eventStunValue(selectedEvent) ? '是' : '否' }}</span>
                  <NSwitch
                    v-else
                    :value="eventStunValue(selectedEvent)"
                    data-testid="event-stunned-switch"
                    aria-label="是否失衡"
                    @update:value="updateSelectedEvent({ stunned: Boolean($event) })"
                  >
                    <template #checked>是</template>
                    <template #unchecked>否</template>
                  </NSwitch>
                </div>
              </div>
              <div v-if="selectedEvent?.kind !== 'skillGroup'" class="metric calculation-editor-field calculation-editor-field-short ui-field" data-layout-field="event-multiplier">
                <span class="metric-title">当前倍率</span>
                <div class="metric-value"><span class="calculation-readonly-value calculation-current-multiplier">{{ eventMultiplierText(selectedEvent) }}</span></div>
              </div>
              <div
                v-if="selectedEvent?.kind === 'skillGroup'"
                class="metric calculation-editor-field calculation-editor-field-wide calculation-skill-group-select-field ui-field ui-field--wide"
                data-layout-field
              >
                <span class="metric-title">技能组</span>
                <div class="metric-value">
                  <span v-if="isAdminDefaultMode" class="calculation-readonly-value">{{ selectedSkillGroupLabel(selectedEvent) }}</span>
                  <NSelect v-else :value="selectedEvent?.skillGroupId" :options="skillGroupOptions" aria-label="技能组" @update:value="updateSelectedSkillGroup(String($event))" />
                </div>
              </div>
              <div
                v-if="selectedEvent?.kind === 'skillGroup'"
                class="metric calculation-editor-field calculation-editor-field-medium calculation-skill-group-summary-field ui-field"
                data-layout-field
              >
                <span class="metric-title">组内事件</span>
                <div class="metric-value"><span class="calculation-readonly-value">{{ skillGroupEventCount(selectedSkillGroup()) }} 项</span></div>
              </div>
              <div v-if="['direct', 'sheer', 'sharp'].includes(selectedEvent?.kind) && skillCategoryOptions.length" class="metric calculation-editor-field calculation-editor-field-medium ui-field" data-layout-field>
                <span class="metric-title">技能大类</span>
                <div class="metric-value">
                  <span v-if="isAdminDefaultMode" class="calculation-readonly-value">{{ selectedSkillCategoryLabel(selectedEvent) }}</span>
                  <NSelect v-else :value="selectedCategoryId(selectedEvent)" :options="skillCategoryOptions" aria-label="技能大类" @update:value="updateSkillCategory(String($event))" />
                </div>
              </div>
              <div v-if="['direct', 'sheer', 'sharp'].includes(selectedEvent?.kind) && skillCategoryOptions.length" class="metric calculation-editor-field calculation-editor-field-wide ui-field ui-field--wide" data-layout-field>
                <span class="metric-title">招式</span>
                <div class="metric-value">
                  <span v-if="isAdminDefaultMode" class="calculation-readonly-value">{{ selectedSkillMoveLabel(selectedEvent) }}</span>
                  <NSelect v-else :value="selectedMoveId(selectedEvent)" :options="moveOptions(selectedEvent)" aria-label="招式" @update:value="updateSkillMove(String($event))" />
                </div>
              </div>
              <div v-if="['direct', 'sheer', 'sharp'].includes(selectedEvent?.kind) && skillCategoryOptions.length" class="metric calculation-editor-field calculation-editor-field-wide ui-field ui-field--wide" data-layout-field>
                <span class="metric-title">倍率行</span>
                <div class="metric-value">
                  <span v-if="isAdminDefaultMode" class="calculation-readonly-value">{{ selectedSkillRowLabel(selectedEvent) }}</span>
                  <NSelect v-else :value="selectedRowId(selectedEvent)" :options="rowOptions(selectedEvent)" aria-label="倍率行" @update:value="updateSkillRow(String($event))" />
                </div>
              </div>
              <div v-if="['direct', 'sheer', 'sharp'].includes(selectedEvent?.kind) && !skillCategoryOptions.length" class="metric calculation-editor-field calculation-editor-field-medium ui-field" data-layout-field>
                <span class="metric-title">技能倍率%</span>
                <div class="metric-value">
                  <span v-if="isAdminDefaultMode" class="calculation-readonly-value">{{ Number(selectedEvent?.skillMultiplier ?? 100) }}%</span>
                  <NInputNumber v-else :value="selectedEvent?.skillMultiplier ?? 100" :min="0" :step="0.1" aria-label="技能倍率百分比" @update:value="updateSelectedEvent({ skillMultiplier: Number($event ?? 0) })" />
                </div>
              </div>
              <div v-if="['direct', 'sheer', 'sharp'].includes(selectedEvent?.kind) || anomalyCritModeAvailable(selectedEvent)" class="metric calculation-editor-field calculation-editor-field-short ui-field" data-layout-field>
                <span class="metric-title">暴击模式</span>
                <div class="metric-value">
                  <span v-if="isAdminDefaultMode" class="calculation-readonly-value">{{ optionLabel(critOptionsForEvent(selectedEvent), selectedEvent?.critMode ?? 'expected') }}</span>
                  <NSelect
                    v-else
                    :value="selectedEvent?.critMode ?? 'expected'"
                    :options="critOptionsForEvent(selectedEvent)"
                    aria-label="暴击模式"
                    @update:value="updateSelectedEvent({ critMode: $event })"
                  />
                </div>
              </div>
              <div v-if="selectedEvent?.kind === 'anomaly' && selectedEvent?.settlementType !== 'disorder' && selectedEvent?.settlementType !== 'turbulence' && !isLuminescenceSettlement(selectedEvent) && !(isReleaseSettlement(selectedEvent) && isVelinaRelease)" class="metric calculation-editor-field calculation-editor-field-wide ui-field ui-field--wide" data-layout-field>
                <span class="metric-title">{{ isReleaseSettlement(selectedEvent) ? '原异常' : '异常类型' }}</span>
                <div class="metric-value">
                  <span v-if="isAdminDefaultMode || (isReleaseSettlement(selectedEvent) && releaseSourceLocked)" class="calculation-readonly-value">{{ selectedAnomalyEffectLabel(selectedEvent) }}</span>
                  <NSelect v-else :value="selectedAnomalyEffectValue(selectedEvent)" :options="anomalyOptionsFor(selectedEvent)" :aria-label="isReleaseSettlement(selectedEvent) ? '异放原异常' : '异常类型'" @update:value="updateSelectedEvent({ anomalyEffect: $event, anomalyVariant: !isReleaseSettlement(selectedEvent) && $event === 'assault' ? (selectedEvent?.anomalyVariant ?? 'normal') : undefined }, { clearLabel: true })" />
                </div>
              </div>
              <div v-if="selectedEvent?.kind === 'anomaly' && selectedEvent?.settlementType === 'attribute'" class="metric calculation-editor-field calculation-editor-field-short ui-field" data-layout-field>
                <span class="metric-title">触发次数</span>
                <div class="metric-value">
                  <span v-if="isAdminDefaultMode" class="calculation-readonly-value">{{ Number(selectedEvent?.procCount ?? 1) }}</span>
                  <NInputNumber v-else :value="selectedEvent?.procCount ?? 1" :min="0" :step="1" aria-label="异常触发次数" @update:value="updateSelectedEvent({ procCount: Number($event ?? 1) })" />
                </div>
              </div>
              <div v-if="selectedEvent?.kind === 'anomaly' && selectedEvent?.settlementType === 'attribute'" class="metric calculation-editor-field calculation-editor-field-medium ui-field" data-layout-field>
                <span class="metric-title">异常形态</span>
                <div class="metric-value">
                  <span v-if="isAdminDefaultMode" class="calculation-readonly-value">{{ optionLabel(anomalyVariantOptions, selectedEvent?.anomalyVariant ?? 'normal') }}</span>
                  <NSelect v-else :value="selectedEvent?.anomalyVariant ?? 'normal'" :options="anomalyVariantOptions" aria-label="异常形态" @update:value="updateSelectedEvent({ anomalyVariant: $event, procCount: selectedEvent?.procCount ?? 1 })" />
                </div>
              </div>
      <div v-if="selectedEvent?.kind === 'anomaly' && selectedEvent?.settlementType === 'attribute' && Array.isArray(selectedEvent?.buildupContributors) && selectedEvent.buildupContributors.length" class="metric calculation-editor-field calculation-editor-field-wide ui-field ui-field--wide" data-layout-field="buildup-contributors">
                <span class="metric-title">积蓄技能占比</span>
                <div class="metric-value">
                  <span class="calculation-readonly-value">{{ selectedEvent.buildupContributors.map((item: any) => `${damageEventSubjectLabel({ kind: 'direct', skillRef: item.skillRef }, props.meta, props.skillCatalog)} ${Math.round(Number(item.share ?? 0) * 1000) / 10}%`).join(' / ') }}</span>
                </div>
              </div>
              <div v-if="selectedEvent?.kind === 'anomaly' && selectedEvent?.settlementType === 'turbulence'" class="metric calculation-editor-field calculation-editor-field-wide ui-field ui-field--wide" data-layout-field="turbulence-source">
                <span class="metric-title">原异常</span>
                <div class="metric-value">
                  <span v-if="isAdminDefaultMode" class="calculation-readonly-value">{{ selectedTurbulenceEffectLabel(selectedEvent) }}</span>
                  <NSelect v-else :value="selectedTurbulenceEffectValue(selectedEvent)" :options="turbulenceOptionsFor(selectedEvent)" aria-label="乱流原异常" @update:value="updateTurbulenceEffect(String($event))" />
                </div>
              </div>
              <div v-if="selectedEvent?.kind === 'anomaly' && selectedEvent?.settlementType === 'turbulence'" class="metric calculation-editor-field calculation-editor-field-short ui-field" data-layout-field="turbulence-elapsed-seconds">
                <span class="metric-title">已流逝时间</span>
                <div class="metric-value">
                  <NInputNumber v-if="!isAdminDefaultMode" :value="Number(selectedEvent?.elapsedSeconds ?? 0)" :min="0" :step="turbulenceElapsedStep(selectedEvent)" :precision="turbulenceElapsedPrecision(selectedEvent)" aria-label="乱流已流逝时间" @update:value="updateSelectedEvent({ elapsedSeconds: normalizeElapsedSeconds($event, Number.POSITIVE_INFINITY, turbulenceElapsedStep(selectedEvent)) })" />
                  <span v-else class="calculation-readonly-value">{{ Number(selectedEvent?.elapsedSeconds ?? 0) }} 秒</span>
                </div>
              </div>
              <div v-if="selectedEvent?.kind === 'anomaly' && selectedEvent?.settlementType === 'turbulence'" class="metric calculation-editor-field calculation-editor-field-medium ui-field" data-layout-field="turbulence-multiplier">
                <span class="metric-title">当前乱流倍率</span>
                <div class="metric-value"><span class="calculation-readonly-value">{{ turbulencePreviewText(selectedEvent) }}</span></div>
              </div>
              <div v-if="isReleaseSettlement(selectedEvent) && !isVelinaRelease" class="metric calculation-editor-field calculation-editor-field-medium ui-field" data-layout-field="release-trigger">
                <span class="metric-title">异放触发者</span>
                <div class="metric-value"><span class="calculation-readonly-value">{{ labelOf(agent) }}</span></div>
              </div>
              <div v-if="isReleaseSettlement(selectedEvent) && isVelinaRelease" class="metric calculation-editor-field calculation-editor-field-wide ui-field ui-field--wide" data-layout-field="velina-release-source">
                <span class="metric-title">异放来源</span>
                <div class="metric-value">
                  <span v-if="isAdminDefaultMode" class="calculation-readonly-value">{{ optionLabel(velinaReleaseSourceOptions, selectedEvent?.releaseSource ?? 'broad_vortex') }}</span>
                  <NSelect v-else :value="selectedEvent?.releaseSource ?? 'broad_vortex'" :options="velinaReleaseSourceOptions" aria-label="异放来源" @update:value="updateSelectedEvent({ releaseSource: String($event), anomalyEffect: 'wind_corrosion' }, { clearLabel: true })" />
                </div>
              </div>
              <div v-if="isReleaseSettlement(selectedEvent) && !isVelinaRelease && !isFioniReleaseSourceLocked(agent)" class="metric calculation-editor-field calculation-editor-field-wide ui-field ui-field--wide" data-layout-field="release-source">
                <span class="metric-title">原异常施加者</span>
                <div class="metric-value">
                  <span v-if="isAdminDefaultMode || releaseSourceLocked" class="calculation-readonly-value release-source-readonly">
                    <strong>{{ agentLabel(selectedEvent?.anomalySource?.actorRef?.agentId) }}</strong>
                    <small v-if="releaseSourceLocked">当前面板实时读取</small>
                  </span>
                  <NSelect v-else :value="selectedEvent?.anomalySource?.actorRef?.agentId" :options="releaseSourceOptions" filterable aria-label="原异常施加者" @update:value="updateReleaseSourceAgent(String($event))" />
                </div>
              </div>
              <div v-if="isReleaseSettlement(selectedEvent) && !isVelinaRelease && releaseProfiles.length > 1" class="metric calculation-editor-field calculation-editor-field-wide ui-field ui-field--wide" :data-layout-field="isFioniReleaseSourceLocked(agent) ? 'fioni-release-profile' : 'release-profile'">
                <span class="metric-title">{{ isFioniReleaseSourceLocked(agent) ? '异放来源' : '倍率方案' }}</span>
                <div class="metric-value">
                  <span v-if="isAdminDefaultMode" class="calculation-readonly-value">{{ optionLabel(releaseProfileOptions, selectedEvent?.triggerActorRef?.profileId ?? '') }}</span>
                  <NSelect v-else :value="selectedEvent?.triggerActorRef?.profileId" :options="releaseProfileOptions" :aria-label="isFioniReleaseSourceLocked(agent) ? '菲欧妮异放来源' : '异放倍率方案'" @update:value="updateReleaseProfile(String($event))" />
                </div>
              </div>
              <div v-if="isReleaseSettlement(selectedEvent) && !isVelinaRelease && !releaseSourceReadOnly" class="metric calculation-editor-field calculation-editor-field-wide ui-field ui-field--wide" data-layout-field="release-snapshot">
                <span class="metric-title">来源快照</span>
                <div class="metric-value release-snapshot-value">
                  <span class="calculation-readonly-value">{{ releaseSnapshotTime(selectedEvent?.anomalySource?.snapshot) }}</span>
                  <NButton v-if="!isAdminDefaultMode && selectedEvent?.anomalySource?.snapshot" quaternary circle title="刷新来源快照" aria-label="刷新来源快照" @click="refreshReleaseSourceSnapshot">
                    <template #icon><RefreshCcw :size="16" /></template>
                  </NButton>
                </div>
              </div>
              <div v-if="selectedEvent?.kind === 'disorder' || selectedEvent?.settlementType === 'disorder'" class="metric calculation-editor-field calculation-editor-field-wide ui-field ui-field--wide" data-layout-field>
                <span class="metric-title">原异常</span>
                <div class="metric-value">
                  <span v-if="isAdminDefaultMode" class="calculation-readonly-value">{{ selectedDisorderEffectLabel(selectedEvent) }}</span>
                  <NSelect v-else :value="selectedDisorderEffectValue(selectedEvent)" :options="disorderOptionsFor(selectedEvent)" aria-label="紊乱原异常" @update:value="updateDisorderEffect(String($event))" />
                </div>
              </div>
              <div v-if="selectedEvent?.kind === 'disorder' || selectedEvent?.settlementType === 'disorder'" class="metric calculation-editor-field calculation-editor-field-medium ui-field" data-layout-field>
                <span class="metric-title">紊乱类型</span>
                <div class="metric-value">
                  <span v-if="isAdminDefaultMode" class="calculation-readonly-value">{{ optionLabel(disorderTypeOptions, selectedEvent?.disorderType ?? 'normal') }}</span>
                  <NSelect v-else :value="selectedEvent?.disorderType ?? 'normal'" :options="disorderTypeOptions" aria-label="紊乱类型" @update:value="updateDisorderType(String($event))" />
                </div>
              </div>
              <div v-if="(selectedEvent?.kind === 'disorder' || selectedEvent?.settlementType === 'disorder') && selectedEvent?.disorderType === 'polarized'" class="metric calculation-editor-field calculation-editor-field-short ui-field" data-layout-field="polarized-ratio">
                <span class="metric-title">极性比例 (%)</span>
                <div class="metric-value">
                  <span v-if="isAdminDefaultMode" class="calculation-readonly-value">{{ Number(selectedEvent?.polarizedRatioPct ?? 25) }}%</span>
                  <NInputNumber v-else :value="selectedEvent?.polarizedRatioPct ?? null" :min="0.1" :step="5" placeholder="25" clearable aria-label="极性紊乱比例" @update:value="updatePolarizedRatioPct($event)" />
                </div>
              </div>
              <div v-if="(selectedEvent?.kind === 'disorder' || selectedEvent?.settlementType === 'disorder') && selectedEvent?.disorderType === 'polarized' && (polarizedDisorderSkillOptions.length > 0 || selectedEvent?.additionalProficiencySkillRef)" class="metric calculation-editor-field calculation-editor-field-wide ui-field ui-field--wide" data-layout-field="polarized-skill">
                <span class="metric-title">附加精通来源</span>
                <div class="metric-value">
                  <span v-if="isAdminDefaultMode" class="calculation-readonly-value">{{ selectedDisorderBreakdown?.polarizedAdditionalSourceLabel || '无' }}</span>
                  <NSelect v-else :value="polarizedDisorderSkillValue(selectedEvent)" :options="polarizedDisorderSkillOptions" clearable placeholder="无（可手填）" aria-label="极性紊乱附加精通来源" @update:value="updatePolarizedDisorderSkill($event)" />
                </div>
              </div>
              <div v-if="(selectedEvent?.kind === 'disorder' || selectedEvent?.settlementType === 'disorder') && selectedEvent?.disorderType === 'polarized' && !selectedEvent?.additionalProficiencySkillRef && (!isAdminDefaultMode || Number(selectedEvent?.additionalProficiencyMultiplierPct ?? 0) > 0)" class="metric calculation-editor-field calculation-editor-field-short ui-field" data-layout-field="polarized-ap-pct">
                <span class="metric-title">附加精通倍率 (%)</span>
                <div class="metric-value">
                  <span v-if="isAdminDefaultMode" class="calculation-readonly-value">{{ Number(selectedEvent?.additionalProficiencyMultiplierPct ?? 0) }}%</span>
                  <NInputNumber v-else :value="selectedEvent?.additionalProficiencyMultiplierPct ?? null" :min="0" :step="25" placeholder="0" clearable aria-label="极性紊乱附加精通倍率" @update:value="updateAdditionalProficiencyMultiplierPct($event)" />
                </div>
              </div>
              <div v-if="selectedEvent?.kind === 'disorder' || selectedEvent?.settlementType === 'disorder'" class="metric calculation-editor-field calculation-editor-field-short ui-field" data-layout-field="elapsed-seconds">
                <span class="metric-title">已流逝秒数</span>
                <div class="metric-value">
                  <span v-if="isAdminDefaultMode" class="calculation-readonly-value">{{ Number(selectedEvent?.elapsedSeconds ?? 0) }} 秒</span>
                  <NInputNumber v-else :key="`elapsed-${selectedDisorderEffectValue(selectedEvent)}`" :value="selectedEvent?.elapsedSeconds ?? 0" :min="0" :step="disorderElapsedStep(selectedEvent)" :precision="disorderElapsedPrecision(selectedEvent)" aria-label="异常已流逝秒数" @update:value="updateElapsedSeconds($event)" />
                </div>
              </div>
            </div>
            <LuminescenceEventEditor
              v-if="isLuminescenceSettlement(selectedEvent)"
              :event="selectedEvent"
              :agent="agent"
              :cinema-level="cinemaLevel ?? 0"
              :core-skill-level="releaseContext?.coreSkillLevel ?? 'F'"
              :in-combat-panel="releaseContext?.inCombatPanel"
              :out-of-combat-panel="releaseContext?.outOfCombatPanel"
              :luminescence-damage-multiplier="luminescencePreviewMultipliers.luminescenceDamageMultiplier"
              :team-anomaly-damage-multiplier="luminescencePreviewMultipliers.teamAnomalyDamageMultiplier"
              @update="updateSelectedEvent"
            />
            <div v-if="eventWarnings.length" class="chip-row">
              <NTag v-for="warning in eventWarnings" :key="warning" type="warning" round>{{ warning }}</NTag>
            </div>
            <section
              v-if="selectedDisorderBreakdown"
              class="disorder-explanation"
              aria-labelledby="disorder-explanation-title"
            >
              <div class="disorder-explanation-head">
                <Info :size="19" aria-hidden="true" />
                <div>
                  <strong id="disorder-explanation-title">紊乱倍率说明</strong>
                  <p>“已流逝秒数”指原异常生效后，到另一种异常触发紊乱前经过的时间。已流逝越久，剩余时间越短，可结算段数越少，紊乱倍率越低。</p>
                  <p>当前原异常按每 {{ formatDisorderSeconds(selectedDisorderBreakdown.tickIntervalSeconds) }} 秒结算一段；已流逝秒数会按该间隔就近取整。</p>
                </div>
              </div>

              <dl class="disorder-explanation-metrics">
                <div>
                  <dt>本次计算时长上限</dt>
                  <dd>{{ formatDisorderSeconds(selectedDisorderBreakdown.duration) }} 秒</dd>
                </div>
                <div>
                  <dt>已流逝</dt>
                  <dd>{{ formatDisorderSeconds(selectedDisorderBreakdown.elapsed) }} 秒</dd>
                </div>
                <div>
                  <dt>剩余时间 T</dt>
                  <dd>
                    {{ formatDisorderSeconds(selectedDisorderBreakdown.duration) }} -
                    {{ formatDisorderSeconds(selectedDisorderBreakdown.elapsed) }} =
                    {{ formatDisorderSeconds(selectedDisorderBreakdown.remaining) }} 秒
                  </dd>
                </div>
              </dl>

              <div class="disorder-explanation-formula" aria-label="紊乱倍率推导">
                <p>
                  <span>可结算段数</span>
                  <strong>{{ disorderTickFormula(selectedDisorderBreakdown) }}</strong>
                </p>
                <p>
                  <span>{{ selectedDisorderBreakdown.hasBaseMultiplierBonus || selectedDisorderBreakdown.hasTypeScale || selectedDisorderBreakdown.hasDamageScale ? "基础紊乱倍率" : "当前倍率" }}</span>
                  <strong>{{ formatDisorderMultiplier(selectedDisorderBreakdown.fixedMultiplier) }} + {{ selectedDisorderBreakdown.tickCount }} × {{ formatDisorderMultiplier(selectedDisorderBreakdown.tickMultiplier) }} = {{ formatDisorderMultiplier(selectedDisorderBreakdown.baseMultiplier) }}</strong>
                </p>
                <p v-if="selectedDisorderBreakdown.hasBaseMultiplierBonus">
                  <span>紊乱倍率加算</span>
                  <strong>{{ formatDisorderMultiplier(selectedDisorderBreakdown.baseMultiplier) }} + {{ formatDisorderMultiplier(selectedDisorderBreakdown.baseMultiplierBonus) }} = {{ formatDisorderMultiplier(selectedDisorderBreakdown.effectiveBaseMultiplier) }}</strong>
                </p>
                <p v-if="selectedDisorderBreakdown.hasTypeScale">
                  <span>极性紊乱倍率</span>
                  <strong>{{ formatDisorderMultiplier(selectedDisorderBreakdown.effectiveBaseMultiplier) }} × {{ formatDisorderMultiplier(selectedDisorderBreakdown.typeScale) }} = {{ formatDisorderMultiplier(selectedDisorderBreakdown.typeAdjustedMultiplier) }}</strong>
                </p>
                <p v-if="selectedDisorderBreakdown.hasPolarizedAdditional">
                  <span>极性紊乱附加精通倍率</span>
                  <strong>+ 异常精通 × {{ formatDisorderMultiplier(selectedDisorderBreakdown.polarizedAdditionalMultiplier) }}{{ selectedDisorderBreakdown.polarizedAdditionalSourceLabel ? `（${selectedDisorderBreakdown.polarizedAdditionalSourceLabel}）` : "" }}</strong>
                </p>
                <p v-if="selectedDisorderBreakdown.hasDamageScale">
                  <span>事件比例折算</span>
                  <strong>{{ formatDisorderMultiplier(selectedDisorderBreakdown.typeAdjustedMultiplier) }} × {{ formatDisorderMultiplier(selectedDisorderBreakdown.damageScale) }} = {{ formatDisorderMultiplier(selectedDisorderBreakdown.currentMultiplier) }}</strong>
                </p>
              </div>

              <div class="disorder-explanation-notes">
                <p>结算间隔：灼烧、侵蚀每0.5秒一段；感电、畏缩、霜寒、烈霜霜寒每1秒一段。</p>
                <p v-for="note in selectedDisorderBreakdown.modifierNotes" :key="note">{{ note }}</p>
              </div>
            </section>
            <section
              v-if="selectedTurbulenceBreakdown"
              class="disorder-explanation turbulence-explanation"
              aria-labelledby="turbulence-explanation-title"
            >
              <div class="disorder-explanation-head">
                <Info :size="19" aria-hidden="true" />
                <div>
                  <strong id="turbulence-explanation-title">乱流倍率说明</strong>
                  <p>乱流结算所选原异常，伤害使用当前非风属性角色的面板；风属性代理人面板不参与该事件的计算。</p>
                  <p>当前按每 {{ formatDisorderSeconds(selectedTurbulenceBreakdown.tickIntervalSeconds) }} 秒结算一段，已流逝时间会按该间隔就近取整。</p>
                </div>
              </div>
              <div class="disorder-explanation-formula" aria-label="乱流倍率推导">
                <p><span>剩余时间 T</span><strong>{{ formatDisorderSeconds(selectedTurbulenceBreakdown.duration) }} - {{ formatDisorderSeconds(selectedTurbulenceBreakdown.elapsed) }} = {{ formatDisorderSeconds(selectedTurbulenceBreakdown.remaining) }} 秒</strong></p>
                <p><span>可结算段数</span><strong>{{ disorderTickFormula(selectedTurbulenceBreakdown) }}</strong></p>
                <p><span>基础乱流倍率</span><strong>{{ formatDisorderMultiplier(selectedTurbulenceBreakdown.fixedMultiplier) }} + {{ selectedTurbulenceBreakdown.tickCount }} × {{ formatDisorderMultiplier(selectedTurbulenceBreakdown.tickMultiplier) }} = {{ formatDisorderMultiplier(selectedTurbulenceBreakdown.baseMultiplier) }}</strong></p>
                <p><span>当前倍率</span><strong>({{ formatDisorderMultiplier(selectedTurbulenceBreakdown.baseMultiplier) }}{{ selectedTurbulenceBreakdown.baseMultiplierBonus ? ` + ${formatDisorderMultiplier(selectedTurbulenceBreakdown.baseMultiplierBonus)}` : "" }}) × {{ formatDisorderMultiplier(selectedTurbulenceBreakdown.damageScale) }} = {{ formatDisorderMultiplier(selectedTurbulenceBreakdown.currentMultiplier) }}</strong></p>
              </div>
              <div class="disorder-explanation-notes"><p>最终伤害使用“异常增伤区 + 乱流增伤区”，并保留异常暴击区与异常爆伤区。</p></div>
            </section>
            <section
              v-if="selectedReleaseBreakdown"
              class="disorder-explanation release-explanation"
              aria-labelledby="release-explanation-title"
            >
              <div class="disorder-explanation-head">
                <Info :size="19" aria-hidden="true" />
                <div>
                  <strong id="release-explanation-title">异放倍率说明</strong>
                  <p v-if="isVelinaRelease">使用维琳娜当前面板结算风属性异放，倍率由所选异放来源决定。</p>
                  <p v-else-if="isFioniReleaseSourceLocked(agent)">使用菲欧妮当前面板结算所选属性异放，技能倍率随工作台对应技能等级更新。</p>
                  <p v-else>{{ selectedReleaseBreakdown.sourceLabel }}提供原异常单次倍率与伤害快照，{{ selectedReleaseBreakdown.triggerLabel }}提供角色专属异放倍率。</p>
                  <p v-if="releaseSourceLocked">{{ ARIA_RELEASE_CORE_DESCRIPTION }}</p>
                </div>
              </div>
              <dl class="disorder-explanation-metrics release-explanation-metrics">
                <div><dt>{{ selectedReleaseBreakdown.conversionSourceLabel }}</dt><dd>{{ formatReleaseValue(selectedReleaseBreakdown.conversionSourceValue) }}{{ selectedReleaseBreakdown.conversionSourceUnit === "percent" ? "%" : "" }}</dd></div>
                <div v-if="selectedReleaseBreakdown.hasProficiencyYieldModifier"><dt>异放精通收益修正</dt><dd>× {{ formatReleaseValue(selectedReleaseBreakdown.proficiencyYieldFactor) }}</dd></div>
                <div v-if="selectedReleaseBreakdown.hasStunnedRatio"><dt>异放失衡倍率修正</dt><dd>× {{ formatReleaseValue(selectedReleaseBreakdown.stunnedRatio) }}</dd></div>
                <div><dt>异放最终倍率</dt><dd>{{ formatDisorderMultiplier(selectedReleaseBreakdown.currentMultiplier) }}</dd></div>
              </dl>
            </section>
            <div v-if="['direct', 'sheer', 'sharp'].includes(selectedEvent?.kind)" class="toolbar" :class="{ 'calculation-readonly-summary': isAdminDefaultMode }">
              <template v-if="isAdminDefaultMode">
                <Lock :size="15" />
                <span>{{ selectedSkillSummary(selectedEvent) }}</span>
              </template>
              <template v-else>
                <NButton @click="showSkillPicker = true">选择技能倍率</NButton>
                <span class="muted">{{ selectedSkillSummary(selectedEvent) }}</span>
              </template>
            </div>
            <section v-if="selectedEvent?.kind === 'skillGroup'" class="skill-group-child-preview" aria-label="技能组内技能只读预览">
              <div class="skill-group-child-preview-head">
                <strong>组内技能（只读）</strong>
                <span>按当前技能组次数 ×{{ eventCount(selectedEvent) }} 展示合计次数</span>
              </div>
              <div v-if="!selectedSkillGroup()" class="skill-group-child-preview-empty">未找到技能组</div>
              <div v-else-if="!skillGroupChildEvents().length" class="skill-group-child-preview-empty">组内暂无事件</div>
              <ol v-else class="skill-group-child-list">
                <li v-for="(childEvent, index) in skillGroupChildEvents()" :key="childEvent.id ?? index" class="skill-group-child-item">
                  <span class="skill-group-child-order">#{{ index + 1 }}</span>
                  <span class="skill-group-child-copy">
                    <strong>{{ skillGroupChildTitle(childEvent) }}</strong>
                    <small>当前倍率 {{ eventMultiplierText(childEvent) }} · 组内次数 ×{{ eventCount(childEvent) }} · 当前合计 ×{{ skillGroupChildTotalCount(childEvent) }} · {{ eventStunLabel(selectedEvent) }}</small>
                  </span>
                </li>
              </ol>
            </section>
          </div>
        </div>

      </section>
    </div>
    </div>

    <SkillPickerModal
      v-model:show="showSkillPicker"
      :skill-catalog="skillCatalog"
      :skill-levels="skillLevels"
      @select="applySkill"
    />

    <template #footer>
      <div class="drawer-footer calculation-modal-footer">
        <span v-if="turbulenceWarnings.length" role="alert">{{ turbulenceWarnings.join(" ") }}</span>
        <span class="muted">事件 {{ draft.events?.length ?? 0 }} 项</span>
        <NButton :disabled="saving" @click="close">取消</NButton>
        <NButton type="primary" :loading="saving" :disabled="turbulenceWarnings.length > 0 || (isLuminescenceSettlement(selectedEvent) && eventWarnings.length > 0)" @click="save">保存配置</NButton>
      </div>
    </template>
  </NModal>
</template>

<style scoped>
.calculation-save-error {
  margin: 0 0 10px;
  padding: 8px 11px;
  border: 1px solid var(--app-red-line);
  border-radius: 8px;
  background: var(--app-red-soft);
  color: var(--app-red-strong);
  font-size: 12.5px;
  font-weight: 650;
}

.calculation-target-inline {
  margin-bottom: 12px;
  border: 1px solid var(--app-border);
  border-radius: 10px;
  background: var(--app-panel-muted);
  overflow: hidden;
}

.calculation-target-summary-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  padding: 8px 12px;
}

.calculation-target-summary-copy {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
  min-width: 0;
  color: var(--app-text-secondary);
  font-size: 12.5px;
}

.calculation-target-summary-copy strong {
  color: var(--app-text);
  font-weight: 750;
}

.calculation-target-editor-panel {
  padding: 10px 12px 12px;
  border-top: 1px solid var(--app-border);
  background: var(--app-panel);
}

.sharp-scenario {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  padding: 12px 0;
  border-top: 1px solid var(--app-border);
  border-bottom: 1px solid var(--app-border);
}

.sharp-scenario .metric {
  min-width: 0;
}

.sharp-scenario :deep(.n-input-number) {
  width: 100%;
}

.calculation-grid {
  min-width: 0;
}

.calculation-editor-column {
  min-width: 0;
}

.calculation-add-toolbar {
  gap: 8px;
}

.calculation-add-button {
  min-width: 88px;
}

.calculation-add-button :deep(.n-button__border) {
  border-color: var(--app-blue-line);
}

.calculation-add-button :deep(.n-button__state-border) {
  border-color: var(--app-blue-line);
}

.calculation-add-button :deep(.n-button__content) {
  font-weight: 700;
}

.calculation-editor-panel {
  min-height: 560px;
}

.calculation-editor-panel > .panel-header {
  flex-wrap: wrap;
  align-items: flex-start;
}

.calculation-editor-panel > .panel-header .panel-title {
  flex: 1 1 320px;
  min-width: 0;
  overflow-wrap: anywhere;
}

.calculation-editor-status {
  display: flex;
  flex: 0 0 auto;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
}

.calculation-settlement-selector {
  display: grid;
  grid-template-columns: minmax(88px, 112px) minmax(0, 1fr);
  gap: 16px;
  align-items: center;
  min-width: 0;
  padding: 12px 14px;
  border-left: 3px solid var(--app-blue);
  background: var(--app-panel-muted);
}

.calculation-turbulence-note {
  padding: 10px 12px;
  border: 1px solid var(--app-amber-line);
  border-radius: var(--app-radius-sm);
  background: var(--app-amber-soft);
  color: var(--app-amber-strong);
  font-size: 12px;
  line-height: 1.6;
}

.calculation-settlement-label {
  min-width: 0;
  color: var(--app-text);
  font-size: 14px;
  overflow-wrap: anywhere;
}

.calculation-settlement-options {
  display: flex;
  width: 100%;
  min-width: 0;
}

.calculation-settlement-options :deep(.n-radio-button) {
  flex: 1 1 0;
  min-width: 0;
  text-align: center;
}

.calculation-settlement-options :deep(.n-radio-button__label) {
  width: 100%;
  min-width: 0;
  text-align: center;
  white-space: normal;
  overflow-wrap: anywhere;
}

.calculation-settlement-readonly {
  font-weight: 750;
}

.calculation-readonly-tag {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-weight: 700;
}

.calculation-editor-grid {
  --ui-field-min: 144px;
  gap: 12px;
  align-items: start;
}

.calculation-editor-field {
  min-width: 0;
  min-height: 86px;
}

.metric-title {
  display: block;
  margin: 0 0 5px;
  color: var(--app-muted);
  font-size: 12px;
}

.metric-value {
  margin: 0;
  font-weight: 750;
}

.calculation-editor-field .metric-value {
  min-width: 0;
}

.calculation-event-stun-value {
  display: flex;
  min-height: 34px;
  align-items: center;
}

.calculation-readonly-value {
  display: flex;
  align-items: center;
  min-width: 0;
  min-height: 34px;
  color: var(--app-text);
  font-size: 14px;
  font-weight: 750;
  line-height: 1.45;
  overflow-wrap: anywhere;
}

.calculation-editor-field :deep(.n-select),
.calculation-editor-field :deep(.n-input-number) {
  width: 100%;
}

.calculation-editor-field :deep(.n-base-selection-label),
.calculation-editor-field :deep(.n-input-wrapper) {
  min-width: 0;
}

.calculation-editor-grid--release {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.calculation-editor-grid--release .ui-field--wide {
  grid-column: span 1;
}

.release-snapshot-value {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.release-snapshot-value .calculation-readonly-value {
  min-width: 0;
  overflow-wrap: anywhere;
}

.release-source-readonly {
  display: grid;
  align-content: center;
  gap: 1px;
}

.release-source-readonly strong {
  font-size: 14px;
}

.release-source-readonly small {
  color: var(--app-muted);
  font-size: 11px;
  font-weight: 500;
}

.calculation-readonly-summary {
  align-items: flex-start;
  gap: 8px;
  width: 100%;
  padding: 10px 12px;
  border-left: 3px solid var(--app-blue);
  background: var(--app-panel-muted);
  color: var(--app-text);
  font-weight: 700;
  line-height: 1.5;
}

.calculation-readonly-summary svg {
  flex: 0 0 auto;
  margin-top: 3px;
  color: var(--app-blue);
}

.calculation-readonly-summary span {
  min-width: 0;
  overflow-wrap: anywhere;
}

.disorder-explanation {
  display: grid;
  gap: 14px;
  min-width: 0;
  margin-top: 4px;
  padding: 16px 18px;
  border-left: 3px solid var(--app-blue);
  background: var(--app-panel-muted);
}

.release-explanation {
  gap: 10px;
  padding: 12px 14px;
}

.release-explanation .disorder-explanation-head p {
  line-height: 1.45;
}

.release-explanation-metrics dd {
  font-family: ui-monospace, SFMono-Regular, Consolas, "Liberation Mono", monospace;
}

.disorder-explanation-head {
  display: grid;
  grid-template-columns: 20px minmax(0, 1fr);
  gap: 10px;
  align-items: start;
  min-width: 0;
}

.disorder-explanation-head svg {
  margin-top: 1px;
  color: var(--app-blue);
}

.disorder-explanation-head div {
  display: grid;
  gap: 4px;
  min-width: 0;
}

.disorder-explanation-head strong {
  color: var(--app-text);
  font-size: 14px;
}

.disorder-explanation-head p,
.disorder-explanation-notes p {
  margin: 0;
  overflow-wrap: anywhere;
}

.disorder-explanation-head p {
  color: var(--app-muted);
  font-size: 13px;
  line-height: 1.6;
}

.disorder-explanation-metrics {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  min-width: 0;
  margin: 0;
}

.disorder-explanation-metrics div {
  min-width: 0;
  padding-right: 12px;
  border-right: 1px solid var(--app-border);
}

.disorder-explanation-metrics div:last-child {
  padding-right: 0;
  border-right: 0;
}

.disorder-explanation-metrics dt {
  color: var(--app-muted);
  font-size: 12px;
}

.disorder-explanation-metrics dd {
  margin: 4px 0 0;
  color: var(--app-text);
  font-size: 14px;
  font-weight: 750;
  line-height: 1.45;
  overflow-wrap: anywhere;
}

.disorder-explanation-formula {
  display: grid;
  gap: 0;
  min-width: 0;
  border-top: 1px solid var(--app-border);
}

.disorder-explanation-formula p {
  display: grid;
  grid-template-columns: minmax(108px, 0.32fr) minmax(0, 1fr);
  gap: 12px;
  min-width: 0;
  margin: 0;
  padding: 9px 0;
  border-bottom: 1px solid var(--app-border);
}

.disorder-explanation-formula span {
  color: var(--app-muted);
  font-size: 12px;
}

.disorder-explanation-formula strong {
  min-width: 0;
  color: var(--app-text);
  font-family: ui-monospace, SFMono-Regular, Consolas, "Liberation Mono", monospace;
  font-size: 13px;
  font-weight: 700;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.disorder-explanation-notes {
  display: grid;
  gap: 4px;
  color: var(--app-muted);
  font-size: 12px;
  line-height: 1.55;
}

.skill-group-panel .panel-body {
  gap: 10px;
}

.skill-group-preset-field {
  min-height: 0;
}

.skill-group-count-list {
  display: grid;
  gap: 8px;
}

.skill-group-count-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 104px;
  gap: 8px;
  align-items: center;
  padding: 8px;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius-sm);
  background: var(--app-panel);
}

.skill-group-count-row span {
  display: grid;
  min-width: 0;
  gap: 2px;
}

.skill-group-count-row strong,
.skill-group-count-row small {
  min-width: 0;
  overflow: visible;
  overflow-wrap: anywhere;
  text-overflow: clip;
  white-space: normal;
}

.skill-group-count-row small {
  color: var(--app-muted);
  font-size: 12px;
}

.skill-group-count-row :deep(.n-input-number) {
  width: 100%;
}

.skill-group-child-preview {
  display: grid;
  gap: 10px;
  min-width: 0;
  margin-top: 4px;
  padding-top: 12px;
  border-top: 1px solid var(--app-border);
}

.skill-group-child-preview-head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
}

.skill-group-child-preview-head strong {
  color: var(--app-text);
  font-size: 14px;
}

.skill-group-child-preview-head span {
  color: var(--app-muted);
  font-size: 12px;
}

.skill-group-child-list {
  display: grid;
  gap: 8px;
  min-width: 0;
  margin: 0;
  padding: 0;
  list-style: none;
}

.skill-group-child-item {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 10px;
  align-items: center;
  min-width: 0;
  padding: 10px;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius-sm);
  background: var(--app-panel);
}

.skill-group-child-order {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 34px;
  height: 26px;
  border-radius: 999px;
  background: var(--app-surface);
  color: var(--app-muted);
  font-size: 12px;
  font-weight: 700;
}

.skill-group-child-copy {
  display: grid;
  gap: 3px;
  min-width: 0;
}

.skill-group-child-copy strong,
.skill-group-child-copy small {
  min-width: 0;
  overflow-wrap: anywhere;
}

.skill-group-child-copy strong {
  color: var(--app-text);
  font-size: 13px;
  line-height: 1.35;
}

.skill-group-child-copy small,
.skill-group-child-preview-empty {
  color: var(--app-muted);
  font-size: 12px;
}

.skill-group-child-preview-empty {
  padding: 14px;
  border: 1px dashed var(--app-border);
  border-radius: var(--app-radius-sm);
  text-align: center;
}

.calculation-event-list {
  display: grid;
  gap: 8px;
  padding-right: 2px;
}

.calculation-event-list-item {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 8px;
  align-items: start;
  padding: 8px 10px;
  border: 1px solid var(--app-border);
  border-inline-start: 3px solid transparent;
  border-radius: 10px;
  background: var(--app-panel);
  transition: border-color 0.14s ease, background-color 0.14s ease;
}

.calculation-event-list-item:hover {
  border-color: var(--app-border-strong);
}

.calculation-event-list-item.active {
  border-color: var(--app-blue-line);
  border-inline-start-color: var(--app-blue);
  background: color-mix(in srgb, var(--app-blue-soft) 55%, var(--app-panel));
}

.calculation-event-list-item.readonly {
  grid-template-columns: minmax(0, 1fr);
}

.calculation-event-select {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 8px;
  align-items: start;
  width: 100%;
  min-width: 0;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
}

.calculation-event-order {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 28px;
  height: 22px;
  padding: 0 5px;
  border-radius: 6px;
  background: var(--app-slot-bg);
  color: var(--app-slot-ink);
  font-family: var(--app-font-num);
  font-size: 11.5px;
  font-weight: 800;
}

.calculation-event-copy {
  min-width: 0;
}

.calculation-event-copy strong,
.calculation-event-copy small {
  display: block;
  min-width: 0;
  white-space: normal;
  overflow-wrap: anywhere;
}

.calculation-event-copy strong {
  font-size: 13px;
  line-height: 1.45;
}

.calculation-event-copy small {
  margin-top: 3px;
  color: var(--app-muted);
  font-size: 12px;
  line-height: 1.35;
}

.calculation-event-inline-actions {
  display: grid;
  grid-template-columns: repeat(2, 28px);
  gap: 4px;
  align-items: center;
}

.calculation-event-inline-actions :deep(.n-button) {
  width: 28px;
  height: 28px;
  padding: 0;
}

.calculation-event-empty {
  padding: 18px 12px;
  border: 1px dashed var(--app-border);
  border-radius: var(--app-radius);
  color: var(--app-muted);
  text-align: center;
}

@container ui-layout (max-width: 760px) {
  .sharp-scenario {
    grid-template-columns: minmax(0, 1fr);
  }

  .calculation-editor-panel {
    min-height: 0;
  }

  .calculation-event-list-item {
    grid-template-columns: minmax(0, 1fr);
  }

  .calculation-event-inline-actions {
    justify-content: end;
  }

  .calculation-settlement-selector {
    grid-template-columns: minmax(0, 1fr);
    gap: 8px;
  }

  .calculation-editor-grid--release {
    grid-template-columns: minmax(0, 1fr);
  }

  .disorder-explanation {
    padding: 14px;
  }

  .disorder-explanation-metrics {
    grid-template-columns: 1fr;
    gap: 8px;
  }

  .disorder-explanation-metrics div {
    padding: 0 0 8px;
    border-right: 0;
    border-bottom: 1px solid var(--app-border);
  }

  .disorder-explanation-metrics div:last-child {
    padding-bottom: 0;
    border-bottom: 0;
  }

  .disorder-explanation-formula p {
    grid-template-columns: 1fr;
    gap: 3px;
  }
}
</style>
