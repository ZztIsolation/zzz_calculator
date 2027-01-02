// 旧版音擎只有两条规则完整配对时才迁移。维护保存则要清除残留的单条规则。
const rate = { stat: "sharpOverflowPerCritRate", id: "marrow-overflow-rate" }
const cap = { stat: "sharpOverflowCap", id: "marrow-overflow-cap" }
export const LEGACY_SHARP_OVERFLOW_STATS = Object.freeze([rate.stat, cap.stat])
export const LEGACY_SHARP_OVERFLOW_RULE_IDS = Object.freeze([rate.id, cap.id])

export function isLegacySharpOverflowKey(key) {
    return LEGACY_SHARP_OVERFLOW_RULE_IDS.includes(key) || LEGACY_SHARP_OVERFLOW_STATS.includes(key)
}

export function isLegacySharpOverflowRule(rule) {
    return LEGACY_SHARP_OVERFLOW_RULE_IDS.includes(String(rule?.id ?? ""))
        || LEGACY_SHARP_OVERFLOW_STATS.includes(String(rule?.stat ?? ""))
        || LEGACY_SHARP_OVERFLOW_STATS.includes(String(rule?.kind ?? ""))
}

export function migrateLegacySharpOverflowEffect(effect = {}) {
    const effects = Array.isArray(effect?.effects) ? effect.effects : []
    const rateRule = effects.find(rule => rule?.stat === rate.stat && rule?.id === rate.id)
    const capRule = effects.find(rule => rule?.stat === cap.stat && rule?.id === cap.id)
    if (!rateRule || !capRule) {
        return effect
    }
    const rateValues = Array.isArray(rateRule?.modificationValues?.value)
        ? rateRule.modificationValues.value.map(Number)
        : [Number(rateRule?.value ?? 0)]
    const capValues = Array.isArray(capRule?.modificationValues?.value)
        ? capRule.modificationValues.value.map(Number)
        : [Number(capRule?.value ?? 0)]
    const hasCap = capValues.some(value => Number.isFinite(value) && value > 0)
    const parameters = {
        threshold: 100,
        rate: Number(rateValues[0] ?? 0),
        ...(hasCap ? { cap: Number(capValues[0] ?? 0) } : {}),
    }
    const modificationValues = {
        rate: rateValues,
        ...(hasCap ? { cap: capValues } : {}),
    }
    const expression = hasCap
        ? "clamp(max(x - threshold, 0) * rate, 0, cap)"
        : "max(x - threshold, 0) * rate"
    const migratedRule = {
        id: "marrow-overflow-damage",
        type: "formula",
        scope: "inCombat",
        stat: "dmgBonus",
        mode: "flat",
        target: { kind: "default" },
        source: {
            kind: "inCombatStat",
            stat: "critRate",
            unit: "storedPercent",
            label: { zhCN: "局内暴击率" },
        },
        formula: {
            expression,
            valueUnit: "storedPercent",
            parameters,
            modificationValues,
        },
    }
    const firstIndex = Math.max(0, effects.findIndex(rule => rule === rateRule || rule === capRule))
    const nextEffects = effects.filter(rule => rule !== rateRule && rule !== capRule)
    nextEffects.splice(firstIndex, 0, migratedRule)
    return { ...effect, effects: nextEffects }
}

export function migrateLegacyBloodMarrowWEngine(wEngine = {}) {
    if (String(wEngine?.id ?? "") !== "zzz_wiki_2189") {
        return wEngine
    }
    const effect = wEngine.effect
        ? {
            ...wEngine.effect,
            ...(wEngine.effect.selfBuff || !wEngine.selfBuff
                ? {}
                : { selfBuff: wEngine.selfBuff }),
            ...(wEngine.effect.teamBuff || !wEngine.teamBuff
                ? {}
                : { teamBuff: wEngine.teamBuff }),
        }
        : (
        wEngine.selfBuff || wEngine.teamBuff || wEngine.buff || wEngine.passive
            ? {
                name: wEngine.passive?.name ?? wEngine.name,
                selfBuff: wEngine.selfBuff ?? wEngine.buff ?? wEngine.passive,
                teamBuff: wEngine.teamBuff ?? null,
            }
            : null
        )
    if (!effect || typeof effect !== "object") {
        return wEngine
    }
    const next = {
        ...wEngine,
        effect: {
            ...effect,
            ...(effect.selfBuff
                ? { selfBuff: migrateLegacySharpOverflowEffect(effect.selfBuff) }
                : {}),
            ...(effect.teamBuff
                ? { teamBuff: migrateLegacySharpOverflowEffect(effect.teamBuff) }
                : {}),
            ...(effect.buff
                ? { buff: migrateLegacySharpOverflowEffect(effect.buff) }
                : {}),
        },
    }
    if (!wEngine.effect) {
        delete next.selfBuff
        delete next.teamBuff
        delete next.buff
        delete next.passive
    }
    return next
}
