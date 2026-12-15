<script setup lang="ts">
import { NAlert, NButton, NInput, NModal, NTag } from "naive-ui"
import EnemyTargetConfigPanel from "@/components/EnemyTargetConfigPanel.vue"
import LuminescenceParameterFields from "@/components/LuminescenceParameterFields.vue"

defineProps<{
  showLegacyTeammateResetModal: boolean
  legacyTeammateResetBusy: boolean
  cancelLegacyTeammateReset: () => void
  confirmLegacyTeammateReset: () => void
  showEmptyTeamModal: boolean
  handleEmptyTeamContinueRun: () => void
  handleEmptyTeamGoConfig: () => void
  showLuminescenceModal: boolean
  activeLuminescenceEvent: any
  luminescenceParametersValid: boolean
  optimizerIsBusy: boolean
  updateLuminescenceParameters: (patch: Record<string, unknown>) => void
  showOptimizerErrorDetail: boolean
  optimizerError: string
  showEnemyTargetModal: boolean
  effectiveTargetConfig: any
  meta: any
  currentDamageElement: string | null
  activeLinkedBoss: any
  updateTargetConfig: (next: any) => void
  openBossFromTargetModal: () => void
  detachLinkedBossTarget: () => void
  reservationUiEnabled: boolean
  showSchemeReservationConflict: boolean
  schemeRestrictionConfirmMode: { title: string, copy: string, action: string }
  schemeReservationConflicts: any[]
  schemeReservationBusy: boolean
  schemeConflictDisc: (conflict: any) => any
  driveDiscSetName: (disc: any) => string
  driveDiscStatText: (stat: any) => string
  agentNameForId: (agentId: string) => string
  confirmSchemeReservationTransfer: () => void
  showSaveLoadoutModal: boolean
  saveLoadoutTitle: string
  saveLoadoutBusy: boolean
  loadoutNameDraft: string
  saveLoadoutSummaryText: string
  saveLoadoutMissingSlots: number[]
  saveLoadoutError: string
  saveLoadoutDiscCount: number
  updateSaveLoadoutModalVisibility: (show: boolean) => void
  closeSaveLoadoutModal: () => void
  saveLoadoutFromModal: () => void
}>()

const emit = defineEmits<{
  "update:showEmptyTeamModal": [value: boolean]
  "update:showLuminescenceModal": [value: boolean]
  "update:showOptimizerErrorDetail": [value: boolean]
  "update:showEnemyTargetModal": [value: boolean]
  "update:showSchemeReservationConflict": [value: boolean]
  "update:loadoutNameDraft": [value: string]
}>()
</script>

