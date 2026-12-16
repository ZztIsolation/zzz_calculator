<script setup lang="ts">
import type { VNodeChild } from "vue"
import { NButton, NCheckbox, NInputNumber, NModal, NSelect, NTag } from "naive-ui"
import {
  formattedSubStatValue,
  ROLL_COUNT_OPTIONS,
  SUB_STAT_LABELS,
  subStatValueFor,
  type SelectOption,
} from "./discsHelpers"

const props = defineProps<{
  show: boolean
  isEditing: boolean
  draft: any
  saving: boolean
  setOptions: SelectOption[]
  mainStatOptions: Array<{ label: string; value: string }>
  allowedSubStatKeys: string[]
  subStatSteps: Record<string, number>
  validationMessage: string
  reservationUiEnabled: boolean
  renderSetOptionLabel: (option: any) => VNodeChild
}>()

const emit = defineEmits<{
  "update:show": [value: boolean]
  save: []
  requestDelete: []
}>()

function subStatOptionsForRow(index: number) {
  const current = String(props.draft.subStats?.[index]?.stat ?? "")
  const selectedElsewhere = new Set((props.draft.subStats ?? [])
    .filter((_: any, itemIndex: number) => itemIndex !== index)
    .map((item: any) => String(item?.stat ?? ""))
    .filter(Boolean))
  const mainStat = String(props.draft.mainStat?.stat ?? "")
  return props.allowedSubStatKeys
    .filter(stat => stat === current || (!selectedElsewhere.has(stat) && stat !== mainStat))
    .map(stat => ({ label: SUB_STAT_LABELS[stat], value: stat }))
}

function updateSubStatType(index: number, stat: string) {
  const item = props.draft.subStats[index]
  const rolls = Number(item?.rolls)
  item.stat = stat
  item.rolls = Number.isInteger(rolls) && rolls >= 1 && rolls <= 6 ? rolls : 1
  item.value = subStatValueFor(stat, item.rolls, props.subStatSteps)
}

function updateSubStatRolls(index: number, rolls: number | string) {
  const item = props.draft.subStats[index]
  item.rolls = Number(rolls)
  item.value = subStatValueFor(String(item?.stat ?? ""), item.rolls, props.subStatSteps)
}

function formatRowValue(item: any) {
  return formattedSubStatValue(item, props.subStatSteps)
}
</script>

