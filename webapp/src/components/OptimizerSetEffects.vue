<script setup lang="ts">
import { computed, ref } from "vue"
import { NCheckbox, NInputNumber } from "naive-ui"
import { ChevronDown } from "lucide-vue-next"
import LayerSlider from "@/components/LayerSlider.vue"
import {
  effectRuleCoverage, effectRuleId, effectRules, localizedText, runtimeCoverageForEffectRule,
  runtimeSourceGroups, runtimeStackGroups, storedEffectRuleText,
} from "@core/shared-combat.js"
import {
  coverageMaxPercent, coverageMinPercent, coverageStepPercent, coverageToPercent, percentToCoverage, stripTrailingCoverageText,
} from "@/utils/coveragePercent"
import { normalizeFourPieceRuntimeForBuff } from "@/utils/fourPieceRuntime"

const props = defineProps<{
  buffs: any[]
  runtimeInputs: Record<string, any>
}>()
const emit = defineEmits<{ update: [id: string, runtime: any] }>()
const expanded = ref(true)
const showDescription = ref(false)
const separate = ref(false)
const name = computed(() => localizedText(props.buffs[0].setName ?? props.buffs[0].name))
const description = computed(() => localizedText(props.buffs[0].description) || localizedText(props.buffs[0].condition))

const parts = computed(() => props.buffs.map(buff => {
  const runtime = normalizeFourPieceRuntimeForBuff(buff, props.runtimeInputs[buff.id])
  const stacks = runtimeStackGroups(buff)
  const sources = runtimeSourceGroups(buff)
  const rules = effectRules(buff)
  const allRulesStacked = rules.every((rule: any) => rule.type === "stacked")
  const baseDamage = new Set<string>()
  const rows = rules.map((rule: any) => {
    const id = effectRuleId(rule)
    const coverage = effectRuleCoverage(rule, buff)
    // Show full-strength bonuses alongside the independent coverage controls.
    const displayRule = { ...rule, coverage: undefined }
    const raw = storedEffectRuleText(displayRule, runtime, { ...buff, coverage: undefined, effects: [displayRule] })
    const text = stripTrailingCoverageText(raw, { hasCoverage: !!coverage, hasStacks: !!stacks.length, allRulesStacked })
      .replace(/^百分比(攻击力|防御力|生命值)%/u, "$1").replace(/%(?= [+-])/gu, "")
      .replace(/^技能目标伤害加成 ([+-][\d.]+%)（技能：([^）]+)）/u, (_, value, targets) =>
        targets.replaceAll("；", "、") + "伤害 " + value)
    const condition = localizedText(rule.condition)
    const extra = condition && baseDamage.has(text)
    if (!condition && rule.stat === "dmgBonus" && rule.type === "fixed") baseDamage.add(text)
    const label = extra ? text.replace(/^.+伤害 (\+[\d.]+%)$/u, "额外增伤 $1") : text
    return {
      id, text: label, coverage, condition, enabled: runtime.effects[id]?.enabled !== false,
      percent: coverageToPercent(runtimeCoverageForEffectRule(rule, buff, runtime)),
    }
  })
  // Only a single, explicitly shared stack group is evidence of a common trigger.
  // Equal percentages alone don't imply two effects should be linked.
  const first = rows[0]
  const canLink = rows.length > 1 && first.coverage && allRulesStacked && stacks.length === 1
    && rows.every((row: any) => row.enabled && row.coverage && row.percent === first.percent
      && coverageMinPercent(row.coverage) === coverageMinPercent(first.coverage)
      && coverageMaxPercent(row.coverage) === coverageMaxPercent(first.coverage)
      && coverageStepPercent(row.coverage) === coverageStepPercent(first.coverage))
  const linked = canLink && !separate.value
  const summary = [
    ...stacks.map((group: any) => runtime.effects[group.ruleIds[0]].stacks + " 层"),
    ...rows.map((row: any) => {
      if (!row.enabled) return row.text + "（已关闭）"
      return row.text + (row.coverage && !canLink ? " · 覆盖率 " + row.percent + "%" : "")
    }),
    ...(canLink ? ["覆盖率 " + first.percent + "%"] : []),
  ].join("　")
  return {
    buff, runtime, stacks, sources, rows, canLink, linked, summary,
    label: buff.part === "team" ? "团队" : props.buffs.length > 1 ? "自身" : "",
    controls: linked ? [{ ...first, text: rows.map((row: any) => row.text).join("　") }] : rows,
  }
}))

