<script setup lang="ts">
import { computed, ref } from "vue"
import { NButton, NModal } from "naive-ui"
import { AlertTriangle, Sparkles } from "lucide-vue-next"
import { toCalculatorDriveDisc } from "@core/drive-disc-core.js"
import { driveDiscOptimizationInventoryFingerprint } from "@core/inventory-model.js"
import { isLuminescenceSettlement, LUMINESCENCE_SCORE_SUFFIX } from "@core/luminescence.js"
import {
  findUnresolvedPriorityRules,
  hasActivePriorityObjectives,
  resolveOptimizationPriorities,
  type OptimizationPriorityRule,
  type OptimizerObjectiveMode,
  type PriorityResolutionContext,
} from "@core/optimizer-objectives.js"
import { RESULT_LIMIT } from "@core/optimizer-ranking.js"
import {
  activeBuffIdsForBuild,
  activeDriveDisc4pcBuffIds,
  activeDriveDisc4pcRuntimeInputs,
  assembleBuildInput,
} from "@/stores/build"
import { useCatalogStore } from "@/stores/catalog"
import { useInventoryStore } from "@/stores/inventory"
import {
  optimizerCalculationInputFingerprint,
  optimizerSettingsFingerprint,
  readOptimizerSettingsForAgent,
  readValidOptimizerResults,
  useOptimizerStore,
  validateOptimizerResultEntry,
} from "@/stores/optimizer"
import type { ScenarioDraft } from "@/stores/scenario"
import { thumbnailForDriveDiscSet } from "@/utils/assets"
import { CALCULATION_SEMANTICS_VERSION } from "@/utils/calculationVersion"
import { formatNumber, labelOf } from "@/utils/format"
import { sameSixDiscLoadout, withinOptimalFloatTolerance } from "@/utils/optimalComparison"
import { normalizedOptimizerDiscId, normalizedOptimizerSlot } from "@/utils/optimizerDisc"
import {
  evaluatePrioritySchemeList,
  formatPriorityChain,
  formatPriorityDelta,
  formatPriorityPanelStat,
  formatPriorityUiTarget,
  fullPriorityStatLabel,
  objectiveDiffBadge,
  rankOneObjectiveBadge,
  resolveRankOneScheme,
  shortPriorityStatLabel,
  type ObjectiveBadgeInfo,
  type ObjectiveProgressSnapshot,
  type ObjectiveSchemeLike,
} from "@/utils/optimizerObjectives"
import { cloneWorkerPayload } from "@/utils/optimizerPayload"

const props = defineProps<{
  initial: ScenarioDraft
  inventoryReady: boolean
}>()

const emit = defineEmits<{
  select: [draft: ScenarioDraft, rank: number]
  close: []
}>()

const catalogStore = useCatalogStore()
const inventoryStore = useInventoryStore()
const optimizerStore = useOptimizerStore()
const listEl = ref<HTMLElement | null>(null)

type ComparisonBadge = ObjectiveBadgeInfo | { text: string; tone: "neutral"; title: string }

const ownerId = computed(() => String(props.initial?.ownerId ?? "").trim())
const agentId = computed(() => String(props.initial?.build?.agentId ?? "").trim())
const catalogFingerprint = computed(() => catalogStore.optimizerFingerprint)
const hasInventory = computed(() => Boolean(
  props.inventoryReady && ownerId.value && inventoryStore.store?.currentOwnerId === ownerId.value,
))
const hasCatalog = computed(() => Boolean(
  catalogStore.catalog && catalogStore.meta && !catalogStore.error && catalogFingerprint.value,
))
const agent = computed(() => catalogStore.agents.find((item: any) => item.id === agentId.value) ?? null)
const driveDiscSetsById = computed(() => new Map<string, any>(
  catalogStore.displayDriveDiscSets.map((set: any) => [String(set.id), set]),
))
const rankingInProgress = computed(() => Boolean(
  (optimizerStore.isBusy || optimizerStore.resultsAreProvisional)
  && (!optimizerStore.activeAgentId || optimizerStore.activeAgentId === agentId.value),
))

