import { isPercentPanelStat } from "./panelStats.js"
import { compareRankingScalar } from "./optimizer-ranking.js"
import { evaluateFormulaExpression } from "./formulaEvaluator.js"
import { compileMonotonicFormulaExpression } from "./effectFormula.js"
import { materializeCorePassiveScalingEffect } from "./corePassiveScaling.js"
import { materializePotentialVisionEffect, normalizePotentialLevel } from "./potentialVision.js"
import {
    applySharedMechanismFormulaModifiers,
    findSharedMechanism,
    materializeSelfMechanismSkillBuff,
    projectAgentSelfMechanismBuffs,
    sharedMechanismsOf,
} from "./sharedMechanism.js"

export const OPTIMIZER_OBJECTIVE_MODES = Object.freeze(["damage", "priority"])
export const PRIORITY_TARGET_SOURCE_KINDS = Object.freeze(["mechanismCap"])
export const MAX_OPTIMIZATION_PRIORITIES = 5
export const PRIORITY_REACH_EPSILON = 1e-11

export const SUPPORTED_PRIORITY_STATS = Object.freeze([
    { key: "hp", group: "基础", precision: 0, step: 100, specialty: "" },
    { key: "atk", group: "基础", precision: 0, step: 50, specialty: "" },
    { key: "def", group: "基础", precision: 0, step: 50, specialty: "" },
    { key: "impact", group: "基础", precision: 1, step: 1, specialty: "" },
    { key: "critRate", group: "暴击与穿透", precision: 1, step: 1, specialty: "" },
    { key: "critDmg", group: "暴击与穿透", precision: 1, step: 1, specialty: "" },
    { key: "penFlat", group: "暴击与穿透", precision: 0, step: 1, specialty: "" },
    { key: "penRatio", group: "暴击与穿透", precision: 1, step: 1, specialty: "" },
    { key: "anomalyProficiency", group: "异常与能量", precision: 0, step: 10, specialty: "" },
    { key: "anomalyMastery", group: "异常与能量", precision: 0, step: 1, specialty: "" },
    { key: "energyRegen", group: "异常与能量", precision: 2, step: 0.01, specialty: "" },
    { key: "sheerForce", group: "命破", precision: 1, step: 10, specialty: "rupture" },
    { key: "lacerationDmg", group: "锋御", precision: 1, step: 1, specialty: "armorer" },
])

export const SUPPORTED_PRIORITY_STAT_MAP = new Map(
    SUPPORTED_PRIORITY_STATS.map(item => [item.key, item]),
)

export function isSupportedPriorityStat(stat, agent = null) {
    const key = String(stat ?? "").trim()
    const meta = SUPPORTED_PRIORITY_STAT_MAP.get(key)
    if (!meta) return false
    if (!meta.specialty || !agent?.specialty) return true
    return meta.specialty === agent.specialty
}

export function priorityStatsForAgent(agent = null) {
    const specialty = String(agent?.specialty ?? "").trim()
    return SUPPORTED_PRIORITY_STATS.filter(item => !item.specialty || !specialty || item.specialty === specialty)
}

export function normalizePriorityTargetSource(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
    const kind = String(raw.kind ?? "").trim()
    if (kind !== "mechanismCap") return null
    const mechanismId = String(raw.mechanismId ?? "").trim()
    if (!mechanismId) return null
    const effectId = String(raw.effectId ?? "").trim()
    return {
        kind: "mechanismCap",
        mechanismId,
        ...(effectId ? { effectId } : {}),
    }
}

export function samePriorityTargetSource(left, right) {
    const a = normalizePriorityTargetSource(left)
    const b = normalizePriorityTargetSource(right)
    if (!a && !b) return true
    if (!a || !b) return false
    return a.kind === b.kind
        && a.mechanismId === b.mechanismId
        && (a.effectId ?? null) === (b.effectId ?? null)
}

function roundToPrecision(value, precision = 0) {
    const factor = 10 ** Math.max(0, Math.trunc(precision))
    return Math.round(Number(value) * factor) / factor
}

