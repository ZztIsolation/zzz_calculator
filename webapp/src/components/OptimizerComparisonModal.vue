<script setup lang="ts">
import { computed } from "vue"
import { NButton, NModal } from "naive-ui"
import {
  evaluateObjectiveProgress,
  findUnresolvedPriorityRules,
  hasActivePriorityObjectives,
  resolveOptimizationPriorities,
  type OptimizationPriorityRule,
  type OptimizerObjectiveMode,
  type PriorityResolutionContext,
} from "@core/optimizer-objectives.js"
import { formatNumber, labelOf } from "@/utils/format"
import {
  evaluatePrioritySchemeList,
  formatPriorityChain,
  formatPriorityDelta,
  formatPriorityPanelStat,
  formatPriorityUiTarget,
  fullPriorityStatLabel,
  hasPriorityObjectiveValues,
  objectiveDiffBadge,
  rankOneObjectiveBadge,
  resolveRankOneScheme,
  shortPriorityStatLabel,
  type ObjectiveBadgeInfo,
  type ObjectiveProgressSnapshot,
  type ObjectiveSchemeLike,
} from "@/utils/optimizerObjectives"

const props = defineProps<{
  show: boolean
  schemes: readonly any[]
  selectedRank: number
  discMode: string
  objectiveMode: OptimizerObjectiveMode
  priorities: readonly OptimizationPriorityRule[]
  resultsStale?: boolean
  agent?: any
  meta?: any
  priorityContext?: PriorityResolutionContext
  driveDiscSets?: readonly any[]
  manualPanel?: Record<string, number> | null
  manualScore?: number | null
  manualSetText?: string
  hasManualDiscs?: boolean
  isLuminescenceScore?: boolean
  scoreSuffix?: string
}>()

const emit = defineEmits<{
  "update:show": [value: boolean]
  selectRank: [rank: number]
}>()

const effectiveContext = computed<PriorityResolutionContext>(() => ({
  ...(props.priorityContext ?? {}),
  agent: props.priorityContext?.agent ?? props.agent,
  percentUnit: "percent",
}))
const priorityActive = computed(() => hasActivePriorityObjectives(props.objectiveMode, props.priorities))
const unresolvedRules = computed(() => priorityActive.value
  ? findUnresolvedPriorityRules(props.priorities, effectiveContext.value)
  : [])
const resolvedPriorities = computed(() => priorityActive.value
  ? resolveOptimizationPriorities(props.priorities, effectiveContext.value)
  : [])
const statColumns = computed(() => resolvedPriorities.value
  .map((rule, ruleIndex) => ({ ...rule, ruleIndex }))
  .filter(rule => rule.type !== "output" && rule.stat))
const priorityChainText = computed(() => priorityActive.value
  ? (unresolvedRules.value.length > 0
      ? "动态目标已失效"
      : formatPriorityChain(resolvedPriorities.value, props.meta, effectiveContext.value))
  : "当前技能循环伤害最高")
const bestScheme = computed(() => resolveRankOneScheme<ObjectiveSchemeLike>(null, props.schemes ?? []))

function formatScore(value: number | null | undefined) {
  const num = Number(value)
  if (!Number.isFinite(num) || num <= 0) return "—"
  const text = formatNumber(num, props.isLuminescenceScore ? 3 : 0)
  return props.isLuminescenceScore && props.scoreSuffix ? `${text} ${props.scoreSuffix}` : text
}

function setCompositionText(scheme: any) {
  const discs = Array.isArray(scheme?.driveDiscs) ? scheme.driveDiscs : []
  const counts = new Map<string, { name: string, count: number }>()
  for (const disc of discs) {
    const id = String(disc?.setId ?? "")
    if (!id) continue
    const set = (props.driveDiscSets ?? []).find(item => item?.id === id)
    const name = set ? labelOf(set) : String(disc?.setName ?? id)
    const existing = counts.get(id)
    if (existing) existing.count += 1
    else counts.set(id, { name, count: 1 })
  }
  const parts = [...counts.values()]
    .filter(item => item.count >= 2)
    .sort((left, right) => right.count - left.count)
    .map(item => `${item.name} ${item.count >= 4 ? "4" : "2"}`)
  return parts.join(" + ") || "散件"
}

type ComparisonBadge = ObjectiveBadgeInfo | { text: string; tone: "neutral"; title: string }

const evaluatedSchemes = computed(() => evaluatePrioritySchemeList<ObjectiveSchemeLike>(
  resolvedPriorities.value,
  props.schemes ?? [],
  bestScheme.value,
  priorityActive.value,
))

const bestProgress = computed(() => {
  if (!priorityActive.value || !bestScheme.value) return null
  const entry = evaluatedSchemes.value.find(item => item.scheme === bestScheme.value)
  return entry?.hasValues ? entry.progress : null
})

