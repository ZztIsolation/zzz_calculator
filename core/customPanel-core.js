import {
    calculateOutOfCombatPanel,
    ceilPanelStatInteger,
    createInCombatPanelCalculator,
    floorPanelStatInteger,
    resolvePreparedPanelBaseContext,
} from "./calculator-core.js"

const DIFF_EPSILON = 1e-9
const DEFAULT_MAX_GAIN_ROLLS = 10
const MAIN_STAT_SLOTS = [4, 5, 6]

export const CUSTOM_PANEL_PERCENT_KEYS = new Set([
    "critRate",
    "critDmg",
    "lacerationDmg",
    "penRatio",
    "dmgBonus",
    "physicalDmg",
    "fireDmg",
    "iceDmg",
    "electricDmg",
    "etherDmg",
    "windDmg",
])

export const CUSTOM_PANEL_ELEMENT_DMG_KEYS = [
    "physicalDmg",
    "fireDmg",
    "iceDmg",
    "electricDmg",
    "etherDmg",
    "windDmg",
]

export const CUSTOM_PANEL_STAT_KEYS = [
    "hp",
    "atk",
    "def",
    "impact",
    "critRate",
    "critDmg",
    "lacerationDmg",
    "penRatio",
    "penFlat",
    "anomalyProficiency",
    "anomalyMastery",
    "energyRegen",
    "dmgBonus",
    ...CUSTOM_PANEL_ELEMENT_DMG_KEYS,
    "sheerForceFlat",
]

const PERCENT_SUB_STATS = new Set([
    "hpPct",
    "atkPct",
    "defPct",
    "critRate",
    "critDmg",
])

const PERCENT_STATS = new Set([
    ...PERCENT_SUB_STATS,
    "impact",
    "anomalyMastery",
    "energyRegen",
    "penRatio",
    "physicalDmg",
    "fireDmg",
    "iceDmg",
    "electricDmg",
    "etherDmg",
    "windDmg",
])

function hasOwn(obj, key) {
    return Boolean(obj && Object.prototype.hasOwnProperty.call(obj, key))
}

function numeric(value, fallback = 0) {
    const number = Number(value)
    return Number.isFinite(number) ? number : fallback
}

function rounded(value, digits = 6) {
    const number = Number(value)
    return Number.isFinite(number) ? Number(number.toFixed(digits)) : 0
}

function relativeChange(absoluteDiff, baselineValue) {
    const baseline = Number(baselineValue)
    if (!Number.isFinite(baseline) || Math.abs(baseline) <= DIFF_EPSILON) {
        return null
    }
    return rounded(Number(absoluteDiff) / baseline, 10)
}

function statMode(stat) {
    return PERCENT_STATS.has(stat) ? "pct" : "flat"
}

function formatInputDecimal(value, digits = 2) {
    const number = Number(value)
    if (!Number.isFinite(number)) {
        return 0
    }
    return Number(number.toFixed(digits))
}

export function customPanelValuesFromOutOfCombatPanel(outPanel = {}) {
    const result = {}
    for (const key of CUSTOM_PANEL_STAT_KEYS) {
        const raw = numeric(outPanel?.[key], 0)
        if (key === "hp") {
            result[key] = ceilPanelStatInteger(raw)
        } else if (key === "atk") {
            result[key] = floorPanelStatInteger(raw)
        } else if (key === "def" || key === "anomalyMastery") {
            result[key] = formatInputDecimal(raw, 2)
        } else if (key === "energyRegen") {
            result[key] = rounded(raw, 6)
        } else if (CUSTOM_PANEL_PERCENT_KEYS.has(key)) {
            result[key] = formatInputDecimal(raw * 100, 2)
        } else {
            result[key] = formatInputDecimal(raw, 1)
        }
    }
    return result
}

export function defaultCustomPanelValues(catalog, input = {}) {
    const out = calculateOutOfCombatPanel(catalog, {
        agentId: input.agentId,
        coreSkillLevel: input.coreSkillLevel,
        wEngineId: input.wEngineId,
        wEngineModificationLevel: input.wEngineModificationLevel,
        driveDiscs: [],
    })
    return customPanelValuesFromOutOfCombatPanel(out?.panel ?? {})
}

