<script setup lang="ts">
import { NAlert, NButton, NInput, NInputNumber, NRadioButton, NRadioGroup, NSelect, NSwitch } from "naive-ui"
import { Plus, Trash2 } from "lucide-vue-next"
import { isAllowedInCombatFormulaOutput } from "@core/effectFormula.js"
import { createSystemManagedCoverage } from "@core/maintenanceValidation.js"
import { statLabel } from "@/utils/format"
import { sharedParameterLabel } from "@/utils/sharedMechanismUi"
import SkillTargetEditor from "./SkillTargetEditor.vue"
import TeammateSkillFields from "./TeammateSkillFields.vue"
import {
  ANOMALY_SETTLEMENT_OPTIONS, ANOMALY_VARIANT_OPTIONS, ATTRIBUTE_OPTIONS, BASIS_OPTIONS, DERIVED_SOURCE_KIND_OPTIONS, EFFECT_MODE_OPTIONS, EFFECT_TYPE_OPTIONS, EVENT_STAT_KEYS, FORMULA_SOURCE_KIND_OPTIONS, FORMULA_VALUE_UNIT_OPTIONS, IN_COMBAT_FORMULA_SOURCE_STAT_OPTIONS, OUT_OF_COMBAT_EFFECT_SOURCE_STAT_OPTIONS, SCOPE_OPTIONS,
  OUT_OF_COMBAT_REQUIREMENT_STAT_OPTIONS, SPECIALTY_OPTIONS, TARGET_KIND_OPTIONS, anomalyOptions, defaultEffectRule, defaultGeneralSkillTargets, defaultMixedSkillTargets, defaultModeForStat, defaultSkillTarget, option, statOptions, turbulenceSecondaryOptions,
} from "./maintenance-options"
import { internalId, textOf } from "./maintenance-model"

const props = withDefaults(defineProps<{
  model: any
  catalog: any
  disabled?: boolean
  simple?: boolean
  allowCoverage?: boolean
  allowGuaranteedCrit?: boolean
  allowModificationValues?: boolean
  preferredSkillId?: string
  corePassiveScaling?: any
  potentialVisionScaling?: any
  runtimeParameters?: any[]
  sharedStackRules?: any[]
  sharedMechanismMode?: boolean
  skillScalingParameters?: Record<string, number[]> | null
}>(), { simple: false, allowCoverage: false, allowModificationValues: false, preferredSkillId: "", corePassiveScaling: null, potentialVisionScaling: null, runtimeParameters: () => [], sharedStackRules: () => [], sharedMechanismMode: false, skillScalingParameters: null })
const emit = defineEmits<{ change: [] }>()

function rules() {
  return Array.isArray(props.model.effects) ? props.model.effects as any[] : []
}

function addRule() {
  props.model.effects ??= []
  props.model.effects.push(defaultEffectRule())
  emit("change")
}

function removeRule(index: number) {
  props.model.effects?.splice(index, 1)
  emit("change")
}

function canMarkGuaranteedCrit(rule: any) {
  return props.allowGuaranteedCrit && (rule.guaranteedCrit || (
    rule.type === "fixed" && rule.stat === "critRate" && !rule.valueSource
    && rule.target?.kind === "skill" && ruleScope(rule) === "inCombat" && rule.value === 100
  ))
}

function setGuaranteedCrit(rule: any, enabled: boolean) {
  if (enabled) rule.guaranteedCrit = true
  else {
    delete rule.guaranteedCrit
    delete rule.pairedCritDmgEffectIds
  }
  emit("change")
}

function pairedCritDmgOptions() {
  return rules().flatMap((rule, i) => rule.stat === "critDmg" && ruleScope(rule) === "inCombat"
    && (rule.target?.kind ?? "default") === "default" && rule.id
    ? [{ value: rule.id, label: `增幅 ${i + 1} · ${textOf(rule.label) || "暴击伤害"}` }]
    : [])
}

function setPairedCritDmg(rule: any, ids: string[]) {
  if (ids.length) rule.pairedCritDmgEffectIds = ids
  else delete rule.pairedCritDmgEffectIds
  emit("change")
}

function setCoverageEnabled(rule: any, enabled: boolean) {
  if (enabled) rule.coverage = createSystemManagedCoverage(Number(rule.coverage?.default ?? 1))
  else delete rule.coverage
  emit("change")
}

function coveragePercent(rule: any) {
  return Number(rule.coverage?.default ?? 1) * 100
}

function setCoveragePercent(rule: any, value: number | null) {
  rule.coverage = createSystemManagedCoverage(Math.max(0, Math.min(100, Number(value ?? 0))) / 100)
  emit("change")
}

function changeType(rule: any, type: string) {
  rule.type = type
  if (!["fixed", "stacked"].includes(type) || (type !== "fixed" && rule.valueSource?.kind === "teammateSkillScaling")) delete rule.valueSource
  if (type !== "stacked") delete rule.activationStacks
  if (type === "derived") {
    rule.sourceLabel ??= { zhCN: "来源数值" }
    rule.defaultSourceValue ??= 0
    rule.ratio ??= 0
  } else if (type === "formula") {
    rule.source ??= { variable: "x", label: { zhCN: "来源数值" }, defaultValue: 0 }
    rule.formula ??= { expression: "", valueUnit: "storedValue" }
  } else if (type === "stacked") {
    rule.valuePerStack ??= Number(rule.value ?? 0)
    rule.maxStacks ??= 1
    rule.defaultStacks ??= rule.maxStacks
  } else {
    rule.value ??= Number(rule.valuePerStack ?? 0)
  }
  emit("change")
}

function stackedUsesActivationValue(rule: any) {
  return rule.type === "stacked"
    && rule.activationStacks !== undefined
    && rule.activationStacks !== null
    && rule.activationStacks !== ""
    && Number.isFinite(Number(rule.value))
}

function editableValueKey(rule: any) {
  if (rule.valueSource) return "value"
  return rule.type === "stacked" && !stackedUsesActivationValue(rule) ? "valuePerStack" : "value"
}

function allowsOutOfCombatAnomalyTarget(rule: any) {
  return rule?.type === "formula"
    && formulaSourceKind(rule) === "outOfCombatStat"
    && ["anomalyCritRate", "anomalyDamageBonus"].includes(rule.stat)
    && rule.source?.stat === "anomalyMastery"
    && rule.formula?.valueUnit === "storedPercent"
}

function inCombatFormulaCandidateTarget(kind: string) {
  if (kind === "default") return { kind: "default" }
  if (kind === "anomaly") return { kind: "anomaly", settlementType: "attribute" }
  return { kind: "skill", skillTargets: [] }
}

function inCombatFormulaAllowsTarget(rule: any, kind: string) {
  if (!isInCombatFormulaRule(rule)) return true
  const target = inCombatFormulaCandidateTarget(kind)
  const options = statOptions(props.catalog, target.kind, target.kind === "anomaly" ? "attribute" : undefined)
  return options.some(item => isAllowedInCombatFormulaOutput({
    ...rule,
    stat: String(item.value),
    mode: "flat",
    target,
    formula: {
      ...(rule.formula ?? {}),
      valueUnit: String(item.value) === "atkFlat" ? "storedValue" : "storedPercent",
    },
  }, "self"))
}

function supportsEventRequirement(rule: any) {
  if (ruleScope(rule) !== "inCombat") return false
  if (rule.target?.kind === "skill" || rule.target?.kind === "anomaly") return true
  return EVENT_STAT_KEYS.has(rule.stat) || statOptions(props.catalog, "skill").some(item => item.value === rule.stat)
}

