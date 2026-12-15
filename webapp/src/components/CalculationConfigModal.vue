<script setup lang="ts">
import { cleanStoredReactiveEvent, isWindAgent as hasWindAttribute, WIND_TURBULENCE_NOTICE } from "@core/anomalySettlement.js"
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue"
import { NButton, NInput, NInputNumber, NModal, NRadioButton, NRadioGroup, NScrollbar, NSelect, NSwitch, NTag } from "naive-ui"
import { AlertTriangle, ArrowDown, ArrowLeft, ArrowUp, ChevronDown, ChevronRight, Copy, Info, Lock, MoreHorizontal, Pencil, Plus, RefreshCcw, Trash2, X } from "lucide-vue-next"
import SkillCatalogPanel from "@/components/SkillCatalogPanel.vue"
import type { SkillCatalogPickPayload } from "@/components/SkillCatalogPanel.vue"
import EnemyTargetConfigPanel from "@/components/EnemyTargetConfigPanel.vue"
import LuminescenceEventEditor from "@/components/LuminescenceEventEditor.vue"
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

function conciseSkillRowLabel(row: any): string {
  const raw = skillRowLabel(row).trim()
  if (!raw || raw === "伤害倍率") return ""
  return raw.replace(/伤害倍率$/, "") || raw
}

function hasMultipleSkillRows(event: any): boolean {
  const selection = selectedSkillSelection(event)
  if (!selection) return false
  return skillRows(selection.category, selection.move).length > 1
}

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

function skillGroupStunSummary(group: any): { state: "stunned" | "nonStunned" | "mixed", defaultStunned: boolean, label: string } {
  const children = Array.isArray(group?.events) ? group.events : []
  if (!children.length) {
    return { state: "stunned", defaultStunned: true, label: "失衡" }
  }
  const allNonStunned = children.every((item: any) => item?.stunned === false)
  if (allNonStunned) {
    return { state: "nonStunned", defaultStunned: false, label: "非失衡" }
  }
  const allStunned = children.every((item: any) => item?.stunned !== false)
  if (allStunned) {
    return { state: "stunned", defaultStunned: true, label: "失衡" }
  }
  return { state: "mixed", defaultStunned: true, label: "默认失衡" }
}

const customAnomalyAddOptions = computed(() => [
  { value: "attribute", label: "属性异常", desc: `触发 ${anomalyEffectLabel(defaultAgentEffectId("attribute"), props.meta) || "属性异常"} 伤害` },
  !isWindAgent.value ? { value: "disorder", label: "紊乱结算", desc: "结算残留异常的普通/极性紊乱" } : null,
  !isWindAgent.value ? { value: "turbulence", label: "乱流", desc: "按剩余时长结算乱流伤害" } : null,
  supportsRelease.value ? { value: "release", label: "异放", desc: "额外结算角色专属异放伤害" } : null,
].filter((item): item is { value: string, label: string, desc: string } => Boolean(item)))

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

function isComplexDefaultEvent(event: any): boolean {
  if (!event || isLuminescenceSettlement(event)) return false
  return event.kind === "anomaly" || event.kind === "disorder" || event.kind === "skillGroup"
}

const selectedDefaultHasExtraDetail = computed(() => isComplexDefaultEvent(selectedEvent.value))
const isSingleEventEditMode = computed(() => !isAdminDefaultMode.value && !canEditEventStructure.value)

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
    label: conciseSkillRowLabel(row) || skillRowLabel(row),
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