const unmetSummary = computed(() => {
  if (props.resultsStale || unresolvedRules.value.length > 0 || !bestProgress.value || bestProgress.value.allReached) return null
  const firstUnmet = bestProgress.value.firstUnmet
  if (!firstUnmet?.stat || firstUnmet.gap === null) return null
  const gapText = formatPriorityDelta(firstUnmet.stat, firstUnmet.gap)
  const shortName = shortPriorityStatLabel(firstUnmet.stat, props.meta)
  const targetText = formatPriorityUiTarget(firstUnmet.stat, firstUnmet.uiTargetValue ?? 0)
  const metRanks = evaluatedSchemes.value
    .filter(entry => entry.hasValues && entry.progress?.allReached && entry.rank !== null && entry.rank !== 1)
    .map(entry => entry.rank as number)
    .sort((left, right) => left - right)
  if (metRanks.length > 0) {
    return {
      text: `首套未全达标：${shortName}差 ${gapText}，第 ${metRanks[0]} 套已达 ${targetText}`,
      hint: "点击行切换方案",
    }
  }
  const allEvaluated = evaluatedSchemes.value.every(entry => entry.hasValues)
  return {
    text: `首套未全达标：${shortName}差 ${gapText}`,
    hint: allEvaluated ? "列表中暂无全达标方案" : "部分方案缺少目标数据",
  }
})

const missingRankOne = computed(() => !props.resultsStale && !bestScheme.value && (props.schemes?.length ?? 0) > 0)

function reasonBadgeFor(
  entry: { hasValues: boolean; progress: ObjectiveProgressSnapshot | null },
  score: number | null | undefined,
  isRank1: boolean,
): ComparisonBadge {
  if (props.resultsStale) {
    return { text: "结果已过期", tone: "neutral", title: "请重新优化" }
  }
  if (priorityActive.value && unresolvedRules.value.length > 0) {
    return { text: "动态目标已失效", tone: "warn", title: "请修正动态目标后重新优化" }
  }
  if (!bestScheme.value) {
    return { text: "缺少第 1 名基准", tone: "neutral", title: "缺少第 1 名基准" }
  }
  if (!priorityActive.value) {
    const bestScore = Number(bestScheme.value.score ?? 0)
    const curScore = Number(score ?? 0)
    if (isRank1 || (bestScore > 0 && Math.abs(curScore - bestScore) <= 1e-6)) {
      return { text: "背包最优", tone: "ok", title: isRank1 ? "当前为第 1 套" : "与第 1 套伤害相同" }
    }
    if (bestScore > 0 && curScore > 0) {
      const pct = Math.min(99.9, Math.round((curScore / bestScore) * 1000) / 10)
      return { text: `达最优 ${pct.toFixed(1)}%`, tone: "info", title: `伤害为第 1 套的 ${pct.toFixed(1)}%` }
    }
    return { text: "—", tone: "neutral", title: "暂无伤害数据" }
  }
  if (!entry.progress || !entry.hasValues) {
    return { text: "—", tone: "neutral", title: "缺少目标属性数据" }
  }
  if (!isRank1 && !bestProgress.value) {
    return { text: "—", tone: "neutral", title: "首套缺少目标属性数据" }
  }
  return isRank1
    ? rankOneObjectiveBadge(entry.progress, props.meta)
    : objectiveDiffBadge(entry.progress, { meta: props.meta })
}

function statCellsFor(panel: Record<string, unknown> | null, progress: ObjectiveProgressSnapshot | null) {
  return statColumns.value.map(col => {
    const stat = String(col.stat)
    const item = progress?.items[col.ruleIndex]
    const rawActual = panel ? panel[stat] : null
    const actual = rawActual === null || rawActual === undefined || rawActual === "" ? null : Number(rawActual)
    const hasActual = actual !== null && Number.isFinite(actual)
    return {
      key: `${col.ruleIndex}-${col.type}-${stat}`,
      text: hasActual ? formatPriorityPanelStat(stat, actual, true) : "—",
      met: hasActual && col.type === "reach" && item ? (item.met === true ? true : item.met === false ? false : null) : null,
      gapText: hasActual && col.type === "reach" && item && item.met === false && item.gap !== null
        ? `差 ${formatPriorityDelta(stat, item.gap)}`
        : "",
    }
  })
}

const tableRows = computed(() => (props.schemes ?? []).map((scheme, index) => {
  const rank = Number(scheme.rank)
  const entry = evaluatedSchemes.value[index]
  return {
    rank,
    active: props.discMode === "optimized" && Number(props.selectedRank) === rank,
    cells: statCellsFor(scheme.objectiveValues ?? null, priorityActive.value ? entry?.progress ?? null : null),
    scoreText: formatScore(scheme.score),
    setText: setCompositionText(scheme),
    badge: reasonBadgeFor(entry ?? { hasValues: false, progress: null }, scheme.score, rank === 1),
  }
}))

