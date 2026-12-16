<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from "vue"
import { NButton } from "naive-ui"

const props = withDefaults(defineProps<{
  open: boolean
  teleportTo?: HTMLElement | string | null
  triggerTestid?: string
  panelTestid?: string
  hasAlert?: boolean
}>(), {
  teleportTo: "body",
  triggerTestid: "team-more-trigger",
  panelTestid: "team-more-menu",
  hasAlert: false,
})

const emit = defineEmits<{
  "update:open": [value: boolean]
}>()

const isTestEnv = Boolean((import.meta as any).env?.VITEST)
const triggerWrapRef = ref<HTMLElement | null>(null)
const panelRef = ref<HTMLElement | null>(null)
const panelStyle = ref<Record<string, string>>({})

function updatePosition() {
  if (isTestEnv || !props.open) return
  const trigger = triggerWrapRef.value
  if (!trigger) return
  const rect = trigger.getBoundingClientRect()
  const viewportW = window.innerWidth
  const viewportH = window.innerHeight
  const margin = 12
  const gap = 6
  const width = Math.min(310, Math.max(248, viewportW - margin * 2))
  let left = rect.right - width
  if (left < margin) left = margin
  if (left + width > viewportW - margin) left = Math.max(margin, viewportW - margin - width)
  const spaceBelow = viewportH - rect.bottom - margin - gap
  const openAbove = spaceBelow < 180 && rect.top - margin - gap > spaceBelow
  panelStyle.value = openAbove
    ? {
        position: "fixed",
        left: `${Math.round(left)}px`,
        bottom: `${Math.round(viewportH - rect.top + gap)}px`,
        width: `${Math.round(width)}px`,
        zIndex: "4000",
      }
    : {
        position: "fixed",
        left: `${Math.round(left)}px`,
        top: `${Math.round(rect.bottom + gap)}px`,
        width: `${Math.round(width)}px`,
        zIndex: "4000",
      }
}

function close(restoreFocus = false) {
  if (!props.open) return
  emit("update:open", false)
  if (restoreFocus) {
    void nextTick(() => {
      const btn = triggerWrapRef.value?.querySelector("button")
      btn?.focus()
    })
  }
}

function handlePointerDown(event: PointerEvent) {
  if (!props.open) return
  const target = event.target as Node | null
  if (!target) return
  if (triggerWrapRef.value?.contains(target) || panelRef.value?.contains(target)) return
  if (target instanceof Element && target.closest(".n-select-menu, .v-binder-follower-container, .n-popover")) return
  close(false)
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

function handleKeydown(event: KeyboardEvent) {
  if (!props.open || event.key !== "Escape") return
  if (hasOpenNaiveDropdown()) return
  event.preventDefault()
  event.stopPropagation()
  event.stopImmediatePropagation()
  close(true)
}

function handleViewportChange(event?: Event) {
  if (!props.open) return
  if (event?.target instanceof Node && panelRef.value?.contains(event.target)) return
  updatePosition()
}

function attach() {
  window.addEventListener("pointerdown", handlePointerDown, true)
  window.addEventListener("keydown", handleKeydown, true)
  window.addEventListener("resize", handleViewportChange, { passive: true })
  window.addEventListener("scroll", handleViewportChange, true)
}

function detach() {
  window.removeEventListener("pointerdown", handlePointerDown, true)
  window.removeEventListener("keydown", handleKeydown, true)
  window.removeEventListener("resize", handleViewportChange)
  window.removeEventListener("scroll", handleViewportChange, true)
}

watch(() => props.open, async isOpen => {
  if (isOpen) {
    attach()
    await nextTick()
    updatePosition()
  } else {
    detach()
  }
}, { immediate: true })

onBeforeUnmount(() => detach())
</script>

<template>
  <span ref="triggerWrapRef" class="tmm-wrap">
    <NButton
      size="tiny"
      secondary
      class="tmm-trigger"
      :class="{ 'is-open': open, 'has-alert': hasAlert }"
      :aria-expanded="open"
      aria-haspopup="dialog"
      :data-testid="triggerTestid"
      @click="emit('update:open', !open)"
    >更多 ▾</NButton>
    <Teleport :to="teleportTo || 'body'" :disabled="isTestEnv || !teleportTo">
      <div
        v-if="open"
        ref="panelRef"
        class="tmm-panel"
        :style="panelStyle"
        :data-testid="panelTestid"
        role="dialog"
        aria-label="更多队友选项"
      >
        <slot />
      </div>
    </Teleport>
  </span>
</template>

<style scoped>
.tmm-wrap {
  position: relative;
  display: inline-flex;
  flex: 0 0 auto;
}

.tmm-trigger.has-alert {
  color: var(--app-amber-strong);
}
</style>

<style>
.tmm-panel {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  border: 1px solid var(--app-border-strong);
  border-radius: 10px;
  background: var(--app-panel);
  color: var(--app-text);
  box-shadow: 0 12px 30px rgba(15, 23, 42, 0.18), 0 2px 6px rgba(15, 23, 42, 0.08);
}

[data-theme="dark"] .tmm-panel {
  box-shadow: 0 16px 38px rgba(0, 0, 0, 0.55), 0 0 0 1px rgba(255, 255, 255, 0.06);
}
</style>