function splitTopLevelClampArgs(expression) {
    const trimmed = String(expression ?? "").trim()
    if (!trimmed.startsWith("clamp(") || !trimmed.endsWith(")")) return null
    const inner = trimmed.slice(6, -1)
    const parts = []
    let depth = 0
    let start = 0
    for (let i = 0; i < inner.length; i += 1) {
        const ch = inner[i]
        if (ch === "(") depth += 1
        else if (ch === ")") {
            depth -= 1
            if (depth < 0) return null
        } else if (ch === "," && depth === 0) {
            parts.push(inner.slice(start, i).trim())
            start = i + 1
        }
    }
    if (depth !== 0) return null
    parts.push(inner.slice(start).trim())
    return parts.length === 3 && parts.every(Boolean) ? parts : null
}

function solveRuleCapThreshold(rule, statKey) {
    if (!rule || typeof rule !== "object") return null
    const statMeta = SUPPORTED_PRIORITY_STAT_MAP.get(String(statKey ?? "").trim())
    const precision = statMeta?.precision ?? 0
    const unit = 10 ** -precision

    if (rule.type === "derived") {
        const ratio = Number(rule.ratio)
        const cap = Number(rule.cap)
        if (!Number.isFinite(ratio) || ratio <= 0 || !Number.isFinite(cap) || cap <= 0) return null
        const raw = cap / (ratio / 100)
        const snapped = roundToPrecision(Math.ceil((raw - 1e-12) / unit) * unit, precision)
        return snapped > 0 ? { value: snapped, capValue: cap } : null
    }

    if (rule.type !== "formula" || !rule.formula?.expression) return null
    const clampArgs = splitTopLevelClampArgs(rule.formula.expression)
    if (!clampArgs) return null
    const [, minExpr, capExpr] = clampArgs
    const variable = String(rule.source?.variable ?? "x").trim() || "x"
    const parameters = {}
    for (const [key, rawVal] of Object.entries(rule.formula.parameters ?? {})) {
        const num = Number(rawVal)
        if (Number.isFinite(num)) parameters[key] = num
    }

    let minVal
    let capVal
    try {
        minVal = Number(evaluateFormulaExpression(minExpr, parameters))
        capVal = Number(evaluateFormulaExpression(capExpr, parameters))
    } catch {
        return null
    }
    if (!Number.isFinite(minVal) || !Number.isFinite(capVal) || capVal <= minVal) return null
    if (!compileMonotonicFormulaExpression(rule.formula.expression, variable, parameters)) {
        return null
    }

    const eps = Math.max(1e-9, Math.abs(capVal) * 1e-11)
    const isIntegerInput = rule.source?.integer === true
    const inputMin = Number(rule.source?.min)
    const inputMax = Number(rule.source?.max)
    const transformInput = x => {
        const rounded = isIntegerInput ? Math.round(x) : x
        const lo = Number.isFinite(inputMin) ? inputMin : rounded
        const hi = Number.isFinite(inputMax) ? inputMax : rounded
        return Math.min(Math.max(rounded, lo), hi)
    }
    const evalAt = x => Number(evaluateFormulaExpression(rule.formula.expression, {
        ...parameters,
        [variable]: transformInput(x),
    }))

    let atZero
    try {
        atZero = evalAt(0)
    } catch {
        return null
    }
    if (!Number.isFinite(atZero) || atZero >= capVal - eps) return null

    let hi = 1
    let reached = false
    while (hi <= 1e7) {
        const val = evalAt(hi)
        if (!Number.isFinite(val)) return null
        if (val >= capVal - eps) {
            reached = true
            break
        }
        hi *= 2
    }
    if (!reached) return null

    // Verify monotonicity across the bracket before relying on bisection.
    let prev = atZero
    const sampleCount = 16
    for (let i = 1; i <= sampleCount; i += 1) {
        const sampleVal = evalAt((hi * i) / sampleCount)
        if (!Number.isFinite(sampleVal) || sampleVal + eps < prev) return null
        prev = sampleVal
    }

    let lo = 0
    let upper = hi
    for (let iter = 0; iter < 80; iter += 1) {
        const mid = (lo + upper) / 2
        const val = evalAt(mid)
        if (!Number.isFinite(val)) return null
        if (val >= capVal - eps) upper = mid
        else lo = mid
    }

    // Align formula input unit with effectFormula.js formulaSourceValue():
    // outOfCombatStat percent stats are multiplied by 100 ONLY when source.unit === "storedPercent".
    // Otherwise x is the raw panel decimal (e.g. 0.72 for 72%), so solve in decimal space and
    // scale the solved UI threshold back to percent points (72).
    const isDecimalPercentInput = isPercentPanelStat(statKey) && rule.source?.unit !== "storedPercent"
    const scaleToUi = isDecimalPercentInput ? 100 : 1
    const solverPrecision = isDecimalPercentInput ? precision + 2 : precision
    const solverUnit = unit / scaleToUi

    let candidate = roundToPrecision(Math.ceil((upper - 1e-12) / solverUnit) * solverUnit, solverPrecision)
    for (let guard = 0; guard < 16 && candidate > solverUnit; guard += 1) {
        const below = roundToPrecision(candidate - solverUnit, solverPrecision)
        if (below <= 0 || evalAt(below) < capVal - eps) break
        candidate = below
    }
    for (let guard = 0; guard < 16 && evalAt(candidate) < capVal - eps; guard += 1) {
        candidate = roundToPrecision(candidate + solverUnit, solverPrecision)
    }

    if (!Number.isFinite(candidate) || candidate <= 0 || evalAt(candidate) < capVal - eps) {
        return null
    }
    return { value: roundToPrecision(candidate * scaleToUi, precision), capValue: capVal }
}

