<script setup lang="ts">
import { computed } from "vue"
import { NButton, NInputNumber, NSelect, NTag } from "naive-ui"
import { ELEMENTS, defaultTargetConfig } from "@/stores/build"
import { labelOf } from "@/utils/format"

const resistanceElementLabels: Record<string, string> = {
  physical: "物理",
  fire: "火",
  ice: "冰",
  electric: "电",
  ether: "以太",
  wind: "风",
}

const props = defineProps<{
  targetConfig: any
  meta: any
  damageElement?: string
  /** 嵌入外层弹窗时隐藏内部重复标题与卡片边框 */
  hideHeader?: boolean
}>()

const emit = defineEmits<{
  "update:targetConfig": [value: any]
}>()

const target = computed(() => {
  const fallback = defaultTargetConfig()
  return {
    ...fallback,
    ...(props.targetConfig ?? {}),
    resistanceByElement: {
      ...fallback.resistanceByElement,
      ...(props.targetConfig?.resistanceByElement ?? {}),
    },
  }
})

const targetPresets = computed(() => (props.meta?.damageTargetPresets ?? []).map((preset: any) => ({
  label: Number.isFinite(Number(preset.defense)) ? `${preset.defense}（${labelOf(preset)}）` : labelOf(preset),
  value: preset.id,
  defense: Number.isFinite(Number(preset.defense)) ? Number(preset.defense) : null,
})).concat([{ label: "自定义", value: "custom", defense: null }]))

const targetPresetName = computed(() => {
  const preset = targetPresets.value.find((item: any) => item.value === target.value.presetId)
  return preset?.label ?? "自定义敌方"
})

const selectedTargetPreset = computed(() => targetPresets.value.find((item: any) => item.value === target.value.presetId))

const isCustomTargetPreset = computed(() => target.value.presetId === "custom" || !selectedTargetPreset.value || selectedTargetPreset.value.defense === null)

const displayDefense = computed(() => isCustomTargetPreset.value
  ? target.value.defense
  : selectedTargetPreset.value?.defense ?? target.value.defense)

const selectedElement = computed(() => {
  const element = String(props.damageElement ?? "")
  return ELEMENTS.includes(element) ? element : ""
})

const hasResistanceElement = computed(() => Boolean(selectedElement.value))

const resistanceLabel = computed(() => `${resistanceElementLabels[selectedElement.value] ?? selectedElement.value}抗性`)

const currentResistanceValue = computed(() => normalizeResistanceValue(
  target.value.resistanceByElement?.[selectedElement.value] ?? 0,
))

function normalizeResistanceValue(value: unknown) {
  const number = Number(value)
  if (!Number.isFinite(number)) {
    return 0
  }
  return Math.round(Math.min(100, Math.max(-100, number)))
}

function updateTarget(patch: any) {
  const currentTarget = { ...target.value }
  delete currentTarget.stunned
  emit("update:targetConfig", {
    ...currentTarget,
    ...patch,
    resistanceByElement: {
      ...(target.value.resistanceByElement ?? {}),
      ...(patch.resistanceByElement ?? {}),
    },
  })
}

function applyPreset(id: string) {
  const preset = targetPresets.value.find((item: any) => item.value === id)
  updateTarget({
    presetId: id,
    ...(preset?.defense !== null && preset?.defense !== undefined ? { defense: preset.defense } : {}),
  })
}

function setResistance(value: number | null) {
  if (!selectedElement.value) return
  updateTarget({
    resistanceByElement: {
      [selectedElement.value]: normalizeResistanceValue(value),
    },
  })
}
</script>

