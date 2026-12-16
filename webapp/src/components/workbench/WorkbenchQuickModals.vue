<script setup lang="ts">
import { NAlert, NButton, NModal } from "naive-ui"
import EnemyTargetConfigPanel from "@/components/EnemyTargetConfigPanel.vue"
import LuminescenceParameterFields from "@/components/LuminescenceParameterFields.vue"

export interface LegacyTeammateResetModalState {
  show: boolean
  busy: boolean
}

export interface LuminescenceModalState {
  show: boolean
  event: any
  valid: boolean
  disabled: boolean
}

export interface OptimizerErrorModalState {
  show: boolean
  message: string
}

export interface EnemyTargetModalState {
  show: boolean
  targetConfig: any
  meta: any
  damageElement: string | null
  linkedBoss: any
}

defineProps<{
  legacyTeammateReset: LegacyTeammateResetModalState
  showEmptyTeamModal: boolean
  luminescence: LuminescenceModalState
  optimizerError: OptimizerErrorModalState
  enemyTarget: EnemyTargetModalState
}>()

const emit = defineEmits<{
  cancelLegacyTeammateReset: []
  confirmLegacyTeammateReset: []
  "update:showEmptyTeamModal": [value: boolean]
  emptyTeamContinue: []
  emptyTeamGoConfig: []
  "update:showLuminescenceModal": [value: boolean]
  updateLuminescence: [patch: Record<string, unknown>]
  "update:showOptimizerError": [value: boolean]
  "update:showEnemyTarget": [value: boolean]
  updateTargetConfig: [next: any]
  changeBoss: []
  detachBoss: []
}>()

function updateLuminescenceParameters(patch: Record<string, unknown>) {
  emit("updateLuminescence", patch)
}
</script>

<template>
  <!-- 旧版超过 2 名队友配置进入前的只读整理确认弹窗 -->
  <NModal
    :show="legacyTeammateReset.show"
    preset="card"
    title="整理旧版多队友配置"
    class="calculation-modal"
    style="width: min(480px, calc(100vw - 24px)); max-width: 480px"
    data-testid="legacy-teammate-reset-modal"
    :mask-closable="!legacyTeammateReset.busy"
    :close-on-esc="!legacyTeammateReset.busy"
    :closable="!legacyTeammateReset.busy"
    @update:show="value => { if (!value) emit('cancelLegacyTeammateReset') }"
  >
    <p class="empty-team-modal-copy">
      当前角色的旧版配置包含超过 2 名队友。整理并进入后，将保留自身与自身音擎增益，并清空其余旧队友与环境勾选项。
    </p>
    <template #footer>
      <div class="drawer-footer calculation-modal-footer">
        <NButton
          data-testid="legacy-teammate-reset-cancel"
          :disabled="legacyTeammateReset.busy"
          @click="emit('cancelLegacyTeammateReset')"
        >
          先返回
        </NButton>
        <NButton
          type="primary"
          data-testid="legacy-teammate-reset-confirm"
          :loading="legacyTeammateReset.busy"
          @click="emit('confirmLegacyTeammateReset')"
        >
          整理旧配置并进入
        </NButton>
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
          <NButton data-testid="empty-team-continue" @click="emit('emptyTeamContinue')">不带队友，继续优化</NButton>
          <NButton type="primary" data-testid="empty-team-go-config" @click="emit('emptyTeamGoConfig')">去配置队友</NButton>
        </span>
      </div>
    </template>
  </NModal>

  <!-- 耀变队伍评分参数独立弹窗 -->
  <NModal
    :show="luminescence.show"
    preset="card"
    title="队伍评分参数"
    class="calculation-modal"
    style="width: min(500px, calc(100vw - 24px)); max-width: 500px"
    data-testid="luminescence-param-modal"
    @update:show="emit('update:showLuminescenceModal', $event)"
  >
    <div v-if="luminescence.event" class="section-band" data-layout-surface="luminescence-params">
      <NAlert v-if="!luminescence.valid" type="error" :show-icon="false">
        请先填写有效的队友初始攻击力和耀变伤害占比。
      </NAlert>
      <LuminescenceParameterFields
        :event="luminescence.event"
        :disabled="luminescence.disabled"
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
    :show="optimizerError.show"
    preset="card"
    title="优化失败详情"
    class="calculation-modal"
    style="width: min(500px, calc(100vw - 24px)); max-width: 500px"
    @update:show="emit('update:showOptimizerError', $event)"
  >
    <NAlert type="error" :show-icon="false">{{ optimizerError.message }}</NAlert>
    <template #footer>
      <div class="drawer-footer calculation-modal-footer">
        <NButton type="primary" @click="emit('update:showOptimizerError', false)">关闭</NButton>
      </div>
    </template>
  </NModal>

  <NModal
    :show="enemyTarget.show"
    preset="card"
    title="Boss / 敌方效果"
    class="calculation-modal"
    style="width: min(500px, calc(100vw - 24px)); max-width: 500px"
    data-testid="enemy-target-modal"
    @update:show="emit('update:showEnemyTarget', $event)"
  >
    <div class="calculation-modal-body ui-layout-scope" data-layout-surface="enemy-target">
      <EnemyTargetConfigPanel
        class="workbench-enemy-modal-panel"
        :target-config="enemyTarget.targetConfig"
        :meta="enemyTarget.meta"
        :damage-element="enemyTarget.damageElement ?? undefined"
        :linked-boss="enemyTarget.linkedBoss"
        hide-header
        @update:target-config="emit('updateTargetConfig', $event)"
        @change-boss="emit('changeBoss')"
        @detach-boss="emit('detachBoss')"
      />
    </div>
    <template #footer>
      <div class="drawer-footer calculation-modal-footer">
        <NButton type="primary" @click="emit('update:showEnemyTarget', false)">完成</NButton>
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
</style>
