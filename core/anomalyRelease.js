const RELEASE_RESULT_MODES = new Set(["originalAnomalyRatio", "fixedAnomalyMultiplier"])
const RELEASE_UNITS = new Set(["raw", "percent", "decimal"])
const RELEASE_OPERATIONS = new Set(["add", "subtract", "multiply", "divide", "max", "min", "clamp", "floor"])
const RELEASE_LEAF_KINDS = new Set(["constant", "triggerStat", "coreSkillScaling", "condition", "releaseModifier"])
const RELEASE_TRIGGER_STATS = new Set(["atk", "anomalyProficiency", "anomalyMastery"])
const RELEASE_SKILL_CATEGORIES = new Set(["basic", "dodge", "assist", "special", "chain"])
const RELEASE_MODIFIER_KEYS = new Set(["releaseProficiencyYieldBonus"])
const RELEASE_MODIFIER_LABELS = {
    releaseProficiencyYieldBonus: "异放精通收益修正",
}
const RELEASE_WHITE_BOX_ROLES = new Set(["conversionSource"])
const VELINA_AGENT_ID = "velina"
const VELINA_DEFAULT_RELEASE_SOURCE = "broad_vortex"
export const VELINA_RELEASE_SOURCES = Object.freeze([
    { value: "micro_vortex", label: "微域气旋" },
    { value: "broad_vortex", label: "广域气旋" },
    { value: "ultimate_wind", label: "终结技" },
])
const RELEASE_OPERATION_PRECEDENCE = {
    add: 1,
    subtract: 1,
    multiply: 2,
    divide: 2,
}

function finiteNumber(value, label) {
    const numeric = Number(value)
    if (!Number.isFinite(numeric)) {
        throw new Error(`${label}必须是有限数值。`)
    }
    return numeric
}

function localizedText(value, fallback = "") {
    if (typeof value === "string") {
        return value
    }
    return String(value?.zhCN ?? value?.en ?? fallback)
}

function convertUnit(value, unit = "raw") {
    if (!RELEASE_UNITS.has(unit)) {
        throw new Error(`异放公式使用了不支持的数值单位：${unit}`)
    }
    return unit === "percent" ? value / 100 : value
}

function intervalOf(value, label) {
    if (value && typeof value === "object" && !Array.isArray(value)
        && (value.min !== undefined || value.max !== undefined)) {
        const min = finiteNumber(value.min ?? value.max, `${label}下界`)
        const max = finiteNumber(value.max ?? value.min, `${label}上界`)
        return min <= max ? { min, max } : { min: max, max: min }
    }
    const exact = finiteNumber(value, label)
    return { min: exact, max: exact }
}

function convertIntervalUnit(interval, unit = "raw") {
    if (!RELEASE_UNITS.has(unit)) {
        throw new Error(`异放公式使用了不支持的数值单位：${unit}`)
    }
    return unit === "percent"
        ? { min: interval.min / 100, max: interval.max / 100 }
        : interval
}

function multiplyIntervals(left, right) {
    const values = [
        left.min * right.min,
        left.min * right.max,
        left.max * right.min,
        left.max * right.max,
    ]
    return { min: Math.min(...values), max: Math.max(...values) }
}

function divideIntervals(left, right) {
    if (right.min <= 0 && right.max >= 0) {
        return { min: Number.NEGATIVE_INFINITY, max: Number.POSITIVE_INFINITY }
    }
    const values = [
        left.min / right.min,
        left.min / right.max,
        left.max / right.min,
        left.max / right.max,
    ]
    return { min: Math.min(...values), max: Math.max(...values) }
}

function clampValue(value, lower, upper) {
    return Math.max(lower, Math.min(upper, value))
}

function displayNumber(value, precision = 6) {
    if (!Number.isFinite(Number(value))) {
        return "-"
    }
    return Number(value).toFixed(precision).replace(/\.?0+$/, "")
}

function expressionLabel(node, fallback) {
    return localizedText(node?.label, fallback)
}

function releaseModifierKey(node) {
    return String(node?.modifier ?? node?.modifierId ?? node?.key ?? "").trim()
}

