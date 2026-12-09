import { evaluateFormulaExpression } from "./formulaEvaluator.js"

// Static panel values precede dynamic formulas. AP/CRIT Rate -> flat ATK conversions run
// before damage/crit formulas; neither source can be produced by these rules. Output-only
// damage and crit modifiers are excluded to prevent dependency cycles.
export const IN_COMBAT_FORMULA_SOURCE_STATS = Object.freeze([
    "hp",
    "atk",
    "def",
    "critRate",
    "critDmg",
    "impact",
    "anomalyProficiency",
    "anomalyMastery",
    "energyRegen",
    "penFlat",
    "penRatio",
])

export const IN_COMBAT_FORMULA_SOURCE_TYPES = Object.freeze([
    "self",
    "wEngine",
    "driveDisc4pc",
])

const IN_COMBAT_FORMULA_SOURCE_STAT_SET = new Set(IN_COMBAT_FORMULA_SOURCE_STATS)
const IN_COMBAT_FORMULA_SOURCE_TYPE_SET = new Set(IN_COMBAT_FORMULA_SOURCE_TYPES)
const PARAMETER_NAME_PATTERN = /^[A-Za-z][A-Za-z0-9_]*$/

function commonAnomalyCritTarget(rule = {}) {
    const target = rule.target
    if (target?.kind !== "anomaly") return false
    const types = Array.isArray(target.settlementTypes)
        ? target.settlementTypes
        : [target.settlementType ?? "attribute"]
    return types.length > 0 && types.every(type => ["attribute", "turbulence", "release"].includes(type))
}

export function isInCombatFormulaRule(rule = {}) {
    return rule?.type === "formula" && rule?.source?.kind === "inCombatStat"
}

export function isOutOfCombatFormulaRule(rule = {}) {
    return rule?.type === "formula" && rule?.source?.kind === "outOfCombatStat"
}

export function isInitialMasteryAnomalyCritRule(rule = {}) {
    return isOutOfCombatFormulaRule(rule) && rule.source?.stat === "anomalyMastery"
        && rule.source?.unit === "storedValue" && rule.stat === "anomalyCritRate"
        && commonAnomalyCritTarget(rule)
        && rule.formula?.valueUnit === "storedPercent" && (rule.mode ?? "flat") === "flat"
}

const FORMULA_ATOM = "([+-]?(?:[0-9]+(?:\\.[0-9]*)?|\\.[0-9]+)|[A-Za-z_][A-Za-z0-9_]*)"

// Compiles the initial-mastery -> anomaly CRIT conversion clamp into a
// monotone evaluator. Only the exact whitelisted shape is accepted; the
// returned function yields the same storedPercent/100 value as the ordinary
// dynamic-formula path, so the strict optimizer can use the aggregate
// out-of-combat mastery as a provable interval upper bound.
export function compileInitialMasteryAnomalyCritFormula(rule = {}) {
    if (!isInitialMasteryAnomalyCritRule(rule)) return null
    const variable = String(rule.source?.variable ?? "x")
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(variable)) return null
    const parameters = formulaParameterValues(rule)
    if (Object.prototype.hasOwnProperty.call(parameters, variable)) return null
    const expression = String(rule.formula?.expression ?? "")
    const compact = expression.replace(/\s+/g, "")
    const pattern = new RegExp(
        `^clamp\\(${FORMULA_ATOM}\\+max\\(${variable}-${FORMULA_ATOM},0\\)\\*${FORMULA_ATOM},0,${FORMULA_ATOM}\\)$`,
    )
    const match = compact.match(pattern)
    if (!match) return null
    const resolveToken = token => Object.prototype.hasOwnProperty.call(parameters, token)
        ? parameters[token]
        : Number(token)
    const [base, threshold, rate, cap] = match.slice(1).map(resolveToken)
    if (![base, threshold, rate, cap].every(Number.isFinite) || rate < 0 || cap < 0) return null
    try {
        evaluateFormulaExpression(expression, { [variable]: 0, ...parameters })
    } catch {
        return null
    }
    const evaluate = rawMastery => {
        const value = Number(rawMastery ?? 0)
        const x = Number.isFinite(value) ? value : 0
        return Math.max(0, Math.min(cap, base + Math.max(x - threshold, 0) * rate)) / 100
    }
    for (const x of [0, 50, 100, 154, 155, 155.5, 200, 255, 400]) {
        const expected = evaluateFormulaExpression(expression, { [variable]: x, ...parameters })
        if (!Number.isFinite(expected) || Math.abs(evaluate(x) * 100 - expected) > 1e-9) {
            return null
        }
    }
    return evaluate
}

