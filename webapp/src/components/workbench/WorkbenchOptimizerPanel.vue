<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref, watch } from "vue"
import { NButton, NTooltip, useMessage } from "naive-ui"
import { AlertCircle, ChevronRight, SlidersHorizontal, Square, X } from "lucide-vue-next"
import { thumbnailForDriveDiscSet } from "@/utils/assets"
import { countVisibleSetChips } from "@/utils/optimizerSetChips"
import { minimumSummary } from "@/utils/optimizerMinimums"
import { buffEffectLines, formatNumber, labelOf, statLabel } from "@/utils/format"
import { fourPieceBuffEntriesForSet } from "@/utils/fourPieceRuntime"
import { driveDiscUsageStateForAgent } from "@core/inventory-model.js"
import {
  defaultObjectiveModeForAgent,
  hasActivePriorityObjectives,
  recommendedPrioritiesForAgent,
  sameOptimizationPriorities,
  type OptimizerObjectiveMode,
} from "@core/optimizer-objectives.js"
import { formatPriorityChain } from "@/utils/optimizerObjectives"
import type { OptimizerPanel } from "@/workbench/workbenchPanels"
import { useWorkbenchModal } from "./useWorkbenchModal"

const { panel } = defineProps<{ panel: OptimizerPanel }>()
const {
  directory, selection, optimizer, selectedAgent, optimizerReady, buildScope,
  activeOutOfCombat, optimizerRecommendations, workbenchObjectiveDisplay, priorityResolutionContext, hasUnresolvedPriorityRules,
  isPriorityObjectiveMode, canTriggerOptimization, optimizerBlockedReason, optimizerInventoryStale,
  optimizerResultsAreStale, optimizerNeedsRerun, resultCount, driveDiscs,
  setObjectiveMode, applySettings, setFourPieceSets, setTwoPieceSets,
  cancelOptimization, selectFirstResult,
} = panel

const message = useMessage()

const emit = defineEmits<{
  start: []
  "show-error": []
  "go-to-warehouse": []
}>()

const {
  component: OptimizerConfigModal, mounted: optimizerConfigMounted,
  prefetch: prefetchOptimizerConfig, show: showOptimizerConfig,
} = useWorkbenchModal(() => import("@/components/OptimizerConfigModal.vue"))

const {
  component: OptimizerSetChoiceModal, mounted: setChoiceMounted,
  prefetch: prefetchOptimizerSetChoice, show: showSetChoice,
} = useWorkbenchModal(() => import("@/components/workbench/OptimizerSetChoiceModal.vue"))

const pendingOptimizerObjectiveMode = ref<OptimizerObjectiveMode | null>(null)
const setChoiceSize = ref<2 | 4>(4)
const initialSetIds = ref<string[]>([])
const choosingFourPiece = computed(() => setChoiceSize.value === 4)

watch(showOptimizerConfig, visible => {
  if (!visible) pendingOptimizerObjectiveMode.value = null
})
watch(buildScope, () => {
  showOptimizerConfig.value = false
  showSetChoice.value = false
}, { flush: "sync" })

const optimizerMissingDiscsError = computed(() =>
  String(optimizer.error ?? "").includes("没有可用于优化的驱动盘"),
)

