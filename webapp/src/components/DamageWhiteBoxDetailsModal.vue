<script setup lang="ts">
import { computed, watch } from "vue"
import { NModal, NSelect } from "naive-ui"
import DamageWhiteBoxSourcesPopover from "@/components/DamageWhiteBoxSourcesPopover.vue"
import { useWhiteBoxSourcePopover } from "@/composables/useWhiteBoxSourcePopover"
import { formatNumber } from "@/utils/format"

const props = defineProps<{
  show: boolean
  eventLabel: string
  modeLabel?: string
  rows: any[]
  eventValue: string
  eventOptions?: Array<{ label: string, value: string }>
  selectedEventId?: string
}>()

const emit = defineEmits<{
  "update:show": [value: boolean]
  "update:selectedEventId": [value: string]
}>()

const groupOrder = ["basis", "skill", "crit", "bonus", "target", "extra", "result"]
const sourcePopover = useWhiteBoxSourcePopover()
const hasMultipleEvents = computed(() => (props.eventOptions?.length ?? 0) > 1)

const detailRows = computed<any[]>(() => props.rows
  .map((row, index) => ({ row, index }))
  .sort((left, right) => {
    const leftGroup = groupOrder.indexOf(String(left.row?.group ?? "extra"))
    const rightGroup = groupOrder.indexOf(String(right.row?.group ?? "extra"))
    return (leftGroup < 0 ? groupOrder.length : leftGroup)
      - (rightGroup < 0 ? groupOrder.length : rightGroup)
      || Number(left.row?.priority ?? 50) - Number(right.row?.priority ?? 50)
      || left.index - right.index
  })
  .map(item => item.row))

watch(() => [props.show, props.selectedEventId], () => {
  sourcePopover.clear()
})

watch(detailRows, rows => {
  const activeKey = sourcePopover.activeKey.value
  if (!activeKey) return
  const matching = rows.find((row, index) => sourceRowKey(row, index) === activeKey)
  if (!matching || !Array.isArray(matching.sources) || !matching.sources.length) {
    sourcePopover.clear()
  }
})

function formulaLines(row: any): string[] {
  if (Array.isArray(row?.formulaLines)) {
    return row.formulaLines.map((line: unknown) => String(line))
  }
  const formula = String(row?.formula ?? "").trim()
  return formula ? formula.split(/\r?\n/u) : []
}

function rowDisplayValue(row: any): string {
  if (row?.displayValue !== null && row?.displayValue !== undefined) {
    return String(row.displayValue)
  }
  if (row?.value === null || row?.value === undefined) return "-"
  return formatNumber(row.value, 4)
}

function sourceRowKey(row: any, index: number): string {
  return String(row?.key ?? `${row?.label ?? "source-row"}-${index}`)
}

function handleSelectEvent(value: string | number | null) {
  if (value === null || value === undefined) return
  sourcePopover.clear()
  emit("update:selectedEventId", String(value))
}
</script>

