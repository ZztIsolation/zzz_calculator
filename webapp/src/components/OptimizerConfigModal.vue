<script setup lang="ts">
import { computed, ref, watch } from "vue"
import { NButton, NCheckbox, NInputNumber, NModal, NSelect, NTag } from "naive-ui"
import LayerSlider from "@/components/LayerSlider.vue"
import {
  coverageMaxPercent,
  coverageMinPercent,
  coverageStepPercent,
  coverageToPercent,
  percentToCoverage,
  stripTrailingCoverageText,
} from "@/utils/coveragePercent"
import { buffDisplayName } from "@/utils/format"
import {
  defaultRuntimeForBuff,
  effectRuleCoverage,
  effectRuleId,
  effectRules,
  localizedText,
  runtimeCoverageForEffectRule,
  runtimeSourceGroups,
  runtimeStackGroups,
  storedEffectRuleText,
} from "@core/shared-combat.js"
import { normalizeFourPieceRuntimeForBuff } from "@/utils/fourPieceRuntime"

const props = defineProps<{
  show: boolean
  optimizerConfig?: any
  optimizerAlgorithmOptions?: Array<{ label: string, value: string }>
  mainStatOptionsBySlot?: Record<string, Array<{ label: string, value: string }>>
  minimumStats?: Array<{ key: string, label: string }>
  fourPieceRuntimeBuffs?: any[]
}>()

const emit = defineEmits<{
  "update:show": [value: boolean]
  save: [value: any]
}>()

const optimizerDraft = ref<any>(normalizeOptimizerDraft())
const optimizerMainStatSlots = ["4", "5", "6"]
const optimizerAlgorithmChoices = computed(() => props.optimizerAlgorithmOptions?.length
  ? props.optimizerAlgorithmOptions
  : [
      { label: "精确搜索（超界剪枝）", value: "exact-super-bound" },
      { label: "启发式潜力", value: "heuristic-potential" },
      { label: "旧版精确", value: "exact-legacy" },
    ])
const optimizerMinimumFields = computed(() => props.minimumStats?.length
  ? props.minimumStats
  : [
      { key: "atk", label: "攻击力" },
      { key: "def", label: "防御力" },
      { key: "hp", label: "生命值" },
      { key: "anomalyProficiency", label: "异常精通" },
      { key: "critRate", label: "暴击率%" },
      { key: "critDmg", label: "暴击伤害%" },
      { key: "lacerationDmg", label: "锐暴伤害%" },
      { key: "penRatio", label: "穿透率%" },
      { key: "anomalyMastery", label: "异常掌控" },
      { key: "energyRegen", label: "能量自动回复" },
      { key: "impact", label: "冲击力" },
    ])

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value ?? null))
}

function stringArray(value: any): string[] {
  return Array.isArray(value) ? value.map(item => String(item)).filter(Boolean) : []
}

function optimizerMinimumValue(value: any, key: string) {
  const minimums = value?.minimums
  return minimums && Object.prototype.hasOwnProperty.call(minimums, key)
    ? minimums[key]
    : null
}

// penRatio is edited as integer percent points (72 = 72%) but saved as a ratio (0.72).
// Core divides only values > 1 by 100, so saving raw points would read 1 as 100%.
function penRatioPointsFromStored(value: any): number | null {
  if (value === null || value === undefined || value === "") return null
  const numeric = Number(value)
  if (!Number.isFinite(numeric)) return null
  return Math.round(Math.abs(numeric) > 1 ? numeric : numeric * 100)
}

function penRatioStoredFromPoints(value: any): number | null {
  if (value === null || value === undefined || value === "") return null
  const numeric = Number(value)
  return Number.isFinite(numeric) ? Math.round(numeric) / 100 : null
}

function optimizerDraftFromConfig(value: any = {}) {
  const draft = normalizeOptimizerDraft(value)
  draft.minimums.penRatio = penRatioPointsFromStored(draft.minimums.penRatio)
  return draft
}

function optimizerMinimumPrecision(key: string) {
  return key === "energyRegen" ? 2 : 0
}

function optimizerMinimumMax(key: string) {
  return key === "penRatio" ? 100 : undefined
}

function optimizerMinimumPlaceholder(key: string) {
  if (key === "penRatio") return "不限定，如 72"
  if (key === "energyRegen") return "不限定，如 1.56"
  return "不限定"
}