export function normalizeCustomPanelValues(rawValues = {}, fallbackValues = {}) {
    const normalized = {}
    for (const key of CUSTOM_PANEL_STAT_KEYS) {
        const hasValue = hasOwn(rawValues, key) && rawValues[key] !== "" && rawValues[key] !== null && rawValues[key] !== undefined
        const fallback = hasOwn(fallbackValues, key) ? numeric(fallbackValues[key], 0) : 0
        normalized[key] = hasValue ? numeric(rawValues[key], fallback) : fallback
    }
    return normalized
}

export function normalizeCustomMainStats(rawMainStats = {}) {
    const result = { "4": "", "5": "", "6": "" }
    if (!rawMainStats || typeof rawMainStats !== "object") {
        return result
    }
    for (const slot of MAIN_STAT_SLOTS) {
        const key = String(slot)
        const value = rawMainStats[key] ?? rawMainStats[slot]
        result[key] = typeof value === "string" ? value.trim() : ""
    }
    return result
}

export function buildCustomSetCounts({ fourPieceSetId = "", twoPieceSetId = "" } = {}) {
    const counts = new Map()
    const fourId = String(fourPieceSetId ?? "").trim()
    const twoId = String(twoPieceSetId ?? "").trim()
    if (fourId) {
        counts.set(fourId, (counts.get(fourId) ?? 0) + 4)
    }
    if (twoId) {
        counts.set(twoId, (counts.get(twoId) ?? 0) + 2)
    }
    return counts
}

export function activeCustomFourPieceBuffIds(catalog, fourPieceSetId = "") {
    const setId = String(fourPieceSetId ?? "").trim()
    if (!setId) {
        return []
    }
    const driveDiscSets = catalog?.driveDiscSetsMap
        ?? new Map((catalog?.driveDiscSets ?? []).map(item => [item.id, item]))
    const set = driveDiscSets.get(setId)
    if (!set) {
        return []
    }
    const fourPiece = set?.fourPiece ?? null
    const ids = []
    const hasSelf = Boolean(
        (fourPiece?.selfBuff && Array.isArray(fourPiece.selfBuff.effects) && fourPiece.selfBuff.effects.length)
        || (!fourPiece?.selfBuff && Array.isArray(fourPiece?.effects) && fourPiece.effects.length),
    )
    const hasTeam = Boolean(
        fourPiece?.teamBuff && Array.isArray(fourPiece.teamBuff.effects) && fourPiece.teamBuff.effects.length,
    )
    if (hasSelf) {
        ids.push(`driveDisc4pc:${setId}.self`)
    }
    if (hasTeam) {
        ids.push(`driveDisc4pc:${setId}.team`)
    }
    return ids
}

export function buildCustomCombatInput(catalog, baseInput = {}, customConfig = {}) {
    const fourPieceSetId = String(customConfig?.fourPieceSetId ?? "").trim()
    const combatInput = baseInput?.combatBuffs ?? baseInput?.combat ?? {}
    const existingActiveIds = Array.isArray(combatInput.activeBuffIds) ? combatInput.activeBuffIds : []
    const cleanedActiveIds = existingActiveIds.filter(id => !String(id ?? "").startsWith("driveDisc4pc:"))
    const custom4pcIds = activeCustomFourPieceBuffIds(catalog, fourPieceSetId)
    const activeBuffIds = [...new Set([...cleanedActiveIds, ...custom4pcIds])]

    const existingRuntimeInputs = combatInput.runtimeInputs && typeof combatInput.runtimeInputs === "object"
        ? combatInput.runtimeInputs
        : {}
    const cleanedRuntimeInputs = {}
    for (const [key, value] of Object.entries(existingRuntimeInputs)) {
        if (!String(key).startsWith("driveDisc4pc:")) {
            cleanedRuntimeInputs[key] = value
        }
    }

    const customRuntimeSource = customConfig?.fourPieceRuntimeInputs
        && typeof customConfig.fourPieceRuntimeInputs === "object"
        ? customConfig.fourPieceRuntimeInputs
        : {}
    for (const id of custom4pcIds) {
        if (hasOwn(customRuntimeSource, id) && customRuntimeSource[id] && typeof customRuntimeSource[id] === "object") {
            cleanedRuntimeInputs[id] = customRuntimeSource[id]
        }
    }

    return {
        ...baseInput,
        driveDiscs: [],
        combatBuffs: {
            ...combatInput,
            activeBuffIds,
            runtimeInputs: cleanedRuntimeInputs,
        },
    }
}

