<script setup lang="ts">
import { computed, ref, watch } from "vue"
import { NButton, NModal } from "naive-ui"
import WorkbenchSegmentedControl from "@/components/workbench/WorkbenchSegmentedControl.vue"
import { calculateOutOfCombatPanel } from "@core/calculator-core.js"
import {
  analyzeDriveDiscStatDiffs,
  analyzeDriveDiscStatGains,
  analyzeDriveDiscSubstats,
} from "@core/driveDiscAnalysis-core.js"
import {
  evaluateObjectiveProgress,
  hasActivePriorityObjectives,
  resolveOptimizationPriorities,
  type OptimizationPriorityRule,
  type OptimizerObjectiveMode,
  type PriorityResolutionContext,
} from "@core/optimizer-objectives.js"
import { formatStoredStatValue } from "@core/shared-combat.js"
import { formatNumber, formatPercent, statLabel } from "@/utils/format"
import {
  buildPriorityGoalGuidance,
  formatPriorityDelta,
  formatPriorityPanelStat,
  formatPriorityUiTarget,
  fullPriorityStatLabel,
} from "@/utils/optimizerObjectives"

type AnalysisView = "goals" | "diff" | "substats" | "gains"
type GainDisplayMode = "cumulative" | "marginal"
type SubstatDiffBarMode = "last" | "next"

const PAIRED_PCT_STATS = new Set(["hpPct", "atkPct", "defPct"])
const PAIRED_FLAT_STATS = new Set(["hpFlat", "atkFlat", "defFlat"])

const props = withDefaults(defineProps<{
  show: boolean
  catalog: any
  meta: any
  input: any
  maxRolls?: number
  objectiveMode?: OptimizerObjectiveMode
  optimizationPriorities?: readonly OptimizationPriorityRule[]
  agent?: any
  priorityContext?: PriorityResolutionContext | null
}>(), {
  maxRolls: 10,
  objectiveMode: "damage",
  optimizationPriorities: () => [],
  agent: null,
  priorityContext: null,
})

const emit = defineEmits<{
  "update:show": [value: boolean]
}>()

const CHART_COLORS = [
  "#2f7df6",
  "#0f9f6e",
  "#b7791f",
  "var(--app-purple)",
  "#d14343",
  "var(--app-text-secondary)",
  "#16a34a",
  "#ea580c",
  "#64748b",
  "#0891b2",
]

const activeView = ref<AnalysisView>("diff")
const gainDisplayMode = ref<GainDisplayMode>("cumulative")
const substatDiffBarMode = ref<SubstatDiffBarMode>("last")
const analysisData = ref<any>(null)
const analysisError = ref("")

const hasPriorityGoals = computed(() => hasActivePriorityObjectives(props.objectiveMode, props.optimizationPriorities))

const analysisTabs = computed<Array<{ label: string, value: AnalysisView }>>(() => [
  ...(hasPriorityGoals.value ? [{ label: "目标进度", value: "goals" as const }] : []),
  { label: hasPriorityGoals.value ? "输出差异" : "差异计算", value: "diff" },
  { label: "当前副词条", value: "substats" },
  { label: hasPriorityGoals.value ? "输出收益曲线" : "收益曲线", value: "gains" },
])

const effectivePriorityContext = computed<PriorityResolutionContext>(() => props.priorityContext
  ? {
      ...props.priorityContext,
      agent: props.priorityContext.agent ?? props.agent,
      percentUnit: "percent",
    }
  : {
      agent: props.agent,
      percentUnit: "percent",
      coreSkillLevel: props.input?.coreSkillLevel,
      cinemaLevel: props.input?.cinemaLevel,
      potentialLevel: props.input?.potentialLevel,
      skillLevelsByCategory: props.input?.damage?.skillLevelsByCategory ?? props.input?.skillLevelsByCategory,
      ...(Array.isArray(props.input?.combatBuffs?.activeBuffIds) ? { activeBuffIds: props.input.combatBuffs.activeBuffIds } : {}),
      runtimeInputs: props.input?.combatBuffs?.runtimeInputs,
    })