const restoredResultsTimeText = computed(() => {
  const savedAt = optimizer.restoredResultsSavedAt
  const date = savedAt ? new Date(savedAt) : null
  if (!date || Number.isNaN(date.getTime())) return ""
  return new Intl.DateTimeFormat("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).format(date)
})
const restoredResultsNoteText = computed(() => {
  const time = restoredResultsTimeText.value
  if (!time) return ""
  return optimizerResultsAreStale.value || optimizerInventoryStale.value
    ? `正在查看 ${time} 的上次优化结果，配置或库存已变化，请重新优化。`
    : `正在查看 ${time} 的上次优化结果，可直接使用，也可重新优化。`
})

const optimizerPrimaryActionLabel = computed(() => optimizerNeedsRerun.value ? "重新优化" : "开始优化")

const optimizerSetChoices = computed(() => [...directory.displayDriveDiscSets].sort((left: any, right: any) => labelOf(left).localeCompare(labelOf(right), "zh-CN")))
const selectedOptimizerSets = computed(() => optimizer.fourPieceSetIds
  .map(id => directory.displayDriveDiscSets.find((set: any) => set.id === id))
  .filter(set => set !== undefined))
const fourPieceChipsEl = ref<HTMLElement | null>(null)
const twoPieceChipsEl = ref<HTMLElement | null>(null)
const fourPieceChipsWidth = ref(234)
const twoPieceChipsWidth = ref(197)
let setChipsResizeObserver: ResizeObserver | null = null

function measureSetChipsWidth() {
  if (fourPieceChipsEl.value && fourPieceChipsEl.value.clientWidth > 0) {
    fourPieceChipsWidth.value = fourPieceChipsEl.value.clientWidth
  }
  if (twoPieceChipsEl.value && twoPieceChipsEl.value.clientWidth > 0) {
    twoPieceChipsWidth.value = twoPieceChipsEl.value.clientWidth
  }
}

function observeSetChipsWidth() {
  measureSetChipsWidth()
  if (typeof ResizeObserver === "undefined") return
  setChipsResizeObserver?.disconnect()
  setChipsResizeObserver = new ResizeObserver(() => measureSetChipsWidth())
  if (fourPieceChipsEl.value) setChipsResizeObserver.observe(fourPieceChipsEl.value)
  if (twoPieceChipsEl.value) setChipsResizeObserver.observe(twoPieceChipsEl.value)
}

onMounted(observeSetChipsWidth)
onBeforeUnmount(() => setChipsResizeObserver?.disconnect())

const fourPieceVisibleLimit = computed(() => countVisibleSetChips(
  selectedOptimizerSets.value.map(labelOf),
  fourPieceChipsWidth.value,
  { removable: false, maxVisible: 4 },
))
const visibleFourPieceSets = computed(() => selectedOptimizerSets.value.slice(0, fourPieceVisibleLimit.value))
const hiddenFourPieceSets = computed(() => selectedOptimizerSets.value.slice(fourPieceVisibleLimit.value))
const selectedTwoPieceSets = computed(() => optimizer.twoPieceSetIds
  .map(id => directory.displayDriveDiscSets.find((set: any) => set.id === id))
  .filter(set => set !== undefined))
const twoPieceVisibleLimit = computed(() => countVisibleSetChips(
  selectedTwoPieceSets.value.map(labelOf),
  twoPieceChipsWidth.value,
  { removable: true, maxVisible: 3 },
))
const visibleTwoPieceSets = computed(() => selectedTwoPieceSets.value.slice(0, twoPieceVisibleLimit.value))
const hiddenTwoPieceSets = computed(() => selectedTwoPieceSets.value.slice(twoPieceVisibleLimit.value))

const mainStatOptionsBySlot = computed(() => {
  const pools = directory.meta?.statRules?.driveDisc?.mainStatPools ?? {}
  const fallback = ["critRate", "critDmg", "atkPct", "hpPct", "defPct", "anomalyProficiency", "anomalyMastery", "energyRegen"]
  return Object.fromEntries([4, 5, 6].map(slot => {
    const pool = pools[String(slot)] ?? fallback
    return [String(slot), pool.map((stat: string) => ({ label: statLabel(stat, directory.meta), value: stat }))]
  }))
})

const defaultAgentObjectiveMode = computed<OptimizerObjectiveMode>(() => defaultObjectiveModeForAgent(selectedAgent.value))
const recommendedAgentPriorities = computed(() => recommendedPrioritiesForAgent(selectedAgent.value))
const hasCustomPriorities = computed(() => isPriorityObjectiveMode.value
  && optimizer.optimizationPriorities.length > 0
  && (!recommendedAgentPriorities.value.length
    || !sameOptimizationPriorities(optimizer.optimizationPriorities, recommendedAgentPriorities.value)))
const priorityChainSummary = computed(() => {
  if (!isPriorityObjectiveMode.value) return ""
  if (hasUnresolvedPriorityRules.value) return "动态目标已失效 · 点击修正"
  const text = formatPriorityChain(optimizer.optimizationPriorities, directory.meta, priorityResolutionContext.value)
  return text || "点击配置属性优先级"
})

function switchWorkbenchObjectiveMode(mode: OptimizerObjectiveMode) {
  if (!optimizerReady.value || optimizer.isBusy) return
  if (optimizer.objectiveMode === mode) return
  if (mode === "priority"
    && !hasActivePriorityObjectives("priority", optimizer.optimizationPriorities)
    && !recommendedAgentPriorities.value.some(rule => rule.type !== "output")) {
    pendingOptimizerObjectiveMode.value = "priority"
    showOptimizerConfig.value = true
    return
  }
  setObjectiveMode(mode)
}

const optimizerConditions = computed(() => {
  if (!optimizerReady.value) return { mainStats: "条件暂不可用", minimum: "", title: "请先加载库存" }
  const slots = ["4", "5", "6"].filter(slot => optimizer.mainStatLimits[slot]?.length)
  const mainStats = !slots.length ? "主词条不限"
    : slots.length === 3 ? "主词条已限定" : slots.join("、") + " 号位已限定"
  const limits = minimumSummary(optimizer.minimums)
  const first = limits[0] ?? "面板不限"
  const constraintParts = [mainStats, ...(limits.length ? limits : [first])]
  return {
    mainStats,
    minimum: limits.length > 1 ? first + " 等 " + limits.length + " 项" : first,
    title: isPriorityObjectiveMode.value && priorityChainSummary.value
      ? `${priorityChainSummary.value} · ${constraintParts.join(" · ")}`
      : constraintParts.join(" · "),
  }
})

const fourPieceRuntimeBuffs = computed(() => selectedOptimizerSets.value.flatMap((set: any) =>
  fourPieceBuffEntriesForSet(set).map(buff => ({
    ...buff,
    icon: thumbnailForDriveDiscSet(set),
    description: set.fourPiece?.effectText ?? buff.description,
  })),
))
// 此处按槽位提示可用主词条，完整的 4 + 2 组合由优化器校验。
const availableMainStats = computed(() => {
  if (!showOptimizerConfig.value || !optimizerReady.value || !optimizer.fourPieceSetIds.length) return null
  const allowed = optimizer.twoPieceSetIds.length
    ? new Set([...optimizer.twoPieceSetIds, ...optimizer.fourPieceSetIds]) : null
  const stats: Record<string, Set<string>> = { 4: new Set(), 5: new Set(), 6: new Set() }
  const owner = buildScope.value.ownerId
  for (const disc of driveDiscs.value) {
    const pool = stats[disc.partition]
    const stat = disc.mainStat?.stat
    if (!pool || !stat || stat === "unknown" || !disc.setId || (disc.ownerId ?? "default") !== owner) continue
    if (allowed && !allowed.has(disc.setId)) continue
    if (driveDiscUsageStateForAgent(disc, selection.agentId).available) pool.add(stat)
  }
  return stats
})

const optimizerProgress = computed(() => optimizer.progress ?? null)
const optimizerMetrics = computed(() => optimizerProgress.value?.metrics ?? optimizer.metrics ?? {})
const optimizerProgressPercent = computed(() => Math.max(0, Math.min(100, Number(optimizerProgress.value?.percent ?? 0))))
const optimizerProgressFillStyle = computed(() => ({ width: `${optimizerProgressPercent.value}%` }))
const optimizerElapsed = computed(() => formatDuration(optimizerProgress.value?.elapsedMs ?? 0))
const optimizerUiStatus = computed(() => optimizer.status === "done"
  ? "done"
  : String(optimizerProgress.value?.status ?? optimizer.status ?? "idle"))
const optimizerProgressVisible = computed(() => [
  "preparing",
  "preview",
  "running",
  "cancelling",
  "cancelled",
  "complete",
  "done",
].includes(optimizerUiStatus.value))
const optimizerProgressIndeterminate = computed(() => optimizerUiStatus.value === "preparing"
  && optimizerProgressPercent.value <= 0)
const optimizerPrepareStageLabel = computed(() => optimizerProgress.value?.status === "preparing"
  ? optimizerProgress.value?.prepareStageLabel ?? optimizerMetrics.value?.prepareStageLabel ?? ""
  : "")
const optimizerProgressPrimaryText = computed(() => optimizerProgressIndeterminate.value
  ? "准备中"
  : formatPercentValue(optimizerProgressPercent.value))
const optimizerStatusSummary = computed(() => {
  if (optimizerUiStatus.value === "preparing") {
    return optimizerPrepareStageLabel.value || "正在准备候选数据"
  }
  if (["preview", "running"].includes(optimizerUiStatus.value)) {
    return optimizer.resultsAreProvisional
      ? `正在优化 · 已找到 ${resultCount.value} 套临时方案`
      : "正在优化"
  }
  if (optimizerUiStatus.value === "cancelling") {
    return "正在取消优化"
  }
  if (optimizerUiStatus.value === "cancelled") {
    return "优化已取消"
  }
  if (["complete", "done"].includes(optimizerUiStatus.value)) {
    return `优化完成 · 找到 ${resultCount.value} 套`
  }
  return ""
})
const optimizerGuidance = computed(() => {
  if (!["preparing", "preview", "running"].includes(optimizerUiStatus.value)) {
    return ""
  }
  const complexity = optimizerMetrics.value?.complexity
  if (!["high", "extreme"].includes(String(complexity?.level ?? ""))) {
    return ""
  }
  const settings = optimizerProgress.value?.settings ?? optimizer.settings
  const hasMainStatLimit = Object.values(settings.mainStatLimits ?? {})
    .some((values: any) => Array.isArray(values) && values.length > 0)
  const hasTwoPieceLimit = Array.isArray(settings.twoPieceSetIds)
    ? settings.twoPieceSetIds.length > 0
    : Boolean(settings.twoPieceSetId)
  if (!hasMainStatLimit && !hasTwoPieceLimit) {
    return "候选较多，可限定额外 2 件套或 4/5/6 号位主词条以缩短时间。"
  }
  if (!hasTwoPieceLimit) {
    return "候选仍多，可再限定额外 2 件套以缩短时间。"
  }
  if (!hasMainStatLimit) {
    return "候选仍多，可再限定 4/5/6 号位主词条以缩短时间。"
  }
  return "候选仍多，可继续收窄主词条限制。"
})

function saveOptimizerConfig(config: any) {
  if (!optimizerReady.value || !showOptimizerConfig.value) return
  try {
    applySettings(config)
    showOptimizerConfig.value = false
  } catch {
    message.error("保存失败，请检查浏览器存储空间后重试。")
  }
}

function twoPieceSetEffectText(set: any) {
  return buffEffectLines(set?.twoPiece, undefined, directory.meta).join("；") || "2件套效果未录入"
}

function openSetChoice(size: 2 | 4) {
  if (!optimizerReady.value) return
  prefetchOptimizerSetChoice()
  setChoiceSize.value = size
  initialSetIds.value = [...(choosingFourPiece.value ? optimizer.fourPieceSetIds : optimizer.twoPieceSetIds)]
  showSetChoice.value = true
}

function applySetChoice(ids: string[]) {
  if (!optimizerReady.value || !showSetChoice.value) return
  if (choosingFourPiece.value) setFourPieceSets(ids)
  else setTwoPieceSets(ids)
  showSetChoice.value = false
}

function removeTwoPieceSet(id: string) {
  if (!optimizerReady.value) return
  setTwoPieceSets(optimizer.twoPieceSetIds.filter(setId => setId !== id))
}

function clearTwoPieceSetLimits() {
  if (!optimizerReady.value) return
  setTwoPieceSets([])
}

function formatDuration(ms: any) {
  const totalSeconds = Math.max(0, Math.floor(Number(ms ?? 0) / 1000))
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  const mm = String(minutes).padStart(2, "0")
  const ss = String(seconds).padStart(2, "0")
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`
}

function formatPercentValue(value: any) {
  const percent = Math.max(0, Math.min(100, Number(value ?? 0)))
  if (percent > 0 && percent < 0.1) {
    return "<0.1%"
  }
  if (percent > 0 && percent < 10) {
    return `${formatNumber(percent, 1)}%`
  }
  return `${formatNumber(Math.round(percent))}%`
}
</script>

<template>
  <section class="workbench-card workbench-section optimizer-constraint-panel card-opt-top">
    <div class="panel-header workbench-section-header opt-top-head">
      <div class="opt-head-left">
        <div class="workbench-card-title-group">
          <SlidersHorizontal :size="15" class="workbench-card-title-icon" aria-hidden="true" />
          <h2 class="panel-title">驱动盘优化</h2>
        </div>
        <div
          class="opt-mode-switch"
          role="radiogroup"
          aria-label="驱动盘优化目标模式"
          data-testid="workbench-objective-mode-switch"
        >
          <button
            type="button"
            class="opt-mode-btn"
            role="radio"
            data-testid="workbench-objective-mode-damage"
            :aria-checked="optimizer.objectiveMode === 'damage'"
            :class="{ 'is-active': optimizer.objectiveMode === 'damage' }"
            :disabled="!optimizerReady || optimizer.isBusy"
            @click="switchWorkbenchObjectiveMode('damage')"
          >
            <span>伤害优先</span>
            <em v-if="defaultAgentObjectiveMode === 'damage'" class="opt-mode-rec" title="该角色默认推荐">荐</em>
          </button>
          <button
            type="button"
            class="opt-mode-btn"
            role="radio"
            data-testid="workbench-objective-mode-priority"
            :aria-checked="optimizer.objectiveMode === 'priority'"
            :class="{ 'is-active': optimizer.objectiveMode === 'priority' }"
            :disabled="!optimizerReady || optimizer.isBusy"
            @click="switchWorkbenchObjectiveMode('priority')"
          >
            <span>属性优先</span>
            <em v-if="defaultAgentObjectiveMode === 'priority'" class="opt-mode-rec" title="该角色默认推荐">荐</em>
          </button>
        </div>
      </div>
      <div
        class="opt-status-slot"
        :class="{
          'is-running': optimizer.isBusy,
          'is-error': !optimizer.isBusy && Boolean(optimizer.error),
          'is-warn': !optimizer.isBusy && !optimizer.error && (optimizer.resultsAreProvisional || optimizerResultsAreStale || optimizerInventoryStale || !canTriggerOptimization || Boolean(workbenchObjectiveDisplay.unmetNotice)),
        }"
        data-testid="optimizer-status-slot"
        :data-status="optimizerUiStatus"
        role="status"
        aria-live="polite"
        :title="optimizerGuidance || undefined"
      >
        <template v-if="optimizer.isBusy">
          <span class="opt-status-text">
            <strong>{{ optimizerStatusSummary }}</strong>
          </span>
          <div
            class="opt-progress-bar"
            role="progressbar"
            aria-valuemin="0"
            aria-valuemax="100"
            :aria-valuenow="optimizerProgressIndeterminate ? undefined : Math.round(optimizerProgressPercent)"
            :aria-valuetext="optimizerProgressIndeterminate ? optimizerStatusSummary : undefined"
            :aria-label="optimizerStatusSummary"
          >
            <div
              class="opt-progress-fill"
              :class="{ 'is-indeterminate': optimizerProgressIndeterminate }"
              :style="optimizerProgressIndeterminate ? undefined : optimizerProgressFillStyle"
            />
          </div>
          <span class="opt-elapsed">{{ optimizerProgressPrimaryText }} · {{ optimizerElapsed }}</span>
        </template>

        <template v-else-if="optimizer.error">
          <span class="opt-status-text optimizer-error-state" role="alert" :title="optimizer.error">
            <AlertCircle :size="14" aria-hidden="true" />
            <span>{{ optimizerMissingDiscsError ? "暂无驱动盘" : optimizer.error }}</span>
          </span>
          <span class="opt-error-actions">
            <NButton
              v-if="optimizerMissingDiscsError"
              size="tiny"
              text
              type="primary"
              data-testid="workbench-opt-error-goto-discs-btn"
              @click="emit('go-to-warehouse')"
            >
              <span class="opt-action-prefix">前往驱动盘</span><span class="opt-action-short">去</span>仓库
            </NButton>
            <NButton size="tiny" text type="error" @click="emit('show-error')"><span class="opt-action-prefix">查看</span>详情</NButton>
          </span>
        </template>

        <template v-else-if="optimizer.resultsAreProvisional">
          <span class="opt-status-text" data-testid="optimizer-provisional-notice">
            搜索未完成，当前为临时结果，完整结果出来后可保存或锁定。
          </span>
          <NButton v-if="selection.discMode !== 'optimized'" size="tiny" text type="primary" @click="selectFirstResult()">
            查看当前方案
          </NButton>
        </template>

        <template v-else-if="optimizerBlockedReason">
          <span class="opt-status-text" data-testid="optimizer-blocked-notice">
            {{ optimizerBlockedReason }}
          </span>
          <span class="opt-status-pill">待完善</span>
        </template>

        <template v-else-if="optimizerInventoryStale || optimizerResultsAreStale">
          <span class="opt-status-text">
            {{ optimizerInventoryStale ? '驱动盘使用限制已更新，需重新优化。当前结果仍可查看和计算。' : '配置已更新，需重新优化' }}
          </span>
          <span class="opt-status-pill">需重跑</span>
        </template>

        <template v-else-if="workbenchObjectiveDisplay.unmetNotice">
          <span class="opt-status-text" data-testid="optimizer-unmet-notice" :title="workbenchObjectiveDisplay.unmetNoticeTitle || workbenchObjectiveDisplay.unmetNotice">
            {{ workbenchObjectiveDisplay.unmetNotice }}
          </span>
          <span class="opt-status-pill">{{ workbenchObjectiveDisplay.unmetNoticePill || '未全达标' }}</span>
        </template>

        <template v-else-if="optimizerProgressVisible || restoredResultsNoteText">
          <span class="opt-status-text" :data-testid="restoredResultsNoteText && !optimizerProgressVisible ? 'optimizer-restored-results-note' : undefined">
            {{ optimizerProgressVisible ? optimizerStatusSummary : restoredResultsNoteText }}
          </span>
          <span class="opt-status-pill">{{ optimizerProgressVisible ? optimizerElapsed : '已恢复' }}</span>
        </template>

        <span v-else class="opt-status-pill">待优化</span>
      </div>
    </div>

    <div class="workbench-section-body opt-top-body">
      <div
        class="opt-set-grid"
        data-layout-surface="optimizer-set-fields"
        @pointerenter="prefetchOptimizerSetChoice()"
        @focusin="prefetchOptimizerSetChoice()"
      >
        <div class="opt-set-box" data-layout-field="four-piece-sets">
          <div class="opt-set-head">
            <span>限定 4 件套</span>
            <NButton class="optimizer-set-select-button" :disabled="!optimizerReady" size="tiny" @click="openSetChoice(4)">选择</NButton>
          </div>
          <div ref="fourPieceChipsEl" class="opt-set-chips" aria-live="polite">
            <template v-if="optimizerReady && selectedOptimizerSets.length">
              <span v-for="set in visibleFourPieceSets" :key="set.id" class="selected-set-chip selected-set-chip-with-icon">
                <img :src="thumbnailForDriveDiscSet(set)" alt="" loading="lazy" decoding="async">
                <span>{{ labelOf(set) }}</span>
              </span>
              <NTooltip v-if="hiddenFourPieceSets.length" trigger="hover">
                <template #trigger>
                  <button
                    type="button"
                    class="set-chip-more"
                    :aria-label="`还有 ${hiddenFourPieceSets.length} 套限定 4 件套`"
                    @click="openSetChoice(4)"
                  >
                    +{{ hiddenFourPieceSets.length }}
                  </button>
                </template>
                {{ selectedOptimizerSets.map(labelOf).join("、") }}
              </NTooltip>
            </template>
            <span v-else class="selected-set-empty">未选择限定 4 件套</span>
          </div>
        </div>

        <div class="opt-set-box" data-layout-field="two-piece-sets">
          <div class="opt-set-head">
            <span>额外 2 件套</span>
            <span class="optimizer-set-head-actions">
              <NButton v-if="optimizerReady && optimizer.twoPieceSetIds.length" size="tiny" text @click="clearTwoPieceSetLimits">清空</NButton>
              <NButton class="optimizer-set-select-button" :disabled="!optimizerReady" size="tiny" @click="openSetChoice(2)">选择</NButton>
            </span>
          </div>
          <div ref="twoPieceChipsEl" class="opt-set-chips" aria-live="polite">
            <span v-if="!optimizerReady || !selectedTwoPieceSets.length" class="selected-set-empty">自动匹配任意 2 件套</span>
            <template v-else>
              <span v-for="set in visibleTwoPieceSets" :key="set.id" class="selected-set-chip selected-set-chip-with-icon selected-set-chip--removable">
                <img :src="thumbnailForDriveDiscSet(set)" alt="" loading="lazy" decoding="async">
                <span>{{ labelOf(set) }}</span>
                <button type="button" class="selected-set-remove" :aria-label="`移除 ${labelOf(set)}`" @click="removeTwoPieceSet(set.id)">
                  <X :size="12" />
                </button>
              </span>
              <NTooltip v-if="hiddenTwoPieceSets.length" trigger="hover">
                <template #trigger>
                  <button
                    type="button"
                    class="set-chip-more"
                    :aria-label="`还有 ${hiddenTwoPieceSets.length} 套额外 2 件套`"
                    @click="openSetChoice(2)"
                  >
                    +{{ hiddenTwoPieceSets.length }}
                  </button>
                </template>
                {{ selectedTwoPieceSets.map(labelOf).join("、") }}
              </NTooltip>
            </template>
          </div>
        </div>
      </div>

      <div class="opt-actions-row">
        <button
          class="opt-conditions-summary"
          :class="{ 'opt-conditions-summary--dual': isPriorityObjectiveMode }"
          type="button"
          data-testid="optimizer-condition-summary"
          :disabled="!optimizerReady"
          :title="optimizerConditions.title"
          :aria-label="'编辑优化条件，' + optimizerConditions.title"
          @pointerenter="prefetchOptimizerConfig()"
          @focus="prefetchOptimizerConfig()"
          @click="showOptimizerConfig = true"
        >
          <template v-if="isPriorityObjectiveMode">
            <span class="opt-priority-line" data-testid="optimizer-priority-summary-line">
              <span v-if="hasCustomPriorities" class="opt-custom-badge">已自定义</span>
              <span class="opt-priority-chain">{{ priorityChainSummary }}</span>
              <ChevronRight :size="13" aria-hidden="true" />
            </span>
            <span class="opt-constraints-subline">
              <span>{{ optimizerConditions.mainStats }}</span>
              <span class="opt-minimum-summary">{{ optimizerConditions.minimum }}</span>
            </span>
          </template>
          <template v-else>
            <span>{{ optimizerConditions.mainStats }}</span>
            <span class="opt-minimum-summary">{{ optimizerConditions.minimum }}</span>
            <ChevronRight :size="14" aria-hidden="true" />
          </template>
        </button>
        <NButton
          class="workbench-action-button workbench-action-button--optimizer"
          data-testid="open-optimizer-config"
          :disabled="!optimizerReady"
          @pointerenter="prefetchOptimizerConfig()"
          @focus="prefetchOptimizerConfig()"
          @click="showOptimizerConfig = true"
        >
          <template #icon><SlidersHorizontal :size="16" /></template>
          优化条件
        </NButton>
        <div class="opt-cta-cell">
          <NButton
            v-if="!optimizer.isBusy"
            class="optimizer-action-button optimizer-action-button--start"
            :class="{ 'is-rerun': optimizerNeedsRerun }"
            type="primary"
            data-testid="start-optimization-btn"
            :disabled="!canTriggerOptimization"
            @click="emit('start')"
          >
            <template #icon>
              <svg
                class="optimizer-cta-disc-icon"
                width="15"
                height="15"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                stroke-width="1.5"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <circle cx="8" cy="8" r="6" />
                <circle cx="8" cy="8" r="2" />
                <path d="M8 2v1.6M14 8h-1.6M8 14v-1.6M2 8h1.6" />
              </svg>
            </template>
            {{ optimizerPrimaryActionLabel }}
          </NButton>
          <NButton
            v-else
            type="error"
            class="optimizer-action-button optimizer-action-button--cancel"
            data-testid="cancel-optimization-btn"
            @click="cancelOptimization"
          >
            <template #icon><Square :size="13" /></template>
            取消优化
          </NButton>
        </div>
      </div>
    </div>
  </section>

  <OptimizerSetChoiceModal
    v-if="setChoiceMounted || showSetChoice"
    v-model:show="showSetChoice"
    :title="choosingFourPiece ? '选择限定 4 件套（可多选）' : '选择额外 2 件套'"
    :sets="optimizerSetChoices"
    :initial-ids="initialSetIds"
    :committed-ids="choosingFourPiece ? optimizer.fourPieceSetIds : optimizer.twoPieceSetIds"
    :describe="twoPieceSetEffectText"
    :require-selection="choosingFourPiece"
    :empty-summary="choosingFourPiece ? '至少选择一套 4 件套' : '自动匹配任意 2 件套'"
    :selected-summary="count => choosingFourPiece ? `已选择 ${count} 套` : `已选择 ${count} 个额外 2 件套`"
    @apply="applySetChoice"
  />

  <OptimizerConfigModal
    v-if="optimizerConfigMounted || showOptimizerConfig"
    v-model:show="showOptimizerConfig"
    :optimizer-config="optimizer.modalConfig"
    :initial-objective-mode="pendingOptimizerObjectiveMode"
    :recommendations="optimizerRecommendations"
    :available-main-stats="availableMainStats"
    :current-panel="activeOutOfCombat?.panel"
    :main-stat-options-by-slot="mainStatOptionsBySlot"
    :agent="selectedAgent"
    :meta="directory.meta"
    :priority-context="priorityResolutionContext"
    :minimum-extras="optimizer.minimumExtras"
    :four-piece-runtime-buffs="fourPieceRuntimeBuffs"
    @save="saveOptimizerConfig"
  />
</template>

<style scoped src="../../styles/workbench-controls.css"></style>
<style scoped src="../../styles/workbench-optimizer.css"></style>

<style>
.opt-error-actions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex: 0 0 auto;
}
</style>