function releaseModifierValue(context, modifier) {
    const values = context?.releaseModifiers ?? context?.releaseModifierValues ?? {}
    const value = values?.[modifier]
    if (value && typeof value === "object" && !Array.isArray(value)) {
        return finiteNumber(value.value ?? value.bonus ?? value.amount ?? 0, `异放事件修正 ${modifier}`)
    }
    return finiteNumber(value ?? 0, `异放事件修正 ${modifier}`)
}

function releaseModifierInterval(context, modifier) {
    const values = context?.releaseModifiers ?? context?.releaseModifierValues ?? {}
    const value = values?.[modifier]
    if (value && typeof value === "object" && !Array.isArray(value)
        && (value.min !== undefined || value.max !== undefined)) {
        return intervalOf(value, `异放事件修正 ${modifier}`)
    }
    return intervalOf(value ?? 0, `异放事件修正 ${modifier}`)
}

function operationFormulaTerm(trace, parentOperation, index) {
    const formula = trace.formula ?? trace.expression
    if (trace.kind !== "operation") return formula
    const parentPrecedence = RELEASE_OPERATION_PRECEDENCE[parentOperation] ?? 3
    const childPrecedence = RELEASE_OPERATION_PRECEDENCE[trace.operation] ?? 3
    const requiresGrouping = childPrecedence < parentPrecedence
        || (index > 0 && ["subtract", "divide"].includes(parentOperation) && childPrecedence <= parentPrecedence)
    return requiresGrouping ? `(${formula})` : formula
}

function evaluateLeaf(node, context) {
    const unit = node.unit ?? (node.kind === "releaseModifier" ? "decimal" : "raw")
    let rawValue
    let sourceLabel
    let modifierBonus = null
    let modifierFactor = null

    if (node.kind === "constant") {
        rawValue = finiteNumber(node.value, "异放公式常量")
        sourceLabel = expressionLabel(node, "常量")
    } else if (node.kind === "triggerStat") {
        const panelKind = node.panel === "inCombat" ? "inCombat" : "outOfCombat"
        const stat = String(node.stat ?? "").trim()
        if (!stat) {
            throw new Error("异放公式的触发者属性不能为空。")
        }
        rawValue = finiteNumber(context?.trigger?.[`${panelKind}Panel`]?.[stat] ?? 0, `触发者属性 ${stat}`)
        sourceLabel = expressionLabel(node, `${panelKind === "inCombat" ? "局内" : "局外"}${stat}`)
    } else if (node.kind === "coreSkillScaling") {
        const field = String(node.field ?? "").trim()
        if (!field) {
            throw new Error("异放公式的核心技倍率字段不能为空。")
        }
        let value = context?.coreScalingRow?.[field]
        if (node.key && value !== null && typeof value === "object") {
            value = value?.[node.key === "eventElement" ? context?.eventElement : node.key]
        }
        rawValue = finiteNumber(value, `核心技倍率 ${field}`)
        sourceLabel = expressionLabel(node, "核心技倍率")
    } else if (node.kind === "condition") {
        if (node.condition !== "stunned") {
            throw new Error(`异放公式使用了不支持的条件：${node.condition ?? ""}`)
        }
        const matched = context?.event?.stunned === true
        rawValue = finiteNumber(matched ? node.whenTrue : node.whenFalse, "异放条件值")
        sourceLabel = expressionLabel(node, "是否失衡")
    } else if (node.kind === "releaseModifier") {
        const modifier = releaseModifierKey(node)
        if (!modifier) {
            throw new Error("异放公式的事件修正标识不能为空。")
        }
        if (!RELEASE_MODIFIER_KEYS.has(modifier)) {
            throw new Error(`异放公式使用了不支持的事件修正：${modifier}`)
        }
        modifierBonus = releaseModifierValue(context, modifier)
        modifierFactor = Math.max(0, 1 + modifierBonus)
        rawValue = unit === "percent" ? modifierFactor * 100 : modifierFactor
        sourceLabel = expressionLabel(node, RELEASE_MODIFIER_LABELS[modifier] ?? modifier)
    } else {
        throw new Error(`异放公式使用了不支持的叶节点：${node.kind ?? ""}`)
    }

    const value = convertUnit(rawValue, unit)
    const rawDisplay = unit === "percent" ? `${displayNumber(rawValue)}%` : displayNumber(rawValue)
    return {
        value,
        trace: {
            kind: node.kind,
            label: sourceLabel,
            unit,
            rawValue,
            value,
            rawDisplay,
            whiteBoxRole: node.whiteBoxRole,
            formula: rawDisplay,
            expression: rawDisplay,
            ...(modifierBonus !== null ? {
                modifier: releaseModifierKey(node),
                modifierBonus,
                modifierFactor,
                modifierFormula: `1 + ${displayNumber(modifierBonus * 100)}% = ${displayNumber(modifierFactor)}`,
                neutral: Math.abs(modifierFactor - 1) <= 1e-12,
            } : {}),
            children: [],
        },
    }
}

