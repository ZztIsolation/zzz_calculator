<script setup lang="ts">
import { computed, ref } from "vue"
import { NButton, NInput, NInputNumber, NSelect, NSwitch, NTag } from "naive-ui"
import { Plus, Settings2, Trash2 } from "lucide-vue-next"
import ConfirmDialog from "@/components/ConfirmDialog.vue"
import MaintenanceSection from "../MaintenanceSection.vue"
import EffectRulesEditor from "../EffectRulesEditor.vue"
import CalculationEventsEditor from "../CalculationEventsEditor.vue"
import DefaultCalculationConfigModal from "../DefaultCalculationConfigModal.vue"
import CoreSkillEditor from "../CoreSkillEditor.vue"
import AnomalyReleaseProfilesEditor from "../AnomalyReleaseProfilesEditor.vue"
import BuffModifiersEditor from "../BuffModifiersEditor.vue"
import SharedMechanismEditor from "./SharedMechanismEditor.vue"
import OptimizationPriorityEditor from "@/components/OptimizationPriorityEditor.vue"
import {
  listMechanismCapCandidates,
  resolveMechanismCapTarget,
  type OptimizationPriorityRule,
} from "@core/optimizer-objectives.js"
import { isMainStatSourceObject } from "@core/preferred-main-stats.js"
import { formatPriorityUiTarget, outOfCombatPriorityStatLabel } from "@/utils/optimizerObjectives"
import {
  projectAgentSelfMechanismBuffs,
  usesSharedMechanism,
} from "@core/sharedMechanism.js"
import { formatSharedMechanismPreview, isExpandedLinkedBuff } from "@/utils/sharedMechanismUi"
import SourceListEditor from "../SourceListEditor.vue"
import {
  ATTACK_TYPE_OPTIONS, ATTRIBUTE_OPTIONS, CORE_SKILL_LEVELS, DIRECT_DAMAGE_ELEMENT_OPTIONS, RARITY_OPTIONS, SCOPE_OPTIONS, SPECIALTY_OPTIONS,
  categoryOptions, defaultCalculationEvent, moveOptions, option,
} from "../maintenance-options"
import { hasCompleteMainStatPools, internalId, textOf } from "../maintenance-model"
import { statLabel, storedStatLabel } from "@/utils/format"
import { SYSTEM_MANAGED_SKILL_GROUP_COUNTS } from "@core/maintenanceValidation.js"
import { effectRules, effectRuleId } from "@core/shared-combat.js"

const props = defineProps<{ model: any, catalog: any, disabled?: boolean }>()
const emit = defineEmits<{ change: [], retryCatalog: [done?: (message: string) => void] }>()
const showDefaultLoopModal = ref(false)
const showClearDefaultLoopConfirm = ref(false)

const LEVEL_FIELDS = [
  ["hpBase", "基础生命值"], ["atkBase", "基础攻击力"], ["defBase", "基础防御力"],
  ["critRate", "暴击率%"], ["critDmg", "暴击伤害%"], ["impact", "冲击力"],
  ["anomalyProficiency", "异常精通"], ["anomalyMastery", "异常掌控"],
  ["energyRegen", "能量自动回复%"], ["penRatio", "穿透率%"],
]

const MAIN_STAT_DISPLAY_ORDER: Array<{ value: string, label: string }> = [
  { value: "critRate", label: "暴击率" }, { value: "critDmg", label: "暴击伤害" }, { value: "anomalyProficiency", label: "异常精通" },
  { value: "anomalyMastery", label: "异常掌控" }, { value: "energyRegen", label: "能量自动回复" }, { value: "impact", label: "冲击力" },
  { value: "physicalDmg", label: "物理伤害%" }, { value: "fireDmg", label: "火属性伤害%" }, { value: "iceDmg", label: "冰属性伤害%" }, { value: "electricDmg", label: "电属性伤害%" }, { value: "etherDmg", label: "以太伤害%" }, { value: "windDmg", label: "风属性伤害%" },
  { value: "penRatio", label: "穿透率" }, { value: "penFlat", label: "穿透值" },
  { value: "atkPct", label: "攻击力%" }, { value: "hpPct", label: "生命值%" }, { value: "defPct", label: "防御力%" },
]
const MAIN_STAT_LABELS: Record<string, string> = Object.fromEntries(
  MAIN_STAT_DISPLAY_ORDER.map(item => [item.value, item.label]),
)

function changed() { emit("change") }

type LinkedSelfPreview = { lines: string[], modifiers: string[], error: string }

function selfPreviewKey(slot: "corePassive" | "additionalAbility" | "skill" | "cinema", buff: any, index?: number): string {
  if (slot === "corePassive" || slot === "additionalAbility") return slot
  if (slot === "skill") return `skill:${buff?.id ?? index ?? ""}`
  return `cinema:${buff?.cinemaLevel ?? index ?? ""}`
}

const linkedSelfPreviews = computed(() => {
  const result: Record<string, LinkedSelfPreview> = {}
  const cb = props.model.combatBuffs ?? {}
  const targets: Array<{ key: string, slot: "corePassive" | "additionalAbility" | "skill" | "cinema", buff: any, index?: number }> = []
  if (usesSharedMechanism(cb.corePassive)) {
    targets.push({ key: selfPreviewKey("corePassive", cb.corePassive), slot: "corePassive", buff: cb.corePassive })
  }
  if (usesSharedMechanism(cb.additionalAbility)) {
    targets.push({ key: selfPreviewKey("additionalAbility", cb.additionalAbility), slot: "additionalAbility", buff: cb.additionalAbility })
  }
  ;(cb.skillBuffs ?? []).forEach((buff: any, index: number) => {
    if (usesSharedMechanism(buff)) {
      targets.push({ key: selfPreviewKey("skill", buff, index), slot: "skill", buff, index })
    }
  })
  ;(cb.cinemaBuffs ?? []).forEach((buff: any, index: number) => {
    if (usesSharedMechanism(buff)) {
      targets.push({ key: selfPreviewKey("cinema", buff, index), slot: "cinema", buff, index })
    }
  })
  if (!targets.length) return result

  let projectedAgent: any = null
  let projectionError = ""
  try {
    projectedAgent = projectAgentSelfMechanismBuffs(props.model)
  } catch (error: any) {
    projectionError = error?.message ?? "共享机制投影失败。"
  }

  for (const target of targets) {
    const projectedBuff = target.slot === "corePassive"
      ? projectedAgent?.combatBuffs?.corePassive
      : target.slot === "additionalAbility"
        ? projectedAgent?.combatBuffs?.additionalAbility
        : target.slot === "skill"
          ? (projectedAgent?.combatBuffs?.skillBuffs ?? []).find((item: any) => item.id === target.buff.id)
          : (projectedAgent?.combatBuffs?.cinemaBuffs ?? []).find((item: any) => Number(item.cinemaLevel) === Number(target.buff.cinemaLevel))

    // Supports both raw (unexpanded) and already-expanded entries without duplicating core math.
    const candidate = projectedBuff && ((projectedBuff.effects?.length ?? 0) > 0 || (projectedBuff.buffModifiers?.length ?? 0) > 0)
      ? projectedBuff
      : isExpandedLinkedBuff(target.buff)
        ? target.buff
        : projectedBuff

    if (!candidate) {
      result[target.key] = { lines: [], modifiers: [], error: projectionError || "未找到共享机制投影结果。" }
      continue
    }
    const formatted = formatSharedMechanismPreview(candidate, {
      side: "self",
      meta: props.catalog?.meta,
      agent: projectedAgent ?? props.model,
    })
    const emptyProjection = !formatted.lines.length && !formatted.modifiers.length && Boolean(projectionError)
    result[target.key] = {
      lines: formatted.lines,
      modifiers: formatted.modifiers,
      error: emptyProjection ? projectionError : "",
    }
  }
  return result
})

function linkedMechanismName(buff: any): string {
  const found = (props.model.combatBuffs?.sharedMechanisms ?? [])
    .find((item: any) => item.id === buff?.mechanismRef?.mechanismId)
  return textOf(found?.name) || "未命名共享机制"
}

function linkedPreviewFor(slot: "corePassive" | "additionalAbility" | "skill" | "cinema", buff: any, index?: number): LinkedSelfPreview {
  return linkedSelfPreviews.value[selfPreviewKey(slot, buff, index)] ?? { lines: [], modifiers: [], error: "" }
}

