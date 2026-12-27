import { corePassiveScalingRow } from "./corePassiveScaling.js"

export const SHARED_MECHANISM_SKILL_LEVEL_COUNT = 16
export const ADD_FORMULA_PARAMETERS_OPERATION = "addFormulaParameters"
export const FOLLOW_BUFF_COVERAGE_OPERATION = "followBuffCoverage"
export const SCALE_FORMULA_PARAMETER_BY_COVERAGE_OPERATION = "scaleFormulaParameterByCoverage"
const SKILL_SCALING_BASE_INDEX = 11
const SKILL_SCALING_TIER_14_INDEX = 13
const SKILL_SCALING_TIER_16_INDEX = 15
const DEFAULT_SKILL_LEVEL = 12

const runtimeMigrationNotices = new WeakMap()

function clone(value) {
    return value === undefined ? undefined : JSON.parse(JSON.stringify(value))
}

function nonEmptyString(value) {
    return typeof value === "string" && value.trim().length > 0
}

function isPlainRecord(value) {
    return Boolean(value && typeof value === "object" && !Array.isArray(value))
}

function optionalNumberFields(source, keys) {
    const result = {}
    for (const key of keys) {
        if (source?.[key] !== undefined && source?.[key] !== null && source?.[key] !== "") {
            result[key] = source[key]
        }
    }
    if (source?.integer === true) result.integer = true
    return result
}

function projectRuleSource(source = {}, beneficiary) {
    if (source.kind === "outOfCombatStat") {
        if (beneficiary === "self") {
            return {
                kind: "outOfCombatStat",
                stat: source.stat,
                unit: source.unit ?? "storedValue",
                variable: source.variable ?? "x",
                label: clone(source.label),
            }
        }
        return {
            variable: source.variable ?? "x",
            label: clone(source.label),
            defaultValue: source.defaultValue,
            ...optionalNumberFields(source, ["min", "max", "step"]),
        }
    }
    return clone(source)
}

function scalingValuesAtLevel(scalingParameters, level) {
    const values = { level }
    for (const [name, list] of Object.entries(scalingParameters ?? {})) {
        if (Array.isArray(list) && list.length > 0) {
            const index = Math.min(list.length - 1, Math.max(0, level - 1))
            values[name] = list[index]
        }
    }
    return values
}

function replaceTokens(text, values) {
    if (typeof text !== "string" || !text.includes("{")) return text
    return text.replace(/\{(\w+)\}/g, (token, name) =>
        Object.prototype.hasOwnProperty.call(values, name) && values[name] !== undefined
            ? String(values[name])
            : token)
}

function replaceLocalizedTokens(localized, values) {
    if (!localized || typeof localized !== "object" || Array.isArray(localized)) return localized
    const next = { ...localized }
    for (const key of Object.keys(next)) {
        next[key] = replaceTokens(next[key], values)
    }
    return next
}

function projectFixedMechanismRule(rule, template, beneficiary, fCoreRow, scalingParameters) {
    const skillField = template.skillScalingField
    const values = nonEmptyString(skillField) ? scalingParameters[skillField] : null
    const hasSkillValues = Array.isArray(values) && values.length > 0
    delete rule.teamValue

    if (beneficiary === "self") {
        if (hasSkillValues) {
            rule.value = values[SKILL_SCALING_BASE_INDEX]
            rule.skillScalingField = skillField
        }
        if (template.valueSource?.kind === "corePassiveScaling" && !skillField) {
            rule.valueSource = clone(template.valueSource)
        }
        return rule
    }

    if (template.teamValue !== undefined && template.teamValue !== null) {
        rule.value = template.teamValue
    } else if (hasSkillValues) {
        rule.value = values[SKILL_SCALING_BASE_INDEX]
    }

    if (hasSkillValues) {
        rule.valueSource = {
            kind: "teammateSkillScaling",
            field: skillField,
            level14: values[SKILL_SCALING_TIER_14_INDEX],
            level16: values[SKILL_SCALING_TIER_16_INDEX],
        }
        delete rule.skillScalingField
    } else {
        delete rule.skillScalingField
        if (template.valueSource?.kind === "corePassiveScaling") {
            const field = String(template.valueSource.field ?? "").trim()
            const fValue = Number(fCoreRow?.[field])
            if (Number.isFinite(fValue) && (template.teamValue === undefined || template.teamValue === null)) {
                rule.value = fValue
            }
            delete rule.valueSource
        }
    }
    return rule
}