const goalProgressRows = computed(() => {
  if (!hasPriorityGoals.value || !props.catalog || !props.input) return []
  try {
    const outOfCombat = calculateOutOfCombatPanel(props.catalog, props.input)
    const resolved = resolveOptimizationPriorities(props.optimizationPriorities, {
      ...effectivePriorityContext.value,
      keepUnresolved: true,
    })
    const baselineDamage = Number(analysisData.value?.gains?.baseline?.finalDamage ?? analysisData.value?.diffs?.baseline?.finalDamage ?? 0)
    const progress = evaluateObjectiveProgress(resolved, outOfCombat?.panel ?? null, baselineDamage || null, null)
    return progress.items.map((item, index) => {
      if (item.type === "output") {
        return {
          key: `goal-${index}-output`,
          rank: index + 1,
          kindLabel: "输出最高",
          statLabel: "当前计算目标",
          currentText: item.actual ? formatNumber(item.actual, 0) : "—",
          targetText: "伤害越高越好",
          gapText: "—",
          met: true,
          guidance: "可切至「输出差异」或「输出收益曲线」查看双暴与攻击等词条的输出边际收益。",
        }
      }
      const stat = String(item.stat)
      const label = fullPriorityStatLabel(stat, props.meta)
      const currentText = formatPriorityPanelStat(stat, item.actual, true)
      if (resolved[index]?.unresolved) {
        return {
          key: `goal-${index}-${stat}`,
          rank: index + 1,
          kindLabel: "优先达到",
          statLabel: label,
          currentText,
          targetText: "动态目标已失效",
          gapText: "无法判定",
          met: false,
          guidance: "请打开优化条件修正该动态目标，或恢复推荐配置。",
        }
      }
      if (item.type === "reach" && item.uiTargetValue != null) {
        const targetText = formatPriorityUiTarget(stat, item.uiTargetValue)
        const hasGap = item.met === false && item.gap !== null
        const gapText = item.met === true
          ? "已达标 ✓"
          : hasGap
            ? `差 ${formatPriorityDelta(stat, item.gap!)}`
            : "—"
        const guidance = item.met !== true && !hasGap
          ? "暂无当前局外面板数据，请先选择驱动盘。"
          : buildPriorityGoalGuidance({
              stat,
              type: item.type,
              met: item.met,
              gap: item.gap,
              uiTargetValue: item.uiTargetValue,
              meta: props.meta,
              catalog: props.catalog,
              driveDiscs: props.input?.driveDiscs,
              rule: resolved[index],
            })
        return {
          key: `goal-${index}-${stat}`,
          rank: index + 1,
          kindLabel: "优先达到",
          statLabel: label,
          currentText,
          targetText,
          gapText,
          met: item.met === true,
          guidance,
        }
      }
      return {
        key: `goal-${index}-${stat}`,
        rank: index + 1,
        kindLabel: "越高越好",
        statLabel: label,
        currentText,
        targetText: "最大化",
        gapText: "—",
        met: true,
        guidance: buildPriorityGoalGuidance({
          stat,
          type: "maximize",
          met: true,
          meta: props.meta,
          catalog: props.catalog,
          driveDiscs: props.input?.driveDiscs,
          rule: resolved[index],
        }),
      }
    })
  } catch {
    return []
  }
})

const gainModeTabs: Array<{ label: string, value: GainDisplayMode }> = [
  { label: "累计提升", value: "cumulative" },
  { label: "边际收益", value: "marginal" },
]

const substatDiffBarTabs: Array<{ label: string, value: SubstatDiffBarMode }> = [
  { label: "当前最后一条", value: "last" },
  { label: "新增一条", value: "next" },
]

const driveDiscCount = computed(() => Array.isArray(props.input?.driveDiscs) ? props.input.driveDiscs.length : 0)
const substatRows = computed(() => (analysisData.value?.substats?.stats ?? []).map((item: any) => ({
  ...item,
  label: substatDisplayName(item.stat, item.mode),
})))
const substatDiffRows = computed(() => analysisData.value?.diffs?.substatDiffs ?? [])
const hasAnyLastRoll = computed(() => substatDiffRows.value.some((item: any) => hasLastRollData(item)))
const effectiveSubstatBarMode = computed<SubstatDiffBarMode>(() =>
  substatDiffBarMode.value === "last" && hasAnyLastRoll.value ? "last" : "next",
)
// 条形图：支持在“当前最后一条”与“新增一条”之间切换，均按正向提升排序且常驻显示数值
const substatGainBars = computed(() => {
  const mode = effectiveSubstatBarMode.value
  const sourceRows = mode === "last"
    ? substatDiffRows.value.filter((item: any) => hasLastRollData(item))
    : substatDiffRows.value
  const rows = sourceRows
    .map((item: any) => {
      const barAbsoluteDiff = mode === "last" ? Number(item.lastRollAbsoluteDiff ?? 0) : Number(item.absoluteDiff ?? 0)
      const barRelativeDiff = mode === "last" ? Number(item.lastRollRelativeDiff ?? 0) : Number(item.relativeDiff ?? 0)
      return {
        ...item,
        barAbsoluteDiff,
        barRelativeDiff,
        gain: Math.max(0, barRelativeDiff || 0),
      }
    })
    .sort((left: any, right: any) => right.gain - left.gain || String(left.stat).localeCompare(String(right.stat), "zh-CN"))
  const max = Math.max(0, ...rows.map((item: any) => item.gain))
  return rows.map((item: any, index: number) => ({
    ...item,
    label: substatDisplayName(item.stat, item.mode),
    best: index === 0 && item.gain > 0,
    width: max > 0 ? `${(item.gain / max) * 100}%` : "0%",
  }))
})
const substatDiffTableRows = computed(() => {
  const mode = effectiveSubstatBarMode.value
  return [...substatDiffRows.value]
    .map((item: any) => ({
      ...item,
      label: substatDisplayName(item.stat, item.mode),
      currentRollsText: rollsText(item),
      hasLastRollDisplay: hasLastRollData(item),
    }))
    .sort((left: any, right: any) => {
      if (mode === "last") {
        const leftLast = left.hasLastRollDisplay ? Number(left.lastRollRelativeDiff ?? 0) : -Infinity
        const rightLast = right.hasLastRollDisplay ? Number(right.lastRollRelativeDiff ?? 0) : -Infinity
        return rightLast - leftLast
          || Number(right.relativeDiff ?? 0) - Number(left.relativeDiff ?? 0)
          || String(left.stat).localeCompare(String(right.stat), "zh-CN")
      }
      return Number(right.relativeDiff ?? 0) - Number(left.relativeDiff ?? 0)
        || (right.hasLastRollDisplay ? Number(right.lastRollRelativeDiff ?? 0) : -Infinity)
          - (left.hasLastRollDisplay ? Number(left.lastRollRelativeDiff ?? 0) : -Infinity)
        || String(left.stat).localeCompare(String(right.stat), "zh-CN")
    })
})
const mainStatSlots = computed<any[]>(() => (Object.values(analysisData.value?.diffs?.mainStatDiffsBySlot ?? {}) as any[])
  .sort((left: any, right: any) => Number(left.slot) - Number(right.slot)))
