<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue"
import { WIND_TURBULENCE_NOTICE } from "@core/anomalySettlement.js"
import { NButton, NInputNumber, NScrollbar, NSelect, NTag } from "naive-ui"
import { AlertTriangle, ArrowDown, ArrowLeft, ArrowUp, ChevronDown, Copy, MoreHorizontal, Pencil, Plus, Trash2, X } from "lucide-vue-next"
import SkillCatalogPanel, { type SkillCatalogPickPayload } from "@/components/SkillCatalogPanel.vue"
import { damageEventKindLabel } from "@/utils/format"
import { isLuminescenceSettlement } from "@core/luminescence.js"
import CalculationEventInspector from "./CalculationEventInspector.vue"
import CalculationFloatingMenus from "./CalculationFloatingMenus.vue"
import {
  type ReleaseContext,
  computePopoverPosition,
  critOptionsForEvent,
  eventCount,
  eventStunLabel,
  eventStunValue,
  isDirectSkillEvent,
  skillGroupEventCount,
  skillGroupLabel,
} from "./calculationConfigHelpers"
import type { LastAddedEventNotice } from "./useCalculationDraft"
import { useEventBreakdown } from "./useEventBreakdown"

const props = withDefaults(defineProps<{
  events: any[]
  selectedEvent: any
  lastAddedEvent: LastAddedEventNotice | null
  sessionNonce: number
  forkNoticeVisible: boolean
  canSideBySide: boolean
  customAddSkillLabel: string
  customAnomalyAddOptions: Array<{ value: string, label: string, desc: string }>
  primarySkillEventKind: string
  overlayPortalTarget: HTMLElement | null
  agent?: any
  meta?: any
  skillCatalog?: any
  skillLevels?: Record<string, any>
  cinemaLevel?: number
  combatEffects?: any[]
  releaseContext?: ReleaseContext
  releaseSnapshotError?: string
}>(), {
  skillLevels: () => ({}),
  cinemaLevel: 0,
  combatEffects: () => [],
  releaseSnapshotError: "",
})

const emit = defineEmits<{
  "select-event": [eventId: string]
  "add-skill": [payload: SkillCatalogPickPayload, afterEventId: string | null]
  "add-anomaly": [settlementType: string, afterEventId: string | null]
  "add-preset": [groupId: string, afterEventId: string | null]
  "add-event": [kind: string, afterEventId: string | null]
  "step-count": [event: any, delta: -1 | 1]
  "set-count": [event: any, value: unknown]
  "toggle-stun": [event: any]
  "set-all-stunned": [stunned: boolean]
  "move-event": [eventId: string, delta: -1 | 1]
  "duplicate-event": [eventId: string]
  "remove-event": [eventId: string]
  "apply-skill": [payload: SkillCatalogPickPayload]
  "update-event": [patch: Record<string, any>, options?: { clearLabel?: boolean }]
  "update-count": [value: unknown]
  "update-settlement-type": [settlementType: string]
  "update-skill-group": [groupId: string]
  "update-turbulence-effect": [effectId: string]
  "update-release-source-agent": [agentId: string]
  "update-release-profile": [profileId: string]
  "refresh-release-snapshot": []
  "update-disorder-effect": [effectId: string]
  "update-disorder-type": [disorderType: string]
  "update-polarized-ratio": [value: number | null]
  "update-polarized-skill": [value: string | null]
  "update-additional-proficiency": [value: number | null]
  "update-elapsed-seconds": [value: unknown]
}>()

const breakdown = useEventBreakdown({
  agent: () => props.agent,
  meta: () => props.meta,
  skillCatalog: () => props.skillCatalog,
  skillLevels: () => props.skillLevels,
  cinemaLevel: () => props.cinemaLevel,
  combatEffects: () => props.combatEffects,
  releaseContext: () => props.releaseContext,
  releaseSnapshotError: () => props.releaseSnapshotError,
  selectedEventId: () => props.selectedEvent?.id ?? null,
})

