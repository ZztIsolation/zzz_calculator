<script setup lang="ts">
import { computed } from "vue"
import { NAlert, NButton, NSelect } from "naive-ui"
import { Plus, Trash2 } from "lucide-vue-next"
import { skillEffectTargetRows } from "@core/skillMultiplierCandidates.js"
import { textOf } from "./maintenance-model"
import {
  SKILL_TYPE_OPTIONS,
  SKILL_TAG_OPTIONS,
  agentSkillOptions,
  categoryForSkillType,
  defaultSkillTarget,
  option,
  skillById,
  skillTypeOptionsForSkill,
  specificMoveOptions,
} from "./maintenance-options"

const props = defineProps<{
  targets: any[]
  mode: "specific" | "skillType" | "skillTag" | "mixed"
  catalog: any
  disabled?: boolean
  preferredSkillId?: string
  stat?: string
}>()
const emit = defineEmits<{ change: [] }>()

function targetRows(target: any) {
  const skill = skillById(props.catalog, target.agentSkillId)
  const category = skill?.categories?.find((entry: any) => entry.id === target.categoryId)
  const move = category?.moves?.find((entry: any) => entry.id === target.moveId)
  const rows = move ? skillEffectTargetRows(category, move, props.stat) : []
  return [option("", "整招式"), ...rows.map((row: any) => option(row.id, textOf(row.label) || "未命名倍率行"))]
}

const legacyTargets = computed(() => props.targets.filter(target => !["specific", "skillType", "skillTag"].includes(target?.kind)))
const specificTargets = computed(() => props.targets.filter(target => target?.kind === "specific"))
const generalSkillTypes = computed(() => props.targets
  .filter(target => target?.kind === "skillType")
  .map(target => String(target.skillType ?? ""))
  .filter(Boolean)
  .filter((value, index, values) => values.indexOf(value) === index))
const generalSkillTags = computed(() => props.targets
  .filter(target => target?.kind === "skillTag")
  .map(target => String(target.skillTag ?? ""))
  .filter(Boolean)
  .filter((value, index, values) => values.indexOf(value) === index))

function addTarget() {
  props.targets.push(defaultSkillTarget(props.catalog, props.preferredSkillId))
  emit("change")
}

function removeTarget(target: any) {
  const index = props.targets.indexOf(target)
  if (index >= 0) props.targets.splice(index, 1)
  if (!specificTargets.value.length) props.targets.push(defaultSkillTarget(props.catalog, props.preferredSkillId))
  emit("change")
}

function clearLegacyTargets() {
  const next = props.mode === "skillType"
    ? [{ kind: "skillType", skillType: "basic" }]
    : props.mode === "skillTag"
      ? [{ kind: "skillTag", skillTag: "dashAttack" }]
      : props.mode === "mixed"
        ? [
            { kind: "skillType", skillType: "basic" },
            { kind: "skillTag", skillTag: "dashAttack" },
          ]
      : [defaultSkillTarget(props.catalog, props.preferredSkillId)]
  props.targets.splice(0, props.targets.length, ...next)
  emit("change")
}

function changeSkill(target: any, value: string) {
  Object.assign(target, defaultSkillTarget(props.catalog, value))
  delete target.moveId
  delete target.rowId
  emit("change")
}

function changeSkillType(target: any, value: string) {
  target.skillType = value
  target.categoryId = categoryForSkillType(props.catalog, target.agentSkillId, value)?.id ?? ""
  delete target.moveId
  delete target.rowId
  emit("change")
}

function changeMove(target: any, value: string) {
  if (value) target.moveId = value
  else delete target.moveId
  delete target.rowId
  emit("change")
}

function changeRow(target: any, value: string) {
  if (value) target.rowId = value
  else delete target.rowId
  emit("change")
}

function changeGeneralSkillTypes(values: Array<string | number>) {
  const next = [...new Set(values.map(value => String(value)).filter(Boolean))]
    .map(skillType => ({ kind: "skillType", skillType }))
  if (props.mode === "mixed") {
    props.targets.splice(0, props.targets.length, ...next, ...props.targets.filter(target => target?.kind !== "skillType"))
  } else {
    props.targets.splice(0, props.targets.length, ...next)
  }
  emit("change")
}

