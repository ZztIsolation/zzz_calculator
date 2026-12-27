import { computed, ref, watch, type ComputedRef, type Ref } from "vue"
import { buffEffectSummary } from "@/utils/buffEffectSummary"
import {
  coverageToPercent,
  percentToCoverage,
  stripTrailingCoverageText,
} from "@/utils/coveragePercent"
import { buildCombatBuffGroups, type BuffCategory } from "@/utils/combatBuffs"
import {
  inspectFollowBuffCoverageStatus,
  resolveSharedMechanismRuntimeInputs,
  type FollowBuffCoverageStatus,
  type SharedMechanismRuntimeConflict,
} from "@/utils/sharedMechanismUi"
import {
  applySharedMechanismFormulaModifiers,
  FOLLOW_BUFF_COVERAGE_OPERATION,
} from "@core/sharedMechanism.js"
import { buffSubtitle } from "@/utils/format"
import {
  normalizeBuffPickerState,
  teammateOwnerId,
  type BuffPickerState,
} from "@/utils/teammateBuffPicker"
import { normalizeSkillTargetsInValue } from "@core/skillTargets.js"
import {
  damageElementForAgent,
  effectRuleCoverage,
  effectRuleId,
  isCustomBuffEnabled,
  mergeLegacySplitBuffRuntimeInput,
  mergeBuffRuntimeInputs,
  normalizeRuntimeForBuff,
  normalizedRuntimeParameterValue,
  runtimeCoverageForEffectRule,
  runtimeEffectRules,
  runtimeParameterDefinitions,
  runtimeStackGroups,
  storedEffectRuleText,
  synchronizeSharedStackGroupRuntimeInputs,
} from "@core/shared-combat.js"
import {
  type BuffPickerApplyPayload,
  type BuffPickerModalProps,
  type BuffPickerScope,
  SCOPE_DEFAULT_CATEGORIES,
  fallbackCategoryForDefaultId,
  fallbackDefaultBuff,
  imbuementBuffIds,
  modifierLinesFor,
  resolveBuffPickerScope,
} from "./buffPickerHelpers"

export interface BuffEffectRow {
  id: string
  rule: any
  text: string
  coverage: any
  enabled: boolean
}

export interface BuffDraftScopeHooks {
  onToggle?: (id: string, checked: boolean, buff: any, recordManual: boolean) => void
  onUpdateRuntime?: (buff: any, runtime: any, previousRuntime: any) => void
  onBeforeCommitAttempt?: (action: "apply" | "advance") => boolean
  onBeforeApply?: () => {
    addedBuffs: any[]
    buffPickerState: BuffPickerState | null
  }
}

export interface BuffDraftSession {
  props: BuffPickerModalProps
  resolvedScope: ComputedRef<BuffPickerScope>
  groupedBuffs: ComputedRef<Record<BuffCategory, any[]>>
  selectedAgent: ComputedRef<any>
  displayAgents: ComputedRef<any[]>
  displayAgentSkills: ComputedRef<any[]>
  currentDamageElement: ComputedRef<string>
  draft: Ref<Set<string>>
  draftAddedBuffs: Ref<any[]>
  draftRuntimeInputs: Ref<Record<string, any>>
  draftBuffPickerState: Ref<BuffPickerState>
  draftSkillLevels: Ref<Record<string, number>>
  saving: Ref<boolean>
  saveError: Ref<string>
  resyncNotice: Ref<string>
  sharedMechanismConflicts: ComputedRef<SharedMechanismRuntimeConflict[]>
  hasDraftChanges: ComputedRef<boolean>
  pinnedIds: Ref<Set<string>>
  expandedBuffs: Ref<Set<string>>
  expandedLoreBuffs: Ref<Set<string>>
  selectedCount: ComputedRef<number>
  categorySelectedCount: (name: BuffCategory) => number
  resetPinnedIds: () => void
  rebaselineSnapshot: () => void
  registerScopeHooks: (hooks: BuffDraftScopeHooks | null) => void
  isBuffExpanded: (buff: any) => boolean
  toggleBuffExpanded: (buff: any) => void
  isLoreExpanded: (buff: any) => boolean
  toggleBuffLore: (buff: any) => void
  startsUnpinned: (buffs: any[], index: number) => boolean
  toggle: (id: string, checked: boolean, recordManual?: boolean) => void
  runtimeFor: (buff: any) => any
  updateRuntime: (buff: any, runtime: any) => void
  runtimeParameterValue: (buff: any, definition: any) => any
  setRuntimeParameterValue: (buff: any, definition: any, value: unknown) => void
  effectRowsFor: (buff: any) => BuffEffectRow[]
  effectSummaryFor: (buff: any) => string
  followCoverageStatusFor: (buff: any) => FollowBuffCoverageStatus | null
  ruleCoveragePercent: (rule: any, buff: any) => number
  setRuleCoveragePercent: (buff: any, row: { rule: any, coverage: any }, rawPercent: number | null) => void
  setRuleCoverage: (buff: any, rule: any, value: number | null) => void
  setRuleEnabled: (buff: any, rule: any, enabled: boolean) => void
  setSourceValue: (buff: any, group: any, value: number | null) => void
  setStacks: (buff: any, group: any, value: number | null) => void
  close: () => void
  apply: (options?: { bypassCommitGuard?: boolean }) => Promise<boolean>
  handleAdvanceNext: (options?: { bypassCommitGuard?: boolean }) => Promise<void>
}