function computePopoverPosition(triggerEl: HTMLElement | null, panelWidth: number, estimatedHeight = 280) {
  if (!triggerEl || typeof window === "undefined") {
    return { top: 120, left: 120, width: panelWidth }
  }
  const rect = triggerEl.getBoundingClientRect()
  const vw = window.innerWidth
  const vh = window.innerHeight
  const clampedWidth = Math.min(panelWidth, Math.max(220, vw - 24))
  let left = rect.left
  if (left + clampedWidth > vw - 12) {
    left = Math.max(12, vw - clampedWidth - 12)
  }
  let top = rect.bottom + 6
  if (top + estimatedHeight > vh - 12 && rect.top - estimatedHeight - 6 > 12) {
    top = Math.max(12, rect.top - estimatedHeight - 6)
  }
  return { top: Math.round(top), left: Math.round(left), width: Math.round(clampedWidth) }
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

  // 在同一次弹窗会话内保留每个模式的草稿，避免误切模式导致自定义循环被清空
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

      <!-- ===== 自定义循环（方案 X+：按任务开合的全宽循环表 + 单一等宽右侧面板） ===== -->
      <div
        v-if="isCustomRotationWorkbench"
        class="calc-custom-shell"
        :class="{
          'is-side-by-side': customRightPane !== 'closed' && canSideBySide,
          'is-single-right': isSinglePaneRightActive,
        }"
        data-testid="custom-rotation-workbench"
      >
        <section
          v-show="!isSinglePaneRightActive"
          class="calc-custom-table-pane"
          data-testid="custom-rotation-table-pane"
        >
          <div class="calc-custom-toolbar">
            <div class="calc-custom-toolbar-left">
              <h3 class="panel-title">自定义循环</h3>
              <NTag round size="small">{{ draft.events?.length ?? 0 }} 项</NTag>
              <span v-if="forkNoticeVisible" class="calc-fork-pill" data-testid="calc-fork-notice">已复制默认方案</span>
            </div>
            <div
              v-if="!(draft.events ?? []).some(isLuminescenceSettlement)"
              class="calc-custom-toolbar-actions"
            >
              <button
                type="button"
                class="calc-header-add-btn calc-header-add-btn--primary"
                :class="{ 'is-open': customRightPane === 'catalog' }"
                data-testid="custom-add-skill-btn"
                @click="openAddSkillCatalog"
              >
                <Plus :size="13" aria-hidden="true" />
                <span>{{ customAddSkillLabel }}</span>
              </button>
              <button
                ref="anomalyBtnRef"
                type="button"
                class="calc-header-add-btn"
                :class="{ 'is-open': headerMenuOpen === 'anomaly' }"
                data-calc-menu-trigger
                data-testid="custom-add-anomaly-btn"
                @click="toggleHeaderMenu('anomaly', anomalyBtnRef)"
              >
                <span>异常</span>
                <ChevronDown :size="13" aria-hidden="true" />
              </button>
              <button
                v-if="hasSkillGroups"
                ref="presetBtnRef"
                type="button"
                class="calc-header-add-btn"
                :class="{ 'is-open': headerMenuOpen === 'preset' }"
                data-calc-menu-trigger
                data-testid="custom-add-preset-btn"
                @click="toggleHeaderMenu('preset', presetBtnRef)"
              >
                <span>{{ skillGroups.length === 1 ? `预设：${skillGroupLabel(skillGroups[0])}` : `预设组合 ${skillGroups.length}` }}</span>
                <ChevronDown :size="13" aria-hidden="true" />
              </button>
              <div
                v-if="(draft.events?.length ?? 0) > 1"
                class="calc-bulk-stun-actions"
              >
                <NButton size="tiny" quaternary data-testid="calc-bulk-stun-on" @click="setAllEventsStunned(true)">全失衡</NButton>
                <NButton size="tiny" quaternary data-testid="calc-bulk-stun-off" @click="setAllEventsStunned(false)">全非失衡</NButton>
              </div>
            </div>
          </div>

          <div v-if="isVelinaRelease" class="calculation-turbulence-note calc-custom-turbulence-note" data-testid="velina-turbulence-note">
            {{ WIND_TURBULENCE_NOTICE }}
          </div>

          <div v-if="draft.events?.length" class="calc-custom-table-head" aria-hidden="true">
            <span>#</span>
            <span>招式 / 事件</span>
            <span class="calc-col-num">倍率</span>
            <span class="calc-col-center">次数</span>
            <span class="calc-col-center">失衡</span>
            <span class="calc-col-right">操作</span>
          </div>

          <div class="calc-rail-scroll">
            <NScrollbar class="calc-pane-scrollbar">
              <div v-if="draft.events?.length" class="calculation-event-list calc-custom-list">
                <article
                  v-for="(event, index) in draft.events"
                  :key="event.id"
                  :data-event-id="event.id"
                  class="calculation-event-list-item calc-custom-row"
                  :class="{
                    active: customRightPane === 'edit' && isEventActive(event),
                    'is-anchor': insertAnchorEventId === event.id && customRightPane === 'catalog',
                    'has-warning': warningsForEvent(event).length > 0,
                  }"
                >
                  <span class="calc-row-idx">#{{ index + 1 }}</span>

                  <button
                    type="button"
                    class="calc-row-edit-trigger calculation-event-select"
                    :data-testid="`custom-event-edit-${index}`"
                    :title="`${eventListTitle(event)}（点击编辑或更换）`"
                    @click="openEditEvent(event.id)"
                  >
                    <span class="calc-row-title-line">
                      <strong class="calc-row-name">{{ eventListTitle(event) }}</strong>
                      <span v-if="nonDefaultCritTag(event)" class="calc-row-crit-tag">{{ nonDefaultCritTag(event) }}</span>
                      <span
                        v-if="warningsForEvent(event).length"
                        class="calc-row-warn-dot"
                        :title="warningsForEvent(event).join('；')"
                        aria-label="该项存在待修正参数"
                      >
                        <AlertTriangle :size="12" aria-hidden="true" />
                      </span>
                      <Pencil :size="11" class="calc-row-edit-icon" aria-hidden="true" />
                    </span>
                    <small v-if="customEventDetailMeta(event)" class="calc-row-meta">{{ customEventDetailMeta(event) }}</small>
                  </button>

                  <span class="calc-row-mult calc-col-num">
                    {{ event.kind === 'skillGroup' ? `${skillGroupEventCount(selectedSkillGroup(event))} 项` : eventMultiplierText(event) }}
                  </span>

                  <div class="calc-row-count">
                    <template v-if="!isLuminescenceSettlement(event)">
                      <button
                        type="button"
                        class="calc-step-btn"
                        aria-label="减少次数"
                        :disabled="Number(event.count ?? 1) <= selectedEventCountLimits(event).min"
                        @click.stop="stepEventCount(event, -1)"
                      >−</button>
                      <input
                        type="number"
                        class="calc-step-input"
                        aria-label="事件次数"
                        :min="selectedEventCountLimits(event).min"
                        :max="selectedEventCountLimits(event).max ?? undefined"
                        :step="selectedEventCountLimits(event).step"
                        :value="eventCount(event)"
                        @change="setEventCountById(event, ($event.target as HTMLInputElement).value)"
                        @click.stop
                      >
                      <button
                        type="button"
                        class="calc-step-btn"
                        aria-label="增加次数"
                        :disabled="selectedEventCountLimits(event).max !== null && Number(event.count ?? 1) >= Number(selectedEventCountLimits(event).max)"
                        @click.stop="stepEventCount(event, 1)"
                      >+</button>
                    </template>
                    <span v-else class="muted">—</span>
                  </div>

                  <div class="calc-row-stun-cell">
                    <button
                      v-if="!isLuminescenceSettlement(event)"
                      type="button"
                      class="calc-row-stun"
                      :class="{ 'is-stunned': eventStunValue(event) }"
                      :aria-pressed="eventStunValue(event)"
                      :data-testid="`custom-event-stun-${index}`"
                      @click.stop="toggleEventStun(event)"
                    >
                      {{ eventStunLabel(event) }}
                    </button>
                    <span v-else class="muted">—</span>
                  </div>

                  <div class="calc-row-actions">
                    <span v-if="(draft.events?.length ?? 0) > 1" class="calc-row-move-btns">
                      <NButton
                        circle
                        quaternary
                        size="tiny"
                        :disabled="index === 0"
                        title="上移目标事件"
                        aria-label="上移目标事件"
                        @click.stop="moveEvent(event.id, -1)"
                      >
                        <template #icon><ArrowUp :size="13" /></template>
                      </NButton>
                      <NButton
                        circle
                        quaternary
                        size="tiny"
                        :disabled="index === (draft.events?.length ?? 0) - 1"
                        title="下移目标事件"
                        aria-label="下移目标事件"
                        @click.stop="moveEvent(event.id, 1)"
                      >
                        <template #icon><ArrowDown :size="13" /></template>
                      </NButton>
                    </span>
                    <NButton
                      v-if="!isLuminescenceSettlement(event)"
                      circle
                      quaternary
                      size="tiny"
                      title="复制目标事件"
                      aria-label="复制目标事件"
                      @click.stop="duplicateEvent(event.id)"
                    >
                      <template #icon><Copy :size="13" /></template>
                    </NButton>
                    <NButton
                      circle
                      quaternary
                      size="tiny"
                      data-calc-menu-trigger
                      title="更多操作"
                      aria-label="更多操作"
                      :data-testid="`custom-event-more-${index}`"
                      @click.stop="toggleRowActionMenu(event.id, $event)"
                    >
                      <template #icon><MoreHorizontal :size="14" /></template>
                    </NButton>
                  </div>
                </article>
              </div>
              <div v-else class="calculation-event-empty calc-custom-empty" data-testid="calc-empty-custom-state">
                <strong>当前循环为空</strong>
                <p>从右侧招式目录点击添加招式，或点击上方「异常」{{ hasSkillGroups ? '、「预设组合」' : '' }}开始构建。</p>
                <NButton v-if="customRightPane === 'closed'" size="small" type="primary" @click="openAddSkillCatalog">打开招式目录</NButton>
              </div>
            </NScrollbar>
          </div>
        </section>

        <!-- 单一等宽右侧面板：目录态 ↔ 编辑态原位切换 -->
        <aside
          v-if="customRightPane !== 'closed'"
          class="calc-custom-side-pane"
          data-testid="custom-right-pane"
        >
          <!-- 右栏状态 A：添加招式目录（v-show 保留搜索、分类与滚动位置） -->
          <div v-show="customRightPane === 'catalog'" :inert="customRightPane !== 'catalog' || undefined" class="calc-side-inner" data-testid="custom-catalog-pane">
            <header class="calc-side-head">
              <div class="calc-side-head-main">
                <button
                  v-if="isSinglePaneRightActive && (draft.events?.length ?? 0) > 0"
                  type="button"
                  class="calc-side-back-btn"
                  @click="closeCustomRightPane"
                >
                  <ArrowLeft :size="13" aria-hidden="true" />
                  <span>返回列表 ({{ draft.events?.length ?? 0 }})</span>
                </button>
                <strong class="calc-side-title">添加{{ customAddSkillLabel }}</strong>
                <span v-if="insertAnchorIndex >= 0" class="calc-insert-anchor-pill" data-testid="custom-insert-anchor">
                  插在第 #{{ insertAnchorIndex + 1 }} 项后
                  <button type="button" aria-label="改回添加到末尾" @click="insertAnchorEventId = null">×</button>
                </span>
                <span v-else class="calc-side-sub">添加到末尾</span>
              </div>
              <button
                v-if="(draft.events?.length ?? 0) > 0 && !isSinglePaneRightActive"
                type="button"
                class="calc-side-close-btn"
                title="收起目录恢复全宽"
                aria-label="收起招式目录"
                data-testid="custom-catalog-close-btn"
                @click="closeCustomRightPane"
              >
                <X :size="14" aria-hidden="true" />
              </button>
            </header>

            <div class="calc-side-catalog-body">
              <SkillCatalogPanel
                v-if="skillCategoryOptions.length"
                ref="skillCatalogRef"
                :skill-catalog="skillCatalog"
                :skill-levels="skillLevels"
                mode="add"
                @pick="addSkillFromCatalog"
              />
              <div v-else class="calc-catalog-fallback">
                <p>当前角色暂无技能倍率表，可直接添加一条手填倍率事件后再编辑倍率。</p>
                <NButton size="small" type="primary" @click="addEvent(primarySkillEventKind)">添加手填倍率技能</NButton>
              </div>
            </div>
          </div>

          <!-- 右栏状态 B：编辑第 #N 项 -->
          <div v-if="customRightPane === 'edit' && selectedEvent" class="calc-side-inner" data-testid="custom-edit-pane">
            <header class="calc-side-head">
              <div class="calc-side-head-main">
                <button
                  type="button"
                  class="calc-side-back-btn"
                  data-testid="custom-edit-back-btn"
                  @click="closeCustomRightPane"
                >
                  <ArrowLeft :size="13" aria-hidden="true" />
                  <span>{{ customEditReturnPane === 'catalog' ? '返回目录' : '返回列表' }}</span>
                </button>
                <strong
                  class="calc-side-title"
                  :title="eventTitle(selectedEvent)"
                >#{{ Math.max(1, (draft.events ?? []).findIndex((e: any) => e.id === selectedEvent?.id) + 1) }} {{ isDirectSkillEvent(selectedEvent) ? damageEventKindLabel(selectedEvent) : eventTitle(selectedEvent) }}</strong>
              </div>
              <NButton
                circle
                quaternary
                size="tiny"
                type="error"
                title="删除目标事件"
                aria-label="删除目标事件"
                @click="removeEvent(selectedEvent.id)"
              >
                <template #icon><Trash2 :size="13" /></template>
              </NButton>
            </header>

            <!-- 普通/贯穿/锐化技能编辑：顶部暴击模式 + 下方同源中文分组招式目录（点替换） -->
            <div v-if="isDirectSkillEvent(selectedEvent)" class="calc-side-skill-edit">
              <div class="calc-side-skill-params">
                <div class="calc-side-current-skill">
                  <span class="calc-side-current-label">当前招式</span>
                  <strong :title="eventListTitle(selectedEvent)">{{ eventListTitle(selectedEvent) }}</strong>
                  <span class="calc-side-current-mult">{{ eventMultiplierText(selectedEvent) }}</span>
                </div>
                <div class="calc-side-skill-controls">
                  <div class="calc-side-inline-field">
                    <span>暴击模式</span>
                    <NSelect
                      size="small"
                      :value="selectedEvent?.critMode ?? 'expected'"
                      :options="critOptionsForEvent(selectedEvent)"
                      aria-label="暴击模式"
                      @update:value="updateSelectedEvent({ critMode: $event })"
                    />
                  </div>
                  <div v-if="!skillCategoryOptions.length" class="calc-side-inline-field">
                    <span>技能倍率%</span>
                    <NInputNumber
                      size="small"
                      :value="selectedEvent?.skillMultiplier ?? 100"
                      :min="0"
                      :step="0.1"
                      aria-label="技能倍率百分比"
                      @update:value="updateSelectedEvent({ skillMultiplier: Number($event ?? 0) })"
                    />
                  </div>
                </div>
              </div>
              <SkillCatalogPanel
                v-if="skillCategoryOptions.length"
                :skill-catalog="skillCatalog"
                :skill-levels="skillLevels"
                mode="replace"
                :active-skill-ref="selectedEvent?.skillRef"
                @pick="applySkill"
              />
            </div>

            <!-- 异常 / 紊乱 / 乱流 / 异放 / 耀变 / 预设组合编辑 -->
            <div v-else class="calc-editor-scroll">
              <NScrollbar class="calc-pane-scrollbar">
                <div class="calc-editor-body calc-editor-body--compact section-band">
                  <div
                    v-if="selectedEvent?.kind === 'anomaly'"
                    class="calculation-settlement-selector calculation-settlement-selector--side"
                    data-testid="anomaly-settlement-selector"
                  >
                    <strong class="calculation-settlement-label">结算类型</strong>
                    <NRadioGroup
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
                    class="calculation-editor-grid calc-fields-grid calc-fields-grid--side ui-field-grid"
                    :class="{ 'calculation-editor-grid--release': isReleaseSettlement(selectedEvent) }"
                    data-layout-surface="calculation-fields"
                  >
                    <div
                      class="calc-field calculation-editor-field calculation-editor-field-short ui-field"
                      :class="{ 'calculation-skill-group-count-field': selectedEvent?.kind === 'skillGroup' }"
                      data-layout-field
                    >
                      <span class="metric-title">次数</span>
                      <div class="metric-value">
                        <NInputNumber
                          size="small"
                          :value="selectedEvent?.count ?? 1"
                          :min="selectedEventCountLimits().min"
                          :max="selectedEventCountLimits().max ?? undefined"
                          :step="selectedEventCountLimits().step"
                          aria-label="事件次数"
                          @update:value="updateSelectedEventCount($event)"
                        />
                      </div>
                    </div>
                    <div class="calc-field calculation-editor-field calculation-editor-field-short ui-field" data-layout-field="event-stunned">
                      <span class="metric-title">是否失衡</span>
                      <div class="metric-value calculation-event-stun-value">
                        <NSwitch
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
                    <div v-if="selectedEvent?.kind !== 'skillGroup'" class="calc-field calculation-editor-field calculation-editor-field-short ui-field" data-layout-field="event-multiplier">
                      <span class="metric-title">当前倍率</span>
                      <div class="metric-value"><span class="calculation-readonly-value calculation-current-multiplier">{{ eventMultiplierText(selectedEvent) }}</span></div>
                    </div>
                    <div v-if="anomalyCritModeAvailable(selectedEvent)" class="calc-field calculation-editor-field calculation-editor-field-short ui-field" data-layout-field>
                      <span class="metric-title">暴击模式</span>
                      <div class="metric-value">
                        <NSelect
                          size="small"
                          :value="selectedEvent?.critMode ?? 'expected'"
                          :options="critOptionsForEvent(selectedEvent)"
                          aria-label="暴击模式"
                          @update:value="updateSelectedEvent({ critMode: $event })"
                        />
                      </div>
                    </div>
                    <div v-if="selectedEvent?.kind === 'skillGroup'" class="calc-field calculation-editor-field calculation-editor-field-wide calculation-skill-group-select-field ui-field ui-field--full" data-layout-field>
                      <span class="metric-title">预设组合</span>
                      <div class="metric-value">
                        <NSelect size="small" :value="selectedEvent?.skillGroupId" :options="skillGroupOptions" aria-label="技能组" @update:value="updateSelectedSkillGroup(String($event))" />
                      </div>
                    </div>
                    <div v-if="selectedEvent?.kind === 'anomaly' && selectedEvent?.settlementType !== 'disorder' && selectedEvent?.settlementType !== 'turbulence' && !(isReleaseSettlement(selectedEvent) && isVelinaRelease)" class="calc-field calculation-editor-field calculation-editor-field-wide ui-field ui-field--full" data-layout-field>
                      <span class="metric-title">{{ isReleaseSettlement(selectedEvent) ? '原异常' : '异常类型' }}</span>
                      <div class="metric-value">
                        <span v-if="isReleaseSettlement(selectedEvent) && releaseSourceLocked" class="calculation-readonly-value">{{ selectedAnomalyEffectLabel(selectedEvent) }}</span>
                        <NSelect v-else size="small" :value="selectedAnomalyEffectValue(selectedEvent)" :options="anomalyOptionsFor(selectedEvent)" :aria-label="isReleaseSettlement(selectedEvent) ? '异放原异常' : '异常类型'" @update:value="updateSelectedEvent({ anomalyEffect: $event, anomalyVariant: !isReleaseSettlement(selectedEvent) && $event === 'assault' ? (selectedEvent?.anomalyVariant ?? 'normal') : undefined }, { clearLabel: true })" />
                      </div>
                    </div>
                    <div v-if="selectedEvent?.kind === 'anomaly' && selectedEvent?.settlementType === 'attribute'" class="calc-field calculation-editor-field calculation-editor-field-short ui-field" data-layout-field>
                      <span class="metric-title">触发次数</span>
                      <div class="metric-value">
                        <NInputNumber size="small" :value="selectedEvent?.procCount ?? 1" :min="0" :step="1" aria-label="异常触发次数" @update:value="updateSelectedEvent({ procCount: Number($event ?? 1) })" />
                      </div>
                    </div>
                    <div v-if="selectedEvent?.kind === 'anomaly' && selectedEvent?.settlementType === 'attribute'" class="calc-field calculation-editor-field calculation-editor-field-medium ui-field" data-layout-field>
                      <span class="metric-title">异常形态</span>
                      <div class="metric-value">
                        <NSelect size="small" :value="selectedEvent?.anomalyVariant ?? 'normal'" :options="anomalyVariantOptions" aria-label="异常形态" @update:value="updateSelectedEvent({ anomalyVariant: $event, procCount: selectedEvent?.procCount ?? 1 })" />
                      </div>
                    </div>
                    <div v-if="selectedEvent?.kind === 'anomaly' && selectedEvent?.settlementType === 'attribute' && Array.isArray(selectedEvent?.buildupContributors) && selectedEvent.buildupContributors.length" class="calc-field calculation-editor-field calculation-editor-field-wide ui-field ui-field--full" data-layout-field="buildup-contributors">
                      <span class="metric-title">积蓄技能占比</span>
                      <div class="metric-value">
                        <span class="calculation-readonly-value">{{ selectedEvent.buildupContributors.map((item: any) => `${damageEventSubjectLabel({ kind: 'direct', skillRef: item.skillRef }, props.meta, props.skillCatalog)} ${Math.round(Number(item.share ?? 0) * 1000) / 10}%`).join(' / ') }}</span>
                      </div>
                    </div>
                    <div v-if="selectedEvent?.kind === 'anomaly' && selectedEvent?.settlementType === 'turbulence'" class="calc-field calculation-editor-field calculation-editor-field-wide ui-field ui-field--full" data-layout-field="turbulence-source">
                      <span class="metric-title">原异常</span>
                      <div class="metric-value">
                        <NSelect size="small" :value="selectedTurbulenceEffectValue(selectedEvent)" :options="turbulenceOptionsFor(selectedEvent)" aria-label="乱流原异常" @update:value="updateTurbulenceEffect(String($event))" />
                      </div>
                    </div>
                    <div v-if="selectedEvent?.kind === 'anomaly' && selectedEvent?.settlementType === 'turbulence'" class="calc-field calculation-editor-field calculation-editor-field-short ui-field" data-layout-field="turbulence-elapsed-seconds">
                      <span class="metric-title">已流逝时间</span>
                      <div class="metric-value">
                        <NInputNumber size="small" :value="Number(selectedEvent?.elapsedSeconds ?? 0)" :min="0" :step="turbulenceElapsedStep(selectedEvent)" :precision="turbulenceElapsedPrecision(selectedEvent)" aria-label="乱流已流逝时间" @update:value="updateSelectedEvent({ elapsedSeconds: normalizeElapsedSeconds($event, Number.POSITIVE_INFINITY, turbulenceElapsedStep(selectedEvent)) })" />
                      </div>
                    </div>
                    <div v-if="selectedEvent?.kind === 'anomaly' && selectedEvent?.settlementType === 'turbulence'" class="calc-field calculation-editor-field calculation-editor-field-medium ui-field" data-layout-field="turbulence-multiplier">
                      <span class="metric-title">当前乱流倍率</span>
                      <div class="metric-value"><span class="calculation-readonly-value">{{ turbulencePreviewText(selectedEvent) }}</span></div>
                    </div>
                    <div v-if="isReleaseSettlement(selectedEvent) && !isVelinaRelease" class="calc-field calculation-editor-field calculation-editor-field-medium ui-field" data-layout-field="release-trigger">
                      <span class="metric-title">异放触发者</span>
                      <div class="metric-value"><span class="calculation-readonly-value">{{ labelOf(agent) }}</span></div>
                    </div>
                    <div v-if="isReleaseSettlement(selectedEvent) && isVelinaRelease" class="calc-field calculation-editor-field calculation-editor-field-wide ui-field ui-field--full" data-layout-field="velina-release-source">
                      <span class="metric-title">异放来源</span>
                      <div class="metric-value">
                        <NSelect size="small" :value="selectedEvent?.releaseSource ?? 'broad_vortex'" :options="velinaReleaseSourceOptions" aria-label="异放来源" @update:value="updateSelectedEvent({ releaseSource: String($event), anomalyEffect: 'wind_corrosion' }, { clearLabel: true })" />
                      </div>
                    </div>
                    <div v-if="isReleaseSettlement(selectedEvent) && !isVelinaRelease && !isFioniReleaseSourceLocked(agent)" class="calc-field calculation-editor-field calculation-editor-field-wide ui-field ui-field--full" data-layout-field="release-source">
                      <span class="metric-title">原异常施加者</span>
                      <div class="metric-value">
                        <span v-if="releaseSourceLocked" class="calculation-readonly-value release-source-readonly">
                          <strong>{{ agentLabel(selectedEvent?.anomalySource?.actorRef?.agentId) }}</strong>
                          <small>当前面板实时读取</small>
                        </span>
                        <NSelect v-else size="small" :value="selectedEvent?.anomalySource?.actorRef?.agentId" :options="releaseSourceOptions" filterable aria-label="原异常施加者" @update:value="updateReleaseSourceAgent(String($event))" />
                      </div>
                    </div>
                    <div v-if="isReleaseSettlement(selectedEvent) && !isVelinaRelease && releaseProfiles.length > 1" class="calc-field calculation-editor-field calculation-editor-field-wide ui-field ui-field--full" :data-layout-field="isFioniReleaseSourceLocked(agent) ? 'fioni-release-profile' : 'release-profile'">
                      <span class="metric-title">{{ isFioniReleaseSourceLocked(agent) ? '异放来源' : '倍率方案' }}</span>
                      <div class="metric-value">
                        <NSelect size="small" :value="selectedEvent?.triggerActorRef?.profileId" :options="releaseProfileOptions" :aria-label="isFioniReleaseSourceLocked(agent) ? '菲欧妮异放来源' : '异放倍率方案'" @update:value="updateReleaseProfile(String($event))" />
                      </div>
                    </div>
                    <div v-if="isReleaseSettlement(selectedEvent) && !isVelinaRelease && !releaseSourceReadOnly" class="calc-field calculation-editor-field calculation-editor-field-wide ui-field ui-field--full" data-layout-field="release-snapshot">
                      <span class="metric-title">来源快照</span>
                      <div class="metric-value release-snapshot-value">
                        <span class="calculation-readonly-value">{{ releaseSnapshotTime(selectedEvent?.anomalySource?.snapshot) }}</span>
                        <NButton v-if="selectedEvent?.anomalySource?.snapshot" quaternary circle size="tiny" title="刷新来源快照" aria-label="刷新来源快照" @click="refreshReleaseSourceSnapshot">
                          <template #icon><RefreshCcw :size="14" /></template>
                        </NButton>
                      </div>
                    </div>
                    <div v-if="selectedEvent?.kind === 'disorder' || selectedEvent?.settlementType === 'disorder'" class="calc-field calculation-editor-field calculation-editor-field-wide ui-field ui-field--full" data-layout-field>
                      <span class="metric-title">原异常</span>
                      <div class="metric-value">
                        <NSelect size="small" :value="selectedDisorderEffectValue(selectedEvent)" :options="disorderOptionsFor(selectedEvent)" aria-label="紊乱原异常" @update:value="updateDisorderEffect(String($event))" />
                      </div>
                    </div>
                    <div v-if="selectedEvent?.kind === 'disorder' || selectedEvent?.settlementType === 'disorder'" class="calc-field calculation-editor-field calculation-editor-field-medium ui-field" data-layout-field>
                      <span class="metric-title">紊乱类型</span>
                      <div class="metric-value">
                        <NSelect size="small" :value="selectedEvent?.disorderType ?? 'normal'" :options="disorderTypeOptions" aria-label="紊乱类型" @update:value="updateDisorderType(String($event))" />
                      </div>
                    </div>
                    <div v-if="(selectedEvent?.kind === 'disorder' || selectedEvent?.settlementType === 'disorder') && selectedEvent?.disorderType === 'polarized'" class="calc-field calculation-editor-field calculation-editor-field-short ui-field" data-layout-field="polarized-ratio">
                      <span class="metric-title">极性比例 (%)</span>
                      <div class="metric-value">
                        <NInputNumber size="small" :value="selectedEvent?.polarizedRatioPct ?? null" :min="0.1" :step="5" placeholder="25" clearable aria-label="极性紊乱比例" @update:value="updatePolarizedRatioPct($event)" />
                      </div>
                    </div>
                    <div v-if="(selectedEvent?.kind === 'disorder' || selectedEvent?.settlementType === 'disorder') && selectedEvent?.disorderType === 'polarized' && (polarizedDisorderSkillOptions.length > 0 || selectedEvent?.additionalProficiencySkillRef)" class="calc-field calculation-editor-field calculation-editor-field-wide ui-field ui-field--full" data-layout-field="polarized-skill">
                      <span class="metric-title">附加精通来源</span>
                      <div class="metric-value">
                        <NSelect size="small" :value="polarizedDisorderSkillValue(selectedEvent)" :options="polarizedDisorderSkillOptions" clearable placeholder="无（可手填）" aria-label="极性紊乱附加精通来源" @update:value="updatePolarizedDisorderSkill($event)" />
                      </div>
                    </div>
                    <div v-if="(selectedEvent?.kind === 'disorder' || selectedEvent?.settlementType === 'disorder') && selectedEvent?.disorderType === 'polarized' && !selectedEvent?.additionalProficiencySkillRef" class="calc-field calculation-editor-field calculation-editor-field-short ui-field" data-layout-field="polarized-ap-pct">
                      <span class="metric-title">附加精通倍率 (%)</span>
                      <div class="metric-value">
                        <NInputNumber size="small" :value="selectedEvent?.additionalProficiencyMultiplierPct ?? null" :min="0" :step="25" placeholder="0" clearable aria-label="极性紊乱附加精通倍率" @update:value="updateAdditionalProficiencyMultiplierPct($event)" />
                      </div>
                    </div>
                    <div v-if="selectedEvent?.kind === 'disorder' || selectedEvent?.settlementType === 'disorder'" class="calc-field calculation-editor-field calculation-editor-field-short ui-field" data-layout-field="elapsed-seconds">
                      <span class="metric-title">已流逝秒数</span>
                      <div class="metric-value">
                        <NInputNumber size="small" :key="`elapsed-${selectedDisorderEffectValue(selectedEvent)}`" :value="selectedEvent?.elapsedSeconds ?? 0" :min="0" :step="disorderElapsedStep(selectedEvent)" :precision="disorderElapsedPrecision(selectedEvent)" aria-label="异常已流逝秒数" @update:value="updateElapsedSeconds($event)" />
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

                  <details v-if="selectedDisorderBreakdown" class="calc-formula-details">
                    <summary>查看紊乱倍率推导（当前 {{ formatDisorderMultiplier(selectedDisorderBreakdown.currentMultiplier) }}）</summary>
                    <section class="disorder-explanation" aria-labelledby="disorder-explanation-title">
                      <div class="disorder-explanation-head">
                        <Info :size="17" aria-hidden="true" />
                        <div>
                          <strong id="disorder-explanation-title">紊乱倍率说明</strong>
                          <p>当前原异常按每 {{ formatDisorderSeconds(selectedDisorderBreakdown.tickIntervalSeconds) }} 秒结算一段；已流逝秒数按该间隔就近取整。</p>
                        </div>
                      </div>
                      <dl class="disorder-explanation-metrics">
                        <div><dt>本次计算时长上限</dt><dd>{{ formatDisorderSeconds(selectedDisorderBreakdown.duration) }} 秒</dd></div>
                        <div><dt>已流逝</dt><dd>{{ formatDisorderSeconds(selectedDisorderBreakdown.elapsed) }} 秒</dd></div>
                        <div><dt>剩余时间 T</dt><dd>{{ formatDisorderSeconds(selectedDisorderBreakdown.duration) }} - {{ formatDisorderSeconds(selectedDisorderBreakdown.elapsed) }} = {{ formatDisorderSeconds(selectedDisorderBreakdown.remaining) }} 秒</dd></div>
                      </dl>
                      <div class="disorder-explanation-formula" aria-label="紊乱倍率推导">
                        <p><span>可结算段数</span><strong>{{ disorderTickFormula(selectedDisorderBreakdown) }}</strong></p>
                        <p><span>{{ selectedDisorderBreakdown.hasBaseMultiplierBonus || selectedDisorderBreakdown.hasTypeScale || selectedDisorderBreakdown.hasDamageScale ? "基础紊乱倍率" : "当前倍率" }}</span><strong>{{ formatDisorderMultiplier(selectedDisorderBreakdown.fixedMultiplier) }} + {{ selectedDisorderBreakdown.tickCount }} × {{ formatDisorderMultiplier(selectedDisorderBreakdown.tickMultiplier) }} = {{ formatDisorderMultiplier(selectedDisorderBreakdown.baseMultiplier) }}</strong></p>
                        <p v-if="selectedDisorderBreakdown.hasBaseMultiplierBonus"><span>紊乱倍率加算</span><strong>{{ formatDisorderMultiplier(selectedDisorderBreakdown.baseMultiplier) }} + {{ formatDisorderMultiplier(selectedDisorderBreakdown.baseMultiplierBonus) }} = {{ formatDisorderMultiplier(selectedDisorderBreakdown.effectiveBaseMultiplier) }}</strong></p>
                        <p v-if="selectedDisorderBreakdown.hasTypeScale"><span>极性紊乱倍率</span><strong>{{ formatDisorderMultiplier(selectedDisorderBreakdown.effectiveBaseMultiplier) }} × {{ formatDisorderMultiplier(selectedDisorderBreakdown.typeScale) }} = {{ formatDisorderMultiplier(selectedDisorderBreakdown.typeAdjustedMultiplier) }}</strong></p>
                        <p v-if="selectedDisorderBreakdown.hasPolarizedAdditional"><span>极性紊乱附加精通倍率</span><strong>+ 异常精通 × {{ formatDisorderMultiplier(selectedDisorderBreakdown.polarizedAdditionalMultiplier) }}{{ selectedDisorderBreakdown.polarizedAdditionalSourceLabel ? `（${selectedDisorderBreakdown.polarizedAdditionalSourceLabel}）` : "" }}</strong></p>
                        <p v-if="selectedDisorderBreakdown.hasDamageScale"><span>事件比例折算</span><strong>{{ formatDisorderMultiplier(selectedDisorderBreakdown.typeAdjustedMultiplier) }} × {{ formatDisorderMultiplier(selectedDisorderBreakdown.damageScale) }} = {{ formatDisorderMultiplier(selectedDisorderBreakdown.currentMultiplier) }}</strong></p>
                      </div>
                      <div class="disorder-explanation-notes">
                        <p>结算间隔：灼烧、侵蚀每0.5秒一段；感电、畏缩、霜寒、烈霜霜寒每1秒一段。</p>
                        <p v-for="note in selectedDisorderBreakdown.modifierNotes" :key="note">{{ note }}</p>
                      </div>
                    </section>
                  </details>

                  <details v-if="selectedTurbulenceBreakdown" class="calc-formula-details">
                    <summary>查看乱流倍率推导（当前 {{ formatDisorderMultiplier(selectedTurbulenceBreakdown.currentMultiplier) }}）</summary>
                    <section class="disorder-explanation turbulence-explanation" aria-labelledby="turbulence-explanation-title">
                      <div class="disorder-explanation-head">
                        <Info :size="17" aria-hidden="true" />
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
                      <div class="disorder-explanation-notes">
                        <p>最终伤害使用“异常增伤区 + 乱流增伤区”，并保留异常暴击区与异常爆伤区。</p>
                      </div>
                    </section>
                  </details>

                  <details v-if="selectedReleaseBreakdown" class="calc-formula-details">
                    <summary>查看异放倍率推导（当前 {{ formatDisorderMultiplier(selectedReleaseBreakdown.currentMultiplier) }}）</summary>
                    <section class="disorder-explanation release-explanation" aria-labelledby="release-explanation-title">
                      <div class="disorder-explanation-head">
                        <Info :size="17" aria-hidden="true" />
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
                  </details>

                  <section v-if="selectedEvent?.kind === 'skillGroup'" class="skill-group-child-preview" aria-label="预设组合内技能只读预览">
                    <div class="skill-group-child-preview-head">
                      <strong>组内招式明细（只读）</strong>
                      <span>当前合计按 ×{{ eventCount(selectedEvent) }} 轮 · {{ eventStunLabel(selectedEvent) }}</span>
                    </div>
                    <div v-if="!selectedSkillGroup()" class="skill-group-child-preview-empty">未找到预设组合</div>
                    <div v-else-if="!skillGroupChildEvents().length" class="skill-group-child-preview-empty">组合内暂无事件</div>
                    <ol v-else class="skill-group-child-list">
                      <li v-for="(childEvent, cIdx) in skillGroupChildEvents()" :key="childEvent.id ?? cIdx" class="skill-group-child-item">
                        <span class="skill-group-child-order">#{{ cIdx + 1 }}</span>
                        <span class="skill-group-child-copy">
                          <strong>{{ skillGroupChildTitle(childEvent) }}</strong>
                          <small>倍率 {{ eventMultiplierText(childEvent) }} · 每轮 ×{{ eventCount(childEvent) }} · 合计 ×{{ skillGroupChildTotalCount(childEvent) }}</small>
                        </span>
                      </li>
                    </ol>
                  </section>
                </div>
              </NScrollbar>
            </div>
          </div>
        </aside>
      </div>

      <!-- ===== 非自定义模式（默认方案 / 单个技能伤害 / 异常伤害 / 耀变） ===== -->
      <div v-else class="calculation-grid calc-split calc-split--single">
        <section class="calc-detail-pane calculation-editor-column">
          <div class="calculation-editor-panel calc-editor-card">
            <!-- 默认循环（非耀变）：以整轴循环为标题，编辑按钮贴近循环标题 -->
            <div v-if="isAdminDefaultMode && !isLuminescenceSettlement(selectedEvent)" class="panel-header calc-editor-head calc-default-head">
              <div class="calc-default-head-main">
                <h3 class="panel-title">{{ labelOf(adminCalculationConfig) }}</h3>
                <div class="calc-rotation-overview-pills">
                  <span>{{ rotationOverview.totalEvents }} 项事件 · 合计 {{ rotationOverview.totalHits }} 次</span>
                  <span v-if="rotationOverview.stunnedCount">失衡 {{ rotationOverview.stunnedCount }}</span>
                  <span v-if="rotationOverview.nonStunnedCount">非失衡 {{ rotationOverview.nonStunnedCount }}</span>
                  <span v-if="rotationOverview.kindBreakdown">{{ rotationOverview.kindBreakdown }}</span>
                </div>
              </div>
              <div class="calculation-editor-status">
                <NButton
                  size="small"
                  secondary
                  type="primary"
                  data-testid="calculation-fork-custom"
                  @click="forkDefaultToCustom"
                >
                  <template #icon><Pencil :size="13" /></template>
                  复制并编辑
                </NButton>
              </div>
            </div>

            <!-- 单个技能伤害（复用统一中文分组招式目录） -->
            <template v-else-if="isSingleSkillCatalogMode">
              <div class="panel-header calc-editor-head calc-single-skill-head" data-layout-surface="calculation-fields">
                <div class="calc-single-skill-title-wrap">
                  <h3 class="panel-title">{{ eventTitle(selectedEvent) }}</h3>
                  <NTag round size="small">{{ damageEventKindLabel(selectedEvent) }}</NTag>
                </div>
                <div class="calc-single-skill-inline-controls">
                  <div class="calc-single-inline-field" data-layout-field>
                    <span>次数</span>
                    <NInputNumber
                      size="small"
                      :value="selectedEvent?.count ?? 1"
                      :min="selectedEventCountLimits().min"
                      :max="selectedEventCountLimits().max ?? undefined"
                      :step="selectedEventCountLimits().step"
                      aria-label="事件次数"
                      @update:value="updateSelectedEventCount($event)"
                    />
                  </div>
                  <div class="calc-single-inline-field" data-layout-field="event-stunned">
                    <span>失衡</span>
                    <NSwitch
                      :value="eventStunValue(selectedEvent)"
                      data-testid="event-stunned-switch"
                      aria-label="是否失衡"
                      @update:value="updateSelectedEvent({ stunned: Boolean($event) })"
                    >
                      <template #checked>是</template>
                      <template #unchecked>否</template>
                    </NSwitch>
                  </div>
                  <div class="calc-single-inline-field" data-layout-field>
                    <span>暴击</span>
                    <NSelect
                      size="small"
                      :value="selectedEvent?.critMode ?? 'expected'"
                      :options="critOptionsForEvent(selectedEvent)"
                      aria-label="暴击模式"
                      @update:value="updateSelectedEvent({ critMode: $event })"
                    />
                  </div>
                  <div class="calc-single-inline-field calc-single-inline-mult" data-layout-field="event-multiplier">
                    <span>当前倍率</span>
                    <strong class="calculation-readonly-value calculation-current-multiplier">{{ eventMultiplierText(selectedEvent) }}</strong>
                  </div>
                </div>
              </div>
              <div class="calc-single-skill-catalog-body">
                <SkillCatalogPanel
                  :skill-catalog="skillCatalog"
                  :skill-levels="skillLevels"
                  mode="select"
                  layout="grid"
                  :active-skill-ref="selectedEvent?.skillRef"
                  @pick="applySkill"
                />
              </div>
            </template>

            <!-- 异常伤害 / 丹耀变 / 无目录单技能头部 -->
            <template v-else>
              <div class="panel-header calc-editor-head">
                <h3 class="panel-title">{{ eventTitle(selectedEvent) }}</h3>
                <div class="calculation-editor-status">
                  <NTag round size="small">{{ damageEventKindLabel(selectedEvent) }}</NTag>
                  <NTag v-if="isAdminDefaultMode" type="info" round size="small">
                    <span class="calculation-readonly-tag"><Lock :size="13" />固定评分模型</span>
                  </NTag>
                </div>
              </div>
            </template>

            <div v-if="!isSingleSkillCatalogMode" class="calc-editor-scroll">
              <NScrollbar class="calc-pane-scrollbar">
                <div class="calc-editor-body section-band">
                  <!-- 默认循环整轴紧凑表 -->
                  <section
                    v-if="isAdminDefaultMode && !isLuminescenceSettlement(selectedEvent)"
                    class="calc-default-table-wrap"
                    data-testid="calc-rotation-overview"
                  >
                    <div class="calc-default-table" role="list">
                      <div class="calc-default-table-head" aria-hidden="true">
                        <span>#</span>
                        <span>招式 / 事件</span>
                        <span>类别</span>
                        <span class="calc-col-num">倍率</span>
                        <span class="calc-col-num">次数</span>
                        <span class="calc-col-center">失衡</span>
                        <span class="calc-col-center">暴击</span>
                      </div>
                      <template v-for="(event, idx) in draft.events" :key="`def-${event.id}`">
                        <button
                          v-if="isComplexDefaultEvent(event)"
                          type="button"
                          role="listitem"
                          class="calc-default-row calc-default-row--interactive calculation-event-select"
                          :class="{ active: isEventActive(event), 'is-active': isEventActive(event) }"
                          @click="selectEvent(event.id)"
                        >
                          <span class="calc-rotation-idx">#{{ idx + 1 }}</span>
                          <span class="calc-default-name-cell">
                            <strong class="calc-rotation-name">{{ eventListTitle(event) }}</strong>
                            <span class="calc-row-detail-pill">查看推导</span>
                          </span>
                          <span class="calc-default-cat">{{ eventCategoryCellLabel(event) }}</span>
                          <span class="calc-rotation-mult calc-col-num">{{ event.kind === 'skillGroup' ? `${skillGroupEventCount(selectedSkillGroup(event))} 项` : eventMultiplierText(event) }}</span>
                          <span class="calc-rotation-count calc-col-num">×{{ eventCount(event) }}</span>
                          <span class="calc-col-center">
                            <span class="calc-rotation-stun" :class="{ 'is-stunned': eventStunValue(event) }">{{ eventStunLabel(event) }}</span>
                          </span>
                          <span class="calc-default-crit calc-col-center">{{ eventCritCellLabel(event) }}</span>
                        </button>
                        <div
                          v-else
                          role="listitem"
                          class="calc-default-row calc-default-row--static calculation-event-select"
                        >
                          <span class="calc-rotation-idx">#{{ idx + 1 }}</span>
                          <span class="calc-default-name-cell">
                            <strong class="calc-rotation-name">{{ eventListTitle(event) }}</strong>
                          </span>
                          <span class="calc-default-cat">{{ eventCategoryCellLabel(event) }}</span>
                          <span class="calc-rotation-mult calc-col-num">{{ eventMultiplierText(event) }}</span>
                          <span class="calc-rotation-count calc-col-num">×{{ eventCount(event) }}</span>
                          <span class="calc-col-center">
                            <span class="calc-rotation-stun" :class="{ 'is-stunned': eventStunValue(event) }">{{ eventStunLabel(event) }}</span>
                          </span>
                          <span class="calc-default-crit calc-col-center">{{ eventCritCellLabel(event) }}</span>
                        </div>
                      </template>
                    </div>
                  </section>

                  <div
                    v-if="isAdminDefaultMode && selectedDefaultHasExtraDetail"
                    class="calc-default-inspector-head"
                    data-testid="calc-default-inspector-head"
                  >
                    <strong>{{ eventTitle(selectedEvent) }}</strong>
                    <NTag round size="small">{{ damageEventKindLabel(selectedEvent) }}</NTag>
                  </div>

                  <div v-if="isVelinaRelease && draft.mode === 'anomaly'" class="calculation-turbulence-note" data-testid="velina-turbulence-note">
                    {{ WIND_TURBULENCE_NOTICE }}
                  </div>
                  <template v-if="!isAdminDefaultMode || isLuminescenceSettlement(selectedEvent) || selectedDefaultHasExtraDetail">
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
                    class="calculation-editor-grid calc-fields-grid ui-field-grid"
                    :class="{
                      'calculation-editor-grid--release': isReleaseSettlement(selectedEvent),
                      'calc-fields-grid--readonly': isAdminDefaultMode,
                    }"
                    data-layout-surface="calculation-fields"
                  >
                    <div
                      class="calc-field calculation-editor-field calculation-editor-field-short ui-field"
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
                    <div class="calc-field calculation-editor-field calculation-editor-field-short ui-field" data-layout-field="event-stunned">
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
                    <div v-if="selectedEvent?.kind !== 'skillGroup'" class="calc-field calculation-editor-field calculation-editor-field-short ui-field" data-layout-field="event-multiplier">
                      <span class="metric-title">当前倍率</span>
                      <div class="metric-value"><span class="calculation-readonly-value calculation-current-multiplier">{{ eventMultiplierText(selectedEvent) }}</span></div>
                    </div>
                    <div v-if="['direct', 'sheer', 'sharp'].includes(selectedEvent?.kind) || anomalyCritModeAvailable(selectedEvent)" class="calc-field calculation-editor-field calculation-editor-field-short ui-field" data-layout-field>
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
                    <div
                      v-if="selectedEvent?.kind === 'skillGroup'"
                      class="calc-field calculation-editor-field calculation-editor-field-wide calculation-skill-group-select-field ui-field ui-field--wide"
                      data-layout-field
                    >
                      <span class="metric-title">预设组合</span>
                      <div class="metric-value">
                        <span class="calculation-readonly-value">{{ selectedSkillGroupLabel(selectedEvent) }}</span>
                      </div>
                    </div>
                    <div
                      v-if="selectedEvent?.kind === 'skillGroup'"
                      class="calc-field calculation-editor-field calculation-editor-field-medium calculation-skill-group-summary-field ui-field"
                      data-layout-field
                    >
                      <span class="metric-title">组内事件</span>
                      <div class="metric-value"><span class="calculation-readonly-value">{{ skillGroupEventCount(selectedSkillGroup()) }} 项</span></div>
                    </div>
                    <div v-if="['direct', 'sheer', 'sharp'].includes(selectedEvent?.kind) && !skillCategoryOptions.length" class="calc-field calculation-editor-field calculation-editor-field-medium ui-field" data-layout-field>
                      <span class="metric-title">技能倍率%</span>
                      <div class="metric-value">
                        <span v-if="isAdminDefaultMode" class="calculation-readonly-value">{{ Number(selectedEvent?.skillMultiplier ?? 100) }}%</span>
                        <NInputNumber v-else :value="selectedEvent?.skillMultiplier ?? 100" :min="0" :step="0.1" aria-label="技能倍率百分比" @update:value="updateSelectedEvent({ skillMultiplier: Number($event ?? 0) })" />
                      </div>
                    </div>
                    <div v-if="selectedEvent?.kind === 'anomaly' && selectedEvent?.settlementType !== 'disorder' && selectedEvent?.settlementType !== 'turbulence' && !isLuminescenceSettlement(selectedEvent) && !(isReleaseSettlement(selectedEvent) && isVelinaRelease)" class="calc-field calculation-editor-field calculation-editor-field-wide ui-field ui-field--wide" data-layout-field>
                      <span class="metric-title">{{ isReleaseSettlement(selectedEvent) ? '原异常' : '异常类型' }}</span>
                      <div class="metric-value">
                        <span v-if="isAdminDefaultMode || (isReleaseSettlement(selectedEvent) && releaseSourceLocked)" class="calculation-readonly-value">{{ selectedAnomalyEffectLabel(selectedEvent) }}</span>
                        <NSelect v-else :value="selectedAnomalyEffectValue(selectedEvent)" :options="anomalyOptionsFor(selectedEvent)" :aria-label="isReleaseSettlement(selectedEvent) ? '异放原异常' : '异常类型'" @update:value="updateSelectedEvent({ anomalyEffect: $event, anomalyVariant: !isReleaseSettlement(selectedEvent) && $event === 'assault' ? (selectedEvent?.anomalyVariant ?? 'normal') : undefined }, { clearLabel: true })" />
                      </div>
                    </div>
                    <div v-if="selectedEvent?.kind === 'anomaly' && selectedEvent?.settlementType === 'attribute'" class="calc-field calculation-editor-field calculation-editor-field-short ui-field" data-layout-field>
                      <span class="metric-title">触发次数</span>
                      <div class="metric-value">
                        <span v-if="isAdminDefaultMode" class="calculation-readonly-value">{{ Number(selectedEvent?.procCount ?? 1) }}</span>
                        <NInputNumber v-else :value="selectedEvent?.procCount ?? 1" :min="0" :step="1" aria-label="异常触发次数" @update:value="updateSelectedEvent({ procCount: Number($event ?? 1) })" />
                      </div>
                    </div>
                    <div v-if="selectedEvent?.kind === 'anomaly' && selectedEvent?.settlementType === 'attribute'" class="calc-field calculation-editor-field calculation-editor-field-medium ui-field" data-layout-field>
                      <span class="metric-title">异常形态</span>
                      <div class="metric-value">
                        <span v-if="isAdminDefaultMode" class="calculation-readonly-value">{{ optionLabel(anomalyVariantOptions, selectedEvent?.anomalyVariant ?? 'normal') }}</span>
                        <NSelect v-else :value="selectedEvent?.anomalyVariant ?? 'normal'" :options="anomalyVariantOptions" aria-label="异常形态" @update:value="updateSelectedEvent({ anomalyVariant: $event, procCount: selectedEvent?.procCount ?? 1 })" />
                      </div>
                    </div>
                    <div v-if="selectedEvent?.kind === 'anomaly' && selectedEvent?.settlementType === 'attribute' && Array.isArray(selectedEvent?.buildupContributors) && selectedEvent.buildupContributors.length" class="calc-field calculation-editor-field calculation-editor-field-wide ui-field ui-field--wide" data-layout-field="buildup-contributors">
                      <span class="metric-title">积蓄技能占比</span>
                      <div class="metric-value">
                        <span class="calculation-readonly-value">{{ selectedEvent.buildupContributors.map((item: any) => `${damageEventSubjectLabel({ kind: 'direct', skillRef: item.skillRef }, props.meta, props.skillCatalog)} ${Math.round(Number(item.share ?? 0) * 1000) / 10}%`).join(' / ') }}</span>
                      </div>
                    </div>
                    <div v-if="selectedEvent?.kind === 'anomaly' && selectedEvent?.settlementType === 'turbulence'" class="calc-field calculation-editor-field calculation-editor-field-wide ui-field ui-field--wide" data-layout-field="turbulence-source">
                      <span class="metric-title">原异常</span>
                      <div class="metric-value">
                        <span v-if="isAdminDefaultMode" class="calculation-readonly-value">{{ selectedTurbulenceEffectLabel(selectedEvent) }}</span>
                        <NSelect v-else :value="selectedTurbulenceEffectValue(selectedEvent)" :options="turbulenceOptionsFor(selectedEvent)" aria-label="乱流原异常" @update:value="updateTurbulenceEffect(String($event))" />
                      </div>
                    </div>
                    <div v-if="selectedEvent?.kind === 'anomaly' && selectedEvent?.settlementType === 'turbulence'" class="calc-field calculation-editor-field calculation-editor-field-short ui-field" data-layout-field="turbulence-elapsed-seconds">
                      <span class="metric-title">已流逝时间</span>
                      <div class="metric-value">
                        <NInputNumber v-if="!isAdminDefaultMode" :value="Number(selectedEvent?.elapsedSeconds ?? 0)" :min="0" :step="turbulenceElapsedStep(selectedEvent)" :precision="turbulenceElapsedPrecision(selectedEvent)" aria-label="乱流已流逝时间" @update:value="updateSelectedEvent({ elapsedSeconds: normalizeElapsedSeconds($event, Number.POSITIVE_INFINITY, turbulenceElapsedStep(selectedEvent)) })" />
                        <span v-else class="calculation-readonly-value">{{ Number(selectedEvent?.elapsedSeconds ?? 0) }} 秒</span>
                      </div>
                    </div>
                    <div v-if="selectedEvent?.kind === 'anomaly' && selectedEvent?.settlementType === 'turbulence'" class="calc-field calculation-editor-field calculation-editor-field-medium ui-field" data-layout-field="turbulence-multiplier">
                      <span class="metric-title">当前乱流倍率</span>
                      <div class="metric-value"><span class="calculation-readonly-value">{{ turbulencePreviewText(selectedEvent) }}</span></div>
                    </div>
                    <div v-if="isReleaseSettlement(selectedEvent) && !isVelinaRelease" class="calc-field calculation-editor-field calculation-editor-field-medium ui-field" data-layout-field="release-trigger">
                      <span class="metric-title">异放触发者</span>
                      <div class="metric-value"><span class="calculation-readonly-value">{{ labelOf(agent) }}</span></div>
                    </div>
                    <div v-if="isReleaseSettlement(selectedEvent) && isVelinaRelease" class="calc-field calculation-editor-field calculation-editor-field-wide ui-field ui-field--wide" data-layout-field="velina-release-source">
                      <span class="metric-title">异放来源</span>
                      <div class="metric-value">
                        <span v-if="isAdminDefaultMode" class="calculation-readonly-value">{{ optionLabel(velinaReleaseSourceOptions, selectedEvent?.releaseSource ?? 'broad_vortex') }}</span>
                        <NSelect v-else :value="selectedEvent?.releaseSource ?? 'broad_vortex'" :options="velinaReleaseSourceOptions" aria-label="异放来源" @update:value="updateSelectedEvent({ releaseSource: String($event), anomalyEffect: 'wind_corrosion' }, { clearLabel: true })" />
                      </div>
                    </div>
                    <div v-if="isReleaseSettlement(selectedEvent) && !isVelinaRelease && !isFioniReleaseSourceLocked(agent)" class="calc-field calculation-editor-field calculation-editor-field-wide ui-field ui-field--wide" data-layout-field="release-source">
                      <span class="metric-title">原异常施加者</span>
                      <div class="metric-value">
                        <span v-if="isAdminDefaultMode || releaseSourceLocked" class="calculation-readonly-value release-source-readonly">
                          <strong>{{ agentLabel(selectedEvent?.anomalySource?.actorRef?.agentId) }}</strong>
                          <small v-if="releaseSourceLocked">当前面板实时读取</small>
                        </span>
                        <NSelect v-else :value="selectedEvent?.anomalySource?.actorRef?.agentId" :options="releaseSourceOptions" filterable aria-label="原异常施加者" @update:value="updateReleaseSourceAgent(String($event))" />
                      </div>
                    </div>
                    <div v-if="isReleaseSettlement(selectedEvent) && !isVelinaRelease && releaseProfiles.length > 1" class="calc-field calculation-editor-field calculation-editor-field-wide ui-field ui-field--wide" :data-layout-field="isFioniReleaseSourceLocked(agent) ? 'fioni-release-profile' : 'release-profile'">
                      <span class="metric-title">{{ isFioniReleaseSourceLocked(agent) ? '异放来源' : '倍率方案' }}</span>
                      <div class="metric-value">
                        <span v-if="isAdminDefaultMode" class="calculation-readonly-value">{{ optionLabel(releaseProfileOptions, selectedEvent?.triggerActorRef?.profileId ?? '') }}</span>
                        <NSelect v-else :value="selectedEvent?.triggerActorRef?.profileId" :options="releaseProfileOptions" :aria-label="isFioniReleaseSourceLocked(agent) ? '菲欧妮异放来源' : '异放倍率方案'" @update:value="updateReleaseProfile(String($event))" />
                      </div>
                    </div>
                    <div v-if="isReleaseSettlement(selectedEvent) && !isVelinaRelease && !releaseSourceReadOnly" class="calc-field calculation-editor-field calculation-editor-field-wide ui-field ui-field--wide" data-layout-field="release-snapshot">
                      <span class="metric-title">来源快照</span>
                      <div class="metric-value release-snapshot-value">
                        <span class="calculation-readonly-value">{{ releaseSnapshotTime(selectedEvent?.anomalySource?.snapshot) }}</span>
                        <NButton v-if="!isAdminDefaultMode && selectedEvent?.anomalySource?.snapshot" quaternary circle title="刷新来源快照" aria-label="刷新来源快照" @click="refreshReleaseSourceSnapshot">
                          <template #icon><RefreshCcw :size="16" /></template>
                        </NButton>
                      </div>
                    </div>
                    <div v-if="selectedEvent?.kind === 'disorder' || selectedEvent?.settlementType === 'disorder'" class="calc-field calculation-editor-field calculation-editor-field-wide ui-field ui-field--wide" data-layout-field>
                      <span class="metric-title">原异常</span>
                      <div class="metric-value">
                        <span v-if="isAdminDefaultMode" class="calculation-readonly-value">{{ selectedDisorderEffectLabel(selectedEvent) }}</span>
                        <NSelect v-else :value="selectedDisorderEffectValue(selectedEvent)" :options="disorderOptionsFor(selectedEvent)" aria-label="紊乱原异常" @update:value="updateDisorderEffect(String($event))" />
                      </div>
                    </div>
                    <div v-if="selectedEvent?.kind === 'disorder' || selectedEvent?.settlementType === 'disorder'" class="calc-field calculation-editor-field calculation-editor-field-medium ui-field" data-layout-field>
                      <span class="metric-title">紊乱类型</span>
                      <div class="metric-value">
                        <span v-if="isAdminDefaultMode" class="calculation-readonly-value">{{ optionLabel(disorderTypeOptions, selectedEvent?.disorderType ?? 'normal') }}</span>
                        <NSelect v-else :value="selectedEvent?.disorderType ?? 'normal'" :options="disorderTypeOptions" aria-label="紊乱类型" @update:value="updateDisorderType(String($event))" />
                      </div>
                    </div>
                    <div v-if="(selectedEvent?.kind === 'disorder' || selectedEvent?.settlementType === 'disorder') && selectedEvent?.disorderType === 'polarized'" class="calc-field calculation-editor-field calculation-editor-field-short ui-field" data-layout-field="polarized-ratio">
                      <span class="metric-title">极性比例 (%)</span>
                      <div class="metric-value">
                        <span v-if="isAdminDefaultMode" class="calculation-readonly-value">{{ Number(selectedEvent?.polarizedRatioPct ?? 25) }}%</span>
                        <NInputNumber v-else :value="selectedEvent?.polarizedRatioPct ?? null" :min="0.1" :step="5" placeholder="25" clearable aria-label="极性紊乱比例" @update:value="updatePolarizedRatioPct($event)" />
                      </div>
                    </div>
                    <div v-if="(selectedEvent?.kind === 'disorder' || selectedEvent?.settlementType === 'disorder') && selectedEvent?.disorderType === 'polarized' && (polarizedDisorderSkillOptions.length > 0 || selectedEvent?.additionalProficiencySkillRef)" class="calc-field calculation-editor-field calculation-editor-field-wide ui-field ui-field--wide" data-layout-field="polarized-skill">
                      <span class="metric-title">附加精通来源</span>
                      <div class="metric-value">
                        <span v-if="isAdminDefaultMode" class="calculation-readonly-value">{{ selectedDisorderBreakdown?.polarizedAdditionalSourceLabel || '无' }}</span>
                        <NSelect v-else :value="polarizedDisorderSkillValue(selectedEvent)" :options="polarizedDisorderSkillOptions" clearable placeholder="无（可手填）" aria-label="极性紊乱附加精通来源" @update:value="updatePolarizedDisorderSkill($event)" />
                      </div>
                    </div>
                    <div v-if="(selectedEvent?.kind === 'disorder' || selectedEvent?.settlementType === 'disorder') && selectedEvent?.disorderType === 'polarized' && !selectedEvent?.additionalProficiencySkillRef && (!isAdminDefaultMode || Number(selectedEvent?.additionalProficiencyMultiplierPct ?? 0) > 0)" class="calc-field calculation-editor-field calculation-editor-field-short ui-field" data-layout-field="polarized-ap-pct">
                      <span class="metric-title">附加精通倍率 (%)</span>
                      <div class="metric-value">
                        <span v-if="isAdminDefaultMode" class="calculation-readonly-value">{{ Number(selectedEvent?.additionalProficiencyMultiplierPct ?? 0) }}%</span>
                        <NInputNumber v-else :value="selectedEvent?.additionalProficiencyMultiplierPct ?? null" :min="0" :step="25" placeholder="0" clearable aria-label="极性紊乱附加精通倍率" @update:value="updateAdditionalProficiencyMultiplierPct($event)" />
                      </div>
                    </div>
                    <div v-if="selectedEvent?.kind === 'disorder' || selectedEvent?.settlementType === 'disorder'" class="calc-field calculation-editor-field calculation-editor-field-short ui-field" data-layout-field="elapsed-seconds">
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

                  <section v-if="selectedEvent?.kind === 'skillGroup'" class="skill-group-child-preview" aria-label="预设组合内技能只读预览">
                    <div class="skill-group-child-preview-head">
                      <strong>组内技能（只读）</strong>
                      <span>按当前预设组合次数 ×{{ eventCount(selectedEvent) }} 展示合计次数</span>
                    </div>
                    <div v-if="!selectedSkillGroup()" class="skill-group-child-preview-empty">未找到预设组合</div>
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
                  </template>
                </div>
              </NScrollbar>
            </div>
          </div>
        </section>
      </div>
    </div>

    <!-- NModal 焦点树内部浮层挂点：异常选择 / 预设组合预览 / 行操作菜单 -->
    <div ref="calcOverlayPortalRef" class="calc-overlay-portal" />

    <Teleport :to="calcOverlayPortalRef" :disabled="!calcOverlayPortalRef">
      <div
        v-if="headerMenuOpen === 'anomaly'"
        class="calc-popover-menu calc-anomaly-menu"
        role="menu"
        aria-label="选择异常结算类型"
        data-testid="custom-anomaly-menu"
        :style="{ top: `${headerMenuPos.top}px`, left: `${headerMenuPos.left}px`, width: `${headerMenuPos.width}px` }"
      >
        <button
          v-for="opt in customAnomalyAddOptions"
          :key="opt.value"
          type="button"
          role="menuitem"
          class="calc-popover-item"
          :data-testid="`custom-add-anomaly-${opt.value}`"
          @click="addAnomalyBySettlement(opt.value)"
        >
          <strong>{{ opt.label }}</strong>
          <small>{{ opt.desc }}</small>
        </button>
      </div>

      <div
        v-if="headerMenuOpen === 'preset'"
        class="calc-popover-menu calc-preset-menu"
        role="dialog"
        aria-label="选择预设组合"
        data-testid="custom-preset-menu"
        :style="{ top: `${headerMenuPos.top}px`, left: `${headerMenuPos.left}px`, width: `${headerMenuPos.width}px` }"
      >
        <div class="calc-preset-menu-list">
          <div v-for="group in skillGroups" :key="group.id" class="calc-preset-card" :data-testid="`custom-preset-item-${group.id}`">
            <div class="calc-preset-card-head">
              <div class="calc-preset-card-info">
                <strong>{{ skillGroupLabel(group) }}</strong>
                <span class="calc-preset-card-meta">
                  <span>{{ skillGroupEventCount(group) }} 项</span>
                  <span class="calc-preset-stun-tag" :class="{ 'is-non-stunned': !skillGroupStunSummary(group).defaultStunned }">{{ skillGroupStunSummary(group).label }}</span>
                </span>
              </div>
              <div class="calc-preset-card-actions">
                <button
                  type="button"
                  class="calc-preset-preview-btn"
                  :aria-expanded="expandedPresetIds.includes(group.id)"
                  @click="togglePresetPreview(group.id)"
                >
                  <ChevronDown v-if="expandedPresetIds.includes(group.id)" :size="12" aria-hidden="true" />
                  <ChevronRight v-else :size="12" aria-hidden="true" />
                  <span>明细</span>
                </button>
                <button
                  type="button"
                  class="calc-preset-add-btn"
                  :data-testid="`custom-preset-add-${group.id}`"
                  @click="addPresetSkillGroup(group.id)"
                >
                  <Plus :size="12" aria-hidden="true" />
                  <span>添加</span>
                </button>
              </div>
            </div>
            <ol v-if="expandedPresetIds.includes(group.id)" class="calc-preset-detail-list">
              <li v-for="(child, cIdx) in skillGroupChildEvents(group)" :key="child.id ?? cIdx">
                <span class="calc-preset-detail-idx">#{{ cIdx + 1 }}</span>
                <span class="calc-preset-detail-name">{{ skillGroupChildTitle(child) }}</span>
                <span class="calc-preset-detail-count">×{{ eventCount(child) }}</span>
              </li>
            </ol>
          </div>
        </div>
      </div>

      <div
        v-if="rowMenuEventId"
        class="calc-popover-menu calc-row-more-menu"
        role="menu"
        aria-label="事件更多操作"
        data-testid="custom-row-more-menu"
        :style="{ top: `${rowMenuPos.top}px`, left: `${rowMenuPos.left}px` }"
      >
        <template v-for="(menuEvent, mIdx) in (draft.events ?? []).filter((e: any) => e.id === rowMenuEventId)" :key="menuEvent.id">
          <button type="button" role="menuitem" class="calc-row-menu-item" @click="openEditEvent(menuEvent.id)">
            <Pencil :size="13" aria-hidden="true" />
            <span>{{ isDirectSkillEvent(menuEvent) ? '换招 / 改暴击' : '编辑详情' }}</span>
          </button>
          <button
            v-if="!isLuminescenceSettlement(menuEvent)"
            type="button"
            role="menuitem"
            class="calc-row-menu-item"
            data-testid="custom-row-menu-insert-after"
            @click="setInsertAfterEvent(menuEvent.id)"
          >
            <Plus :size="13" aria-hidden="true" />
            <span>在此后插入</span>
          </button>
          <button
            v-if="(draft.events?.length ?? 0) > 1"
            type="button"
            role="menuitem"
            class="calc-row-menu-item"
            :disabled="(draft.events ?? []).findIndex((e: any) => e.id === menuEvent.id) === 0"
            @click="moveEvent(menuEvent.id, -1); closeFloatingMenus()"
          >
            <ArrowUp :size="13" aria-hidden="true" />
            <span>上移</span>
          </button>
          <button
            v-if="(draft.events?.length ?? 0) > 1"
            type="button"
            role="menuitem"
            class="calc-row-menu-item"
            :disabled="(draft.events ?? []).findIndex((e: any) => e.id === menuEvent.id) === (draft.events?.length ?? 0) - 1"
            @click="moveEvent(menuEvent.id, 1); closeFloatingMenus()"
          >
            <ArrowDown :size="13" aria-hidden="true" />
            <span>下移</span>
          </button>
          <button
            v-if="!isLuminescenceSettlement(menuEvent)"
            type="button"
            role="menuitem"
            class="calc-row-menu-item"
            @click="duplicateEvent(menuEvent.id)"
          >
            <Copy :size="13" aria-hidden="true" />
            <span>复制</span>
          </button>
          <button
            type="button"
            role="menuitem"
            class="calc-row-menu-item calc-row-menu-item--danger"
            data-testid="custom-row-menu-delete"
            @click="removeEvent(menuEvent.id)"
          >
            <Trash2 :size="13" aria-hidden="true" />
            <span>删除</span>
          </button>
        </template>
      </div>
    </Teleport>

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