function buildMaterializedSelfBuffEntries(agent, options = {}) {
    const projectedAgent = options.projectedAgent ?? projectAgentSelfMechanismBuffs(agent)
    const combatBuffs = projectedAgent?.combatBuffs ?? {}
    const coreSkillLevel = options.coreSkillLevel
    const potentialLevel = normalizePotentialLevel(projectedAgent, options.potentialLevel)
    const skillLevelsByCategory = options.skillLevelsByCategory
    const cinemaLevel = Number.isFinite(Number(options.cinemaLevel)) ? Number(options.cinemaLevel) : 0

    const materialize = buff => {
        const withCore = materializeCorePassiveScalingEffect(buff, projectedAgent, coreSkillLevel)
        const withPotential = materializePotentialVisionEffect(withCore, projectedAgent, potentialLevel)
        return materializeSelfMechanismSkillBuff(withPotential, skillLevelsByCategory)
    }

    const entries = []
    for (const key of ["corePassive", "additionalAbility"]) {
        const buff = combatBuffs[key]
        if (!buff) continue
        entries.push({
            id: `agent:${projectedAgent.id}.${key}`,
            buff: materialize(buff),
            defaultActive: buff.defaultChecked !== false,
        })
    }
    for (const buff of Array.isArray(combatBuffs.skillBuffs) ? combatBuffs.skillBuffs : []) {
        if (!buff) continue
        entries.push({
            id: `agent:${projectedAgent.id}.skill.${buff.id}`,
            buff: materialize(buff),
            defaultActive: buff.defaultChecked !== false,
        })
    }
    for (const buff of Array.isArray(combatBuffs.cinemaBuffs) ? combatBuffs.cinemaBuffs : []) {
        if (!buff) continue
        entries.push({
            id: `agent:${projectedAgent.id}.cinema.${buff.cinemaLevel}`,
            buff: materialize(buff),
            defaultActive: Number(buff.cinemaLevel) <= cinemaLevel && buff.defaultChecked !== false,
        })
    }
    return { projectedAgent, entries }
}

function derivedRuleSourceStat(rule) {
    if (rule?.source?.kind === "outOfCombatStat") {
        return String(rule.source.stat ?? "").trim()
    }
    if (rule?.type === "derived" && typeof rule.sourceStat === "string") {
        return rule.sourceStat.trim()
    }
    return ""
}

