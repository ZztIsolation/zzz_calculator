<script setup lang="ts">
import { computed } from "vue"
import { ArrowDown, ArrowUp, Plus, X } from "lucide-vue-next"
import { isPercentPanelStat } from "@core/panelStats.js"
import {
  MAX_OPTIMIZATION_PRIORITIES,
  priorityStatsForAgent,
  resolveMechanismCapTarget,
  type OptimizationPriorityRule,
  type PriorityResolutionContext,
} from "@core/optimizer-objectives.js"
import {
  formatPriorityChain,
  formatPriorityUiTarget,
  outOfCombatPriorityStatLabel,
  shortPriorityStatLabel,
} from "@/utils/optimizerObjectives"

export interface MechanismPriorityCandidate {
  mechanismId: string
  mechanismName: string
  stat: string
  value: number
  capValue?: number
}

const props = withDefaults(defineProps<{
  modelValue: OptimizationPriorityRule[]
  agent?: any
  meta?: any
  priorityContext?: PriorityResolutionContext
  disabled?: boolean
  allowMechanismSource?: boolean
  mechanismCandidates?: MechanismPriorityCandidate[]
  showPreview?: boolean
}>(), {
  disabled: false,
  allowMechanismSource: false,
  mechanismCandidates: () => [],
  showPreview: true,
})

const emit = defineEmits<{
  "update:modelValue": [value: OptimizationPriorityRule[]]
}>()

const statOptions = computed(() => priorityStatsForAgent(props.agent).map(item => ({
  ...item,
  label: outOfCombatPriorityStatLabel(item.key, props.meta),
  percentage: isPercentPanelStat(item.key),
})))

const effectiveContext = computed<PriorityResolutionContext>(() => ({
  ...(props.priorityContext ?? {}),
  agent: props.priorityContext?.agent ?? props.agent,
  percentUnit: "percent",
}))

const statRows = computed(() => (props.modelValue ?? []).filter(item => item.type !== "output"))
const resolvedRowMeta = computed(() => statRows.value.map(row => {
  if (row.type !== "reach" || row.targetSource?.kind !== "mechanismCap") {
    return { dynamic: false, value: row.value ?? null, mechanismName: null as string | null }
  }
  const resolved = resolveMechanismCapTarget(effectiveContext.value.agent, row.targetSource, {
    ...effectiveContext.value,
    stat: String(row.stat ?? ""),
  })
  return {
    dynamic: true,
    value: resolved?.value ?? null,
    mechanismName: resolved?.mechanismName ?? null,
  }
}))
const canAddMore = computed(() => statRows.value.length < MAX_OPTIMIZATION_PRIORITIES - 1)
const previewText = computed(() => {
  if (!statRows.value.length) return "未配置属性目标（将按输出最大化排序）"
  if (resolvedRowMeta.value.some(meta => meta.dynamic && meta.value == null)) {
    return "存在已失效的动态机制目标，请修正后保存"
  }
  return formatPriorityChain([...statRows.value, { type: "output" }], props.meta, effectiveContext.value)
})

function defaultReachValue(stat: string): number {
  const defaults: Record<string, number> = {
    hp: 26000,
    atk: 3000,
    def: 1500,
    impact: 180,
    critRate: 50,
    critDmg: 120,
    penFlat: 50,
    penRatio: 24,
    anomalyProficiency: 300,
    anomalyMastery: 160,
    energyRegen: 2.0,
    sheerForce: 2000,
    lacerationDmg: 180,
  }
  return defaults[stat] ?? 100
}

function statMetaFor(stat: string | null | undefined) {
  return statOptions.value.find(item => item.key === stat) ?? statOptions.value[0]
}

function showSourceToggleFor(row: OptimizationPriorityRule): boolean {
  return props.allowMechanismSource
    && row.type === "reach"
    && (props.mechanismCandidates.length > 0 || row.targetSource?.kind === "mechanismCap")
}

function isMechanismSourceRow(row: OptimizationPriorityRule): boolean {
  return row.type === "reach" && row.targetSource?.kind === "mechanismCap"
}

