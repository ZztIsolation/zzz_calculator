<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue"
import { NButton, NModal, NSelect } from "naive-ui"
import { ChevronLeft, ChevronRight } from "lucide-vue-next"
import { formatNumber } from "@/utils/format"

const props = defineProps<{
  show: boolean
  eventLabel: string
  modeLabel?: string
  rows: any[]
  eventValue: string
  eventOptions?: Array<{ label: string, value: string }>
  selectedEventId?: string
  /** 打开详情或窄屏点击白盒乘区时自动定位到对应条目 */
  initialRowKey?: string | null
}>()

const emit = defineEmits<{
  "update:show": [value: boolean]
  "update:selectedEventId": [value: string]
}>()

const groupOrder = ["basis", "skill", "crit", "bonus", "target", "extra", "result"]
const groupLabels: Record<string, string> = {
  basis: "基础",
  skill: "技能",
  crit: "暴击/专属",
  bonus: "增伤",
  target: "目标",
  extra: "附加",
  result: "结果",
}

const listRef = ref<HTMLElement | null>(null)
const inspectorScrollRef = ref<HTMLElement | null>(null)
const activeRowKey = ref<string | null>(null)

const hasMultipleEvents = computed(() => (props.eventOptions?.length ?? 0) > 1)
const currentEventIndex = computed(() => {
  const list = props.eventOptions ?? []
  const idx = list.findIndex(item => item.value === String(props.selectedEventId ?? ""))
  return idx >= 0 ? idx : 0
})

interface DetailEntry {
  row: any
  originalIndex: number
  key: string
  fallbackKey: string
  group: string
  groupLabel: string
  isDerived: boolean
  sourceCount: number
}

