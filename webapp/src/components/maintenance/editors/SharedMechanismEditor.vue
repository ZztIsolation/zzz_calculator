<script setup lang="ts">
import { computed, ref } from "vue"
import { NButton, NInput, NInputNumber, NSelect, NSwitch, NTag } from "naive-ui"
import { Plus, Trash2 } from "lucide-vue-next"
import MaintenanceSection from "../MaintenanceSection.vue"
import EffectRulesEditor from "../EffectRulesEditor.vue"
import { effectSummary, option } from "../maintenance-options"
import { internalId, textOf } from "../maintenance-model"
import { sharedParameterLabel } from "@/utils/sharedMechanismUi"
import { outOfCombatPriorityStatLabel } from "@/utils/optimizerObjectives"
import {
  ADD_FORMULA_PARAMETERS_OPERATION,
  FOLLOW_BUFF_COVERAGE_OPERATION,
  SCALE_FORMULA_PARAMETER_BY_COVERAGE_OPERATION,
} from "@core/sharedMechanism.js"

const props = defineProps<{ model: any, catalog: any, disabled?: boolean }>()
const emit = defineEmits<{ change: [] }>()
const changed = () => emit("change")

const CATEGORY_OPTIONS = [
  option("basic", "普通攻击"),
  option("dodge", "闪避"),
  option("assist", "支援"),
  option("special", "特殊技"),
  option("chain", "连携技 / 终结技"),
]

type SharedModifierOperation =
  | "multiplyResolvedValue"
  | "addValue"
  | typeof ADD_FORMULA_PARAMETERS_OPERATION
  | typeof FOLLOW_BUFF_COVERAGE_OPERATION
  | typeof SCALE_FORMULA_PARAMETER_BY_COVERAGE_OPERATION

const MODIFIER_OPERATION_OPTIONS = [
  { label: "乘算已解析效果", value: "multiplyResolvedValue" },
  { label: "加算基础数值", value: "addValue" },
  { label: "叠加公式参数", value: ADD_FORMULA_PARAMETERS_OPERATION },
  { label: "覆盖率随目标状态折算", value: FOLLOW_BUFF_COVERAGE_OPERATION },
  { label: "按规则覆盖率缩放公式参数", value: SCALE_FORMULA_PARAMETER_BY_COVERAGE_OPERATION },
]

const mechanisms = computed<any[]>(() => Array.isArray(props.model.combatBuffs?.sharedMechanisms)
  ? props.model.combatBuffs.sharedMechanisms
  : [])

function referencingLabels(mechanismId: string): string[] {
  const labels: string[] = []
  const cb = props.model.combatBuffs ?? {}
  if (cb.corePassive?.mechanismRef?.mechanismId === mechanismId) {
    labels.push(`主控 · ${textOf(cb.corePassive.name) || "核心被动"}`)
  }
  if (cb.additionalAbility?.mechanismRef?.mechanismId === mechanismId) {
    labels.push(`主控 · ${textOf(cb.additionalAbility.name) || "额外能力"}`)
  }
  for (const buff of cb.skillBuffs ?? []) {
    if (buff?.mechanismRef?.mechanismId === mechanismId) {
      labels.push(`主控 · ${textOf(buff.name) || "技能来源 Buff"}`)
    }
  }
  for (const buff of cb.cinemaBuffs ?? []) {
    if (buff?.mechanismRef?.mechanismId === mechanismId) {
      const level = Number(buff.cinemaLevel)
      const name = textOf(buff.cinemaName)
      labels.push(`主控 · ${Number.isInteger(level) ? `影画${level}` : "影画"}${name ? `（${name}）` : ""}`)
    }
  }
  for (const other of mechanisms.value) {
    if (other?.id === mechanismId) continue
    const refsTarget = (other?.buffModifiers ?? []).some((modifier: any) => modifier?.targetMechanismId === mechanismId)
    if (refsTarget) {
      labels.push(`共享修饰 · ${textOf(other.name) || "共享机制"}`)
    }
  }
  const teammates = props.catalog?.combatBuffs?.teammates ?? []
  for (const group of teammates) {
    for (const buff of group?.buffs ?? []) {
      if (buff?.mechanismRef?.mechanismId === mechanismId
        && String(buff.mechanismRef.agentId ?? group.id) === String(props.model.id)) {
        const groupName = textOf(group.name) || "队友"
        const buffName = textOf(buff.source) || "增益"
        labels.push(`队友 · ${groupName} · ${buffName}`)
      }
    }
  }
  for (const rule of props.model.preferredDriveDiscs?.optimizationPriorities ?? []) {
    if (rule?.type === "reach"
      && rule?.targetSource?.kind === "mechanismCap"
      && rule.targetSource.mechanismId === mechanismId) {
      const label = `优化目标 · ${outOfCombatPriorityStatLabel(rule.stat, props.catalog?.meta)}`
      if (!labels.includes(label)) labels.push(label)
    }
  }
  return labels
}