function resolveDerivedContributionsMap(baseContext, panel) {
    const contributions = new Map()
    const corePassive = baseContext.agent?.combatBuffs?.corePassive
    if (!corePassive) {
        return contributions
    }
    const stats = baseContext.helpers.resolveOutOfCombatEffectStats(corePassive, baseContext.agent, panel)
    for (const stat of stats) {
        if (!stat?.stat || !hasOwn(panel, stat.stat)) {
            continue
        }
        const delta = baseContext.helpers.toCalcValue(stat.stat, stat.value, stat.mode)
        if (!Number.isFinite(delta)) {
            continue
        }
        contributions.set(stat.stat, (contributions.get(stat.stat) ?? 0) + delta)
    }
    return contributions
}

function normalizeDeltaEntries(statDelta) {
    if (!statDelta) {
        return []
    }
    if (statDelta instanceof Map) {
        return [...statDelta.entries()].map(([stat, value]) => ({ stat, value: numeric(value, 0) }))
    }
    if (Array.isArray(statDelta)) {
        return statDelta
            .filter(item => item && item.stat)
            .map(item => ({ stat: String(item.stat), value: numeric(item.value, 0) }))
    }
    if (typeof statDelta === "object") {
        return Object.entries(statDelta).map(([stat, value]) => ({ stat, value: numeric(value, 0) }))
    }
    return []
}

function buildPanelFromNormalizedValues(baseContext, normalizedValues) {
    const panel = baseContext.helpers.createPanel()
    const rawHp = numeric(normalizedValues.hp, 0)
    const rawAtk = numeric(normalizedValues.atk, 0)
    panel.hp = ceilPanelStatInteger(rawHp)
    panel.atk = floorPanelStatInteger(rawAtk)
    panel.def = numeric(normalizedValues.def, 0)
    panel.critRate = numeric(normalizedValues.critRate, 0) / 100
    panel.critDmg = numeric(normalizedValues.critDmg, 0) / 100
    panel.lacerationDmg = numeric(normalizedValues.lacerationDmg, 0) / 100
    panel.impact = numeric(normalizedValues.impact, 0)
    panel.anomalyProficiency = numeric(normalizedValues.anomalyProficiency, 0)
    panel.anomalyMastery = numeric(normalizedValues.anomalyMastery, 0)
    panel.energyRegen = numeric(normalizedValues.energyRegen, 0)
    panel.penFlat = numeric(normalizedValues.penFlat, 0)
    panel.penRatio = numeric(normalizedValues.penRatio, 0) / 100
    panel.dmgBonus = numeric(normalizedValues.dmgBonus, 0) / 100
    for (const element of baseContext.damageElements) {
        const key = `${element}Dmg`
        panel[key] = numeric(normalizedValues[key], 0) / 100
    }
    for (const key of baseContext.resIgnoreKeys) {
        panel[key] = 0
    }
    const sheerForceFlat = numeric(normalizedValues.sheerForceFlat, 0)
    baseContext.helpers.applyOutOfCombatPanelSheerForce(baseContext.agent, panel, { sheerForceFlat })
    return { panel, rawHp, rawAtk, sheerForceFlat }
}