function evaluateOperation(node, context) {
    const operation = String(node.op ?? "")
    if (!RELEASE_OPERATIONS.has(operation)) {
        throw new Error(`异放公式使用了不支持的运算：${operation}`)
    }
    const args = Array.isArray(node.args) ? node.args : []
    const expected = operation === "floor" ? 1 : operation === "clamp" ? 3 : null
    if (expected !== null && args.length !== expected) {
        throw new Error(`异放公式运算 ${operation} 需要 ${expected} 个参数。`)
    }
    if (expected === null && args.length < 2) {
        throw new Error(`异放公式运算 ${operation} 至少需要 2 个参数。`)
    }
    const evaluated = args.map(arg => evaluateReleaseExpression(arg, context))
    const values = evaluated.map(item => item.value)
    let value
    if (operation === "add") value = values.reduce((sum, item) => sum + item, 0)
    if (operation === "subtract") value = values.slice(1).reduce((result, item) => result - item, values[0])
    if (operation === "multiply") value = values.reduce((result, item) => result * item, 1)
    if (operation === "divide") {
        if (values.slice(1).some(item => item === 0)) {
            throw new Error("异放公式不能除以 0。")
        }
        value = values.slice(1).reduce((result, item) => result / item, values[0])
    }
    if (operation === "max") value = Math.max(...values)
    if (operation === "min") value = Math.min(...values)
    if (operation === "clamp") value = Math.max(values[1], Math.min(values[2], values[0]))
    if (operation === "floor") value = Math.floor(values[0])
    value = finiteNumber(value, `异放公式运算 ${operation}`)

    const symbols = {
        add: " + ",
        subtract: " - ",
        multiply: " × ",
        divide: " / ",
    }
    const formula = symbols[operation]
        ? (() => {
            const visible = operation === "multiply"
                ? evaluated.filter(item => !item.trace?.neutral)
                : evaluated
            if (!visible.length) return operation === "multiply" ? "1" : evaluated.map(item => operationFormulaTerm(item.trace, operation, 0)).join(symbols[operation])
            return visible.map((item, index) => operationFormulaTerm(item.trace, operation, index)).join(symbols[operation])
        })()
        : `${operation}(${evaluated.map(item => item.trace.formula ?? item.trace.expression).join(", ")})`
    return {
        value,
        trace: {
            kind: "operation",
            operation,
            label: expressionLabel(node, operation),
            unit: "decimal",
            rawValue: value,
            value,
            rawDisplay: displayNumber(value),
            whiteBoxRole: node.whiteBoxRole,
            formula,
            expression: `${formula} = ${displayNumber(value)}`,
            children: evaluated.map(item => item.trace),
        },
    }
}

export function isReleaseSettlement(event = {}) {
    return event?.settlementType === "release" || event?.anomalyVariant === "release"
}

export function anomalyReleaseProfiles(agent = {}) {
    return Array.isArray(agent?.anomalyReleaseProfiles) ? agent.anomalyReleaseProfiles : []
}

