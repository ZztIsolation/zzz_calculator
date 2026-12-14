<script setup lang="ts">
import { computed, ref, watch } from "vue"
import { NCheckbox, NInputNumber, NRadioButton, NRadioGroup } from "naive-ui"
import ExpandToggle from "@/components/ExpandToggle.vue"
import { buffEffectSummary } from "@/utils/buffEffectSummary"
import { buffDisplayName, buffSubtitle } from "@/utils/format"
import {
  localizedText,
  normalizedRuntimeParameterValue,
  runtimeCoverageForEffectRule,
  runtimeParameterDefinitions,
  runtimeSourceGroups,
  runtimeStackGroups,
} from "@core/shared-combat.js"

const props = defineProps<{
  buff: any
  selected: boolean
  runtime: any
  effectRows: Array<{ id: string, rule: any, text: string, coverage: any }>
  modifierLines: string[]
  sourceLabel?: string
}>()
const emit = defineEmits<{
  toggle: [checked: boolean]
  coverage: [rule: any, value: number | null]
  sourceValue: [group: any, value: number]
  stacks: [group: any, value: number]
  parameter: [definition: any, value: unknown]
}>()

const fullName = computed(() => buffDisplayName(props.buff))
const title = computed(() => {
  const owner = localizedText(props.buff.ownerName ?? props.buff.teammateName)
  const prefix = `${owner} | `
  return owner && fullName.value.startsWith(prefix) ? fullName.value.slice(prefix.length) : fullName.value
})
const description = computed(() => buffSubtitle(props.buff))
// 已选默认展开、未选默认收起；箭头在默认值上取反，勾选状态变化时回到默认。
const toggledByUser = ref(false)
const expanded = computed(() => props.selected !== toggledByUser.value)
const effectSummary = computed(() => buffEffectSummary(props.effectRows, props.modifierLines, description.value))
watch(description, () => { toggledByUser.value = false })
watch(() => props.selected, () => { toggledByUser.value = false })

const parameterDefinitions = computed(() => runtimeParameterDefinitions(props.buff))
const sources = computed(() => runtimeSourceGroups(props.buff))
const stackGroups = computed(() => runtimeStackGroups(props.buff))
const singleEffect = computed(() => props.effectRows.length === 1 && !props.modifierLines.length)
function parameterLabel(definition: any) {
  return definition.id === "anomalyAgentCount" ? "异常特性代理人人数" : localizedText(definition.label) || definition.id
}
</script>

<template>
  <article
    class="buff-row teammate-buff-card"
    :class="{ 'is-selected': selected, 'is-expanded': expanded, 'has-single-effect': singleEffect }"
    :data-buff-id="buff.id"
  >
    <div class="buff-row-main">
      <NCheckbox class="buff-check" :checked="selected" :aria-label="fullName" @update:checked="emit('toggle', Boolean($event))" />
      <button type="button" class="buff-row-toggle" :aria-label="fullName" :aria-pressed="selected" @click="emit('toggle', !selected)">
        {{ title }}
      </button>
      <span class="buff-effect-summary" :title="`${effectSummary}
