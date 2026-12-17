<script setup lang="ts">
import { computed, ref, watch } from "vue"
import { NPopover } from "naive-ui"
import { skillTargetParts } from "./buffPickerHelpers"

const props = defineProps<{
  text: string
}>()

const parts = computed(() => skillTargetParts(props.text))
const hovered = ref(false)
const pinned = ref(false)
const focused = ref(false)
const isOpen = computed(() => pinned.value || hovered.value || focused.value)

watch(() => props.text, () => {
  hovered.value = false
  pinned.value = false
  focused.value = false
})

function handlePopoverShow(value: boolean) {
  hovered.value = value
}

function handleToggleClick() {
  if (pinned.value) {
    pinned.value = false
    hovered.value = false
    focused.value = false
    return
  }
  pinned.value = true
}

function handleClickOutside() {
  if (!isOpen.value) return
  pinned.value = false
  hovered.value = false
  focused.value = false
}

function handleFocus(event: FocusEvent) {
  const target = event.target as HTMLElement | null
  let isFocusVisible = false
  try {
    isFocusVisible = Boolean(target?.matches?.(":focus-visible"))
  } catch {
    isFocusVisible = false
  }
  if (isFocusVisible) {
    focused.value = true
  }
}

function handleBlur() {
  focused.value = false
}

function handleKeydown(event: KeyboardEvent) {
  if (event.key === "Escape" && isOpen.value) {
    event.stopPropagation()
    pinned.value = false
    hovered.value = false
    focused.value = false
  }
}
</script>

<template>
  <span v-if="!parts">{{ text }}</span>
  <span v-else class="buff-effect-text">
    {{ parts.head }}<NPopover
      :show="isOpen"
      trigger="hover"
      placement="top-start"
      :delay="120"
      :duration="160"
      :show-arrow="false"
      @update:show="handlePopoverShow"
      @clickoutside="handleClickOutside"
    >
      <template #trigger>
        <button
          type="button"
          class="skill-target-toggle"
          :class="{ 'is-open': isOpen, 'is-pinned': pinned }"
          :aria-expanded="isOpen"
          aria-haspopup="dialog"
          @click.stop="handleToggleClick"
          @focus="handleFocus"
          @blur="handleBlur"
          @keydown="handleKeydown"
        >适用 {{ parts.skills.length }} 个技能</button>
      </template>
      <div class="skill-target-popover" role="region" :aria-label="`适用 ${parts.skills.length} 个技能`">
        <div class="skill-target-popover-header">
          <span class="skill-target-popover-title">适用技能</span>
          <span class="skill-target-popover-count">{{ parts.skills.length }} 项</span>
        </div>
        <ul class="skill-target-popover-list">
          <li
            v-for="(skill, index) in parts.skills"
            :key="`${index}-${skill}`"
            class="skill-target-popover-item"
          >{{ skill }}</li>
        </ul>
      </div>
    </NPopover>{{ parts.tail }}
  </span>
</template>

<style scoped>
.buff-effect-text {
  min-width: 0;
  overflow-wrap: anywhere;
}

.skill-target-toggle {
  display: inline-flex;
  align-items: center;
  margin: 0 3px;
  padding: 1px 8px;
  border: 1px solid var(--app-blue-line);
  border-radius: 999px;
  background: var(--app-blue-soft);
  color: var(--app-blue-strong);
  font: inherit;
  font-size: 12px;
  font-weight: 650;
  line-height: 1.45;
  vertical-align: baseline;
  cursor: pointer;
  transition: border-color 0.14s ease, background-color 0.14s ease, box-shadow 0.14s ease;
}

.skill-target-toggle:hover,
.skill-target-toggle.is-open {
  border-color: var(--app-blue);
  background: color-mix(in srgb, var(--app-blue-soft) 74%, var(--app-blue) 14%);
}

.skill-target-toggle.is-pinned {
  border-color: var(--app-blue);
  box-shadow: 0 0 0 1px var(--app-blue-line);
}

.skill-target-toggle:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 1px;
}

@media (prefers-reduced-motion: reduce) {
  .skill-target-toggle {
    transition: none;
  }
}
</style>

<style>
.skill-target-popover {
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: min(340px, calc(100vw - 32px));
  color: var(--app-text);
  font-size: 12.5px;
  line-height: 1.5;
}

.skill-target-popover-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-bottom: 6px;
  border-bottom: 1px solid var(--app-border);
}

.skill-target-popover-title {
  font-size: 12px;
  font-weight: 700;
  color: var(--app-text);
}

.skill-target-popover-count {
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--app-panel-muted);
  border: 1px solid var(--app-border);
  color: var(--app-muted);
  font-size: 11px;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
}

.skill-target-popover-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: min(260px, 42vh);
  overflow-y: auto;
}

.skill-target-popover-item {
  position: relative;
  padding: 2px 4px 2px 14px;
  border-radius: 6px;
  color: var(--app-text-secondary);
  font-weight: 500;
  overflow-wrap: anywhere;
}

.skill-target-popover-item::before {
  content: "";
  position: absolute;
  left: 3px;
  top: 0.72em;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--app-blue);
  opacity: 0.75;
}
</style>
