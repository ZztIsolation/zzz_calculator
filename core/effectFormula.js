import { evaluateFormulaExpression } from "./formulaEvaluator.js"

function normalizeBoundDir(boundDir = 0) {
    if (boundDir === true) return 1
    const numeric = Number(boundDir)
    return numeric > 0 ? 1 : numeric < 0 ? -1 : 0
}

function directionalBoundMargin(value) {
    return Math.max(1e-12, Math.abs(value) * 1e-13)
}

function applyBoundDir(value, boundDir = 0) {
    const dir = normalizeBoundDir(boundDir)
    if (!dir || !Number.isFinite(value)) return value
    const delta = directionalBoundMargin(value)
    return dir > 0 ? value + delta : value - delta
}

function floorWithBoundDir(value, boundDir = 0) {
    return Math.floor(applyBoundDir(value, boundDir))
}

function ceilWithBoundDir(value, boundDir = 0) {
    return Math.ceil(applyBoundDir(value, boundDir))
}

function roundWithBoundDir(value, boundDir = 0) {
    return Math.round(applyBoundDir(value, boundDir))
}

export function parseFormulaSourceBound(value) {
    if (value === undefined || value === null || value === "") {
        return { present: false, value: null, valid: true }
    }
    if (typeof value === "string") {
        const trimmed = value.trim()
        if (trimmed === "") {
            return { present: false, value: null, valid: true }
        }
        const numeric = Number(trimmed)
        if (!Number.isFinite(numeric)) {
            return { present: true, value: Number.NaN, valid: false }
        }
        return { present: true, value: numeric, valid: true }
    }
    if (typeof value === "number") {
        if (!Number.isFinite(value)) {
            return { present: true, value: Number.NaN, valid: false }
        }
        return { present: true, value, valid: true }
    }
    return { present: true, value: Number.NaN, valid: false }
}

export function parseFormulaSourceBounds(source = {}) {
    const minBound = parseFormulaSourceBound(source?.min)
    const maxBound = parseFormulaSourceBound(source?.max)
    const hasExplicitBlankOrNull = source?.min === null || source?.max === null
        || (typeof source?.min === "string" && source.min.trim() === "")
        || (typeof source?.max === "string" && source.max.trim() === "")
    const valid = minBound.valid && maxBound.valid
        && (minBound.value === null || maxBound.value === null || minBound.value <= maxBound.value)
    return {
        min: minBound.value,
        max: maxBound.value,
        hasMin: minBound.present,
        hasMax: maxBound.present,
        hasExplicitBlankOrNull,
        valid,
    }
}

function clampOptionalMinMax(value, min, max) {
    let result = value
    if (max !== null && max < result) {
        result = max
    }
    if (min !== null && min > result) {
        result = min
    }
    return result
}

function normalizeSourceScalar(inputValue, integer, boundDir) {
    const dir = normalizeBoundDir(boundDir)
    const numeric = Number(inputValue ?? 0)
    const finite = Number.isFinite(numeric) ? numeric : 0
    return integer ? roundWithBoundDir(finite, dir) : applyBoundDir(finite, dir)
}

export function applyFormulaSourceBounds(inputValue, min = null, max = null, integer = false, boundDir = 0) {
    return clampOptionalMinMax(normalizeSourceScalar(inputValue, integer, boundDir), min, max)
}

function normalizeSourceWithBounds(inputValue, source = {}, boundDir = 0) {
    const bounds = parseFormulaSourceBounds(source)
    const rawSourceValue = normalizeSourceScalar(inputValue, source?.integer === true, boundDir)
    const sourceValue = clampOptionalMinMax(rawSourceValue, bounds.min, bounds.max)
    return { rawSourceValue, sourceValue, bounds }
}

export function normalizeFormulaSourceInput(inputValue, source = {}, boundDir = 0) {
    const { rawSourceValue, sourceValue } = normalizeSourceWithBounds(inputValue, source, boundDir)
    return { rawSourceValue, sourceValue }
}

// Single shared preprocessing path for formula rules across ordinary evaluation,
// preview text, and evaluateInCombatFormulaRule (not used inside compiled per-candidate loops).
// Preserves the existing distinction:
// - panelRawSourceValue: unscaled, unrounded panel decimal (used by evaluateInCombatFormulaRule)
// - rawSourceValue: formula-unit, integer-rounded, unclamped value (used by resolveEffectRule)
// - readsPanel defaults to outOfCombatStat only, matching resolveEffectRule's initial pass.
export function prepareFormulaSourceInput(rule = {}, {
    panel = null,
    runtimeValue = undefined,
    fallbackSourceValue = 0,
    readsPanel = rule?.source?.kind === "outOfCombatStat",
    boundDir = 0,
} = {}) {
    const source = rule?.source ?? {}
    const panelSource = readsPanel ? formulaSourceValue(rule, panel) : null
    const inputSourceValue = readsPanel
        ? panelSource.sourceValue
        : Number(runtimeValue ?? source.defaultValue ?? fallbackSourceValue ?? 0)
    const normalized = normalizeSourceWithBounds(inputSourceValue, source, boundDir)
    return {
        panelRawSourceValue: readsPanel
            ? panelSource.rawSourceValue
            : (Number.isFinite(inputSourceValue) ? inputSourceValue : 0),
        inputSourceValue,
        rawSourceValue: normalized.rawSourceValue,
        sourceValue: normalized.sourceValue,
        sourceUnit: readsPanel ? panelSource.sourceUnit : (source.unit ?? "storedValue"),
        bounds: normalized.bounds,
    }
}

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