function mechanismOptionLabel(candidate: MechanismPriorityCandidate): string {
  const statShort = shortPriorityStatLabel(candidate.stat, props.meta)
  const valText = formatPriorityUiTarget(candidate.stat, candidate.value)
  return `${candidate.mechanismName}（${statShort} ${valText}）`
}

function hasCandidateForMechanism(mechanismId: string | undefined): boolean {
  if (!mechanismId) return false
  return props.mechanismCandidates.some(item => item.mechanismId === mechanismId)
}

function commitRows(rows: OptimizationPriorityRule[]) {
  if (!rows.length) {
    emit("update:modelValue", [])
    return
  }
  emit("update:modelValue", [...rows, { type: "output" }])
}

function addRow() {
  if (props.disabled || !canAddMore.value) return
  const usedMax = new Set(statRows.value.filter(item => item.type === "maximize").map(item => item.stat))
  const usedAny = new Set(statRows.value.map(item => item.stat))
  const candidate = statOptions.value.find(item => !usedAny.has(item.key))
    ?? statOptions.value.find(item => !usedMax.has(item.key))
    ?? statOptions.value[0]
  if (!candidate) return
  const nextType: "maximize" = "maximize"
  commitRows([...statRows.value, { type: nextType, stat: candidate.key }])
}

function updateStat(index: number, nextStat: string) {
  if (props.disabled) return
  const rows = statRows.value.map((row, idx) => {
    if (idx !== index) return { ...row }
    if (row.type !== "reach") {
      return { type: "maximize" as const, stat: nextStat }
    }
    if (props.allowMechanismSource && row.targetSource?.kind === "mechanismCap") {
      const matched = props.mechanismCandidates.find(item => item.stat === nextStat)
      if (matched) {
        return {
          type: "reach" as const,
          stat: matched.stat,
          targetSource: { kind: "mechanismCap" as const, mechanismId: matched.mechanismId },
        }
      }
    }
    return { type: "reach" as const, stat: nextStat, value: defaultReachValue(nextStat) }
  })
  commitRows(rows)
}

function updateType(index: number, nextType: "reach" | "maximize") {
  if (props.disabled) return
  const rows = statRows.value.map((row, idx) => {
    if (idx !== index) return { ...row }
    const stat = String(row.stat ?? statOptions.value[0]?.key ?? "hp")
    const currentResolved = resolvedRowMeta.value[idx]?.value
    return nextType === "reach"
      ? { type: "reach" as const, stat, value: Number(currentResolved) > 0 ? Number(currentResolved) : defaultReachValue(stat) }
      : { type: "maximize" as const, stat }
  })
  commitRows(rows)
}

function updateTargetSourceMode(index: number, nextMode: "fixed" | "mechanismCap") {
  if (props.disabled) return
  const rows = statRows.value.map((row, idx) => {
    if (idx !== index || row.type !== "reach") return { ...row }
    const stat = String(row.stat ?? statOptions.value[0]?.key ?? "hp")
    if (nextMode === "mechanismCap") {
      const candidate = props.mechanismCandidates.find(item => item.stat === stat)
        ?? props.mechanismCandidates[0]
      if (!candidate) return { ...row }
      return {
        type: "reach" as const,
        stat: candidate.stat,
        targetSource: { kind: "mechanismCap" as const, mechanismId: candidate.mechanismId },
      }
    }
    const currentResolved = resolvedRowMeta.value[idx]?.value
    return {
      type: "reach" as const,
      stat,
      value: Number(currentResolved) > 0 ? Number(currentResolved) : defaultReachValue(stat),
    }
  })
  commitRows(rows)
}

function updateTargetMechanism(index: number, mechanismId: string) {
  if (props.disabled) return
  const candidate = props.mechanismCandidates.find(item => item.mechanismId === mechanismId)
  if (!candidate) return
  const rows = statRows.value.map((row, idx) => {
    if (idx !== index) return { ...row }
    return {
      type: "reach" as const,
      stat: candidate.stat,
      targetSource: { kind: "mechanismCap" as const, mechanismId: candidate.mechanismId },
    }
  })
  commitRows(rows)
}

