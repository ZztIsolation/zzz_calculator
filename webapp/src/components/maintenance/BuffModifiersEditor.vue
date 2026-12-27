<script setup lang="ts">
import { NButton, NInput, NInputNumber, NSelect } from "naive-ui"
import { Plus, Trash2 } from "lucide-vue-next"
import { SKILL_TAG_OPTIONS, buffCandidates, effectSummary, option } from "./maintenance-options"
import { internalId, textOf } from "./maintenance-model"

const props = defineProps<{ model: any, catalog: any, disabled?: boolean }>()
const emit = defineEmits<{ change: [] }>()

const SCALE_PARAM_OP = "scaleFormulaParameterByCoverage"

const OPERATION_OPTIONS = [
  option("multiplyResolvedValue", "乘算已解析效果"),
  option("addValue", "加算基础数值"),
  option("addSkillTag", "附加招式标签"),
  option("followBuffCoverage", "覆盖率随目标状态折算"),
  option(SCALE_PARAM_OP, "按规则覆盖率缩放公式参数"),
]

const operationMemory = new WeakMap<object, { factor?: number, value?: number, skillTag?: string }>()

function modifiers() {
  return Array.isArray(props.model.buffModifiers) ? props.model.buffModifiers as any[] : []
}

function isSkillTargetId(id: unknown): boolean {
  return String(id ?? "").trim().startsWith("skill:")
}

function modifierOperation(modifier: any): "multiplyResolvedValue" | "addValue" | "addSkillTag" | "followBuffCoverage" | "scaleFormulaParameterByCoverage" {
  if (modifier?.operation === "addValue") return "addValue"
  if (modifier?.operation === "addSkillTag") return "addSkillTag"
  if (modifier?.operation === "followBuffCoverage") return "followBuffCoverage"
  if (modifier?.operation === SCALE_PARAM_OP) return SCALE_PARAM_OP
  return "multiplyResolvedValue"
}

function hasUnsupportedSkillTarget(modifier: any): boolean {
  const op = modifierOperation(modifier)
  if (!Array.isArray(modifier?.targetBuffIds) || !modifier.targetBuffIds.length) return false
  if (op === "addValue" || op === "followBuffCoverage" || op === SCALE_PARAM_OP) return modifier.targetBuffIds.some((id: unknown) => isSkillTargetId(id))
  if (op === "addSkillTag") return modifier.targetBuffIds.some((id: unknown) => !isSkillTargetId(id))
  return false
}

function unsupportedHint(modifier: any): string {
  const op = modifierOperation(modifier)
  if (op === "addSkillTag") return "附加招式标签仅支持修饰技能倍率行目标。"
  if (op === "followBuffCoverage") return "覆盖率随目标状态折算仅支持修饰 Buff 效果，请改选目标 Buff。"
  if (op === SCALE_PARAM_OP) return "按规则覆盖率缩放公式参数仅支持修饰 Buff 公式规则，请改选 Buff。"
  return "加算基础数值仅支持修饰 Buff 效果，请改选目标 Buff 或切回“乘算已解析效果”。"
}

function clearScaleFields(modifier: any) {
  delete modifier.parameter
  delete modifier.baseValue
  delete modifier.sourceEffectId
  delete modifier.sourceBuffId
}

function setOperation(modifier: any, value: string) {
  const op = value === "addValue"
    ? "addValue"
    : value === "addSkillTag"
      ? "addSkillTag"
      : value === "followBuffCoverage"
        ? "followBuffCoverage"
        : value === SCALE_PARAM_OP
          ? SCALE_PARAM_OP
          : "multiplyResolvedValue"
  const prevOp = modifierOperation(modifier)
  if (op === prevOp) return

  const remembered = operationMemory.get(modifier) ?? {}
  if (prevOp === "multiplyResolvedValue" && Number.isFinite(Number(modifier.factor)) && Number(modifier.factor) > 0) {
    remembered.factor = Number(modifier.factor)
  }
  if (prevOp === "addValue" && Number.isFinite(Number(modifier.value)) && Number(modifier.value) !== 0) {
    remembered.value = Number(modifier.value)
  }
  if (prevOp === "addSkillTag" && typeof modifier.skillTag === "string" && modifier.skillTag.trim()) {
    remembered.skillTag = modifier.skillTag.trim()
  }
  operationMemory.set(modifier, remembered)

  modifier.operation = op
  clearScaleFields(modifier)
  if (op === "addValue") {
    delete modifier.factor
    delete modifier.skillTag
    if (Number.isFinite(Number(remembered.value)) && Number(remembered.value) !== 0) {
      modifier.value = Number(remembered.value)
    } else if (!Number.isFinite(Number(modifier.value)) || Number(modifier.value) === 0) {
      modifier.value = 15
    }
  } else if (op === "addSkillTag") {
    delete modifier.factor
    delete modifier.value
    modifier.skillTag = remembered.skillTag || String(modifier.skillTag ?? "").trim() || "followUp"
  } else if (op === "followBuffCoverage") {
    delete modifier.factor
    delete modifier.value
    delete modifier.skillTag
    delete modifier.parameterDeltas
  } else if (op === SCALE_PARAM_OP) {
    delete modifier.factor
    delete modifier.value
    delete modifier.skillTag
    delete modifier.parameterDeltas
    modifier.parameter = "penBonus"
    modifier.baseValue = 1
    modifier.sourceEffectId = String(props.model.effects?.[0]?.id ?? "")
  } else {
    delete modifier.value
    delete modifier.skillTag
    if (Number.isFinite(Number(remembered.factor)) && Number(remembered.factor) > 0) {
      modifier.factor = Number(remembered.factor)
    } else if (!Number.isFinite(Number(modifier.factor)) || Number(modifier.factor) <= 0) {
      modifier.factor = 1.3
    }
  }
  emit("change")
}

