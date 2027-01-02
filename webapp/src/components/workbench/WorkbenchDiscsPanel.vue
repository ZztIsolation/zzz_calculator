<script setup lang="ts">
import { computed, ref, watch } from "vue"
import { NButton, NPopover, NSelect, useMessage } from "naive-ui"
import { Ban, Columns2, Disc3, LineChart, LockKeyhole, Save, UnlockKeyhole } from "lucide-vue-next"
import DriveDiscSlotCard from "@/components/DriveDiscSlotCard.vue"
import OptimizerResultSelector from "@/components/OptimizerResultSelector.vue"
import WorkbenchSegmentedControl from "@/components/workbench/WorkbenchSegmentedControl.vue"
import { useSaveLoadout } from "@/components/workbench/useSaveLoadout"
import type { RestrictionAction } from "@/workbench/useDiscRestrictions"
import SaveLoadoutModal from "@/components/workbench/SaveLoadoutModal.vue"
import SchemeReservationConflictModal from "@/components/workbench/SchemeReservationConflictModal.vue"
import { thumbnailForDriveDiscSet } from "@/utils/assets"
import { countEffectiveDriveDiscSubstats } from "@/utils/driveDiscSubstats"
import { formatDriveDiscStat, labelOf } from "@/utils/format"
import type { DiscsPanel } from "@/workbench/workbenchPanels"
import { useWorkbenchModal } from "./useWorkbenchModal"

const { panel, loadoutName } = defineProps<{
  panel: DiscsPanel
  loadoutName: () => string
}>()
const {
  directory, selection, optimizer, selectedAgent, inventoryReady, inventoryLoadError,
  inventoryUnavailable, retryWorkbench, accountScope, buildScope, scoreSuffix, driveDiscs,
  reservationUiEnabled, exclusionUiEnabled, setDiscMode, setManualDriveDisc, selectLoadout,
  selectOptimizedRank, saveLoadout, selectSavedLoadout, useRestrictions,
  selectedOptimizedScheme, currentAgentLoadouts, selectedLoadout, selectedDriveDiscs, driveDiscAnalysisInput,
  priorityResolutionContext, topOptimizedResultSchemes, optimizerInventoryStale,
  optimizerResultsAreStale, optimizerNeedsRerun, showOptimizerComparison, isLuminescenceScore,
  unifiedDisplayScore, optimalComparison, workbenchObjectiveDisplay, showDriveDiscComparisonPercentage,
  optimizerReferenceScore, canOpenOptimizerComparison, manualDiscsForComparison, manualComparisonSnapshot,
  driveDiscSetName, equippedSetCompositionText, hasActiveEquippedSetEffects,
} = panel

const message = useMessage()

const emit = defineEmits<{ "go-to-warehouse": [] }>()

const {
  component: DriveDiscAnalysisModal, mounted: driveDiscAnalysisMounted,
  prefetch: prefetchDriveDiscAnalysis, show: showDriveDiscAnalysis,
} = useWorkbenchModal(() => import("@/components/DriveDiscAnalysisModal.vue"))

const {
  component: DriveDiscPickerModal, mounted: manualDiscPickerMounted,
  prefetch: prefetchDriveDiscPicker, show: showManualDiscPicker,
} = useWorkbenchModal(() => import("@/components/DriveDiscPickerModal.vue"))

const {
  component: OptimizerComparisonModal, mounted: optimizerComparisonMounted,
  prefetch: prefetchOptimizerComparison,
} = useWorkbenchModal(() => import("@/components/OptimizerComparisonModal.vue"), showOptimizerComparison)

const hasNoDriveDiscsInWarehouse = computed(() =>
  inventoryReady.value
  && driveDiscs.value.length === 0,
)

const restrictionHelpOpen = ref(false)
const activeManualDiscSlot = ref(0)

const DRIVE_DISC_DISPLAY_SLOTS = [1, 6, 2, 5, 3, 4]

watch(buildScope, () => {
  showManualDiscPicker.value = false
  activeManualDiscSlot.value = 0
  showDriveDiscAnalysis.value = false
}, { flush: "sync" })