// 替换参考：只展示正收益替换并按提升幅度降序，避免把无效降伤替换混在列表中
const replacementRows = computed(() => (analysisData.value?.diffs?.substatReplacements ?? [])
  .map((row: any) => {
    const best = [...(row.candidates ?? [])]
      .filter((candidate: any) => candidate.stat !== row.stat)
      .sort((left: any, right: any) =>
        Number(right.absoluteDiff ?? 0) - Number(left.absoluteDiff ?? 0)
        || String(left.stat).localeCompare(String(right.stat), "zh-CN"))[0]
    return {
      ...row,
      label: substatDisplayName(row.stat, row.mode),
      best: best ? { ...best, label: substatDisplayName(best.stat, best.mode) } : null,
    }
  })
  .filter((row: any) => row.best && Number(row.best.absoluteDiff ?? 0) > 1e-9)
  .sort((left: any, right: any) =>
    Number(right.best.relativeDiff ?? 0) - Number(left.best.relativeDiff ?? 0)
    || Number(right.best.absoluteDiff ?? 0) - Number(left.best.absoluteDiff ?? 0)
    || String(left.stat).localeCompare(String(right.stat), "zh-CN")))

const chartSize = {
  width: 760,
  height: 280,
  paddingLeft: 52,
  paddingRight: 24,
  paddingTop: 24,
  paddingBottom: 42,
}

const gainSeries = computed(() => {
  const baseline = Number(analysisData.value?.gains?.baseline?.finalDamage ?? 0)
  return (analysisData.value?.gains?.stats ?? [])
    .map((item: any, index: number) => {
      const points = pointsWithMarginalGains(item.points ?? [], baseline)
      return {
        ...item,
        label: substatDisplayName(item.stat, item.mode),
        points,
        color: CHART_COLORS[index % CHART_COLORS.length],
        oneRoll: points[0] ?? null,
        maxGain: Math.max(0, ...points.map(point => gainPointValue(point))),
      }
    })
    .filter((item: any) => item.maxGain > 0)
    .sort((left: any, right: any) =>
      gainPointValue(right.oneRoll) - gainPointValue(left.oneRoll)
      || String(left.stat).localeCompare(String(right.stat), "zh-CN"))
})
const chartMaxRoll = computed(() => Math.max(1, ...gainSeries.value.flatMap((item: any) =>
  (item.points ?? []).map((point: any) => Number(point.rolls ?? 1)))))
const chartMaxGain = computed(() => Math.max(0.000001, ...gainSeries.value.flatMap((item: any) =>
  (item.points ?? []).map((point: any) => gainPointValue(point)))))
const chartGridLines = computed(() => [0, 0.25, 0.5, 0.75, 1].map(rate => {
  const y = chartY(chartMaxGain.value * rate)
  return {
    key: String(rate),
    y,
    label: percentText(chartMaxGain.value * rate, 1),
  }
}))
const chartRollTicks = computed(() => Array.from({ length: chartMaxRoll.value }, (_, index) => {
  const roll = index + 1
  return {
    roll,
    x: chartX(roll),
  }
}))
const lastGainRoll = computed(() => Math.max(1, ...gainSeries.value.flatMap((item: any) =>
  (item.points ?? []).map((point: any) => Number(point.rolls ?? 1)))))

watch(() => props.show, visible => {
  if (visible) {
    activeView.value = hasPriorityGoals.value ? "goals" : "diff"
    gainDisplayMode.value = "cumulative"
    substatDiffBarMode.value = "last"
    refreshAnalysis()
  }
}, { immediate: true })

watch(() => [props.catalog, props.input], () => {
  if (props.show) {
    refreshAnalysis()
  }
})

function setShow(value: boolean) {
  emit("update:show", value)
}

function refreshAnalysis() {
  analysisError.value = ""
  try {
    if (!props.catalog || !props.input) {
      throw new Error("计算数据尚未加载完成。")
    }
    if (!driveDiscCount.value) {
      throw new Error("请先选择或计算一套驱动盘。")
    }
    analysisData.value = {
      diffs: analyzeDriveDiscStatDiffs(props.catalog, props.input),
      substats: analyzeDriveDiscSubstats(props.catalog, props.input),
      gains: analyzeDriveDiscStatGains(props.catalog, {
        ...props.input,
        maxRolls: props.maxRolls,
      }),
    }
  } catch (error) {
    analysisData.value = null
    analysisError.value = error instanceof Error ? error.message : String(error)
  }
}

function statName(stat: string) {
  return statLabel(stat, props.meta)
}