function updateValue(index: number, raw: string, inputEl?: HTMLInputElement | null) {
  if (props.disabled) return
  const trimmed = String(raw ?? "").trim()
  const parsed = Number(trimmed)
  const row = statRows.value[index]
  if (!row) return
  if (!trimmed || !Number.isFinite(parsed) || parsed <= 0) {
    if (inputEl) {
      inputEl.value = String(resolvedRowMeta.value[index]?.value ?? row.value ?? "")
    }
    return
  }
  const rows = statRows.value.map((item, idx) => {
    if (idx !== index) return { ...item }
    // Editing the numeric target turns a dynamic mechanism rule into an explicit fixed target.
    return {
      type: "reach" as const,
      stat: item.stat,
      value: parsed,
    }
  })
  commitRows(rows)
}

function moveRow(index: number, delta: -1 | 1) {
  if (props.disabled) return
  const target = index + delta
  if (target < 0 || target >= statRows.value.length) return
  const rows = statRows.value.map(row => ({ ...row }))
  const [moved] = rows.splice(index, 1)
  rows.splice(target, 0, moved)
  commitRows(rows)
}

function removeRow(index: number) {
  if (props.disabled) return
  const rows = statRows.value.filter((_, idx) => idx !== index).map(row => ({ ...row }))
  commitRows(rows)
}
</script>