<style scoped>
.calc-modal-body {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 0;
  min-width: 0;
  gap: 8px;
}

.calculation-save-error {
  margin: 0;
  padding: 8px 11px;
  border: 1px solid var(--app-red-line);
  border-radius: 8px;
  background: var(--app-red-soft);
  color: var(--app-red-strong);
  font-size: 12.5px;
  font-weight: 650;
  flex-shrink: 0;
}

.calculation-target-inline {
  flex-shrink: 0;
  border: 1px solid var(--app-border);
  border-radius: 10px;
  background: var(--app-panel-muted);
  overflow: hidden;
}

.calculation-target-editor-panel {
  padding: 6px 12px;
  background: var(--app-panel-muted);
}

.calc-mode-bar {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-shrink: 0;
  padding: 0 0 0 13px;
}

.calc-mode-bar-label {
  flex: 0 0 58px;
  font-size: 12px;
  font-weight: 800;
  color: var(--app-muted);
  white-space: nowrap;
}

.calc-mode-tabs {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
  flex: 1 1 auto;
  min-width: 0;
}

.calc-mode-tab {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  justify-content: center;
  gap: 2px;
  min-width: 0;
  min-height: 46px;
  padding: 6px 11px;
  border: 1px solid var(--app-radio-card-border);
  border-radius: 10px;
  background: var(--app-radio-card-bg);
  box-shadow: var(--app-radio-card-shadow);
  color: var(--app-text);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease, box-shadow 0.14s ease, transform 0.12s ease;
}

