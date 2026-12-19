import { computed, onBeforeUnmount, ref, watch } from "vue"
import { buffDisplayName, labelOf } from "@/utils/format"
import { coverageToPercent } from "@/utils/coveragePercent"
import { attributeFilterIcon } from "@/utils/agentTaxonomy"
import { SKILL_TYPES, SKILL_TYPE_LABELS, skillTypeForMove, unknownLegacySkillTargetPrefixes } from "@core/skillTargets.js"
import {
  ANOMALY_EFFECT_LABELS,
  DAMAGE_ELEMENT_SHORT_LABELS,
  DAMAGE_KIND_LABELS,
  DAMAGE_MODIFIER_KIND_LABELS,
  canonicalCustomEffectRuleId,
  canonicalCustomStatRuleId,
  customBuffCoverageConfigFor,
  customBuffOptionById,
  customBuffOptionGroupsForTarget,
  customBuffOptionMatchesQuery,
  customBuffOptionsForTarget,
  customBuffQuickPresetsForTarget,
  customBuffScopeForTargetKind,
  customBuffUiCategoriesForTarget,
  effectRules,
  findCustomBuffOptionMatchForRule,
  formatStoredStatValue,
  isCustomBuffEnabled,
  isLegacyFullResReductionRule,
  localizedText,
  normalizeCustomBuffEffect,
  normalizeCustomBuffStat,
  resolveCustomBuffOptionLabel,
  resolveCustomBuffOptionStat,
  resolveCustomBuffRuleCoverage,
  resolveCustomBuffTargetElement,
  skillTargetLabel,
  storedStatLabel,
} from "@core/shared-combat.js"
import type { BuffDraftSession } from "./useBuffDraftSession"
import {
  buffText,
  customSkillTypeOptions,
  optionValueExists,
  rowsForSkillTarget,
} from "./buffPickerHelpers"

export interface CustomBuffCardLine {
  id: string
  statText: string
  valueText: string
  rawValue: number
  valueUnit: string
  valueStep: number
  scopeText: string
  coverageText: string
  coveragePercent: number
  legacyNote: string
}

export interface CustomBuffCardItem {
  id: string
  buff: any
  name: string
  displayNote: string
  enabled: boolean
  editable: boolean
  readonlyReason: string
  lines: CustomBuffCardLine[]
  searchText: string
}

export type CustomCommitAction = "apply" | "advance"

const LEGACY_DEFAULT_CUSTOM_NAME = "自定义 Buff"

function makeInitialCustomRow() {
  return {
    targetKind: "default" as "default" | "specific" | "skillType",
    optionId: "atkPctOutOfCombat",
    boundElement: "",
    value: null as number | null,
    coveragePercent: 100 as number | null,
    skillTargets: [] as any[],
  }
}