function targetBuffOptions(modifier: any) {
  const allCandidates = buffCandidates(props.catalog)
  const op = modifierOperation(modifier)
  const isBuffOnly = op === "addValue" || op === "followBuffCoverage" || op === SCALE_PARAM_OP
  const isAddTag = op === "addSkillTag"
  const options = allCandidates
    .filter(item => (!isBuffOnly || !isSkillTargetId(item.value)) && (!isAddTag || isSkillTargetId(item.value)))
    .map(item => option(item.value, item.label))
  const selected = modifier.targetBuffIds?.[0]
  if (selected && !options.some(item => item.value === selected)) {
    if (isBuffOnly && isSkillTargetId(selected)) {
      const matched = allCandidates.find(item => item.value === selected)
      const labelPrefix = op === "addValue"
        ? "不支持加算"
        : op === SCALE_PARAM_OP
          ? "不支持按规则覆盖率缩放公式参数"
          : "不支持覆盖率联动"
      options.push(option(
        selected,
        matched
          ? `${labelPrefix}（${matched.label}，请改选 Buff 或切回乘算）`
          : `${labelPrefix}的技能目标（请改选 Buff 或切回乘算）`,
      ))
    } else {
      options.push(option(selected, "历史目标（当前目录中不可用）"))
    }
  }
  return options
}

function targetEffectOptions(modifier: any) {
  const selectedBuffId = modifier.targetBuffIds?.[0]
  const candidate = buffCandidates(props.catalog).find(item => item.value === selectedBuffId)
  const options = (candidate?.effects ?? []).map((effect: any, index: number) => option(effect.id, effectSummary(effect, props.catalog) || `效果 ${index + 1}`))
  const selected = modifier.targetEffectIds?.[0]
  if (selected && !options.some(item => item.value === selected)) options.push(option(selected, "历史效果（当前目录中不可用）"))
  return options
}

function addModifier() {
  props.model.buffModifiers ??= []
  props.model.buffModifiers.push({ id: internalId("modifier"), operation: "multiplyResolvedValue", factor: 1.3, label: { zhCN: "" }, targetBuffIds: [], targetEffectIds: [] })
  emit("change")
}

function selectBuff(modifier: any, value: string) {
  modifier.targetBuffIds = value ? [value] : []
  modifier.targetEffectIds = []
  emit("change")
}

function sourceRuleOptions() {
  const rules = Array.isArray(props.model?.effects) ? props.model.effects : []
  return rules.map((rule: any, index: number) => option(String(rule.id ?? rule.stat ?? ""), effectSummary(rule, props.catalog) || `规则 ${index + 1}`))
}

const SCALE_PARAM_LABELS: Record<string, string> = {
  penBonus: "潜能穿透增量", cap: "上限", rate: "比例", threshold: "门槛", bonus: "固定加成",
}

function parameterOptions(modifier: any) {
  const selectedBuffId = modifier.targetBuffIds?.[0]
  const candidate = buffCandidates(props.catalog).find(item => item.value === selectedBuffId)
  const targetRules = (candidate?.effects?.length ? candidate.effects : props.model?.effects) ?? []
  const keys = [...new Set(targetRules
    .filter((rule: any) => rule?.type === "formula")
    .flatMap((rule: any) => Object.keys(rule.formula?.parameters ?? {})))] as string[]
  if (modifier.parameter && !keys.includes(modifier.parameter)) keys.push(String(modifier.parameter))
  return keys.map(key => option(key, SCALE_PARAM_LABELS[key] ?? key))
}
</script>