function patchRules(part: typeof parts.value[number], ids: string[], changes: Record<string, unknown>) {
  const effects = { ...part.runtime.effects }
  for (const id of ids) effects[id] = { ...effects[id], ...changes }
  emit("update", part.buff.id, { ...part.runtime, effects })
}

function changeCoverage(part: typeof parts.value[number], row: any, percent: number | null) {
  const ids = part.linked ? part.rows.map((item: any) => item.id) : [row.id]
  patchRules(part, ids, { coverage: percentToCoverage(percent, row.coverage) })
}
</script>

<template>
  <article class="optimizer-runtime-card" :class="{ collapsed: !expanded }">
    <header>
      <button type="button" class="set-toggle" :aria-expanded="expanded" @click="expanded = !expanded">
        <img v-if="buffs[0].icon" :src="buffs[0].icon" alt="" width="30" height="30">
        <strong>{{ name }}</strong>
        <ChevronDown :size="15" aria-hidden="true" />
      </button>
      <button
        v-if="expanded && description"
        class="secondary-action"
        type="button"
        :aria-expanded="showDescription"
        @click="showDescription = !showDescription"
      >{{ showDescription ? "收起说明" : "查看说明" }}</button>
    </header>
    <p v-if="expanded && showDescription" class="description">{{ description }}</p>
    <div v-for="part in parts" :key="part.buff.id" class="effect-part">
      <span v-if="part.label" class="part-label">{{ part.label }}</span>
      <p v-if="!expanded" class="effect-summary">{{ part.summary }}</p>
      <div v-else class="effect-body" :class="{ compact: part.linked }">
        <div v-for="row in part.controls" :key="row.id" class="effect-row" :class="{ disabled: !row.enabled }">
          <div class="effect-copy">
            <span class="optimizer-effect-value">{{ row.text }}</span>
            <small v-if="!part.linked && row.condition && part.rows.length > 1">{{ row.condition }}</small>
          </div>
          <div class="rule-actions">
            <button v-if="part.linked" class="secondary-action" type="button" @click="separate = true">分别设置</button>
            <NCheckbox v-else :checked="row.enabled" @update:checked="patchRules(part, [row.id], { enabled: $event })">
              启用<span class="v3-sr-only">{{ name }} {{ part.label }} {{ row.text }} {{ row.condition }}</span>
            </NCheckbox>
            <div v-if="row.coverage" class="optimizer-rule-coverage-control">
              <span>覆盖率</span>
              <NInputNumber
                :value="row.percent"
                :input-props="{ 'aria-label': name + ' ' + row.text + '覆盖率（%）' }"
                :min="coverageMinPercent(row.coverage)"
                :max="coverageMaxPercent(row.coverage)"
                :step="coverageStepPercent(row.coverage)"
                :disabled="!row.enabled"
                size="small"
                @update:value="changeCoverage(part, row, $event)"
              ><template #suffix>%</template></NInputNumber>
            </div>
          </div>
        </div>
        <div v-if="part.sources.length || part.stacks.length" class="parameters">
          <div v-for="group in part.stacks" :key="group.key" class="optimizer-runtime-layer">
            <LayerSlider
              :label="group.label || '层数'"
              :value="part.runtime.effects[group.ruleIds[0]].stacks ?? group.defaultStacks ?? group.maxStacks ?? 1"
              :max="group.maxStacks ?? 99"
              @update:value="patchRules(part, group.ruleIds, { stacks: $event })"
            />
          </div>
          <div v-for="group in part.sources" :key="group.key" class="source-field">
            {{ group.label || "来源数值" }}
            <NInputNumber
              :value="part.runtime.effects[group.ruleIds[0]].sourceValue ?? group.defaultValue ?? 0"
              :input-props="{ 'aria-label': group.label || '来源数值' }"
              :min="Number.isFinite(group.min) ? group.min : undefined"
              :max="Number.isFinite(group.max) ? group.max : undefined"
              size="small"
              @update:value="patchRules(part, group.ruleIds, { sourceValue: Number($event) })"
            />
          </div>
          <button v-if="part.canLink && separate" type="button" class="secondary-action" @click="separate = false">合并设置</button>
        </div>
      </div>
    </div>
  </article>
</template>

