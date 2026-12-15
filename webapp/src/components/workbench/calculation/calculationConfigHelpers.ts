import type { SkillCatalogPickPayload } from "@/components/SkillCatalogPanel.vue"
import { formatPercent, labelOf, skillRowLabel } from "@/utils/format"
import { damageSkillRowsWithGeneratedTotals } from "@core/skillMultiplierCandidates.js"
import { isLuminescenceSettlement } from "@core/luminescence.js"

export const critModeOptions = [
  { label: "期望", value: "expected" },
  { label: "暴击", value: "crit" },
  { label: "非暴击", value: "nonCrit" },
]

export const sharpCritModeOptions = [
  { label: "期望", value: "expected" },
  { label: "不触发锐暴", value: "nonCrit" },
  { label: "一次锐暴", value: "sharpCrit" },
  { label: "二次锐暴", value: "lacerationCrit" },
]

export const disorderTypeOptions = [
  { label: "普通紊乱", value: "normal" },
  { label: "极性紊乱", value: "polarized" },
]

export const anomalyVariantOptions = [
  { label: "普通异常", value: "normal" },
  { label: "极性强击", value: "polarizedAssault" },
]

export type SettlementOption = { label: string, value: string, disabled?: boolean, title?: string }

export const ATTRIBUTE_EFFECT_BY_ELEMENT: Record<string, string> = {
  physical: "assault",
  fire: "burn",
  ice: "shatter",
  electric: "shock",
  ether: "corruption",
  wind: "wind_corrosion",
}

export const DISORDER_EFFECT_BY_ELEMENT: Record<string, string> = {
  physical: "flinch",
  fire: "burn",
  ice: "frozen",
  electric: "shock",
  ether: "corruption",
}

export const ARIA_RELEASE_CORE_DESCRIPTION = "爱芮的第三段[普通攻击：绝对音准]重击命中处于以太异常状态、电属性异常状态、火属性异常状态、物理属性异常状态、冰属性异常状态的目标时，触发一次[异放]：额外结算一次属性异常伤害，相对于原属性异常伤害的比例为每10点初始异常掌控27.5%/14.3%/35.7%/2.5%/3.6%，当目标处于失衡状态下时，该伤害比例额外提升50%。"

export function explicitNonNegativeMultiplier(raw: unknown) {
  if (raw !== undefined && raw !== null && raw !== "") {
    const explicit = Number(raw)
    if (Number.isFinite(explicit) && explicit >= 0) {
      return explicit
    }
  }
  return null
}

export function conciseSkillRowLabel(row: any): string {
  const raw = skillRowLabel(row).trim()
  if (!raw || raw === "伤害倍率") return ""
  return raw.replace(/伤害倍率$/, "") || raw
}