function projectMechanismEffects(mechanism, consumer, beneficiary, ownerAgentOrId) {
    const ownerAgent = isPlainRecord(ownerAgentOrId) ? ownerAgentOrId : null
    const ownerAgentId = typeof ownerAgentOrId === "string" ? ownerAgentOrId : String(ownerAgent?.id ?? "").trim()
    const fCoreRow = beneficiary === "team" ? corePassiveScalingRow(ownerAgent, "F") : null
    const skillScalingParameters = mechanism.skillScaling?.parameters ?? {}
    const effectIds = consumer.effectIds ?? {}
    const templates = (mechanism.effects ?? []).filter(template => beneficiary === "self" || template?.selfOnly !== true)
    return templates.map(template => {
        const rule = clone(template)
        delete rule.selfOnly
        rule.id = effectIds[template.id] ?? template.id
        if (rule.type === "fixed") {
            projectFixedMechanismRule(rule, template, beneficiary, fCoreRow, skillScalingParameters)
        }
        if (rule.type === "formula" || (rule.type === "derived" && template.source !== undefined)) {
            rule.source = projectRuleSource(template.source, beneficiary)
        }
        if (rule.type === "derived" && beneficiary === "team") {
            if (template.ratioSource?.kind === "corePassiveScaling") {
                const field = String(template.ratioSource.field ?? "").trim()
                const fValue = Number(fCoreRow?.[field])
                if (Number.isFinite(fValue)) {
                    rule.ratio = fValue
                }
            }
            delete rule.ratioSource
            delete rule.sourceStat
        }
        if (rule.type === "formula" && template.formula) {
            const parameters = { ...(clone(template.formula.parameters) ?? {}) }
            let parameterSources = template.formula.parameterSources
                ? clone(template.formula.parameterSources)
                : undefined
            for (const [name, values] of Object.entries(skillScalingParameters)) {
                if (!Array.isArray(values) || !Object.prototype.hasOwnProperty.call(parameters, name)) continue
                parameters[name] = values[SKILL_SCALING_BASE_INDEX]
                if (beneficiary === "team") {
                    parameterSources = {
                        ...(parameterSources ?? {}),
                        [name]: {
                            kind: "teammateSkillScaling",
                            level14: values[SKILL_SCALING_TIER_14_INDEX],
                            level16: values[SKILL_SCALING_TIER_16_INDEX],
                        },
                    }
                }
            }
            for (const [name, source] of Object.entries(parameterSources ?? {})) {
                if (source?.kind !== "corePassiveScaling" || beneficiary !== "team") continue
                const fValue = Number(fCoreRow?.[source.field])
                if (Number.isFinite(fValue)) {
                    parameters[name] = fValue
                    delete parameterSources[name]
                }
            }
            if (parameterSources && !Object.keys(parameterSources).length) parameterSources = undefined
            rule.formula = { ...rule.formula, parameters }
            if (parameterSources) rule.formula.parameterSources = parameterSources
            else delete rule.formula.parameterSources
        }
        const templateRequirement = template.requirement && Object.keys(template.requirement).length
            ? clone(template.requirement)
            : null
        if (beneficiary === "team") {
            const excluded = [...new Set([
                ...(Array.isArray(templateRequirement?.excludedAgentIds) ? templateRequirement.excludedAgentIds : []),
                ownerAgentId,
            ].filter(Boolean))]
            rule.requirement = {
                ...(templateRequirement ?? {}),
                ...(excluded.length ? { excludedAgentIds: excluded } : {}),
            }
        } else if (templateRequirement) {
            rule.requirement = templateRequirement
        } else {
            delete rule.requirement
        }
        return rule
    })
}

function projectMechanismModifiers(mechanism, consumer, resolveConsumer) {
    const modifierIds = consumer.modifierIds ?? {}
    return (mechanism.buffModifiers ?? []).map(template => {
        const { targetMechanismId, ...rest } = template
        const modifier = clone(rest)
        modifier.id = modifierIds[template.id] ?? template.id
        const target = typeof resolveConsumer === "function"
            ? resolveConsumer(targetMechanismId)
            : null
        if (!target?.buffId) {
            throw new Error(`Shared mechanism ${mechanism.id} modifier ${template.id} cannot resolve unique target mechanism ${targetMechanismId}`)
        }
        const targetEffectIds = Array.isArray(template.targetEffectIds) ? template.targetEffectIds : []
        modifier.targetBuffIds = [target.buffId]
        modifier.targetEffectIds = targetEffectIds.map(id => target.effectIds?.[id] ?? id)
        if (modifier.operation === SCALE_FORMULA_PARAMETER_BY_COVERAGE_OPERATION
            && (modifier.sourceBuffId === undefined || modifier.sourceBuffId === null || String(modifier.sourceBuffId).trim() === "")) {
            if (modifier.sourceBuffId !== undefined) delete modifier.sourceBuffId
            if (modifier.sourceEffectId !== undefined) {
                const sourceTemplateId = String(modifier.sourceEffectId)
                modifier.sourceEffectId = consumer.effectIds?.[sourceTemplateId] ?? modifier.sourceEffectId
            }
        }
        return modifier
    })
}

export function usesSharedMechanism(buff) {
    return nonEmptyString(buff?.mechanismRef?.mechanismId)
}

export function sharedMechanismsOf(agentOrCombatBuffs) {
    const list = agentOrCombatBuffs?.combatBuffs
        ? agentOrCombatBuffs.combatBuffs.sharedMechanisms
        : agentOrCombatBuffs?.sharedMechanisms
    return Array.isArray(list) ? list : []
}

export function findSharedMechanism(agent, mechanismId) {
    return sharedMechanismsOf(agent).find(item => item?.id === mechanismId) ?? null
}

export function listSelfMechanismConsumers(agent) {
    const agentId = agent?.id ?? ""
    const combatBuffs = agent?.combatBuffs ?? {}
    const consumers = []
    if (usesSharedMechanism(combatBuffs.corePassive)) {
        consumers.push({ buff: combatBuffs.corePassive, buffId: `agent:${agentId}.corePassive`, slot: "corePassive" })
    }
    if (usesSharedMechanism(combatBuffs.additionalAbility)) {
        consumers.push({ buff: combatBuffs.additionalAbility, buffId: `agent:${agentId}.additionalAbility`, slot: "additionalAbility" })
    }
    ;(Array.isArray(combatBuffs.cinemaBuffs) ? combatBuffs.cinemaBuffs : []).forEach(buff => {
        if (usesSharedMechanism(buff)) {
            consumers.push({ buff, buffId: `agent:${agentId}.cinema.${buff.cinemaLevel}`, slot: "cinemaBuffs" })
        }
    })
    ;(Array.isArray(combatBuffs.skillBuffs) ? combatBuffs.skillBuffs : []).forEach(buff => {
        if (usesSharedMechanism(buff)) {
            consumers.push({ buff, buffId: `agent:${agentId}.skill.${buff.id}`, slot: "skillBuffs" })
        }
    })
    return consumers
}

