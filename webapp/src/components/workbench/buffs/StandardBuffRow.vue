<script setup lang="ts">
import { computed } from "vue"
import { NCheckbox, NInputNumber, NRadioButton, NRadioGroup } from "naive-ui"
import ExpandToggle from "@/components/ExpandToggle.vue"
import ImageAvatar from "@/components/ImageAvatar.vue"
import LayerSlider from "@/components/LayerSlider.vue"
import SkillTargetText from "./SkillTargetText.vue"
import { thumbnailForBuff } from "@/utils/assets"
import { buffDisplayName, buffSubtitle } from "@/utils/format"
import {
  runtimeParameterDefinitions,
  runtimeSourceGroups,
  runtimeStackGroups,
} from "@core/shared-combat.js"
import type { BuffEffectRow } from "./useBuffDraftSession"
import type { FollowBuffCoverageStatus } from "@/utils/sharedMechanismUi"
import {
  buffConditionText,
  hasCollapsibleLore,
  hasIndependentRuleControls,
  hasRuntimeControls,
  modifierLinesFor,
  ruleCoverageMaxPercent,
  ruleCoverageMinPercent,
  ruleCoverageStepPercent,
  runtimeParameterLabel,
} from "./buffPickerHelpers"

const props = withDefaults(defineProps<{
  buff: any
  selected: boolean
  expanded: boolean
  summary: string
  runtime: any
  effectRows: BuffEffectRow[]
  loreExpanded: boolean
  selectable?: boolean
  avatarSize?: number
  coverageFollow?: FollowBuffCoverageStatus | null
  ruleCoveragePercent: (rule: any, buff: any) => number
  runtimeParameterValue: (buff: any, definition: any) => any
}>(), {
  selectable: true,
  avatarSize: 30,
})

const emit = defineEmits<{
  toggle: [checked: boolean]
  "toggle-expand": []
  "toggle-lore": []
  "update-parameter": [definition: any, value: unknown]
  "update-rule-enabled": [rule: any, enabled: boolean]
  "update-rule-coverage": [row: BuffEffectRow, percent: number | null]
  "update-source-value": [group: any, value: number]
  "update-stacks": [group: any, value: number]
  "enable-follow-target": [targetBuffId: string]
}>()

const displayName = computed(() => buffDisplayName(props.buff))
const subtitle = computed(() => buffSubtitle(props.buff))
const avatarSrc = computed(() => thumbnailForBuff(props.buff))
const parameterDefinitions = computed(() => runtimeParameterDefinitions(props.buff))
const modifiers = computed(() => modifierLinesFor(props.buff))
const sourceGroups = computed(() => runtimeSourceGroups(props.buff))
const stackGroups = computed(() => runtimeStackGroups(props.buff))
const conditionText = computed(() => buffConditionText(props.buff))
const collapsibleLore = computed(() => hasCollapsibleLore(props.buff))
const showRuntimeGrid = computed(() => hasRuntimeControls(props.buff))
const independentRules = computed(() => hasIndependentRuleControls(props.buff))
</script>