export function skillGroupStunSummary(group: any): { state: "stunned" | "nonStunned" | "mixed", defaultStunned: boolean, label: string } {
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

export function isComplexDefaultEvent(event: any): boolean {
  if (!event || isLuminescenceSettlement(event)) return false
  return event.kind === "anomaly" || event.kind === "disorder" || event.kind === "skillGroup"
}

export function releaseTraceNode(trace: any, predicate: (value: any) => boolean): any | null {
  if (!trace) return null
  if (predicate(trace)) return trace
  for (const child of trace.children ?? []) {
    const match = releaseTraceNode(child, predicate)
    if (match) return match
  }
  return null
}

export function formatReleaseValue(value: unknown) {
  const numeric = Number(value)
  if (!Number.isFinite(numeric)) return "-"
  return numeric.toLocaleString("zh-CN", { maximumFractionDigits: 6, useGrouping: false })
}

export function skillGroupLabel(group: any) {
  return labelOf(group) || group?.id || "技能组"
}

export function skillGroupEventCount(group: any) {
  return Array.isArray(group?.events) ? group.events.length : 0
}

export function eventCount(event: any) {
  const count = Number(event?.count ?? 1)
  return Number.isFinite(count) ? count : 1
}

export function eventStunLabel(event: any) {
  return event?.stunned === false ? "未失衡" : "失衡"
}

export function eventStunValue(event: any) {
  return event?.stunned !== false
}

export function critOptionsForEvent(event: any) {
  return event?.kind === "sharp" ? sharpCritModeOptions : critModeOptions
}

export function normalizeEventCountRange(value: any) {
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

export function normalizedCountForRange(value: unknown, range: any) {
  const numeric = Number(value)
  const fallback = range?.default ?? 1
  const count = Number.isFinite(numeric) ? numeric : fallback
  if (!range) return Math.max(0, count)
  return Math.max(range.min, range.max === null ? count : Math.min(range.max, count))
}

export function skillRows(category: any, move: any) {
  return damageSkillRowsWithGeneratedTotals(category ?? {}, move ?? {})
}

export function isDirectSkillEvent(event: any) {
  return event?.kind === "direct" || event?.kind === "sheer" || event?.kind === "sharp"
}

export function stripLegacySharpFields(event: any) {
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

export function aggregateModifierSources(modifiers: Array<{ sourceLabel: string, value: number }>) {
  const totals = new Map<string, number>()
  for (const modifier of modifiers) {
    totals.set(modifier.sourceLabel, (totals.get(modifier.sourceLabel) ?? 0) + modifier.value)
  }
  return [...totals].map(([sourceLabel, value]) => ({ sourceLabel, value }))
}

export function polarizedDisorderSkillValue(event: any) {
  const ref = event?.additionalProficiencySkillRef
  return ref?.categoryId && ref?.moveId && ref?.rowId ? `${ref.categoryId}:${ref.moveId}:${ref.rowId}` : null
}

export function formatDisorderSeconds(value: unknown) {
  return Number(value).toFixed(1)
}

export function formatDisorderMultiplier(value: unknown) {
  return formatPercent(value, 3)
}

export function disorderTickFormula(breakdown: any) {
  const remaining = formatDisorderSeconds(breakdown.remaining)
  if (Math.abs(breakdown.tickIntervalSeconds - 1) < 1e-9) {
    return `floor(T) = floor(${remaining}) = ${breakdown.tickCount} 段`
  }
  const interval = formatDisorderSeconds(breakdown.tickIntervalSeconds)
  return `floor(T / ${interval}) = floor(${remaining} / ${interval}) = ${breakdown.tickCount} 段`
}

export function optionLabel(options: Array<{ label: string, value: string }>, value: unknown, fallback = "未配置") {
  const option = options.find(item => String(item.value) === String(value ?? ""))
  return option?.label || fallback
}

export function selectedAnomalyEffectId(event: any) {
  return String(event?.anomalyEffect ?? "")
}

export function selectedDisorderEffectId(event: any) {
  return String(event?.anomalyEffect ?? event?.previousAnomalyEffect ?? "")
}

export function selectedTurbulenceEffectId(event: any) {
  return String(event?.anomalyEffect ?? "")
}

export function luminescenceFieldsToClear() {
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

export function releaseSnapshotTime(snapshot: any) {
  if (!snapshot?.capturedAt) return "当前面板实时读取"
  const date = new Date(snapshot.capturedAt)
  return Number.isNaN(date.getTime()) ? "已冻结" : date.toLocaleString("zh-CN", { hour12: false })
}

export function computePopoverPosition(triggerEl: HTMLElement | null, panelWidth: number, estimatedHeight = 280) {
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

export interface CalculationConfigPanelContext {
  skillCatalog: any
  skillLevels: Record<string, any>
  meta: any
  agent?: any
  cinemaLevel?: number
  releaseContext?: {
    inCombatPanel?: any
    outOfCombatPanel?: any
    outOfCombatBaseAtk?: number
    coreSkillLevel?: string | number
    luminescenceDamageMultiplier?: number
    teamAnomalyDamageMultiplier?: number
  }
  draft: any
  forkNoticeVisible: boolean
  customRightPane: "closed" | "catalog" | "edit"
  customEditReturnPane: "closed" | "catalog"
  insertAnchorEventId: string | null
  insertAnchorIndex: number
  headerMenuOpen: "" | "anomaly" | "preset"
  headerMenuPos: { top: number, left: number, width: number }
  expandedPresetIds: string[]
  rowMenuEventId: string | null
  rowMenuPos: { top: number, left: number }
  calcOverlayPortalRef: HTMLElement | null
  anomalyBtnRef: HTMLElement | null
  presetBtnRef: HTMLElement | null
  canSideBySide: boolean
  isSinglePaneRightActive: boolean
  customAddSkillLabel: string
  isAdminDefaultMode: boolean
  isSingleSkillCatalogMode: boolean
  primarySkillEventKind: string
  adminCalculationConfig: any
  skillGroups: any[]
  hasSkillGroups: boolean
  skillGroupOptions: Array<{ label: string, value: string }>
  releaseProfiles: any[]
  releaseSourceLocked: boolean
  releaseSourceReadOnly: boolean
  releaseProfileOptions: Array<{ label: string, value: string }>
  isVelinaRelease: boolean
  velinaReleaseSourceOptions: Array<{ label: string, value: string }>
  anomalySettlementOptions: SettlementOption[]
  releaseSourceOptions: Array<{ label: string, value: string }>
  selectedEvent: any
  skillCategoryOptions: Array<{ label: string, value: string }>
  luminescencePreviewMultipliers: { luminescenceDamageMultiplier: number, teamAnomalyDamageMultiplier: number }
  customAnomalyAddOptions: Array<{ value: string, label: string, desc: string }>
  selectedDefaultHasExtraDetail: boolean
  selectedReleaseBreakdown: any
  polarizedDisorderSkillOptions: Array<{ value: string, label: string, ref: any }>
  selectedDisorderBreakdown: any
  selectedTurbulenceBreakdown: any
  rotationOverview: {
    totalEvents: number
    totalHits: number
    stunnedCount: number
    nonStunnedCount: number
    kindBreakdown: string
  }
  eventWarnings: string[]
  setAnomalyBtnRef: (el: any) => void
  setPresetBtnRef: (el: any) => void
  setSkillCatalogRef: (el: any) => void
  closeFloatingMenus: () => void
  agentLabel: (agentId: string) => string
  eventTitle: (event: any) => string
  eventListTitle: (event: any) => string
  customEventDetailMeta: (event: any) => string
  nonDefaultCritTag: (event: any) => string
  eventCategoryCellLabel: (event: any) => string
  eventCritCellLabel: (event: any) => string
  updateReleaseProfile: (profileId: string) => void
  eventMultiplierText: (event: any) => string
  selectedSkillGroup: (event?: any) => any
  skillGroupChildEvents: (group?: any) => any[]
  anomalyCritModeAvailable: (event: any) => boolean
  skillGroupChildTotalCount: (childEvent: any, groupEvent?: any) => number
  skillGroupChildTitle: (childEvent: any) => string
  selectedEventCountLimits: (event?: any) => { min: number, max: number | null, step: number }
  updateSelectedSkillGroup: (groupId: string) => void
  selectEvent: (eventId: string) => void
  isEventActive: (event: any) => boolean
  disorderElapsedStep: (event: any) => number
  disorderElapsedPrecision: (event: any) => number
  selectedSkillGroupLabel: (event: any) => string
  turbulenceElapsedStep: (event: any) => number
  turbulenceElapsedPrecision: (event: any) => number
  turbulencePreviewText: (event: any) => string
  anomalyOptionsFor: (event: any) => Array<{ label: string, value: string }>
  disorderOptionsFor: (event: any) => Array<{ label: string, value: string }>
  turbulenceOptionsFor: (event: any) => Array<{ label: string, value: string }>
  selectedAnomalyEffectValue: (event: any) => string
  selectedDisorderEffectValue: (event: any) => string
  selectedAnomalyEffectLabel: (event: any) => string
  selectedDisorderEffectLabel: (event: any) => string
  updateTurbulenceEffect: (anomalyEffect: string) => void
  selectedTurbulenceEffectValue: (event: any) => string
  selectedTurbulenceEffectLabel: (event: any) => string
  setEventCountById: (event: any, value: unknown) => void
  stepEventCount: (event: any, delta: -1 | 1) => void
  toggleEventStun: (event: any) => void
  updateSelectedEvent: (patch: any, options?: { clearLabel?: boolean }) => void
  updateSelectedEventCount: (value: unknown) => void
  addSkillFromCatalog: (payload: SkillCatalogPickPayload) => void
  addAnomalyBySettlement: (settlementType: string) => void
  addPresetSkillGroup: (groupId: string) => void
  openAddSkillCatalog: () => void
  openEditEvent: (eventId: string) => void
  closeCustomRightPane: () => void
  setInsertAfterEvent: (eventId: string) => void
  toggleHeaderMenu: (kind: "anomaly" | "preset", triggerEl: HTMLElement | null) => void
  togglePresetPreview: (groupId: string) => void
  toggleRowActionMenu: (eventId: string, mouseEvent: MouseEvent) => void
  addEvent: (kind: string) => void
  moveEvent: (eventId: string, delta: -1 | 1) => void
  setAllEventsStunned: (stunned: boolean) => void
  forkDefaultToCustom: () => void
  duplicateEvent: (eventId?: string) => void
  removeEvent: (eventId?: string) => void
  warningsForEvent: (event: any) => string[]
  applySkill: (value: any) => void
  updateAnomalySettlementType: (value: string) => void
  updateReleaseSourceAgent: (agentId: string) => void
  refreshReleaseSourceSnapshot: () => void
  updateDisorderEffect: (effectId: string) => void
  updateDisorderType: (value: string) => void
  updatePolarizedRatioPct: (value: number | null) => void
  updatePolarizedDisorderSkill: (value: string | null) => void
  updateAdditionalProficiencyMultiplierPct: (value: number | null) => void
  updateElapsedSeconds: (value: unknown) => void
}