export function isInitialMasteryReleaseDamageRule(rule = {}) {
    return isOutOfCombatFormulaRule(rule) && rule.source?.stat === "anomalyMastery"
        && rule.source?.unit === "storedValue" && rule.stat === "anomalyDamageBonus"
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
    const rawEvaluator = x => Math.max(0, Math.min(cap, base + Math.max(x - threshold, 0) * rate))
    const wrapped = wrapOutOfCombatFormulaEvaluator(rule, rawEvaluator, expression, variable, parameters)
    return wrapped ? (rawMastery, boundDir = 0) => wrapped(rawMastery, boundDir) / 100 : null
}

// Compiles proven-monotone initial-mastery -> anomalyDamageBonus formulas (e.g. Promeia core passive)
// into a zero-allocation evaluator returning calc decimal (storedPercent / 100) for fixed-set & interval bounds.
export function compileInitialMasteryReleaseDamageFormula(rule = {}) {
    if (!isInitialMasteryReleaseDamageRule(rule)) return null
    const variable = String(rule.source?.variable ?? "x")
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(variable)) return null
    const parameters = formulaParameterValues(rule)
    if (Object.prototype.hasOwnProperty.call(parameters, variable)) return null
    const expression = String(rule.formula?.expression ?? "")
    const compact = expression.replace(/\s+/g, "")
    const resolveToken = token => Object.prototype.hasOwnProperty.call(parameters, token)
        ? parameters[token]
        : Number(token)

    let rawEvaluator = null
    const floorLinearMatch = compact.match(new RegExp(`^max\\(floor\\(${variable}\\)-${FORMULA_ATOM},0\\)\\*${FORMULA_ATOM}$`))
    if (floorLinearMatch) {
        const [threshold, rate] = floorLinearMatch.slice(1).map(resolveToken)
        if ([threshold, rate].every(Number.isFinite) && rate >= 0) {
            rawEvaluator = (x, boundDir = 0) => Math.max(floorWithBoundDir(x, boundDir) - threshold, 0) * rate
        }
    }
    if (!rawEvaluator) {
        const linearMatch = compact.match(new RegExp(`^max\\(${variable}-${FORMULA_ATOM},0\\)\\*${FORMULA_ATOM}$`))
        if (linearMatch) {
            const [threshold, rate] = linearMatch.slice(1).map(resolveToken)
            if ([threshold, rate].every(Number.isFinite) && rate >= 0) {
                rawEvaluator = x => Math.max(x - threshold, 0) * rate
            }
        }
    }
    if (!rawEvaluator) {
        const clampFloorMatch = compact.match(new RegExp(`^clamp\\(max\\(floor\\(${variable}\\)-${FORMULA_ATOM},0\\)\\*${FORMULA_ATOM},0,${FORMULA_ATOM}\\)$`))
        if (clampFloorMatch) {
            const [threshold, rate, cap] = clampFloorMatch.slice(1).map(resolveToken)
            if ([threshold, rate, cap].every(Number.isFinite) && rate >= 0 && cap >= 0) {
                rawEvaluator = (x, boundDir = 0) => Math.max(0, Math.min(cap, Math.max(floorWithBoundDir(x, boundDir) - threshold, 0) * rate))
            }
        }
    }
    if (!rawEvaluator) {
        const clampLinearMatch = compact.match(new RegExp(`^clamp\\(max\\(${variable}-${FORMULA_ATOM},0\\)\\*${FORMULA_ATOM},0,${FORMULA_ATOM}\\)$`))
        if (clampLinearMatch) {
            const [threshold, rate, cap] = clampLinearMatch.slice(1).map(resolveToken)
            if ([threshold, rate, cap].every(Number.isFinite) && rate >= 0 && cap >= 0) {
                rawEvaluator = x => Math.max(0, Math.min(cap, Math.max(x - threshold, 0) * rate))
            }
        }
    }
    if (!rawEvaluator) return null
    const wrapped = wrapOutOfCombatFormulaEvaluator(rule, rawEvaluator, expression, variable, parameters)
    return wrapped ? (rawMastery, boundDir = 0) => wrapped(rawMastery, boundDir) / 100 : null
}

