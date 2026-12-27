<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue"
import { NButton, NInputNumber, NModal, NPopover } from "naive-ui"
import { AlertCircle, Plus, RotateCcw, X } from "lucide-vue-next"
import {
  defaultObjectiveModeForAgent,
  findUnresolvedPriorityRules,
  normalizeOptimizationPriorities,
  recommendedPrioritiesForAgent,
  resolveOptimizationPriorities,
  sameOptimizationPriorities,
  type OptimizationPriorityRule,
  type OptimizerObjectiveMode,
  type PriorityResolutionContext,
} from "@core/optimizer-objectives.js"
import { formatPanelValue } from "@/utils/panelStats"
import { cleanMinimumExtras, minimumByKey, minimumChoices } from "@/utils/optimizerMinimums"
import { outOfCombatPriorityStatLabel } from "@/utils/optimizerObjectives"
import OptimizationPriorityEditor from "./OptimizationPriorityEditor.vue"
import OptimizerSetEffects from "./OptimizerSetEffects.vue"

const props = defineProps<{
  show: boolean
  optimizerConfig?: any
  initialObjectiveMode?: OptimizerObjectiveMode | null
  mainStatOptionsBySlot?: Record<string, Array<{ label: string, value: string }>>
  availableMainStats?: Record<string, Set<string>> | null
  agent?: { specialty?: string, importantPanelStats?: string[], preferredDriveDiscs?: any }
  meta?: any
  priorityContext?: PriorityResolutionContext
  minimumExtras?: string[]
  currentPanel?: Record<string, number> | null
  recommendations?: { mainStatLimits: Record<string, string[]>, fourPieceBuffRuntimeInputs: Record<string, any> }
  fourPieceRuntimeBuffs?: any[]
}>()

const emit = defineEmits<{
  "update:show": [value: boolean]
  save: [value: any]
}>()

const slots = ["4", "5", "6"]
const elementLabels: Record<string, string> = {
  physicalDmg: "物理伤害", fireDmg: "火伤", iceDmg: "冰伤", electricDmg: "电伤", etherDmg: "以太伤害", windDmg: "风伤",
}

function copyLimits(source: Record<string, string[]> = {}) {
  return Object.fromEntries(slots.map(slot => [slot, [...(source[slot] ?? [])]]))
}

function makeDraft(value: any = {}) {
  const recommended = recommendedPrioritiesForAgent(props.agent)
  const defaultMode = defaultObjectiveModeForAgent(props.agent)
  const rawMode = value.objectiveMode
  const objectiveMode: OptimizerObjectiveMode = rawMode === "priority"
    ? "priority"
    : rawMode === "damage"
      ? "damage"
      : defaultMode
  const rawPriorities = Array.isArray(value.optimizationPriorities)
    ? normalizeOptimizationPriorities(value.optimizationPriorities, {
        agent: props.agent,
        ensureOutputTail: true,
        preserveUnknownSources: true,
      })
    : (objectiveMode === "priority" ? recommended : [])
  return {
    objectiveMode,
    objectiveModeSource: value.objectiveModeSource === "manual" ? "manual" : "preferred",
    optimizationPriorities: rawPriorities,
    prioritiesSource: value.prioritiesSource === "manual" ? "manual" : "preferred",
    mainStatLimits: copyLimits(value.mainStatLimits),
    minimums: { ...value.minimums } as Record<string, number | null>,
    minimumExtras: cleanMinimumExtras(value.minimumExtras),
    fourPieceBuffMode: value.fourPieceBuffMode === "auto" ? "auto" : "manual",
    fourPieceBuffRuntimeInputs: JSON.parse(JSON.stringify(value.fourPieceBuffRuntimeInputs ?? {})),
  }
}

const defaultAgentMode = computed(() => defaultObjectiveModeForAgent(props.agent))
const recommendedAgentPriorities = computed(() => recommendedPrioritiesForAgent(props.agent))
const hasRecommendedPriorities = computed(() => recommendedAgentPriorities.value.length > 0)
const draft = ref(makeDraft())
const effectivePriorityContext = computed<PriorityResolutionContext>(() => ({
  ...(props.priorityContext ?? {}),
  agent: props.priorityContext?.agent ?? props.agent,
  percentUnit: "percent",
}))
const unresolvedDynamicRules = computed(() =>
  draft.value.objectiveMode === "priority"
    ? findUnresolvedPriorityRules(draft.value.optimizationPriorities, effectivePriorityContext.value)
    : [],
)
const priorityModeHasUnresolved = computed(() => unresolvedDynamicRules.value.length > 0)
const hasValidResolvedStatRule = computed(() =>
  draft.value.objectiveMode !== "priority"
  || resolveOptimizationPriorities(draft.value.optimizationPriorities, effectivePriorityContext.value)
    .some(rule => rule.type !== "output"),
)
const priorityModeMissingRules = computed(() =>
  draft.value.objectiveMode === "priority"
  && !priorityModeHasUnresolved.value
  && !hasValidResolvedStatRule.value,
)
const priorityModeSaveBlocked = computed(() =>
  priorityModeHasUnresolved.value || priorityModeMissingRules.value,
)