function changeTarget(rule: any, kind: string) {
  if (allowsOutOfCombatAnomalyTarget(rule)) {
    if (!['default', 'anomaly'].includes(kind)) return
  } else if (isInCombatFormulaRule(rule)) {
    if (!inCombatFormulaAllowsTarget(rule, kind)) return
  } else if (rule.type === "formula" && formulaSourceKind(rule) !== "runtime") {
    rule.target = { kind: "default" }
    emit("change")
    return
  }
  delete rule.appliesTo
  if (kind === "specific") {
    const existing = (rule.target?.skillTargets ?? []).filter((target: any) => target?.kind === "specific")
    rule.target = { kind: "skill", skillTargets: existing.length ? existing : [defaultSkillTarget(props.catalog, props.preferredSkillId)] }
  } else if (kind === "skillType") {
    const existing = (rule.target?.skillTargets ?? []).filter((target: any) => target?.kind === "skillType")
    rule.target = { kind: "skill", skillTargets: existing.length ? existing : defaultGeneralSkillTargets() }
  } else if (kind === "skillTag") {
    const existing = (rule.target?.skillTargets ?? []).filter((target: any) => target?.kind === "skillTag")
    rule.target = { kind: "skill", skillTargets: existing.length ? existing : [{ kind: "skillTag", skillTag: "dashAttack" }] }
  } else if (kind === "mixed") {
    const existingTypes = (rule.target?.skillTargets ?? []).filter((target: any) => target?.kind === "skillType")
    const existingTags = (rule.target?.skillTargets ?? []).filter((target: any) => target?.kind === "skillTag")
    rule.target = {
      kind: "skill",
      skillTargets: [
        ...(existingTypes.length ? existingTypes : defaultMixedSkillTargets().filter(target => target.kind === "skillType")),
        ...(existingTags.length ? existingTags : defaultMixedSkillTargets().filter(target => target.kind === "skillTag")),
      ],
    }
  } else if (kind === "anomaly") {
    rule.target = {
      kind: "anomaly",
      settlementType: "attribute",
    }
  } else {
    rule.target = { kind: "default" }
  }
  const options = statOptionsForRule(rule)
  if (!options.some(item => item.value === rule.stat)) rule.stat = String(options[0]?.value ?? (isInCombatFormulaRule(rule) ? "dmgBonus" : "atkFlat"))
  if (isInCombatFormulaRule(rule) && rule.formula) {
    if (rule.stat === "atkFlat") rule.formula.valueUnit = "storedValue"
    else if (["critDmg", "skillMultiplierScaleBonus", "anomalyCritRate"].includes(rule.stat)) rule.formula.valueUnit = "storedPercent"
  }
  syncMode(rule)
  emit("change")
}

function targetMode(rule: any): "default" | "anomaly" | "specific" | "skillType" | "skillTag" | "mixed" {
  if (rule.target?.kind === "anomaly") return "anomaly"
  if (rule.target?.kind !== "skill") return "default"
  const targets = rule.target.skillTargets ?? []
  const hasSkillType = targets.some((target: any) => target?.kind === "skillType")
  const hasSkillTag = targets.some((target: any) => target?.kind === "skillTag")
  if (hasSkillType && hasSkillTag) return "mixed"
  if (hasSkillTag) return "skillTag"
  return hasSkillType ? "skillType" : "specific"
}

function changeStat(rule: any, stat: string) {
  if (rule.type === "formula" && formulaSourceKind(rule) === "inCombatStat") {
    const nextValueUnit = stat === "atkFlat"
      ? "storedValue"
      : ["critDmg", "skillMultiplierScaleBonus", "anomalyCritRate"].includes(stat)
        ? "storedPercent"
        : (rule.formula?.valueUnit ?? "storedPercent")
    const candidate = { ...rule, stat, mode: "flat", formula: { ...(rule.formula ?? {}), valueUnit: nextValueUnit } }
    if (!isAllowedInCombatFormulaOutput(candidate, "self")) {
      rule.stat = "dmgBonus"
    } else {
      rule.stat = stat
      rule.formula ??= { expression: "", valueUnit: nextValueUnit }
      rule.formula.valueUnit = nextValueUnit
    }
    rule.mode = "flat"
    emit("change")
    return
  }
  rule.stat = stat
  delete rule.valueSource
  delete rule.appliesTo
  syncMode(rule)
  emit("change")
}

function syncMode(rule: any) {
  if (["skill", "anomaly"].includes(rule.target?.kind) || EVENT_STAT_KEYS.has(rule.stat)) {
    rule.mode = "flat"
    delete rule.basis
  } else if (!rule.mode || !["flat", "pct"].includes(rule.mode)) {
    rule.mode = defaultModeForStat(rule.stat)
  }
}

function anomalyTargetOptions(rule: any) {
  const types = settlementTypesForRule(rule)
  if (types.length === 1 && types[0] === "turbulence") return turbulenceSecondaryOptions(props.catalog)
  return anomalyOptions(props.catalog, types.includes("disorder"))
}

function settlementTypesForRule(rule: any): string[] {
  const values = Array.isArray(rule.target?.settlementTypes)
    ? rule.target.settlementTypes
    : [rule.target?.settlementType ?? "attribute"]
  return Array.from(new Set<string>(values.map((value: any) => String(value)).filter((value: string) => ANOMALY_SETTLEMENT_OPTIONS.some(option => option.value === value))))
}

function settlementOptionsForRule(rule: any) {
  if (rule.stat === "releaseProficiencyYieldBonus" || rule.stat === "releaseMultiplierBonus" || rule.stat === "anomalyCritRatePerInitialMasteryAbove100") return ANOMALY_SETTLEMENT_OPTIONS.filter(option => option.value === "release")
  if (["turbulenceDamageBonus", "turbulenceBaseMultiplierBonus"].includes(rule.stat)) return ANOMALY_SETTLEMENT_OPTIONS.filter(option => option.value === "turbulence")
  if (["disorderDamageBonus", "disorderBaseMultiplierBonus", "stunDmgMultiplierBonusFloorAlways"].includes(rule.stat)) return ANOMALY_SETTLEMENT_OPTIONS.filter(option => option.value === "disorder")
  if (rule.stat === "anomalyDurationBonusSeconds") return ANOMALY_SETTLEMENT_OPTIONS.filter(option => ["attribute", "turbulence", "disorder"].includes(String(option.value)))
  return ANOMALY_SETTLEMENT_OPTIONS
}

function settlementTypeForOptions(rule: any) {
  return settlementTypesForRule(rule).includes("release") ? "release" : settlementTypesForRule(rule)[0] ?? "attribute"
}

function unavailableSkillStat(value: string | number) {
  return option(value, "原增幅不适用于技能，请重新选择")
}

function statOptionsForRule(rule: any) {
  const options = statOptions(props.catalog, rule.target?.kind, settlementTypeForOptions(rule))
  if (isInCombatFormulaRule(rule)) {
    return options.filter(item => isAllowedInCombatFormulaOutput({
      ...rule,
      stat: String(item.value),
      mode: "flat",
      formula: {
        ...(rule.formula ?? {}),
        valueUnit: String(item.value) === "atkFlat" ? "storedValue" : "storedPercent",
      },
    }, "self"))
  }
  if (rule.target?.kind !== "anomaly" || settlementTypesForRule(rule).length === 1) return options
  return options.filter(item => !["anomalyCritRatePerInitialMasteryAbove100", "releaseProficiencyYieldBonus", "releaseMultiplierBonus", "anomalyDurationBonusSeconds", "turbulenceDamageBonus", "turbulenceBaseMultiplierBonus", "disorderDamageBonus", "disorderBaseMultiplierBonus", "stunDmgMultiplierBonusFloorAlways"].includes(String(item.value)))
}

function changeAnomalySettlements(rule: any, values: unknown) {
  const options = settlementOptionsForRule(rule)
  const normalizedTypes = (Array.isArray(values) ? values : [values])
    .map(String)
    .filter(value => options.some(option => option.value === value))
  const nextTypes = [...new Set(normalizedTypes.length ? normalizedTypes : ["attribute"])]
  if (nextTypes.length === 1) {
    rule.target.settlementType = nextTypes[0]
    delete rule.target.settlementTypes
  } else {
    rule.target.settlementTypes = nextTypes
    delete rule.target.settlementType
  }
  delete rule.target.anomalyEffects
  if (nextTypes.length !== 1 || nextTypes[0] !== "attribute") delete rule.target.anomalyVariants
  if (nextTypes.length !== 1 || nextTypes[0] !== "release") delete rule.target.releaseTargets
  const allowedStats = statOptions(props.catalog, "anomaly", settlementTypeForOptions(rule))
  if (!allowedStats.some(item => item.value === rule.stat)) {
    rule.stat = String(allowedStats[0]?.value ?? "anomalyDamageBonus")
    syncMode(rule)
  }
  emit("change")
}

function releaseTargetKey(target: any) {
  return `${String(target?.agentId ?? "")}\u0000${String(target?.profileId ?? "")}`
}

