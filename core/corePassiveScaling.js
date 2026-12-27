function defaultCoreSkillLevel(agent = {}) {
    const levels = agent?.coreSkill?.levels ?? []
    return agent?.coreSkill?.defaultLevel ?? levels.at(-1)?.level ?? "none"
}

export function activeCoreSkillLevelCount(agent = {}, requestedLevel) {
    const levels = agent?.coreSkill?.levels ?? []
    const selectedLevel = requestedLevel ?? defaultCoreSkillLevel(agent)
    if (!levels.length || selectedLevel === "none" || selectedLevel === "0" || selectedLevel == null || selectedLevel === "") {
        return 0
    }

    const selectedIndex = levels.findIndex(item => item?.level === selectedLevel)
    if (selectedIndex < 0) {
        throw new Error(`Unknown core skill level for ${agent?.id ?? "unknown"}: ${selectedLevel}`)
    }
    return selectedIndex + 1
}

export function corePassiveScalingRow(agent = {}, requestedLevel) {
    const levels = agent?.coreSkill?.corePassiveScaling?.levels ?? []
    if (!levels.length) {
        return null
    }
    const index = Math.min(activeCoreSkillLevelCount(agent, requestedLevel), levels.length - 1)
    return levels[index] ?? null
}

export function materializeCorePassiveScalingRule(rule = {}, agent = {}, requestedLevel) {
    const hasValueSource = rule?.valueSource?.kind === "corePassiveScaling"
    const hasRatioSource = rule?.type === "derived" && rule?.ratioSource?.kind === "corePassiveScaling"
    const hasParameterSources = Boolean(rule?.formula?.parameterSources)
    if (!hasValueSource && !hasRatioSource && !hasParameterSources) return rule
    const scaling = corePassiveScalingRow(agent, requestedLevel)
    let next = rule
    const valueSource = rule?.valueSource
    if (hasValueSource) {
        const field = String(valueSource.field ?? "").trim()
        const value = Number(scaling?.[field])
        if (!field || !Number.isFinite(value)) {
            throw new Error(`Invalid core passive scaling source for ${agent?.id ?? "unknown"}: ${field || "missing field"}`)
        }
        next = {
            ...next,
            value,
            displayValue: value,
            ...(rule.type === "stacked" && rule.activationStacks == null
                ? { valuePerStack: value, displayValuePerStack: value }
                : {}),
        }
    }

    if (hasRatioSource) {
        const field = String(rule.ratioSource.field ?? "").trim()
        const ratio = Number(scaling?.[field])
        if (!field || !Number.isFinite(ratio)) {
            throw new Error(`Invalid core passive ratio scaling source for ${agent?.id ?? "unknown"}: ${field || "missing field"}`)
        }
        next = {
            ...next,
            ratio,
        }
    }

    const parameterSources = rule?.formula?.parameterSources
    if (!parameterSources || typeof parameterSources !== "object" || Array.isArray(parameterSources)) {
        return next
    }

    const parameters = { ...(next.formula?.parameters ?? {}) }
    let changed = false
    for (const [name, parameterSource] of Object.entries(parameterSources)) {
        if (parameterSource?.kind !== "corePassiveScaling") continue
        const field = String(parameterSource.field ?? "").trim()
        const value = Number(scaling?.[field])
        if (!field || !Number.isFinite(value)) {
            throw new Error(`Invalid core passive parameter scaling source for ${agent?.id ?? "unknown"}: ${field || "missing field"}`)
        }
        parameters[name] = value
        changed = true
    }
    return changed
        ? { ...next, formula: { ...(next.formula ?? {}), parameters } }
        : next
}

export function materializeCorePassiveScalingEffect(effect, agent = {}, requestedLevel) {
    if (!effect) {
        return effect
    }
    if (Array.isArray(effect.effects)) {
        return {
            ...effect,
            effects: effect.effects.map(rule => materializeCorePassiveScalingRule(rule, agent, requestedLevel)),
        }
    }
    if (Array.isArray(effect.stats)) {
        return {
            ...effect,
            stats: effect.stats.map(rule => materializeCorePassiveScalingRule(rule, agent, requestedLevel)),
        }
    }
    return effect
}