// 方案 X+：局部自管右侧抽屉、插队锚点、表头/行操作浮层与 Esc 逐级关闭
const customRightPane = ref<"closed" | "catalog" | "edit">(props.events.length > 0 ? "closed" : "catalog")
const customEditReturnPane = ref<"closed" | "catalog">(customRightPane.value === "catalog" ? "catalog" : "closed")
const insertAnchorEventId = ref<string | null>(null)
const headerMenuOpen = ref<"" | "anomaly" | "preset">("")
const headerMenuPos = ref({ top: 0, left: 0, width: 260 })
const expandedPresetIds = ref<string[]>([])
const rowMenuEventId = ref<string | null>(null)
const rowMenuPos = ref({ top: 0, left: 0 })

const anomalyBtnRef = ref<HTMLElement | null>(null)
const presetBtnRef = ref<HTMLElement | null>(null)
const skillCatalogRef = ref<any>(null)
let rowMenuAnchorEl: HTMLElement | null = null
let floatingMenuViewportListening = false

const hasFloatingMenuOpen = computed(() => Boolean(headerMenuOpen.value || rowMenuEventId.value))

const isSinglePaneRightActive = computed(() =>
  customRightPane.value !== "closed" && !props.canSideBySide,
)

const insertAnchorIndex = computed(() => {
  if (!insertAnchorEventId.value) return -1
  return props.events.findIndex((event: any) => event.id === insertAnchorEventId.value)
})

const hasLuminescenceEvent = computed(() => props.events.some(isLuminescenceSettlement))

function closeFloatingMenus() {
  headerMenuOpen.value = ""
  rowMenuEventId.value = null
  rowMenuAnchorEl = null
}

function resetLocalWorkbenchState() {
  closeFloatingMenus()
  insertAnchorEventId.value = null
  expandedPresetIds.value = []
  customRightPane.value = props.events.length > 0 ? "closed" : "catalog"
  customEditReturnPane.value = customRightPane.value === "catalog" ? "catalog" : "closed"
}

watch(() => props.sessionNonce, () => {
  resetLocalWorkbenchState()
})

function scrollEventRowIntoView(eventId: string) {
  void nextTick(() => {
    const el = document.querySelector(`[data-event-id="${eventId}"]`) as HTMLElement | null
    el?.scrollIntoView?.({ block: "nearest" })
  })
}

watch(() => props.lastAddedEvent, added => {
  if (!added) return
  if (added.advanceAnchor && insertAnchorEventId.value) {
    insertAnchorEventId.value = added.id
  }
  scrollEventRowIntoView(added.id)
  if (added.openEditIfNeeded) {
    const inserted = props.events.find((event: any) => event.id === added.id)
    if (inserted && breakdown.warningsForEvent(inserted).length > 0) {
      openEditEvent(added.id)
    }
  }
})

watch(() => props.events.length, len => {
  if (len === 0) {
    insertAnchorEventId.value = null
    customRightPane.value = "catalog"
    customEditReturnPane.value = "catalog"
  }
})

function isEventActive(event: any) {
  return props.selectedEvent?.id === event?.id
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
  emit("select-event", eventId)
  customRightPane.value = "edit"
}

function closeCustomRightPane() {
  closeFloatingMenus()
  const lastId = props.selectedEvent?.id ?? null
  if (customRightPane.value === "edit") {
    customRightPane.value = props.events.length === 0
      ? "catalog"
      : customEditReturnPane.value
  } else if (props.events.length > 0) {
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
  rowMenuAnchorEl = null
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
    rowMenuAnchorEl = null
    return
  }
  const triggerEl = mouseEvent.currentTarget as HTMLElement | null
  rowMenuAnchorEl = triggerEl
  const pos = computePopoverPosition(triggerEl, 152, 210)
  rowMenuPos.value = { top: pos.top, left: pos.left }
  rowMenuEventId.value = eventId
}

function handleAddSkillFromCatalog(payload: SkillCatalogPickPayload) {
  emit("add-skill", payload, insertAnchorEventId.value)
}