<template>
  <article
    class="buff-row standard-buff-row"
    :data-buff-id="buff.id"
    :class="{
      'is-selected': selected,
      'is-expanded': expanded,
      'is-selectable': selectable,
    }"
  >
    <div class="buff-row-main">
      <NCheckbox
        v-if="selectable"
        class="buff-check"
        :aria-label="displayName"
        :checked="selected"
        @update:checked="emit('toggle', Boolean($event))"
      />
      <button
        v-if="selectable"
        type="button"
        class="buff-row-toggle"
        :aria-pressed="selected"
        @click="emit('toggle', !selected)"
      >
        <ImageAvatar :src="avatarSrc" :name="displayName" :size="avatarSize" round />
        <span class="buff-copy">
          <strong :title="displayName">{{ displayName }}</strong>
          <small class="buff-effect-summary" :title="`${summary}\n${subtitle}`">{{ summary }}</small>
        </span>
      </button>
      <span v-else class="buff-row-toggle is-static">
        <ImageAvatar :src="avatarSrc" :name="displayName" :size="avatarSize" round />
        <span class="buff-copy">
          <strong :title="displayName">{{ displayName }}</strong>
          <small class="buff-effect-summary" :title="`${summary}\n${subtitle}`">{{ summary }}</small>
        </span>
      </span>
      <ExpandToggle
        class="buff-expand-toggle"
        :expanded="expanded"
        :aria-label="`${expanded ? '收起' : '展开'}${displayName}详情`"
        @toggle="emit('toggle-expand')"
      />
    </div>

    <div v-if="expanded && parameterDefinitions.length" class="buff-runtime-parameters">
      <label v-for="definition in parameterDefinitions" :key="definition.id" class="buff-runtime-parameter">
        <span>{{ runtimeParameterLabel(definition) }}</span>
        <NRadioGroup :value="runtimeParameterValue(buff, definition)" size="small">
          <NRadioButton
            v-for="value in definition.values ?? []"
            :key="String(value)"
            :value="value"
            :label="String(value)"
            @click="emit('update-parameter', definition, value)"
          />
        </NRadioGroup>
      </label>
    </div>

    <div v-if="expanded && (effectRows.length || modifiers.length)" class="buff-effect-lines">
      <div
        v-for="row in effectRows"
        :key="row.id"
        class="buff-effect-row"
        :class="{ 'is-disabled': independentRules && !row.enabled }"
      >
        <SkillTargetText :text="row.text" />
        <div v-if="independentRules" class="rule-runtime-controls">
          <NCheckbox
            class="rule-enabled-control"
            :checked="row.enabled"
            :disabled="selectable && !selected"
            @update:checked="emit('update-rule-enabled', row.rule, Boolean($event))"
          >启用</NCheckbox>
          <label v-if="row.coverage" class="rule-coverage-control">
            <span>覆盖率</span>
            <NInputNumber
              :value="ruleCoveragePercent(row.rule, buff)"
              :min="ruleCoverageMinPercent(row.coverage)"
              :max="ruleCoverageMaxPercent(row.coverage)"
              :step="ruleCoverageStepPercent(row.coverage)"
              :disabled="(selectable && !selected) || !row.enabled"
              size="small"
              @update:value="emit('update-rule-coverage', row, $event)"
            />
            <span class="rule-coverage-unit">%</span>
          </label>
        </div>
        <label v-else-if="row.coverage" class="rule-coverage-control">
          <span>覆盖率</span>
          <NInputNumber
            :value="ruleCoveragePercent(row.rule, buff)"
            :min="ruleCoverageMinPercent(row.coverage)"
            :max="ruleCoverageMaxPercent(row.coverage)"
            :step="ruleCoverageStepPercent(row.coverage)"
            :disabled="selectable && !selected"
            size="small"
            @update:value="emit('update-rule-coverage', row, $event)"
          />
          <span class="rule-coverage-unit">%</span>
        </label>
      </div>
      <span v-for="(line, index) in modifiers" :key="`modifier-${index}-${line}`">{{ line }}</span>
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
          @click="emit('enable-follow-target', coverageFollow.targetBuffId)"
        >启用「{{ coverageFollow.targetName }}」</button>
      </div>
    </div>

    <div v-if="expanded" class="buff-detail-meta">
      <span v-if="conditionText" class="buff-condition-pill">条件：{{ conditionText }}</span>
      <template v-if="collapsibleLore">
        <button
          type="button"
          class="buff-lore-toggle"
          data-testid="buff-lore-toggle"
          :aria-expanded="loreExpanded"
          @click="emit('toggle-lore')"
        >{{ loreExpanded ? '收起原文 ▴' : '原文说明 ▾' }}</button>
        <div v-if="loreExpanded" class="buff-detail-description">{{ subtitle }}</div>
      </template>
      <div v-else-if="!conditionText && subtitle" class="buff-detail-description">{{ subtitle }}</div>
    </div>

    <div v-if="expanded && showRuntimeGrid" class="runtime-grid" data-layout-surface="buff-runtime">
      <div v-for="group in sourceGroups" :key="group.key" class="metric runtime-metric ui-field" data-layout-field>
        <dt>{{ group.label || "来源数值" }}</dt>
        <dd>
          <NInputNumber
            :value="runtime.effects?.[group.ruleIds?.[0]]?.sourceValue ?? group.defaultValue ?? 0"
            :min="Number.isFinite(group.min) ? group.min : undefined"
            :max="Number.isFinite(group.max) ? group.max : undefined"
            :step="Number.isFinite(group.step) ? group.step : undefined"
            size="small"
            @update:value="emit('update-source-value', group, Number($event))"
          />
        </dd>
      </div>
      <div v-for="group in stackGroups" :key="group.key" class="metric layer-metric ui-field" data-layout-field>
        <dd>
          <LayerSlider
            :label="group.label || '层数'"
            :value="runtime.effects?.[group.ruleIds?.[0]]?.stacks ?? group.defaultStacks ?? group.maxStacks ?? 1"
            :min="0"
            :max="group.maxStacks ?? 99"
            :step="1"
            @update:value="emit('update-stacks', group, Number($event))"
          />
        </dd>
      </div>
    </div>
  </article>
</template>

<style scoped>
.standard-buff-row {
  display: grid;
  gap: 8px;
  min-height: 52px;
  padding: 7px 11px;
  border: 1px solid var(--app-radio-card-border);
  border-inline-start: 3px solid transparent;
  border-radius: 10px;
  background: var(--app-radio-card-bg);
  box-shadow: var(--app-radio-card-shadow);
  transition:
    border-color 0.14s ease,
    background-color 0.14s ease,
    box-shadow 0.14s ease;
}

.standard-buff-row.is-selectable:hover {
  border-color: var(--app-radio-card-hover-border);
  background: var(--app-radio-card-hover-bg);
}

.standard-buff-row.is-selected {
  border-color: var(--app-accent-surface-border);
  border-inline-start-color: var(--app-blue);
  background: var(--app-accent-surface);
}

.buff-row-main {
  display: flex;
  gap: 10px;
  align-items: center;
  min-height: 36px;
}