function sourceRowKey(row: any, index: number): string {
  return String(row?.key ?? `${row?.label ?? "row"}-${index}`)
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

function sourceCountFor(row: any): number {
  if (Array.isArray(row?.sources) && row.sources.length) return row.sources.length
  return resolvedSourceGroups(row).reduce((sum, group) => sum + (group.items?.length ?? 0), 0)
}

function isDerivedRow(row: any): boolean {
  return row?.key === "extra.emberDeposit" || String(row?.label ?? "").trim() === "本次积攒烬痕"
}

const detailEntries = computed<DetailEntry[]>(() => (props.rows ?? [])
  .map((row, index) => ({ row, index }))
  .sort((left, right) => {
    const leftGroup = groupOrder.indexOf(String(left.row?.group ?? "extra"))
    const rightGroup = groupOrder.indexOf(String(right.row?.group ?? "extra"))
    return (leftGroup < 0 ? groupOrder.length : leftGroup)
      - (rightGroup < 0 ? groupOrder.length : rightGroup)
      || Number(left.row?.priority ?? 50) - Number(right.row?.priority ?? 50)
      || left.index - right.index
  })
  .map(({ row, index }) => {
    const group = String(row?.group ?? "extra")
    return {
      row,
      originalIndex: index,
      key: sourceRowKey(row, index),
      fallbackKey: String(row?.label ?? ""),
      group,
      groupLabel: String(row?.groupLabel ?? groupLabels[group] ?? "其他"),
      isDerived: isDerivedRow(row),
      sourceCount: sourceCountFor(row),
    }
  }))

const activeEntry = computed<DetailEntry | null>(() => {
  if (!detailEntries.value.length) return null
  if (activeRowKey.value) {
    const found = detailEntries.value.find(item => item.key === activeRowKey.value)
    if (found) return found
  }
  return detailEntries.value[0] ?? null
})

function resolveInitialRowKey(preferred?: string | null): string | null {
  const entries = detailEntries.value
  if (!entries.length) return null
  if (preferred) {
    const exact = entries.find(item => item.key === preferred)
    if (exact) return exact.key
    const byLabel = entries.find(item => item.fallbackKey && preferred.startsWith(`${item.fallbackKey}-`))
    if (byLabel) return byLabel.key
  }
  const withSources = entries.find(item => item.sourceCount > 0)
  return (withSources ?? entries[0])?.key ?? null
}

function resetInspectorScroll() {
  if (inspectorScrollRef.value) {
    inspectorScrollRef.value.scrollTop = 0
  }
}

function scrollActiveIntoView(shouldFocus = false, container?: HTMLElement | null) {
  void nextTick(() => {
    const host = container ?? listRef.value
    const activeEl = host?.querySelector<HTMLElement>("[data-active-detail-row='true']")
    activeEl?.scrollIntoView?.({ block: "nearest" })
    if (shouldFocus) {
      activeEl?.focus?.()
    }
  })
}

watch(
  () => [props.show, props.initialRowKey] as const,
  ([visible, initialKey]) => {
    if (!visible) return
    activeRowKey.value = resolveInitialRowKey(initialKey)
    resetInspectorScroll()
    scrollActiveIntoView()
  },
  { immediate: true },
)

watch(() => props.selectedEventId, () => {
  activeRowKey.value = resolveInitialRowKey(null)
  resetInspectorScroll()
  scrollActiveIntoView()
})

watch(activeRowKey, () => {
  void nextTick(resetInspectorScroll)
})

watch(detailEntries, entries => {
  if (!entries.length) {
    activeRowKey.value = null
    return
  }
  if (!activeRowKey.value || !entries.some(item => item.key === activeRowKey.value)) {
    activeRowKey.value = resolveInitialRowKey(props.initialRowKey)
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
  if (cat === "wEngine" || cat === "wEngineTeam") return "detail-source-badge--wengine"
  if (cat === "driveDisc" || cat === "driveDiscSet" || cat === "driveDiscSetTeam") return "detail-source-badge--disc"
  if (cat === "agent" || cat === "base") return "detail-source-badge--agent"
  if (cat === "teammate" || cat === "field" || cat === "boss") return "detail-source-badge--team"
  return "detail-source-badge--neutral"
}

function handleSelectEvent(value: string | number | null) {
  if (value === null || value === undefined) return
  emit("update:selectedEventId", String(value))
}

function stepEvent(delta: number) {
  const list = props.eventOptions ?? []
  if (list.length <= 1) return
  const nextIndex = (currentEventIndex.value + delta + list.length) % list.length
  const next = list[nextIndex]
  if (next) emit("update:selectedEventId", next.value)
}

function selectRow(key: string) {
  activeRowKey.value = key
}

function handleListKeydown(event: KeyboardEvent) {
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return
  const entries = detailEntries.value
  if (!entries.length) return
  event.preventDefault()
  const idx = entries.findIndex(item => item.key === activeEntry.value?.key)
  const delta = event.key === "ArrowDown" ? 1 : -1
  const nextIdx = (idx + delta + entries.length) % entries.length
  const next = entries[nextIdx]
  if (next) {
    const container = event.currentTarget instanceof HTMLElement ? event.currentTarget : listRef.value
    activeRowKey.value = next.key
    scrollActiveIntoView(true, container)
  }
}
</script>

<template>
  <NModal
    :show="show"
    preset="card"
    title="伤害详情"
    class="calculation-modal damage-details-modal"
    style="width: min(980px, calc(100vw - 24px)); max-width: 980px"
    @update:show="emit('update:show', $event)"
  >
    <div class="damage-details-surface ui-layout-scope" data-layout-surface="damage-details">
      <!-- 顶部单行紧凑事件与总伤栏 -->
      <header class="damage-details-topbar">
        <div class="damage-details-topbar-left">
          <div v-if="hasMultipleEvents" class="damage-details-event-nav" data-layout-field="damage-details-event">
            <button
              type="button"
              class="damage-details-step-btn"
              aria-label="上一条事件"
              @click="stepEvent(-1)"
            >
              <ChevronLeft :size="14" aria-hidden="true" />
            </button>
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
            <button
              type="button"
              class="damage-details-step-btn"
              aria-label="下一条事件"
              @click="stepEvent(1)"
            >
              <ChevronRight :size="14" aria-hidden="true" />
            </button>
          </div>
          <strong v-else class="damage-details-event-title">{{ eventLabel }}</strong>
          <span v-if="modeLabel" class="damage-details-mode-chip">当前模式：{{ modeLabel }}</span>
        </div>

        <div class="damage-details-result">
          <span class="damage-details-result-label">本事件</span>
          <strong class="damage-details-result-value num">{{ eventValue }}</strong>
        </div>
      </header>

      <!-- 主从双栏：左侧乘区清单 + 右侧常驻完整公式与来源明细（彻底取消叠中叠浮窗） -->
      <div class="damage-details-split">
        <div
          ref="listRef"
          class="damage-details-list"
          role="listbox"
          aria-label="乘区与推导清单"
          @keydown="handleListKeydown"
        >
          <button
            v-for="entry in detailEntries"
            :key="entry.key"
            type="button"
            role="option"
            class="damage-detail-row"
            :class="[
              `damage-detail-row--${entry.group}`,
              {
                'is-active': activeEntry?.key === entry.key,
                'damage-detail-row--neutral': entry.row.neutral,
                'damage-detail-row--derived': entry.isDerived,
              },
            ]"
            :tabindex="activeEntry?.key === entry.key ? 0 : -1"
            :aria-selected="activeEntry?.key === entry.key"
            :data-active-detail-row="activeEntry?.key === entry.key ? 'true' : undefined"
            :data-row-key="entry.key"
            @click="selectRow(entry.key)"
          >
            <div class="damage-detail-row-title">
              <strong>{{ entry.row.label }}</strong>
              <span v-if="entry.isDerived" class="damage-detail-chip damage-detail-chip--derived">派生</span>
              <span v-else-if="entry.row.neutral" class="damage-detail-chip">中性</span>
            </div>
            <div class="damage-detail-row-meta">
              <span v-if="entry.sourceCount > 0" class="damage-detail-source-count num">{{ entry.sourceCount }} 项</span>
              <span class="damage-detail-value num">{{ rowDisplayValue(entry.row) }}</span>
            </div>
          </button>
        </div>

        <section
          v-if="activeEntry"
          class="damage-details-inspector"
          data-testid="damage-details-inspector"
          aria-live="polite"
        >
          <header class="damage-inspector-head">
            <div class="damage-inspector-title-group">
              <h3>{{ activeEntry.row.label }}</h3>
              <span class="damage-inspector-group-pill">{{ activeEntry.groupLabel }}</span>
              <span v-if="activeEntry.isDerived" class="damage-detail-chip damage-detail-chip--derived">派生结果</span>
              <span v-else-if="activeEntry.row.neutral" class="damage-detail-chip">中性</span>
            </div>
            <strong class="damage-inspector-value num">{{ rowDisplayValue(activeEntry.row) }}</strong>
          </header>

          <div ref="inspectorScrollRef" class="damage-inspector-scroll">
            <div v-if="formulaLines(activeEntry.row).length" class="damage-detail-block">
              <span class="damage-detail-block-label">公式</span>
              <div class="damage-detail-formula-lines">
                <div v-for="(line, lineIndex) in formulaLines(activeEntry.row)" :key="lineIndex">{{ line }}</div>
              </div>
            </div>

            <div v-if="Array.isArray(activeEntry.row.details) && activeEntry.row.details.length" class="damage-detail-block">
              <span class="damage-detail-block-label">明细</span>
              <ul class="damage-detail-extra-list">
                <li v-for="(detail, detailIndex) in activeEntry.row.details" :key="detailIndex">{{ detail }}</li>
              </ul>
            </div>

            <div class="damage-detail-block">
              <div class="damage-detail-block-head">
                <span class="damage-detail-block-label">来源构成</span>
                <span v-if="activeEntry.sourceCount > 0" class="damage-detail-block-count num">共 {{ activeEntry.sourceCount }} 项</span>
              </div>

              <div v-if="resolvedSourceGroups(activeEntry.row).length" class="detail-source-groups">
                <section
                  v-for="group in resolvedSourceGroups(activeEntry.row)"
                  :key="group.key"
                  class="detail-source-group"
                >
                  <header v-if="group.label" class="detail-source-group-header">
                    <div class="detail-source-group-title">
                      <span>{{ group.label }}</span>
                      <span v-if="group.note" class="detail-source-group-note">{{ group.note }}</span>
                    </div>
                    <strong v-if="group.totalDisplayValue" class="detail-source-group-total num">合计 {{ group.totalDisplayValue }}</strong>
                  </header>
                  <div class="detail-source-items">
                    <div v-for="source in group.items" :key="source.id" class="detail-source-item">
                      <div class="detail-source-item-label">
                        <span v-if="source.categoryLabel" class="detail-source-badge" :class="categoryBadgeClass(source)">{{ source.categoryLabel }}</span>
                        <span class="detail-source-item-name">{{ source.label }}</span>
                      </div>
                      <b class="num">{{ source.displayValue }}</b>
                      <small v-if="sourceMeta(source)">{{ sourceMeta(source) }}</small>
                    </div>
                  </div>
                </section>
              </div>
              <div v-else class="damage-inspector-empty">
                该项当前为基准公式或参数结果，无额外叠乘来源。
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>

    <template #footer>
      <div class="damage-details-footer calculation-modal-footer">
        <span class="muted">可用键盘 ↑ / ↓ 切换左侧乘区</span>
        <NButton @click="emit('update:show', false)">关闭</NButton>
      </div>
    </template>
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
  padding-top: 8px;
}

.damage-details-surface {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  height: min(588px, calc(100dvh - 176px));
  gap: 10px;
}

.damage-details-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.damage-details-footer > .muted {
  color: var(--app-muted);
  font-size: 12px;
}

/* 顶部单行事件与总伤栏 */
.damage-details-topbar {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 14px;
  padding: 8px 12px;
  border: 1px solid var(--app-border);
  border-radius: 10px;
  background: var(--app-panel-muted);
  min-width: 0;
}

.damage-details-topbar-left {
  display: flex;
  align-items: center;
  flex: 1 1 360px;
  gap: 8px;
  min-width: 0;
}

.damage-details-event-nav {
  display: flex;
  align-items: center;
  flex: 1 1 auto;
  max-width: 480px;
  gap: 5px;
  min-width: 0;
}

.damage-details-event-nav :deep(.n-select) {
  flex: 1 1 auto;
  min-width: 0;
}

.damage-details-step-btn {
  display: inline-grid;
  place-items: center;
  flex: 0 0 26px;
  width: 26px;
  height: 28px;
  padding: 0;
  border: 1px solid var(--app-border);
  border-radius: 6px;
  background: var(--app-panel);
  color: var(--app-text-secondary);
  cursor: pointer;
}

.damage-details-step-btn:hover {
  border-color: var(--app-blue-line);
  background: var(--app-blue-soft);
  color: var(--app-blue-strong);
}

.damage-details-event-title {
  color: var(--app-text);
  font-size: 14px;
  font-weight: 700;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.damage-details-mode-chip {
  flex: 0 0 auto;
  padding: 2px 8px;
  border: 1px solid var(--app-blue-line);
  border-radius: 999px;
  background: var(--app-blue-soft);
  color: var(--app-blue-strong);
  font-size: 11.5px;
  font-weight: 650;
  white-space: nowrap;
}

.damage-details-result {
  display: inline-flex;
  align-items: baseline;
  gap: 7px;
  flex: 0 0 auto;
  margin-left: auto;
}

.damage-details-result-label {
  color: var(--app-muted);
  font-size: 12px;
  font-weight: 650;
}

.damage-details-result-value {
  color: var(--app-blue-strong);
  font-size: 20px;
  font-weight: 800;
  line-height: 1;
  white-space: nowrap;
}

/* 主从双栏 */
.damage-details-split {
  display: grid;
  grid-template-columns: minmax(250px, 310px) minmax(0, 1fr);
  gap: 12px;
  flex: 1 1 auto;
  min-height: 0;
  min-width: 0;
}

.damage-details-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  min-height: 0;
  overflow-y: auto;
  padding: 4px;
  border: 1px solid var(--app-border);
  border-radius: 10px;
  background: var(--app-panel-sunken);
  scrollbar-width: thin;
  scrollbar-color: var(--app-border-strong) transparent;
}

.damage-details-list:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: -1px;
}