function optimizerMinimumStep(key: string) {
  if (key === "hp") return 500
  if (["atk", "def"].includes(key)) return 50
  if (key === "energyRegen") return 0.1
  return 10
}

function normalizeOptimizerDraft(value: any = {}) {
  return {
    algorithm: String(value?.algorithm || "exact-super-bound"),
    fourPieceBuffMode: value?.fourPieceBuffMode === "auto" ? "auto" : "manual",
    fourPieceBuffRuntimeInputs: clone(value?.fourPieceBuffRuntimeInputs ?? {}),
    mainStatLimits: {
      "4": stringArray(value?.mainStatLimits?.["4"]),
      "5": stringArray(value?.mainStatLimits?.["5"]),
      "6": stringArray(value?.mainStatLimits?.["6"]),
    },
    minimums: {
      atk: optimizerMinimumValue(value, "atk"),
      def: optimizerMinimumValue(value, "def"),
      hp: optimizerMinimumValue(value, "hp"),
      anomalyProficiency: optimizerMinimumValue(value, "anomalyProficiency"),
      critRate: optimizerMinimumValue(value, "critRate"),
      critDmg: optimizerMinimumValue(value, "critDmg"),
      lacerationDmg: optimizerMinimumValue(value, "lacerationDmg"),
      penRatio: optimizerMinimumValue(value, "penRatio"),
      anomalyMastery: optimizerMinimumValue(value, "anomalyMastery"),
      energyRegen: optimizerMinimumValue(value, "energyRegen"),
      impact: optimizerMinimumValue(value, "impact"),
    },
  }
}

watch(() => props.show, value => {
  if (value) {
    optimizerDraft.value = optimizerDraftFromConfig(props.optimizerConfig)
  }
}, { immediate: true })

watch(() => props.optimizerConfig, value => {
  if (props.show) {
    optimizerDraft.value = optimizerDraftFromConfig(value)
  }
}, { deep: true })

function setOptimizerFourPieceBuffMode(checked: boolean) {
  optimizerDraft.value = {
    ...optimizerDraft.value,
    fourPieceBuffMode: checked ? "manual" : "auto",
  }
}

function hasOptimizerMainStat(slot: string, stat: string) {
  return (optimizerDraft.value.mainStatLimits?.[slot] ?? []).includes(stat)
}

function toggleOptimizerMainStat(slot: string, stat: string) {
  const values = new Set(optimizerDraft.value.mainStatLimits?.[slot] ?? [])
  if (values.has(stat)) {
    values.delete(stat)
  } else {
    values.add(stat)
  }
  optimizerDraft.value = {
    ...optimizerDraft.value,
    mainStatLimits: {
      ...(optimizerDraft.value.mainStatLimits ?? {}),
      [slot]: [...values],
    },
  }
}

function clearOptimizerMainStat(slot: string) {
  optimizerDraft.value = {
    ...optimizerDraft.value,
    mainStatLimits: {
      ...(optimizerDraft.value.mainStatLimits ?? {}),
      [slot]: [],
    },
  }
}

function setOptimizerMinimum(key: string, value: number | null) {
  optimizerDraft.value = {
    ...optimizerDraft.value,
    minimums: {
      ...(optimizerDraft.value.minimums ?? {}),
      [key]: value === null || value === undefined || !Number.isFinite(Number(value)) ? null : Number(value),
    },
  }
}

function fourPieceRuntimePartLabel(buff: any) {
  return String(buff?.id ?? "").endsWith(".team") ? "团队效果" : "装备者效果"
}

function normalizeOptimizerRuntimeForBuff(buff: any, runtime: any) {
  return normalizeFourPieceRuntimeForBuff(buff, runtime)
}

function optimizerRuntimeFor(buff: any) {
  return normalizeOptimizerRuntimeForBuff(buff, optimizerDraft.value.fourPieceBuffRuntimeInputs?.[buff.id] ?? defaultRuntimeForBuff(buff))
}

function updateOptimizerRuntime(buff: any, runtime: any) {
  optimizerDraft.value = {
    ...optimizerDraft.value,
    fourPieceBuffRuntimeInputs: {
      ...(optimizerDraft.value.fourPieceBuffRuntimeInputs ?? {}),
      [buff.id]: normalizeOptimizerRuntimeForBuff(buff, runtime),
    },
  }
}

