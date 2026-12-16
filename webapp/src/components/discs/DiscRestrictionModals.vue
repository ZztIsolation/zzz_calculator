<script setup lang="ts">
import type { VNodeChild } from "vue"
import { NAlert, NButton, NModal, NSelect } from "naive-ui"
import ImageAvatar from "@/components/ImageAvatar.vue"
import {
  explicitExclusionIds,
  formatDiscMainStat,
  resolveAgentDisplayName,
  resolveDriveDiscIcon,
  resolveDriveDiscName,
  type RestrictionConflictMode,
} from "./discsHelpers"

const props = defineProps<{
  reservationUiEnabled: boolean
  exclusionUiEnabled: boolean
  showReservation: boolean
  reservationDisc: any | null
  reservationAgentId: string
  reservationAgentOptions: Array<{ label: string; value: string }>
  showExclusions: boolean
  exclusionDisc: any | null
  exclusionAgentIds: string[]
  exclusionAgentOptions: Array<{ label: string; value: string }>
  showConflict: boolean
  conflicts: any[]
  conflictMode: RestrictionConflictMode
  saving: boolean
  driveDiscs: any[]
  driveDiscSets: any[]
  knownAgents: any[]
  meta: any
  renderAgentOptionLabel: (option: any) => VNodeChild
}>()

const emit = defineEmits<{
  "update:showReservation": [value: boolean]
  "update:reservationAgentId": [value: string]
  "update:showExclusions": [value: boolean]
  "update:exclusionAgentIds": [value: string[]]
  "update:showConflict": [value: boolean]
  applyReservation: []
  applyExclusions: []
  convertLockedToExclusion: []
  confirmConflict: []
}>()

function discIcon(disc: any) {
  return resolveDriveDiscIcon(disc, props.driveDiscSets)
}

function discName(disc: any) {
  return resolveDriveDiscName(disc, props.driveDiscSets)
}

function mainStatText(disc: any) {
  return formatDiscMainStat(disc, props.meta)
}

function agentName(agentId: string | null | undefined) {
  return resolveAgentDisplayName(agentId, props.knownAgents)
}

function conflictDisc(conflict: any) {
  return props.driveDiscs.find((disc: any) => disc.id === conflict?.discId)
}
</script>