.buff-check {
  flex: 0 0 auto;
}

.buff-check :deep(.n-checkbox-box-wrapper) {
  width: 24px;
  height: 24px;
}

.buff-check :deep(.n-checkbox-box) {
  width: 19px;
  height: 19px;
  border: 2px solid var(--app-radio-card-radio-border);
  border-radius: 5px;
  background: transparent;
}

.buff-check :deep(.n-checkbox-box:hover) {
  border-color: var(--app-blue);
}

.buff-check.n-checkbox--checked :deep(.n-checkbox-box),
.buff-check.n-checkbox--indeterminate :deep(.n-checkbox-box) {
  border-color: var(--app-blue);
  background: var(--app-blue);
}

.buff-check.n-checkbox--checked :deep(.n-checkbox-icon),
.buff-check.n-checkbox--indeterminate :deep(.n-checkbox-icon) {
  color: var(--app-accent-on);
  opacity: 1;
}

.buff-check.n-checkbox--checked :deep(.check-icon path) {
  fill: var(--app-accent-on);
}

.buff-row-toggle {
  flex: 1 1 auto;
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  min-height: 36px;
  padding: 2px 4px;
  border: 1px solid transparent;
  border-radius: var(--app-radius-sm);
  background: transparent;
  color: inherit;
  text-align: left;
}

.buff-row-toggle :deep(.avatar) {
  flex: 0 0 auto;
}

button.buff-row-toggle {
  cursor: pointer;
}

button.buff-row-toggle:hover {
  border-color: var(--app-blue-line);
  background: var(--app-blue-soft);
}

button.buff-row-toggle:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 2px;
}

.buff-row-toggle.is-static {
  padding-left: 0;
}

.buff-copy {
  flex: 1 1 auto;
  display: grid;
  gap: 3px;
  min-width: 0;
}

.buff-copy strong {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.buff-copy small {
  color: var(--app-muted);
  line-height: 1.45;
  overflow-wrap: anywhere;
  white-space: normal;
}

.buff-copy small.buff-effect-summary,
.buff-effect-summary {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.buff-runtime-parameters {
  display: flex;
  min-width: 0;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  padding: 10px 12px;
  border: 1px solid var(--app-border);
  border-radius: 6px;
  background: var(--app-panel-muted);
}

.buff-runtime-parameter {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 10px;
  color: var(--app-muted);
  font-size: 13px;
}

.buff-runtime-parameter span {
  white-space: nowrap;
}

.buff-effect-lines {
  display: grid;
  gap: 5px;
  color: var(--app-text);
  font-size: 14px;
  font-weight: 750;
  line-height: 1.5;
}

.buff-effect-lines span {
  min-width: 0;
  overflow-wrap: anywhere;
}

.buff-follow-status {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 8px;
  padding: 6px 9px;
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

.buff-effect-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 10px;
  align-items: center;
  padding-bottom: 6px;
  border-bottom: 1px solid var(--app-border);
}

.buff-effect-row.is-disabled > span {
  color: var(--app-muted);
  font-weight: 650;
}

.rule-runtime-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 7px 14px;
}

.rule-enabled-control {
  font-size: 12px;
  font-weight: 650;
}

.rule-coverage-control {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--app-muted);
  font-size: 12px;
  font-weight: 650;
  white-space: nowrap;
}

.rule-coverage-control :deep(.n-input-number) {
  width: 96px;
}

.rule-coverage-unit {
  color: var(--app-muted);
  font-size: 12px;
  font-weight: 600;
}

.buff-detail-meta {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
}

.buff-condition-pill {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border: 1px solid var(--app-border);
  border-radius: 6px;
  background: var(--app-panel-muted);
  color: var(--app-text-secondary);
  font-size: 12px;
  font-weight: 600;
}

.buff-lore-toggle {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border: 1px solid var(--app-border);
  border-radius: 6px;
  background: var(--app-panel-muted);
  color: var(--app-muted);
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: border-color 0.12s ease, color 0.12s ease, background-color 0.12s ease;
}

.buff-lore-toggle:hover {
  border-color: var(--app-border-strong);
  color: var(--app-text);
}

.buff-lore-toggle:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 2px;
}

.buff-detail-description {
  width: 100%;
  padding: 8px 12px;
  border-radius: var(--app-radius-sm);
  background: var(--app-panel-muted);
  color: var(--app-muted);
  font-size: 12.5px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}

.runtime-grid {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 8px 10px;
}

.runtime-metric {
  display: grid;
  width: max-content;
  max-width: 100%;
  min-width: 0;
}

.runtime-metric :deep(.n-input-number) {
  width: 108px;
  max-width: 100%;
}

.runtime-grid .layer-metric {
  flex: 1 1 260px;
  min-width: min(100%, 260px);
}

@container ui-layout (max-width: 720px) {
  .buff-row-main {
    flex-wrap: wrap;
  }

  .buff-effect-row {
    grid-template-columns: 1fr;
  }

  .rule-coverage-control {
    justify-content: flex-start;
  }

  .rule-runtime-controls {
    justify-content: flex-start;
  }
}
</style>