function referencesMechanism(mechanismId: string): boolean {
  return referencingLabels(mechanismId).length > 0
}

function uniqueMechanismId() {
  let index = mechanisms.value.length + 1
  while (mechanisms.value.some(item => item.id === `mechanism_${index}`)) index += 1
  return `mechanism_${index}`
}

function addMechanism() {
  props.model.combatBuffs ??= {}
  props.model.combatBuffs.sharedMechanisms ??= []
  props.model.combatBuffs.sharedMechanisms.push({ id: uniqueMechanismId(), name: { zhCN: "新共享机制" }, effects: [], buffModifiers: [] })
  changed()
}

function removeMechanism(index: number) {
  mechanisms.value.splice(index, 1)
  changed()
}

function setSkillScalingEnabled(mechanism: any, enabled: boolean) {
  if (enabled) {
    mechanism.skillScaling ??= { categoryId: "special", parameters: {} }
  } else {
    delete mechanism.skillScaling
    for (const rule of mechanism.effects ?? []) {
      delete rule.skillScalingField
    }
  }
  changed()
}

function scalingEntries(mechanism: any): Array<[string, number[]]> {
  return Object.entries(mechanism.skillScaling?.parameters ?? {}) as Array<[string, number[]]>
}

function setScalingValue(mechanism: any, paramName: string, levelIndex: number, rawValue: unknown) {
  const values = mechanism.skillScaling.parameters[paramName]
  values[levelIndex] = Number(rawValue ?? 0)
  if (levelIndex === 11) {
    for (const rule of mechanism.effects ?? []) {
      if (rule.type === "formula" && rule.formula?.parameters
        && Object.prototype.hasOwnProperty.call(rule.formula.parameters, paramName)) {
        rule.formula.parameters[paramName] = values[levelIndex]
      }
      if ((rule.type ?? "fixed") === "fixed" && rule.skillScalingField === paramName) {
        rule.value = values[levelIndex]
      }
    }
  }
  changed()
}

const newParamNames = ref<Record<string, string>>({})

function addScalingParameter(mechanism: any) {
  const name = String(newParamNames.value[mechanism.id] ?? "").trim()
  if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(name) || name === "x" || mechanism.skillScaling?.parameters?.[name]) return
  mechanism.skillScaling.parameters[name] = Array(16).fill(0)
  for (const rule of mechanism.effects ?? []) {
    if (rule.type === "formula") {
      rule.formula ??= { expression: "0", valueUnit: "storedValue", parameters: {} }
      rule.formula.parameters ??= {}
      rule.formula.parameters[name] = 0
    }
  }
  newParamNames.value[mechanism.id] = ""
  changed()
}

function removeScalingParameter(mechanism: any, name: string) {
  delete mechanism.skillScaling.parameters[name]
  for (const rule of mechanism.effects ?? []) {
    if (rule.skillScalingField === name) {
      delete rule.skillScalingField
    }
  }
  changed()
}

function levelHeaderLabel(level: number): string {
  if (level === 12) return "LV12（基础）"
  if (level === 14) return "LV14（3影）"
  if (level === 16) return "LV16（5影）"
  return `LV${level}`
}

function targetMechanismOptions(mechanism: any, modifier?: any) {
  const allowSelf = modifierOperation(modifier) === SCALE_FORMULA_PARAMETER_BY_COVERAGE_OPERATION
    || modifier?.targetMechanismId === mechanism.id
  const options = mechanisms.value
    .filter(item => allowSelf || item.id !== mechanism.id)
    .map(item => option(
      item.id,
      item.id === mechanism.id
        ? `${textOf(item.name) || "未命名共享机制"}（本机制）`
        : (textOf(item.name) || "未命名共享机制"),
    ))
  const selected = String(modifier?.targetMechanismId ?? "").trim()
  if (selected && !options.some(item => item.value === selected)) {
    options.push(option(selected, "历史共享机制（当前角色中不存在）"))
  }
  return options
}