.calc-mode-tab:hover:not(:disabled):not(.is-active) {
  border-color: var(--app-radio-card-hover-border);
  background: var(--app-radio-card-hover-bg);
  box-shadow: var(--app-radio-card-hover-shadow);
  color: var(--app-text);
}

.calc-mode-tab:hover:not(:disabled):not(.is-active) .calc-mode-radio {
  border-color: var(--app-radio-card-radio-hover-border);
}

.calc-mode-tab:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 2px;
}

.calc-mode-tab.is-active {
  background: var(--app-radio-card-active-bg);
  border-color: var(--app-blue);
  box-shadow: var(--app-radio-card-active-shadow);
  color: var(--app-text);
}

.calc-mode-tab.is-active .calc-mode-tab-title {
  color: var(--app-blue-strong);
}

.calc-mode-tab.is-active .calc-mode-tab-sub {
  color: var(--app-text-secondary);
}

.calc-mode-tab.is-disabled {
  opacity: 0.46;
  border-style: dashed;
  box-shadow: none;
  cursor: not-allowed;
}

.calc-mode-tab-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  min-width: 0;
}

.calc-mode-radio {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 16px;
  width: 16px;
  height: 16px;
  border-radius: 999px;
  border: 2px solid var(--app-radio-card-radio-border);
  background: transparent;
  transition: border-color 0.14s ease, background-color 0.14s ease;
}