<template>
  <!-- 旧版超过 2 名队友配置进入前的只读整理确认弹窗 -->
  <NModal
    :show="showLegacyTeammateResetModal"
    preset="card"
    title="整理旧版多队友配置"
    class="calculation-modal"
    style="width: min(480px, calc(100vw - 24px)); max-width: 480px"
    data-testid="legacy-teammate-reset-modal"
    :mask-closable="!legacyTeammateResetBusy"
    :close-on-esc="!legacyTeammateResetBusy"
    :closable="!legacyTeammateResetBusy"
    @update:show="value => { if (!value) cancelLegacyTeammateReset() }"
  >
    <p class="empty-team-modal-copy">
      当前角色的旧版配置包含超过 2 名队友。整理并进入后，将保留自身与自身音擎增益，并清空其余旧队友与环境勾选项。
    </p>
    <template #footer>
      <div class="drawer-footer calculation-modal-footer">
        <NButton data-testid="legacy-teammate-reset-cancel" :disabled="legacyTeammateResetBusy" @click="cancelLegacyTeammateReset">先返回</NButton>
        <NButton type="primary" data-testid="legacy-teammate-reset-confirm" :loading="legacyTeammateResetBusy" @click="confirmLegacyTeammateReset">整理旧配置并进入</NButton>
      </div>
    </template>
  </NModal>

  <!-- 空队单人优化确认弹窗（仅未配置任何队友及队友增益时提示一次） -->
  <NModal
    :show="showEmptyTeamModal"
    preset="card"
    title="尚未配置队友"
    class="calculation-modal"
    style="width: min(460px, calc(100vw - 24px)); max-width: 460px"
    data-testid="empty-team-confirm-modal"
    @update:show="emit('update:showEmptyTeamModal', $event)"
  >
    <p class="empty-team-modal-copy">
      当前未选择队友或队友增益，继续优化将按单人面板计算驱动盘方案。
    </p>
    <template #footer>
      <div class="drawer-footer calculation-modal-footer empty-team-footer">
        <NButton @click="emit('update:showEmptyTeamModal', false)">取消</NButton>
        <span class="toolbar">
          <NButton data-testid="empty-team-continue" @click="handleEmptyTeamContinueRun">不带队友，继续优化</NButton>
          <NButton type="primary" data-testid="empty-team-go-config" @click="handleEmptyTeamGoConfig">去配置队友</NButton>
        </span>
      </div>
    </template>
  </NModal>

  <!-- 耀变队伍评分参数独立弹窗 -->
  <NModal
    :show="showLuminescenceModal"
    preset="card"
    title="队伍评分参数"
    class="calculation-modal"
    style="width: min(500px, calc(100vw - 24px)); max-width: 500px"
    data-testid="luminescence-param-modal"
    @update:show="emit('update:showLuminescenceModal', $event)"
  >
    <div v-if="activeLuminescenceEvent" class="section-band" data-layout-surface="luminescence-params">
      <NAlert v-if="!luminescenceParametersValid" type="error" :show-icon="false">
        请先填写有效的队友初始攻击力和耀变伤害占比。
      </NAlert>
      <LuminescenceParameterFields
        :event="activeLuminescenceEvent"
        :disabled="optimizerIsBusy"
        variant="compact"
        @update="updateLuminescenceParameters"
      />
    </div>
    <template #footer>
      <div class="drawer-footer calculation-modal-footer">
        <NButton type="primary" @click="emit('update:showLuminescenceModal', false)">完成</NButton>
      </div>
    </template>
  </NModal>

  <!-- 优化错误详情弹窗（避免长报错破坏中栏固定高度） -->
  <NModal
    :show="showOptimizerErrorDetail"
    preset="card"
    title="优化失败详情"
    class="calculation-modal"
    style="width: min(500px, calc(100vw - 24px)); max-width: 500px"
    @update:show="emit('update:showOptimizerErrorDetail', $event)"
  >
    <NAlert type="error" :show-icon="false">{{ optimizerError }}</NAlert>
    <template #footer>
      <div class="drawer-footer calculation-modal-footer">
        <NButton type="primary" @click="emit('update:showOptimizerErrorDetail', false)">关闭</NButton>
      </div>
    </template>
  </NModal>

  <NModal
    :show="showEnemyTargetModal"
    preset="card"
    title="Boss / 敌方效果"
    class="calculation-modal"
    style="width: min(500px, calc(100vw - 24px)); max-width: 500px"
    data-testid="enemy-target-modal"
    @update:show="emit('update:showEnemyTargetModal', $event)"
  >
    <div class="calculation-modal-body ui-layout-scope" data-layout-surface="enemy-target">
      <EnemyTargetConfigPanel
        class="workbench-enemy-modal-panel"
        :target-config="effectiveTargetConfig"
        :meta="meta"
        :damage-element="currentDamageElement ?? undefined"
        :linked-boss="activeLinkedBoss"
        hide-header
        @update:target-config="updateTargetConfig"
        @change-boss="openBossFromTargetModal"
        @detach-boss="detachLinkedBossTarget"
      />
    </div>
    <template #footer>
      <div class="drawer-footer calculation-modal-footer">
        <NButton type="primary" @click="emit('update:showEnemyTargetModal', false)">完成</NButton>
      </div>
    </template>
  </NModal>

  <NModal
    v-if="reservationUiEnabled"
    :show="showSchemeReservationConflict"
    preset="card"
    :title="schemeRestrictionConfirmMode.title"
    class="calculation-modal"
    style="width: min(680px, calc(100vw - 24px)); max-width: 680px"
    @update:show="emit('update:showSchemeReservationConflict', $event)"
  >
    <div class="section-band">
      <NAlert type="warning" :show-icon="false">
        {{ schemeRestrictionConfirmMode.copy }}
      </NAlert>
      <div class="scheme-reservation-conflict-list">
        <div v-for="conflict in schemeReservationConflicts" :key="`${conflict.kind ?? 'reservation'}-${conflict.discId}`" class="scheme-reservation-conflict-row">
          <div>
            <strong>{{ driveDiscSetName(schemeConflictDisc(conflict)) }} · {{ schemeConflictDisc(conflict)?.partition }}号位</strong>
            <span>{{ driveDiscStatText(schemeConflictDisc(conflict)?.mainStat) }}</span>
          </div>
          <span v-if="conflict.kind === 'excluded-current'">已被{{ agentNameForId(conflict.requestedAgentId) }}主动排除</span>
          <span v-else>{{ agentNameForId(conflict.currentAgentId) }} → {{ agentNameForId(conflict.requestedAgentId) }}</span>
        </div>
      </div>
    </div>
    <template #footer>
      <div class="drawer-footer calculation-modal-footer">
        <NButton :disabled="schemeReservationBusy" @click="emit('update:showSchemeReservationConflict', false)">取消</NButton>
        <NButton type="primary" :loading="schemeReservationBusy" @click="confirmSchemeReservationTransfer">{{ schemeRestrictionConfirmMode.action }}</NButton>
      </div>
    </template>
  </NModal>

  <NModal
    :show="showSaveLoadoutModal"
    preset="card"
    :title="saveLoadoutTitle"
    class="calculation-modal"
    style="width: min(560px, calc(100vw - 24px)); max-width: 560px"
    data-testid="save-loadout-modal"
    :mask-closable="!saveLoadoutBusy"
    :close-on-esc="!saveLoadoutBusy"
    :closable="!saveLoadoutBusy"
    @update:show="updateSaveLoadoutModalVisibility"
  >
    <div class="section-band ui-layout-scope" data-layout-surface="save-loadout">
      <div class="metric" data-layout-field>
        <dt>套装名称</dt>
        <dd><NInput :value="loadoutNameDraft" clearable placeholder="输入套装名称" :disabled="saveLoadoutBusy" @update:value="emit('update:loadoutNameDraft', $event)" /></dd>
      </div>
      <div v-if="saveLoadoutSummaryText || saveLoadoutMissingSlots.length" class="save-loadout-summary">
        <NTag v-if="saveLoadoutMissingSlots.length" type="warning" size="small" round>
          缺失 {{ saveLoadoutMissingSlots.join('、') }} 号位
        </NTag>
        <span v-if="saveLoadoutSummaryText" class="save-loadout-summary-text">{{ saveLoadoutSummaryText }}</span>
      </div>
    </div>
    <NAlert
      v-if="saveLoadoutError"
      class="save-loadout-error"
      type="error"
      title="套装未保存"
      data-testid="save-loadout-error"
    >
      {{ saveLoadoutError }}
    </NAlert>
    <template #footer>
      <div class="drawer-footer calculation-modal-footer">
        <span class="modal-summary">保存后会更新驱动盘页中的套装预设</span>
        <span class="toolbar">
          <NButton data-testid="cancel-save-loadout" :disabled="saveLoadoutBusy" @click="closeSaveLoadoutModal">取消</NButton>
          <NButton
            type="primary"
            data-testid="confirm-save-loadout"
            :loading="saveLoadoutBusy"
            :disabled="saveLoadoutBusy || !saveLoadoutDiscCount"
            @click="saveLoadoutFromModal"
          >
            保存套装
          </NButton>
        </span>
      </div>
    </template>
  </NModal>