function selectMechanismRule(rules = [], mechanism, consumer, effectId = "", expectedStat = "") {
    const list = Array.isArray(rules) ? rules : []
    const requestedEffectId = String(effectId ?? "").trim()
    if (requestedEffectId) {
        const mappedId = consumer?.effectIds?.[requestedEffectId] ?? requestedEffectId
        return list.find(rule => rule?.id === mappedId || rule?.id === requestedEffectId) ?? null
    }
    const candidates = list.filter(rule => rule?.type === "formula" || rule?.type === "derived")
    if (!candidates.length) return null
    if (expectedStat) {
        const statMatched = candidates.find(rule => derivedRuleSourceStat(rule) === expectedStat)
        if (statMatched) return statMatched
    }
    return candidates[0]
}

function isUnrelatedMechanismProjectionError(error, targetMechanismId) {
    const message = String(error?.message ?? "")
    const isMechanismRefError = message.startsWith("Unknown shared mechanism \"")
        || message.startsWith("Shared mechanism ")
    if (!isMechanismRefError) return false
    const id = String(targetMechanismId ?? "").trim()
    if (!id) return false
    if (message.includes(`Unknown shared mechanism "${id}"`)) return false
    if (message.includes(`Shared mechanism ${id} `)) return false
    if (message.includes(`target mechanism ${id}`)) return false
    return true
}

function agentHasSelfConsumerForMechanism(agent, mechanismId) {
    const id = String(mechanismId ?? "").trim()
    const combatBuffs = agent?.combatBuffs
    if (!id || !combatBuffs) return false
    if (combatBuffs.corePassive?.mechanismRef?.mechanismId === id) return true
    if (combatBuffs.additionalAbility?.mechanismRef?.mechanismId === id) return true
    for (const buff of Array.isArray(combatBuffs.skillBuffs) ? combatBuffs.skillBuffs : []) {
        if (buff?.mechanismRef?.mechanismId === id) return true
    }
    for (const buff of Array.isArray(combatBuffs.cinemaBuffs) ? combatBuffs.cinemaBuffs : []) {
        if (buff?.mechanismRef?.mechanismId === id) return true
    }
    return false
}

function stripTeammateOnlyOutOfCombatSourceBounds(effect) {
    if (!effect || typeof effect !== "object") return effect
    if (effect.source?.kind !== "outOfCombatStat") return effect
    return {
        ...effect,
        source: {
            kind: "outOfCombatStat",
            stat: effect.source.stat,
            unit: effect.source.unit ?? "storedValue",
            variable: effect.source.variable ?? "x",
            ...(effect.source.label !== undefined ? { label: effect.source.label } : {}),
        },
    }
}