function driveDiscOptions() {
  return (props.catalog?.driveDiscSets?.sets ?? []).map((item: any) => ({ label: textOf(item.name), value: item.id }))
}

function preferredDriveDiscSets() {
  const ids = new Set(props.model.preferredDriveDiscs?.defaultSetIds ?? [])
  return (props.catalog?.driveDiscSets?.sets ?? []).filter((set: any) => ids.has(set.id) && set.fourPiece)
}

function changePreferredFourPieceSets(value: any) {
  props.model.preferredDriveDiscs ??= {}
  props.model.preferredDriveDiscs.defaultSetIds = value ?? []
  const selected = new Set(props.model.preferredDriveDiscs.defaultSetIds)
  const runtimes = props.model.preferredDriveDiscs.defaultFourPieceBuffRuntimeInputs ?? {}
  for (const id of Object.keys(runtimes)) {
    const match = id.match(/^driveDisc4pc:(.+)\.(self|team)$/)
    if (match && !selected.has(match[1])) delete runtimes[id]
  }
  changed()
}

function preferredTwoPieceSetIds() {
  return Array.isArray(props.model.preferredDriveDiscs?.defaultTwoPieceSetIds)
    ? props.model.preferredDriveDiscs.defaultTwoPieceSetIds
    : []
}

function updatePreferredTwoPieceSetIds(value: any) {
  props.model.preferredDriveDiscs ??= {}
  props.model.preferredDriveDiscs.defaultTwoPieceSetIds = Array.isArray(value) ? value : []
  changed()
}

function preferredMainStatLimits(slot: number) {
  const limits = props.model.preferredDriveDiscs?.mainStatLimits?.[String(slot)]
  return Array.isArray(limits) ? limits : []
}

function mainStatLabel(stat: string) {
  if (MAIN_STAT_LABELS[stat]) return MAIN_STAT_LABELS[stat]
  const label = statLabel(stat, props.catalog?.meta)
  return label && label !== stat ? label : "词条（无显示名）"
}

const mainStatPoolsReady = computed(() => hasCompleteMainStatPools(props.catalog?.meta?.statRules))
const mainStatPoolReloadError = ref("")
const mainStatFormatInvalid = computed(() => {
  const preferred = props.model?.preferredDriveDiscs
  const raw = preferred?.mainStatLimits ?? preferred?.mainStats
  return raw != null && !isMainStatSourceObject(raw)
})

function reloadMainStatPools() {
  mainStatPoolReloadError.value = ""
  emit("retryCatalog", (message = "") => { mainStatPoolReloadError.value = message })
}

function preferredMainStatOptions(slot: number) {
  if (!mainStatPoolsReady.value) return []
  const pool: string[] = props.catalog?.meta?.statRules?.driveDisc?.mainStatPools?.[String(slot)] ?? []
  const remaining = new Set<string>(pool)
  const options: Array<{ value: string, label: string }> = []
  for (const item of MAIN_STAT_DISPLAY_ORDER) {
    if (remaining.delete(item.value)) options.push(item)
  }
  for (const stat of pool) {
    if (remaining.delete(stat)) options.push({ value: stat, label: mainStatLabel(stat) })
  }
  return options
}

function preferredMainStatFallbackOption(value: string | number) {
  return { value, label: mainStatLabel(String(value)) }
}

function updatePreferredMainStatLimits(slot: number, value: any) {
  const previous = props.model.preferredDriveDiscs
  const previousLimits = previous?.mainStatLimits
  const nextLimits: Record<string, any> = isMainStatSourceObject(previousLimits)
    ? { ...previousLimits }
    : Object.fromEntries([4, 5, 6].map(key => [String(key), Array.isArray(previousLimits?.[key]) ? [...previousLimits[key]] : []]))
  nextLimits[String(slot)] = Array.isArray(value) ? value : []
  props.model.preferredDriveDiscs = {
    ...(previous && typeof previous === "object" && !Array.isArray(previous) ? previous : {}),
    mainStatLimits: nextLimits,
  }
  changed()
}

function fourPieceBuff(set: any, part: "self" | "team") {
  const fourPiece = set?.fourPiece
  if (part === "team") return fourPiece?.teamBuff ?? null
  return fourPiece?.selfBuff ?? (!fourPiece?.selfBuff && effectRules(fourPiece).length ? fourPiece : null)
}

function fourPieceRuntimeEntries() {
  return preferredDriveDiscSets().flatMap((set: any) => (["self", "team"] as const)
    .map(part => ({ set, part, buff: fourPieceBuff(set, part), id: `driveDisc4pc:${set.id}.${part}` }))
    .filter(entry => effectRules(entry.buff).length))
}

function runtimeFor(id: string) {
  return props.model.preferredDriveDiscs?.defaultFourPieceBuffRuntimeInputs?.[id] ?? {}
}

function runtimeEffectFor(id: string, rule: any) {
  return runtimeFor(id)?.effects?.[effectRuleId(rule)] ?? {}
}

function allSelfStackedRules() {
  const cb = props.model?.combatBuffs ?? {}
  const buffs = [
    cb.corePassive,
    cb.additionalAbility,
    ...(Array.isArray(cb.skillBuffs) ? cb.skillBuffs : []),
    ...(Array.isArray(cb.cinemaBuffs) ? cb.cinemaBuffs : []),
  ].filter(Boolean)
  return buffs.flatMap(buff => (Array.isArray(buff.effects) ? buff.effects : []).filter((rule: any) => rule?.type === "stacked"))
}

function stackGroups(buff: any) {
  const groups = new Map<string, any>()
  for (const rule of effectRules(buff)) {
    if (rule.type !== "stacked") continue
    const key = String(rule.stackGroup ?? effectRuleId(rule))
    if (!groups.has(key)) groups.set(key, { key, label: textOf(rule.stackLabel) || "层数", rules: [] })
    groups.get(key).rules.push(rule)
  }
  return [...groups.values()]
}

function runtimeStackValue(id: string, group: any) {
  const configured = group.rules.map((rule: any) => runtimeEffectFor(id, rule).stacks).find((value: any) => value !== undefined)
  const rule = group.rules[0]
  return Number(configured ?? rule.defaultStacks ?? rule.maxStacks ?? 1)
}

function runtimeCoverageValue(id: string, rule: any, buff: any) {
  const configured = runtimeEffectFor(id, rule).coverage
  const metadata = rule.coverage ?? buff?.coverage
  return Number(configured ?? metadata?.default ?? 1)
}

function updateRuntimeEffect(id: string, rule: any, field: "stacks" | "coverage", value: number | null) {
  props.model.preferredDriveDiscs.defaultFourPieceBuffRuntimeInputs ??= {}
  const runtime = props.model.preferredDriveDiscs.defaultFourPieceBuffRuntimeInputs[id] ?? {}
  runtime.effects ??= {}
  const effectId = effectRuleId(rule)
  const effectRuntime = { ...(runtime.effects[effectId] ?? {}) }
  if (value === null || value === undefined || !Number.isFinite(Number(value))) delete effectRuntime[field]
  else effectRuntime[field] = Number(value)
  if (Object.keys(effectRuntime).length) runtime.effects[effectId] = effectRuntime
  else delete runtime.effects[effectId]
  if (!Object.keys(runtime.effects).length) delete runtime.effects
  if (Object.keys(runtime).length) props.model.preferredDriveDiscs.defaultFourPieceBuffRuntimeInputs[id] = runtime
  else delete props.model.preferredDriveDiscs.defaultFourPieceBuffRuntimeInputs[id]
  changed()
}

function updateRuntimeStack(id: string, group: any, value: number | null) {
  for (const rule of group.rules) updateRuntimeEffect(id, rule, "stacks", value)
}

const OBJECTIVE_MODE_OPTIONS = [
  option("auto", "自动（有属性目标时默认属性优先）"),
  option("priority", "属性优先"),
  option("damage", "伤害优先"),
]

const defaultObjectiveModeValue = computed(() => {
  const mode = props.model.preferredDriveDiscs?.defaultObjectiveMode
  return mode === "damage" || mode === "priority" ? mode : "auto"
})

function updateDefaultObjectiveMode(value: string) {
  props.model.preferredDriveDiscs ??= {}
  if (value === "damage" || value === "priority") {
    props.model.preferredDriveDiscs.defaultObjectiveMode = value
  } else {
    delete props.model.preferredDriveDiscs.defaultObjectiveMode
  }
  changed()
}