.calc-mode-radio-dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: var(--app-accent-on);
  opacity: 0;
  transform: scale(0.5);
  transition: opacity 0.14s ease, transform 0.14s ease;
}

.calc-mode-radio.is-checked {
  border-color: var(--app-blue);
  background: var(--app-blue);
}

.calc-mode-radio.is-checked .calc-mode-radio-dot {
  opacity: 1;
  transform: scale(1);
}

.calc-mode-tab-title {
  min-width: 0;
  font-size: 13px;
  font-weight: 750;
  line-height: 1.25;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.calc-mode-tab-sub {
  width: 100%;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11.5px;
  line-height: 1.25;
  color: var(--app-muted);
}

.calc-confirm-banner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  flex-shrink: 0;
  padding: 7px 12px;
  border: 1px solid var(--app-amber-line);
  border-radius: 9px;
  background: var(--app-amber-soft);
  color: var(--app-amber-strong);
  font-size: 12px;
  font-weight: 650;
}

.calc-confirm-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.calc-fork-notice {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-shrink: 0;
  padding: 7px 12px;
  border: 1px solid var(--app-blue-line);
  border-radius: 9px;
  background: var(--app-blue-soft);
  color: var(--app-blue-strong);
  font-size: 12px;
  font-weight: 650;
}

