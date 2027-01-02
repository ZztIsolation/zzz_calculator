<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue"
import { NButton, NModal } from "naive-ui"
import EnemyTargetConfigPanel from "@/components/EnemyTargetConfigPanel.vue"
import { isLuminescenceSettlement } from "@core/luminescence.js"
import CalculationModeBar from "@/components/workbench/calculation/CalculationModeBar.vue"
import CustomRotationWorkbenchPanel from "@/components/workbench/calculation/CustomRotationWorkbenchPanel.vue"
import NonCustomCalculationPanel from "@/components/workbench/calculation/NonCustomCalculationPanel.vue"
import type { ReleaseContext } from "@/components/workbench/calculation/calculationConfigHelpers"
import { useCalculationDraft } from "@/components/workbench/calculation/useCalculationDraft"

const props = defineProps<{
  show: boolean
  damageConfig: any
  skillCatalog: any
  skillLevels: Record<string, any>
  meta: any
  agent?: any
  cinemaLevel?: number
  potentialLevel?: number
  combatEffects?: readonly any[]
  releaseContext?: ReleaseContext
  sourceSnapshotProvider?: (agentId: string) => any
  targetConfig?: any
  linkedBoss?: any | null
  damageElement?: string
  saveHandler?: (payload: { damageConfig: any, targetConfig?: any, detachBoss?: boolean }) => Promise<void> | void
}>()

const emit = defineEmits<{
  "update:show": [value: boolean]
  save: [value: any]
  "change-boss": []
}>()

const sessionNonce = ref(0)
const calcModalBodyRef = ref<HTMLElement | null>(null)
const calcOverlayPortalRef = ref<HTMLElement | null>(null)
const modalBodyWidth = ref(1180)
const viewportHeight = ref(typeof window !== "undefined" ? window.innerHeight : 900)
let bodyResizeObserver: ResizeObserver | null = null

const canSideBySide = computed(() => modalBodyWidth.value >= 1012 && viewportHeight.value > 620)

const state = useCalculationDraft({
  show: () => props.show,
  damageConfig: () => props.damageConfig,
  skillCatalog: () => props.skillCatalog,
  skillLevels: () => props.skillLevels,
  meta: () => props.meta,
  agent: () => props.agent,
  cinemaLevel: () => props.cinemaLevel ?? 0,
  potentialLevel: () => props.potentialLevel ?? 0,
  combatEffects: () => props.combatEffects ?? [],
  releaseContext: () => props.releaseContext,
  sourceSnapshotProvider: () => props.sourceSnapshotProvider,
  targetConfig: () => props.targetConfig,
  linkedBoss: () => props.linkedBoss ?? null,
  saveHandler: () => props.saveHandler,
  onSaveEmit: damageConfig => emit("save", damageConfig),
  onCloseEmit: () => emit("update:show", false),
  onChangeBossEmit: () => emit("change-boss"),
})

function updateViewportMetrics() {
  if (typeof window !== "undefined") {
    viewportHeight.value = window.innerHeight
  }
  const el = calcModalBodyRef.value
  if (el) {
    const measured = Math.round(el.clientWidth || el.offsetWidth)
    if (measured > 0) {
      modalBodyWidth.value = measured
    }
  }
}

function teardownLayoutObservers() {
  if (bodyResizeObserver) {
    bodyResizeObserver.disconnect()
    bodyResizeObserver = null
  }
  if (typeof window !== "undefined") {
    window.removeEventListener("resize", updateViewportMetrics)
  }
}

function setupLayoutObservers() {
  teardownLayoutObservers()
  updateViewportMetrics()
  if (typeof window !== "undefined") {
    window.addEventListener("resize", updateViewportMetrics)
    if (typeof ResizeObserver !== "undefined" && calcModalBodyRef.value) {
      bodyResizeObserver = new ResizeObserver(() => updateViewportMetrics())
      bodyResizeObserver.observe(calcModalBodyRef.value)
    }
  }
}

watch(calcModalBodyRef, el => {
  if (el && props.show) {
    setupLayoutObservers()
  }
}, { flush: "post" })

