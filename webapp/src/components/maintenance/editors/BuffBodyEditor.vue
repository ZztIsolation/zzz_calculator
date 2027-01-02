<script setup lang="ts">
import { computed } from "vue"
import { NButton, NInput, NInputNumber, NSelect, NSwitch } from "naive-ui"
import { Plus, Trash2 } from "lucide-vue-next"
import MaintenanceSection from "../MaintenanceSection.vue"
import EffectRulesEditor from "../EffectRulesEditor.vue"
import BuffModifiersEditor from "../BuffModifiersEditor.vue"
import { TEAMMATE_ABILITY_LABELS } from "@core/combatDefinitions.js"
import { SCOPE_OPTIONS } from "../maintenance-options"
import { textOf } from "../maintenance-model"
import { usesSharedMechanism, projectTeammateMechanismBuff } from "@core/sharedMechanism.js"
import { formatSharedMechanismPreview, isExpandedLinkedBuff } from "@/utils/sharedMechanismUi"

const props = defineProps<{ model: any, catalog: any, group?: any, disabled?: boolean }>()
const emit = defineEmits<{ change: [] }>()
const changed = () => emit("change")
const abilityOptions = Object.entries(TEAMMATE_ABILITY_LABELS).map(([value, label]) => ({ value, label }))
const cinemaOptions = Array.from({ length: 7 }, (_, value) => ({
  value, label: value === 0 ? "不限" : `${value} 影及以上`,
}))

const isLinkedMechanism = computed(() => usesSharedMechanism(props.model))

const linkedPreview = computed(() => {
  if (!isLinkedMechanism.value) return { lines: [], modifiers: [], error: "", mechanismName: "", hasSkillScaling: false }
  const agents = Array.isArray(props.catalog?.agents) ? props.catalog.agents : (props.catalog?.agents?.agents ?? [])
  const group = props.group
    ?? (props.catalog?.combatBuffs?.teammates ?? []).find((item: any) => (item.buffs ?? []).some((buff: any) => buff.id === props.model.id))
    ?? { id: props.model.mechanismRef.agentId, buffs: [props.model] }
  const ownerAgentId = props.model.mechanismRef.agentId ?? group.id
  const owner = agents.find((item: any) => item.id === ownerAgentId)
  const mechanism = (owner?.combatBuffs?.sharedMechanisms ?? [])
    .find((item: any) => item.id === props.model.mechanismRef.mechanismId)
  const mechanismName = textOf(mechanism?.name) || "关联共享机制"
  const hasSkillScaling = Boolean(mechanism?.skillScaling)
  try {
    const projected = projectTeammateMechanismBuff(group, props.model, agents)
    const formatted = formatSharedMechanismPreview(projected, {
      side: "team",
      meta: props.catalog?.meta ?? {},
    })
    return { lines: formatted.lines, modifiers: formatted.modifiers, error: "", mechanismName, hasSkillScaling }
  } catch (error: any) {
    if (isExpandedLinkedBuff(props.model)) {
      const formatted = formatSharedMechanismPreview(props.model, {
        side: "team",
        meta: props.catalog?.meta ?? {},
      })
      return { lines: formatted.lines, modifiers: formatted.modifiers, error: "", mechanismName, hasSkillScaling }
    }
    return { lines: [], modifiers: [], error: error?.message ?? "共享机制投影失败。", mechanismName, hasSkillScaling }
  }
})
function setScope(value: string) {
  props.model.scope = value
  if (value !== "inCombat") for (const rule of props.model.effects ?? []) delete rule.coverage
  changed()
}

function runtimeParameters() {
  props.model.runtimeParameters ??= []
  return props.model.runtimeParameters
}

function addRuntimeParameter() {
  runtimeParameters().push({ id: "buffParameter", kind: "enum", values: [1, 2, 3], defaultValue: 3 })
  changed()
}

function removeRuntimeParameter(index: number) {
  runtimeParameters().splice(index, 1)
  changed()
}

function runtimeParameterValuesText(parameter: any) {
  return (parameter?.values ?? []).join("/")
}

function setRuntimeParameterValues(parameter: any, value: string) {
  const values = value.split("/").map(item => item.trim()).filter(Boolean).map(item => {
    const numeric = Number(item)
    return Number.isFinite(numeric) ? numeric : item
  })
  parameter.values = values
  if (!values.some(item => String(item) === String(parameter.defaultValue))) {
    parameter.defaultValue = values[0]
  }
  changed()
}
</script>