// A deliberately small, monotone subset of the existing expression language.
// Preserve the interpreter's operation order, including floor at FP boundaries.
// Unsupported expressions must retain the ordinary calculator fallback.
export function compileInitialEnergyFormula(rule = {}) {
    if (!isOutOfCombatFormulaRule(rule)
        || rule.source?.stat !== "energyRegen"
        || !["dmgBonus", "anomalyMasteryFlat"].includes(rule.stat)) return null
    const variable = rule.source.variable ?? "x"
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(variable)) return null
    const parameters = formulaParameterValues(rule)
    if (Object.prototype.hasOwnProperty.call(parameters, variable)) return null
    const atom = "([+-]?(?:[0-9]+(?:\\.[0-9]*)?|\\.[0-9]+)|[A-Za-z_][A-Za-z0-9_]*)"
    const pattern = new RegExp(`^clamp\\(floor\\(max\\(${variable}-${atom},0\\)/${atom}(?:\\+${atom})?\\)\\*${atom},0,${atom}\\)$`)
    const expression = String(rule.formula?.expression ?? "")
    const match = expression.replace(/\s+/g, "").match(pattern)
    if (!match) return null
    const resolveToken = token => Object.prototype.hasOwnProperty.call(parameters, token)
        ? parameters[token]
        : Number(token)
    const threshold = resolveToken(match[1])
    const step = resolveToken(match[2])
    const epsilon = match[3] !== undefined ? resolveToken(match[3]) : 0
    const rate = resolveToken(match[4])
    const cap = resolveToken(match[5])
    if (![threshold, step, epsilon, rate, cap].every(Number.isFinite) || step <= 0 || epsilon < 0 || rate < 0 || cap < 0) return null
    // Validate before removing whitespace, so e.g. "1 .2" cannot become "1.2".
    try {
        evaluateFormulaExpression(expression, { [variable]: 0, ...parameters })
    } catch {
        return null
    }
    const source = rule.source
    const min = Number(source.min)
    const max = Number(source.max)
    const percent = source.unit === "storedPercent"
    return rawValue => {
        const value = Number(rawValue ?? 0)
        const input = Number.isFinite(value) ? value * (percent ? 100 : 1) : 0
        const rounded = source.integer === true ? Math.round(input) : input
        const x = Math.max(Number.isFinite(min) ? min : rounded, Math.min(Number.isFinite(max) ? max : rounded, rounded))
        return Math.max(0, Math.min(cap, Math.floor(Math.max(x - threshold, 0) / step + epsilon) * rate))
    }
}

export function formulaSourceValue(rule = {}, panel = {}) {
    const source = rule.source ?? {}
    const rawSourceValue = Number(panel?.[source.stat] ?? 0)
    const sourceValue = sourceUnitIsPercent(source) ? rawSourceValue * 100 : rawSourceValue
    return {
        rawSourceValue: Number.isFinite(rawSourceValue) ? rawSourceValue : 0,
        sourceValue: Number.isFinite(sourceValue) ? sourceValue : 0,
        sourceUnit: source.unit ?? "storedValue",
    }
}

export function isAllowedInCombatFormulaSourceStat(stat) {
    return IN_COMBAT_FORMULA_SOURCE_STAT_SET.has(String(stat ?? "").trim())
}

export function isAllowedInCombatFormulaSourceType(sourceType) {
    return IN_COMBAT_FORMULA_SOURCE_TYPE_SET.has(String(sourceType ?? "").trim())
}

export function isAllowedSkillMultiplierScaleFormula(rule = {}, sourceType = "self") {
    return sourceType === "self"
        && (rule.target?.kind ?? "default") === "skill"
        && rule.source?.stat === "critRate"
        && rule.source?.unit === "storedPercent"
        && rule.formula?.valueUnit === "storedPercent"
}

// Panel feedback is intentionally limited: proficiency and global CRIT Rate are
// complete before this phase and cannot be produced by these rules. Resolve ATK
// before damage rules; event-specific CRIT Rate never feeds the panel conversion.
export function isAllowedInCombatFormulaOutput(rule = {}, sourceType = "self") {
    if ((rule.mode ?? "flat") !== "flat") return false
    const target = rule.target?.kind ?? "default"
    if (rule.stat === "skillMultiplierScaleBonus") {
        return isAllowedSkillMultiplierScaleFormula(rule, sourceType)
    }
    if (rule.stat === "dmgBonus") {
        // Self-sourced damage bonuses may target one specific move (for example a
        // proficiency-scaled tick). They become event modifiers instead of panel stats.
        return target === "default" || (sourceType === "self" && target === "skill")
    }
    if (sourceType === "self" && rule.stat === "atkFlat"
        && rule.source?.stat === "critRate" && rule.source?.unit === "storedPercent") {
        return target === "default" && rule.formula?.valueUnit === "storedValue"
    }
    if (sourceType !== "self" || rule.source?.stat !== "anomalyProficiency"
        || rule.source?.unit !== "storedValue") return false
    if (rule.stat === "atkFlat") {
        return target === "default" && rule.formula?.valueUnit === "storedValue"
    }
    return rule.stat === "anomalyCritRate" && target === "anomaly"
        && commonAnomalyCritTarget(rule)
        && rule.formula?.valueUnit === "storedPercent"
}