function changeGeneralSkillTags(values: Array<string | number>) {
  const next = [...new Set(values.map(value => String(value)).filter(Boolean))]
    .map(skillTag => ({ kind: "skillTag", skillTag }))
  if (props.mode === "mixed") {
    props.targets.splice(0, props.targets.length, ...props.targets.filter(target => target?.kind !== "skillTag"), ...next)
  } else {
    props.targets.splice(0, props.targets.length, ...next)
  }
  emit("change")
}
</script>

<template>
  <div class="skill-target-editor">
    <NAlert v-if="legacyTargets.length" type="error" title="旧版招式目标无法识别">
      <NButton size="small" :disabled="disabled" @click="clearLegacyTargets">重新选择</NButton>
    </NAlert>

    <template v-if="mode === 'specific'">
      <article v-for="(target, index) in specificTargets" :key="`${target.agentSkillId}:${target.skillType}:${target.moveId ?? ''}:${index}`" class="skill-target-card">
        <div class="skill-target-specific-grid">
          <label class="maintenance-field" data-field-key="agentSkillId"><span>角色</span><NSelect filterable :consistent-menu-width="false" :value="target.agentSkillId" :options="agentSkillOptions(catalog)" :disabled="disabled" @update:value="changeSkill(target, String($event))" /></label>
          <label class="maintenance-field" data-field-key="skillType"><span>技能大类</span><NSelect :value="target.skillType" :options="skillTypeOptionsForSkill(catalog, target.agentSkillId)" :disabled="disabled" @update:value="changeSkillType(target, String($event))" /></label>
          <label class="maintenance-field" data-field-key="moveId"><span>招式</span><NSelect filterable :consistent-menu-width="false" :value="target.moveId ?? ''" :options="specificMoveOptions(catalog, target.agentSkillId, target.skillType)" :disabled="disabled" @update:value="changeMove(target, String($event))" /></label>
          <label v-if="target.moveId" class="maintenance-field" data-field-key="rowId"><span>倍率行</span><NSelect filterable :consistent-menu-width="false" :value="target.rowId ?? ''" :options="targetRows(target)" :disabled="disabled" @update:value="changeRow(target, String($event))" /></label>
          <NButton class="skill-target-remove" quaternary type="error" :disabled="disabled" title="删除技能目标" @click="removeTarget(target)"><template #icon><Trash2 :size="16" /></template></NButton>
        </div>
      </article>
      <NButton size="small" :disabled="disabled" @click="addTarget"><template #icon><Plus :size="15" /></template>添加指定目标</NButton>
    </template>

    <div v-else-if="mode === 'mixed'" class="maintenance-grid skill-target-mixed-grid">
      <label class="maintenance-field" data-field-key="skillType">
        <span>技能大类</span>
        <NSelect multiple filterable :consistent-menu-width="false" :value="generalSkillTypes" :options="SKILL_TYPE_OPTIONS" :disabled="disabled" placeholder="请选择技能大类" @update:value="changeGeneralSkillTypes($event)" />
      </label>
      <label class="maintenance-field" data-field-key="skillTag">
        <span>招式标签</span>
        <NSelect multiple filterable :consistent-menu-width="false" :value="generalSkillTags" :options="SKILL_TAG_OPTIONS" :disabled="disabled" placeholder="请选择招式标签" @update:value="changeGeneralSkillTags($event)" />
      </label>
    </div>
    <label v-else-if="mode === 'skillType'" class="maintenance-field maintenance-field-wide" data-field-key="skillType">
      <span>技能大类</span>
      <NSelect multiple filterable :consistent-menu-width="false" :value="generalSkillTypes" :options="SKILL_TYPE_OPTIONS" :disabled="disabled" placeholder="请选择至少一个技能大类" @update:value="changeGeneralSkillTypes($event)" />
    </label>
    <label v-else class="maintenance-field maintenance-field-wide" data-field-key="skillTag">
      <span>招式标签</span>
      <NSelect multiple filterable :consistent-menu-width="false" :value="generalSkillTags" :options="SKILL_TAG_OPTIONS" :disabled="disabled" placeholder="请选择至少一个招式标签" @update:value="changeGeneralSkillTags($event)" />
    </label>
  </div>
</template>