export function inspectMechanismConsumerBindings(mechanism, consumer = {}) {
    const issues = []
    const ruleIds = (mechanism?.effects ?? []).map(rule => rule?.id).filter(nonEmptyString)
    const modifierTemplateIds = (mechanism?.buffModifiers ?? []).map(modifier => modifier?.id).filter(nonEmptyString)
    const checkMap = (map, allowedKeys, label) => {
        if (map === undefined) return
        if (!map || typeof map !== "object" || Array.isArray(map)) {
            issues.push(`${label} 必须是对象。`)
            return
        }
        for (const [key, value] of Object.entries(map)) {
            if (!allowedKeys.includes(key)) issues.push(`${label} 包含未定义的模板 ID：${key}。`)
            else if (!nonEmptyString(value)) issues.push(`${label}.${key} 不能为空。`)
        }
    }
    checkMap(consumer.effectIds, ruleIds, "effectIds")
    checkMap(consumer.modifierIds, modifierTemplateIds, "modifierIds")
    const effectIdValues = ruleIds.map(id => consumer.effectIds?.[id] ?? id)
    if (new Set(effectIdValues).size !== effectIdValues.length) {
        issues.push("effectIds 映射后的效果 ID 不能重复。")
    }
    const modifierIdValues = modifierTemplateIds.map(id => consumer.modifierIds?.[id] ?? id)
    if (new Set(modifierIdValues).size !== modifierIdValues.length) {
        issues.push("modifierIds 映射后的修饰器 ID 不能重复。")
    }
    return issues
}

export function projectSelfMechanismBuff(agent, buff, mechanism, resolveConsumer) {
    const projected = {
        ...buff,
        effects: projectMechanismEffects(mechanism, buff, "self", agent),
        buffModifiers: projectMechanismModifiers(mechanism, buff, resolveConsumer),
    }
    if (mechanism.skillScaling) projected.skillScaling = clone(mechanism.skillScaling)
    else delete projected.skillScaling
    return projected
}

export function projectAgentSelfMechanismBuffs(agent) {
    if (!agent?.combatBuffs) return agent
    const selfConsumers = listSelfMechanismConsumers(agent)
    if (!selfConsumers.length) return agent
    const mechanisms = sharedMechanismsOf(agent)
    const mechanismById = new Map(mechanisms.map(mechanism => [mechanism.id, mechanism]))
    const resolveConsumer = targetMechanismId => {
        const matches = selfConsumers.filter(entry => entry.buff.mechanismRef.mechanismId === targetMechanismId)
        if (matches.length !== 1) return null
        return { buffId: matches[0].buffId, effectIds: matches[0].buff.effectIds ?? {} }
    }
    const projectBuff = buff => {
        if (!usesSharedMechanism(buff)) return buff
        const mechanismId = buff.mechanismRef.mechanismId
        const mechanism = mechanismById.get(mechanismId)
        if (!mechanism) {
            throw new Error(`Unknown shared mechanism "${mechanismId}" referenced by self buff "${buff.id ?? buff.cinemaLevel ?? ""}" on ${agent?.id}`)
        }
        return projectSelfMechanismBuff(agent, buff, mechanism, resolveConsumer)
    }
    const combatBuffs = agent.combatBuffs
    return {
        ...agent,
        combatBuffs: {
            ...combatBuffs,
            ...(combatBuffs.corePassive !== undefined ? { corePassive: projectBuff(combatBuffs.corePassive) } : {}),
            ...(combatBuffs.additionalAbility !== undefined ? { additionalAbility: projectBuff(combatBuffs.additionalAbility) } : {}),
            ...(Array.isArray(combatBuffs.cinemaBuffs) ? { cinemaBuffs: combatBuffs.cinemaBuffs.map(projectBuff) } : {}),
            ...(Array.isArray(combatBuffs.skillBuffs) ? { skillBuffs: combatBuffs.skillBuffs.map(projectBuff) } : {}),
        },
    }
}

export function projectTeammateMechanismBuff(group, buff, agents) {
    if (!usesSharedMechanism(buff)) return buff
    const ref = buff.mechanismRef
    const ownerAgentId = String(ref.agentId ?? group?.id ?? "").trim()
    const agentList = Array.isArray(agents) ? agents : []
    const ownerAgent = agentList.find(agent => agent?.id === ownerAgentId)
    const mechanism = findSharedMechanism(ownerAgent, ref.mechanismId)
    if (!mechanism) {
        throw new Error(`Unknown shared mechanism "${ref.mechanismId}" on agent "${ownerAgentId}" referenced by teammate buff "${buff.id}"`)
    }
    const groupBuffs = Array.isArray(group?.buffs) ? group.buffs : []
    const resolveConsumer = targetMechanismId => {
        const targets = groupBuffs.filter(entry =>
            entry?.mechanismRef?.mechanismId === targetMechanismId
            && String(entry.mechanismRef.agentId ?? group?.id ?? "").trim() === ownerAgentId)
        if (targets.length !== 1) return null
        const target = targets[0]
        return { buffId: target.id, effectIds: target.effectIds ?? {} }
    }
    return {
        ...buff,
        effects: projectMechanismEffects(mechanism, buff, "team", ownerAgent ?? ownerAgentId),
        buffModifiers: projectMechanismModifiers(mechanism, buff, resolveConsumer),
    }
}

export function projectTeammateGroupMechanismBuffs(group, agents) {
    if (!Array.isArray(group?.buffs) || !group.buffs.some(usesSharedMechanism)) return group
    return {
        ...group,
        buffs: group.buffs.map(buff => projectTeammateMechanismBuff(group, buff, agents)),
    }
}