function buildCustomOutOfCombatObject(baseContext, panel, rawHp, rawAtk, sheerForceFlat, normalizedValues, { round = false } = {}) {
    const bonusTotals = baseContext.helpers.createBonusTotals()
    bonusTotals.sheerForceFlat = sheerForceFlat
    const selectedDmgBonus = (panel.dmgBonus ?? 0) + (panel[baseContext.selectedAttributeBonusKey] ?? 0)
    const simpleTargetScore = baseContext.helpers.simplePanelScore(baseContext.agent, panel, selectedDmgBonus)
    const result = {
        isCustomPanel: true,
        customPanelValues: { ...normalizedValues },
        base: baseContext.base,
        baseBreakdown: baseContext.baseBreakdown,
        rawPanel: {
            hp: rawHp,
            atk: rawAtk,
        },
        breakdown: {
            ...baseContext.helpers.outOfCombatHpBreakdown(baseContext.baseBreakdown, bonusTotals, panel, rawHp),
            ...baseContext.helpers.outOfCombatAtkBreakdown(baseContext.baseBreakdown, bonusTotals, panel, rawAtk),
            ...baseContext.helpers.outOfCombatDefBreakdown(baseContext.baseBreakdown, bonusTotals, panel),
        },
        bonusTotals,
        panel,
        simpleTargetScore,
        selectedDmgBonus,
        coreSkill: baseContext.coreSkill,
        appliedEffects: [],
        ignoredEffects: [],
    }
    return round ? baseContext.helpers.roundNumbers(result) : result
}

function applyStatDeltaToCustomPanel(baseContext, baseState, baseDerived, statDelta) {
    const entries = normalizeDeltaEntries(statDelta)
    if (!entries.length) {
        return {
            panel: { ...baseState.panel },
            rawHp: baseState.rawHp,
            rawAtk: baseState.rawAtk,
            sheerForceFlat: baseState.sheerForceFlat,
        }
    }

    let hpPct = 0
    let hpFlat = 0
    let atkPct = 0
    let atkFlat = 0
    let defPct = 0
    let defFlat = 0
    let critRatePct = 0
    let critDmgPct = 0
    let lacerationDmgPct = 0
    let anomalyProficiencyDelta = 0
    let anomalyMasteryPct = 0
    let anomalyMasteryFlat = 0
    let impactPct = 0
    let impactFlat = 0
    let energyRegenPct = 0
    let penFlatDelta = 0
    let penRatioPct = 0
    let dmgBonusPct = 0
    let sheerForceFlatDelta = 0
    const elementDmgPct = {}

    for (const { stat, value } of entries) {
        if (!Number.isFinite(value) || value === 0) {
            continue
        }
        switch (stat) {
            case "hpPct":
                hpPct += value
                break
            case "hpFlat":
                hpFlat += value
                break
            case "atkPct":
                atkPct += value
                break
            case "atkFlat":
                atkFlat += value
                break
            case "defPct":
                defPct += value
                break
            case "defFlat":
                defFlat += value
                break
            case "critRate":
                critRatePct += value
                break
            case "critDmg":
                critDmgPct += value
                break
            case "lacerationDmg":
                lacerationDmgPct += value
                break
            case "anomalyProficiency":
            case "anomalyProficiencyFlat":
                anomalyProficiencyDelta += value
                break
            case "anomalyMastery":
            case "anomalyMasteryPct":
                anomalyMasteryPct += value
                break
            case "anomalyMasteryFlat":
                anomalyMasteryFlat += value
                break
            case "impact":
            case "impactPct":
                impactPct += value
                break
            case "impactFlat":
                impactFlat += value
                break
            case "energyRegen":
            case "energyRegenPct":
                energyRegenPct += value
                break
            case "penFlat":
                penFlatDelta += value
                break
            case "penRatio":
                penRatioPct += value
                break
            case "dmgBonus":
                dmgBonusPct += value
                break
            case "sheerForceFlat":
                sheerForceFlatDelta += value
                break
            default:
                if (CUSTOM_PANEL_ELEMENT_DMG_KEYS.includes(stat)) {
                    elementDmgPct[stat] = (elementDmgPct[stat] ?? 0) + value
                }
                break
        }
    }

    const panel = { ...baseState.panel }
    const rawHp = baseState.rawHp + baseContext.base.hp * (hpPct / 100) + hpFlat
    const rawAtk = baseState.rawAtk + baseContext.base.atk * (atkPct / 100) + atkFlat
    panel.hp = ceilPanelStatInteger(rawHp)
    panel.atk = floorPanelStatInteger(rawAtk)
    panel.def = baseState.panel.def + baseContext.base.def * (defPct / 100) + defFlat
    panel.critRate = baseState.panel.critRate + critRatePct / 100
    panel.critDmg = baseState.panel.critDmg + critDmgPct / 100
    panel.lacerationDmg = baseState.panel.lacerationDmg + lacerationDmgPct / 100
    panel.anomalyProficiency = baseState.panel.anomalyProficiency + anomalyProficiencyDelta
    panel.anomalyMastery = baseState.panel.anomalyMastery
        + baseContext.basePanelStats.anomalyMastery * (anomalyMasteryPct / 100)
        + anomalyMasteryFlat
    panel.impact = baseState.panel.impact
        + baseContext.basePanelStats.impact * (impactPct / 100)
        + impactFlat
    panel.energyRegen = baseState.panel.energyRegen
        + baseContext.basePanelStats.energyRegen * (energyRegenPct / 100)
    panel.penFlat = baseState.panel.penFlat + penFlatDelta
    panel.penRatio = baseState.panel.penRatio + penRatioPct / 100
    panel.dmgBonus = baseState.panel.dmgBonus + dmgBonusPct / 100
    for (const key of CUSTOM_PANEL_ELEMENT_DMG_KEYS) {
        if (elementDmgPct[key]) {
            panel[key] = (baseState.panel[key] ?? 0) + elementDmgPct[key] / 100
        }
    }

    // Apply out-of-combat derived passive deltas (e.g. Claret / Sunbringer critDmg -> critRate)
    // using difference against baseline so user baseline is never double-counted.
    const candidateDerived = resolveDerivedContributionsMap(baseContext, panel)
    const affectedStats = new Set([...baseDerived.keys(), ...candidateDerived.keys()])
    for (const stat of affectedStats) {
        const diff = (candidateDerived.get(stat) ?? 0) - (baseDerived.get(stat) ?? 0)
        if (Math.abs(diff) > DIFF_EPSILON && hasOwn(panel, stat)) {
            panel[stat] += diff
        }
    }

    const sheerForceFlat = baseState.sheerForceFlat + sheerForceFlatDelta
    baseContext.helpers.applyOutOfCombatPanelSheerForce(baseContext.agent, panel, { sheerForceFlat })
    return { panel, rawHp, rawAtk, sheerForceFlat }
}