const loadoutOptions = computed(() => [
  { label: "选择套装预设", value: "" },
  ...currentAgentLoadouts.value.map((item: any) => ({ label: item.name || item.id, value: item.id })),
])
const hasMismatchedLoadoutSelection = computed(() => inventoryReady.value
  && selection.discMode === "loadout"
  && Boolean(selection.selectedLoadoutId)
  && !selectedLoadout.value)

const selectedOptimizedFourPieceSet = computed(() => directory.displayDriveDiscSets
  .find((set: any) => set.id === selectedOptimizedScheme.value?.fourPieceSetId))

const driveDiscModeOptions = [
  { label: "自选", value: "manual" },
  { label: "已有套装", value: "loadout" },
  { label: "优化结果", value: "optimized" },
]

const currentScoreSuffix = computed(() => isLuminescenceScore.value
  ? String(scoreSuffix.value ?? "× k")
  : "")

const {
  inventoryById: inventoryDiscsById, provisionalScheme, selectedSchemeCanBeLocked, selectedSchemeIsLocked,
  busy: schemeReservationBusy, pending: pendingSchemeReservation, conflicts: schemeReservationConflicts,
  clear: closeRestrictionConflict, toggleSelectedSchemeReservation, toggleSchemeDiscReservation,
  toggleSchemeDiscExclusion, confirmSchemeReservationTransfer,
} = useRestrictions(showRestrictionSuccess, error => message.error(error))

const selectedDriveDiscRows = computed<Array<{
  slot: number
  disc: any | null
  differsFromManual: boolean
  manualDifferenceLabel: string
}>>(() => {
  const inventoryById = inventoryDiscsById.value
  const bySlot = new Map<number, any>(
    selectedDriveDiscs.value.map((disc: any) => {
      const inventoryDisc = inventoryById.get(String(disc.id))
      const displayDisc = inventoryDisc
        ? {
            ...disc,
            reservedForAgentId: inventoryDisc.reservedForAgentId ?? null,
            excludedForAgentIds: inventoryDisc.excludedForAgentIds ?? [],
          }
        : disc
      return [Number(disc.partition), displayDisc] as [number, any]
    }),
  )
  const resolvedManualIdBySlot = new Map<number, string>()
  for (const slot of DRIVE_DISC_DISPLAY_SLOTS) {
    const rawId = String(selection.manualDriveDiscIdsBySlot?.[String(slot)] ?? "").trim()
    if (rawId && inventoryById.has(rawId)) {
      resolvedManualIdBySlot.set(slot, rawId)
    }
  }
  const compareManual = selection.discMode !== "manual" && resolvedManualIdBySlot.size > 0
  return DRIVE_DISC_DISPLAY_SLOTS.map(slot => {
    const disc = bySlot.get(slot) ?? null
    const manualId = resolvedManualIdBySlot.get(slot) ?? ""
    const differsFromManual = Boolean(compareManual && disc?.id && String(disc.id) !== manualId)
    return {
      slot,
      disc,
      differsFromManual,
      manualDifferenceLabel: differsFromManual
        ? (manualId ? "与当前自选不一致" : "当前自选此号位为空")
        : "",
    }
  })
})

const canSaveCurrentScheme = computed(() => {
  if (!inventoryReady.value) return false
  if (selection.discMode === "manual") {
    return selectedDriveDiscs.value.length > 0
  }
  if (selection.discMode === "optimized") {
    return !optimizer.resultsAreProvisional && Boolean(selectedOptimizedScheme.value?.driveDiscs?.length)
  }
  return false
})

const selectedAgentImportantSubStats = computed(() => {
  const agentId = String(selection.agentId ?? "")
  const metaAgent = (directory.meta?.agents ?? []).find((agent: any) => String(agent?.id ?? "") === agentId)
  if (Array.isArray(metaAgent?.importantSubStats)) return metaAgent.importantSubStats
  return Array.isArray(selectedAgent.value?.importantSubStats) ? selectedAgent.value.importantSubStats : []
})
const effectiveDriveDiscSubstats = computed(() => countEffectiveDriveDiscSubstats(
  selectedDriveDiscs.value,
  selectedAgentImportantSubStats.value,
  directory.meta,
))