function releaseTargetOptions() {
  const agents = Array.isArray(props.catalog?.agents) ? props.catalog.agents : props.catalog?.agents?.agents ?? []
  return agents
    .map((agent: any) => ({
      type: "group",
      label: textOf(agent.name) || agent.id,
      key: String(agent.id),
      children: (agent.anomalyReleaseProfiles ?? []).map((profile: any) => ({
        label: textOf(profile.name) || profile.id,
        value: `${String(agent.id)}\u0000${String(profile.id)}`,
      })),
    }))
    .filter((group: any) => group.children.length)
}

function releaseTargetValues(rule: any) {
  return (Array.isArray(rule.target?.releaseTargets) ? rule.target.releaseTargets : [])
    .map(releaseTargetKey)
}

function changeReleaseTargets(rule: any, values: unknown) {
  const selected = Array.isArray(values) ? values.map(String) : []
  const options = releaseTargetOptions().flatMap((group: any) => group.children ?? [])
  const allowed = new Set(options.map((item: any) => String(item.value)))
  const targets = [...new Set(selected)]
    .filter(value => allowed.has(value))
    .map(value => {
      const [agentId, profileId] = value.split("\u0000")
      return { agentId, profileId }
    })
  if (targets.length) rule.target.releaseTargets = targets
  else delete rule.target.releaseTargets
  emit("change")
}

function changeAnomalyEffects(rule: any, values: unknown) {
  const effects = Array.isArray(values) ? values.map(String) : []
  if (effects.length) rule.target.anomalyEffects = effects
  else delete rule.target.anomalyEffects
  emit("change")
}

function anomalyTargetPlaceholder(rule: any) {
  const types = settlementTypesForRule(rule)
  if (types.includes("disorder") && types.length === 1) return "全部紊乱"
  if (types.includes("luminescence") && types.length === 1) return "全部耀变"
  if (types.includes("turbulence") || types.includes("release")) return "全部异常类型 / 原异常"
  return "全部属性异常"
}

function corePassiveScalingFieldOptions() {
  const levels = props.corePassiveScaling?.levels ?? []
  if (!levels.length) return [option("", "固定值")]
  const fields = Object.keys(levels[0] ?? {}).filter(key => key !== "level"
    && levels.every((level: any) => Number.isFinite(Number(level?.[key]))))
  return [
    option("", "固定值"),
    ...fields.map(field => {
      return option(field, `核心被动倍率 · ${({
        critDmgPct: "核心暴击伤害%",
        dmgBonusPct: "核心伤害加成%",
        windTeammateDmgBonusPct: "同风队友条件伤害加成%",
        searAnomalyCritDmgPct: "灼蚀异常暴伤%",
        anomalyProficiencyFlat: "异常精通",
        assaultCritRatePct: "强击基础暴击率%",
        assaultCritRatePerAnomalyProficiencyPct: "每点精通增加强击暴击率%",
        andanteAtkRatioPct: "如歌的行板加攻比例%",
        flyTheFlagAtkRatioPct: "展旗加攻比例%",
        flyTheFlagVortexAtkRatio: "涡流展旗加攻系数",
        flyTheFlagVortexAtkRatioPct: "涡流展旗加攻比例%",
        openMeridiansSheerForceRatioPct: "通窍贯穿力比例%",
        shieldImpactRatioPct: "护盾冲击力倍率%",
        shieldFlat: "护盾基础值",
        aegisAtkBonus: "荣光之盾加攻",
        angelicAtkCap: "天使协律加攻上限",
        tanukiWishAtkCap: "狸之愿加攻上限",
      } as Record<string, string>)[field] ?? statLabel(field, props.catalog?.meta)}`)
    }),
  ]
}

function potentialVisionScalingFieldOptions() {
  const levels = props.potentialVisionScaling?.levels ?? []
  if (!levels.length) return []
  const fields = Object.keys(levels[0] ?? {}).filter(key => key !== "level"
    && levels.every((level: any) => Number.isFinite(Number(level?.[key]))))
  return fields.map(field => option(`potential:${field}`, `潜能影像倍率 · ${statLabel(field, props.catalog?.meta)}`))
}

function valueSourceOptions() {
  return [...corePassiveScalingFieldOptions(), ...potentialVisionScalingFieldOptions()]
}

function valueSourceOptionValue(rule: any) {
  if (rule.valueSource?.kind === "potentialVisionScaling") return `potential:${rule.valueSource.field}`
  return rule.valueSource?.field ?? ""
}

function setValueSourceField(rule: any, field: string | null) {
  const normalized = String(field ?? "").trim()
  if (!normalized) {
    delete rule.valueSource
  } else if (normalized.startsWith("potential:")) {
    const potentialField = normalized.slice("potential:".length)
    rule.valueSource = { kind: "potentialVisionScaling", field: potentialField }
    const firstValue = Number(props.potentialVisionScaling?.levels?.[0]?.[potentialField])
    if (Number.isFinite(firstValue)) rule.value = firstValue
  } else {
    rule.valueSource = { kind: "corePassiveScaling", field: normalized }
    const firstValue = Number(props.corePassiveScaling?.levels?.[0]?.[normalized])
    if (Number.isFinite(firstValue)) rule.value = firstValue
  }
  if (rule.type === "stacked") {
    if (rule.valueSource) delete rule.valuePerStack
    else if (!stackedUsesActivationValue(rule)) rule.valuePerStack ??= Number(rule.value ?? 0)
  }
  emit("change")
}

function setPotentialRequirement(rule: any, key: "minPotentialLevel" | "maxPotentialLevel", value: number | null) {
  if (value != null) rule.requirement = { ...(rule.requirement ?? {}), [key]: value }
  else if (rule.requirement) {
    delete rule.requirement[key]
    if (!Object.keys(rule.requirement).length) delete rule.requirement
  }
  emit("change")
}

function ruleScope(rule: any) {
  return rule.scope ?? props.model.scope ?? "outOfCombat"
}

function setRuleScope(rule: any, value: string) {
  if (value === (props.model.scope ?? "outOfCombat")) delete rule.scope
  else rule.scope = value
  emit("change")
}

function derivedSourceKind(rule: any) {
  return rule.source?.kind === "outOfCombatStat" ? "outOfCombatStat" : "runtime"
}

function formulaSourceKind(rule: any) {
  if (rule.source?.kind === "inCombatStat") return "inCombatStat"
  if (rule.source?.kind === "outOfCombatStat") return "outOfCombatStat"
  return "runtime"
}

function isInCombatFormulaRule(rule: any) {
  return rule.type === "formula" && formulaSourceKind(rule) === "inCombatStat"
}

function inCombatFormulaSourceUnit(stat: string) {
  return ["critRate", "critDmg", "penRatio"].includes(stat)
    ? "storedPercent"
    : "storedValue"
}

function inCombatFormulaSourceLabel(stat: string) {
  return String(IN_COMBAT_FORMULA_SOURCE_STAT_OPTIONS.find(option => option.value === stat)?.label ?? stat)
}

function outOfCombatFormulaSourceUnit(stat: string) {
  return ["critRate", "critDmg", "penRatio"].includes(stat)
    ? "storedPercent"
    : "storedValue"
}

function outOfCombatFormulaSourceLabel(stat: string) {
  return String(OUT_OF_COMBAT_EFFECT_SOURCE_STAT_OPTIONS.find(option => option.value === stat)?.label ?? stat)
}

function setFormulaSourceKind(rule: any, value: string) {
  if (value === "inCombatStat") {
    const stat = IN_COMBAT_FORMULA_SOURCE_STAT_OPTIONS.some(option => option.value === rule.source?.stat)
      ? String(rule.source.stat)
      : "critRate"
    rule.scope = "inCombat"
    if (!isAllowedInCombatFormulaOutput({ ...rule, source: { ...rule.source, kind: "inCombatStat", stat } })) {
      rule.stat = "dmgBonus"
      rule.mode = "flat"
      rule.target = { kind: "default" }
    }
    rule.source = {
      kind: "inCombatStat",
      stat,
      unit: inCombatFormulaSourceUnit(stat),
      label: { zhCN: inCombatFormulaSourceLabel(stat) },
    }
  } else if (value === "outOfCombatStat") {
    const stat = OUT_OF_COMBAT_EFFECT_SOURCE_STAT_OPTIONS.some(option => option.value === rule.source?.stat)
      ? String(rule.source.stat)
      : "energyRegen"
    rule.scope = "inCombat"
    if (!allowsOutOfCombatAnomalyTarget(rule)) rule.target = { kind: "default" }
    rule.source = {
      kind: "outOfCombatStat",
      stat,
      unit: outOfCombatFormulaSourceUnit(stat),
      label: { zhCN: outOfCombatFormulaSourceLabel(stat) },
    }
  } else {
    if (rule.scope === "inCombat") delete rule.scope
    rule.source = {
      kind: "runtime",
      variable: "x",
      label: rule.source?.label ?? { zhCN: "来源数值" },
      defaultValue: Number(rule.source?.defaultValue ?? 0),
      ...(rule.source?.min !== undefined ? { min: rule.source.min } : {}),
      ...(rule.source?.max !== undefined ? { max: rule.source.max } : {}),
    }
  }
  emit("change")
}