watch(() => props.show, (value, wasVisible) => {
  if (value) {
    sessionNonce.value += 1
    state.resetDraftOnOpen()
    void nextTick(() => setupLayoutObservers())
  } else if (wasVisible) {
    state.cleanupDraftOnClose()
    teardownLayoutObservers()
  }
}, { immediate: true })

watch([() => props.agent?.id, () => props.cinemaLevel, () => props.damageConfig], ([nextId], [prevId]) => {
  if (props.show && nextId && (nextId !== prevId || !state.hasDraftChanges.value) && !state.hasDraftChanges.value) {
    state.resetDraftOnOpen()
  }
})

onBeforeUnmount(() => {
  teardownLayoutObservers()
})

function close() {
  if (state.saving.value) return
  emit("update:show", false)
}

const saveDisabled = computed(() =>
  state.hasEmptyCustomDraft.value
  || state.turbulenceWarnings.value.length > 0
  || (isLuminescenceSettlement(state.selectedEvent.value) && state.eventWarnings.value.length > 0),
)
</script>

<template>
  <NModal
    :show="show"
    preset="card"
    title="配置技能循环与目标"
    :mask-closable="!state.saving.value"
    :close-on-esc="!state.saving.value"
    :closable="!state.saving.value"
    class="calculation-modal calculation-modal--list calculation-config-modal"
    style="width: min(1220px, calc(100vw - 24px)); max-width: 1220px"
    @update:show="value => { if (!state.saving.value) emit('update:show', value) }"
  >
    <div ref="calcModalBodyRef" :inert="state.saving.value || undefined" class="calculation-modal-body calc-modal-body ui-layout-scope" data-layout-surface="calculation-config">
      <p v-if="state.saveError.value" class="calculation-save-error" role="alert">{{ state.saveError.value }}</p>
      <div v-if="state.hasInlineTargetConfig.value" class="calculation-target-inline" data-testid="calculation-inline-target">
        <div class="calculation-target-editor-panel" data-testid="calculation-target-editor">
          <EnemyTargetConfigPanel
            :target-config="state.resolvedDraftTarget.value"
            :meta="meta"
            :damage-element="damageElement"
            :linked-boss="state.effectiveLinkedBoss.value"
            inline-label="敌方目标"
            hide-header
            compact-row
            @update:target-config="state.draftTargetConfig.value = $event"
            @change-boss="state.handleChangeBossRequest"
            @detach-boss="state.detachBossInDraft"
          />
        </div>
      </div>

      <CalculationModeBar
        :model-value="state.draft.value.mode"
        :options="state.calculationModeOptions.value"
        @select="state.applyMode"
      />

      <div v-if="state.pendingConfirmAction.value === 'overwriteCustom'" class="calc-confirm-banner" role="alert" data-testid="calc-confirm-overwrite-custom">
        <span>本次弹窗内已有自定义循环草稿，复制默认方案将覆盖它。</span>
        <span class="calc-confirm-actions">
          <NButton size="tiny" type="primary" data-testid="calc-confirm-overwrite-yes" @click="state.confirmOverwriteCustomFromDefault">覆盖并复制</NButton>
          <NButton size="tiny" secondary data-testid="calc-confirm-overwrite-resume" @click="state.resumeExistingCustomDraft">保留原草稿</NButton>
          <NButton size="tiny" quaternary @click="state.pendingConfirmAction.value = ''">取消</NButton>
        </span>
      </div>

      <div v-else-if="state.pendingConfirmAction.value === 'changeBoss'" class="calc-confirm-banner" role="alert" data-testid="calc-confirm-change-boss">
        <span>当前配置有未保存修改，前往更换 Boss 将放弃本次修改。</span>
        <span class="calc-confirm-actions">
          <NButton size="tiny" type="primary" data-testid="calc-confirm-change-boss-yes" @click="state.confirmChangeBoss">放弃并更换 Boss</NButton>
          <NButton size="tiny" quaternary @click="state.pendingConfirmAction.value = ''">留在此处</NButton>
        </span>
      </div>

      <div v-else-if="state.pendingConfirmAction.value === 'switchLuminescence'" class="calc-confirm-banner" role="alert" data-testid="calc-confirm-switch-luminescence">
        <span>耀变评分仅支持单独计算，切换后将只保留当前项（原自定义循环已暂存备份）。</span>
        <span class="calc-confirm-actions">
          <NButton size="tiny" type="primary" data-testid="calc-confirm-luminescence-yes" @click="state.applySwitchLuminescence">确认切换</NButton>
          <NButton size="tiny" quaternary @click="state.pendingConfirmAction.value = ''">取消</NButton>
        </span>
      </div>

      <CustomRotationWorkbenchPanel
        v-if="state.isCustomRotationWorkbench.value"
        :events="state.draft.value.events ?? []"
        :selected-event="state.selectedEvent.value"
        :last-added-event="state.lastAddedEvent.value"
        :session-nonce="sessionNonce"
        :fork-notice-visible="state.forkNoticeVisible.value"
        :can-side-by-side="canSideBySide"
        :custom-add-skill-label="state.customAddSkillLabel.value"
        :custom-anomaly-add-options="state.customAnomalyAddOptions.value"
        :primary-skill-event-kind="state.primarySkillEventKind.value"
        :overlay-portal-target="calcOverlayPortalRef"
        :agent="agent"
        :meta="meta"
        :skill-catalog="skillCatalog"
        :skill-levels="skillLevels"
        :cinema-level="cinemaLevel"
        :combat-effects="combatEffects"
        :release-context="releaseContext"
        :release-snapshot-error="state.releaseSnapshotError.value"
        @select-event="state.selectEvent"
        @add-skill="(payload, afterId) => state.addSkillFromCatalog(payload, afterId)"
        @add-anomaly="(settlementType, afterId) => state.addAnomalyBySettlement(settlementType, afterId)"
        @add-preset="(groupId, afterId) => state.addPresetSkillGroup(groupId, afterId)"
        @add-event="(kind, afterId) => state.addEvent(kind, afterId)"
        @step-count="(event, delta) => state.stepEventCount(event, delta)"
        @set-count="(event, value) => state.setEventCountById(event, value)"
        @toggle-stun="state.toggleEventStun"
        @set-all-stunned="state.setAllEventsStunned"
        @move-event="(id, delta) => state.moveEvent(id, delta)"
        @duplicate-event="state.duplicateEvent"
        @remove-event="state.removeEvent"
        @apply-skill="state.applySkill"
        @update-event="(patch, opts) => state.updateSelectedEvent(patch, opts)"
        @update-count="state.updateSelectedEventCount"
        @update-settlement-type="state.updateAnomalySettlementType"
        @update-skill-group="state.updateSelectedSkillGroup"
        @update-turbulence-effect="state.updateTurbulenceEffect"
        @update-release-source-agent="state.updateReleaseSourceAgent"
        @update-release-profile="state.updateReleaseProfile"
        @refresh-release-snapshot="state.refreshReleaseSourceSnapshot"
        @update-disorder-effect="state.updateDisorderEffect"
        @update-disorder-type="state.updateDisorderType"
        @update-polarized-ratio="state.updatePolarizedRatioPct"
        @update-polarized-skill="state.updatePolarizedDisorderSkill"
        @update-additional-proficiency="state.updateAdditionalProficiencyMultiplierPct"
        @update-elapsed-seconds="state.updateElapsedSeconds"
      />

      <NonCustomCalculationPanel
        v-else
        :mode="state.draft.value.mode"
        :events="state.draft.value.events ?? []"
        :selected-event="state.selectedEvent.value"
        :is-admin-default-mode="state.isAdminDefaultMode.value"
        :is-single-skill-catalog-mode="state.isSingleSkillCatalogMode.value"
        :admin-calculation-config="state.adminCalculationConfig.value"
        :rotation-overview="state.rotationOverview.value"
        :selected-default-has-extra-detail="state.selectedDefaultHasExtraDetail.value"
        :agent="agent"
        :meta="meta"
        :skill-catalog="skillCatalog"
        :skill-levels="skillLevels"
        :cinema-level="cinemaLevel"
        :combat-effects="combatEffects"
        :release-context="releaseContext"
        :release-snapshot-error="state.releaseSnapshotError.value"
        @fork-default="state.forkDefaultToCustom"
        @select-event="state.selectEvent"
        @apply-skill="state.applySkill"
        @update-event="(patch, opts) => state.updateSelectedEvent(patch, opts)"
        @update-count="state.updateSelectedEventCount"
        @update-settlement-type="state.updateAnomalySettlementType"
        @update-skill-group="state.updateSelectedSkillGroup"
        @update-turbulence-effect="state.updateTurbulenceEffect"
        @update-release-source-agent="state.updateReleaseSourceAgent"
        @update-release-profile="state.updateReleaseProfile"
        @refresh-release-snapshot="state.refreshReleaseSourceSnapshot"
        @update-disorder-effect="state.updateDisorderEffect"
        @update-disorder-type="state.updateDisorderType"
        @update-polarized-ratio="state.updatePolarizedRatioPct"
        @update-polarized-skill="state.updatePolarizedDisorderSkill"
        @update-additional-proficiency="state.updateAdditionalProficiencyMultiplierPct"
        @update-elapsed-seconds="state.updateElapsedSeconds"
      />
    </div>

    <!-- NModal 焦点树内部浮层挂点：供 CustomRotationWorkbenchPanel 内部浮层菜单 Teleport 使用 -->
    <div ref="calcOverlayPortalRef" class="calc-overlay-portal" />

    <template #footer>
      <div class="drawer-footer calculation-modal-footer">
        <span v-if="state.hasEmptyCustomDraft.value" class="calc-footer-alert" role="alert">请至少添加 1 项事件后再保存</span>
        <span v-else-if="state.turbulenceWarnings.value.length" class="calc-footer-alert" role="alert">{{ state.turbulenceWarnings.value.join(" ") }}</span>
        <span class="muted">事件 {{ state.draft.value.events?.length ?? 0 }} 项 · {{ state.hasDraftChanges.value ? '有未保存修改，保存后生效' : '保存前不会改动当前方案' }}</span>
        <span class="calc-footer-actions">
          <NButton :disabled="state.saving.value" @click="close">取消</NButton>
          <NButton type="primary" :loading="state.saving.value" :disabled="saveDisabled" @click="state.save">保存配置</NButton>
        </span>
      </div>
    </template>
  </NModal>