<template>
  <NModal
    :show="show"
    preset="card"
    class="calculation-modal"
    :title="isEditing ? '编辑驱动盘' : '新增驱动盘'"
    style="width: min(920px, calc(100vw - 16px)); max-width: 920px"
    :closable="!saving"
    :mask-closable="!saving"
    :close-on-esc="!saving"
    @update:show="value => { if (!saving) emit('update:show', value) }"
  >
    <div class="section-band calculation-modal-body ui-layout-scope" data-layout-surface="drive-disc-editor">
      <div class="metric-grid ui-field-grid">
        <div class="metric" data-layout-field>
          <span class="metric-title">套装</span>
          <div class="metric-value">
            <NSelect
              v-model:value="draft.setId"
              :options="setOptions"
              :render-label="renderSetOptionLabel"
              aria-label="驱动盘套装"
              filterable
            />
          </div>
        </div>
        <div class="metric" data-layout-field>
          <span class="metric-title">位置</span>
          <div class="metric-value">
            <NSelect
              v-model:value="draft.partition"
              :options="[1, 2, 3, 4, 5, 6].map(slot => ({ label: `${slot}号位`, value: slot }))"
              aria-label="驱动盘位置"
            />
          </div>
        </div>
        <div class="metric" data-layout-field>
          <span class="metric-title">品质</span>
          <div class="metric-value">
            <NTag :type="draft.rarity === 'S' ? 'success' : 'warning'" round>{{ draft.rarity || 'S' }}</NTag>
          </div>
        </div>
        <div class="metric" data-layout-field>
          <span class="metric-title">等级</span>
          <div class="metric-value">
            <NInputNumber v-model:value="draft.level" :min="0" :max="15" aria-label="驱动盘等级" />
          </div>
        </div>
      </div>
      <div class="metric-grid ui-field-grid">
        <div class="metric" data-layout-field>
          <span class="metric-title">主词条</span>
          <div class="metric-value">
            <NSelect v-model:value="draft.mainStat.stat" :options="mainStatOptions" aria-label="驱动盘主词条" filterable />
          </div>
        </div>
        <div class="metric" data-layout-field>
          <span class="metric-title">主词条数值</span>
          <div class="metric-value">
            <NInputNumber v-model:value="draft.mainStat.value" :step="0.1" aria-label="驱动盘主词条数值" />
          </div>
        </div>
        <div class="metric" data-layout-field>
          <span class="metric-title">{{ reservationUiEnabled ? "物品锁定" : "锁定" }}</span>
          <div class="metric-value">
            <NCheckbox v-model:checked="draft.locked">锁定</NCheckbox>
          </div>
        </div>
      </div>
      <div class="panel">
        <div class="panel-header">
          <h3 class="panel-title">副词条</h3>
        </div>
        <div class="panel-body substat-editor-list">
          <div
            v-for="(_, index) in draft.subStats"
            :key="index"
            class="substat-editor-row"
            role="group"
            :aria-label="`副词条 ${index + 1}`"
          >
            <span class="metric-title">副词条 {{ index + 1 }}</span>
            <div class="substat-editor-fields ui-field-grid" data-layout-surface="drive-disc-substat">
              <NSelect
                data-layout-field
                class="disc-stat-select"
                :value="draft.subStats[index].stat || null"
                :options="subStatOptionsForRow(index)"
                :aria-label="`副词条 ${index + 1} 类型`"
                placeholder="选择属性"
                filterable
                @update:value="updateSubStatType(index, String($event ?? ''))"
              />
              <NSelect
                data-layout-field
                :value="draft.subStats[index].rolls"
                :options="ROLL_COUNT_OPTIONS"
                :aria-label="`副词条 ${index + 1} 词条数`"
                @update:value="updateSubStatRolls(index, $event)"
              />
              <output class="substat-roll-result" :aria-label="`副词条 ${index + 1} 换算结果`" data-layout-field>
                {{ formatRowValue(draft.subStats[index]) }}
              </output>
            </div>
          </div>
        </div>
      </div>
      <p v-if="validationMessage" class="disc-editor-warning" role="alert">{{ validationMessage }}</p>
    </div>
    <template #footer>
      <div class="drawer-footer calculation-modal-footer">
        <NButton :disabled="saving" @click="emit('update:show', false)">取消</NButton>
        <NButton v-if="isEditing" type="error" :disabled="saving" @click="emit('requestDelete')">删除</NButton>
        <NButton
          type="primary"
          :loading="saving"
          :disabled="saving || Boolean(validationMessage)"
          @click="emit('save')"
        >
          保存
        </NButton>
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

.substat-editor-list {
  display: grid;
  gap: 14px;
}

.substat-editor-row {
  min-width: 0;
  padding-bottom: 14px;
  border-bottom: 1px solid var(--app-border);
}

.substat-editor-row:last-child {
  padding-bottom: 0;
  border-bottom: 0;
}

.substat-editor-fields {
  --ui-field-min: 160px;
  align-items: center;
  gap: 10px;
}

.substat-roll-result {
  display: inline-flex;
  min-height: 34px;
  align-items: center;
  justify-content: center;
  padding: 0 10px;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius-sm);
  background: var(--app-panel-muted);
  color: var(--app-text);
  font-variant-numeric: tabular-nums;
  font-weight: 800;
  white-space: nowrap;
}

.disc-editor-warning {
  margin: 0;
  padding: 10px 12px;
  border: 1px solid var(--app-amber-line);
  border-radius: var(--app-radius-sm);
  background: var(--app-amber-soft);
  color: var(--app-amber-strong);
  font-size: 13px;
  line-height: 1.5;
}
</style>