function buildSaveLoadoutSummaryText(discs: any[]) {
  const parts: string[] = []
  if (equippedSetCompositionText.value) {
    parts.push(equippedSetCompositionText.value)
  }
  if (selectedAgentImportantSubStats.value.length > 0 && discs.length > 0) {
    const counts = countEffectiveDriveDiscSubstats(discs, selectedAgentImportantSubStats.value, directory.meta)
    parts.push(
      counts.includesPenFlat
        ? `有效副词条 ${counts.total}（不含穿透 ${counts.withoutPenFlat}）`
        : `有效副词条 ${counts.total}`,
    )
  }
  return parts.join(" · ")
}

const {
  openSaveCurrentLoadout: openDraft, showSaveLoadoutModal, loadoutNameDraft, saveLoadoutBusy,
  saveLoadoutError, saveLoadoutTitle, saveLoadoutDiscCount, saveLoadoutSummaryText, saveLoadoutMissingSlots,
  updateSaveLoadoutModalVisibility, closeSaveLoadoutModal, saveLoadoutFromModal,
} = useSaveLoadout(saveLoadout, selectSavedLoadout, message)

watch(accountScope, closeSaveLoadoutModal, { flush: "sync" })

function openSaveCurrentLoadout() {
  if (!inventoryReady.value) return
  const optimized = selection.discMode === "optimized"
  if (optimized && optimizer.resultsAreProvisional) return
  const scheme = optimized ? selectedOptimizedScheme.value : null
  const discs = optimized ? scheme?.driveDiscs : selectedDriveDiscs.value
  if (!discs?.length) return
  openDraft({
    mode: optimized ? "optimized" : "manual",
    ownerId: String(accountScope.value.ownerId),
    agentId: String(selection.agentId ?? ""), defaultName: loadoutName(),
    summaryText: buildSaveLoadoutSummaryText(discs), discs, rank: scheme?.rank, score: scheme?.score,
  })
}

function schemeConflictDisc(conflict: any) {
  return driveDiscs.value.find((disc: any) => disc.id === conflict?.discId)
}

function agentNameForId(agentId: string | null | undefined) {
  const agent = directory.displayAgents.find((item: any) => item.id === agentId)
  return agent ? labelOf(agent) : `未知角色（${agentId}）`
}

function showRestrictionSuccess(action: RestrictionAction) {
  if (action.kind === "exclusion") {
    message.success(action.excluded ? "已排除，下次自动优化将跳过此盘" : "已取消排除")
    return
  }
  const count = action.discIds.length
  const agent = agentNameForId(action.agentId)
  if (action.lock) message.success(count > 1 ? `已将${count}张盘锁定给${agent}` : `已锁定给${agent}`)
  else message.success(count > 1 ? `已解锁${count}张盘` : "已解除角色专属")
}

const schemeRestrictionConfirmMode = computed(() => {
  if ((pendingSchemeReservation.value?.discIds?.length ?? 0) > 1) {
    return {
      title: "整套锁定存在冲突",
      copy: "当前方案含其他角色专属盘或已主动排除的盘。确认后会转移列出的专属关系、取消当前角色对这些盘的排除，并将本方案六张盘一起锁定给当前角色。取消不会改动任何盘。",
      action: "确认锁定当前方案",
    }
  }
  const kind = schemeReservationConflicts.value[0]?.kind
  if (pendingSchemeReservation.value?.kind === "exclusion" || kind === "reserved-current") {
    return {
      title: "解除锁定并排除",
      copy: "此盘当前锁定给该角色。确认后会解除锁定并加入该角色的主动排除列表，其他角色不受影响。",
      action: "解除锁定并排除",
    }
  }
  if (kind === "excluded-current") {
    return {
      title: "取消排除并锁定",
      copy: "此盘已被该角色主动排除。确认后会取消该角色的排除记录并锁定给该角色。",
      action: "取消排除并锁定",
    }
  }
  return {
    title: "专属角色冲突",
    copy: "该驱动盘已专属其他角色。确认后只转移这一块盘，未确认前不会修改专属关系。",
    action: "转移并锁定",
  }
})

function openManualDiscPicker(slot: number) {
  if (selection.discMode !== "manual" || !inventoryReady.value) {
    return
  }
  prefetchDriveDiscPicker()
  activeManualDiscSlot.value = Number(slot)
  showManualDiscPicker.value = true
}

