<script setup lang="ts">
import type { VNodeChild } from "vue"
import { NAlert, NButton, NInput, NModal, NSelect, NTag } from "naive-ui"
import DriveDiscPickerModal from "@/components/DriveDiscPickerModal.vue"
import DriveDiscSlotCard from "@/components/DriveDiscSlotCard.vue"
import type { LoadoutDiscRow } from "./discsHelpers"

defineProps<{
  show: boolean
  draft: any
  isNew: boolean
  saving: boolean
  saveError: string
  editorRows: LoadoutDiscRow[]
  missingSlots: number[]
  showDiscPicker: boolean
  activeDiscSlot: number
  reservationUiEnabled: boolean
  exclusionUiEnabled: boolean
  agentOptions: Array<{ label: string; value: string }>
  driveDiscs: any[]
  driveDiscSets: any[]
  knownAgents: any[]
  meta: any
  discOptionsForSlot: (slot: number) => Array<{ label: string; value: string }>
  renderAgentOptionLabel: (option: any) => VNodeChild
}>()

const emit = defineEmits<{
  "update:show": [value: boolean]
  "update:showDiscPicker": [value: boolean]
  openDiscPicker: [slot: number]
  selectDisc: [disc: any]
  clearDiscSlot: []
  cancel: []
  save: []
  requestDelete: [loadoutId: string]
}>()
</script>

<template>
  <NModal
    :show="show"
    preset="card"
    class="calculation-modal"
    title="编辑套装预设"
    :mask-closable="!saving"
    :close-on-esc="!saving"
    :closable="!saving"
    :style="reservationUiEnabled ? 'width: min(1120px, calc(100vw - 16px)); max-width: 1120px' : 'width: min(880px, calc(100vw - 16px)); max-width: 880px'"
    @update:show="emit('update:show', $event)"
  >
    <div class="section-band calculation-modal-body ui-layout-scope" data-layout-surface="loadout-editor">
      <div v-if="reservationUiEnabled" class="loadout-editor-slot-grid">
        <DriveDiscSlotCard
          v-for="row in editorRows"
          :key="row.slot"
          :slot="row.slot"
          :disc="row.disc"
          :drive-disc-sets="driveDiscSets"
          :meta="meta"
          :agents="knownAgents"
          :target-agent-id="draft.agentId"
          :missing-reference="row.missingReference"
          empty-hint="点击选择当前号位驱动盘"
          :interactive="!saving"
          show-sequence
          show-reservation
          :show-exclusion="exclusionUiEnabled"
          @select="emit('openDiscPicker', $event)"
        />
      </div>
      <div class="metric-grid ui-field-grid">
        <div class="metric" data-layout-field>
          <span class="metric-title">名称</span>
          <div class="metric-value">
            <NInput v-model:value="draft.name" aria-label="套装预设名称" :disabled="saving" />
          </div>
        </div>
        <div class="metric" data-layout-field>
          <span class="metric-title">角色</span>
          <div class="metric-value">
            <NSelect
              v-model:value="draft.agentId"
              :options="agentOptions"
              :render-label="renderAgentOptionLabel"
              aria-label="套装预设角色"
              filterable
              :disabled="saving"
            />
          </div>
        </div>
      </div>
      <div v-if="!reservationUiEnabled" class="metric-grid ui-field-grid">
        <div v-for="slot in [1, 2, 3, 4, 5, 6]" :key="slot" class="metric" data-layout-field>
          <span class="metric-title">{{ slot }}号位</span>
          <div class="metric-value">
            <NSelect
              v-model:value="draft.driveDiscIdsBySlot[String(slot)]"
              clearable
              filterable
              :options="discOptionsForSlot(slot)"
              :aria-label="`${slot}号位驱动盘`"
              :disabled="saving"
            />
          </div>
        </div>
      </div>
      <div class="chip-row">
        <NTag :type="missingSlots.length ? 'warning' : 'success'" round>
          {{ missingSlots.length ? `缺失 ${missingSlots.join('、')} 号位` : '六槽完整' }}
        </NTag>
      </div>
      <NAlert v-if="saveError" type="error" title="套装预设未保存" data-testid="loadout-save-error">
        {{ saveError }}
      </NAlert>
    </div>
    <template #footer>
      <div class="drawer-footer calculation-modal-footer">
        <NButton :disabled="saving" @click="emit('cancel')">取消</NButton>
        <NButton
          v-if="draft.id && (!reservationUiEnabled || !isNew)"
          type="error"
          :disabled="saving"
          @click="emit('requestDelete', draft.id)"
        >
          删除
        </NButton>
        <NButton type="primary" :loading="saving" :disabled="saving" @click="emit('save')">保存</NButton>
      </div>
    </template>
  </NModal>

  <DriveDiscPickerModal
    v-if="reservationUiEnabled && !saving"
    :show="showDiscPicker"
    :slot="activeDiscSlot"
    :discs="driveDiscs"
    :selected-id="draft.driveDiscIdsBySlot?.[String(activeDiscSlot)] ?? ''"
    :drive-disc-sets="driveDiscSets"
    :meta="meta"
    :agents="knownAgents"
    :target-agent-id="draft.agentId"
    surface="loadout-drive-disc-picker"
    inventory-in-new-tab
    clear-label="清空此槽位"
    show-reservation
    :show-exclusion="exclusionUiEnabled"
    @update:show="emit('update:showDiscPicker', $event)"
    @select="emit('selectDisc', $event)"
    @clear="emit('clearDiscSlot')"
  />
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

.loadout-editor-slot-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  min-width: 0;
  gap: 10px;
}

@media (max-width: 680px) {
  .loadout-editor-slot-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