export function validateCustomPanelValues(catalog, input = {}, customPanel = {}) {
    const errors = []
    const warnings = []
    const baseline = defaultCustomPanelValues(catalog, input)
    const nonNegativeKeys = new Set([
        "hp",
        "atk",
        "def",
        "impact",
        "critRate",
        "critDmg",
        "lacerationDmg",
        "penRatio",
        "penFlat",
        "anomalyProficiency",
        "anomalyMastery",
        "energyRegen",
        "dmgBonus",
        ...CUSTOM_PANEL_ELEMENT_DMG_KEYS,
        "sheerForceFlat",
    ])

    for (const key of CUSTOM_PANEL_STAT_KEYS) {
        if (!hasOwn(customPanel, key)) {
            continue
        }
        const raw = customPanel[key]
        if (raw === "" || raw === null || raw === undefined) {
            continue
        }
        const value = Number(raw)
        if (!Number.isFinite(value)) {
            errors.push({ stat: key, reason: "invalidNumber" })
            continue
        }
        if (key === "hp" && value <= 0) {
            errors.push({ stat: key, reason: "nonPositiveHp" })
            continue
        }
        if (nonNegativeKeys.has(key) && value < 0) {
            errors.push({ stat: key, reason: "negativeValue" })
            continue
        }
        const naked = Number(baseline[key] ?? 0)
        const tolerance = key === "energyRegen" ? 0.015 : (CUSTOM_PANEL_PERCENT_KEYS.has(key) ? 0.05 : 1)
        if (naked > 0 && value < naked - tolerance) {
            warnings.push({
                stat: key,
                value,
                baseline: naked,
            })
        }
    }

    return {
        valid: errors.length === 0,
        errors,
        warnings,
        baseline,
    }
}

