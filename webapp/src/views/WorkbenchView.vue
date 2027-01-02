<script setup lang="ts">
import { computed, defineAsyncComponent, inject, readonly, ref, watch } from "vue"
import { routerKey } from "vue-router"
import { NButton, useMessage } from "naive-ui"
import WorkbenchSegmentedControl from "@/components/workbench/WorkbenchSegmentedControl.vue"
import { useWorkbenchComparison } from "@/workbench/useWorkbenchComparison"
import { createSetupPanel, createOptimizerPanel, createDiscsPanel } from "@/workbench/workbenchPanels"
import { useWorkbenchSession } from "@/workbench/workbenchLifecycle"
import WorkbenchQuickModals from "@/components/workbench/WorkbenchQuickModals.vue"
import WorkbenchResultColumn from "@/components/workbench/WorkbenchResultColumn.vue"
import WorkbenchSetupColumn from "@/components/workbench/WorkbenchSetupColumn.vue"
import WorkbenchOptimizerPanel from "@/components/workbench/WorkbenchOptimizerPanel.vue"
import WorkbenchDiscsPanel from "@/components/workbench/WorkbenchDiscsPanel.vue"
import { useBuildSummary } from "@/components/workbench/useBuildSummary"
import { useSetupDialogs } from "@/components/workbench/useSetupDialogs"

const CustomPanelWorkbenchColumn = defineAsyncComponent(() => import("@/components/custom-panel/CustomPanelWorkbenchColumn.vue"))

const showBuffPicker = ref(false)
const session = useWorkbenchSession(showBuffPicker)
const comparison = useWorkbenchComparison(session)
const { defaultLoadoutName, summary } = useBuildSummary(session)
const dialogs = useSetupDialogs(session, summary, showBuffPicker)
const setupPanel = createSetupPanel(session, comparison)
const optimizerPanel = createOptimizerPanel(session, comparison)
const discsPanel = createDiscsPanel(session, comparison)

const {
  accountStore, catalogStore, buildStore, optimizerStore, workbenchMode,
  isCustomPanelMode, setWorkbenchMode,
} = session.context
const { selectedAgent, directory } = setupPanel
const { activeOutOfCombat, activeCalcResult, activeCalcError } = session
const {
  selectedDriveDiscs, equippedDiscsForCustomImport, displayedLuminescenceEvent,
  luminescenceParametersValid, updateLuminescenceParameters, importEquippedToCustomPanel,
} = session.calculation
const { canTriggerOptimization, runOptimization } = session.optimization
const { showOptimizerComparison, isLuminescenceScore, workbenchObjectiveDisplay } = comparison
const {
  selectedSkillCatalog, currentDamageElement, hasAnyTeammateConfig, effectiveTargetConfig,
  activeLinkedBoss,
} = summary
const {
  showEnemyTargetModal, cancelLegacyTeammateReset, confirmLegacyTeammateReset, openBuffPicker,
  openBossFromTargetModal, detachLinkedBossTarget, updateTargetConfig,
  legacyTeammateResetModalState,
} = dialogs

const workbenchModeOptions = [
  { label: "驱动盘配装", value: "driveDisc" },
  { label: "自定义面板", value: "customPanel" },
]
function switchWorkbenchMode(value: string) {
  if (value !== "driveDisc" && value !== "customPanel") return
  if (value === workbenchMode.value) return
  setWorkbenchMode(value)
}
const message = useMessage()
const router = inject(routerKey, null)

async function retrySave() {
  try {
    await buildStore.persist()
  } catch {
    message.error("配装仍未保存，请稍后再试。")
  }
}

function goToDiscsWarehouse() {
  if (router) {
    void router.push("/discs")
  } else if (typeof window !== "undefined") {
    window.location.href = "/discs"
  }
}

const soloConfirmedAgents = ref<Set<string>>(new Set())
const showEmptyTeamModal = ref(false)
const showLuminescenceModal = ref(false)
const showOptimizerErrorDetail = ref(false)

watch([isCustomPanelMode, session.context.buildScope], () => {
  showLuminescenceModal.value = false
  showEmptyTeamModal.value = false
  showOptimizerComparison.value = false
  showOptimizerErrorDetail.value = false
}, { flush: "sync" })

const whiteBoxContextKey = computed(() => `${String(accountStore.currentOwnerId ?? "default")}|${workbenchMode.value}|${String(buildStore.agentId ?? "")}`)
const resultColumnContext = computed(() => readonly({
  result: activeCalcResult.value,
  outOfCombat: activeOutOfCombat.value,
  error: activeCalcError.value,
  whiteBoxContextKey: whiteBoxContextKey.value,
}))

const currentSoloConfirmKey = computed(() =>
  `${accountStore.currentOwnerId || "default"}:${buildStore.agentId || "none"}`,
)

watch(hasAnyTeammateConfig, hasTeam => {
  if (!hasTeam) return
  if (soloConfirmedAgents.value.has(currentSoloConfirmKey.value)) {
    const next = new Set(soloConfirmedAgents.value)
    next.delete(currentSoloConfirmKey.value)
    soloConfirmedAgents.value = next
  }
})

function handleStartOptimizationClick() {
  if (!luminescenceParametersValid.value) {
    showLuminescenceModal.value = true
    return
  }
  if (!canTriggerOptimization.value) return
  if (!hasAnyTeammateConfig.value && !soloConfirmedAgents.value.has(currentSoloConfirmKey.value)) {
    showEmptyTeamModal.value = true
    return
  }
  void runOptimization()
}

function handleEmptyTeamGoConfig() {
  showEmptyTeamModal.value = false
  void openBuffPicker("team", "teammate")
}

