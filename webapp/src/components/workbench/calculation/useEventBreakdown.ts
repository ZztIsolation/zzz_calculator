import { computed, toValue, type MaybeRefOrGetter } from "vue"
import { isWindAgent as hasWindAttribute } from "@core/anomalySettlement.js"
import {
  anomalyReleaseProfile,
  anomalyReleaseProfiles,
  evaluateAnomalyReleaseProfile,
  isReleaseSettlement,
  resolveReleaseSkillRef,
} from "@core/anomalyRelease.js"
import { damageModifierAppliesTo, isTeamAnomalyDamageModifier, resolveAnomalyCritForEvent } from "@core/calculator-core.js"
import {
  calculationSkillGroups,
  skillGroupById,
  skillGroupCountLimits,
} from "@core/calculationSkillGroups.js"
import { corePassiveScalingRow } from "@core/corePassiveScaling.js"
import {
  disorderBaseMultiplier,
  disorderElapsedStepSeconds,
  disorderMultiplierScale,
  normalizeDamageScale,
  resolveDamageEventMultiplier,
  resolvePolarizedDisorderSkillRef,
  turbulenceBaseMultiplier,
  turbulenceElapsedStepSeconds,
} from "@core/damageEventMultipliers.js"
import { isLuminescenceSettlement } from "@core/luminescence.js"
import { damageElementForAgent } from "@core/shared-combat.js"
import {
  defaultSkillLevel,
  isSkillMoveUnlockedForCinema,
  normalizeSkillLevel,
  skillMoveMinimumCinemaLevel,
  skillRowValue,
} from "@core/skillMultiplierCandidates.js"
import { resolveLuminescenceParameters } from "@/utils/luminescenceParameters"
import {
  anomalyEffectLabel,
  damageEventKindLabel,
  damageEventNeedsSkillMultiplier,
  damageEventSubjectLabel,
  disorderEffectLabel,
  formatPercent,
  labelOf,
  skillCategoryLabel,
  textOf,
} from "@/utils/format"
import {
  defaultTurbulenceEffectId,
  turbulenceConfigurationWarning,
  turbulenceEffectLabel,
  turbulenceEffectsFor,
  turbulenceSourceOptions,
} from "@/utils/turbulence"
import {
  ATTRIBUTE_EFFECT_BY_ELEMENT,
  DISORDER_EFFECT_BY_ELEMENT,
  type ReleaseContext,
  type SettlementOption,
  aggregateModifierSources,
  conciseSkillRowLabel,
  critOptionsForEvent,
  eventCount,
  eventStunValue,
  explicitNonNegativeMultiplier,
  formatDisorderMultiplier,
  formatDisorderSeconds,
  isDirectSkillEvent,
  normalizeEventCountRange,
  normalizedCountForRange,
  optionLabel,
  releaseTraceNode,
  selectedAnomalyEffectId,
  selectedDisorderEffectId,
  selectedTurbulenceEffectId,
  skillGroupEventCount,
  skillGroupLabel,
  skillRows,
  stripLegacySharpFields,
} from "./calculationConfigHelpers"
import {
  describeReleaseUi,
  supportsLuminescenceForAgent,
} from "./releaseUiDescriptors"

export interface EventBreakdownInput {
  agent: MaybeRefOrGetter<any>
  meta: MaybeRefOrGetter<any>
  skillCatalog: MaybeRefOrGetter<any>
  skillLevels: MaybeRefOrGetter<Record<string, any>>
  cinemaLevel?: MaybeRefOrGetter<number>
  combatEffects?: MaybeRefOrGetter<readonly any[]>
  releaseContext?: MaybeRefOrGetter<ReleaseContext | undefined>
  releaseSnapshotError?: MaybeRefOrGetter<string>
  selectedEventId?: MaybeRefOrGetter<string | null | undefined>
}

