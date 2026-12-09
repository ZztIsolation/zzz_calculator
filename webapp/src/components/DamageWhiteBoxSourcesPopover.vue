<script setup lang="ts">
import { computed, ref } from "vue"
import { NPopover } from "naive-ui"
import { ChevronDown } from "lucide-vue-next"
import { formatNumber } from "@/utils/format"

const props = defineProps<{
  label: string
  sources: any[]
  sourceGroups?: any[]
  open: boolean
  compact?: boolean
}>()

const emit = defineEmits<{
  open: []
  toggle: []
  scheduleClose: []
  triggerBlur: [relatedTarget: EventTarget | null]
  enterPopover: []
  leavePopover: []
  close: []
}>()

const triggerRef = ref<HTMLButtonElement | null>(null)

const resolvedGroups = computed<any[]>(() => {
  if (Array.isArray(props.sourceGroups) && props.sourceGroups.length) {
    return props.sourceGroups
  }
  if (!props.sources?.length) return []
  return [{
    key: "default",
    label: "",
    totalDisplayValue: "",
    note: "",
    items: props.sources,
  }]
})

function handleClickOutside(event: MouseEvent) {
  // NPopover 在 trigger="manual" 下不排除触发按钮自身；命中触发按钮时交由 @click 的 toggle 处理，避免 mouseup 先关、click 再开的竞态。
  const target = event.target
  if (target instanceof Node && triggerRef.value?.contains(target)) return
  emit("close")
}

function handleBlur(event: FocusEvent) {
  emit("triggerBlur", event.relatedTarget)
}

function formatPercent(value: number): string {
  const number = Number(value) * 100
  return `${Number.isInteger(number) ? number : Number(number.toFixed(2))}%`
}

function sourceMeta(source: any): string {
  const parts: string[] = []
  const coverage = Number(source?.coverage ?? 1)
  if (Number.isFinite(coverage) && coverage !== 1) parts.push(`覆盖率 ${formatPercent(coverage)}`)
  const stacks = Number(source?.stacks ?? 1)
  if (Number.isFinite(stacks) && stacks !== 1) parts.push(`层数 ×${formatNumber(stacks, 2)}`)
  const modifierFactor = Number(source?.buffModifierFactor ?? 1)
  if (Number.isFinite(modifierFactor) && modifierFactor !== 1) parts.push(`修正 ×${formatNumber(modifierFactor, 4)}`)
  const condition = String(source?.condition ?? "").trim()
  if (condition) parts.push(condition)
  return parts.join(" · ")
}

function categoryBadgeClass(source: any): string {
  const cat = String(source?.category ?? "")
  if (cat === "wEngine" || cat === "wEngineTeam") return "damage-source-badge--wengine"
  if (cat === "driveDisc" || cat === "driveDiscSet" || cat === "driveDiscSetTeam") return "damage-source-badge--disc"
  if (cat === "agent" || cat === "base") return "damage-source-badge--agent"
  if (cat === "teammate" || cat === "field" || cat === "boss") return "damage-source-badge--team"
  return "damage-source-badge--neutral"
}
</script>

<template>
  <NPopover
    trigger="manual"
    :show="open"
    placement="bottom-end"
    :style="{ padding: '10px 12px', maxWidth: 'min(420px, calc(100vw - 32px))' }"
    @clickoutside="handleClickOutside"
  >
    <template #trigger>
      <button
        ref="triggerRef"
        type="button"
        class="damage-source-trigger"
        :class="{
          'damage-source-trigger--open': open,
          'damage-source-trigger--compact': compact,
        }"
        data-testid="damage-source-trigger"
        :aria-label="`${label}来源${sources.length}项`"
        :aria-expanded="open"
        @mouseenter="emit('open')"
        @mouseleave="emit('scheduleClose')"
        @focus="emit('open')"
        @blur="handleBlur"
        @click.stop="emit('toggle')"
      >
        <span>来源 {{ sources.length }}</span>
        <ChevronDown :size="12" aria-hidden="true" />
      </button>
    </template>
    <div
      class="damage-source-popover"
      role="region"
      :aria-label="`${label}来源明细`"
      @mouseenter="emit('enterPopover')"
      @mouseleave="emit('leavePopover')"
    >
      <strong class="damage-source-popover-title">{{ label }}来源</strong>
      <div class="damage-source-list">
        <section
          v-for="group in resolvedGroups"
          :key="group.key"
          class="damage-source-group"
        >
          <header v-if="group.label" class="damage-source-group-header">
            <div class="damage-source-group-title">
              <span>{{ group.label }}</span>
              <span v-if="group.note" class="damage-source-group-note">{{ group.note }}</span>
            </div>
            <strong v-if="group.totalDisplayValue" class="damage-source-group-total num">合计 {{ group.totalDisplayValue }}</strong>
          </header>
          <div class="damage-source-group-items">
            <div v-for="source in group.items" :key="source.id" class="damage-source-item">
              <div class="damage-source-item-label">
                <span
                  v-if="source.categoryLabel"
                  class="damage-source-badge"
                  :class="categoryBadgeClass(source)"
                >
                  {{ source.categoryLabel }}
                </span>
                <span class="damage-source-item-name">{{ source.label }}</span>
              </div>
              <b class="num">{{ source.displayValue }}</b>
              <small v-if="sourceMeta(source)">{{ sourceMeta(source) }}</small>
            </div>
          </div>
        </section>
      </div>
    </div>
  </NPopover>
