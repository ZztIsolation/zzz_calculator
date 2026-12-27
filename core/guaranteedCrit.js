// Targeted guaranteed-CRIT state evaluation with same-state CRIT DMG window overlap.
// Only applies to rules explicitly marked with `guaranteedCrit: true` on skill-targeted `critRate`.
// Never guesses guaranteed CRIT from `+100` critRate or hardcodes any agent/rule ID.

export const GUARANTEED_CRIT_MODIFIER_KIND = "guaranteedCritState"

function clampUnit(value) {
    const numeric = Number(value ?? 0)
    if (!Number.isFinite(numeric)) return 0
    return Math.max(0, Math.min(1, numeric))
}

export function isGuaranteedCritRule(rule = {}) {
    return rule?.guaranteedCrit === true
        && String(rule?.stat ?? "") === "critRate"
        && rule?.target?.kind === "skill"
}

export function guaranteedCritPairedEffectIds(rule = {}) {
    if (!isGuaranteedCritRule(rule) || !Array.isArray(rule.pairedCritDmgEffectIds)) {
        return []
    }
    const ownId = String(rule.id ?? "").trim()
    return [...new Set(
        rule.pairedCritDmgEffectIds
            .map(id => String(id ?? "").trim())
            .filter(id => Boolean(id) && id !== ownId),
    )]
}

/**
 * Evaluates direct/sheer CRIT multiplier with optional targeted guaranteed-CRIT states.
 *
 * For a single guaranteed-CRIT state with coverage p in [0, 1] and base CRIT rate r in [0, 1]
 * (global panel CRIT rate + ordinary targeted CRIT rate, clamped to [0, 1]):
 *   effectiveCritRate = r + p * (1 - r)
 *
 * For each paired same-state CRIT DMG rule with coverage q in [0, 1] and full-window value B
 * (where q * B is already included in totalCritDmg = panelCritDmg + targetedCritDmg):
 *   overlap m = min(p, q)
 *   E[critMult] = 1 + effectiveCritRate * totalCritDmg + (m - p * q) * (1 - r) * B
 *
 * Explicit `crit` (1 + totalCritDmg) and `nonCrit` (1) modes remain unchanged.
 */
export function evaluateDirectCrit({
    panelCritRate = 0,
    ordinaryTargetedCritRate = 0,
    panelCritDmg = 0,
    targetedCritDmg = 0,
    mode = "expected",
    guaranteedCritStates = null,
} = {}) {
    const baseCritRate = clampUnit(clampUnit(panelCritRate) + Number(ordinaryTargetedCritRate ?? 0))
    const totalCritDmg = Number(panelCritDmg ?? 0) + Number(targetedCritDmg ?? 0)

    let activeCount = 0
    if (Array.isArray(guaranteedCritStates) && guaranteedCritStates.length > 0) {
        for (let i = 0; i < guaranteedCritStates.length; i += 1) {
            if (clampUnit(guaranteedCritStates[i]?.coverage) > 0) {
                activeCount += 1
            }
        }
    }

    if (activeCount === 0) {
        const critMultiplier = mode === "crit"
            ? 1 + totalCritDmg
            : mode === "nonCrit"
                ? 1
                : baseCritRate * (1 + totalCritDmg) + (1 - baseCritRate)
        return {
            baseCritRate,
            guaranteedCritCoverage: 0,
            effectiveCritRate: baseCritRate,
            totalCritDmg,
            overlapCritDmgContribution: 0,
            critMultiplier,
        }
    }

    const activeStates = activeCount === guaranteedCritStates.length
        ? guaranteedCritStates
        : guaranteedCritStates.filter(state => clampUnit(state?.coverage) > 0)

    let missAllGuaranteed = 1
    for (let i = 0; i < activeStates.length; i += 1) {
        missAllGuaranteed *= 1 - clampUnit(activeStates[i].coverage)
    }
    const guaranteedCritCoverage = clampUnit(1 - missAllGuaranteed)
    const effectiveCritRate = clampUnit(baseCritRate + guaranteedCritCoverage * (1 - baseCritRate))

    let overlapCritDmgContribution = 0
    if (baseCritRate < 1) {
        const oneMinusBase = 1 - baseCritRate
        for (let i = 0; i < activeStates.length; i += 1) {
            const state = activeStates[i]
            const p = clampUnit(state.coverage)
            const pairs = state.pairedCritDmgEntries
            if (!Array.isArray(pairs) || pairs.length === 0) continue
            let otherMiss = 1
            for (let j = 0; j < activeStates.length; j += 1) {
                if (j === i) continue
                otherMiss *= 1 - clampUnit(activeStates[j].coverage)
            }
            if (otherMiss <= 0) continue
            for (let k = 0; k < pairs.length; k += 1) {
                const pair = pairs[k]
                const q = clampUnit(pair?.coverage)
                const bonus = Number(pair?.value ?? 0)
                if (!Number.isFinite(bonus) || bonus === 0 || q <= 0) continue
                const overlap = Math.min(p, q)
                // bonus = q * B already, so only the fraction overlapping more than
                // independent windows needs a correction.
                const covariance = overlap / q - p
                if (covariance !== 0) {
                    overlapCritDmgContribution += covariance * oneMinusBase * otherMiss * bonus
                }
            }
        }
    }

    const critMultiplier = mode === "crit"
        ? 1 + totalCritDmg
        : mode === "nonCrit"
            ? 1
            : 1 + effectiveCritRate * totalCritDmg + overlapCritDmgContribution

    return {
        baseCritRate,
        guaranteedCritCoverage,
        effectiveCritRate,
        totalCritDmg,
        overlapCritDmgContribution,
        critMultiplier,
    }
}

export function directCritWhiteBoxFormula({
    critMode = "expected",
    critModeLabel = "期望",
    baseCritRate = 0,
    critRateForDamage = 0,
    baseCritDmg = 0,
    critDmg = 0,
    critRateBonusText = "",
    critDmgBonusText = "",
    guaranteedCritCoverage = 0,
    overlapCritDmgContribution = 0,
    formatDamagePercent,
    formatDamageNumber,
} = {}) {
    if (critMode !== "expected") {
        return critDmgBonusText
            ? `${critModeLabel}（面板暴击伤害 ${formatDamagePercent(baseCritDmg)} + ${critDmgBonusText}）`
            : critModeLabel
    }
    if (guaranteedCritCoverage <= 0) {
        return `${formatDamagePercent(critRateForDamage)}${critRateBonusText ? `（${critRateBonusText}）` : ""} × (1 + ${formatDamagePercent(baseCritDmg)}${critDmgBonusText ? ` + ${critDmgBonusText}` : ""}) + (1 - ${formatDamagePercent(critRateForDamage)})`
    }
    const prefix = `基础暴击率 ${formatDamagePercent(baseCritRate)}${critRateBonusText ? `（含${critRateBonusText}）` : ""}，定向必暴覆盖 ${formatDamagePercent(guaranteedCritCoverage)} → 有效暴击率 ${formatDamagePercent(critRateForDamage)}`
    if (Math.abs(overlapCritDmgContribution) > 1e-12) {
        return `${prefix}。1 + ${formatDamagePercent(critRateForDamage)} × ${formatDamagePercent(critDmg)} + 同状态暴伤窗口重叠修正 ${formatDamageNumber(overlapCritDmgContribution, 4)}`
    }
    return `${prefix}。${formatDamagePercent(critRateForDamage)} × (1 + ${formatDamagePercent(baseCritDmg)}${critDmgBonusText ? ` + ${critDmgBonusText}` : ""}) + (1 - ${formatDamagePercent(critRateForDamage)})`
}
