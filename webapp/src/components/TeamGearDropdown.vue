<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue"
import ImageAvatar from "@/components/ImageAvatar.vue"

export type GearDropdownChip = {
  id: string
  name: string
  icon?: string
  roundIcon?: boolean
}

const props = withDefaults(defineProps<{
  open: boolean
  label: string
  placeholder?: string
  actionText?: string
  compactTrigger?: boolean
  selectedItems?: GearDropdownChip[]
  triggerTestid: string
  panelTestid: string
  teleportTo?: HTMLElement | string | null
  panelMinWidth?: number
  panelMaxWidth?: number
  maxVisibleChips?: number
}>(), {
  placeholder: "",
  actionText: "+ 选择",
  compactTrigger: false,
  selectedItems: () => [],
  teleportTo: "body",
  panelMinWidth: 340,
  panelMaxWidth: 460,
  maxVisibleChips: 2,
})

const emit = defineEmits<{
  "update:open": [value: boolean]
  remove: [id: string]
}>()

function isVitestEnv() {
  return Boolean((import.meta as any).env?.VITEST)
}

const isTestEnv = computed(() => isVitestEnv())
const triggerRef = ref<HTMLElement | null>(null)
const panelRef = ref<HTMLElement | null>(null)
const panelStyle = ref<Record<string, string>>({})

const TRACK_WINDOW_MS = 360
let trackingRafId: number | null = null
let trackingStartTime = 0
let lastTriggerRect: { top: number, left: number, width: number, height: number } | null = null
let triggerResizeObserver: ResizeObserver | null = null
let transitionTargetEl: HTMLElement | null = null
let unmounted = false

const visibleChips = computed(() => props.selectedItems.slice(0, props.maxVisibleChips))
const overflowCount = computed(() => Math.max(0, props.selectedItems.length - props.maxVisibleChips))

function updatePanelPosition() {
  if (isVitestEnv() || !props.open) return
  const trigger = triggerRef.value
  if (!trigger) return
  const rect = trigger.getBoundingClientRect()
  lastTriggerRect = {
    top: rect.top,
    left: rect.left,
    width: rect.width,
    height: rect.height,
  }
  const viewportW = window.innerWidth
  const viewportH = window.innerHeight
  const margin = 12
  const gap = 6
  const maxAllowedW = Math.max(240, viewportW - margin * 2)
  const targetW = Math.min(maxAllowedW, Math.max(rect.width, props.panelMinWidth), props.panelMaxWidth)
  let left = rect.left
  if (left + targetW > viewportW - margin) {
    left = Math.max(margin, rect.right - targetW)
  }
  if (left + targetW > viewportW - margin) {
    left = Math.max(margin, viewportW - margin - targetW)
  }

  const spaceBelow = Math.max(0, viewportH - rect.bottom - margin - gap)
  const spaceAbove = Math.max(0, rect.top - margin - gap)
  const openAbove = spaceBelow < 230 && spaceAbove > spaceBelow
  const availableSpace = Math.floor(openAbove ? spaceAbove : spaceBelow)
  const maxHeight = Math.max(120, Math.min(420, availableSpace))

  panelStyle.value = openAbove
    ? {
        position: "fixed",
        left: `${Math.round(left)}px`,
        bottom: `${Math.round(viewportH - rect.top + gap)}px`,
        width: `${Math.round(targetW)}px`,
        maxHeight: `${maxHeight}px`,
        zIndex: "4000",
      }
    : {
        position: "fixed",
        left: `${Math.round(left)}px`,
        top: `${Math.round(rect.bottom + gap)}px`,
        width: `${Math.round(targetW)}px`,
        maxHeight: `${maxHeight}px`,
        zIndex: "4000",
      }
}

function hasRectMoved(next: DOMRect, prev: { top: number, left: number, width: number, height: number } | null) {
  if (!prev) return true
  return Math.abs(next.top - prev.top) > 0.25
    || Math.abs(next.left - prev.left) > 0.25
    || Math.abs(next.width - prev.width) > 0.25
    || Math.abs(next.height - prev.height) > 0.25
}

function handleTransitionEnd(event: Event) {
  if (!props.open || isVitestEnv()) return
  if (event.target instanceof Node && panelRef.value?.contains(event.target)) return
  updatePanelPosition()
}

function stopPositionTracking() {
  if (trackingRafId !== null && typeof cancelAnimationFrame === "function") {
    cancelAnimationFrame(trackingRafId)
  }
  trackingRafId = null
  lastTriggerRect = null
  if (triggerResizeObserver) {
    triggerResizeObserver.disconnect()
    triggerResizeObserver = null
  }
  if (transitionTargetEl) {
    transitionTargetEl.removeEventListener("transitionend", handleTransitionEnd)
    transitionTargetEl.removeEventListener("animationend", handleTransitionEnd)
    transitionTargetEl = null
  }
}

