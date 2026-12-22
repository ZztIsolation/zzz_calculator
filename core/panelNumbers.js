import { normalizeSharpCritMode } from "./sharpDamage.js"

export const SHEER_FORCE_ATK_RATIO = 0.3
export const SHEER_FORCE_HP_RATIO = 0.1

export const PANEL_STAT_ROUNDING_EPSILON = 1e-9

export function ceilPanelStatInteger(value) {
    const numeric = Number(value ?? 0)
    if (!Number.isFinite(numeric) || numeric <= 0) {
        return 0
    }
    return Math.ceil(numeric - PANEL_STAT_ROUNDING_EPSILON)
}

export function floorPanelStatInteger(value) {
    const numeric = Number(value ?? 0)
    if (!Number.isFinite(numeric) || numeric <= 0) {
        return 0
    }
    return Math.floor(numeric + PANEL_STAT_ROUNDING_EPSILON)
}

export function isExplicitFiniteNumber(value) {
    return value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value))
}

export function ceilDamageDisplayInteger(value) {
    if (!isExplicitFiniteNumber(value)) {
        return null
    }
    const numeric = Number(value)
    if (numeric <= 0) {
        return 0
    }
    return Math.ceil(numeric - PANEL_STAT_ROUNDING_EPSILON)
}

function isDeterministicCritMode(mode) {
    return mode === "crit"
        || mode === "nonCrit"
        || mode === "sharpCrit"
        || mode === "lacerationCrit"
}

function roundedHpContribution(hp) {
    return Math.floor(hp * SHEER_FORCE_HP_RATIO + PANEL_STAT_ROUNDING_EPSILON)
}

function roundedAtkContribution(atk) {
    return Math.floor(atk * SHEER_FORCE_ATK_RATIO + PANEL_STAT_ROUNDING_EPSILON)
}

export function outOfCombatSheerForceFromRoundedValues(outHp, outAtk, outSheerForceFlat = 0) {
    const hpContribution = roundedHpContribution(outHp)
    const atkContribution = roundedAtkContribution(outAtk)
    return Math.max(0, hpContribution + atkContribution + Number(outSheerForceFlat ?? 0))
}

export function inCombatSheerForceFromDeltas(outSheerForce, inCombatHpDelta = 0, inCombatAtkDelta = 0, inCombatSheerForceFlat = 0) {
    return Math.max(
        0,
        Number(outSheerForce ?? 0)
            + Number(inCombatHpDelta ?? 0) * SHEER_FORCE_HP_RATIO
            + Number(inCombatAtkDelta ?? 0) * SHEER_FORCE_ATK_RATIO
            + Number(inCombatSheerForceFlat ?? 0),
    )
}

export function sheerForceBreakdown({
    outHp,
    outAtk,
    rawOutHp = outHp,
    rawOutAtk = outAtk,
    outSheerForceFlat = 0,
    outSheerForce = null,
    inHp = outHp,
    inAtk = outAtk,
    inSheerForceFlat = outSheerForceFlat,
} = {}) {
    const roundedOutHp = ceilPanelStatInteger(outHp)
    const roundedOutAtk = floorPanelStatInteger(outAtk)
    const outFlat = Number(outSheerForceFlat ?? 0)
    const outHpContribution = roundedHpContribution(roundedOutHp)
    const outAtkContribution = roundedAtkContribution(roundedOutAtk)
    const resolvedOutSheerForce = isExplicitFiniteNumber(outSheerForce)
        ? Number(outSheerForce)
        : Math.max(0, outHpContribution + outAtkContribution + outFlat)
    const resolvedInHp = Number(inHp ?? roundedOutHp)
    const resolvedInAtk = Number(inAtk ?? roundedOutAtk)
    const inCombatHpDelta = resolvedInHp - roundedOutHp
    const inCombatAtkDelta = resolvedInAtk - roundedOutAtk
    const inCombatSheerForceFlat = Number(inSheerForceFlat ?? outFlat) - outFlat
    const inCombatHpContribution = inCombatHpDelta * SHEER_FORCE_HP_RATIO
    const inCombatAtkContribution = inCombatAtkDelta * SHEER_FORCE_ATK_RATIO
    const total = inCombatSheerForceFromDeltas(
        resolvedOutSheerForce,
        inCombatHpDelta,
        inCombatAtkDelta,
        inCombatSheerForceFlat,
    )
    return {
        rawOutHp: Number(rawOutHp ?? roundedOutHp),
        rawOutAtk: Number(rawOutAtk ?? roundedOutAtk),
        outHp: roundedOutHp,
        outAtk: roundedOutAtk,
        outHpContribution,
        outAtkContribution,
        outSheerForceFlat: outFlat,
        outSheerForce: resolvedOutSheerForce,
        inHp: resolvedInHp,
        inAtk: resolvedInAtk,
        inCombatHpDelta,
        inCombatAtkDelta,
        inCombatHpContribution,
        inCombatAtkContribution,
        inCombatSheerForceFlat,
        totalSheerForceFlat: Number(inSheerForceFlat ?? outFlat),
        total,
    }
}

export function attachDeterministicDamageDisplay(eventResult) {
    if (!eventResult || typeof eventResult !== "object") return eventResult
    const kind = eventResult.kind
    const isOrdinaryCrittable = kind === "direct" || kind === "sheer" || kind === "sharp"
    const isAnomalyCrittable = kind === "anomaly" && eventResult.critInfo?.available === true
    if (!isOrdinaryCrittable && !isAnomalyCrittable) {
        return eventResult
    }
    const count = Number(eventResult.count ?? 1)
    const isSingleOccurrence = Number.isFinite(count) && Math.abs(count - 1) <= PANEL_STAT_ROUNDING_EPSILON
    let damageVariants = eventResult.damageVariants
    if (damageVariants && typeof damageVariants === "object") {
        damageVariants = Object.fromEntries(
            Object.entries(damageVariants).map(([mode, variant]) => {
                if (!variant || !isDeterministicCritMode(mode) || !Number.isFinite(Number(variant.singleDamage))) {
                    return [mode, variant]
                }
                const displaySingleDamage = ceilDamageDisplayInteger(variant.singleDamage)
                return [
                    mode,
                    {
                        ...variant,
                        displaySingleDamage,
                        ...(isSingleOccurrence ? { displayDamage: displaySingleDamage } : {}),
                    },
                ]
            }),
        )
    }
    const activeMode = kind === "sharp"
        ? normalizeSharpCritMode(eventResult.input?.critMode)
        : isAnomalyCrittable
            ? String(eventResult.critInfo?.effectiveMode ?? eventResult.input?.critMode ?? "expected")
            : String(eventResult.input?.critMode ?? "expected")
    const isDeterministicActive = isDeterministicCritMode(activeMode) && Number.isFinite(Number(eventResult.singleDamage))
    const displaySingleDamage = isDeterministicActive ? ceilDamageDisplayInteger(eventResult.singleDamage) : null
    const displayDamage = isDeterministicActive && isSingleOccurrence ? displaySingleDamage : null
    return {
        ...eventResult,
        ...(damageVariants ? { damageVariants } : {}),
        ...(displaySingleDamage !== null ? { displaySingleDamage } : {}),
        ...(displayDamage !== null ? { displayDamage } : {}),
    }
}