export function materializeSelfMechanismSkillBuff(buff, skillLevelsByCategory = {}) {
    if (!buff?.skillScaling || !Array.isArray(buff.effects)) return buff
    const scalingParameters = buff.skillScaling.parameters ?? {}
    const parameterLists = Object.values(scalingParameters).filter(Array.isArray)
    if (!parameterLists.length) return buff
    const categoryId = buff.skillScaling.categoryId ?? "special"
    const rawLevel = Number(skillLevelsByCategory?.[categoryId])
    const maxLevel = Math.max(...parameterLists.map(list => list.length))
    const level = Number.isFinite(rawLevel)
        ? Math.min(maxLevel, Math.max(1, Math.trunc(rawLevel)))
        : Math.min(DEFAULT_SKILL_LEVEL, maxLevel)
    const tokenValues = scalingValuesAtLevel(scalingParameters, level)
    const effects = buff.effects.map(rule => {
        if (rule.type === "fixed" && rule.skillScalingField) {
            const list = scalingParameters[rule.skillScalingField]
            if (Array.isArray(list) && list[level - 1] !== undefined) {
                return { ...rule, value: list[level - 1] }
            }
            return rule
        }
        if (rule.type !== "formula" || !rule.formula) return rule
        const parameters = { ...(rule.formula.parameters ?? {}) }
        let changed = false
        for (const [name, list] of Object.entries(scalingParameters)) {
            if (!Array.isArray(list) || !Object.prototype.hasOwnProperty.call(parameters, name)) continue
            const value = list[level - 1]
            if (value !== undefined && parameters[name] !== value) {
                parameters[name] = value
                changed = true
            }
        }
        return changed ? { ...rule, formula: { ...rule.formula, parameters } } : rule
    })
    const next = { ...buff, effects }
    if (buff.name) next.name = replaceLocalizedTokens(buff.name, tokenValues)
    if (buff.description) next.description = replaceLocalizedTokens(buff.description, tokenValues)
    if (buff.conditionLabel) next.conditionLabel = replaceLocalizedTokens(buff.conditionLabel, tokenValues)
    return next
}

function applyFormulaDeltasToEffects(effects, modifiers, key) {
    let changed = false
    const nextEffects = (effects ?? []).map(rule => {
        if (rule?.type !== "formula" || !rule.formula) return rule
        const ruleId = String(rule.id ?? rule.stat ?? "").trim()
        if (!ruleId) return rule
        const matching = modifiers.filter(modifier =>
            Array.isArray(modifier?.targetBuffIds)
            && modifier.targetBuffIds.includes(key)
            && Array.isArray(modifier?.targetEffectIds)
            && modifier.targetEffectIds.includes(ruleId))
        if (!matching.length) return rule
        const deltas = {}
        for (const modifier of matching) {
            for (const [name, rawDelta] of Object.entries(modifier.parameterDeltas ?? {})) {
                const delta = Number(rawDelta)
                if (Number.isFinite(delta) && delta !== 0) deltas[name] = (deltas[name] ?? 0) + delta
            }
        }
        if (!Object.keys(deltas).length) return rule
        const parameters = { ...(rule.formula.parameters ?? {}) }
        for (const [name, delta] of Object.entries(deltas)) {
            parameters[name] = Number(parameters[name] ?? 0) + delta
        }
        changed = true
        return { ...rule, formula: { ...rule.formula, parameters } }
    })
    return changed ? nextEffects : effects
}

function applyCoverageScaledParameters(effects, links, targetBuffId) {
    const matchingLinks = links.filter(({ modifier }) => Array.isArray(modifier?.targetBuffIds) && modifier.targetBuffIds.includes(targetBuffId))
    if (!matchingLinks.length) return effects
    let changed = false
    const nextEffects = (effects ?? []).map(rule => {
        if (rule?.type !== "formula" || !rule.formula) return rule
        const ruleId = String(rule.id ?? rule.stat ?? "").trim()
        const applicable = matchingLinks.filter(({ modifier }) => Array.isArray(modifier?.targetEffectIds) && modifier.targetEffectIds.includes(ruleId))
        if (!applicable.length) return rule
        const parameters = { ...(rule.formula.parameters ?? {}) }
        let ruleChanged = false
        for (const { modifier, value } of applicable) {
            const param = String(modifier?.parameter ?? "").trim()
            if (!nonEmptyString(param) || !Number.isFinite(value)) continue
            if (parameters[param] !== value) {
                parameters[param] = value
                ruleChanged = true
            }
        }
        if (!ruleChanged) return rule
        changed = true
        return { ...rule, formula: { ...rule.formula, parameters } }
    })
    return changed ? nextEffects : effects
}

function isPreprocessedBuffModifier(modifier) {
    return modifier?.operation === ADD_FORMULA_PARAMETERS_OPERATION
        || modifier?.operation === FOLLOW_BUFF_COVERAGE_OPERATION
        || modifier?.operation === SCALE_FORMULA_PARAMETER_BY_COVERAGE_OPERATION
}

function readBuffCoverageValue(buffRuntime, rule, ruleId, buff) {
    const entry = readEffectRuntimeRecord(buffRuntime, ruleId)
    const raw = entry.coverage ?? buffRuntime?.coverage ?? rule?.coverage?.default ?? buff?.coverage?.default ?? 1
    const numeric = Number(raw)
    const value = Number.isFinite(numeric) ? numeric : 1
    const min = Number(rule?.coverage?.min ?? buff?.coverage?.min)
    const max = Number(rule?.coverage?.max ?? buff?.coverage?.max)
    return clampCoverageValue(value, Number.isFinite(min) ? min : 0, Number.isFinite(max) ? max : 1)
}

function clampCoverageValue(value, min, max) {
    return Math.min(max, Math.max(min, value))
}