function compileFormulaSourceConfig(source = {}) {
    const bounds = parseFormulaSourceBounds(source)
    if (!bounds.valid || bounds.hasExplicitBlankOrNull) {
        return null
    }
    const sourceIsPercent = sourceUnitIsPercent(source)
    return {
        min: bounds.min,
        max: bounds.max,
        integer: source?.integer === true,
        sourceIsPercent,
        sourceScale: sourceIsPercent ? 100 : 1,
    }
}

// A deliberately small, monotone subset of the existing expression language.
// Preserve the interpreter's operation order, including floor at FP boundaries.
// Unsupported expressions must retain the ordinary calculator fallback.
function wrapOutOfCombatFormulaEvaluator(rule, rawEvaluator, expression, variable, parameters) {
    const sourceConfig = compileFormulaSourceConfig(rule.source)
    if (!sourceConfig) {
        return null
    }
    const { min, max, integer, sourceScale } = sourceConfig
    const sampleInputs = [
        0, 0.5, 1.2, 1.4, 1.52, 1.56, 1.6, 1.76, 1.8, 2.496, 2.5, 2.808,
        3.432, 3.588, 3.6, 3.68, 3.7, 3.744, 4.0, 50, 70.4, 72, 100, 110, 149.9,
        150, 150.4, 150.9, 151, 154, 155, 155.5, 200, 248.64, 255, 300, 400,
        1000, 1500, 2083, 2266, 2500, 2963, 3000, 3429, 3500, 5000,
        15000, 16000, 20000, 24000, 25999, 26000, 27000, 30000,
    ]
    for (const x of sampleInputs) {
        let expected
        try {
            expected = evaluateFormulaExpression(expression, { [variable]: x, ...parameters })
        } catch {
            return null
        }
        const actual = rawEvaluator(x, 0)
        if (!Number.isFinite(expected) || !Number.isFinite(actual) || Math.abs(actual - expected) > 1e-9) {
            return null
        }
    }
    return (rawValue, boundDir = 0) => {
        const dir = normalizeBoundDir(boundDir)
        const value = Number(rawValue ?? 0)
        const scaled = Number.isFinite(value) ? value * sourceScale : 0
        return rawEvaluator(applyFormulaSourceBounds(scaled, min, max, integer, dir), dir)
    }
}

const MONOTONE_INITIAL_ENERGY_OUTPUT_STATS = new Set([
    "dmgBonus",
    "anomalyMasteryFlat",
    "atkFlat",
    "enemyDefIgnore",
    "enemyDefReduction",
    "physicalDefIgnore",
    "fireDefIgnore",
    "iceDefIgnore",
    "electricDefIgnore",
    "etherDefIgnore",
    "windDefIgnore",
])