const minimumPriorityOverlapWarnings = computed(() => {
  if (draft.value.objectiveMode !== "priority") return []
  const resolved = resolveOptimizationPriorities(draft.value.optimizationPriorities, effectivePriorityContext.value)
  const warnings: string[] = []
  for (const rule of resolved) {
    if (rule.type !== "reach" || !rule.stat || rule.value == null) continue
    const hardMin = draft.value.minimums[rule.stat]
    if (hardMin != null && Number.isFinite(Number(hardMin)) && Number(hardMin) >= Number(rule.value)) {
      warnings.push(`「${outOfCombatPriorityStatLabel(rule.stat, props.meta)}」硬性下限（${hardMin}）已不低于优先目标（${rule.value}），该优先达标项不再产生额外区分。`)
    }
  }
  return warnings
})

function selectObjectiveMode(mode: OptimizerObjectiveMode) {
  draft.value.objectiveMode = mode
  draft.value.objectiveModeSource = mode === defaultAgentMode.value ? "preferred" : "manual"
  if (mode === "priority" && !draft.value.optimizationPriorities.length && recommendedAgentPriorities.value.length) {
    draft.value.optimizationPriorities = JSON.parse(JSON.stringify(recommendedAgentPriorities.value))
    draft.value.prioritiesSource = "preferred"
  }
}

function updatePriorities(next: OptimizationPriorityRule[]) {
  draft.value.optimizationPriorities = next
  draft.value.prioritiesSource = hasRecommendedPriorities.value
    && sameOptimizationPriorities(next, recommendedAgentPriorities.value)
    ? "preferred"
    : "manual"
}

function restoreObjectiveRecommendation() {
  draft.value.objectiveMode = defaultAgentMode.value
  draft.value.objectiveModeSource = "preferred"
  draft.value.optimizationPriorities = JSON.parse(JSON.stringify(recommendedAgentPriorities.value))
  draft.value.prioritiesSource = "preferred"
}
const revision = ref(0)
const adding = ref(false)
const addButton = ref<HTMLButtonElement>()
const minimumGrid = ref<HTMLElement>()
const choices = computed(() => minimumChoices(props.agent))
watch(() => props.show, show => {
  adding.value = false
  if (show) {
    draft.value = makeDraft(props.optimizerConfig)
    if (props.initialObjectiveMode === "priority" || props.initialObjectiveMode === "damage") {
      selectObjectiveMode(props.initialObjectiveMode)
    }
    // Saved limits stay visible even when the catalog's priority order changes.
    const active = Object.keys(draft.value.minimums).filter(key => draft.value.minimums[key] != null)
    draft.value.minimumExtras = cleanMinimumExtras([...(props.minimumExtras ?? []), ...active])
      .filter(key => !choices.value.recommended.includes(key))
    revision.value++
  }
}, { immediate: true })

function saveConfig() {
  if (priorityModeSaveBlocked.value) return
  emit("save", makeDraft(draft.value))
}

const setGroups = computed(() => {
  const groups = new Map<string, any[]>()
  for (const buff of props.fourPieceRuntimeBuffs ?? []) {
    const key = buff.setId ?? buff.id
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(buff)
  }
  return [...groups.entries()]
})

const missingSlots = computed(() => slots.filter(slot => {
  const pool = props.availableMainStats?.[slot]
  const selected = draft.value.mainStatLimits[slot]
  return pool && (selected.length ? !selected.some(stat => pool.has(stat)) : !pool.size)
}))

const minimumFields = computed(() => [...choices.value.recommended, ...draft.value.minimumExtras].map(key => {
  const field = minimumByKey.get(key)!
  const current = props.currentPanel?.[key]
  return {
    ...field,
    current: current == null ? "" : formatPanelValue(key, current),
    removable: draft.value.minimumExtras.includes(key),
  }
}))