export function isVelinaReleaseAgent(agent = {}) {
    return String(agent?.id ?? "") === VELINA_AGENT_ID
}

export function velinaReleaseSourceId(event = {}) {
    return String(event?.releaseSource ?? event?.triggerActorRef?.profileId ?? "").trim()
}

export function defaultAnomalyReleaseProfile(agent = {}, damageElement = "") {
    const profiles = anomalyReleaseProfiles(agent)
    return profiles.find(profile => profile?.default === true
        && (!damageElement || !profile.supportedElements?.length || profile.supportedElements.includes(damageElement)))
        ?? profiles.find(profile => !damageElement || !profile.supportedElements?.length || profile.supportedElements.includes(damageElement))
        ?? null
}

export function anomalyReleaseProfile(agent = {}, profileId = "", damageElement = "", options = {}) {
    const id = String(profileId ?? "").trim()
    const profile = id
        ? anomalyReleaseProfiles(agent).find(item => item?.id === id)
        : defaultAnomalyReleaseProfile(agent, damageElement)
    if (!profile) {
        return null
    }
    if (damageElement && Array.isArray(profile.supportedElements) && profile.supportedElements.length
        && !profile.supportedElements.includes(damageElement)) {
        return null
    }
    const cinemaLevel = Math.max(0, Math.min(6, Math.trunc(Number(options.cinemaLevel ?? 0))))
    if (options.cinemaLevel !== undefined && cinemaLevel < Number(profile.minCinemaLevel ?? 0)) return null
    // Cinema and skill levels are fixed for a build. Resolve coefficients before
    // compiling the event so ordinary calculation and optimization share a tree.
    const materialize = node => {
        if (!node || typeof node !== "object") return node
        let skillValue
        if (node.skillValues !== undefined || node.skillCategoryId !== undefined) {
            if (node.kind !== "constant" || node.op
                || !RELEASE_SKILL_CATEGORIES.has(node.skillCategoryId)
                || !Array.isArray(node.skillValues) || node.skillValues.length !== 16
                || !node.skillValues.every(value => typeof value === "number" && Number.isFinite(value))
                || node.cinemaValues !== undefined) {
                throw new Error("技能等级异放倍率必须使用独立的常量节点与 1 至 16 级数值表。")
            }
            const level = Number(options.skillLevelsByCategory?.[node.skillCategoryId] ?? 12)
            if (!Number.isInteger(level) || level < 1 || level > 16) {
                throw new Error(`异放 ${node.skillCategoryId} 技能等级必须是 1 至 16 的整数。`)
            }
            skillValue = node.skillValues[level - 1]
        }
        return {
            ...node,
            ...(Array.isArray(node.cinemaValues) ? { value: node.cinemaValues[cinemaLevel] } : {}),
            ...(skillValue !== undefined ? { value: skillValue } : {}),
            ...(Array.isArray(node.args) ? { args: node.args.map(materialize) } : {}),
        }
    }
    return {
        ...profile,
        expression: materialize(profile.expression),
        ...(profile.critRateBonusExpression ? { critRateBonusExpression: materialize(profile.critRateBonusExpression) } : {}),
    }
}

export function isAriaReleaseSourceLocked(agent = {}) {
    return String(agent?.id ?? "") === "aria"
}

