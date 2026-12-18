<script setup lang="ts">
import { computed, ref, watch } from "vue"
import { LineChart, ChevronDown, ChevronUp } from "lucide-vue-next"
import { formatStoredStatValue } from "@core/shared-combat.js"
import WorkbenchSegmentedControl from "@/components/workbench/WorkbenchSegmentedControl.vue"
import { useCustomPanelStore, type CustomAnalysisTab } from "@/stores/custom-panel"
import { formatNumber, statLabel } from "@/utils/format"

const props = defineProps<{
  meta: any
  luminescenceParametersValid: boolean
}>()

const customPanelStore = useCustomPanelStore()

const PAIRED_PCT_STATS = new Set(["hpPct", "atkPct", "defPct"])
const PAIRED_FLAT_STATS = new Set(["hpFlat", "atkFlat", "defFlat"])
const CHART_COLORS = [
  "#2f7df6",
  "#0f9f6e",
  "#b7791f",
  "var(--app-purple)",
  "#d14343",
  "#0891b2",
  "#16a34a",
  "#ea580c",
  "#64748b",
]

type GainDisplayMode = "cumulative" | "marginal"
const gainDisplayMode = ref<GainDisplayMode>("cumulative")
const selectedCurveStat = ref("")
const selectedMainSlot = ref<"4" | "5" | "6">("4")
const showZeroGainRows = ref(false)

const isLuminescence = computed(() => ["luminescenceTeamScore", "luminescenceScore"]
  .includes(String(customPanelStore.analysis?.objectiveKind ?? customPanelStore.result?.damage?.objectiveKind ?? "")))

const analysisTabs: Array<{ label: string; value: CustomAnalysisTab }> = [
  { label: "新增一条", value: "diff" },
  { label: "收益曲线", value: "gains" },
  { label: "主词条替换", value: "main" },
]

const gainModeTabs: Array<{ label: string; value: GainDisplayMode }> = [
  { label: "累计提升", value: "cumulative" },
  { label: "边际收益", value: "marginal" },
]

function substatDisplayName(stat: string, mode = "") {
  const name = statLabel(stat, props.meta)
  if (PAIRED_PCT_STATS.has(stat)) {
    return name.endsWith("%") ? name : `${name}%`
  }
  if (PAIRED_FLAT_STATS.has(stat)) {
    return name.endsWith("（固定）") ? name : `${name}（固定）`
  }
  if (mode === "pct" && (name === "攻击力" || name === "防御力" || name === "生命值")) {
    return `${name}%`
  }
  return name
}

function stepText(stat: string, step: unknown, mode = "") {
  return `+${formatStoredStatValue(stat, Number(step ?? 0), { percentMode: mode === "pct", mode })}`
}