function optimizerBuffDescription(buff: any) {
  return localizedText(buff?.description) || localizedText(buff?.condition)
}

function optimizerEffectRows(buff: any) {
  const runtime = optimizerRuntimeFor(buff)
  const hasStacks = runtimeStackGroups(buff).length > 0
  const rules = effectRules(buff)
  const allRulesStacked = rules.length > 0 && rules.every((item: any) => item?.type === "stacked")
  return rules.map((rule: any) => {
    const displayRule = { ...rule, coverage: undefined }
    const displayBuff = {
      ...buff,
      coverage: undefined,
      effects: [displayRule],
    }
    const coverage = effectRuleCoverage(rule, buff)
    const rawText = storedEffectRuleText(displayRule, runtime, displayBuff)
    return {
      id: effectRuleId(rule),
      rule,
      text: stripTrailingCoverageText(rawText, {
        hasCoverage: Boolean(coverage),
        hasStacks,
        allRulesStacked,
      }),
      coverage,
      enabled: runtime.effects?.[effectRuleId(rule)]?.enabled !== false,
    }
  }).filter((row: any) => row.text)
}

function setOptimizerRuleEnabled(buff: any, rule: any, enabled: boolean) {
  const runtime = optimizerRuntimeFor(buff)
  const id = effectRuleId(rule)
  updateOptimizerRuntime(buff, {
    ...runtime,
    effects: {
      ...(runtime.effects ?? {}),
      [id]: {
        ...(runtime.effects?.[id] ?? {}),
        enabled,
      },
    },
  })
}

function setOptimizerRuleCoverage(buff: any, row: { rule: any, coverage: any }, rawPercent: number | null) {
  const runtime = optimizerRuntimeFor(buff)
  const id = effectRuleId(row.rule)
  updateOptimizerRuntime(buff, {
    ...runtime,
    effects: {
      ...(runtime.effects ?? {}),
      [id]: {
        ...(runtime.effects?.[id] ?? {}),
        coverage: percentToCoverage(rawPercent, row.coverage),
      },
    },
  })
}

function setOptimizerSourceValue(buff: any, group: any, value: number | null) {
  const runtime = optimizerRuntimeFor(buff)
  const effects = { ...(runtime.effects ?? {}) }
  for (const id of group.ruleIds ?? []) {
    effects[id] = {
      ...(effects[id] ?? {}),
      sourceValue: Number(value ?? 0),
    }
  }
  updateOptimizerRuntime(buff, { ...runtime, effects })
}

function setOptimizerStacks(buff: any, group: any, value: number | null) {
  const runtime = optimizerRuntimeFor(buff)
  const effects = { ...(runtime.effects ?? {}) }
  for (const id of group.ruleIds ?? []) {
    effects[id] = {
      ...(effects[id] ?? {}),
      stacks: Number(value ?? 0),
    }
  }
  updateOptimizerRuntime(buff, { ...runtime, effects })
}

function close() {
  emit("update:show", false)
}

function save() {
  const payload = normalizeOptimizerDraft(optimizerDraft.value)
  payload.minimums.penRatio = penRatioStoredFromPoints(payload.minimums.penRatio)
  const buffById = new Map((props.fourPieceRuntimeBuffs ?? []).map((buff: any) => [buff.id, buff]))
  payload.fourPieceBuffRuntimeInputs = Object.fromEntries(Object.entries(payload.fourPieceBuffRuntimeInputs).flatMap(([id, runtime]) => {
    const buff = buffById.get(id)
    return buff ? [[id, normalizeOptimizerRuntimeForBuff(buff, runtime)]] : []
  }))
  emit("save", payload)
  close()
}
</script>