export function resolveMechanismCapTarget(agent, rawTargetSource, options = {}) {
    const targetSource = normalizePriorityTargetSource(rawTargetSource)
    if (!targetSource || !agent) return null
    const mechanism = findSharedMechanism(agent, targetSource.mechanismId)
    if (!mechanism) return null

    const expectedStat = String(options.stat ?? "").trim()
    let projectedAgent = options.projectedAgent ?? agent
    let entries = []
    try {
        const materialized = buildMaterializedSelfBuffEntries(agent, options)
        projectedAgent = materialized.projectedAgent
        entries = materialized.entries
    } catch (error) {
        // Narrow fallback: only isolate to the target mechanism's synthetic template when
        // an unrelated self-buff reference throws during projection on an in-progress draft.
        // Errors originating from the target mechanism itself fail cleanly (return null).
        if (!isUnrelatedMechanismProjectionError(error, targetSource.mechanismId)) {
            return null
        }
        projectedAgent = options.projectedAgent ?? agent
        entries = []
    }
    const targetEntry = entries.find(entry => entry.buff?.mechanismRef?.mechanismId === targetSource.mechanismId) ?? null

    let effectiveBuff = null
    if (targetEntry) {
        try {
            const explicitActive = options.activeBuffIds instanceof Set
                ? options.activeBuffIds
                : Array.isArray(options.activeBuffIds)
                    ? new Set(options.activeBuffIds.map(String))
                    : null
            const activeAgentBuffs = entries.filter(entry =>
                entry.id === targetEntry.id
                || (explicitActive ? explicitActive.has(entry.id) : entry.defaultActive))
            const modified = applySharedMechanismFormulaModifiers({
                activeCatalogBuffs: [],
                activeAgentBuffs,
                runtimeInputs: options.runtimeInputs,
            })
            effectiveBuff = modified.activeAgentBuffs.find(entry => entry.id === targetEntry.id)?.buff ?? targetEntry.buff
        } catch {
            return null
        }
    } else {
        // Teammate-only shared mechanism (or isolated target mechanism when another draft
        // buff has broken refs): materialize directly from the target mechanism template.
        // Mirror sharedMechanism.js projection semantics:
        // - If a self consumer exists, strip teammate-only manual input bounds (min/max/integer/step/defaultValue).
        // - If teammate-only (no self consumer), retain manual input bounds so inversion matches team calculation.
        try {
            const selfConsumed = agentHasSelfConsumerForMechanism(agent, mechanism.id)
            const rawEffects = Array.isArray(mechanism.effects)
                ? mechanism.effects.map(item => JSON.parse(JSON.stringify(item)))
                : []
            const synthetic = {
                id: `__mechanism_cap__:${mechanism.id}`,
                effects: selfConsumed ? rawEffects.map(stripTeammateOnlyOutOfCombatSourceBounds) : rawEffects,
                ...(mechanism.skillScaling ? { skillScaling: JSON.parse(JSON.stringify(mechanism.skillScaling)) } : {}),
                buffModifiers: [],
            }
            const withCore = materializeCorePassiveScalingEffect(synthetic, projectedAgent, options.coreSkillLevel)
            const withPotential = materializePotentialVisionEffect(withCore, projectedAgent, normalizePotentialLevel(projectedAgent, options.potentialLevel))
            effectiveBuff = materializeSelfMechanismSkillBuff(withPotential, options.skillLevelsByCategory)
        } catch {
            return null
        }
    }

    const rule = selectMechanismRule(effectiveBuff?.effects, mechanism, targetEntry?.buff, targetSource.effectId, expectedStat)
    if (!rule) return null

    const declaredSourceStat = derivedRuleSourceStat(rule)
    const sourceStat = declaredSourceStat || expectedStat
    if (expectedStat && declaredSourceStat && declaredSourceStat !== expectedStat) {
        return null
    }
    const statKey = expectedStat || sourceStat
    if (!statKey || !isSupportedPriorityStat(statKey, agent)) return null

    const solved = solveRuleCapThreshold(rule, statKey)
    if (!solved) return null

    const mechanismName = String(mechanism.name?.zhCN ?? mechanism.name?.en ?? mechanism.id).trim()
    return {
        value: solved.value,
        capValue: solved.capValue,
        stat: statKey,
        mechanismId: mechanism.id,
        mechanismName,
        effectId: targetSource.effectId ?? rule.id ?? null,
    }
}

export function listMechanismCapCandidates(agent, options = {}) {
    if (!agent) return []
    const results = []
    for (const mechanism of sharedMechanismsOf(agent)) {
        if (!mechanism?.id) continue
        const resolved = resolveMechanismCapTarget(agent, { kind: "mechanismCap", mechanismId: mechanism.id }, options)
        if (resolved) results.push(resolved)
    }
    return results
}

export function normalizePriorityTargetValue(stat, value, percentUnit = "percent") {
    if (value === null || value === undefined || (typeof value === "string" && value.trim() === "")) {
        return null
    }
    const numeric = Number(value)
    if (!Number.isFinite(numeric) || numeric <= 0) {
        return null
    }
    return isPercentPanelStat(stat) && (percentUnit === "percent" || Math.abs(numeric) > 1)
        ? numeric / 100
        : numeric
}