function signedPercentText(value: unknown, digits = 2): string {
  if (value === null || value === undefined) return "—"
  const number = Number(value)
  if (!Number.isFinite(number)) return "—"
  if (Math.abs(number) < 1e-12) return "0%"
  const formatted = new Intl.NumberFormat("zh-CN", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(Math.abs(number) * 100)
  return `${number > 0 ? "+" : "-"}${formatted}%`
}

function signedNumberText(value: unknown): string {
  const number = Number(value)
  if (!Number.isFinite(number)) return "—"
  if (Math.abs(number) < 1e-9) return "0"
  const digits = isLuminescence.value ? 3 : 0
  return `${number > 0 ? "+" : "-"}${formatNumber(Math.abs(number), digits)}`
}

function toneClass(value: unknown): string {
  const num = Number(value)
  if (!Number.isFinite(num) || Math.abs(num) <= 1e-9) return "is-neutral"
  return num > 0 ? "is-positive" : "is-negative"
}

const isZeroBaseline = computed(() => Boolean(customPanelStore.analysis?.baseline?.isZeroBaseline))

// Tab 1: single-roll substat diff rows (split non-zero vs collapsible zero-gain)
const allSubstatDiffs = computed(() => customPanelStore.analysis?.substatDiffs ?? [])
const activeSubstatDiffs = computed(() => allSubstatDiffs.value.filter((item: any) => item.hasSingleRollGain))
const zeroSubstatDiffs = computed(() => allSubstatDiffs.value.filter((item: any) => !item.hasSingleRollGain))

const maxAbsSingleDiff = computed(() => {
  const values = activeSubstatDiffs.value.map((item: any) => Math.abs(Number(
    isZeroBaseline.value ? item.absoluteDiff : (item.relativeDiff ?? item.absoluteDiff ?? 0),
  )))
  return Math.max(1e-9, ...values)
})

const hasNegativeSingleDiff = computed(() => activeSubstatDiffs.value.some((item: any) => Number(item.absoluteDiff ?? 0) < -1e-9))

const formattedActiveSubstats = computed(() => activeSubstatDiffs.value.map((item: any, index: number) => {
  const metric = isZeroBaseline.value
    ? Number(item.absoluteDiff ?? 0)
    : Number(item.relativeDiff ?? item.absoluteDiff ?? 0)
  const ratio = Math.min(1, Math.abs(metric) / maxAbsSingleDiff.value)
  return {
    ...item,
    label: substatDisplayName(item.stat, item.mode),
    stepLabel: stepText(item.stat, item.step, item.mode),
    best: index === 0 && Number(item.absoluteDiff ?? 0) > 1e-9,
    ratioPercent: `${(ratio * 100).toFixed(1)}%`,
    isNegative: Number(item.absoluteDiff ?? 0) < -1e-9,
  }
}))

// Tab 2: gain curve (supports 0 axis + negative values + threshold crossing stats)
const chartSize = {
  width: 620,
  height: 176,
  paddingLeft: 50,
  paddingRight: 18,
  paddingTop: 14,
  paddingBottom: 28,
}

function pointMetricValue(point: any): number {
  if (isZeroBaseline.value) {
    return Number(gainDisplayMode.value === "marginal" ? point?.marginalAbsoluteGain : point?.absoluteGain) || 0
  }
  const rel = gainDisplayMode.value === "marginal" ? point?.marginalRelativeGain : point?.relativeGain
  return rel === null || rel === undefined ? 0 : (Number(rel) || 0)
}

const gainSeries = computed(() => (customPanelStore.analysis?.gains?.stats ?? []).map((item: any, index: number) => ({
  ...item,
  label: substatDisplayName(item.stat, item.mode),
  color: CHART_COLORS[index % CHART_COLORS.length],
})))

watch(gainSeries, list => {
  if (!list.length) {
    selectedCurveStat.value = ""
    return
  }
  if (!list.some((item: any) => item.stat === selectedCurveStat.value)) {
    selectedCurveStat.value = list[0].stat
  }
}, { immediate: true })

const selectedCurveItem = computed(() => gainSeries.value.find((item: any) => item.stat === selectedCurveStat.value) ?? null)

const chartMaxRoll = computed(() => Math.max(
  2,
  ...gainSeries.value.flatMap((item: any) => (item.points ?? []).map((p: any) => Number(p.rolls ?? 1))),
))

const chartBounds = computed(() => {
  const values = gainSeries.value.flatMap((item: any) => (item.points ?? []).map(pointMetricValue))
  const rawMin = Math.min(0, ...values)
  const rawMax = Math.max(0, ...values)
  const span = Math.max(isZeroBaseline.value ? 1 : 0.001, rawMax - rawMin)
  return {
    min: rawMin,
    max: rawMax === rawMin ? rawMin + span : rawMax,
  }
})

function chartX(roll: number): number {
  const plotW = chartSize.width - chartSize.paddingLeft - chartSize.paddingRight
  return chartSize.paddingLeft + ((roll - 1) / Math.max(1, chartMaxRoll.value - 1)) * plotW
}

function chartY(value: number): number {
  const plotH = chartSize.height - chartSize.paddingTop - chartSize.paddingBottom
  const { min, max } = chartBounds.value
  const ratio = (value - min) / Math.max(1e-9, max - min)
  return chartSize.paddingTop + plotH - ratio * plotH
}

const chartZeroY = computed(() => chartY(0))

const chartGridLines = computed(() => {
  const { min, max } = chartBounds.value
  const rates = [0, 0.5, 1]
  return rates.map(rate => {
    const val = min + (max - min) * rate
    return {
      key: String(rate),
      y: chartY(val),
      label: isZeroBaseline.value
        ? formatNumber(val, 0)
        : `${(val * 100).toFixed(1)}%`,
    }
  })
})

const chartRollTicks = computed(() => Array.from({ length: chartMaxRoll.value }, (_, index) => {
  const roll = index + 1
  return { roll, x: chartX(roll) }
}))

function polylinePoints(item: any): string {
  return (item.points ?? [])
    .map((point: any) => `${chartX(Number(point.rolls ?? 1))},${chartY(pointMetricValue(point))}`)
    .join(" ")
}

const selectedCurveMilestones = computed(() => {
  const pts = selectedCurveItem.value?.points ?? []
  const targets = [1, 3, 5, 10]
  return targets
    .map(roll => pts.find((p: any) => Number(p.rolls) === roll))
    .filter(Boolean)
})

// Tab 3: main stat replacement (4/5/6 slot segmented view)
const mainStatSlotsMap = computed(() => customPanelStore.analysis?.mainStatDiffsBySlot ?? {})

const mainSlotOptions = computed(() => (["4", "5", "6"] as const).map(slot => {
  const configured = Boolean(customPanelStore.mainStats?.[slot])
  return {
    label: configured ? `${slot}号位` : `${slot}号位（未填）`,
    value: slot,
    disabled: !configured,
  }
}))

const hasAnyMainStatConfigured = computed(() => Boolean(
  customPanelStore.mainStats?.["4"] || customPanelStore.mainStats?.["5"] || customPanelStore.mainStats?.["6"],
))

watch(
  () => [customPanelStore.mainStats["4"], customPanelStore.mainStats["5"], customPanelStore.mainStats["6"]],
  () => {
    if (!customPanelStore.mainStats?.[selectedMainSlot.value]) {
      const firstConfigured = (["4", "5", "6"] as const).find(slot => Boolean(customPanelStore.mainStats?.[slot]))
      if (firstConfigured) selectedMainSlot.value = firstConfigured
    }
  },
  { immediate: true },
)

const activeMainSlotData = computed(() => mainStatSlotsMap.value?.[selectedMainSlot.value] ?? null)

const activeMainCandidates = computed(() => (activeMainSlotData.value?.candidates ?? []).map((item: any) => ({
  ...item,
  label: substatDisplayName(item.stat, item.mode),
  valueText: formatStoredStatValue(item.stat, Number(item.value), { percentMode: item.mode === "pct", mode: item.mode }),
})))

const blockingNotice = computed(() => {
  if (!props.luminescenceParametersValid) {
    return "请先在左栏填写有效的队友初始攻击力与耀变伤害占比。"
  }
  if (customPanelStore.validationErrors.length) {
    return "请先修正上方标红的无效面板数值。"
  }
  if (customPanelStore.error) {
    return customPanelStore.error
  }
  if (customPanelStore.analysisError) {
    return customPanelStore.analysisError
  }
  return ""
})
</script>

<template>
  <section class="workbench-card workbench-section custom-analysis-card" data-testid="custom-panel-analysis-card">
    <div class="panel-header workbench-section-header custom-analysis-head">
      <div class="workbench-card-title-group">
        <LineChart :size="15" class="workbench-card-title-icon" aria-hidden="true" />
        <h2 class="panel-title">{{ isLuminescence ? "词条评分分析" : "词条分析" }}</h2>
        <span v-if="customPanelStore.analysisLoading" class="custom-analysis-busy">计算中…</span>
      </div>
      <WorkbenchSegmentedControl
        class="custom-analysis-tabs"
        :model-value="customPanelStore.activeAnalysisTab"
        :options="analysisTabs"
        aria-label="自定义词条分析页签"
        @update:model-value="value => customPanelStore.setActiveAnalysisTab(value as CustomAnalysisTab)"
      />
    </div>

    <div class="workbench-section-body custom-analysis-body">
      <div v-if="blockingNotice" class="empty-state custom-analysis-empty">{{ blockingNotice }}</div>
      <div v-else-if="!customPanelStore.analysis" class="empty-state custom-analysis-empty">等待计算词条收益…</div>

      <!-- 页签 1：新增一条 -->
      <template v-else-if="customPanelStore.activeAnalysisTab === 'diff'">
        <div v-if="!formattedActiveSubstats.length" class="empty-state custom-analysis-empty">
          当前目标下没有单条正向或负向副词条收益（可切换「收益曲线」查看多条跨阈值效果）。
        </div>
        <div v-else class="custom-diff-list" data-testid="custom-analysis-diff-list">
          <div
            v-for="item in formattedActiveSubstats"
            :key="item.stat"
            class="custom-diff-row"
            :class="{ 'is-best': item.best }"
          >
            <span class="custom-diff-name">
              <strong>{{ item.label }}</strong>
              <small class="num">{{ item.stepLabel }}</small>
            </span>

            <span class="custom-diff-track" :class="{ 'has-zero-axis': hasNegativeSingleDiff }">
              <span
                class="custom-diff-fill"
                :class="item.isNegative ? 'is-negative' : 'is-positive'"
                :style="{ width: item.ratioPercent }"
              ></span>
            </span>

            <span class="custom-diff-pct num" :class="toneClass(item.absoluteDiff)">
              {{ isZeroBaseline ? "—" : signedPercentText(item.relativeDiff, 2) }}
            </span>
            <span class="custom-diff-abs num">{{ signedNumberText(item.absoluteDiff) }}</span>
          </div>
        </div>

        <div v-if="zeroSubstatDiffs.length" class="custom-zero-section">
          <button
            type="button"
            class="custom-zero-toggle"
            :aria-expanded="showZeroGainRows"
            @click="showZeroGainRows = !showZeroGainRows"
          >
            <span>其余 {{ zeroSubstatDiffs.length }} 项无单条收益</span>
            <ChevronUp v-if="showZeroGainRows" :size="13" aria-hidden="true" />
            <ChevronDown v-else :size="13" aria-hidden="true" />
          </button>
          <div v-if="showZeroGainRows" class="custom-zero-chips">
            <span v-for="item in zeroSubstatDiffs" :key="item.stat" class="custom-zero-chip">
              {{ substatDisplayName(item.stat, item.mode) }}
              <em v-if="item.hasAnyCurveGain">多条跨阈值</em>
            </span>
          </div>
        </div>
      </template>

      <!-- 页签 2：收益曲线 -->
      <template v-else-if="customPanelStore.activeAnalysisTab === 'gains'">
        <div class="custom-gains-toolbar">
          <WorkbenchSegmentedControl
            class="custom-gains-mode"
            :model-value="gainDisplayMode"
            :options="gainModeTabs"
            aria-label="收益曲线口径"
            @update:model-value="value => (gainDisplayMode = value as GainDisplayMode)"
          />
          <span class="custom-gains-hint">
            {{ gainDisplayMode === "marginal" ? "第 n 条相对第 n-1 条的边际收益" : "累计新增 1–10 条相对当前面板的提升" }}
          </span>
        </div>

        <div v-if="!gainSeries.length" class="empty-state custom-analysis-empty">
          当前配置下 1–10 条副词条均无可见收益变化。
        </div>
        <template v-else>
          <div class="custom-chart-wrap">
            <svg
              class="custom-line-chart"
              :viewBox="`0 0 ${chartSize.width} ${chartSize.height}`"
              role="img"
              :aria-label="isLuminescence ? '词条评分收益曲线' : '词条伤害收益曲线'"
            >
              <g v-for="line in chartGridLines" :key="line.key">
                <line
                  :x1="chartSize.paddingLeft"
                  :y1="line.y"
                  :x2="chartSize.width - chartSize.paddingRight"
                  :y2="line.y"
                  class="chart-grid-line"
                />
                <text x="6" :y="line.y + 4" class="chart-axis-label">{{ line.label }}</text>
              </g>
              <line
                :x1="chartSize.paddingLeft"
                :y1="chartZeroY"
                :x2="chartSize.width - chartSize.paddingRight"
                :y2="chartZeroY"
                class="chart-zero-line"
              />
              <line
                :x1="chartSize.paddingLeft"
                :y1="chartSize.paddingTop"
                :x2="chartSize.paddingLeft"
                :y2="chartSize.height - chartSize.paddingBottom"
                class="chart-axis-line"
              />
              <g v-for="tick in chartRollTicks" :key="tick.roll">
                <line
                  :x1="tick.x"
                  :y1="chartSize.height - chartSize.paddingBottom"
                  :x2="tick.x"
                  :y2="chartSize.height - chartSize.paddingBottom + 4"
                  class="chart-axis-line"
                />
                <text :x="tick.x" :y="chartSize.height - 9" class="chart-axis-label chart-axis-x">{{ tick.roll }}</text>
              </g>
              <polyline
                v-for="item in gainSeries"
                :key="item.stat"
                :points="polylinePoints(item)"
                fill="none"
                :stroke="item.color"
                :stroke-width="item.stat === selectedCurveStat ? 3 : 1.8"
                :opacity="selectedCurveStat && item.stat !== selectedCurveStat ? 0.35 : 1"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          </div>

          <div class="custom-curve-legend">
            <button
              v-for="item in gainSeries"
              :key="item.stat"
              type="button"
              class="custom-legend-chip"
              :class="{ 'is-active': item.stat === selectedCurveStat }"
              @click="selectedCurveStat = item.stat"
            >
              <i :style="{ background: item.color }"></i>
              <span>{{ item.label }}</span>
            </button>
          </div>

          <div v-if="selectedCurveItem && selectedCurveMilestones.length" class="custom-curve-summary">
            <span class="custom-curve-summary-title">{{ selectedCurveItem.label }}</span>
            <span v-for="pt in selectedCurveMilestones" :key="pt.rolls" class="custom-curve-point num">
              <em>+{{ pt.rolls }}条</em>
              <strong :class="toneClass(gainDisplayMode === 'marginal' ? pt.marginalAbsoluteGain : pt.absoluteGain)">
                {{
                  isZeroBaseline
                    ? signedNumberText(gainDisplayMode === "marginal" ? pt.marginalAbsoluteGain : pt.absoluteGain)
                    : signedPercentText(gainDisplayMode === "marginal" ? pt.marginalRelativeGain : pt.relativeGain, 2)
                }}
              </strong>
            </span>
          </div>
        </template>
      </template>

      <!-- 页签 3：主词条替换 -->
      <template v-else>
        <div v-if="!hasAnyMainStatConfigured" class="empty-state custom-analysis-empty">
          在上方选择 4/5/6 号位当前主词条（S 级 +15）后，即可在此对比替换为其他主词条的收益。
        </div>
        <template v-else>
          <div class="custom-main-toolbar">
            <WorkbenchSegmentedControl
              class="custom-main-slot-tabs"
              :model-value="selectedMainSlot"
              :options="mainSlotOptions"
              aria-label="主词条替换槽位"
              @update:model-value="value => (selectedMainSlot = value as '4' | '5' | '6')"
            />
            <span v-if="activeMainSlotData?.current" class="custom-main-current">
              当前：{{ substatDisplayName(activeMainSlotData.current.stat, activeMainSlotData.current.mode) }}
            </span>
          </div>

          <div v-if="activeMainSlotData?.status === 'invalidBaseline'" class="empty-state custom-analysis-empty">
            当前面板中的「{{ statLabel(activeMainSlotData.invalidReason, meta) }}」低于所选 S 级 +15 主词条扣除量，无法计算替换；请确认上方对应数值已计入主词条。
          </div>
          <div v-else-if="activeMainSlotData?.status !== 'ready' || !activeMainCandidates.length" class="empty-state custom-analysis-empty">
            当前槽位暂无可对比的候选主词条。
          </div>
          <div v-else class="custom-main-list" data-testid="custom-analysis-main-list">
            <div v-for="item in activeMainCandidates" :key="item.stat" class="custom-main-row">
              <span class="custom-main-name">
                <strong>{{ item.label }}</strong>
                <small class="num">{{ item.valueText }}</small>
                <span v-if="item.recommended" class="custom-rec-tag">推荐</span>
              </span>
              <span class="custom-main-pct num" :class="toneClass(item.absoluteDiff)">
                {{ isZeroBaseline ? "—" : signedPercentText(item.relativeDiff, 2) }}
              </span>
              <span class="custom-main-abs num">{{ signedNumberText(item.absoluteDiff) }}</span>
            </div>
          </div>
        </template>
      </template>
    </div>
  </section>
</template>

<style scoped>
.custom-analysis-card {
  display: flex;
  flex-direction: column;
  min-height: calc(355px + 3.5 * var(--wb-breath, 0px));
}

.custom-analysis-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.custom-analysis-busy {
  font-size: 11px;
  color: var(--app-muted);
}

.custom-analysis-tabs {
  max-width: 280px;
}

.custom-analysis-body {
  display: flex;
  flex-direction: column;
  gap: 8px;
  flex: 1 1 auto;
}

.custom-analysis-empty {
  margin: auto 0;
  padding: 20px 12px;
  text-align: center;
  color: var(--app-muted);
  font-size: 12.5px;
}

.custom-diff-list {
  display: grid;
  gap: 5px;
}

.custom-diff-row {
  display: grid;
  grid-template-columns: minmax(112px, 142px) minmax(0, 1fr) 68px 74px;
  align-items: center;
  gap: 8px;
  padding: 4px 8px;
  border-radius: 7px;
  background: var(--app-panel-muted);
  font-size: 12.5px;
}

.custom-diff-row.is-best {
  background: var(--app-accent-surface);
  box-shadow: inset 0 0 0 1px var(--app-accent-surface-border);
}

.custom-diff-name {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 4px;
  min-width: 0;
}

.custom-diff-name strong {
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.custom-diff-name small {
  color: var(--app-muted);
  font-size: 11px;
  flex: 0 0 auto;
}

.custom-diff-track {
  position: relative;
  height: 8px;
  border-radius: 999px;
  background: var(--app-panel-sunken, var(--app-border));
  overflow: hidden;
}

.custom-diff-fill {
  display: block;
  height: 100%;
  border-radius: 999px;
  transition: width 0.16s ease;
}

.custom-diff-fill.is-positive {
  background: var(--app-blue-strong);
}

.custom-diff-fill.is-negative {
  background: var(--app-red-strong, #dc2626);
}

.custom-diff-pct {
  text-align: right;
  font-weight: 700;
}

.custom-diff-abs {
  text-align: right;
  font-size: 11.5px;
  color: var(--app-text-secondary);
}

.is-positive {
  color: var(--app-green-strong, #16a34a);
}

.is-negative {
  color: var(--app-red-strong, #dc2626);
}

.is-neutral {
  color: var(--app-muted);
}

.custom-zero-section {
  display: grid;
  gap: 6px;
  margin-top: 2px;
}

.custom-zero-toggle {
  justify-self: start;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 6px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--app-muted);
  font-size: 11.5px;
  cursor: pointer;
}

.custom-zero-toggle:hover {
  background: var(--app-panel-muted);
  color: var(--app-text);
}

.custom-zero-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.custom-zero-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border-radius: 999px;
  border: 1px solid var(--app-border);
  background: var(--app-panel-muted);
  color: var(--app-text-secondary);
  font-size: 11.5px;
}

.custom-zero-chip em {
  font-style: normal;
  color: var(--app-highlight);
  font-weight: 600;
}

.custom-gains-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.custom-gains-mode {
  max-width: 190px;
}

.custom-gains-hint {
  font-size: 11.5px;
  color: var(--app-muted);
}

.custom-chart-wrap {
  width: 100%;
  overflow-x: auto;
}

.custom-line-chart {
  display: block;
  width: 100%;
  height: auto;
  max-height: 196px;
}

.chart-grid-line {
  stroke: var(--app-border);
  stroke-dasharray: 3 3;
  stroke-width: 1;
}

.chart-zero-line {
  stroke: var(--app-muted);
  stroke-width: 1;
  opacity: 0.65;
}

.chart-axis-line {
  stroke: var(--app-border);
  stroke-width: 1.2;
}

.chart-axis-label {
  fill: var(--app-muted);
  font-size: 10.5px;
  font-family: var(--app-font-num);
}

.chart-axis-x {
  text-anchor: middle;
}

.custom-curve-legend {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.custom-legend-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 8px;
  border-radius: 999px;
  border: 1px solid var(--app-border);
  background: var(--app-panel-muted);
  color: var(--app-text-secondary);
  font-size: 11.5px;
  cursor: pointer;
}

.custom-legend-chip.is-active {
  border-color: var(--app-accent-surface-border);
  background: var(--app-accent-surface);
  color: var(--app-text);
  font-weight: 650;
}

.custom-legend-chip i {
  width: 8px;
  height: 8px;
  border-radius: 50%;
}

.custom-curve-summary {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 14px;
  padding: 6px 10px;
  border-radius: 7px;
  background: var(--app-panel-muted);
  font-size: 12px;
}

.custom-curve-summary-title {
  font-weight: 700;
}

.custom-curve-point {
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
}

.custom-curve-point em {
  font-style: normal;
  color: var(--app-muted);
  font-size: 11px;
}

.custom-main-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.custom-main-slot-tabs {
  max-width: 310px;
}

.custom-main-current {
  font-size: 12px;
  color: var(--app-text-secondary);
}

.custom-main-list {
  display: grid;
  gap: 5px;
}

.custom-main-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 74px 78px;
  align-items: center;
  gap: 8px;
  padding: 5px 9px;
  border-radius: 7px;
  background: var(--app-panel-muted);
  font-size: 12.5px;
}

.custom-main-name {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.custom-main-name small {
  color: var(--app-muted);
  font-size: 11.5px;
}

.custom-rec-tag {
  padding: 0 5px;
  border-radius: 4px;
  border: 1px solid var(--app-accent-surface-border);
  background: var(--app-accent-surface);
  color: var(--app-blue-strong);
  font-size: 10.5px;
  font-weight: 650;
}

.custom-main-pct {
  text-align: right;
  font-weight: 700;
}

.custom-main-abs {
  text-align: right;
  font-size: 11.5px;
  color: var(--app-text-secondary);
}

@media (max-width: 600px) {
  .custom-diff-row {
    grid-template-columns: minmax(96px, 128px) minmax(0, 1fr) 60px;
  }

  .custom-diff-abs {
    display: none;
  }
}
</style>