export function createCustomPanelCalculator(catalog, input = {}) {
    const customConfig = input.customPanelConfig ?? {
        panel: input.customPanel ?? {},
        fourPieceSetId: input.fourPieceSetId ?? "",
        twoPieceSetId: input.twoPieceSetId ?? "",
        mainStats: input.mainStats ?? {},
        fourPieceRuntimeInputs: input.fourPieceRuntimeInputs ?? {},
    }
    const baseContext = resolvePreparedPanelBaseContext(catalog, input)
    const fallbackValues = defaultCustomPanelValues(catalog, input)
    const normalizedValues = normalizeCustomPanelValues(customConfig.panel ?? {}, fallbackValues)
    const setCounts = buildCustomSetCounts({
        fourPieceSetId: customConfig.fourPieceSetId,
        twoPieceSetId: customConfig.twoPieceSetId,
    })
    const preparedInput = buildCustomCombatInput(catalog, input, customConfig)
    const baseState = buildPanelFromNormalizedValues(baseContext, normalizedValues)
    const baseDerived = resolveDerivedContributionsMap(baseContext, baseState.panel)
    const baseOutOfCombat = buildCustomOutOfCombatObject(
        baseContext,
        baseState.panel,
        baseState.rawHp,
        baseState.rawAtk,
        baseState.sheerForceFlat,
        normalizedValues,
        { round: false },
    )
    const inCombatCalculator = createInCombatPanelCalculator(catalog, preparedInput, {
        initialSetCounts: setCounts,
    })

    function buildOutOfCombat(statDelta = null, options = {}) {
        if (!statDelta || (Array.isArray(statDelta) && statDelta.length === 0)) {
            return options.round ? baseContext.helpers.roundNumbers(baseOutOfCombat) : baseOutOfCombat
        }
        const next = applyStatDeltaToCustomPanel(baseContext, baseState, baseDerived, statDelta)
        return buildCustomOutOfCombatObject(
            baseContext,
            next.panel,
            next.rawHp,
            next.rawAtk,
            next.sheerForceFlat,
            normalizedValues,
            { round: Boolean(options.round) },
        )
    }

    return {
        baseContext,
        setCounts,
        normalizedValues,
        baseOutOfCombat,
        preparedInput,
        buildOutOfCombat,
        calculate(options = {}) {
            return inCombatCalculator.calculateFromPreparedPanel(baseOutOfCombat, setCounts, {
                round: options.round !== false,
            })
        },
        scoreWithDelta(statDelta = null, options = {}) {
            const candidateOut = buildOutOfCombat(statDelta, { round: false })
            return inCombatCalculator.scoreFromPreparedPanel(candidateOut, setCounts, options)
        },
    }
}

export function calculateCustomPanelInCombat(catalog, input = {}, options = {}) {
    const calculator = createCustomPanelCalculator(catalog, input)
    return calculator.calculate(options)
}

function driveDiscRules(catalog) {
    const rules = catalog?.statRules?.driveDisc
    if (!rules) {
        throw new Error("Drive disc stat rules are missing.")
    }
    return rules
}

function preferredMainStatsForSlot(agent = {}, slot) {
    const source = agent?.preferredDriveDiscs?.mainStatLimits
        ?? agent?.preferredDriveDiscs?.mainStats
        ?? agent?.preferredDriveDiscs
        ?? {}
    const raw = source?.[String(slot)] ?? source?.[slot] ?? []
    const values = Array.isArray(raw) ? raw : raw ? [raw] : []
    return new Set(values.map(item => String(item ?? "").trim()).filter(Boolean))
}