.damage-detail-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  min-width: 0;
  padding: 8px 10px;
  border: 1px solid transparent;
  border-radius: 8px;
  background: transparent;
  color: var(--app-text);
  text-align: left;
  cursor: pointer;
  transition: background-color 0.12s ease, border-color 0.12s ease;
}

.damage-detail-row:hover {
  background: var(--app-panel);
  border-color: var(--app-border);
}

.damage-detail-row.is-active {
  background: var(--app-panel);
  border-color: var(--app-blue-line);
  box-shadow: inset 3px 0 0 var(--app-accent, var(--app-blue));
}

.damage-detail-row--result {
  margin-top: 4px;
  border-top-color: var(--app-border);
  background: var(--app-accent-surface);
}

.damage-detail-row--neutral:not(.is-active) {
  color: var(--app-muted);
}

.damage-detail-row-title {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}

.damage-detail-row-title > strong {
  font-size: 13px;
  font-weight: 650;
  line-height: 1.3;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.damage-detail-row.is-active .damage-detail-row-title > strong {
  color: var(--app-blue-strong);
  font-weight: 750;
}

.damage-detail-chip {
  flex: 0 0 auto;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--app-panel-muted);
  color: var(--app-muted);
  font-size: 10.5px;
  font-weight: 650;
}