function applyFollowBuffCoverageToRuntime(runtimeInputs, coverageLinks, activeBuffById) {
    if (!coverageLinks.length || !isPlainRecord(runtimeInputs)) return runtimeInputs
    const factorsByBuffId = new Map()
    for (const { buffId, modifier } of coverageLinks) {
        for (const targetBuffId of modifier.targetBuffIds ?? []) {
            const targetBuff = activeBuffById.get(targetBuffId)
            let targetCoverage = 0
            if (targetBuff) {
                const targetEffectIds = Array.isArray(modifier.targetEffectIds) ? modifier.targetEffectIds : []
                const targetRule = (targetBuff.effects ?? []).find(rule => (rule?.id ?? rule?.stat) === targetEffectIds[0])
                    ?? (targetBuff.effects ?? [])[0]
                const targetRuleId = targetRule?.id ?? targetRule?.stat ?? targetEffectIds[0]
                targetCoverage = readBuffCoverageValue(runtimeInputs[targetBuffId], targetRule, targetRuleId, targetBuff)
            }
            factorsByBuffId.set(buffId, (factorsByBuffId.get(buffId) ?? 1) * targetCoverage)
        }
    }

    let next = runtimeInputs
    for (const [buffId, factor] of factorsByBuffId) {
        if (factor === 1) continue
        const buff = activeBuffById.get(buffId)
        const rules = Array.isArray(buff?.effects) ? buff.effects : []
        if (!rules.length) continue
        if (next === runtimeInputs) next = { ...runtimeInputs }
        const currentBuffRuntime = isPlainRecord(next[buffId]) ? next[buffId] : {}
        const nextBuffRuntime = {
            ...currentBuffRuntime,
            effects: isPlainRecord(currentBuffRuntime.effects) ? { ...currentBuffRuntime.effects } : {},
        }
        for (const rule of rules) {
            const ruleId = rule?.id ?? rule?.stat
            if (!nonEmptyString(ruleId)) continue
            const ownCoverage = readBuffCoverageValue(runtimeInputs[buffId], rule, ruleId, buff)
            const combined = ownCoverage * factor
            nextBuffRuntime.coverage = combined
            const currentEffectRuntime = isPlainRecord(nextBuffRuntime.effects[ruleId]) ? nextBuffRuntime.effects[ruleId] : {}
            nextBuffRuntime.effects[ruleId] = { ...currentEffectRuntime, coverage: combined }
            if (isPlainRecord(currentBuffRuntime[ruleId])) {
                nextBuffRuntime[ruleId] = { ...currentBuffRuntime[ruleId], coverage: combined }
            }
        }
        next[buffId] = nextBuffRuntime
    }
    return next
}

export function applySharedMechanismFormulaModifiers({ activeCatalogBuffs = [], activeAgentBuffs = [], runtimeInputs } = {}) {
    const parameterModifiers = []
    const coverageLinks = []
    const parameterCoverageLinks = []
    const activeBuffById = new Map()
    const collect = (buff, buffId) => {
        if (!buff) return
        if (nonEmptyString(buffId)) activeBuffById.set(buffId, buff)
        for (const modifier of buff.buffModifiers ?? []) {
            if (modifier?.operation === ADD_FORMULA_PARAMETERS_OPERATION) parameterModifiers.push(modifier)
            else if (modifier?.operation === FOLLOW_BUFF_COVERAGE_OPERATION && nonEmptyString(buffId)) {
                coverageLinks.push({ buffId, modifier })
            } else if (modifier?.operation === SCALE_FORMULA_PARAMETER_BY_COVERAGE_OPERATION && nonEmptyString(buffId)) {
                parameterCoverageLinks.push({ buffId, modifier })
            }
        }
    }
    for (const buff of activeCatalogBuffs) collect(buff, buff?.id)
    for (const entry of activeAgentBuffs) collect(entry?.buff, entry?.id)

    const stripPreprocessedModifiers = buff => {
        if (!Array.isArray(buff?.buffModifiers)
            || !buff.buffModifiers.some(isPreprocessedBuffModifier)) {
            return { buff, changed: false }
        }
        return {
            buff: { ...buff, buffModifiers: buff.buffModifiers.filter(modifier => !isPreprocessedBuffModifier(modifier)) },
            changed: true,
        }
    }

    const nextRuntimeInputs = applyFollowBuffCoverageToRuntime(runtimeInputs, coverageLinks, activeBuffById)
    if (!parameterModifiers.length && !parameterCoverageLinks.length && !coverageLinks.length) {
        return {
            activeCatalogBuffs,
            activeAgentBuffs,
            ...(runtimeInputs !== undefined ? { runtimeInputs: nextRuntimeInputs } : {}),
        }
    }

    const resolvedParameterCoverageLinks = parameterCoverageLinks.map(({ buffId, modifier }) => {
        const sourceBuffId = nonEmptyString(modifier?.sourceBuffId) ? String(modifier.sourceBuffId).trim() : buffId
        const sourceBuff = activeBuffById.get(sourceBuffId)
        const sourceEffectId = String(modifier?.sourceEffectId ?? "").trim()
        const sourceRule = sourceBuff
            ? (sourceBuff.effects ?? []).find(rule => (rule?.id ?? rule?.stat) === sourceEffectId)
            : null
        const sourceCoverage = sourceRule
            ? readBuffCoverageValue(isPlainRecord(runtimeInputs) ? runtimeInputs[sourceBuffId] : undefined, sourceRule, sourceRule?.id ?? sourceRule?.stat ?? sourceEffectId, sourceBuff)
            : 0
        const baseValue = Number(modifier?.baseValue ?? 1)
        const value = (Number.isFinite(baseValue) ? baseValue : 1) * sourceCoverage
        return { modifier, value: Number.isFinite(value) ? value : 0 }
    })

    const applyPreprocessedEffects = (effects, key) => {
        const afterDeltas = applyFormulaDeltasToEffects(effects, parameterModifiers, key)
        return applyCoverageScaledParameters(afterDeltas, resolvedParameterCoverageLinks, key)
    }

    const nextCatalogBuffs = activeCatalogBuffs.map(buff => {
        if (!buff) return buff
        const stripped = stripPreprocessedModifiers(buff)
        const effects = applyPreprocessedEffects(stripped.buff.effects, buff.id)
        if (!stripped.changed && effects === stripped.buff.effects) return buff
        return { ...stripped.buff, effects }
    })
    const nextAgentBuffs = activeAgentBuffs.map(entry => {
        if (!entry?.buff) return entry
        const stripped = stripPreprocessedModifiers(entry.buff)
        const effects = applyPreprocessedEffects(stripped.buff.effects, entry.id)
        if (!stripped.changed && effects === stripped.buff.effects) return entry
        return { ...entry, buff: { ...stripped.buff, effects } }
    })
    return {
        activeCatalogBuffs: nextCatalogBuffs,
        activeAgentBuffs: nextAgentBuffs,
        ...(runtimeInputs !== undefined ? { runtimeInputs: nextRuntimeInputs } : {}),
    }
}