export function normalizeOptimizationPriorities(raw, options = {}) {
    const agent = options.agent ?? null
    const ensureOutputTail = options.ensureOutputTail !== false
    const preserveUnknownSources = options.preserveUnknownSources === true
    if (!Array.isArray(raw)) {
        return []
    }
    const statRules = []
    const maximizedStats = new Set()
    const reachedStats = new Map()
    const reachedSources = new Set()
    let hasOutput = false

    for (const entry of raw) {
        if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue
        const type = String(entry.type ?? "").trim()
        if (type === "output") {
            hasOutput = true
            continue
        }
        if (type !== "reach" && type !== "maximize") continue
        const stat = String(entry.stat ?? "").trim()
        if (!isSupportedPriorityStat(stat, agent)) continue
        if (maximizedStats.has(stat)) {
            // Once a stat is already maximized, any later rule on the same stat cannot change ordering.
            continue
        }
        if (statRules.length >= MAX_OPTIMIZATION_PRIORITIES - 1) continue
        if (type === "reach") {
            const targetSource = normalizePriorityTargetSource(entry.targetSource)
            if (targetSource) {
                if (agent && !preserveUnknownSources && !findSharedMechanism(agent, targetSource.mechanismId)) {
                    const fallbackValue = Number(entry.value)
                    if (!Number.isFinite(fallbackValue) || fallbackValue <= 0) continue
                    const previousReach = reachedStats.get(stat)
                    if (previousReach !== undefined && fallbackValue <= previousReach) continue
                    reachedStats.set(stat, fallbackValue)
                    statRules.push({ type: "reach", stat, value: fallbackValue })
                } else {
                    const sourceKey = `${stat}\u0000${targetSource.kind}\u0000${targetSource.mechanismId}\u0000${targetSource.effectId ?? ""}`
                    if (reachedSources.has(sourceKey)) continue
                    reachedSources.add(sourceKey)
                    statRules.push({ type: "reach", stat, targetSource })
                }
            } else {
                const value = Number(entry.value)
                if (!Number.isFinite(value) || value <= 0) continue
                const previousReach = reachedStats.get(stat)
                if (previousReach !== undefined && value <= previousReach) continue
                reachedStats.set(stat, value)
                statRules.push({ type: "reach", stat, value })
            }
        } else {
            maximizedStats.add(stat)
            statRules.push({ type: "maximize", stat })
        }
    }

    if (!statRules.length) {
        return []
    }

    if (hasOutput || ensureOutputTail) {
        statRules.push({ type: "output" })
    }

    return statRules.slice(0, MAX_OPTIMIZATION_PRIORITIES)
}

export function recommendedPrioritiesForAgent(agent = null) {
    const raw = agent?.preferredDriveDiscs?.optimizationPriorities
    return normalizeOptimizationPriorities(raw, { agent, ensureOutputTail: true })
}

export function defaultObjectiveModeForAgent(agent = null) {
    const explicit = String(agent?.preferredDriveDiscs?.defaultObjectiveMode ?? "").trim()
    if (explicit === "damage" || explicit === "priority") {
        return explicit
    }
    return recommendedPrioritiesForAgent(agent).some(item => item.type !== "output")
        ? "priority"
        : "damage"
}

export function normalizeObjectiveMode(value, agent = null) {
    const raw = String(value ?? "").trim()
    if (raw === "damage" || raw === "priority") {
        return raw
    }
    return defaultObjectiveModeForAgent(agent)
}

export function hasActivePriorityObjectives(objectiveMode, priorities = []) {
    return objectiveMode === "priority"
        && Array.isArray(priorities)
        && priorities.some(item => item && (item.type === "reach" || item.type === "maximize"))
}