</template>

<style scoped>
.damage-source-trigger {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 28px;
  padding: 3px 10px;
  border: 1px solid var(--app-blue-line);
  border-radius: 999px;
  background: var(--app-blue-soft);
  color: var(--app-blue-strong);
  cursor: pointer;
  font-size: 12px;
  font-weight: 700;
  line-height: 1.25;
  white-space: nowrap;
  transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease;
}

.damage-source-trigger--compact {
  min-height: 26px;
  padding: 2px 9px;
}

.damage-source-trigger svg {
  flex: 0 0 auto;
  transition: transform 0.15s ease;
}

.damage-source-trigger--open svg {
  transform: rotate(180deg);
}

.damage-source-trigger:hover,
.damage-source-trigger:focus-visible,
.damage-source-trigger--open {
  border-color: var(--app-blue);
  background: var(--app-blue-soft);
  color: var(--app-blue-strong);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--app-blue) 18%, transparent);
}

.damage-source-trigger:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 1px;
}

.damage-source-popover {
  display: grid;
  min-width: 240px;
  max-width: min(396px, calc(100vw - 56px));
  gap: 8px;
  color: var(--app-text);
  pointer-events: auto;
}

.damage-source-popover-title {
  padding-bottom: 6px;
  border-bottom: 1px solid var(--app-border);
  color: var(--app-text);
  font-size: 13px;
  font-weight: 700;
}

.damage-source-list {
  display: grid;
  min-width: 0;
  max-height: min(56vh, 400px);
  gap: 10px;
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding-right: 4px;
  scrollbar-color: var(--app-border-strong) transparent;
  scrollbar-width: thin;
}

.damage-source-list::-webkit-scrollbar {
  width: 6px;
}

.damage-source-list::-webkit-scrollbar-track {
  background: transparent;
}

.damage-source-list::-webkit-scrollbar-thumb {
  border-radius: 999px;
  background: var(--app-border-strong);
}

.damage-source-group {
  display: grid;
  min-width: 0;
  gap: 6px;
}

.damage-source-group + .damage-source-group {
  padding-top: 8px;
  border-top: 1px dashed var(--app-border);
}

.damage-source-group-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 4px 8px;
  min-width: 0;
  padding: 4px 7px;
  border: 1px solid var(--app-border);
  border-radius: 6px;
  background: var(--app-panel-sunken);
}

.damage-source-group-title {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  min-width: 0;
  color: var(--app-text);
  font-size: 12px;
  font-weight: 700;
}

.damage-source-group-note {
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--app-amber-soft);
  color: var(--app-amber-strong);
  font-size: 10.5px;
  font-weight: 650;
}

.damage-source-group-total {
  color: var(--app-blue-strong);
  font-size: 12px;
  font-weight: 750;
  white-space: nowrap;
}

.damage-source-group-items {
  display: grid;
  min-width: 0;
  gap: 7px;
}

.damage-source-item {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, auto);
  align-items: start;
  gap: 3px 10px;
  min-width: 0;
  font-size: 12px;
  line-height: 1.4;
}

.damage-source-item-label {
  display: flex;
  align-items: baseline;
  gap: 6px;
  min-width: 0;
}

.damage-source-item-name,
.damage-source-item small {
  min-width: 0;
  overflow-wrap: anywhere;
}

.damage-source-item-name {
  color: var(--app-text-secondary);
}

.damage-source-badge {
  flex: 0 0 auto;
  padding: 0 5px;
  border-radius: 4px;
  font-size: 10.5px;
  font-weight: 700;
  line-height: 1.55;
  white-space: nowrap;
}

.damage-source-badge--agent {
  background: var(--app-blue-soft);
  color: var(--app-blue-strong);
}

.damage-source-badge--wengine {
  background: var(--app-amber-soft);
  color: var(--app-amber-strong);
}

.damage-source-badge--disc {
  background: var(--app-green-soft);
  color: var(--app-green-strong);
}

.damage-source-badge--team {
  background: color-mix(in srgb, var(--app-purple) 14%, transparent);
  color: var(--app-purple);
}

.damage-source-badge--neutral {
  border: 1px solid var(--app-border);
  background: var(--app-panel-sunken);
  color: var(--app-text-secondary);
}

.damage-source-item b {
  min-width: 0;
  max-width: 100%;
  color: var(--app-text);
  font-weight: 700;
  overflow-wrap: anywhere;
  text-align: right;
}

.damage-source-item small {
  grid-column: 1 / -1;
  color: var(--app-muted);
  font-size: 11px;
  line-height: 1.35;
}

@media (max-width: 420px) {
  .damage-source-item {
    grid-template-columns: minmax(0, 1fr);
    gap: 2px;
  }

  .damage-source-item b {
    text-align: left;
    padding-left: 2px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .damage-source-trigger,
  .damage-source-trigger svg {
    transition: none;
  }
}
</style>