const resolvedSource = computed(() => {
  if (!hasInventory.value || !hasCatalog.value || !agentId.value || rankingInProgress.value) return null

  const memoryMatchesContext = !optimizerStore.resultsAreProvisional
    && optimizerStore.resultSchemes.length > 0
    && optimizerStore.completedOwnerId === ownerId.value
    && optimizerStore.completedAgentId === agentId.value
    && optimizerStore.catalogFingerprint === catalogFingerprint.value

  if (memoryMatchesContext) {
    const validated = validateOptimizerResultEntry({
      calculationSemanticsVersion: CALCULATION_SEMANTICS_VERSION,
      catalogFingerprint: optimizerStore.catalogFingerprint,
      resultSchemes: optimizerStore.resultSchemes.slice(0, RESULT_LIMIT),
      completedSettings: optimizerStore.completedSettings,
      completedSettingsFingerprint: optimizerStore.completedSettingsFingerprint,
      completedInventoryFingerprint: optimizerStore.completedInventoryFingerprint,
      completedCalculationInputFingerprint: optimizerStore.completedCalculationInputFingerprint,
      savedAt: optimizerStore.restoredResultsSavedAt,
    }, ownerId.value, inventoryStore.driveDiscs, catalogFingerprint.value)
    return validated ? { origin: "memory" as const, ...validated } : null
  }

  const saved = readValidOptimizerResults(ownerId.value, agentId.value, inventoryStore.driveDiscs, catalogFingerprint.value)
  return saved ? { origin: "cache" as const, entry: saved.entry, schemes: saved.schemes.slice(0, RESULT_LIMIT) } : null
})

const unavailableMessage = computed(() => {
  if (!hasInventory.value) return "当前账号的驱动盘库存尚未就绪，暂无法读取优化排名。"
  if (!hasCatalog.value || !agentId.value) return "角色或目录尚未就绪，暂无法读取优化排名。"
  if (rankingInProgress.value) return "优化进行中，暂不采用临时排名，请等待优化完成后重试。"
  return "当前角色暂无有效的优化排名（可能未优化、目录已更新或原驱动盘已变更），请先在工作台重新优化。"
})

const currentSettings = computed(() => {
  if (!hasCatalog.value) return null
  return optimizerStore.activeAgentId === agentId.value
    ? optimizerStore.settings
    : readOptimizerSettingsForAgent(agent.value, catalogStore.catalog)
})

const baseBuildInput = computed(() => {
  if (!hasCatalog.value || !agentId.value || !props.initial?.build?.wEngineId) return null
  try {
    return assembleBuildInput(props.initial.build, catalogStore.catalog, catalogStore.meta, [])
  } catch {
    return null
  }
})

const conditionsChanged = computed(() => {
  const source = resolvedSource.value
  if (!source) return false
  const { entry } = source
  const settingsStale = !entry.completedSettingsFingerprint || !currentSettings.value
    || (source.origin === "memory" && optimizerStore.activeAgentId === agentId.value
      ? optimizerStore.resultsAreStale
      : entry.completedSettingsFingerprint !== optimizerSettingsFingerprint(currentSettings.value))
  const inventoryStale = !entry.completedInventoryFingerprint || !inventoryStore.store
    || entry.completedInventoryFingerprint !== driveDiscOptimizationInventoryFingerprint(inventoryStore.store, {
      ownerId: ownerId.value,
      agentId: agentId.value,
    })
  const calcStale = !entry.completedCalculationInputFingerprint || !baseBuildInput.value
    || entry.completedCalculationInputFingerprint !== optimizerCalculationInputFingerprint(baseBuildInput.value)
  return settingsStale || inventoryStale || calcStale
})