function setFormulaSourceStat(rule: any, value: string) {
  const sourceKind = formulaSourceKind(rule)
  const isOutOfCombat = sourceKind === "outOfCombatStat"
  rule.source = {
    ...(rule.source ?? {}),
    kind: sourceKind,
    stat: value,
    unit: isOutOfCombat ? outOfCombatFormulaSourceUnit(value) : inCombatFormulaSourceUnit(value),
    label: { zhCN: isOutOfCombat ? outOfCombatFormulaSourceLabel(value) : inCombatFormulaSourceLabel(value) },
  }
  if (!isOutOfCombat && !isAllowedInCombatFormulaOutput(rule, "self")) {
    rule.stat = "dmgBonus"
    rule.mode = "flat"
    rule.target = { kind: "default" }
  }
  emit("change")
}

function formulaParameterNames(rule: any): string[] {
  const parameters = rule.formula?.parameters
  return parameters && typeof parameters === "object" && !Array.isArray(parameters)
    ? Object.keys(parameters)
    : []
}

function formulaParameterModificationText(rule: any, name: string) {
  const values = rule.formula?.modificationValues?.[name]
  return Array.isArray(values) ? values.join("/") : ""
}

function setFormulaParameterModificationText(rule: any, name: string, value: string) {
  const values = value.split("/").map(item => Number(item.trim())).filter(Number.isFinite)
  rule.formula.modificationValues ??= {}
  if (values.length) rule.formula.modificationValues[name] = values
  else delete rule.formula.modificationValues[name]
  emit("change")
}

function formulaParameterSourceOptionValue(rule: any, name: string) {
  const source = rule.formula?.parameterSources?.[name]
  if (source?.kind === "potentialVisionScaling") return `potential:${source.field}`
  return source?.field ?? ""
}

function setFormulaParameterSource(rule: any, name: string, field: string | null) {
  rule.formula.parameterSources ??= {}
  const normalized = String(field ?? "").trim()
  if (!normalized) {
    delete rule.formula.parameterSources[name]
    if (!Object.keys(rule.formula.parameterSources).length) delete rule.formula.parameterSources
  } else if (normalized.startsWith("potential:")) {
    const potentialField = normalized.slice("potential:".length)
    rule.formula.parameterSources[name] = { kind: "potentialVisionScaling", field: potentialField }
    const firstValue = Number(props.potentialVisionScaling?.levels?.[0]?.[potentialField])
    if (Number.isFinite(firstValue)) rule.formula.parameters[name] = firstValue
  } else {
    rule.formula.parameterSources[name] = { kind: "corePassiveScaling", field: normalized }
    const firstValue = Number(props.corePassiveScaling?.levels?.[0]?.[normalized])
    if (Number.isFinite(firstValue)) rule.formula.parameters[name] = firstValue
  }
  emit("change")
}

function setFormulaParameterValue(rule: any, name: string, value: number | null) {
  rule.formula.parameters[name] = Number(value ?? 0)
  emit("change")
}

function setFormulaParameterName(rule: any, currentName: string, value: string) {
  const name = value.trim()
  if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(name)
    || name === "x"
    || name === currentName
    || Object.prototype.hasOwnProperty.call(rule.formula?.parameters ?? {}, name)) {
    return
  }
  rule.formula.parameters = Object.fromEntries(
    Object.entries(rule.formula.parameters ?? {}).map(([key, parameterValue]) => [
      key === currentName ? name : key,
      parameterValue,
    ]),
  )
  if (rule.formula?.modificationValues
    && Object.prototype.hasOwnProperty.call(rule.formula.modificationValues, currentName)) {
    rule.formula.modificationValues = Object.fromEntries(
      Object.entries(rule.formula.modificationValues).map(([key, parameterValues]) => [
        key === currentName ? name : key,
        parameterValues,
      ]),
    )
  }
  if (rule.formula?.parameterSources?.[currentName]) {
    if (rule.formula.parameterSources[currentName].kind === "teammateSkillScaling" && props.model.description?.zhCN) {
      props.model.description.zhCN = props.model.description.zhCN.replaceAll(`{${currentName}}`, `{${name}}`)
    }
    rule.formula.parameterSources[name] = rule.formula.parameterSources[currentName]
    delete rule.formula.parameterSources[currentName]
  }
  const expression = String(rule.formula?.expression ?? "")
  const escapedCurrentName = currentName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  rule.formula.expression = expression.replace(new RegExp(`\\b${escapedCurrentName}\\b`, "g"), name)
  emit("change")
}

function addFormulaParameter(rule: any) {
  rule.formula ??= { expression: "", valueUnit: "storedValue" }
  rule.formula.parameters ??= {}
  let index = Object.keys(rule.formula.parameters).length + 1
  let name = `parameter${index}`
  while (Object.prototype.hasOwnProperty.call(rule.formula.parameters, name)) {
    index += 1
    name = `parameter${index}`
  }
  rule.formula.parameters[name] = 0
  emit("change")
}

function removeFormulaParameter(rule: any, name: string) {
  if (rule.formula?.parameterSources) delete rule.formula.parameterSources[name]
  if (rule.formula?.parameters) delete rule.formula.parameters[name]
  if (rule.formula?.modificationValues) delete rule.formula.modificationValues[name]
  emit("change")
}

function setDerivedSourceKind(rule: any, value: string) {
  if (value === "outOfCombatStat") {
    rule.scope = "outOfCombat"
    rule.source = {
      kind: "outOfCombatStat",
      stat: rule.source?.stat ?? "critDmg",
      unit: rule.source?.unit ?? "storedPercent",
      label: rule.source?.label ?? rule.sourceLabel ?? { zhCN: "局外面板属性" },
    }
    delete rule.sourceLabel
    delete rule.defaultSourceValue
  } else {
    delete rule.source
    if (rule.scope === "outOfCombat") delete rule.scope
    rule.sourceLabel ??= { zhCN: "来源数值" }
    rule.defaultSourceValue ??= 0
  }
  emit("change")
}

function setDerivedSourceStat(rule: any, value: string) {
  rule.source = {
    ...(rule.source ?? { kind: "outOfCombatStat", unit: "storedPercent" }),
    kind: "outOfCombatStat",
    stat: value,
  }
  emit("change")
}

function setEventStunnedRequirement(rule: any, value: boolean | null) {
  if (value === true || value === false) {
    rule.requirement = { ...(rule.requirement ?? {}), eventStunned: value }
  } else if (rule.requirement) {
    delete rule.requirement.eventStunned
    if (!Object.keys(rule.requirement).length) delete rule.requirement
  }
  emit("change")
}

function eventStunnedRequirementValue(rule: any) {
  if (rule.requirement?.eventStunned === true) return "true"
  if (rule.requirement?.eventStunned === false) return "false"
  return null
}

const EVENT_DAMAGE_KIND_OPTIONS = [
  option("direct", "仅直伤"),
  option("sheer", "仅贯穿"),
  option("sharp", "仅锐化"),
  option("anomaly", "仅属性异常"),
]

function setEventDamageKindRequirement(rule: any, value: string | null) {
  if (value) {
    rule.requirement = { ...(rule.requirement ?? {}), eventDamageKind: value }
  } else if (rule.requirement) {
    delete rule.requirement.eventDamageKind
    if (!Object.keys(rule.requirement).length) delete rule.requirement
  }
  emit("change")
}

function changeAnomalyVariants(rule: any, values: unknown) {
  const variants = Array.isArray(values) ? values.map(String) : []
  if (variants.length) rule.target.anomalyVariants = variants
  else delete rule.target.anomalyVariants
  emit("change")
}

