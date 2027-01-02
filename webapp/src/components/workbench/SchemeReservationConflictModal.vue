<script setup lang="ts">
import { NAlert, NButton, NModal } from "naive-ui"

export interface SchemeRestrictionConfirmMode {
  title: string
  copy: string
  action: string
}

defineProps<{
  enabled: boolean
  show: boolean
  mode: SchemeRestrictionConfirmMode
  conflicts: readonly any[]
  busy: boolean
  resolveDisc: (conflict: any) => any
  formatSetName: (disc: any) => string
  formatMainStat: (stat: any) => string
  formatAgentName: (agentId: string) => string
}>()

const emit = defineEmits<{
  "update:show": [value: boolean]
  confirm: []
}>()
</script>

<template>
  <NModal
    v-if="enabled"
    :show="show"
    preset="card"
    :title="mode.title"
    :closable="!busy"
    :mask-closable="!busy"
    :close-on-esc="!busy"
    class="calculation-modal"
    style="width: min(680px, calc(100vw - 24px)); max-width: 680px"
    @update:show="value => { if (!busy) emit('update:show', value) }"
  >
    <div class="section-band ui-layout-scope" data-layout-surface="reservation-conflict">
      <NAlert type="warning" :show-icon="false">
        {{ mode.copy }}
      </NAlert>
      <div class="scheme-reservation-conflict-list">
        <div
          v-for="conflict in conflicts"
          :key="`${conflict.kind ?? 'reservation'}-${conflict.discId}`"
          class="scheme-reservation-conflict-row"
        >
          <div>
            <strong>{{ formatSetName(resolveDisc(conflict)) }} · {{ resolveDisc(conflict)?.partition }}号位</strong>
            <span>{{ formatMainStat(resolveDisc(conflict)?.mainStat) }}</span>
          </div>
          <span v-if="conflict.kind === 'excluded-current'">已被{{ formatAgentName(conflict.requestedAgentId) }}主动排除</span>
          <span v-else>{{ formatAgentName(conflict.currentAgentId) }} → {{ formatAgentName(conflict.requestedAgentId) }}</span>
        </div>
      </div>
    </div>
    <template #footer>
      <div class="drawer-footer calculation-modal-footer">
        <NButton :disabled="busy" @click="emit('update:show', false)">取消</NButton>
        <NButton type="primary" :loading="busy" @click="emit('confirm')">{{ mode.action }}</NButton>
      </div>
    </template>
  </NModal>
</template>

<style scoped>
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

@media (max-width: 680px) {
  .scheme-reservation-conflict-row {
    grid-template-columns: minmax(0, 1fr);
    gap: 6px;
  }
}
</style>