function updateOptimizationPriorities(value: OptimizationPriorityRule[]) {
  props.model.preferredDriveDiscs ??= {}
  if (Array.isArray(value) && value.length > 0) {
    props.model.preferredDriveDiscs.optimizationPriorities = value
  } else {
    delete props.model.preferredDriveDiscs.optimizationPriorities
  }
  changed()
}

const mechanismCapCandidates = computed(() => {
  try {
    return listMechanismCapCandidates(props.model)
  } catch {
    return []
  }
})

function cinemaLevelsAffectingMechanism(agent: any, mechanismId: string): number[] {
  const mechanisms = Array.isArray(agent?.combatBuffs?.sharedMechanisms) ? agent.combatBuffs.sharedMechanisms : []
  const targetMech = mechanisms.find((item: any) => item?.id === mechanismId)
  const targetEffectIds = new Set<string>((targetMech?.effects ?? []).map((item: any) => String(item?.id ?? "")).filter(Boolean))
  const consumerBuffIds = new Set<string>()
  const cb = agent?.combatBuffs ?? {}
  if (cb.corePassive?.mechanismRef?.mechanismId === mechanismId) {
    consumerBuffIds.add(`agent:${agent.id}.corePassive`)
    Object.values(cb.corePassive.effectIds ?? {}).forEach(id => targetEffectIds.add(String(id)))
  }
  if (cb.additionalAbility?.mechanismRef?.mechanismId === mechanismId) {
    consumerBuffIds.add(`agent:${agent.id}.additionalAbility`)
    Object.values(cb.additionalAbility.effectIds ?? {}).forEach(id => targetEffectIds.add(String(id)))
  }
  for (const buff of cb.skillBuffs ?? []) {
    if (buff?.mechanismRef?.mechanismId === mechanismId) {
      consumerBuffIds.add(`agent:${agent.id}.skill.${buff.id}`)
      Object.values(buff.effectIds ?? {}).forEach(id => targetEffectIds.add(String(id)))
    }
  }
  const modifierTouchesTarget = (modifier: any): boolean => {
    if (!modifier || typeof modifier !== "object") return false
    if (modifier.targetMechanismId === mechanismId) return true
    if (Array.isArray(modifier.targetBuffIds) && modifier.targetBuffIds.some((id: any) => consumerBuffIds.has(String(id)))) return true
    if (Array.isArray(modifier.targetEffectIds) && modifier.targetEffectIds.some((id: any) => targetEffectIds.has(String(id)))) return true
    return false
  }
  const levels = new Set<number>()
  for (const cinemaBuff of cb.cinemaBuffs ?? []) {
    const level = Number(cinemaBuff?.cinemaLevel)
    if (!Number.isInteger(level) || level <= 0) continue
    if ((cinemaBuff.buffModifiers ?? []).some(modifierTouchesTarget)) {
      levels.add(level)
      continue
    }
    const linkedMechId = cinemaBuff?.mechanismRef?.mechanismId
    if (linkedMechId) {
      const linkedMech = mechanisms.find((item: any) => item?.id === linkedMechId)
      if ((linkedMech?.buffModifiers ?? []).some(modifierTouchesTarget)) {
        levels.add(level)
      }
    }
  }
  return [...levels].sort((a, b) => a - b)
}

interface DynamicPriorityPreviewItem {
  key: string
  title: string
  chips: string[]
}

const dynamicPriorityPreviews = computed<DynamicPriorityPreviewItem[]>(() => {
  const rules: OptimizationPriorityRule[] = props.model.preferredDriveDiscs?.optimizationPriorities ?? []
  const mechanisms: any[] = Array.isArray(props.model.combatBuffs?.sharedMechanisms) ? props.model.combatBuffs.sharedMechanisms : []
  const coreLabel = String(props.model.coreSkill?.defaultLevel ?? "F")
  const items: DynamicPriorityPreviewItem[] = []
  let projectedAgent: any = undefined
  if (rules.some(rule => rule?.type === "reach" && rule?.targetSource?.kind === "mechanismCap")) {
    try {
      projectedAgent = projectAgentSelfMechanismBuffs(props.model)
    } catch {
      projectedAgent = undefined
    }
  }

  rules.forEach((rule, index) => {
    if (rule?.type !== "reach" || rule?.targetSource?.kind !== "mechanismCap") return
    const mechanismId = String(rule.targetSource.mechanismId ?? "")
    const stat = String(rule.stat ?? "")
    const statText = outOfCombatPriorityStatLabel(stat, props.catalog?.meta)
    const mech = mechanisms.find(item => item?.id === mechanismId)
    const mechName = textOf(mech?.name) || "未知共享机制"
    const fmt = (value: number) => formatPriorityUiTarget(stat, value)
    const chips: string[] = []

    const safeResolve = (options: Record<string, any>) => {
      try {
        return resolveMechanismCapTarget(
          props.model,
          rule.targetSource,
          { stat, ...(projectedAgent ? { projectedAgent } : {}), ...options } as any,
        )
      } catch {
        return null
      }
    }

    if (mech?.skillScaling?.categoryId) {
      const cat = String(mech.skillScaling.categoryId)
      const levelValues = [12, 14, 16].map(lv => ({
        lv,
        resolved: safeResolve({ skillLevelsByCategory: { [cat]: lv }, cinemaLevel: 0 }),
      }))
      const valid = levelValues.filter(entry => entry.resolved && Number.isFinite(entry.resolved.value))
      if (valid.length === 3 && valid.every(entry => entry.resolved!.value === valid[0].resolved!.value)) {
        chips.push(`LV12–LV16 恒为 ${fmt(valid[0].resolved!.value)}`)
      } else {
        for (const entry of valid) {
          chips.push(`LV${entry.lv} ${fmt(entry.resolved!.value)}`)
        }
      }
    }

    const cinemaLevels = cinemaLevelsAffectingMechanism(props.model, mechanismId)
    if (cinemaLevels.length) {
      const baseCinema = safeResolve({ coreSkillLevel: coreLabel, cinemaLevel: 0 })
      if (baseCinema && Number.isFinite(baseCinema.value)) {
        let prev = baseCinema.value
        const changedCinemaChips: string[] = []
        for (const level of cinemaLevels) {
          const atLevel = safeResolve({ coreSkillLevel: coreLabel, cinemaLevel: level })
          if (atLevel && Number.isFinite(atLevel.value) && atLevel.value !== prev) {
            changedCinemaChips.push(`核心 ${coreLabel} · ${level} 影 ${fmt(atLevel.value)}`)
            prev = atLevel.value
          }
        }
        if (changedCinemaChips.length) {
          chips.push(`核心 ${coreLabel} · 0 影 ${fmt(baseCinema.value)}`, ...changedCinemaChips)
        }
      }
    }

    const coreSamples = (["0", "C", "F"] as const).map(level => ({
      level,
      resolved: safeResolve({ coreSkillLevel: level, cinemaLevel: 0 }),
    }))
    const core0 = coreSamples[0].resolved?.value
    const coreF = coreSamples[2].resolved?.value
    if (core0 !== undefined && coreF !== undefined && core0 !== coreF) {
      for (const sample of coreSamples) {
        if (sample.resolved && Number.isFinite(sample.resolved.value)) {
          chips.push(`核 ${sample.level} ${fmt(sample.resolved.value)}`)
        }
      }
    }

    if (!chips.length) {
      const fallback = safeResolve({})
      chips.push(fallback && Number.isFinite(fallback.value)
        ? `当前默认配置：${fmt(fallback.value)}`
        : "未解算到有效门槛")
    }

    items.push({
      key: `${index}-${stat}-${mechanismId}`,
      title: `${statText} · ${mechName}`,
      chips,
    })
  })

  return items
})

const SUB_STAT_POOL_FALLBACK = [
  "hpFlat", "atkFlat", "defFlat", "hpPct", "atkPct", "defPct", "critRate", "critDmg", "anomalyProficiency", "penFlat",
]
const SUB_STAT_PERCENT_KEYS = new Set(["hpPct", "atkPct", "defPct", "critRate", "critDmg"])

function importantSubStatOptions() {
  const pool = props.catalog?.meta?.statRules?.driveDisc?.subStatPool
  const keys = Array.isArray(pool) && pool.length ? pool : SUB_STAT_POOL_FALLBACK
  return keys.map((key: string) => option(key, storedStatLabel(key, SUB_STAT_PERCENT_KEYS.has(key) ? "pct" : "flat", props.catalog?.meta)))
}