function handleAddAnomaly(settlementType: string) {
  closeFloatingMenus()
  emit("add-anomaly", settlementType, insertAnchorEventId.value)
}

function handleAddPreset(groupId: string) {
  closeFloatingMenus()
  emit("add-preset", groupId, insertAnchorEventId.value)
}

function handleAddFallbackEvent(kind: string) {
  emit("add-event", kind, insertAnchorEventId.value)
}

function handleDuplicateEvent(eventId: string) {
  closeFloatingMenus()
  emit("duplicate-event", eventId)
}

function handleRemoveEvent(eventId: string) {
  closeFloatingMenus()
  const wasEditingThis = customRightPane.value === "edit" && props.selectedEvent?.id === eventId
  const willBeEmpty = props.events.length <= 1
  if (insertAnchorEventId.value === eventId) {
    insertAnchorEventId.value = null
  }
  emit("remove-event", eventId)
  if (willBeEmpty) {
    customRightPane.value = "catalog"
    customEditReturnPane.value = "catalog"
  } else if (wasEditingThis) {
    customRightPane.value = customEditReturnPane.value
  }
}

function isVisibleNaiveOverlay(el: Element): boolean {
  let current: Element | null = el
  while (current && current !== document.body && current !== document.documentElement) {
    if (current instanceof HTMLElement) {
      if (current.hidden || current.style.display === "none" || current.style.visibility === "hidden") {
        return false
      }
    }
    const className = typeof current.className === "string" ? current.className : ""
    if (/(?:^|\s)\S*-leave-(?:active|to)(?:\s|$)/.test(className)) {
      return false
    }
    if (typeof window !== "undefined" && typeof window.getComputedStyle === "function") {
      const style = window.getComputedStyle(current)
      if (style.display === "none" || style.visibility === "hidden") {
        return false
      }
    }
    current = current.parentElement
  }
  return true
}

function hasOpenNaiveDropdown(): boolean {
  if (typeof document === "undefined") return false
  const activeEl = document.activeElement
  if (activeEl instanceof Element && activeEl.closest(".n-base-selection--active")) {
    return true
  }
  const overlays = document.body.querySelectorAll(".n-select-menu, .n-base-select-menu, .n-popover:not(.n-tooltip)")
  for (const overlay of overlays) {
    if (isVisibleNaiveOverlay(overlay)) {
      return true
    }
  }
  return false
}

function isAnchorVisible(anchor: HTMLElement | null): anchor is HTMLElement {
  if (!anchor || !anchor.isConnected || typeof window === "undefined") return false
  const rect = anchor.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return false
  if (rect.bottom <= 0 || rect.top >= window.innerHeight || rect.right <= 0 || rect.left >= window.innerWidth) {
    return false
  }
  let parent = anchor.parentElement
  while (parent && parent !== document.body && parent !== document.documentElement) {
    const style = typeof window.getComputedStyle === "function" ? window.getComputedStyle(parent) : null
    const clips = parent.classList.contains("n-scrollbar-container")
      || (style ? ["auto", "scroll", "hidden", "clip"].includes(style.overflowY) || ["auto", "scroll", "hidden", "clip"].includes(style.overflowX) : false)
    if (clips) {
      const parentRect = parent.getBoundingClientRect()
      if (parentRect.width > 0 && parentRect.height > 0) {
        if (rect.bottom <= parentRect.top || rect.top >= parentRect.bottom || rect.right <= parentRect.left || rect.left >= parentRect.right) {
          return false
        }
      }
    }
    parent = parent.parentElement
  }
  return true
}