function substatDisplayName(stat: string, mode = "") {
  const name = statName(stat)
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

function hasLastRollData(item: any) {
  return Boolean(item?.hasLastRoll)
    && item?.lastRollRelativeDiff !== null
    && item?.lastRollRelativeDiff !== undefined
    && Number.isFinite(Number(item.lastRollRelativeDiff))
}

function rollsValue(item: any) {
  if (item?.currentRolls !== undefined && item?.currentRolls !== null && Number.isFinite(Number(item.currentRolls))) {
    return Number(item.currentRolls)
  }
  const step = Number(item?.step ?? item?.addedValue ?? 0)
  const current = Number(item?.currentValue ?? 0)
  if (Number.isFinite(step) && step > 0 && Number.isFinite(current)) {
    return current / step
  }
  return 0
}

function rollsText(item: any) {
  return numberText(rollsValue(item), 2)
}

function numberText(value: unknown, digits = 3) {
  return formatNumber(value, digits)
}

function percentText(value: unknown, digits = 3) {
  return formatPercent(value, digits)
}

function fixedPercentText(value: unknown, digits = 3) {
  const number = Number(value)
  if (!Number.isFinite(number)) {
    return "-"
  }
  if (Math.abs(number) < 1e-12) {
    return "0%"
  }
  const formatted = new Intl.NumberFormat("zh-CN", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(number * 100)
  return `${formatted}%`
}

function signedNumberText(value: unknown, digits = 0) {
  const number = Number(value)
  if (!Number.isFinite(number)) {
    return "-"
  }
  if (Math.abs(number) < 1e-9) {
    return "0"
  }
  return `${number > 0 ? "+" : "-"}${numberText(Math.abs(number), digits)}`
}

function signedPercentText(value: unknown, digits = 3) {
  const number = Number(value)
  if (!Number.isFinite(number)) {
    return "-"
  }
  if (Math.abs(number) < 1e-12) {
    return "0%"
  }
  return `${number > 0 ? "+" : "-"}${fixedPercentText(Math.abs(number), digits)}`
}

function storedValue(stat: string, value: unknown, mode = "") {
  return formatStoredStatValue(stat, Number(value), { percentMode: mode === "pct", mode })
}

function diffTone(value: unknown) {
  const number = Number(value)
  if (number > 0) {
    return "positive"
  }
  if (number < 0) {
    return "negative"
  }
  return "neutral"
}

function substatBarWidth(item: any) {
  const total = Math.max(0.000001, Number(analysisData.value?.substats?.totalEffectiveRolls ?? 0))
  const width = (Number(item?.effectiveRolls ?? 0) / total) * 100
  return `${Math.max(2, Math.min(100, width))}%`
}

function currentMainStatText(current: any) {
  if (!current) {
    return "未选择"
  }
  return `${substatDisplayName(current.stat, current.mode)} ${storedValue(current.stat, current.value, current.mode)}`
}

function gainPointValue(point: any, mode = gainDisplayMode.value) {
  return Number(mode === "marginal" ? point?.marginalRelativeGain : point?.relativeGain) || 0
}

function gainPointAbsoluteValue(point: any, mode = gainDisplayMode.value) {
  return Number(mode === "marginal" ? point?.marginalAbsoluteGain : point?.absoluteGain) || 0
}

function pointsWithMarginalGains(points: any[] = [], baselineFinalDamage = 0) {
  let previousDamage = Number(baselineFinalDamage) || 0
  return points.map(point => {
    const finalDamage = Number(point.finalDamage ?? 0)
    const marginalAbsoluteGain = finalDamage - previousDamage
    const marginalRelativeGain = previousDamage > 0 ? marginalAbsoluteGain / previousDamage : 0
    previousDamage = finalDamage
    return {
      ...point,
      marginalAbsoluteGain: Number.isFinite(marginalAbsoluteGain) ? Number(marginalAbsoluteGain.toFixed(6)) : 0,
      marginalRelativeGain: Number.isFinite(marginalRelativeGain) ? Number(marginalRelativeGain.toFixed(10)) : 0,
    }
  })
}

const substatDiffBarOptions = computed(() => substatDiffBarTabs.map(mode => ({
  label: mode.label,
  value: mode.value,
  disabled: mode.value === "last" && !hasAnyLastRoll.value,
})))

function setActiveView(value: string) {
  if (value === "goals" || value === "substats" || value === "gains" || value === "diff") {
    activeView.value = value
  }
}

function setGainDisplayMode(value: string) {
  if (value === "cumulative" || value === "marginal") {
    gainDisplayMode.value = value
  }
}

function setSubstatDiffBarMode(value: string) {
  if (value === "next" || value === "last") {
    substatDiffBarMode.value = value
  }
}

function chartX(rolls: unknown) {
  const plotWidth = chartSize.width - chartSize.paddingLeft - chartSize.paddingRight
  return chartSize.paddingLeft + ((Number(rolls) - 1) / Math.max(1, chartMaxRoll.value - 1)) * plotWidth
}

function chartY(value: unknown) {
  const plotHeight = chartSize.height - chartSize.paddingTop - chartSize.paddingBottom
  return chartSize.paddingTop + plotHeight - (Number(value) / chartMaxGain.value) * plotHeight
}

function seriesPoints(item: any) {
  return (item.points ?? [])
    .map((point: any) => `${chartX(point.rolls)},${chartY(gainPointValue(point))}`)
    .join(" ")
}

function lastPoint(item: any) {
  const points = item?.points ?? []
  return points[points.length - 1] ?? null
}
</script>

<template>
  <NModal
    :show="props.show"
    preset="card"
    title="驱动盘词条分析"
    class="calculation-modal"
    style="width: min(1020px, calc(100vw - 24px)); max-width: 1020px"
    @update:show="setShow"
  >
    <div class="drive-disc-analysis calculation-modal-body section-band ui-layout-scope" data-layout-surface="drive-disc-analysis">
      <div class="analysis-top-bar">
        <WorkbenchSegmentedControl
          class="analysis-main-tabs"
          :model-value="activeView"
          :options="analysisTabs"
          aria-label="词条分析视图"
          @update:model-value="setActiveView"
        />
      </div>

      <div v-if="analysisError" class="empty-state">{{ analysisError }}</div>
      <div v-else-if="!analysisData" class="empty-state">等待分析</div>

      <template v-else-if="activeView === 'goals'">
        <div v-if="!goalProgressRows.length" class="empty-state">当前未配置属性优先目标。</div>
        <div v-else class="analysis-table-wrap analysis-goal-table-wrap" data-testid="analysis-goal-progress">
          <table class="data-table analysis-table analysis-goal-table">
            <thead>
              <tr>
                <th>优先级</th>
                <th>属性</th>
                <th>当前局外值</th>
                <th>推荐/设定目标</th>
                <th>状态与差距</th>
                <th>参考方向</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in goalProgressRows" :key="row.key">
                <td class="num" data-label="优先级">#{{ row.rank }} {{ row.kindLabel }}</td>
                <td data-label="属性"><strong>{{ row.statLabel }}</strong></td>
                <td class="num" data-label="当前局外值">{{ row.currentText }}</td>
                <td class="num" data-label="推荐/设定目标">{{ row.targetText }}</td>
                <td class="num" :class="row.met ? 'goal-cell-ok' : 'goal-cell-warn'" data-label="状态与差距">{{ row.gapText }}</td>
                <td class="goal-guidance-cell" data-label="参考方向">{{ row.guidance }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>

      <template v-else-if="activeView === 'substats'">
        <div v-if="!substatRows.length" class="empty-state">当前驱动盘没有可统计的副词条。</div>
        <template v-else>
          <div class="analysis-bar-list">
            <div v-for="(item, index) in substatRows" :key="item.stat" class="analysis-bar-row">
              <span>{{ item.label }}</span>
              <div class="analysis-bar-track">
                <div
                  class="analysis-bar-fill"
                  :style="{ width: substatBarWidth(item), background: CHART_COLORS[index % CHART_COLORS.length] }"
                ></div>
              </div>
              <strong>{{ numberText(item.effectiveRolls, 2) }}</strong>
            </div>
          </div>

          <div class="analysis-table-wrap">
            <table class="data-table analysis-table">
              <thead>
                <tr>
                  <th>词条</th>
                  <th>当前词条数</th>
                  <th>累计数值</th>
                  <th>出现次数</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="item in substatRows" :key="item.stat">
                  <td>{{ item.label }}</td>
                  <td class="num">{{ numberText(item.effectiveRolls, 2) }}</td>
                  <td class="num">{{ storedValue(item.stat, item.value, item.mode) }}</td>
                  <td class="num">{{ item.occurrenceCount ?? 0 }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </template>
      </template>

      <template v-else-if="activeView === 'gains'">
        <div class="analysis-mode-row">
          <WorkbenchSegmentedControl
            class="analysis-sub-tabs"
            :model-value="gainDisplayMode"
            :options="gainModeTabs"
            aria-label="收益曲线展示方式"
            @update:model-value="setGainDisplayMode"
          />
          <span>{{ gainDisplayMode === "marginal" ? "第 n 条词条相对第 n-1 条后的提升" : "新增 n 条词条后相对当前基准的提升" }}</span>
        </div>

        <div v-if="!gainSeries.length" class="empty-state">当前配置下没有可见的副词条收益。</div>
        <template v-else>
          <div class="analysis-line-chart-wrap">
            <svg class="analysis-line-chart" :viewBox="`0 0 ${chartSize.width} ${chartSize.height}`" role="img" aria-label="词条收益曲线">
              <g v-for="line in chartGridLines" :key="line.key">
                <line :x1="chartSize.paddingLeft" :y1="line.y" :x2="chartSize.width - chartSize.paddingRight" :y2="line.y" class="analysis-grid-line"></line>
                <text x="8" :y="line.y + 4" class="analysis-axis-label">{{ line.label }}</text>
              </g>
              <line :x1="chartSize.paddingLeft" :y1="chartSize.paddingTop" :x2="chartSize.paddingLeft" :y2="chartSize.height - chartSize.paddingBottom" class="analysis-axis-line"></line>
              <line :x1="chartSize.paddingLeft" :y1="chartSize.height - chartSize.paddingBottom" :x2="chartSize.width - chartSize.paddingRight" :y2="chartSize.height - chartSize.paddingBottom" class="analysis-axis-line"></line>
              <g v-for="tick in chartRollTicks" :key="tick.roll">
                <line :x1="tick.x" :y1="chartSize.height - chartSize.paddingBottom" :x2="tick.x" :y2="chartSize.height - chartSize.paddingBottom + 5" class="analysis-axis-line"></line>
                <text :x="tick.x" :y="chartSize.height - 15" class="analysis-axis-label analysis-axis-label-x">{{ tick.roll }}</text>
              </g>
              <polyline
                v-for="item in gainSeries"
                :key="item.stat"
                :points="seriesPoints(item)"
                fill="none"
                :stroke="item.color"
                stroke-width="2.5"
                stroke-linecap="round"
                stroke-linejoin="round"
              ></polyline>
            </svg>
          </div>

          <div class="analysis-legend">
            <span v-for="item in gainSeries" :key="item.stat">
              <i :style="{ background: item.color }"></i>{{ item.label }}
            </span>
          </div>

          <div class="analysis-table-wrap">
            <table class="data-table analysis-table">
              <thead>
                <tr>
                  <th>词条</th>
                  <th>{{ gainDisplayMode === "marginal" ? "第1条边际收益" : "1 词条提升" }}</th>
                  <th>{{ gainDisplayMode === "marginal" ? `第${lastGainRoll}条边际收益` : `${lastGainRoll} 词条提升` }}</th>
                  <th>1 词条伤害差值</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="item in gainSeries" :key="item.stat">
                  <td>{{ item.label }}</td>
                  <td class="num">{{ fixedPercentText(gainPointValue(item.oneRoll), 3) }}</td>
                  <td class="num">{{ fixedPercentText(gainPointValue(lastPoint(item)), 3) }}</td>
                  <td class="num">{{ signedNumberText(gainPointAbsoluteValue(item.oneRoll)) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </template>
      </template>

      <template v-else>
        <section class="analysis-section">
          <div class="analysis-section-head">
            <h3>副词条差异计算</h3>
            <WorkbenchSegmentedControl
              v-if="substatDiffRows.length"
              class="analysis-sub-tabs"
              data-testid="substat-diff-mode-toggle"
              :model-value="effectiveSubstatBarMode"
              :options="substatDiffBarOptions"
              aria-label="副词条差异排行口径"
              @update:model-value="setSubstatDiffBarMode"
            />
          </div>
          <div v-if="!substatDiffRows.length" class="empty-state compact">当前伤害目标下没有可见的副词条边际收益。</div>
          <figure v-if="substatGainBars.length" class="gain-bars" data-testid="substat-gain-bars">
            <ol :aria-label="effectiveSubstatBarMode === 'last' ? '当前最后一条副词条的伤害提升排名' : '每加一条副词条的伤害提升排名'">
              <li
                v-for="item in substatGainBars"
                :key="item.stat"
                class="gain-bar-row"
                :class="{ 'is-best': item.best }"
                tabindex="0"
                :aria-label="`${item.label}：伤害 ${signedNumberText(item.barAbsoluteDiff)}（${signedPercentText(item.barRelativeDiff, 3)}）`"
              >
                <span class="gain-bar-name">{{ item.label }}</span>
                <span class="gain-bar-track">
                  <span class="gain-bar-fill" :style="{ width: item.width }"></span>
                </span>
                <span class="gain-bar-value num">{{ signedPercentText(item.barRelativeDiff, 3) }}</span>
              </li>
            </ol>
          </figure>
          <div v-if="substatDiffTableRows.length" class="analysis-table-wrap">
            <table class="data-table analysis-table">
              <thead>
                <tr>
                  <th>候选副词条</th>
                  <th>当前词条数</th>
                  <th>当前最后一条</th>
                  <th>新增一条</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="item in substatDiffTableRows" :key="item.stat">
                  <td>{{ item.label }}</td>
                  <td class="num" :title="storedValue(item.stat, item.currentValue, item.mode)">{{ item.currentRollsText }}</td>
                  <td class="num">
                    <span v-if="item.hasLastRollDisplay" class="analysis-diff-pair">
                      <span class="analysis-diff-cell" :class="diffTone(item.lastRollRelativeDiff)">{{ signedPercentText(item.lastRollRelativeDiff, 3) }}</span>
                      <small class="analysis-diff-abs">{{ signedNumberText(item.lastRollAbsoluteDiff) }}</small>
                    </span>
                    <span v-else class="analysis-diff-cell neutral">-</span>
                  </td>
                  <td class="num">
                    <span class="analysis-diff-pair">
                      <span class="analysis-diff-cell" :class="diffTone(item.relativeDiff)">{{ signedPercentText(item.relativeDiff, 3) }}</span>
                      <small class="analysis-diff-abs">{{ signedNumberText(item.absoluteDiff) }}</small>
                    </span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section v-if="replacementRows.length" class="analysis-section">
          <h3>已有副词条替换参考</h3>
          <div class="analysis-table-wrap">
            <table class="data-table analysis-table">
              <thead>
                <tr>
                  <th>已有词条</th>
                  <th>最优替换</th>
                  <th>替换收益</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="item in replacementRows" :key="item.stat">
                  <td>{{ item.label }}</td>
                  <td>{{ item.best.label }}</td>
                  <td class="num">
                    <span class="analysis-diff-pair">
                      <span class="analysis-diff-cell" :class="diffTone(item.best.relativeDiff)">{{ signedPercentText(item.best.relativeDiff, 3) }}</span>
                      <small class="analysis-diff-abs">{{ signedNumberText(item.best.absoluteDiff) }}</small>
                    </span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section class="analysis-section">
          <h3>主词条差异计算</h3>
          <div v-if="!mainStatSlots.length" class="empty-state compact">暂无可分析的主词条槽位。</div>
          <div v-else class="analysis-slot-grid ui-field-grid ui-field-grid--comfortable" data-layout-surface="drive-disc-analysis-slots">
            <article v-for="slot in mainStatSlots" :key="slot.slot" class="analysis-slot-block">
              <div class="analysis-slot-head">
                <strong>{{ slot.slot }}号位</strong>
                <span>当前：{{ currentMainStatText(slot.current) }}</span>
              </div>
              <div v-if="!(slot.candidates ?? []).length" class="empty-state compact">当前主词条已经是该槽位唯一候选。</div>
              <div v-else class="analysis-table-wrap analysis-slot-table-wrap">
                <table class="data-table analysis-table analysis-slot-table">
                  <thead>
                    <tr>
                      <th>替换为</th>
                      <th>替换收益</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="item in slot.candidates" :key="item.stat">
                      <td data-label="替换为">{{ substatDisplayName(item.stat, item.mode) }}</td>
                      <td class="num" data-label="替换收益">
                        <span class="analysis-diff-pair">
                          <span class="analysis-diff-cell" :class="diffTone(item.relativeDiff)">{{ signedPercentText(item.relativeDiff, 3) }}</span>
                          <small class="analysis-diff-abs">{{ signedNumberText(item.absoluteDiff) }}</small>
                        </span>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </article>
          </div>
        </section>
      </template>
    </div>
    <template #footer>
      <div class="drawer-footer calculation-modal-footer">
        <NButton type="primary" @click="setShow(false)">关闭</NButton>
      </div>
    </template>
  </NModal>
</template>

<style scoped>
.drive-disc-analysis {
  grid-template-columns: minmax(0, 1fr);
  padding-right: 2px;
  scrollbar-gutter: stable;
}

.analysis-top-bar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  min-width: 0;
  max-width: 100%;
}

.analysis-main-tabs {
  max-width: min(100%, 440px);
}

.analysis-sub-tabs {
  max-width: min(100%, 240px);
}

.analysis-mode-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px 14px;
  color: var(--app-muted);
  font-size: 13px;
}

.gain-bars {
  display: grid;
  gap: 8px;
  margin: 0 0 8px;
}

.gain-bars ol {
  display: grid;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.gain-bar-row {
  display: grid;
  grid-template-columns: minmax(76px, 120px) minmax(0, 1fr) minmax(68px, auto);
  align-items: center;
  gap: 10px;
  min-width: 0;
  padding: 2px 4px;
  border-radius: 6px;
  outline: none;
}

.gain-bar-row:hover,
.gain-bar-row:focus-visible {
  background: var(--app-panel-muted);
}

.gain-bar-row:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 1px;
}

.gain-bar-name {
  min-width: 0;
  color: var(--app-text-secondary);
  font-size: 12px;
  font-weight: 650;
  overflow-wrap: anywhere;
}

.gain-bar-track {
  position: relative;
  display: flex;
  align-items: center;
  min-width: 0;
  height: 11px;
  border-radius: 999px;
  background: var(--app-panel-sunken);
  overflow: hidden;
}

.gain-bar-fill {
  flex: 0 0 auto;
  height: 100%;
  max-width: 100%;
  border-radius: 999px;
  background: var(--app-blue);
}

.gain-bar-row.is-best .gain-bar-fill {
  background: var(--app-highlight);
}

.gain-bar-value {
  color: var(--app-text-secondary);
  font-size: 12px;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
  text-align: right;
  white-space: nowrap;
}

.gain-bar-row.is-best .gain-bar-value {
  color: var(--app-highlight);
  font-weight: 800;
}

.analysis-section {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 10px;
  min-width: 0;
}

.analysis-section-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
}

.analysis-section h3 {
  margin: 0;
  font-size: 14px;
  font-weight: 750;
}

.analysis-table-wrap {
  min-width: 0;
  max-width: 100%;
  overflow: auto;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius-sm);
}

.analysis-table th,
.analysis-table td {
  white-space: nowrap;
}

.analysis-diff-pair {
  display: inline-flex;
  align-items: baseline;
  justify-content: flex-end;
  gap: 8px;
}

.analysis-diff-cell {
  font-variant-numeric: tabular-nums;
}

.analysis-diff-cell.positive {
  color: var(--app-green);
  font-weight: 800;
}

.analysis-diff-cell.negative {
  color: var(--app-red);
  font-weight: 800;
}

.analysis-diff-cell.neutral {
  color: var(--app-muted);
}

.analysis-diff-abs {
  color: var(--app-muted);
  font-size: 12px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}

.analysis-bar-list {
  display: grid;
  gap: 8px;
  padding: 12px;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius-sm);
  background: var(--app-panel-muted);
}

.analysis-bar-row {
  display: grid;
  grid-template-columns: minmax(90px, 150px) minmax(120px, 1fr) minmax(64px, auto);
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.analysis-bar-row span {
  min-width: 0;
  overflow: visible;
  color: var(--app-text);
  font-size: 13px;
  font-weight: 700;
  text-overflow: clip;
  white-space: normal;
  overflow-wrap: anywhere;
}

.analysis-bar-row strong {
  color: var(--app-muted);
  font-variant-numeric: tabular-nums;
  text-align: right;
}

.analysis-bar-track {
  height: 9px;
  overflow: hidden;
  border-radius: 999px;
  background: var(--app-panel-sunken);
}

.analysis-bar-fill {
  height: 100%;
  min-width: 2px;
  border-radius: inherit;
}

.analysis-line-chart-wrap {
  overflow: auto;
  padding: 8px;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius-sm);
  background: var(--app-panel);
}

.analysis-line-chart {
  display: block;
  width: min(100%, 760px);
  min-width: 620px;
  height: auto;
}

.analysis-grid-line {
  stroke: var(--app-border);
  stroke-width: 1;
}

.analysis-axis-line {
  stroke: var(--app-border-strong);
  stroke-width: 1.2;
}

.analysis-axis-label {
  fill: var(--app-muted);
  font-size: 12px;
  font-weight: 700;
}

.analysis-axis-label-x {
  text-anchor: middle;
}

.analysis-legend {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 12px;
  color: var(--app-muted);
  font-size: 12px;
  font-weight: 700;
}

.analysis-legend span {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.analysis-legend i {
  display: inline-block;
  width: 10px;
  height: 10px;
  border-radius: 50%;
}

.analysis-slot-grid {
  --ui-field-min: 320px;
  gap: 12px;
}

.analysis-slot-block {
  display: grid;
  align-content: start;
  gap: 10px;
  min-width: 0;
  padding: 12px;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius-sm);
  background: var(--app-panel-muted);
}

.analysis-slot-head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 4px 10px;
  min-width: 0;
}