export function resolveOptimizationPriorities(rawPriorities, options = {}) {
    const percentUnit = options.percentUnit ?? "percent"
    const agent = options.agent ?? null
    const keepUnresolved = options.keepUnresolved === true
    const normalized = normalizeOptimizationPriorities(rawPriorities, {
        agent,
        ensureOutputTail: true,
        preserveUnknownSources: keepUnresolved,
    })
    return normalized.map(item => {
        if (item.type === "reach") {
            if (item.targetSource?.kind === "mechanismCap") {
                const resolvedCap = resolveMechanismCapTarget(agent, item.targetSource, {
                    ...options,
                    stat: item.stat,
                })
                if (!resolvedCap) {
                    return {
                        type: "reach",
                        stat: item.stat,
                        value: null,
                        targetValue: null,
                        targetSource: item.targetSource,
                        dynamic: true,
                        unresolved: true,
                        mechanismName: null,
                    }
                }
                return {
                    type: "reach",
                    stat: item.stat,
                    value: resolvedCap.value,
                    targetValue: normalizePriorityTargetValue(item.stat, resolvedCap.value, "percent"),
                    targetSource: item.targetSource,
                    dynamic: true,
                    mechanismName: resolvedCap.mechanismName,
                }
            }
            return {
                type: "reach",
                stat: item.stat,
                value: item.value,
                targetValue: normalizePriorityTargetValue(item.stat, item.value, percentUnit),
                targetSource: null,
                dynamic: false,
                mechanismName: null,
            }
        }
        if (item.type === "maximize") {
            return {
                type: "maximize",
                stat: item.stat,
                value: null,
                targetValue: null,
                targetSource: null,
                dynamic: false,
                mechanismName: null,
            }
        }
        return {
            type: "output",
            stat: null,
            value: null,
            targetValue: null,
            targetSource: null,
            dynamic: false,
            mechanismName: null,
        }
    }).filter(item => keepUnresolved || item.type !== "reach" || (item.targetValue !== null && item.targetValue > 0))
}

export function findUnresolvedPriorityRules(rawPriorities, options = {}) {
    return resolveOptimizationPriorities(rawPriorities, { ...options, keepUnresolved: true })
        .filter(item => item.unresolved === true)
}

export function rankingVectorLength(resolvedPriorities = []) {
    let length = 0
    for (const rule of resolvedPriorities ?? []) {
        length += rule?.type === "reach" ? 2 : 1
    }
    return length
}

export function priorityStatKeys(priorities = []) {
    const keys = new Set()
    for (const item of priorities ?? []) {
        if (item?.stat && (item.type === "reach" || item.type === "maximize")) {
            keys.add(String(item.stat))
        }
    }
    return [...keys]
}

export function meetsReachTarget(actual, targetValue) {
    return Number.isFinite(Number(actual))
        && Number.isFinite(Number(targetValue))
        && Number(actual) + PRIORITY_REACH_EPSILON >= Number(targetValue)
}

export function buildRankingFromPanel(resolvedPriorities, readPanelStat, finalDamage) {
    const rankingValues = []
    const objectiveValues = {}
    for (const rule of resolvedPriorities) {
        if (rule.type === "output") {
            rankingValues.push(Number(finalDamage ?? Number.NEGATIVE_INFINITY))
            continue
        }
        const actual = Number(readPanelStat(rule.stat) ?? 0)
        objectiveValues[rule.stat] = actual
        if (rule.type === "reach") {
            const met = meetsReachTarget(actual, rule.targetValue)
            rankingValues.push(met ? 1 : 0, met ? 0 : actual)
        } else {
            rankingValues.push(actual)
        }
    }
    return { rankingValues, objectiveValues }
}

export function sameOptimizationPriorities(left = [], right = []) {
    const a = normalizeOptimizationPriorities(left, { ensureOutputTail: true })
    const b = normalizeOptimizationPriorities(right, { ensureOutputTail: true })
    if (a.length !== b.length) return false
    return a.every((item, index) => {
        const other = b[index]
        return item.type === other.type
            && (item.stat ?? null) === (other.stat ?? null)
            && (item.value ?? null) === (other.value ?? null)
            && samePriorityTargetSource(item.targetSource, other.targetSource)
    })
}