.calc-fork-notice-close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: inherit;
  cursor: pointer;
}

.calc-fork-notice-close:hover {
  background: color-mix(in srgb, currentColor 12%, transparent);
}

.calc-split {
  display: grid;
  grid-template-columns: minmax(320px, 376px) minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
  gap: 14px;
  flex: 1 1 0;
  min-height: 0;
  min-width: 0;
}

.calc-split--single {
  grid-template-columns: minmax(0, 1fr);
}

.calc-rail {
  display: flex;
  flex-direction: column;
  min-height: 0;
  min-width: 0;
  border: 1px solid var(--app-border);
  border-radius: 12px;
  background: var(--app-panel-sunken);
  overflow: hidden;
}

.calc-rail-top {
  display: grid;
  gap: 10px;
  padding: 12px 12px 10px;
  border-bottom: 1px solid var(--app-border);
  background: var(--app-panel);
  flex-shrink: 0;
}

.calc-mode-field {
  display: grid;
  gap: 5px;
  min-width: 0;
}

.calc-mode-field > span {
  font-size: 11.5px;
  font-weight: 700;
  color: var(--app-muted);
}

.calc-rail-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.calc-rail-title-group {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.calc-rail-title-group .panel-title {
  margin: 0;
  font-size: 13.5px;
  font-weight: 800;
}

.calc-bulk-stun-actions {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
}

.calc-rail-scroll,
.calc-editor-scroll {
  display: flex;
  flex-direction: column;
  flex: 1 1 0;
  min-height: 0;
  min-width: 0;
}

.calc-rail-scroll :deep(.calc-pane-scrollbar),
.calc-editor-scroll :deep(.calc-pane-scrollbar) {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  height: auto;
  min-height: 0;
  min-width: 0;
}

.calc-rail-scroll :deep(.calc-pane-scrollbar > .n-scrollbar-container),
.calc-editor-scroll :deep(.calc-pane-scrollbar > .n-scrollbar-container) {
  flex: 1 1 auto;
  height: auto;
  min-height: 0;
  overscroll-behavior: contain;
}

.calc-detail-pane {
  display: flex;
  flex-direction: column;
  min-height: 0;
  min-width: 0;
}

.calc-editor-card {
  display: flex;
  flex-direction: column;
  flex: 1 1 0;
  min-height: 0;
  min-width: 0;
  border: 1px solid var(--app-border);
  border-radius: 12px;
  background: var(--app-panel);
  overflow: hidden;
}

.calc-editor-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--app-border);
  background: var(--app-panel);
  flex-shrink: 0;
}

.calc-editor-head .panel-title {
  flex: 1 1 260px;
  min-width: 0;
  margin: 0;
  font-size: 15px;
  font-weight: 800;
  overflow-wrap: anywhere;
}

.calc-editor-body {
  display: grid;
  gap: 14px;
  padding: 14px 16px 16px;
  min-width: 0;
}

.calculation-add-toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.calculation-add-button {
  min-width: 0;
}

.calculation-add-button :deep(.n-button__content) {
  font-weight: 650;
}

.calculation-editor-status {
  display: flex;
  flex: 0 0 auto;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 7px;
}

.calculation-settlement-selector {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px 14px;
  min-width: 0;
  padding: 2px 0 6px;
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
  flex: 0 0 auto;
  min-width: 60px;
  color: var(--app-muted);
  font-size: 12px;
  font-weight: 800;
  white-space: nowrap;
}

.calculation-settlement-options {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 8px;
  max-width: 100%;
  min-width: 0;
}

.calculation-settlement-options :deep(.n-radio-group__splitor) {
  display: none;
}

.calculation-settlement-options :deep(.n-radio-button) {
  flex: 0 1 auto;
  min-width: 118px;
  height: 38px;
  padding: 0 14px;
  border: 1px solid var(--app-radio-card-border) !important;
  border-radius: 9px !important;
  background: var(--app-radio-card-bg);
  box-shadow: var(--app-radio-card-shadow);
  color: var(--app-text);
  font-size: 13px;
  font-weight: 650;
  transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease, box-shadow 0.14s ease;
}

.calculation-settlement-options :deep(.n-radio-button__state-border) {
  display: none;
}

.calculation-settlement-options :deep(.n-radio-button:hover:not(.n-radio-button--disabled):not(.n-radio-button--checked)) {
  border-color: var(--app-radio-card-hover-border) !important;
  background: var(--app-radio-card-hover-bg);
  box-shadow: var(--app-radio-card-hover-shadow);
  color: var(--app-text);
}

.calculation-settlement-options :deep(.n-radio-button.n-radio-button--checked) {
  border-color: var(--app-blue) !important;
  background: var(--app-radio-card-active-bg) !important;
  box-shadow: var(--app-radio-card-active-shadow) !important;
  color: var(--app-blue-strong) !important;
  font-weight: 750;
}

.calculation-settlement-options :deep(.n-radio-button.n-radio-button--disabled) {
  opacity: 0.46;
  border-style: dashed !important;
  box-shadow: none !important;
}

.calculation-settlement-options :deep(.n-radio__label) {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-width: 0;
  white-space: nowrap;
}

.calculation-settlement-options :deep(.n-radio__label::before) {
  content: "";
  box-sizing: border-box;
  flex: 0 0 14px;
  width: 14px;
  height: 14px;
  border-radius: 999px;
  border: 2px solid var(--app-radio-card-radio-border);
  background: transparent;
  transition: border-color 0.14s ease, background-color 0.14s ease, box-shadow 0.14s ease;
}

.calculation-settlement-options :deep(.n-radio-button:hover:not(.n-radio-button--disabled):not(.n-radio-button--checked) .n-radio__label::before) {
  border-color: var(--app-radio-card-radio-hover-border);
}

.calculation-settlement-options :deep(.n-radio-button.n-radio-button--checked .n-radio__label::before) {
  border-color: var(--app-blue);
  background: var(--app-blue);
  box-shadow: inset 0 0 0 2.5px var(--app-radio-card-active-bg);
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
  --ui-field-min: 140px;
  gap: 12px 14px;
  align-items: start;
}

.calc-fields-grid--readonly {
  padding: 12px 14px;
  border: 1px solid var(--app-border);
  border-radius: 10px;
  background: var(--app-panel-muted);
  gap: 10px 16px;
}

.calc-fields-grid--readonly .calc-field:last-child.ui-field--wide {
  grid-column: span 1;
}

.calc-field {
  min-width: 0;
}

.calculation-editor-field {
  min-width: 0;
  min-height: 0;
}

.calc-skill-picker-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  padding-top: 10px;
  border-top: 1px solid var(--app-border);
  font-size: 12px;
}