const PANEL_STAT_KEYS = [
  "hp", "atk", "def", "critRate", "critDmg", "impact", "anomalyProficiency", "anomalyMastery", "energyRegen", "penFlat", "penRatio", "dmgBonus",
]

function importantPanelStatOptions() {
  const keys = [...PANEL_STAT_KEYS]
  if (props.model.specialty === "rupture") keys.splice(2, 0, "sheerForce")
  if (props.model.specialty === "armorer") keys.splice(5, 0, "lacerationDmg")
  return keys.map(key => option(key, statLabel(key, props.catalog?.meta)))
}

function addSkillGroup() {
  const eventKind = props.model.specialty === "rupture" ? "sheer" : props.model.specialty === "armorer" ? "sharp" : "direct"
  props.model.skillGroups.push({ id: internalId("skill_group"), name: { zhCN: `技能组${props.model.skillGroups.length + 1}` }, description: { zhCN: "" }, ...SYSTEM_MANAGED_SKILL_GROUP_COUNTS, events: [defaultCalculationEvent(eventKind)] })
  changed()
}

function calculationVariants() {
  const config = props.model.defaultCalculationConfig
  if (!config) return []
  return [
    config,
    ...(config.variants ?? []),
    ...(config.potentialVariants ?? []).flatMap((variant: any) => [variant, ...(variant.variants ?? [])]),
  ]
}

function calculationModeOptions() {
  return [
    option("custom", "自定义"),
    props.model.specialty === "rupture"
      ? option("sheer", "最大化贯穿伤害")
      : props.model.specialty === "armorer"
        ? option("sharp", "最大化锐化伤害")
        : option("single", "最大化单个技能伤害"),
    option("anomaly", "最大化异常伤害"),
  ]
}

function changeSpecialty(value: string) {
  props.model.specialty = value
  if (value === "armorer") {
    props.model.sharpProfile ??= {
      id: "armorer",
      basisStat: "def",
      baseLacerationDmgPct: 150,
      critRateCapPct: 200,
      initialCritDmgToCritRateRatio: 0.35,
    }
  }
  const allowed = new Set(calculationModeOptions().map(item => item.value))
  const fallback = value === "rupture" ? "sheer" : value === "armorer" ? "sharp" : "single"
  for (const variant of calculationVariants()) if (!allowed.has(variant.mode)) variant.mode = fallback
  changed()
}

function applyDefaultCalculationConfig(value: any) {
  props.model.defaultCalculationConfig = value
  changed()
}

function clearDefaultCalculationConfig() {
  props.model.defaultCalculationConfig = null
  showClearDefaultLoopConfirm.value = false
  changed()
}

function defaultLoopLevels() {
  return calculationVariants().map((entry: any) => Number(entry.cinemaLevel ?? 0)).sort((a: number, b: number) => a - b)
}

function defaultLoopEventCount() {
  return calculationVariants().reduce((sum: number, entry: any) => sum + (entry.events?.length ?? 0), 0)
}

function potentialLoopCount() {
  return props.model.defaultCalculationConfig?.potentialVariants?.length ?? 0
}

function enablePotentialVision(enabled: boolean) {
  props.model.potentialVision = enabled ? {
    name: { zhCN: "潜能影像" },
    defaultLevel: 6,
    maxLevel: 6,
    mechanicUnlockLevel: 1,
    scaling: {
      name: { zhCN: "潜能觉醒" },
      levels: Array.from({ length: 7 }, (_, level) => ({ level, value: 0 })),
    },
    mechanics: {},
  } : null
  changed()
}

function potentialScalingFields() {
  const row = props.model.potentialVision?.scaling?.levels?.[0] ?? {}
  return Object.keys(row).filter(key => key !== "level")
}

function syncPotentialLevels() {
  const vision = props.model.potentialVision
  if (!vision) return
  const maxLevel = Math.max(1, Math.min(6, Number(vision.maxLevel ?? 6)))
  vision.maxLevel = maxLevel
  vision.defaultLevel = Math.max(0, Math.min(maxLevel, Number(vision.defaultLevel ?? 0)))
  vision.mechanicUnlockLevel = Math.max(1, Math.min(maxLevel, Number(vision.mechanicUnlockLevel ?? 1)))
  const byLevel = new Map((vision.scaling?.levels ?? []).map((row: any) => [Number(row.level), row]))
  const fields = potentialScalingFields()
  vision.scaling.levels = Array.from({ length: maxLevel + 1 }, (_, level) => ({
    ...(byLevel.get(level) ?? Object.fromEntries(fields.map(field => [field, 0]))),
    level,
  }))
  changed()
}

function setEffectSet(key: "corePassive" | "additionalAbility", enabled: boolean) {
  props.model.combatBuffs[key] = enabled
    ? { scope: "inCombat", name: { zhCN: key === "corePassive" ? "核心被动" : "额外能力" }, description: { zhCN: "" }, effects: [], buffModifiers: [] }
    : null
  changed()
}

function addCinemaBuff() {
  const used = new Set(props.model.combatBuffs.cinemaBuffs.map((item: any) => Number(item.cinemaLevel)))
  const level = [1, 2, 3, 4, 5, 6].find(value => !used.has(value)) ?? 1
  props.model.combatBuffs.cinemaBuffs.push({ cinemaLevel: level, cinemaName: { zhCN: "新影画" }, description: { zhCN: "" }, scope: "inCombat", defaultChecked: false, effects: [], buffModifiers: [] })
  changed()
}

function currentAgentSkill() {
  return (props.catalog?.agentSkills?.agentSkills ?? []).find((skill: any) => skill.agentId === props.model.id)
}

function newSourceSkillRef() {
  const skill = currentAgentSkill()
  const category = skill?.categories?.[0]
  const move = category?.moves?.[0]
  return { agentSkillId: skill?.id ?? "", categoryId: category?.id ?? "", moveId: move?.id ?? "" }
}

function addSkillBuff() {
  props.model.combatBuffs.skillBuffs.push({
    id: internalId("skill_buff"),
    name: { zhCN: "新技能 Buff" },
    description: { zhCN: "" },
    scope: "inCombat",
    defaultChecked: false,
    sourceSkillRef: newSourceSkillRef(),
    effects: [],
    buffModifiers: [],
  })
  changed()
}

function skillBuffCategoryOptions() {
  return [{ label: "无（使用来源标签）", value: "" }, ...categoryOptions(props.catalog, currentAgentSkill()?.id ?? "")]
}

function skillBuffMoveOptions(buff: any) {
  return [{ label: "整个技能目录", value: "" }, ...moveOptions(props.catalog, currentAgentSkill()?.id ?? "", buff.sourceSkillRef?.categoryId ?? "")]
}

function changeSkillBuffCategory(buff: any, value: string) {
  const skill = currentAgentSkill()
  buff.sourceSkillRef ??= {}
  if (!value) {
    buff.sourceSkillRef = { agentSkillId: "", categoryId: "", moveId: "" }
    changed()
    return
  }
  buff.sourceSkillRef.agentSkillId = skill?.id ?? ""
  buff.sourceSkillRef.categoryId = value
  buff.sourceSkillRef.moveId = String(moveOptions(props.catalog, skill?.id ?? "", value)[0]?.value ?? "")
  changed()
}

function changeSkillBuffMove(buff: any, value: string) {
  buff.sourceSkillRef ??= {}
  buff.sourceSkillRef.agentSkillId = currentAgentSkill()?.id ?? ""
  if (value) buff.sourceSkillRef.moveId = value
  else delete buff.sourceSkillRef.moveId
  changed()
}

function setBuffScope(buff: any, value: string) {
  buff.scope = value
  if (value !== "inCombat") for (const rule of buff.effects ?? []) delete rule.coverage
  changed()
}

function enableCoreSkill(enabled: boolean) {
  props.model.coreSkill = enabled ? {
    name: { zhCN: "核心技" }, defaultLevel: "F", maxLevel: "F",
    levels: CORE_SKILL_LEVELS.map(level => ({ level, label: `强化${level}`, stats: [], skillLevelBonuses: [{ skill: "corePassive", value: 1 }] })),
  } : null
  changed()
}

function defaultTeammateOptions() {
  const teammates = props.catalog?.combatBuffs?.teammates ?? props.catalog?.teammateCombatBuffGroups ?? []
  return teammates.filter((teammate: any) => teammate.id !== props.model.id)
    .map((teammate: any) => option(teammate.id, textOf(teammate.name)))
}