function selectManualDriveDisc(disc: any) {
  if (!inventoryReady.value || !showManualDiscPicker.value || !activeManualDiscSlot.value || !disc?.id) {
    return
  }
  setManualDriveDisc(activeManualDiscSlot.value, disc.id)
  showManualDiscPicker.value = false
}

function clearManualDriveDiscSlot() {
  if (!inventoryReady.value || !showManualDiscPicker.value || !activeManualDiscSlot.value) {
    return
  }
  setManualDriveDisc(activeManualDiscSlot.value, "")
  showManualDiscPicker.value = false
}

function driveDiscStatText(stat: any) {
  return formatDriveDiscStat(stat, directory.meta)
}
</script>

<template>
  <!-- 底部卡片：驱动盘方案（统一顶行指标 + 固定 38px 模式槽 + 6 槽左右分栏 116px） -->
  <section class="workbench-card workbench-section drive-disc-workbench-panel card-discs">
    <div class="panel-header workbench-section-header">
      <div class="disc-head-left">
        <div class="workbench-card-title-group">
          <Disc3 :size="16" class="workbench-card-title-icon" aria-hidden="true" />
          <h2 class="panel-title">驱动盘方案</h2>
        </div>
        <NPopover
          v-if="reservationUiEnabled"
          v-model:show="restrictionHelpOpen"
          trigger="hover"
          placement="bottom-start"
          :show-arrow="false"
        >
          <template #trigger>
            <button
              type="button"
              class="help-pill-btn"
              data-testid="disc-restriction-help"
              aria-label="驱动盘锁定与排除说明"
              @click="restrictionHelpOpen = !restrictionHelpOpen"
            >
              <span class="q-dot" aria-hidden="true">?</span>
              <span>锁/排说明</span>
            </button>
          </template>
          <div class="disc-help-popover-body" aria-label="驱动盘使用限制说明">
            <div class="disc-help-row">
              <span class="restriction-hint-button restriction-hint-button-lock" aria-hidden="true">
                <LockKeyhole :size="12" />
              </span>
              <span><strong>锁定：</strong>自动优化时只供当前角色使用，其他角色会自动排除。</span>
            </div>
            <div v-if="exclusionUiEnabled" class="disc-help-row">
              <span class="restriction-hint-button restriction-hint-button-exclusion" aria-hidden="true">
                <Ban :size="12" />
              </span>
              <span><strong>排除：</strong>当前角色下次优化跳过此盘，不影响其他角色、手动方案或已有套装。</span>
            </div>
            <div class="disc-help-footer">
              批量管理或一键重置请前往「驱动盘」页。
            </div>
          </div>
        </NPopover>
      </div>
      <div class="toolbar drive-disc-action-toolbar">
        <NButton
          v-if="canOpenOptimizerComparison"
          class="drive-disc-compare-btn"
          size="small"
          data-testid="open-optimizer-comparison"
          @pointerenter="prefetchOptimizerComparison()"
          @focus="prefetchOptimizerComparison()"
          @click="showOptimizerComparison = true"
        >
          <template #icon><Columns2 :size="14" /></template>
          方案对比
        </NButton>
        <NButton class="drive-disc-save-btn" size="small" :disabled="!canSaveCurrentScheme" @click="openSaveCurrentLoadout">
          <template #icon><Save :size="14" /></template>
          存为套装
        </NButton>
        <NButton class="drive-disc-analysis-btn" size="small" data-testid="open-drive-disc-analysis" :disabled="!selectedDriveDiscs.length" @pointerenter="prefetchDriveDiscAnalysis()" @focus="prefetchDriveDiscAnalysis()" @click="showDriveDiscAnalysis = true">
          <template #icon><LineChart :size="15" /></template>
          词条分析
        </NButton>
      </div>
    </div>

    <div class="workbench-section-body section-band drive-disc-panel-body">
      <div class="drive-disc-source-bar">
        <div class="drive-disc-source-row" role="group" aria-label="驱动盘方案来源">
          <WorkbenchSegmentedControl
            class="drive-disc-source-options"
            :model-value="selection.discMode"
            :options="driveDiscModeOptions.map(option => ({ ...option, disabled: !inventoryReady || option.value === 'optimized' && !topOptimizedResultSchemes.length }))"
            aria-label="驱动盘方案来源"
            @update:model-value="value => inventoryReady && setDiscMode(value as any)"
          />
        </div>

        <div v-if="!selectedDriveDiscs.length" class="drive-disc-analysis-strip">
          <span>未选择驱动盘</span>
        </div>
        <OptimizerResultSelector
          v-else
          class="drive-disc-inline-score"
          compact
          :model-value="selection.discMode === 'optimized' ? selection.selectedOptimizedRank : 0"
          :results="selection.discMode === 'optimized' ? topOptimizedResultSchemes : []"
          :current-score="unifiedDisplayScore"
          :reference-score="optimizerReferenceScore"
          :same-as-reference="optimalComparison.sameLoadout"
          :stale="selection.discMode === 'optimized' && (optimizerResultsAreStale || optimizerInventoryStale)"
          :show-rank="false"
          :show-controls="false"
          :show-score="false"
          :show-percentage="showDriveDiscComparisonPercentage"
          :score-label="isLuminescenceScore ? '队伍异常评分' : '评分'"
          :score-suffix="currentScoreSuffix"
          :score-digits="isLuminescenceScore ? 3 : 0"
          :effective-substat-counts="effectiveDriveDiscSubstats"
          :objective-display="workbenchObjectiveDisplay"
          :can-open-comparison="canOpenOptimizerComparison"
          @open-comparison="showOptimizerComparison = true"
        />
      </div>

      <!-- 固定 38px 模式控制栏（自选 / 已有套装 / 优化结果严格同高） -->
      <div class="mode-control-slot" data-testid="disc-mode-control-slot">
        <div v-if="inventoryUnavailable" class="mode-manual-bar">
          <span class="mode-manual-summary">
            <strong>驱动盘库存暂不可用</strong>
          </span>
          <span class="mode-manual-status mode-manual-status--error" role="alert">
            <span>{{ inventoryLoadError || "驱动盘加载失败" }}</span>
            <NButton size="tiny" secondary type="error" data-testid="workbench-retry-inventory-btn" @click="retryWorkbench">重试加载</NButton>
          </span>
        </div>
        <div v-else-if="selection.discMode === 'manual'" class="mode-manual-bar">
          <span class="mode-manual-summary">
            <strong>已装备 {{ selectedDriveDiscs.length }}/6 盘</strong>
            <span>{{ equippedSetCompositionText }}</span>
          </span>
          <button
            v-if="hasNoDriveDiscsInWarehouse"
            type="button"
            class="mode-manual-goto-discs"
            data-testid="workbench-goto-discs-btn"
            @click="emit('go-to-warehouse')"
          >
            仓库暂无驱动盘 · 前往驱动盘仓库 →
          </button>
          <span v-else class="mode-manual-tip">点击下方槽位可更换</span>
        </div>

        <div v-else-if="selection.discMode === 'loadout'" class="mode-loadout-wrap">
          <NSelect
            :value="selectedLoadout?.id ?? ''"
            :options="loadoutOptions"
            size="small"
            filterable
            @update:value="selectLoadout(String($event ?? ''))"
          />
          <div class="mode-loadout-meta">
            <span v-if="hasMismatchedLoadoutSelection" class="wb-pill wb-pill--warn loadout-agent-mismatch-alert" title="当前保存的套装不属于该角色，请重新选择该角色的套装。">
              当前保存的套装不属于该角色
            </span>
            <template v-else-if="selectedLoadout">
              <span class="mode-loadout-sets" :title="equippedSetCompositionText">{{ equippedSetCompositionText }}</span>
              <span class="wb-pill" :class="selectedDriveDiscs.length === 6 ? 'wb-pill--ok' : 'wb-pill--warn'">
                {{ selectedDriveDiscs.length === 6 ? '完整 6/6' : `缺 ${6 - selectedDriveDiscs.length} 盘` }}
              </span>
            </template>
            <span v-else class="mode-loadout-sets">选择已保存的套装预设</span>
          </div>
        </div>

        <OptimizerResultSelector
          v-else
          class="mode-opt-bar"
          bar-mode
          :show-metrics="false"
          :model-value="selection.selectedOptimizedRank"
          :results="topOptimizedResultSchemes"
          :stale="optimizerResultsAreStale || optimizerInventoryStale"
          :show-percentage="showDriveDiscComparisonPercentage"
          :reference-score="optimizerReferenceScore ?? undefined"
          :same-as-reference="optimalComparison.sameLoadout"
          :score-label="isLuminescenceScore ? '队伍异常评分' : '评分'"
          :score-suffix="currentScoreSuffix"
          :score-digits="isLuminescenceScore ? 3 : 0"
          :effective-substat-counts="effectiveDriveDiscSubstats"
          @update:model-value="selectOptimizedRank"
        >
          <template #middle>
            <span
              v-if="hasActiveEquippedSetEffects"
              class="actual-4pc-pill actual-set-composition-pill"
              :title="equippedSetCompositionText"
            >
              <img
                v-if="selectedOptimizedFourPieceSet"
                :src="thumbnailForDriveDiscSet(selectedOptimizedFourPieceSet)"
                alt=""
                loading="lazy"
                decoding="async"
              >
              <span class="actual-set-composition-text">{{ equippedSetCompositionText }}</span>
            </span>
          </template>
          <template v-if="reservationUiEnabled" #rank-actions>
            <NButton
              size="tiny"
              type="primary"
              secondary
              data-testid="lock-optimized-scheme"
              :loading="schemeReservationBusy"
              :disabled="optimizer.resultsAreProvisional || !selectedSchemeCanBeLocked || schemeReservationBusy"
              :title="selectedSchemeIsLocked ? '解除当前方案六张盘对当前角色的专属锁定' : '将当前方案六张盘锁定给当前角色'"
              @click="toggleSelectedSchemeReservation"
            >
              <template #icon><UnlockKeyhole v-if="selectedSchemeIsLocked" :size="14" /><LockKeyhole v-else :size="14" /></template>
              {{ selectedSchemeIsLocked ? '一键解锁' : '一键锁定' }}
            </NButton>
          </template>
        </OptimizerResultSelector>
      </div>

      <div
        class="drive-disc-slot-grid"
        @pointerenter="() => { if (selection.discMode === 'manual') prefetchDriveDiscPicker() }"
        @focusin="() => { if (selection.discMode === 'manual') prefetchDriveDiscPicker() }"
      >
        <DriveDiscSlotCard
          v-for="row in selectedDriveDiscRows"
          :key="row.slot"
          :slot="row.slot"
          :disc="row.disc"
          :drive-disc-sets="directory.displayDriveDiscSets"
          :meta="directory.meta"
          :agents="directory.displayAgents"
          :target-agent-id="selection.agentId"
          :interactive="selection.discMode === 'manual' && inventoryReady"
          :show-reservation="reservationUiEnabled"
          :reservation-action="reservationUiEnabled && inventoryReady && !provisionalScheme"
          :reservation-busy="schemeReservationBusy"
          :show-exclusion="exclusionUiEnabled"
          :exclusion-action="exclusionUiEnabled && inventoryReady && !provisionalScheme"
          :exclusion-busy="schemeReservationBusy"
          :differs-from-manual="row.differsFromManual"
          :manual-difference-label="row.manualDifferenceLabel"
          stat-layout="vertical"
          @select="openManualDiscPicker"
          @toggle-reservation="toggleSchemeDiscReservation"
          @toggle-exclusion="toggleSchemeDiscExclusion"
        />
      </div>
    </div>
  </section>

  <SchemeReservationConflictModal
    :show="Boolean(pendingSchemeReservation)"
    @update:show="value => { if (!value) closeRestrictionConflict() }"
    :enabled="reservationUiEnabled"
    :mode="schemeRestrictionConfirmMode"
    :conflicts="schemeReservationConflicts"
    :busy="schemeReservationBusy"
    :resolve-disc="schemeConflictDisc"
    :format-set-name="driveDiscSetName"
    :format-main-stat="driveDiscStatText"
    :format-agent-name="agentNameForId"
    @confirm="confirmSchemeReservationTransfer"
  />

  <SaveLoadoutModal
    :show="showSaveLoadoutModal"
    v-model:name="loadoutNameDraft"
    :title="saveLoadoutTitle"
    :busy="saveLoadoutBusy"
    :summary-text="saveLoadoutSummaryText"
    :missing-slots="saveLoadoutMissingSlots"
    :error="saveLoadoutError"
    :disc-count="saveLoadoutDiscCount"
    @update:show="updateSaveLoadoutModalVisibility"
    @cancel="closeSaveLoadoutModal"
    @save="saveLoadoutFromModal"
  />

  <DriveDiscPickerModal
    v-if="manualDiscPickerMounted || showManualDiscPicker"
    v-model:show="showManualDiscPicker"
    :slot="activeManualDiscSlot"
    :discs="driveDiscs"
    :selected-id="selection.manualDriveDiscIdsBySlot[String(activeManualDiscSlot)] ?? ''"
    :drive-disc-sets="directory.displayDriveDiscSets"
    :meta="directory.meta"
    :agents="directory.displayAgents"
    :target-agent-id="selection.agentId"
    :show-reservation="reservationUiEnabled"
    :show-exclusion="exclusionUiEnabled"
    @select="selectManualDriveDisc"
    @clear="clearManualDriveDiscSlot"
  />

  <OptimizerComparisonModal
    v-if="optimizerComparisonMounted || showOptimizerComparison"
    v-model:show="showOptimizerComparison"
    :schemes="topOptimizedResultSchemes"
    :selected-rank="selection.selectedOptimizedRank"
    :disc-mode="selection.discMode"
    :objective-mode="optimizer.objectiveMode"
    :priorities="optimizer.optimizationPriorities"
    :results-stale="optimizerNeedsRerun"
    :agent="selectedAgent"
    :meta="directory.meta"
    :priority-context="priorityResolutionContext"
    :drive-disc-sets="directory.displayDriveDiscSets"
    :manual-panel="manualComparisonSnapshot.panel"
    :manual-score="manualComparisonSnapshot.score"
    :manual-set-text="manualComparisonSnapshot.setText"
    :has-manual-discs="manualDiscsForComparison.length > 0"
    :is-luminescence-score="isLuminescenceScore"
    :score-suffix="currentScoreSuffix"
    @select-rank="selectOptimizedRank"
  />

  <DriveDiscAnalysisModal
    v-if="driveDiscAnalysisMounted || showDriveDiscAnalysis"
    v-model:show="showDriveDiscAnalysis"
    :catalog="directory.catalog"
    :meta="directory.meta"
    :input="driveDiscAnalysisInput"
    :objective-mode="optimizer.objectiveMode"
    :optimization-priorities="optimizer.optimizationPriorities"
    :agent="selectedAgent"
    :priority-context="priorityResolutionContext"
  />