function mainStatRemovalValidation(panel, stat) {
    const eps = 1e-6
    const checks = [
        { key: "hp", invalid: Number(panel.hp ?? 0) <= 0, label: "生命值" },
        { key: "atk", invalid: Number(panel.atk ?? 0) < -eps, label: "攻击力" },
        { key: "def", invalid: Number(panel.def ?? 0) < -eps, label: "防御力" },
        { key: "critRate", invalid: Number(panel.critRate ?? 0) < -eps, label: "暴击率" },
        { key: "critDmg", invalid: Number(panel.critDmg ?? 0) < -eps, label: "暴击伤害" },
        { key: "anomalyProficiency", invalid: Number(panel.anomalyProficiency ?? 0) < -eps, label: "异常精通" },
        { key: "anomalyMastery", invalid: Number(panel.anomalyMastery ?? 0) < -eps, label: "异常掌控" },
        { key: "impact", invalid: Number(panel.impact ?? 0) < -eps, label: "冲击力" },
        { key: "energyRegen", invalid: Number(panel.energyRegen ?? 0) < -eps, label: "能量自动回复" },
        { key: "penRatio", invalid: Number(panel.penRatio ?? 0) < -eps, label: "穿透率" },
    ]
    for (const key of CUSTOM_PANEL_ELEMENT_DMG_KEYS) {
        checks.push({ key, invalid: Number(panel[key] ?? 0) < -eps, label: key })
    }
    const failed = checks.find(item => item.invalid)
    if (failed) {
        return {
            valid: false,
            stat,
            failedPanelKey: failed.key,
        }
    }
    return { valid: true }
}

function pointsWithMarginalGains(points = [], baselineValue = 0) {
    let previousDamage = Number(baselineValue) || 0
    return points.map(point => {
        const currentDamage = Number(point.finalDamage ?? 0)
        const marginalAbsoluteGain = currentDamage - previousDamage
        const marginalRelativeGain = relativeChange(marginalAbsoluteGain, previousDamage)
        previousDamage = currentDamage
        return {
            ...point,
            marginalAbsoluteGain: rounded(marginalAbsoluteGain),
            marginalRelativeGain,
        }
    })
}

