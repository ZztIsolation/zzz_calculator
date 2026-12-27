<script setup lang="ts">
import { computed, ref, watch } from "vue"
import { NCheckbox, NInputNumber, NRadioButton, NRadioGroup } from "naive-ui"
import ExpandToggle from "@/components/ExpandToggle.vue"
import SkillTargetText from "@/components/workbench/buffs/SkillTargetText.vue"
import type { BuffApplicabilitySummary, RuleApplicability } from "@/utils/buffApplicability"
import type { FollowBuffCoverageStatus } from "@/utils/sharedMechanismUi"
import { buffEffectSummary } from "@/utils/buffEffectSummary"
import {
  coverageMaxPercent,
  coverageMinPercent,
  coverageStepPercent,
  coverageToPercent,
  percentToCoverage,
  stripTrailingCoverageText,
} from "@/utils/coveragePercent"
import { buffDisplayName, buffSubtitle } from "@/utils/format"
import {
  localizedText,
  normalizedRuntimeParameterValue,
  runtimeCoverageForEffectRule,
  runtimeParameterDefinitions,
  runtimeSourceGroups,
  runtimeStackGroups,
} from "@core/shared-combat.js"

const props = withDefaults(defineProps<{
  buff: any
  selected: boolean
  runtime: any
  effectRows: Array<{ id: string, rule: any, text: string, coverage: any, applicability?: RuleApplicability | null }>
  modifierLines: string[]
  sourceLabel?: string
  foldLongLore?: boolean
  directLore?: boolean
  hideSourceLabel?: boolean
  coveragePercent?: boolean
  applicability?: BuffApplicabilitySummary | null
  simulationLabel?: string
  coverageFollow?: FollowBuffCoverageStatus | null
}>(), {
  coveragePercent: true,
})
const emit = defineEmits<{
  toggle: [checked: boolean]
  coverage: [rule: any, value: number | null]
  sourceValue: [group: any, value: number]
  stacks: [group: any, value: number]
  parameter: [definition: any, value: unknown]
  enableFollowTarget: [targetBuffId: string]
}>()

const fullName = computed(() => buffDisplayName(props.buff))
const title = computed(() => {
  const owner = localizedText(props.buff.ownerName ?? props.buff.teammateName)
  const prefix = `${owner} | `
  return owner && fullName.value.startsWith(prefix) ? fullName.value.slice(prefix.length) : fullName.value
})
const description = computed(() => buffSubtitle(props.buff))
const LORE_FOLD_THRESHOLD = 36
const conditionText = computed(() => {
  const text = localizedText(props.buff?.conditionLabel).trim()
  if (!text || /^[a-z][A-Za-z0-9_.:-]*$/.test(text)) return ""
  // core/calculator-core.js 会把完整 description 回填到 conditionLabel；与正文一致的文本不是单独的简短条件标签
  if ((props.foldLongLore || props.directLore) && text === description.value.trim()) return ""
  return text
})
const loreExpanded = ref(false)
const hasCollapsibleLore = computed(() => {
  if (!props.foldLongLore || props.directLore) return false
  const lore = description.value.trim()
  if (!lore) return false
  if (conditionText.value && lore === conditionText.value) return false
  return lore.length > LORE_FOLD_THRESHOLD
})
const showSourceTag = computed(() => Boolean(props.sourceLabel && !props.hideSourceLabel))
// 已选默认展开、未选默认收起；箭头在默认值上取反，勾选状态变化时回到默认。
const toggledByUser = ref(false)
const expanded = computed(() => props.selected !== toggledByUser.value)
const effectSummary = computed(() => buffEffectSummary(props.effectRows, props.modifierLines, description.value))
watch(description, () => { toggledByUser.value = false; loreExpanded.value = false })
watch(() => props.selected, () => { toggledByUser.value = false })

const parameterDefinitions = computed(() => runtimeParameterDefinitions(props.buff))
const sources = computed(() => runtimeSourceGroups(props.buff))
const stackGroups = computed(() => runtimeStackGroups(props.buff))
const singleEffect = computed(() => props.effectRows.length === 1 && !props.modifierLines.length)
const allRulesStacked = computed(() =>
  props.effectRows.length > 0 && props.effectRows.every(row => row.rule?.type === "stacked"),
)

function handleCoverageUpdate(row: { rule: any, coverage: any }, rawValue: number | null) {
  if (!props.coveragePercent) {
    emit("coverage", row.rule, rawValue)
    return
  }
  emit("coverage", row.rule, percentToCoverage(rawValue, row.coverage))
}