.damage-detail-chip--derived {
  background: var(--app-amber-soft);
  color: var(--app-amber-strong);
}

.damage-detail-row-meta {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
  flex: 0 0 auto;
}

.damage-detail-source-count {
  color: var(--app-muted);
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
}

.damage-detail-value {
  color: var(--app-text);
  font-size: 13.5px;
  font-weight: 800;
  white-space: nowrap;
}

.damage-detail-row.is-active .damage-detail-value {
  color: var(--app-blue-strong);
}

/* 右侧常驻详情区 */
.damage-details-inspector {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  border: 1px solid var(--app-border);
  border-radius: 10px;
  background: var(--app-panel);
  overflow: hidden;
}

.damage-inspector-head {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 11px 14px;
  border-bottom: 1px solid var(--app-border);
  background: var(--app-panel-muted);
}

.damage-inspector-title-group {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
}

.damage-inspector-title-group h3 {
  margin: 0;
  color: var(--app-text);
  font-size: 15px;
  font-weight: 750;
}

.damage-inspector-group-pill {
  padding: 1px 7px;
  border: 1px solid var(--app-border);
  border-radius: 999px;
  background: var(--app-panel);
  color: var(--app-muted);
  font-size: 11px;
  font-weight: 600;
}

.damage-inspector-value {
  flex: 0 0 auto;
  color: var(--app-blue-strong);
  font-size: 19px;
  font-weight: 800;
  white-space: nowrap;
}