export function compileInitialEnergyFormula(rule = {}) {
    if (!isOutOfCombatFormulaRule(rule)
        || rule.source?.stat !== "energyRegen"
        || !MONOTONE_INITIAL_ENERGY_OUTPUT_STATS.has(rule.stat)) return null
    const variable = rule.source.variable ?? "x"
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(variable)) return null
    const parameters = formulaParameterValues(rule)
    if (Object.prototype.hasOwnProperty.call(parameters, variable)) return null
    const atom = "([+-]?(?:[0-9]+(?:\\.[0-9]*)?|\\.[0-9]+)|[A-Za-z_][A-Za-z0-9_]*)"
    const expression = String(rule.formula?.expression ?? "")
    const compact = expression.replace(/\s+/g, "")
    const resolveToken = token =>
        Object.prototype.hasOwnProperty.call(parameters, token) ? parameters[token] : Number(token)

    // Pattern 1: clamp(floor(max(x - threshold, 0) / step [+ epsilon]) * rate, 0, cap) (e.g. Velina)
    const divPattern = new RegExp(`^clamp\\(floor\\(max\\(${variable}-${atom},0\\)/${atom}(?:\\+${atom})?\\)\\*${atom},0,${atom}\\)$`)
    const divMatch = compact.match(divPattern)
    if (divMatch) {
        const threshold = resolveToken(divMatch[1])
        const step = resolveToken(divMatch[2])
        const epsilon = divMatch[3] !== undefined ? resolveToken(divMatch[3]) : 0
        const rate = resolveToken(divMatch[4])
        const cap = resolveToken(divMatch[5])
        if (![threshold, step, epsilon, rate, cap].every(Number.isFinite) || step <= 0 || epsilon < 0 || rate < 0 || cap < 0) return null
        return wrapOutOfCombatFormulaEvaluator(
            rule,
            (x, boundDir = 0) => Math.max(0, Math.min(cap, floorWithBoundDir(Math.max(x - threshold, 0) / step + epsilon, boundDir) * rate)),
            expression,
            variable,
            parameters,
        )
    }

    // Pattern 2: clamp(floor(max(x - threshold, 0) * mult + offset) * rate, 0, cap) (e.g. Burnice P2+)
    const mulOffsetPattern = new RegExp(`^clamp\\(floor\\(max\\(${variable}-${atom},0\\)\\*${atom}\\+${atom}\\)\\*${atom},0,${atom}\\)$`)
    const mulMatch = compact.match(mulOffsetPattern)
    if (mulMatch) {
        const [threshold, mult, offset, rate, cap] = mulMatch.slice(1).map(resolveToken)
        if (![threshold, mult, offset, rate, cap].every(Number.isFinite) || mult <= 0 || offset < 0 || rate < 0 || cap < 0) return null
        return wrapOutOfCombatFormulaEvaluator(
            rule,
            (x, boundDir = 0) => Math.max(0, Math.min(cap, floorWithBoundDir(Math.max(x - threshold, 0) * mult + offset, boundDir) * rate)),
            expression,
            variable,
            parameters,
        )
    }

    // Pattern 3: clamp(floor(max(x - threshold, 0) / step [+ epsilon]) [* rate] + base, minVal, cap)
    // (e.g. Orphie core passive: energyRegen -> atkFlat; Xixifu core passive: energyRegen -> electricDefIgnore)
    const divBasePattern = new RegExp(
        `^clamp\\(floor\\(max\\(${variable}-${atom},0\\)/${atom}(?:\\+${atom})?\\)(?:\\*${atom})?\\+${atom},${atom},${atom}\\)$`,
    )
    const divBaseMatch = compact.match(divBasePattern)
    if (divBaseMatch) {
        const threshold = resolveToken(divBaseMatch[1])
        const step = resolveToken(divBaseMatch[2])
        const epsilon = divBaseMatch[3] !== undefined ? resolveToken(divBaseMatch[3]) : 0
        const rate = divBaseMatch[4] !== undefined ? resolveToken(divBaseMatch[4]) : 1
        const base = resolveToken(divBaseMatch[5])
        const minVal = resolveToken(divBaseMatch[6])
        const cap = resolveToken(divBaseMatch[7])
        if (![threshold, step, epsilon, rate, base, minVal, cap].every(Number.isFinite)
            || step <= 0 || epsilon < 0 || rate < 0 || cap < minVal) return null
        return wrapOutOfCombatFormulaEvaluator(
            rule,
            (x, boundDir = 0) => Math.max(minVal, Math.min(cap, floorWithBoundDir(Math.max(x - threshold, 0) / step + epsilon, boundDir) * rate + base)),
            expression,
            variable,
            parameters,
        )
    }

    return null
}