function syncFloatingMenuPosition(event?: Event) {
  if (!hasFloatingMenuOpen.value) return
  if (event?.target instanceof Element && event.target.closest(".calc-popover-menu")) return
  if (headerMenuOpen.value === "anomaly") {
    if (!isAnchorVisible(anomalyBtnRef.value)) {
      closeFloatingMenus()
      return
    }
    headerMenuPos.value = computePopoverPosition(anomalyBtnRef.value, 256, 220)
    return
  }
  if (headerMenuOpen.value === "preset") {
    if (!isAnchorVisible(presetBtnRef.value)) {
      closeFloatingMenus()
      return
    }
    headerMenuPos.value = computePopoverPosition(presetBtnRef.value, 360, 320)
    return
  }
  if (rowMenuEventId.value) {
    const anchor = rowMenuAnchorEl?.isConnected
      ? rowMenuAnchorEl
      : (typeof document !== "undefined"
          ? document.querySelector(`[data-event-id="${rowMenuEventId.value}"] [data-calc-menu-trigger]`) as HTMLElement | null
          : null)
    if (!isAnchorVisible(anchor)) {
      closeFloatingMenus()
      return
    }
    const pos = computePopoverPosition(anchor, 152, 210)
    rowMenuPos.value = { top: pos.top, left: pos.left }
  }
}

function attachFloatingMenuViewportListeners() {
  if (floatingMenuViewportListening || typeof window === "undefined") return
  window.addEventListener("resize", syncFloatingMenuPosition, { passive: true })
  window.addEventListener("scroll", syncFloatingMenuPosition, true)
  floatingMenuViewportListening = true
}

function detachFloatingMenuViewportListeners() {
  if (!floatingMenuViewportListening || typeof window === "undefined") return
  window.removeEventListener("resize", syncFloatingMenuPosition)
  window.removeEventListener("scroll", syncFloatingMenuPosition, true)
  floatingMenuViewportListening = false
}

watch(hasFloatingMenuOpen, open => {
  if (open) attachFloatingMenuViewportListeners()
  else detachFloatingMenuViewportListeners()
}, { immediate: true, flush: "sync" })

function handleGlobalPointerDown(event: PointerEvent) {
  if (!headerMenuOpen.value && !rowMenuEventId.value) return
  const target = event.target as HTMLElement | null
  if (!target) return
  if (target.closest(".calc-popover-menu") || target.closest("[data-calc-menu-trigger]")) return
  closeFloatingMenus()
}

function handleGlobalKeydown(event: KeyboardEvent) {
  if (event.key !== "Escape") return
  if (hasOpenNaiveDropdown()) return
  if (headerMenuOpen.value || rowMenuEventId.value) {
    event.preventDefault()
    event.stopPropagation()
    closeFloatingMenus()
    return
  }
  if (customRightPane.value === "edit") {
    event.preventDefault()
    event.stopPropagation()
    closeCustomRightPane()
    return
  }
  if (customRightPane.value === "catalog" && props.events.length > 0) {
    event.preventDefault()
    event.stopPropagation()
    customRightPane.value = "closed"
  }
}

onMounted(() => {
  if (typeof document !== "undefined") {
    document.addEventListener("pointerdown", handleGlobalPointerDown, true)
    document.addEventListener("keydown", handleGlobalKeydown, true)
  }
})

onBeforeUnmount(() => {
  detachFloatingMenuViewportListeners()
  rowMenuAnchorEl = null
  if (typeof document !== "undefined") {
    document.removeEventListener("pointerdown", handleGlobalPointerDown, true)
    document.removeEventListener("keydown", handleGlobalKeydown, true)
  }
})
</script>