export function useEventBreakdown(input: EventBreakdownInput) {
  const agent = computed(() => toValue(input.agent))
  const meta = computed(() => toValue(input.meta))
  const skillCatalog = computed(() => toValue(input.skillCatalog))
  const skillLevels = computed(() => toValue(input.skillLevels) ?? {})
  const cinemaLevel = computed(() => toValue(input.cinemaLevel) ?? 0)
  const combatEffects = computed(() => toValue(input.combatEffects) ?? [])
  const releaseContext = computed(() => toValue(input.releaseContext))
  const releaseSnapshotError = computed(() => toValue(input.releaseSnapshotError) ?? "")
  const selectedEventId = computed(() => toValue(input.selectedEventId) ?? null)

  const isWindAgent = computed(() => hasWindAttribute(agent.value))
  const releaseProfiles = computed(() => anomalyReleaseProfiles(agent.value, cinemaLevel.value))
  const supportsRelease = computed(() => releaseProfiles.value.length > 0)
  const supportsLuminescence = computed(() => supportsLuminescenceForAgent(agent.value))
  const releaseUi = computed(() => describeReleaseUi(agent.value, releaseProfiles.value.length))

  const releaseProfileOptions = computed(() => releaseProfiles.value.map((profile: any) => ({
    label: textOf(profile.name) || profile.id,
    value: profile.id,
  })))

  const anomalySettlementOptions = computed<SettlementOption[]>(() => {
    const options: Array<SettlementOption | null> = [
      { label: "属性异常", value: "attribute" },
      !isWindAgent.value ? { label: "乱流", value: "turbulence" } : null,
      !isWindAgent.value ? { label: "紊乱结算", value: "disorder" } : null,
      { label: "异放", value: "release", disabled: !supportsRelease.value, title: supportsRelease.value ? "" : "暂不支持" },
      supportsLuminescence.value ? { label: "耀变", value: "luminescence" } : null,
    ]
    return options.filter((item): item is SettlementOption => item !== null)
  })

  const skillGroups = computed(() => calculationSkillGroups(agent.value))
  const hasSkillGroups = computed(() => skillGroups.value.length > 0)
  const skillGroupOptions = computed(() => skillGroups.value.map((group: any) => ({
    label: skillGroupLabel(group),
    value: group.id,
  })))

  const anomalyOptions = computed(() => (meta.value?.anomalyEffects ?? [])
    .filter((effect: any) => effect.settlementType === "attribute")
    .map((effect: any) => ({
      label: anomalyEffectLabel(effect.id, meta.value),
      value: effect.id,
    })))

  const disorderOptions = computed(() => (meta.value?.disorderEffects ?? []).map((effect: any) => ({
    label: disorderEffectLabel(effect.id, meta.value),
    value: effect.id,
  })))

  const turbulenceEffects = computed(() => turbulenceEffectsFor(meta.value))
  const turbulenceOptions = computed(() => turbulenceSourceOptions(meta.value))

  const releaseSourceOptions = computed(() => (meta.value?.agents ?? []).map((item: any) => ({
    label: labelOf(item) || item.id,
    value: item.id,
  })))

  const skillCategories = computed(() => skillCatalog.value?.categories ?? [])
  const skillCategoryOptions = computed(() => skillCategories.value
    .filter((category: any) => (category?.moves ?? []).some((move: any) => (
      isSkillMoveUnlockedForCinema(move, cinemaLevel.value) && skillRows(category, move).length > 0
    )))
    .map((category: any) => ({
      label: skillCategoryLabel(category.id, category),
      value: category.id,
    })))

  function resolveSkillMoveForRef(ref: any) {
    if (!ref?.categoryId || !ref?.moveId) return null
    const catalog = skillCatalog.value && (!ref.agentSkillId || skillCatalog.value.id === ref.agentSkillId)
      ? skillCatalog.value
      : (meta.value?.agentSkills ?? []).find((item: any) => item?.id === ref.agentSkillId) ?? skillCatalog.value
    const category = (catalog?.categories ?? []).find((item: any) => item?.id === ref.categoryId)
    return (category?.moves ?? []).find((item: any) => item?.id === ref.moveId) ?? null
  }

  const polarizedDisorderSkillOptions = computed(() => {
    const skill = skillCatalog.value
    if (!skill) return []
    return (skill.categories ?? []).flatMap((category: any) => (category.moves ?? []).flatMap((move: any) => (move.rows ?? [])
      .filter((row: any) => row.kind === "polarizedDisorderMultiplier")
      .map((row: any) => ({
        value: `${category.id}:${move.id}:${row.id}`,
        label: `${textOf(move.name) || move.id} / ${textOf(row.label) || row.id}`,
        ref: { agentSkillId: skill.id, categoryId: category.id, moveId: move.id, rowId: row.id },
      }))))
  })

  function agentLabel(agentId: string) {
    return labelOf((meta.value?.agents ?? []).find((item: any) => item?.id === agentId)) || agentId || "未配置"
  }

  function firstCategoryWithDamageRows() {
    return skillCategories.value.find((category: any) => (category?.moves ?? [])
      .some((move: any) => isSkillMoveUnlockedForCinema(move, cinemaLevel.value) && skillRows(category, move).length))
      ?? skillCategories.value.find((category: any) => (category?.moves ?? [])
        .some((move: any) => skillRows(category, move).length))
  }

  function skillSelection(categoryId?: string, moveId?: string, rowId?: string) {
    const category = skillCategories.value.find((item: any) => item.id === categoryId)
      ?? firstCategoryWithDamageRows()
      ?? null
    const move = (category?.moves ?? []).find((item: any) => item.id === moveId && skillRows(category, item).length)
      ?? (category?.moves ?? []).find((item: any) => isSkillMoveUnlockedForCinema(item, cinemaLevel.value) && skillRows(category, item).length)
      ?? (category?.moves ?? []).find((item: any) => skillRows(category, item).length)
      ?? null
    const row = skillRows(category, move).find((item: any) => item.id === rowId)
      ?? skillRows(category, move)[0]
      ?? null
    if (!skillCatalog.value?.id || !category || !move || !row) {
      return null
    }
    const level = normalizeSkillLevel(
      category,
      move,
      row,
      skillLevels.value?.[category.id] ?? defaultSkillLevel(category, move, row),
    )
    const skillMultiplier = skillRowValue(category, move, row, level)
    if (!Number.isFinite(skillMultiplier)) {
      return null
    }
    const eventCountRange = normalizeEventCountRange(row.eventCountRange)
    return {
      category,
      move,
      row,
      skillMultiplier,
      skillRef: {
        agentSkillId: skillCatalog.value.id,
        categoryId: category.id,
        moveId: move.id,
        rowId: row.id,
        level,
      },
      eventCountRange,
    }
  }

  function selectedSkillSelection(event: any) {
    return skillSelection(event?.skillRef?.categoryId, event?.skillRef?.moveId, event?.skillRef?.rowId)
  }

  function eventWithSkillSelection(event: any) {
    if (!isDirectSkillEvent(event)) {
      return stripLegacySharpFields(event)
    }
    const selection = selectedSkillSelection(event)
    if (!selection) {
      return stripLegacySharpFields(event)
    }
    return stripLegacySharpFields({
      ...event,
      skillMultiplier: selection.skillMultiplier,
      skillRef: selection.skillRef,
      ...(selection.eventCountRange
        ? { count: normalizedCountForRange(event?.count, selection.eventCountRange) }
        : {}),
    })
  }

  function selectedCategory(event: any) {
    return selectedSkillSelection(event)?.category ?? null
  }

  function selectedRow(event: any) {
    return selectedSkillSelection(event)?.row ?? null
  }

  function selectedSkillCategoryLabel(event: any) {
    const category = selectedCategory(event)
    return category ? skillCategoryLabel(category.id, category) : "未配置"
  }

  function selectedSkillGroup(event: any) {
    return skillGroupById(agent.value, event?.skillGroupId)
  }

  function skillGroupChildEvents(group: any) {
    return Array.isArray(group?.events) ? group.events : []
  }

  function skillGroupChildTotalCount(childEvent: any, groupEvent: any) {
    return eventCount(childEvent) * eventCount(groupEvent)
  }

  function skillGroupChildTitle(childEvent: any) {
    const displayEvent = eventWithSkillSelection(childEvent)
    return `${damageEventKindLabel(displayEvent)} · ${damageEventSubjectLabel(displayEvent, meta.value, skillCatalog.value)}`
  }

  function selectedSkillGroupLabel(event: any) {
    return skillGroupLabel(selectedSkillGroup(event))
  }

  function selectedEventCountLimits(event: any) {
    if (event?.kind !== "skillGroup") {
      const range = normalizeEventCountRange(selectedRow(event)?.eventCountRange)
      return range ? { min: range.min, max: range.max, step: 1 } : { min: 0, max: null, step: 1 }
    }
    return { ...skillGroupCountLimits(selectedSkillGroup(event) ?? {}), max: null }
  }

  function effectOptionsForSettlement(settlementType: string) {
    if (settlementType === "disorder") return disorderOptions.value
    if (settlementType === "turbulence") return turbulenceOptions.value
    return anomalyOptions.value
  }

  function isKnownEffect(settlementType: string, effectId: string) {
    const options = effectOptionsForSettlement(settlementType)
    if (settlementType === "turbulence") return Boolean(effectId) && options.some((option: { value: string }) => option.value === effectId)
    return !effectId || !options.length || options.some((option: { value: string }) => String(option.value) === effectId)
  }

  function isKnownDisorderEffect(effectId: string) {
    return isKnownEffect("disorder", effectId)
  }

  function defaultAgentEffectId(settlementType: string) {
    if (settlementType === "turbulence") return defaultTurbulenceEffectId(agent.value)
    const options = effectOptionsForSettlement(settlementType)
    const element = damageElementForAgent(agent.value)
    const fallback = settlementType === "disorder" ? "burn" : "assault"
    const preferred = settlementType === "disorder" && agent.value?.attribute === "frost"
      ? "frost_frozen"
      : settlementType === "disorder"
        ? DISORDER_EFFECT_BY_ELEMENT[element] ?? fallback
        : ATTRIBUTE_EFFECT_BY_ELEMENT[element] ?? fallback
    return options.some((option: { value: string }) => String(option.value) === preferred)
      ? preferred
      : options[0]?.value ?? fallback
  }

  function withSelectedEffectOption(
    options: Array<{ label: string, value: string }>,
    selected: string,
    labelFor: (value: string, meta?: any) => string = anomalyEffectLabel,
  ) {
    if (!selected || options.some(option => String(option.value) === selected)) {
      return options
    }
    return [...options, { label: labelFor(selected, meta.value), value: selected }]
  }

  function anomalyOptionsFor(event: any) {
    return withSelectedEffectOption(anomalyOptions.value, selectedAnomalyEffectId(event))
  }

  function disorderOptionsFor(event: any) {
    return withSelectedEffectOption(disorderOptions.value, selectedDisorderEffectId(event), disorderEffectLabel)
  }

  function selectedAnomalyEffectValue(event: any) {
    const effectId = selectedAnomalyEffectId(event)
    return effectId && isKnownEffect("attribute", effectId) ? effectId : defaultAgentEffectId("attribute")
  }

  function selectedDisorderEffectValue(event: any) {
    const effectId = selectedDisorderEffectId(event)
    return effectId && isKnownEffect("disorder", effectId) ? effectId : defaultAgentEffectId("disorder")
  }

  function selectedAnomalyEffectLabel(event: any) {
    const value = selectedAnomalyEffectValue(event)
    return optionLabel(anomalyOptionsFor(event), value, anomalyEffectLabel(value, meta.value) || "未配置")
  }

  function selectedDisorderEffectLabel(event: any) {
    const value = selectedDisorderEffectValue(event)
    return optionLabel(disorderOptionsFor(event), value, disorderEffectLabel(value, meta.value) || "未配置")
  }

  function selectedTurbulenceEffectValue(event: any) {
    const effectId = selectedTurbulenceEffectId(event)
    return effectId || defaultAgentEffectId("turbulence")
  }

  function selectedTurbulenceEffectLabel(event: any) {
    const value = selectedTurbulenceEffectValue(event)
    return turbulenceEffectLabel(value, meta.value)
  }

  function turbulenceOptionsFor(event: any) {
    return turbulenceSourceOptions(meta.value, selectedTurbulenceEffectValue(event))
  }

  function turbulenceEffectFor(event: any) {
    const id = selectedTurbulenceEffectId(event)
    return turbulenceEffects.value.find((effect: any) => String(effect?.sourceAnomalyEffect ?? effect?.id ?? "") === id)
      ?? turbulenceEffects.value.find((effect: any) => String(effect?.id ?? "") === id)
      ?? null
  }

  function turbulenceElapsedStep(event: any) {
    return turbulenceElapsedStepSeconds(event, { turbulenceEffects: turbulenceEffects.value })
  }

  function turbulenceElapsedPrecision(event: any) {
    const step = turbulenceElapsedStep(event)
    const normalized = Number(step).toFixed(10).replace(/0+$/, "")
    const decimalIndex = normalized.indexOf(".")
    return decimalIndex < 0 ? 0 : normalized.length - decimalIndex - 1
  }

  function turbulencePreview(event: any) {
    const effect = turbulenceEffectFor(event)
    if (!effect) return null
    const modifiers = combatEffects.value.flatMap((combatEffect: any) => combatEffect?.resolvedDamageModifiers ?? [])
      .filter((modifier: any) => damageModifierAppliesTo(modifier, { ...event, damageElement: effect.element }))
    const durationBonus = modifiers
      .filter((modifier: any) => modifier?.kind === "anomalyDurationBonusSeconds")
      .reduce((total: number, modifier: any) => total + Number(modifier?.value ?? 0), 0)
    const baseMultiplierBonus = modifiers
      .filter((modifier: any) => modifier?.kind === "turbulenceBaseMultiplierBonus")
      .reduce((total: number, modifier: any) => total + Number(modifier?.value ?? 0), 0)
    const timing = turbulenceBaseMultiplier(effect, event?.elapsedSeconds, durationBonus)
    return {
      ...timing,
      fixedMultiplier: Number(effect.fixedMultiplier),
      tickMultiplier: Number(effect.tickMultiplier),
      damageScale: normalizeDamageScale(event),
      baseMultiplierBonus,
      currentMultiplier: Math.max(0, timing.baseMultiplier + baseMultiplierBonus) * normalizeDamageScale(event),
    }
  }

  function turbulencePreviewText(event: any) {
    const preview = turbulencePreview(event)
    return preview ? formatPercent(preview.currentMultiplier, 3) : "-"
  }

  function disorderElapsedStep(event: any) {
    return disorderElapsedStepSeconds(event, meta.value)
  }

  function disorderElapsedPrecision(event: any) {
    return Number.isInteger(disorderElapsedStep(event)) ? 0 : 1
  }

  function selectedDisorderEffect(event: any) {
    const effectId = selectedDisorderEffectId(event)
    return (meta.value?.disorderEffects ?? []).find((effect: any) => String(effect?.id ?? "") === effectId) ?? null
  }

  function disorderPreviewEvent(event: any, effect: any) {
    return {
      ...event,
      kind: "anomaly",
      settlementType: "disorder",
      anomalyEffect: effect?.id ?? event?.anomalyEffect,
      previousAnomalyEffect: undefined,
      damageElement: effect?.element ?? event?.damageElement,
    }
  }

  function matchingDisorderModifiers(event: any, effect: any, kind: string) {
    const previewEvent = disorderPreviewEvent(event, effect)
    return combatEffects.value.flatMap((combatEffect: any) => {
      const sourceLabel = labelOf(combatEffect) || combatEffect?.conditionLabel || combatEffect?.key || "局内 Buff"
      return (combatEffect?.resolvedDamageModifiers ?? [])
        .filter((modifier: any) => modifier?.kind === kind && damageModifierAppliesTo(modifier, previewEvent))
        .map((modifier: any) => ({
          sourceLabel,
          value: Number(modifier?.value ?? 0),
        }))
    }).filter((modifier: any) => Number.isFinite(modifier.value) && Math.abs(modifier.value) > 1e-9)
  }

  function disorderEffectShortLabel(effect: any) {
    return disorderEffectLabel(effect?.id, meta.value).replace(/紊乱(?:（.*）)?$/, "") || "异常"
  }

  function resolvedPolarizedAdditionalFor(event: any) {
    if (!event || event.disorderType !== "polarized") {
      return { multiplier: 0, multiplierPct: 0, sourceLabel: "" }
    }
    if (event.additionalProficiencySkillRef && skillCatalog.value) {
      try {
        const resolved = resolvePolarizedDisorderSkillRef(
          { agentSkills: [skillCatalog.value] },
          agent.value,
          event.additionalProficiencySkillRef,
          {
            skillLevelsByCategory: skillLevels.value,
            coreSkillLevel: releaseContext.value?.coreSkillLevel,
          },
        )
        if (resolved) {
          return {
            multiplier: resolved.additionalProficiencyMultiplier,
            multiplierPct: resolved.additionalProficiencyMultiplierPct,
            sourceLabel: `${resolved.additionalProficiencySkillSource.label}（${resolved.additionalProficiencySkillSource.levelLabel}）`,
          }
        }
      } catch {
        // Fall back to explicit percentage if skill ref cannot resolve in draft state.
      }
    }
    const pct = Number(event.additionalProficiencyMultiplierPct ?? 0)
    if (Number.isFinite(pct) && pct > 0) {
      return { multiplier: pct / 100, multiplierPct: pct, sourceLabel: "" }
    }
    return { multiplier: 0, multiplierPct: 0, sourceLabel: "" }
  }

  function disorderBreakdown(event: any) {
    if (!event || (event.kind !== "disorder" && event.settlementType !== "disorder")) {
      return null
    }
    const effect = selectedDisorderEffect(event)
    if (!effect) {
      return null
    }

    const durationModifiers = matchingDisorderModifiers(event, effect, "anomalyDurationBonusSeconds")
    const baseMultiplierModifiers = matchingDisorderModifiers(event, effect, "disorderBaseMultiplierBonus")
    const durationBonus = Math.max(0, durationModifiers.reduce((total: number, modifier: any) => total + modifier.value, 0))
    const baseMultiplierBonus = baseMultiplierModifiers.reduce((total: number, modifier: any) => total + modifier.value, 0)
    const base = disorderBaseMultiplier(effect, event.elapsedSeconds, durationBonus)
    const fixedMultiplier = Math.max(0, Number(effect.fixedMultiplier ?? 4.5))
    const tickMultiplier = Math.max(0, Number(effect.tickMultiplier ?? 0))
    const typeScale = disorderMultiplierScale(event.disorderType, event.polarizedRatioPct)
    const polarizedAdditional = resolvedPolarizedAdditionalFor(event)
    const damageScale = normalizeDamageScale(event)
    const effectiveBaseMultiplier = Math.max(0, base.baseMultiplier + baseMultiplierBonus)
    const typeAdjustedMultiplier = effectiveBaseMultiplier * typeScale
    const durationSources = aggregateModifierSources(durationModifiers)
    const baseMultiplierSources = aggregateModifierSources(baseMultiplierModifiers)
    const effectLabel = disorderEffectShortLabel(effect)

    return {
      ...base,
      fixedMultiplier,
      tickMultiplier,
      typeScale,
      damageScale,
      baseMultiplierBonus,
      effectiveBaseMultiplier,
      typeAdjustedMultiplier,
      currentMultiplier: typeAdjustedMultiplier * damageScale,
      polarizedAdditionalMultiplier: polarizedAdditional.multiplier,
      polarizedAdditionalMultiplierPct: polarizedAdditional.multiplierPct,
      polarizedAdditionalSourceLabel: polarizedAdditional.sourceLabel,
      hasPolarizedAdditional: polarizedAdditional.multiplier > 0,
      durationSources,
      baseMultiplierSources,
      modifierNotes: [
        ...durationSources.map(source => `${source.sourceLabel}：${effectLabel}持续时间 ${source.value >= 0 ? "+" : ""}${formatDisorderSeconds(source.value)} 秒（${formatDisorderSeconds(base.baseDuration)} → ${formatDisorderSeconds(base.duration)} 秒）`),
        ...baseMultiplierSources.map(source => `${source.sourceLabel}：紊乱倍率 ${source.value >= 0 ? "+" : ""}${formatDisorderMultiplier(source.value)}`),
      ],
      hasBaseMultiplierBonus: Math.abs(baseMultiplierBonus) > 1e-9,
      hasTypeScale: Math.abs(typeScale - 1) > 1e-9,
      hasDamageScale: Math.abs(damageScale - 1) > 1e-9,
    }
  }

  function releaseEffect(event: any) {
    const effectId = String(event?.anomalyEffect ?? "")
    return (meta.value?.anomalyEffects ?? []).find((effect: any) => effect?.id === effectId) ?? null
  }

  function releaseModifierValues(event: any, effect: any) {
    const previewEvent = {
      ...event,
      kind: "anomaly",
      settlementType: "release",
      anomalyVariant: "release",
      damageElement: effect?.element ?? event?.damageElement,
    }
    let releaseProficiencyYieldBonus = 0
    let releaseMultiplierBonus = 0
    for (const combatEffect of combatEffects.value) {
      for (const modifier of combatEffect?.resolvedDamageModifiers ?? []) {
        if (!damageModifierAppliesTo(modifier, previewEvent)) continue
        const value = Number(modifier?.value ?? 0)
        if (!Number.isFinite(value)) continue
        if (modifier?.kind === "releaseProficiencyYieldBonus") releaseProficiencyYieldBonus += value
        if (modifier?.kind === "releaseMultiplierBonus") releaseMultiplierBonus += value
      }
    }
    return { releaseProficiencyYieldBonus, releaseMultiplierBonus }
  }

  function releaseSkillMultiplierFor(profile: any, event: any) {
    return resolveReleaseSkillRef(
      { agentSkills: skillCatalog.value ? [skillCatalog.value] : [] },
      agent.value,
      profile?.releaseSkillRef ?? event?.releaseSkillRef,
      { skillLevelsByCategory: skillLevels.value, coreSkillLevel: releaseContext.value?.coreSkillLevel },
    )?.releaseSkillMultiplier
  }

  function releaseBreakdown(event: any) {
    if (!isReleaseSettlement(event)) return null
    const effect = releaseEffect(event)
    const profileId = releaseUi.value.isVelina
      ? event?.releaseSource
      : event?.triggerActorRef?.profileId
    const profile = anomalyReleaseProfile(agent.value, profileId, effect?.element, cinemaLevel.value)
    if (!effect || !profile) return null
    try {
      const releaseModifiers = releaseModifierValues(event, effect)
      const evaluated = evaluateAnomalyReleaseProfile(profile, {
        cinemaLevel: cinemaLevel.value,
        originalBaseMultiplier: Number(effect.baseMultiplier ?? 0),
        trigger: {
          inCombatPanel: releaseContext.value?.inCombatPanel ?? {},
          outOfCombatPanel: releaseContext.value?.outOfCombatPanel ?? {},
        },
        releaseModifiers,
        coreScalingRow: corePassiveScalingRow(agent.value, releaseContext.value?.coreSkillLevel),
        releaseSkillMultiplier: releaseSkillMultiplierFor(profile, event),
        event,
        eventElement: effect.element,
      })
      const conversionSource = releaseTraceNode(evaluated.trace, (trace: any) => trace.whiteBoxRole === "conversionSource")
      const stunnedCondition = releaseTraceNode(evaluated.trace, (trace: any) => trace.kind === "condition")
      const proficiencyYieldModifier = releaseTraceNode(
        evaluated.trace,
        (trace: any) => trace.kind === "releaseModifier" && trace.modifier === "releaseProficiencyYieldBonus",
      )
      const releaseMultiplierModifier = releaseTraceNode(
        evaluated.trace,
        (trace: any) => trace.kind === "releaseModifier" && trace.modifier === "releaseMultiplierBonus",
      )
      return {
        ...evaluated,
        currentMultiplier: evaluated.finalBaseMultiplier * normalizeDamageScale(event),
        effectLabel: anomalyEffectLabel(effect.id, meta.value),
        triggerLabel: labelOf(agent.value),
        sourceLabel: releaseUi.value.isVelina
          ? labelOf(agent.value)
          : agentLabel(event?.anomalySource?.actorRef?.agentId),
        snapshot: event?.anomalySource?.snapshot ?? null,
        conversionSourceLabel: conversionSource?.label ?? "转换数据来源",
        conversionSourceValue: Number(conversionSource?.rawValue ?? conversionSource?.value ?? 0),
        conversionSourceUnit: conversionSource?.unit,
        hasStunnedRatio: Boolean(stunnedCondition),
        stunnedRatio: stunnedCondition ? Number(stunnedCondition.value ?? 1) : 1,
        hasProficiencyYieldModifier: Number(proficiencyYieldModifier?.modifierBonus ?? 0) !== 0,
        proficiencyYieldFactor: Number(proficiencyYieldModifier?.modifierFactor ?? 1),
        hasReleaseMultiplierModifier: Number(releaseMultiplierModifier?.modifierBonus ?? 0) !== 0,
        releaseMultiplierFactor: Number(releaseMultiplierModifier?.modifierFactor ?? 1),
      }
    } catch {
      return null
    }
  }

  function luminescencePreviewEvent(event: any) {
    return {
      ...event,
      kind: "anomaly",
      settlementType: "luminescence",
      triggerActorRef: { agentId: String(agent.value?.id ?? event?.triggerActorRef?.agentId ?? "") },
      damageElement: agent.value?.damageElement ?? agent.value?.attribute,
      anomalyVariant: "normal",
    }
  }

  function luminescenceMultipliersFor(event: any) {
    const previewEvent = luminescencePreviewEvent(event)
    let luminescenceDamageBonus = 0
    let teamAnomalyDamageBonus = 0
    for (const combatEffect of combatEffects.value) {
      for (const modifier of combatEffect?.resolvedDamageModifiers ?? []) {
        if (modifier?.kind !== "anomalyDamageBonus" || !damageModifierAppliesTo(modifier, previewEvent)) continue
        const value = Number(modifier?.value ?? 0)
        if (!Number.isFinite(value)) continue
        luminescenceDamageBonus += value
        if (isTeamAnomalyDamageModifier(modifier)) {
          teamAnomalyDamageBonus += value
        }
      }
    }
    return {
      luminescenceDamageMultiplier: explicitNonNegativeMultiplier(releaseContext.value?.luminescenceDamageMultiplier)
        ?? Math.max(0, 1 + luminescenceDamageBonus),
      teamAnomalyDamageMultiplier: explicitNonNegativeMultiplier(releaseContext.value?.teamAnomalyDamageMultiplier)
        ?? Math.max(0, 1 + teamAnomalyDamageBonus),
    }
  }

  function anomalyCritPreviewEvent(event: any) {
    if (event?.kind !== "anomaly") return null
    const settlementType = event.settlementType ?? "attribute"
    if (!["attribute", "release", "turbulence"].includes(settlementType)) return null
    const effect = settlementType === "turbulence"
      ? turbulenceEffectFor(event)
      : releaseEffect(event)
    const releaseProfile = settlementType === "release"
      ? anomalyReleaseProfile(
          agent.value,
          releaseUi.value.isVelina ? event.releaseSource : event.triggerActorRef?.profileId,
          effect?.element,
          cinemaLevel.value,
        )
      : undefined
    const triggerProfile = settlementType === "release"
      ? anomalyReleaseProfile(agent.value, event.triggerActorRef?.profileId, effect?.element, cinemaLevel.value)
      : undefined
    return {
      ...event,
      kind: "anomaly",
      settlementType,
      damageElement: effect?.element ?? damageElementForAgent(agent.value),
      stunned: eventStunValue(event),
      releaseProfile,
      releaseCoreScalingRow: settlementType === "release" ? corePassiveScalingRow(agent.value, releaseContext.value?.coreSkillLevel) : undefined,
      ...(settlementType === "release" ? {
        cinemaLevel: cinemaLevel.value,
        releaseSkillMultiplier: releaseSkillMultiplierFor(triggerProfile, event),
        releaseAnomalyCritDmgBonus: Number(triggerProfile?.critDmgBonus ?? 0),
      } : {}),
    }
  }

  function anomalyCritModeAvailable(event: any) {
    const preview = anomalyCritPreviewEvent(event)
    if (!preview) return false
    const modifiers = combatEffects.value.flatMap((combatEffect: any) => combatEffect?.resolvedDamageModifiers ?? [])
    return Boolean(resolveAnomalyCritForEvent(
      preview,
      { damageModifiers: modifiers },
      releaseContext.value?.inCombatPanel ?? {},
      releaseContext.value?.outOfCombatPanel ?? releaseContext.value?.inCombatPanel ?? {},
    )?.available)
  }

  function eventMultiplier(event: any) {
    const release = releaseBreakdown(event)
    if (release) return release.currentMultiplier
    const disorder = disorderBreakdown(event)
    if (disorder) return disorder.currentMultiplier
    if (event?.settlementType === "turbulence") {
      return turbulencePreview(event)?.currentMultiplier ?? null
    }
    return resolveDamageEventMultiplier(eventWithSkillSelection(event), meta.value)
  }

  function eventMultiplierText(event: any) {
    const multiplier = eventMultiplier(event)
    return multiplier === null ? "-" : formatPercent(multiplier, 3)
  }

  function conciseDirectSkillLabel(event: any): string {
    const displayEvent = eventWithSkillSelection(event)
    const selection = selectedSkillSelection(displayEvent)
    if (!selection) {
      return damageEventSubjectLabel(displayEvent, meta.value, skillCatalog.value)
    }
    const moveName = labelOf(selection.move)
    const rows = skillRows(selection.category, selection.move)
    if (rows.length <= 1) {
      return moveName
    }
    const segment = conciseSkillRowLabel(selection.row)
    return segment ? `${moveName} · ${segment}` : moveName
  }

  function eventTitle(event: any) {
    if (!event) return "未选择事件"
    if (isLuminescenceSettlement(event)) {
      return "队伍异常评分"
    }
    if (event?.kind === "skillGroup") {
      return `预设组合 · ${skillGroupLabel(selectedSkillGroup(event))}`
    }
    const displayEvent = eventWithSkillSelection(event)
    if (isDirectSkillEvent(displayEvent)) {
      return `${damageEventKindLabel(displayEvent)} · ${conciseDirectSkillLabel(displayEvent)}`
    }
    return `${damageEventKindLabel(displayEvent)} · ${damageEventSubjectLabel(displayEvent, meta.value, skillCatalog.value)}`
  }

  function eventListTitle(event: any) {
    if (!event) return ""
    const displayEvent = eventWithSkillSelection(event)
    if (isDirectSkillEvent(displayEvent)) {
      return conciseDirectSkillLabel(displayEvent)
    }
    if (event.kind === "skillGroup") {
      return skillGroupLabel(selectedSkillGroup(event))
    }
    return eventTitle(event)
  }

  function customEventDetailMeta(event: any): string {
    if (!event) return ""
    if (isLuminescenceSettlement(event)) {
      return `队友初始攻 ${Number(event.teammateAttack ?? 2800).toLocaleString("zh-CN")} · 占比 ${Number(event.luminescenceDamageSharePct ?? 50)}%`
    }
    if (event.kind === "skillGroup") {
      return `预设组合 · ${skillGroupEventCount(selectedSkillGroup(event))} 项`
    }
    if (event.kind === "anomaly" || event.kind === "disorder") {
      if (event.settlementType === "disorder" || event.kind === "disorder") {
        const prefix = event.disorderType === "polarized" ? "极性 · " : ""
        return `${prefix}${formatDisorderSeconds(event.elapsedSeconds ?? 0)}秒`
      }
      if (event.settlementType === "turbulence") {
        return `乱流 · ${formatDisorderSeconds(event.elapsedSeconds ?? 0)}秒`
      }
      if (isReleaseSettlement(event)) {
        if (releaseUi.value.isVelina) {
          return optionLabel(releaseUi.value.velinaSourceOptions, event.releaseSource ?? "broad_vortex", "")
        }
        if (!releaseUi.value.sourceReadOnly && event.anomalySource?.actorRef?.agentId) {
          return `来源 ${agentLabel(event.anomalySource.actorRef.agentId)}`
        }
        return ""
      }
      const parts: string[] = []
      const procCount = Number(event.procCount ?? 1)
      if (procCount > 1) parts.push(`触发 ${procCount} 次`)
      if (event.anomalyVariant === "polarizedAssault") parts.push("极性强击")
      return parts.join(" · ")
    }
    return ""
  }

  function nonDefaultCritTag(event: any): string {
    if (!event) return ""
    if (!(isDirectSkillEvent(event) || anomalyCritModeAvailable(event))) return ""
    const mode = String(event.critMode ?? "expected")
    if (mode === "expected") return ""
    return optionLabel(critOptionsForEvent(event), mode, "")
  }

  function eventCategoryCellLabel(event: any): string {
    if (isLuminescenceSettlement(event)) return "耀变"
    if (event?.kind === "skillGroup") return "预设组合"
    if (isDirectSkillEvent(event)) {
      return selectedSkillCategoryLabel(event)
    }
    return damageEventKindLabel(event)
  }

  function eventCritCellLabel(event: any): string {
    if (isDirectSkillEvent(event) || anomalyCritModeAvailable(event)) {
      return optionLabel(critOptionsForEvent(event), event?.critMode ?? "expected")
    }
    return "—"
  }

  function buildupContributorsText(event: any): string {
    if (!Array.isArray(event?.buildupContributors) || !event.buildupContributors.length) return ""
    return event.buildupContributors
      .map((item: any) => `${damageEventSubjectLabel({ kind: "direct", skillRef: item.skillRef }, meta.value, skillCatalog.value)} ${Math.round(Number(item.share ?? 0) * 1000) / 10}%`)
      .join(" / ")
  }

  function warningsForEvent(event: any): string[] {
    if (!event) {
      return ["请选择一个事件"]
    }
    const warnings: string[] = []
    const countLimits = selectedEventCountLimits(event)
    if (!isLuminescenceSettlement(event) && (!Number.isFinite(Number(event.count)) || (countLimits.min > 0 && Number(event.count) < countLimits.min) || (countLimits.min === 0 && Number(event.count) < 0))) {
      warnings.push("次数无效")
    } else if (!isLuminescenceSettlement(event) && countLimits.min > 0 && Number(event.count) <= 0) {
      warnings.push("次数需要大于 0")
    }
    if (!isLuminescenceSettlement(event) && Number.isFinite(Number(event.count))
      && (Number(event.count) < countLimits.min
        || (countLimits.max !== null && Number(event.count) > countLimits.max))) {
      warnings.push(`次数范围应为 ${countLimits.min}-${countLimits.max ?? "不限"}`)
    }
    if (event.kind === "skillGroup") {
      const group = selectedSkillGroup(event)
      if (!event.skillGroupId) {
        warnings.push("预设组合事件需要选择组合")
      } else if (!group) {
        warnings.push("预设组合不存在")
      } else {
        const lockedLevels = [...new Set<number>(
          (Array.isArray(group.events) ? group.events : [])
            .map((child: any) => {
              const move = resolveSkillMoveForRef(child?.skillRef)
              return move && !isSkillMoveUnlockedForCinema(move, cinemaLevel.value)
                ? skillMoveMinimumCinemaLevel(move)
                : 0
            })
            .filter((level: number) => level > 0),
        )].sort((a, b) => a - b)
        if (lockedLevels.length === 1) {
          warnings.push(`该组合包含需 ${lockedLevels[0]} 影及以上解锁的招式，当前影画不计伤害`)
        } else if (lockedLevels.length > 1) {
          warnings.push(`该组合包含需 ${lockedLevels.join("、")} 影解锁的招式，当前影画不计伤害`)
        }
      }
      return warnings
    }
    if (isDirectSkillEvent(event) && event.skillRef) {
      const move = resolveSkillMoveForRef(event.skillRef)
      if (move && !isSkillMoveUnlockedForCinema(move, cinemaLevel.value)) {
        warnings.push(`该招式需 ${skillMoveMinimumCinemaLevel(move)} 影及以上解锁，当前影画不计伤害`)
      }
    }
    if (damageEventNeedsSkillMultiplier(event, meta.value, skillCatalog.value)) {
      warnings.push("技能伤害事件需要技能倍率")
    }
    if (isReleaseSettlement(event)) {
      if (!supportsRelease.value) warnings.push("当前角色暂不支持异放")
      if (releaseUi.value.isVelina) {
        if (!event.releaseSource) warnings.push("异放来源未配置")
        else if (!releaseProfiles.value.some((profile: any) => profile?.id === event.releaseSource)) warnings.push("异放来源不存在")
        if (event.anomalyEffect !== "wind_corrosion") warnings.push("维琳娜异放原异常必须是风化")
      } else {
        if (event.triggerActorRef?.agentId !== agent.value?.id) warnings.push("异放触发者必须是当前角色")
        if (!event.triggerActorRef?.profileId) warnings.push("异放倍率方案未配置")
        if (!event.anomalySource?.actorRef?.agentId) warnings.push("原异常施加者未配置")
      }
      const snapshotError = releaseSnapshotError.value
      const activeId = selectedEventId.value
      if (snapshotError && (!activeId || event.id === activeId)) {
        warnings.push(snapshotError)
      }
    }
    if (isLuminescenceSettlement(event)) {
      if (event.triggerActorRef?.agentId !== agent.value?.id) warnings.push("耀变触发者必须是当前角色")
      warnings.push(...resolveLuminescenceParameters(event).errors)
    }
    if (event.kind === "anomaly" && !["disorder", "turbulence"].includes(event.settlementType) && !isLuminescenceSettlement(event)) {
      if (!event.anomalyEffect) {
        warnings.push("属性异常事件需要选择异常类型")
      } else if (!isKnownEffect("attribute", selectedAnomalyEffectId(event))) {
        warnings.push("属性异常事件需要选择有效的异常类型")
      }
    }
    if (event.kind === "anomaly" && event.settlementType === "turbulence") {
      if (isWindAgent.value) warnings.push("风属性角色不能配置乱流事件")
      const warning = turbulenceConfigurationWarning(event, meta.value)
      if (warning) warnings.push(warning)
      if (!Number.isFinite(Number(event.elapsedSeconds)) || Number(event.elapsedSeconds) < 0) warnings.push("乱流已流逝时间无效")
    }
    const disorderEffectId = selectedDisorderEffectId(event)
    if ((event.kind === "disorder" || event.settlementType === "disorder") && !disorderEffectId) {
      warnings.push("紊乱事件需要选择原异常")
    } else if ((event.kind === "disorder" || event.settlementType === "disorder") && !isKnownDisorderEffect(disorderEffectId)) {
      warnings.push("紊乱事件需要选择有效的原异常")
    }
    return warnings
  }

  return {
    isWindAgent,
    releaseProfiles,
    supportsRelease,
    supportsLuminescence,
    releaseUi,
    releaseProfileOptions,
    anomalySettlementOptions,
    skillGroups,
    hasSkillGroups,
    skillGroupOptions,
    anomalyOptions,
    disorderOptions,
    turbulenceEffects,
    turbulenceOptions,
    releaseSourceOptions,
    skillCategories,
    skillCategoryOptions,
    polarizedDisorderSkillOptions,
    agentLabel,
    skillSelection,
    selectedSkillSelection,
    eventWithSkillSelection,
    selectedCategory,
    selectedRow,
    selectedSkillCategoryLabel,
    selectedSkillGroup,
    skillGroupChildEvents,
    skillGroupChildTotalCount,
    skillGroupChildTitle,
    selectedSkillGroupLabel,
    selectedEventCountLimits,
    isKnownEffect,
    isKnownDisorderEffect,
    defaultAgentEffectId,
    anomalyOptionsFor,
    disorderOptionsFor,
    turbulenceOptionsFor,
    selectedAnomalyEffectValue,
    selectedDisorderEffectValue,
    selectedAnomalyEffectLabel,
    selectedDisorderEffectLabel,
    selectedTurbulenceEffectValue,
    selectedTurbulenceEffectLabel,
    turbulenceEffectFor,
    turbulenceElapsedStep,
    turbulenceElapsedPrecision,
    turbulencePreview,
    turbulencePreviewText,
    disorderElapsedStep,
    disorderElapsedPrecision,
    disorderBreakdown,
    releaseBreakdown,
    luminescenceMultipliersFor,
    anomalyCritModeAvailable,
    eventMultiplier,
    eventMultiplierText,
    eventTitle,
    eventListTitle,
    customEventDetailMeta,
    nonDefaultCritTag,
    eventCategoryCellLabel,
    eventCritCellLabel,
    buildupContributorsText,
    warningsForEvent,
  }
}

export type EventBreakdownApi = ReturnType<typeof useEventBreakdown>