function targetEffectOptions(targetMechanismId: string, modifier?: any) {
  const target = mechanisms.value.find(item => item.id === targetMechanismId)
  const options = (target?.effects ?? []).map((rule: any, index: number) =>
    option(rule.id, effectSummary(rule, props.catalog) || `效果 ${index + 1}`))
  for (const selected of Array.isArray(modifier?.targetEffectIds) ? modifier.targetEffectIds : []) {
    if (selected && !options.some((item: any) => item.value === selected)) {
      options.push(option(selected, "历史目标效果（当前机制中不存在）"))
    }
  }
  return options
}

function sourceEffectOptions(mechanism: any, modifier: any) {
  const options = (mechanism?.effects ?? [])
    .filter((rule: any) => String(rule?.id ?? "").trim())
    .map((rule: any, index: number) =>
      option(String(rule.id), effectSummary(rule, props.catalog) || `效果 ${index + 1}`))
  const selected = String(modifier?.sourceEffectId ?? "").trim()
  if (selected && !options.some((item: any) => item.value === selected)) {
    options.push(option(selected, "历史来源效果（本机制中不存在）"))
  }
  return options
}

function scaleFormulaParameterNames(modifier: any): string[] {
  const target = mechanisms.value.find(item => item.id === modifier?.targetMechanismId)
  const names = new Set<string>()
  const selectedIds = Array.isArray(modifier?.targetEffectIds) ? modifier.targetEffectIds : []
  const targetRules = (target?.effects ?? []).filter((rule: any) =>
    !selectedIds.length || selectedIds.includes(rule.id))
  for (const rule of targetRules) {
    if (rule?.type === "formula" && rule.formula?.parameters && typeof rule.formula.parameters === "object") {
      for (const key of Object.keys(rule.formula.parameters)) {
        names.add(key)
      }
    }
  }
  return [...names]
}

function scaleParameterOptions(modifier: any) {
  const names = scaleFormulaParameterNames(modifier)
  const current = String(modifier?.parameter ?? "").trim()
  if (current && !names.includes(current)) {
    names.push(current)
  }
  return names.map(name => option(name, sharedParameterLabel(name)))
}

function hasUnsupportedSourceBuffId(modifier: any): boolean {
  return modifierOperation(modifier) === SCALE_FORMULA_PARAMETER_BY_COVERAGE_OPERATION
    && modifier?.sourceBuffId !== undefined
}

function hasNonFormulaScaleTarget(modifier: any): boolean {
  if (modifierOperation(modifier) !== SCALE_FORMULA_PARAMETER_BY_COVERAGE_OPERATION) return false
  const target = mechanisms.value.find(item => item.id === modifier?.targetMechanismId)
  if (!target) return false
  const selectedIds = Array.isArray(modifier?.targetEffectIds) ? modifier.targetEffectIds : []
  return selectedIds.some((id: string) => {
    const rule = (target.effects ?? []).find((item: any) => item?.id === id)
    return rule && (rule.type ?? "fixed") !== "formula"
  })
}

function targetFormulaParameterNames(modifier: any): string[] {
  const names = new Set<string>(scaleFormulaParameterNames(modifier))
  if (modifier?.parameterDeltas && typeof modifier.parameterDeltas === "object") {
    for (const key of Object.keys(modifier.parameterDeltas)) {
      names.add(key)
    }
  }
  return [...names]
}

function addModifier(mechanism: any) {
  const other = mechanisms.value.find(item => item.id !== mechanism.id)
  mechanism.buffModifiers ??= []
  mechanism.buffModifiers.push({
    id: internalId("modifier"),
    operation: "multiplyResolvedValue",
    factor: 1.25,
    targetMechanismId: other?.id ?? "",
    targetEffectIds: [],
    label: { zhCN: "" },
  })
  changed()
}

function modifierOperation(modifier: any): SharedModifierOperation {
  if (modifier?.operation === "addValue") return "addValue"
  if (modifier?.operation === ADD_FORMULA_PARAMETERS_OPERATION) return ADD_FORMULA_PARAMETERS_OPERATION
  if (modifier?.operation === FOLLOW_BUFF_COVERAGE_OPERATION) return FOLLOW_BUFF_COVERAGE_OPERATION
  if (modifier?.operation === SCALE_FORMULA_PARAMETER_BY_COVERAGE_OPERATION) return SCALE_FORMULA_PARAMETER_BY_COVERAGE_OPERATION
  return "multiplyResolvedValue"
}

