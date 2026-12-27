import { anomalyReleaseProfile, evaluateAnomalyReleaseProfile, isReleaseSettlement, resolveReleaseSkillRef } from "./anomalyRelease.js"
import { corePassiveScalingRow } from "./corePassiveScaling.js"
import {
    defaultSkillLevel,
    isCoreSkillLevelScale,
    isValidSkillLevel,
    skillLevelLabel,
    skillRowValue,
} from "./skillMultiplierCandidates.js"
import { skillTagsForMove, skillTypeForMove } from "./skillTargets.js"

const DEFAULT_ELAPSED_STEP_SECONDS = 0.5

function finiteNonNegative(value, fallback = 0) {
    const numeric = Number(value)
    return Number.isFinite(numeric) ? Math.max(0, numeric) : fallback
}

function positiveFinite(value, fallback) {
    const numeric = Number(value)
    return Number.isFinite(numeric) && numeric > 0 ? numeric : fallback
}

function decimalPlaces(value) {
    const normalized = Number(value).toFixed(10).replace(/0+$/, "")
    const decimalIndex = normalized.indexOf(".")
    return decimalIndex < 0 ? 0 : normalized.length - decimalIndex - 1
}

function effectCollection(catalog = {}, settlementType) {
    const directKey = settlementType === "disorder"
        ? "disorderEffects"
        : settlementType === "turbulence" ? "turbulenceEffects" : "anomalyEffects"
    const direct = catalog?.[directKey]
    if (Array.isArray(direct)) {
        return direct
    }
    if (Array.isArray(direct?.effects)) {
        return direct.effects.filter(effect => (effect?.settlementType ?? "attribute") === settlementType)
    }
    if (Array.isArray(catalog?.anomalyEffects?.effects)) {
        return catalog.anomalyEffects.effects.filter(effect => (effect?.settlementType ?? "attribute") === settlementType)
    }
    if (Array.isArray(catalog?.effects)) {
        return catalog.effects.filter(effect => (effect?.settlementType ?? "attribute") === settlementType)
    }
    return []
}

function effectById(catalog, settlementType, effectId) {
    const key = String(effectId ?? "").trim()
    const mapKey = settlementType === "disorder"
        ? "disorderEffectsMap"
        : settlementType === "turbulence" ? "turbulenceEffectsMap" : "anomalyEffectsMap"
    return (typeof catalog?.[mapKey]?.get === "function" ? catalog[mapKey].get(key) : null)
        ?? effectCollection(catalog, settlementType).find(effect => String(effect?.id ?? "") === key)
        ?? null
}

export function turbulenceElapsedStepSeconds(event = {}, catalog = {}) {
    const effect = effectById(catalog, "turbulence", event.anomalyEffect ?? event.baseAnomalyEffect)
    return positiveFinite(effect?.tickIntervalSeconds, DEFAULT_ELAPSED_STEP_SECONDS)
}

export function disorderElapsedStepSeconds(event = {}, catalog = {}) {
    const effect = effectById(catalog, "disorder", event.anomalyEffect ?? event.previousAnomalyEffect)
    return positiveFinite(effect?.tickIntervalSeconds, DEFAULT_ELAPSED_STEP_SECONDS)
}

export function normalizeElapsedSeconds(
    value,
    durationSeconds = Number.POSITIVE_INFINITY,
    stepSeconds = DEFAULT_ELAPSED_STEP_SECONDS,
) {
    const numeric = finiteNonNegative(value, 0)
    const duration = Number(durationSeconds)
    const step = positiveFinite(stepSeconds, DEFAULT_ELAPSED_STEP_SECONDS)
    const maxStep = Number.isFinite(duration)
        ? Math.max(0, Math.floor((Math.max(0, duration) + 1e-9) / step) * step)
        : Number.POSITIVE_INFINITY
    const snapped = Math.round(numeric / step) * step
    return Number(Math.min(snapped, maxStep).toFixed(decimalPlaces(step)))
}

export function normalizeDamageScale(event = {}) {
    if (event.damageRatioPct === undefined && Number.isFinite(Number(event.damageScale))) {
        return finiteNonNegative(event.damageScale, 1)
    }
    const damageRatioPct = Number(event.damageRatioPct ?? 100)
    return Number.isFinite(damageRatioPct) ? Math.max(0, damageRatioPct) / 100 : 1
}