.damage-inspector-scroll {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  gap: 12px;
  min-height: 0;
  overflow-y: auto;
  padding: 12px 14px 14px;
  scrollbar-width: thin;
  scrollbar-color: var(--app-border-strong) transparent;
}

.damage-detail-block {
  display: grid;
  gap: 6px;
  min-width: 0;
}

.damage-detail-block-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.damage-detail-block-label {
  color: var(--app-muted);
  font-size: 11.5px;
  font-weight: 700;
}

.damage-detail-block-count {
  color: var(--app-muted);
  font-size: 11.5px;
  font-weight: 650;
}

.damage-detail-formula-lines {
  display: grid;
  gap: 4px;
  padding: 9px 11px;
  border: 1px solid var(--app-blue-line);
  border-radius: 8px;
  background: var(--app-blue-soft);
  color: var(--app-text);
  font-size: 12.5px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}

.damage-detail-extra-list {
  margin: 0;
  padding: 8px 12px 8px 26px;
  border: 1px solid var(--app-border);
  border-radius: 8px;
  background: var(--app-panel-muted);
  color: var(--app-text-secondary);
  font-size: 12.5px;
  line-height: 1.55;
}

.detail-source-groups {
  display: grid;
  gap: 10px;
}

.detail-source-group {
  display: grid;
  gap: 4px;
  padding: 9px 11px;
  border: 1px solid var(--app-border);
  border-radius: 9px;
  background: var(--app-panel-sunken);
}

.detail-source-group-header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  padding-bottom: 4px;
  font-size: 12.5px;
  font-weight: 700;
  color: var(--app-text);
}

.detail-source-group-title {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 6px;
}

.detail-source-group-note {
  font-size: 11px;
  font-weight: 650;
  color: var(--app-highlight);
}

.detail-source-group-total {
  color: var(--app-blue-strong);
  font-size: 12.5px;
  white-space: nowrap;
}

.detail-source-items {
  display: grid;
}

.detail-source-item {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: baseline;
  gap: 2px 10px;
  padding: 6px 0;
  border-top: 1px solid var(--app-border);
  font-size: 12.5px;
}

.detail-source-item:first-child {
  border-top: 0;
}

.detail-source-item-label {
  display: flex;
  align-items: baseline;
  gap: 6px;
  min-width: 0;
}

.detail-source-badge {
  flex: 0 0 auto;
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--app-panel);
  border: 1px solid var(--app-border);
  color: var(--app-muted);
  font-size: 11px;
  font-weight: 600;
}

.detail-source-item-name {
  color: var(--app-text-secondary);
  overflow-wrap: anywhere;
}

.detail-source-item b {
  color: var(--app-text);
  font-weight: 700;
  white-space: nowrap;
}

.detail-source-item small {
  grid-column: 1 / -1;
  color: var(--app-muted);
  font-size: 11.5px;
}

.damage-inspector-empty {
  padding: 12px;
  border: 1px dashed var(--app-border);
  border-radius: 8px;
  color: var(--app-muted);
  font-size: 12.5px;
  text-align: center;
}

@media (max-width: 760px) {
  .damage-details-surface {
    height: min(76dvh, 660px);
  }

  .damage-details-split {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(120px, 34%) minmax(0, 1fr);
    gap: 8px;
  }

  .damage-details-topbar {
    padding: 7px 10px;
  }

  .damage-details-result-value {
    font-size: 17px;
  }
}
</style>