<template>
  <div class="buff-modifier-editor">
    <article v-for="(modifier, index) in modifiers()" :key="modifier.id ?? index" class="modifier-card">
      <header class="maintenance-row-head"><strong>Buff 修饰 {{ index + 1 }}</strong><NButton quaternary type="error" :disabled="disabled" title="删除 Buff 修饰" @click="model.buffModifiers.splice(index, 1); emit('change')"><template #icon><Trash2 :size="16" /></template></NButton></header>
      <div class="modifier-grid">
        <label class="maintenance-field modifier-description"><span>说明</span><NInput :value="textOf(modifier.label)" :disabled="disabled" placeholder="额外能力效果提升至原本的130%" @update:value="modifier.label = { zhCN: String($event) }; emit('change')" /></label>
        <label class="maintenance-field"><span>修饰方式</span><NSelect :consistent-menu-width="false" :value="modifierOperation(modifier)" :options="OPERATION_OPTIONS" :disabled="disabled" @update:value="setOperation(modifier, String($event ?? 'multiplyResolvedValue'))" /></label>
        <label class="maintenance-field"><span>目标 Buff</span><NSelect filterable clearable :consistent-menu-width="false" :value="modifier.targetBuffIds?.[0] ?? ''" :options="targetBuffOptions(modifier)" :disabled="disabled" @update:value="selectBuff(modifier, String($event ?? ''))" /></label>
        <label class="maintenance-field"><span>目标效果</span><NSelect filterable clearable :consistent-menu-width="false" :value="modifier.targetEffectIds?.[0] ?? ''" :options="targetEffectOptions(modifier)" :disabled="disabled || !modifier.targetBuffIds?.length || hasUnsupportedSkillTarget(modifier)" @update:value="modifier.targetEffectIds = $event ? [String($event)] : []; emit('change')" /></label>
        <template v-if="modifierOperation(modifier) === 'scaleFormulaParameterByCoverage'">
          <label class="maintenance-field"><span>来源规则</span><NSelect filterable :consistent-menu-width="false" :value="modifier.sourceEffectId ?? ''" :options="sourceRuleOptions()" :disabled="disabled" @update:value="modifier.sourceEffectId = String($event ?? ''); emit('change')" /></label>
          <label class="maintenance-field"><span>目标参数</span><NSelect filterable :consistent-menu-width="false" :value="modifier.parameter ?? ''" :options="parameterOptions(modifier)" :disabled="disabled" @update:value="modifier.parameter = String($event ?? ''); emit('change')" /></label>
          <label class="maintenance-field modifier-factor"><span>参数基准值</span><NInputNumber :value="modifier.baseValue ?? 1" :disabled="disabled" :step="0.1" @update:value="modifier.baseValue = Number($event ?? 0); emit('change')" /></label>
        </template>
        <label v-if="modifierOperation(modifier) === 'addValue'" class="maintenance-field modifier-factor"><span>追加数值</span><NInputNumber v-model:value="modifier.value" :disabled="disabled" :step="0.5" @update:value="emit('change')" /></label>
        <label v-else-if="modifierOperation(modifier) === 'addSkillTag'" class="maintenance-field modifier-factor"><span>招式标签</span><NSelect :consistent-menu-width="false" :value="modifier.skillTag ?? 'followUp'" :options="SKILL_TAG_OPTIONS" :disabled="disabled" @update:value="modifier.skillTag = String($event ?? 'followUp'); emit('change')" /></label>
        <label v-else-if="modifierOperation(modifier) === 'multiplyResolvedValue'" class="maintenance-field modifier-factor"><span>倍率</span><NInputNumber v-model:value="modifier.factor" :disabled="disabled" :min="0" :step="0.01" @update:value="emit('change')" /></label>
      </div>
      <p v-if="hasUnsupportedSkillTarget(modifier)" class="modifier-invalid-hint" role="alert">{{ unsupportedHint(modifier) }}</p>
    </article>
    <NButton size="small" :disabled="disabled" @click="addModifier"><template #icon><Plus :size="15" /></template>添加修饰</NButton>
  </div>
</template>

<style scoped>
.modifier-invalid-hint {
  margin: 6px 0 0;
  color: var(--app-red-strong, #c62828);
  font-size: 12px;
  font-weight: 600;
  line-height: 1.45;
}
</style>
