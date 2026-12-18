<script setup lang="ts">
import { computed, ref, watch } from "vue"
import { NButton, NCheckbox, NInputNumber, NModal, NTag } from "naive-ui"
import LayerSlider from "@/components/LayerSlider.vue"
import {
  coverageMaxPercent,
  coverageMinPercent,
  coverageStepPercent,
  coverageToPercent,
  percentToCoverage,
  stripTrailingCoverageText,
} from "@/utils/coveragePercent"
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
import {
  defaultFourPieceRuntimeInputsForSet,
  fourPieceBuffEntriesForSet,
  normalizeFourPieceRuntimeForBuff,
} from "@/utils/fourPieceRuntime"
import { labelOf } from "@/utils/format"

const props = defineProps<{
  show: boolean
  driveDiscSet: any | null
  runtimeInputs: Record<string, any>
}>()

const emit = defineEmits<{
  "update:show": [value: boolean]
  save: [runtimeInputs: Record<string, any>]
}>()

const draftInputs = ref<Record<string, any>>({})

const buffEntries = computed(() => fourPieceBuffEntriesForSet(props.driveDiscSet))

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value ?? null))
}

function hydrateDraft() {
  const next: Record<string, any> = {}
  for (const buff of buffEntries.value) {
    const existing = props.runtimeInputs?.[buff.id]
    next[buff.id] = normalizeFourPieceRuntimeForBuff(
      buff,
      existing ? clone(existing) : defaultRuntimeForBuff(buff),
    )
  }
  draftInputs.value = next
}

watch(
  () => [props.show, props.driveDiscSet?.id],
  ([visible]) => {
    if (visible) hydrateDraft()
  },
  { immediate: true },
)

function runtimeFor(buff: any) {
  return normalizeFourPieceRuntimeForBuff(buff, draftInputs.value[buff.id] ?? defaultRuntimeForBuff(buff))
}

function updateRuntime(buff: any, runtime: any) {
  draftInputs.value = {
    ...draftInputs.value,
    [buff.id]: normalizeFourPieceRuntimeForBuff(buff, runtime),
  }
}

function setRuleEnabled(buff: any, ruleId: string, enabled: boolean) {
  const current = runtimeFor(buff)
  updateRuntime(buff, {
    ...current,
    effects: {
      ...(current.effects ?? {}),
      [ruleId]: {
        ...(current.effects?.[ruleId] ?? {}),
        enabled,
      },
    },
  })
}

function setRuleCoveragePercent(buff: any, rule: any, percent: number | null) {
  const ruleId = effectRuleId(rule)
  const current = runtimeFor(buff)
  const coverage = percentToCoverage(percent, effectRuleCoverage(rule, buff))
  updateRuntime(buff, {
    ...current,
    effects: {
      ...(current.effects ?? {}),
      [ruleId]: {
        ...(current.effects?.[ruleId] ?? {}),
        coverage,
      },
    },
  })
}

function setStackGroupValue(buff: any, group: any, value: number | null) {
  const current = runtimeFor(buff)
  const nextEffects = { ...(current.effects ?? {}) }
  const clamped = Math.max(
    Number(group.min ?? 0),
    Math.min(Number(group.max ?? 0), Math.round(Number(value ?? group.defaultStacks ?? 0))),
  )
  for (const ruleId of group.ruleIds ?? []) {
    nextEffects[ruleId] = {
      ...(nextEffects[ruleId] ?? {}),
      stacks: clamped,
    }
  }
  updateRuntime(buff, {
    ...current,
    effects: nextEffects,
  })
}

function setSourceGroupValue(buff: any, group: any, value: number | null) {
  const current = runtimeFor(buff)
  const nextEffects = { ...(current.effects ?? {}) }
  const num = value === null || value === undefined || !Number.isFinite(Number(value))
    ? Number(group.defaultValue ?? 0)
    : Number(value)
  for (const ruleId of group.ruleIds ?? []) {
    nextEffects[ruleId] = {
      ...(nextEffects[ruleId] ?? {}),
      sourceValue: num,
    }
  }
  updateRuntime(buff, {
    ...current,
    effects: nextEffects,
  })
}

function rowsForBuff(buff: any) {
  const runtime = runtimeFor(buff)
  const hasStacks = runtimeStackGroups(buff).length > 0
  const rules = effectRules(buff)
  const allRulesStacked = rules.length > 0 && rules.every((item: any) => item?.type === "stacked")
  return rules.map((rule: any) => {
    const id = effectRuleId(rule)
    const displayRule = { ...rule, coverage: undefined }
    const displayBuff = { ...buff, coverage: undefined, effects: [displayRule] }
    const coverage = effectRuleCoverage(rule, buff)
    const rawText = storedEffectRuleText(displayRule, runtime, displayBuff)
    return {
      id,
      rule,
      enabled: runtime.effects?.[id]?.enabled !== false,
      coverage,
      coveragePercent: coverage ? coverageToPercent(runtimeCoverageForEffectRule(rule, buff, runtime)) : 100,
      text: stripTrailingCoverageText(rawText, {
        hasCoverage: Boolean(coverage),
        hasStacks,
        allRulesStacked,
      }),
    }
  })
}

function stackGroupsForBuff(buff: any) {
  const runtime = runtimeFor(buff)
  return runtimeStackGroups(buff).map((group: any) => {
    const firstId = group.ruleIds?.[0]
    const value = Number(runtime.effects?.[firstId]?.stacks ?? group.defaultStacks ?? 0)
    return { ...group, value }
  })
}