<template>
  <div class="priority-editor" data-layout-surface="optimizer-priorities">
    <div v-if="!statRows.length" class="priority-empty">
      <span>尚未添加属性目标，点击右侧添加需要优先达标或最大化的局外属性。</span>
      <button type="button" class="priority-add-btn" data-testid="priority-add-btn" :disabled="disabled" @click="addRow">
        <Plus :size="13" aria-hidden="true" />添加目标
      </button>
    </div>

    <div v-else class="priority-rows">
      <div
        v-for="(row, index) in statRows"
        :key="`prio-${index}-${row.stat}-${row.type}`"
        class="priority-row"
        :data-testid="`priority-row-${index}`"
        data-layout-field
      >
        <span class="priority-rank num">0{{ index + 1 }}</span>

        <select
          class="priority-select"
          :value="row.stat"
          :disabled="disabled"
          :aria-label="`第 ${index + 1} 优先级属性`"
          @change="updateStat(index, ($event.target as HTMLSelectElement).value)"
        >
          <option v-for="opt in statOptions" :key="opt.key" :value="opt.key">{{ opt.label }}</option>
        </select>

        <select
          class="priority-select priority-select--type"
          :value="row.type"
          :disabled="disabled"
          :aria-label="`第 ${index + 1} 优先级规则`"
          @change="updateType(index, ($event.target as HTMLSelectElement).value as 'reach' | 'maximize')"
        >
          <option value="reach">优先达到</option>
          <option value="maximize">越高越好</option>
        </select>

        <div class="priority-target-cell" :class="{ 'priority-target-cell--source': showSourceToggleFor(row) }">
          <template v-if="row.type === 'reach'">
            <select
              v-if="showSourceToggleFor(row)"
              class="priority-select priority-source-select"
              :value="isMechanismSourceRow(row) ? 'mechanismCap' : 'fixed'"
              :disabled="disabled"
              :data-testid="`priority-target-source-${index}`"
              data-layout-field
              :aria-label="`第 ${index + 1} 优先级目标来源`"
              @change="updateTargetSourceMode(index, ($event.target as HTMLSelectElement).value as 'fixed' | 'mechanismCap')"
            >
              <option value="fixed">固定数值</option>
              <option value="mechanismCap" :disabled="!mechanismCandidates.length && !isMechanismSourceRow(row)">关联共享机制</option>
            </select>
            <select
              v-if="allowMechanismSource && isMechanismSourceRow(row)"
              class="priority-select priority-mechanism-select"
              :value="row.targetSource?.mechanismId ?? ''"
              :disabled="disabled"
              :data-testid="`priority-mechanism-select-${index}`"
              data-layout-field
              :aria-label="`第 ${index + 1} 优先级关联共享机制`"
              @change="updateTargetMechanism(index, ($event.target as HTMLSelectElement).value)"
            >
              <option
                v-if="row.targetSource?.mechanismId && !hasCandidateForMechanism(row.targetSource.mechanismId)"
                :value="row.targetSource.mechanismId"
              >已失效的共享机制</option>
              <option
                v-for="cand in mechanismCandidates"
                :key="cand.mechanismId"
                :value="cand.mechanismId"
              >{{ mechanismOptionLabel(cand) }}</option>
            </select>
            <template v-else>
              <label class="priority-number-wrap">
                <input
                  type="number"
                  class="priority-number-input num"
                  :value="resolvedRowMeta[index]?.value ?? ''"
                  :min="0"
                  :step="statMetaFor(row.stat)?.step ?? 1"
                  :disabled="disabled"
                  :aria-label="`第 ${index + 1} 优先级目标数值`"
                  @change="updateValue(index, ($event.target as HTMLInputElement).value, $event.target as HTMLInputElement)"
                >
                <span v-if="statMetaFor(row.stat)?.percentage" class="priority-unit">%</span>
              </label>
              <span
                v-if="resolvedRowMeta[index]?.dynamic && resolvedRowMeta[index]?.value == null"
                class="priority-unresolved-tag"
                data-testid="priority-unresolved-tag"
                title="关联的角色机制或效果已失效；请重新输入数值转为固定目标，或点击「恢复推荐」"
              >机制已失效</span>
              <span
                v-else-if="resolvedRowMeta[index]?.dynamic"
                class="priority-dynamic-tag"
                data-testid="priority-dynamic-tag"
                :title="`自动跟随「${resolvedRowMeta[index]?.mechanismName || '角色机制'}」当前配置计算；手动修改数值后转为固定目标`"
              >随机制</span>
            </template>
          </template>
          <span v-else class="priority-max-hint">不设上限，越高越靠前</span>
        </div>

        <div class="priority-row-actions">
          <button
            type="button"
            class="priority-icon-btn"
            :disabled="disabled || index === 0"
            :aria-label="`上移第 ${index + 1} 项`"
            @click="moveRow(index, -1)"
          >
            <ArrowUp :size="13" aria-hidden="true" />
          </button>
          <button
            type="button"
            class="priority-icon-btn"
            :disabled="disabled || index === statRows.length - 1"
            :aria-label="`下移第 ${index + 1} 项`"
            @click="moveRow(index, 1)"
          >
            <ArrowDown :size="13" aria-hidden="true" />
          </button>
          <button
            type="button"
            class="priority-icon-btn priority-icon-btn--danger"
            :disabled="disabled"
            :aria-label="`删除第 ${index + 1} 项`"
            @click="removeRow(index)"
          >
            <X :size="13" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div class="priority-row priority-row--output">
        <span class="priority-rank num">0{{ statRows.length + 1 }}</span>
        <span class="priority-output-label">当前计算目标 · 输出最高<small>（前面属性相同时按伤害排序）</small></span>
        <button
          v-if="canAddMore"
          type="button"
          class="priority-add-btn"
          data-testid="priority-add-btn"
          :disabled="disabled"
          @click="addRow"
        >
          <Plus :size="13" aria-hidden="true" />添加目标
        </button>
      </div>
    </div>

    <div v-if="showPreview" class="priority-preview" data-testid="priority-preview">
      <span>排序顺序：</span>
      <strong>{{ previewText }}</strong>
    </div>
  </div>
</template>

