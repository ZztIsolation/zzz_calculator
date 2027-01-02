<script setup lang="ts">
import { computed } from "vue"
import { NButton, NInputNumber, NSelect, NTag } from "naive-ui"
import ImageAvatar from "@/components/ImageAvatar.vue"
import { DAMAGE_ELEMENTS as ELEMENTS, DAMAGE_ELEMENT_SHORT_LABELS } from "@core/combatDefinitions.js"
import { defaultTargetConfig } from "@/calculation/targetConfig"
import { labelOf } from "@/utils/format"

const resistanceElementLabels: Record<string, string> = DAMAGE_ELEMENT_SHORT_LABELS

const props = defineProps<{
  targetConfig: any
  meta: any
  damageElement?: string
  /** 嵌入外层弹窗时隐藏内部重复标题与卡片边框 */
  hideHeader?: boolean
  /** 宽容器嵌入时横向单排紧凑排布 */
  compactRow?: boolean
  /** 宽容器单排自定义态下的左侧行内标签（例如「敌方目标」） */
  inlineLabel?: string
  /** 当已绑定具体 Boss 时，以只读信息态展示防御与六属性抗性（基础失衡倍率在目录补齐前保持可调） */
  linkedBoss?: {
    id: string
    name: string
    period?: string
    icon?: string
    defense: number
    resistanceByElement: Record<string, number>
  } | null
}>()