<template>
  <NModal
    :show="show"
    preset="card"
    title="计算配置"
    class="calculation-modal"
    style="width: min(860px, calc(100vw - 24px)); max-width: 860px"
    @update:show="emit('update:show', $event)"
  >
    <section class="calculation-modal-body optimizer-config-panel ui-layout-scope" data-layout-surface="optimizer-config">
      <p class="optimizer-config-lead">算法、4 件套 Buff、主词条和面板最低值会参与下一次驱动盘优化。</p>
      <div class="optimizer-config-body ui-field-grid" data-layout-surface="optimizer-fields">
        <div class="optimizer-config-top-row ui-field--full">
          <div class="metric optimizer-config-field ui-field" data-layout-field>
            <dt>算法</dt>
            <dd>
              <NSelect
                :value="optimizerDraft.algorithm"
                :options="optimizerAlgorithmChoices"
                @update:value="optimizerDraft.algorithm = String($event)"
              />
            </dd>
          </div>

          <div class="metric optimizer-config-field ui-field" data-layout-field>
            <dt>4 件套 Buff</dt>
            <dd class="optimizer-inline-control">
              <NCheckbox
                :checked="optimizerDraft.fourPieceBuffMode === 'manual'"
                @update:checked="setOptimizerFourPieceBuffMode(Boolean($event))"
              >
                手动配置触发参数
              </NCheckbox>
            </dd>
          </div>
        </div>

        <div
          v-if="optimizerDraft.fourPieceBuffMode === 'manual'"
          class="optimizer-runtime-list optimizer-config-field-wide ui-field--full"
          :class="{ 'is-multi': (props.fourPieceRuntimeBuffs?.length ?? 0) > 1 }"
        >
          <article
            v-for="buff in props.fourPieceRuntimeBuffs ?? []"
            :key="buff.id"
            class="optimizer-runtime-card"
          >
            <div class="optimizer-runtime-head">
              <div class="optimizer-runtime-copy">
                <strong>{{ buffDisplayName(buff) }}</strong>
                <p v-if="optimizerBuffDescription(buff)" :title="optimizerBuffDescription(buff)">{{ optimizerBuffDescription(buff) }}</p>
              </div>
              <NTag size="small" round>{{ fourPieceRuntimePartLabel(buff) }}</NTag>
            </div>
            <div class="optimizer-effect-list">
              <div v-for="row in optimizerEffectRows(buff)" :key="row.id" class="optimizer-effect-row" :class="{ 'is-disabled': !row.enabled }">
                <span class="optimizer-effect-value">{{ row.text }}</span>
                <div class="optimizer-effect-controls">
                  <NCheckbox
                    class="optimizer-rule-enabled-control"
                    :checked="row.enabled"
                    @update:checked="setOptimizerRuleEnabled(buff, row.rule, Boolean($event))"
                  >
                    启用
                  </NCheckbox>
                  <label v-if="row.coverage" class="optimizer-rule-coverage-control">
                    <span>覆盖率</span>
                    <NInputNumber
                      :value="coverageToPercent(runtimeCoverageForEffectRule(row.rule, buff, optimizerRuntimeFor(buff)))"
                      :min="coverageMinPercent(row.coverage)"
                      :max="coverageMaxPercent(row.coverage)"
                      :step="coverageStepPercent(row.coverage)"
                      :disabled="!row.enabled"
                      size="small"
                      @update:value="setOptimizerRuleCoverage(buff, row, $event)"
                    />
                    <span class="optimizer-coverage-unit">%</span>
                  </label>
                </div>
              </div>
            </div>
            <div v-if="runtimeSourceGroups(buff).length || runtimeStackGroups(buff).length" class="optimizer-runtime-grid">
              <div v-for="group in runtimeSourceGroups(buff)" :key="group.key" class="metric optimizer-runtime-metric ui-field" data-layout-field>
                <dt>{{ group.label || "来源数值" }}</dt>
                <dd>
                  <NInputNumber
                    :value="optimizerRuntimeFor(buff).effects?.[group.ruleIds?.[0]]?.sourceValue ?? group.defaultValue ?? 0"
                    :min="Number.isFinite(group.min) ? group.min : undefined"
                    :max="Number.isFinite(group.max) ? group.max : undefined"
                    @update:value="setOptimizerSourceValue(buff, group, Number($event))"
                  />
                </dd>
              </div>
              <div v-for="group in runtimeStackGroups(buff)" :key="group.key" class="metric layer-metric optimizer-runtime-layer ui-field" data-layout-field>
                <dd>
                  <LayerSlider
                    :label="group.label || '层数'"
                    :value="optimizerRuntimeFor(buff).effects?.[group.ruleIds?.[0]]?.stacks ?? group.defaultStacks ?? group.maxStacks ?? 1"
                    :min="0"
                    :max="group.maxStacks ?? 99"
                    :step="1"
                    @update:value="setOptimizerStacks(buff, group, Number($event))"
                  />
                </dd>
              </div>
            </div>
          </article>
          <div v-if="!(props.fourPieceRuntimeBuffs ?? []).length" class="optimizer-config-empty">当前四件套没有可手动配置的 Buff</div>
        </div>

        <div class="optimizer-main-stat-config optimizer-config-field-wide ui-field-grid ui-field--full" data-layout-surface="optimizer-main-stats">
          <div v-for="slot in optimizerMainStatSlots" :key="slot" class="metric optimizer-main-stat-field ui-field" data-layout-field>
            <dt class="optimizer-field-title-row">
              <span>{{ slot }}号位主词条</span>
              <NButton size="tiny" text :disabled="!(optimizerDraft.mainStatLimits?.[slot] ?? []).length" @click="clearOptimizerMainStat(slot)">清空</NButton>
            </dt>
            <dd class="main-stat-choice-list">
              <label
                v-for="option in props.mainStatOptionsBySlot?.[slot] ?? []"
                :key="option.value"
                class="main-stat-choice"
                :class="{ active: hasOptimizerMainStat(slot, option.value) }"
              >
                <input
                  class="v3-sr-only"
                  type="checkbox"
                  :checked="hasOptimizerMainStat(slot, option.value)"
                  @change="toggleOptimizerMainStat(slot, option.value)"
                >
                <span class="main-stat-choice-label">{{ option.label }}</span>
              </label>
            </dd>
          </div>
        </div>

        <div class="optimizer-minimum-grid optimizer-config-field-wide ui-field-grid ui-field--full" data-layout-surface="optimizer-minimums">
          <p class="optimizer-minimum-note">
            <strong>面板最低值</strong>
            <span>以下面板最低值按局外面板数值判断，不计入局内 Buff。</span>
          </p>
          <div v-for="item in optimizerMinimumFields" :key="item.key" class="metric optimizer-config-field ui-field" data-layout-field>
            <dt>{{ item.label }}</dt>
            <dd>
              <NInputNumber
                :value="optimizerDraft.minimums?.[item.key]"
                clearable
                :min="0"
                :max="optimizerMinimumMax(item.key)"
                :precision="optimizerMinimumPrecision(item.key)"
                :step="optimizerMinimumStep(item.key)"
                :placeholder="optimizerMinimumPlaceholder(item.key)"
                @update:value="setOptimizerMinimum(item.key, $event === null ? null : Number($event))"
              />
            </dd>
          </div>
        </div>
      </div>
    </section>

    <template #footer>
      <div class="modal-actions calculation-modal-footer">
        <NButton @click="close">取消</NButton>
        <NButton type="primary" @click="save">保存配置</NButton>
      </div>
    </template>
  </NModal>