<template>
  <section
    class="enemy-target-config-panel ui-layout-scope"
    :class="{ panel: !hideHeader, 'enemy-target-config-panel--embedded': hideHeader }"
    data-layout-surface="enemy-target-config"
  >
    <div v-if="!hideHeader" class="panel-header enemy-target-config-header">
      <h2 class="panel-title">Boss / 敌方效果</h2>
      <NTag round>{{ targetPresetName }}</NTag>
    </div>
    <div class="section-band enemy-target-config-body" :class="{ 'panel-body': !hideHeader }">
      <div class="enemy-target-config-fields">
        <div class="metric enemy-target-config-field enemy-target-preset-field" data-layout-field>
          <dt>防御预设</dt>
          <dd><NSelect data-testid="target-preset-select" :value="target.presetId" :options="targetPresets" @update:value="applyPreset(String($event))" /></dd>
        </div>

        <div class="enemy-target-primary-fields" data-layout-row="enemy-target-primary-fields">
          <div class="metric enemy-target-config-field enemy-target-defense-field" data-layout-field>
            <dt>防御值</dt>
            <dd>
              <NInputNumber
                v-if="isCustomTargetPreset"
                data-testid="target-defense-input"
                :value="target.defense"
                :min="0"
                :step="50"
                @update:value="updateTarget({ defense: Number($event ?? 0) })"
              />
              <span v-else class="target-defense-value">{{ displayDefense }}</span>
            </dd>
          </div>
          <div class="metric enemy-target-config-field enemy-target-stun-field" data-layout-field>
            <dt>初始失衡倍率</dt>
            <dd class="target-stun-multiplier">
              <NInputNumber
                data-testid="target-stun-multiplier-input"
                :value="target.stunMultiplierPercent"
                :min="0"
                :step="5"
                @update:value="updateTarget({ stunMultiplierPercent: Number($event ?? 0) })"
              />
              <span>%</span>
            </dd>
          </div>
        </div>

        <div class="enemy-target-resistance-row" data-layout-row="enemy-target-resistance">
          <div v-if="hasResistanceElement" class="metric enemy-target-config-field enemy-target-resistance-field" data-layout-field>
            <dt>{{ resistanceLabel }}</dt>
            <dd>
              <NInputNumber
                :value="currentResistanceValue"
                :min="-100"
                :max="100"
                :step="1"
                data-testid="target-resistance-input"
                @update:value="setResistance(Number($event ?? 0))"
              />
            </dd>
          </div>
          <div v-else class="metric enemy-target-config-field enemy-target-resistance-field" data-layout-field>
            <dt>抗性配置</dt>
            <dd><span class="target-defense-value">不单独配置</span></dd>
          </div>
          <div v-if="hasResistanceElement" class="toolbar enemy-target-resistance-actions">
            <NButton
              v-for="preset in [0, 20, -20]"
              :key="preset"
              size="small"
              :type="currentResistanceValue === preset ? 'primary' : 'default'"
              @click="setResistance(preset)"
            >{{ preset }}%</NButton>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.enemy-target-config-body,
.enemy-target-config-fields {
  display: grid;
  gap: 8px;
}

.enemy-target-primary-fields {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  min-width: 0;
}

.enemy-target-resistance-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 8px;
  min-width: 0;
  align-items: end;
}

.enemy-target-config-field {
  min-width: 0;
}

.enemy-target-resistance-actions {
  flex-wrap: nowrap;
  gap: 4px;
  padding-bottom: 1px;
}

.enemy-target-resistance-actions :deep(.n-button) {
  min-width: 36px;
  padding-inline: 7px;
}

.target-stun-multiplier {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 6px;
  align-items: center;
  color: var(--app-muted);
  font-size: 12px;
}

.target-stun-multiplier :deep(.n-input-number) {
  width: 100%;
  min-width: 0;
}

.target-defense-value {
  display: inline-flex;
  min-height: 34px;
  align-items: center;
  color: var(--app-text);
  font-weight: 650;
}

@media (max-width: 680px) {
  .enemy-target-primary-fields,
  .enemy-target-resistance-row {
    grid-template-columns: minmax(0, 1fr);
  }

  .enemy-target-resistance-actions {
    justify-content: flex-start;
    padding-bottom: 0;
  }
}

</style>