export function normalizeAnomalyReleaseEventForAgent(event = {}, agent = {}) {
    if (!isReleaseSettlement(event)) {
        return event
    }

    const velina = isVelinaReleaseAgent(agent)
    const agentId = String(agent?.id ?? event?.triggerActorRef?.agentId ?? "")
    const requestedProfileId = velina
        ? velinaReleaseSourceId(event)
        : String(event?.triggerActorRef?.profileId ?? "").trim()
    const profile = anomalyReleaseProfile(agent, requestedProfileId)
        ?? (velina
            ? anomalyReleaseProfile(agent, VELINA_DEFAULT_RELEASE_SOURCE)
            : defaultAnomalyReleaseProfile(agent))
    const source = event?.anomalySource && typeof event.anomalySource === "object"
        ? event.anomalySource
        : {}
    const sourceActorRef = source.actorRef && typeof source.actorRef === "object"
        ? source.actorRef
        : {}
    const sourceAgentId = String(sourceActorRef.agentId ?? agentId)
    const lockedToAria = isAriaReleaseSourceLocked(agent)
    const normalized = {
        ...event,
        kind: "anomaly",
        settlementType: "release",
        ...(lockedToAria ? { anomalyEffect: "corruption" } : {}),
        ...(velina
            ? {
                anomalyEffect: "wind_corrosion",
                releaseSource: requestedProfileId || VELINA_DEFAULT_RELEASE_SOURCE,
            }
            : {
                triggerActorRef: {
                    agentId,
                    profileId: String(profile?.id ?? event?.triggerActorRef?.profileId ?? ""),
                },
                anomalySource: lockedToAria
                    ? { actorRef: { agentId } }
                    : {
                        ...source,
                        actorRef: {
                            ...sourceActorRef,
                            agentId: sourceAgentId,
                        },
                    },
            }),
    }
    delete normalized.previousAnomalyEffect
    delete normalized.disorderType
    delete normalized.elapsedSeconds
    delete normalized.procCount
    delete normalized.anomalyVariant
    if (velina) {
        delete normalized.triggerActorRef
        delete normalized.anomalySource
    }
    return normalized
}

export function evaluateReleaseExpression(node, context = {}) {
    if (!node || typeof node !== "object" || Array.isArray(node)) {
        throw new Error("异放公式节点必须是结构化对象。")
    }
    if (node.op) {
        return evaluateOperation(node, context)
    }
    if (!RELEASE_LEAF_KINDS.has(node.kind)) {
        throw new Error(`异放公式使用了不支持的节点：${node.kind ?? ""}`)
    }
    return evaluateLeaf(node, context)
}

export function evaluateReleaseExpressionInterval(node, context = {}) {
    if (!node || typeof node !== "object" || Array.isArray(node)) {
        throw new Error("异放公式节点必须是结构化对象。")
    }
    if (!node.op) {
        const unit = node.unit ?? "raw"
        let raw
        if (node.kind === "constant") {
            raw = intervalOf(node.value, "异放公式常量")
        } else if (node.kind === "triggerStat") {
            const panelKind = node.panel === "inCombat" ? "inCombat" : "outOfCombat"
            const stat = String(node.stat ?? "").trim()
            if (!stat) throw new Error("异放公式的触发者属性不能为空。")
            raw = intervalOf(context?.trigger?.[`${panelKind}Panel`]?.[stat] ?? 0, `触发者属性 ${stat}`)
        } else if (node.kind === "coreSkillScaling") {
            const field = String(node.field ?? "").trim()
            if (!field) throw new Error("异放公式的核心技倍率字段不能为空。")
            let value = context?.coreScalingRow?.[field]
            if (node.key && value !== null && typeof value === "object") {
                value = value?.[node.key === "eventElement" ? context?.eventElement : node.key]
            }
            raw = intervalOf(value, `核心技倍率 ${field}`)
        } else if (node.kind === "condition") {
            if (node.condition !== "stunned") {
                throw new Error(`异放公式使用了不支持的条件：${node.condition ?? ""}`)
            }
            raw = intervalOf(context?.event?.stunned === true ? node.whenTrue : node.whenFalse, "异放条件值")
        } else if (node.kind === "releaseModifier") {
            const modifier = releaseModifierKey(node)
            if (!modifier) throw new Error("异放公式的事件修正标识不能为空。")
            if (!RELEASE_MODIFIER_KEYS.has(modifier)) {
                throw new Error(`异放公式使用了不支持的事件修正：${modifier}`)
            }
            const bonus = releaseModifierInterval(context, modifier)
            raw = { min: Math.max(0, 1 + bonus.min), max: Math.max(0, 1 + bonus.max) }
            if (unit === "percent") {
                raw = { min: raw.min * 100, max: raw.max * 100 }
            }
        } else {
            throw new Error(`异放公式使用了不支持的叶节点：${node.kind ?? ""}`)
        }
        return convertIntervalUnit(raw, unit)
    }

    const operation = String(node.op ?? "")
    if (!RELEASE_OPERATIONS.has(operation)) {
        throw new Error(`异放公式使用了不支持的运算：${operation}`)
    }
    const args = Array.isArray(node.args) ? node.args : []
    const expected = operation === "floor" ? 1 : operation === "clamp" ? 3 : null
    if (expected !== null && args.length !== expected) {
        throw new Error(`异放公式运算 ${operation} 需要 ${expected} 个参数。`)
    }
    if (expected === null && args.length < 2) {
        throw new Error(`异放公式运算 ${operation} 至少需要 2 个参数。`)
    }
    const intervals = args.map(arg => evaluateReleaseExpressionInterval(arg, context))
    if (operation === "add") {
        return intervals.reduce((result, item) => ({ min: result.min + item.min, max: result.max + item.max }), { min: 0, max: 0 })
    }
    if (operation === "subtract") {
        return intervals.slice(1).reduce((result, item) => ({ min: result.min - item.max, max: result.max - item.min }), intervals[0])
    }
    if (operation === "multiply") {
        return intervals.reduce(multiplyIntervals, { min: 1, max: 1 })
    }
    if (operation === "divide") {
        return intervals.slice(1).reduce(divideIntervals, intervals[0])
    }
    if (operation === "max") {
        return { min: Math.max(...intervals.map(item => item.min)), max: Math.max(...intervals.map(item => item.max)) }
    }
    if (operation === "min") {
        return { min: Math.min(...intervals.map(item => item.min)), max: Math.min(...intervals.map(item => item.max)) }
    }
    if (operation === "clamp") {
        const values = []
        for (const value of [intervals[0].min, intervals[0].max]) {
            for (const lower of [intervals[1].min, intervals[1].max]) {
                for (const upper of [intervals[2].min, intervals[2].max]) {
                    values.push(clampValue(value, lower, upper))
                }
            }
        }
        return { min: Math.min(...values), max: Math.max(...values) }
    }
    return { min: Math.floor(intervals[0].min), max: Math.floor(intervals[0].max) }
}