const availableGroups = computed(() => {
  const groups = new Map<string, typeof choices.value.available>()
  for (const item of choices.value.available) {
    if (minimumFields.value.some(field => field.key === item.key)) continue
    if (!groups.has(item.group)) groups.set(item.group, [])
    groups.get(item.group)!.push(item)
  }
  return [...groups]
})

function closePicker() {
  if (!adding.value) return
  adding.value = false
  void nextTick(() => addButton.value?.focus())
}

async function addMinimum(key: string) {
  if (minimumFields.value.some(field => field.key === key)) return
  adding.value = false
  draft.value.minimumExtras.push(key)
  await nextTick()
  minimumGrid.value?.querySelector<HTMLInputElement>('[data-stat="' + key + '"] input')?.focus()
}

function removeMinimum(key: string) {
  draft.value.minimumExtras = draft.value.minimumExtras.filter(item => item !== key)
  delete draft.value.minimums[key]
  void nextTick(() => addButton.value?.focus())
}

function restoreMainStats() {
  draft.value.mainStatLimits = copyLimits(props.recommendations?.mainStatLimits)
}

function beginManualEffects() {
  if (draft.value.fourPieceBuffMode !== "auto") return
  // Auto ignored every override, including sets outside the current selection.
  draft.value.fourPieceBuffRuntimeInputs = {}
  draft.value.fourPieceBuffMode = "manual"
}

function editRuntime(id: string, runtime: any) {
  beginManualEffects()
  draft.value.fourPieceBuffRuntimeInputs[id] = runtime
}

function restoreRecommendations() {
  restoreObjectiveRecommendation()
  restoreMainStats()
  draft.value.minimums = {}
  draft.value.minimumExtras = []
  adding.value = false
  if (setGroups.value.length) beginManualEffects()
  // Only reset the displayed sets. Inactive manual sets retain their snapshots.
  for (const buff of props.fourPieceRuntimeBuffs ?? []) {
    const recommended = props.recommendations?.fourPieceBuffRuntimeInputs[buff.id]
    if (recommended) draft.value.fourPieceBuffRuntimeInputs[buff.id] = JSON.parse(JSON.stringify(recommended))
    else delete draft.value.fourPieceBuffRuntimeInputs[buff.id]
  }
  revision.value++
}
</script>