function ensureSkillTargets(rule: any) {
  rule.target ??= { kind: "skill" }
  rule.target.skillTargets ??= []
  return rule.target.skillTargets
}

function modificationText(rule: any) {
  const key = editableValueKey(rule)
  return Array.isArray(rule.modificationValues?.[key]) ? rule.modificationValues[key].join("/") : ""
}

function setModificationText(rule: any, value: string) {
  const key = editableValueKey(rule)
  const values = value.split("/").map(item => Number(item.trim())).filter(Number.isFinite)
  if (values.length) rule.modificationValues = { ...(rule.modificationValues ?? {}), [key]: values }
  else delete rule.modificationValues
  emit("change")
}

function setActivationStacks(rule: any, value: number | null) {
  if (value === null || value === undefined) delete rule.activationStacks
  else rule.activationStacks = Number(value)
  emit("change")
}

function allStackCandidateRules() {
  const combined = [...rules()]
  for (const candidate of props.sharedStackRules ?? []) {
    if (candidate && !combined.includes(candidate)) combined.push(candidate)
  }
  return combined
}

function setStackLabel(rule: any, value: string) {
  rule.stackLabel = value ? { zhCN: value } : undefined
  if (value && !rule.stackGroup) rule.stackGroup = internalId("stack")
  if (rule.stackGroup) {
    for (const candidate of allStackCandidateRules()) {
      if (candidate !== rule && candidate.stackGroup === rule.stackGroup) candidate.stackLabel = value ? { zhCN: value } : undefined
    }
  }
  emit("change")
}

function setRuleSpecialty(rule: any, value: string | null) {
  if (value) rule.requirement = { ...(rule.requirement ?? {}), specialty: value }
  else if (rule.requirement) {
    delete rule.requirement.specialty
    if (!Object.keys(rule.requirement).length) delete rule.requirement
  }
  emit("change")
}

function setTeamSpecialty(rule: any, specialty: string | null) {
  if (specialty) {
    const minimum = rule.requirement?.team?.minimum ?? 1
    rule.requirement = { ...rule.requirement, team: { specialty, minimum } }
  } else if (rule.requirement) {
    delete rule.requirement.team
    if (!Object.keys(rule.requirement).length) delete rule.requirement
  }
  emit("change")
}

function setRuleAttribute(rule: any, value: string | null) {
  if (value) rule.requirement = { ...(rule.requirement ?? {}), attribute: value }
  else if (rule.requirement) {
    delete rule.requirement.attribute
    if (!Object.keys(rule.requirement).length) delete rule.requirement
  }
  emit("change")
}

function setRuleExcludedSpecialties(rule: any, values: unknown) {
  const next = Array.isArray(values) ? values.map(value => String(value)).filter(Boolean) : []
  if (next.length) rule.requirement = { ...(rule.requirement ?? {}), excludedSpecialties: next }
  else if (rule.requirement) {
    delete rule.requirement.excludedSpecialties
    if (!Object.keys(rule.requirement).length) delete rule.requirement
  }
  emit("change")
}

function setRuleAgentIds(rule: any, values: string[]) {
  if (values.length) rule.requirement = { ...(rule.requirement ?? {}), agentIds: [...new Set(values)] }
  else if (rule.requirement) {
    delete rule.requirement.agentIds
    if (!Object.keys(rule.requirement).length) delete rule.requirement
  }
  emit("change")
}

function agentRequirementOptions() {
  const agents = Array.isArray(props.catalog?.agents) ? props.catalog.agents : props.catalog?.agents?.agents ?? []
  return agents.map((agent: any) => option(agent.id, textOf(agent.name) || agent.id))
}

function setRuleOutOfCombatStat(rule: any, value: string | null) {
  if (value) {
    rule.requirement = {
      ...(rule.requirement ?? {}),
      outOfCombatStat: {
        ...(rule.requirement?.outOfCombatStat ?? {}),
        stat: value,
        min: rule.requirement?.outOfCombatStat?.min ?? 0,
      },
    }
  } else if (rule.requirement) {
    delete rule.requirement.outOfCombatStat
    if (!Object.keys(rule.requirement).length) delete rule.requirement
  }
  emit("change")
}

function runtimeParameterOptions() {
  return (props.runtimeParameters ?? []).map((parameter: any) => ({
    label: parameter.id === "anomalyAgentCount" ? "异常特性代理人人数" : parameter.id,
    value: parameter.id,
  }))
}

function runtimeParameterValueOptions(rule: any) {
  const id = rule.requirement?.runtimeParameter?.id
  const definition = (props.runtimeParameters ?? []).find((parameter: any) => parameter.id === id)
  return (definition?.values ?? []).map((value: unknown) => ({ label: String(value), value }))
}

function setRuleRuntimeParameter(rule: any, id: string | null) {
  if (id) {
    const definition = (props.runtimeParameters ?? []).find((parameter: any) => parameter.id === id)
    rule.requirement = {
      ...(rule.requirement ?? {}),
      runtimeParameter: {
        id,
        oneOf: [definition?.defaultValue ?? definition?.values?.[0]].filter((value: unknown) => value !== undefined),
      },
    }
  } else if (rule.requirement) {
    delete rule.requirement.runtimeParameter
    if (!Object.keys(rule.requirement).length) delete rule.requirement
  }
  emit("change")
}

function setRuleRuntimeParameterValues(rule: any, values: unknown) {
  if (rule.requirement?.runtimeParameter) {
    rule.requirement.runtimeParameter.oneOf = Array.isArray(values) ? values : []
  }
  emit("change")
}

function stackGroupOptions(rule: any) {
  const rows = new Map<string, string>()
  for (const candidate of allStackCandidateRules()) {
    if (!candidate.stackGroup) continue
    rows.set(candidate.stackGroup, textOf(candidate.stackLabel) || "现有共享层数组")
  }
  if (rule.stackGroup && !rows.has(rule.stackGroup)) rows.set(rule.stackGroup, textOf(rule.stackLabel) || "现有共享层数组")
  return [...rows].map(([value, label]) => option(value, label))
}

function selectStackGroup(rule: any, value: string) {
  if (!value) {
    delete rule.stackGroup
    delete rule.stackLabel
  } else {
    const source = allStackCandidateRules().find(candidate => candidate.stackGroup === value)
    rule.stackGroup = value
    rule.stackLabel = source?.stackLabel ? { ...source.stackLabel } : { zhCN: "共享层数组" }
  }
  emit("change")
}

function setRuleLabel(rule: any, value: string) {
  const label = String(value ?? "").trim()
  if (label) rule.label = { zhCN: label }
  else delete rule.label
  emit("change")
}

function showSharedTeamValueField(rule: any): boolean {
  return (rule.type ?? "fixed") === "fixed"
    && (props.sharedMechanismMode || Object.prototype.hasOwnProperty.call(rule, "teamValue"))
}

function setSharedTeamValue(rule: any, value: number | null) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) {
    delete rule.teamValue
  } else {
    rule.teamValue = Number(value)
  }
  emit("change")
}

function setSharedSelfOnly(rule: any, value: boolean) {
  if (value) {
    rule.selfOnly = true
    delete rule.teamValue
  } else {
    delete rule.selfOnly
  }
  emit("change")
}

function sharedSkillScalingFieldOptions(rule: any) {
  const keys = Object.keys(props.skillScalingParameters ?? {})
  if (rule.skillScalingField && !keys.includes(rule.skillScalingField)) {
    keys.push(String(rule.skillScalingField))
  }
  return [
    option("", "不使用技能成长"),
    ...keys.map(key => option(key, sharedParameterLabel(key))),
  ]
}

function setSharedSkillScalingField(rule: any, field: string | null) {
  const normalized = String(field ?? "").trim()
  if (!normalized) {
    delete rule.skillScalingField
  } else {
    rule.skillScalingField = normalized
    const list = props.skillScalingParameters?.[normalized]
    if (Array.isArray(list) && Number.isFinite(Number(list[11]))) {
      rule.value = Number(list[11])
    }
  }
  emit("change")
}

function setFormulaSourceNumber(rule: any, key: "defaultValue" | "min" | "max" | "step", value: number | null) {
  rule.source ??= {}
  if (value === null || value === undefined || !Number.isFinite(Number(value))) {
    delete rule.source[key]
  } else {
    rule.source[key] = Number(value)
  }
  emit("change")
}