.analysis-slot-head strong {
  font-size: 14px;
}

.analysis-slot-head span {
  color: var(--app-text-secondary);
  font-size: 13px;
  font-weight: 650;
  overflow-wrap: anywhere;
}

.analysis-slot-table-wrap {
  overflow-x: hidden;
}

.analysis-slot-table {
  table-layout: fixed;
}

.analysis-slot-table th,
.analysis-slot-table td {
  padding: 9px 10px;
}

.analysis-slot-table th {
  line-height: 1.35;
  white-space: normal;
}

.analysis-slot-table th:nth-child(1) {
  width: 44%;
}

.analysis-slot-table th:nth-child(2) {
  width: 56%;
}

.analysis-slot-table td:first-child {
  overflow-wrap: anywhere;
  white-space: normal;
}

.analysis-slot-table .analysis-diff-pair {
  flex-wrap: wrap;
  gap: 2px 8px;
}

.empty-state.compact {
  min-height: 72px;
  padding: 12px;
  text-align: center;
}

@container ui-layout (max-width: 720px) {
  .analysis-bar-row {
    grid-template-columns: minmax(0, 1fr);
  }

  .analysis-bar-row strong {
    text-align: left;
  }
}

@container ui-layout (max-width: 520px) {
  .analysis-main-tabs {
    width: 100%;
    max-width: 100%;
  }

  .analysis-main-tabs :deep(.workbench-segmented-control__option) {
    padding: 4px 4px;
    font-size: 12px;
    line-height: 1.25;
    white-space: normal;
    overflow-wrap: anywhere;
  }

  .analysis-diff-pair {
    display: inline-grid;
    justify-items: end;
    gap: 1px;
    line-height: 1.25;
  }

  .analysis-slot-block {
    padding: 10px;
  }

  .analysis-slot-table,
  .analysis-slot-table tbody {
    display: block;
    width: 100%;
  }

  .analysis-slot-table thead {
    display: none;
  }

  .analysis-slot-table tr {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: 8px 12px;
    padding: 10px;
    border-bottom: 1px solid var(--app-border);
  }

  .analysis-slot-table tr:last-child {
    border-bottom: 0;
  }

  .analysis-slot-table td {
    display: grid;
    gap: 2px;
    min-width: 0;
    padding: 0;
    border-bottom: 0;
    font-size: 12px;
    overflow-wrap: anywhere;
    text-align: left;
    white-space: normal;
  }

  .analysis-slot-table td::before {
    content: attr(data-label);
    color: var(--app-muted);
    font-size: 11px;
    font-weight: 700;
  }

  .analysis-slot-table .analysis-diff-pair {
    justify-content: flex-start;
  }
}