function startPositionTracking() {
  stopPositionTracking()
  if (isVitestEnv() || !props.open) return
  const trigger = triggerRef.value
  if (!trigger) return

  updatePanelPosition()

  transitionTargetEl = (trigger.closest(".n-modal") as HTMLElement | null)
    ?? (trigger.closest(".n-modal-container, .n-modal-body-wrapper, .n-drawer") as HTMLElement | null)
    ?? trigger.parentElement
  if (transitionTargetEl) {
    transitionTargetEl.addEventListener("transitionend", handleTransitionEnd)
    transitionTargetEl.addEventListener("animationend", handleTransitionEnd)
  }

  if (typeof ResizeObserver !== "undefined") {
    triggerResizeObserver = new ResizeObserver(() => {
      if (props.open && !unmounted) updatePanelPosition()
    })
    triggerResizeObserver.observe(trigger)
  }

  if (typeof requestAnimationFrame === "function") {
    const nowMs = () => (typeof performance !== "undefined" ? performance.now() : Date.now())
    trackingStartTime = nowMs()
    const trackStep = () => {
      trackingRafId = null
      if (unmounted || !props.open || !triggerRef.value) return
      const rect = triggerRef.value.getBoundingClientRect()
      if (hasRectMoved(rect, lastTriggerRect)) {
        updatePanelPosition()
      }
      if (nowMs() - trackingStartTime < TRACK_WINDOW_MS) {
        trackingRafId = requestAnimationFrame(trackStep)
      }
    }
    trackingRafId = requestAnimationFrame(trackStep)
  }
}

function toggleOpen() {
  emit("update:open", !props.open)
}

function closeDropdown(restoreFocus = false) {
  if (!props.open) return
  emit("update:open", false)
  if (restoreFocus) {
    void nextTick(() => triggerRef.value?.focus())
  }
}

function handlePointerDown(event: PointerEvent) {
  if (!props.open) return
  const target = event.target as Node | null
  if (!target) return
  if (triggerRef.value?.contains(target) || panelRef.value?.contains(target)) return
  closeDropdown(false)
}

function handleKeydown(event: KeyboardEvent) {
  if (!props.open || event.key !== "Escape") return
  event.preventDefault()
  event.stopPropagation()
  event.stopImmediatePropagation()
  closeDropdown(true)
}

function handleViewportChange(event?: Event) {
  if (!props.open) return
  if (event?.target instanceof Node && panelRef.value?.contains(event.target)) return
  updatePanelPosition()
}

function attachListeners() {
  window.addEventListener("pointerdown", handlePointerDown, true)
  window.addEventListener("keydown", handleKeydown, true)
  window.addEventListener("resize", handleViewportChange, { passive: true })
  window.addEventListener("scroll", handleViewportChange, true)
}

function detachListeners() {
  window.removeEventListener("pointerdown", handlePointerDown, true)
  window.removeEventListener("keydown", handleKeydown, true)
  window.removeEventListener("resize", handleViewportChange)
  window.removeEventListener("scroll", handleViewportChange, true)
}

watch(() => props.open, async isOpen => {
  if (isOpen) {
    attachListeners()
    await nextTick()
    if (unmounted || !props.open) return
    startPositionTracking()
  } else {
    stopPositionTracking()
    detachListeners()
  }
}, { immediate: true })

watch(() => props.selectedItems.length, async () => {
  if (props.open) {
    await nextTick()
    if (!unmounted && props.open) updatePanelPosition()
  }
})

onBeforeUnmount(() => {
  unmounted = true
  stopPositionTracking()
  detachListeners()
})
</script>

<template>
  <div class="tgd-field" :class="{ 'tgd-field--compact': compactTrigger }">
    <button
      v-if="compactTrigger"
      ref="triggerRef"
      type="button"
      class="tgd-compact-btn"
      :class="{ 'is-open': open, 'has-value': selectedItems.length > 0 }"
      :aria-expanded="open"
      aria-haspopup="dialog"
      :aria-label="label"
      :data-testid="triggerTestid"
      @click="toggleOpen"
    >
      <span>{{ actionText }}</span>
      <span class="tgd-caret" aria-hidden="true">▾</span>
    </button>

    <template v-else>
      <div class="tgd-label-row">
        <span class="tgd-label">{{ label }}</span>
        <span v-if="selectedItems.length" class="tgd-count">{{ selectedItems.length }}</span>
      </div>

      <div
        ref="triggerRef"
        role="button"
        tabindex="0"
        class="tgd-trigger"
        :class="{ 'is-open': open, 'has-value': selectedItems.length > 0 }"
        :aria-expanded="open"
        aria-haspopup="dialog"
        :aria-label="label"
        :data-testid="triggerTestid"
        @click="toggleOpen"
        @keydown.enter.self.prevent="toggleOpen"
        @keydown.space.self.prevent="toggleOpen"
      >
        <div v-if="selectedItems.length" class="tgd-chips">
          <span
            v-for="item in visibleChips"
            :key="item.id"
            class="tgd-chip"
            :title="item.name"
          >
            <ImageAvatar
              v-if="item.icon"
              :src="item.icon"
              :name="item.name"
              :size="18"
              :round="item.roundIcon"
            />
            <span class="tgd-chip-name">{{ item.name }}</span>
            <button
              type="button"
              class="tgd-chip-remove"
              :aria-label="`移除${item.name}`"
              @click.stop="emit('remove', item.id)"
            >×</button>
          </span>
          <span
            v-if="overflowCount > 0"
            class="tgd-overflow-pill"
            :data-testid="`${triggerTestid}-overflow`"
            :title="selectedItems.slice(maxVisibleChips).map(i => i.name).join('、')"
          >+{{ overflowCount }}</span>
        </div>
        <span v-else class="tgd-placeholder">{{ placeholder }}</span>
        <span class="tgd-caret" aria-hidden="true">▾</span>
      </div>
    </template>

    <Teleport :to="teleportTo || 'body'" :disabled="isTestEnv || !teleportTo">
      <div
        v-if="open"
        ref="panelRef"
        class="tgd-panel"
        :style="panelStyle"
        :data-testid="panelTestid"
        role="dialog"
        :aria-label="label"
      >
        <slot />
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.tgd-field {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
}