<template>
  <div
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
          <NTag round size="small">{{ events.length }} 项</NTag>
          <span v-if="forkNoticeVisible" class="calc-fork-pill" data-testid="calc-fork-notice">已复制默认方案</span>
        </div>
        <div
          v-if="!hasLuminescenceEvent"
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
            v-if="breakdown.hasSkillGroups.value"
            ref="presetBtnRef"
            type="button"
            class="calc-header-add-btn"
            :class="{ 'is-open': headerMenuOpen === 'preset' }"
            data-calc-menu-trigger
            data-testid="custom-add-preset-btn"
            @click="toggleHeaderMenu('preset', presetBtnRef)"
          >
            <span>{{ breakdown.skillGroups.value.length === 1 ? `预设：${skillGroupLabel(breakdown.skillGroups.value[0])}` : `预设组合 ${breakdown.skillGroups.value.length}` }}</span>
            <ChevronDown :size="13" aria-hidden="true" />
          </button>
          <div
            v-if="events.length > 1"
            class="calc-bulk-stun-actions"
          >
            <NButton size="tiny" quaternary data-testid="calc-bulk-stun-on" @click="emit('set-all-stunned', true)">全失衡</NButton>
            <NButton size="tiny" quaternary data-testid="calc-bulk-stun-off" @click="emit('set-all-stunned', false)">全非失衡</NButton>
          </div>
        </div>
      </div>

      <div v-if="breakdown.releaseUi.value.isVelina" class="calculation-turbulence-note calc-custom-turbulence-note" data-testid="velina-turbulence-note">
        {{ WIND_TURBULENCE_NOTICE }}
      </div>

      <div v-if="events.length" class="calc-custom-table-head" aria-hidden="true">
        <span>#</span>
        <span>招式 / 事件</span>
        <span class="calc-col-num">倍率</span>
        <span class="calc-col-center">次数</span>
        <span class="calc-col-center">失衡</span>
        <span class="calc-col-right">操作</span>
      </div>

      <div class="calc-rail-scroll">
        <NScrollbar class="calc-pane-scrollbar">
          <div v-if="events.length" class="calculation-event-list calc-custom-list">
            <article
              v-for="(event, index) in events"
              :key="event.id"
              :data-event-id="event.id"
              class="calculation-event-list-item calc-custom-row"
              :class="{
                active: customRightPane === 'edit' && isEventActive(event),
                'is-anchor': insertAnchorEventId === event.id && customRightPane === 'catalog',
                'has-warning': breakdown.warningsForEvent(event).length > 0,
              }"
            >
              <span class="calc-row-idx">#{{ index + 1 }}</span>

              <button
                type="button"
                class="calc-row-edit-trigger calculation-event-select"
                :data-testid="`custom-event-edit-${index}`"
                :title="`${breakdown.eventListTitle(event)}（点击编辑或更换）`"
                @click="openEditEvent(event.id)"
              >
                <span class="calc-row-title-line">
                  <strong class="calc-row-name">{{ breakdown.eventListTitle(event) }}</strong>
                  <span v-if="breakdown.nonDefaultCritTag(event)" class="calc-row-crit-tag">{{ breakdown.nonDefaultCritTag(event) }}</span>
                  <span
                    v-if="breakdown.warningsForEvent(event).length"
                    class="calc-row-warn-dot"
                    :title="breakdown.warningsForEvent(event).join('；')"
                    aria-label="该项存在待修正参数"
                  >
                    <AlertTriangle :size="12" aria-hidden="true" />
                  </span>
                  <Pencil :size="11" class="calc-row-edit-icon" aria-hidden="true" />
                </span>
                <small v-if="breakdown.customEventDetailMeta(event)" class="calc-row-meta">{{ breakdown.customEventDetailMeta(event) }}</small>
              </button>

              <span class="calc-row-mult calc-col-num">
                {{ event.kind === 'skillGroup' ? `${skillGroupEventCount(breakdown.selectedSkillGroup(event))} 项` : breakdown.eventMultiplierText(event) }}
              </span>

              <div class="calc-row-count">
                <template v-if="!isLuminescenceSettlement(event)">
                  <button
                    type="button"
                    class="calc-step-btn"
                    aria-label="减少次数"
                    :disabled="Number(event.count ?? 1) <= breakdown.selectedEventCountLimits(event).min"
                    @click.stop="emit('step-count', event, -1)"
                  >−</button>
                  <input
                    type="number"
                    class="calc-step-input"
                    aria-label="事件次数"
                    :min="breakdown.selectedEventCountLimits(event).min"
                    :max="breakdown.selectedEventCountLimits(event).max ?? undefined"
                    :step="breakdown.selectedEventCountLimits(event).step"
                    :value="eventCount(event)"
                    @change="emit('set-count', event, ($event.target as HTMLInputElement).value)"
                    @click.stop
                  >
                  <button
                    type="button"
                    class="calc-step-btn"
                    aria-label="增加次数"
                    :disabled="breakdown.selectedEventCountLimits(event).max !== null && Number(event.count ?? 1) >= Number(breakdown.selectedEventCountLimits(event).max)"
                    @click.stop="emit('step-count', event, 1)"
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
                  @click.stop="emit('toggle-stun', event)"
                >
                  {{ eventStunLabel(event) }}
                </button>
                <span v-else class="muted">—</span>
              </div>

              <div class="calc-row-actions">
                <span v-if="events.length > 1" class="calc-row-move-btns">
                  <NButton
                    circle
                    quaternary
                    size="tiny"
                    :disabled="index === 0"
                    title="上移目标事件"
                    aria-label="上移目标事件"
                    @click.stop="emit('move-event', event.id, -1)"
                  >
                    <template #icon><ArrowUp :size="13" /></template>
                  </NButton>
                  <NButton
                    circle
                    quaternary
                    size="tiny"
                    :disabled="index === events.length - 1"
                    title="下移目标事件"
                    aria-label="下移目标事件"
                    @click.stop="emit('move-event', event.id, 1)"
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
                  @click.stop="handleDuplicateEvent(event.id)"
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
            <p>从右侧招式目录点击添加招式，或点击上方「异常」{{ breakdown.hasSkillGroups.value ? '、「预设组合」' : '' }}开始构建。</p>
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
              v-if="isSinglePaneRightActive && events.length > 0"
              type="button"
              class="calc-side-back-btn"
              @click="closeCustomRightPane"
            >
              <ArrowLeft :size="13" aria-hidden="true" />
              <span>返回列表 ({{ events.length }})</span>
            </button>
            <strong class="calc-side-title">添加{{ customAddSkillLabel }}</strong>
            <span v-if="insertAnchorIndex >= 0" class="calc-insert-anchor-pill" data-testid="custom-insert-anchor">
              插在第 #{{ insertAnchorIndex + 1 }} 项后
              <button type="button" aria-label="改回添加到末尾" @click="insertAnchorEventId = null">×</button>
            </span>
            <span v-else class="calc-side-sub">添加到末尾</span>
          </div>
          <button
            v-if="events.length > 0 && !isSinglePaneRightActive"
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
            v-if="breakdown.skillCategoryOptions.value.length"
            ref="skillCatalogRef"
            :skill-catalog="skillCatalog"
            :skill-levels="skillLevels"
            :cinema-level="cinemaLevel"
            mode="add"
            @pick="handleAddSkillFromCatalog"
          />
          <div v-else class="calc-catalog-fallback">
            <p>当前角色暂无技能倍率表，可直接添加一条手填倍率事件后再编辑倍率。</p>
            <NButton size="small" type="primary" @click="handleAddFallbackEvent(primarySkillEventKind)">添加手填倍率技能</NButton>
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
              :title="breakdown.eventTitle(selectedEvent)"
            >#{{ Math.max(1, events.findIndex((e: any) => e.id === selectedEvent?.id) + 1) }} {{ isDirectSkillEvent(selectedEvent) ? damageEventKindLabel(selectedEvent) : breakdown.eventTitle(selectedEvent) }}</strong>
          </div>
          <NButton
            circle
            quaternary
            size="tiny"
            type="error"
            title="删除目标事件"
            aria-label="删除目标事件"
            @click="handleRemoveEvent(selectedEvent.id)"
          >
            <template #icon><Trash2 :size="13" /></template>
          </NButton>
        </header>

        <!-- 普通/贯穿/锐化技能编辑：顶部暴击模式 + 下方同源中文分组招式目录（点替换） -->
        <div v-if="isDirectSkillEvent(selectedEvent)" class="calc-side-skill-edit">
          <div class="calc-side-skill-params">
            <div class="calc-side-current-skill">
              <span class="calc-side-current-label">当前招式</span>
              <strong :title="breakdown.eventListTitle(selectedEvent)">{{ breakdown.eventListTitle(selectedEvent) }}</strong>
              <span class="calc-side-current-mult">{{ breakdown.eventMultiplierText(selectedEvent) }}</span>
            </div>
            <div v-if="breakdown.warningsForEvent(selectedEvent).length" class="chip-row calc-side-skill-warnings">
              <NTag
                v-for="warning in breakdown.warningsForEvent(selectedEvent)"
                :key="warning"
                type="warning"
                size="small"
                round
              >{{ warning }}</NTag>
            </div>
            <div class="calc-side-skill-controls">
              <div class="calc-side-inline-field">
                <span>暴击模式</span>
                <NSelect
                  size="small"
                  :value="selectedEvent?.critMode ?? 'expected'"
                  :options="critOptionsForEvent(selectedEvent)"
                  aria-label="暴击模式"
                  @update:value="emit('update-event', { critMode: $event })"
                />
              </div>
              <div v-if="!breakdown.skillCategoryOptions.value.length" class="calc-side-inline-field">
                <span>技能倍率%</span>
                <NInputNumber
                  size="small"
                  :value="selectedEvent?.skillMultiplier ?? 100"
                  :min="0"
                  :step="0.1"
                  aria-label="技能倍率百分比"
                  @update:value="emit('update-event', { skillMultiplier: Number($event ?? 0) })"
                />
              </div>
            </div>
          </div>
          <SkillCatalogPanel
            v-if="breakdown.skillCategoryOptions.value.length"
            :skill-catalog="skillCatalog"
            :skill-levels="skillLevels"
            :cinema-level="cinemaLevel"
            mode="replace"
            :active-skill-ref="selectedEvent?.skillRef"
            @pick="emit('apply-skill', $event)"
          />
        </div>

        <!-- 异常 / 紊乱 / 乱流 / 异放 / 耀变 / 预设组合编辑 -->
        <div v-else class="calc-editor-scroll">
          <NScrollbar class="calc-pane-scrollbar">
            <div class="calc-editor-body calc-editor-body--compact section-band">
              <CalculationEventInspector
                :event="selectedEvent"
                :readonly="false"
                layout="side"
                :agent="agent"
                :meta="meta"
                :skill-catalog="skillCatalog"
                :skill-levels="skillLevels"
                :cinema-level="cinemaLevel"
                :combat-effects="combatEffects"
                :release-context="releaseContext"
                :release-snapshot-error="releaseSnapshotError"
                @update-event="(patch, opts) => emit('update-event', patch, opts)"
                @update-count="emit('update-count', $event)"
                @update-settlement-type="emit('update-settlement-type', $event)"
                @update-skill-group="emit('update-skill-group', $event)"
                @update-turbulence-effect="emit('update-turbulence-effect', $event)"
                @update-release-source-agent="emit('update-release-source-agent', $event)"
                @update-release-profile="emit('update-release-profile', $event)"
                @refresh-release-snapshot="emit('refresh-release-snapshot')"
                @update-disorder-effect="emit('update-disorder-effect', $event)"
                @update-disorder-type="emit('update-disorder-type', $event)"
                @update-polarized-ratio="emit('update-polarized-ratio', $event)"
                @update-polarized-skill="emit('update-polarized-skill', $event)"
                @update-additional-proficiency="emit('update-additional-proficiency', $event)"
                @update-elapsed-seconds="emit('update-elapsed-seconds', $event)"
              />
            </div>
          </NScrollbar>
        </div>
      </div>
    </aside>

    <CalculationFloatingMenus
      :overlay-portal-target="overlayPortalTarget"
      :header-menu-open="headerMenuOpen"
      :header-menu-pos="headerMenuPos"
      :custom-anomaly-add-options="customAnomalyAddOptions"
      :skill-groups="breakdown.skillGroups.value"
      :expanded-preset-ids="expandedPresetIds"
      :skill-group-child-events="breakdown.skillGroupChildEvents"
      :skill-group-child-title="breakdown.skillGroupChildTitle"
      :row-menu-event-id="rowMenuEventId"
      :row-menu-pos="rowMenuPos"
      :events="events"
      @add-anomaly="handleAddAnomaly"
      @toggle-preset-preview="togglePresetPreview"
      @add-preset="handleAddPreset"
      @edit-event="openEditEvent"
      @insert-after="setInsertAfterEvent"
      @move-event="(id, delta) => emit('move-event', id, delta)"
      @duplicate-event="handleDuplicateEvent"
      @remove-event="handleRemoveEvent"
      @close="closeFloatingMenus"
    />
  </div>