</template>

<style scoped src="../../styles/workbench-controls.css"></style>
<style scoped src="../../styles/workbench-discs.css"></style>

<style>
.disc-help-popover-body {
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: min(320px, calc(100vw - 32px));
  font-size: 12px;
  line-height: 1.5;
  color: var(--app-text-secondary);
}

.disc-help-row {
  display: grid;
  grid-template-columns: 20px minmax(0, 1fr);
  gap: 8px;
  align-items: start;
}

.disc-help-row strong {
  color: var(--app-text);
}

.disc-help-footer {
  padding-top: 6px;
  border-top: 1px solid var(--app-border);
  color: var(--app-muted);
}

.disc-help-popover-body .restriction-hint-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  margin-top: 1px;
  border: 1px solid;
  border-radius: 50%;
}

.disc-help-popover-body .restriction-hint-button-lock {
  border-color: var(--app-blue-line);
  background: var(--app-blue-soft);
  color: var(--app-blue-strong);
}

.disc-help-popover-body .restriction-hint-button-exclusion {
  border-color: var(--app-red-line);
  background: var(--app-red-soft);
  color: var(--app-red-strong);
}

.mode-manual-goto-discs {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 10px;
  border: 1px solid var(--app-accent-surface-border);
  border-radius: 999px;
  background: var(--app-accent-surface);
  color: var(--app-blue-strong);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  transition: border-color 0.15s ease, background-color 0.15s ease;
}

.mode-manual-goto-discs:hover {
  border-color: var(--app-blue);
}

.mode-manual-goto-discs:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 1px;
}

.mode-manual-status--error {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--app-red-strong);
  font-size: 12px;
  font-weight: 600;
}
</style>