export function evaluateAnomalyReleaseProfile(profile = {}, context = {}) {
    const resultMode = String(profile.resultMode ?? "")
    if (!RELEASE_RESULT_MODES.has(resultMode)) {
        throw new Error(`异放倍率模式无效：${resultMode}`)
    }
    const originalBaseMultiplier = Math.max(0, finiteNumber(context.originalBaseMultiplier, "原异常单次倍率"))
    const evaluated = evaluateReleaseExpression(profile.expression, context)
    const formulaValue = Math.max(0, evaluated.value)
    const finalBaseMultiplier = resultMode === "fixedAnomalyMultiplier"
        ? formulaValue
        : originalBaseMultiplier * formulaValue
    const releaseScale = originalBaseMultiplier > 0 ? finalBaseMultiplier / originalBaseMultiplier : 0
    return {
        profileId: String(profile.id ?? ""),
        profileLabel: localizedText(profile.name, profile.id),
        resultMode,
        originalBaseMultiplier,
        formulaValue,
        finalBaseMultiplier,
        releaseScale,
        trace: evaluated.trace,
    }
}

export function evaluateAnomalyReleaseProfileInterval(profile = {}, context = {}) {
    const resultMode = String(profile.resultMode ?? "")
    if (!RELEASE_RESULT_MODES.has(resultMode)) {
        throw new Error(`异放倍率模式无效：${resultMode}`)
    }
    const original = intervalOf(context.originalBaseMultiplier, "原异常单次倍率")
    const formula = evaluateReleaseExpressionInterval(profile.expression, context)
    const nonNegativeFormula = { min: Math.max(0, formula.min), max: Math.max(0, formula.max) }
    const finalBaseMultiplier = resultMode === "fixedAnomalyMultiplier"
        ? nonNegativeFormula
        : multiplyIntervals(original, nonNegativeFormula)
    return {
        resultMode,
        originalBaseMultiplier: original,
        formulaValue: nonNegativeFormula,
        finalBaseMultiplier,
    }
}