function addDefaultTeammate() {
  props.model.defaultTeammates ??= []
  const selected = new Set(props.model.defaultTeammates.map((slot: any) => slot.teammateId))
  const candidate = defaultTeammateOptions().find((item: any) => !selected.has(item.value))
  if (candidate && props.model.defaultTeammates.length < 2) {
    props.model.defaultTeammates.push({ teammateId: candidate.value, cinemaLevel: 0 })
    changed()
  }
}
</script>

<template>
  <div class="resource-editor agent-editor">
    <MaintenanceSection title="基础信息">
      <div class="maintenance-grid">
        <label class="maintenance-field"><span>中文名称</span><NInput :value="textOf(model.name)" :disabled="disabled" @update:value="model.name = { ...model.name, zhCN: String($event) }; changed()" /></label>
        <label class="maintenance-field"><span>稀有度</span><NSelect v-model:value="model.rarity" :options="RARITY_OPTIONS" :disabled="disabled" @update:value="changed" /></label>
        <label class="maintenance-field"><span>属性</span><NSelect v-model:value="model.attribute" :options="ATTRIBUTE_OPTIONS" :disabled="disabled" @update:value="changed" /></label>
        <label class="maintenance-field"><span>伤害结算属性</span><NSelect v-model:value="model.damageElement" :options="[{ label: '同角色属性', value: '' }, ...DIRECT_DAMAGE_ELEMENT_OPTIONS]" :disabled="disabled" @update:value="changed" /></label>
        <label class="maintenance-field"><span>特性</span><NSelect :value="model.specialty" :options="SPECIALTY_OPTIONS" :disabled="disabled" @update:value="changeSpecialty(String($event))" /></label>
        <label class="maintenance-field"><span>阵营</span><NInput v-model:value="model.faction" :disabled="disabled" @update:value="changed" /></label>
        <label class="maintenance-field"><span>攻击类型</span><NSelect multiple clearable v-model:value="model.attackTypes" :options="ATTACK_TYPE_OPTIONS" :disabled="disabled" @update:value="changed" /></label>
        <label class="maintenance-field"><span>图片路径</span><NInput v-model:value="model.images.portrait" :disabled="disabled" placeholder="/assets/agents/..." @update:value="changed" /></label>
        <label class="maintenance-field"><span>图片来源</span><NInput v-model:value="model.images.source" :disabled="disabled" placeholder="https://..." @update:value="changed" /></label>
        <label class="maintenance-switch-field"><span>首页/优化器显示</span><NSwitch :value="model.hidden !== true" :disabled="disabled" @update:value="model.hidden = !$event; changed()" /></label>
      </div>
      <SourceListEditor :sources="model.sources" :disabled="disabled" @change="changed" />
    </MaintenanceSection>

    <MaintenanceSection title="默认队友" description="首次选择角色时应用；已有保存配置及手动取消项优先。队友影画可在工作台调整。">
      <template #actions><NButton size="small" :disabled="disabled || (model.defaultTeammates?.length ?? 0) >= 2" @click="addDefaultTeammate"><template #icon><Plus :size="15" /></template>添加队友</NButton></template>
      <div v-for="(slot, index) in model.defaultTeammates ?? []" :key="index" class="maintenance-grid">
        <label class="maintenance-field"><span>队友</span><NSelect v-model:value="slot.teammateId" :options="defaultTeammateOptions()" :disabled="disabled" @update:value="changed" /></label>
        <label class="maintenance-field"><span>影画</span><NInputNumber v-model:value="slot.cinemaLevel" :min="0" :max="6" :precision="0" :disabled="disabled" @update:value="changed" /></label>
        <NButton size="small" :disabled="disabled" @click="model.defaultTeammates.splice(index, 1); changed()"><template #icon><Trash2 :size="15" /></template>移除</NButton>
      </div>
    </MaintenanceSection>

    <MaintenanceSection title="60 级面板">
      <div class="maintenance-grid stat-number-grid">
        <label v-for="([key, label]) in LEVEL_FIELDS" :key="key" class="maintenance-field"><span>{{ label }}</span><NInputNumber v-model:value="model.level60[key]" :disabled="disabled" :step="0.01" @update:value="changed" /></label>
        <label v-if="model.specialty === 'armorer'" class="maintenance-field"><span>锐暴伤害%</span><NInputNumber v-model:value="model.level60.lacerationDmg" :disabled="disabled" :min="0" :step="0.1" @update:value="changed" /></label>
      </div>
    </MaintenanceSection>

    <MaintenanceSection v-if="model.specialty === 'armorer'" title="锋御伤害档案">
      <div class="maintenance-grid">
        <label class="maintenance-field"><span>档案 ID</span><NInput v-model:value="model.sharpProfile.id" :disabled="disabled" @update:value="changed" /></label>
        <label class="maintenance-field"><span>伤害基底</span><NInput value="防御力" disabled /></label>
        <label class="maintenance-field"><span>基础锐暴伤害%</span><NInputNumber v-model:value="model.sharpProfile.baseLacerationDmgPct" :disabled="disabled" :min="0" :step="0.1" @update:value="changed" /></label>
        <label class="maintenance-field"><span>暴击上限%</span><NInputNumber v-model:value="model.sharpProfile.critRateCapPct" :disabled="disabled" :min="0" :max="200" :step="1" @update:value="changed" /></label>
        <label class="maintenance-field"><span>初始暴伤转暴击率</span><NInputNumber v-model:value="model.sharpProfile.initialCritDmgToCritRateRatio" :disabled="disabled" :min="0" :step="0.01" @update:value="changed" /></label>
      </div>
      <div v-if="model.sharpProfile?.ember" class="maintenance-subcard">
        <header class="maintenance-section-head"><div><h4>烬痕 / 烬灭结算系数</h4><p>结算招式与积攒比例随角色机制定义，修改系数会同步影响普通计算与优化评分。</p></div></header>
        <div class="maintenance-grid">
          <label class="maintenance-field"><span>主招式积攒比例%</span><NInputNumber v-model:value="model.sharpProfile.ember.primaryPct" :disabled="disabled" :min="0" :step="1" @update:value="changed" /></label>
          <label class="maintenance-field"><span>毁伤积攒比例%</span><NInputNumber v-model:value="model.sharpProfile.ember.maimPct" :disabled="disabled" :min="0" :step="1" @update:value="changed" /></label>
          <label class="maintenance-field"><span>2影其余招式积攒%</span><NInputNumber v-model:value="model.sharpProfile.ember.cinema2OtherPct" :disabled="disabled" :min="0" :step="1" @update:value="changed" /></label>
          <label class="maintenance-field"><span>2影积攒量提升%</span><NInputNumber v-model:value="model.sharpProfile.ember.cinema2BuildupBonusPct" :disabled="disabled" :min="0" :step="1" @update:value="changed" /></label>
          <label class="maintenance-field"><span>4影首轮额外提升%</span><NInputNumber v-model:value="model.sharpProfile.ember.cinema4FirstReleaseBonusPct" :disabled="disabled" :min="0" :step="1" @update:value="changed" /></label>
          <label class="maintenance-field"><span>6影追加烬灭比例%</span><NInputNumber v-model:value="model.sharpProfile.ember.cinema6UltimateRepeatPct" :disabled="disabled" :min="0" :step="1" @update:value="changed" /></label>
        </div>
      </div>
    </MaintenanceSection>

    <MaintenanceSection title="优先驱动盘" description="默认 2 件套留空时自动匹配任意套装，多选时在候选套装之间择优。玩家可在工作台修改或清空。">
      <div class="maintenance-grid">
        <label class="maintenance-field"><span>默认 4 件套</span><NSelect multiple filterable clearable :value="model.preferredDriveDiscs?.defaultSetIds ?? []" :options="driveDiscOptions()" :disabled="disabled" @update:value="changePreferredFourPieceSets($event)" /></label>
        <label class="maintenance-field"><span>默认 2 件套</span><NSelect multiple filterable clearable :value="preferredTwoPieceSetIds()" :options="driveDiscOptions()" :disabled="disabled" @update:value="updatePreferredTwoPieceSetIds($event)" /></label>
        <label v-for="slot in [4, 5, 6]" :key="slot" class="maintenance-field"><span>{{ slot }} 号位主属性</span><NSelect multiple clearable placeholder="不限" :value="preferredMainStatLimits(slot)" :options="preferredMainStatOptions(slot)" :fallback-option="preferredMainStatFallbackOption" :disabled="disabled || !mainStatPoolsReady" @update:value="updatePreferredMainStatLimits(slot, $event)" /></label>
      </div>
      <p v-if="mainStatFormatInvalid" class="main-stat-pool-notice" role="alert" data-testid="main-stat-format-error">推荐主属性格式有误，请重新选择</p>
      <p v-if="!mainStatPoolsReady" class="main-stat-pool-notice" role="status" data-testid="main-stat-pool-notice">
        <span>{{ mainStatPoolReloadError || "主属性列表暂不可用" }}</span>
        <NButton size="small" data-testid="main-stat-pool-retry" @click="reloadMainStatPools">重新加载</NButton>
      </p>
      <div v-if="fourPieceRuntimeEntries().length" class="maintenance-subcard">
        <header class="maintenance-section-head"><div><h4>推荐 4 件套默认触发参数</h4><p>仅用于优化器的手动配置；用户首次打开时采用这些值，之后可自行修改。</p></div></header>
        <article v-for="entry in fourPieceRuntimeEntries()" :key="entry.id" class="maintenance-subcard">
          <header class="maintenance-section-head"><div><h4>{{ textOf(entry.set.name) }} · {{ entry.part === 'team' ? '团队效果' : '装备者效果' }}</h4><p v-if="entry.buff.condition">{{ entry.buff.condition }}</p></div></header>
          <div v-for="group in stackGroups(entry.buff)" :key="group.key" class="maintenance-grid">
            <label class="maintenance-field"><span>{{ group.label }}</span><NInputNumber :value="runtimeStackValue(entry.id, group)" :min="0" :max="Number(group.rules[0].maxStacks ?? 99)" :precision="0" :step="1" :disabled="disabled" @update:value="updateRuntimeStack(entry.id, group, $event)" /></label>
          </div>
          <div class="maintenance-grid">
            <template v-for="rule in effectRules(entry.buff)" :key="effectRuleId(rule)">
              <label v-if="rule.coverage || entry.buff.coverage" class="maintenance-field"><span>{{ textOf(rule.label) || rule.stat || effectRuleId(rule) }} 覆盖率</span><NInputNumber :value="runtimeCoverageValue(entry.id, rule, entry.buff)" :min="Number(rule.coverage?.min ?? entry.buff.coverage?.min ?? 0)" :max="Number(rule.coverage?.max ?? entry.buff.coverage?.max ?? 1)" :step="Number(rule.coverage?.step ?? entry.buff.coverage?.step ?? 0.1)" :precision="2" :disabled="disabled" @update:value="updateRuntimeEffect(entry.id, rule, 'coverage', $event)" /></label>
            </template>
          </div>
        </article>
      </div>
      <div
        class="maintenance-subcard agent-priorities-card"
        data-testid="agent-optimization-priorities-card"
        data-layout-surface="agent-maintenance-priorities"
      >
        <header class="maintenance-section-head">
          <div>
            <h4>推荐优化目标</h4>
            <p>玩家首次打开优化器时采用此默认目标；关联共享机制后可随角色配置自动更新门槛。</p>
          </div>
        </header>
        <div class="maintenance-grid">
          <label class="maintenance-field" data-layout-field="default-objective-mode">
            <span>默认优化模式</span>
            <NSelect
              data-testid="agent-default-objective-mode"
              :value="defaultObjectiveModeValue"
              :options="OBJECTIVE_MODE_OPTIONS"
              :disabled="disabled"
              @update:value="updateDefaultObjectiveMode(String($event))"
            />
          </label>
        </div>
        <OptimizationPriorityEditor
          :model-value="model.preferredDriveDiscs?.optimizationPriorities ?? []"
          :agent="model"
          :meta="catalog?.meta"
          :disabled="disabled"
          :allow-mechanism-source="true"
          :mechanism-candidates="mechanismCapCandidates"
          @update:model-value="updateOptimizationPriorities"
        />
        <div
          v-if="dynamicPriorityPreviews.length"
          class="agent-priority-dynamic-preview"
          data-testid="agent-priority-dynamic-preview"
        >
          <div v-for="item in dynamicPriorityPreviews" :key="item.key" class="dynamic-preview-row">
            <strong class="dynamic-preview-title">{{ item.title }}</strong>
            <div class="dynamic-preview-tags">
              <NTag v-for="chip in item.chips" :key="chip" size="small" round>{{ chip }}</NTag>
            </div>
          </div>
        </div>
      </div>
    </MaintenanceSection>

    <MaintenanceSection title="重要副词条" description="仅用于驱动盘方案面板的展示高亮，不影响伤害计算、优化和评分。">
      <div class="maintenance-grid">
        <label class="maintenance-field maintenance-field-wide"><span>重要副词条</span><NSelect multiple clearable filterable v-model:value="model.importantSubStats" :options="importantSubStatOptions()" :disabled="disabled" @update:value="changed" /></label>
      </div>
    </MaintenanceSection>

    <MaintenanceSection title="重要面板属性" description="同时用于局外与局内面板的名称高亮，不影响伤害计算、优化和评分。">
      <div class="maintenance-grid">
        <label class="maintenance-field maintenance-field-wide"><span>重要面板属性</span><NSelect multiple clearable filterable v-model:value="model.importantPanelStats" :options="importantPanelStatOptions()" :disabled="disabled" @update:value="changed" /></label>
      </div>
    </MaintenanceSection>

    <MaintenanceSection title="技能组定义" description="定义“一变”“一大”等可复用技能组合；默认计算方式也可以把它作为一个事件加入。">
      <template #actions><NButton size="small" :disabled="disabled" @click="addSkillGroup"><template #icon><Plus :size="15" /></template>定义技能组</NButton></template>
      <article v-for="(group, groupIndex) in model.skillGroups" :key="group.id" class="maintenance-subcard skill-group-card">
        <header class="maintenance-section-head"><div><h4>{{ textOf(group.name) || `技能组 ${groupIndex + 1}` }}</h4></div><NButton quaternary type="error" :disabled="disabled" title="删除技能组" @click="model.skillGroups.splice(groupIndex, 1); changed()"><template #icon><Trash2 :size="16" /></template></NButton></header>
        <div class="maintenance-grid">
          <label class="maintenance-field"><span>名称</span><NInput :value="textOf(group.name)" :disabled="disabled" @update:value="group.name = { zhCN: String($event) }; changed()" /></label>
          <label class="maintenance-field"><span>按顺序展开</span><NSwitch :value="Boolean(group.orderSensitive)" :disabled="disabled" @update:value="if ($event) { group.orderSensitive = true } else { delete group.orderSensitive }; changed()" /></label>
          <label class="maintenance-field maintenance-field-wide"><span>描述</span><NInput :value="textOf(group.description)" :disabled="disabled" @update:value="group.description = { zhCN: String($event) }; changed()" /></label>
        </div>
        <CalculationEventsEditor :events="group.events" :catalog="catalog" :agent="model" :skill-groups="model.skillGroups" :disabled="disabled" :allow-skill-group="false" @change="changed" />
      </article>
    </MaintenanceSection>

    <MaintenanceSection title="默认计算方式" description="先按潜能影像选择方案，再按影画使用不超过当前等级的最高已配置循环。">
      <template #actions>
        <div class="default-loop-section-actions">
          <NButton size="small" :disabled="disabled" @click="showDefaultLoopModal = true"><template #icon><Settings2 :size="15" /></template>{{ model.defaultCalculationConfig ? "管理默认循环" : "配置默认循环" }}</NButton>
          <NButton v-if="model.defaultCalculationConfig" circle quaternary size="small" type="error" :disabled="disabled" title="清空全部默认循环" aria-label="清空全部默认循环" @click="showClearDefaultLoopConfirm = true"><template #icon><Trash2 :size="15" /></template></NButton>
        </div>
      </template>
      <div class="default-loop-summary" :class="{ empty: !model.defaultCalculationConfig }">
        <div>
          <strong>{{ model.defaultCalculationConfig ? `已配置 ${calculationVariants().length} 套管理员默认循环` : "尚未配置管理员默认循环" }}</strong>
          <span v-if="model.defaultCalculationConfig">适用影画：{{ defaultLoopLevels().join("、") }} 影 · 共 {{ defaultLoopEventCount() }} 个事件</span>
          <span v-if="model.defaultCalculationConfig && potentialLoopCount()">潜能方案：{{ potentialLoopCount() }} 套</span>
          <span v-else>配置后可在优化器中按角色影画自动选择对应循环</span>
        </div>
        <div v-if="model.defaultCalculationConfig" class="default-loop-summary-tags">
          <NTag v-for="entry in calculationVariants()" :key="entry.cinemaLevel" round>{{ Number(entry.cinemaLevel ?? 0) }} 影 · {{ entry.events?.length ?? 0 }} 项</NTag>
        </div>
      </div>
    </MaintenanceSection>

    <MaintenanceSection v-for="entry in [{ key: 'corePassive', title: '核心被动 Buff' }, { key: 'additionalAbility', title: '额外能力 Buff' }]" :key="entry.key" :title="entry.title">
      <template #actions><NSwitch :value="Boolean(model.combatBuffs[entry.key])" :disabled="disabled" @update:value="setEffectSet(entry.key as any, $event)" /></template>
      <template v-if="model.combatBuffs[entry.key]">
        <div class="maintenance-grid">
          <label class="maintenance-field"><span>Buff 名称</span><NInput :value="textOf(model.combatBuffs[entry.key].name)" :disabled="disabled" @update:value="model.combatBuffs[entry.key].name = { zhCN: String($event) }; changed()" /></label>
          <label class="maintenance-field"><span>生效范围</span><NSelect :value="model.combatBuffs[entry.key].scope" :options="SCOPE_OPTIONS" :disabled="disabled" @update:value="setBuffScope(model.combatBuffs[entry.key], String($event))" /></label>
          <label class="maintenance-field maintenance-field-wide"><span>Buff 描述</span><NInput type="textarea" :value="textOf(model.combatBuffs[entry.key].description)" :disabled="disabled" @update:value="model.combatBuffs[entry.key].description = { zhCN: String($event) }; changed()" /></label>
        </div>
        <template v-if="usesSharedMechanism(model.combatBuffs[entry.key])">
          <p class="linked-mechanism-note">已链接共享机制「{{ linkedMechanismName(model.combatBuffs[entry.key]) }}」：公式与数值在下方共享辅助机制中统一编辑，主控按自身局外面板与{{ entry.key === 'corePassive' ? '核心技等级' : '当前配置' }}结算；自身开关与覆盖率保持独立。</p>
          <div class="linked-mechanism-preview" :data-testid="`linked-self-preview-${entry.key}`">
            <p v-for="line in linkedPreviewFor(entry.key as any, model.combatBuffs[entry.key]).lines" :key="line">{{ line }}</p>
            <p v-for="line in linkedPreviewFor(entry.key as any, model.combatBuffs[entry.key]).modifiers" :key="line">修饰：{{ line }}</p>
            <p v-if="linkedPreviewFor(entry.key as any, model.combatBuffs[entry.key]).error" class="linked-mechanism-error">{{ linkedPreviewFor(entry.key as any, model.combatBuffs[entry.key]).error }}</p>
          </div>
        </template>
        <template v-else>
          <EffectRulesEditor allow-guaranteed-crit :model="model.combatBuffs[entry.key]" :catalog="catalog" :disabled="disabled" :allow-coverage="model.combatBuffs[entry.key].scope === 'inCombat'" :preferred-skill-id="catalog?.agentSkills?.agentSkills?.find((skill: any) => skill.agentId === model.id)?.id" :core-passive-scaling="entry.key === 'corePassive' ? model.coreSkill?.corePassiveScaling : null" :potential-vision-scaling="model.potentialVision?.scaling" :shared-stack-rules="allSelfStackedRules()" @change="changed" />
          <div class="buff-modifier-block"><div class="maintenance-row-head"><strong>Buff 修饰</strong></div><BuffModifiersEditor :model="model.combatBuffs[entry.key]" :catalog="catalog" :disabled="disabled" @change="changed" /></div>
        </template>
      </template>
    </MaintenanceSection>

    <SharedMechanismEditor :model="model" :catalog="catalog" :disabled="disabled" @change="changed" />

    <MaintenanceSection title="技能来源 Buff" description="维护由当前角色技能目录或具体招式提供的独立 Buff；来源不选择倍率行。">
      <template #actions><NButton size="small" :disabled="disabled || !currentAgentSkill()" @click="addSkillBuff"><template #icon><Plus :size="15" /></template>添加技能 Buff</NButton></template>
      <article v-for="(buff, index) in model.combatBuffs.skillBuffs" :key="index" class="maintenance-subcard skill-buff-card">
        <header class="maintenance-section-head"><div><h4>{{ textOf(buff.name) || `技能来源 Buff ${index + 1}` }}</h4></div><NButton quaternary type="error" :disabled="disabled" title="删除技能 Buff" @click="model.combatBuffs.skillBuffs.splice(index, 1); changed()"><template #icon><Trash2 :size="16" /></template></NButton></header>
        <div class="maintenance-grid">
          <label class="maintenance-field"><span>稳定 ID</span><NInput :value="buff.id" :disabled="disabled" @update:value="buff.id = String($event); changed()" /></label>
          <label class="maintenance-field"><span>Buff 名称</span><NInput :value="textOf(buff.name)" :disabled="disabled" @update:value="buff.name = { zhCN: String($event) }; changed()" /></label>
          <label class="maintenance-field"><span>来源标签</span><NInput :value="textOf(buff.source)" placeholder="未选技能目录时显示，如：异常效果" :disabled="disabled" @update:value="buff.source = { zhCN: String($event) }; changed()" /></label>
          <label class="maintenance-field"><span>来源技能目录</span><NSelect :value="buff.sourceSkillRef?.categoryId" :options="skillBuffCategoryOptions()" :disabled="disabled || !currentAgentSkill()" @update:value="changeSkillBuffCategory(buff, String($event))" /></label>
          <label class="maintenance-field"><span>来源招式</span><NSelect :value="buff.sourceSkillRef?.moveId ?? ''" :options="skillBuffMoveOptions(buff)" :disabled="disabled || !currentAgentSkill()" @update:value="changeSkillBuffMove(buff, String($event))" /></label>
          <label class="maintenance-field"><span>生效范围</span><NSelect :value="buff.scope" :options="SCOPE_OPTIONS" :disabled="disabled" @update:value="setBuffScope(buff, String($event))" /></label>
          <label class="maintenance-switch-field"><span>默认启用</span><NSwitch :value="buff.defaultChecked === true" :disabled="disabled" @update:value="buff.defaultChecked = Boolean($event); changed()" /></label>
          <label class="maintenance-field maintenance-field-wide"><span>Buff 描述</span><NInput type="textarea" :value="textOf(buff.description)" :disabled="disabled" @update:value="buff.description = { zhCN: String($event) }; changed()" /></label>
        </div>
        <template v-if="usesSharedMechanism(buff)">
          <p class="linked-mechanism-note">已链接共享机制「{{ linkedMechanismName(buff) }}」：公式与成长在上方共享辅助机制中统一编辑，主控按实际技能等级结算；自身开关与覆盖率保持独立。</p>
          <div class="linked-mechanism-preview" :data-testid="`linked-self-preview-skill-${index}`">
            <p v-for="line in linkedPreviewFor('skill', buff, index).lines" :key="line">{{ line }}</p>
            <p v-for="line in linkedPreviewFor('skill', buff, index).modifiers" :key="line">修饰：{{ line }}</p>
            <p v-if="linkedPreviewFor('skill', buff, index).error" class="linked-mechanism-error">{{ linkedPreviewFor('skill', buff, index).error }}</p>
          </div>
        </template>
        <template v-else>
          <EffectRulesEditor allow-guaranteed-crit :model="buff" :catalog="catalog" :disabled="disabled" :allow-coverage="buff.scope === 'inCombat'" :preferred-skill-id="buff.sourceSkillRef?.agentSkillId" :core-passive-scaling="model.coreSkill?.corePassiveScaling" :shared-stack-rules="allSelfStackedRules()" @change="changed" />
          <div class="buff-modifier-block"><div class="maintenance-row-head"><strong>Buff 修饰</strong></div><BuffModifiersEditor :model="buff" :catalog="catalog" :disabled="disabled" @change="changed" /></div>
        </template>
      </article>
    </MaintenanceSection>

    <MaintenanceSection title="潜能影像" description="P0 表示关闭；P1 解锁机制，后续等级可提供数值成长。">
      <template #actions><NSwitch :value="Boolean(model.potentialVision)" :disabled="disabled" @update:value="enablePotentialVision" /></template>
      <template v-if="model.potentialVision">
        <div class="maintenance-grid">
          <label class="maintenance-field"><span>潜能名称</span><NInput :value="textOf(model.potentialVision.name)" :disabled="disabled" @update:value="model.potentialVision.name = { zhCN: String($event) }; changed()" /></label>
          <label class="maintenance-field"><span>默认等级</span><NInputNumber v-model:value="model.potentialVision.defaultLevel" :disabled="disabled" :min="0" :max="model.potentialVision.maxLevel" :step="1" @update:value="syncPotentialLevels" /></label>
          <label class="maintenance-field"><span>最高等级</span><NInputNumber v-model:value="model.potentialVision.maxLevel" :disabled="disabled" :min="1" :max="6" :step="1" @update:value="syncPotentialLevels" /></label>
          <label class="maintenance-field"><span>机制解锁等级</span><NInputNumber v-model:value="model.potentialVision.mechanicUnlockLevel" :disabled="disabled" :min="1" :max="model.potentialVision.maxLevel" :step="1" @update:value="syncPotentialLevels" /></label>
          <label class="maintenance-field"><span>成长名称</span><NInput :value="textOf(model.potentialVision.scaling.name)" :disabled="disabled" @update:value="model.potentialVision.scaling.name = { zhCN: String($event) }; changed()" /></label>
        </div>
        <div class="skill-table-wrap potential-scaling-table-wrap">
          <table class="skill-multiplier-table">
            <thead><tr><th>潜能</th><th v-for="field in potentialScalingFields()" :key="field">{{ field === "assaultCritDmgPct" ? "强击暴击伤害提升%" : statLabel(field, catalog?.meta) }}</th></tr></thead>
            <tbody><tr v-for="row in model.potentialVision.scaling.levels" :key="row.level"><td>P{{ row.level }}</td><td v-for="field in potentialScalingFields()" :key="field"><NInputNumber v-model:value="row[field]" :disabled="disabled" :step="0.1" @update:value="changed" /></td></tr></tbody>
          </table>
        </div>
      </template>
    </MaintenanceSection>

    <MaintenanceSection title="影画 Buff" description="只新增已经建模的影画，不会自动补齐空影画。">
      <template #actions><NButton size="small" :disabled="disabled" @click="addCinemaBuff"><template #icon><Plus :size="15" /></template>添加影画 Buff</NButton></template>
      <article v-for="(buff, index) in model.combatBuffs.cinemaBuffs" :key="buff.id ?? index" class="maintenance-subcard cinema-buff-card">
        <header class="maintenance-section-head"><div><h4>影画 Buff {{ index + 1 }}</h4></div><NButton quaternary type="error" :disabled="disabled" title="删除影画 Buff" @click="model.combatBuffs.cinemaBuffs.splice(index, 1); changed()"><template #icon><Trash2 :size="16" /></template></NButton></header>
        <div class="maintenance-grid">
          <label class="maintenance-field"><span>第几个影画</span><NSelect v-model:value="buff.cinemaLevel" :options="[1,2,3,4,5,6].map(level => option(level, `影画 ${level}`))" :disabled="disabled" @update:value="changed" /></label>
          <label class="maintenance-field"><span>影画名称</span><NInput :value="textOf(buff.cinemaName)" :disabled="disabled" @update:value="buff.cinemaName = { zhCN: String($event) }; changed()" /></label>
          <label class="maintenance-field"><span>生效范围</span><NSelect :value="buff.scope" :options="SCOPE_OPTIONS" :disabled="disabled" @update:value="setBuffScope(buff, String($event))" /></label>
          <label class="maintenance-field maintenance-field-wide"><span>Buff 描述</span><NInput type="textarea" :value="textOf(buff.description)" :disabled="disabled" @update:value="buff.description = { zhCN: String($event) }; changed()" /></label>
        </div>
        <template v-if="usesSharedMechanism(buff)">
          <p class="linked-mechanism-note">已链接共享机制「{{ linkedMechanismName(buff) }}」：公式与数值在上方共享辅助机制中统一编辑，主控随影画启用；自身开关与覆盖率保持独立。</p>
          <div class="linked-mechanism-preview" :data-testid="`linked-self-preview-cinema-${buff.cinemaLevel}`">
            <p v-for="line in linkedPreviewFor('cinema', buff, index).lines" :key="line">{{ line }}</p>
            <p v-for="line in linkedPreviewFor('cinema', buff, index).modifiers" :key="line">修饰：{{ line }}</p>
            <p v-if="linkedPreviewFor('cinema', buff, index).error" class="linked-mechanism-error">{{ linkedPreviewFor('cinema', buff, index).error }}</p>
          </div>
        </template>
        <template v-else>
          <EffectRulesEditor allow-guaranteed-crit :model="buff" :catalog="catalog" :disabled="disabled" :allow-coverage="buff.scope === 'inCombat'" :shared-stack-rules="allSelfStackedRules()" @change="changed" />
          <div class="buff-modifier-block"><div class="maintenance-row-head"><strong>Buff 修饰</strong></div><BuffModifiersEditor :model="buff" :catalog="catalog" :disabled="disabled" @change="changed" /></div>
        </template>
      </article>
    </MaintenanceSection>

    <MaintenanceSection title="核心技">
      <template #actions><NSwitch :value="Boolean(model.coreSkill)" :disabled="disabled" @update:value="enableCoreSkill" /></template>
      <CoreSkillEditor v-if="model.coreSkill" :model="model.coreSkill" :disabled="disabled" @change="changed" />
      <AnomalyReleaseProfilesEditor :catalog="catalog" :model="model" :disabled="disabled" @change="changed" />
    </MaintenanceSection>
  </div>

  <DefaultCalculationConfigModal
    v-model:show="showDefaultLoopModal"
    :config="model.defaultCalculationConfig"
    :catalog="catalog"
    :agent="model"
    :skill-groups="model.skillGroups"
    :disabled="disabled"
    @apply="applyDefaultCalculationConfig"
  />
  <ConfirmDialog
    v-model:show="showClearDefaultLoopConfirm"
    title="清空默认循环"
    message="确认清空该角色的全部管理员默认循环？保存角色资料后此操作才会写入数据文件。"
    confirm-text="清空"
    danger
    @confirm="clearDefaultCalculationConfig"
  />