const manualRow = computed(() => {
  if (!props.hasManualDiscs || !props.manualPanel) return null
  const bestRef = bestScheme.value && hasPriorityObjectiveValues(bestScheme.value.objectiveValues, resolvedPriorities.value)
    ? bestScheme.value
    : null
  const progress = priorityActive.value
    ? evaluateObjectiveProgress(resolvedPriorities.value, props.manualPanel, props.manualScore, bestRef)
    : null
  const hasValues = hasPriorityObjectiveValues(props.manualPanel, resolvedPriorities.value)
  return {
    cells: statCellsFor(props.manualPanel, priorityActive.value ? progress : null),
    scoreText: formatScore(props.manualScore),
    setText: props.manualSetText || "当前自选",
    badge: reasonBadgeFor({ hasValues, progress }, props.manualScore, false),
  }
})

function chooseRank(rank: number) {
  emit("selectRank", rank)
  emit("update:show", false)
}
</script>

<template>
  <NModal
    :show="show"
    preset="card"
    title="优化方案对比"
    class="calculation-modal"
    style="width: min(960px, calc(100vw - 24px))"
    @update:show="emit('update:show', $event)"
  >
    <div class="calculation-modal-body comparison-modal-body" data-layout-surface="optimizer-comparison">
      <div v-if="resultsStale" class="comparison-banner comparison-banner--stale" role="status" data-testid="comparison-stale-banner">
        <span>设置已变更，当前为上次优化结果（请重新优化）</span>
        <span class="comparison-hint">点击任意名次切换工作台配装</span>
      </div>
      <div v-else-if="priorityActive && unresolvedRules.length > 0" class="comparison-banner comparison-banner--stale" role="status" data-testid="comparison-unresolved-banner">
        <span>存在已失效的动态机制目标，请打开优化条件修正或恢复推荐</span>
        <span class="comparison-hint">点击任意名次切换工作台配装</span>
      </div>
      <div v-else class="comparison-banner">
        <span>当前排序依据：<strong>{{ priorityChainText }}</strong></span>
        <span class="comparison-hint">点击任意名次切换工作台配装</span>
      </div>

      <div v-if="unmetSummary" class="comparison-banner comparison-banner--stale" data-testid="comparison-unmet-summary">
        <span>{{ unmetSummary.text }}</span>
        <span class="comparison-hint">{{ unmetSummary.hint }}</span>
      </div>
      <div v-if="missingRankOne" class="comparison-banner comparison-banner--stale" data-testid="comparison-missing-rank1">
        <span>缺少第 1 名基准</span>
        <span class="comparison-hint">可重新优化补齐首套</span>
      </div>

      <div class="comparison-table-wrap">
        <table class="comparison-table" aria-label="优化方案横向对比表">
          <thead>
            <tr>
              <th>名次</th>
              <th v-for="col in statColumns" :key="`th-${col.ruleIndex}-${col.type}-${col.stat}`" class="is-num">
                {{ fullPriorityStatLabel(col.stat, meta) }}
                <small v-if="col.type === 'reach' && col.value != null">（目标 {{ formatPriorityUiTarget(col.stat!, col.value) }}）</small>
              </th>
              <th class="is-num">{{ isLuminescenceScore ? "队伍异常评分" : "当前计算伤害" }}</th>
              <th>套装构成</th>
              <th>排名说明</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="row in tableRows"
              :key="`rank-${row.rank}`"
              :class="{ 'is-active': row.active }"
              :data-testid="`comparison-row-${row.rank}`"
              tabindex="0"
              @click="chooseRank(row.rank)"
              @keydown.enter.prevent="chooseRank(row.rank)"
            >
              <td>
                <span class="comparison-rank-pill num" :class="{ 'is-top': row.rank === 1 }">#{{ row.rank }}</span><small v-if="row.active" class="comparison-current-mark">当前</small>
              </td>
              <td v-for="cell in row.cells" :key="cell.key" class="is-num">
                <span :class="{ 'is-met': cell.met === true, 'is-unmet': cell.met === false }">
                  {{ cell.text }}<template v-if="cell.met === true"> ✓</template>
                </span>
                <small v-if="cell.gapText" class="comparison-gap">{{ cell.gapText }}</small>
              </td>
              <td class="is-num"><strong>{{ row.scoreText }}</strong></td>
              <td class="comparison-set-cell">{{ row.setText }}</td>
              <td>
                <span class="comparison-badge" :class="`comparison-badge--${row.badge.tone}`" :title="row.badge.title">{{ row.badge.text }}</span>
              </td>
            </tr>

            <tr v-if="manualRow" class="is-manual-row" data-testid="comparison-row-manual">
              <td><span class="comparison-manual-tag">当前自选</span></td>
              <td v-for="cell in manualRow.cells" :key="cell.key" class="is-num">
                <span :class="{ 'is-met': cell.met === true, 'is-unmet': cell.met === false }">
                  {{ cell.text }}<template v-if="cell.met === true"> ✓</template>
                </span>
                <small v-if="cell.gapText" class="comparison-gap">{{ cell.gapText }}</small>
              </td>
              <td class="is-num"><strong>{{ manualRow.scoreText }}</strong></td>
              <td class="comparison-set-cell">{{ manualRow.setText }}</td>
              <td>
                <span class="comparison-badge" :class="`comparison-badge--${manualRow.badge.tone}`" :title="manualRow.badge.title">{{ manualRow.badge.text }}</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <template #footer>
      <div class="calculation-modal-footer comparison-modal-footer">
        <NButton type="primary" @click="emit('update:show', false)">关闭</NButton>
      </div>
    </template>
  </NModal>