</template>

<style scoped>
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

.calc-bulk-stun-actions {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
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

.calculation-turbulence-note {
  padding: 10px 12px;
  border: 1px solid var(--app-amber-line);
  border-radius: var(--app-radius-sm);
  background: var(--app-amber-soft);
  color: var(--app-amber-strong);
  font-size: 12px;
  line-height: 1.6;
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

.calc-col-num {
  text-align: right;
}

.calc-col-center {
  text-align: center;
}

.calc-col-right {
  text-align: right;
}

.calc-rail-scroll,
.calc-editor-scroll {
  display: flex;
  flex-direction: column;
  flex: 1 1 0;
  min-height: 0;
  min-width: 0;
}

.calc-rail-scroll .calc-pane-scrollbar,
.calc-editor-scroll .calc-pane-scrollbar {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  height: auto;
  min-height: 0;
  min-width: 0;
}

.calc-rail-scroll .calc-pane-scrollbar :deep(> .n-scrollbar-container),
.calc-editor-scroll .calc-pane-scrollbar :deep(> .n-scrollbar-container) {
  flex: 1 1 auto;
  height: auto;
  min-height: 0;
  overscroll-behavior: contain;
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

.calculation-event-empty {
  margin: 10px;
  padding: 18px 12px;
  border: 1px dashed var(--app-border);
  border-radius: var(--app-radius);
  color: var(--app-muted);
  text-align: center;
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

.calc-editor-body {
  display: grid;
  gap: 14px;
  padding: 14px 16px 16px;
  min-width: 0;
}

.calc-editor-body--compact {
  padding: 10px 12px 14px;
  gap: 10px;
}

@media (max-width: 860px), (max-height: 620px) {
  .calc-custom-shell {
    display: flex;
    flex-direction: column;
    flex: 0 0 auto;
    overflow: visible;
    gap: 10px;
  }

  .calc-custom-table-pane,
  .calc-custom-side-pane,
  .calc-side-inner,
  .calc-side-catalog-body,
  .calc-side-skill-edit {
    flex: 0 0 auto;
    overflow: visible;
  }

  .calc-rail-scroll,
  .calc-editor-scroll {
    flex: none;
  }

  .calc-custom-side-pane :deep(.skill-catalog),
  .calc-custom-side-pane :deep(.skill-catalog-scroll) {
    flex: 0 0 auto;
    height: auto;
    min-height: auto;
    overflow: visible;
  }

  .calc-rail-scroll .calc-pane-scrollbar,
  .calc-editor-scroll .calc-pane-scrollbar,
  .calc-custom-side-pane :deep(.skill-catalog-scrollbar) {
    display: block;
    flex: none;
    height: auto;
    overflow: visible;
  }

  .calc-rail-scroll .calc-pane-scrollbar :deep(> .n-scrollbar-container),
  .calc-editor-scroll .calc-pane-scrollbar :deep(> .n-scrollbar-container),
  .calc-custom-side-pane :deep(.skill-catalog-scrollbar > .n-scrollbar-container) {
    height: auto !important;
    max-height: none !important;
    overflow: visible !important;
  }

  .calc-rail-scroll .calc-pane-scrollbar :deep(> .n-scrollbar-rail),
  .calc-editor-scroll .calc-pane-scrollbar :deep(> .n-scrollbar-rail),
  .calc-custom-side-pane :deep(.skill-catalog-scrollbar > .n-scrollbar-rail) {
    display: none;
  }
}
</style>
