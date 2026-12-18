<script setup lang="ts">
import { computed, h, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue"
import { NSelect, NTooltip } from "naive-ui"
import { ArrowUpRight, ChevronLeft, ChevronRight, Info, Layers, X } from "lucide-vue-next"
import DamageWhiteBoxDetailsModal from "@/components/DamageWhiteBoxDetailsModal.vue"
import { useWhiteBoxSourcePopover } from "@/composables/useWhiteBoxSourcePopover"
import {
  damageEventKindLabel,
  damageEventSubjectLabel,
  damageEventTitle,
  formatNumber,
} from "@/utils/format"

const props = defineProps<{
  damage: any
  meta?: any
  skillCatalog?: any
  /** 当前角色上下文标识：切换角色时自动关闭已固定浮窗 */
  contextKey?: string
}>()

interface WhiteboxDisplayEntry {
  row: any
  index: number
  key: string
  mergedChildren: any[]
}

const rootRef = ref<HTMLElement | null>(null)
const popoverRef = ref<HTMLElement | null>(null)
const selectedEventId = ref<string | null>(null)
const lastPropsSelectedEventId = ref<string | null>(null)
const showDetails = ref(false)
const detailsInitialRowKey = ref<string | null>(null)
const viewportWidth = ref(typeof window !== "undefined" ? window.innerWidth : 1580)
const popoverPos = ref<{ left: number, top: number, width: number }>({ left: 16, top: 120, width: 396 })
const sourcePopover = useWhiteBoxSourcePopover()

const isDesktopThreeCol = computed(() => viewportWidth.value > 1280)

const events = computed<any[]>(() => (Array.isArray(props.damage?.events) ? props.damage.events : [])
  .filter((event: any) => event?.kind !== "skillGroup"))
const selectedEventIndex = computed(() => {
  const selectedId = selectedEventId.value ?? String(props.damage?.selectedEventId ?? "")
  const idx = events.value.findIndex(event => String(event?.id ?? "") === selectedId)
  return idx >= 0 ? idx : 0
})
const selectedEvent = computed(() => events.value[selectedEventIndex.value] ?? null)
const selectedRows = computed<any[]>(() => selectedEvent.value?.whiteBoxRows ?? props.damage?.whiteBoxRows ?? [])
const totalDamage = computed(() => props.damage?.totalFinalDamage ?? props.damage?.finalDamage)
const hasMultipleEvents = computed(() => events.value.length > 1)

function isLuminescenceScoreKind(value: unknown): boolean {
  return ["luminescenceTeamScore", "luminescenceScore"].includes(String(value ?? ""))
}

const isLuminescenceScore = computed(() => isLuminescenceScoreKind(selectedEvent.value?.objectiveKind ?? props.damage?.objectiveKind))

interface EventDisplayMeta {
  index: number
  id: string
  shortTitle: string
  fullTitle: string
  valueText: string
  shareText: string
}

const eventDisplayMetaList = computed<EventDisplayMeta[]>(() => {
  const list = events.value
  const rawEntries = list.map((event, index) => {
    const base = baseEventTitle(event)
    const count = Number(event?.count ?? 1)
    const isTurbulence = event?.input?.settlementType === "turbulence"
    const isPolarized = event?.input?.disorderType === "polarized"
    const stunned = event?.input?.stunned
    return { event, index, base, count, isTurbulence, isPolarized, stunned }
  })

  // 检测同名事件（如柏妮思 2 个余烬/灼烧紊乱、月城柳 3 个感电紊乱、希格莉德 2 个敛枪式第三段），按极性/失衡状态自动补区分标
  const groupByBase = new Map<string, typeof rawEntries>()
  for (const item of rawEntries) {
    const arr = groupByBase.get(item.base) ?? []
    arr.push(item)
    groupByBase.set(item.base, arr)
  }

  return rawEntries.map(item => {
    const peers = groupByBase.get(item.base) ?? [item]
    let title = item.base
    if (peers.length > 1) {
      const hasMixedPolarity = peers.some(p => p.isPolarized) && peers.some(p => !p.isPolarized)
      if (hasMixedPolarity && item.isPolarized) {
        title = `${title}（极性）`
      }
      const hasStunned = peers.some(p => p.stunned === true)
      const hasUnstunned = peers.some(p => p.stunned === false)
      if (hasStunned && hasUnstunned && typeof item.stunned === "boolean") {
        title = `${title} · ${item.stunned ? "失衡" : "非失衡"}`
      }
    }
    const countSuffix = !item.isTurbulence && Number.isFinite(item.count) && item.count !== 1 ? ` ×${item.count}` : ""
    const shortTitle = `${title}${countSuffix}`
    const valueText = eventValue(item.event?.finalDamage ?? 0, item.event)
    const shareText = eventShareText(item.event)
    const fullTitle = list.length > 1
      ? `#${item.index + 1} ${shortTitle} · ${valueText}${shareText ? ` (${shareText})` : ""}`
      : `${shortTitle} | ${valueText}`
    return {
      index: item.index,
      id: String(item.event?.id ?? ""),
      shortTitle,
      fullTitle,
      valueText,
      shareText,
    }
  })
})

const eventOptions = computed(() => eventDisplayMetaList.value.map(meta => ({
  label: meta.shortTitle,
  value: meta.id,
  menuIndex: meta.index + 1,
  valueText: meta.valueText,
  shareText: meta.shareText,
})))

const detailsEventOptions = computed(() => eventDisplayMetaList.value.map(meta => ({
  label: meta.fullTitle,
  value: meta.id,
})))

function renderEventSelectLabel(option: any) {
  return h("span", { class: "wb-event-opt" }, [
    option.menuIndex ? h("span", { class: "wb-event-opt-idx num" }, `#${option.menuIndex}`) : null,
    h("span", { class: "wb-event-opt-title" }, String(option.label ?? "")),
    option.valueText
      ? h("span", { class: "wb-event-opt-meta num" }, option.shareText ? `${option.valueText} (${option.shareText})` : option.valueText)
      : null,
  ])
}

const selectedVariantItems = computed(() => eventVariantItems(selectedEvent.value))
const activeVariantKey = computed(() => selectedVariantKey(selectedEvent.value))
const selectedModeLabel = computed(() => {
  const key = activeVariantKey.value
  if (selectedEvent.value?.kind === "sharp") {
    return ({ expected: "期望", nonCrit: "不触发锐暴", sharpCrit: "一次锐暴", lacerationCrit: "二次锐暴" } as Record<string, string>)[key] ?? "期望"
  }
  return ({ expected: "期望", crit: "暴击", nonCrit: "非暴击" } as Record<string, string>)[key] ?? "期望"
})
const isGuaranteedCritActive = computed(() => {
  const ev = selectedEvent.value
  if (!ev || ev.kind === "sharp") return false
  const rate = resolveEventCritRate(ev)
  return rate !== null && rate >= 1 && activeVariantKey.value === "expected"
})
const counterfactualVariantItems = computed(() => buildCounterfactualVariants(selectedEvent.value, selectedVariantItems.value, activeVariantKey.value))
const isThreeColCounterfactual = computed(() => counterfactualVariantItems.value.length === 3)
const detailModeLabel = computed(() => (selectedVariantItems.value.length ? selectedModeLabel.value : ""))
const currentEventMeta = computed(() => eventDisplayMetaList.value[selectedEventIndex.value] ?? null)
const currentEventTitle = computed(() => currentEventMeta.value?.shortTitle || (selectedEvent.value ? eventLabel(selectedEvent.value) : "单次伤害"))
const currentEventCount = computed(() => {
  const count = Number(selectedEvent.value?.count ?? 1)
  return Number.isFinite(count) && count !== 1 ? count : 1
})
const currentEventValueText = computed(() => eventValue(selectedEvent.value?.finalDamage ?? totalDamage.value ?? 0))
const currentEventShareText = computed(() => {
  if (!hasMultipleEvents.value || !selectedEvent.value) return ""
  const total = Number(totalDamage.value ?? 0)
  const current = Number(selectedEvent.value?.finalDamage ?? 0)
  if (!Number.isFinite(total) || total <= 0 || !Number.isFinite(current)) return ""
  return `${(current / total * 100).toFixed(1)}%`
})
const emberSettledShareText = computed(() => {
  const settled = Number(props.damage?.ember?.settledDamage ?? 0)
  const total = Number(totalDamage.value ?? 0)
  if (!Number.isFinite(settled) || !Number.isFinite(total) || total <= 0) return ""
  return `${(settled / total * 100).toFixed(1)}%`
})

const resultRowIndex = computed(() => {
  for (let i = selectedRows.value.length - 1; i >= 0; i -= 1) {
    if (isResultRow(selectedRows.value[i])) return i
  }
  return -1
})

function isSegmentDetailRow(row: any): boolean {
  return row?.key === "extra.segments" || String(row?.label ?? "").trim() === "分段明细"
}

function isEventCountRow(row: any): boolean {
  return row?.key === "extra.count" || String(row?.label ?? "").trim() === "事件次数"
}

function isHiddenStructuralNeutralRow(row: any, event: any): boolean {
  const numericVal = Number(row?.value)
  const isOne = Number.isFinite(numericVal) && Math.abs(numericVal - 1) < 1e-9
  if (!isOne) return false
  const hasSources = sourceCountFor(row) > 0
  // 浸染乘区仅在少数带浸染机制的队伍中触发，=1 且无来源时收进详情不占主网格
  if ((row?.key === "extra.imbuement" || String(row?.label ?? "").trim() === "浸染乘区") && !hasSources) {
    return true
  }
  // 贯穿伤害天生忽略防御、防御乘区恒为 1，主网格不重复占位（详情弹窗完整保留）
  if (event?.kind === "sheer" && (row?.key === "target.defense" || String(row?.label ?? "").trim() === "防御乘区") && !hasSources) {
    return true
  }
  return false
}

const resultAttachedRows = computed<any[]>(() => selectedRows.value
  .filter((row, index) => index !== resultRowIndex.value && (isSegmentDetailRow(row) || isEventCountRow(row))))

const hasSegmentBreakdown = computed(() => resultAttachedRows.value.some(isSegmentDetailRow))

const rawMultiplierEntries = computed<WhiteboxDisplayEntry[]>(() => selectedRows.value
  .map((row, index) => ({
    row,
    index,
    key: sourceRowKey(row, index),
    mergedChildren: [] as any[],
  }))
  .filter(entry =>
    entry.index !== resultRowIndex.value
    && !isDerivedResultRow(entry.row)
    && !isSegmentDetailRow(entry.row)
    && !isEventCountRow(entry.row)
    && !isHiddenStructuralNeutralRow(entry.row, selectedEvent.value),
  ))

const derivedEntries = computed<WhiteboxDisplayEntry[]>(() => selectedRows.value
  .map((row, index) => ({
    row,
    index,
    key: sourceRowKey(row, index),
    mergedChildren: [] as any[],
  }))
  .filter(entry => entry.index !== resultRowIndex.value && isDerivedResultRow(entry.row)))

/**
 * 展示层永久语义分层：无论乘区总数是否超过 12 项，中间推导/换算子项一律折入对应主乘区格浮窗，
 * 确保网格内每个格子均为真实叠乘因子，不与前置换算行或加法组合行混排造成“重复相乘”错觉；
 * 不改动原始 whiteBoxRows，详情弹窗始终完整保留全部原始行。
 */
const displayMultiplierEntries = computed<WhiteboxDisplayEntry[]>(() => {
  const list = rawMultiplierEntries.value.map(entry => ({ ...entry, mergedChildren: [] as any[] }))

  const foldIntoTotal = (totalMatcher: (row: any) => boolean, childMatcher: (row: any, idx: number, targetIdx: number) => boolean) => {
    const totalIdx = list.findIndex(entry => totalMatcher(entry.row))
    if (totalIdx < 0) return
    const children: any[] = []
    for (let i = list.length - 1; i >= 0; i -= 1) {
      if (i === totalIdx) continue
      if (childMatcher(list[i].row, i, totalIdx)) {
        children.unshift(list[i].row)
        list.splice(i, 1)
      }
    }
    if (children.length) {
      const target = list.find(entry => totalMatcher(entry.row))
      if (target) target.mergedChildren = [...target.mergedChildren, ...children]
    }
  }

  // 1) 贯穿力换算 -> 局内贯穿力（消除仪玄前两格重复显示同一数值）
  foldIntoTotal(
    row => /局内贯穿力|basis\.sheerForce$/i.test(`${row?.key ?? ""} ${row?.label ?? ""}`),
    row => /贯穿力换算|basis\.sheerForceBreakdown/i.test(`${row?.key ?? ""} ${row?.label ?? ""}`),
  )

  // 2) 乱流/异常增伤子项 -> 异常增伤合计（消除乱流三格同时显示 1）
  foldIntoTotal(
    row => /异常增伤合计|anomalyTotal|anomalyDmgTotal/i.test(`${row?.key ?? ""} ${row?.label ?? ""}`),
    row => /(?:异常增伤区|乱流增伤区|紊乱增伤区|bonus\.turbulenceAttribute|bonus\.turbulence|anomalyDmg$|turbulenceDmg$|disorderDmg$)/i.test(`${row?.key ?? ""} ${row?.label ?? ""}`),
  )

  // 3) 异放前置推导（原异常单次倍率 / 转换数据来源 / 异放失衡修正 / 异放公式）-> 异放最终倍率
  foldIntoTotal(
    row => /异放最终倍率|skill\.releaseMultiplier/i.test(`${row?.key ?? ""} ${row?.label ?? ""}`),
    (row, idx, targetIdx) => (
      /原异常单次倍率|skill\.originalAnomaly|转换数据来源|异放失衡倍率修正|异放公式：|extra\.releaseConversionSource|extra\.releaseStunAdjust|extra\.releaseFormula\./i.test(`${row?.key ?? ""} ${row?.label ?? ""}`)
      || (idx < targetIdx && row?.group === "extra" && !row?.summary)
    ),
  )

  // 4) 极性紊乱加法基础项（局内攻击力 × 紊乱倍率 + 极性附加伤）-> 极性基础伤
  foldIntoTotal(
    row => /极性紊乱基础伤害|basis\.polarizedBaseDamage/i.test(`${row?.key ?? ""} ${row?.label ?? ""}`),
    row => /局内攻击力|basis\.atk$|紊乱倍率|skill\.disorderMultiplier|极性紊乱附加伤害|skill\.polarizedAdditionalDamage/i.test(`${row?.key ?? ""} ${row?.label ?? ""}`),
  )

  return list
})

const resultEntry = computed<WhiteboxDisplayEntry | null>(() => {
  if (resultRowIndex.value >= 0) {
    return {
      row: selectedRows.value[resultRowIndex.value],
      index: resultRowIndex.value,
      key: sourceRowKey(selectedRows.value[resultRowIndex.value], resultRowIndex.value),
      mergedChildren: resultAttachedRows.value,
    }
  }
  if (resultAttachedRows.value.length) {
    return {
      row: {
        key: "result.finalDamage",
        group: "result",
        label: isLuminescenceScore.value ? "队伍异常评分" : "最终伤害",
        value: selectedEvent.value?.finalDamage ?? totalDamage.value ?? 0,
        displayValue: currentEventValueText.value,
      },
      index: selectedRows.value.length,
      key: "result.finalDamage",
      mergedChildren: resultAttachedRows.value,
    }
  }
  return null
})

const allDisplayEntries = computed<WhiteboxDisplayEntry[]>(() => [
  ...displayMultiplierEntries.value,
  ...(resultEntry.value ? [resultEntry.value] : []),
  ...derivedEntries.value,
])

const gridLayoutClass = computed(() => {
  const count = displayMultiplierEntries.value.length
  const compact = count > 0 && count <= 6 ? " damage-whitebox-grid--compact-rows" : ""
  if (count === 1) return `damage-whitebox-grid--n-1${compact}`
  if (count === 2 || count === 4) return `damage-whitebox-grid--cols-2${compact}`
  if (count === 5) return `damage-whitebox-grid--n-5${compact}`
  if (count === 7) return "damage-whitebox-grid--n-7"
  if (count === 8) return "damage-whitebox-grid--n-8"
  if (count === 10) return "damage-whitebox-grid--cols-4 damage-whitebox-grid--n-10"
  if (count === 11) return "damage-whitebox-grid--cols-4 damage-whitebox-grid--n-11"
  if (count >= 12) return "damage-whitebox-grid--cols-4 damage-whitebox-grid--n-12"
  return compact.trim()
})

const activePopoverEntry = computed<WhiteboxDisplayEntry | null>(() => {
  const key = sourcePopover.activeKey.value
  if (!key) return null
  return allDisplayEntries.value.find(entry => entry.key === key) ?? null
})

const isPopoverPinned = computed(() => sourcePopover.openedVia.value === "click" && Boolean(activePopoverEntry.value))
const showFloatingPopover = computed(() => isDesktopThreeCol.value && Boolean(activePopoverEntry.value))

// 切角色时重置选中事件与浮窗/详情弹窗
watch(() => props.contextKey, () => {
  selectedEventId.value = null
  lastPropsSelectedEventId.value = null
  sourcePopover.clear()
  showDetails.value = false
  detailsInitialRowKey.value = null
})

// 同角色切盘/优化刷新结果时保留当前查看的事件；若用户在循环配置中显式切换了默认选中事件则同步跟随
watch(() => props.damage, () => {
  const incomingSelectedId = props.damage?.selectedEventId !== null && props.damage?.selectedEventId !== undefined
    ? String(props.damage.selectedEventId)
    : null
  const explicitPropChanged = incomingSelectedId !== null
    && lastPropsSelectedEventId.value !== null
    && incomingSelectedId !== lastPropsSelectedEventId.value
  lastPropsSelectedEventId.value = incomingSelectedId

  const existingId = selectedEventId.value
  const keepExisting = !explicitPropChanged
    && Boolean(existingId && events.value.some(event => String(event?.id ?? "") === existingId))

  if (!keepExisting) {
    const nextId = incomingSelectedId ?? (events.value[0]?.id !== undefined ? String(events.value[0].id) : null)
    const eventChanged = String(selectedEventId.value ?? "") !== String(nextId ?? "")
    selectedEventId.value = nextId
    if (eventChanged) {
      sourcePopover.clear()
    }
  }
  if (!props.damage || !selectedRows.value.length) {
    showDetails.value = false
    detailsInitialRowKey.value = null
    sourcePopover.clear()
  }
}, { immediate: true })

// 同角色同事件改配装/词条时：若目标行仍在则原地刷新浮窗内容；若该行已消失则自动关闭
watch(allDisplayEntries, entries => {
  const activeKey = sourcePopover.activeKey.value
  if (activeKey) {
    const match = entries.find(entry => entry.key === activeKey)
    if (!match || !entryHasExpandableContent(match)) {
      sourcePopover.clear()
    } else {
      void nextTick(updatePopoverPosition)
    }
  }
})

watch(showFloatingPopover, visible => {
  if (visible) void nextTick(updatePopoverPosition)
})

function updatePopoverPosition() {
  if (typeof window === "undefined" || !rootRef.value) return
  const card = rootRef.value.closest(".workbench-card") ?? rootRef.value
  const rect = card.getBoundingClientRect()
  const width = Math.min(396, Math.max(280, window.innerWidth - 24))
  const left = Math.max(12, Math.round(rect.left - width - 12))
  const measuredH = popoverRef.value?.getBoundingClientRect().height || 0
  const maxH = Math.min(500, window.innerHeight - 28)
  const targetH = measuredH > 0 ? Math.min(measuredH, maxH) : maxH
  const idealTop = rect.bottom - targetH
  const top = Math.max(14, Math.min(Math.round(idealTop), Math.round(window.innerHeight - targetH - 14)))
  popoverPos.value = { left, top, width }
}

function handleWindowResize() {
  if (typeof window === "undefined") return
  viewportWidth.value = window.innerWidth
  if (!isDesktopThreeCol.value) {
    sourcePopover.clear()
  } else if (showFloatingPopover.value) {
    updatePopoverPosition()
  }
}

function handleWindowScroll() {
  if (showFloatingPopover.value) updatePopoverPosition()
}

function handleDocumentPointerDown(event: MouseEvent) {
  if (!isPopoverPinned.value) return
  const target = event.target
  if (!(target instanceof Node)) return
  if (popoverRef.value?.contains(target)) return
  if (rootRef.value?.contains(target)) {
    const trigger = (target as Element).closest?.("[data-whitebox-trigger], [data-testid='whitebox-open-details']")
    if (trigger) return
  }
  sourcePopover.clear()
}

onMounted(() => {
  if (typeof window === "undefined") return
  viewportWidth.value = window.innerWidth
  window.addEventListener("resize", handleWindowResize, { passive: true })
  window.addEventListener("scroll", handleWindowScroll, { passive: true, capture: true })
  document.addEventListener("mousedown", handleDocumentPointerDown)
})

onBeforeUnmount(() => {
  if (typeof window === "undefined") return
  window.removeEventListener("resize", handleWindowResize)
  window.removeEventListener("scroll", handleWindowScroll, true)
  document.removeEventListener("mousedown", handleDocumentPointerDown)
})

function damageNumber(value: unknown, digits = 3): string {
  return formatNumber(value, digits)
}

function summaryNumber(value: unknown, event: any = selectedEvent.value): string {
  const luminescence = isLuminescenceScoreKind(event?.objectiveKind ?? props.damage?.objectiveKind)
  return damageNumber(value, luminescence ? 3 : 0)
}

function eventValue(value: unknown, event: any = selectedEvent.value): string {
  const luminescence = isLuminescenceScoreKind(event?.objectiveKind ?? props.damage?.objectiveKind)
  if (!luminescence && typeof event?.displayDamage === "number" && Number.isFinite(event.displayDamage)) {
    return formatNumber(event.displayDamage, 0)
  }
  const formatted = summaryNumber(value, event)
  return luminescence ? `${formatted} ${String(event?.scoreSuffix ?? props.damage?.scoreSuffix ?? "× k")}` : formatted
}

function rowValue(row: any): string {
  const rawDisplay = row?.displayValue !== null && row?.displayValue !== undefined
    ? String(row.displayValue).trim()
    : ""
  if (rawDisplay) {
    // 面板基数类纯大数（如局内攻击力/防御力/贯穿力/极性基础伤）统一千分位与 1 位小数，与上方面板口径一致
    if (/^-?\d{4,}(\.\d+)?$/u.test(rawDisplay)) {
      const numeric = Number(rawDisplay)
      if (Number.isFinite(numeric)) {
        return formatNumber(numeric, Number.isInteger(numeric) ? 0 : 1)
      }
    }
    return rawDisplay
  }
  const numeric = Number(row?.value)
  if (Number.isFinite(numeric) && Math.abs(numeric) >= 1000) {
    return formatNumber(numeric, Number.isInteger(numeric) ? 0 : 1)
  }
  return damageNumber(row?.value, 4)
}

function rowPreciseValue(row: any): string {
  const rawDisplay = row?.displayValue !== null && row?.displayValue !== undefined
    ? String(row.displayValue).trim()
    : ""
  if (rawDisplay) {
    if (/^-?\d{4,}(\.\d+)?$/u.test(rawDisplay)) {
      const numeric = Number(rawDisplay)
      if (Number.isFinite(numeric)) {
        const frac = rawDisplay.includes(".") ? rawDisplay.split(".")[1] : ""
        return formatNumber(numeric, Math.min(5, frac.length))
      }
    }
    return rawDisplay
  }
  return rowValue(row)
}

function isNeutralMultiplierRow(row: any): boolean {
  const rawDisplay = String(row?.displayValue ?? "").trim()
  if (rawDisplay.endsWith("%")) return false
  const numeric = Number(row?.value)
  if (!Number.isFinite(numeric) || Math.abs(numeric - 1) >= 1e-9) return false
  const key = String(row?.key ?? "")
  const label = String(row?.label ?? "")
  if (/^basis\.|^skill\./u.test(key) || /攻击力|防御力|贯穿力|精通|倍率|占比|基础伤|附加伤/u.test(label)) {
    return false
  }
  return true
}

function formulaLines(row: any): string[] {
  if (Array.isArray(row?.formulaLines)) {
    return row.formulaLines.map((line: unknown) => String(line))
  }
  const formula = String(row?.formula ?? "").trim()
  return formula ? formula.split(/\r?\n/u) : []
}

function detailLines(row: any): string[] {
  return Array.isArray(row?.details) && row.details.length
    ? row.details.map((line: unknown) => String(line))
    : []
}

function rowHasExpandableContent(row: any): boolean {
  return formulaLines(row).length > 0
    || detailLines(row).length > 0
    || (Array.isArray(row?.sources) && row.sources.length > 0)
}

function entryHasExpandableContent(entry: WhiteboxDisplayEntry): boolean {
  return entry.mergedChildren.length > 0 || rowHasExpandableContent(entry.row)
}

function sourceRowKey(row: any, index: number): string {
  return String(row?.key ?? `${row?.label ?? "row"}-${index}`)
}

function isResultRow(row: any): boolean {
  if (row?.key === "result.finalDamage" || row?.group === "result") return true
  if (!row?.key && !row?.group) {
    const label = String(row?.label ?? "")
    return label === "最终伤害" || label === "队伍异常评分"
  }
  return false
}

function isDerivedResultRow(row: any): boolean {
  if (row?.key === "extra.emberDeposit") return true
  return String(row?.label ?? "").trim() === "本次积攒烬痕"
}

const TILE_SHORT_LABELS: Record<string, string> = {
  "原异常单次倍率": "原异常倍率",
  "极性紊乱附加伤害": "极性附加伤",
  "极性紊乱基础伤害": "极性基础伤",
  "属性异常增伤区": "异常增伤区",
  "锐化增伤乘区": "锐化增伤区",
  "最终伤害乘区": "最终伤乘区",
  "异放失衡倍率修正": "异放失衡修正",
  "耀变在队伍总伤害中的占比": "耀变伤害占比",
  "丹局外攻击力": "丹局外攻击",
  "丹局内异常精通": "丹异常精通",
  "队友初始攻击力": "队友初始攻",
  "转换数据来源": "转换来源",
}

function tileDisplayLabel(row: any): string {
  const full = String(row?.label ?? "").trim()
  return TILE_SHORT_LABELS[full] ?? full
}

function derivedShortLabel(row: any): string {
  const label = String(row?.label ?? "").trim()
  return label === "本次积攒烬痕" ? "积攒烬痕" : label
}

function isSettlementOnlyEvent(event: any): boolean {
  return event?.kind === "emberSettlement"
}

function derivedCompactValue(row: any): string {
  const numeric = Number(row?.value)
  if (Number.isFinite(numeric)) return formatNumber(numeric, 0)
  return rowValue(row)
}

function isRawIdentifierText(value: string): boolean {
  return /^[a-z][A-Za-z0-9_.:-]*$/u.test(value.trim())
}

function readableLabel(value: unknown): string {
  const text = String(value ?? "").trim()
  return text && !isRawIdentifierText(text) ? text : ""
}

const REDUNDANT_CATEGORY_PREFIXES = new Set([
  "普通攻击",
  "普攻",
  "特殊技",
  "连携技",
  "连携技与终结技",
  "终结技",
  "闪避",
  "支援技",
  "核心技",
])

function cleanSkillPath(text: string): string {
  const parts = text.split(" / ").map(part => part.trim()).filter(Boolean)
  if (!parts.length) return ""
  const working = [...parts]
  // 去掉与招式名重复或冗余的技能大类前缀（如 “连携技与终结技 / 终结技：xxx” -> “终结技：xxx”）
  if (working.length >= 2) {
    const first = working[0]
    const second = working[1]
    if (second.startsWith(first) || (REDUNDANT_CATEGORY_PREFIXES.has(first) && /[：:]/u.test(second))) {
      working.shift()
    }
  }
  if (working.length === 1) return working[0]
  // 清理尾段冗余 “伤害倍率” 后缀，与第 4 步弹窗保持一致
  const rowText = working[working.length - 1]
  const moveHead = working.slice(0, -1).join(" / ")
  if (rowText === "伤害倍率" || rowText === "倍率") {
    return moveHead
  }
  const compactRow = rowText.replace(/伤害倍率$/u, "").replace(/倍率$/u, "").trim()
  if (!compactRow) return moveHead
  const moveSuffix = moveHead.includes("：") ? moveHead.slice(moveHead.lastIndexOf("：") + 1).trim() : moveHead
  if (compactRow === moveSuffix || moveHead.endsWith(compactRow)) {
    return moveHead
  }
  return `${moveHead} · ${compactRow}`
}

function eventSkillLabel(event: any): string {
  const raw = readableLabel(event?.input?.skillSource?.label)
    || readableLabel(event?.skillSource?.label)
    || readableLabel(event?.label)
  return raw ? cleanSkillPath(raw) : ""
}

function eventShareText(event: any): string {
  const total = Number(totalDamage.value ?? 0)
  const current = Number(event?.finalDamage ?? 0)
  if (!Number.isFinite(total) || total <= 0 || !Number.isFinite(current)) return ""
  return `${(current / total * 100).toFixed(1)}%`
}

function baseEventTitle(event: any): string {
  if (event?.kind === "emberSettlement") return String(event.label ?? "烬灭")
  if (isLuminescenceScoreKind(event?.objectiveKind ?? props.damage?.objectiveKind)) {
    return "队伍异常评分"
  }
  if (event?.input?.settlementType === "turbulence") {
    return damageEventTitle(event.input, props.meta, props.skillCatalog)
  }
  const skillLabel = eventSkillLabel(event)
  if (skillLabel) return skillLabel
  const source = event?.input ?? event
  return `${damageEventKindLabel(source)} · ${damageEventSubjectLabel(source, props.meta, props.skillCatalog)}`
}

function eventLabel(event: any): string {
  const base = baseEventTitle(event)
  if (event?.kind === "emberSettlement"
    || isLuminescenceScoreKind(event?.objectiveKind ?? props.damage?.objectiveKind)
    || event?.input?.settlementType === "turbulence") {
    return base
  }
  const count = Number(event?.count ?? 1)
  return Number.isFinite(count) && count !== 1 ? `${base} ×${count}` : base
}

function resolveEventCritRate(event: any): number | null {
  const raw = event?.kind === "anomaly"
    ? event?.critInfo?.critRate
    : event?.kind === "sharp"
      ? (event?.sharp?.crit?.effectiveCritRate ?? event?.multipliers?.critRate ?? event?.panelSnapshot?.effectiveCritRate)
      : (event?.multipliers?.critRate ?? event?.panelSnapshot?.critRate)
  const num = Number(raw)
  return Number.isFinite(num) ? Math.max(0, num) : null
}

function formatProbPercent(prob: number): string {
  const pct = Math.max(0, Math.min(100, prob * 100))
  if (pct === 0 || pct === 100) return `${Math.round(pct)}%`
  const rounded = Number(pct.toFixed(1))
  return `${Number.isInteger(rounded) ? rounded : rounded}%`
}

interface CounterfactualVariantItem {
  key: string
  label: string
  value: number
  displayDamage: number | null
  probText: string
  isZeroProb: boolean
}

function variantDisplayNumber(item: { value: unknown, displayDamage?: number | null }, event: any = selectedEvent.value): string {
  if (!isLuminescenceScoreKind(event?.objectiveKind ?? props.damage?.objectiveKind)
    && typeof item?.displayDamage === "number"
    && Number.isFinite(item.displayDamage)) {
    return formatNumber(item.displayDamage, 0)
  }
  return summaryNumber(item?.value, event)
}

function buildCounterfactualVariants(
  event: any,
  items: Array<{ key: string, label: string, value: any, displayDamage: number | null }>,
  activeKey: string,
): CounterfactualVariantItem[] {
  if (!event || !items.length) return []
  const critRate = resolveEventCritRate(event)

  if (event.kind === "sharp") {
    const p1 = critRate !== null ? Math.min(1, Math.max(0, critRate)) : null
    const p2 = critRate !== null ? Math.min(1, Math.max(0, critRate - 1)) : null
    const probByKey: Record<string, number | null> = {
      expected: null,
      nonCrit: p1 !== null ? 1 - p1 : null,
      sharpCrit: p1 !== null && p2 !== null ? p1 * (1 - p2) : null,
      lacerationCrit: p1 !== null && p2 !== null ? p1 * p2 : null,
    }
    const shortLabels: Record<string, string> = {
      expected: "期望",
      nonCrit: "不触发",
      sharpCrit: "一次锐暴",
      lacerationCrit: "二次锐暴",
    }
    return items
      .filter(item => item.key !== activeKey)
      .map(item => {
        const prob = probByKey[item.key] ?? null
        return {
          key: item.key,
          label: shortLabels[item.key] ?? item.label,
          value: Number(item.value),
          displayDamage: item.displayDamage,
          probText: prob !== null ? formatProbPercent(prob) : "",
          isZeroProb: prob !== null && prob <= 1e-6,
        }
      })
  }

  // 直伤 / 贯穿 / 可暴击异常：排除已展示在结果条上的当前模式，并在满暴（期望=暴击）时去重合并
  const probByKey: Record<string, number | null> = {
    expected: null,
    crit: critRate !== null ? Math.min(1, Math.max(0, critRate)) : null,
    nonCrit: critRate !== null ? Math.max(0, 1 - Math.min(1, critRate)) : null,
  }
  const activeItem = items.find(item => item.key === activeKey)
  const activeRounded = activeItem ? variantDisplayNumber(activeItem, event) : ""
  const guaranteedCrit = critRate !== null && critRate >= 1

  const filtered: CounterfactualVariantItem[] = []
  for (const item of items) {
    if (item.key === activeKey) continue
    // 满暴且当前为期望：暴击数值与期望完全一致，避免重复展示
    if (guaranteedCrit && activeKey === "expected" && item.key === "crit" && variantDisplayNumber(item, event) === activeRounded) {
      continue
    }
    // 满暴且当前为暴击：期望数值与暴击完全一致
    if (guaranteedCrit && activeKey === "crit" && item.key === "expected" && variantDisplayNumber(item, event) === activeRounded) {
      continue
    }
    // 满暴且当前为非暴击：期望与暴击完全一致，合并为“暴击 (100%)”避免同值双写
    if (guaranteedCrit && activeKey === "nonCrit" && item.key === "expected") {
      const critItem = items.find(v => v.key === "crit")
      if (critItem && variantDisplayNumber(critItem, event) === variantDisplayNumber(item, event)) {
        continue
      }
    }
    const prob = probByKey[item.key] ?? null
    const cleanLabel = item.key === "nonCrit" ? "非暴击" : item.label
    filtered.push({
      key: item.key,
      label: cleanLabel,
      value: Number(item.value),
      displayDamage: item.displayDamage,
      probText: prob !== null ? formatProbPercent(prob) : "",
      isZeroProb: prob !== null && prob <= 1e-6,
    })
  }
  return filtered
}

function eventVariantItems(event: any) {
  if (!event?.damageVariants || (event.kind === "anomaly" && !event.critInfo?.available)) {
    return []
  }
  const isSingleCount = Math.abs(Number(event?.count ?? 1) - 1) <= 1e-9
  const resolveVariantDisplay = (variant: any): number | null => {
    if (typeof variant?.displayDamage === "number" && Number.isFinite(variant.displayDamage)) return variant.displayDamage
    if (isSingleCount && typeof variant?.displaySingleDamage === "number" && Number.isFinite(variant.displaySingleDamage)) return variant.displaySingleDamage
    return null
  }
  if (event.kind === "sharp") {
    return [
      ["expected", "期望"],
      ["nonCrit", "不触发锐暴"],
      ["sharpCrit", "一次锐暴"],
      ["lacerationCrit", "二次锐暴"],
    ].map(([key, label]) => ({
      key,
      label,
      value: event.damageVariants?.[key]?.finalDamage,
      displayDamage: resolveVariantDisplay(event.damageVariants?.[key]),
    })).filter(item => Number.isFinite(Number(item.value)))
  }
  return [
    ["expected", "期望"],
    ["crit", "暴击"],
    ["nonCrit", event?.kind === "anomaly" && Number(event?.critInfo?.critRate ?? 0) >= 1 ? "非暴击（对照）" : "非暴击"],
  ].map(([key, label]) => ({
    key,
    label,
    value: event.damageVariants?.[key]?.finalDamage,
    displayDamage: resolveVariantDisplay(event.damageVariants?.[key]),
  })).filter(item => Number.isFinite(Number(item.value)))
}

function selectedVariantKey(event: any): string {
  return String(event?.input?.critMode ?? event?.critInfo?.effectiveMode ?? "expected")
}

function selectEventId(value: string | number | null) {
  sourcePopover.clear()
  selectedEventId.value = value === null || value === undefined ? null : String(value)
}

function stepEvent(delta: number) {
  if (!events.value.length) return
  const nextIndex = (selectedEventIndex.value + delta + events.value.length) % events.value.length
  const nextEvent = events.value[nextIndex]
  if (nextEvent) selectEventId(String(nextEvent.id ?? ""))
}

function handleEntryHover(entry: WhiteboxDisplayEntry) {
  if (!isDesktopThreeCol.value || !entryHasExpandableContent(entry)) return
  sourcePopover.openByHover(entry.key)
  void nextTick(updatePopoverPosition)
}

function handleEntryLeave() {
  if (!isDesktopThreeCol.value) return
  sourcePopover.scheduleClose()
}

function handleEntryClick(entry: WhiteboxDisplayEntry) {
  if (!entryHasExpandableContent(entry)) return
  if (!isDesktopThreeCol.value) {
    openDetailsModal(entry.key)
    return
  }
  sourcePopover.toggleByClick(entry.key)
  void nextTick(updatePopoverPosition)
}

function openDetailsModal(initialRowKey?: string | null) {
  const targetKey = initialRowKey ?? sourcePopover.activeKey.value ?? null
  sourcePopover.clear()
  detailsInitialRowKey.value = targetKey
  showDetails.value = true
}

const HOVER_PREVIEW_SOURCE_LIMIT = 5

function visiblePopoverSourceGroups(entry: WhiteboxDisplayEntry, pinned: boolean) {
  const groups = resolvedEntrySourceGroups(entry)
  if (pinned || !groups.length) return { groups, hiddenCount: 0 }
  let remaining = HOVER_PREVIEW_SOURCE_LIMIT
  let hiddenCount = 0
  const sliced: any[] = []
  for (const group of groups) {
    const items = Array.isArray(group.items) ? group.items : []
    if (remaining <= 0) {
      hiddenCount += items.length
      continue
    }
    const take = items.slice(0, remaining)
    hiddenCount += Math.max(0, items.length - take.length)
    remaining -= take.length
    if (take.length) {
      sliced.push({ ...group, items: take })
    }
  }
  return { groups: sliced, hiddenCount }
}

function resolvedSourceGroups(row: any): any[] {
  if (Array.isArray(row?.sourceGroups) && row.sourceGroups.length) {
    return row.sourceGroups
  }
  if (!Array.isArray(row?.sources) || !row.sources.length) return []
  return [{
    key: "default",
    label: "",
    totalDisplayValue: "",
    note: "",
    items: row.sources,
  }]
}

/** 聚合主行及被语义折叠进来的子推导行来源（如贯穿力换算承载 HP/ATK 来源），保证折叠不丢任何来源追溯 */
function resolvedEntrySourceGroups(entry: WhiteboxDisplayEntry): any[] {
  const groups: any[] = [...resolvedSourceGroups(entry.row)]
  const seenKeys = new Set(groups.map(group => `${group.key ?? ""}::${group.label ?? ""}`))
  for (const child of entry.mergedChildren) {
    for (const group of resolvedSourceGroups(child)) {
      const label = group.label || String(child?.label ?? "")
      const dedupeKey = `${group.key ?? ""}::${label}`
      if (seenKeys.has(dedupeKey)) continue
      seenKeys.add(dedupeKey)
      groups.push({ ...group, label })
    }
  }
  return groups
}

function sourceCountFor(row: any): number {
  if (Array.isArray(row?.sources) && row.sources.length) return row.sources.length
  return resolvedSourceGroups(row).reduce((sum, group) => sum + (group.items?.length ?? 0), 0)
}

function entrySourceCount(entry: WhiteboxDisplayEntry): number {
  return resolvedEntrySourceGroups(entry).reduce((sum, group) => sum + (group.items?.length ?? 0), 0)
}

function formatSourcePercent(value: number): string {
  const number = Number(value) * 100
  return `${Number.isInteger(number) ? number : Number(number.toFixed(2))}%`
}

function sourceMeta(source: any): string {
  const parts: string[] = []
  const coverage = Number(source?.coverage ?? 1)
  if (Number.isFinite(coverage) && coverage !== 1) parts.push(`覆盖率 ${formatSourcePercent(coverage)}`)
  const stacks = Number(source?.stacks ?? 1)
  if (Number.isFinite(stacks) && stacks !== 1) parts.push(`层数 ×${formatNumber(stacks, 2)}`)
  const modifierAddition = Number(source?.buffModifierAddition ?? 0)
  if (Number.isFinite(modifierAddition) && modifierAddition !== 0) {
    const sign = modifierAddition > 0 ? "+" : ""
    const isPercentStat = String(source?.displayValue ?? "").includes("%")
    parts.push(`修正 ${sign}${formatNumber(modifierAddition, 2)}${isPercentStat ? "%" : ""}`)
  }
  const modifierFactor = Number(source?.buffModifierFactor ?? 1)
  if (Number.isFinite(modifierFactor) && modifierFactor !== 1) parts.push(`修正 ×${formatNumber(modifierFactor, 4)}`)
  const condition = String(source?.condition ?? "").trim()
  if (condition) parts.push(condition)
  return parts.join(" · ")
}

function categoryBadgeClass(source: any): string {
  const cat = String(source?.category ?? "")
  if (cat === "wEngine" || cat === "wEngineTeam") return "inline-source-badge--wengine"
  if (cat === "driveDisc" || cat === "driveDiscSet" || cat === "driveDiscSetTeam") return "inline-source-badge--disc"
  if (cat === "agent" || cat === "base") return "inline-source-badge--agent"
  if (cat === "teammate" || cat === "field" || cat === "boss") return "inline-source-badge--team"
  return "inline-source-badge--neutral"
}
</script>

<template>
  <div ref="rootRef" v-if="damage" class="damage-whitebox ui-layout-scope" data-layout-surface="damage-whitebox">
    <!-- 顶部事件选择（详情入口沉底至白盒底栏，释放顶栏全宽展示完整招式名） -->
    <div class="damage-whitebox-top-row damage-whitebox-current">
      <div v-if="hasMultipleEvents" class="damage-event-nav">
        <button
          type="button"
          class="damage-event-step-btn"
          aria-label="上一条伤害明细"
          @click="stepEvent(-1)"
        >
          <ChevronLeft :size="14" aria-hidden="true" />
        </button>
        <label class="damage-event-select">
          <span class="sr-only">查看事件</span>
          <NSelect
            :value="String(selectedEvent?.id ?? selectedEventId ?? '')"
            :options="eventOptions"
            :render-label="renderEventSelectLabel"
            size="small"
            filterable
            :consistent-menu-width="false"
            @update:value="selectEventId"
          />
        </label>
        <button
          type="button"
          class="damage-event-step-btn"
          aria-label="下一条伤害明细"
          @click="stepEvent(1)"
        >
          <ChevronRight :size="14" aria-hidden="true" />
        </button>
        <span class="damage-event-index num" data-testid="whitebox-event-index">{{ selectedEventIndex + 1 }}/{{ events.length }}</span>
      </div>
      <div v-else class="damage-whitebox-current-title" data-testid="whitebox-single-event-title">
        <strong :title="currentEventTitle">{{ currentEventTitle }}</strong>
      </div>
    </div>

    <!-- 自适应无空缺乘区网格（永久按语义折叠中间推导，无乘区结算事件直接展示公式推导卡） -->
    <template v-if="selectedRows.length">
      <div class="damage-whitebox-stage">
        <div v-if="displayMultiplierEntries.length" class="damage-whitebox-grid" :class="gridLayoutClass">
          <button
            v-for="entry in displayMultiplierEntries"
            :key="entry.key"
            type="button"
            class="damage-whitebox-tile"
            :class="{
              'is-active': sourcePopover.isOpen(entry.key),
              'is-expandable': entryHasExpandableContent(entry),
              'is-merged': entry.mergedChildren.length > 0,
              'is-neutral': isNeutralMultiplierRow(entry.row),
            }"
            data-testid="whitebox-multiplier-tile"
            data-whitebox-trigger
            :aria-expanded="entryHasExpandableContent(entry) ? sourcePopover.isOpen(entry.key) : undefined"
            :title="`${entry.row.label}：${rowValue(entry.row)}`"
            @mouseenter="handleEntryHover(entry)"
            @mouseleave="handleEntryLeave"
            @click="handleEntryClick(entry)"
          >
            <span class="damage-whitebox-tile-label">
              <span class="damage-whitebox-tile-name">{{ tileDisplayLabel(entry.row) }}</span>
              <Layers v-if="entry.mergedChildren.length > 0" :size="11" class="damage-whitebox-tile-info" aria-hidden="true" />
              <Info v-else-if="entryHasExpandableContent(entry)" :size="11" class="damage-whitebox-tile-info" aria-hidden="true" />
            </span>
            <b class="damage-whitebox-tile-value num">{{ rowValue(entry.row) }}</b>
          </button>
        </div>

        <button
          v-else-if="resultEntry"
          type="button"
          class="damage-whitebox-settlement-card"
          :class="{ 'is-active': sourcePopover.isOpen(resultEntry.key) }"
          data-testid="whitebox-settlement-stage"
          data-whitebox-trigger
          :aria-expanded="entryHasExpandableContent(resultEntry) ? sourcePopover.isOpen(resultEntry.key) : undefined"
          @mouseenter="handleEntryHover(resultEntry)"
          @mouseleave="handleEntryLeave"
          @click="handleEntryClick(resultEntry)"
        >
          <div class="damage-whitebox-settlement-head">
            <strong>{{ resultEntry.row.label }}</strong>
            <span class="damage-whitebox-settlement-badge">
              {{ isSettlementOnlyEvent(selectedEvent) ? "派生结算" : "结果推导" }}
            </span>
          </div>
          <div v-if="formulaLines(resultEntry.row).length" class="damage-whitebox-settlement-formula num">
            <span v-for="(line, lineIndex) in formulaLines(resultEntry.row)" :key="`sf-${lineIndex}`">{{ line }}</span>
          </div>
          <div v-if="detailLines(resultEntry.row).length" class="damage-whitebox-settlement-details">
            <span v-for="(line, detailIndex) in detailLines(resultEntry.row)" :key="`sd-${detailIndex}`">{{ line }}</span>
          </div>
          <p class="damage-whitebox-settlement-note">
            {{ isSettlementOnlyEvent(selectedEvent) ? "由前置命中积攒结算，不单独叠乘常规乘区" : "点击查看完整推导与详情" }}
          </p>
        </button>
      </div>

      <!-- 底部结果条：本事件伤害（含次数/当前模式/占比/分段标）+ 派生结果（如本次积攒烬痕）并列 -->
      <div class="damage-whitebox-result-strip" :class="{ 'has-derived': derivedEntries.length > 0 }">
        <component
          :is="resultEntry && entryHasExpandableContent(resultEntry) ? 'button' : 'div'"
          class="damage-whitebox-sum"
          :class="{ 'is-active': resultEntry && sourcePopover.isOpen(resultEntry.key) }"
          :type="resultEntry && entryHasExpandableContent(resultEntry) ? 'button' : undefined"
          data-whitebox-trigger
          :aria-expanded="resultEntry && entryHasExpandableContent(resultEntry) ? sourcePopover.isOpen(resultEntry.key) : undefined"
          @mouseenter="resultEntry && handleEntryHover(resultEntry)"
          @mouseleave="handleEntryLeave"
          @click="resultEntry && handleEntryClick(resultEntry)"
        >
          <span class="damage-whitebox-sum-label">
            <span>{{ isLuminescenceScore ? "队伍异常评分" : hasMultipleEvents ? "本事件" : "最终伤害" }}</span>
            <em v-if="currentEventCount !== 1" class="damage-whitebox-sum-count num">×{{ currentEventCount }}</em>
            <em
              v-if="detailModeLabel"
              class="damage-whitebox-mode-badge"
              data-testid="whitebox-current-mode"
            >{{ isGuaranteedCritActive ? "期望 · 必暴" : selectedModeLabel }}</em>
            <em v-if="currentEventShareText" class="damage-whitebox-sum-share num">{{ currentEventShareText }}</em>
            <Layers
              v-if="hasSegmentBreakdown"
              :size="11"
              class="damage-whitebox-sum-layers"
              aria-hidden="true"
            />
          </span>
          <b class="damage-whitebox-sum-value num">{{ selectedEvent ? eventValue(selectedEvent.finalDamage) : currentEventValueText }}</b>
        </component>

        <button
          v-for="derived in derivedEntries"
          :key="derived.key"
          type="button"
          class="damage-whitebox-derived"
          :class="{ 'is-active': sourcePopover.isOpen(derived.key) }"
          data-testid="whitebox-derived-tile"
          data-whitebox-trigger
          :aria-expanded="entryHasExpandableContent(derived) ? sourcePopover.isOpen(derived.key) : undefined"
          :title="`${derived.row.label}（存入烬痕池，后续烬灭结算）：${rowValue(derived.row)}`"
          @mouseenter="handleEntryHover(derived)"
          @mouseleave="handleEntryLeave"
          @click="handleEntryClick(derived)"
        >
          <span class="damage-whitebox-derived-label">
            <span>{{ derivedShortLabel(derived.row) }}</span>
            <Info v-if="entryHasExpandableContent(derived)" :size="10" class="damage-whitebox-derived-info" aria-hidden="true" />
          </span>
          <b class="damage-whitebox-derived-value num">{{ derivedCompactValue(derived.row) }}</b>
        </button>
      </div>
    </template>

    <template v-else>
      <div v-if="selectedEvent" class="damage-whitebox-sum">
        <span class="damage-whitebox-sum-label">
          <span>{{ isLuminescenceScore ? "队伍异常评分" : hasMultipleEvents ? "本事件" : "最终伤害" }}</span>
          <em v-if="currentEventCount !== 1" class="damage-whitebox-sum-count num">×{{ currentEventCount }}</em>
          <em
            v-if="detailModeLabel"
            class="damage-whitebox-mode-badge"
            data-testid="whitebox-current-mode"
          >{{ isGuaranteedCritActive ? "期望 · 必暴" : selectedModeLabel }}</em>
          <em v-if="currentEventShareText" class="damage-whitebox-sum-share num">{{ currentEventShareText }}</em>
        </span>
        <b class="damage-whitebox-sum-value num">{{ eventValue(selectedEvent.finalDamage) }}</b>
      </div>
      <div class="empty-state">暂无白盒结果</div>
    </template>

    <!-- 多事件占比交互导航条（按真实比例分段；超 48 段极端自定义循环自动降级仅留上方选择器防裁切） -->
    <div
      v-if="hasMultipleEvents && events.length <= 48"
      class="damage-whitebox-split"
      :class="{ 'is-dense': events.length > 14 }"
      :style="{ '--seg-count': events.length }"
      role="group"
      aria-label="按伤害占比切换事件"
    >
      <NTooltip
        v-for="(event, index) in events"
        :key="String(event?.id ?? index)"
        trigger="hover"
        placement="top"
      >
        <template #trigger>
          <button
            type="button"
            class="damage-whitebox-split-seg"
            :class="{
              'is-picked': index === selectedEventIndex,
              'is-settlement': isSettlementOnlyEvent(event),
            }"
            data-testid="whitebox-event-share-segment"
            :style="{ flexGrow: Math.max(Number(event?.finalDamage ?? 0), 1) }"
            :aria-pressed="index === selectedEventIndex"
            :aria-label="`#${index + 1} ${eventDisplayMetaList[index]?.shortTitle ?? eventLabel(event)}，伤害 ${eventValue(event.finalDamage ?? 0, event)}，占比 ${eventShareText(event)}`"
            @click="selectEventId(String(event?.id ?? ''))"
          />
        </template>
        <span>#{{ index + 1 }} {{ eventDisplayMetaList[index]?.shortTitle ?? eventLabel(event) }} · {{ eventValue(event.finalDamage ?? 0, event) }}{{ eventShareText(event) ? ` (${eventShareText(event)})` : "" }}</span>
      </NTooltip>
    </div>

    <!-- 底部对照档位（去重当前模式 + 触发概率）与贴底详情脚栏（兼顾整轴烬灭汇总与三栏齐底锚点） -->
    <div
      v-if="counterfactualVariantItems.length || damage.ember || selectedRows.length"
      class="damage-whitebox-footer"
    >
      <div
        v-if="counterfactualVariantItems.length"
        class="damage-selected-variants"
        :class="{
          'damage-selected-variants--cols-3': isThreeColCounterfactual,
          'damage-selected-variants--cols-2': counterfactualVariantItems.length === 2,
          'damage-selected-variants--single': counterfactualVariantItems.length === 1,
        }"
      >
        <span
          v-for="item in counterfactualVariantItems"
          :key="item.key"
          class="damage-variant-item"
          :class="{ 'is-zero-prob': item.isZeroProb }"
          data-testid="whitebox-counterfactual-variant"
        >
          <span class="damage-variant-head">
            <span class="damage-variant-label">{{ item.label }}</span>
            <em v-if="item.probText" class="damage-variant-prob num">{{ item.probText }}</em>
          </span>
          <b class="damage-variant-val num">{{ variantDisplayNumber(item) }}</b>
        </span>
      </div>
      <div
        v-if="damage.ember || selectedRows.length"
        class="damage-whitebox-bottom-bar"
        data-testid="whitebox-bottom-bar"
      >
        <div
          v-if="damage.ember"
          class="damage-whitebox-current-values"
          data-testid="whitebox-ember-summary"
        >
          <span class="damage-whitebox-ember-item">
            <i class="damage-whitebox-ember-dot" aria-hidden="true"></i>
            <span>整轴烬灭合计</span>
            <b class="num">{{ summaryNumber(damage.ember.settledDamage) }}</b>
            <em v-if="emberSettledShareText" class="damage-whitebox-ember-share num">({{ emberSettledShareText }})</em>
          </span>
          <span v-if="damage.ember?.pendingDamage > 0" class="damage-whitebox-ember-pending">
            待引爆 <b class="num">{{ summaryNumber(damage.ember.pendingDamage) }}</b>
          </span>
        </div>
        <span v-else class="damage-whitebox-bottom-meta">
          白盒明细 · 共 <b class="num">{{ selectedRows.length }}</b> 项
        </span>
        <button
          v-if="selectedRows.length"
          type="button"
          class="damage-whitebox-action"
          data-testid="whitebox-open-details"
          aria-haspopup="dialog"
          @click="openDetailsModal()"
        >
          <span>查看详情</span>
          <ArrowUpRight :size="13" aria-hidden="true" />
        </button>
      </div>
    </div>

    <!-- 桌面三栏独立左浮窗（脱离文档流，0 高度跳动，悬停 150ms 紧凑预览 / 点击固定完整来源 + 跳转详情定位） -->
    <Teleport to="body">
      <section
        v-if="showFloatingPopover && activePopoverEntry"
        ref="popoverRef"
        class="damage-whitebox-floating-popover"
        :class="{ 'is-pinned': isPopoverPinned }"
        data-testid="whitebox-floating-popover"
        role="dialog"
        :aria-label="`${activePopoverEntry.row.label}推导与来源`"
        :style="{
          left: `${popoverPos.left}px`,
          top: `${popoverPos.top}px`,
          width: `${popoverPos.width}px`,
        }"
        @mouseenter="sourcePopover.enterPopover()"
        @mouseleave="sourcePopover.leavePopover()"
      >
        <header class="whitebox-pop-head">
          <div class="whitebox-pop-title-row">
            <strong>{{ activePopoverEntry.row.label }}</strong>
            <span v-if="isPopoverPinned" class="whitebox-pop-pin" data-testid="whitebox-popover-pinned">已固定</span>
            <b class="whitebox-pop-val num">{{ rowPreciseValue(activePopoverEntry.row) }}</b>
            <button
              type="button"
              class="whitebox-pop-details-btn"
              data-testid="whitebox-popover-open-details"
              title="在伤害详情中查看此项"
              @click="openDetailsModal(activePopoverEntry.key)"
            >
              <span>详情</span>
              <ArrowUpRight :size="12" aria-hidden="true" />
            </button>
            <button
              type="button"
              class="whitebox-pop-close"
              data-testid="whitebox-popover-close"
              aria-label="关闭推导浮窗"
              @click="sourcePopover.clear()"
            >
              <X :size="14" aria-hidden="true" />
            </button>
          </div>
          <div
            v-if="formulaLines(activePopoverEntry.row).length || detailLines(activePopoverEntry.row).length"
            class="whitebox-pop-math"
          >
            <span v-for="(line, lineIndex) in formulaLines(activePopoverEntry.row)" :key="`pf-${lineIndex}`">{{ line }}</span>
            <span v-for="(line, detailIndex) in detailLines(activePopoverEntry.row)" :key="`pd-${detailIndex}`" class="whitebox-pop-detail">{{ line }}</span>
          </div>
        </header>
        <div class="whitebox-pop-meta">
          <span>{{ entrySourceCount(activePopoverEntry) ? `来源 ${entrySourceCount(activePopoverEntry)} 项` : "公式基准" }}</span>
          <span>{{ isPopoverPinned ? "点其他乘区可切换 · Esc 关闭" : "点击固定查看完整来源" }}</span>
        </div>
        <div class="whitebox-pop-scroll" tabindex="0">
          <div v-if="activePopoverEntry.mergedChildren.length" class="whitebox-pop-merged-block">
            <div class="inline-source-group-header">
              <span>包含的推导与明细</span>
              <strong class="num">{{ activePopoverEntry.mergedChildren.length }} 项</strong>
            </div>
            <div v-for="(child, cIdx) in activePopoverEntry.mergedChildren" :key="`mc-${cIdx}`" class="whitebox-pop-subitem">
              <div class="whitebox-pop-subitem-head">
                <span>{{ child.label }}</span>
                <b class="num">{{ rowPreciseValue(child) }}</b>
              </div>
              <small v-for="(line, fIdx) in formulaLines(child)" :key="`mcf-${fIdx}`">{{ line }}</small>
              <small v-for="(line, dIdx) in detailLines(child)" :key="`mcd-${dIdx}`">{{ line }}</small>
            </div>
          </div>

          <template v-if="visiblePopoverSourceGroups(activePopoverEntry, isPopoverPinned).groups.length">
            <section
              v-for="group in visiblePopoverSourceGroups(activePopoverEntry, isPopoverPinned).groups"
              :key="group.key"
              class="inline-source-group"
            >
              <header v-if="group.label" class="inline-source-group-header">
                <div class="inline-source-group-title">
                  <span>{{ group.label }}</span>
                  <span v-if="group.note" class="inline-source-group-note">{{ group.note }}</span>
                </div>
                <strong v-if="group.totalDisplayValue" class="inline-source-group-total num">合计 {{ group.totalDisplayValue }}</strong>
              </header>
              <div class="inline-source-items">
                <div v-for="source in group.items" :key="source.id" class="inline-source-item">
                  <div class="inline-source-item-label">
                    <span v-if="source.categoryLabel" class="inline-source-badge" :class="categoryBadgeClass(source)">{{ source.categoryLabel }}</span>
                    <span class="inline-source-item-name">{{ source.label }}</span>
                  </div>
                  <b class="num">{{ source.displayValue }}</b>
                  <small v-if="sourceMeta(source)">{{ sourceMeta(source) }}</small>
                </div>
              </div>
            </section>
            <div
              v-if="visiblePopoverSourceGroups(activePopoverEntry, isPopoverPinned).hiddenCount > 0"
              class="whitebox-pop-more-hint"
            >
              还有 {{ visiblePopoverSourceGroups(activePopoverEntry, isPopoverPinned).hiddenCount }} 项来源，点击乘区可固定滚动查看
            </div>
          </template>
          <div v-else-if="!activePopoverEntry.mergedChildren.length" class="damage-whitebox-inline-empty">
            该项当前为基准值，无额外叠乘来源。
          </div>
        </div>
      </section>
    </Teleport>

    <DamageWhiteBoxDetailsModal
      v-model:show="showDetails"
      :event-label="currentEventTitle"
      :mode-label="detailModeLabel"
      :rows="selectedRows"
      :event-value="currentEventValueText"
      :event-options="detailsEventOptions"
      :selected-event-id="String(selectedEvent?.id ?? selectedEventId ?? '')"
      :initial-row-key="detailsInitialRowKey"
      @update:selected-event-id="selectEventId"
    />
  </div>