export function releaseFormulaStatDependencies(profile = {}) {
    const dependencies = new Set()
    const visit = node => {
        if (!node || typeof node !== "object" || Array.isArray(node)) return
        if (node.kind === "triggerStat" && node.stat) dependencies.add(String(node.stat))
        for (const arg of node.args ?? []) visit(arg)
    }
    visit(profile.expression)
    visit(profile.critRateBonusExpression)
    return [...dependencies]
}

export function validateAnomalyReleaseProfile(profile = {}) {
    const errors = []
    let conversionSourceCount = 0
    if (!String(profile.id ?? "").trim()) errors.push("异放倍率方案 ID 不能为空。")
    if (!RELEASE_RESULT_MODES.has(profile.resultMode)) errors.push("异放倍率方案的结果模式无效。")
    if (!Array.isArray(profile.supportedElements) || !profile.supportedElements.length) {
        errors.push("异放倍率方案必须至少支持一个伤害属性。")
    }
    if (profile.minCinemaLevel !== undefined && (!Number.isInteger(profile.minCinemaLevel)
        || profile.minCinemaLevel < 0 || profile.minCinemaLevel > 6)) {
        errors.push("异放方案最低影画必须是 0 至 6 的整数。")
    }
    if (profile.critDmgBonusPct !== undefined && (typeof profile.critDmgBonusPct !== "number"
        || !Number.isFinite(profile.critDmgBonusPct) || profile.critDmgBonusPct < 0)) {
        errors.push("异放方案额外暴击伤害必须是非负有限百分数。")
    }
    const validateNode = (node, path, allowWhiteBoxRole = true) => {
        if (!node || typeof node !== "object" || Array.isArray(node)) {
            errors.push(`${path} 必须是结构化公式节点。`)
            return
        }
        if (node.whiteBoxRole !== undefined) {
            if (!allowWhiteBoxRole) {
                errors.push(`${path}.whiteBoxRole 不能标记附加公式。`)
            } else if (!RELEASE_WHITE_BOX_ROLES.has(node.whiteBoxRole)) {
                errors.push(`${path}.whiteBoxRole 不是允许的白盒展示角色。`)
            } else if (node.op) {
                errors.push(`${path}.whiteBoxRole 只能标记公式叶节点。`)
            } else if (node.whiteBoxRole === "conversionSource") {
                conversionSourceCount += 1
            }
        }
        if (node.op) {
            if (node.skillCategoryId !== undefined || node.skillValues !== undefined) {
                errors.push(`${path} 技能等级数值表只能用于常量叶节点。`)
            }
            if (!RELEASE_OPERATIONS.has(node.op)) errors.push(`${path} 使用了不支持的运算。`)
            for (const [index, arg] of (node.args ?? []).entries()) validateNode(arg, `${path}.args[${index}]`, allowWhiteBoxRole)
            return
        }
        if (!RELEASE_LEAF_KINDS.has(node.kind)) errors.push(`${path} 使用了不支持的节点。`)
        if (node.cinemaValues !== undefined && (node.kind !== "constant"
            || !Array.isArray(node.cinemaValues) || node.cinemaValues.length !== 7
            || !node.cinemaValues.every(value => typeof value === "number" && Number.isFinite(value)))) {
            errors.push(`${path}.cinemaValues 必须是常量节点的 0 至 6 影共七个有限数值。`)
        }
        if (node.skillCategoryId !== undefined || node.skillValues !== undefined) {
            if (node.kind !== "constant" || !RELEASE_SKILL_CATEGORIES.has(node.skillCategoryId)) {
                errors.push(`${path}.skillCategoryId 必须是常量节点的普通攻击、闪避、支援技、特殊技或连携技类别。`)
            }
            if (!Array.isArray(node.skillValues) || node.skillValues.length !== 16
                || !node.skillValues.every(value => typeof value === "number" && Number.isFinite(value))) {
                errors.push(`${path}.skillValues 必须是 1 至 16 级共十六个有限数值。`)
            }
            if (node.cinemaValues !== undefined) errors.push(`${path} 不能同时使用技能等级与影画数值表。`)
        }
        if (!RELEASE_UNITS.has(node.unit)) errors.push(`${path}.unit 必须显式使用 raw、percent 或 decimal。`)
        if (node.kind === "triggerStat") {
            if (!RELEASE_TRIGGER_STATS.has(node.stat)) errors.push(`${path}.stat 不是允许的触发者属性。`)
            if (!["outOfCombat", "inCombat"].includes(node.panel)) errors.push(`${path}.panel 必须是 outOfCombat 或 inCombat。`)
        }
        if (node.kind === "coreSkillScaling" && !String(node.field ?? "").trim()) {
            errors.push(`${path}.field 不能为空。`)
        }
        if (node.kind === "releaseModifier") {
            const modifier = releaseModifierKey(node)
            if (!RELEASE_MODIFIER_KEYS.has(modifier)) {
                errors.push(`${path}.modifier 不是允许的异放事件修正。`)
            }
        }
        if (node.kind === "condition" && node.condition !== "stunned") {
            errors.push(`${path}.condition 目前只支持 stunned。`)
        }
    }
    validateNode(profile.expression, "expression")
    if (profile.critRateBonusExpression) validateNode(profile.critRateBonusExpression, "critRateBonusExpression", false)
    if (conversionSourceCount !== 1) errors.push("异放倍率方案必须且只能标记一个转换数据来源。")
    try {
        evaluateReleaseExpression(profile.expression, {
            trigger: { outOfCombatPanel: new Proxy({}, { get: () => 100 }), inCombatPanel: new Proxy({}, { get: () => 100 }) },
            coreScalingRow: new Proxy({}, { get: () => 100 }),
            event: { stunned: true },
            eventElement: profile.supportedElements?.[0] ?? "physical",
        })
    } catch (error) {
        errors.push(error instanceof Error ? error.message : String(error))
    }
    return errors
}