</template>

<style scoped>
.workbench-enemy-modal-panel {
  border: 0;
  box-shadow: none;
}

.workbench-enemy-modal-panel :deep(.enemy-target-config-header) {
  padding: 0 0 10px;
}

.workbench-enemy-modal-panel :deep(.enemy-target-config-body) {
  padding: 10px 0 0;
}

.empty-team-modal-copy {
  margin: 0;
  color: var(--app-text-secondary);
  font-size: 13.5px;
  line-height: 1.6;
}

.empty-team-footer {
  justify-content: space-between;
}

.save-loadout-summary {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 10px;
}

.save-loadout-summary-text {
  color: var(--app-muted);
  font-size: 12.5px;
  font-weight: 600;
}

.save-loadout-error {
  margin-top: 12px;
}

.scheme-reservation-conflict-list {
  display: grid;
  gap: 1px;
  overflow: hidden;
  border: 1px solid var(--app-border);
  border-radius: 6px;
}

.scheme-reservation-conflict-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(180px, auto);
  gap: 16px;
  align-items: center;
  padding: 10px 12px;
  background: var(--app-surface);
}

.scheme-reservation-conflict-row > div {
  display: grid;
  gap: 3px;
  min-width: 0;
}

.scheme-reservation-conflict-row span {
  color: var(--app-muted);
  font-size: 12px;
  overflow-wrap: anywhere;
}

.modal-summary {
  min-width: 0;
  color: var(--app-muted);
  font-size: 13px;
  overflow-wrap: anywhere;
}

@media (max-width: 680px) {
  .scheme-reservation-conflict-row {
    grid-template-columns: minmax(0, 1fr);
    gap: 6px;
  }
}
</style>