const isLuminescenceScore = computed(() => {
  const events = baseBuildInput.value?.damage?.events ?? []
  return events.length === 1 && isLuminescenceSettlement(events[0])
})
const effectiveObjectiveMode = computed<OptimizerObjectiveMode>(() => (
  resolvedSource.value?.entry.completedSettings?.objectiveMode === "priority" ? "priority" : "damage"
))
const effectivePriorities = computed<OptimizationPriorityRule[]>(() => {
  const list = resolvedSource.value?.entry.completedSettings?.optimizationPriorities
  return Array.isArray(list) ? list : []
})
const priorityContext = computed<PriorityResolutionContext>(() => ({
  agent: agent.value,
  coreSkillLevel: String(props.initial?.build?.coreSkillLevel ?? ""),
  cinemaLevel: Number(props.initial?.build?.cinemaLevel ?? 0),
  potentialLevel: Number(props.initial?.build?.potentialLevel ?? 0),
  skillLevelsByCategory: props.initial?.build?.skillLevels,
  activeBuffIds: catalogStore.meta ? activeBuffIdsForBuild(props.initial.build, catalogStore.meta) : [],
  runtimeInputs: props.initial?.build?.runtimeInputs,
  percentUnit: "percent",
}))
const priorityActive = computed(() => hasActivePriorityObjectives(effectiveObjectiveMode.value, effectivePriorities.value))
const unresolvedRules = computed(() => priorityActive.value
  ? findUnresolvedPriorityRules(effectivePriorities.value, priorityContext.value) : [])
const resolvedPriorities = computed(() => priorityActive.value
  ? resolveOptimizationPriorities(effectivePriorities.value, priorityContext.value) : [])
const statColumns = computed(() => resolvedPriorities.value
  .map((rule, ruleIndex) => ({ ...rule, ruleIndex }))
  .filter(rule => rule.type !== "output" && rule.stat))
const priorityChainText = computed(() => priorityActive.value
  ? (unresolvedRules.value.length ? "动态目标已失效" : formatPriorityChain(resolvedPriorities.value, catalogStore.meta, priorityContext.value))
  : "当前技能循环伤害最高")

const validSchemes = computed(() => resolvedSource.value?.schemes ?? [])
const bestScheme = computed(() => resolveRankOneScheme<ObjectiveSchemeLike>(null, validSchemes.value))
const missingRankOne = computed(() => !bestScheme.value && validSchemes.value.length > 0)
const evaluatedSchemes = computed(() => evaluatePrioritySchemeList<ObjectiveSchemeLike>(
  resolvedPriorities.value, validSchemes.value, bestScheme.value, priorityActive.value,
))
const bestProgress = computed(() => {
  if (!priorityActive.value || !bestScheme.value) return null
  const entry = evaluatedSchemes.value.find(item => item.scheme === bestScheme.value)
  return entry?.hasValues ? entry.progress : null
})

const unmetSummary = computed(() => {
  if (conditionsChanged.value || unresolvedRules.value.length || !bestProgress.value || bestProgress.value.allReached) return null
  const firstUnmet = bestProgress.value.firstUnmet
  if (!firstUnmet?.stat || firstUnmet.gap === null) return null
  const gapText = formatPriorityDelta(firstUnmet.stat, firstUnmet.gap)
  const shortName = shortPriorityStatLabel(firstUnmet.stat, catalogStore.meta)
  const targetText = formatPriorityUiTarget(firstUnmet.stat, firstUnmet.uiTargetValue ?? 0)
  const metRanks = evaluatedSchemes.value
    .filter(entry => entry.hasValues && entry.progress?.allReached && entry.rank !== null && entry.rank !== 1)
    .map(entry => entry.rank as number)
    .sort((a, b) => a - b)
  if (metRanks.length) {
    return { text: `首套未全达标：${shortName}差 ${gapText}，第 ${metRanks[0]} 套已达 ${targetText}`, hint: "可直接选入达标排名参与对比" }
  }
  return {
    text: `首套未全达标：${shortName}差 ${gapText}`,
    hint: evaluatedSchemes.value.every(entry => entry.hasValues) ? "列表中暂无全达标方案" : "部分方案缺少目标数据",
  }
})