// Compiles proven-monotone outOfCombatStat formulas (energyRegen or anomalyMastery -> panel stat)
// so dense/scalar optimizer kernels can evaluate them without falling back to map scoring.
export function compileMonotonicOutOfCombatFormula(rule = {}) {
    if (!isOutOfCombatFormulaRule(rule)) return null
    const energyEval = compileInitialEnergyFormula(rule)
    if (energyEval) {
        return {
            sourceStat: "energyRegen",
            evaluate: energyEval,
        }
    }
    const sourceStat = String(rule.source?.stat ?? "").trim()
    if (!sourceStat) return null
    const variable = String(rule.source?.variable ?? "x")
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(variable)) return null
    const parameters = formulaParameterValues(rule)
    if (Object.prototype.hasOwnProperty.call(parameters, variable)) return null
    const expression = String(rule.formula?.expression ?? "")
    const compact = expression.replace(/\s+/g, "")
    const resolveToken = token =>
        Object.prototype.hasOwnProperty.call(parameters, token) ? parameters[token] : Number(token)

    // Pattern: max(x - threshold, 0) (e.g. Nangongyu core passive: anomalyMastery -> impactFlat)
    const maxSubPattern = new RegExp(`^max\\(${variable}-${FORMULA_ATOM},0\\)$`)
    const maxSubMatch = compact.match(maxSubPattern)
    if (maxSubMatch) {
        const threshold = resolveToken(maxSubMatch[1])
        if (!Number.isFinite(threshold)) return null
        const evaluate = wrapOutOfCombatFormulaEvaluator(
            rule,
            x => Math.max(x - threshold, 0),
            expression,
            variable,
            parameters,
        )
        return evaluate ? { sourceStat, evaluate } : null
    }

    // Pattern: max(floor(x) - threshold, 0) * rate (e.g. Promeia core passive: anomalyMastery -> anomalyProficiency)
    const floorLinearPattern = new RegExp(`^max\\(floor\\(${variable}\\)-${FORMULA_ATOM},0\\)\\*${FORMULA_ATOM}$`)
    const floorLinearMatch = compact.match(floorLinearPattern)
    if (floorLinearMatch) {
        const [threshold, rate] = floorLinearMatch.slice(1).map(resolveToken)
        if (![threshold, rate].every(Number.isFinite) || rate < 0) return null
        const evaluate = wrapOutOfCombatFormulaEvaluator(
            rule,
            (x, boundDir = 0) => Math.max(floorWithBoundDir(x, boundDir) - threshold, 0) * rate,
            expression,
            variable,
            parameters,
        )
        return evaluate ? { sourceStat, evaluate } : null
    }

    // Pattern: max(x - threshold, 0) * rate
    const uncappedLinearPattern = new RegExp(`^max\\(${variable}-${FORMULA_ATOM},0\\)\\*${FORMULA_ATOM}$`)
    const uncappedLinearMatch = compact.match(uncappedLinearPattern)
    if (uncappedLinearMatch) {
        const [threshold, rate] = uncappedLinearMatch.slice(1).map(resolveToken)
        if (![threshold, rate].every(Number.isFinite) || rate < 0) return null
        const evaluate = wrapOutOfCombatFormulaEvaluator(
            rule,
            x => Math.max(x - threshold, 0) * rate,
            expression,
            variable,
            parameters,
        )
        return evaluate ? { sourceStat, evaluate } : null
    }

    // Pattern: clamp(max(floor(x) - threshold, 0) * rate, 0, cap)
    const clampFloorLinearPattern = new RegExp(`^clamp\\(max\\(floor\\(${variable}\\)-${FORMULA_ATOM},0\\)\\*${FORMULA_ATOM},0,${FORMULA_ATOM}\\)$`)
    const clampFloorLinearMatch = compact.match(clampFloorLinearPattern)
    if (clampFloorLinearMatch) {
        const [threshold, rate, cap] = clampFloorLinearMatch.slice(1).map(resolveToken)
        if (![threshold, rate, cap].every(Number.isFinite) || rate < 0 || cap < 0) return null
        const evaluate = wrapOutOfCombatFormulaEvaluator(
            rule,
            (x, boundDir = 0) => Math.max(0, Math.min(cap, Math.max(floorWithBoundDir(x, boundDir) - threshold, 0) * rate)),
            expression,
            variable,
            parameters,
        )
        return evaluate ? { sourceStat, evaluate } : null
    }

    // Pattern: clamp(max(x - threshold, 0) * rate, 0, cap)
    const clampLinearPattern = new RegExp(`^clamp\\(max\\(${variable}-${FORMULA_ATOM},0\\)\\*${FORMULA_ATOM},0,${FORMULA_ATOM}\\)$`)
    const clampLinearMatch = compact.match(clampLinearPattern)
    if (clampLinearMatch) {
        const [threshold, rate, cap] = clampLinearMatch.slice(1).map(resolveToken)
        if (![threshold, rate, cap].every(Number.isFinite) || rate < 0 || cap < 0) return null
        const evaluate = wrapOutOfCombatFormulaEvaluator(
            rule,
            x => Math.max(0, Math.min(cap, Math.max(x - threshold, 0) * rate)),
            expression,
            variable,
            parameters,
        )
        return evaluate ? { sourceStat, evaluate } : null
    }

    // General structurally-proven monotonically non-decreasing compiler for linear/step/clamp formulas
    // (covers Yaojiayin, Lucy, Robin, Lucia, Zhao, Qianxia, Youye, Rina P2+, etc.).
    const generalRaw = compileMonotonicFormulaExpression(expression, variable, parameters)
    if (generalRaw) {
        const evaluate = wrapOutOfCombatFormulaEvaluator(
            rule,
            generalRaw,
            expression,
            variable,
            parameters,
        )
        return evaluate ? { sourceStat, evaluate } : null
    }

    return null
}

function tokenizeMonotonicFormula(expression) {
    const tokens = []
    let index = 0
    while (index < expression.length) {
        const char = expression[index]
        if (/\s/.test(char)) {
            index += 1
            continue
        }
        if (/[0-9.]/.test(char)) {
            const start = index
            index += 1
            while (index < expression.length && /[0-9.]/.test(expression[index])) index += 1
            const raw = expression.slice(start, index)
            if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw)) return null
            tokens.push({ type: "number", value: Number(raw) })
            continue
        }
        if (/[A-Za-z_]/.test(char)) {
            const start = index
            index += 1
            while (index < expression.length && /[A-Za-z0-9_]/.test(expression[index])) index += 1
            tokens.push({ type: "identifier", value: expression.slice(start, index) })
            continue
        }
        if ("+-*/(),".includes(char)) {
            tokens.push({ type: char, value: char })
            index += 1
            continue
        }
        return null
    }
    tokens.push({ type: "eof" })
    return tokens
}