function clearScaleFormulaParameterFields(modifier: any) {
  delete modifier.parameter
  delete modifier.baseValue
  delete modifier.sourceEffectId
  delete modifier.sourceBuffId
}

function setModifierOperation(mechanism: any, modifier: any, value: string) {
  const op: SharedModifierOperation = value === "addValue"
    ? "addValue"
    : value === ADD_FORMULA_PARAMETERS_OPERATION
      ? ADD_FORMULA_PARAMETERS_OPERATION
      : value === FOLLOW_BUFF_COVERAGE_OPERATION
        ? FOLLOW_BUFF_COVERAGE_OPERATION
        : value === SCALE_FORMULA_PARAMETER_BY_COVERAGE_OPERATION
          ? SCALE_FORMULA_PARAMETER_BY_COVERAGE_OPERATION
          : "multiplyResolvedValue"
  modifier.operation = op
  if (op === "addValue") {
    delete modifier.factor
    delete modifier.parameterDeltas
    clearScaleFormulaParameterFields(modifier)
    modifier.value ??= 10
  } else if (op === ADD_FORMULA_PARAMETERS_OPERATION) {
    delete modifier.factor
    delete modifier.value
    clearScaleFormulaParameterFields(modifier)
    modifier.parameterDeltas ??= {}
  } else if (op === FOLLOW_BUFF_COVERAGE_OPERATION) {
    delete modifier.factor
    delete modifier.value
    delete modifier.parameterDeltas
    clearScaleFormulaParameterFields(modifier)
  } else if (op === SCALE_FORMULA_PARAMETER_BY_COVERAGE_OPERATION) {
    delete modifier.factor
    delete modifier.value
    delete modifier.parameterDeltas
    delete modifier.sourceBuffId
    const ownEffectIds = (mechanism?.effects ?? [])
      .map((rule: any) => String(rule?.id ?? "").trim())
      .filter(Boolean)
    const existingSource = String(modifier.sourceEffectId ?? "").trim()
    if (!existingSource || !ownEffectIds.includes(existingSource)) {
      modifier.sourceEffectId = ownEffectIds[0] ?? ""
    }
    const candidateParams = scaleFormulaParameterNames(modifier)
    const existingParam = String(modifier.parameter ?? "").trim()
    if (!existingParam || (candidateParams.length > 0 && !candidateParams.includes(existingParam))) {
      modifier.parameter = candidateParams[0] ?? ""
    }
    if (typeof modifier.baseValue !== "number" || !Number.isFinite(modifier.baseValue)) {
      modifier.baseValue = 1
    }
  } else {
    delete modifier.value
    delete modifier.parameterDeltas
    clearScaleFormulaParameterFields(modifier)
    modifier.factor ??= 1.25
  }
  changed()
}

function setModifierTargetMechanism(modifier: any, value: string | null) {
  modifier.targetMechanismId = String(value ?? "")
  modifier.targetEffectIds = []
  if (modifierOperation(modifier) === SCALE_FORMULA_PARAMETER_BY_COVERAGE_OPERATION) {
    const candidates = scaleFormulaParameterNames(modifier)
    if (modifier.parameter && !candidates.includes(String(modifier.parameter))) {
      modifier.parameter = candidates[0] ?? ""
    }
  }
  changed()
}

function setModifierTargetEffects(modifier: any, value: string[] | null) {
  modifier.targetEffectIds = Array.isArray(value) ? value : []
  if (modifierOperation(modifier) === SCALE_FORMULA_PARAMETER_BY_COVERAGE_OPERATION) {
    const candidates = scaleFormulaParameterNames(modifier)
    const current = String(modifier.parameter ?? "").trim()
    if (!current || (candidates.length > 0 && !candidates.includes(current))) {
      modifier.parameter = candidates[0] ?? current
    }
  }
  changed()
}

function setModifierSourceEffectId(modifier: any, value: string | null) {
  modifier.sourceEffectId = String(value ?? "")
  delete modifier.sourceBuffId
  changed()
}

function clearModifierSourceBuffId(modifier: any) {
  delete modifier.sourceBuffId
  changed()
}