const emit = defineEmits<{
  "update:targetConfig": [value: any]
  "change-boss": []
  "detach-boss": []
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

const linkedBossElements = computed(() => {
  if (!props.linkedBoss) return []
  return ELEMENTS.map(element => {
    const value = Math.round(Number(props.linkedBoss?.resistanceByElement?.[element] ?? 0))
    return {
      element,
      label: resistanceElementLabels[element] ?? element,
      value,
      text: `${value > 0 ? "+" : ""}${value}%`,
      tone: value < 0 ? "weak" : value > 0 ? "res" : "neutral",
      isCurrent: element === selectedElement.value,
    }
  })
})

function formatDefenseValue(value: unknown) {
  const num = Number(value)
  if (!Number.isFinite(num)) return "0"
  return String(Math.round(num * 10) / 10)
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
    :class="{
      panel: !hideHeader,
      'enemy-target-config-panel--embedded': hideHeader,
      'enemy-target-config-panel--compact-row': compactRow,
    }"
    data-layout-surface="enemy-target-config"
  >
    <div v-if="!hideHeader" class="panel-header enemy-target-config-header">
      <h2 class="panel-title">Boss / 敌方效果</h2>
      <NTag round>{{ targetPresetName }}</NTag>
    </div>
    <div class="section-band enemy-target-config-body" :class="{ 'panel-body': !hideHeader }">
      <!-- Boss 关联态：防御与六属性抗性自动跟随并锁定；初始失衡倍率保持通用默认可调 -->
      <div v-if="linkedBoss" class="boss-linked-target" :class="{ 'boss-linked-target--compact': compactRow }" data-testid="enemy-target-boss-linked">
        <div class="boss-linked-head">
          <div class="boss-linked-identity">
            <ImageAvatar :src="linkedBoss.icon" :name="linkedBoss.name" :size="compactRow ? 32 : 42" />
            <div class="boss-linked-copy">
              <div class="boss-linked-title-row">
                <strong>{{ linkedBoss.name }}</strong>
                <span class="boss-linked-badge">跟随 Boss</span>
              </div>
              <small v-if="linkedBoss.period">{{ linkedBoss.period }}</small>
            </div>
          </div>
          <div class="boss-linked-actions">
            <NButton size="tiny" secondary data-testid="target-change-boss" @click="emit('change-boss')">更换 Boss</NButton>
            <NButton size="tiny" quaternary data-testid="target-detach-boss" @click="emit('detach-boss')">改为自定义</NButton>
          </div>
        </div>

        <div class="boss-linked-stats-row">
          <div class="boss-linked-stat-item boss-linked-defense-item">
            <span class="boss-linked-stat-label">防御力（Boss 固定）</span>
            <strong class="boss-linked-stat-value">{{ formatDefenseValue(linkedBoss.defense) }}</strong>
          </div>
          <div class="boss-linked-stat-item boss-linked-stun-item">
            <span class="boss-linked-stat-label">初始失衡倍率（通用默认 · 可调）</span>
            <div class="target-stun-multiplier target-percent-input">
              <NInputNumber
                data-testid="target-stun-multiplier-input"
                size="small"
                :value="target.stunMultiplierPercent"
                :min="0"
                :step="5"
                @update:value="updateTarget({ stunMultiplierPercent: Number($event ?? 0) })"
              />
              <span>%</span>
            </div>
          </div>
        </div>

        <div class="boss-linked-res-section">
          <span class="boss-linked-stat-label">全属性抗性（Boss 固定）</span>
          <div class="boss-linked-res-grid">
            <span
              v-for="item in linkedBossElements"
              :key="item.element"
              class="boss-linked-res-pill"
              :class="[`is-${item.tone}`, { 'is-current': item.isCurrent }]"
            >
              <span>{{ item.label }}</span>
              <strong>{{ item.text }}</strong>
            </span>
          </div>
        </div>
        <p v-if="!compactRow" class="boss-linked-hint">改为自定义将退出当前 Boss 及其敌情机制，并以当前防御与抗性为起点手动编辑。</p>
      </div>

      <div v-else class="enemy-target-compact-shell" :class="{ 'has-inline-label': compactRow && Boolean(inlineLabel) }">
        <span v-if="compactRow && inlineLabel" class="enemy-target-inline-label">{{ inlineLabel }}</span>
        <div class="enemy-target-config-fields">
          <div class="metric enemy-target-config-field enemy-target-preset-field" data-layout-field>
            <dt v-if="!compactRow">防御预设</dt>
            <dd><NSelect data-testid="target-preset-select" :size="compactRow ? 'small' : 'medium'" :value="target.presetId" :options="targetPresets" @update:value="applyPreset(String($event))" /></dd>
          </div>

          <div class="enemy-target-primary-fields" data-layout-row="enemy-target-primary-fields">
            <div v-if="!compactRow || isCustomTargetPreset" class="metric enemy-target-config-field enemy-target-defense-field" data-layout-field>
              <dt>防御值</dt>
              <dd>
                <NInputNumber
                  v-if="isCustomTargetPreset"
                  data-testid="target-defense-input"
                  :size="compactRow ? 'small' : 'medium'"
                  :value="target.defense"
                  :min="0"
                  :step="50"
                  @update:value="updateTarget({ defense: Math.round(Number($event ?? 0) * 10) / 10 })"
                />
                <span v-else class="target-defense-value">{{ formatDefenseValue(displayDefense) }}</span>
              </dd>
            </div>
            <div class="metric enemy-target-config-field enemy-target-stun-field" data-layout-field>
              <dt>初始失衡倍率</dt>
              <dd class="target-stun-multiplier target-percent-input">
                <NInputNumber
                  data-testid="target-stun-multiplier-input"
                  :size="compactRow ? 'small' : 'medium'"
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
              <dd class="target-percent-input target-resistance-input-wrap">
                <NInputNumber
                  :size="compactRow ? 'small' : 'medium'"
                  :value="currentResistanceValue"
                  :min="-100"
                  :max="100"
                  :step="1"
                  data-testid="target-resistance-input"
                  @update:value="setResistance(Number($event ?? 0))"
                />
                <span>%</span>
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
                :size="compactRow ? 'tiny' : 'small'"
                :type="currentResistanceValue === preset ? 'primary' : 'default'"
                @click="setResistance(preset)"
              >{{ preset }}%</NButton>
            </div>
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

.boss-linked-target {
  display: grid;
  gap: 12px;
}

.boss-linked-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 12px;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--app-border);
}