<template>
  <NModal
    :show="show"
    preset="card"
    title="驱动盘优化条件"
    :close-on-esc="!adding"
    @esc="closePicker"
    class="calculation-modal"
    style="width: min(860px, calc(100vw - 24px))"
    @update:show="emit('update:show', $event)"
  >
    <div class="calculation-modal-body optimizer-config-panel" data-layout-surface="optimizer-config">
      <section
        class="objective-section"
        :class="{ 'is-compact': draft.objectiveMode === 'damage' }"
        data-layout-surface="optimizer-objective"
      >
        <div class="objective-section-head">
          <h3>优化目标</h3>
          <div class="objective-mode-switch" role="radiogroup" aria-label="优化模式">
            <button
              type="button"
              class="objective-mode-option"
              role="radio"
              data-testid="modal-objective-mode-damage"
              :aria-checked="draft.objectiveMode === 'damage'"
              :class="{ active: draft.objectiveMode === 'damage' }"
              @click="selectObjectiveMode('damage')"
            >
              <span>伤害优先</span>
              <em v-if="defaultAgentMode === 'damage'" class="mode-rec-tag">荐</em>
            </button>
            <button
              type="button"
              class="objective-mode-option"
              role="radio"
              data-testid="modal-objective-mode-priority"
              :aria-checked="draft.objectiveMode === 'priority'"
              :class="{ active: draft.objectiveMode === 'priority' }"
              @click="selectObjectiveMode('priority')"
            >
              <span>属性优先</span>
              <em v-if="defaultAgentMode === 'priority'" class="mode-rec-tag">荐</em>
            </button>
          </div>
          <span class="objective-damage-note" data-testid="modal-objective-scope-note">
            {{ draft.objectiveMode === 'damage' ? '按当前技能循环最大化输出伤害' : '按局外面板比较，不计入局内增益' }}
          </span>
          <button
            v-if="hasRecommendedPriorities && (draft.objectiveMode !== defaultAgentMode || draft.prioritiesSource === 'manual')"
            type="button"
            class="objective-reset-btn"
            data-testid="modal-objective-restore"
            @click="restoreObjectiveRecommendation"
          >
            恢复推荐
          </button>
        </div>
        <OptimizationPriorityEditor
          v-if="draft.objectiveMode === 'priority'"
          :model-value="draft.optimizationPriorities"
          :agent="props.agent"
          :meta="props.meta"
          :priority-context="props.priorityContext"
          @update:model-value="updatePriorities"
        />
        <p
          v-if="priorityModeHasUnresolved"
          class="priority-empty-error"
          role="alert"
          data-testid="priority-unresolved-error"
        >
          <AlertCircle :size="14" aria-hidden="true" />
          <span>存在已失效的动态机制目标，请修改数值、更换机制或点击「恢复推荐」后再保存。</span>
        </p>
        <p
          v-else-if="priorityModeMissingRules"
          class="priority-empty-error"
          role="alert"
          data-testid="priority-empty-error"
        >
          <AlertCircle :size="14" aria-hidden="true" />
          <span>属性优先模式至少需要 1 条局外属性目标，请添加目标或切换为「伤害优先」。</span>
        </p>
      </section>

      <section data-layout-surface="optimizer-main-stats">
        <div class="section-title">
          <h3>主词条限制</h3>
          <button class="text-action" type="button" @click="restoreMainStats">恢复推荐</button>
        </div>
        <div v-for="slot in slots" :key="slot" class="slot-row" :data-slot="slot" role="group" :aria-label="slot + '号位主词条'" data-layout-field>
          <strong>{{ slot }} 号位</strong>
          <div class="main-stat-choice-list">
            <label
              v-for="option in mainStatOptionsBySlot?.[slot] ?? []"
              :key="option.value"
              class="main-stat-choice"
              :class="{ active: draft.mainStatLimits[slot].includes(option.value) }"
              :title="option.label"
            >
              <input v-model="draft.mainStatLimits[slot]" class="v3-sr-only" type="checkbox" :value="option.value" :aria-label="option.label">
              <span>{{ elementLabels[option.value] ?? option.label }}</span>
            </label>
          </div>
          <button
            class="text-action unlimited"
            type="button"
            :aria-pressed="!draft.mainStatLimits[slot].length"
            :aria-label="slot + '号位不限'"
            @click="draft.mainStatLimits[slot] = []"
          >不限</button>
        </div>
        <p v-if="missingSlots.length" class="slot-warning" role="status">
          <AlertCircle :size="14" />{{ missingSlots.join("、") }} 号位暂无符合条件的驱动盘
        </p>
      </section>

      <section data-layout-surface="optimizer-minimums">
        <div class="section-title">
          <h3>局外面板最低值</h3>
          <span>不计入局内增益 · 未达到最低值的配装将被排除</span>
          <NPopover
            v-if="availableGroups.length"
            v-model:show="adding"
            trigger="click"
            placement="bottom-end"
            :show-arrow="false"
            :to="false"
          >
            <template #trigger>
              <button ref="addButton" class="add-minimum" type="button" :aria-expanded="adding">
                <Plus :size="14" aria-hidden="true" />添加属性
              </button>
            </template>
            <div class="minimum-picker" role="group" aria-label="可添加属性" data-testid="minimum-picker">
              <div v-for="[group, items] in availableGroups" :key="group" class="picker-group">
                <strong>{{ group }}</strong>
                <div class="picker-options">
                  <button v-for="item in items" :key="item.key" type="button" @click="addMinimum(item.key)">
                    {{ item.label }}
                  </button>
                </div>
              </div>
            </div>
          </NPopover>
        </div>
        <div ref="minimumGrid" class="optimizer-minimum-grid">
          <div v-for="item in minimumFields" :key="item.key" class="minimum-field" :data-stat="item.key" data-layout-field>
            <div class="field-label">
              <strong>{{ item.label }}</strong>
              <span v-if="item.current">当前 {{ item.current }}</span>
              <button v-if="item.removable" class="remove-minimum" type="button" :aria-label="'移除' + item.label + '下限'" @click="removeMinimum(item.key)">
                <X :size="14" aria-hidden="true" />
              </button>
            </div>
            <NInputNumber
              v-model:value="draft.minimums[item.key]"
              :input-props="{ 'aria-label': item.label + '最低值' + (item.percentage ? '（%）' : '') }"
              clearable
              :min="0"
              :precision="item.precision"
              :step="item.step"
              placeholder="不限"
            >
              <template v-if="item.percentage" #suffix>%</template>
            </NInputNumber>
          </div>
        </div>
        <p
          v-for="warning in minimumPriorityOverlapWarnings"
          :key="warning"
          class="minimum-overlap-warning"
          role="status"
          data-testid="minimum-priority-overlap-warning"
        >
          <AlertCircle :size="14" aria-hidden="true" />
          <span>{{ warning }}</span>
        </p>
      </section>

      <section v-if="setGroups.length" class="set-section">
        <div class="section-title"><h3>四件套效果</h3></div>
        <OptimizerSetEffects
          v-for="[id, buffs] in setGroups"
          :key="revision + '-' + id"
          :buffs="buffs"
          :runtime-inputs="draft.fourPieceBuffMode === 'auto' ? {} : draft.fourPieceBuffRuntimeInputs"
          @update="editRuntime"
        />
      </section>
    </div>

    <template #footer>
      <div class="calculation-modal-footer optimizer-footer">
        <NButton text class="reset-action" @click="restoreRecommendations">
          <template #icon><RotateCcw :size="14" /></template>恢复推荐配置
        </NButton>
        <NButton @click="emit('update:show', false)">取消</NButton>
        <NButton type="primary" :disabled="priorityModeSaveBlocked" @click="saveConfig">保存配置</NButton>
      </div>
    </template>
  </NModal>