export function analyzeCustomPanel(catalog, input = {}, options = {}) {
    const calculator = options.calculator ?? createCustomPanelCalculator(catalog, input)
    const rules = driveDiscRules(catalog)
    const steps = rules.sRankSubStatBaseStep ?? {}
    const allowedSubStats = (Array.isArray(rules.subStatPool) ? rules.subStatPool : [])
        .filter(stat => Number(steps[stat] ?? 0) > 0)
    const includeGains = options.includeGains !== false
    const includeMainStats = options.includeMainStats !== false
    const maxRolls = includeGains
        ? Math.max(1, Math.min(50, Number(options.maxRolls ?? DEFAULT_MAX_GAIN_ROLLS) || DEFAULT_MAX_GAIN_ROLLS))
        : 1

    const baselineSummary = calculator.scoreWithDelta(null)
    const baselineDamage = numeric(baselineSummary?.finalDamage, 0)
    const objectiveKind = String(
        options.objectiveKind
        ?? (
            Array.isArray(input?.damage?.events)
            && input.damage.events.length === 1
            && input.damage.events[0]?.settlementType === "luminescence"
                ? "luminescenceTeamScore"
                : "damage"
        ),
    )

    const gainSeriesAll = allowedSubStats.map(stat => {
        const step = Number(steps[stat])
        const rawPoints = []
        for (let rolls = 1; rolls <= maxRolls; rolls += 1) {
            const addedValue = step * rolls
            const summary = calculator.scoreWithDelta([{ stat, value: addedValue }])
            const currentDamage = numeric(summary?.finalDamage, 0)
            const absoluteGain = currentDamage - baselineDamage
            rawPoints.push({
                rolls,
                addedValue: rounded(addedValue),
                finalDamage: rounded(currentDamage),
                absoluteGain: rounded(absoluteGain),
                relativeGain: relativeChange(absoluteGain, baselineDamage),
            })
        }
        const points = pointsWithMarginalGains(rawPoints, baselineDamage)
        const hasAnyGain = points.some(point => Math.abs(Number(point.absoluteGain ?? 0)) > DIFF_EPSILON)
        return {
            stat,
            mode: PERCENT_SUB_STATS.has(stat) ? "pct" : "flat",
            step,
            hasAnyGain,
            points,
        }
    })

    const substatDiffs = gainSeriesAll
        .map(item => {
            const first = item.points[0]
            return {
                stat: item.stat,
                mode: item.mode,
                step: item.step,
                addedValue: first?.addedValue ?? rounded(item.step),
                finalDamage: first?.finalDamage ?? rounded(baselineDamage),
                absoluteDiff: first?.absoluteGain ?? 0,
                relativeDiff: first?.relativeGain ?? null,
                hasSingleRollGain: Math.abs(Number(first?.absoluteGain ?? 0)) > DIFF_EPSILON,
                hasAnyCurveGain: item.hasAnyGain,
            }
        })
        .sort((left, right) =>
            Number(right.absoluteDiff) - Number(left.absoluteDiff)
            || String(left.stat).localeCompare(String(right.stat)),
        )

    const gainStats = includeGains
        ? gainSeriesAll
            .filter(item => item.hasAnyGain)
            .sort((left, right) =>
                Number(right.points[0]?.absoluteGain ?? 0) - Number(left.points[0]?.absoluteGain ?? 0)
                || String(left.stat).localeCompare(String(right.stat)),
            )
        : []

    const mainStatDiffsBySlot = {}
    if (includeMainStats) {
        const customConfig = input.customPanelConfig ?? {
            mainStats: input.mainStats ?? {},
        }
        const mainStats = normalizeCustomMainStats(customConfig.mainStats ?? {})
        const pools = rules.mainStatPools ?? {}
        const maxValues = rules.sRankMaxMainStat ?? {}
        const agent = calculator.baseContext.agent

        for (const slot of MAIN_STAT_SLOTS) {
            const slotKey = String(slot)
            const pool = Array.isArray(pools[slotKey]) ? pools[slotKey] : []
            const currentStat = mainStats[slotKey]
            const recommendedSet = preferredMainStatsForSlot(agent, slot)

            if (!currentStat || !pool.includes(currentStat) || !Number.isFinite(Number(maxValues[currentStat]))) {
                mainStatDiffsBySlot[slotKey] = {
                    slot,
                    status: "unset",
                    current: null,
                    candidates: [],
                }
                continue
            }

            const currentValue = Number(maxValues[currentStat])
            const removedOut = calculator.buildOutOfCombat([{ stat: currentStat, value: -currentValue }])
            const removalCheck = mainStatRemovalValidation(removedOut.panel, currentStat)
            if (!removalCheck.valid) {
                mainStatDiffsBySlot[slotKey] = {
                    slot,
                    status: "invalidBaseline",
                    invalidReason: removalCheck.failedPanelKey,
                    current: {
                        stat: currentStat,
                        mode: statMode(currentStat),
                        value: rounded(currentValue),
                    },
                    candidates: [],
                }
                continue
            }

            const candidates = pool
                .filter(stat => stat !== currentStat && Number.isFinite(Number(maxValues[stat])))
                .map(stat => {
                    const value = Number(maxValues[stat])
                    const summary = calculator.scoreWithDelta([
                        { stat: currentStat, value: -currentValue },
                        { stat, value },
                    ])
                    const currentFinalDamage = numeric(summary?.finalDamage, 0)
                    const absoluteDiff = currentFinalDamage - baselineDamage
                    return {
                        stat,
                        mode: statMode(stat),
                        value: rounded(value),
                        currentStat,
                        currentValue: rounded(currentValue),
                        recommended: recommendedSet.has(stat),
                        finalDamage: rounded(currentFinalDamage),
                        absoluteDiff: rounded(absoluteDiff),
                        relativeDiff: relativeChange(absoluteDiff, baselineDamage),
                    }
                })
                .sort((left, right) =>
                    Number(right.absoluteDiff) - Number(left.absoluteDiff)
                    || Number(right.recommended) - Number(left.recommended)
                    || String(left.stat).localeCompare(String(right.stat)),
                )

            mainStatDiffsBySlot[slotKey] = {
                slot,
                status: "ready",
                current: {
                    stat: currentStat,
                    mode: statMode(currentStat),
                    value: rounded(currentValue),
                },
                candidates,
            }
        }
    }

    return {
        objectiveKind,
        maxRolls,
        baseline: {
            finalDamage: rounded(baselineDamage),
            isZeroBaseline: Math.abs(baselineDamage) <= DIFF_EPSILON,
            panel: baselineSummary?.panel ?? {},
            selectedDmgBonus: baselineSummary?.selectedDmgBonus ?? 0,
        },
        substatDiffs,
        gains: {
            maxRolls,
            stats: gainStats,
        },
        mainStatDiffsBySlot,
    }
}