</script>

<template>
  <div class="effect-rules-editor">
    <article v-for="(rule, index) in rules()" :key="rule.id ?? index" class="maintenance-rule-card">
      <header class="maintenance-row-head effect-rule-head">
        <strong>增幅 {{ index + 1 }}</strong>
        <NButton quaternary type="error" :disabled="disabled" title="删除增幅规则" @click="removeRule(index)"><template #icon><Trash2 :size="16" /></template></NButton>
      </header>
      <div class="effect-rule-grid">
        <label v-if="!simple" class="maintenance-field"><span>计算类型</span><NSelect :value="rule.type ?? 'fixed'" :options="EFFECT_TYPE_OPTIONS" :disabled="disabled" @update:value="changeType(rule, String($event))" /></label>
      <label v-if="!simple" class="maintenance-field maintenance-field-wide"><span>增幅对象</span><NRadioGroup class="maintenance-target-mode" :value="targetMode(rule)" :disabled="disabled || (rule.type === 'formula' && formulaSourceKind(rule) === 'outOfCombatStat' && !allowsOutOfCombatAnomalyTarget(rule))" size="small"><NRadioButton v-for="item in TARGET_KIND_OPTIONS" :key="item.value" :value="item.value" :disabled="(allowsOutOfCombatAnomalyTarget(rule) && !['default', 'anomaly'].includes(String(item.value))) || (isInCombatFormulaRule(rule) && !inCombatFormulaAllowsTarget(rule, String(item.value)))" :label="item.label" @click="changeTarget(rule, String(item.value))" /></NRadioGroup></label>
      <label v-if="!simple" class="maintenance-field"><span>规则生效范围</span><NSelect :value="ruleScope(rule)" :options="SCOPE_OPTIONS" :disabled="disabled || (rule.type === 'formula' && formulaSourceKind(rule) !== 'runtime')" @update:value="setRuleScope(rule, String($event))" /></label>
        <label class="maintenance-field" data-field-key="stat"><span>增幅类型</span><NSelect filterable :consistent-menu-width="false" :value="rule.stat" :options="statOptionsForRule(rule)" :fallback-option="rule.target?.kind === 'skill' ? unavailableSkillStat : undefined" :disabled="disabled" @update:value="changeStat(rule, String($event))" /></label>
        <label v-if="!simple" class="maintenance-field maintenance-field-wide"><span>效果名称</span><NInput :value="textOf(rule.label)" :disabled="disabled" placeholder="留空使用系统名称" @update:value="setRuleLabel(rule, String($event))" /></label>
        <label v-if="valueSourceOptions().length > 1 && ['fixed', 'stacked'].includes(rule.type ?? 'fixed')" class="maintenance-field"><span>数值来源</span><NSelect :value="valueSourceOptionValue(rule)" :options="valueSourceOptions()" :disabled="disabled" @update:value="setValueSourceField(rule, $event ? String($event) : null)" /></label>
        <TeammateSkillFields v-if="rule.type === 'fixed' && rule.valueSource?.kind === 'teammateSkillScaling'"
          v-model="rule.value" :source="rule.valueSource" :disabled="disabled" @change="emit('change')" />
        <label v-else-if="!['derived', 'formula'].includes(rule.type)" class="maintenance-field"><span>{{ stackedUsesActivationValue(rule) ? '激活数值' : rule.type === 'stacked' ? '每层数值' : sharedMechanismMode ? '本人数值' : '数值' }}</span><NInputNumber :value="rule[editableValueKey(rule)]" :disabled="disabled || Boolean(rule.valueSource) || Boolean(rule.skillScalingField)" :step="0.01" @update:value="rule[editableValueKey(rule)] = $event; emit('change')" /></label>
        <label v-if="showSharedTeamValueField(rule) && rule.selfOnly !== true" class="maintenance-field"><span>队友数值（留空同本人）</span><NInputNumber :value="rule.teamValue ?? null" :disabled="disabled || Boolean(rule.skillScalingField)" :step="0.01" clearable placeholder="同本人数值" @update:value="setSharedTeamValue(rule, $event)" /></label>
        <label v-if="sharedMechanismMode || rule.selfOnly === true" class="maintenance-switch-field" data-field-key="selfOnly"><span>仅本人</span><NSwitch :value="rule.selfOnly === true" :disabled="disabled" @update:value="setSharedSelfOnly(rule, $event)" /></label>
        <label v-if="(rule.type ?? 'fixed') === 'fixed' && (Object.keys(skillScalingParameters ?? {}).length > 0 || rule.skillScalingField)" class="maintenance-field"><span>技能成长字段</span><NSelect :value="rule.skillScalingField ?? ''" :options="sharedSkillScalingFieldOptions(rule)" :disabled="disabled" @update:value="setSharedSkillScalingField(rule, $event ? String($event) : null)" /></label>
        <label v-if="rule.target?.kind !== 'skill' && !EVENT_STAT_KEYS.has(rule.stat) && !isInCombatFormulaRule(rule)" class="maintenance-field"><span>计算方式</span><NSelect v-model:value="rule.mode" :options="EFFECT_MODE_OPTIONS" :disabled="disabled" @update:value="emit('change')" /></label>
        <label v-if="rule.target?.kind !== 'skill' && !EVENT_STAT_KEYS.has(rule.stat) && !isInCombatFormulaRule(rule)" class="maintenance-field"><span>基准</span><NSelect v-model:value="rule.basis" :options="BASIS_OPTIONS" :disabled="disabled" clearable @update:value="emit('change')" /></label>
      </div>

      <div v-if="rule.target?.kind === 'skill'" class="maintenance-nested-panel">
        <strong>{{ targetMode(rule) === 'skillType' ? '通用技能大类' : targetMode(rule) === 'skillTag' ? '通用招式标签' : targetMode(rule) === 'mixed' ? '混合技能目标' : '指定角色招式' }}</strong>
        <SkillTargetEditor :stat="rule.stat" :targets="ensureSkillTargets(rule)" :mode="targetMode(rule) === 'skillType' ? 'skillType' : targetMode(rule) === 'skillTag' ? 'skillTag' : targetMode(rule) === 'mixed' ? 'mixed' : 'specific'" :catalog="catalog" :disabled="disabled" :preferred-skill-id="preferredSkillId" @change="emit('change')" />
      </div>

      <div v-if="rule.target?.kind === 'anomaly'" class="maintenance-nested-panel maintenance-grid">
        <label class="maintenance-field maintenance-field-wide"><span>结算类型</span><NSelect multiple :value="settlementTypesForRule(rule)" :options="settlementOptionsForRule(rule)" :disabled="disabled" @update:value="changeAnomalySettlements(rule, $event)" /></label>
        <label v-if="!settlementTypesForRule(rule).includes('luminescence')" class="maintenance-field maintenance-field-wide"><span>{{ settlementTypesForRule(rule).some(type => ['turbulence', 'release'].includes(type)) ? '异常类型 / 原异常（留空为全部）' : '异常类型（留空为全部）' }}</span><NSelect multiple filterable clearable :value="rule.target.anomalyEffects ?? []" :options="anomalyTargetOptions(rule)" :placeholder="anomalyTargetPlaceholder(rule)" :disabled="disabled" @update:value="changeAnomalyEffects(rule, $event)" /></label>
        <label v-if="settlementTypesForRule(rule).length === 1 && settlementTypesForRule(rule)[0] === 'release'" class="maintenance-field maintenance-field-wide"><span>指定异放（留空为全部）</span><NSelect multiple filterable clearable :value="releaseTargetValues(rule)" :options="releaseTargetOptions()" placeholder="全部异放" :disabled="disabled" @update:value="changeReleaseTargets(rule, $event)" /></label>
        <label v-if="settlementTypesForRule(rule).length === 1 && settlementTypesForRule(rule)[0] === 'attribute'" class="maintenance-field maintenance-field-wide"><span>异常形态（留空为全部）</span><NSelect multiple clearable :value="rule.target.anomalyVariants ?? []" :options="ANOMALY_VARIANT_OPTIONS" :disabled="disabled" @update:value="changeAnomalyVariants(rule, $event)" /></label>
        <div v-if="settlementTypesForRule(rule).length > 1" class="maintenance-field-wide maintenance-rule-summary">命中：{{ settlementTypesForRule(rule).map(type => ({ attribute: '属性异常', turbulence: '乱流', release: '异放', disorder: '紊乱', luminescence: '耀变' } as Record<string, string>)[type] ?? type).join('、') }} · {{ (rule.target.anomalyEffects ?? []).length ? (rule.target.anomalyEffects ?? []).join('、') : anomalyTargetPlaceholder(rule) }}</div>
      </div>

      <NAlert v-if="rule.appliesTo" type="error" title="旧筛选无法保存">
        该规则包含无法自动转换的旧筛选，请重新选择明确的增幅类型或增幅对象。
      </NAlert>

      <div v-if="rule.type === 'derived'" class="maintenance-grid rule-detail-grid">
        <label class="maintenance-field"><span>来源类型</span><NSelect :value="derivedSourceKind(rule)" :options="DERIVED_SOURCE_KIND_OPTIONS" :disabled="disabled" @update:value="setDerivedSourceKind(rule, String($event))" /></label>
        <label v-if="derivedSourceKind(rule) === 'outOfCombatStat'" class="maintenance-field"><span>局外来源属性</span><NSelect :value="rule.source.stat" :options="OUT_OF_COMBAT_EFFECT_SOURCE_STAT_OPTIONS" :disabled="disabled" @update:value="setDerivedSourceStat(rule, String($event))" /></label>
        <label v-if="derivedSourceKind(rule) !== 'outOfCombatStat'" class="maintenance-field"><span>来源数值名称</span><NInput :value="textOf(rule.sourceLabel)" :disabled="disabled" @update:value="rule.sourceLabel = { zhCN: String($event) }; emit('change')" /></label>
        <label v-if="derivedSourceKind(rule) !== 'outOfCombatStat'" class="maintenance-field"><span>默认来源数值</span><NInputNumber v-model:value="rule.defaultSourceValue" :disabled="disabled" @update:value="emit('change')" /></label>
        <label class="maintenance-field"><span>转换比例%</span><NInputNumber v-model:value="rule.ratio" :disabled="disabled" :step="0.01" @update:value="emit('change')" /></label>
        <label class="maintenance-field"><span>上限</span><NInputNumber v-model:value="rule.cap" :disabled="disabled" :step="0.01" clearable @update:value="emit('change')" /></label>
      </div>

      <div v-if="rule.type === 'formula'" class="maintenance-grid rule-detail-grid">
        <label class="maintenance-field"><span>来源类型</span><NSelect :value="formulaSourceKind(rule)" :options="FORMULA_SOURCE_KIND_OPTIONS" :disabled="disabled" @update:value="setFormulaSourceKind(rule, String($event))" /></label>
        <label v-if="formulaSourceKind(rule) === 'inCombatStat'" class="maintenance-field"><span>局内来源属性</span><NSelect :value="rule.source.stat" :options="IN_COMBAT_FORMULA_SOURCE_STAT_OPTIONS" :disabled="disabled" @update:value="setFormulaSourceStat(rule, String($event))" /></label>
        <label v-else-if="formulaSourceKind(rule) === 'outOfCombatStat'" class="maintenance-field"><span>局外来源属性</span><NSelect :value="rule.source.stat" :options="OUT_OF_COMBAT_EFFECT_SOURCE_STAT_OPTIONS" :disabled="disabled" @update:value="setFormulaSourceStat(rule, String($event))" /></label>
        <label class="maintenance-field"><span>来源数值名称</span><NInput :value="textOf(rule.source?.label)" :disabled="disabled" @update:value="rule.source.label = { zhCN: String($event) }; emit('change')" /></label>
        <label v-if="formulaSourceKind(rule) === 'runtime'" class="maintenance-field"><span>默认来源数值</span><NInputNumber v-model:value="rule.source.defaultValue" :disabled="disabled" @update:value="emit('change')" /></label>
        <label v-if="formulaSourceKind(rule) === 'runtime'" class="maintenance-field"><span>来源下限</span><NInputNumber v-model:value="rule.source.min" :disabled="disabled" clearable @update:value="emit('change')" /></label>
        <label v-if="formulaSourceKind(rule) === 'runtime'" class="maintenance-field"><span>来源上限</span><NInputNumber v-model:value="rule.source.max" :disabled="disabled" clearable @update:value="emit('change')" /></label>
        <template v-if="sharedMechanismMode && formulaSourceKind(rule) === 'outOfCombatStat'">
          <label class="maintenance-field"><span>队友默认来源数值</span><NInputNumber :value="rule.source?.defaultValue ?? null" :disabled="disabled" clearable @update:value="setFormulaSourceNumber(rule, 'defaultValue', $event)" /></label>
          <label class="maintenance-field"><span>队友输入步长</span><NInputNumber :value="rule.source?.step ?? null" :disabled="disabled" :min="0" clearable @update:value="setFormulaSourceNumber(rule, 'step', $event)" /></label>
          <label class="maintenance-field"><span>队友输入下限</span><NInputNumber :value="rule.source?.min ?? null" :disabled="disabled" clearable @update:value="setFormulaSourceNumber(rule, 'min', $event)" /></label>
          <label class="maintenance-field"><span>队友输入上限</span><NInputNumber :value="rule.source?.max ?? null" :disabled="disabled" clearable @update:value="setFormulaSourceNumber(rule, 'max', $event)" /></label>
        </template>
        <label class="maintenance-field"><span>公式结果单位</span><NSelect v-model:value="rule.formula.valueUnit" :options="FORMULA_VALUE_UNIT_OPTIONS" :disabled="disabled" @update:value="emit('change')" /></label>
        <label class="maintenance-field maintenance-field-wide"><span>公式</span><NInput v-model:value="rule.formula.expression" :disabled="disabled" placeholder="clamp(floor((x - 15000) / 400) + 10, 10, 40)" @update:value="emit('change')" /></label>
        <template v-for="name in formulaParameterNames(rule)" :key="name">
          <label class="maintenance-field"><span>参数名</span><NInput :value="name" :disabled="disabled" placeholder="threshold" @update:value="setFormulaParameterName(rule, name, String($event))" /></label>
          <label v-if="corePassiveScaling?.levels?.length || potentialVisionScaling?.levels?.length" class="maintenance-field"><span>参数 {{ name }} 数值来源</span><NSelect :value="formulaParameterSourceOptionValue(rule, name)" :options="valueSourceOptions()" :disabled="disabled" @update:value="setFormulaParameterSource(rule, name, $event ? String($event) : null)" /></label>
          <TeammateSkillFields v-if="rule.formula.parameterSources?.[name]?.kind === 'teammateSkillScaling'"
            v-model="rule.formula.parameters[name]" :source="rule.formula.parameterSources[name]" :parameter="name"
            :disabled="disabled" @change="emit('change')" />
          <label v-else class="maintenance-field"><span>参数 {{ name }} 默认值</span><NInputNumber :value="rule.formula.parameters[name]" :disabled="disabled || Boolean(rule.formula.parameterSources?.[name])" :step="0.01" @update:value="setFormulaParameterValue(rule, name, $event)" /></label>
          <label v-if="allowModificationValues" class="maintenance-field"><span>{{ name }} 的 R1/R2/R3/R4/R5</span><NInput :value="formulaParameterModificationText(rule, name)" :disabled="disabled" placeholder="0.48/0.56/0.64/0.72/0.8" @update:value="setFormulaParameterModificationText(rule, name, String($event))" /></label>
          <NButton quaternary type="error" :disabled="disabled" :title="`删除参数 ${name}`" @click="removeFormulaParameter(rule, name)"><template #icon><Trash2 :size="15" /></template>删除参数 {{ name }}</NButton>
        </template>
        <NButton size="small" :disabled="disabled" @click="addFormulaParameter(rule)"><template #icon><Plus :size="15" /></template>添加公式参数</NButton>
      </div>

      <div v-if="rule.type === 'stacked'" class="maintenance-grid rule-detail-grid">
        <label class="maintenance-field"><span>最大层数</span><NInputNumber v-model:value="rule.maxStacks" :disabled="disabled" :min="0" :step="1" @update:value="emit('change')" /></label>
        <label class="maintenance-field"><span>默认层数</span><NInputNumber v-model:value="rule.defaultStacks" :disabled="disabled" :min="0" :step="1" @update:value="emit('change')" /></label>
        <label class="maintenance-field"><span>激活层数</span><NInputNumber :value="rule.activationStacks ?? null" :disabled="disabled" :min="0" :max="rule.maxStacks" :step="1" clearable placeholder="每层累加" @update:value="setActivationStacks(rule, $event)" /></label>
        <label class="maintenance-field"><span>共享层数组</span><NSelect clearable :consistent-menu-width="false" :value="rule.stackGroup ?? ''" :options="stackGroupOptions(rule)" :disabled="disabled" placeholder="未共享" @update:value="selectStackGroup(rule, String($event ?? ''))" /></label>
        <label class="maintenance-field"><span>共享层数显示名</span><NInput :value="textOf(rule.stackLabel)" :disabled="disabled" placeholder="同名规则共享层数" @update:value="setStackLabel(rule, String($event))" /></label>
      </div>

      <div v-if="allowCoverage" class="maintenance-grid rule-detail-grid coverage-editor">
        <label class="maintenance-switch-field"><span>允许用户调整覆盖率</span><NSwitch :value="Boolean(rule.coverage)" :disabled="disabled" @update:value="setCoverageEnabled(rule, $event)" /></label>
        <label v-if="rule.coverage" class="maintenance-field"><span>默认覆盖率%</span><NInputNumber :value="coveragePercent(rule)" :disabled="disabled" :min="0" :max="100" :step="10" @update:value="setCoveragePercent(rule, $event)" /></label>
      </div>

      <div v-if="allowCoverage" class="maintenance-grid rule-detail-grid">
        <label class="maintenance-field maintenance-field-wide"><span>触发条件</span><NInput v-model:value="rule.condition" :disabled="disabled" clearable @update:value="emit('change')" /></label>
        <label class="maintenance-field"><span>持续时间（秒）</span><NInputNumber v-model:value="rule.durationSeconds" :disabled="disabled" :min="0" clearable @update:value="emit('change')" /></label>
        <label class="maintenance-field"><span>冷却时间（秒）</span><NInputNumber v-model:value="rule.cooldownSeconds" :disabled="disabled" :min="0" clearable @update:value="emit('change')" /></label>
        <label class="maintenance-field"><span>装备者特性要求</span><NSelect :value="rule.requirement?.specialty ?? null" :options="SPECIALTY_OPTIONS" :disabled="disabled" clearable @update:value="setRuleSpecialty(rule, $event ? String($event) : null)" /></label>
        <template v-if="model.sourceType === 'field'">
          <label class="maintenance-field"><span>队伍特性要求</span><NSelect :value="rule.requirement?.team?.specialty ?? null" :options="SPECIALTY_OPTIONS" :disabled="disabled" clearable placeholder="不限特性" @update:value="setTeamSpecialty(rule, $event ? String($event) : null)" /></label>
          <label v-if="rule.requirement?.team" class="maintenance-field"><span>最少人数（含主控）</span><NInputNumber v-model:value="rule.requirement.team.minimum" :min="1" :max="3" :precision="0" :disabled="disabled" @update:value="emit('change')" /></label>
        </template>
        <label class="maintenance-field"><span>限定角色</span><NSelect multiple filterable :value="rule.requirement?.agentIds ?? []" :options="agentRequirementOptions()" :disabled="disabled" clearable placeholder="不限角色" @update:value="setRuleAgentIds(rule, $event)" /></label>
        <label class="maintenance-field"><span>排除特性</span><NSelect multiple :value="rule.requirement?.excludedSpecialties ?? []" :options="SPECIALTY_OPTIONS" :disabled="disabled" clearable @update:value="setRuleExcludedSpecialties(rule, $event)" /></label>
        <label class="maintenance-field"><span>装备者属性要求</span><NSelect :value="rule.requirement?.attribute ?? null" :options="ATTRIBUTE_OPTIONS" :disabled="disabled" clearable @update:value="setRuleAttribute(rule, $event ? String($event) : null)" /></label>
        <label v-if="supportsEventRequirement(rule)" class="maintenance-field"><span>失衡状态要求</span><NSelect :value="eventStunnedRequirementValue(rule)" :options="[option('true', '仅失衡'), option('false', '仅非失衡')]" :disabled="disabled" clearable placeholder="不限制" @update:value="setEventStunnedRequirement(rule, $event == null ? null : String($event) === 'true')" /></label>
        <label v-if="supportsEventRequirement(rule)" class="maintenance-field"><span>事件域要求</span><NSelect :value="rule.requirement?.eventDamageKind ?? null" :options="EVENT_DAMAGE_KIND_OPTIONS" :disabled="disabled" clearable placeholder="不限制" @update:value="setEventDamageKindRequirement(rule, $event ? String($event) : null)" /></label>
        <template v-if="potentialVisionScaling">
          <label class="maintenance-field"><span>最低潜能等级</span><NInputNumber :value="rule.requirement?.minPotentialLevel ?? null" :min="0" :max="6" :precision="0" :disabled="disabled" clearable @update:value="setPotentialRequirement(rule, 'minPotentialLevel', $event)" /></label>
          <label class="maintenance-field"><span>最高潜能等级</span><NInputNumber :value="rule.requirement?.maxPotentialLevel ?? null" :min="0" :max="6" :precision="0" :disabled="disabled" clearable @update:value="setPotentialRequirement(rule, 'maxPotentialLevel', $event)" /></label>
        </template>
        <label class="maintenance-field"><span>初始属性门槛</span><NSelect :value="rule.requirement?.outOfCombatStat?.stat ?? null" :options="OUT_OF_COMBAT_REQUIREMENT_STAT_OPTIONS" :disabled="disabled" clearable @update:value="setRuleOutOfCombatStat(rule, $event ? String($event) : null)" /></label>
        <label v-if="rule.requirement?.outOfCombatStat?.stat" class="maintenance-field"><span>最小值</span><NInputNumber v-model:value="rule.requirement.outOfCombatStat.min" :disabled="disabled" clearable @update:value="emit('change')" /></label>
        <label v-if="rule.requirement?.outOfCombatStat?.stat" class="maintenance-field"><span>最大值</span><NInputNumber v-model:value="rule.requirement.outOfCombatStat.max" :disabled="disabled" clearable @update:value="emit('change')" /></label>
        <label v-if="runtimeParameterOptions().length" class="maintenance-field"><span>Buff 运行时参数条件</span><NSelect :value="rule.requirement?.runtimeParameter?.id ?? null" :options="runtimeParameterOptions()" :disabled="disabled" clearable @update:value="setRuleRuntimeParameter(rule, $event ? String($event) : null)" /></label>
        <label v-if="rule.requirement?.runtimeParameter?.id" class="maintenance-field"><span>允许值</span><NSelect multiple :value="rule.requirement.runtimeParameter.oneOf ?? []" :options="runtimeParameterValueOptions(rule)" :disabled="disabled" @update:value="setRuleRuntimeParameterValues(rule, $event)" /></label>
      </div>

      <div v-if="canMarkGuaranteedCrit(rule)" class="maintenance-grid rule-detail-grid" data-field-key="guaranteedCrit">
        <label class="maintenance-switch-field"><span>覆盖期间必定暴击</span>
          <NSwitch :value="rule.guaranteedCrit === true" :disabled="disabled" @update:value="setGuaranteedCrit(rule, $event)" />
        </label>
        <label v-if="rule.guaranteedCrit" class="maintenance-field"><span>同一状态下的暴击伤害</span>
          <NSelect multiple :options="pairedCritDmgOptions()" :disabled="disabled"
            :value="rule.pairedCritDmgEffectIds ?? []" placeholder="无关联增幅"
            :fallback-option="() => ({ label: '关联增幅已失效', value: '' })"
            @update:value="setPairedCritDmg(rule, $event)" />
        </label>
      </div>

      <div v-if="allowModificationValues && ['fixed', 'stacked'].includes(rule.type)" class="maintenance-grid rule-detail-grid">
        <label class="maintenance-field maintenance-field-wide"><span>1-5 级实际值</span><NInput :value="modificationText(rule)" :disabled="disabled" placeholder="15/17.5/20/22/24" @update:value="setModificationText(rule, String($event))" /></label>
      </div>

    </article>
    <NButton size="small" :disabled="disabled" @click="addRule"><template #icon><Plus :size="15" /></template>添加增幅</NButton>
    <p class="maintenance-help">百分比属性直接填写百分比数字，例如 15 表示 15%。</p>
  </div>
</template>
