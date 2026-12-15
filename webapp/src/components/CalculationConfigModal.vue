<script setup lang="ts">
import { cleanStoredReactiveEvent, isWindAgent as hasWindAttribute } from "@core/anomalySettlement.js"
import { computed, nextTick, onBeforeUnmount, reactive, ref, toRef, watch } from "vue"
import { NButton, NModal } from "naive-ui"
import type { SkillCatalogPickPayload } from "@/components/SkillCatalogPanel.vue"
import EnemyTargetConfigPanel from "@/components/EnemyTargetConfigPanel.vue"
import { resolveLuminescenceParameters } from "@/utils/luminescenceParameters"
import {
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
  disorderEffectLabel,
  formatPercent,
  labelOf,
  textOf,
  skillCategoryLabel,
} from "@/utils/format"
import {
  defaultSkillLevel,
  normalizeSkillLevel,
  skillRowValue,
} from "@core/skillMultiplierCandidates.js"
import { damageModifierAppliesTo, isTeamAnomalyDamageModifier, resolveAnomalyCritForEvent } from "@core/calculator-core.js"
import {
  calculationSkillGroups,
  defaultSkillGroupReferenceEvent,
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
import {
  defaultTurbulenceEffectId,
  normalizeTurbulenceEditorEvent,
  turbulenceConfigurationWarning,
  turbulenceEffectLabel,
  turbulenceEffectsFor,
  turbulenceSourceOptions,
} from "@/utils/turbulence"
import CustomRotationWorkbenchPanel from "@/components/workbench/calculation/CustomRotationWorkbenchPanel.vue"
import NonCustomCalculationPanel from "@/components/workbench/calculation/NonCustomCalculationPanel.vue"
import CalculationFloatingMenus from "@/components/workbench/calculation/CalculationFloatingMenus.vue"
import {
  ATTRIBUTE_EFFECT_BY_ELEMENT,
  type CalculationConfigPanelContext,
  DISORDER_EFFECT_BY_ELEMENT,
  type SettlementOption,
  aggregateModifierSources,
  computePopoverPosition,
  conciseSkillRowLabel,
  critOptionsForEvent,
  eventCount,
  eventStunValue,
  explicitNonNegativeMultiplier,
  formatDisorderMultiplier,
  formatDisorderSeconds,
  isComplexDefaultEvent,
  isDirectSkillEvent,
  luminescenceFieldsToClear,
  normalizeEventCountRange,
  normalizedCountForRange,
  optionLabel,
  releaseTraceNode,
  selectedAnomalyEffectId,
  selectedDisorderEffectId,
  selectedTurbulenceEffectId,
  skillGroupEventCount,
  skillGroupLabel,
  skillGroupStunSummary,
  skillRows,
  stripLegacySharpFields,
} from "@/components/workbench/calculation/calculationConfigHelpers"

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
  linkedBoss?: any | null
  damageElement?: string
  saveHandler?: (payload: { damageConfig: any, targetConfig?: any, detachBoss?: boolean }) => Promise<void> | void
}>()

const emit = defineEmits<{
  "update:show": [value: boolean]
  save: [value: any]
  "change-boss": []
}>()

const draft = ref<any>(defaultDamageConfig())
const draftTargetConfig = ref<any>(null)
const draftDetachedBoss = ref(false)
const modeDrafts = ref<Record<string, { events: any[], selectedEventId: string | null }>>({})
const customDraftTouched = ref(false)
const pendingConfirmAction = ref<"" | "overwriteCustom" | "changeBoss" | "switchLuminescence">("")
const forkNoticeVisible = ref(false)
let forkNoticeTimer: ReturnType<typeof setTimeout> | null = null
const initialDraftSnapshot = ref("")
const saving = ref(false)
const saveError = ref("")
const releaseSnapshotError = ref("")

// 方案 X+：按任务开合的全宽循环表 + 单一等宽右侧面板（目录 ↔ 编辑原位切换）
const customRightPane = ref<"closed" | "catalog" | "edit">("closed")
const customEditReturnPane = ref<"closed" | "catalog">("closed")
const insertAnchorEventId = ref<string | null>(null)
const headerMenuOpen = ref<"" | "anomaly" | "preset">("")
const headerMenuPos = ref({ top: 0, left: 0, width: 260 })
const expandedPresetIds = ref<string[]>([])
const rowMenuEventId = ref<string | null>(null)
const rowMenuPos = ref({ top: 0, left: 0 })
const calcModalBodyRef = ref<HTMLElement | null>(null)
const calcOverlayPortalRef = ref<HTMLElement | null>(null)
const skillCatalogRef = ref<any>(null)
const anomalyBtnRef = ref<HTMLElement | null>(null)
const presetBtnRef = ref<HTMLElement | null>(null)
const modalBodyWidth = ref(1180)
const viewportHeight = ref(typeof window !== "undefined" ? window.innerHeight : 900)
let bodyResizeObserver: ResizeObserver | null = null

function setAnomalyBtnRef(el: any) {
  anomalyBtnRef.value = el as HTMLElement | null
}
function setPresetBtnRef(el: any) {
  presetBtnRef.value = el as HTMLElement | null
}
function setSkillCatalogRef(el: any) {
  skillCatalogRef.value = el
}