.boss-linked-identity {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.boss-linked-copy {
  display: grid;
  gap: 2px;
  min-width: 0;
}

.boss-linked-title-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.boss-linked-title-row strong {
  font-size: 14px;
  font-weight: 800;
  color: var(--app-text);
}

.boss-linked-badge {
  display: inline-flex;
  align-items: center;
  padding: 1px 7px;
  border-radius: 999px;
  border: 1px solid var(--app-blue-line);
  background: var(--app-blue-soft);
  color: var(--app-blue-strong);
  font-size: 11px;
  font-weight: 700;
}

.boss-linked-copy small {
  font-size: 12px;
  color: var(--app-muted);
}

.boss-linked-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.boss-linked-stats-row {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px 14px;
  align-items: end;
}

.boss-linked-stat-item {
  display: grid;
  gap: 5px;
  min-width: 0;
}

.boss-linked-stat-label {
  font-size: 11.5px;
  font-weight: 700;
  color: var(--app-muted);
}

.boss-linked-stat-value {
  display: inline-flex;
  align-items: center;
  min-height: 28px;
  padding: 0 10px;
  border-radius: 7px;
  border: 1px solid var(--app-border);
  background: var(--app-panel-muted);
  color: var(--app-text);
  font-family: var(--app-font-num);
  font-size: 14px;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}

.boss-linked-res-section {
  display: grid;
  gap: 6px;
}

.boss-linked-res-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
}

.boss-linked-res-pill {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 5px 9px;
  border-radius: 7px;
  border: 1px solid var(--app-border);
  background: var(--app-panel-muted);
  font-size: 12px;
  color: var(--app-text-secondary);
}

.boss-linked-res-pill strong {
  font-family: var(--app-font-num);
  font-variant-numeric: tabular-nums;
  font-weight: 750;
}

.boss-linked-res-pill.is-weak {
  border-color: color-mix(in srgb, var(--app-green) 42%, transparent);
  background: var(--app-green-soft);
  color: var(--app-green-strong);
}

.boss-linked-res-pill.is-res {
  border-color: var(--app-red-line);
  background: var(--app-red-soft);
  color: var(--app-red-strong);
}

.boss-linked-res-pill.is-current {
  box-shadow: inset 0 0 0 1px var(--app-blue);
}

.boss-linked-hint {
  margin: 0;
  font-size: 11.5px;
  color: var(--app-muted);
  line-height: 1.5;
}

.boss-linked-target--compact {
  display: grid;
  grid-template-columns: auto minmax(260px, 1fr);
  gap: 6px 16px;
  align-items: center;
}

.boss-linked-target--compact .boss-linked-head {
  grid-column: 1 / -1;
  padding-bottom: 4px;
}

.boss-linked-target--compact .boss-linked-stats-row {
  grid-column: auto;
  display: flex;
  flex-wrap: nowrap;
  align-items: end;
  gap: 16px;
}

.boss-linked-target--compact .boss-linked-defense-item {
  flex: 0 0 116px;
  width: 116px;
}

.boss-linked-target--compact .boss-linked-stun-item {
  flex: 0 0 176px;
  width: 176px;
}

.boss-linked-target--compact .boss-linked-res-section {
  max-width: 468px;
}

.boss-linked-target--compact .boss-linked-res-grid {
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 5px;
}

.boss-linked-target--compact .boss-linked-res-pill {
  flex-direction: column;
  align-items: center;
  gap: 1px;
  padding: 4px 4px;
  font-size: 11px;
}