export function disorderBaseMultiplier(effect = {}, elapsedSeconds, durationBonusSeconds = 0) {
    const baseDuration = finiteNonNegative(effect.defaultDurationSeconds ?? 10, 10)
    const durationBonus = finiteNonNegative(durationBonusSeconds, 0)
    const duration = baseDuration + durationBonus
    const interval = positiveFinite(effect.tickIntervalSeconds, DEFAULT_ELAPSED_STEP_SECONDS)
    const elapsed = normalizeElapsedSeconds(elapsedSeconds, duration, interval)
    const remaining = Math.max(0, duration - elapsed)
    const tickCount = Math.floor((remaining + 1e-9) / interval)
    return {
        baseDuration,
        durationBonus,
        duration,
        elapsed,
        remaining,
        tickIntervalSeconds: interval,
        tickCount,
        baseMultiplier: finiteNonNegative(effect.fixedMultiplier ?? 4.5, 4.5)
            + tickCount * finiteNonNegative(effect.tickMultiplier, 0),
    }
}

export function turbulenceBaseMultiplier(effect = {}, elapsedSeconds, durationBonusSeconds = 0) {
    const baseDuration = finiteNonNegative(effect.defaultDurationSeconds ?? 10, 10)
    const durationBonus = finiteNonNegative(durationBonusSeconds, 0)
    const duration = baseDuration + durationBonus
    const interval = positiveFinite(effect.tickIntervalSeconds, DEFAULT_ELAPSED_STEP_SECONDS)
    const elapsed = normalizeElapsedSeconds(elapsedSeconds, duration, interval)
    const remaining = Math.max(0, duration - elapsed)
    const tickCount = Math.floor((remaining + 1e-9) / interval)
    return {
        baseDuration,
        durationBonus,
        duration,
        elapsed,
        remaining,
        tickIntervalSeconds: interval,
        tickCount,
        baseMultiplier: finiteNonNegative(effect.fixedMultiplier ?? 0, 0)
            + tickCount * finiteNonNegative(effect.tickMultiplier, 0),
    }
}

export function disorderMultiplierScale(type, polarizedRatioPct = undefined) {
    if (type !== "polarized") return 1
    if (polarizedRatioPct !== undefined && polarizedRatioPct !== null && polarizedRatioPct !== "") {
        const numeric = Number(polarizedRatioPct)
        if (Number.isFinite(numeric) && numeric > 0) {
            return numeric / 100
        }
    }
    return 0.25
}

function localizedSkillText(value, fallback = "") {
    if (typeof value === "string") return value
    if (value && typeof value === "object") {
        return String(value.zhCN ?? value.en ?? fallback)
    }
    return String(fallback ?? "")
}

export function resolvePolarizedDisorderSkillRef(catalog = {}, agent = {}, skillRef = null, options = {}) {
    if (!skillRef || typeof skillRef !== "object") return null
    const agentSkillId = String(skillRef.agentSkillId ?? "").trim()
    const skillSets = Array.isArray(catalog?.agentSkills)
        ? catalog.agentSkills
        : catalog?.agentSkills?.agentSkills ?? []
    const skillSet = (typeof catalog?.agentSkillsMap?.get === "function" ? catalog.agentSkillsMap.get(agentSkillId) : null)
        ?? skillSets.find(item => item?.id === agentSkillId)
    if (!skillSet || (agent?.id && skillSet.agentId !== agent.id)) {
        throw new Error(`Unknown polarized disorder skill catalog: ${agentSkillId || agent?.id || ""}`)
    }
    const categoryId = String(skillRef.categoryId ?? "").trim()
    const moveId = String(skillRef.moveId ?? "").trim()
    const rowId = String(skillRef.rowId ?? "").trim()
    const category = (skillSet.categories ?? []).find(item => item?.id === categoryId)
    const move = category?.moves?.find(item => item?.id === moveId)
    const row = move?.rows?.find(item => item?.id === rowId)
    if (!category || !move || !row || row.kind !== "polarizedDisorderMultiplier") {
        throw new Error(`Unknown polarized disorder skill multiplier row: ${skillSet.id}.${categoryId}.${moveId}.${rowId}`)
    }
    const defaultLevel = defaultSkillLevel(category, move, row)
    const rawRequestedLevel = (isCoreSkillLevelScale(category) ? options.coreSkillLevel : options.skillLevelsByCategory?.[categoryId])
        ?? skillRef.level
        ?? defaultLevel
    const requestedLevel = isCoreSkillLevelScale(category)
        ? (String(rawRequestedLevel ?? "").trim() === "" || rawRequestedLevel === "none" ? "0" : String(rawRequestedLevel).trim())
        : Number(rawRequestedLevel)
    if (!isValidSkillLevel(category, move, row, requestedLevel)) {
        throw new Error(`Polarized disorder skill level out of range for ${skillSet.id}.${categoryId}.${moveId}.${rowId}: ${rawRequestedLevel}`)
    }
    const rawValue = skillRowValue(category, move, row, requestedLevel)
    if (!Number.isFinite(rawValue) || rawValue < 0) {
        throw new Error(`Missing polarized disorder multiplier for ${skillSet.id}.${categoryId}.${moveId}.${rowId}`)
    }
    return {
        additionalProficiencySkillRef: {
            agentSkillId: skillSet.id,
            categoryId,
            moveId,
            rowId,
            level: requestedLevel,
        },
        additionalProficiencyMultiplierPct: rawValue,
        additionalProficiencyMultiplier: rawValue / 100,
        additionalProficiencySkillSource: {
            agentSkillId: skillSet.id,
            categoryId,
            moveId,
            rowId,
            skillType: skillTypeForMove(category, move),
            skillTags: skillTagsForMove(move),
            level: requestedLevel,
            levelLabel: skillLevelLabel(category, requestedLevel),
            label: [
                localizedSkillText(category.name, category.id),
                localizedSkillText(move.name, move.id),
                localizedSkillText(row.label, row.id),
            ].join(" / "),
            value: rawValue,
        },
    }
}