// Statically proves non-decreasing monotonicity in `variable` over all real inputs
// via structural induction and compiles directly into a zero-allocation JS closure.
// Rejects subtraction of variable expressions, negative multipliers, division by variable,
// and nonlinear products (e.g. x * x).
export function compileMonotonicFormulaExpression(expression, variable, parameters) {
    const tokens = tokenizeMonotonicFormula(String(expression ?? ""))
    if (!tokens) return null
    let pos = 0
    const peek = () => tokens[pos]
    const consume = type => {
        if (peek().type !== type) return false
        pos += 1
        return true
    }
    const constNode = value => (Number.isFinite(value) ? { isConst: true, value, fn: () => value } : null)
    const varNode = () => ({ isConst: false, value: 0, fn: x => x })

    function parseExpr() {
        let left = parseTerm()
        if (!left) return null
        while (peek().type === "+" || peek().type === "-") {
            const op = peek().type
            pos += 1
            const right = parseTerm()
            if (!right) return null
            if (left.isConst && right.isConst) {
                left = constNode(op === "+" ? left.value + right.value : left.value - right.value)
                if (!left) return null
            } else if (op === "+") {
                const lFn = left.fn
                const rFn = right.fn
                if (left.isConst) {
                    const c = left.value
                    left = { isConst: false, value: 0, fn: (x, boundDir = 0) => c + rFn(x, boundDir) }
                } else if (right.isConst) {
                    const c = right.value
                    left = { isConst: false, value: 0, fn: (x, boundDir = 0) => lFn(x, boundDir) + c }
                } else {
                    left = { isConst: false, value: 0, fn: (x, boundDir = 0) => lFn(x, boundDir) + rFn(x, boundDir) }
                }
            } else {
                // Subtracting a non-constant breaks guaranteed non-decreasing monotonicity.
                if (!right.isConst) return null
                const lFn = left.fn
                const c = right.value
                left = { isConst: false, value: 0, fn: (x, boundDir = 0) => lFn(x, boundDir) - c }
            }
        }
        return left
    }

    function parseTerm() {
        let left = parseUnary()
        if (!left) return null
        while (peek().type === "*" || peek().type === "/") {
            const op = peek().type
            pos += 1
            const right = parseUnary()
            if (!right) return null
            if (left.isConst && right.isConst) {
                if (op === "/" && right.value === 0) return null
                left = constNode(op === "*" ? left.value * right.value : left.value / right.value)
                if (!left) return null
            } else if (op === "*") {
                if (left.isConst && left.value >= 0) {
                    const c = left.value
                    const rFn = right.fn
                    left = c === 0 ? constNode(0) : { isConst: false, value: 0, fn: (x, boundDir = 0) => c * rFn(x, boundDir) }
                } else if (right.isConst && right.value >= 0) {
                    const c = right.value
                    const lFn = left.fn
                    left = c === 0 ? constNode(0) : { isConst: false, value: 0, fn: (x, boundDir = 0) => lFn(x, boundDir) * c }
                } else {
                    return null
                }
            } else {
                if (!right.isConst || right.value <= 0) return null
                const c = right.value
                const lFn = left.fn
                left = { isConst: false, value: 0, fn: (x, boundDir = 0) => lFn(x, boundDir) / c }
            }
        }
        return left
    }

    function parseUnary() {
        if (consume("+")) return parseUnary()
        if (consume("-")) {
            const inner = parseUnary()
            if (!inner || !inner.isConst) return null
            return constNode(-inner.value)
        }
        return parsePrimary()
    }

    function parsePrimary() {
        const tok = peek()
        if (tok.type === "number") {
            pos += 1
            return constNode(tok.value)
        }
        if (tok.type === "(") {
            pos += 1
            const inner = parseExpr()
            if (!inner || !consume(")")) return null
            return inner
        }
        if (tok.type === "identifier") {
            pos += 1
            if (consume("(")) {
                const args = []
                if (!consume(")")) {
                    do {
                        const arg = parseExpr()
                        if (!arg) return null
                        args.push(arg)
                    } while (consume(","))
                    if (!consume(")")) return null
                }
                const name = tok.value
                if ((name === "floor" || name === "ceil" || name === "round") && args.length === 1) {
                    const op = name === "floor"
                        ? floorWithBoundDir
                        : name === "ceil"
                            ? ceilWithBoundDir
                            : roundWithBoundDir
                    const a = args[0]
                    return a.isConst ? constNode(op(a.value, 0)) : { isConst: false, value: 0, fn: (x, boundDir = 0) => op(a.fn(x, boundDir), boundDir) }
                }
                if ((name === "min" || name === "max") && args.length >= 1) {
                    const op = Math[name]
                    if (args.every(a => a.isConst)) return constNode(op(...args.map(a => a.value)))
                    if (args.length === 2) {
                        const a = args[0]
                        const b = args[1]
                        if (a.isConst) {
                            const c = a.value
                            const bFn = b.fn
                            return { isConst: false, value: 0, fn: (x, boundDir = 0) => op(c, bFn(x, boundDir)) }
                        }
                        if (b.isConst) {
                            const aFn = a.fn
                            const c = b.value
                            return { isConst: false, value: 0, fn: (x, boundDir = 0) => op(aFn(x, boundDir), c) }
                        }
                        const aFn = a.fn
                        const bFn = b.fn
                        return { isConst: false, value: 0, fn: (x, boundDir = 0) => op(aFn(x, boundDir), bFn(x, boundDir)) }
                    }
                    const fns = args.map(a => a.fn)
                    return {
                        isConst: false,
                        value: 0,
                        fn: (x, boundDir = 0) => {
                            let acc = fns[0](x, boundDir)
                            for (let i = 1; i < fns.length; i += 1) acc = op(acc, fns[i](x, boundDir))
                            return acc
                        },
                    }
                }
                if (name === "clamp" && args.length === 3) {
                    const [a, lo, hi] = args
                    if (!lo.isConst || !hi.isConst || lo.value > hi.value) return null
                    const loVal = lo.value
                    const hiVal = hi.value
                    if (a.isConst) return constNode(Math.max(loVal, Math.min(hiVal, a.value)))
                    const aFn = a.fn
                    return { isConst: false, value: 0, fn: (x, boundDir = 0) => Math.max(loVal, Math.min(hiVal, aFn(x, boundDir))) }
                }
                return null
            }
            if (tok.value === variable) return varNode()
            if (Object.prototype.hasOwnProperty.call(parameters, tok.value)) {
                return constNode(Number(parameters[tok.value]))
            }
            return null
        }
        return null
    }

    const root = parseExpr()
    if (!root || peek().type !== "eof") return null
    return root.fn
}