function setModifierParameter(modifier: any, value: string | null) {
  modifier.parameter = String(value ?? "")
  changed()
}

function setModifierBaseValue(modifier: any, rawValue: number | null) {
  if (rawValue === null || rawValue === undefined || !Number.isFinite(Number(rawValue))) {
    delete modifier.baseValue
  } else {
    modifier.baseValue = Number(rawValue)
  }
  changed()
}

function setParameterDelta(modifier: any, paramName: string, rawValue: number | null) {
  modifier.parameterDeltas ??= {}
  if (rawValue === null || rawValue === undefined || !Number.isFinite(Number(rawValue))) {
    delete modifier.parameterDeltas[paramName]
  } else {
    modifier.parameterDeltas[paramName] = Number(rawValue)
  }
  changed()
}

const newDeltaParamNames = ref<Record<string, string>>({})

function addParameterDeltaKey(modifier: any) {
  const key = String(modifier?.id ?? "")
  const name = String(newDeltaParamNames.value[key] ?? "").trim()
  if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(name) || name === "x") return
  modifier.parameterDeltas ??= {}
  if (!Object.prototype.hasOwnProperty.call(modifier.parameterDeltas, name)) {
    modifier.parameterDeltas[name] = 0
  }
  newDeltaParamNames.value[key] = ""
  changed()
}
</script>