export function evaluateObjectiveProgress(resolvedPriorities, outOfCombatPanel, finalDamage, reference = null) {
    const panel = outOfCombatPanel && typeof outOfCombatPanel === "object" ? outOfCombatPanel : null
    const items = (resolvedPriorities ?? []).map(rule => {
        if (rule.type === "output") {
            const actual = Number.isFinite(Number(finalDamage)) ? Number(finalDamage) : null
            const refActual = Number.isFinite(Number(reference?.score)) ? Number(reference.score) : null
            return {
                type: "output",
                stat: null,
                actual,
                targetValue: null,
                uiTargetValue: null,
                met: true,
                gap: 0,
                ratio: null,
                referenceActual: refActual,
            }
        }
        const actual = panel && Number.isFinite(Number(panel[rule.stat])) ? Number(panel[rule.stat]) : null
        const refActual = reference?.objectiveValues && Number.isFinite(Number(reference.objectiveValues[rule.stat]))
            ? Number(reference.objectiveValues[rule.stat])
            : null
        if (rule.type === "reach") {
            const target = Number(rule.targetValue)
            const met = actual === null ? null : meetsReachTarget(actual, target)
            const gap = actual === null ? null : (met ? 0 : Math.max(0, target - actual))
            const ratio = actual === null || target <= 0 ? null : Math.max(0, Math.min(1, actual / target))
            return {
                type: "reach",
                stat: rule.stat,
                actual,
                targetValue: target,
                uiTargetValue: rule.value,
                met,
                gap,
                ratio,
                referenceActual: refActual,
            }
        }
        return {
            type: "maximize",
            stat: rule.stat,
            actual,
            targetValue: null,
            uiTargetValue: null,
            met: true,
            gap: 0,
            ratio: null,
            referenceActual: refActual,
        }
    })

    const reachItems = items.filter(item => item.type === "reach")
    const allReached = reachItems.every(item => item.met === true)
    const firstUnmet = reachItems.find(item => item.met === false) ?? null

    let firstDiff = null
    if (reference && panel) {
        const current = buildRankingFromPanel(resolvedPriorities, stat => Number(panel[stat] ?? 0), finalDamage)
        const expectedLen = current.rankingValues.length
        let refVec = null
        if (Array.isArray(reference.rankingValues) && reference.rankingValues.length === expectedLen) {
            refVec = reference.rankingValues
        } else if (reference.objectiveValues && typeof reference.objectiveValues === "object") {
            refVec = buildRankingFromPanel(
                resolvedPriorities,
                stat => Number(reference.objectiveValues[stat] ?? 0),
                reference.score,
            ).rankingValues
        }
        if (refVec && refVec.length === expectedLen) {
            let offset = 0
            for (let index = 0; index < resolvedPriorities.length; index += 1) {
                const rule = resolvedPriorities[index]
                if (rule.type === "reach") {
                    const curMet = Number(current.rankingValues[offset])
                    const refMet = Number(refVec[offset])
                    if (compareRankingScalar(curMet, refMet) !== 0) {
                        firstDiff = {
                            index,
                            type: rule.type,
                            stat: rule.stat,
                            diff: curMet - refMet,
                            actual: items[index]?.actual ?? curMet,
                            referenceActual: items[index]?.referenceActual ?? refMet,
                            targetValue: rule.targetValue,
                            uiTargetValue: rule.value,
                        }
                        break
                    }
                    if (curMet === 0 && refMet === 0) {
                        const curUnmet = Number(current.rankingValues[offset + 1])
                        const refUnmet = Number(refVec[offset + 1])
                        if (compareRankingScalar(curUnmet, refUnmet) !== 0) {
                            firstDiff = {
                                index,
                                type: rule.type,
                                stat: rule.stat,
                                diff: curUnmet - refUnmet,
                                actual: items[index]?.actual ?? curUnmet,
                                referenceActual: items[index]?.referenceActual ?? refUnmet,
                                targetValue: rule.targetValue,
                                uiTargetValue: rule.value,
                            }
                            break
                        }
                    }
                    offset += 2
                    continue
                }
                const curVal = Number(current.rankingValues[offset])
                const refVal = Number(refVec[offset])
                if (compareRankingScalar(curVal, refVal) !== 0) {
                    firstDiff = {
                        index,
                        type: rule.type,
                        stat: rule.stat,
                        diff: curVal - refVal,
                        actual: items[index]?.actual ?? curVal,
                        referenceActual: items[index]?.referenceActual ?? refVal,
                        targetValue: rule.targetValue,
                        uiTargetValue: rule.value,
                    }
                    break
                }
                offset += 1
            }
        }
    }

    return {
        items,
        allReached,
        firstUnmet,
        firstDiff,
    }
}