<template>
  <NModal
    :show="show"
    preset="card"
    title="伤害详情"
    :close-on-esc="!sourcePopover.hasOpenPopover.value"
    class="damage-details-modal"
    style="width: min(960px, calc(100vw - 24px)); max-width: 960px; max-height: calc(100dvh - 32px)"
    @update:show="emit('update:show', $event)"
  >
    <div class="damage-details-surface ui-layout-scope" data-layout-surface="damage-details">
      <header class="damage-details-hero">
        <div class="damage-details-event">
          <span class="damage-details-eyebrow">当前事件</span>
          <strong class="damage-details-event-title">{{ eventLabel }}</strong>
          <div v-if="modeLabel" class="damage-details-chips">
            <span class="damage-details-chip">当前模式：{{ modeLabel }}</span>
          </div>
        </div>
        <div class="damage-details-result">
          <span class="damage-details-eyebrow">本事件</span>
          <strong class="damage-details-result-value num">{{ eventValue }}</strong>
        </div>
      </header>

      <label v-if="hasMultipleEvents" class="damage-details-event-switcher" data-layout-field="damage-details-event">
        <span class="damage-details-switcher-label">切换事件</span>
        <NSelect
          :value="selectedEventId ?? eventOptions?.[0]?.value ?? ''"
          :options="eventOptions"
          filterable
          size="small"
          aria-label="切换事件"
          :consistent-menu-width="false"
          data-testid="damage-details-event-select"
          @update:value="handleSelectEvent"
        />
      </label>

      <div class="damage-details-toolbar">
        <span class="damage-details-hint">每个乘区保留完整算式；来源按钮支持悬浮、聚焦与点击开关，长列表可在弹层内滚动。</span>
      </div>

      <div class="damage-details-scroll" @scroll="sourcePopover.clear()">
        <article
          v-for="(row, index) in detailRows"
          :key="`${row.key ?? row.label}-${index}`"
          class="damage-detail-row"
          :class="[
            `damage-detail-row--${row.group ?? 'extra'}`,
            { 'damage-detail-row--neutral': row.neutral },
          ]"
        >
          <div class="damage-detail-row-heading">
            <div class="damage-detail-row-title">
              <strong>{{ row.label }}</strong>
              <span v-if="row.neutral" class="damage-detail-chip">中性</span>
            </div>
            <div class="damage-detail-row-value">
              <span class="damage-detail-value num">{{ rowDisplayValue(row) }}</span>
              <DamageWhiteBoxSourcesPopover
                v-if="row.sources?.length"
                :label="String(row.label ?? '乘区')"
                :sources="row.sources"
                :source-groups="row.sourceGroups"
                :open="sourcePopover.isOpen(sourceRowKey(row, index))"
                @open="sourcePopover.openByHover(sourceRowKey(row, index))"
                @toggle="sourcePopover.toggleByClick(sourceRowKey(row, index))"
                @schedule-close="sourcePopover.scheduleClose()"
                @trigger-blur="sourcePopover.handleTriggerBlur(sourceRowKey(row, index), $event)"
                @enter-popover="sourcePopover.enterPopover()"
                @leave-popover="sourcePopover.leavePopover()"
                @close="sourcePopover.clear()"
              />
            </div>
          </div>

          <div v-if="formulaLines(row).length" class="damage-detail-row-formula">
            <span class="damage-detail-block-label">公式</span>
            <div class="damage-detail-formula-lines">
              <div v-for="(line, lineIndex) in formulaLines(row)" :key="lineIndex">{{ line }}</div>
            </div>
          </div>

          <div v-if="Array.isArray(row.details) && row.details.length" class="damage-detail-row-extra">
            <span class="damage-detail-block-label">明细</span>
            <ul class="damage-detail-extra-list">
              <li v-for="(detail, detailIndex) in row.details" :key="detailIndex">{{ detail }}</li>
            </ul>
          </div>
        </article>
      </div>
    </div>
  </NModal>
</template>

<style scoped>
.damage-details-modal {
  display: flex;
  flex-direction: column;
}

.damage-details-modal :deep(.n-card__content) {
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
}

.damage-details-surface {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  max-height: calc(100dvh - 116px);
  gap: 12px;
}

.damage-details-hero {
  display: flex;
  flex: 0 0 auto;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  min-width: 0;
  padding: 14px 16px;
  border: 1px solid var(--app-border);
  border-radius: 12px;
  background: linear-gradient(135deg, var(--app-blue-soft), var(--app-panel) 65%);
  box-shadow: var(--app-shadow-sm);
}

.damage-details-event {
  display: grid;
  min-width: 0;
  gap: 4px;
}

.damage-details-eyebrow {
  color: var(--app-muted);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.04em;
}

.damage-details-event-title {
  min-width: 0;
  color: var(--app-text);
  font-size: 15px;
  line-height: 1.4;
  overflow-wrap: anywhere;
}

.damage-details-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.damage-details-chip {
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--app-blue-soft);
  color: var(--app-blue-strong);
  font-size: 11px;
  font-weight: 650;
}

.damage-details-result {
  display: grid;
  flex: 0 0 auto;
  gap: 2px;
  text-align: right;
}

.damage-details-result-value {
  color: var(--app-blue-strong);
  font-size: 22px;
  font-weight: 800;
  line-height: 1.15;
  white-space: nowrap;
}

.damage-details-event-switcher {
  display: grid;
  flex: 0 0 auto;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  gap: 8px 10px;
  min-width: 0;
}