<template>
  <NModal
    v-if="exclusionUiEnabled"
    :show="showExclusions"
    preset="card"
    class="calculation-modal"
    title="管理排除角色"
    style="width: min(600px, calc(100vw - 16px)); max-width: 600px"
    :closable="!saving"
    :mask-closable="!saving"
    :close-on-esc="!saving"
    @update:show="value => { if (!saving) emit('update:showExclusions', value) }"
  >
    <div v-if="exclusionDisc" class="section-band calculation-modal-body">
      <div class="disc-row-identity">
        <ImageAvatar :src="discIcon(exclusionDisc)" :name="discName(exclusionDisc)" :size="46" round bare />
        <div class="disc-row-meta">
          <strong>{{ discName(exclusionDisc) }} · {{ exclusionDisc.partition }}号位</strong>
          <span>{{ mainStatText(exclusionDisc) }}</span>
        </div>
      </div>
      <NAlert v-if="exclusionDisc.reservedForAgentId" type="warning" :show-icon="false">
        此盘锁定给{{ agentName(exclusionDisc.reservedForAgentId) }}，对其他角色会自动排除，无需重复添加。已有主动排除记录会在解除锁定后恢复。
      </NAlert>
      <div v-if="!exclusionDisc.reservedForAgentId" class="metric">
        <span class="metric-title">主动排除角色</span>
        <div class="metric-value">
          <NSelect
            :value="exclusionAgentIds"
            multiple
            filterable
            clearable
            max-tag-count="responsive"
            :options="exclusionAgentOptions"
            :render-label="renderAgentOptionLabel"
            placeholder="选择下次优化要跳过此盘的角色"
            aria-label="主动排除角色"
            @update:value="(val: unknown) => emit('update:exclusionAgentIds', Array.isArray(val) ? val.map(String) : [])"
          />
        </div>
      </div>
      <div v-else-if="explicitExclusionIds(exclusionDisc).length" class="restriction-summary restriction-summary-dormant">
        <strong>解除锁定后恢复</strong>
        <span>{{ explicitExclusionIds(exclusionDisc).map(agentName).join('、') }}</span>
      </div>
    </div>
    <template #footer>
      <div class="drawer-footer calculation-modal-footer">
        <NButton :disabled="saving" @click="emit('update:showExclusions', false)">取消</NButton>
        <NButton
          v-if="exclusionDisc?.reservedForAgentId"
          type="error"
          :loading="saving"
          :disabled="saving"
          @click="emit('convertLockedToExclusion')"
        >
          解除锁定并排除
        </NButton>
        <NButton v-else type="primary" :loading="saving" :disabled="saving" @click="emit('applyExclusions')">保存排除设置</NButton>
      </div>
    </template>
  </NModal>

  <NModal
    v-if="reservationUiEnabled"
    :show="showReservation"
    preset="card"
    class="calculation-modal"
    title="设置专属角色"
    style="width: min(520px, calc(100vw - 16px)); max-width: 520px"
    :closable="!saving"
    :mask-closable="!saving"
    :close-on-esc="!saving"
    @update:show="value => { if (!saving) emit('update:showReservation', value) }"
  >
    <div v-if="reservationDisc" class="section-band calculation-modal-body">
      <div class="disc-row-identity">
        <ImageAvatar :src="discIcon(reservationDisc)" :name="discName(reservationDisc)" :size="46" round bare />
        <div class="disc-row-meta">
          <strong>{{ discName(reservationDisc) }} · {{ reservationDisc.partition }}号位</strong>
          <span>{{ mainStatText(reservationDisc) }}</span>
        </div>
      </div>
      <div class="metric">
        <span class="metric-title">专属角色</span>
        <div class="metric-value">
          <NSelect
            :value="reservationAgentId || null"
            clearable
            filterable
            :options="reservationAgentOptions"
            :render-label="renderAgentOptionLabel"
            placeholder="公共驱动盘"
            aria-label="专属角色"
            @update:value="emit('update:reservationAgentId', String($event ?? ''))"
          />
        </div>
      </div>
    </div>
    <template #footer>
      <div class="drawer-footer calculation-modal-footer">
        <NButton :disabled="saving" @click="emit('update:showReservation', false)">取消</NButton>
        <NButton type="primary" :loading="saving" :disabled="saving" @click="emit('applyReservation')">
          {{ reservationAgentId ? "应用专属" : "解除专属" }}
        </NButton>
      </div>
    </template>
  </NModal>

  <NModal
    v-if="reservationUiEnabled"
    :show="showConflict"
    preset="card"
    class="calculation-modal"
    :title="conflictMode.title"
    style="width: min(720px, calc(100vw - 16px)); max-width: 720px"
    :closable="!saving"
    :mask-closable="!saving"
    :close-on-esc="!saving"
    @update:show="value => { if (!saving) emit('update:showConflict', value) }"
  >
    <div class="section-band calculation-modal-body ui-layout-scope" data-layout-surface="reservation-conflict">
      <NAlert type="warning" :show-icon="false">
        {{ conflictMode.copy }}
      </NAlert>
      <div class="reservation-conflict-list">
        <div v-for="conflict in conflicts" :key="conflict.discId" class="reservation-conflict-row">
          <div>
            <strong>{{ discName(conflictDisc(conflict)) }} · {{ conflictDisc(conflict)?.partition }}号位</strong>
            <span>{{ mainStatText(conflictDisc(conflict)) }}</span>
          </div>
          <span>{{ agentName(conflict.currentAgentId) }} → {{ agentName(conflict.requestedAgentId) }}</span>
        </div>
      </div>
    </div>
    <template #footer>
      <div class="drawer-footer calculation-modal-footer">
        <NButton :disabled="saving" @click="emit('update:showConflict', false)">取消</NButton>
        <NButton type="primary" :loading="saving" :disabled="saving" @click="emit('confirmConflict')">{{ conflictMode.action }}</NButton>
      </div>
    </template>
  </NModal>
</template>

<style scoped>
.metric-title {
  display: block;
  margin: 0 0 5px;
  color: var(--app-muted);
  font-size: 12px;
}

.metric-value {
  margin: 0;
  font-weight: 750;
}

.disc-row-identity {
  display: flex;
  min-width: 220px;
  align-items: center;
  gap: 10px;
}

.disc-row-meta {
  min-width: 0;
}

.disc-row-meta > strong,
.disc-row-meta > span {
  display: block;
}

.disc-row-meta > strong {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.disc-row-meta > span {
  margin-top: 2px;
  color: var(--app-muted);
  font-size: 12px;
}

.restriction-summary {
  display: grid;
  min-width: 190px;
  gap: 3px;
  color: var(--app-muted);
  font-size: 12px;
  line-height: 1.4;
}

.restriction-summary span {
  overflow-wrap: anywhere;
}

.restriction-summary-dormant {
  padding: 10px;
  border-left: 3px solid var(--app-amber-line);
  background: var(--app-amber-soft);
}

.reservation-conflict-list {
  display: grid;
  gap: 1px;
  overflow: hidden;
  border: 1px solid var(--app-border);
  border-radius: 6px;
}

.reservation-conflict-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(180px, auto);
  gap: 16px;
  align-items: center;
  padding: 10px 12px;
  background: var(--app-surface);
}

.reservation-conflict-row > div {
  display: grid;
  gap: 3px;
  min-width: 0;
}

.reservation-conflict-row span {
  color: var(--app-muted);
  font-size: 12px;
  overflow-wrap: anywhere;
}

@media (max-width: 720px) {
  .reservation-conflict-row {
    grid-template-columns: minmax(0, 1fr);
    gap: 6px;
  }
}
</style>