${description}`">{{ effectSummary }}</span>
      <span v-if="sourceLabel" class="buff-source-tag">{{ sourceLabel }}</span>
      <ExpandToggle
        class="buff-expand-toggle"
        :expanded="expanded"
        :aria-label="`${expanded ? '收起' : '展开'}${fullName}详情`"
        @toggle="toggledByUser = !toggledByUser"
      />
    </div>
    <div v-if="expanded && (effectRows.length || modifierLines.length)" class="buff-effect-lines">
      <div v-for="row in effectRows" :key="row.id" class="buff-effect-row">
        <span>{{ row.text }}</span>
        <label v-if="row.coverage" class="rule-coverage-control">
          <span>覆盖率</span>
          <NInputNumber
            :value="runtimeCoverageForEffectRule(row.rule, buff, runtime)"
            :min="0" :max="1" :step="0.1" :disabled="!selected"
            :aria-label="`${fullName} ${row.text}覆盖率`"
            @update:value="emit('coverage', row.rule, $event)"
          />
        </label>
      </div>
      <div v-for="(line, index) in modifierLines" :key="index" class="buff-modifier-line">{{ line }}</div>
    </div>
    <div v-if="expanded" class="teammate-buff-description">
      <p>{{ description }}</p>
    </div>
    <div v-if="expanded && parameterDefinitions.length" class="buff-runtime-parameters">
      <label v-for="definition in parameterDefinitions" :key="definition.id" class="buff-runtime-parameter">
        <span>{{ parameterLabel(definition) }}</span>
        <NRadioGroup :value="normalizedRuntimeParameterValue(definition, runtime.parameters?.[definition.id])" size="small" :aria-label="parameterLabel(definition)">
          <NRadioButton v-for="value in definition.values ?? []" :key="String(value)" :value="value" :label="String(value)" @click="emit('parameter', definition, value)" />
        </NRadioGroup>
      </label>
    </div>
    <div v-if="expanded && (sources.length || stackGroups.length)" class="runtime-grid" data-layout-surface="buff-runtime">
      <label v-for="group in sources" :key="group.key" class="runtime-metric ui-field" data-layout-field>
        <span>{{ group.label || '来源数值' }}</span>
        <NInputNumber
          :value="runtime.effects?.[group.ruleIds?.[0]]?.sourceValue ?? group.defaultValue ?? 0"
          :min="Number.isFinite(group.min) ? group.min : undefined"
          :max="Number.isFinite(group.max) ? group.max : undefined"
          :step="Number.isFinite(group.step) ? group.step : undefined"
          :aria-label="group.label || '来源数值'"
          @update:value="emit('sourceValue', group, Number($event))"
        />
      </label>
      <label v-for="group in stackGroups" :key="group.key" class="runtime-metric stack-metric ui-field" data-layout-field>
        <span>{{ group.label || '层数' }}</span>
        <NInputNumber
          class="stack-input"
          :value="runtime.effects?.[group.ruleIds?.[0]]?.stacks ?? group.defaultStacks ?? group.maxStacks ?? 1"
          :min="0" :max="group.maxStacks ?? 99" :step="1" :precision="0"
          :aria-label="group.label || '层数'"
          @update:value="emit('stacks', group, Number($event))"
        />
      </label>
    </div>
  </article>
</template>

<style scoped>
.teammate-buff-card {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
  min-width: 0;
  padding: 8px 11px;
  border: 1px solid var(--app-border);
  border-inline-start: 3px solid transparent;
  border-radius: 10px;
  background: var(--app-panel);
  color: var(--app-text);
  font-size: 13.5px;
  transition: border-color 0.14s ease, background-color 0.14s ease;
}
.teammate-buff-card:hover {
  border-color: var(--app-border-strong);
}
.teammate-buff-card.is-selected {
  border-color: var(--app-blue-line);
  border-inline-start-color: var(--app-blue);
  background: color-mix(in srgb, var(--app-blue-soft) 55%, var(--app-panel));
}
.buff-row-main {
  flex: 1 1 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.buff-check { flex: 0 0 auto; }
.buff-check.n-checkbox--checked :deep(.n-checkbox-box),
.buff-check.n-checkbox--indeterminate :deep(.n-checkbox-box) {
  border-color: var(--app-blue);
  background: var(--app-blue);
}
.buff-check.n-checkbox--checked :deep(.n-checkbox-icon),
.buff-check.n-checkbox--indeterminate :deep(.n-checkbox-icon) {
  color: var(--app-accent-on);
}
.buff-check.n-checkbox--checked :deep(.check-icon path) {
  fill: var(--app-accent-on);
}
.buff-source-tag {
  flex: 0 0 auto;
  padding: 2px 7px;
  border: 1px solid var(--app-border);
  border-radius: 999px;
  background: var(--app-panel-muted);
  color: var(--app-muted);
  font-size: 11.5px;
  font-weight: 600;
}
.buff-row-toggle {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 30px;
  min-width: 0;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  font-weight: 700;
  line-height: 20px;
  text-align: left;
  overflow-wrap: anywhere;
  cursor: pointer;
}
.buff-effect-summary {
  flex: 1 1 140px;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--app-muted);
  font-size: 12.5px;
}
@media (max-width: 640px) {
  .teammate-buff-card.is-expanded .buff-effect-summary {
    display: none;
  }
}
button:focus-visible { outline: 2px solid var(--app-blue); outline-offset: 2px; }
.buff-effect-lines {
  flex: 1 1 100%;
  display: grid;
  min-width: 0;
  gap: 4px;
  font-weight: 650;
  line-height: 20px;
}
.has-single-effect .buff-effect-lines { flex-basis: 240px; }
.buff-effect-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 8px;
  min-width: 0;
}
.buff-effect-row > span { flex: 1 1 140px; overflow-wrap: anywhere; }
.rule-coverage-control {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 500;
  color: var(--app-muted);
  white-space: nowrap;
}
.rule-coverage-control :deep(.n-input-number) { width: 96px; }
.teammate-buff-description {
  flex: 1 1 100%;
  display: flex;
  align-items: flex-end;
  gap: 4px;
  min-width: 0;
  font-size: 13px;
  line-height: 20px;
  color: var(--app-muted);
}
.teammate-buff-description p {
  flex: 1;
  min-width: 0;
  margin: 0;
  overflow-wrap: anywhere;
}
.buff-runtime-parameters,
.runtime-grid {
  flex: 1 1 100%;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 16px;
  min-width: 0;
}
.runtime-metric,
.buff-runtime-parameter {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 8px;
  min-width: 0;
  max-width: 100%;
  font-size: 13px;
  line-height: 20px;
  color: var(--app-muted);
}
.runtime-metric > span { overflow-wrap: anywhere; }
.runtime-metric :deep(.n-input-number) { width: 112px; }
.runtime-metric :deep(.n-input-number),
.rule-coverage-control :deep(.n-input-number) { flex: 0 0 auto; --n-height: 32px !important; --n-font-size: 14px !important; }
.buff-runtime-parameter :deep(.n-radio-group) { display: flex; flex-wrap: wrap; }
.buff-runtime-parameter :deep(.n-radio-button) { min-height: 32px; line-height: 30px; font-size: 14px; }
.buff-modifier-line { overflow-wrap: anywhere; }
</style>