<template>
  <MaintenanceSection
    title="共享辅助机制（主控与队友共用）"
    description="在此统一维护公式、面板来源与等级成长；引用该机制的主控 Buff 和队友 Buff 自动投影同一机制，开关、覆盖率与输入各自独立。"
  >
    <template #actions><NButton size="small" :disabled="disabled" @click="addMechanism"><template #icon><Plus :size="15" /></template>添加共享机制</NButton></template>
    <div v-if="!mechanisms.length" class="maintenance-empty">暂无共享辅助机制；未链接机制的队友 Buff 仍可独立维护规则。</div>
    <article v-for="(mechanism, index) in mechanisms" :key="index" class="maintenance-subcard shared-mechanism-card">
      <header class="maintenance-section-head">
        <div>
          <h4>{{ textOf(mechanism.name) || `共享机制 ${index + 1}` }}</h4>
          <div v-if="referencingLabels(mechanism.id).length" class="shared-mechanism-ref-tags">
            <NTag v-for="refLabel in referencingLabels(mechanism.id)" :key="refLabel" size="small" round>{{ refLabel }}</NTag>
          </div>
        </div>
        <NButton quaternary type="error" :disabled="disabled || referencesMechanism(mechanism.id)" title="删除共享机制（被引用时不可删除）" @click="removeMechanism(index)"><template #icon><Trash2 :size="16" /></template></NButton>
      </header>
      <div class="maintenance-grid">
        <label class="maintenance-field"><span>机制名称</span><NInput :value="textOf(mechanism.name)" :disabled="disabled" @update:value="mechanism.name = { zhCN: String($event) }; changed()" /></label>
        <label class="maintenance-field"><span>机制标识（引用后锁定）</span><NInput :value="mechanism.id" :disabled="disabled || referencesMechanism(mechanism.id)" @update:value="mechanism.id = String($event); changed()" /></label>
        <label class="maintenance-switch-field"><span>按技能等级成长</span><NSwitch :value="Boolean(mechanism.skillScaling)" :disabled="disabled" @update:value="setSkillScalingEnabled(mechanism, Boolean($event))" /></label>
        <label v-if="mechanism.skillScaling" class="maintenance-field"><span>成长技能类别</span><NSelect :value="mechanism.skillScaling.categoryId" :options="CATEGORY_OPTIONS" :disabled="disabled" @update:value="mechanism.skillScaling.categoryId = String($event); changed()" /></label>
      </div>

      <template v-if="mechanism.skillScaling">
        <div class="maintenance-row-head">
          <strong>技能等级成长表（LV1–LV16）</strong>
          <div class="shared-mechanism-param-add">
            <NInput :value="newParamNames[mechanism.id] ?? ''" placeholder="新增成长参数" :disabled="disabled" style="width: 150px" @update:value="newParamNames[mechanism.id] = String($event)" />
            <NButton size="small" :disabled="disabled" @click="addScalingParameter(mechanism)">添加参数</NButton>
          </div>
        </div>
        <div class="skill-table-wrap">
          <table class="skill-multiplier-table">
            <thead>
              <tr><th>成长参数</th><th v-for="level in 16" :key="level">{{ levelHeaderLabel(level) }}</th><th /></tr>
            </thead>
            <tbody>
              <tr v-for="[name, values] in scalingEntries(mechanism)" :key="name">
                <td>{{ sharedParameterLabel(name) }}</td>
                <td v-for="(_, levelIndex) in values" :key="levelIndex">
                  <NInputNumber :value="values[levelIndex]" :disabled="disabled" @update:value="setScalingValue(mechanism, name, levelIndex, $event)" />
                </td>
                <td><NButton quaternary type="error" size="tiny" :disabled="disabled" aria-label="删除成长参数" @click="removeScalingParameter(mechanism, name)"><template #icon><Trash2 :size="13" /></template></NButton></td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>

      <div class="buff-modifier-block">
        <div class="maintenance-row-head"><strong>共享效果规则</strong></div>
        <EffectRulesEditor
          :model="mechanism"
          :catalog="catalog"
          :disabled="disabled"
          :allow-coverage="true"
          :core-passive-scaling="model.coreSkill?.corePassiveScaling"
          :potential-vision-scaling="model.potentialVision?.scaling"
          :shared-mechanism-mode="true"
          :skill-scaling-parameters="mechanism.skillScaling?.parameters ?? null"
          @change="changed"
        />
      </div>

      <div class="buff-modifier-block">
        <div class="maintenance-row-head">
          <strong>共享 Buff 修饰（按机制目标自动投影两侧效果）</strong>
          <NButton size="small" :disabled="disabled" @click="addModifier(mechanism)"><template #icon><Plus :size="15" /></template>添加修饰</NButton>
        </div>
        <article v-for="(modifier, modIndex) in mechanism.buffModifiers ?? []" :key="modifier.id ?? modIndex" class="modifier-card">
          <header class="maintenance-row-head"><strong>修饰 {{ modIndex + 1 }}</strong><NButton quaternary type="error" :disabled="disabled" aria-label="删除修饰" @click="mechanism.buffModifiers.splice(modIndex, 1); changed()"><template #icon><Trash2 :size="16" /></template></NButton></header>
          <div class="modifier-grid">
            <label class="maintenance-field modifier-description"><span>说明</span><NInput :value="textOf(modifier.label)" :disabled="disabled" @update:value="modifier.label = { zhCN: String($event) }; changed()" /></label>
            <label class="maintenance-field"><span>修饰方式</span><NSelect :consistent-menu-width="false" :value="modifierOperation(modifier)" :options="MODIFIER_OPERATION_OPTIONS" :disabled="disabled" @update:value="setModifierOperation(mechanism, modifier, String($event ?? 'multiplyResolvedValue'))" /></label>
            <label class="maintenance-field"><span>目标共享机制</span><NSelect :consistent-menu-width="false" :value="modifier.targetMechanismId || null" :options="targetMechanismOptions(mechanism, modifier)" :disabled="disabled" @update:value="setModifierTargetMechanism(modifier, $event)" /></label>
            <label class="maintenance-field"><span>目标效果</span><NSelect multiple :consistent-menu-width="false" :value="modifier.targetEffectIds ?? []" :options="targetEffectOptions(modifier.targetMechanismId, modifier)" :disabled="disabled || !modifier.targetMechanismId" @update:value="setModifierTargetEffects(modifier, $event)" /></label>
            <label v-if="modifierOperation(modifier) === 'addValue'" class="maintenance-field modifier-factor"><span>追加数值</span><NInputNumber v-model:value="modifier.value" :disabled="disabled" @update:value="changed" /></label>
            <label v-else-if="modifierOperation(modifier) === 'multiplyResolvedValue'" class="maintenance-field modifier-factor"><span>倍率</span><NInputNumber v-model:value="modifier.factor" :disabled="disabled" :min="0" :step="0.05" @update:value="changed" /></label>
          </div>
          <div v-if="modifierOperation(modifier) === SCALE_FORMULA_PARAMETER_BY_COVERAGE_OPERATION" class="shared-modifier-scale">
            <div class="maintenance-grid">
              <label class="maintenance-field" data-layout-field="scale-source-effect">
                <span>来源效果（本机制内）</span>
                <NSelect
                  filterable
                  :consistent-menu-width="false"
                  :value="modifier.sourceEffectId || null"
                  :options="sourceEffectOptions(mechanism, modifier)"
                  :disabled="disabled"
                  :placeholder="(mechanism.effects ?? []).length ? '选择本机制内的来源效果' : '本机制暂无效果规则'"
                  @update:value="setModifierSourceEffectId(modifier, $event)"
                />
              </label>
              <label class="maintenance-field" data-layout-field="scale-target-parameter">
                <span>目标公式参数</span>
                <NSelect
                  filterable
                  :consistent-menu-width="false"
                  :value="modifier.parameter || null"
                  :options="scaleParameterOptions(modifier)"
                  :disabled="disabled || !modifier.targetMechanismId"
                  placeholder="选择目标公式参数"
                  @update:value="setModifierParameter(modifier, $event)"
                />
              </label>
              <label class="maintenance-field" data-layout-field="scale-base-value">
                <span>参数基准值</span>
                <NInputNumber
                  :value="modifier.baseValue ?? null"
                  :disabled="disabled"
                  :step="0.1"
                  placeholder="输入参数基准值"
                  @update:value="setModifierBaseValue(modifier, $event)"
                />
              </label>
            </div>
            <p v-if="hasUnsupportedSourceBuffId(modifier)" class="modifier-invalid-hint" role="alert">
              共享机制模板仅支持读取本机制内的来源效果覆盖率，不支持跨机制来源 Buff。
              <NButton size="tiny" quaternary type="error" :disabled="disabled" @click="clearModifierSourceBuffId(modifier)">清除跨机制来源</NButton>
            </p>
            <p v-if="hasNonFormulaScaleTarget(modifier)" class="modifier-invalid-hint" role="alert">
              按规则覆盖率缩放公式参数只能修饰公式规则，请改选目标公式效果。
            </p>
          </div>
          <div v-if="modifierOperation(modifier) === ADD_FORMULA_PARAMETERS_OPERATION" class="shared-modifier-deltas">
            <div class="maintenance-row-head">
              <strong>公式参数增量（单位同目标参数）</strong>
              <div class="shared-mechanism-param-add">
                <NInput :value="newDeltaParamNames[modifier.id] ?? ''" placeholder="新增参数增量" :disabled="disabled" style="width: 140px" @update:value="newDeltaParamNames[modifier.id] = String($event)" />
                <NButton size="small" :disabled="disabled" @click="addParameterDeltaKey(modifier)">添加参数</NButton>
              </div>
            </div>
            <div class="maintenance-grid">
              <label v-for="paramName in targetFormulaParameterNames(modifier)" :key="paramName" class="maintenance-field">
                <span>{{ sharedParameterLabel(paramName) }}增量</span>
                <NInputNumber
                  :value="modifier.parameterDeltas?.[paramName] ?? null"
                  :disabled="disabled"
                  clearable
                  :step="1"
                  placeholder="不叠加"
                  @update:value="setParameterDelta(modifier, paramName, $event)"
                />
              </label>
            </div>
          </div>
        </article>
      </div>
    </article>
  </MaintenanceSection>