.goal-cell-ok {
  color: var(--app-green-strong);
  font-weight: 700;
}

.goal-cell-warn {
  color: var(--app-amber-strong);
  font-weight: 750;
}

.analysis-table td.goal-guidance-cell {
  white-space: normal;
  min-width: 240px;
  line-height: 1.45;
  color: var(--app-text-secondary);
}
</style>

<style scoped>
@container ui-layout (max-width: 520px) {
  .analysis-goal-table-wrap {
    overflow-x: visible;
  }

  .analysis-goal-table,
  .analysis-goal-table tbody {
    display: block;
    width: 100%;
  }

  .analysis-goal-table thead {
    display: none;
  }

  .analysis-goal-table tr {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    align-items: start;
    gap: 8px 10px;
    padding: 10px 12px;
    border-bottom: 1px solid var(--app-border);
  }

  .analysis-goal-table tbody tr:last-child {
    border-bottom: 0;
  }

  .analysis-goal-table td,
  .analysis-table td.goal-guidance-cell {
    display: grid;
    align-content: start;
    gap: 2px;
    min-width: 0;
    padding: 0;
    border-bottom: 0;
    font-size: 12px;
    line-height: 1.4;
    text-align: left;
    white-space: normal;
    overflow-wrap: anywhere;
  }

  .analysis-goal-table td::before {
    content: attr(data-label);
    color: var(--app-muted);
    font-size: 11px;
    font-weight: 700;
    white-space: normal;
  }

  .analysis-goal-table td.goal-guidance-cell {
    grid-column: 1 / -1;
  }
}
</style>