<template>
  <div class="buff-body-editor">
    <MaintenanceSection title="当前 Buff">
      <div class="maintenance-grid">
        <label class="maintenance-field"><span>来源中文名</span><NInput :value="textOf(model.source)" :disabled="disabled" @update:value="model.source = { ...model.source, zhCN: String($event) }; changed()" /></label>
        <label v-if="group" class="maintenance-field">
          <span>来源类型</span>
          <NSelect :value="model.abilityType" :options="abilityOptions" :disabled="disabled"
            @update:value="model.abilityType = $event; changed()" />
        </label>
        <label v-if="group" class="maintenance-field">
          <span>影画要求</span>
          <NSelect :value="model.cinemaLevel" :options="cinemaOptions" :disabled="disabled"
            @update:value="model.cinemaLevel = $event; changed()" />
        </label>
        <label class="maintenance-field"><span>范围</span><NSelect :value="model.scope" :options="SCOPE_OPTIONS" :disabled="disabled" @update:value="setScope(String($event))" /></label>
        <label class="maintenance-field"><span>条件标签</span><NInput :value="textOf(model.conditionLabel)" :disabled="disabled" @update:value="model.conditionLabel = String($event) ? { zhCN: String($event) } : undefined; changed()" /></label>
        <label class="maintenance-switch-field"><span>首页/优化器显示</span><NSwitch :value="model.hidden !== true" :disabled="disabled" @update:value="model.hidden = !$event; changed()" /></label>
        <label class="maintenance-field maintenance-field-wide"><span>中文说明</span><NInput type="textarea" :value="textOf(model.description)" :disabled="disabled" @update:value="model.description = { ...model.description, zhCN: String($event) }; changed()" /></label>
      </div>
    </MaintenanceSection>
    <MaintenanceSection title="Buff 运行时参数">
      <template #actions><NButton size="small" :disabled="disabled" @click="addRuntimeParameter"><template #icon><Plus :size="15" /></template>添加参数</NButton></template>
      <div v-if="runtimeParameters().length" class="maintenance-stack">
        <div v-for="(parameter, index) in runtimeParameters()" :key="parameter.id ?? index" class="maintenance-grid">
          <label class="maintenance-field"><span>参数 ID</span><NInput v-model:value="parameter.id" :disabled="disabled" @update:value="changed" /></label>
          <label class="maintenance-field"><span>类型</span><NSelect v-model:value="parameter.kind" :options="[{ label: '分段枚举', value: 'enum' }]" :disabled="disabled" @update:value="changed" /></label>
          <label class="maintenance-field"><span>可选值（/ 分隔）</span><NInput :value="runtimeParameterValuesText(parameter)" :disabled="disabled" @update:value="setRuntimeParameterValues(parameter, String($event))" /></label>
          <label class="maintenance-field"><span>默认值</span><NInputNumber v-model:value="parameter.defaultValue" :disabled="disabled" :step="1" @update:value="changed" /></label>
          <NButton quaternary type="error" :disabled="disabled" title="删除 Buff 参数" @click="removeRuntimeParameter(index)"><template #icon><Trash2 :size="16" /></template></NButton>
        </div>
      </div>
      <div v-else class="maintenance-empty">暂无 Buff 运行时参数</div>
    </MaintenanceSection>
    <MaintenanceSection v-if="isLinkedMechanism" title="共享机制预览" description="该队友 Buff 引用主控角色的共享辅助机制，不在队友条目中重复保存公式；实际结算按满核心、队友槽位影画档位与队友面板输入计算。">
      <p class="linked-mechanism-note">共享机制：{{ linkedPreview.mechanismName }}。下方为只读默认投影预览{{ linkedPreview.hasSkillScaling ? '（12 级默认档位；描述中的成长占位会随队友影画自动替换）' : '' }}。</p>
      <div class="linked-mechanism-preview">
        <p v-for="line in linkedPreview.lines" :key="line">{{ line }}</p>
        <p v-for="line in linkedPreview.modifiers" :key="line">修饰：{{ line }}</p>
        <p v-if="linkedPreview.error" class="linked-mechanism-error">{{ linkedPreview.error }}</p>
      </div>
    </MaintenanceSection>
    <template v-else>
      <MaintenanceSection title="Buff 规则"><EffectRulesEditor :model="model" :catalog="catalog" :runtime-parameters="model.runtimeParameters ?? []" :disabled="disabled" :allow-coverage="model.scope === 'inCombat'" @change="changed" /></MaintenanceSection>
      <MaintenanceSection title="Buff 修饰"><BuffModifiersEditor :model="model" :catalog="catalog" :disabled="disabled" @change="changed" /></MaintenanceSection>
    </template>
  </div>
</template>