</template>

<style scoped>
.shared-mechanism-card > .maintenance-section-head {
  flex-wrap: wrap;
  align-items: flex-start;
}

.shared-mechanism-card > .maintenance-section-head > div {
  flex: 1 1 180px;
  min-width: 0;
}

.shared-mechanism-ref-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 6px;
}

.shared-mechanism-ref-tags :deep(.n-tag) {
  height: auto;
  min-height: 24px;
  max-width: 100%;
  white-space: normal;
}

.shared-mechanism-ref-tags :deep(.n-tag__content) {
  white-space: normal;
  word-break: break-word;
}

.shared-mechanism-param-add {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.shared-modifier-deltas,
.shared-modifier-scale {
  min-width: 0;
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px dashed var(--app-border);
}

.modifier-card {
  min-width: 0;
}

.shared-modifier-scale :deep(.n-select),
.shared-modifier-scale :deep(.n-input-number),
.modifier-grid :deep(.n-select),
.modifier-grid :deep(.n-input-number) {
  width: 100%;
  min-width: 0;
}

.modifier-invalid-hint {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin: 8px 0 0;
  color: var(--app-red-strong, #c62828);
  font-size: 12px;
  font-weight: 600;
  line-height: 1.45;
  overflow-wrap: anywhere;
}
</style>