.damage-details-switcher-label {
  color: var(--app-muted);
  font-size: 12px;
  font-weight: 700;
  white-space: nowrap;
}

.damage-details-toolbar {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
  padding: 9px 12px;
  border: 1px solid var(--app-border);
  border-radius: 10px;
  background: var(--app-panel-muted);
}

.damage-details-hint {
  color: var(--app-text-secondary);
  font-size: 12px;
  font-weight: 600;
  line-height: 1.45;
}

.damage-details-scroll {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  gap: 10px;
  overflow-y: auto;
  padding: 2px 4px 2px 2px;
}

.damage-detail-row--basis {
  --group-accent: var(--app-blue);
}

.damage-detail-row--skill {
  --group-accent: var(--app-purple);
}

.damage-detail-row--crit {
  --group-accent: var(--app-red);
}

.damage-detail-row--bonus {
  --group-accent: var(--app-green);
}

.damage-detail-row--target {
  --group-accent: var(--app-amber);
}

.damage-detail-row--extra {
  --group-accent: var(--app-faint);
}

.damage-detail-row--result {
  --group-accent: var(--app-highlight);
}

.damage-detail-row {
  --group-accent: var(--app-faint);
  display: grid;
  flex: 0 0 auto;
  min-width: 0;
  gap: 8px;
  padding: 11px 12px;
  border: 1px solid var(--app-border);
  border-left: 3px solid var(--group-accent);
  border-radius: 9px;
  background: var(--app-panel);
}

.damage-detail-row--neutral {
  border-left-color: var(--app-border-strong);
  background: var(--app-panel-muted);
}

.damage-detail-row-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-width: 0;
}

.damage-detail-row-title {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
}

.damage-detail-row-title > strong {
  min-width: 0;
  color: var(--app-text);
  font-size: 13px;
  font-weight: 700;
  overflow-wrap: anywhere;
}

.damage-detail-row--neutral .damage-detail-row-title > strong {
  color: var(--app-muted);
}

.damage-detail-chip {
  padding: 1px 6px;
  border: 1px solid var(--app-border);
  border-radius: 999px;
  background: var(--app-panel);
  color: var(--app-muted);
  font-size: 10px;
  font-weight: 700;
}

.damage-detail-row-value {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 8px;
}

.damage-detail-value {
  padding: 2px 8px;
  border: 1px solid var(--app-border);
  border-radius: 6px;
  background: var(--app-panel-muted);
  color: var(--app-text);
  font-size: 14px;
  font-weight: 750;
  white-space: nowrap;
}

.damage-detail-row--neutral .damage-detail-value {
  background: var(--app-panel);
  color: var(--app-muted);
}

.damage-detail-row-formula,
.damage-detail-row-extra {
  display: grid;
  gap: 5px;
  min-width: 0;
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--app-panel-muted);
  border-left: 2px solid var(--group-accent);
}

.damage-detail-row--neutral .damage-detail-row-formula,
.damage-detail-row--neutral .damage-detail-row-extra {
  background: var(--app-panel);
}

.damage-detail-row-extra {
  border-left-color: var(--app-border-strong);
}

.damage-detail-block-label {
  color: var(--app-muted);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.06em;
}

.damage-detail-formula-lines {
  min-width: 0;
  color: var(--app-text-secondary);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, "Microsoft YaHei", monospace;
  font-size: 11.5px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}

.damage-detail-extra-list {
  margin: 0;
  padding-left: 16px;
  color: var(--app-text-secondary);
  font-size: 11.5px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}

.damage-detail-extra-list li + li {
  margin-top: 2px;
}

@container ui-layout (max-width: 640px) {
  .damage-details-hero {
    display: grid;
  }

  .damage-details-event-switcher {
    grid-template-columns: minmax(0, 1fr);
    gap: 4px;
  }

  .damage-details-result {
    justify-self: start;
    text-align: left;
  }

  .damage-details-toolbar {
    align-items: flex-start;
  }

  .damage-detail-row-heading {
    display: grid;
  }

  .damage-detail-row-value {
    justify-content: flex-start;
    flex-wrap: wrap;
  }
}
</style>