const savedAtText = computed(() => {
  const date = resolvedSource.value?.entry.savedAt ? new Date(resolvedSource.value.entry.savedAt) : null
  if (!date || Number.isNaN(date.getTime())) return ""
  return new Intl.DateTimeFormat("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).format(date)
})

function formatScore(value: number | null | undefined) {
  const num = Number(value)
  if (!Number.isFinite(num) || num <= 0) return "—"
  const text = formatNumber(num, isLuminescenceScore.value ? 3 : 0)
  return isLuminescenceScore.value ? `${text} ${LUMINESCENCE_SCORE_SUFFIX}` : text
}

function setComposition(scheme: any) {
  const counts = new Map<string, { id: string; name: string; count: number; icon: string }>()
  for (const disc of Array.isArray(scheme?.driveDiscs) ? scheme.driveDiscs : []) {
    const id = String(disc?.setId ?? "")
    if (!id) continue
    const set = driveDiscSetsById.value.get(id)
    const existing = counts.get(id)
    if (existing) existing.count += 1
    else counts.set(id, { id, name: set ? labelOf(set) : String(disc?.setName ?? id), count: 1, icon: set ? thumbnailForDriveDiscSet(set) : "" })
  }
  const groups = [...counts.values()].filter(item => item.count >= 2).sort((a, b) => b.count - a.count)
  return { groups, text: groups.map(item => `${item.name} ${item.count >= 4 ? "4" : "2"}`).join(" + ") || "散件" }
}

function reasonBadgeFor(entry: { hasValues: boolean; progress: ObjectiveProgressSnapshot | null }, score: unknown, isRank1: boolean): ComparisonBadge {
  if (conditionsChanged.value) {
    return { text: "上次优化", tone: "neutral", title: "条件已变更，以下为上次优化分数；选入后按当前条件重算" }
  }
  if (priorityActive.value && unresolvedRules.value.length) {
    return { text: "动态目标已失效", tone: "warn", title: "请修正动态目标后重新优化" }
  }
  if (!bestScheme.value) {
    return { text: "缺少第 1 名基准", tone: "neutral", title: "缺少第 1 名基准，已隐藏最优差距判断" }
  }
  if (!priorityActive.value) {
    const best = Number(bestScheme.value.score ?? 0)
    const cur = Number(score ?? 0)
    if (isRank1) return { text: "背包最优", tone: "ok", title: "当前榜单第 1 套（背包最优）" }
    if (best > 0 && cur > 0) {
      if (cur >= best || withinOptimalFloatTolerance(cur, best) || Math.abs(cur - best) <= 1e-6) {
        return { text: "与首套持平", tone: "ok", title: "与第 1 套分数相同" }
      }
      const pct = Math.min(99.9, Math.round((cur / best) * 1000) / 10)
      return { text: `达最优 ${pct.toFixed(1)}%`, tone: "info", title: `分数为第 1 套的 ${pct.toFixed(1)}%` }
    }
    return { text: "—", tone: "neutral", title: "暂无分数数据" }
  }
  if (!entry.progress || !entry.hasValues) return { text: "—", tone: "neutral", title: "缺少目标属性数据" }
  if (!isRank1 && !bestProgress.value) return { text: "—", tone: "neutral", title: "首套缺少目标属性数据" }
  return isRank1
    ? rankOneObjectiveBadge(entry.progress, catalogStore.meta)
    : objectiveDiffBadge(entry.progress, { meta: catalogStore.meta })
}

function statCellsFor(panel: Record<string, unknown> | null, progress: ObjectiveProgressSnapshot | null) {
  return statColumns.value.map(col => {
    const stat = String(col.stat)
    const item = progress?.items[col.ruleIndex]
    const raw = panel ? panel[stat] : null
    const actual = raw === null || raw === undefined || raw === "" ? null : Number(raw)
    const ok = actual !== null && Number.isFinite(actual)
    return {
      key: `${col.ruleIndex}-${col.type}-${stat}`,
      shortLabel: shortPriorityStatLabel(stat, catalogStore.meta),
      text: ok ? formatPriorityPanelStat(stat, actual, true) : "—",
      met: ok && col.type === "reach" && item ? (item.met === true ? true : item.met === false ? false : null) : null,
      gapText: ok && col.type === "reach" && item && item.met === false && item.gap !== null ? `差 ${formatPriorityDelta(stat, item.gap)}` : "",
    }
  })
}

const initialDiscs = computed(() => (
  props.initial?.source?.kind === "driveDisc"
    ? props.initial.source.slots.filter((disc): disc is NonNullable<typeof disc> => disc !== null)
    : []
))
const rows = computed(() => validSchemes.value.map((scheme, index) => {
  const rank = Number(scheme.rank)
  const entry = evaluatedSchemes.value[index] ?? { hasValues: false, progress: null }
  const composition = setComposition(scheme)
  const scoreText = formatScore(scheme.score)
  const badge = reasonBadgeFor(entry, scheme.score, rank === 1)
  const isCurrent = initialDiscs.value.length === 6 && sameSixDiscLoadout(initialDiscs.value, scheme.driveDiscs)
  return {
    scheme,
    rank,
    isCurrent,
    cells: statCellsFor(scheme.objectiveValues ?? null, priorityActive.value && !conditionsChanged.value ? entry.progress : null),
    scoreText,
    composition,
    badge,
    ariaLabel: `选择第 ${rank} 名，${composition.text}，${conditionsChanged.value ? "上次优化分数 " : ""}${scoreText}，${badge.text}`,
  }
}))

const scoreColumnLabel = computed(() => (
  conditionsChanged.value
    ? (isLuminescenceScore.value ? "上次优化评分" : "上次优化分数")
    : (isLuminescenceScore.value ? "队伍异常评分" : "当前计算伤害")
))

const gridTemplateColumns = computed(() => {
  const statTracks = statColumns.value.map(() => "minmax(94px, 0.85fr)").join(" ")
  return statTracks
    ? `74px ${statTracks} minmax(108px, 0.95fr) minmax(144px, 1.35fr) minmax(112px, 1fr)`
    : "74px minmax(116px, 0.95fr) minmax(176px, 1.65fr) minmax(120px, 1fr)"
})

function selectScheme(scheme: any) {
  if (!scheme || !resolvedSource.value?.schemes.includes(scheme)) return
  const liveById = new Map<string, any>()
  for (const disc of inventoryStore.driveDiscs) {
    const id = normalizedOptimizerDiscId(disc?.id)
    if (id && (disc?.ownerId == null || disc.ownerId === ownerId.value)) liveById.set(id, disc)
  }
  const slots: Array<ReturnType<typeof toCalculatorDriveDisc> | null> = Array(6).fill(null)
  for (const item of scheme.driveDiscs ?? []) {
    const slot = normalizedOptimizerSlot(item?.partition)
    const live = liveById.get(normalizedOptimizerDiscId(item?.id))
    if (!slot || !live || slots[slot - 1]) return
    slots[slot - 1] = cloneWorkerPayload({ ...toCalculatorDriveDisc(live), partition: slot })
  }
  if (slots.some((disc, i) => !disc || disc.partition !== i + 1)) return
  const discs = slots.filter((disc): disc is NonNullable<typeof disc> => Boolean(disc))
  const configured = activeDriveDisc4pcRuntimeInputs(catalogStore.catalog, discs, currentSettings.value ?? {})
  const preserved = props.initial.source.kind === "driveDisc" ? props.initial.source.runtimeInputs ?? {} : {}
  const runtimeInputs = Object.fromEntries(
    activeDriveDisc4pcBuffIds(catalogStore.catalog, discs)
      .map(id => [id, configured[id] ?? preserved[id]] as const)
      .filter(([, value]) => value && typeof value === "object" && !Array.isArray(value))
      .map(([id, value]) => [id, cloneWorkerPayload(value)]),
  )
  emit("select", {
    ownerId: ownerId.value,
    build: cloneWorkerPayload(props.initial.build),
    source: { kind: "driveDisc", slots, runtimeInputs },
  }, Number(scheme.rank))
}

function handleListKeydown(event: KeyboardEvent) {
  if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return
  const buttons = Array.from(listEl.value?.querySelectorAll<HTMLButtonElement>("button.rank-row") ?? [])
  const currentIndex = buttons.indexOf(document.activeElement as HTMLButtonElement)
  if (!buttons.length || currentIndex < 0) return
  event.preventDefault()
  const nextIndex = event.key === "ArrowDown" ? (currentIndex + 1) % buttons.length
    : event.key === "ArrowUp" ? (currentIndex - 1 + buttons.length) % buttons.length
      : event.key === "Home" ? 0 : buttons.length - 1
  buttons[nextIndex]?.focus()
}
</script>

<template>
  <NModal
    :show="true"
    preset="card"
    title="选择优化排名"
    class="calculation-modal scenario-rank-picker-modal"
    style="width: min(860px, calc(100vw - 24px))"
    :mask-closable="true"
    :close-on-esc="true"
    @update:show="visible => { if (!visible) emit('close') }"
  >
    <div class="calculation-modal-body rank-picker-body" data-layout-surface="scenario-rank-picker" data-testid="scenario-rank-picker">
      <template v-if="rows.length">
        <div v-if="conditionsChanged" class="rank-banner rank-banner--warn" role="status" data-testid="scenario-rank-stale">
          <span class="rank-banner-main">
            <AlertTriangle :size="15" aria-hidden="true" />
            <span>条件已变更，以下为上次优化分数；选入后将按当前工作台条件重新计算</span>
          </span>
          <span v-if="savedAtText" class="rank-banner-meta">上次保存 {{ savedAtText }}</span>
        </div>
        <div v-else-if="priorityActive && unresolvedRules.length" class="rank-banner rank-banner--warn" role="status" data-testid="scenario-rank-unresolved">
          <span class="rank-banner-main">
            <AlertTriangle :size="15" aria-hidden="true" />
            <span>存在已失效的动态机制目标，请先在优化条件中修正或恢复推荐</span>
          </span>
        </div>
        <div v-else class="rank-banner">
          <span class="rank-banner-main">
            <Sparkles :size="15" aria-hidden="true" />
            <span>排序依据：<strong>{{ priorityChainText }}</strong></span>
          </span>
          <span class="rank-banner-meta">{{ savedAtText ? `保存于 ${savedAtText} · ` : "" }}点击或回车选入对比</span>
        </div>

        <div v-if="unmetSummary" class="rank-banner rank-banner--warn" data-testid="scenario-rank-unmet-summary">
          <span>{{ unmetSummary.text }}</span>
          <span class="rank-banner-meta">{{ unmetSummary.hint }}</span>
        </div>

        <div v-if="missingRankOne" class="rank-banner rank-banner--warn" role="status" data-testid="scenario-missing-rank1">
          <span>缺少第 1 名基准，以下保留原有真实名次，已隐藏最优差距判断</span>
          <span class="rank-banner-meta">可重新优化补齐首套</span>
        </div>

        <div class="rank-list-scroll">
          <div class="rank-list-frame" :class="{ 'has-stat-cols': statColumns.length > 0 }">
            <div class="rank-head" :style="{ gridTemplateColumns }" aria-hidden="true">
              <span>名次</span>
              <span v-for="col in statColumns" :key="`th-${col.ruleIndex}-${col.type}-${col.stat}`" class="is-num">
                {{ fullPriorityStatLabel(col.stat, catalogStore.meta) }}
                <small v-if="col.type === 'reach' && col.value != null">{{ formatPriorityUiTarget(col.stat!, col.value) }}</small>
              </span>
              <span class="is-num">{{ scoreColumnLabel }}</span>
              <span>套装构成</span>
              <span class="is-end">排名说明</span>
            </div>

            <div ref="listEl" class="rank-list" role="list" aria-label="有效优化排名列表" @keydown="handleListKeydown">
              <button
                v-for="row in rows"
                :key="`rank-${row.rank}`"
                type="button"
                class="rank-row"
                :class="{ 'is-current': row.isCurrent }"
                :style="{ gridTemplateColumns }"
                :data-testid="`scenario-rank-${row.rank}`"
                :aria-label="row.ariaLabel"
                @click="selectScheme(row.scheme)"
              >
                <span class="rank-cell-rank">
                  <span class="rank-pill num" :class="{ 'is-top': row.rank === 1 }">#{{ row.rank }}</span>
                  <span v-if="row.isCurrent" class="rank-current-tag">当前</span>
                </span>

                <span v-for="cell in row.cells" :key="cell.key" class="rank-cell-stat is-num">
                  <span class="rank-stat-label-mobile">{{ cell.shortLabel }}</span>
                  <span class="rank-stat-value" :class="{ 'is-met': cell.met === true, 'is-unmet': cell.met === false }">
                    {{ cell.text }}<template v-if="cell.met === true"> ✓</template>
                  </span>
                  <small v-if="cell.gapText" class="rank-stat-gap">{{ cell.gapText }}</small>
                </span>

                <span class="rank-cell-score is-num">
                  <strong>{{ row.scoreText }}</strong>
                  <small v-if="conditionsChanged" class="rank-score-sub">上次优化</small>
                </span>

                <span class="rank-cell-set" :title="row.composition.text">
                  <span v-if="row.composition.groups.length" class="rank-set-icons" aria-hidden="true">
                    <img v-for="group in row.composition.groups.slice(0, 2)" :key="group.id" v-show="group.icon" :src="group.icon" width="20" height="20" alt="">
                  </span>
                  <span class="rank-set-text">{{ row.composition.text }}</span>
                </span>

                <span class="rank-cell-badge is-end">
                  <span class="rank-badge" :class="`rank-badge--${row.badge.tone}`" :title="row.badge.title">{{ row.badge.text }}</span>
                </span>
              </button>
            </div>
          </div>
        </div>
      </template>

      <div v-else class="rank-empty" role="status" data-testid="scenario-rank-empty">
        <AlertTriangle :size="20" aria-hidden="true" />
        <p>{{ unavailableMessage }}</p>
      </div>
    </div>

    <template #footer>
      <div class="calculation-modal-footer rank-picker-footer">
        <span class="rank-footer-note">
          {{ rows.length ? `共 ${rows.length} 套有效排名 · 仅复制到当前对比，不改变工作台选盘` : "不修改工作台选盘或库存" }}
        </span>
        <NButton size="small" data-testid="scenario-rank-close" @click="emit('close')">关闭</NButton>
      </div>
    </template>
  </NModal>
</template>

<style scoped>
.rank-picker-body { display: flex; flex-direction: column; gap: 10px; min-width: 0; container: rank-picker / inline-size; color: var(--app-text); }
.rank-banner { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 12px; padding: 8px 12px; border: 1px solid var(--app-accent-surface-border); border-radius: 9px; background: var(--app-accent-surface); color: var(--app-text-secondary); font-size: 12.5px; line-height: 1.45; }
.rank-banner strong { color: var(--app-blue-strong); font-weight: 700; }
.rank-banner--warn { border-color: var(--app-amber-line); background: var(--app-amber-soft); color: var(--app-amber-strong); }
.rank-banner-main { display: inline-flex; align-items: center; gap: 6px; min-width: 0; }
.rank-banner-main svg { flex: 0 0 auto; }
.rank-banner-meta { font-size: 12px; color: var(--app-muted); }
.rank-banner--warn .rank-banner-meta { color: inherit; opacity: 0.86; }
.rank-list-scroll { overflow-x: auto; border: 1px solid var(--app-border); border-radius: 10px; background: var(--app-panel); }
.rank-list-frame { min-width: 0; }
.rank-list-frame.has-stat-cols { min-width: 620px; }
.rank-head { display: grid; align-items: center; gap: 8px; padding: 8px 12px; border-bottom: 1px solid var(--app-border-strong); background: var(--app-panel-muted); color: var(--app-muted); font-size: 12px; font-weight: 700; }
.rank-head small { display: block; font-size: 11px; font-weight: 500; color: var(--app-faint); }
.rank-list { display: flex; flex-direction: column; }
.rank-row { display: grid; align-items: center; gap: 8px; width: 100%; min-height: 44px; padding: 8px 12px; border: 0; border-bottom: 1px solid var(--app-border); background: transparent; color: var(--app-text); font: inherit; font-size: 13px; text-align: left; cursor: pointer; transition: background-color 0.14s ease; }
.rank-row:last-child { border-bottom: 0; }
.rank-row:hover { background: var(--app-panel-muted); }
.rank-row.is-current { background: var(--app-accent-surface); }
.rank-row:focus { outline: none; }
.rank-row:focus-visible { position: relative; z-index: 1; outline: var(--app-focus-ring); outline-offset: -2px; background: var(--app-accent-surface); }
.is-num { text-align: right; font-family: var(--app-font-num); font-variant-numeric: tabular-nums; }
.is-end { justify-self: end; text-align: right; }
.rank-cell-rank { display: inline-flex; align-items: center; gap: 5px; min-width: 0; }
.rank-pill { display: inline-grid; place-items: center; min-width: 30px; height: 22px; padding: 0 6px; border-radius: 6px; background: var(--app-panel-muted); color: var(--app-text); font-size: 12px; font-weight: 800; }
.rank-pill.is-top { background: var(--app-accent); color: var(--app-accent-on); }
.rank-current-tag { font-size: 11px; font-weight: 600; color: var(--app-blue-strong); white-space: nowrap; }
.rank-cell-stat { display: flex; flex-direction: column; align-items: flex-end; min-width: 0; line-height: 1.25; }
.rank-stat-label-mobile { display: none; }
.rank-stat-value { white-space: nowrap; }
.is-met { color: var(--app-green-strong); font-weight: 700; }
.is-unmet { color: var(--app-amber-strong); font-weight: 700; }
.rank-stat-gap { font-size: 11px; color: var(--app-amber-strong); white-space: nowrap; }
.rank-cell-score { display: flex; flex-direction: column; align-items: flex-end; min-width: 0; line-height: 1.25; }
.rank-cell-score strong { font-size: 13.5px; font-weight: 700; white-space: nowrap; }
.rank-score-sub { font-family: inherit; font-size: 10.5px; color: var(--app-amber-strong); white-space: nowrap; }
.rank-cell-set { display: inline-flex; align-items: center; gap: 6px; min-width: 0; color: var(--app-text-secondary); font-size: 12.5px; }
.rank-set-icons { display: inline-flex; flex: 0 0 auto; align-items: center; }
.rank-set-icons img { display: block; width: 20px; height: 20px; border-radius: 50%; object-fit: cover; border: 1px solid var(--app-border); background: var(--app-panel-sunken); }
.rank-set-icons img + img { margin-left: -6px; }
.rank-set-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rank-cell-badge { display: inline-flex; align-items: center; min-width: 0; }
.rank-badge { display: inline-flex; align-items: center; padding: 2px 8px; border: 1px solid var(--app-border); border-radius: 999px; background: var(--app-panel); color: var(--app-text-secondary); font-size: 11.5px; font-weight: 700; white-space: nowrap; }
.rank-badge--ok { border-color: var(--app-green); background: var(--app-green-soft); color: var(--app-green-strong); }
.rank-badge--warn { border-color: var(--app-amber-line); background: var(--app-amber-soft); color: var(--app-amber-strong); }
.rank-badge--info { border-color: var(--app-accent-surface-border); background: var(--app-accent-surface); color: var(--app-blue-strong); }
.rank-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; min-height: 140px; padding: 20px 16px; border: 1px dashed var(--app-border-strong); border-radius: 10px; background: var(--app-panel-muted); color: var(--app-muted); text-align: center; }
.rank-empty p { margin: 0; max-width: 440px; font-size: 13px; line-height: 1.55; }
.rank-picker-footer { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 12px; }
.rank-footer-note { font-size: 12px; color: var(--app-muted); }
@media (prefers-reduced-motion: reduce) { .rank-row { transition: none; } }
@container rank-picker (max-width: 620px) {
  .rank-list-scroll { overflow-x: visible; border: 0; background: transparent; }
  .rank-list-frame, .rank-list-frame.has-stat-cols { min-width: 0; }
  .rank-head { display: none; }
  .rank-list { gap: 8px; }
  .rank-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; padding: 10px 11px; border: 1px solid var(--app-border); border-radius: 10px; background: var(--app-panel); }
  .rank-row:last-child { border-bottom: 1px solid var(--app-border); }
  .rank-cell-rank { order: 1; }
  .rank-cell-score { order: 2; margin-left: auto; }
  .rank-cell-badge { order: 3; justify-self: auto; }
  .rank-cell-set { order: 4; flex: 1 1 100%; font-size: 12px; }
  .rank-set-text { white-space: normal; overflow-wrap: anywhere; }
  .rank-cell-stat { order: 5; flex-direction: row; align-items: baseline; gap: 4px; padding: 2px 7px; border: 1px solid var(--app-border); border-radius: 6px; background: var(--app-panel-muted); font-size: 12px; text-align: left; }
  .rank-stat-label-mobile { display: inline; font-family: inherit; color: var(--app-muted); }
}
</style>