const canSideBySide = computed(() => modalBodyWidth.value >= 1012 && viewportHeight.value > 620)
const isSinglePaneRightActive = computed(() =>
  canEditEventStructure.value && customRightPane.value !== "closed" && !canSideBySide.value,
)
const customAddSkillLabel = computed(() =>
  canUseSharpDamage.value ? "招式（锐化）" : canUseSheerDamage.value ? "招式（贯穿）" : "招式",
)
const insertAnchorIndex = computed(() => {
  if (!insertAnchorEventId.value) return -1
  return (draft.value.events ?? []).findIndex((e: any) => e.id === insertAnchorEventId.value)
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

function updateViewportMetrics() {
  if (typeof window !== "undefined") {
    viewportHeight.value = window.innerHeight
  }
  const el = calcModalBodyRef.value
  if (el) {
    const measured = Math.round(el.clientWidth || el.offsetWidth)
    if (measured > 0) {
      modalBodyWidth.value = measured
    }
  }
}

watch(calcModalBodyRef, el => {
  if (el && props.show) {
    setupLayoutObservers()
  }
}, { flush: "post" })

function teardownLayoutObservers() {
  if (bodyResizeObserver) {
    bodyResizeObserver.disconnect()
    bodyResizeObserver = null
  }
  if (typeof window !== "undefined") {
    window.removeEventListener("resize", updateViewportMetrics)
    document.removeEventListener("pointerdown", handleGlobalPointerDown, true)
    document.removeEventListener("keydown", handleGlobalKeydown, true)
  }
}

function setupLayoutObservers() {
  teardownLayoutObservers()
  updateViewportMetrics()
  if (typeof window !== "undefined") {
    window.addEventListener("resize", updateViewportMetrics)
    document.addEventListener("pointerdown", handleGlobalPointerDown, true)
    document.addEventListener("keydown", handleGlobalKeydown, true)
    if (typeof ResizeObserver !== "undefined" && calcModalBodyRef.value) {
      bodyResizeObserver = new ResizeObserver(() => updateViewportMetrics())
      bodyResizeObserver.observe(calcModalBodyRef.value)
    }
  }
}

function closeFloatingMenus() {
  headerMenuOpen.value = ""
  rowMenuEventId.value = null
}

function handleGlobalPointerDown(event: PointerEvent) {
  if (!headerMenuOpen.value && !rowMenuEventId.value) return
  const target = event.target as HTMLElement | null
  if (!target) return
  if (target.closest(".calc-popover-menu") || target.closest("[data-calc-menu-trigger]")) return
  closeFloatingMenus()
}

function handleGlobalKeydown(event: KeyboardEvent) {
  if (!props.show || event.key !== "Escape") return
  if (headerMenuOpen.value || rowMenuEventId.value) {
    event.preventDefault()
    event.stopPropagation()
    closeFloatingMenus()
    return
  }
  if (canEditEventStructure.value && customRightPane.value !== "closed") {
    if (customRightPane.value === "edit") {
      event.preventDefault()
      event.stopPropagation()
      closeCustomRightPane()
      return
    }
    if (customRightPane.value === "catalog" && (draft.value.events?.length ?? 0) > 0) {
      event.preventDefault()
      event.stopPropagation()
      customRightPane.value = "closed"
    }
  }
}

onBeforeUnmount(() => {
  clearForkNoticeTimer()
  teardownLayoutObservers()
})

const effectiveLinkedBoss = computed(() => (draftDetachedBoss.value ? null : props.linkedBoss ?? null))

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

function detachBossInDraft() {
  draftDetachedBoss.value = true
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
  emit("change-boss")
}

function confirmChangeBoss() {
  pendingConfirmAction.value = ""
  emit("change-boss")
}

const isAdminDefaultMode = computed(() => draft.value.mode === "adminDefault")
const canEditEventStructure = computed(() => draft.value.mode === "custom")
const isCustomRotationWorkbench = computed(() =>
  canEditEventStructure.value && !(draft.value.events ?? []).some(isLuminescenceSettlement),
)
const canUseSheerDamage = computed(() => isRuptureAgent(props.agent))
const canUseSharpDamage = computed(() => isArmorerAgent(props.agent))
const primarySkillEventKind = computed(() =>
  canUseSharpDamage.value ? "sharp" : canUseSheerDamage.value ? "sheer" : "direct",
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
const anomalyModeSubtitle = computed(() => {
  if (isWindAgent.value) {
    return supportsRelease.value ? "风化 / 异放" : "风化"
  }
  if (supportsLuminescence.value) {
    return "属性异常 / 耀变等"
  }
  return supportsRelease.value ? "属性异常 / 紊乱 / 异放" : "属性异常 / 紊乱 / 乱流"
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
    draftDetachedBoss.value = false
    modeDrafts.value = {}
    customDraftTouched.value = false
    pendingConfirmAction.value = ""
    clearForkNoticeTimer()
    forkNoticeVisible.value = false
    closeFloatingMenus()
    insertAnchorEventId.value = null
    expandedPresetIds.value = []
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
    customDraftTouched.value = draft.value.mode === "custom" && Boolean(draft.value.events?.length)
    customRightPane.value = draft.value.mode === "custom" && !(draft.value.events?.length > 0) ? "catalog" : "closed"
    customEditReturnPane.value = customRightPane.value === "catalog" ? "catalog" : "closed"
    initialDraftSnapshot.value = currentDraftSnapshot()
    void nextTick(() => setupLayoutObservers())
  } else {
    clearForkNoticeTimer()
    closeFloatingMenus()
    teardownLayoutObservers()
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

const luminescencePreviewMultipliers = computed(() => {
  const derived = luminescenceDamageMultipliersFromEffects(selectedEvent.value)
  return {
    luminescenceDamageMultiplier: explicitNonNegativeMultiplier(props.releaseContext?.luminescenceDamageMultiplier)
      ?? derived.luminescenceDamageMultiplier,
    teamAnomalyDamageMultiplier: explicitNonNegativeMultiplier(props.releaseContext?.teamAnomalyDamageMultiplier)
      ?? derived.teamAnomalyDamageMultiplier,
  }
})

function conciseDirectSkillLabel(event: any): string {
  const displayEvent = eventWithSkillSelection(event)
  const selection = selectedSkillSelection(displayEvent)
  if (!selection) {
    return damageEventSubjectLabel(displayEvent, props.meta, props.skillCatalog)
  }
  const moveName = labelOf(selection.move)
  const rows = skillRows(selection.category, selection.move)
  if (rows.length <= 1) {
    return moveName
  }
  const segment = conciseSkillRowLabel(selection.row)
  return segment ? `${moveName} · ${segment}` : moveName
}

function eventTitle(event: any) {
  if (!event) return "未选择事件"
  if (isLuminescenceSettlement(event)) {
    return "队伍异常评分"
  }
  if (event?.kind === "skillGroup") {
    return `预设组合 · ${skillGroupLabel(selectedSkillGroup(event))}`
  }
  const displayEvent = eventWithSkillSelection(event)
  if (isDirectSkillEvent(displayEvent)) {
    return `${damageEventKindLabel(displayEvent)} · ${conciseDirectSkillLabel(displayEvent)}`
  }
  return `${damageEventKindLabel(displayEvent)} · ${damageEventSubjectLabel(displayEvent, props.meta, props.skillCatalog)}`
}

function eventListTitle(event: any) {
  if (!event) return ""
  const displayEvent = eventWithSkillSelection(event)
  if (isDirectSkillEvent(displayEvent)) {
    return conciseDirectSkillLabel(displayEvent)
  }
  if (event.kind === "skillGroup") {
    return skillGroupLabel(selectedSkillGroup(event))
  }
  return eventTitle(event)
}

function customEventDetailMeta(event: any): string {
  if (!event) return ""
  if (isLuminescenceSettlement(event)) {
    return `队友初始攻 ${Number(event.teammateAttack ?? 2800).toLocaleString("zh-CN")} · 占比 ${Number(event.luminescenceDamageSharePct ?? 50)}%`
  }
  if (event.kind === "skillGroup") {
    return `预设组合 · ${skillGroupEventCount(selectedSkillGroup(event))} 项`
  }
  if (event.kind === "anomaly" || event.kind === "disorder") {
    if (event.settlementType === "disorder" || event.kind === "disorder") {
      const prefix = event.disorderType === "polarized" ? "极性 · " : ""
      return `${prefix}${formatDisorderSeconds(event.elapsedSeconds ?? 0)}秒`
    }
    if (event.settlementType === "turbulence") {
      return `乱流 · ${formatDisorderSeconds(event.elapsedSeconds ?? 0)}秒`
    }
    if (isReleaseSettlement(event)) {
      if (isVelinaRelease.value) {
        return optionLabel(velinaReleaseSourceOptions.value, event.releaseSource ?? "broad_vortex", "")
      }
      if (!releaseSourceReadOnly.value && event.anomalySource?.actorRef?.agentId) {
        return `来源 ${agentLabel(event.anomalySource.actorRef.agentId)}`
      }
      return ""
    }
    const parts: string[] = []
    const procCount = Number(event.procCount ?? 1)
    if (procCount > 1) parts.push(`触发 ${procCount} 次`)
    if (event.anomalyVariant === "polarizedAssault") parts.push("极性强击")
    return parts.join(" · ")
  }
  return ""
}

function nonDefaultCritTag(event: any): string {
  if (!event) return ""
  if (!(isDirectSkillEvent(event) || anomalyCritModeAvailable(event))) return ""
  const mode = String(event.critMode ?? "expected")
  if (mode === "expected") return ""
  return optionLabel(critOptionsForEvent(event), mode, "")
}

function eventCategoryCellLabel(event: any): string {
  if (isLuminescenceSettlement(event)) return "耀变"
  if (event?.kind === "skillGroup") return "预设组合"
  if (isDirectSkillEvent(event)) {
    return selectedSkillCategoryLabel(event)
  }
  return damageEventKindLabel(event)
}

const customAnomalyAddOptions = computed(() => [
  { value: "attribute", label: "属性异常", desc: `触发 ${anomalyEffectLabel(defaultAgentEffectId("attribute"), props.meta) || "属性异常"} 伤害` },
  !isWindAgent.value ? { value: "disorder", label: "紊乱结算", desc: "结算残留异常的普通/极性紊乱" } : null,
  !isWindAgent.value ? { value: "turbulence", label: "乱流", desc: "按剩余时长结算乱流伤害" } : null,
  supportsRelease.value ? { value: "release", label: "异放", desc: "额外结算角色专属异放伤害" } : null,
].filter((item): item is { value: string, label: string, desc: string } => Boolean(item)))

const isSingleEventEditMode = computed(() => !isAdminDefaultMode.value && !canEditEventStructure.value)
const isSingleSkillCatalogMode = computed(() =>
  isSingleEventEditMode.value
  && isDirectSkillEvent(selectedEvent.value)
  && skillCategoryOptions.value.length > 0,
)

function eventCritCellLabel(event: any): string {
  if (isDirectSkillEvent(event) || anomalyCritModeAvailable(event)) {
    return optionLabel(critOptionsForEvent(event), event?.critMode ?? "expected")
  }
  return "—"
}

const selectedDefaultHasExtraDetail = computed(() => isComplexDefaultEvent(selectedEvent.value))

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

function selectedSkillGroup(event: any = selectedEvent.value) {
  return skillGroupById(props.agent, event?.skillGroupId)
}

function skillGroupChildEvents(group: any = selectedSkillGroup()) {
  return Array.isArray(group?.events) ? group.events : []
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
  const group = skillGroupById(props.agent, normalized.skillGroupId)
  const stunInfo = skillGroupStunSummary(group)
  updateSelectedEvent({
    skillGroupId: normalized.skillGroupId,
    count: normalized.count,
    ...(stunInfo.state !== "mixed" ? { stunned: stunInfo.defaultStunned } : {}),
  }, { clearLabel: true })
}

function selectEvent(eventId: string) {
  draft.value.selectedEventId = eventId
}

function isEventActive(event: any) {
  return selectedEvent.value?.id === event?.id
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

function selectedRow(event: any) {
  return selectedSkillSelection(event)?.row ?? null
}

function selectedSkillCategoryLabel(event: any) {
  const category = selectedCategory(event)
  return category ? skillCategoryLabel(category.id, category) : "未配置"
}

function selectedSkillGroupLabel(event: any) {
  return skillGroupLabel(selectedSkillGroup(event))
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

function updateEventById(eventId: string, patch: any, options: { clearLabel?: boolean } = {}) {
  if (isAdminDefaultMode.value) return
  draft.value.events = (draft.value.events ?? []).map((event: any) => {
    if (event.id !== eventId) return event
    const merged = { ...event, ...patch }
    const next = isReleaseSettlement(merged)
      ? normalizeAnomalyReleaseEventForAgent(merged, props.agent, { cinemaLevel: props.cinemaLevel ?? 0 })
      : merged
    if (options.clearLabel) delete next.label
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
  const limits = selectedEventCountLimits(event)
  const count = Number(value)
  const normalized = Number.isFinite(count)
    ? Math.max(limits.min, limits.max === null ? count : Math.min(limits.max, count))
    : Math.max(limits.min, 1)
  updateEventById(event.id, { count: normalized })
}

function stepEventCount(event: any, delta: -1 | 1) {
  if (!event) return
  const limits = selectedEventCountLimits(event)
  const next = Math.max(limits.min, Number(event.count ?? 1) + delta)
  const bounded = limits.max === null ? next : Math.min(limits.max, next)
  updateEventById(event.id, { count: bounded })
}

function toggleEventStun(event: any) {
  if (!event) return
  updateEventById(event.id, { stunned: !eventStunValue(event) })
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
  if (draft.value.mode === "custom") {
    customDraftTouched.value = true
  }
}

function updateSelectedEventCount(value: unknown) {
  const limits = selectedEventCountLimits()
  const count = Number(value)
  const normalized = Number.isFinite(count)
    ? Math.max(limits.min, limits.max === null ? count : Math.min(limits.max, count))
    : Math.max(limits.min, 1)
  updateSelectedEvent({ count: normalized })
}

let eventIdNonce = 0
function makeEventId(prefix: string) {
  eventIdNonce += 1
  return `${prefix}-${Date.now().toString(36)}-${eventIdNonce.toString(36)}`
}

function createSkillGroupEvent(groupId?: string) {
  const targetId = groupId || skillGroups.value[0]?.id || ""
  const group = skillGroupById(props.agent, targetId) ?? skillGroups.value[0] ?? null
  const stunInfo = skillGroupStunSummary(group)
  const base = defaultSkillGroupReferenceEvent(props.agent, group?.id, (draft.value.events?.length ?? 0) + 1)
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
      anomalyEffect: defaultAgentEffectId("disorder"),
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
      anomalyEffect: defaultAgentEffectId("turbulence"),
      elapsedSeconds: 0,
      count: 1,
      stunned: true,
    }
  }
  if (settlementType === "release" && supportsRelease.value) {
    const profile = anomalyReleaseProfile(props.agent, "", damageElementForAgent(props.agent), props.cinemaLevel ?? 0) ?? releaseProfiles.value[0]
    return normalizeAnomalyReleaseEventForAgent({
      id,
      kind: "anomaly",
      settlementType: "release",
      anomalyEffect: defaultAgentEffectId("release"),
      ...(isVelinaRelease.value ? { releaseSource: "broad_vortex" } : {}),
      count: 1,
      stunned: true,
      triggerActorRef: { agentId: String(props.agent?.id ?? ""), profileId: String(profile?.id ?? "") },
      anomalySource: { actorRef: { agentId: String(props.agent?.id ?? "") } },
    }, props.agent, { cinemaLevel: props.cinemaLevel ?? 0 })
  }
  return {
    id,
    kind: "anomaly",
    settlementType: "attribute",
    anomalyEffect: defaultAgentEffectId("attribute"),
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
    const releaseProfile = isVelinaRelease.value || !hasAdminDefaultCalculation(props.agent, props.cinemaLevel ?? 0, props.potentialLevel ?? 0)
      ? anomalyReleaseProfile(props.agent, "", damageElementForAgent(props.agent), props.cinemaLevel ?? 0)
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

function scrollEventRowIntoView(eventId: string) {
  void nextTick(() => {
    const el = document.querySelector(`[data-event-id="${eventId}"]`) as HTMLElement | null
    el?.scrollIntoView?.({ block: "nearest" })
  })
}

function insertCustomEvent(event: any, options: { openEditIfNeeded?: boolean } = {}) {
  if (!canEditEventStructure.value) return
  const events = [...(draft.value.events ?? [])]
  const anchorIdx = insertAnchorEventId.value
    ? events.findIndex((item: any) => item.id === insertAnchorEventId.value)
    : -1
  if (anchorIdx >= 0) {
    events.splice(anchorIdx + 1, 0, event)
    insertAnchorEventId.value = event.id
  } else {
    events.push(event)
  }
  draft.value.events = events
  draft.value.mode = "custom"
  customDraftTouched.value = true
  scrollEventRowIntoView(event.id)
  if (options.openEditIfNeeded && warningsForEvent(event).length > 0) {
    openEditEvent(event.id)
  }
}

function addSkillFromCatalog(payload: SkillCatalogPickPayload) {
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
  insertCustomEvent(event)
}

function addAnomalyBySettlement(settlementType: string) {
  if (isWindAgent.value && ["disorder", "turbulence"].includes(settlementType)) return
  if (settlementType === "release" && !supportsRelease.value) return
  closeFloatingMenus()
  const event = createAnomalySettlementEvent(settlementType)
  insertCustomEvent(event, { openEditIfNeeded: true })
}

function addPresetSkillGroup(groupId: string) {
  if (!hasSkillGroups.value) return
  closeFloatingMenus()
  const event = createSkillGroupEvent(groupId)
  insertCustomEvent(event)
}

function openAddSkillCatalog() {
  closeFloatingMenus()
  if (customRightPane.value === "catalog") {
    skillCatalogRef.value?.focusSearch?.()
    return
  }
  customRightPane.value = "catalog"
  customEditReturnPane.value = "catalog"
  void nextTick(() => skillCatalogRef.value?.focusSearch?.())
}

function openEditEvent(eventId: string) {
  closeFloatingMenus()
  if (customRightPane.value !== "edit") {
    customEditReturnPane.value = customRightPane.value === "catalog" ? "catalog" : "closed"
  }
  draft.value.selectedEventId = eventId
  customRightPane.value = "edit"
}

function closeCustomRightPane() {
  closeFloatingMenus()
  const lastId = draft.value.selectedEventId
  if (customRightPane.value === "edit") {
    customRightPane.value = (draft.value.events?.length ?? 0) === 0
      ? "catalog"
      : customEditReturnPane.value
  } else if ((draft.value.events?.length ?? 0) > 0) {
    customRightPane.value = "closed"
  }
  if (lastId) scrollEventRowIntoView(lastId)
}

function setInsertAfterEvent(eventId: string) {
  closeFloatingMenus()
  insertAnchorEventId.value = eventId
  openAddSkillCatalog()
}

function toggleHeaderMenu(kind: "anomaly" | "preset", triggerEl: HTMLElement | null) {
  rowMenuEventId.value = null
  if (headerMenuOpen.value === kind) {
    headerMenuOpen.value = ""
    return
  }
  const width = kind === "preset" ? 360 : 256
  const estHeight = kind === "preset" ? 320 : 220
  headerMenuPos.value = computePopoverPosition(triggerEl, width, estHeight)
  headerMenuOpen.value = kind
}

function togglePresetPreview(groupId: string) {
  if (expandedPresetIds.value.includes(groupId)) {
    expandedPresetIds.value = expandedPresetIds.value.filter(id => id !== groupId)
  } else {
    expandedPresetIds.value = [...expandedPresetIds.value, groupId]
  }
}

function toggleRowActionMenu(eventId: string, mouseEvent: MouseEvent) {
  headerMenuOpen.value = ""
  if (rowMenuEventId.value === eventId) {
    rowMenuEventId.value = null
    return
  }
  const pos = computePopoverPosition(mouseEvent.currentTarget as HTMLElement | null, 152, 210)
  rowMenuPos.value = { top: pos.top, left: pos.left }
  rowMenuEventId.value = eventId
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
  insertCustomEvent(event)
  draft.value.selectedEventId = event.id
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

function forkDefaultToCustom() {
  if (!isAdminDefaultMode.value) return
  if (customDraftTouched.value && modeDrafts.value.custom?.events?.length) {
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

function handleModeTabKeydown(event: KeyboardEvent, currentIndex: number) {
  const options = calculationModeOptions.value
  const enabledIndices = options
    .map((item, idx) => (item.disabled ? -1 : idx))
    .filter(idx => idx >= 0)
  if (!enabledIndices.length) return
  let nextIndex = -1
  if (event.key === "ArrowRight" || event.key === "ArrowDown") {
    const pos = enabledIndices.indexOf(currentIndex)
    nextIndex = enabledIndices[(pos + 1) % enabledIndices.length]
  } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
    const pos = enabledIndices.indexOf(currentIndex)
    nextIndex = enabledIndices[(pos - 1 + enabledIndices.length) % enabledIndices.length]
  } else if (event.key === "Home") {
    nextIndex = enabledIndices[0]
  } else if (event.key === "End") {
    nextIndex = enabledIndices[enabledIndices.length - 1]
  }
  if (nextIndex < 0) return
  event.preventDefault()
  const targetOption = options[nextIndex]
  if (!targetOption) return
  applyMode(targetOption.value)
  const tabEl = document.querySelector(`[data-testid="calc-mode-${targetOption.value}"]`) as HTMLButtonElement | null
  tabEl?.focus()
}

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

function duplicateEvent(eventId = selectedEvent.value?.id) {
  if (!canEditEventStructure.value) {
    return
  }
  closeFloatingMenus()
  const current = (draft.value.events ?? []).find((event: any) => event.id === eventId) ?? selectedEvent.value
  if (!current) {
    return
  }
  const event = { ...JSON.parse(JSON.stringify(current)), id: makeEventId("copy") }
  const index = (draft.value.events ?? []).findIndex((item: any) => item.id === current.id)
  const events = [...(draft.value.events ?? [])]
  events.splice(index >= 0 ? index + 1 : events.length, 0, event)
  draft.value.events = events
  draft.value.mode = "custom"
  customDraftTouched.value = true
  scrollEventRowIntoView(event.id)
}

function removeEvent(eventId = selectedEvent.value?.id) {
  if (!canEditEventStructure.value) {
    return
  }
  closeFloatingMenus()
  const current = (draft.value.events ?? []).find((event: any) => event.id === eventId) ?? selectedEvent.value
  if (!current) {
    return
  }
  const wasEditingThis = customRightPane.value === "edit" && draft.value.selectedEventId === current.id
  const currentIndex = (draft.value.events ?? []).findIndex((event: any) => event.id === current.id)
  const events = draft.value.events.filter((event: any) => event.id !== current.id)
  draft.value.events = events
  if (insertAnchorEventId.value === current.id) {
    insertAnchorEventId.value = null
  }
  if (!events.length) {
    draft.value.selectedEventId = null
    customRightPane.value = "catalog"
    customEditReturnPane.value = "catalog"
  } else {
    if (draft.value.selectedEventId === current.id) {
      const nextIndex = Math.max(0, Math.min(currentIndex, events.length - 1))
      draft.value.selectedEventId = events[nextIndex]?.id ?? null
    }
    if (wasEditingThis) {
      customRightPane.value = customEditReturnPane.value
    }
  }
  draft.value.mode = "custom"
  customDraftTouched.value = true
}

function applyMode(mode: string, options: { forceForkFromDefault?: boolean } = {}) {
  const nextMode = normalizeDamageModeForAgent(mode, props.agent, props.cinemaLevel ?? 0, props.potentialLevel ?? 0)
  const prevMode = String(draft.value.mode ?? "")
  if (prevMode === nextMode && !options.forceForkFromDefault) {
    return
  }
  pendingConfirmAction.value = ""
  closeFloatingMenus()

  if (prevMode && Array.isArray(draft.value.events)) {
    modeDrafts.value = {
      ...modeDrafts.value,
      [prevMode]: {
        events: JSON.parse(JSON.stringify(draft.value.events)),
        selectedEventId: draft.value.selectedEventId ?? draft.value.events[0]?.id ?? null,
      },
    }
  }

  draft.value.mode = nextMode
  clearForkNoticeTimer()
  forkNoticeVisible.value = false
  insertAnchorEventId.value = null

  if (nextMode === "custom" && options.forceForkFromDefault) {
    const sourceEvents = JSON.parse(JSON.stringify(draft.value.events ?? [eventForMode(primarySkillEventKind.value)]))
    draft.value.events = sourceEvents
    draft.value.selectedEventId = draft.value.selectedEventId ?? sourceEvents[0]?.id ?? null
    modeDrafts.value = {
      ...modeDrafts.value,
      custom: {
        events: JSON.parse(JSON.stringify(sourceEvents)),
        selectedEventId: draft.value.selectedEventId,
      },
    }
    customRightPane.value = sourceEvents.length > 0 ? "closed" : "catalog"
    customEditReturnPane.value = customRightPane.value === "catalog" ? "catalog" : "closed"
    triggerTransientForkNotice()
    return
  }

  if (nextMode === "adminDefault") {
    const fallback = defaultDamageConfig(props.agent, props.cinemaLevel ?? 0, props.potentialLevel ?? 0)
    const cachedAdmin = modeDrafts.value.adminDefault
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

  const cached = modeDrafts.value[nextMode]
  if (cached && Array.isArray(cached.events) && (nextMode === "custom" || cached.events.length)) {
    draft.value.events = JSON.parse(JSON.stringify(cached.events))
    draft.value.selectedEventId = cached.selectedEventId ?? draft.value.events[0]?.id ?? null
    if (nextMode === "custom") {
      customRightPane.value = draft.value.events.length > 0 ? "closed" : "catalog"
      customEditReturnPane.value = customRightPane.value === "catalog" ? "catalog" : "closed"
    }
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
      customRightPane.value = "catalog"
      customEditReturnPane.value = "catalog"
    } else {
      customRightPane.value = "closed"
      customEditReturnPane.value = "closed"
    }
  }
}

function warningsForEvent(event: any): string[] {
  if (!event) {
    return ["请选择一个事件"]
  }
  const warnings: string[] = []
  const countLimits = selectedEventCountLimits(event)
  if (!isLuminescenceSettlement(event) && (!Number.isFinite(Number(event.count)) || (countLimits.min > 0 && Number(event.count) < countLimits.min) || (countLimits.min === 0 && Number(event.count) < 0))) {
    warnings.push("次数无效")
  } else if (!isLuminescenceSettlement(event) && countLimits.min > 0 && Number(event.count) <= 0) {
    warnings.push("次数需要大于 0")
  }
  if (!isLuminescenceSettlement(event) && Number.isFinite(Number(event.count))
    && (Number(event.count) < countLimits.min
      || (countLimits.max !== null && Number(event.count) > countLimits.max))) {
    warnings.push(`次数范围应为 ${countLimits.min}-${countLimits.max ?? "不限"}`)
  }
  if (event.kind === "skillGroup") {
    if (!event.skillGroupId) {
      warnings.push("预设组合事件需要选择组合")
    } else if (!selectedSkillGroup(event)) {
      warnings.push("预设组合不存在")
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
    if (event.id === selectedEvent.value?.id && releaseSnapshotError.value) warnings.push(releaseSnapshotError.value)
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
}

const eventWarnings = computed(() => (selectedEvent.value ? warningsForEvent(selectedEvent.value) : []))
const hasEmptyCustomDraft = computed(() => canEditEventStructure.value && !(draft.value.events?.length > 0))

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
    if (draft.value.mode === "custom" && (draft.value.events?.length ?? 0) > 1) {
      modeDrafts.value = {
        ...modeDrafts.value,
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
        ...(draftDetachedBoss.value ? { detachBoss: true } : {}),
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

function applySwitchLuminescence() {
  pendingConfirmAction.value = ""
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
}

function save() {
  if (saving.value || turbulenceWarnings.value.length || hasEmptyCustomDraft.value) return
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

const panelCtx: CalculationConfigPanelContext = reactive({
  skillCatalog: toRef(props, "skillCatalog"),
  skillLevels: toRef(props, "skillLevels"),
  meta: toRef(props, "meta"),
  agent: toRef(props, "agent"),
  cinemaLevel: toRef(props, "cinemaLevel"),
  releaseContext: toRef(props, "releaseContext"),
  draft,
  forkNoticeVisible,
  customRightPane,
  customEditReturnPane,
  insertAnchorEventId,
  insertAnchorIndex,
  headerMenuOpen,
  headerMenuPos,
  expandedPresetIds,
  rowMenuEventId,
  rowMenuPos,
  calcOverlayPortalRef,
  anomalyBtnRef,
  presetBtnRef,
  canSideBySide,
  isSinglePaneRightActive,
  customAddSkillLabel,
  isAdminDefaultMode,
  isSingleSkillCatalogMode,
  primarySkillEventKind,
  adminCalculationConfig,
  skillGroups,
  hasSkillGroups,
  skillGroupOptions,
  releaseProfiles,
  releaseSourceLocked,
  releaseSourceReadOnly,
  releaseProfileOptions,
  isVelinaRelease,
  velinaReleaseSourceOptions,
  anomalySettlementOptions,
  releaseSourceOptions,
  selectedEvent,
  skillCategoryOptions,
  luminescencePreviewMultipliers,
  customAnomalyAddOptions,
  selectedDefaultHasExtraDetail,
  selectedReleaseBreakdown,
  polarizedDisorderSkillOptions,
  selectedDisorderBreakdown,
  selectedTurbulenceBreakdown,
  rotationOverview,
  eventWarnings,
  setAnomalyBtnRef,
  setPresetBtnRef,
  setSkillCatalogRef,
  closeFloatingMenus,
  agentLabel,
  eventTitle,
  eventListTitle,
  customEventDetailMeta,
  nonDefaultCritTag,
  eventCategoryCellLabel,
  eventCritCellLabel,
  updateReleaseProfile,
  eventMultiplierText,
  selectedSkillGroup,
  skillGroupChildEvents,
  anomalyCritModeAvailable,
  skillGroupChildTotalCount,
  skillGroupChildTitle,
  selectedEventCountLimits,
  updateSelectedSkillGroup,
  selectEvent,
  isEventActive,
  disorderElapsedStep,
  disorderElapsedPrecision,
  selectedSkillGroupLabel,
  turbulenceElapsedStep,
  turbulenceElapsedPrecision,
  turbulencePreviewText,
  anomalyOptionsFor,
  disorderOptionsFor,
  turbulenceOptionsFor,
  selectedAnomalyEffectValue,
  selectedDisorderEffectValue,
  selectedAnomalyEffectLabel,
  selectedDisorderEffectLabel,
  updateTurbulenceEffect,
  selectedTurbulenceEffectValue,
  selectedTurbulenceEffectLabel,
  setEventCountById,
  stepEventCount,
  toggleEventStun,
  updateSelectedEvent,
  updateSelectedEventCount,
  addSkillFromCatalog,
  addAnomalyBySettlement,
  addPresetSkillGroup,
  openAddSkillCatalog,
  openEditEvent,
  closeCustomRightPane,
  setInsertAfterEvent,
  toggleHeaderMenu,
  togglePresetPreview,
  toggleRowActionMenu,
  addEvent,
  moveEvent,
  setAllEventsStunned,
  forkDefaultToCustom,
  duplicateEvent,
  removeEvent,
  warningsForEvent,
  applySkill,
  updateAnomalySettlementType,
  updateReleaseSourceAgent,
  refreshReleaseSourceSnapshot,
  updateDisorderEffect,
  updateDisorderType,
  updatePolarizedRatioPct,
  updatePolarizedDisorderSkill,
  updateAdditionalProficiencyMultiplierPct,
  updateElapsedSeconds,
})
</script>

<template>
  <NModal
    :show="show"
    preset="card"
    title="配置技能循环与目标"
    :mask-closable="!saving"
    :close-on-esc="!saving"
    :closable="!saving"
    class="calculation-modal calculation-modal--list calculation-config-modal"
    style="width: min(1220px, calc(100vw - 24px)); max-width: 1220px"
    @update:show="value => { if (!saving) emit('update:show', value) }"
  >
    <div ref="calcModalBodyRef" :inert="saving || undefined" class="calculation-modal-body calc-modal-body ui-layout-scope" data-layout-surface="calculation-config">
      <p v-if="saveError" class="calculation-save-error" role="alert">{{ saveError }}</p>
      <div v-if="hasInlineTargetConfig" class="calculation-target-inline" data-testid="calculation-inline-target">
        <div class="calculation-target-editor-panel" data-testid="calculation-target-editor">
          <EnemyTargetConfigPanel
            :target-config="resolvedDraftTarget"
            :meta="meta"
            :damage-element="damageElement"
            :linked-boss="effectiveLinkedBoss"
            inline-label="敌方目标"
            hide-header
            compact-row
            @update:target-config="draftTargetConfig = $event"
            @change-boss="handleChangeBossRequest"
            @detach-boss="detachBossInDraft"
          />
        </div>
      </div>

      <div class="calc-mode-bar" role="tablist" aria-label="计算目标" data-testid="calc-mode-bar">
        <span class="calc-mode-bar-label" title="当前配装的伤害计算与驱动盘优化共用此目标">计算目标</span>
        <div class="calc-mode-tabs">
          <button
            v-for="(opt, idx) in calculationModeOptions"
            :key="opt.value"
            type="button"
            role="tab"
            class="calc-mode-tab"
            :class="{ 'is-active': draft.mode === opt.value, 'is-disabled': opt.disabled }"
            :aria-selected="draft.mode === opt.value"
            :tabindex="draft.mode === opt.value ? 0 : -1"
            :disabled="opt.disabled"
            :title="opt.disabled ? '该角色暂未配置默认方案' : `${opt.label}：${opt.detail}`"
            :data-testid="`calc-mode-${opt.value}`"
            @click="!opt.disabled && applyMode(opt.value)"
            @keydown="handleModeTabKeydown($event, idx)"
          >
            <span class="calc-mode-tab-head">
              <strong class="calc-mode-tab-title">{{ opt.label }}</strong>
              <span class="calc-mode-radio" :class="{ 'is-checked': draft.mode === opt.value }" aria-hidden="true">
                <span class="calc-mode-radio-dot" />
              </span>
            </span>
            <span class="calc-mode-tab-sub">{{ opt.detail }}</span>
          </button>
        </div>
      </div>

      <div v-if="pendingConfirmAction === 'overwriteCustom'" class="calc-confirm-banner" role="alert" data-testid="calc-confirm-overwrite-custom">
        <span>本次弹窗内已有自定义循环草稿，复制默认方案将覆盖它。</span>
        <span class="calc-confirm-actions">
          <NButton size="tiny" type="primary" data-testid="calc-confirm-overwrite-yes" @click="confirmOverwriteCustomFromDefault">覆盖并复制</NButton>
          <NButton size="tiny" secondary data-testid="calc-confirm-overwrite-resume" @click="resumeExistingCustomDraft">保留原草稿</NButton>
          <NButton size="tiny" quaternary @click="pendingConfirmAction = ''">取消</NButton>
        </span>
      </div>

      <div v-else-if="pendingConfirmAction === 'changeBoss'" class="calc-confirm-banner" role="alert" data-testid="calc-confirm-change-boss">
        <span>当前配置有未保存修改，前往更换 Boss 将放弃本次修改。</span>
        <span class="calc-confirm-actions">
          <NButton size="tiny" type="primary" data-testid="calc-confirm-change-boss-yes" @click="confirmChangeBoss">放弃并更换 Boss</NButton>
          <NButton size="tiny" quaternary @click="pendingConfirmAction = ''">留在此处</NButton>
        </span>
      </div>

      <div v-else-if="pendingConfirmAction === 'switchLuminescence'" class="calc-confirm-banner" role="alert" data-testid="calc-confirm-switch-luminescence">
        <span>耀变评分仅支持单独计算，切换后将只保留当前项（原自定义循环已暂存备份）。</span>
        <span class="calc-confirm-actions">
          <NButton size="tiny" type="primary" data-testid="calc-confirm-luminescence-yes" @click="applySwitchLuminescence">确认切换</NButton>
          <NButton size="tiny" quaternary @click="pendingConfirmAction = ''">取消</NButton>
        </span>
      </div>

      <CustomRotationWorkbenchPanel v-if="isCustomRotationWorkbench" :ctx="panelCtx" />
      <NonCustomCalculationPanel v-else :ctx="panelCtx" />
    </div>

    <!-- NModal 焦点树内部浮层挂点：异常选择 / 预设组合预览 / 行操作菜单 -->
    <div ref="calcOverlayPortalRef" class="calc-overlay-portal" />
    <CalculationFloatingMenus :ctx="panelCtx" />

    <template #footer>
      <div class="drawer-footer calculation-modal-footer">
        <span v-if="hasEmptyCustomDraft" class="calc-footer-alert" role="alert">请至少添加 1 项事件后再保存</span>
        <span v-else-if="turbulenceWarnings.length" class="calc-footer-alert" role="alert">{{ turbulenceWarnings.join(" ") }}</span>
        <span class="muted">事件 {{ draft.events?.length ?? 0 }} 项 · {{ hasDraftChanges ? '有未保存修改，保存后生效' : '保存前不会改动当前方案' }}</span>
        <span class="calc-footer-actions">
          <NButton :disabled="saving" @click="close">取消</NButton>
          <NButton type="primary" :loading="saving" :disabled="hasEmptyCustomDraft || turbulenceWarnings.length > 0 || (isLuminescenceSettlement(selectedEvent) && eventWarnings.length > 0)" @click="save">保存配置</NButton>
        </span>
      </div>
    </template>
  </NModal>
</template>

<style src="./workbench/calculation/CalculationConfigModal.css"></style>

<style>
.calculation-modal.calculation-config-modal.n-card {
  height: min(880px, calc(100vh - 32px));
  height: min(880px, calc(100dvh - 32px));
}
</style>