function readEffectRuntimeRecord(buffRuntime, effectId) {
    if (!isPlainRecord(buffRuntime)) return {}
    const flat = isPlainRecord(buffRuntime[effectId]) ? buffRuntime[effectId] : {}
    const nested = isPlainRecord(buffRuntime.effects?.[effectId]) ? buffRuntime.effects[effectId] : {}
    return { ...flat, ...nested }
}

function inspectSourceValueRuntime(buffRuntime, effectId, defaultValue, allowBuffLevelFallback = false) {
    const entry = readEffectRuntimeRecord(buffRuntime, effectId)
    const explicitFlag = entry.sourceManual === true || entry.manualSource === true
        || (allowBuffLevelFallback && (buffRuntime?.sourceManual === true || buffRuntime?.manualSource === true))
    let raw = entry.sourceValue
    if ((raw === undefined || raw === null || raw === "") && allowBuffLevelFallback) raw = buffRuntime?.sourceValue
    if (raw === undefined || raw === null || raw === "") {
        return { hasValue: false, manual: explicitFlag, value: undefined, sourceManual: explicitFlag }
    }
    const value = Number(raw)
    if (!Number.isFinite(value)) return { hasValue: false, manual: false, value: undefined, sourceManual: false }
    const manual = explicitFlag
        || value === 0
        || (Number.isFinite(defaultValue) ? value !== defaultValue : true)
    return { hasValue: true, manual, value, sourceManual: explicitFlag }
}

function defaultSourceValueForRule(buff, effectId) {
    const rule = (buff?.effects ?? []).find(item => (item?.id ?? item?.stat) === effectId)
    if (!rule) return undefined
    const value = Number(rule.source?.defaultValue ?? rule.defaultSourceValue)
    return Number.isFinite(value) ? value : undefined
}