function displayRuleText(row: { id: string, rule: any, text: string, coverage: any }): string {
  if (!props.coveragePercent) return row.text
  return stripTrailingCoverageText(row.text, {
    hasCoverage: Boolean(row.coverage),
    hasStacks: stackGroups.value.length > 0,
    allRulesStacked: allRulesStacked.value,
  })
}

function displayStackLabel(group: any): string {
  const raw = String(group?.label ?? "").trim()
  if (!raw) return "层数"
  const cleanTitle = title.value.trim()
  if (cleanTitle && raw.startsWith(cleanTitle) && raw.length > cleanTitle.length) {
    return raw.slice(cleanTitle.length).trim() || "层数"
  }
  return raw
}

function parameterLabel(definition: any) {
  return definition.id === "anomalyAgentCount" ? "异常特性代理人人数" : localizedText(definition.label) || definition.id
}
</script>

<template>
  <article
    class="buff-row teammate-buff-card"
    :class="{
      'is-selected': selected,
      'is-expanded': expanded,
      'has-single-effect': singleEffect,
      'is-compact-aplus': foldLongLore || directLore,
      'is-d1-card': directLore,
      'is-simulation': Boolean(simulationLabel && selected),
      'is-inapplicable': Boolean(applicability?.inapplicableToAgent),
    }"
    :data-buff-id="buff.id"
  >
    <div class="buff-row-main">
      <NCheckbox class="buff-check" :checked="selected" :aria-label="fullName" @update:checked="emit('toggle', Boolean($event))" />
      <button type="button" class="buff-row-toggle" :aria-label="fullName" :aria-pressed="selected" @click="emit('toggle', !selected)">
        {{ title }}
      </button>
      <span class="buff-effect-summary" :title="`${effectSummary}