.calc-default-head {
  gap: 10px 14px;
}

.calc-default-head-main {
  display: flex;
  flex: 1 1 320px;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  min-width: 0;
}

.calc-default-head-main .panel-title {
  flex: 0 1 auto;
}

.calc-rotation-overview-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.calc-rotation-overview-pills span {
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--app-panel-muted);
  border: 1px solid var(--app-border);
  color: var(--app-text-secondary);
  font-size: 11.5px;
  font-weight: 600;
}

.calc-default-table-wrap {
  display: grid;
  min-width: 0;
}

.calc-default-table {
  display: grid;
  border: 1px solid var(--app-border);
  border-radius: 10px;
  overflow: hidden;
  background: var(--app-panel);
}

.calc-default-table-head {
  display: grid;
  grid-template-columns: 40px minmax(0, 1fr) 96px 92px 62px 70px 76px;
  gap: 8px 12px;
  align-items: center;
  padding: 8px 14px;
  border-bottom: 1px solid var(--app-border);
  background: var(--app-panel-muted);
  color: var(--app-muted);
  font-size: 11.5px;
  font-weight: 750;
}

.calc-default-table .calc-default-row.calculation-event-select {
  display: grid;
  grid-template-columns: 40px minmax(0, 1fr) 96px 92px 62px 70px 76px;
  gap: 8px 12px;
  align-items: center;
  width: 100%;
  padding: 9px 14px;
  border: 0;
  border-bottom: 1px solid var(--app-border);
  background: transparent;
  color: var(--app-text);
  font: inherit;
  font-size: 13px;
  text-align: left;
  transition: background-color 0.12s ease;
}

.calc-default-table .calc-default-row--static.calculation-event-select {
  cursor: default;
}

.calc-default-table .calc-default-row--interactive.calculation-event-select {
  cursor: pointer;
}

.calc-default-table .calc-default-row.calculation-event-select:last-child {
  border-bottom: 0;
}

.calc-default-table .calc-default-row--interactive.calculation-event-select:hover {
  background: var(--app-panel-muted);
}

.calc-default-table .calc-default-row--interactive.calculation-event-select.is-active {
  background: var(--app-accent-surface);
}

.calc-default-name-cell {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.calc-default-name-cell .calc-rotation-name {
  font-weight: 700;
}

.calc-row-detail-pill {
  flex: 0 0 auto;
  padding: 1px 6px;
  border-radius: 5px;
  border: 1px solid var(--app-blue-line);
  background: var(--app-blue-soft);
  color: var(--app-blue-strong);
  font-size: 10.5px;
  font-weight: 700;
}

.calc-default-cat {
  color: var(--app-text-secondary);
  font-size: 12px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.calc-default-crit {
  color: var(--app-text-secondary);
  font-size: 12px;
  white-space: nowrap;
}

.calc-col-num {
  text-align: right;
}

.calc-col-center {
  text-align: center;
}

.calc-col-right {
  text-align: right;
}

/* ===== 方案 X+：全宽紧凑循环表 + 按任务开合单一等宽侧栏 ===== */
.calc-overlay-portal {
  position: relative;
  z-index: 2600;
}

.calc-custom-shell {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
  gap: 12px;
  flex: 1 1 0;
  min-height: 0;
  min-width: 0;
}

.calc-custom-shell.is-side-by-side {
  grid-template-columns: minmax(620px, 1fr) minmax(380px, 430px);
}

.calc-custom-table-pane {
  container: calc-table / inline-size;
  display: flex;
  flex-direction: column;
  min-height: 0;
  min-width: 0;
  border: 1px solid var(--app-border);
  border-radius: 12px;
  background: var(--app-panel);
  overflow: hidden;
}

.calc-custom-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 10px;
  min-height: 40px;
  padding: 6px 12px;
  border-bottom: 1px solid var(--app-border);
  background: var(--app-panel);
  flex-shrink: 0;
}

.calc-custom-toolbar-left {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.calc-custom-toolbar-left .panel-title {
  margin: 0;
  font-size: 13.5px;
  font-weight: 800;
  white-space: nowrap;
}

.calc-fork-pill {
  display: inline-flex;
  align-items: center;
  padding: 1px 8px;
  border-radius: 999px;
  border: 1px solid var(--app-accent-surface-border);
  background: var(--app-accent-surface);
  color: var(--app-blue-strong);
  font-size: 11px;
  font-weight: 700;
  white-space: nowrap;
}

.calc-custom-toolbar-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.calc-header-add-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 28px;
  padding: 0 10px;
  border: 1px solid var(--app-radio-card-border);
  border-radius: 7px;
  background: var(--app-radio-card-bg);
  color: var(--app-text);
  font: inherit;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
  transition: border-color 0.14s ease, background-color 0.14s ease, color 0.14s ease, box-shadow 0.14s ease;
}

.calc-header-add-btn:hover {
  border-color: var(--app-radio-card-hover-border);
  background: var(--app-radio-card-hover-bg);
}

.calc-header-add-btn--primary {
  border-color: var(--app-blue);
  background: var(--app-accent-surface);
  color: var(--app-blue-strong);
}

.calc-header-add-btn--primary:hover,
.calc-header-add-btn.is-open {
  border-color: var(--app-blue);
  background: var(--app-radio-card-active-bg);
  color: var(--app-blue-strong);
  box-shadow: var(--app-radio-card-active-shadow);
}

.calc-header-add-btn:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 1px;
}

.calc-custom-turbulence-note {
  margin: 8px 12px 0;
  flex-shrink: 0;
}

.calc-custom-table-head {
  display: grid;
  grid-template-columns: 28px minmax(0, 1fr) 76px 86px 56px 64px;
  gap: 8px;
  align-items: center;
  min-height: 28px;
  padding: 4px 12px;
  border-bottom: 1px solid var(--app-border);
  background: var(--app-panel-sunken);
  color: var(--app-muted);
  font-size: 11px;
  font-weight: 750;
  flex-shrink: 0;
}

.calc-custom-list {
  display: flex;
  flex-direction: column;
  gap: 0;
  padding: 0;
}

.calc-custom-row {
  display: grid;
  grid-template-columns: 28px minmax(0, 1fr) 76px 86px 56px 64px;
  gap: 8px;
  align-items: center;
  min-height: 39px;
  padding: 4px 12px;
  border: 0;
  border-bottom: 1px solid var(--app-border);
  border-inline-start: 3px solid transparent;
  border-radius: 0;
  background: var(--app-panel);
  box-shadow: none;
  transition: background-color 0.12s ease, border-color 0.12s ease;
}

.calc-custom-row:last-child {
  border-bottom: 0;
}

.calc-custom-row:hover:not(.active) {
  background: var(--app-radio-card-hover-bg);
  border-inline-start-color: transparent;
}

.calc-custom-row.active {
  background: var(--app-accent-surface);
  border-inline-start-color: var(--app-blue);
  box-shadow: none;
}

.calc-custom-row.is-anchor {
  border-bottom: 2px solid var(--app-blue);
}

.calc-custom-row.has-warning {
  border-inline-start-color: var(--app-amber);
}

.calc-row-idx {
  font-family: var(--app-font-num);
  font-size: 11.5px;
  font-weight: 750;
  color: var(--app-muted);
  white-space: nowrap;
}

.calc-row-edit-trigger {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  justify-content: center;
  gap: 1px;
  width: 100%;
  min-width: 0;
  min-height: 28px;
  padding: 2px 4px;
  margin: -2px -4px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--app-text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.calc-row-edit-trigger:hover .calc-row-name {
  color: var(--app-blue-strong);
}

.calc-row-edit-trigger:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 1px;
}

.calc-row-title-line {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  min-width: 0;
}

.calc-row-name {
  min-width: 0;
  font-size: 12.5px;
  font-weight: 700;
  line-height: 1.3;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  transition: color 0.12s ease;
}

.calc-row-crit-tag {
  flex: 0 0 auto;
  padding: 0 5px;
  border-radius: 4px;
  border: 1px solid var(--app-accent-surface-border);
  background: var(--app-accent-surface);
  color: var(--app-blue-strong);
  font-size: 10.5px;
  font-weight: 700;
  line-height: 17px;
  white-space: nowrap;
}

.calc-row-warn-dot {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  color: var(--app-amber-strong);
}

.calc-row-edit-icon {
  flex: 0 0 auto;
  color: var(--app-muted);
  opacity: 0;
  transition: opacity 0.12s ease;
}

.calc-row-edit-trigger:hover .calc-row-edit-icon,
.calc-row-edit-trigger:focus-visible .calc-row-edit-icon,
.calc-custom-row.active .calc-row-edit-icon {
  opacity: 0.85;
}

.calc-row-meta {
  display: block;
  max-width: 100%;
  color: var(--app-muted);
  font-size: 11px;
  line-height: 1.2;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.calc-row-mult {
  font-family: var(--app-font-num);
  font-variant-numeric: tabular-nums;
  font-size: 12px;
  font-weight: 700;
  color: var(--app-text-secondary);
  white-space: nowrap;
}

.calc-row-count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 2px;
}

.calc-step-btn {
  display: inline-grid;
  place-items: center;
  width: 22px;
  height: 24px;
  padding: 0;
  border: 1px solid var(--app-radio-card-border);
  border-radius: 5px;
  background: var(--app-radio-card-bg);
  color: var(--app-text);
  font: inherit;
  font-size: 13px;
  font-weight: 700;
  line-height: 1;
  cursor: pointer;
  transition: border-color 0.12s ease, background-color 0.12s ease;
}

.calc-step-btn:hover:not(:disabled) {
  border-color: var(--app-blue);
  background: var(--app-radio-card-hover-bg);
}

.calc-step-btn:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

.calc-step-input {
  width: 34px;
  height: 24px;
  padding: 0 3px;
  border: 1px solid var(--app-radio-card-border);
  border-radius: 5px;
  background: var(--app-panel);
  color: var(--app-text);
  font-family: var(--app-font-num);
  font-variant-numeric: tabular-nums;
  font-size: 12px;
  font-weight: 700;
  text-align: center;
  -moz-appearance: textfield;
}

.calc-step-input::-webkit-outer-spin-button,
.calc-step-input::-webkit-inner-spin-button {
  -webkit-appearance: none;
  margin: 0;
}

.calc-step-input:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 0;
}

.calc-row-stun-cell {
  display: flex;
  justify-content: center;
}

.calc-row-stun {
  height: 24px;
  min-width: 48px;
  padding: 0 7px;
  border: 1px solid var(--app-radio-card-border);
  border-radius: 6px;
  background: var(--app-radio-card-bg);
  color: var(--app-muted);
  font: inherit;
  font-size: 11px;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
  transition: border-color 0.12s ease, background-color 0.12s ease, color 0.12s ease;
}

.calc-row-stun:hover {
  border-color: var(--app-radio-card-hover-border);
  color: var(--app-text);
}

.calc-row-stun.is-stunned {
  border-color: var(--app-blue);
  background: var(--app-accent-surface);
  color: var(--app-blue-strong);
}

.calc-row-actions {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: 2px;
}

.calc-row-actions :deep(.n-button) {
  width: 24px;
  height: 24px;
  padding: 0;
}

.calc-row-move-btns {
  display: none;
  align-items: center;
  gap: 2px;
}

@container calc-table (min-width: 700px) {
  .calc-custom-table-head,
  .calc-custom-row {
    grid-template-columns: 28px minmax(0, 1fr) 80px 88px 56px 108px;
  }

  .calc-row-move-btns {
    display: inline-flex;
  }
}

@container calc-table (max-width: 540px) {
  .calc-custom-table-head {
    display: none;
  }

  .calc-custom-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 8px;
    padding: 8px 10px;
  }

  .calc-row-idx {
    flex: 0 0 auto;
  }

  .calc-row-edit-trigger {
    flex: 1 1 calc(100% - 110px);
    min-width: 140px;
  }

  .calc-row-mult {
    flex: 0 0 auto;
    margin-left: auto;
  }

  .calc-row-count,
  .calc-row-stun-cell {
    flex: 0 0 auto;
  }

  .calc-row-actions {
    flex: 0 0 auto;
    margin-left: auto;
  }
}

.calc-custom-empty {
  display: grid;
  justify-items: center;
  gap: 8px;
  margin: 18px 14px;
  padding: 28px 18px;
}

.calc-custom-empty strong {
  font-size: 14px;
  color: var(--app-text);
}

.calc-custom-empty p {
  margin: 0;
  font-size: 12.5px;
  color: var(--app-muted);
}

/* 右侧单一等宽侧栏（目录 ↔ 编辑原位切换） */
.calc-custom-side-pane {
  display: flex;
  flex-direction: column;
  min-height: 0;
  min-width: 0;
  border: 1px solid var(--app-border);
  border-radius: 12px;
  background: var(--app-panel);
  overflow: hidden;
}

.calc-side-inner {
  display: flex;
  flex-direction: column;
  flex: 1 1 0;
  min-height: 0;
  min-width: 0;
}

.calc-side-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 40px;
  padding: 6px 10px;
  border-bottom: 1px solid var(--app-border);
  background: var(--app-panel);
  flex-shrink: 0;
}

.calc-side-head-main {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
}

.calc-side-title {
  font-size: 13px;
  font-weight: 800;
  color: var(--app-text);
  white-space: nowrap;
}

.calc-side-sub {
  font-size: 11.5px;
  color: var(--app-muted);
  white-space: nowrap;
}

.calc-insert-anchor-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 7px;
  border-radius: 999px;
  border: 1px solid var(--app-blue);
  background: var(--app-accent-surface);
  color: var(--app-blue-strong);
  font-size: 11px;
  font-weight: 700;
  white-space: nowrap;
}

.calc-insert-anchor-pill button {
  padding: 0 2px;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
}

.calc-side-back-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  padding: 0 8px;
  border: 1px solid var(--app-radio-card-border);
  border-radius: 6px;
  background: var(--app-radio-card-bg);
  color: var(--app-text);
  font: inherit;
  font-size: 11.5px;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
}