export function inspectSharedMechanismRuntimeInputs(runtimeInputs, buffs = []) {
    const source = isPlainRecord(runtimeInputs) ? runtimeInputs : {}
    const next = { ...source }
    const notices = []
    const buffList = Array.isArray(buffs) ? buffs : []
    const buffById = new Map(buffList.map(item => [item?.id ?? item?.buff?.id, item?.buff ?? item]).filter(([id]) => nonEmptyString(id)))

    const ensureTargetEffectRuntime = (buffId, effectId, patch) => {
        const currentBuff = isPlainRecord(next[buffId]) ? next[buffId] : {}
        const currentEffects = isPlainRecord(currentBuff.effects) ? currentBuff.effects : {}
        const currentEffect = isPlainRecord(currentEffects[effectId]) ? currentEffects[effectId] : {}
        next[buffId] = {
            ...currentBuff,
            effects: {
                ...currentEffects,
                [effectId]: { ...currentEffect, ...patch },
            },
        }
    }

    const migratedTargetKeys = new Set()
    for (const item of buffList) {
        const buffId = item?.id ?? item?.buff?.id
        const modifiers = item?.buffModifiers ?? item?.buff?.buffModifiers
        if (!nonEmptyString(buffId) || !Array.isArray(modifiers)) continue
        for (const modifier of modifiers) {
            if (modifier?.operation !== ADD_FORMULA_PARAMETERS_OPERATION) continue
            const targetBuffId = modifier.targetBuffIds?.[0]
            const targetEffectId = modifier.targetEffectIds?.[0]
            if (!nonEmptyString(targetBuffId) || !nonEmptyString(targetEffectId)) continue
            const targetKey = `${targetBuffId}\u0000${targetEffectId}`
            migratedTargetKeys.add(targetKey)

            const targetBuff = buffById.get(targetBuffId)
            const targetDefault = defaultSourceValueForRule(targetBuff, targetEffectId)
            const coreInfo = inspectSourceValueRuntime(source[targetBuffId], targetEffectId, targetDefault)

            const isSelfBuff = String(buffId).startsWith("agent:")
            const legacyEffectId = (isSelfBuff ? modifier.legacyEffectId : modifier.legacyTeamEffectId)
                ?? modifier.legacyEffectId
                ?? modifier.legacyTeamEffectId
            if (!nonEmptyString(legacyEffectId)) continue

            const legacyCandidates = [
                isPlainRecord(source[buffId]?.effects?.[legacyEffectId]) ? source[buffId].effects[legacyEffectId] : null,
                isPlainRecord(source[buffId]?.[legacyEffectId]) ? source[buffId][legacyEffectId] : null,
                isPlainRecord(source[targetBuffId]?.effects?.[legacyEffectId]) ? source[targetBuffId].effects[legacyEffectId] : null,
                isPlainRecord(source[targetBuffId]?.[legacyEffectId]) ? source[targetBuffId][legacyEffectId] : null,
            ].filter(Boolean)
            let legacyRuntime = legacyCandidates[0] ?? null
            if (!legacyRuntime && source[buffId]?.sourceValue !== undefined) {
                legacyRuntime = { sourceValue: source[buffId].sourceValue }
            }
            const legacyInfo = inspectSourceValueRuntime(
                legacyRuntime ? { effects: { [legacyEffectId]: legacyRuntime }, sourceValue: legacyRuntime.sourceValue } : null,
                legacyEffectId,
                coreInfo.hasValue ? coreInfo.value : undefined,
                true,
            )

            if (legacyInfo.hasValue) {
                if (coreInfo.manual) {
                    if (coreInfo.value !== legacyInfo.value) {
                        notices.push({
                            type: "legacy-source-conflict",
                            adopted: "core",
                            adoptedSourceValue: coreInfo.value,
                            legacySourceValue: legacyInfo.value,
                            targetBuffId,
                            targetEffectId,
                            legacyBuffId: buffId,
                            legacyEffectId,
                            message: `检测到核心加攻与旧二影的初始攻击力手填值不一致（${coreInfo.value} 与 ${legacyInfo.value}），已采用核心来源数值 ${coreInfo.value}，旧输入仍保留在存档中。`,
                        })
                    }
                } else {
                    const currentRaw = readEffectRuntimeRecord(next[targetBuffId], targetEffectId).sourceValue
                    const alreadySame = currentRaw !== undefined && Number(currentRaw) === legacyInfo.value
                    if (!alreadySame) {
                        ensureTargetEffectRuntime(targetBuffId, targetEffectId, {
                            sourceValue: legacyInfo.value,
                            ...(legacyInfo.sourceManual ? { sourceManual: true } : {}),
                        })
                    }
                }
            }
        }
    }

    // Legacy derived core rules may have stored sourceValue under an older effect ID.
    for (const key of migratedTargetKeys) {
        const [targetBuffId, targetEffectId] = key.split("\u0000")
        const targetBuff = buffById.get(targetBuffId)
        const targetDefault = defaultSourceValueForRule(targetBuff, targetEffectId)
        const coreInfo = inspectSourceValueRuntime(next[targetBuffId], targetEffectId, targetDefault)
        if (coreInfo.manual || coreInfo.hasValue) continue
        const legacyBuffEffects = source[targetBuffId]?.effects
        if (!isPlainRecord(legacyBuffEffects)) continue
        for (const [otherId, otherRuntime] of Object.entries(legacyBuffEffects)) {
            if (otherId === targetEffectId || !isPlainRecord(otherRuntime)) continue
            const legacyValue = Number(otherRuntime.sourceValue)
            if (otherRuntime.sourceValue !== undefined && Number.isFinite(legacyValue)) {
                ensureTargetEffectRuntime(targetBuffId, targetEffectId, { sourceValue: otherRuntime.sourceValue })
                break
            }
        }
    }

    runtimeMigrationNotices.set(next, notices)
    return { runtimeInputs: next, notices }
}

export function normalizeSharedMechanismRuntimeInputs(runtimeInputs, buffs = []) {
    return inspectSharedMechanismRuntimeInputs(runtimeInputs, buffs).runtimeInputs
}

export function sharedMechanismRuntimeMigrationNotices(runtimeInputs) {
    return runtimeMigrationNotices.get(runtimeInputs) ?? []
}