export function useCustomBuffPanel(
  session: BuffDraftSession,
  options: {
    onRevealCustomTab?: () => void
  } = {},
) {
  const customQuery = ref("")
  const attributeSearchQuery = ref("")
  const activeAttributeCategory = ref("common")
  const skillTargetExpanded = ref(true)
  const editingCustomBuffId = ref<string | null>(null)
  const customName = ref("")
  const showCustomNameInput = ref(false)
  const customRow = ref(makeInitialCustomRow())
  const submitAttempted = ref(false)
  const pendingCommitAction = ref<CustomCommitAction | null>(null)
  const pendingEditSwitchBuffId = ref<string | null>(null)
  const initialEditSnapshot = ref("")

  const inlineEditingValueId = ref<string | null>(null)
  const inlineEditingValueDraft = ref<number | null>(null)
  const recentlyAddedBuffId = ref<string | null>(null)
  let recentlyAddedTimer: ReturnType<typeof setTimeout> | null = null

  function clearRecentlyAddedTimer() {
    if (recentlyAddedTimer) {
      clearTimeout(recentlyAddedTimer)
      recentlyAddedTimer = null
    }
  }

  function markRecentlyAddedBuff(id: string) {
    clearRecentlyAddedTimer()
    recentlyAddedBuffId.value = id
    recentlyAddedTimer = setTimeout(() => {
      if (recentlyAddedBuffId.value === id) {
        recentlyAddedBuffId.value = null
      }
      recentlyAddedTimer = null
    }, 1500)
  }

  onBeforeUnmount(clearRecentlyAddedTimer)

  const agentSkillOptions = computed(() => session.displayAgentSkills.value.map((skill: any) => {
    const agent = session.displayAgents.value.find(
      (item: any) => item?.id === skill?.agentId || item?.id === skill?.id,
    )
    const label = localizedText(agent?.name) || localizedText(skill?.name) || skill?.id
    return {
      label: String(label).replace(/技能倍率$/u, "").trim() || skill?.id,
      value: skill?.id,
    }
  }).filter((option: any) => option.value))

  const defaultSkillCatalog = computed(() => session.displayAgentSkills.value
    .find((skill: any) => skill?.id === session.props.agentId || skill?.agentId === session.props.agentId)
    ?? (session.props.meta?.agentSkills ?? [])[0]
    ?? null)

  function skillCatalogById(agentSkillId = "") {
    return session.displayAgentSkills.value.find(
      (skill: any) => skill?.id === agentSkillId || skill?.agentId === agentSkillId,
    ) ?? defaultSkillCatalog.value ?? null
  }

  function exactSkillCatalogById(agentSkillId = "") {
    if (!agentSkillId) return null
    return session.displayAgentSkills.value.find(
      (skill: any) => skill?.id === agentSkillId || skill?.agentId === agentSkillId,
    ) ?? null
  }

  function normalizedCustomSkillTarget(target: any = {}, { defaultToFirstMove = true } = {}) {
    const selectedSkillId = target.agentSkillId && optionValueExists(agentSkillOptions.value, target.agentSkillId)
      ? target.agentSkillId
      : defaultSkillCatalog.value?.id ?? agentSkillOptions.value[0]?.value ?? ""
    const skill = skillCatalogById(selectedSkillId)
    const categories = skill?.categories ?? []
    const availableTypes = SKILL_TYPES.filter((skillType: string) => categories.some((category: any) =>
      (category.moves ?? []).some((move: any) => skillTypeForMove(category, move) === skillType),
    ))
    const selectedSkillType = availableTypes.includes(target.skillType) ? target.skillType : availableTypes[0] ?? "basic"
    const category = categories.find((item: any) => item?.id === target.categoryId
      && (item.moves ?? []).some((move: any) => skillTypeForMove(item, move) === selectedSkillType))
      ?? categories.find((item: any) => (item.moves ?? []).some((move: any) => skillTypeForMove(item, move) === selectedSkillType))
      ?? null
    const moves = (category?.moves ?? []).filter((move: any) => skillTypeForMove(category, move) === selectedSkillType)
    const hasExplicitMoveProp = Object.prototype.hasOwnProperty.call(target, "moveId")
    const explicitlyAllMoves = (hasExplicitMoveProp && !target.moveId)
      || (!hasExplicitMoveProp && !defaultToFirstMove)
    const move = explicitlyAllMoves ? null : moves.find((item: any) => item?.id === target.moveId) ?? moves[0] ?? null
    const rows = rowsForSkillTarget(category, move)
    const row = move ? (rows.find((item: any) => item?.id === target.rowId) ?? null) : null
    return {
      kind: "specific",
      agentSkillId: selectedSkillId,
      categoryId: category?.id ?? "",
      skillType: selectedSkillType,
      moveId: move ? move.id : "",
      ...(row ? { rowId: row.id } : {}),
    }
  }

  function stripStoredSkillTarget(target: any) {
    const normalized = normalizedCustomSkillTarget(target, { defaultToFirstMove: false })
    return {
      kind: "specific",
      agentSkillId: normalized.agentSkillId,
      categoryId: normalized.categoryId,
      skillType: normalized.skillType,
      ...(normalized.moveId ? { moveId: normalized.moveId } : {}),
      ...(normalized.moveId && normalized.rowId ? { rowId: normalized.rowId } : {}),
    }
  }

  function inspectSpecificSkillTarget(rawTarget: any): { valid: boolean, reason: string } {
    if (!rawTarget || rawTarget.kind !== "specific") {
      return { valid: false, reason: "目标暂不支持编辑（只读）" }
    }
    if (unknownLegacySkillTargetPrefixes(rawTarget).length) {
      return { valid: false, reason: "旧版招式目标（只读）" }
    }
    const skill = exactSkillCatalogById(rawTarget.agentSkillId)
    if (!skill) {
      return { valid: false, reason: "原招式目标已失效（只读）" }
    }
    const categories = skill.categories ?? []
    const hasExplicitCategory = Boolean(String(rawTarget.categoryId ?? "").trim())
    const category = hasExplicitCategory
      ? (categories.find((item: any) => item?.id === rawTarget.categoryId) ?? null)
      : (categories.find((item: any) =>
          (item.moves ?? []).some((move: any) => skillTypeForMove(item, move) === rawTarget.skillType),
        ) ?? null)
    if (!category) {
      return { valid: false, reason: "原招式目标已失效（只读）" }
    }
    const moves = (category.moves ?? []).filter((move: any) =>
      !rawTarget.skillType || skillTypeForMove(category, move) === rawTarget.skillType,
    )
    if (!moves.length) {
      return { valid: false, reason: "原招式目标已失效（只读）" }
    }
    if (rawTarget.moveId) {
      const move = moves.find((item: any) => item?.id === rawTarget.moveId) ?? null
      if (!move) {
        return { valid: false, reason: "原招式目标已失效（只读）" }
      }
      if (rawTarget.rowId) {
        const rows = rowsForSkillTarget(category, move)
        if (!rows.some((item: any) => item?.id === rawTarget.rowId)) {
          return { valid: false, reason: "原招式目标已失效（只读）" }
        }
      }
    }
    return { valid: true, reason: "" }
  }

  const customSkillTargetFields = computed(() => {
    const current = normalizedCustomSkillTarget(customRow.value.skillTargets?.[0] ?? {}, { defaultToFirstMove: true })
    const skill = skillCatalogById(current.agentSkillId)
    const categories = skill?.categories ?? []
    const category = categories.find((item: any) => item?.id === current.categoryId) ?? null
    const moves = (category?.moves ?? []).filter((item: any) => skillTypeForMove(category, item) === current.skillType)
    const move = current.moveId ? (moves.find((item: any) => item?.id === current.moveId) ?? null) : null
    const availableTypes = new Set<string>()
    for (const candidateCategory of categories) {
      for (const candidateMove of candidateCategory.moves ?? []) {
        const skillType = skillTypeForMove(candidateCategory, candidateMove)
        if (skillType) availableTypes.add(skillType)
      }
    }
    return {
      target: current,
      skillOptions: agentSkillOptions.value,
      skillTypeOptions: customSkillTypeOptions.filter(option => availableTypes.has(option.value)),
      moveOptions: [
        { label: "该角色此大类的全部招式", value: "" },
        ...moves.map((item: any) => ({ label: labelOf(item), value: item.id })),
      ],
      rowOptions: [
        { label: "整招式", value: "" },
        ...rowsForSkillTarget(category, move).map((item: any) => ({
          label: localizedText(item?.label) || labelOf(item) || item?.id,
          value: item.id,
        })),
      ],
    }
  })

  const currentSpecificTargetSummary = computed(() => {
    const spec = customSkillTargetFields.value.target
    const skill = skillCatalogById(spec.agentSkillId)
    const agent = session.displayAgents.value.find(
      (item: any) => item?.id === skill?.agentId || item?.id === spec.agentSkillId,
    )
    const agentLabel = String(localizedText(agent?.name) || localizedText(skill?.name) || spec.agentSkillId)
      .replace(/技能倍率$/u, "")
      .trim()
    const typeLabel = SKILL_TYPE_LABELS[spec.skillType] ?? ""
    if (!spec.moveId) {
      return [agentLabel, typeLabel ? `${typeLabel}全部招式` : "全部招式"].filter(Boolean).join(" · ")
    }
    const category = (skill?.categories ?? []).find((item: any) => item?.id === spec.categoryId)
    const move = (category?.moves ?? []).find((item: any) => item?.id === spec.moveId)
    const moveLabel = move ? labelOf(move) : spec.moveId
    const row = spec.rowId
      ? rowsForSkillTarget(category, move).find((item: any) => item?.id === spec.rowId)
      : null
    const rowLabel = row ? (localizedText(row?.label) || labelOf(row) || spec.rowId) : ""
    return [agentLabel, moveLabel, rowLabel].filter(Boolean).join(" · ")
  })

  const actualTargetDamageElement = computed(() => {
    if (customRow.value.targetKind === "specific") {
      const target = customSkillTargetFields.value.target
      const skill = skillCatalogById(target.agentSkillId)
      return resolveCustomBuffTargetElement({
        targetKind: "specific",
        skillTarget: target,
        skillCatalog: skill,
        fallbackElement: session.currentDamageElement.value,
      })
    }
    return session.currentDamageElement.value
  })

  const effectiveCustomDamageElement = computed(() => {
    if (actualTargetDamageElement.value === "lumiflux") {
      return "lumiflux"
    }
    if (customRow.value.boundElement) {
      return customRow.value.boundElement
    }
    return actualTargetDamageElement.value
  })

  const customFlatOptions = computed(() =>
    customBuffOptionsForTarget(customRow.value.targetKind, {
      damageElement: effectiveCustomDamageElement.value,
    }).map((item: any) => ({
      ...item,
      icon: item.resolvedElement && item.resolvedElement !== "lumiflux"
        ? attributeFilterIcon(item.resolvedElement)
        : "",
    })),
  )

  const customStatOptionGroups = computed(() =>
    customBuffOptionGroupsForTarget(customRow.value.targetKind, {
      damageElement: effectiveCustomDamageElement.value,
    }),
  )

  const customUiCategories = computed(() =>
    customBuffUiCategoriesForTarget(customRow.value.targetKind, {
      damageElement: effectiveCustomDamageElement.value,
    }),
  )

  watch(customUiCategories, categories => {
    if (!categories.some(cat => cat.key === activeAttributeCategory.value)) {
      activeAttributeCategory.value = categories[0]?.key ?? "common"
    }
  })

  const isSearchingAttributes = computed(() => Boolean(attributeSearchQuery.value.trim()))

  const visibleCustomAttributes = computed(() => {
    const all = customFlatOptions.value
    const queryText = attributeSearchQuery.value.trim()
    if (queryText) {
      return all.filter((item: any) => customBuffOptionMatchesQuery(item, queryText))
    }
    if (activeAttributeCategory.value === "common") {
      const orderKey = customBuffScopeForTargetKind(customRow.value.targetKind) === "skill"
        ? "skillCommonOrder"
        : "commonOrder"
      return all
        .filter((item: any) => Number.isFinite(Number(item[orderKey])))
        .sort((left: any, right: any) => Number(left[orderKey]) - Number(right[orderKey]))
    }
    return all.filter((item: any) => item.uiCategory === activeAttributeCategory.value)
  })

  const panelMatrixRows = computed(() => {
    if (isSearchingAttributes.value || activeAttributeCategory.value !== "panel") {
      return []
    }
    const byId = new Map(visibleCustomAttributes.value.map((item: any) => [item.id, item]))
    return [
      { key: "atk", label: "攻击力", cells: [byId.get("atkFlat"), byId.get("atkPctBase"), byId.get("atkPctOutOfCombat")].filter(Boolean) },
      { key: "hp", label: "生命值", cells: [byId.get("hpFlat"), byId.get("hpPctBase"), byId.get("hpPctOutOfCombat")].filter(Boolean) },
      { key: "def", label: "防御力", cells: [byId.get("defFlat"), byId.get("defPctBase"), byId.get("defPctOutOfCombat")].filter(Boolean) },
    ].filter(row => row.cells.length > 0)
  })

  const panelOtherAttributes = computed(() => {
    if (isSearchingAttributes.value || activeAttributeCategory.value !== "panel") {
      return []
    }
    return visibleCustomAttributes.value.filter((item: any) => !item.panelMatrixRow)
  })

  const splitElementalView = computed(() => {
    if (isSearchingAttributes.value || !["damage", "sheerAndSharp"].includes(activeAttributeCategory.value)) {
      return null
    }
    const general = visibleCustomAttributes.value.filter((item: any) => !item.element)
    const elemental = visibleCustomAttributes.value.filter((item: any) => Boolean(item.element))
    return elemental.length ? { general, elemental } : null
  })

  const customQuickPresets = computed(() =>
    customBuffQuickPresetsForTarget(customRow.value.targetKind, {
      damageElement: effectiveCustomDamageElement.value,
    }),
  )

  const selectedCustomOption = computed(() =>
    customFlatOptions.value.find((item: any) => item.id === customRow.value.optionId)
    ?? customFlatOptions.value[0]
    ?? null,
  )

  watch(customFlatOptions, list => {
    if (!list.length) return
    if (!list.some((item: any) => item.id === customRow.value.optionId)) {
      customRow.value = {
        ...customRow.value,
        optionId: list[0]!.id,
        boundElement: "",
      }
    }
  })

  const customValueUnit = computed(() => (selectedCustomOption.value?.unit === "pct" ? "%" : ""))
  const customValueStep = computed(() => Number(selectedCustomOption.value?.step ?? 0.1))

  const customValidationError = computed(() => {
    if (!selectedCustomOption.value) {
      return "请选择增幅属性"
    }
    const numericValue = Number(customRow.value.value)
    if (customRow.value.value === null || customRow.value.value === undefined || !Number.isFinite(numericValue) || numericValue === 0) {
      return "请输入非零数值"
    }
    const coverage = Number(customRow.value.coveragePercent)
    if (customRow.value.coveragePercent === null || customRow.value.coveragePercent === undefined || !Number.isFinite(coverage) || coverage < 0 || coverage > 100) {
      return "覆盖率需在 0%–100% 之间"
    }
    if (customRow.value.targetKind === "skillType" && !customRow.value.skillTargets?.length) {
      return "请至少选择一个技能大类"
    }
    if (selectedCustomOption.value.elementBoundKind && !resolveCustomBuffOptionStat(selectedCustomOption.value.id, effectiveCustomDamageElement.value)) {
      return "当前结算属性不支持此抗性增幅"
    }
    return ""
  })

  const canSubmitCustomBuff = computed(() => !customValidationError.value)

  function currentFormSnapshot(): string {
    return JSON.stringify({
      name: customName.value.trim(),
      row: customRow.value,
    })
  }

  const hasUnsavedCustomDraft = computed(() => {
    if (editingCustomBuffId.value) {
      return currentFormSnapshot() !== initialEditSnapshot.value
    }
    const value = Number(customRow.value.value ?? 0)
    const hasValue = customRow.value.value !== null && customRow.value.value !== undefined && Number.isFinite(value) && value !== 0
    const nameTrimmed = customName.value.trim()
    const hasCustomName = Boolean(nameTrimmed && nameTrimmed !== LEGACY_DEFAULT_CUSTOM_NAME)
    const coverage = Number(customRow.value.coveragePercent ?? 100)
    const hasCustomCoverage = Number.isFinite(coverage) && coverage !== 100
    return hasValue || hasCustomName || hasCustomCoverage
  })

  function setCustomTargetKind(value: string) {
    const targetKind = (["specific", "skillType"].includes(value) ? value : "default") as "default" | "specific" | "skillType"
    if (targetKind === customRow.value.targetKind) {
      return
    }
    const nextSkillTargets: any[] = targetKind === "specific"
      ? [normalizedCustomSkillTarget({}, { defaultToFirstMove: true })]
      : targetKind === "skillType"
        ? [{ kind: "skillType", skillType: "basic" }]
        : []
    const nextElement = targetKind === "specific"
      ? resolveCustomBuffTargetElement({
          targetKind: "specific",
          skillTarget: nextSkillTargets[0],
          skillCatalog: skillCatalogById(nextSkillTargets[0]?.agentSkillId),
          fallbackElement: session.currentDamageElement.value,
        })
      : session.currentDamageElement.value
    const nextOptions = customBuffOptionsForTarget(targetKind, { damageElement: nextElement })
    const keepOption = nextOptions.some((item: any) => item.id === customRow.value.optionId)
    const prevUnit = selectedCustomOption.value?.unit ?? null
    const nextOptionId = keepOption ? customRow.value.optionId : (nextOptions[0]?.id ?? "dmgBonus")
    const nextDef = customBuffOptionById(nextOptionId)
    const unitChanged = Boolean(prevUnit && nextDef?.unit && prevUnit !== nextDef.unit)
    customRow.value = {
      ...customRow.value,
      targetKind,
      optionId: nextOptionId,
      boundElement: "",
      ...(unitChanged ? { value: null } : {}),
      skillTargets: nextSkillTargets,
    }
    if (targetKind === "specific") {
      skillTargetExpanded.value = true
    }
    submitAttempted.value = false
  }

  function setCustomOptionId(optionId: string) {
    const nextId = String(optionId || "")
    const sameOption = nextId === customRow.value.optionId
    const prevUnit = selectedCustomOption.value?.unit ?? null
    const nextDef = customBuffOptionById(nextId)
    const unitChanged = Boolean(prevUnit && nextDef?.unit && prevUnit !== nextDef.unit)
    customRow.value = {
      ...customRow.value,
      optionId: nextId,
      boundElement: sameOption ? customRow.value.boundElement : "",
      ...(unitChanged ? { value: null } : {}),
    }
    submitAttempted.value = false
  }

  function setCustomSkillTarget(target: any, { defaultToFirstMove = true } = {}) {
    customRow.value = {
      ...customRow.value,
      boundElement: "",
      skillTargets: [normalizedCustomSkillTarget(target, { defaultToFirstMove })],
    }
    submitAttempted.value = false
  }

  function updateCustomSkillAgent(agentSkillId: string) {
    setCustomSkillTarget({ agentSkillId }, { defaultToFirstMove: true })
  }

  function updateCustomSkillType(skillType: string) {
    const current = customSkillTargetFields.value.target
    setCustomSkillTarget({ agentSkillId: current.agentSkillId, skillType }, { defaultToFirstMove: true })
  }

  function updateCustomGeneralSkillTypes(values: Array<string | number>) {
    customRow.value = {
      ...customRow.value,
      boundElement: "",
      skillTargets: values.map(value => ({ kind: "skillType", skillType: String(value) })),
    }
    submitAttempted.value = false
  }

  function updateCustomSkillMove(moveId: string) {
    const current = customSkillTargetFields.value.target
    setCustomSkillTarget({
      agentSkillId: current.agentSkillId,
      categoryId: current.categoryId,
      skillType: current.skillType,
      moveId: String(moveId ?? ""),
    }, { defaultToFirstMove: false })
  }

  function updateCustomSkillRow(rowId: string) {
    const current = customSkillTargetFields.value.target
    setCustomSkillTarget({
      ...current,
      rowId: String(rowId ?? ""),
    }, { defaultToFirstMove: false })
  }

  function toggleSkillTargetExpanded() {
    skillTargetExpanded.value = !skillTargetExpanded.value
  }

  function resetCustomForm() {
    editingCustomBuffId.value = null
    customName.value = ""
    showCustomNameInput.value = false
    customRow.value = makeInitialCustomRow()
    submitAttempted.value = false
    pendingCommitAction.value = null
    pendingEditSwitchBuffId.value = null
    initialEditSnapshot.value = ""
    inlineEditingValueId.value = null
    inlineEditingValueDraft.value = null
  }

  function resetAfterCreateKeepingContext() {
    editingCustomBuffId.value = null
    customName.value = ""
    showCustomNameInput.value = false
    customRow.value = {
      ...customRow.value,
      boundElement: "",
      value: null,
      coveragePercent: 100,
    }
    submitAttempted.value = false
    pendingCommitAction.value = null
    pendingEditSwitchBuffId.value = null
    initialEditSnapshot.value = ""
  }

  function customBuffRulesList(buff: any) {
    const stats = Array.isArray(buff?.stats) ? buff.stats : []
    const effects = Array.isArray(buff?.effects) ? buff.effects : []
    return { stats, effects, totalCount: stats.length + effects.length }
  }

  function inspectCustomBuffEditability(buff: any): {
    editable: boolean
    reason: string
    targetKind: "default" | "specific" | "skillType"
    optionId: string
    boundElement: string
    skillTargets: any[]
    rule: any
  } {
    const fallback = {
      editable: false,
      reason: "暂不支持编辑（只读）",
      targetKind: "default" as const,
      optionId: "atkFlat",
      boundElement: "",
      skillTargets: [] as any[],
      rule: null as any,
    }
    if (!buff) return fallback
    const { stats, effects, totalCount } = customBuffRulesList(buff)
    if (totalCount === 0) {
      return { ...fallback, reason: "空配置（只读）" }
    }
    if (totalCount > 1) {
      return { ...fallback, reason: "多效果组合（只读）" }
    }
    const firstStat = stats[0] ?? null
    const firstEffect = effects[0] ?? null
    const entry = firstStat ?? firstEffect
    if (!entry) return fallback
    if (firstEffect && firstEffect.type !== "fixed") {
      return { ...fallback, reason: "旧版规则（只读）" }
    }
    if (firstEffect?.appliesTo) {
      return { ...fallback, reason: "旧版筛选条件（只读）" }
    }

    let targetKind: "default" | "specific" | "skillType" = "default"
    let skillTargets: any[] = []
    if (firstEffect?.target?.kind && firstEffect.target.kind !== "default") {
      if (firstEffect.target.kind !== "skill") {
        return { ...fallback, reason: "特殊目标（只读）", rule: entry }
      }
      if (Array.isArray(firstEffect.target.damageKinds) && firstEffect.target.damageKinds.length) {
        return { ...fallback, reason: "特殊目标（只读）", rule: entry }
      }
      if (Array.isArray(firstEffect.target.releaseTargets) && firstEffect.target.releaseTargets.length) {
        return { ...fallback, reason: "特殊目标（只读）", rule: entry }
      }
      const rawTargets = Array.isArray(firstEffect.target.skillTargets) ? firstEffect.target.skillTargets : []
      if (!rawTargets.length) {
        return { ...fallback, reason: "原招式目标已失效（只读）", rule: entry }
      }
      if (rawTargets.length === 1 && rawTargets[0]?.kind === "specific") {
        const check = inspectSpecificSkillTarget(rawTargets[0])
        if (!check.valid) {
          return { ...fallback, reason: check.reason, rule: entry }
        }
        targetKind = "specific"
        skillTargets = [normalizedCustomSkillTarget(rawTargets[0], { defaultToFirstMove: false })]
      } else if (rawTargets.every((item: any) => item?.kind === "skillType" && SKILL_TYPES.includes(item.skillType))) {
        targetKind = "skillType"
        skillTargets = rawTargets.map((item: any) => ({ kind: "skillType", skillType: String(item.skillType) }))
      } else {
        return { ...fallback, reason: "特殊技能目标（只读）", rule: entry }
      }
    }

    const match = findCustomBuffOptionMatchForRule(entry, targetKind)
    if (!match) {
      return { ...fallback, reason: "旧版属性（只读）", targetKind, skillTargets, rule: entry }
    }
    const actualTargetElement = targetKind === "specific"
      ? resolveCustomBuffTargetElement({
          targetKind: "specific",
          skillTarget: skillTargets[0],
          skillCatalog: exactSkillCatalogById(skillTargets[0]?.agentSkillId),
          fallbackElement: session.currentDamageElement.value,
        })
      : session.currentDamageElement.value
    if (actualTargetElement === "lumiflux" && match.option.hideForLumiflux) {
      return { ...fallback, reason: "当前属性不适用（只读）", targetKind, skillTargets, rule: entry }
    }

    return {
      editable: true,
      reason: "",
      targetKind,
      optionId: match.option.id,
      boundElement: match.boundElement,
      skillTargets,
      rule: entry,
    }
  }

  function canInlineEditCustomBuff(buff: any): boolean {
    return inspectCustomBuffEditability(buff).editable
  }

  function applyEditTargetBuff(buff: any): boolean {
    const inspected = inspectCustomBuffEditability(buff)
    if (!inspected.editable || !inspected.rule) return false
    inlineEditingValueId.value = null
    inlineEditingValueDraft.value = null
    const runtimeInput = session.draftRuntimeInputs.value[buff.id] ?? null
    const isStatRule = Array.isArray(buff?.stats) && buff.stats.length > 0 && buff.stats[0] === inspected.rule
    const canonicalRule = {
      ...inspected.rule,
      id: isStatRule
        ? canonicalCustomStatRuleId(inspected.rule, 0)
        : canonicalCustomEffectRuleId(inspected.rule, 0),
    }
    const resolvedCoverage = resolveCustomBuffRuleCoverage(canonicalRule, buff, runtimeInput)
    const rawName = buffDisplayName(buff)
    const ruleLabel = String(inspected.rule.label ?? "").trim()
    const isExplicitNote = Boolean(rawName && rawName !== LEGACY_DEFAULT_CUSTOM_NAME && rawName !== ruleLabel)

    editingCustomBuffId.value = buff.id
    customName.value = isExplicitNote ? rawName : ""
    showCustomNameInput.value = isExplicitNote
    customRow.value = {
      targetKind: inspected.targetKind,
      optionId: inspected.optionId,
      boundElement: inspected.boundElement,
      value: Number(inspected.rule.value ?? 0),
      coveragePercent: coverageToPercent(resolvedCoverage.coverage),
      skillTargets: inspected.skillTargets,
    }
    attributeSearchQuery.value = ""
    const matchedDef = customBuffOptionById(inspected.optionId)
    if (matchedDef?.uiCategory) {
      activeAttributeCategory.value = matchedDef.uiCategory
    }
    if (inspected.targetKind === "specific") {
      skillTargetExpanded.value = true
    }
    submitAttempted.value = false
    pendingCommitAction.value = null
    pendingEditSwitchBuffId.value = null
    initialEditSnapshot.value = currentFormSnapshot()
    return true
  }

  function startEditCustomBuff(buff: any, options: { force?: boolean } = {}): boolean {
    const inspected = inspectCustomBuffEditability(buff)
    if (!inspected.editable || !inspected.rule) return false
    if (editingCustomBuffId.value === buff.id) {
      pendingEditSwitchBuffId.value = null
      return true
    }
    if (!options.force && hasUnsavedCustomDraft.value) {
      pendingCommitAction.value = null
      pendingEditSwitchBuffId.value = String(buff.id)
      return false
    }
    return applyEditTargetBuff(buff)
  }

  const pendingEditSwitchTarget = computed(() => {
    if (!pendingEditSwitchBuffId.value) return null
    return allCustomBuffCards.value.find(card => card.id === pendingEditSwitchBuffId.value) ?? null
  })

  function cancelPendingEditSwitch() {
    pendingEditSwitchBuffId.value = null
  }

  function discardDraftAndSwitchEdit(): boolean {
    const targetId = pendingEditSwitchBuffId.value
    pendingEditSwitchBuffId.value = null
    if (!targetId) return false
    const target = session.draftAddedBuffs.value.find(item => item.id === targetId)
    if (!target) return false
    return applyEditTargetBuff(target)
  }

  function saveDraftAndSwitchEdit(): boolean {
    const targetId = pendingEditSwitchBuffId.value
    if (!targetId) return false
    const saved = addCustomBuff()
    if (!saved) {
      return false
    }
    const target = session.draftAddedBuffs.value.find(item => item.id === targetId)
    if (!target) return false
    return applyEditTargetBuff(target)
  }

  function addCustomBuff(): boolean {
    submitAttempted.value = true
    if (!canSubmitCustomBuff.value || !selectedCustomOption.value) {
      return false
    }
    const option = customBuffOptionById(selectedCustomOption.value.id)
    if (!option) return false

    const value = Number(customRow.value.value)
    const coveragePercent = Number(customRow.value.coveragePercent ?? 100)
    const coverageRatio = Math.max(0, Math.min(1, coveragePercent / 100))
    const editingId = editingCustomBuffId.value
    const existing = editingId
      ? session.draftAddedBuffs.value.find(item => item.id === editingId) ?? null
      : null
    const existingRule = (existing?.stats?.[0] ?? existing?.effects?.[0]) ?? null
    const entryId = editingId || `custom-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`
    const ruleId = existingRule?.id && existingRule.id !== "stat-1" && existingRule.id !== "effect-1"
      ? existingRule.id
      : `${entryId}-rule-1`

    const targetElement = effectiveCustomDamageElement.value
    const stat = resolveCustomBuffOptionStat(option.id, targetElement)
    const label = resolveCustomBuffOptionLabel(option.id, {
      targetKind: customRow.value.targetKind,
      damageElement: targetElement,
    })
    if (!stat) return false

    const shouldStoreCoverage = coverageRatio !== 1 || Boolean(existingRule?.coverage) || Boolean(existing?.coverage)
    const coverageConfig = shouldStoreCoverage ? customBuffCoverageConfigFor(coverageRatio) : undefined

    const isStatEntry = option.mode !== "eventModifier" && customRow.value.targetKind === "default"
    const stats = isStatEntry
      ? [normalizeCustomBuffStat({
          id: ruleId,
          optionId: option.id,
          label,
          stat,
          value,
          mode: option.mode,
          basis: option.basis,
          ...(coverageConfig ? { coverage: coverageConfig } : {}),
        }, session.props.meta)].filter(Boolean)
      : []

    const effects = !isStatEntry
      ? [normalizeCustomBuffEffect({
          id: ruleId,
          optionId: option.id,
          type: "fixed",
          stat,
          label,
          value,
          mode: "flat",
          ...(coverageConfig ? { coverage: coverageConfig } : {}),
          target: customRow.value.targetKind === "specific"
            ? { kind: "skill", skillTargets: [stripStoredSkillTarget(customRow.value.skillTargets?.[0] ?? {})] }
            : customRow.value.targetKind === "skillType"
              ? { kind: "skill", skillTargets: customRow.value.skillTargets }
              : { kind: "default" },
        })].filter(Boolean)
      : []

    if (!stats.length && !effects.length) {
      return false
    }

    const explicitName = customName.value.trim()
    const resolvedName = explicitName || label || LEGACY_DEFAULT_CUSTOM_NAME
    const entry: any = {
      id: entryId,
      sourceCategory: "custom",
      sourceKind: "custom",
      name: { zhCN: resolvedName },
      ...(existing?.enabled === false ? { enabled: false } : {}),
      stats,
      effects,
    }

    const wasEditing = Boolean(editingId && session.draftAddedBuffs.value.some(item => item.id === editingId))
    if (wasEditing) {
      session.draftAddedBuffs.value = session.draftAddedBuffs.value.map(item => item.id === editingId ? entry : item)
    } else {
      session.draftAddedBuffs.value = [...session.draftAddedBuffs.value, entry]
    }

    if (session.draftRuntimeInputs.value[entryId]) {
      const nextRuntime = { ...session.draftRuntimeInputs.value }
      delete nextRuntime[entryId]
      session.draftRuntimeInputs.value = nextRuntime
    }

    if (wasEditing) {
      resetCustomForm()
    } else {
      resetAfterCreateKeepingContext()
    }
    markRecentlyAddedBuff(entryId)
    return true
  }

  function startInlineValueEdit(card: CustomBuffCardItem) {
    if (!card.editable || card.lines.length !== 1 || editingCustomBuffId.value === card.id) return
    inlineEditingValueId.value = card.id
    inlineEditingValueDraft.value = card.lines[0]!.rawValue
  }

  function cancelInlineValueEdit() {
    inlineEditingValueId.value = null
    inlineEditingValueDraft.value = null
  }

  function commitInlineValueEdit(card: CustomBuffCardItem) {
    if (inlineEditingValueId.value !== card.id) return
    const nextValue = Number(inlineEditingValueDraft.value)
    inlineEditingValueId.value = null
    inlineEditingValueDraft.value = null
    if (!Number.isFinite(nextValue) || nextValue === 0) {
      return
    }
    const existing = session.draftAddedBuffs.value.find(item => item.id === card.id)
    if (!existing) return
    const updated = {
      ...existing,
      stats: Array.isArray(existing.stats) && existing.stats.length === 1
        ? [{ ...existing.stats[0], value: nextValue }]
        : (existing.stats ?? []),
      effects: Array.isArray(existing.effects) && existing.effects.length === 1
        ? [{ ...existing.effects[0], value: nextValue }]
        : (existing.effects ?? []),
    }
    session.draftAddedBuffs.value = session.draftAddedBuffs.value.map(item => item.id === card.id ? updated : item)
    if (editingCustomBuffId.value === card.id) {
      customRow.value = { ...customRow.value, value: nextValue }
      if (initialEditSnapshot.value) {
        try {
          const parsed = JSON.parse(initialEditSnapshot.value)
          if (parsed?.row) {
            parsed.row.value = nextValue
            initialEditSnapshot.value = JSON.stringify(parsed)
          }
        } catch {
          // keep previous baseline intact if snapshot parse fails
        }
      }
    }
  }

  function toggleCustomBuffEnabled(id: string, enabled: boolean) {
    session.draftAddedBuffs.value = session.draftAddedBuffs.value.map(buff => {
      if (buff?.id !== id || buff?.sourceKind !== "custom") return buff
      if (enabled) {
        const next = { ...buff }
        delete next.enabled
        return next
      }
      return { ...buff, enabled: false }
    })
  }

  function removeCustomBuff(id: string) {
    session.draftAddedBuffs.value = session.draftAddedBuffs.value.filter(buff => buff.id !== id)
    if (editingCustomBuffId.value === id) {
      resetCustomForm()
    }
    if (inlineEditingValueId.value === id) {
      cancelInlineValueEdit()
    }
    if (pendingEditSwitchBuffId.value === id) {
      pendingEditSwitchBuffId.value = null
    }
    if (session.draftRuntimeInputs.value[id]) {
      const nextRuntime = { ...session.draftRuntimeInputs.value }
      delete nextRuntime[id]
      session.draftRuntimeInputs.value = nextRuntime
    }
  }

  function formatAppliesToScope(appliesTo: any): string {
    if (!appliesTo || typeof appliesTo !== "object") return ""
    const parts = [
      ...(Array.isArray(appliesTo.damageKinds) ? appliesTo.damageKinds : []).map((kind: string) => DAMAGE_KIND_LABELS[kind] ?? kind),
      ...(Array.isArray(appliesTo.anomalyEffects) ? appliesTo.anomalyEffects : []).map((item: string) => ANOMALY_EFFECT_LABELS[item] ?? item),
      ...(Array.isArray(appliesTo.elements) ? appliesTo.elements : []).map((item: string) => DAMAGE_ELEMENT_SHORT_LABELS[item] ?? item),
      ...(Array.isArray(appliesTo.skillTargets) ? appliesTo.skillTargets : []).map((item: any) => skillTargetLabel(item, session.props.meta)),
    ].filter(Boolean)
    return parts.join(" / ")
  }

  function formatScopeForRule(rule: any): string {
    const appliesToScope = formatAppliesToScope(rule?.appliesTo)
    const target = rule?.target
    if (!target || target.kind === "default") {
      return appliesToScope || "全局"
    }
    if (target.kind === "skill") {
      const targets = Array.isArray(target.skillTargets) ? target.skillTargets : []
      if (!targets.length) return "原招式目标已失效"
      if (targets.every((item: any) => item?.kind === "skillType")) {
        const labels = targets.map((item: any) => SKILL_TYPE_LABELS[item.skillType] ?? item.skillType).filter(Boolean)
        return labels.length ? `技能大类：${labels.join("、")}` : "技能大类"
      }
      if (targets.length === 1 && targets[0]?.kind === "specific") {
        const spec = targets[0]
        if (unknownLegacySkillTargetPrefixes(spec).length) {
          return "旧版招式目标"
        }
        const check = inspectSpecificSkillTarget(spec)
        if (!check.valid) return "原招式目标已失效"
        const skill = exactSkillCatalogById(spec.agentSkillId)
        const agent = session.displayAgents.value.find(
          (item: any) => item?.id === skill?.agentId || item?.id === spec.agentSkillId,
        )
        const agentLabel = String(localizedText(agent?.name) || localizedText(skill?.name) || spec.agentSkillId)
          .replace(/技能倍率$/u, "")
          .trim()
        const typeLabel = SKILL_TYPE_LABELS[spec.skillType] ?? ""
        if (!spec.moveId) {
          return [agentLabel, typeLabel ? `${typeLabel}全部招式` : "全部招式"].filter(Boolean).join(" · ")
        }
        const hasExplicitCategory = Boolean(String(spec.categoryId ?? "").trim())
        const category = hasExplicitCategory
          ? ((skill?.categories ?? []).find((item: any) => item?.id === spec.categoryId) ?? null)
          : ((skill?.categories ?? []).find((item: any) =>
              (item.moves ?? []).some((move: any) => move?.id === spec.moveId),
            ) ?? null)
        const move = (category?.moves ?? []).find((item: any) => item?.id === spec.moveId)
        const moveLabel = move ? labelOf(move) : spec.moveId
        const row = spec.rowId
          ? rowsForSkillTarget(category, move).find((item: any) => item?.id === spec.rowId)
          : null
        const rowLabel = row ? (localizedText(row?.label) || labelOf(row) || spec.rowId) : ""
        return [agentLabel, moveLabel, rowLabel].filter(Boolean).join(" · ")
      }
      return targets.map((item: any) => skillTargetLabel(item, session.props.meta)).filter(Boolean).join(" / ") || "指定招式"
    }
    if (target.kind === "anomaly") {
      return appliesToScope ? `异常结算目标 · ${appliesToScope}` : "异常结算目标"
    }
    return appliesToScope || "全局"
  }

  function formatRuleStatLabel(rule: any): { statText: string, legacyNote: string } {
    if (isLegacyFullResReductionRule(rule)) {
      return {
        statText: "全属性减抗%",
        legacyNote: "旧版配置 · 实际按全属性生效",
      }
    }
    const rawLabel = String(rule?.label ?? "").trim()
    if (rawLabel) {
      return { statText: rawLabel, legacyNote: "" }
    }
    if (rule?.type === "damageModifier") {
      const kind = String(rule?.kind ?? "").trim()
      return {
        statText: DAMAGE_MODIFIER_KIND_LABELS[kind] ?? storedStatLabel(kind, "pct", session.props.meta) ?? (kind || "伤害修正"),
        legacyNote: "",
      }
    }
    return { statText: storedStatLabel(rule?.stat, rule?.mode, session.props.meta), legacyNote: "" }
  }

  function formatRuleRawValue(rule: any): { valueText: string, rawValue: number, valueUnit: string, valueStep: number } {
    const rawValue = Number(rule?.value ?? 0)
    if (!Number.isFinite(rawValue)) {
      return { valueText: "—", rawValue: 0, valueUnit: "", valueStep: 0.1 }
    }
    if (rule?.type === "damageModifier") {
      const displayValue = rule.valueUnit === "decimal"
        ? rawValue * 100
        : (Math.abs(rawValue) > 1 ? rawValue : rawValue * 100)
      const sign = displayValue < 0 ? "" : "+"
      const formatted = formatStoredStatValue("dmgBonus", displayValue, { percentMode: true })
      return {
        valueText: `${sign}${formatted}`,
        rawValue: displayValue,
        valueUnit: "%",
        valueStep: 0.1,
      }
    }
    const sign = rawValue < 0 ? "" : "+"
    const formatted = formatStoredStatValue(rule?.stat, rawValue, {
      percentMode: rule?.mode === "pct" || rule?.mode === "percent",
    })
    const isPct = formatted.endsWith("%")
    return {
      valueText: `${sign}${formatted}`,
      rawValue,
      valueUnit: isPct ? "%" : "",
      valueStep: isPct ? 0.1 : 1,
    }
  }

  const allCustomBuffCards = computed<CustomBuffCardItem[]>(() =>
    session.draftAddedBuffs.value
      .filter(buff => buff?.sourceKind === "custom")
      .map(buff => {
        const inspected = inspectCustomBuffEditability(buff)
        const runtimeInput = session.draftRuntimeInputs.value[buff.id] ?? null
        const rules = effectRules(buff)
        const lines: CustomBuffCardLine[] = rules.map((rule: any, index: number) => {
          const { statText, legacyNote } = formatRuleStatLabel(rule)
          const valueInfo = formatRuleRawValue(rule)
          const resolvedCoverage = resolveCustomBuffRuleCoverage(rule, buff, runtimeInput)
          const covPct = coverageToPercent(resolvedCoverage.coverage)
          return {
            id: String(rule?.id ?? `rule-${index + 1}`),
            statText,
            valueText: valueInfo.valueText,
            rawValue: valueInfo.rawValue,
            valueUnit: valueInfo.valueUnit,
            valueStep: valueInfo.valueStep,
            scopeText: formatScopeForRule(rule),
            coveragePercent: covPct,
            coverageText: covPct < 100 ? `覆盖率 ${covPct}%` : "",
            legacyNote,
          }
        })
        const name = buffDisplayName(buff) || LEGACY_DEFAULT_CUSTOM_NAME
        const singleStatText = lines.length === 1 ? lines[0]!.statText : ""
        const displayNote = name && name !== LEGACY_DEFAULT_CUSTOM_NAME && name !== singleStatText
          ? name
          : ""
        const searchText = [
          name,
          displayNote,
          buffText(buff),
          ...lines.flatMap(line => [line.statText, line.valueText, line.scopeText, line.coverageText, line.legacyNote]),
        ].filter(Boolean).join(" ").toLowerCase()
        return {
          id: String(buff.id),
          buff,
          name,
          displayNote,
          enabled: isCustomBuffEnabled(buff),
          editable: inspected.editable,
          readonlyReason: inspected.editable ? "" : inspected.reason,
          lines,
          searchText,
        }
      }),
  )

  const customBuffCards = computed(() => {
    const needle = customQuery.value.trim().toLowerCase()
    if (!needle) return allCustomBuffCards.value
    return allCustomBuffCards.value.filter(card => card.searchText.includes(needle))
  })

  const customBuffs = computed(() => customBuffCards.value.map(card => card.buff))
  const envCustomBuffTotalCount = computed(() => allCustomBuffCards.value.length)
  const envCustomBuffCount = computed(() => allCustomBuffCards.value.filter(card => card.enabled).length)

  function handleCommitAttempt(action: CustomCommitAction): boolean {
    if (!hasUnsavedCustomDraft.value) {
      return true
    }
    options.onRevealCustomTab?.()
    pendingCommitAction.value = action
    return false
  }

  function continueEditingPendingCustomDraft() {
    pendingCommitAction.value = null
  }

  async function discardPendingCustomDraftAndCommit() {
    const action = pendingCommitAction.value
    resetCustomForm()
    if (action === "apply") {
      await session.apply({ bypassCommitGuard: true })
    } else if (action === "advance") {
      await session.handleAdvanceNext({ bypassCommitGuard: true })
    }
  }

  async function addPendingCustomDraftAndCommit() {
    const action = pendingCommitAction.value
    const added = addCustomBuff()
    if (!added) {
      pendingCommitAction.value = null
      return
    }
    if (action === "apply") {
      await session.apply({ bypassCommitGuard: true })
    } else if (action === "advance") {
      await session.handleAdvanceNext({ bypassCommitGuard: true })
    }
  }

  function initializeCustomSession() {
    clearRecentlyAddedTimer()
    recentlyAddedBuffId.value = null
    customQuery.value = ""
    attributeSearchQuery.value = ""
    activeAttributeCategory.value = "common"
    skillTargetExpanded.value = true
    resetCustomForm()
  }

  return {
    customQuery,
    attributeSearchQuery,
    activeAttributeCategory,
    skillTargetExpanded,
    editingCustomBuffId,
    customName,
    showCustomNameInput,
    customRow,
    submitAttempted,
    pendingCommitAction,
    pendingEditSwitchBuffId,
    pendingEditSwitchTarget,
    hasUnsavedCustomDraft,
    inlineEditingValueId,
    inlineEditingValueDraft,
    recentlyAddedBuffId,
    customFlatOptions,
    customStatOptionGroups,
    customUiCategories,
    isSearchingAttributes,
    visibleCustomAttributes,
    panelMatrixRows,
    panelOtherAttributes,
    splitElementalView,
    customQuickPresets,
    selectedCustomOption,
    customSkillTargetFields,
    currentSpecificTargetSummary,
    customValueUnit,
    customValueStep,
    customValidationError,
    canSubmitCustomBuff,
    allCustomBuffCards,
    customBuffCards,
    customBuffs,
    envCustomBuffTotalCount,
    envCustomBuffCount,
    canInlineEditCustomBuff,
    startEditCustomBuff,
    cancelPendingEditSwitch,
    discardDraftAndSwitchEdit,
    saveDraftAndSwitchEdit,
    cancelEditCustomBuff: resetCustomForm,
    setCustomTargetKind,
    setCustomOptionId,
    updateCustomSkillAgent,
    updateCustomSkillType,
    updateCustomGeneralSkillTypes,
    updateCustomSkillMove,
    updateCustomSkillRow,
    toggleSkillTargetExpanded,
    addCustomBuff,
    startInlineValueEdit,
    cancelInlineValueEdit,
    commitInlineValueEdit,
    toggleCustomBuffEnabled,
    removeCustomBuff,
    handleCommitAttempt,
    continueEditingPendingCustomDraft,
    discardPendingCustomDraftAndCommit,
    addPendingCustomDraftAndCommit,
    initializeCustomSession,
  }
}