export function normalizeAnomalySourceSnapshot(snapshot = null) {
    if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) return null
    const preserved = structuredClone(snapshot)
    const panel = snapshot.panel && typeof snapshot.panel === "object" ? { ...snapshot.panel } : null
    const outOfCombatPanel = snapshot.outOfCombatPanel && typeof snapshot.outOfCombatPanel === "object"
        ? { ...snapshot.outOfCombatPanel }
        : panel ? { ...panel } : null
    const buffTotals = snapshot.buffTotals && typeof snapshot.buffTotals === "object"
        ? structuredClone(snapshot.buffTotals)
        : {}
    if (!panel || !outOfCombatPanel) return null
    return {
        ...preserved,
        schemaVersion: Number.isFinite(Number(snapshot.schemaVersion)) ? Number(snapshot.schemaVersion) : 1,
        agentId: String(snapshot.agentId ?? ""),
        agentLevel: Math.max(1, Number(snapshot.agentLevel ?? 60)),
        capturedAt: String(snapshot.capturedAt ?? ""),
        sourceConfigHash: String(snapshot.sourceConfigHash ?? ""),
        panel,
        outOfCombatPanel,
        buffTotals,
    }
}

/**
 * @param {{
 *   agentId?: string,
 *   agentLevel?: number,
 *   outOfCombatPanel?: Record<string, unknown>,
 *   inCombatPanel?: Record<string, unknown>,
 *   buffTotals?: Record<string, unknown>,
 *   capturedAt?: string,
 *   sourceConfigHash?: string,
 * }} [options]
 */
export function createAnomalySourceSnapshot({
    agentId,
    agentLevel = 60,
    outOfCombatPanel,
    inCombatPanel,
    buffTotals = {},
    capturedAt = new Date().toISOString(),
    sourceConfigHash = "",
} = {}) {
    return normalizeAnomalySourceSnapshot({
        schemaVersion: 1,
        agentId,
        agentLevel,
        capturedAt,
        sourceConfigHash,
        panel: inCombatPanel,
        outOfCombatPanel,
        buffTotals,
    })
}