</template>

<style scoped>
.calc-modal-body {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 0;
  min-width: 0;
  gap: 8px;
}

.calculation-save-error {
  margin: 0;
  padding: 8px 11px;
  border: 1px solid var(--app-red-line);
  border-radius: 8px;
  background: var(--app-red-soft);
  color: var(--app-red-strong);
  font-size: 12.5px;
  font-weight: 650;
  flex-shrink: 0;
}

.calculation-target-inline {
  flex-shrink: 0;
  border: 1px solid var(--app-border);
  border-radius: 10px;
  background: var(--app-panel-muted);
  overflow: hidden;
}

.calculation-target-editor-panel {
  padding: 6px 12px;
  background: var(--app-panel-muted);
}

.calc-confirm-banner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  flex-shrink: 0;
  padding: 7px 12px;
  border: 1px solid var(--app-amber-line);
  border-radius: 9px;
  background: var(--app-amber-soft);
  color: var(--app-amber-strong);
  font-size: 12px;
  font-weight: 650;
}

.calc-confirm-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.calc-overlay-portal {
  position: relative;
  z-index: 2600;
}

.calc-footer-alert {
  color: var(--app-red-strong);
  font-size: 12.5px;
  font-weight: 650;
}

.calc-footer-actions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin-left: auto;
}

@media (max-width: 860px), (max-height: 620px) {
  .calculation-modal-body.calc-modal-body {
    overflow-y: auto;
    overflow-x: hidden;
    overscroll-behavior: contain;
  }
}
</style>

<style>
.calculation-modal.calculation-config-modal.n-card {
  height: min(880px, calc(100vh - 32px));
  height: min(880px, calc(100dvh - 32px));
}
</style>