@container ui-layout (max-width: 780px) {
  .boss-linked-target--compact {
    grid-template-columns: minmax(0, 1fr);
  }

  .boss-linked-target--compact .boss-linked-stats-row {
    grid-column: auto;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }

  .boss-linked-target--compact .boss-linked-defense-item,
  .boss-linked-target--compact .boss-linked-stun-item {
    flex: none;
    width: auto;
  }

  .boss-linked-target--compact .boss-linked-res-section {
    max-width: none;
  }

  .boss-linked-target--compact .boss-linked-res-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

.enemy-target-compact-shell {
  min-width: 0;
}

.enemy-target-compact-shell.has-inline-label {
  display: flex;
  align-items: center;
  gap: 12px;
}

.enemy-target-inline-label {
  flex: 0 0 58px;
  font-size: 12px;
  font-weight: 800;
  color: var(--app-muted);
  white-space: nowrap;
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
  gap: 5px;
  padding-bottom: 0;
}

.enemy-target-resistance-actions :deep(.n-button) {
  min-width: 38px;
  height: 34px;
  padding-inline: 8px;
}

.target-percent-input,
.target-stun-multiplier {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 5px;
  align-items: center;
  color: var(--app-muted);
  font-size: 12px;
}

.target-percent-input :deep(.n-input-number),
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

/* 宽容器单排紧凑态：标签左置单行（约 44px），固定预设隐藏重复只读防御值 */
.enemy-target-config-panel--compact-row .enemy-target-config-fields {
  display: flex;
  flex: 1 1 auto;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 16px;
  min-width: 0;
}

.enemy-target-config-panel--compact-row .enemy-target-config-field {
  display: inline-flex;
  flex-direction: row;
  align-items: center;
  gap: 6px;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
}

.enemy-target-config-panel--compact-row .enemy-target-config-field dt {
  margin: 0;
  font-size: 11.5px;
  font-weight: 700;
  line-height: 1.2;
  color: var(--app-muted);
  white-space: nowrap;
  flex-shrink: 0;
}

.enemy-target-config-panel--compact-row .enemy-target-config-field dd {
  margin: 0;
  flex: 0 1 auto;
}

.enemy-target-config-panel--compact-row .enemy-target-preset-field {
  flex: 0 1 210px;
  width: 210px;
  max-width: 100%;
}

.enemy-target-config-panel--compact-row .enemy-target-preset-field dd {
  flex: 1 1 auto;
  min-width: 0;
  width: 100%;
}

.enemy-target-config-panel--compact-row .enemy-target-primary-fields {
  display: flex;
  flex: 0 1 auto;
  flex-wrap: nowrap;
  align-items: center;
  gap: 14px;
}

.enemy-target-config-panel--compact-row .enemy-target-defense-field dd {
  width: 104px;
}

.enemy-target-config-panel--compact-row .enemy-target-stun-field dd {
  width: 108px;
}

.enemy-target-config-panel--compact-row .enemy-target-resistance-row {
  display: flex;
  flex: 0 1 auto;
  flex-wrap: nowrap;
  align-items: center;
  gap: 7px;
}

.enemy-target-config-panel--compact-row .enemy-target-resistance-field dd {
  width: 104px;
}

.enemy-target-config-panel--compact-row .enemy-target-resistance-actions :deep(.n-button) {
  min-width: 34px;
  height: 28px;
  padding-inline: 7px;
}

.enemy-target-config-panel--compact-row .target-defense-value {
  min-height: 28px;
  padding: 0 8px;
  border-radius: 6px;
  background: var(--app-panel);
  border: 1px solid var(--app-border);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

@container ui-layout (max-width: 780px) {
  .enemy-target-compact-shell.has-inline-label {
    flex-direction: column;
    align-items: stretch;
    gap: 6px;
  }

  .enemy-target-inline-label {
    flex: none;
  }

  .enemy-target-config-panel--compact-row .enemy-target-config-fields {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 8px;
  }

  .enemy-target-config-panel--compact-row .enemy-target-preset-field,
  .enemy-target-config-panel--compact-row .enemy-target-defense-field,
  .enemy-target-config-panel--compact-row .enemy-target-stun-field,
  .enemy-target-config-panel--compact-row .enemy-target-resistance-field {
    flex: none;
    width: auto;
  }

  .enemy-target-config-panel--compact-row .enemy-target-config-field dd {
    flex: 1 1 auto;
    width: auto;
    min-width: 0;
  }

  .enemy-target-config-panel--compact-row .enemy-target-primary-fields {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }

  .enemy-target-config-panel--compact-row .enemy-target-resistance-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 8px;
  }
}

@container ui-layout (max-width: 440px) {
  .enemy-target-primary-fields,
  .enemy-target-resistance-row,
  .enemy-target-config-panel--compact-row .enemy-target-primary-fields,
  .enemy-target-config-panel--compact-row .enemy-target-resistance-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 8px;
  }

  .enemy-target-resistance-actions {
    justify-content: flex-start;
  }
}

@media (max-width: 680px) {
  .enemy-target-primary-fields,
  .enemy-target-resistance-row,
  .enemy-target-config-panel--compact-row .enemy-target-primary-fields,
  .enemy-target-config-panel--compact-row .enemy-target-resistance-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
  }

  .enemy-target-resistance-actions {
    justify-content: flex-start;
    padding-bottom: 0;
  }
}

</style>