// Compiles proven-monotone inCombatStat dynamic formulas into zero-allocation JS functions.
// Returns { sourceStat, sourceIsPercent, evaluate(rawPanelValue) => calcValue } or null.
export function compileMonotonicInCombatFormula(rule = {}) {
    if (!isInCombatFormulaRule(rule)) return null
    const sourceStat = String(rule.source?.stat ?? "").trim()
    if (!isAllowedInCombatFormulaSourceStat(sourceStat)) return null
    const variable = String(rule.source?.variable ?? "x")
    if (variable !== "x") return null
    const parameters = formulaParameterValues(rule)
    if (Object.prototype.hasOwnProperty.call(parameters, "x")) return null
    const expression = String(rule.formula?.expression ?? "").trim()
    const compact = expression.replace(/\s+/g, "")
    const resolveToken = token =>
        Object.prototype.hasOwnProperty.call(parameters, token) ? parameters[token] : Number(token)

    let rawEval = null

    // 1. x * rate (e.g. Jane Doe core passive: AP -> anomalyCritRate)
    const mulMatch = compact.match(new RegExp(`^x\\*${FORMULA_ATOM}$`))
    if (mulMatch) {
        const rate = resolveToken(mulMatch[1])
        if (Number.isFinite(rate) && rate >= 0) {
            rawEval = x => x * rate
        }
    }

    // 2. clamp(max(x - threshold, 0) * rate, 0, cap) (e.g. Jane C1, Jane frenzy, Blood Marrow)
    if (!rawEval) {
        const m = compact.match(new RegExp(`^clamp\\(max\\(x-${FORMULA_ATOM},0\\)\\*${FORMULA_ATOM},0,${FORMULA_ATOM}\\)$`))
        if (m) {
            const [threshold, rate, cap] = m.slice(1).map(resolveToken)
            if ([threshold, rate, cap].every(Number.isFinite) && rate >= 0 && cap >= 0) {
                rawEval = x => Math.max(0, Math.min(cap, Math.max(x - threshold, 0) * rate))
            }
        }
    }

    // 3. max(x - threshold, 0) * rate (e.g. uncapped Blood Marrow)
    if (!rawEval) {
        const m = compact.match(new RegExp(`^max\\(x-${FORMULA_ATOM},0\\)\\*${FORMULA_ATOM}$`))
        if (m) {
            const [threshold, rate] = m.slice(1).map(resolveToken)
            if ([threshold, rate].every(Number.isFinite) && rate >= 0) {
                rawEval = x => Math.max(x - threshold, 0) * rate
            }
        }
    }

    // 4. min(max(x, 0), cap) * rate (e.g. Severian: critRate -> atkFlat)
    if (!rawEval) {
        const m = compact.match(new RegExp(`^min\\(max\\(x,0\\),${FORMULA_ATOM}\\)\\*${FORMULA_ATOM}$`))
        if (m) {
            const [cap, rate] = m.slice(1).map(resolveToken)
            if ([cap, rate].every(Number.isFinite) && cap >= 0 && rate >= 0) {
                rawEval = x => Math.min(Math.max(x, 0), cap) * rate
            }
        }
    }

    // 5. clamp(floor(x / threshold), 0, cap) * rate (e.g. Evelyn: critRate -> skillMultiplierScaleBonus)
    if (!rawEval) {
        const m = compact.match(new RegExp(`^clamp\\(floor\\(x/${FORMULA_ATOM}\\),0,${FORMULA_ATOM}\\)\\*${FORMULA_ATOM}$`))
        if (m) {
            const [threshold, cap, rate] = m.slice(1).map(resolveToken)
            if ([threshold, cap, rate].every(Number.isFinite) && threshold > 0 && cap >= 0 && rate >= 0) {
                rawEval = (x, boundDir = 0) => Math.max(0, Math.min(cap, floorWithBoundDir(x / threshold, boundDir))) * rate
            }
        }
    }

    // 6. clamp(floor(max(x, 0) / step) * rate, 0, cap) (e.g. Burnice core passive: AP -> skill dmgBonus)
    if (!rawEval) {
        const m = compact.match(new RegExp(`^clamp\\(floor\\(max\\(x,0\\)/${FORMULA_ATOM}\\)\\*${FORMULA_ATOM},0,${FORMULA_ATOM}\\)$`))
        if (m) {
            const [step, rate, cap] = m.slice(1).map(resolveToken)
            if ([step, rate, cap].every(Number.isFinite) && step > 0 && rate >= 0 && cap >= 0) {
                rawEval = (x, boundDir = 0) => Math.max(0, Math.min(cap, floorWithBoundDir(Math.max(x, 0) / step, boundDir) * rate))
            }
        }
    }

    // 7. max(x, 0) * rate or max(x, 0) * (a + b) (e.g. Soldier 0 - Anby: in-combat critDmg -> followUp critDmg)
    if (!rawEval) {
        const m = compact.match(new RegExp(`^max\\(x,0\\)\\*(?:${FORMULA_ATOM}|\\(${FORMULA_ATOM}\\+${FORMULA_ATOM}\\))$`))
        if (m) {
            const rate = m[1] !== undefined
                ? resolveToken(m[1])
                : resolveToken(m[2]) + resolveToken(m[3])
            if (Number.isFinite(rate) && rate >= 0) {
                rawEval = x => Math.max(x, 0) * rate
            }
        }
    }

    if (!rawEval) {
        rawEval = compileMonotonicFormulaExpression(expression, "x", parameters)
    }

    if (!rawEval) return null

    const sourceConfig = compileFormulaSourceConfig(rule.source)
    if (!sourceConfig) return null
    const { min, max, integer, sourceIsPercent, sourceScale } = sourceConfig

    // Verify exact agreement against the reference formula interpreter on representative inputs.
    const samples = [0, 10, 50, 79.9, 80, 80.1, 100, 119.9, 120, 120.1, 200, 300, 420, 600]
    for (const x of samples) {
        let expected
        try {
            expected = evaluateFormulaExpression(expression, { x, ...parameters })
        } catch {
            return null
        }
        const actual = rawEval(x, 0)
        if (!Number.isFinite(expected) || !Number.isFinite(actual) || Math.abs(actual - expected) > 1e-9) {
            return null
        }
    }

    const isStoredPercent = (rule.formula?.valueUnit ?? "storedValue") === "storedPercent"
    return {
        sourceStat,
        sourceIsPercent,
        evaluate(rawPanelValue, boundDir = 0) {
            const dir = normalizeBoundDir(boundDir)
            const numeric = Number(rawPanelValue ?? 0)
            const rawSource = Number.isFinite(numeric) ? numeric * sourceScale : 0
            const sourceValue = applyFormulaSourceBounds(rawSource, min, max, integer, dir)
            const formulaValue = rawEval(sourceValue, dir)
            return isStoredPercent ? formulaValue / 100 : formulaValue
        },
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
    if (sourceType === "self" && rule.stat === "critDmg"
        && rule.source?.stat === "critDmg" && rule.source?.unit === "storedPercent") {
        return target === "skill" && rule.formula?.valueUnit === "storedPercent"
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
    const source = prepareFormulaSourceInput(rule, { panel, readsPanel: true, boundDir: 0 })
    const { sourceValue } = source
    const parameterValues = formulaParameterValues(rule)
    const formulaValue = evaluateFormulaExpression(expression, {
        x: sourceValue,
        ...parameterValues,
    })
    const valueUnit = rule.formula?.valueUnit ?? "storedValue"
    const value = valueUnit === "storedPercent" ? formulaValue / 100 : formulaValue
    return {
        ...rule,
        sourceValue,
        rawSourceValue: source.panelRawSourceValue,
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
