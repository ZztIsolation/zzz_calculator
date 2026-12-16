<script setup lang="ts">
import { computed } from "vue"
import { NAlert, NButton, NInput, NModal, NTag } from "naive-ui"

const props = defineProps<{
  show: boolean
  name: string
  title: string
  busy: boolean
  summaryText: string
  missingSlots: number[]
  error: string
  discCount: number
}>()

const emit = defineEmits<{
  "update:show": [value: boolean]
  "update:name": [value: string]
  save: []
  cancel: []
}>()

const saveLoadoutBusy = computed(() => props.busy)
const saveLoadoutDiscCount = computed(() => props.discCount)

function closeSaveLoadoutModal() {
  if (saveLoadoutBusy.value) return
  emit("cancel")
  emit("update:show", false)
}

function handleUpdateShow(visible: boolean) {
  if (saveLoadoutBusy.value) return
  if (!visible) {
    closeSaveLoadoutModal()
    return
  }
  emit("update:show", true)
}
</script>

<template>
  <NModal
    :show="show"
    preset="card"
    :title="title"
    class="calculation-modal"
    style="width: min(560px, calc(100vw - 24px)); max-width: 560px"
    data-testid="save-loadout-modal"
    :mask-closable="!saveLoadoutBusy"
    :close-on-esc="!saveLoadoutBusy"
    :closable="!saveLoadoutBusy"
    @update:show="handleUpdateShow"
  >
    <div class="section-band ui-layout-scope" data-layout-surface="save-loadout">
      <div class="metric" data-layout-field>
        <dt>套装名称</dt>
        <dd>
          <NInput
            :value="name"
            clearable
            placeholder="输入套装名称"
            :disabled="saveLoadoutBusy"
            @update:value="emit('update:name', $event ?? '')"
          />
        </dd>
      </div>
      <div v-if="summaryText || missingSlots.length" class="save-loadout-summary">
        <NTag v-if="missingSlots.length" type="warning" size="small" round>
          缺失 {{ missingSlots.join('、') }} 号位
        </NTag>
        <span v-if="summaryText" class="save-loadout-summary-text">{{ summaryText }}</span>
      </div>
    </div>
    <NAlert
      v-if="error"
      class="save-loadout-error"
      type="error"
      title="套装未保存"
      data-testid="save-loadout-error"
    >
      {{ error }}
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
            @click="emit('save')"
          >
            保存套装
          </NButton>
        </span>
      </div>
    </template>
  </NModal>
</template>

<style scoped>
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

.modal-summary {
  min-width: 0;
  color: var(--app-muted);
  font-size: 13px;
  overflow-wrap: anywhere;
}
</style>