</template>

<style scoped>
.optimizer-config-panel {
  display: grid;
  gap: 12px;
}

.optimizer-config-lead {
  margin: 0;
  color: var(--app-muted);
  font-size: 12.5px;
  line-height: 1.45;
}

.optimizer-config-body,
.optimizer-minimum-grid,
.optimizer-main-stat-config {
  gap: 10px;
}

.optimizer-config-body {
  --ui-field-min: 280px;
}

.optimizer-config-top-row {
  grid-column: 1 / -1;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  min-width: 0;
}

@container ui-layout (max-width: 560px) {
  .optimizer-config-top-row {
    grid-template-columns: minmax(0, 1fr);
  }
}

.optimizer-config-field {
  min-width: 0;
}

.optimizer-config-field :deep(.n-select),
.optimizer-config-field :deep(.n-input-number) {
  width: 100%;
}

.optimizer-config-field-wide {
  grid-column: 1 / -1;
}

.optimizer-inline-control {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
}

.optimizer-runtime-list {
  display: grid;
  gap: 8px;
  align-items: start;
}

@container ui-layout (min-width: 680px) {
  .optimizer-runtime-list.is-multi {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

.optimizer-runtime-card {
  display: grid;
  gap: 8px;
  padding: 10px 12px;
  border: 1px solid var(--app-accent-surface-border);
  border-radius: 10px;
  background: var(--app-accent-surface);
}

.optimizer-runtime-head,
.optimizer-field-title-row {
  display: flex;
  justify-content: space-between;
  gap: 8px;
}

.optimizer-runtime-head {
  align-items: flex-start;
}

.optimizer-field-title-row {
  align-items: center;
}

.optimizer-runtime-copy {
  display: grid;
  min-width: 0;
  gap: 3px;
}

.optimizer-runtime-copy strong {
  min-width: 0;
  overflow-wrap: anywhere;
  font-size: 13px;
}

.optimizer-runtime-copy p {
  display: -webkit-box;
  margin: 0;
  color: var(--app-muted);
  font-size: 12px;
  line-height: 1.45;
  overflow: hidden;
  overflow-wrap: anywhere;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.optimizer-effect-list {
  display: grid;
  border-top: 1px solid var(--app-border);
}

.optimizer-effect-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 10px;
  min-height: 42px;
  padding: 7px 0;
  border-bottom: 1px solid var(--app-border);
}

.optimizer-effect-value {
  min-width: 0;
  color: var(--app-text);
  font-size: 13px;
  font-weight: 750;
  overflow-wrap: anywhere;
}

.optimizer-effect-row.is-disabled .optimizer-effect-value {
  color: var(--app-muted);
  font-weight: 650;
}

.optimizer-effect-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 7px 14px;
}

.optimizer-rule-enabled-control {
  font-size: 12px;
  font-weight: 650;
}

.optimizer-rule-coverage-control {
  display: flex;
  align-items: center;
  gap: 7px;
  color: var(--app-muted);
  font-size: 12px;
  font-weight: 650;
  white-space: nowrap;
}

.optimizer-rule-coverage-control :deep(.n-input-number) {
  width: 96px;
}

.optimizer-coverage-unit {
  color: var(--app-muted);
  font-size: 12px;
  font-weight: 600;
}

.optimizer-runtime-grid {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 8px;
}

.optimizer-runtime-metric {
  min-width: 132px;
  padding: 8px 9px;
}

.optimizer-runtime-metric :deep(.n-input-number) {
  width: 112px;
}

.optimizer-runtime-layer {
  flex: 1 1 240px;
  min-width: min(100%, 240px);
}

.optimizer-config-empty {
  padding: 12px;
  border: 1px dashed var(--app-border);
  border-radius: var(--app-radius-sm);
  color: var(--app-muted);
  background: var(--app-panel-muted);
  font-size: 12px;
  text-align: center;
}

.optimizer-main-stat-config {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 10px;
}

@container ui-layout (min-width: 680px) {
  .optimizer-main-stat-config {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

.optimizer-main-stat-field {
  background: var(--app-panel-sunken);
}

.main-stat-choice-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.main-stat-choice {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 30px;
  padding: 0 10px;
  border: 1px solid var(--app-radio-card-border);
  border-radius: 7px;
  background: var(--app-radio-card-bg);
  color: var(--app-text-secondary);
  box-shadow: var(--app-radio-card-shadow);
  font-size: 12px;
  font-weight: 650;
  cursor: pointer;
  user-select: none;
  transition: border-color 0.14s ease, background-color 0.14s ease, color 0.14s ease, box-shadow 0.14s ease;
}

.main-stat-choice:hover {
  border-color: var(--app-radio-card-hover-border);
  background: var(--app-radio-card-hover-bg);
  color: var(--app-text);
}

.main-stat-choice:has(input:focus-visible) {
  outline: var(--app-focus-ring);
  outline-offset: 1px;
}

.main-stat-choice.active {
  border-color: var(--app-blue);
  background: var(--app-radio-card-active-bg);
  color: var(--app-blue-strong);
  box-shadow: var(--app-radio-card-active-shadow);
  font-weight: 750;
}

.main-stat-choice.active::before {
  content: "✓";
  font-size: 11px;
  font-weight: 800;
}

.main-stat-choice-label {
  min-width: 0;
  overflow-wrap: anywhere;
}

/* 局外面板最低值：共 9 项（窄 2 列 / 宽 3 列） */
.optimizer-minimum-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

@container ui-layout (min-width: 660px) {
  .optimizer-minimum-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

.optimizer-minimum-note {
  display: flex;
  grid-column: 1 / -1;
  align-items: baseline;
  gap: 8px;
  margin: 0;
  color: var(--app-muted);
  font-size: 13px;
  line-height: 1.5;
}

.optimizer-minimum-note strong {
  flex: 0 0 auto;
  color: var(--app-text);
}

.optimizer-minimum-note span {
  min-width: 0;
  overflow-wrap: anywhere;
}

.modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

@media (max-width: 600px) {
  .optimizer-effect-row {
    grid-template-columns: 1fr;
  }

  .optimizer-effect-controls {
    justify-content: space-between;
  }
}

</style>