</template>

<style scoped>
.optimizer-config-panel {
  color: var(--app-text);
  font-size: 13px;
}
.objective-section {
  padding: 10px 12px;
  border: 1px solid var(--app-accent-surface-border);
  border-radius: 10px;
  background: var(--app-accent-surface);
}
.objective-section.is-compact {
  padding: 6px 10px;
}
.objective-section-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 10px;
  margin-bottom: 8px;
}
.objective-section.is-compact .objective-section-head {
  margin-bottom: 0;
}
.objective-section + section {
  margin-top: 10px;
  padding-top: 0;
  border-top: 0;
}
.objective-mode-switch {
  display: inline-grid;
  grid-template-columns: repeat(2, auto);
  padding: 2px;
  border: 1px solid var(--app-seg-track-border);
  border-radius: 8px;
  background: var(--app-seg-track-bg);
}
.objective-mode-option {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  padding: 0 10px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--app-muted);
  font-size: 12px;
  font-weight: 650;
  cursor: pointer;
  white-space: nowrap;
}
.objective-mode-option.active {
  border-color: var(--app-seg-thumb-border);
  background: var(--app-seg-thumb-bg);
  box-shadow: var(--app-seg-thumb-shadow);
  color: var(--app-seg-thumb-ink);
  font-weight: 750;
}
.objective-mode-option:focus-visible,
.objective-reset-btn:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 1px;
}
.mode-rec-tag {
  display: inline-grid;
  place-items: center;
  min-width: 16px;
  height: 15px;
  padding: 0 3px;
  border-radius: 4px;
  background: var(--app-accent);
  color: var(--app-accent-on);
  font-style: normal;
  font-size: 10px;
  font-weight: 800;
  line-height: 1;
}
.objective-reset-btn {
  margin-left: auto;
  padding: 4px;
  border: 0;
  background: transparent;
  color: var(--app-blue-strong);
  font-size: 12px;
  font-weight: 650;
  cursor: pointer;
}
.objective-damage-note {
  margin: 0;
  color: var(--app-muted);
  font-size: 12px;
}
.minimum-overlap-warning {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 10px 0 0;
  padding: 7px 10px;
  border: 1px solid var(--app-amber-line);
  border-radius: 7px;
  background: var(--app-amber-soft);
  color: var(--app-amber-strong);
  font-size: 12px;
  line-height: 1.4;
}
.priority-empty-error {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 8px 0 0;
  padding: 7px 10px;
  border: 1px solid var(--app-red-line);
  border-radius: 7px;
  background: var(--app-red-soft);
  color: var(--app-red-strong);
  font-size: 12px;
  line-height: 1.4;
}
section + section {
  margin-top: 12px;
  padding-top: 11px;
  border-top: 1px solid var(--app-border);
}
.section-title, .field-label, .optimizer-footer, .slot-warning {
  display: flex;
  align-items: center;
  gap: 8px;
}
.section-title {
  min-height: 26px;
  flex-wrap: wrap;
  margin-bottom: 8px;
}
h3 {
  margin: 0;
  font-size: 14px;
  font-weight: 750;
}
.section-title span, .field-label span {
  color: var(--app-muted);
  font-size: 12px;
  font-weight: 400;
}
.text-action {
  margin-left: auto;
  padding: 4px;
  color: var(--app-text-secondary);
  border: 0;
  background: transparent;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.text-action:hover, .unlimited[aria-pressed="true"] {
  color: var(--app-blue-strong);
}
.slot-row {
  display: grid;
  grid-template-columns: 50px minmax(0, 1fr) auto;
  gap: 10px;
  align-items: start;
}
.slot-row + .slot-row { margin-top: 9px; }
.slot-row strong, .unlimited { line-height: 32px; }
.unlimited { padding: 0 4px; }
.main-stat-choice-list {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 6px;
}
.main-stat-choice {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 32px;
  min-width: 0;
  padding: 0 3px;
  border: 1px solid var(--app-radio-card-border);
  border-radius: 7px;
  background: var(--app-radio-card-bg);
  color: var(--app-text-secondary);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  user-select: none;
}
@container ui-layout (min-width: 736px) {
  .slot-row[data-slot="5"] .main-stat-choice:nth-child(5) { grid-column: 1; }
}
.main-stat-choice:hover { border-color: var(--app-radio-card-hover-border); }
.main-stat-choice:has(input:focus-visible), .text-action:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 1px;
}
.main-stat-choice.active {
  border-color: var(--app-blue);
  background: var(--app-radio-card-active-bg);
  color: var(--app-blue-strong);
}
.main-stat-choice.active::before {
  content: "✓";
  margin-right: 4px;
  font-weight: 800;
}
.slot-warning {
  margin: 9px 0 0;
  font-size: 12px;
  color: var(--app-text-secondary);
}
.optimizer-minimum-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
}
.add-minimum, .remove-minimum, .picker-options button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--app-border-strong);
  border-radius: 7px;
  background: var(--app-panel-muted);
  color: var(--app-text);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.add-minimum {
  margin-left: auto;
  gap: 4px;
  height: 28px;
  padding: 0 9px;
  border-color: var(--app-blue-line);
  color: var(--app-blue-strong);
  background: var(--app-blue-soft);
}
.remove-minimum {
  padding: 0;
  width: 22px;
  height: 22px;
  border: none;
  background: transparent;
  color: var(--app-muted);
}
.remove-minimum:hover { color: var(--app-red-strong); background: var(--app-red-soft); }
.add-minimum:hover, .add-minimum[aria-expanded="true"], .picker-options button:hover {
  color: var(--app-blue-strong);
  border-color: var(--app-blue);
  background: var(--app-blue-soft);
}
.minimum-picker {
  width: min(280px, calc(100vw - 92px));
  max-height: min(340px, 48dvh);
  overflow: auto;
  overscroll-behavior: contain;
}
.picker-group + .picker-group { margin-top: 10px; }
.picker-group strong { font-size: 12px; color: var(--app-muted); }
.picker-options { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 5px; }
.picker-options button { min-height: 32px; padding: 0 10px; }
.minimum-field { display: flex; flex-direction: column; justify-content: flex-end; }
.field-label {
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 2px 4px;
  margin-bottom: 5px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.optimizer-footer { justify-content: flex-end; }
.optimizer-footer .reset-action { margin-right: auto; flex: 0 0 auto; font-size: 13px; }
.field-label strong { margin-right: auto; font-weight: 600; }
.field-label span { white-space: nowrap; }
@container ui-layout (max-width: 735px) {
  .main-stat-choice-list { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .slot-row[data-slot="5"] .main-stat-choice-list { grid-template-columns: repeat(12, minmax(0, 1fr)); }
  .slot-row[data-slot="5"] .main-stat-choice { grid-column: span 4; }
  .slot-row[data-slot="5"] .main-stat-choice:nth-child(-n+4) { grid-column: span 3; }
}
@container ui-layout (max-width: 670px) {
  .optimizer-minimum-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@container ui-layout (max-width: 530px) {
  .slot-row { grid-template-columns: 1fr auto; gap: 3px; }
  .slot-row strong, .unlimited { line-height: 26px; }
  .main-stat-choice-list { grid-area: 2 / 1 / 3 / -1; }
  .main-stat-choice { font-size: 12px; }
}
@container ui-layout (max-width: 305px) {
  .optimizer-minimum-grid { grid-template-columns: 1fr; }
  .main-stat-choice-list, .slot-row[data-slot="5"] .main-stat-choice-list { display: flex; flex-wrap: wrap; }
  .main-stat-choice { padding: 0 8px; }
}
</style>