.calc-side-back-btn:hover {
  border-color: var(--app-blue);
  color: var(--app-blue-strong);
}

.calc-side-close-btn {
  display: inline-grid;
  place-items: center;
  width: 26px;
  height: 26px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--app-muted);
  cursor: pointer;
}

.calc-side-close-btn:hover {
  border-color: var(--app-border);
  background: var(--app-panel-muted);
  color: var(--app-text);
}

.calc-side-catalog-body,
.calc-side-skill-edit {
  display: flex;
  flex-direction: column;
  flex: 1 1 0;
  min-height: 0;
  min-width: 0;
  padding: 10px;
  gap: 8px;
  overflow: hidden;
}

.calc-side-skill-params {
  display: grid;
  gap: 7px;
  padding: 8px 10px;
  border: 1px solid var(--app-border);
  border-radius: 9px;
  background: var(--app-panel-sunken);
  flex-shrink: 0;
}

.calc-side-current-skill {
  display: flex;
  align-items: baseline;
  gap: 6px;
  min-width: 0;
}

.calc-side-current-label {
  flex: 0 0 auto;
  font-size: 11px;
  font-weight: 700;
  color: var(--app-muted);
}

.calc-side-current-skill strong {
  flex: 1 1 auto;
  min-width: 0;
  font-size: 12.5px;
  font-weight: 750;
  color: var(--app-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.calc-side-current-mult {
  flex: 0 0 auto;
  font-family: var(--app-font-num);
  font-size: 12px;
  font-weight: 750;
  color: var(--app-blue-strong);
}

.calc-side-skill-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
}

.calc-side-inline-field {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  font-weight: 700;
  color: var(--app-muted);
}

.calc-side-inline-field :deep(.n-select) {
  width: 124px;
}

.calc-side-inline-field :deep(.n-input-number) {
  width: 112px;
}

.calc-catalog-fallback {
  display: grid;
  justify-items: center;
  gap: 10px;
  padding: 24px 14px;
  text-align: center;
  color: var(--app-muted);
  font-size: 12.5px;
}

.calc-editor-body--compact {
  padding: 10px 12px 14px;
  gap: 10px;
}

.calculation-settlement-selector--side {
  grid-template-columns: minmax(0, 1fr);
  gap: 6px;
}

.calculation-settlement-selector--side :deep(.n-radio-button) {
  min-width: 92px;
  height: 32px;
  padding: 0 10px;
  font-size: 12px;
}

.calc-fields-grid--side {
  --ui-field-min: 116px;
  gap: 8px 10px;
}

.calc-formula-details {
  border: 1px solid var(--app-border);
  border-radius: 9px;
  background: var(--app-panel-sunken);
  overflow: hidden;
}

.calc-formula-details > summary {
  padding: 8px 11px;
  font-size: 12px;
  font-weight: 700;
  color: var(--app-blue-strong);
  cursor: pointer;
  user-select: none;
}

.calc-formula-details[open] > summary {
  border-bottom: 1px solid var(--app-border);
}

.calc-formula-details .disorder-explanation {
  border: 0;
  border-radius: 0;
  background: transparent;
  padding: 10px 12px;
}

/* 单技能模式复用中文分组目录 */
.calc-single-skill-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 14px;
}

.calc-single-skill-title-wrap {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex: 1 1 220px;
}

.calc-single-skill-title-wrap .panel-title {
  flex: 0 1 auto;
}

.calc-single-skill-inline-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 14px;
  flex: 0 1 auto;
}

.calc-single-inline-field {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 700;
  color: var(--app-muted);
}

.calc-single-inline-field :deep(.n-input-number) {
  width: 96px;
}

.calc-single-inline-field :deep(.n-select) {
  width: 118px;
}

.calc-single-inline-mult .calculation-readonly-value {
  min-height: 28px;
  color: var(--app-blue-strong);
}

.calc-single-skill-catalog-body {
  display: flex;
  flex-direction: column;
  flex: 1 1 0;
  min-height: 0;
  padding: 10px 14px 12px;
  overflow: hidden;
}

/* 浮层菜单：异常 / 预设组合预览 / 行更多操作 */
.calc-popover-menu {
  position: fixed;
  z-index: 2600;
  max-height: min(380px, calc(100dvh - 32px));
  overflow-y: auto;
  padding: 6px;
  border: 1px solid var(--app-radio-card-border);
  border-radius: 11px;
  background: var(--app-panel);
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.24);
}

.calc-anomaly-menu {
  display: grid;
  gap: 4px;
}

.calc-popover-item {
  display: grid;
  gap: 2px;
  width: 100%;
  padding: 7px 10px;
  border: 1px solid transparent;
  border-radius: 8px;
  background: transparent;
  color: var(--app-text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.calc-popover-item:hover {
  border-color: var(--app-radio-card-hover-border);
  background: var(--app-radio-card-hover-bg);
}

.calc-popover-item strong {
  font-size: 12.5px;
  font-weight: 750;
}

.calc-popover-item small {
  font-size: 11px;
  color: var(--app-muted);
}

.calc-preset-menu-list {
  display: grid;
  gap: 6px;
}

.calc-preset-card {
  display: grid;
  gap: 6px;
  padding: 8px 9px;
  border: 1px solid var(--app-radio-card-border);
  border-radius: 9px;
  background: var(--app-radio-card-bg);
}

.calc-preset-card-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}

.calc-preset-card-info {
  display: grid;
  gap: 3px;
  min-width: 0;
}

.calc-preset-card-info strong {
  font-size: 12.5px;
  font-weight: 750;
  color: var(--app-text);
  line-height: 1.3;
}

.calc-preset-card-meta {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  color: var(--app-muted);
}

.calc-preset-stun-tag {
  padding: 0 5px;
  border-radius: 4px;
  background: var(--app-accent-surface);
  color: var(--app-blue-strong);
  font-weight: 700;
}

.calc-preset-stun-tag.is-non-stunned {
  background: var(--app-panel-sunken);
  color: var(--app-text-secondary);
}

.calc-preset-card-actions {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.calc-preset-preview-btn,
.calc-preset-add-btn {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  height: 24px;
  padding: 0 7px;
  border: 1px solid var(--app-radio-card-border);
  border-radius: 6px;
  background: var(--app-panel);
  color: var(--app-text-secondary);
  font: inherit;
  font-size: 11px;
  font-weight: 700;
  cursor: pointer;
}

.calc-preset-preview-btn:hover {
  border-color: var(--app-radio-card-hover-border);
  color: var(--app-text);
}

.calc-preset-add-btn {
  border-color: var(--app-blue);
  background: var(--app-blue);
  color: var(--app-accent-on);
}

.calc-preset-detail-list {
  display: grid;
  gap: 3px;
  margin: 0;
  padding: 6px 8px;
  list-style: none;
  border-radius: 7px;
  background: var(--app-panel-sunken);
  font-size: 11.5px;
}

.calc-preset-detail-list li {
  display: grid;
  grid-template-columns: 24px minmax(0, 1fr) auto;
  gap: 6px;
  align-items: center;
}

.calc-preset-detail-idx {
  color: var(--app-muted);
  font-family: var(--app-font-num);
  font-size: 10.5px;
}

.calc-preset-detail-name {
  color: var(--app-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.calc-preset-detail-count {
  color: var(--app-muted);
  font-family: var(--app-font-num);
  font-weight: 700;
}

.calc-row-more-menu {
  width: 152px;
  display: grid;
  gap: 2px;
}

.calc-row-menu-item {
  display: flex;
  align-items: center;
  gap: 7px;
  width: 100%;
  height: 28px;
  padding: 0 9px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--app-text);
  font: inherit;
  font-size: 12px;
  font-weight: 650;
  text-align: left;
  cursor: pointer;
}

.calc-row-menu-item:hover:not(:disabled) {
  background: var(--app-radio-card-hover-bg);
}

.calc-row-menu-item:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

.calc-row-menu-item--danger {
  color: var(--app-red-strong);
}

.calc-row-menu-item--danger:hover:not(:disabled) {
  background: var(--app-red-soft);
}

.calc-default-inspector-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding-top: 10px;
  border-top: 1px solid var(--app-border);
}

.calc-default-inspector-head strong {
  font-size: 13.5px;
  font-weight: 800;
  color: var(--app-text);
}

.calc-rotation-idx {
  font-family: var(--app-font-num);
  font-size: 11.5px;
  font-weight: 750;
  color: var(--app-muted);
}

.calc-rotation-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.calc-rotation-mult,
.calc-rotation-count {
  font-family: var(--app-font-num);
  font-variant-numeric: tabular-nums;
  font-size: 12px;
  font-weight: 700;
  color: var(--app-text-secondary);
  white-space: nowrap;
}

.calc-rotation-stun {
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--app-panel-sunken);
  color: var(--app-muted);
  font-size: 11px;
  font-weight: 650;
  white-space: nowrap;
}

.calc-rotation-stun.is-stunned {
  background: var(--app-blue-soft);
  color: var(--app-blue-strong);
}

.calc-footer-alert {
  color: var(--app-red-strong);
  font-size: 12.5px;
  font-weight: 650;
}

.calc-footer-actions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin-left: auto;
}

.metric-title {
  display: block;
  margin: 0 0 4px;
  color: var(--app-muted);
  font-size: 12px;
  font-weight: 650;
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

.calculation-event-empty {
  margin: 10px;
  padding: 18px 12px;
  border: 1px dashed var(--app-border);
  border-radius: var(--app-radius);
  color: var(--app-muted);
  text-align: center;
}

@media (max-width: 860px), (max-height: 620px) {
  .calculation-modal-body.calc-modal-body {
    overflow-y: auto;
    overflow-x: hidden;
    overscroll-behavior: contain;
  }

  .calc-split,
  .calc-custom-shell {
    display: flex;
    flex-direction: column;
    flex: 0 0 auto;
    overflow: visible;
    gap: 10px;
  }

  .calc-rail,
  .calc-detail-pane,
  .calc-editor-card,
  .calc-custom-table-pane,
  .calc-custom-side-pane,
  .calc-side-inner,
  .calc-side-catalog-body,
  .calc-side-skill-edit,
  .calc-single-skill-catalog-body {
    flex: 0 0 auto;
    overflow: visible;
  }

  .calc-rail-scroll,
  .calc-editor-scroll {
    flex: none;
  }

  .calc-custom-side-pane :deep(.skill-catalog),
  .calc-single-skill-catalog-body :deep(.skill-catalog),
  .calc-custom-side-pane :deep(.skill-catalog-scroll),
  .calc-single-skill-catalog-body :deep(.skill-catalog-scroll) {
    flex: 0 0 auto;
    height: auto;
    min-height: auto;
    overflow: visible;
  }

  .calc-rail-scroll :deep(.calc-pane-scrollbar),
  .calc-editor-scroll :deep(.calc-pane-scrollbar),
  .calc-custom-side-pane :deep(.skill-catalog-scrollbar),
  .calc-single-skill-catalog-body :deep(.skill-catalog-scrollbar) {
    display: block;
    flex: none;
    height: auto;
    overflow: visible;
  }

  .calc-rail-scroll :deep(.calc-pane-scrollbar > .n-scrollbar-container),
  .calc-editor-scroll :deep(.calc-pane-scrollbar > .n-scrollbar-container),
  .calc-custom-side-pane :deep(.skill-catalog-scrollbar > .n-scrollbar-container),
  .calc-single-skill-catalog-body :deep(.skill-catalog-scrollbar > .n-scrollbar-container) {
    height: auto !important;
    max-height: none !important;
    overflow: visible !important;
  }

  .calc-rail-scroll :deep(.calc-pane-scrollbar > .n-scrollbar-rail),
  .calc-editor-scroll :deep(.calc-pane-scrollbar > .n-scrollbar-rail),
  .calc-custom-side-pane :deep(.skill-catalog-scrollbar > .n-scrollbar-rail),
  .calc-single-skill-catalog-body :deep(.skill-catalog-scrollbar > .n-scrollbar-rail) {
    display: none;
  }
}

@container ui-layout (max-width: 820px) {
  .calc-mode-bar {
    flex-direction: column;
    align-items: stretch;
    gap: 6px;
    padding: 0;
  }

  .calc-mode-bar-label {
    flex: none;
  }

  .calc-mode-tabs {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }

  .calc-mode-tab {
    min-height: 48px;
    padding: 7px 10px;
  }

  .calc-split {
    display: flex;
    flex-direction: column;
    flex: 0 0 auto;
    overflow: visible;
    gap: 10px;
  }

  .calc-default-table-head {
    display: none;
  }

  .calc-default-table .calc-default-row.calculation-event-select {
    grid-template-columns: 30px minmax(0, 1fr) auto auto;
    gap: 4px 8px;
    padding: 8px 10px;
  }

  .calc-default-cat,
  .calc-default-crit,
  .calc-default-table .calc-rotation-stun {
    display: none;
  }

  .calc-rail,
  .calc-detail-pane,
  .calc-editor-card {
    flex: 0 0 auto;
    overflow: visible;
  }

  .calc-rail-scroll,
  .calc-editor-scroll {
    flex: none;
  }

  .calc-rail-scroll :deep(.calc-pane-scrollbar),
  .calc-editor-scroll :deep(.calc-pane-scrollbar) {
    display: block;
    flex: none;
    height: auto;
    overflow: visible;
  }

  .calc-rail-scroll :deep(.calc-pane-scrollbar > .n-scrollbar-container),
  .calc-editor-scroll :deep(.calc-pane-scrollbar > .n-scrollbar-container) {
    height: auto !important;
    max-height: none !important;
    overflow: visible !important;
  }

  .calc-rail-scroll :deep(.calc-pane-scrollbar > .n-scrollbar-rail),
  .calc-editor-scroll :deep(.calc-pane-scrollbar > .n-scrollbar-rail) {
    display: none;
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

<style>
.calculation-modal.calculation-config-modal.n-card {
  height: min(880px, calc(100vh - 32px));
  height: min(880px, calc(100dvh - 32px));
}
</style>