export function sharedMechanismCatalogReferenceIssues(agents, teammateGroups) {
    const issues = []
    const agentList = Array.isArray(agents) ? agents : []
    const groups = Array.isArray(teammateGroups) ? teammateGroups : []

    for (const agent of agentList) {
        if (!agent) continue
        const mechanisms = sharedMechanismsOf(agent)
        const mechanismById = new Map(mechanisms.map(mechanism => [mechanism?.id, mechanism]))
        const selfConsumers = listSelfMechanismConsumers(agent)
        const byMechanismId = new Map()
        for (const entry of selfConsumers) {
            const mechanismId = entry.buff.mechanismRef.mechanismId
            byMechanismId.set(mechanismId, (byMechanismId.get(mechanismId) ?? 0) + 1)
        }
        for (const [mechanismId, count] of byMechanismId) {
            if (count > 1) issues.push(`角色 ${agent.name?.zhCN ?? agent.id} 的共享机制 ${mechanismId} 被 ${count} 个主控 Buff 重复引用，目标存在歧义。`)
        }

        for (const mechanism of mechanisms) {
            if (!mechanism?.id) continue
            for (const modifier of mechanism.buffModifiers ?? []) {
                const label = `角色 ${agent.name?.zhCN ?? agent.id} 共享机制 ${mechanism.name?.zhCN ?? mechanism.id} 的修饰器 ${modifier?.id ?? ""}`
                const target = mechanismById.get(modifier?.targetMechanismId)
                if (!target) {
                    issues.push(`${label} 引用的目标共享机制不存在。`)
                    continue
                }
                const targetRules = Array.isArray(modifier.targetEffectIds) ? modifier.targetEffectIds : []
                if (!targetRules.length) issues.push(`${label} 必须指定目标效果模板。`)
                for (const targetEffectId of targetRules) {
                    const targetRule = (target.effects ?? []).find(rule => rule?.id === targetEffectId)
                    if (!targetRule) {
                        issues.push(`${label} 的目标效果模板 ${targetEffectId} 不存在。`)
                        continue
                    }
                    if (modifier.operation === ADD_FORMULA_PARAMETERS_OPERATION) {
                        if (targetRule.type !== "formula") {
                            issues.push(`${label} 的 addFormulaParameters 只能修饰公式规则：${targetEffectId}。`)
                        }
                        const deltaKeys = Object.keys(modifier.parameterDeltas ?? {})
                        if (!deltaKeys.length) issues.push(`${label} 的 parameterDeltas 不能为空。`)
                        for (const param of deltaKeys) {
                            if (!Object.prototype.hasOwnProperty.call(targetRule.formula?.parameters ?? {}, param)) {
                                issues.push(`${label} 的参数增量引用了目标公式未声明的参数：${param}。`)
                            }
                        }
                    } else if (modifier.operation === FOLLOW_BUFF_COVERAGE_OPERATION) {
                        if (targetRule.coverage === undefined && target.coverage === undefined) {
                            issues.push(`${label} 的 followBuffCoverage 目标规则未配置覆盖率：${targetEffectId}。`)
                        }
                    }
                }
            }
        }

        const resolveConsumer = targetMechanismId => {
            const matches = selfConsumers.filter(entry => entry.buff.mechanismRef.mechanismId === targetMechanismId)
            return matches.length === 1 ? { buffId: matches[0].buffId, effectIds: matches[0].buff.effectIds ?? {} } : null
        }
        for (const entry of selfConsumers) {
            const ref = entry.buff.mechanismRef
            if (ref.agentId !== undefined && String(ref.agentId).trim() !== String(agent.id ?? "")) {
                issues.push(`角色 ${agent.name?.zhCN ?? agent.id} 的自身链接 Buff 不能跨角色引用 ${ref.agentId} 的共享机制。`)
            }
            const mechanism = mechanismById.get(ref.mechanismId)
            if (!mechanism) {
                issues.push(`角色 ${agent.name?.zhCN ?? agent.id} 引用的共享机制 ${ref.mechanismId} 不存在。`)
                continue
            }
            for (const issue of inspectMechanismConsumerBindings(mechanism, entry.buff)) {
                issues.push(`主控链接 Buff（${entry.buff.name?.zhCN ?? entry.buffId}）：${issue}`)
            }
            try {
                projectSelfMechanismBuff(agent, entry.buff, mechanism, resolveConsumer)
            } catch (error) {
                issues.push(`主控链接 Buff（${entry.buff.name?.zhCN ?? entry.buffId}）投影失败：${error?.message ?? error}`)
            }
        }

        const preferredPriorities = Array.isArray(agent?.preferredDriveDiscs?.optimizationPriorities)
            ? agent.preferredDriveDiscs.optimizationPriorities
            : []
        preferredPriorities.forEach((rule, index) => {
            if (rule?.type !== "reach" || rule?.targetSource?.kind !== "mechanismCap") return
            const mechanismId = String(rule.targetSource.mechanismId ?? "").trim()
            if (!mechanismId || !mechanismById.has(mechanismId)) {
                issues.push(`角色 ${agent.name?.zhCN ?? agent.id} 推荐优化优先级[${index}] 引用的共享机制 ${mechanismId || "(空)"} 不存在。`)
            }
        })
    }

    for (const group of groups) {
        const groupBuffs = Array.isArray(group?.buffs) ? group.buffs : []
        const linkedBuffs = groupBuffs.filter(usesSharedMechanism)

        let projectedBuffsById = new Map()
        try {
            const projectedGroup = projectTeammateGroupMechanismBuffs(group, agentList)
            projectedBuffsById = new Map((projectedGroup.buffs ?? []).map(buff => [buff.id, buff]))
        } catch {
            // Individual projections below report precise errors.
        }
        for (const buff of linkedBuffs) {
            const ref = buff.mechanismRef
            const ownerAgentId = String(ref.agentId ?? group.id ?? "").trim()
            const ownerAgent = agentList.find(agent => agent?.id === ownerAgentId)
            const mechanism = findSharedMechanism(ownerAgent, ref.mechanismId)
            if (!ownerAgent || !mechanism) {
                issues.push(`队友 Buff「${buff.source?.zhCN ?? buff.id}」找不到共享机制所属角色或定义：${ownerAgentId} / ${ref.mechanismId}。`)
                continue
            }
            for (const issue of inspectMechanismConsumerBindings(mechanism, buff)) {
                issues.push(`队友 Buff「${buff.source?.zhCN ?? buff.id}」：${issue}`)
            }
            try {
                const projected = projectTeammateMechanismBuff(group, buff, agentList)
                for (const modifier of projected.buffModifiers ?? []) {
                    for (const targetBuffId of modifier.targetBuffIds ?? []) {
                        const targetBuff = projectedBuffsById.get(targetBuffId)
                        if (!targetBuff) {
                            issues.push(`队友 Buff「${buff.source?.zhCN ?? buff.id}」的修饰器目标 Buff 不在同一分组。`)
                            continue
                        }
                        const targetRuleIds = new Set((targetBuff.effects ?? []).map(rule => rule?.id ?? rule?.stat))
                        for (const effectId of modifier.targetEffectIds ?? []) {
                            if (!targetRuleIds.has(effectId)) {
                                issues.push(`队友 Buff「${buff.source?.zhCN ?? buff.id}」的修饰器目标效果 ${effectId} 在目标 Buff 中不存在。`)
                            }
                        }
                    }
                }
            } catch (error) {
                issues.push(`队友 Buff「${buff.source?.zhCN ?? buff.id}」投影失败：${error?.message ?? error}`)
            }
        }
    }

    return [...new Set(issues)]
}