export function formulaParameterDefaults(rule = {}) {
    const parameters = rule?.formula?.parameters
    if (!parameters || typeof parameters !== "object" || Array.isArray(parameters)) {
        return {}
    }
    return Object.fromEntries(Object.entries(parameters)
        .filter(([name, value]) => PARAMETER_NAME_PATTERN.test(name) && name !== "x" && Number.isFinite(Number(value)))
        .map(([name, value]) => [name, Number(value)]))
}

export function formulaParameterNames(rule = {}) {
    return Object.keys(formulaParameterDefaults(rule))
}

export function formulaModificationValues(rule = {}) {
    const values = rule?.formula?.modificationValues
    if (!values || typeof values !== "object" || Array.isArray(values)) {
        return {}
    }
    return Object.fromEntries(Object.entries(values)
        .filter(([name, list]) => PARAMETER_NAME_PATTERN.test(name)
            && name !== "x"
            && Array.isArray(list)
            && list.length > 0
            && list.every(value => Number.isFinite(Number(value))))
        .map(([name, list]) => [name, list.map(value => Number(value))]))
}

export function formulaParameterValues(rule = {}) {
    const defaults = formulaParameterDefaults(rule)
    const values = formulaModificationValues(rule)
    return Object.fromEntries(Object.entries(defaults).map(([name, value]) => [
        name,
        Number.isFinite(Number(rule?.formula?.parameters?.[name]))
            ? Number(rule.formula.parameters[name])
            : Number.isFinite(Number(values[name]?.[0]))
                ? Number(values[name][0])
                : value,
    ]))
}

export function formulaParameterModificationValues(rule = {}) {
    return formulaModificationValues(rule)
}

export function materializeFormulaRuleForModificationLevel(rule = {}, level, minLevel = 1) {
    if (!rule || rule.type !== "formula") {
        return rule
    }
    const modificationValues = formulaModificationValues(rule)
    if (!Object.keys(modificationValues).length) {
        return rule
    }
    const numericLevel = Number.isFinite(Number(level)) ? Math.trunc(Number(level)) : Number(minLevel)
    const index = Math.max(0, numericLevel - Number(minLevel))
    const parameters = {
        ...formulaParameterDefaults(rule),
    }
    for (const [name, values] of Object.entries(modificationValues)) {
        const value = Number(values[Math.min(index, values.length - 1)])
        if (Number.isFinite(value)) {
            parameters[name] = value
        }
    }
    return {
        ...rule,
        formula: {
            ...(rule.formula ?? {}),
            parameters,
        },
    }
}

function sourceUnitIsPercent(source = {}) {
    return source.unit === "storedPercent"
}

export function inCombatFormulaSourceValue(rule = {}, panel = {}) {
    return formulaSourceValue(rule, panel)
}

export function evaluateInCombatFormulaRule(rule = {}, panel = {}) {
    if (!isInCombatFormulaRule(rule)) {
        return null
    }
    const expression = String(rule.formula?.expression ?? "").trim()
    const source = inCombatFormulaSourceValue(rule, panel)
    const parameterValues = formulaParameterValues(rule)
    const formulaValue = evaluateFormulaExpression(expression, {
        x: source.sourceValue,
        ...parameterValues,
    })
    const valueUnit = rule.formula?.valueUnit ?? "storedValue"
    const value = valueUnit === "storedPercent" ? formulaValue / 100 : formulaValue
    return {
        ...rule,
        sourceValue: source.sourceValue,
        rawSourceValue: source.rawSourceValue,
        sourceUnit: source.sourceUnit,
        parameterValues,
        expression,
        formulaValue,
        valueUnit,
        value,
        dynamic: true,
    }
}

export function formulaExpressionVariables(rule = {}) {
    return ["x", ...formulaParameterNames(rule)]
}

export function migrateLegacySharpOverflowEffect(effect = {}) {
    const effects = Array.isArray(effect?.effects) ? effect.effects : []
    const rateRule = effects.find(rule => rule?.stat === "sharpOverflowPerCritRate"
        && rule?.id === "marrow-overflow-rate")
    const capRule = effects.find(rule => rule?.stat === "sharpOverflowCap"
        && rule?.id === "marrow-overflow-cap")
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