export function useBuffDraftSession(
  props: BuffPickerModalProps,
  emit: {
    (event: "update:show", value: boolean): void
    (event: "apply", value: BuffPickerApplyPayload): void
  },
): BuffDraftSession {
  const resolvedScope = computed<BuffPickerScope>(() =>
    resolveBuffPickerScope(props.scope, props.allowedCategories, props.initialTab),
  )

  const draft = ref<Set<string>>(new Set())
  const draftAddedBuffs = ref<any[]>([])
  const draftRuntimeInputs = ref<Record<string, any>>({})
  const draftBuffPickerState = ref<BuffPickerState>({ teammateSlots: [null, null] })
  const draftSkillLevels = ref<Record<string, number>>({})
  const initialDraftSnapshot = ref("")
  const saving = ref(false)
  const saveError = ref("")
  const resyncNotice = ref("")

  const pinnedIds = ref<Set<string>>(new Set())
  const expandedBuffs = ref<Set<string>>(new Set())
  const expandedLoreBuffs = ref<Set<string>>(new Set())

  let scopeHooks: BuffDraftScopeHooks | null = null

  function registerScopeHooks(hooks: BuffDraftScopeHooks | null) {
    scopeHooks = hooks
  }

  const selectedAgent = computed(() =>
    (props.meta?.agents ?? []).find((agent: any) => agent?.id === props.agentId) ?? null,
  )
  const currentDamageElement = computed(() =>
    props.damageElement || damageElementForAgent(selectedAgent.value ?? {}),
  )
  const displayAgents = computed(() => props.meta?.displayAgents ?? props.meta?.agents ?? [])
  const displayAgentSkills = computed(() => props.meta?.displayAgentSkills ?? props.meta?.agentSkills ?? [])

  const groupedBuffs = computed<Record<BuffCategory, any[]>>(() => {
    const groups = buildCombatBuffGroups({
      meta: props.meta,
      catalogBuffs: props.buffs ?? [],
      driveDiscSets: props.driveDiscSets ?? [],
      agentId: props.agentId,
      coreSkillLevel: props.coreSkillLevel,
      cinemaLevel: props.cinemaLevel,
      potentialLevel: props.potentialLevel,
      wEngineId: props.wEngineId,
      wEngineModificationLevel: props.wEngineModificationLevel,
      addedBuffs: draftAddedBuffs.value,
      skillLevels: draftSkillLevels.value,
    })
    const existing = new Set(Object.values(groups).flat().map((buff: any) => buff?.id))
    for (const id of props.defaultIds ?? []) {
      if (!existing.has(id)) {
        groups[fallbackCategoryForDefaultId(id)].push(fallbackDefaultBuff(id))
        existing.add(id)
      }
    }
    groups.teammate = groups.teammate.filter((buff: any) => buff?.hidden !== true)
    return groups
  })

  function currentDraftSnapshot(): string {
    return JSON.stringify({
      selected: [...draft.value].sort(),
      added: draftAddedBuffs.value,
      runtime: draftRuntimeInputs.value,
      pickerState: draftBuffPickerState.value,
      skills: props.includeSkillsTab ? draftSkillLevels.value : null,
    })
  }

  const hasDraftChanges = computed(() =>
    Boolean(initialDraftSnapshot.value) && currentDraftSnapshot() !== initialDraftSnapshot.value,
  )

  function rebaselineSnapshot() {
    initialDraftSnapshot.value = currentDraftSnapshot()
  }

  function resetPinnedIds() {
    pinnedIds.value = new Set(draft.value)
  }

  function initializeDraftFromProps() {
    draftAddedBuffs.value = normalizeSkillTargetsInValue(JSON.parse(JSON.stringify(props.addedBuffs ?? [])))
    draft.value = new Set(props.selectedIds)
    draftBuffPickerState.value = normalizeBuffPickerState(props.buffPickerState) ?? { teammateSlots: [null, null] }
    draftRuntimeInputs.value = JSON.parse(JSON.stringify(props.runtimeInputs ?? {}))
    draftSkillLevels.value = Object.fromEntries(
      (props.skillLevelControls ?? []).map(control => [control.id, Number(control.value)]),
    )
    saveError.value = ""
    resyncNotice.value = ""
    expandedBuffs.value = new Set()
    expandedLoreBuffs.value = new Set()
    resetPinnedIds()
    rebaselineSnapshot()
  }

  watch(() => props.show, value => {
    if (value) {
      initializeDraftFromProps()
    }
  }, { immediate: true })

  function categorySelectedCount(name: BuffCategory): number {
    if (name === "custom") {
      return draftAddedBuffs.value.filter(buff => buff?.sourceKind === "custom" && isCustomBuffEnabled(buff)).length
    }
    return (groupedBuffs.value[name] ?? []).filter(buff => draft.value.has(buff.id)).length
  }

  const selectedCount = computed(() => {
    const categories = props.allowedCategories?.length
      ? props.allowedCategories
      : SCOPE_DEFAULT_CATEGORIES[resolvedScope.value]
    return categories.reduce((sum, cat) => sum + categorySelectedCount(cat), 0)
  })

  function isBuffExpanded(buff: any): boolean {
    return draft.value.has(buff?.id) !== expandedBuffs.value.has(String(buff?.id ?? ""))
  }

  function toggleBuffExpanded(buff: any) {
    const id = String(buff?.id ?? "")
    if (!id) return
    const next = new Set(expandedBuffs.value)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    expandedBuffs.value = next
  }

  function isLoreExpanded(buff: any): boolean {
    return expandedLoreBuffs.value.has(String(buff?.id ?? ""))
  }

  function toggleBuffLore(buff: any) {
    const id = String(buff?.id ?? "")
    const next = new Set(expandedLoreBuffs.value)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    expandedLoreBuffs.value = next
  }

  function startsUnpinned(buffs: any[], index: number): boolean {
    return index > 0 && !pinnedIds.value.has(buffs[index]?.id) && pinnedIds.value.has(buffs[index - 1]?.id)
  }

  const sharedMechanismRuntimeResolution = computed(() => resolveSharedMechanismRuntimeInputs(
    draftRuntimeInputs.value,
    [
      ...(groupedBuffs.value.self ?? []),
      ...(groupedBuffs.value.teammate ?? []),
    ],
    {
      buffPickerState: draftBuffPickerState.value,
      activeBuffIds: draft.value,
    },
  ))

  const sharedMechanismConflicts = computed<SharedMechanismRuntimeConflict[]>(() =>
    sharedMechanismRuntimeResolution.value.conflicts,
  )

  function synchronizedSelfRuntimeInputs(source: Record<string, any> = draftRuntimeInputs.value) {
    const selfBuffs = groupedBuffs.value.self ?? []
    if (!selfBuffs.length) return source
    return synchronizeSharedStackGroupRuntimeInputs(
      selfBuffs.map((item: any) => ({ id: item.id, buff: item })),
      source,
      { activeBuffIds: draft.value },
    )
  }

  function runtimeFor(buff: any) {
    const resolvedRuntime = sharedMechanismRuntimeResolution.value.runtimeInputs
    const runtimeSource = String(buff?.id ?? "").startsWith("agent:")
      ? synchronizedSelfRuntimeInputs(resolvedRuntime)
      : resolvedRuntime
    const ownRuntime = mergeLegacySplitBuffRuntimeInput(buff?.id, runtimeSource)
    const ownerId = teammateOwnerId(buff)
    const legacyRuntime = ownerId ? resolvedRuntime[`teammate:${ownerId}`] ?? {} : {}
    return normalizeRuntimeForBuff(buff, {
      ...ownRuntime,
      parameters: {
        ...(legacyRuntime?.parameters ?? {}),
        ...(ownRuntime?.parameters ?? {}),
      },
    })
  }

  function updateRuntime(buff: any, runtime: any) {
    resyncNotice.value = ""
    const previousRuntime = runtimeFor(buff)
    scopeHooks?.onUpdateRuntime?.(buff, runtime, previousRuntime)
    draftRuntimeInputs.value = {
      ...draftRuntimeInputs.value,
      [buff.id]: normalizeRuntimeForBuff(buff, runtime),
    }
  }

  function runtimeParameterValue(buff: any, definition: any) {
    return normalizedRuntimeParameterValue(
      definition,
      runtimeFor(buff)?.parameters?.[definition.id],
    )
  }

  function setRuntimeParameterValue(buff: any, definition: any, value: unknown) {
    const runtime = runtimeFor(buff)
    updateRuntime(buff, {
      ...runtime,
      parameters: {
        ...(runtime.parameters ?? {}),
        [definition.id]: normalizedRuntimeParameterValue(definition, value),
      },
    })
  }

  function effectRowsFor(buff: any): BuffEffectRow[] {
    const runtime = runtimeFor(buff)
    const rawRows = runtimeEffectRules(buff, runtime).map((rule: any) => {
      const id = effectRuleId(rule)
      const coverage = effectRuleCoverage(rule, buff)
      const rawText = storedEffectRuleText(rule, runtime, buff, props.meta, {
        inCombatPanel: props.inCombatPanel,
        outOfCombatPanel: props.outOfCombatPanel,
      })
      return {
        id,
        rule,
        rawText,
        coverage,
        enabled: runtime.effects?.[id]?.enabled !== false,
      }
    }).filter((row: { rawText: string }) => row.rawText)
    const hasStacks = runtimeStackGroups(buff).length > 0
    const allRulesStacked = rawRows.length > 0 && rawRows.every((row: { rule: any }) => row.rule?.type === "stacked")
    return rawRows.map((row: { id: string, rule: any, rawText: string, coverage: any, enabled: boolean }) => ({
      id: row.id,
      rule: row.rule,
      text: stripTrailingCoverageText(row.rawText, {
        hasCoverage: Boolean(row.coverage),
        hasStacks,
        allRulesStacked,
      }),
      coverage: row.coverage,
      enabled: row.enabled,
    })).filter((row: BuffEffectRow) => row.text)
  }

  function effectSummaryFor(buff: any): string {
    return buffEffectSummary(effectRowsFor(buff), modifierLinesFor(buff), buffSubtitle(buff))
  }

  const followCoveragePreview = computed(() => {
    const selfBuffs = groupedBuffs.value.self ?? []
    const teammateBuffs = groupedBuffs.value.teammate ?? []
    const activeSelf = selfBuffs.filter(buff => draft.value.has(buff.id))
    const activeTeammate = teammateBuffs.filter(buff => draft.value.has(buff.id))
    const hasFollow = [...activeSelf, ...activeTeammate].some(buff =>
      Array.isArray(buff?.buffModifiers)
      && buff.buffModifiers.some((modifier: any) => modifier?.operation === FOLLOW_BUFF_COVERAGE_OPERATION),
    )
    if (!hasFollow) return null
    const candidateBuffs = [...selfBuffs, ...teammateBuffs]
    const baseRuntime: Record<string, any> = {}
    for (const buff of [...activeSelf, ...activeTeammate]) {
      baseRuntime[buff.id] = runtimeFor(buff)
    }
    const effectiveRuntime = applySharedMechanismFormulaModifiers({
      activeCatalogBuffs: activeTeammate,
      activeAgentBuffs: activeSelf.map(buff => ({ id: buff.id, buff })),
      runtimeInputs: baseRuntime,
    }).runtimeInputs ?? null
    return { candidateBuffs, baseRuntime, effectiveRuntime }
  })

  function followCoverageStatusFor(buff: any): FollowBuffCoverageStatus | null {
    const preview = followCoveragePreview.value
    if (!preview) return null
    return inspectFollowBuffCoverageStatus(buff, {
      activeBuffIds: draft.value,
      candidateBuffs: preview.candidateBuffs,
      runtimeInputs: preview.baseRuntime,
      precomputedEffectiveRuntime: preview.effectiveRuntime,
    })
  }

  function ruleCoveragePercent(rule: any, buff: any): number {
    return coverageToPercent(runtimeCoverageForEffectRule(rule, buff, runtimeFor(buff)))
  }

  function setRuleCoverage(buff: any, rule: any, value: number | null) {
    const runtime = runtimeFor(buff)
    const id = effectRuleId(rule)
    updateRuntime(buff, {
      ...runtime,
      effects: {
        ...(runtime.effects ?? {}),
        [id]: {
          ...(runtime.effects?.[id] ?? {}),
          coverage: Math.max(0, Math.min(1, Number(value ?? 0))),
        },
      },
    })
  }

  function setRuleCoveragePercent(buff: any, row: { rule: any, coverage: any }, rawPercent: number | null) {
    setRuleCoverage(buff, row.rule, percentToCoverage(rawPercent, row.coverage))
  }

  function setRuleEnabled(buff: any, rule: any, enabled: boolean) {
    const runtime = runtimeFor(buff)
    const id = effectRuleId(rule)
    updateRuntime(buff, {
      ...runtime,
      effects: {
        ...(runtime.effects ?? {}),
        [id]: {
          ...(runtime.effects?.[id] ?? {}),
          enabled,
        },
      },
    })
  }

  function setSourceValue(buff: any, group: any, value: number | null) {
    const runtime = runtimeFor(buff)
    const effects = { ...(runtime.effects ?? {}) }
    for (const id of group.ruleIds ?? []) {
      effects[id] = {
        ...(effects[id] ?? {}),
        sourceValue: Number(value ?? 0),
        sourceManual: true,
      }
    }
    updateRuntime(buff, { ...runtime, effects })
  }

  function setStacks(buff: any, group: any, value: number | null) {
    const nextStacks = Number(value ?? 0)
    const runtime = runtimeFor(buff)
    const effects = { ...(runtime.effects ?? {}) }
    for (const id of group.ruleIds ?? []) {
      effects[id] = {
        ...(effects[id] ?? {}),
        stacks: nextStacks,
      }
    }
    updateRuntime(buff, { ...runtime, effects })
    const sharedGroup = String(group?.stackGroup ?? "").trim()
    if (sharedGroup && String(buff?.id ?? "").startsWith("agent:")) {
      const nextRuntimeInputs = { ...draftRuntimeInputs.value }
      let changed = false
      for (const sibling of groupedBuffs.value.self ?? []) {
        if (!sibling?.id || sibling.id === buff.id) continue
        const siblingGroup = runtimeStackGroups(sibling).find((item: any) => item.stackGroup === sharedGroup)
        if (!siblingGroup) continue
        const siblingRuntime = normalizeRuntimeForBuff(sibling, nextRuntimeInputs[sibling.id] ?? {})
        const siblingEffects = { ...(siblingRuntime.effects ?? {}) }
        const clamped = Math.max(0, Math.min(Number(siblingGroup.maxStacks ?? nextStacks), nextStacks))
        for (const siblingRuleId of siblingGroup.ruleIds ?? []) {
          siblingEffects[siblingRuleId] = {
            ...(siblingEffects[siblingRuleId] ?? {}),
            stacks: clamped,
          }
        }
        nextRuntimeInputs[sibling.id] = normalizeRuntimeForBuff(sibling, {
          ...siblingRuntime,
          effects: siblingEffects,
        })
        changed = true
      }
      if (changed) {
        draftRuntimeInputs.value = nextRuntimeInputs
      }
    }
  }

  function toggle(id: string, checked: boolean, recordManual = true) {
    if (expandedBuffs.value.has(id)) {
      const nextExpanded = new Set(expandedBuffs.value)
      nextExpanded.delete(id)
      expandedBuffs.value = nextExpanded
    }
    const next = new Set(draft.value)
    const nextRuntime = { ...draftRuntimeInputs.value }
    const buff = Object.values(groupedBuffs.value).flat().find((item: any) => item?.id === id) as any
    if (recordManual) resyncNotice.value = ""
    if (checked) {
      if (imbuementBuffIds.includes(id)) {
        for (const otherId of imbuementBuffIds) {
          if (otherId !== id) {
            next.delete(otherId)
            delete nextRuntime[otherId]
          }
        }
      }
      const fieldList = groupedBuffs.value.field ?? []
      if (fieldList.some(item => item.id === id)) {
        for (const item of fieldList) {
          if (item.id !== id) {
            next.delete(item.id)
            delete nextRuntime[item.id]
          }
        }
      }
      if (buff?.sourceType === "boss") {
        for (const bossBuff of groupedBuffs.value.boss ?? []) {
          if (bossBuff.id !== id) {
            next.delete(bossBuff.id)
            delete nextRuntime[bossBuff.id]
          }
        }
      }
      next.add(id)
    } else {
      next.delete(id)
      delete nextRuntime[id]
    }
    draft.value = next
    draftRuntimeInputs.value = nextRuntime
    scopeHooks?.onToggle?.(id, checked, buff, recordManual)
  }

  function close() {
    if (saving.value) return
    resyncNotice.value = ""
    emit("update:show", false)
  }

  async function apply(options: { bypassCommitGuard?: boolean } = {}): Promise<boolean> {
    if (saving.value) return false
    if (!options.bypassCommitGuard && scopeHooks?.onBeforeCommitAttempt?.("apply") === false) {
      return false
    }
    const hookResult = scopeHooks?.onBeforeApply?.()
    const addedBuffs = hookResult ? hookResult.addedBuffs : draftAddedBuffs.value
    const buffPickerState = hookResult
      ? hookResult.buffPickerState
      : normalizeBuffPickerState(props.buffPickerState)

    const selectedBuffIds = [...draft.value]
    const buffById = new Map<string, any>(
      Object.values(groupedBuffs.value).flat().map((buff: any) => [buff.id, buff]),
    )
    const runtimeInputDraft = { ...synchronizedSelfRuntimeInputs(draftRuntimeInputs.value) }
    const allowedCategorySet = props.allowedCategories?.length ? new Set(props.allowedCategories) : null
    for (const [cat, list] of Object.entries(groupedBuffs.value)) {
      if (allowedCategorySet && !allowedCategorySet.has(cat as BuffCategory)) continue
      for (const buff of list) {
        if (draft.value.has(buff.id) && runtimeParameterDefinitions(buff).length) {
          runtimeInputDraft[buff.id] = runtimeFor(buff)
        }
      }
    }
    const runtimeInputs = Object.fromEntries(Object.entries(runtimeInputDraft).flatMap(([id, runtime]) => {
      const buff = buffById.get(id)
      if (buff) return [[id, normalizeRuntimeForBuff(buff, mergeBuffRuntimeInputs(buff.runtime, runtime))]]
      return []
    }))
    const payload: BuffPickerApplyPayload = {
      selectedBuffIds,
      addedBuffs,
      runtimeInputs,
      buffPickerState,
      ...(props.includeSkillsTab ? { skillLevels: { ...draftSkillLevels.value } } : {}),
    }
    saving.value = true
    saveError.value = ""
    resyncNotice.value = ""
    try {
      if (props.save) await props.save(payload)
      else emit("apply", payload)
      emit("update:show", false)
      return true
    } catch (error) {
      saveError.value = error instanceof Error ? error.message : "保存失败，请重试。"
      return false
    } finally {
      saving.value = false
    }
  }

  async function handleAdvanceNext(options: { bypassCommitGuard?: boolean } = {}) {
    if (saving.value || !props.advanceNext) return
    if (!options.bypassCommitGuard && scopeHooks?.onBeforeCommitAttempt?.("advance") === false) {
      return
    }
    if (hasDraftChanges.value) {
      const saved = await apply({ bypassCommitGuard: true })
      if (!saved) return
    } else {
      close()
    }
    await props.advanceNext()
  }

  return {
    props,
    resolvedScope,
    groupedBuffs,
    selectedAgent,
    displayAgents,
    displayAgentSkills,
    currentDamageElement,
    draft,
    draftAddedBuffs,
    draftRuntimeInputs,
    draftBuffPickerState,
    draftSkillLevels,
    saving,
    saveError,
    resyncNotice,
    sharedMechanismConflicts,
    hasDraftChanges,
    pinnedIds,
    expandedBuffs,
    expandedLoreBuffs,
    selectedCount,
    categorySelectedCount,
    resetPinnedIds,
    rebaselineSnapshot,
    registerScopeHooks,
    isBuffExpanded,
    toggleBuffExpanded,
    isLoreExpanded,
    toggleBuffLore,
    startsUnpinned,
    toggle,
    runtimeFor,
    updateRuntime,
    runtimeParameterValue,
    setRuntimeParameterValue,
    effectRowsFor,
    effectSummaryFor,
    followCoverageStatusFor,
    ruleCoveragePercent,
    setRuleCoveragePercent,
    setRuleCoverage,
    setRuleEnabled,
    setSourceValue,
    setStacks,
    close,
    apply,
    handleAdvanceNext,
  }
}