export function resolveDamageEventMultiplier(event = {}, catalog = {}, releaseContext = {}) {
    if (!event || event.kind === "skillGroup") {
        return null
    }

    const damageScale = normalizeDamageScale(event)
    if (event.kind === "direct" || event.kind === "sheer" || event.kind === "sharp") {
        const skillMultiplierPct = Number(event.skillMultiplier)
        const multiplier = event.kind === "sharp" && event.normalized === true
            ? skillMultiplierPct
            : skillMultiplierPct / 100
        return Number.isFinite(multiplier)
            ? Math.max(0, multiplier) * damageScale
            : null
    }

    const isDisorder = event.kind === "disorder" || event.settlementType === "disorder"
    const effectId = event.anomalyEffect ?? event.previousAnomalyEffect
    const isTurbulence = event.settlementType === "turbulence" || event.anomalyVariant === "turbulence"
    const effect = effectById(catalog, isDisorder ? "disorder" : isTurbulence ? "turbulence" : "attribute", effectId)
    if (!effect) {
        return null
    }

    if (isDisorder) {
        const disorder = disorderBaseMultiplier(effect, event.elapsedSeconds)
        return disorder.baseMultiplier * disorderMultiplierScale(event.disorderType, event.polarizedRatioPct) * damageScale
    }

    if (isTurbulence) {
        const turbulence = turbulenceBaseMultiplier(effect, event.elapsedSeconds, event.durationBonusSeconds)
        return turbulence.baseMultiplier * damageScale
    }

    if (isReleaseSettlement(event)) {
        const agent = releaseContext.agent
            ?? (catalog?.agents ?? []).find(item => item?.id === event.triggerActorRef?.agentId)
        const profile = event.releaseProfile
            ?? anomalyReleaseProfile(agent, event.triggerActorRef?.profileId, effect.element, releaseContext.cinemaLevel ?? event.cinemaLevel ?? 0)
        if (!profile) return null
        const skill = resolveReleaseSkillRef(catalog, agent, profile.releaseSkillRef ?? event.releaseSkillRef, releaseContext)
        return evaluateAnomalyReleaseProfile(profile, {
            cinemaLevel: releaseContext.cinemaLevel ?? event.cinemaLevel ?? 0,
            originalBaseMultiplier: finiteNonNegative(effect.baseMultiplier, 0),
            trigger: {
                inCombatPanel: releaseContext.inCombatPanel ?? {},
                outOfCombatPanel: releaseContext.outOfCombatPanel ?? {},
            },
            releaseModifiers: releaseContext.releaseModifiers ?? {},
            coreScalingRow: event.releaseCoreScalingRow ?? corePassiveScalingRow(agent, releaseContext.coreSkillLevel),
            releaseSkillMultiplier: skill?.releaseSkillMultiplier ?? event.releaseSkillMultiplier,
            event,
            eventElement: effect.element,
        }).finalBaseMultiplier * damageScale
    }

    const procCountValue = Number(event.procCount ?? effect.defaultProcCount ?? 1)
    const procCount = Number.isFinite(procCountValue) ? Math.max(0, procCountValue) : 1
    return finiteNonNegative(effect.baseMultiplier, 0) * procCount * damageScale
}

export function disorderDurationSeconds(event = {}, catalog = {}, durationBonusSeconds = 0) {
    const effect = effectById(catalog, "disorder", event.anomalyEffect ?? event.previousAnomalyEffect)
    return effect
        ? finiteNonNegative(effect.defaultDurationSeconds ?? 10, 10) + finiteNonNegative(durationBonusSeconds, 0)
        : Number.POSITIVE_INFINITY
}