function handleEmptyTeamContinueRun() {
  const next = new Set(soloConfirmedAgents.value)
  next.add(currentSoloConfirmKey.value)
  soloConfirmedAgents.value = next
  showEmptyTeamModal.value = false
  void runOptimization()
}

// 结果条的涨跌只比较同一账号、角色、模式、同一驱动盘方案下的参数调整；
// 切换角色、模式、方案来源、已有套装、优化结果第几套，或优化过程中结果刷新时只重置基准。
// 自选模式下手动换盘属于参数调整，仍显示涨跌。
const summaryContextKey = computed(() => {
  const owner = String(accountStore.currentOwnerId ?? "default")
  if (isCustomPanelMode.value) {
    return `${owner}|customPanel|${buildStore.agentId}`
  }
  const mode = buildStore.discMode
  const scheme = mode === "manual"
    ? ""
    : selectedDriveDiscs.value.map((disc: any) => disc.id).join(",")
  return `${owner}|driveDisc|${buildStore.agentId}|${mode}|${scheme}`
})

async function handleImportEquippedToCustomPanel() {
  try {
    if (await importEquippedToCustomPanel()) message.success("已填入当前穿戴面板、套装与触发设置")
  } catch (error) {
    message.error(error instanceof Error ? error.message : "读取当前配装失败")
  }
}

const luminescenceModalState = computed(() => ({
  show: showLuminescenceModal.value,
  event: displayedLuminescenceEvent.value,
  valid: luminescenceParametersValid.value,
  disabled: optimizerStore.isBusy,
}))

const optimizerErrorModalState = computed(() => ({
  show: showOptimizerErrorDetail.value,
  message: optimizerStore.error,
}))

const enemyTargetModalState = computed(() => ({
  show: showEnemyTargetModal.value,
  targetConfig: effectiveTargetConfig.value,
  meta: directory.meta,
  damageElement: currentDamageElement.value,
  linkedBoss: activeLinkedBoss.value,
}))
</script>

<template>
  <div class="workbench-page-shell" :inert="accountStore.operation === 'switch' || undefined">
    <div class="workbench-mode-bar" data-testid="workbench-mode-bar">
      <WorkbenchSegmentedControl
        class="workbench-mode-switch"
        :model-value="workbenchMode"
        :options="workbenchModeOptions"
        aria-label="工作台配装模式"
        data-testid="workbench-mode-switch"
        @update:model-value="switchWorkbenchMode"
      />
    </div>
    <p v-if="buildStore.saveState.status === 'failed'" class="workbench-inline-error" role="alert">
      配装未保存。
      <NButton size="tiny" @click="retrySave">重试</NButton>
    </p>
    <section class="workbench-grid workbench-merged-grid ui-layout-scope" data-layout-surface="workbench">
      <WorkbenchSetupColumn :panel="setupPanel" :summary="summary" :dialogs="dialogs.setup" />
      <main class="workbench-center workbench-column">
        <CustomPanelWorkbenchColumn
          v-if="isCustomPanelMode"
          :catalog="discsPanel.directory.catalog"
          :meta="directory.meta"
          :selected-agent="selectedAgent"
          :drive-disc-sets="discsPanel.directory.displayDriveDiscSets"
          :can-import-from-equipped="equippedDiscsForCustomImport.length > 0"
          :luminescence-parameters-valid="luminescenceParametersValid"
          @import-equipped="handleImportEquippedToCustomPanel"
        />
        <template v-else>
          <WorkbenchOptimizerPanel
            :panel="optimizerPanel"
            @start="handleStartOptimizationClick"
            @show-error="showOptimizerErrorDetail = true"
            @go-to-warehouse="goToDiscsWarehouse"
          />
          <WorkbenchDiscsPanel
            :panel="discsPanel"
            :loadout-name="defaultLoadoutName"
            @go-to-warehouse="goToDiscsWarehouse"
          />
        </template>
      </main>

      <WorkbenchResultColumn
        :meta="directory.meta"
        :catalog-loading="catalogStore.loading"
        :summary-context-key="summaryContextKey"
        :is-luminescence-score="isLuminescenceScore"
        :luminescence-parameters-valid="luminescenceParametersValid"
        :selected-agent="selectedAgent"
        :selected-skill-catalog="selectedSkillCatalog"
        :calculation-context="resultColumnContext"
        :objective-badges="!isCustomPanelMode && workbenchObjectiveDisplay.active ? workbenchObjectiveDisplay.panelBadges : null"
        @open-luminescence="showLuminescenceModal = true"
      />
    </section>
  </div>

  <WorkbenchQuickModals
    v-model:show-empty-team-modal="showEmptyTeamModal"
    :legacy-teammate-reset="legacyTeammateResetModalState"
    :luminescence="luminescenceModalState"
    :optimizer-error="optimizerErrorModalState"
    :enemy-target="enemyTargetModalState"
    @cancel-legacy-teammate-reset="cancelLegacyTeammateReset"
    @confirm-legacy-teammate-reset="confirmLegacyTeammateReset"
    @empty-team-continue="handleEmptyTeamContinueRun"
    @empty-team-go-config="handleEmptyTeamGoConfig"
    @update:show-luminescence-modal="showLuminescenceModal = $event"
    @update-luminescence="updateLuminescenceParameters"
    @update:show-optimizer-error="showOptimizerErrorDetail = $event"
    @update:show-enemy-target="showEnemyTargetModal = $event"
    @update-target-config="updateTargetConfig"
    @change-boss="openBossFromTargetModal"
    @detach-boss="detachLinkedBossTarget"
  />
</template>

<style scoped src="../styles/workbench-view.css"></style>