<style scoped>
.priority-editor {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.priority-empty {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 9px 11px;
  border: 1px dashed var(--app-border-strong);
  border-radius: 8px;
  background: var(--app-panel);
  color: var(--app-muted);
  font-size: 12px;
}

.priority-rows {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.priority-row {
  display: grid;
  grid-template-columns: 26px minmax(148px, 172px) minmax(94px, 108px) minmax(136px, 1fr) auto;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border: 1px solid var(--app-border);
  border-radius: 8px;
  background: var(--app-panel);
}

.priority-row--output {
  grid-template-columns: 26px minmax(0, 1fr) auto;
  border-style: dashed;
  background: var(--app-panel-muted);
}

.priority-rank {
  display: inline-grid;
  place-items: center;
  width: 24px;
  height: 24px;
  border-radius: 6px;
  background: var(--app-slot-bg);
  color: var(--app-slot-ink);
  font-size: 11.5px;
  font-weight: 800;
}

.priority-select {
  height: 30px;
  min-width: 0;
  padding: 0 7px;
  border: 1px solid var(--app-border-strong);
  border-radius: 6px;
  background: var(--app-panel-muted);
  color: var(--app-text);
  font-size: 12.5px;
  font-weight: 600;
}

.priority-select:focus-visible,
.priority-number-input:focus-visible,
.priority-icon-btn:focus-visible,
.priority-add-btn:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 1px;
}

.priority-target-cell {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.priority-target-cell--source {
  flex-wrap: wrap;
}

.priority-source-select {
  flex: 0 0 auto;
  max-width: 100%;
}

.priority-mechanism-select {
  flex: 1 1 160px;
  max-width: 100%;
}

.priority-select:disabled,
.priority-number-input:disabled,
.priority-add-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.priority-dynamic-tag {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  height: 22px;
  padding: 0 6px;
  border: 1px solid var(--app-blue-line);
  border-radius: 999px;
  background: var(--app-blue-soft);
  color: var(--app-blue-strong);
  font-size: 11px;
  font-weight: 700;
  white-space: nowrap;
}

.priority-unresolved-tag {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  height: 22px;
  padding: 0 6px;
  border: 1px solid var(--app-red-line);
  border-radius: 999px;
  background: var(--app-red-soft);
  color: var(--app-red-strong);
  font-size: 11px;
  font-weight: 700;
  white-space: nowrap;
}

.priority-number-wrap {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  width: min(132px, 100%);
  height: 30px;
  padding: 0 8px;
  border: 1px solid var(--app-border-strong);
  border-radius: 6px;
  background: var(--app-panel);
}

.priority-number-input {
  width: 100%;
  min-width: 0;
  border: 0;
  background: transparent;
  color: var(--app-text);
  font-size: 13px;
  font-weight: 700;
  outline: none;
}

.priority-unit {
  flex: 0 0 auto;
  color: var(--app-muted);
  font-size: 12px;
  font-weight: 600;
}

.priority-max-hint {
  color: var(--app-muted);
  font-size: 12px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.priority-row-actions {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.priority-icon-btn {
  display: inline-grid;
  place-items: center;
  width: 26px;
  height: 26px;
  padding: 0;
  border: 1px solid var(--app-border);
  border-radius: 6px;
  background: var(--app-panel-muted);
  color: var(--app-text-secondary);
  cursor: pointer;
}

.priority-icon-btn:hover:not(:disabled) {
  border-color: var(--app-blue-line);
  color: var(--app-blue-strong);
}

.priority-icon-btn--danger:hover:not(:disabled) {
  border-color: var(--app-red-line);
  background: var(--app-red-soft);
  color: var(--app-red-strong);
}

.priority-icon-btn:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

.priority-output-label {
  font-size: 12.5px;
  font-weight: 650;
  color: var(--app-text-secondary);
  min-width: 0;
}

.priority-output-label small {
  margin-left: 4px;
  color: var(--app-muted);
  font-weight: 500;
}

.priority-add-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  padding: 0 9px;
  border: 1px solid var(--app-blue-line);
  border-radius: 6px;
  background: var(--app-blue-soft);
  color: var(--app-blue-strong);
  font-size: 12px;
  font-weight: 650;
  white-space: nowrap;
  cursor: pointer;
}

.priority-add-btn:hover {
  border-color: var(--app-blue);
}

.priority-preview {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px;
  font-size: 12px;
  color: var(--app-muted);
}

.priority-preview strong {
  color: var(--app-blue-strong);
  font-weight: 700;
}

@container ui-layout (max-width: 580px) {
  .priority-row {
    grid-template-columns: 24px minmax(0, 1fr) minmax(0, 1fr);
  }
  .priority-target-cell {
    grid-column: 2 / 3;
  }
  .priority-row-actions {
    grid-column: 3 / 4;
    justify-content: flex-end;
  }
}
</style>