.tgd-field--compact {
  flex: 0 0 auto;
}

.tgd-compact-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 27px;
  padding: 0 9px;
  border: 1px solid var(--app-blue-line);
  border-radius: 7px;
  background: var(--app-accent-surface);
  color: var(--app-blue-strong);
  font: inherit;
  font-size: 12px;
  font-weight: 700;
  white-space: nowrap;
  cursor: pointer;
  transition: border-color 0.14s ease, background-color 0.14s ease, box-shadow 0.14s ease;
}

.tgd-compact-btn:hover {
  border-color: var(--app-blue);
  background: var(--app-blue-soft);
}

.tgd-compact-btn.is-open,
.tgd-compact-btn:focus-visible {
  border-color: var(--app-blue);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--app-blue) 22%, transparent);
  outline: none;
}

.tgd-compact-btn.is-open .tgd-caret {
  transform: rotate(180deg);
  color: var(--app-blue-strong);
}

.tgd-label-row {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.tgd-label {
  font-size: 12px;
  font-weight: 750;
  color: var(--app-text-secondary);
}

.tgd-count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 18px;
  height: 17px;
  padding: 0 5px;
  border-radius: 999px;
  background: var(--app-blue-soft);
  color: var(--app-blue-strong);
  font-size: 11px;
  font-weight: 750;
  line-height: 1;
}

.tgd-trigger {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  min-height: 38px;
  min-width: 0;
  padding: 4px 8px;
  border: 1px solid var(--app-border-strong);
  border-radius: 9px;
  background: var(--app-panel);
  color: var(--app-text);
  cursor: pointer;
  transition: border-color 0.14s ease, box-shadow 0.14s ease;
}

.tgd-trigger:hover {
  border-color: var(--app-blue-line);
}

.tgd-trigger.is-open,
.tgd-trigger:focus-visible {
  border-color: var(--app-blue);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--app-blue) 18%, transparent);
  outline: none;
}

.tgd-chips {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  align-items: center;
  flex-wrap: nowrap;
  gap: 5px;
  overflow: hidden;
}

.tgd-chip {
  flex: 0 1 auto;
  min-width: 0;
  max-width: 148px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  padding: 0 5px 0 4px;
  border: 1px solid var(--app-border);
  border-radius: 7px;
  background: var(--app-panel-muted);
  color: var(--app-text);
  font-size: 12px;
  font-weight: 650;
}

.tgd-chip :deep(.avatar) {
  flex: 0 0 auto;
  border-width: 0;
}

.tgd-chip-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tgd-chip-remove {
  flex: 0 0 auto;
  display: inline-grid;
  place-items: center;
  width: 16px;
  height: 16px;
  padding: 0;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--app-muted);
  font: inherit;
  font-size: 13px;
  line-height: 1;
  cursor: pointer;
}

.tgd-chip-remove:hover {
  background: var(--app-red-soft);
  color: var(--app-red-strong);
}

.tgd-overflow-pill {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  height: 24px;
  padding: 0 7px;
  border: 1px solid var(--app-blue-line);
  border-radius: 999px;
  background: var(--app-blue-soft);
  color: var(--app-blue-strong);
  font-size: 11px;
  font-weight: 750;
  white-space: nowrap;
}

.tgd-placeholder {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--app-muted);
  font-size: 12.5px;
}

.tgd-caret {
  flex: 0 0 auto;
  color: var(--app-muted);
  font-size: 12px;
  line-height: 1;
  transition: transform 0.14s ease;
}

.tgd-trigger.is-open .tgd-caret {
  transform: rotate(180deg);
  color: var(--app-blue);
}
</style>

<style>
.tgd-panel {
  display: flex;
  flex-direction: column;
  min-width: 0;
  overflow: hidden;
  border: 1px solid var(--app-border-strong);
  border-radius: 11px;
  background: var(--app-panel);
  color: var(--app-text);
  box-shadow: 0 12px 32px rgba(15, 23, 42, 0.18), 0 2px 6px rgba(15, 23, 42, 0.08);
}

[data-theme="dark"] .tgd-panel {
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.55), 0 0 0 1px rgba(255, 255, 255, 0.06);
}
</style>