</template>

<style scoped>
.damage-whitebox {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  min-width: 0;
  gap: 5px;
  container-type: inline-size;
  container-name: whitebox-surface;
}

.damage-whitebox-top-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 5px;
  min-height: 28px;
  min-width: 0;
}

.damage-event-nav {
  flex: 1 1 auto;
  display: flex;
  align-items: center;
  gap: 3px;
  min-width: 0;
}

.damage-event-select {
  flex: 1 1 auto;
  display: block;
  min-width: 0;
}

.damage-event-select :deep(.n-base-selection-label) {
  padding-left: 7px;
  padding-right: 24px;
}

.damage-event-select :deep(.n-base-selection-input) {
  padding-left: 7px;
  padding-right: 24px;
}

.damage-event-select :deep(.n-base-suffix) {
  width: 22px;
}

.damage-event-select :deep(.wb-event-opt-idx),
.damage-event-select :deep(.wb-event-opt-meta) {
  display: none;
}

.damage-event-index {
  flex: 0 0 auto;
  padding-left: 1px;
  color: var(--app-muted);
  font-size: 11px;
  font-weight: 700;
  white-space: nowrap;
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

.damage-event-step-btn {
  display: inline-grid;
  place-items: center;
  flex: 0 0 22px;
  width: 22px;
  height: 28px;
  padding: 0;
  border: 1px solid var(--app-border);
  border-radius: 6px;
  background: var(--app-panel-muted);
  color: var(--app-text-secondary);
  cursor: pointer;
}

.damage-event-step-btn:hover {
  border-color: var(--app-accent-surface-border);
  background: var(--app-accent-surface);
  color: var(--app-blue-strong);
}

.damage-whitebox-current-title {
  flex: 1 1 auto;
  min-width: 0;
  font-size: 13px;
  font-weight: 700;
  color: var(--app-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.damage-whitebox-action {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex: 0 0 auto;
  min-height: 20px;
  padding: 0 3px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--app-blue-strong);
  font-size: 11.5px;
  font-weight: 650;
  white-space: nowrap;
  cursor: pointer;
}

.damage-whitebox-action:hover {
  background: var(--app-accent-surface);
}

/* 自适应无空缺乘区网格区：内容饱满时严守紧凑不撑破中栏，有富余高度时有界呼吸，且不拉开结果条与暴击对照的间距 */
.damage-whitebox-stage {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  justify-content: center;
  min-height: calc(136px + 1.15 * var(--wb-breath, 0px));
  max-height: calc(174px + 1.5 * var(--wb-breath, 0px));
}

.damage-whitebox-grid {
  flex: 1 1 auto;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  grid-auto-rows: minmax(calc(44px + 0.35 * var(--wb-breath, 0px)), 1fr);
  align-content: center;
  gap: calc(5px + 0.0625 * var(--wb-breath, 0px));
  min-width: 0;
}

/* 1~2 行少项（如丹 5 项）锁住单行舒适上限并居中，避免拉成高砖 */
.damage-whitebox-grid--compact-rows {
  flex: 0 1 auto;
  grid-auto-rows: calc(50px + 0.45 * var(--wb-breath, 0px));
}

.damage-whitebox-grid--n-1 {
  grid-template-columns: minmax(0, 1fr);
}

.damage-whitebox-grid--cols-2 {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.damage-whitebox-grid--n-5,
.damage-whitebox-grid--n-7,
.damage-whitebox-grid--n-8,
.damage-whitebox-grid--cols-4 {
  grid-template-columns: repeat(12, minmax(0, 1fr));
  gap: 5px;
}

/* 5 项：3 + 2 无空缺 */
.damage-whitebox-grid--n-5 > * {
  grid-column: span 4;
}
.damage-whitebox-grid--n-5 > :nth-child(n + 4) {
  grid-column: span 6;
}

/* 7 项：3 + 2 + 2 无空缺 */
.damage-whitebox-grid--n-7 > * {
  grid-column: span 6;
}
.damage-whitebox-grid--n-7 > :nth-child(-n + 3) {
  grid-column: span 4;
}

/* 8 项：3 + 3 + 2 无空缺 */
.damage-whitebox-grid--n-8 > * {
  grid-column: span 4;
}
.damage-whitebox-grid--n-8 > :nth-child(n + 7) {
  grid-column: span 6;
}

/* 10~12 项默认采用窄容器布局（< 369px，含 368.35px/368.5px 亚像素），>= 369px 同特异性覆盖为宽容器布局，彻底消除断点空档 */
.damage-whitebox-grid--cols-4 {
  grid-auto-rows: auto;
  gap: 4px;
}

/* 窄右栏默认（< 369px）10 项：3 + 3 + 2 + 2 无空缺 */
.damage-whitebox-grid--n-10 > :nth-child(-n + 6) {
  grid-column: span 4;
}
.damage-whitebox-grid--n-10 > :nth-child(n + 7) {
  grid-column: span 6;
}

/* 窄右栏默认（< 369px）11 项：3 + 3 + 3 + 2 无空缺 */
.damage-whitebox-grid--n-11 > :nth-child(-n + 9) {
  grid-column: span 4;
}
.damage-whitebox-grid--n-11 > :nth-child(n + 10) {
  grid-column: span 6;
}

/* 窄右栏默认（< 369px）12 项：3 × 4 无空缺 */
.damage-whitebox-grid--n-12 > * {
  grid-column: span 4;
}

.damage-whitebox-grid--cols-4 .damage-whitebox-tile {
  min-height: calc(40px + 0.3 * var(--wb-breath, 0px));
  padding: 3px 6px;
}

.damage-whitebox-grid--cols-4 .damage-whitebox-tile-value {
  font-size: 13.5px;
}

@container whitebox-surface (min-width: 369px) {
  .damage-whitebox-grid--cols-4 {
    gap: 5px;
  }

  /* 宽右栏（>= 369px）10 项：4 + 3 + 3 无空缺 */
  .damage-whitebox-grid--n-10 > :nth-child(-n + 4) {
    grid-column: span 3;
  }
  .damage-whitebox-grid--n-10 > :nth-child(n + 5) {
    grid-column: span 4;
  }

  /* 宽右栏（>= 369px）11 项：4 + 4 + 3 无空缺 */
  .damage-whitebox-grid--n-11 > :nth-child(-n + 8) {
    grid-column: span 3;
  }
  .damage-whitebox-grid--n-11 > :nth-child(n + 9) {
    grid-column: span 4;
  }

  /* 宽右栏（>= 369px）12 项：4 × 3 无空缺 */
  .damage-whitebox-grid--n-12 > * {
    grid-column: span 3;
  }

  .damage-whitebox-grid--cols-4 .damage-whitebox-tile {
    min-height: calc(44px + 0.35 * var(--wb-breath, 0px));
    padding: 4px 6px;
  }

  .damage-whitebox-grid--cols-4 .damage-whitebox-tile-value {
    font-size: 14.5px;
  }
}

/* 无乘区结算事件（如挽昼烬灭 / 六影追加烬灭）：同区展示公式推导卡，消除空舞台 */
.damage-whitebox-settlement-card {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  min-height: calc(136px + 1.15 * var(--wb-breath, 0px));
  padding: 11px 13px;
  border: 1px solid var(--app-border);
  border-radius: 10px;
  background: var(--app-panel-muted);
  color: var(--app-text);
  text-align: left;
  cursor: pointer;
  transition: border-color 0.14s ease, background-color 0.14s ease;
}

.damage-whitebox-settlement-card:hover,
.damage-whitebox-settlement-card.is-active {
  border-color: var(--app-accent, var(--app-blue));
  background: var(--app-accent-surface);
}

.damage-whitebox-settlement-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.damage-whitebox-settlement-head strong {
  color: var(--app-text);
  font-size: 13.5px;
  font-weight: 750;
}

.damage-whitebox-settlement-badge {
  padding: 1px 7px;
  border: 1px solid var(--app-amber-line);
  border-radius: 999px;
  background: var(--app-amber-soft);
  color: var(--app-amber-strong);
  font-size: 11px;
  font-weight: 650;
}

.damage-whitebox-settlement-formula {
  display: grid;
  gap: 3px;
  padding: 8px 10px;
  border: 1px solid var(--app-border);
  border-radius: 8px;
  background: var(--app-panel);
  color: var(--app-text-secondary);
  font-size: 12.5px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.damage-whitebox-settlement-details {
  display: grid;
  gap: 2px;
  color: var(--app-muted);
  font-size: 11.5px;
}

.damage-whitebox-settlement-note {
  margin: 0;
  color: var(--app-muted);
  font-size: 11.5px;
  line-height: 1.4;
}

.damage-whitebox-tile {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  justify-content: center;
  gap: 2px;
  min-width: 0;
  min-height: calc(44px + 0.35 * var(--wb-breath, 0px));
  padding: calc(4px + 0.0625 * var(--wb-breath, 0px)) 8px;
  border: 1px solid var(--app-border);
  border-radius: 8px;
  background: var(--app-panel-muted);
  color: var(--app-text);
  text-align: left;
  cursor: default;
  transition: border-color 0.14s ease, background-color 0.14s ease, color 0.14s ease;
}

.damage-whitebox-grid--cols-4 .damage-whitebox-tile {
  padding: 3px 6px;
}

.damage-whitebox-tile.is-expandable {
  cursor: pointer;
}

.damage-whitebox-tile.is-merged {
  border-style: dashed;
  border-color: var(--app-accent-surface-border);
}

/* 中性无加成乘区（=1）：视觉适度降权，让真正生效的乘区更易扫视 */
.damage-whitebox-tile.is-neutral {
  background: color-mix(in srgb, var(--app-panel-muted) 52%, var(--app-panel));
  border-color: color-mix(in srgb, var(--app-border) 78%, transparent);
}

.damage-whitebox-tile.is-neutral .damage-whitebox-tile-value {
  color: var(--app-muted);
  font-weight: 650;
}

.damage-whitebox-tile.is-expandable:hover,
.damage-whitebox-tile.is-active {
  border-color: var(--app-accent, var(--app-blue));
  background: var(--app-accent-surface);
}

.damage-whitebox-tile-label {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 3px;
  width: 100%;
  color: var(--app-muted);
  font-size: 11px;
  font-weight: 600;
  line-height: 1.2;
}

.damage-whitebox-tile-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.damage-whitebox-tile.is-expandable:hover .damage-whitebox-tile-label,
.damage-whitebox-tile.is-active .damage-whitebox-tile-label {
  color: var(--app-blue-strong);
}

.damage-whitebox-tile-info {
  flex: 0 0 auto;
  opacity: 0.72;
}

.damage-whitebox-tile-value {
  font-size: 14.5px;
  font-weight: 800;
  line-height: 1.15;
  color: var(--app-text);
  white-space: nowrap;
}

.damage-whitebox-tile.is-active .damage-whitebox-tile-value {
  color: var(--app-blue-strong);
}

@media (min-height: 860px) {
  .damage-whitebox-tile-label {
    font-size: 11.5px;
  }

  .damage-whitebox-tile-value {
    font-size: 15px;
  }
}

/* 底部本事件汇总条 + 并列派生结果（如积攒烬痕） */
.damage-whitebox-result-strip {
  display: flex;
  align-items: stretch;
  gap: 6px;
  min-width: 0;
}

.damage-whitebox-sum {
  flex: 1 1 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
  min-height: calc(34px + 0.25 * var(--wb-breath, 0px));
  padding: 5px 10px;
  border: 1px solid var(--app-sum-border, var(--app-blue-line));
  border-radius: 9px;
  background: var(--app-sum-bg, var(--app-blue-soft));
  color: var(--app-sum-ink, var(--app-text));
  cursor: pointer;
  transition: border-color 0.14s ease;
}

.damage-whitebox-sum:hover,
.damage-whitebox-sum.is-active {
  border-color: var(--app-accent, var(--app-blue));
}

.damage-whitebox-sum-label {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  font-size: 12px;
  font-weight: 700;
  white-space: nowrap;
}

.damage-whitebox-sum-count {
  padding: 1px 4px;
  border-radius: 4px;
  background: var(--app-sum-badge-bg, var(--app-panel));
  color: var(--app-sum-ink, var(--app-text));
  font-style: normal;
  font-size: 11px;
  font-weight: 750;
}

.damage-whitebox-mode-badge {
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--app-sum-badge-bg, var(--app-panel));
  color: var(--app-sum-ink, var(--app-text-secondary));
  font-style: normal;
  font-size: 10.5px;
  font-weight: 650;
}

.damage-whitebox-sum-share {
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--app-sum-badge-bg, var(--app-panel));
  color: var(--app-sum-badge-ink, var(--app-blue-strong));
  font-style: normal;
  font-size: 11px;
  font-weight: 700;
}

.damage-whitebox-sum-layers {
  flex: 0 0 auto;
  color: var(--app-muted);
  opacity: 0.85;
}

.damage-whitebox-sum-value {
  color: var(--app-sum-val, var(--app-blue-strong));
  font-size: 17px;
  font-weight: 800;
  line-height: 1;
  white-space: nowrap;
}

.damage-whitebox-derived {
  flex: 0 0 auto;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  justify-content: center;
  gap: 1px;
  min-height: 34px;
  padding: 3px 9px;
  border: 1px solid var(--app-border-strong);
  border-radius: 9px;
  background: var(--app-panel-muted);
  color: var(--app-text);
  cursor: pointer;
  transition: border-color 0.14s ease, background-color 0.14s ease;
}

.damage-whitebox-derived:hover,
.damage-whitebox-derived.is-active {
  border-color: var(--app-accent, var(--app-blue));
  background: var(--app-accent-surface);
}

.damage-whitebox-derived-label {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  color: var(--app-muted);
  font-size: 10px;
  font-weight: 650;
  line-height: 1.1;
  white-space: nowrap;
}

.damage-whitebox-derived-info {
  flex: 0 0 auto;
  opacity: 0.72;
}

.damage-whitebox-derived-value {
  color: var(--app-text);
  font-size: 12.5px;
  font-weight: 800;
  line-height: 1.1;
  white-space: nowrap;
}

.damage-whitebox-derived.is-active .damage-whitebox-derived-value {
  color: var(--app-blue-strong);
}

/* 可交互多事件占比导航条：按比例分段，长自定义循环自动缩窄保底宽度不越界 */
.damage-whitebox-split {
  display: flex;
  align-items: center;
  width: 100%;
  min-width: 0;
  height: 8px;
  gap: 2px;
  overflow: hidden;
}

.damage-whitebox-split.is-dense {
  gap: 1px;
}

.damage-whitebox-split-seg {
  position: relative;
  flex-basis: 0;
  min-width: min(10px, max(2px, calc((100% - (var(--seg-count, 1) - 1) * 2px) / var(--seg-count, 1))));
  height: 8px;
  padding: 0;
  border: 0;
  background: transparent;
  cursor: pointer;
}

.damage-whitebox-split.is-dense .damage-whitebox-split-seg {
  min-width: min(6px, max(2px, calc((100% - (var(--seg-count, 1) - 1) * 1px) / var(--seg-count, 1))));
}

.damage-whitebox-split-seg::after {
  content: "";
  position: absolute;
  left: 0;
  right: 0;
  top: 50%;
  height: 4px;
  border-radius: 999px;
  background: var(--app-border-strong);
  transform: translateY(-50%);
  transition: height 0.12s ease, background-color 0.12s ease;
}

.damage-whitebox-split-seg.is-settlement::after {
  background: var(--app-amber-line);
}

.damage-whitebox-split-seg:hover::after,
.damage-whitebox-split-seg:focus-visible::after {
  height: 7px;
  background: var(--app-blue-line);
}

.damage-whitebox-split-seg.is-picked::after {
  height: 6px;
  background: var(--app-accent, var(--app-blue));
}

.damage-whitebox-split-seg:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 1px;
  border-radius: 4px;
}

.damage-whitebox-footer {
  flex: 1 0 auto;
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 11.5px;
  color: var(--app-muted);
}

.damage-selected-variants {
  display: grid;
  gap: 4px;
}

.damage-selected-variants--cols-3 {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.damage-selected-variants--cols-2 {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.damage-selected-variants--single {
  grid-template-columns: minmax(0, 1fr);
}

.damage-variant-item {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 4px;
  min-width: 0;
  padding: 2px 7px;
  border: 1px solid var(--app-border);
  border-radius: 6px;
  background: color-mix(in srgb, var(--app-panel-muted) 60%, var(--app-panel));
  line-height: 1.25;
}

.damage-selected-variants--cols-3 .damage-variant-item {
  flex-direction: column;
  align-items: flex-start;
  gap: 0;
  padding: 2px 6px;
}

.damage-variant-item.is-zero-prob {
  opacity: 0.55;
}

.damage-variant-head {
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
  min-width: 0;
  max-width: 100%;
}

.damage-variant-label {
  font-size: 11px;
  color: var(--app-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.damage-variant-prob {
  font-style: normal;
  font-size: 10px;
  font-weight: 600;
  color: var(--app-faint);
  white-space: nowrap;
}

.damage-variant-val {
  color: var(--app-text-secondary);
  font-size: 12px;
  font-weight: 700;
  white-space: nowrap;
}

.damage-whitebox-bottom-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 4px 8px;
  margin-top: auto;
  padding-top: 4px;
  border-top: 1px solid var(--app-border);
}

.damage-whitebox-bottom-meta {
  color: var(--app-muted);
  font-size: 11.5px;
  white-space: nowrap;
}

.damage-whitebox-bottom-meta b {
  color: var(--app-text-secondary);
  font-weight: 700;
}

.damage-whitebox-current-values {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px 8px;
  min-width: 0;
}

.damage-whitebox-ember-item {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.damage-whitebox-ember-dot {
  display: inline-block;
  width: 7px;
  height: 7px;
  border-radius: 999px;
  background: var(--app-amber-line);
  flex: 0 0 auto;
}

.damage-whitebox-current-values b {
  color: var(--app-text-secondary);
  font-weight: 750;
}

.damage-whitebox-ember-share {
  font-style: normal;
  color: var(--app-muted);
  font-weight: 600;
}

.damage-whitebox-ember-pending {
  color: var(--app-amber-strong);
}
</style>

<!-- Teleport 浮窗挂在 body，使用全局语义类确保双主题令牌生效 -->
<style>
.damage-whitebox-floating-popover {
  position: fixed;
  z-index: 2100;
  max-width: calc(100vw - 24px);
  max-height: min(500px, calc(100vh - 28px));
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid var(--app-border-strong);
  border-radius: 13px;
  background: var(--app-panel);
  color: var(--app-text);
  box-shadow: var(--app-shadow);
}

.whitebox-pop-head {
  flex: 0 0 auto;
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 11px 14px 9px;
  border-bottom: 1px solid var(--app-border);
}

.whitebox-pop-title-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.whitebox-pop-title-row strong {
  font-size: 14.5px;
  font-weight: 700;
  color: var(--app-text);
}

.wb-event-opt {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
  max-width: 100%;
  min-width: 0;
}

.wb-event-opt-idx {
  flex: 0 0 auto;
  color: var(--app-muted);
  font-size: 11px;
  font-weight: 700;
}

.wb-event-opt-title {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.wb-event-opt-meta {
  flex: 0 0 auto;
  margin-left: auto;
  padding-left: 8px;
  color: var(--app-muted);
  font-size: 11.5px;
  font-weight: 600;
  white-space: nowrap;
}

.whitebox-pop-pin {
  padding: 1px 6px;
  border: 1px solid var(--app-accent-surface-border);
  border-radius: 999px;
  background: var(--app-accent-surface);
  color: var(--app-blue-strong);
  font-size: 10.5px;
  font-weight: 700;
}

.whitebox-pop-val {
  margin-left: auto;
  color: var(--app-blue-strong);
  font-size: 18px;
  font-weight: 800;
  line-height: 1;
}

.whitebox-pop-details-btn {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  height: 24px;
  padding: 0 7px;
  border: 1px solid var(--app-border);
  border-radius: 6px;
  background: var(--app-panel-muted);
  color: var(--app-blue-strong);
  font-size: 11.5px;
  font-weight: 650;
  cursor: pointer;
}

.whitebox-pop-details-btn:hover {
  border-color: var(--app-accent-surface-border);
  background: var(--app-accent-surface);
}

.whitebox-pop-close {
  display: inline-grid;
  place-items: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 1px solid var(--app-border);
  border-radius: 50%;
  background: var(--app-panel-muted);
  color: var(--app-muted);
  cursor: pointer;
}

.whitebox-pop-more-hint {
  margin-top: 8px;
  padding-top: 6px;
  border-top: 1px dashed var(--app-border);
  color: var(--app-muted);
  font-size: 11.5px;
  text-align: center;
}

.whitebox-pop-close:hover {
  border-color: var(--app-blue-line);
  color: var(--app-text);
}

.whitebox-pop-math {
  display: grid;
  gap: 3px;
  padding: 8px 10px;
  border: 1px solid var(--app-accent-surface-border);
  border-radius: 8px;
  background: var(--app-accent-surface);
  color: var(--app-text-secondary);
  font-size: 12px;
  line-height: 1.5;
  white-space: pre-line;
  overflow-wrap: anywhere;
}

.whitebox-pop-detail {
  color: var(--app-muted);
  font-size: 11.5px;
}

.whitebox-pop-meta {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 14px;
  border-bottom: 1px solid var(--app-border);
  color: var(--app-muted);
  font-size: 11.5px;
}

.whitebox-pop-scroll {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 8px 14px 12px;
  scrollbar-width: thin;
  scrollbar-color: var(--app-border-strong) transparent;
}

.whitebox-pop-merged-block {
  display: grid;
  gap: 6px;
  margin-bottom: 10px;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--app-border-strong);
}

.whitebox-pop-subitem {
  padding: 7px 9px;
  border: 1px solid var(--app-border);
  border-radius: 8px;
  background: var(--app-panel-muted);
}

.whitebox-pop-subitem-head {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
  font-weight: 650;
  color: var(--app-text);
}

.whitebox-pop-subitem small {
  display: block;
  margin-top: 2px;
  font-size: 11px;
  color: var(--app-muted);
}

.damage-whitebox-floating-popover .inline-source-group,
.whitebox-narrow-modal-body .inline-source-group {
  display: grid;
  gap: 4px;
}

.damage-whitebox-floating-popover .inline-source-group + .inline-source-group,
.whitebox-narrow-modal-body .inline-source-group + .inline-source-group {
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--app-border-strong);
}

.damage-whitebox-floating-popover .inline-source-group-header,
.whitebox-narrow-modal-body .inline-source-group-header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  font-size: 12.5px;
  font-weight: 700;
  color: var(--app-text);
}

.damage-whitebox-floating-popover .inline-source-group-title,
.whitebox-narrow-modal-body .inline-source-group-title {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 6px;
}

.damage-whitebox-floating-popover .inline-source-group-note,
.whitebox-narrow-modal-body .inline-source-group-note {
  font-size: 11px;
  font-weight: 600;
  color: var(--app-highlight);
}

.damage-whitebox-floating-popover .inline-source-items,
.whitebox-narrow-modal-body .inline-source-items {
  display: grid;
}

.damage-whitebox-floating-popover .inline-source-item,
.whitebox-narrow-modal-body .inline-source-item {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: baseline;
  gap: 2px 10px;
  padding: 5px 0;
  border-top: 1px solid var(--app-border);
  font-size: 12px;
}

.damage-whitebox-floating-popover .inline-source-item-label,
.whitebox-narrow-modal-body .inline-source-item-label {
  display: flex;
  align-items: baseline;
  gap: 6px;
  min-width: 0;
}

.damage-whitebox-floating-popover .inline-source-badge,
.whitebox-narrow-modal-body .inline-source-badge {
  flex: 0 0 auto;
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--app-panel-muted);
  color: var(--app-muted);
  font-size: 11px;
  font-weight: 600;
}

.damage-whitebox-floating-popover .inline-source-item-name,
.whitebox-narrow-modal-body .inline-source-item-name {
  color: var(--app-text-secondary);
  overflow-wrap: anywhere;
}

.damage-whitebox-floating-popover .inline-source-item b,
.whitebox-narrow-modal-body .inline-source-item b {
  color: var(--app-text);
  font-weight: 700;
  white-space: nowrap;
}

.damage-whitebox-floating-popover .inline-source-item small,
.whitebox-narrow-modal-body .inline-source-item small {
  grid-column: 1 / -1;
  color: var(--app-muted);
  font-size: 11px;
}

.damage-whitebox-floating-popover .damage-whitebox-inline-empty,
.whitebox-narrow-modal-body .damage-whitebox-inline-empty {
  padding: 8px 0;
  color: var(--app-muted);
  font-size: 12px;
}
</style>