</template>

<style scoped>
.comparison-modal-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.comparison-banner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 9px 12px;
  border: 1px solid var(--app-accent-surface-border);
  border-radius: 9px;
  background: var(--app-accent-surface);
  font-size: 12.5px;
  color: var(--app-text-secondary);
}

.comparison-banner strong {
  color: var(--app-blue-strong);
  font-weight: 750;
}

.comparison-banner--stale {
  border-color: var(--app-amber-line);
  background: var(--app-amber-soft);
  color: var(--app-amber-strong);
}

.comparison-hint {
  font-size: 12px;
  color: var(--app-muted);
}

.comparison-table-wrap {
  overflow-x: auto;
  border: 1px solid var(--app-border);
  border-radius: 10px;
}

.comparison-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}

.comparison-table th {
  padding: 8px 10px;
  border-bottom: 1px solid var(--app-border-strong);
  background: var(--app-panel-muted);
  color: var(--app-muted);
  font-size: 12px;
  font-weight: 700;
  text-align: left;
  white-space: nowrap;
}

.comparison-table th small {
  font-weight: 500;
}

.comparison-table th.is-num,
.comparison-table td.is-num {
  text-align: right;
  font-family: var(--app-font-num);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.comparison-table td {
  padding: 8px 10px;
  border-bottom: 1px solid var(--app-border);
  color: var(--app-text);
}

.comparison-table tbody tr:not(.is-manual-row) {
  cursor: pointer;
}

.comparison-table tbody tr:not(.is-manual-row):focus {
  outline: none;
}

.comparison-table tbody tr:not(.is-manual-row):focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: -2px;
}

.comparison-modal-footer {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: 8px;
}

.comparison-table tbody tr:not(.is-manual-row):hover {
  background: var(--app-panel-muted);
}

.comparison-table tbody tr.is-active {
  background: var(--app-accent-surface);
}

.comparison-table tbody tr.is-manual-row {
  border-top: 2px solid var(--app-border-strong);
  background: var(--app-panel-muted);
}

.comparison-rank-pill {
  display: inline-grid;
  place-items: center;
  min-width: 28px;
  height: 22px;
  padding: 0 6px;
  border-radius: 6px;
  background: var(--app-panel-muted);
  font-size: 12px;
  font-weight: 800;
}

.comparison-current-mark {
  margin-left: 4px;
  font-size: 11px;
  color: var(--app-muted);
}

.comparison-rank-pill.is-top {
  background: var(--app-accent);
  color: var(--app-accent-on);
}

.comparison-manual-tag {
  display: inline-flex;
  align-items: center;
  padding: 2px 7px;
  border-radius: 6px;
  border: 1px solid var(--app-border-strong);
  background: var(--app-panel);
  color: var(--app-text-secondary);
  font-size: 11.5px;
  font-weight: 700;
  white-space: nowrap;
}

.is-met {
  color: var(--app-green-strong);
  font-weight: 750;
}

.is-unmet {
  color: var(--app-amber-strong);
  font-weight: 750;
}

.comparison-gap {
  display: block;
  font-size: 11px;
  color: var(--app-amber-strong);
}

.comparison-set-cell {
  font-size: 12px;
  color: var(--app-text-secondary);
  white-space: nowrap;
}

.comparison-badge {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 999px;
  border: 1px solid var(--app-border);
  background: var(--app-panel);
  color: var(--app-text-secondary);
  font-size: 11.5px;
  font-weight: 700;
  white-space: nowrap;
}

.comparison-badge--ok {
  border-color: var(--app-green);
  background: var(--app-green-soft);
  color: var(--app-green-strong);
}

.comparison-badge--warn {
  border-color: var(--app-amber-line);
  background: var(--app-amber-soft);
  color: var(--app-amber-strong);
}

.comparison-badge--info {
  border-color: var(--app-accent-surface-border);
  background: var(--app-accent-surface);
  color: var(--app-blue-strong);
}
</style>