${description}`">{{ effectSummary }}</span>
      <span
        v-if="applicability?.inapplicableToAgent"
        class="buff-inapplicable-tag"
        data-testid="buff-inapplicable-badge"
      >{{ applicability.badgeText }}</span>
      <span v-if="simulationLabel" class="buff-sim-tag">{{ simulationLabel }}</span>
      <span v-if="showSourceTag" class="buff-source-tag">{{ sourceLabel }}</span>
      <ExpandToggle
        class="buff-expand-toggle"
        :expanded="expanded"
        :aria-label="`${expanded ? '收起' : '展开'}${fullName}详情`"
        @toggle="toggledByUser = !toggledByUser"
      />
    </div>
    <div v-if="expanded && (effectRows.length || modifierLines.length)" class="buff-effect-lines">
      <div
        v-for="row in effectRows"
        :key="row.id"
        class="buff-effect-row"
        :class="{ 'is-rule-inapplicable': row.applicability && !row.applicability.appliesToAgent }"
      >
        <span class="buff-effect-row-copy">
          <SkillTargetText :text="displayRuleText(row)" />
          <span
            v-if="row.applicability"
            class="buff-rule-scope-tag"
            :class="{
              'is-mismatch': !row.applicability.appliesToAgent,
              'is-state': row.applicability.kind === 'state',
            }"
            data-testid="buff-rule-scope-tag"
          >{{ row.applicability.appliesToAgent || applicability?.inapplicableToAgent ? row.applicability.scopeLabel : `${row.applicability.scopeLabel} · 当前角色不生效` }}</span>
        </span>
        <label v-if="row.coverage" class="rule-coverage-control">
          <span>覆盖率</span>
          <NInputNumber
            v-if="coveragePercent"
            :value="coverageToPercent(runtimeCoverageForEffectRule(row.rule, buff, runtime))"
            :min="coverageMinPercent(row.coverage)"
            :max="coverageMaxPercent(row.coverage)"
            :step="coverageStepPercent(row.coverage)"
            :disabled="!selected"
            :aria-label="`${fullName} ${displayRuleText(row)}覆盖率`"
            @update:value="handleCoverageUpdate(row, $event)"
          />
          <NInputNumber
            v-else
            :value="runtimeCoverageForEffectRule(row.rule, buff, runtime)"
            :min="0" :max="1" :step="0.1" :disabled="!selected"
            :aria-label="`${fullName} ${row.text}覆盖率`"
            @update:value="emit('coverage', row.rule, $event)"
          />
          <span v-if="coveragePercent" class="rule-coverage-unit">%</span>
        </label>
      </div>
      <div v-for="(line, index) in modifierLines" :key="index" class="buff-modifier-line">{{ line }}</div>
      <div
        v-if="selected && coverageFollow"
        class="buff-follow-status"
        :class="{ 'is-inactive': coverageFollow.inactive }"
        role="status"
        data-testid="buff-follow-coverage-status"
      >
        <span>{{ coverageFollow.message }}</span>
        <button
          v-if="!coverageFollow.targetActive"
          type="button"
          class="buff-follow-enable-btn"
          data-testid="buff-follow-enable-target"
          @click="emit('enableFollowTarget', coverageFollow.targetBuffId)"
        >启用「{{ coverageFollow.targetName }}」</button>
      </div>
    </div>
    <div v-if="expanded && (description || conditionText)" class="teammate-buff-meta">
      <template v-if="directLore">
        <div v-if="conditionText" class="teammate-buff-meta-chips">
          <span class="teammate-condition-pill">条件：{{ conditionText }}</span>
        </div>
        <div v-if="description && description !== conditionText" class="teammate-buff-description teammate-buff-description--direct" data-testid="teammate-buff-lore">
          <p>{{ description }}</p>
        </div>
      </template>
      <template v-else-if="foldLongLore">
        <div class="teammate-buff-meta-chips">
          <span v-if="conditionText" class="teammate-condition-pill">触发条件：{{ conditionText }}</span>
          <button
            v-if="hasCollapsibleLore"
            type="button"
            class="teammate-lore-toggle"
            data-testid="teammate-buff-lore-toggle"
            :aria-expanded="loreExpanded"
            @click="loreExpanded = !loreExpanded"
          >{{ loreExpanded ? '收起原文 ▴' : '原文说明 ▾' }}</button>
        </div>
        <div v-if="hasCollapsibleLore && loreExpanded" class="teammate-buff-description teammate-buff-description--box">
          <p>{{ description }}</p>
        </div>
        <div v-else-if="!hasCollapsibleLore && description && description !== conditionText" class="teammate-buff-description">
          <p>{{ description }}</p>
        </div>
      </template>
      <div v-else class="teammate-buff-description">
        <p>{{ description }}</p>
      </div>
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
        <span>{{ displayStackLabel(group) }}</span>
        <NInputNumber
          class="stack-input"
          :value="runtime.effects?.[group.ruleIds?.[0]]?.stacks ?? group.defaultStacks ?? group.maxStacks ?? 1"
          :min="0" :max="group.maxStacks ?? 99" :step="1" :precision="0"
          :aria-label="displayStackLabel(group)"
          @update:value="emit('stacks', group, Number($event))"
        />
        <span v-if="coveragePercent && Number.isFinite(Number(group.maxStacks))" class="stack-max-unit">/ {{ group.maxStacks }}</span>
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
  border: 1px solid var(--app-radio-card-border);
  border-inline-start: 3px solid transparent;
  border-radius: 10px;
  background: var(--app-radio-card-bg);
  color: var(--app-text);
  box-shadow: var(--app-radio-card-shadow);
  font-size: 13.5px;
  transition: border-color 0.14s ease, background-color 0.14s ease, box-shadow 0.14s ease;
}
.teammate-buff-card:hover {
  border-color: var(--app-radio-card-hover-border);
  background: var(--app-radio-card-hover-bg);
}
.teammate-buff-card.is-selected {
  border-color: var(--app-accent-surface-border);
  border-inline-start-color: var(--app-blue);
  background: var(--app-accent-surface);
}
.teammate-buff-card.is-simulation {
  border-color: var(--app-amber-line);
  border-inline-start-color: var(--app-amber);
  background: color-mix(in srgb, var(--app-amber-soft) 50%, var(--app-panel));
}
.teammate-buff-card.is-compact-aplus.is-expanded .buff-effect-summary {
  flex: 1 1 0;
  height: 0;
  visibility: hidden;
  overflow: hidden;
}
.buff-sim-tag {
  flex: 0 0 auto;
  padding: 2px 7px;
  border: 1px solid var(--app-amber-line);
  border-radius: 999px;
  background: var(--app-amber-soft);
  color: var(--app-amber-strong);
  font-size: 11px;
  font-weight: 700;
  white-space: nowrap;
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
  gap: 5px;
  font-size: 13px;
  font-weight: 500;
  color: var(--app-muted);
  white-space: nowrap;
}
.rule-coverage-control :deep(.n-input-number) { width: 92px; }
.rule-coverage-unit,
.stack-max-unit {
  color: var(--app-muted);
  font-size: 12px;
  font-weight: 650;
  white-space: nowrap;
}
.teammate-buff-meta {
  flex: 1 1 100%;
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}
.teammate-buff-meta-chips {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}
.teammate-condition-pill {
  display: inline-flex;
  align-items: center;
  padding: 2px 7px;
  border: 1px solid var(--app-border);
  border-radius: 6px;
  background: var(--app-panel-muted);
  color: var(--app-text-secondary);
  font-size: 11.5px;
  font-weight: 600;
}
.teammate-lore-toggle {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 2px 7px;
  border: 1px solid var(--app-border);
  border-radius: 6px;
  background: transparent;
  color: var(--app-muted);
  font: inherit;
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
}
.teammate-lore-toggle:hover {
  border-color: var(--app-border-strong);
  color: var(--app-text);
}
.teammate-buff-description {
  flex: 1 1 100%;
  display: flex;
  align-items: flex-end;
  gap: 4px;
  min-width: 0;
  font-size: 12.5px;
  line-height: 20px;
  color: var(--app-muted);
}
.teammate-buff-description--box {
  padding: 7px 9px;
  border-radius: 7px;
  background: var(--app-panel-muted);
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
.teammate-buff-card.is-d1-card {
  gap: 7px 10px;
  padding: 9px 12px;
  border-color: var(--app-radio-card-border);
  border-radius: 9px;
}
.teammate-buff-card.is-d1-card.is-selected {
  border-color: var(--app-accent-surface-border);
  border-inline-start-color: var(--app-blue);
  background: var(--app-accent-surface);
}
.teammate-buff-card.is-d1-card.is-inapplicable {
  border-color: var(--app-border);
  border-inline-start-color: var(--app-amber);
}
.teammate-buff-card.is-d1-card.is-inapplicable.is-selected {
  background: color-mix(in srgb, var(--app-amber-soft) 35%, var(--app-panel));
}
.buff-inapplicable-tag {
  flex: 0 0 auto;
  padding: 2px 7px;
  border: 1px solid var(--app-amber-line);
  border-radius: 999px;
  background: var(--app-amber-soft);
  color: var(--app-amber-strong);
  font-size: 11px;
  font-weight: 700;
  white-space: nowrap;
}
.buff-effect-row-copy {
  flex: 1 1 160px;
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px 8px;
  min-width: 0;
  overflow-wrap: anywhere;
}
.buff-effect-row.is-rule-inapplicable .buff-effect-row-copy > span:first-child {
  color: var(--app-muted);
  text-decoration: line-through;
  text-decoration-color: color-mix(in srgb, var(--app-muted) 65%, transparent);
}
.buff-rule-scope-tag {
  display: inline-flex;
  align-items: center;
  padding: 1px 6px;
  border: 1px solid var(--app-blue-line);
  border-radius: 999px;
  background: var(--app-blue-soft);
  color: var(--app-blue-strong);
  font-size: 11px;
  font-weight: 650;
  line-height: 1.45;
  white-space: nowrap;
}
.buff-rule-scope-tag.is-state {
  border-color: var(--app-border);
  background: var(--app-panel-muted);
  color: var(--app-text-secondary);
}
.buff-rule-scope-tag.is-mismatch {
  border-color: var(--app-amber-line);
  background: var(--app-amber-soft);
  color: var(--app-amber-strong);
}
.teammate-buff-description--direct {
  padding-top: 2px;
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--app-text-secondary);
}
.buff-modifier-line { overflow-wrap: anywhere; }
.buff-follow-status {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 8px;
  padding: 5px 8px;
  border: 1px solid var(--app-blue-line);
  border-radius: 7px;
  background: var(--app-blue-soft);
  color: var(--app-text);
  font-size: 12px;
  font-weight: 600;
  line-height: 1.45;
  overflow-wrap: anywhere;
}
.buff-follow-status.is-inactive {
  border-color: var(--app-amber-line);
  background: var(--app-amber-soft);
  color: var(--app-amber-strong);
}
.buff-follow-enable-btn {
  padding: 2px 8px;
  border: 1px solid currentColor;
  border-radius: 6px;
  background: var(--app-panel);
  color: inherit;
  font: inherit;
  font-size: 11.5px;
  font-weight: 700;
  cursor: pointer;
}
.buff-follow-enable-btn:hover {
  background: var(--app-panel-muted);
}
.buff-follow-enable-btn:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 2px;
}
</style>