function sourceGroupsForBuff(buff: any) {
  const runtime = runtimeFor(buff)
  return runtimeSourceGroups(buff)
    .filter((group: any) => group.sourceKind !== "outOfCombatStat")
    .map((group: any) => {
      const firstId = group.ruleIds?.[0]
      const value = Number(runtime.effects?.[firstId]?.sourceValue ?? group.defaultValue ?? 0)
      return { ...group, value }
    })
}

function resetDefaults() {
  if (!props.driveDiscSet) return
  draftInputs.value = defaultFourPieceRuntimeInputsForSet(props.driveDiscSet)
}

function applyAndClose() {
  emit("save", clone(draftInputs.value))
  emit("update:show", false)
}
</script>

<template>
  <NModal
    :show="show"
    preset="card"
    :title="driveDiscSet ? `${labelOf(driveDiscSet)} · 4 件套触发设置` : '4 件套触发设置'"
    class="calculation-modal"
    style="width: min(640px, calc(100vw - 24px)); max-width: 640px"
    @update:show="emit('update:show', $event)"
  >
    <div class="custom-4pc-body calculation-modal-body ui-layout-scope" data-layout-surface="custom-4pc-trigger">
      <div v-if="!buffEntries.length" class="empty-state">当前 4 件套暂无可调整的战斗触发规则。</div>
      <div v-else class="custom-4pc-list">
        <article v-for="buff in buffEntries" :key="buff.id" class="custom-4pc-card">
          <div class="custom-4pc-card-head">
            <strong>{{ labelOf(driveDiscSet) }}</strong>
            <NTag size="small" :bordered="false">{{ buff.part === "team" ? "团队效果" : "装备者效果" }}</NTag>
          </div>
          <p v-if="localizedText(buff.description)" class="custom-4pc-desc">{{ localizedText(buff.description) }}</p>

          <div v-if="stackGroupsForBuff(buff).length" class="custom-4pc-groups">
            <div v-for="group in stackGroupsForBuff(buff)" :key="group.key" class="custom-4pc-group-row">
              <span class="custom-4pc-group-label">{{ group.label || "层数" }}</span>
              <LayerSlider
                :value="group.value"
                :min="group.min ?? 0"
                :max="group.max ?? 1"
                :step="group.step ?? 1"
                @update:value="(value: number) => setStackGroupValue(buff, group, value)"
              />
            </div>
          </div>

          <div v-if="sourceGroupsForBuff(buff).length" class="custom-4pc-groups">
            <div v-for="group in sourceGroupsForBuff(buff)" :key="group.key" class="custom-4pc-group-row">
              <span class="custom-4pc-group-label">{{ group.label || "来源数值" }}</span>
              <NInputNumber
                size="small"
                :value="group.value"
                :min="group.min ?? 0"
                :max="group.max ?? undefined"
                :step="group.step ?? 1"
                @update:value="value => setSourceGroupValue(buff, group, value)"
              />
            </div>
          </div>

          <div class="custom-4pc-rules">
            <div v-for="row in rowsForBuff(buff)" :key="row.id" class="custom-4pc-rule-row">
              <NCheckbox
                :checked="row.enabled"
                @update:checked="checked => setRuleEnabled(buff, row.id, checked)"
              >
                <span class="custom-4pc-rule-text">{{ row.text }}</span>
              </NCheckbox>
              <div v-if="row.coverage" class="custom-4pc-coverage">
                <span>覆盖率</span>
                <NInputNumber
                  size="tiny"
                  :disabled="!row.enabled"
                  :value="row.coveragePercent"
                  :min="coverageMinPercent(row.coverage)"
                  :max="coverageMaxPercent(row.coverage)"
                  :step="coverageStepPercent(row.coverage)"
                  @update:value="val => setRuleCoveragePercent(buff, row.rule, val)"
                >
                  <template #suffix>%</template>
                </NInputNumber>
              </div>
            </div>
          </div>
        </article>
      </div>
    </div>

    <template #footer>
      <div class="drawer-footer calculation-modal-footer custom-4pc-footer">
        <NButton v-if="buffEntries.length" size="small" @click="resetDefaults">恢复默认</NButton>
        <div class="custom-4pc-footer-right">
          <NButton size="small" @click="emit('update:show', false)">取消</NButton>
          <NButton size="small" type="primary" data-testid="custom-4pc-apply" @click="applyAndClose">应用设置</NButton>
        </div>
      </div>
    </template>
  </NModal>
</template>

<style scoped>
.custom-4pc-list {
  display: grid;
  gap: 12px;
}

.custom-4pc-card {
  display: grid;
  gap: 10px;
  padding: 12px;
  border: 1px solid var(--app-accent-surface-border);
  border-radius: 10px;
  background: var(--app-accent-surface);
}

.custom-4pc-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.custom-4pc-desc {
  margin: 0;
  color: var(--app-text-secondary);
  font-size: 12.5px;
  line-height: 1.5;
}

.custom-4pc-groups {
  display: grid;
  gap: 8px;
}

.custom-4pc-group-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.custom-4pc-group-label {
  font-size: 12.5px;
  color: var(--app-text-secondary);
}

.custom-4pc-rules {
  display: grid;
  gap: 8px;
}

.custom-4pc-rule-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid var(--app-border);
  background: var(--app-panel);
}

.custom-4pc-rule-text {
  font-size: 12.5px;
  line-height: 1.45;
}

.custom-4pc-coverage {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--app-text-secondary);
}

.custom-4pc-coverage :deep(.n-input-number) {
  width: 96px;
}

.custom-4pc-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
}

.custom-4pc-footer-right {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin-left: auto;
}
</style>
