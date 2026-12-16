<script setup lang="ts">
import { computed } from "vue"
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Copy, Pencil, Plus, Trash2 } from "lucide-vue-next"
import { isLuminescenceSettlement } from "@core/luminescence.js"
import {
  eventCount,
  isDirectSkillEvent,
  skillGroupEventCount,
  skillGroupLabel,
  skillGroupStunSummary,
} from "./calculationConfigHelpers"

const props = defineProps<{
  overlayPortalTarget: HTMLElement | null
  headerMenuOpen: "" | "anomaly" | "preset"
  headerMenuPos: { top: number, left: number, width: number }
  customAnomalyAddOptions: Array<{ value: string, label: string, desc: string }>
  skillGroups: any[]
  expandedPresetIds: string[]
  skillGroupChildEvents: (group: any) => any[]
  skillGroupChildTitle: (childEvent: any) => string
  rowMenuEventId: string | null
  rowMenuPos: { top: number, left: number }
  events: any[]
}>()

const emit = defineEmits<{
  "add-anomaly": [settlementType: string]
  "toggle-preset-preview": [groupId: string]
  "add-preset": [groupId: string]
  "edit-event": [eventId: string]
  "insert-after": [eventId: string]
  "move-event": [eventId: string, delta: -1 | 1]
  "duplicate-event": [eventId: string]
  "remove-event": [eventId: string]
  close: []
}>()

const activeRowMenuEvent = computed(() =>
  props.rowMenuEventId
    ? props.events.find((event: any) => event.id === props.rowMenuEventId) ?? null
    : null,
)

const activeRowMenuIndex = computed(() =>
  props.rowMenuEventId
    ? props.events.findIndex((event: any) => event.id === props.rowMenuEventId)
    : -1,
)

function handleMove(eventId: string, delta: -1 | 1) {
  emit("move-event", eventId, delta)
  emit("close")
}
</script>

<template>
  <Teleport :to="overlayPortalTarget" :disabled="!overlayPortalTarget">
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
        @click="emit('add-anomaly', opt.value)"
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
                @click="emit('toggle-preset-preview', group.id)"
              >
                <ChevronDown v-if="expandedPresetIds.includes(group.id)" :size="12" aria-hidden="true" />
                <ChevronRight v-else :size="12" aria-hidden="true" />
                <span>明细</span>
              </button>
              <button
                type="button"
                class="calc-preset-add-btn"
                :data-testid="`custom-preset-add-${group.id}`"
                @click="emit('add-preset', group.id)"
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
      v-if="activeRowMenuEvent"
      class="calc-popover-menu calc-row-more-menu"
      role="menu"
      aria-label="事件更多操作"
      data-testid="custom-row-more-menu"
      :style="{ top: `${rowMenuPos.top}px`, left: `${rowMenuPos.left}px` }"
    >
      <button type="button" role="menuitem" class="calc-row-menu-item" @click="emit('edit-event', activeRowMenuEvent.id)">
        <Pencil :size="13" aria-hidden="true" />
        <span>{{ isDirectSkillEvent(activeRowMenuEvent) ? '换招 / 改暴击' : '编辑详情' }}</span>
      </button>
      <button
        v-if="!isLuminescenceSettlement(activeRowMenuEvent)"
        type="button"
        role="menuitem"
        class="calc-row-menu-item"
        data-testid="custom-row-menu-insert-after"
        @click="emit('insert-after', activeRowMenuEvent.id)"
      >
        <Plus :size="13" aria-hidden="true" />
        <span>在此后插入</span>
      </button>
      <button
        v-if="events.length > 1"
        type="button"
        role="menuitem"
        class="calc-row-menu-item"
        :disabled="activeRowMenuIndex === 0"
        @click="handleMove(activeRowMenuEvent.id, -1)"
      >
        <ArrowUp :size="13" aria-hidden="true" />
        <span>上移</span>
      </button>
      <button
        v-if="events.length > 1"
        type="button"
        role="menuitem"
        class="calc-row-menu-item"
        :disabled="activeRowMenuIndex === events.length - 1"
        @click="handleMove(activeRowMenuEvent.id, 1)"
      >
        <ArrowDown :size="13" aria-hidden="true" />
        <span>下移</span>
      </button>
      <button
        v-if="!isLuminescenceSettlement(activeRowMenuEvent)"
        type="button"
        role="menuitem"
        class="calc-row-menu-item"
        @click="emit('duplicate-event', activeRowMenuEvent.id)"
      >
        <Copy :size="13" aria-hidden="true" />
        <span>复制</span>
      </button>
      <button
        type="button"
        role="menuitem"
        class="calc-row-menu-item calc-row-menu-item--danger"
        data-testid="custom-row-menu-delete"
        @click="emit('remove-event', activeRowMenuEvent.id)"
      >
        <Trash2 :size="13" aria-hidden="true" />
        <span>删除</span>
      </button>
    </div>
  </Teleport>
</template>

<style scoped>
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
</style>