<style scoped>
.optimizer-runtime-card {
  padding: 10px 14px;
  background: var(--app-panel-muted);
  border: 1px solid var(--app-border);
  border-radius: 10px;
  overflow-wrap: anywhere;
  container: set-card / inline-size;
}
@container ui-layout (min-width: 630px) {
  .collapsed {
    display: grid;
    grid-template-columns: max-content minmax(0, 1fr);
    gap: 2px 16px;
    align-items: center;
  }
  .collapsed .effect-part { grid-column: 2; display: flex; align-items: baseline; gap: 6px; }
  .collapsed .effect-part, .collapsed .effect-summary { margin: 0; }
  .collapsed .part-label { flex-shrink: 0; }
}
.optimizer-runtime-card + .optimizer-runtime-card { margin-top: 8px; }
header, .set-toggle, .effect-row, .rule-actions, .parameters, .optimizer-rule-coverage-control, .source-field {
  display: flex;
  align-items: center;
  gap: 8px;
}
header, .effect-row { justify-content: space-between; }
button {
  padding: 0;
  border: none;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
button:focus-visible { outline: var(--app-focus-ring); outline-offset: 2px; }
button:hover { color: var(--app-blue-strong); }
.set-toggle {
  flex: 1;
  min-width: 0;
  min-height: 28px;
  font-size: 14px;
  text-align: left;
}
.set-toggle img { border-radius: 50%; }
.set-toggle svg { color: var(--app-muted); }
.set-toggle[aria-expanded="true"] svg { transform: rotate(180deg); }
.secondary-action {
  font-size: 12px;
  font-weight: 600;
  color: var(--app-text-secondary);
  min-height: 28px;
}
.description, .effect-summary {
  margin: 5px 0 0;
  color: var(--app-text-secondary);
  font-size: 12px;
  line-height: 1.6;
}
.effect-part { margin-top: 5px; }
.part-label { font-size: 12px; color: var(--app-muted); }
.effect-row { min-height: 32px; }
.effect-row + .effect-row { margin-top: 5px; }
.optimizer-effect-value { font-weight: 650; }
.effect-copy small { display: block; color: var(--app-muted); font-size: 12px; }
.disabled .optimizer-effect-value { color: var(--app-muted); text-decoration: line-through; }
.rule-actions, .parameters { flex-wrap: wrap; gap: 6px 16px; }
.rule-actions { flex-shrink: 0; }
.rule-actions :deep(.n-checkbox), .optimizer-rule-coverage-control, .source-field {
  font-size: 12px;
  color: var(--app-text-secondary);
}
.optimizer-rule-coverage-control :deep(.n-input-number) { width: 108px; }
.source-field :deep(.n-input-number) { width: 124px; }
.parameters { margin-top: 4px; }
.optimizer-runtime-layer { flex: 1 1 230px; max-width: 370px; }
.optimizer-runtime-layer :deep(.layer-slider) {
  display: flex;
  align-items: center;
  gap: 12px;
  border: 0;
  background: transparent;
  padding: 0;
  width: 100%;
}
.optimizer-runtime-layer :deep(.layer-slider-head) { font-weight: 500; color: var(--app-text-secondary); }
.optimizer-runtime-layer :deep(.layer-slider-body) { flex: 1; display: flex; min-width: 80px; gap: 8px; padding: 0; }
.optimizer-runtime-layer :deep(.layer-slider-bubble) {
  order: 1;
  position: static;
  background: transparent;
  color: var(--app-text);
  transform: none;
  min-width: 18px;
  padding: 0;
}
.optimizer-runtime-layer :deep(.layer-slider-bubble::after) { display: none; }
@container set-card (min-width: 580px) {
  .compact {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    row-gap: 4px;
  }
  .compact .effect-row, .compact .rule-actions { display: contents; }
  .compact .effect-copy { align-self: center; }
  .compact .secondary-action { justify-self: end; }
  .compact .parameters { grid-row: 2; grid-column: 1; margin: 0; }
  .compact .optimizer-rule-coverage-control { grid-row: 2; grid-column: 2; }
}
@container set-card (max-width: 579px) {
  .effect-row { flex-direction: column; align-items: stretch; gap: 4px; }
  .effect-row + .effect-row { border-top: 1px solid var(--app-border); padding-top: 8px; margin-top: 8px; }
  .rule-actions { justify-content: space-between; }
  .source-field { flex-wrap: wrap; }
}
</style>