</template>

<style scoped>
.default-loop-section-actions { display: flex; align-items: center; gap: 6px; }
.default-loop-summary { display: flex; align-items: center; justify-content: space-between; gap: 16px; min-height: 68px; padding: 13px 14px; border: 1px solid var(--app-border); border-radius: var(--app-radius-sm); background: var(--app-panel-muted); }
.default-loop-summary.empty { border-style: dashed; background: var(--app-panel); }
.default-loop-summary > div:first-child { display: grid; min-width: 0; gap: 4px; }
.default-loop-summary strong { font-size: 14px; }
.default-loop-summary span { color: var(--app-muted); font-size: 12px; line-height: 1.5; }
.default-loop-summary-tags { display: flex; flex: 0 1 auto; flex-wrap: wrap; justify-content: flex-end; gap: 6px; }
.agent-priorities-card { display: grid; gap: 10px; min-width: 0; }
.agent-priority-dynamic-preview { display: grid; gap: 8px; padding: 10px 12px; border: 1px dashed var(--app-border-strong); border-radius: var(--app-radius-sm); background: var(--app-panel-muted); min-width: 0; }
.dynamic-preview-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; min-width: 0; }
.dynamic-preview-title { font-size: 12.5px; color: var(--app-text-secondary); min-width: 0; overflow-wrap: anywhere; }
.dynamic-preview-tags { display: flex; flex-wrap: wrap; gap: 6px; min-width: 0; }
.dynamic-preview-tags :deep(.n-tag) { max-width: 100%; height: auto; min-height: 22px; white-space: normal; }
.main-stat-pool-notice { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 12px; margin: 8px 0 0; color: var(--app-text-secondary); font-size: 12.5px; }
.main-stat-pool-notice span { min-width: 0; overflow-wrap: anywhere; }
@container ui-layout (max-width: 680px) {
  .default-loop-summary { align-items: flex-start; flex-direction: column; }
  .default-loop-summary-tags { justify-content: flex-start; }
}
</style>
