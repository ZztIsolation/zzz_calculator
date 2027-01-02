import {
    DAMAGE_ELEMENTS,
    DIRECT_DAMAGE_ELEMENTS,
    DAMAGE_EVENT_KINDS,
    DISORDER_TYPES,
    OUT_OF_COMBAT_REQUIREMENT_STAT_LABELS,
    SPECIALTY_LABELS,
    TEAMMATE_ABILITY_LABELS,
} from "./combatDefinitions.js"
import { AGENT_ATTRIBUTE_LABELS } from "./agentAttributes.js"
import { evaluateFormulaExpression, validateFormulaExpression } from "./formulaEvaluator.js"
import { isDefaultCalculationCinemaLevel } from "./defaultCalculationConfig.js"
import { preferredMainStatSource, isMainStatSourceObject, mainStatSlotValues } from "./preferred-main-stats.js"
import {
    isSupportedPriorityStat,
    MAX_OPTIMIZATION_PRIORITIES,
    normalizePriorityTargetSource,
    OPTIMIZER_OBJECTIVE_MODES,
    resolveMechanismCapTarget,
} from "./optimizer-objectives.js"
import {
    SKILL_TAG_VALUES,
    SKILL_TYPE_LABELS,
    SKILL_TYPE_VALUES,
    normalizeSkillTarget,
    skillTypeForMove,
    unknownLegacySkillTargetPrefixes,
} from "./skillTargets.js"
import {
    ANOMALY_SETTLEMENT_TYPE_VALUES,
    anomalySettlementTypes,
    COMMON_ANOMALY_TARGET_STAT_VALUES,
    ELEMENT_DAMAGE_STAT_BY_ELEMENT,
    ELEMENT_RES_IGNORE_STAT_BY_ELEMENT,
    ELEMENT_RES_REDUCTION_STAT_BY_ELEMENT,
    ELEMENT_CRIT_DMG_STATS,
    ELEMENT_DEF_IGNORE_STATS,
    ELEMENT_SHARP_DMG_STATS,
    SHEER_DAMAGE_MODIFIER_KIND_VALUES,
    SKILL_TARGET_STAT_KEYS,
    isSkillTargetStat,
} from "./effectRuleTargets.js"
import { minimumCinemaLevelForReleaseProfile, validateAnomalyReleaseProfile, VELINA_RELEASE_SOURCES } from "./anomalyRelease.js"
import { turbulenceBaseEffects } from "./anomalySettlement.js"
import { damageSkillRowsWithGeneratedTotals, skillEffectTargetRows, skillMoveMinimumCinemaLevel } from "./skillMultiplierCandidates.js"
import {
    applyFormulaSourceBounds,
    isAllowedInCombatFormulaOutput,
    IN_COMBAT_FORMULA_SOURCE_STATS,
    formulaExpressionVariables,
    isAllowedInCombatFormulaSourceStat,
    isAllowedInCombatFormulaSourceType,
    parseFormulaSourceBound,
} from "./effectFormula.js"
import {
    ADD_FORMULA_PARAMETERS_OPERATION,
    FOLLOW_BUFF_COVERAGE_OPERATION,
    SCALE_FORMULA_PARAMETER_BY_COVERAGE_OPERATION,
    SHARED_MECHANISM_SKILL_LEVEL_COUNT,
    findSharedMechanism,
    inspectMechanismConsumerBindings,
    listSelfMechanismConsumers,
    projectAgentSelfMechanismBuffs,
    projectSelfMechanismBuff,
    projectTeammateGroupMechanismBuffs,
    projectTeammateMechanismBuff,
    usesSharedMechanism,
} from "./sharedMechanism.js"

const ID_PATTERN = /^[a-z0-9][a-z0-9_.-]*$/
const PLACEHOLDER_NAMES = new Set(["未命名"])

export const SYSTEM_MANAGED_SKILL_GROUP_COUNTS = Object.freeze({
    defaultCount: 1,
    minCount: 0,
    step: 1,
})

export const SYSTEM_MANAGED_COVERAGE = Object.freeze({
    default: 1,
    min: 0,
    max: 1,
    step: 0.1,
})

export function createSystemManagedCoverage(defaultValue = 1) {
    return { ...SYSTEM_MANAGED_COVERAGE, default: defaultValue }
}

function normalizeCoverageMetadata(coverage) {
    if (!coverage || typeof coverage !== "object" || Array.isArray(coverage)) {
        return coverage
    }
    if (coverage.default === undefined || coverage.default === null || coverage.default === "") {
        coverage.default = 1
    }
    coverage.min = SYSTEM_MANAGED_COVERAGE.min
    coverage.max = SYSTEM_MANAGED_COVERAGE.max
    coverage.step = SYSTEM_MANAGED_COVERAGE.step
    return coverage
}

export function applySystemManagedMaintenanceFields(value) {
    if (Array.isArray(value)) {
        value.forEach(applySystemManagedMaintenanceFields)
        return value
    }
    if (!value || typeof value !== "object") {
        return value
    }

    if (Array.isArray(value.anomalyReleaseProfiles)) {
        for (const profile of value.anomalyReleaseProfiles) {
            if (!profile || typeof profile !== "object" || Array.isArray(profile)) continue
            if (profile.minCinemaLevel !== undefined
                && (profile.minimumCinemaLevel === undefined || profile.minimumCinemaLevel === profile.minCinemaLevel)) {
                profile.minimumCinemaLevel = profile.minCinemaLevel
                delete profile.minCinemaLevel
            }
            // Conflicting aliases remain visible to validation; never silently choose one on save.
        }
    }
    if (Array.isArray(value.skillGroups)) {
        value.skillGroups.forEach(group => {
            if (group && typeof group === "object" && !Array.isArray(group)) {
                delete group.maxCount
                if (group.authoredCountRange !== true) {
                    Object.assign(group, SYSTEM_MANAGED_SKILL_GROUP_COUNTS)
                }
            }
        })
    }
    const legacyCoverage = normalizeCoverageMetadata(value.coverage)
    if (legacyCoverage && Array.isArray(value.effects)) {
        value.effects.forEach(rule => {
            if (rule && typeof rule === "object" && !Array.isArray(rule) && !rule.coverage) {
                rule.coverage = { ...legacyCoverage }
            }
        })
        delete value.coverage
    }

    normalizeCoverageMetadata(value.coverage)
    Object.values(value).forEach(applySystemManagedMaintenanceFields)
    return value
}

/**
 * Synchronize stored compatibility values for rules whose actual value is
 * resolved from a scaling table at runtime. The first row is the legacy
 * fallback used by older consumers; malformed scaling data is deliberately
 * left untouched so the normal validator can report it.
 */
export function repairDynamicValueSourceFallbacks(agent, repairs = []) {
    if (!agent || typeof agent !== "object" || Array.isArray(agent)) {
        return repairs
    }

    const coreLevels = agent.coreSkill?.corePassiveScaling?.levels
    const potentialLevels = agent.potentialVision?.scaling?.levels
    const visit = (effectSet, basePath) => {
        const effects = Array.isArray(effectSet?.effects) ? effectSet.effects : []
        effects.forEach((rule, index) => {
            for (const [name, parameterSource] of Object.entries(rule?.formula?.parameterSources ?? {})) {
                if (parameterSource?.kind !== "corePassiveScaling" || !rule.formula?.parameters
                    || !Object.prototype.hasOwnProperty.call(rule.formula.parameters, name)) continue
                const field = String(parameterSource.field ?? "")
                const firstValue = Number(coreLevels?.[0]?.[field])
                if (!field || !Number.isFinite(firstValue) || Number(rule.formula.parameters[name]) === firstValue) continue
                repairs.push({ path: `${basePath}.effects[${index}].formula.parameters.${name}`,
                    sourceKind: "corePassiveScaling", field, from: rule.formula.parameters[name], to: firstValue })
                rule.formula.parameters[name] = firstValue
            }
            const source = rule?.valueSource
            if (!source || typeof source !== "object") return
            const levels = source.kind === "corePassiveScaling"
                ? coreLevels
                : source.kind === "potentialVisionScaling"
                    ? potentialLevels
                    : null
            if (!Array.isArray(levels) || !levels.length) return
            const field = String(source.field ?? "").trim()
            const firstValue = Number(levels[0]?.[field])
            if (!field || !Number.isFinite(firstValue)) return
            const currentValue = Number(rule.value)
            if (Number.isFinite(currentValue) && Math.abs(currentValue - firstValue) <= 1e-9) return
            const path = `${basePath}.effects[${index}].value`
            repairs.push({
                path,
                sourceKind: source.kind,
                field,
                from: rule.value,
                to: firstValue,
            })
            rule.value = firstValue
        })
    }

    visit(agent.combatBuffs?.corePassive, "combatBuffs.corePassive")
    visit(agent.combatBuffs?.additionalAbility, "combatBuffs.additionalAbility")
    ;(agent.combatBuffs?.skillBuffs ?? []).forEach((buff, index) => {
        visit(buff, `combatBuffs.skillBuffs[${index}]`)
    })
    ;(agent.combatBuffs?.cinemaBuffs ?? []).forEach((buff, index) => {
        visit(buff, `combatBuffs.cinemaBuffs[${index}]`)
    })
    return repairs
}

export const FIELD_BUFF_MODE_OPTIONS = Object.freeze([
    {
        modeId: "defense_v5",
        label: "Defense Battle",
        selectLabel: { zhCN: "防卫战" },
        source: { zhCN: "防卫战 v5", en: "Defense Battle" },
    },
    {
        modeId: "critical_assault",
        label: "Perilous Situation",
        selectLabel: { zhCN: "危局" },
        source: { zhCN: "危局强袭战", en: "Perilous Situation" },
    },
])
export const FIELD_BUFF_GAME_VERSIONS = Object.freeze(["3.0", "3.1", "3.2", "3.3", "3.4"])
export const FIELD_BUFF_PHASE_OPTIONS = Object.freeze([
    { phaseNo: 1, phaseName: { zhCN: "第一期" } },
    { phaseNo: 2, phaseName: { zhCN: "第二期" } },
    { phaseNo: 3, phaseName: { zhCN: "第三期" } },
    { phaseNo: 4, phaseName: { zhCN: "第四期" } },
])

const FIELD_BUFF_MODE_IDS = new Set(FIELD_BUFF_MODE_OPTIONS.map(option => option.modeId))
const FIELD_BUFF_GAME_VERSION_VALUES = new Set(FIELD_BUFF_GAME_VERSIONS)
const FIELD_BUFF_PHASE_VALUES = new Set(FIELD_BUFF_PHASE_OPTIONS.map(option => option.phaseNo))

export function fieldBuffModeOption(modeId) {
    const id = String(modeId ?? "").trim()
    return FIELD_BUFF_MODE_OPTIONS.find(option => option.modeId === id) ?? null
}

export function fieldBuffPhaseOption(phaseNo) {
    const no = Number(phaseNo)
    return FIELD_BUFF_PHASE_OPTIONS.find(option => option.phaseNo === no) ?? null
}

export function fieldBuffPhaseName(phaseNo) {
    return fieldBuffPhaseOption(phaseNo)?.phaseName ?? null
}

const ATTRIBUTE_VALUES = new Set(Object.keys(AGENT_ATTRIBUTE_LABELS))
const DAMAGE_ELEMENT_VALUES = new Set(DAMAGE_ELEMENTS)
const DIRECT_DAMAGE_ELEMENT_VALUES = new Set(DIRECT_DAMAGE_ELEMENTS)
const OUT_OF_COMBAT_REQUIREMENT_STAT_VALUES = new Set(Object.keys(OUT_OF_COMBAT_REQUIREMENT_STAT_LABELS))
const SPECIALTY_VALUES = new Set(Object.keys(SPECIALTY_LABELS))
const TEAMMATE_ABILITY_TYPES = new Set(Object.keys(TEAMMATE_ABILITY_LABELS))
const RARITY_VALUES = new Set(["B", "A", "S"])
const SOURCE_TYPE_VALUES = new Set(["teammate", "self", "boss", "field", "manual"])
const EFFECT_SCOPE_VALUES = new Set(["outOfCombat", "inCombat"])
const IMPLICIT_EFFECT_SCOPE_BY_SOURCE_TYPE = new Map([
    ["driveDisc2pc", "outOfCombat"],
    ["driveDisc4pc", "inCombat"],
    ["driveDisc4pcTeam", "inCombat"],
])
const EFFECT_TYPE_VALUES = new Set(["fixed", "derived", "formula", "stacked", "damageModifier"])
const EFFECT_VALUE_SOURCE_KIND_VALUES = new Set(["corePassiveScaling", "potentialVisionScaling", "teammateSkillScaling"])
const FORMULA_SOURCE_KIND_VALUES = new Set(["runtime", "inCombatStat", "outOfCombatStat"])
const BUFF_MODIFIER_OPERATION_VALUES = new Set(["multiplyResolvedValue", "addValue", "addSkillTag", ADD_FORMULA_PARAMETERS_OPERATION, FOLLOW_BUFF_COVERAGE_OPERATION, SCALE_FORMULA_PARAMETER_BY_COVERAGE_OPERATION])
const FORMULA_VALUE_UNIT_VALUES = new Set(["storedValue", "storedPercent"])
const OUT_OF_COMBAT_EFFECT_SOURCE_KIND_VALUES = new Set(["outOfCombatStat"])
const SKILL_ROW_KIND_VALUES = new Set(["damageMultiplier", "releaseMultiplier", "polarizedDisorderMultiplier", "dazeMultiplier", "energyCost", "statBonus"])
const SKILL_ROW_DAMAGE_BASIS_VALUES = new Set(["atk", "def", "sheerForce", "anomalyProficiency"])
const SKILL_LEVEL_SCALE_VALUES = new Set(["skill", "coreSkill"])
const CORE_SKILL_LEVEL_VALUES = new Set(["0", "A", "B", "C", "D", "E", "F"])
const DAMAGE_EVENT_KIND_VALUES = new Set(DAMAGE_EVENT_KINDS)
const CALCULATION_EVENT_KIND_VALUES = new Set([...DAMAGE_EVENT_KIND_VALUES, "skillGroup"])
const DISORDER_TYPE_VALUES = new Set(DISORDER_TYPES)
const ANOMALY_VARIANT_VALUES = new Set(["normal", "polarizedAssault"])
const CALCULATION_MODE_VALUES = new Set(["single", "sheer", "sharp", "anomaly", "custom"])
const DAMAGE_MODIFIER_KIND_VALUES = new Set(["imbuementDmgBonus", "finalDmgBonus", "enemyDamageTakenBonus", "anomalyDamageBonus", "turbulenceDamageBonus", "disorderDamageBonus", "alienationCoefficientBonus", "baseMultiplierBonus", "turbulenceBaseMultiplierBonus", "disorderBaseMultiplierBonus", "anomalyCritRate", "anomalyCritDmg", "anomalyCritRatePerInitialMasteryAbove100", "stunDmgMultiplierBonus", "stunDmgMultiplierBonusAlways", "stunDmgMultiplierBonusCapAlways", "stunDmgMultiplierBonusFloorAlways", "directDamageBonus", "skillMultiplierBonus", "skillMultiplierScaleBonus", "sharpDmgBonus", "lacerationDmg", ...ELEMENT_SHARP_DMG_STATS, ...SHEER_DAMAGE_MODIFIER_KIND_VALUES, ...ELEMENT_CRIT_DMG_STATS, ...ELEMENT_DEF_IGNORE_STATS])
const SKILL_TARGET_DAMAGE_MODIFIER_KIND_VALUES = new Set(["directDamageBonus", "skillMultiplierBonus", "skillMultiplierScaleBonus"])
const DAMAGE_MODIFIER_VALUE_UNIT_VALUES = new Set(["decimal"])
const RULE_TARGET_KIND_VALUES = new Set(["default", "skill", "anomaly"])
const DEFAULT_EVENT_MODIFIER_STAT_VALUES = new Set(["imbuementDmgBonus", "finalDmgBonus", "enemyDamageTakenBonus", "anomalyDamageBonus", "turbulenceDamageBonus", "disorderDamageBonus", "alienationCoefficientBonus", "baseMultiplierBonus", "turbulenceBaseMultiplierBonus", "disorderBaseMultiplierBonus", "anomalyCritRate", "anomalyCritDmg", "anomalyCritRatePerInitialMasteryAbove100", "anomalyDurationBonusSeconds", "releaseProficiencyYieldBonus", "releaseMultiplierBonus", "stunDmgMultiplierBonus", "stunDmgMultiplierBonusAlways", "stunDmgMultiplierBonusCapAlways", "sharpDmgBonus", ...ELEMENT_SHARP_DMG_STATS, ...SHEER_DAMAGE_MODIFIER_KIND_VALUES, ...ELEMENT_CRIT_DMG_STATS, ...ELEMENT_DEF_IGNORE_STATS])
const ANOMALY_TARGET_STAT_VALUES = new Set([
    "allResIgnore",
    ...Object.values(ELEMENT_RES_IGNORE_STAT_BY_ELEMENT),
    "enemyDefReduction",
    "enemyDefIgnore",
    "enemyResReduction",
    ...Object.values(ELEMENT_RES_REDUCTION_STAT_BY_ELEMENT),
    "dmgBonus",
    ...Object.values(ELEMENT_DAMAGE_STAT_BY_ELEMENT),
    "anomalyDamageBonus",
    "turbulenceDamageBonus",
    "disorderDamageBonus",
    "baseMultiplierBonus",
    "turbulenceBaseMultiplierBonus",
    "disorderBaseMultiplierBonus",
    "anomalyCritRate",
    "anomalyCritDmg",
    "anomalyCritRatePerInitialMasteryAbove100",
    "anomalyDurationBonusSeconds",
    "releaseProficiencyYieldBonus",
    "releaseMultiplierBonus",
    "stunDmgMultiplierBonus",
    "stunDmgMultiplierBonusAlways",
    "stunDmgMultiplierBonusCapAlways",
    "stunDmgMultiplierBonusFloorAlways",
    ...ELEMENT_DEF_IGNORE_STATS,
])
const ANOMALY_EFFECT_VALUES = new Set(["assault", "shatter", "burn", "shock", "corruption", "frozen", "frost_frozen", "flinch", "wind_corrosion", "turbulence"])
const ANOMALY_MAINTENANCE_TYPE_VALUES = new Set(["anomaly", "disorder", "turbulence"])
const STAT_VALUES = new Set([
    "atkFlat",
    "atkPct",
    "hpFlat",
    "hpPct",
    "sheerForceFlat",
    "defFlat",
    "defPct",
    "critRate",
    "critDmg",
    "impact",
    "impactPct",
    "impactFlat",
    "anomalyProficiency",
    "anomalyProficiencyPerMasteryAbove140",
    "anomalyMastery",
    "anomalyMasteryFlat",
    "energyRegen",
    "energyRegenPct",
    "penFlat",
    "penRatio",
    "allResIgnore",
    ...Object.values(ELEMENT_RES_IGNORE_STAT_BY_ELEMENT),
    "dmgBonus",
    "hpBase",
    "atkBase",
    "defBase",
    ...Object.values(ELEMENT_DAMAGE_STAT_BY_ELEMENT),
    "lacerationDmg",
    "sharpDmgBonus",
    ...ELEMENT_SHARP_DMG_STATS,
    "enemyDefReduction",
    "enemyDefIgnore",
    "enemyDefFlatReduction",
    "enemyResReduction",
    ...Object.values(ELEMENT_RES_REDUCTION_STAT_BY_ELEMENT),
])
const IMPORTANT_PANEL_STAT_VALUES = new Set([
    "hp",
    "atk",
    "def",
    "critRate",
    "critDmg",
    "lacerationDmg",
    "impact",
    "anomalyProficiency",
    "anomalyMastery",
    "energyRegen",
    "penFlat",
    "penRatio",
    "dmgBonus",
    "sheerForce",
])
const RULE_STAT_VALUES = new Set([...STAT_VALUES, ...DEFAULT_EVENT_MODIFIER_STAT_VALUES, ...SKILL_TARGET_STAT_KEYS, ...ANOMALY_TARGET_STAT_VALUES])
const TARGET_STAT_VALUES = new Set([
    "enemyDefReduction",
    "enemyDefIgnore",
    "enemyDefFlatReduction",
    "enemyResReduction",
    ...Object.values(ELEMENT_RES_REDUCTION_STAT_BY_ELEMENT),
])
const MODE_VALUES = new Set(["flat", "pct"])
const BASIS_VALUES = new Set(["baseHp", "outOfCombatHp", "baseAtk", "outOfCombatAtk", "baseDef", "outOfCombatDef"])
const REQUIRED_ATK_PCT_BASIS_SOURCE_TYPES = new Set(["self", "wEngine", "driveDisc4pc"])

const AGENT_LEVEL_STATS = [
    "hpBase",
    "atkBase",
    "defBase",
    "critRate",
    "critDmg",
    "impact",
    "anomalyProficiency",
    "anomalyMastery",
    "energyRegen",
    "penRatio",
]

function zh(value) {
    if (typeof value === "string") {
        return value.trim()
    }

    return String(value?.zhCN ?? value?.en ?? "").trim()
}

function numeric(value) {
    const number = Number(value)
    return Number.isFinite(number) ? number : NaN
}

function hasText(value) {
    return zh(value).length > 0
}

function isPlaceholderName(value) {
    return PLACEHOLDER_NAMES.has(zh(value))
}

function rulesOf(effect = {}) {
    if (Array.isArray(effect?.effects)) {
        return effect.effects
    }

    if (Array.isArray(effect?.stats)) {
        return effect.stats.map((stat, index) => ({
            id: stat.id ?? `legacy-${index + 1}`,
            type: "fixed",
            ...stat,
        }))
    }

    return []
}

function buffModifiersOf(effect = {}) {
    return Array.isArray(effect?.buffModifiers) ? effect.buffModifiers : []
}

function hasRulesOrModifiers(effect = {}) {
    return rulesOf(effect).length > 0 || buffModifiersOf(effect).length > 0
}

function isValidHttpUrl(value) {
    try {
        const url = new URL(value)
        return url.protocol === "http:" || url.protocol === "https:"
    } catch {
        return false
    }
}

function add(errors, path, message) {
    errors.push(`${path}: ${message}`)
}

function requireId(errors, item, path = "id") {
    const id = String(item?.id ?? "").trim()
    if (!id) {
        add(errors, path, "必填。")
        return
    }
    if (!ID_PATTERN.test(id)) {
        add(errors, path, "只能使用小写字母、数字、下划线、点号或连字符，且必须以小写字母或数字开头。")
    }
}

function validateOptionalId(errors, item, path = "id") {
    const id = String(item?.id ?? "").trim()
    if (id && !ID_PATTERN.test(id)) {
        add(errors, path, "只能使用小写字母、数字、下划线、点号或连字符，且必须以小写字母或数字开头。")
    }
}

function requireName(errors, value, path) {
    if (!hasText(value)) {
        add(errors, path, "中文名必填。")
        return
    }
    if (isPlaceholderName(value)) {
        add(errors, path, "保存前请把“未命名”改成正式名称。")
    }
}

function requireEnum(errors, value, values, path) {
    if (!values.has(value)) {
        add(errors, path, "不是支持的选项。")
    }
}

function requireFinite(errors, value, path) {
    if (!Number.isFinite(numeric(value))) {
        add(errors, path, "必须是有效数字。")
        return NaN
    }
    return numeric(value)
}

function validateOptionalSources(errors, item, imagePath) {
    const image = imagePath ? String(imagePath).trim() : ""
    if (image && !image.startsWith("/assets/") && !isValidHttpUrl(image)) {
        add(errors, "images", "图片路径必须是 /assets/... 或 http(s) URL。")
    }

    const source = String(item?.images?.source ?? item?.sources?.[0] ?? "").trim()
    if (source && !isValidHttpUrl(source)) {
        add(errors, "sources", "资料来源必须是 http(s) URL。")
    }
}

function validateCoverage(errors, coverage, path) {
    if (!coverage) {
        return
    }

    const value = requireFinite(errors, coverage.default, `${path}.default`)
    if (Number.isFinite(value) && (value < 0 || value > 1)) {
        add(errors, `${path}.default`, "覆盖率必须在 0 到 1 之间。")
    }
}

function validateModificationValues(errors, container, key, path, rankOneValue) {
    if (!container) {
        return
    }

    if (typeof container !== "object" || Array.isArray(container)) {
        add(errors, path, "必须是 JSON 对象。")
        return
    }

    const values = container[key]
    if (!Array.isArray(values) || values.length !== 5) {
        add(errors, `${path}.${key}`, "必须覆盖 1-5 级五个实际值。")
    } else {
        values.forEach((value, index) => requireFinite(errors, value, `${path}.${key}[${index}]`))
    }

    const rankOne = Number(values?.[0])
    if (Number.isFinite(rankOne) && Number.isFinite(rankOneValue) && Math.abs(rankOne - rankOneValue) > 1e-9) {
        add(errors, `${path}.${key}[0]`, "1级实际值必须与规则当前数值一致。")
    }
}

function validateRuntimeParameters(errors, parameters, path = "runtimeParameters") {
    if (parameters === undefined) {
        return
    }
    if (!Array.isArray(parameters)) {
        add(errors, path, "必须是数组。")
        return
    }
    const ids = new Set()
    parameters.forEach((parameter, index) => {
        const parameterPath = `${path}[${index}]`
        const id = String(parameter?.id ?? "").trim()
        if (!/^[A-Za-z][A-Za-z0-9]*$/.test(id)) {
            add(errors, `${parameterPath}.id`, "必须是有效的运行时参数标识符。")
        }
        if (id && ids.has(id)) {
            add(errors, `${parameterPath}.id`, "运行时参数 ID 不能重复。")
        }
        ids.add(id)
        requireEnum(errors, parameter?.kind, new Set(["enum"]), `${parameterPath}.kind`)
        if (!Array.isArray(parameter?.values) || !parameter.values.length) {
            add(errors, `${parameterPath}.values`, "枚举参数至少需要一个可选值。")
            return
        }
        const values = parameter.values.map(value => String(value))
        if (new Set(values).size !== values.length) {
            add(errors, `${parameterPath}.values`, "枚举参数的可选值不能重复。")
        }
        if (!values.includes(String(parameter.defaultValue))) {
            add(errors, `${parameterPath}.defaultValue`, "默认值必须属于可选值。")
        }
    })
}

function validateTeammateSkillScaling(errors, source, path, base, sourceType, modificationValues) {
    if (sourceType !== "teammate" || modificationValues !== undefined) {
        add(errors, path, "队友技能成长仅用于队友增益，不能同时引用音擎改装。")
    }
    if (![base, source.level14, source.level16].every(Number.isFinite)) {
        add(errors, path, "请填写技能 12、14、16 级的数值。")
    }
}

function validateEffectRule(errors, rule = {}, path, sourceType = "manual", scope = "outOfCombat", context = {}) {
    const type = rule.type ?? "fixed"
    const targetKind = rule.target?.kind ?? "default"
    const inheritedScope = sourceType === "driveDisc2pc" && targetKind === "skill"
        ? "inCombat"
        : scope
    const effectiveScope = rule.scope ?? inheritedScope
    requireEnum(errors, type, EFFECT_TYPE_VALUES, `${path}.type`)
    requireEnum(errors, effectiveScope, EFFECT_SCOPE_VALUES, `${path}.scope`)
    validateCoverage(errors, rule.coverage, `${path}.coverage`)
    if (rule.coverage && effectiveScope !== "inCombat") {
        add(errors, `${path}.coverage`, "只有局内 Buff 增幅可以配置覆盖率。")
    }
    for (const [key, label] of [["durationSeconds", "持续时间"], ["cooldownSeconds", "冷却时间"]]) {
        if (rule[key] === undefined || rule[key] === null || rule[key] === "") continue
        const value = requireFinite(errors, rule[key], `${path}.${key}`)
        if (Number.isFinite(value) && value <= 0) {
            add(errors, `${path}.${key}`, `${label}必须大于 0。`)
        }
    }
    if (rule.requirement?.specialty) {
        requireEnum(errors, rule.requirement.specialty, SPECIALTY_VALUES, `${path}.requirement.specialty`)
    }
    const team = rule.requirement?.team
    if (team !== undefined) {
        if (sourceType !== "field") {
            add(errors, `${path}.requirement.team`, "队伍特性要求仅用于场地增益。")
        }
        requireEnum(errors, team?.specialty, SPECIALTY_VALUES, `${path}.requirement.team.specialty`)
        if (!Number.isInteger(team?.minimum) || team.minimum < 1 || team.minimum > 3) {
            add(errors, `${path}.requirement.team.minimum`, "所需人数必须为 1 至 3 的整数。")
        }
    }
    if (rule.requirement?.attribute) {
        requireEnum(errors, rule.requirement.attribute, ATTRIBUTE_VALUES, `${path}.requirement.attribute`)
    }
    if (rule.requirement?.eventDamageKind !== undefined) {
        requireEnum(errors, rule.requirement.eventDamageKind, DAMAGE_EVENT_KIND_VALUES, `${path}.requirement.eventDamageKind`)
        if (effectiveScope !== "inCombat"
            || (targetKind === "default" && !DEFAULT_EVENT_MODIFIER_STAT_VALUES.has(rule.stat) && !isSkillTargetStat(rule.stat))) {
            add(errors, `${path}.requirement.eventDamageKind`, "伤害类型条件仅适用于局内事件增幅。")
        }
    }
    if (rule.requirement?.eventStunned !== undefined) {
        if (typeof rule.requirement.eventStunned !== "boolean") {
            add(errors, `${path}.requirement.eventStunned`, "失衡状态要求必须是布尔值。")
        } else if (effectiveScope !== "inCombat"
            || (targetKind === "default" && !DEFAULT_EVENT_MODIFIER_STAT_VALUES.has(rule.stat) && !isSkillTargetStat(rule.stat))) {
            add(errors, `${path}.requirement.eventStunned`, "失衡状态要求仅适用于局内事件增幅。")
        }
    }
    for (const key of ["minPotentialLevel", "maxPotentialLevel"]) {
        if (rule.requirement?.[key] == null) continue
        const level = Number(rule.requirement[key])
        if (sourceType !== "self" || !context.agent?.potentialVision) {
            add(errors, `${path}.requirement.${key}`, "潜能条件只能用于具有潜能影像的角色自身效果。")
        } else if (!Number.isInteger(level) || level < 0 || level > Number(context.agent.potentialVision.maxLevel)) {
            add(errors, `${path}.requirement.${key}`, "潜能条件必须位于 P0 到角色最高潜能等级之间。")
        }
    }
    if (Number(rule.requirement?.minPotentialLevel) > Number(rule.requirement?.maxPotentialLevel)) {
        add(errors, `${path}.requirement`, "最低潜能等级不能高于最高潜能等级。")
    }
    if (rule.requirement?.agentIds !== undefined) {
        const ids = rule.requirement.agentIds
        if (!Array.isArray(ids)) {
            add(errors, `${path}.requirement.agentIds`, "限定角色必须是 ID 数组。")
        } else {
            const seen = new Set()
            ids.forEach((id, index) => {
                if (typeof id !== "string" || !id.trim()) {
                    add(errors, `${path}.requirement.agentIds[${index}]`, "角色 ID 不能为空。")
                } else {
                    validateOptionalId(errors, { id }, `${path}.requirement.agentIds[${index}]`)
                }
                if (seen.has(id)) add(errors, `${path}.requirement.agentIds[${index}]`, "限定角色不能重复。")
                if (Array.isArray(rule.requirement.excludedAgentIds) && rule.requirement.excludedAgentIds.includes(id)) {
                    add(errors, `${path}.requirement.agentIds[${index}]`, "限定角色不能同时被排除。")
                }
                seen.add(id)
            })
        }
    }
    if (rule.requirement?.excludedAgentIds !== undefined) {
        if (!Array.isArray(rule.requirement.excludedAgentIds)) {
            add(errors, `${path}.requirement.excludedAgentIds`, "排除角色必须是 ID 数组。")
        } else {
            rule.requirement.excludedAgentIds.forEach((agentId, index) =>
                validateOptionalId(errors, { id: agentId }, `${path}.requirement.excludedAgentIds[${index}]`))
        }
    }
    if (rule.requirement?.excludedSpecialties !== undefined) {
        if (!Array.isArray(rule.requirement.excludedSpecialties)) {
            add(errors, `${path}.requirement.excludedSpecialties`, "排除特性必须是数组。")
        } else {
            const specialties = rule.requirement.excludedSpecialties
            const seenSpecialties = new Set()
            specialties.forEach((specialty, index) => {
                requireEnum(errors, specialty, SPECIALTY_VALUES, `${path}.requirement.excludedSpecialties[${index}]`)
                const key = String(specialty ?? "")
                if (seenSpecialties.has(key)) {
                    add(errors, `${path}.requirement.excludedSpecialties[${index}]`, "排除特性不能重复。")
                }
                seenSpecialties.add(key)
            })
            if (rule.requirement.specialty && specialties.includes(rule.requirement.specialty)) {
                add(errors, `${path}.requirement.excludedSpecialties`, "正向要求特性不能同时出现在排除特性中。")
            }
        }
    }
    if (rule.requirement?.runtimeParameter !== undefined) {
        const requirement = rule.requirement.runtimeParameter
        if (!requirement || typeof requirement !== "object" || Array.isArray(requirement)) {
            add(errors, `${path}.requirement.runtimeParameter`, "运行时参数条件必须是对象。")
        } else {
            const id = String(requirement.id ?? "").trim()
            if (!/^[A-Za-z][A-Za-z0-9]*$/.test(id)) {
                add(errors, `${path}.requirement.runtimeParameter.id`, "必须是有效的运行时参数标识符。")
            }
            const definition = (context.runtimeParameters ?? []).find(parameter => parameter?.id === id)
            if (!definition) {
                add(errors, `${path}.requirement.runtimeParameter.id`, "引用的 Buff 运行时参数不存在。")
            }
            if (!Array.isArray(requirement.oneOf) || !requirement.oneOf.length) {
                add(errors, `${path}.requirement.runtimeParameter.oneOf`, "至少选择一个允许值。")
            } else if (definition) {
                const values = new Set((definition.values ?? []).map(value => String(value)))
                requirement.oneOf.forEach((value, index) => {
                    if (!values.has(String(value))) {
                        add(errors, `${path}.requirement.runtimeParameter.oneOf[${index}]`, "不属于运行时参数的可选值。")
                    }
                })
            }
        }
    }
    if (rule.requirement?.outOfCombatStat !== undefined) {
        const requirement = rule.requirement.outOfCombatStat
        if (!requirement || typeof requirement !== "object" || Array.isArray(requirement)) {
            add(errors, `${path}.requirement.outOfCombatStat`, "局外属性门槛必须是对象。")
        } else {
            requireEnum(errors, requirement.stat, OUT_OF_COMBAT_REQUIREMENT_STAT_VALUES, `${path}.requirement.outOfCombatStat.stat`)
            const hasMin = requirement.min !== undefined && requirement.min !== null && requirement.min !== ""
            const hasMax = requirement.max !== undefined && requirement.max !== null && requirement.max !== ""
            if (!hasMin && !hasMax) {
                add(errors, `${path}.requirement.outOfCombatStat`, "局外属性门槛至少需要填写最小值或最大值。")
            }
            const min = hasMin ? requireFinite(errors, requirement.min, `${path}.requirement.outOfCombatStat.min`) : null
            const max = hasMax ? requireFinite(errors, requirement.max, `${path}.requirement.outOfCombatStat.max`) : null
            if (Number.isFinite(min) && Number.isFinite(max) && min > max) {
                add(errors, `${path}.requirement.outOfCombatStat`, "局外属性门槛的最小值不能大于最大值。")
            }
        }
    }
    if (rule.modificationScaling) {
        add(errors, `${path}.modificationScaling`, "旧的改装等级缩放格式已废弃，请使用 modificationValues。")
    }
    if (rule.valueSource !== undefined) {
        const source = rule.valueSource ?? {}
        if (type !== "fixed" && type !== "stacked") {
            add(errors, `${path}.valueSource`, "动态数值来源只支持固定值或叠层规则。")
        }
        requireEnum(errors, source.kind, EFFECT_VALUE_SOURCE_KIND_VALUES, `${path}.valueSource.kind`)
        const field = String(source.field ?? "").trim()
        if (!/^[A-Za-z][A-Za-z0-9]*$/.test(field)) {
            add(errors, `${path}.valueSource.field`, "倍率字段必须是有效的字段名。")
        } else if (source.kind === "teammateSkillScaling") {
            if (type !== "fixed") add(errors, `${path}.valueSource`, "队友技能数值成长仅支持固定值规则。")
            validateTeammateSkillScaling(errors, source, `${path}.valueSource`, rule.value, sourceType, rule.modificationValues)
        } else if (source.kind === "corePassiveScaling") {
            if (!context.allowCorePassiveScalingSource) {
                add(errors, `${path}.valueSource`, "核心被动倍率来源只能用于角色核心被动或技能来源 Buff。")
            }
            const scalingLevels = context.agent?.coreSkill?.corePassiveScaling?.levels
            const coreSkillLevels = context.agent?.coreSkill?.levels ?? []
            if (!Array.isArray(scalingLevels) || scalingLevels.length !== coreSkillLevels.length + 1) {
                add(errors, `${path}.valueSource.field`, "核心被动倍率必须包含基础1级和每个核心技等级对应的完整档位。")
            } else {
                scalingLevels.forEach((level, index) => requireFinite(errors, level?.[field], `${path}.valueSource.field[${index}]`))
                const firstValue = Number(scalingLevels[0]?.[field])
                const fallbackValue = Number(rule.value)
                if (Number.isFinite(firstValue) && Number.isFinite(fallbackValue) && Math.abs(firstValue - fallbackValue) > 1e-9) {
                    add(errors, `${path}.value`, "兼容值必须与核心被动倍率第一档一致。")
                }
            }
        } else if (source.kind === "potentialVisionScaling") {
            if (!context.allowPotentialVisionScalingSource) {
                add(errors, `${path}.valueSource`, "潜能影像倍率来源只能用于角色自身 Buff。")
            }
            const maxLevel = Number(context.agent?.potentialVision?.maxLevel ?? 0)
            const scalingLevels = context.agent?.potentialVision?.scaling?.levels
            if (!Array.isArray(scalingLevels) || scalingLevels.length !== maxLevel + 1) {
                add(errors, `${path}.valueSource.field`, "潜能影像倍率必须包含 P0 到最高潜能等级的完整档位。")
            } else {
                scalingLevels.forEach((level, index) => {
                    if (Number(level?.level) !== index) {
                        add(errors, `${path}.valueSource.field[${index}]`, "潜能影像倍率档位必须从 P0 连续排列。")
                    }
                    requireFinite(errors, level?.[field], `${path}.valueSource.field[${index}]`)
                })
                const firstValue = Number(scalingLevels[0]?.[field])
                const fallbackValue = Number(rule.value)
                if (Number.isFinite(firstValue) && Number.isFinite(fallbackValue) && Math.abs(firstValue - fallbackValue) > 1e-9) {
                    add(errors, `${path}.value`, "兼容值必须与潜能影像倍率 P0 档一致。")
                }
            }
        }
    }

    if (type === "damageModifier") {
        if (rule.modificationValues) {
            add(errors, `${path}.modificationValues`, "改装等级实际值只支持固定值或叠层规则。")
        }
        requireEnum(errors, rule.kind, DAMAGE_MODIFIER_KIND_VALUES, `${path}.kind`)
        const value = requireFinite(errors, rule.value, `${path}.value`)
        if (Number.isFinite(value) && value === 0) {
            add(errors, `${path}.value`, "数值不能为 0。")
        }
        if (rule.valueUnit != null && rule.valueUnit !== "") {
            requireEnum(errors, rule.valueUnit, DAMAGE_MODIFIER_VALUE_UNIT_VALUES, `${path}.valueUnit`)
        }
        const appliesTo = rule.appliesTo ?? {}
        if (rule.appliesTo != null) {
            add(errors, `${path}.appliesTo`, "旧适用范围不能继续保存，请重新选择明确的增幅类型或技能增幅对象。")
        }
        if (SKILL_TARGET_DAMAGE_MODIFIER_KIND_VALUES.has(rule.kind)
            && (!Array.isArray(appliesTo.skillTargets) || !appliesTo.skillTargets.length)) {
            add(errors, `${path}.appliesTo.skillTargets`, "指定技能修正必须至少选择一个技能目标。")
        }
        if (effectiveScope !== "inCombat") {
            add(errors, `${path}.type`, "伤害修正只能用于局内 Buff。")
        }
        return
    }

    const target = rule.target ?? { kind: "default" }
    requireEnum(errors, targetKind, RULE_TARGET_KIND_VALUES, `${path}.target.kind`)
    if (targetKind === "skill") {
        if (!Array.isArray(target.skillTargets) || !target.skillTargets.length) {
            add(errors, `${path}.target.skillTargets`, "技能增幅必须至少选择一个技能目标。")
        } else {
            target.skillTargets.forEach((skillTarget, index) => validateSkillTarget(errors, skillTarget, `${path}.target.skillTargets[${index}]`, context, rule.stat))
            validateSkillTargetModes(errors, target.skillTargets, `${path}.target.skillTargets`)
        }
        if (!isSkillTargetStat(rule.stat)) {
            add(errors, `${path}.stat`, "技能增幅对象不支持该增幅类型。")
        }
        if (effectiveScope !== "inCombat") {
            add(errors, `${path}.target.kind`, "技能增幅对象只能用于局内 Buff。")
        }
        if (target.damageKinds !== undefined) {
            if (!Array.isArray(target.damageKinds) || !target.damageKinds.length) {
                add(errors, `${path}.target.damageKinds`, "伤害类型至少需要一项。")
            } else {
                target.damageKinds.forEach((kind, index) => requireEnum(errors, kind, DAMAGE_EVENT_KIND_VALUES, `${path}.target.damageKinds[${index}]`))
            }
        }
    } else if (targetKind === "anomaly") {
        const settlementTypes = anomalySettlementTypes(target)
        if (Array.isArray(target.settlementTypes)) {
            if (!target.settlementTypes.length) add(errors, `${path}.target.settlementTypes`, "结算类型至少需要一项。")
            target.settlementTypes.forEach((type, index) => requireEnum(errors, type, ANOMALY_SETTLEMENT_TYPE_VALUES, `${path}.target.settlementTypes[${index}]`))
            if (new Set(target.settlementTypes).size !== target.settlementTypes.length) add(errors, `${path}.target.settlementTypes`, "结算类型不能重复。")
        } else {
            requireEnum(errors, target.settlementType, ANOMALY_SETTLEMENT_TYPE_VALUES, `${path}.target.settlementType`)
        }
        if (target.anomalyEffects !== undefined && !Array.isArray(target.anomalyEffects)) {
            add(errors, `${path}.target.anomalyEffects`, "具体异常必须是数组。")
        } else if (settlementTypes.includes("luminescence") && target.anomalyEffects?.length) {
            add(errors, `${path}.target.anomalyEffects`, "耀变结算只能配置为整类目标，不能指定具体异常。")
        } else if (Array.isArray(target.anomalyEffects)) {
            const validEffects = anomalyTargetIds(context, settlementTypes)
            target.anomalyEffects.forEach((effectId, index) => {
                if (!validEffects.has(effectId)) {
                    add(errors, `${path}.target.anomalyEffects[${index}]`, "异常效果不存在或不属于所选结算类型。")
                }
            })
        }
        if (settlementTypes.includes("luminescence") && Array.isArray(target.anomalyVariants) && target.anomalyVariants.length) {
            add(errors, `${path}.target.anomalyVariants`, "耀变结算只能配置为整类目标，不能指定异常形态。")
        } else if (target.anomalyVariants !== undefined && (settlementTypes.length !== 1 || settlementTypes[0] !== "attribute")) {
            add(errors, `${path}.target.anomalyVariants`, "只有纯属性异常结算可以配置异常形态。")
        } else if (target.anomalyVariants !== undefined) {
            if (!Array.isArray(target.anomalyVariants) || !target.anomalyVariants.length) {
                add(errors, `${path}.target.anomalyVariants`, "异常形态至少需要选择一个。")
            } else {
                target.anomalyVariants.forEach((variant, index) =>
                    requireEnum(errors, variant, ANOMALY_VARIANT_VALUES, `${path}.target.anomalyVariants[${index}]`)
                )
            }
        }
        if (target.releaseTargets !== undefined) {
            if (!Array.isArray(target.releaseTargets) || !target.releaseTargets.length) {
                add(errors, `${path}.target.releaseTargets`, "指定异放至少需要一个目标。")
            } else if (settlementTypes.length !== 1 || settlementTypes[0] !== "release") {
                add(errors, `${path}.target.releaseTargets`, "指定异放只能用于纯异放结算。")
            } else {
                const seenReleaseTargets = new Set()
                const agents = Array.isArray(context.agents) ? context.agents : []
                target.releaseTargets.forEach((releaseTarget, index) => {
                    const targetPath = `${path}.target.releaseTargets[${index}]`
                    const agentId = String(releaseTarget?.agentId ?? "").trim()
                    const profileId = String(releaseTarget?.profileId ?? "").trim()
                    if (!agentId) add(errors, `${targetPath}.agentId`, "异放角色不能为空。")
                    if (!profileId) add(errors, `${targetPath}.profileId`, "异放方案不能为空。")
                    const key = `${agentId}\u0000${profileId}`
                    if (seenReleaseTargets.has(key)) add(errors, targetPath, "指定异放不能重复。")
                    seenReleaseTargets.add(key)
                    // Skill-source rules carry the edited agent on `agent`; keep the
                    // roster as the general source for cross-agent targets.
                    const agent = String(context.agent?.id ?? "") === agentId
                        ? context.agent
                        : String(context.currentAgent?.id ?? "") === agentId
                            ? context.currentAgent
                            : agents.find(item => String(item?.id ?? "") === agentId)
                    if (!agent) {
                        add(errors, `${targetPath}.agentId`, "异放角色不存在。")
                    } else if (!(agent.anomalyReleaseProfiles ?? []).some(profile => String(profile?.id ?? "") === profileId)) {
                        add(errors, `${targetPath}.profileId`, "异放方案不存在。")
                    }
                })
            }
        }
        if (!ANOMALY_TARGET_STAT_VALUES.has(rule.stat)) {
            add(errors, `${path}.stat`, "异常增幅对象不支持该增幅类型。")
        }
        if (settlementTypes.length > 1) {
            if (!settlementTypes.every(type => ["attribute", "turbulence", "release"].includes(type))) {
                add(errors, `${path}.target.settlementTypes`, "多结算异常规则只能选择属性异常、乱流和异放。")
            }
            if (!COMMON_ANOMALY_TARGET_STAT_VALUES.has(rule.stat)) {
                add(errors, `${path}.stat`, "该增幅类型不能同时作用于多种异常结算。")
            }
        }
        if (effectiveScope !== "inCombat") {
            add(errors, `${path}.target.kind`, "异常增幅对象只能用于局内 Buff。")
        }
    } else if (!STAT_VALUES.has(rule.stat) && !DEFAULT_EVENT_MODIFIER_STAT_VALUES.has(rule.stat)) {
        add(errors, `${path}.stat`, "不是支持的选项。")
    }
    if (rule.stat === "anomalyDurationBonusSeconds" && targetKind !== "anomaly") {
        add(errors, `${path}.stat`, "异常持续时间延长必须指定异常效果。")
    }
    if (rule.stat === "anomalyCritRatePerInitialMasteryAbove100"
        && (targetKind !== "anomaly" || JSON.stringify(anomalySettlementTypes(target)) !== JSON.stringify(["release"]))) {
        add(errors, `${path}.stat`, "初始异常掌控转异常暴击率只能用于异放结算。")
    }
    if (rule.stat === "releaseProficiencyYieldBonus"
        && (targetKind !== "anomaly" || JSON.stringify(anomalySettlementTypes(target)) !== JSON.stringify(["release"]))) {
        add(errors, `${path}.stat`, "异放精通收益提升只能用于异放结算。")
    }
    if (rule.stat === "stunDmgMultiplierBonusFloorAlways"
        && (targetKind !== "anomaly" || JSON.stringify(anomalySettlementTypes(target)) !== JSON.stringify(["disorder"]))) {
        add(errors, `${path}.stat`, "紊乱特殊失衡易伤（未失衡加算/失衡保底）只能用于紊乱结算。")
    }
    if (rule.stat === "releaseMultiplierBonus"
        && (targetKind !== "anomaly" || JSON.stringify(anomalySettlementTypes(target)) !== JSON.stringify(["release"]))) {
        add(errors, `${path}.stat`, "异放倍率提升只能用于异放结算。")
    }
    if (DEFAULT_EVENT_MODIFIER_STAT_VALUES.has(rule.stat) && effectiveScope !== "inCombat") {
        add(errors, `${path}.stat`, "事件增幅只能用于局内 Buff。")
    }
    if (rule.appliesTo != null) {
        add(errors, `${path}.appliesTo`, "旧适用范围不能继续保存，请重新选择明确的增幅类型或技能增幅对象。")
    }

    requireEnum(errors, rule.stat, RULE_STAT_VALUES, `${path}.stat`)

    const mode = rule.mode ?? "flat"
    requireEnum(errors, mode, MODE_VALUES, `${path}.mode`)
    if (rule.stat === "hpDamageMultiplier") {
        if (type !== "fixed") {
            add(errors, `${path}.type`, "生命附加倍率仅支持固定值规则。")
        }
        if (targetKind !== "skill") {
            add(errors, `${path}.stat`, "生命附加倍率必须指定技能增幅对象。")
        }
        if (mode !== "flat") {
            add(errors, `${path}.mode`, "生命附加倍率仅支持 flat 模式（百分点数值）。")
        }
        if (Array.isArray(target.damageKinds) && target.damageKinds.some(kind => kind !== "direct")) {
            add(errors, `${path}.target.damageKinds`, "生命附加倍率只能作用于直伤。")
        }
    }

    if (rule.basis != null && rule.basis !== "") {
        requireEnum(errors, rule.basis, BASIS_VALUES, `${path}.basis`)
    }

    if (rule.stat === "atkPct" && mode === "pct" && REQUIRED_ATK_PCT_BASIS_SOURCE_TYPES.has(sourceType) && !rule.basis) {
        add(errors, `${path}.basis`, "局内 atkPct 对自身、音擎或驱动盘 4 件套必须填写基准。")
    }

    if (TARGET_STAT_VALUES.has(rule.stat) && effectiveScope !== "inCombat") {
        add(errors, `${path}.stat`, "敌方目标属性只能用于局内 Buff。")
    }

    if (type === "derived") {
        if (rule.modificationValues) {
            add(errors, `${path}.modificationValues`, "改装等级实际值只支持固定值或叠层规则。")
        }
        if (rule.sourceStat !== undefined) {
            const sourceStat = String(rule.sourceStat ?? "").trim()
            if (!OUT_OF_COMBAT_REQUIREMENT_STAT_VALUES.has(sourceStat)) {
                add(errors, `${path}.sourceStat`, "不是允许的局外来源属性。")
            }
        }
        const source = rule.source ?? {}
        if (source.kind === "outOfCombatStat") {
            requireEnum(errors, source.kind, OUT_OF_COMBAT_EFFECT_SOURCE_KIND_VALUES, `${path}.source.kind`)
            requireEnum(errors, source.stat, OUT_OF_COMBAT_REQUIREMENT_STAT_VALUES, `${path}.source.stat`)
            requireName(errors, source.label, `${path}.source.label`)
            if (source.unit != null && source.unit !== "") {
                requireEnum(errors, source.unit, FORMULA_VALUE_UNIT_VALUES, `${path}.source.unit`)
            }
        } else {
            requireName(errors, rule.sourceLabel, `${path}.sourceLabel`)
            requireFinite(errors, rule.defaultSourceValue, `${path}.defaultSourceValue`)
        }
        const ratio = requireFinite(errors, rule.ratio ?? rule.ratioPct, `${path}.ratio`)
        if (Number.isFinite(ratio) && ratio === 0) {
            add(errors, `${path}.ratio`, "转换比例不能为 0。")
        }
        if (rule.ratioSource !== undefined) {
            const ratioSource = rule.ratioSource
            if (!ratioSource || typeof ratioSource !== "object" || Array.isArray(ratioSource)) {
                add(errors, `${path}.ratioSource`, "转换比例来源必须是对象。")
            } else if (ratioSource.kind !== "corePassiveScaling") {
                add(errors, `${path}.ratioSource.kind`, "转换比例来源目前仅支持 corePassiveScaling。")
            } else {
                if (!context.allowCorePassiveScalingSource) {
                    add(errors, `${path}.ratioSource`, "核心被动倍率来源只能用于角色核心被动或技能来源 Buff。")
                }
                const field = String(ratioSource.field ?? "").trim()
                const scalingLevels = context.agent?.coreSkill?.corePassiveScaling?.levels
                const coreSkillLevels = context.agent?.coreSkill?.levels ?? []
                if (!/^[A-Za-z][A-Za-z0-9]*$/.test(field)) {
                    add(errors, `${path}.ratioSource.field`, "转换比例字段必须是有效的字段名。")
                } else if (!Array.isArray(scalingLevels) || scalingLevels.length !== coreSkillLevels.length + 1) {
                    add(errors, `${path}.ratioSource.field`, "核心被动倍率必须包含基础1级和每个核心技等级对应的完整档位。")
                } else {
                    scalingLevels.forEach((level, index) => requireFinite(errors, level?.[field], `${path}.ratioSource.field[${index}]`))
                    const firstValue = Number(scalingLevels[0]?.[field])
                    const lastValue = Number(scalingLevels.at(-1)?.[field])
                    if (Number.isFinite(ratio)
                        && (!Number.isFinite(firstValue) || Math.abs(ratio - firstValue) > 1e-9)
                        && (!Number.isFinite(lastValue) || Math.abs(ratio - lastValue) > 1e-9)) {
                        add(errors, `${path}.ratio`, "兼容转换比例必须与核心被动倍率基础档或最高档一致。")
                    }
                }
            }
        }
        if (rule.cap !== undefined && rule.cap !== null && rule.cap !== "") {
            const cap = requireFinite(errors, rule.cap, `${path}.cap`)
            if (Number.isFinite(cap) && cap <= 0) {
                add(errors, `${path}.cap`, "上限必须大于 0。")
            }
        }
        return
    }

    if (type === "formula") {
        const source = rule.source ?? {}
        const sourceKind = source.kind ?? "runtime"
        requireEnum(errors, sourceKind, FORMULA_SOURCE_KIND_VALUES, `${path}.source.kind`)
        const readsInCombatPanel = sourceKind === "inCombatStat"
        const readsOutOfCombatPanel = sourceKind === "outOfCombatStat"
        if (readsInCombatPanel) {
            if (!isAllowedInCombatFormulaSourceType(sourceType)) {
                add(errors, `${path}.source.kind`, "局内面板公式只能由角色自身或当前装备的音擎，以及四件套提供；具体来源与输出组合受支持范围限制。")
            }
            if (effectiveScope !== "inCombat") {
                add(errors, `${path}.source.kind`, "局内面板来源只能用于局内 Buff。")
            }
            if (!isAllowedInCombatFormulaSourceStat(source.stat)) {
                add(errors, `${path}.source.stat`, `不是允许的局内来源属性（可选：${IN_COMBAT_FORMULA_SOURCE_STATS.join("、")}）。`)
            }
            requireName(errors, source.label, `${path}.source.label`)
            requireEnum(errors, source.unit, FORMULA_VALUE_UNIT_VALUES, `${path}.source.unit`)
            const extendedPanelFormula = isAllowedInCombatFormulaOutput(rule, sourceType)
            if (!extendedPanelFormula && targetKind !== "default") {
                add(errors, `${path}.target.kind`, "局内面板公式首版只能作用于常规属性 / 全局效果。")
            }
            if (!extendedPanelFormula && rule.stat !== "dmgBonus") {
                add(errors, `${path}.stat`, "不支持此局内来源与输出组合；固定攻击力仅支持自身异常精通（storedValue）或全局暴击率（storedPercent）来源，结果单位须为 storedValue。")
            }
            if ((rule.mode ?? "flat") !== "flat") {
                add(errors, `${path}.mode`, "局内面板公式必须使用直接加成方式。")
            }
        } else if (readsOutOfCombatPanel) {
            if (effectiveScope !== "inCombat") {
                add(errors, `${path}.source.kind`, "局外面板来源公式只能用于局内 Buff。")
            }
            if (!OUT_OF_COMBAT_REQUIREMENT_STAT_VALUES.has(String(source.stat ?? ""))) {
                add(errors, `${path}.source.stat`, "不是允许的局外来源属性。")
            }
            requireName(errors, source.label, `${path}.source.label`)
            requireEnum(errors, source.unit, FORMULA_VALUE_UNIT_VALUES, `${path}.source.unit`)
            const anomalyCritFormulaTarget = rule.stat === "anomalyCritRate"
                && targetKind === "anomaly"
                && anomalySettlementTypes(rule.target).every(type => ["attribute", "turbulence", "release"].includes(type))
                && source.stat === "anomalyMastery"
                && rule.formula?.valueUnit === "storedPercent"
            const anomalyDamageFormulaTarget = rule.stat === "anomalyDamageBonus"
                && targetKind === "anomaly"
                && anomalySettlementTypes(rule.target).every(type => ["attribute", "turbulence", "release"].includes(type))
                && source.stat === "anomalyMastery"
                && rule.formula?.valueUnit === "storedPercent"
            if (targetKind !== "default" && !anomalyCritFormulaTarget && !anomalyDamageFormulaTarget) {
                add(errors, `${path}.target.kind`, "局外面板公式只能作用于常规属性 / 全局效果，或异常暴击率/异常增伤的属性异常/异放目标。")
            }
        } else {
            requireName(errors, source.label ?? rule.sourceLabel, `${path}.source.label`)
        }
        const variable = source.variable ?? "x"
        if (variable !== "x") {
            add(errors, `${path}.source.variable`, "首版公式只支持变量 x。")
        }

        const hasDeclaredDefault = source.defaultValue !== undefined && source.defaultValue !== null && source.defaultValue !== ""
        const defaultValue = readsInCombatPanel || readsOutOfCombatPanel
            ? (hasDeclaredDefault ? requireFinite(errors, source.defaultValue, `${path}.source.defaultValue`) : null)
            : requireFinite(errors, source.defaultValue, `${path}.source.defaultValue`)
        const minParsed = parseFormulaSourceBound(source.min)
        const maxParsed = parseFormulaSourceBound(source.max)
        if (!minParsed.valid) {
            add(errors, `${path}.source.min`, "必须是有效数字。")
        }
        if (!maxParsed.valid) {
            add(errors, `${path}.source.max`, "必须是有效数字。")
        }
        const min = minParsed.present && minParsed.valid ? minParsed.value : NaN
        const max = maxParsed.present && maxParsed.valid ? maxParsed.value : NaN
        if (Number.isFinite(min) && Number.isFinite(max) && min > max) {
            add(errors, `${path}.source.min`, "来源数值下限不能大于上限。")
        }
        if (defaultValue !== null && Number.isFinite(defaultValue)) {
            if (Number.isFinite(min) && defaultValue < min) {
                add(errors, `${path}.source.defaultValue`, "默认来源数值不能低于下限。")
            }
            if (Number.isFinite(max) && defaultValue > max) {
                add(errors, `${path}.source.defaultValue`, "默认来源数值不能高于上限。")
            }
        }

        const parameters = rule.formula?.parameters
        if (parameters !== undefined
            && (!parameters || typeof parameters !== "object" || Array.isArray(parameters))) {
            add(errors, `${path}.formula.parameters`, "公式参数必须是数值对象。")
        }
        const parameterNames = []
        for (const [name, value] of Object.entries(parameters ?? {})) {
            if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(name) || name === "x") {
                add(errors, `${path}.formula.parameters.${name}`, "参数名必须是有效标识符且不能使用 x。")
                continue
            }
            requireFinite(errors, value, `${path}.formula.parameters.${name}`)
            parameterNames.push(name)
        }
        const parameterSources = rule.formula?.parameterSources
        if (parameterSources !== undefined
            && (!parameterSources || typeof parameterSources !== "object" || Array.isArray(parameterSources))) {
            add(errors, `${path}.formula.parameterSources`, "公式参数来源必须是对象。")
        }
        for (const [name, source] of Object.entries(parameterSources ?? {})) {
            if (!parameterNames.includes(name)) {
                add(errors, `${path}.formula.parameterSources.${name}`, "参数来源必须引用已声明的公式参数。")
                continue
            }
            if (!source || typeof source !== "object" || Array.isArray(source)) {
                add(errors, `${path}.formula.parameterSources.${name}`, "参数来源必须是对象。")
                continue
            }
            if (source.kind === "teammateSkillScaling") {
                validateTeammateSkillScaling(errors, source, `${path}.formula.parameterSources.${name}`,
                    parameters[name], sourceType, rule.formula?.modificationValues?.[name])
                continue
            }
            if (source.kind === "potentialVisionScaling") {
                if (!context.allowPotentialVisionScalingSource) {
                    add(errors, `${path}.formula.parameterSources.${name}`, "潜能成长参数仅支持角色自身 Buff。")
                }
                if (rule.formula?.modificationValues?.[name] !== undefined) {
                    add(errors, `${path}.formula.parameterSources.${name}`, "同一参数不能同时引用潜能成长与音擎改装。")
                }
                const field = String(source.field ?? "").trim()
                const levels = context.agent?.potentialVision?.scaling?.levels
                const maxLevel = Number(context.agent?.potentialVision?.maxLevel ?? 6)
                if (!/^[A-Za-z][A-Za-z0-9]*$/.test(field) || !Array.isArray(levels)
                    || levels.length !== maxLevel + 1
                    || levels.some(level => !Number.isFinite(Number(level?.[field])))) {
                    add(errors, `${path}.formula.parameterSources.${name}.field`, "潜能参数来源必须引用完整的潜能成长字段。")
                } else if (Number(parameters[name]) !== Number(levels[0][field])) {
                    add(errors, `${path}.formula.parameters.${name}`, "兼容参数值必须与潜能成长第一档一致。")
                }
                continue
            }
            if (source.kind !== "corePassiveScaling") {
                add(errors, `${path}.formula.parameterSources.${name}.kind`, "公式参数来源仅支持核心被动、潜能或队友技能成长。")
                continue
            }
            if (!context.allowCorePassiveScalingSource) {
                add(errors, `${path}.formula.parameterSources.${name}`, "核心成长参数仅支持角色核心被动或技能来源 Buff。")
            }
            if (rule.formula?.modificationValues?.[name] !== undefined) {
                add(errors, `${path}.formula.parameterSources.${name}`, "同一参数不能同时引用核心成长与音擎改装。")
            }
            const field = String(source.field ?? "").trim()
            const levels = context.agent?.coreSkill?.corePassiveScaling?.levels
            if (!/^[A-Za-z][A-Za-z0-9]*$/.test(field) || !Array.isArray(levels)
                || levels.length !== (context.agent?.coreSkill?.levels?.length ?? 0) + 1
                || levels.some(level => !Number.isFinite(Number(level?.[field])))) {
                add(errors, `${path}.formula.parameterSources.${name}.field`, "核心被动参数来源必须引用完整的核心成长字段。")
            } else if (Number(parameters[name]) !== Number(levels[0][field])) {
                add(errors, `${path}.formula.parameters.${name}`, "兼容参数值必须与核心被动倍率第一档一致。")
            }
        }
        const modificationValues = rule.formula?.modificationValues
        if (modificationValues !== undefined
            && (!modificationValues || typeof modificationValues !== "object" || Array.isArray(modificationValues))) {
            add(errors, `${path}.formula.modificationValues`, "公式改装参数必须是数组对象。")
        }
        if ((sourceType === "wEngine" || sourceType === "wEngineTeam")
            && (!modificationValues || typeof modificationValues !== "object" || Array.isArray(modificationValues)
                || !Object.keys(modificationValues).length)) {
            add(errors, `${path}.formula.modificationValues`, "音擎公式必须至少声明一组完整的改装等级参数。")
        }
        for (const [name, values] of Object.entries(modificationValues ?? {})) {
            if (!parameterNames.includes(name)) {
                add(errors, `${path}.formula.modificationValues.${name}`, "改装参数必须先在公式 parameters 中声明。")
                continue
            }
            if (!Array.isArray(values) || !values.length) {
                add(errors, `${path}.formula.modificationValues.${name}`, "改装参数必须是非空数值数组。")
                continue
            }
            values.forEach((value, index) => requireFinite(errors, value, `${path}.formula.modificationValues.${name}[${index}]`))
            if (sourceType === "wEngine" || sourceType === "wEngineTeam") {
                const minLevel = Number(context.modification?.minLevel ?? 1)
                const maxLevel = Number(context.modification?.maxLevel ?? 5)
                const expectedLength = Math.max(1, maxLevel - minLevel + 1)
                if (values.length !== expectedLength) {
                    add(errors, `${path}.formula.modificationValues.${name}`, `必须包含 ${expectedLength} 个改装等级数值。`)
                }
                const defaultParameter = Number(parameters?.[name])
                const firstValue = Number(values[0])
                if (Number.isFinite(defaultParameter)
                    && Number.isFinite(firstValue)
                    && Math.abs(defaultParameter - firstValue) > 1e-9) {
                    add(errors, `${path}.formula.modificationValues.${name}[0]`, "1级参数必须与公式 parameters 中的当前值一致。")
                }
            }
        }
        if (sourceType === "wEngine" || sourceType === "wEngineTeam") {
            const minLevel = Number(context.modification?.minLevel ?? 1)
            const maxLevel = Number(context.modification?.maxLevel ?? 5)
            const expectedLength = Math.max(1, maxLevel - minLevel + 1)
            for (const name of parameterNames.filter(name => name !== "threshold")) {
                const values = modificationValues?.[name]
                if (!Array.isArray(values) || values.length !== expectedLength) {
                    add(errors, `${path}.formula.modificationValues.${name}`, `必须包含 ${expectedLength} 个改装等级数值。`)
                }
            }
        }

        const expression = String(rule.formula?.expression ?? "").trim()
        if (!expression) {
            add(errors, `${path}.formula.expression`, "公式必填。")
        } else {
            try {
                validateFormulaExpression(expression, new Set(formulaExpressionVariables({
                    formula: { parameters },
                })))
                const sampleInput = defaultValue !== null && Number.isFinite(defaultValue) ? defaultValue : 0
                const x = applyFormulaSourceBounds(
                    sampleInput,
                    Number.isFinite(min) ? min : null,
                    Number.isFinite(max) ? max : null,
                    source.integer === true,
                    0,
                )
                evaluateFormulaExpression(expression, {
                    x,
                    ...Object.fromEntries(parameterNames.map(name => [name, Number(parameters?.[name] ?? 0)])),
                })
            } catch (error) {
                add(errors, `${path}.formula.expression`, `公式无效：${error.message}`)
            }
        }
        requireEnum(errors, rule.formula?.valueUnit ?? "storedValue", FORMULA_VALUE_UNIT_VALUES, `${path}.formula.valueUnit`)
        return
    }

    if (type === "stacked") {
        validateOptionalId(errors, { id: rule.stackGroup }, `${path}.stackGroup`)
        const hasActivationStacks = rule.activationStacks !== undefined
            && rule.activationStacks !== null
            && rule.activationStacks !== ""
        const hasFixedActivationValue = hasActivationStacks
            && rule.value !== undefined
            && rule.value !== null
            && rule.value !== ""
        const valueKey = hasFixedActivationValue ? "value" : "valuePerStack"
        const value = requireFinite(errors, hasFixedActivationValue ? rule.value : rule.valuePerStack ?? rule.value, `${path}.${valueKey}`)
        if (Number.isFinite(value) && value === 0 && !rule.valueSource) {
            add(errors, `${path}.${valueKey}`, hasFixedActivationValue ? "激活数值不能为 0。" : "每层数值不能为 0。")
        }
        const maxStacks = requireFinite(errors, rule.maxStacks, `${path}.maxStacks`)
        if (Number.isFinite(maxStacks) && (!Number.isInteger(maxStacks) || maxStacks <= 0)) {
            add(errors, `${path}.maxStacks`, "最大层数必须是正整数。")
        }
        const defaultStacks = requireFinite(errors, rule.defaultStacks, `${path}.defaultStacks`)
        if (Number.isFinite(defaultStacks) && Number.isFinite(maxStacks) && (defaultStacks < 0 || defaultStacks > maxStacks)) {
            add(errors, `${path}.defaultStacks`, "默认层数必须在 0 到最大层数之间。")
        }
        if (hasActivationStacks) {
            const activationStacks = requireFinite(errors, rule.activationStacks, `${path}.activationStacks`)
            if (Number.isFinite(activationStacks)
                && (!Number.isInteger(activationStacks)
                    || activationStacks < 0
                    || (Number.isFinite(maxStacks) && activationStacks > maxStacks))) {
                add(errors, `${path}.activationStacks`, "激活层数必须是 0 到最大层数之间的整数。")
            }
        }
        validateModificationValues(errors, rule.modificationValues, valueKey, `${path}.modificationValues`, value)
        return
    }

    const value = requireFinite(errors, rule.value, `${path}.value`)
    if (Number.isFinite(value) && value === 0 && !rule.valueSource) {
        add(errors, `${path}.value`, "数值不能为 0。")
    }
    validateModificationValues(errors, rule.modificationValues, "value", `${path}.modificationValues`, value)
}

function validateStackRuleGroups(errors, rules = [], path) {
    const groups = new Map()
    rules.forEach((rule, index) => {
        if ((rule?.type ?? "fixed") !== "stacked") {
            return
        }
        const stackGroup = String(rule.stackGroup ?? "").trim()
        if (!stackGroup) {
            return
        }
        const maxStacks = Number(rule.maxStacks)
        const defaultStacks = Number(rule.defaultStacks)
        const groupPath = `${path}.effects[${index}].stackGroup`
        const existing = groups.get(stackGroup)
        if (!existing) {
            groups.set(stackGroup, {
                maxStacks,
                defaultStacks,
            })
            return
        }
        if (Number.isFinite(maxStacks)
            && Number.isFinite(existing.maxStacks)
            && Math.abs(maxStacks - existing.maxStacks) > 1e-9) {
            add(errors, groupPath, "同一共享层数组的最大层数必须一致。")
        }
        if (Number.isFinite(defaultStacks)
            && Number.isFinite(existing.defaultStacks)
            && Math.abs(defaultStacks - existing.defaultStacks) > 1e-9) {
            add(errors, groupPath, "同一共享层数组的默认层数必须一致。")
        }
    })
}

function validateCrossBuffAgentStackGroups(errors, combatBuffs = {}) {
    if (!combatBuffs || typeof combatBuffs !== "object") {
        return
    }
    const entries = [
        ...(combatBuffs.corePassive ? [{ path: "combatBuffs.corePassive", rules: combatBuffs.corePassive.effects ?? [] }] : []),
        ...(combatBuffs.additionalAbility ? [{ path: "combatBuffs.additionalAbility", rules: combatBuffs.additionalAbility.effects ?? [] }] : []),
        ...(Array.isArray(combatBuffs.skillBuffs)
            ? combatBuffs.skillBuffs.map((buff, index) => ({
                path: `combatBuffs.skillBuffs[${index}]`,
                rules: buff?.effects ?? [],
            }))
            : []),
        ...(Array.isArray(combatBuffs.cinemaBuffs)
            ? combatBuffs.cinemaBuffs.map((buff, index) => ({
                path: `combatBuffs.cinemaBuffs[${index}]`,
                rules: buff?.effects ?? [],
            }))
            : []),
    ]
    const groups = new Map()
    for (const entry of entries) {
        for (let index = 0; index < entry.rules.length; index += 1) {
            const rule = entry.rules[index]
            if ((rule?.type ?? "fixed") !== "stacked") {
                continue
            }
            const stackGroup = String(rule.stackGroup ?? "").trim()
            if (!stackGroup) {
                continue
            }
            const maxStacks = Number(rule.maxStacks)
            const defaultStacks = Number(rule.defaultStacks)
            const groupPath = `${entry.path}.effects[${index}].stackGroup`
            const existing = groups.get(stackGroup)
            if (!existing) {
                groups.set(stackGroup, { entryPath: entry.path, maxStacks, defaultStacks })
                continue
            }
            if (existing.entryPath === entry.path) {
                continue
            }
            if (Number.isFinite(maxStacks)
                && Number.isFinite(existing.maxStacks)
                && Math.abs(maxStacks - existing.maxStacks) > 1e-9) {
                add(errors, groupPath, "同一角色跨来源共享层数组的最大层数必须一致。")
            }
            if (Number.isFinite(defaultStacks)
                && Number.isFinite(existing.defaultStacks)
                && Math.abs(defaultStacks - existing.defaultStacks) > 1e-9) {
                add(errors, groupPath, "同一角色跨来源共享层数组的默认层数必须一致。")
            }
        }
    }
}

function validateRequiredStringList(errors, value, path, label) {
    if (!Array.isArray(value) || !value.length) {
        add(errors, path, `${label}至少需要填写一个。`)
        return
    }

    value.forEach((item, index) => {
        if (!String(item ?? "").trim()) {
            add(errors, `${path}[${index}]`, `${label}不能为空。`)
        }
    })
}

function validateBuffModifier(errors, modifier = {}, path, scope = "outOfCombat", context = {}, sourceType = "manual") {
    if (modifier.id) {
        validateOptionalId(errors, { id: modifier.id }, `${path}.id`)
    }

    const operation = modifier.operation ?? "multiplyResolvedValue"
    requireEnum(errors, operation, BUFF_MODIFIER_OPERATION_VALUES, `${path}.operation`)

    if (operation === "addValue") {
        const value = requireFinite(errors, modifier.value, `${path}.value`)
        if (Number.isFinite(value) && value === 0) {
            add(errors, `${path}.value`, "追加数值不能为 0。")
        }
    } else if (operation === ADD_FORMULA_PARAMETERS_OPERATION) {
        const deltas = modifier.parameterDeltas
        if (!deltas || typeof deltas !== "object" || Array.isArray(deltas) || !Object.keys(deltas).length) {
            add(errors, `${path}.parameterDeltas`, "公式参数增量必须是非空数值对象。")
        } else {
            for (const [key, rawValue] of Object.entries(deltas)) {
                const deltaPath = `${path}.parameterDeltas.${key}`
                if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(key) || key === "x") {
                    add(errors, deltaPath, "参数名必须是有效标识符且不能使用 x。")
                    continue
                }
                requireFinite(errors, rawValue, deltaPath)
            }
        }
    } else if (operation === "addSkillTag") {
        requireEnum(errors, modifier.skillTag, SKILL_TAG_VALUES, `${path}.skillTag`)
    } else if (operation === FOLLOW_BUFF_COVERAGE_OPERATION) {
        if (modifier.factor !== undefined || modifier.value !== undefined || modifier.parameterDeltas !== undefined) {
            add(errors, `${path}.operation`, "followBuffCoverage 不使用 factor、value 或 parameterDeltas。")
        }
    } else if (operation === SCALE_FORMULA_PARAMETER_BY_COVERAGE_OPERATION) {
        if (modifier.factor !== undefined || modifier.value !== undefined || modifier.parameterDeltas !== undefined) {
            add(errors, `${path}.operation`, "scaleFormulaParameterByCoverage 不使用 factor、value 或 parameterDeltas。")
        }
        const parameter = String(modifier.parameter ?? "").trim()
        if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(parameter) || parameter === "x") {
            add(errors, `${path}.parameter`, "目标公式参数名必须是有效标识符且不能使用 x。")
        }
        requireFinite(errors, modifier.baseValue, `${path}.baseValue`)
        if (!String(modifier.sourceEffectId ?? "").trim()) {
            add(errors, `${path}.sourceEffectId`, "必须指定读取覆盖率的来源效果 ID。")
        }
        if (modifier.sourceBuffId !== undefined && !String(modifier.sourceBuffId ?? "").trim()) {
            add(errors, `${path}.sourceBuffId`, "来源 Buff ID 不能为空字符串。")
        }
    } else {
        const factor = requireFinite(errors, modifier.factor, `${path}.factor`)
        if (Number.isFinite(factor) && factor <= 0) {
            add(errors, `${path}.factor`, "倍率必须大于 0。")
        }
    }

    validateRequiredStringList(errors, modifier.targetBuffIds, `${path}.targetBuffIds`, "目标 Buff ID")
    if ((operation === "addValue" || operation === ADD_FORMULA_PARAMETERS_OPERATION || operation === FOLLOW_BUFF_COVERAGE_OPERATION || operation === SCALE_FORMULA_PARAMETER_BY_COVERAGE_OPERATION) && Array.isArray(modifier.targetBuffIds)) {
        modifier.targetBuffIds.forEach((targetId, index) => {
            if (String(targetId ?? "").trim().startsWith("skill:")) {
                add(
                    errors,
                    `${path}.targetBuffIds[${index}]`,
                    operation === "addValue"
                        ? "加算基础数值仅支持修饰 Buff 效果，不支持技能倍率行；技能倍率加算请改用技能倍率加算规则。"
                        : operation === ADD_FORMULA_PARAMETERS_OPERATION
                            ? "公式参数增量只能修饰 Buff 公式规则，不支持技能倍率行。"
                            : operation === SCALE_FORMULA_PARAMETER_BY_COVERAGE_OPERATION
                                ? "按覆盖率缩放公式参数只能修饰 Buff 公式规则，不支持技能倍率行。"
                                : "覆盖率联动只能修饰 Buff 效果，不支持技能倍率行。",
                )
            }
        })
    }
    if (operation === "addSkillTag" && Array.isArray(modifier.targetBuffIds)) {
        modifier.targetBuffIds.forEach((targetId, index) => {
            if (!String(targetId ?? "").trim().startsWith("skill:")) {
                add(
                    errors,
                    `${path}.targetBuffIds[${index}]`,
                    "附加招式标签仅支持修饰技能倍率行目标（skill:...）。",
                )
            }
        })
    }
    validateRequiredStringList(errors, modifier.targetEffectIds, `${path}.targetEffectIds`, "目标效果 ID")

    for (const key of ["minPotentialLevel", "maxPotentialLevel"]) {
        if (modifier.requirement?.[key] == null) continue
        const level = Number(modifier.requirement[key])
        if (sourceType !== "self" || !context.agent?.potentialVision) {
            add(errors, `${path}.requirement.${key}`, "潜能条件只能用于具有潜能影像的角色自身效果。")
        } else if (!Number.isInteger(level) || level < 0 || level > Number(context.agent.potentialVision.maxLevel)) {
            add(errors, `${path}.requirement.${key}`, "潜能条件必须位于 P0 到角色最高潜能等级之间。")
        }
    }
    if (Number(modifier.requirement?.minPotentialLevel) > Number(modifier.requirement?.maxPotentialLevel)) {
        add(errors, `${path}.requirement`, "最低潜能等级不能高于最高潜能等级。")
    }

    if (modifier.label && !hasText(modifier.label)) {
        add(errors, `${path}.label.zhCN`, "说明不能为空。")
    }

    if (scope !== "inCombat") {
        add(errors, `${path}.operation`, "Buff 修饰只能用于局内 Buff。")
    }
}

function validateSkillTargetModes(errors, targets = [], path) {
    const modes = new Set((Array.isArray(targets) ? targets : [])
        .flatMap(target => normalizeSkillTarget(target))
        .map(target => target.kind)
        .filter(kind => kind === "specific" || kind === "skillType" || kind === "skillTag"))
    if (modes.has("specific") && modes.size > 1) {
        add(errors, path, "同一增幅中不能混合指定角色招式与通用技能目标。")
    }
}

function validateSkillTarget(errors, target = {}, path, context = {}, stat) {
    if (!target || typeof target !== "object" || Array.isArray(target)) {
        add(errors, path, "必须是技能目标对象。")
        return
    }

    if (target.kind === "skillType") {
        requireEnum(errors, target.skillType, SKILL_TYPE_VALUES, `${path}.skillType`)
        for (const key of ["agentSkillId", "categoryId", "moveId", "rowId", "moveIdPrefixes"]) {
            if (target[key] != null && (Array.isArray(target[key]) ? target[key].length : String(target[key]).trim())) {
                add(errors, `${path}.${key}`, "通用技能大类不能包含角色或具体招式条件。")
            }
        }
        return
    }

    if (target.kind === "skillTag") {
        requireEnum(errors, target.skillTag, SKILL_TAG_VALUES, `${path}.skillTag`)
        for (const key of ["agentSkillId", "categoryId", "skillType", "moveId", "rowId", "moveIdPrefixes"]) {
            if (target[key] != null && (Array.isArray(target[key]) ? target[key].length : String(target[key]).trim())) {
                add(errors, `${path}.${key}`, "通用招式标签不能包含角色、技能大类或具体招式条件。")
            }
        }
        return
    }

    if (target.kind === "specific") {
        requireId(errors, { id: target.agentSkillId }, `${path}.agentSkillId`)
        requireId(errors, { id: target.categoryId }, `${path}.categoryId`)
        requireEnum(errors, target.skillType, SKILL_TYPE_VALUES, `${path}.skillType`)
        validateOptionalId(errors, { id: target.moveId }, `${path}.moveId`)
        validateOptionalId(errors, { id: target.rowId }, `${path}.rowId`)
        if (target.rowId && !target.moveId) {
            add(errors, `${path}.rowId`, "选择具体招式后才能限定倍率行。")
        }
        if (Array.isArray(target.moveIdPrefixes) && target.moveIdPrefixes.length) {
            add(errors, `${path}.moveIdPrefixes`, "新技能目标不能包含旧版招式前缀。")
        }
        validateSpecificSkillTargetReference(errors, target, path, context, stat)
        return
    }

    if (target.kind != null && target.kind !== "") {
        add(errors, `${path}.kind`, "只能选择指定角色招式、通用技能大类或通用招式标签。")
        return
    }

    validateOptionalId(errors, { id: target.agentSkillId }, `${path}.agentSkillId`)
    validateOptionalId(errors, { id: target.categoryId }, `${path}.categoryId`)
    validateOptionalId(errors, { id: target.moveId }, `${path}.moveId`)
    validateOptionalId(errors, { id: target.rowId }, `${path}.rowId`)
    if (target.moveIdPrefixes !== undefined) {
        if (!Array.isArray(target.moveIdPrefixes)) {
            add(errors, `${path}.moveIdPrefixes`, "必须是招式 ID 前缀数组。")
        } else {
            target.moveIdPrefixes.forEach((prefix, index) => {
                const text = String(prefix ?? "").trim()
                if (!text) {
                    add(errors, `${path}.moveIdPrefixes[${index}]`, "不能为空。")
                }
            })
        }
    }

    if (unknownLegacySkillTargetPrefixes(target).length) {
        add(errors, `${path}.moveIdPrefixes`, "旧版招式前缀无法转换，请重新选择通用技能大类或指定角色招式。")
    }

    const hasMoveIdPrefixes = Array.isArray(target.moveIdPrefixes)
        && target.moveIdPrefixes.some(prefix => String(prefix ?? "").trim())
    if (!target.agentSkillId && !target.categoryId && !target.moveId && !target.rowId && !hasMoveIdPrefixes) {
        add(errors, path, "必须至少填写一个技能目标条件。")
    }
}

function validateSpecificSkillTargetReference(errors, target, path, context = {}, stat) {
    const agentSkills = Array.isArray(context.agentSkills) ? context.agentSkills : []
    if (!agentSkills.length) {
        return
    }
    const skillSet = agentSkills.find(item => item.id === target.agentSkillId)
    if (!skillSet) {
        add(errors, `${path}.agentSkillId`, "角色技能表不存在。")
        return
    }
    const category = (skillSet.categories ?? []).find(item => item.id === target.categoryId)
    if (!category) {
        add(errors, `${path}.categoryId`, "技能大类不存在。")
        return
    }
    const matchingMoves = (category.moves ?? []).filter(move => skillTypeForMove(category, move) === target.skillType)
    if (!matchingMoves.length) {
        add(errors, `${path}.skillType`, "该角色技能大类中没有对应招式。")
        return
    }
    if (!target.moveId) {
        return
    }
    const move = matchingMoves.find(item => item.id === target.moveId)
    if (!move) {
        add(errors, `${path}.moveId`, "招式不存在或不属于所选技能大类。")
        return
    }
    if (target.rowId && !skillEffectTargetRows(category, move, stat).some(row => row.id === target.rowId)) {
        add(errors, `${path}.rowId`, "倍率行不存在。")
    }
}

function validateGuaranteedCritLinks(errors, rules, path, scope, options) {
    const paired = new Set()
    rules.forEach((rule, index) => {
        if (rule?.guaranteedCrit === undefined && rule?.pairedCritDmgEffectIds === undefined) return
        const field = `${path}.effects[${index}]`
        if (rule.guaranteedCrit !== undefined && typeof rule.guaranteedCrit !== "boolean") {
            add(errors, `${field}.guaranteedCrit`, "必暴标记必须为布尔值。")
        }
        const ids = rule.pairedCritDmgEffectIds
        const links = `${field}.pairedCritDmgEffectIds`
        if (rule.guaranteedCrit !== true) {
            if (ids !== undefined) add(errors, links, "只有必暴规则可以关联同状态暴击伤害。")
            return
        }
        if (options.sourceType !== "self" || options.sharedTemplate || (rule.scope ?? scope) !== "inCombat"
            || rule.target?.kind !== "skill" || rule.type !== "fixed" || rule.stat !== "critRate"
            || rule.mode !== "flat" || rule.value !== 100 || rule.valueSource) {
            add(errors, `${field}.guaranteedCrit`, "必暴仅支持主控独立 Buff 内的局内技能定向规则，暴击率须固定为 100%。")
        }
        if (ids === undefined) return
        validateRequiredStringList(errors, ids, links, "同状态暴击伤害")
        if (!Array.isArray(ids)) return
        for (const id of ids) {
            const matches = rules.filter(other => other?.id === id)
            const other = matches[0]
            if (typeof id !== "string" || matches.length !== 1 || other === rule
                || other.stat !== "critDmg" || (other.scope ?? scope) !== "inCombat"
                || (other.target?.kind ?? "default") !== "default") {
                add(errors, links, "关联效果必须是同一 Buff 内唯一可识别的局内面板暴击伤害规则。")
            } else if (paired.has(id)) {
                add(errors, links, "同一条暴击伤害规则不能重复关联必暴状态。")
            }
            paired.add(id)
        }
    })
}

function validateEffectSet(errors, effect, path, options = {}) {
    if (!effect) {
        return
    }

    const configuredScope = effect.scope ?? "outOfCombat"
    requireEnum(errors, configuredScope, EFFECT_SCOPE_VALUES, `${path}.scope`)
    const effectiveScope = IMPLICIT_EFFECT_SCOPE_BY_SOURCE_TYPE.get(options.sourceType) ?? configuredScope
    validateCoverage(errors, effect.coverage, `${path}.coverage`)
    if (effect.exclusiveGroup) {
        validateOptionalId(errors, { id: effect.exclusiveGroup }, `${path}.exclusiveGroup`)
    }

    if (effect.durationSeconds !== undefined && effect.durationSeconds !== null && effect.durationSeconds !== "") {
        const duration = requireFinite(errors, effect.durationSeconds, `${path}.durationSeconds`)
        if (Number.isFinite(duration) && duration <= 0) {
            add(errors, `${path}.durationSeconds`, "持续时间必须大于 0。")
        }
    }

    const rules = rulesOf(effect)
    const buffModifiers = buffModifiersOf(effect)
    if (options.requireRule && !rules.length && !buffModifiers.length) {
        add(errors, `${path}.effects`, "至少需要一条有效规则。")
    }

    rules.forEach((rule, index) => validateEffectRule(
        errors,
        rule,
        `${path}.effects[${index}]`,
        options.sourceType,
        effectiveScope,
        options.context,
    ))
    validateGuaranteedCritLinks(errors, rules, path, effectiveScope, options)
    validateStackRuleGroups(errors, rules, path)
    buffModifiers.forEach((modifier, index) => validateBuffModifier(
        errors,
        modifier,
        `${path}.buffModifiers[${index}]`,
        effectiveScope,
        options.context ?? {},
        options.sourceType ?? "manual",
    ))
    if (buffModifiers.some(modifier => modifier?.operation === SCALE_FORMULA_PARAMETER_BY_COVERAGE_OPERATION)) {
        validateScaleFormulaParameterLinks(errors, buffModifiers, effect, path, options)
    }
}

function collectModifierBuffLookup(context = {}, ownerBuff = null, ownerBuffId = "") {
    const byId = new Map()
    const agent = context.agent
    const agentId = String(agent?.id ?? "").trim()
    if (agent && agentId && agent.combatBuffs && typeof agent.combatBuffs === "object") {
        // Linked drafts store empty effects, while the modifier already uses consumer IDs.
        const cb = projectAgentSelfMechanismBuffs(agent).combatBuffs
        if (cb.corePassive && typeof cb.corePassive === "object") byId.set(`agent:${agentId}.corePassive`, cb.corePassive)
        if (cb.additionalAbility && typeof cb.additionalAbility === "object") byId.set(`agent:${agentId}.additionalAbility`, cb.additionalAbility)
        for (const buff of Array.isArray(cb.skillBuffs) ? cb.skillBuffs : []) {
            if (buff?.id) byId.set(`agent:${agentId}.skill.${buff.id}`, buff)
        }
        for (const buff of Array.isArray(cb.cinemaBuffs) ? cb.cinemaBuffs : []) {
            if (buff && buff.cinemaLevel !== undefined && buff.cinemaLevel !== null && buff.cinemaLevel !== "") {
                byId.set(`agent:${agentId}.cinema.${buff.cinemaLevel}`, buff)
            }
        }
    }
    const combatBuffs = context.combatBuffs
    const catalogArrays = Array.isArray(combatBuffs)
        ? [combatBuffs]
        : [combatBuffs?.buffs, combatBuffs?.combatBuffs, combatBuffs?.fieldBuffs, combatBuffs?.bossBuffs].filter(Array.isArray)
    for (const list of catalogArrays) {
        for (const buff of list) {
            if (buff?.id && !byId.has(buff.id)) byId.set(buff.id, buff)
        }
    }
    const groups = [
        ...(Array.isArray(context.teammates) ? context.teammates : []),
        ...(Array.isArray(combatBuffs?.teammates) ? combatBuffs.teammates : []),
    ]
    for (const group of groups) {
        for (const buff of Array.isArray(group?.buffs) ? group.buffs : []) {
            if (buff?.id && !byId.has(buff.id)) byId.set(buff.id, buff)
        }
    }
    if (context.modifierGroup) {
        const group = projectTeammateGroupMechanismBuffs(context.modifierGroup, context.agents)
        for (const buff of group.buffs) byId.set(buff.id, buff)
    }
    if (ownerBuff && String(ownerBuffId ?? "").trim()) {
        byId.set(String(ownerBuffId).trim(), ownerBuff)
    }
    if (ownerBuff && ownerBuff.id && typeof ownerBuff.id === "string") {
        byId.set(ownerBuff.id, ownerBuff)
    }
    return byId
}

function hasValidSourceCoverageConfig(sourceRule, sourceBuff) {
    const coverage = sourceRule?.coverage ?? sourceBuff?.coverage
    if (coverage === undefined || coverage === null) return true
    if (typeof coverage !== "object" || Array.isArray(coverage)) return false
    const value = Number(coverage.default)
    return Number.isFinite(value) && value >= 0 && value <= 1
}

function validateScaleFormulaParameterLinks(errors, buffModifiers, ownerBuff, path, options = {}) {
    const context = options.context ?? {}
    const ownerBuffId = String(options.ownerBuffId ?? ownerBuff?.id ?? "").trim()
    let buffById
    try {
        buffById = collectModifierBuffLookup(context, ownerBuff, ownerBuffId)
    } catch (error) {
        add(errors, `${path}.buffModifiers`, error?.message ?? "无法解析修饰器引用的共享机制。")
        return
    }
    buffModifiers.forEach((modifier, index) => {
        if (modifier?.operation !== SCALE_FORMULA_PARAMETER_BY_COVERAGE_OPERATION) return
        const modPath = `${path}.buffModifiers[${index}]`
        const targetIds = Array.isArray(modifier.targetBuffIds) ? modifier.targetBuffIds : []
        const targetEffectIds = Array.isArray(modifier.targetEffectIds) ? modifier.targetEffectIds : []
        const parameter = String(modifier.parameter ?? "").trim()
        for (const rawTargetBuffId of targetIds) {
            const targetBuffId = String(rawTargetBuffId ?? "").trim()
            const targetBuff = buffById.get(targetBuffId)
            if (!targetBuff) {
                add(errors, `${modPath}.targetBuffIds`, `scaleFormulaParameterByCoverage 的目标 Buff 无法在当前角色或校验上下文中解析：${targetBuffId}。`)
                continue
            }
            const targetRules = Array.isArray(targetBuff.effects) ? targetBuff.effects : []
            for (const rawEffectId of targetEffectIds) {
                const effectId = String(rawEffectId ?? "").trim()
                const targetRule = targetRules.find(rule => String(rule?.id ?? rule?.stat ?? "") === effectId)
                if (!targetRule) {
                    add(errors, `${modPath}.targetEffectIds`, `目标 Buff（${targetBuffId}）中不存在目标效果：${effectId}。`)
                    continue
                }
                if ((targetRule.type ?? "fixed") !== "formula") {
                    add(errors, `${modPath}.targetEffectIds`, `scaleFormulaParameterByCoverage 的目标规则必须是公式（formula）类型：${effectId}。`)
                    continue
                }
                if (!Object.prototype.hasOwnProperty.call(targetRule.formula?.parameters ?? {}, parameter)) {
                    add(errors, `${modPath}.parameter`, `目标公式（${effectId}）未声明参数：${parameter}。`)
                }
            }
        }

        const sourceBuffId = String(modifier.sourceBuffId ?? "").trim()
        const sourceBuff = sourceBuffId ? buffById.get(sourceBuffId) : (ownerBuff ?? buffById.get(ownerBuffId))
        if (!sourceBuff) {
            add(errors, `${modPath}.sourceBuffId`, `scaleFormulaParameterByCoverage 的来源 Buff 无法解析：${sourceBuffId || ownerBuffId}。`)
            return
        }
        const sourceEffectId = String(modifier.sourceEffectId ?? "").trim()
        const sourceRule = (Array.isArray(sourceBuff.effects) ? sourceBuff.effects : [])
            .find(rule => String(rule?.id ?? rule?.stat ?? "") === sourceEffectId)
        if (!sourceRule) {
            add(errors, `${modPath}.sourceEffectId`, `来源 Buff 中不存在来源规则：${sourceEffectId}。`)
        } else if (!hasValidSourceCoverageConfig(sourceRule, sourceBuff)) {
            add(errors, `${modPath}.sourceEffectId`, "来源规则覆盖率声明不合法，无法作为参数缩放依据。")
        }
    })
}

function validatePreferredDriveDiscs(errors, preferredDriveDiscs, context = {}) {
    if (!preferredDriveDiscs) {
        return
    }
    if (typeof preferredDriveDiscs !== "object" || Array.isArray(preferredDriveDiscs)) {
        add(errors, "preferredDriveDiscs", "必须是对象。")
        return
    }

    if (preferredDriveDiscs.defaultSetId !== undefined) {
        validateOptionalId(errors, { id: preferredDriveDiscs.defaultSetId }, "preferredDriveDiscs.defaultSetId")
        const driveDiscSets = Array.isArray(context.driveDiscSets) ? context.driveDiscSets : []
        if (String(preferredDriveDiscs.defaultSetId ?? "").trim()
            && driveDiscSets.length
            && !driveDiscSets.some(set => set?.id === preferredDriveDiscs.defaultSetId)) {
            add(errors, "preferredDriveDiscs.defaultSetId", "驱动盘套装不存在。")
        }
    }
    for (const field of ["defaultSetIds", "defaultTwoPieceSetIds"]) {
        if (preferredDriveDiscs[field] === undefined) continue
        if (!Array.isArray(preferredDriveDiscs[field])) {
            add(errors, `preferredDriveDiscs.${field}`, "推荐驱动盘套装必须是数组。")
        } else {
            const driveDiscSets = Array.isArray(context.driveDiscSets) ? context.driveDiscSets : []
            preferredDriveDiscs[field].forEach((setId, index) => {
                validateOptionalId(errors, { id: setId }, `preferredDriveDiscs.${field}[${index}]`)
                if (driveDiscSets.length && !driveDiscSets.some(set => set?.id === setId)) {
                    add(errors, `preferredDriveDiscs.${field}[${index}]`, "驱动盘套装不存在。")
                }
            })
        }
    }

    const mainStatLimits = preferredMainStatSource(preferredDriveDiscs)
    if (!isMainStatSourceObject(mainStatLimits)) {
        add(errors, "preferredDriveDiscs.mainStatLimits", "必须是对象。")
        return
    }

    const mainStatPools = context?.statRules?.driveDisc?.mainStatPools
    const poolRules = mainStatPools && typeof mainStatPools === "object" && !Array.isArray(mainStatPools)
        ? mainStatPools
        : null

    for (const slot of ["4", "5", "6"]) {
        const values = mainStatSlotValues(mainStatLimits, slot)
        const slotPool = poolRules && Array.isArray(poolRules[slot]) ? new Set(poolRules[slot]) : null
        for (const [index, stat] of values.entries()) {
            if (!STAT_VALUES.has(stat)) {
                add(errors, `preferredDriveDiscs.mainStatLimits.${slot}[${index}]`, "不是支持的属性。")
            } else if (slotPool && !slotPool.has(stat)) {
                add(errors, `preferredDriveDiscs.mainStatLimits.${slot}[${index}]`, "不是该号位支持的推荐主词条。")
            }
        }
    }

    const defaultObjectiveMode = preferredDriveDiscs.defaultObjectiveMode !== undefined
        ? String(preferredDriveDiscs.defaultObjectiveMode ?? "").trim()
        : ""
    if (preferredDriveDiscs.defaultObjectiveMode !== undefined && !OPTIMIZER_OBJECTIVE_MODES.includes(defaultObjectiveMode)) {
        add(errors, "preferredDriveDiscs.defaultObjectiveMode", "默认优化模式必须是 damage 或 priority。")
    }

    let hasValidStatPriorityRule = false
    const priorities = preferredDriveDiscs.optimizationPriorities
    if (priorities !== undefined) {
        if (!Array.isArray(priorities)) {
            add(errors, "preferredDriveDiscs.optimizationPriorities", "推荐优化优先级必须是数组。")
        } else {
            if (priorities.length > MAX_OPTIMIZATION_PRIORITIES) {
                add(errors, "preferredDriveDiscs.optimizationPriorities", `推荐优化优先级最多配置 ${MAX_OPTIMIZATION_PRIORITIES} 项。`)
            }
            const maximized = new Set()
            let outputCount = 0
            let statRuleCount = 0
            priorities.forEach((rule, index) => {
                const path = `preferredDriveDiscs.optimizationPriorities[${index}]`
                if (!rule || typeof rule !== "object" || Array.isArray(rule)) {
                    add(errors, path, "优化优先级项必须是对象。")
                    return
                }
                const type = String(rule.type ?? "").trim()
                if (type === "output") {
                    outputCount += 1
                    if (outputCount > 1) {
                        add(errors, path, "输出最大化目标不能重复配置。")
                    } else if (index !== priorities.length - 1) {
                        add(errors, path, "输出最大化目标必须放在优先级列表最后一位。")
                    }
                    return
                }
                if (type !== "reach" && type !== "maximize") {
                    add(errors, `${path}.type`, "不支持的优化优先级类型。")
                    return
                }
                statRuleCount += 1
                const stat = String(rule.stat ?? "").trim()
                const statValid = isSupportedPriorityStat(stat, context.agent ?? null)
                if (!statValid) {
                    add(errors, `${path}.stat`, "不是支持的局外面板优化属性。")
                }
                if (maximized.has(stat)) {
                    add(errors, path, "该属性已在前面设为最大化，后续重复规则不会生效。")
                }
                if (type === "reach") {
                    if (rule.targetSource !== undefined) {
                        const source = normalizePriorityTargetSource(rule.targetSource)
                        if (!source) {
                            add(errors, `${path}.targetSource`, "动态目标来源格式无效，目前仅支持 mechanismCap 并提供 mechanismId。")
                        } else if (context.agent) {
                            const mechanism = findSharedMechanism(context.agent, source.mechanismId)
                            if (!mechanism) {
                                add(errors, `${path}.targetSource.mechanismId`, `引用的共享机制「${source.mechanismId}」不存在。`)
                            } else {
                                const resolved = resolveMechanismCapTarget(context.agent, source, { stat })
                                if (!resolved) {
                                    add(errors, `${path}.targetSource`, `无法从共享机制「${source.mechanismId}」反推出有效的「${stat}」封顶门槛。`)
                                } else if (statValid) {
                                    hasValidStatPriorityRule = true
                                }
                            }
                        } else if (statValid) {
                            hasValidStatPriorityRule = true
                        }
                    } else {
                        if (typeof rule.value !== "number" || !Number.isFinite(rule.value) || rule.value <= 0) {
                            add(errors, `${path}.value`, "目标数值必须是大于 0 的有限数字。")
                        } else if (statValid) {
                            hasValidStatPriorityRule = true
                        }
                    }
                } else if (stat) {
                    maximized.add(stat)
                    if (statValid) {
                        hasValidStatPriorityRule = true
                    }
                }
            })
            if (statRuleCount > MAX_OPTIMIZATION_PRIORITIES - 1) {
                add(errors, "preferredDriveDiscs.optimizationPriorities", `推荐优化优先级最多配置 ${MAX_OPTIMIZATION_PRIORITIES - 1} 项局外属性目标（第 ${MAX_OPTIMIZATION_PRIORITIES} 项保留给输出最大化）。`)
            }
        }
    }

    if (defaultObjectiveMode === "priority" && (priorities === undefined || (Array.isArray(priorities) && !hasValidStatPriorityRule))) {
        add(errors, "preferredDriveDiscs.optimizationPriorities", "默认优化模式为属性优先时，至少需要配置 1 项局外属性目标。")
    }

    const runtimeDefaults = preferredDriveDiscs.defaultFourPieceBuffRuntimeInputs
    if (runtimeDefaults === undefined) return
    if (!runtimeDefaults || typeof runtimeDefaults !== "object" || Array.isArray(runtimeDefaults)) {
        add(errors, "preferredDriveDiscs.defaultFourPieceBuffRuntimeInputs", "四件套默认触发参数必须是对象。")
        return
    }
    const recommendedSetIds = new Set(Array.isArray(preferredDriveDiscs.defaultSetIds)
        ? preferredDriveDiscs.defaultSetIds
        : preferredDriveDiscs.defaultSetId ? [preferredDriveDiscs.defaultSetId] : [])
    const driveDiscSets = Array.isArray(context.driveDiscSets) ? context.driveDiscSets : []
    const findRule = (buff, effectId) => rulesOf(buff).find(rule => String(rule?.id ?? rule?.stat ?? "") === effectId)
    for (const [buffId, runtime] of Object.entries(runtimeDefaults)) {
        const match = String(buffId).match(/^driveDisc4pc:(.+)\.(self|team)$/)
        if (!match) {
            add(errors, `preferredDriveDiscs.defaultFourPieceBuffRuntimeInputs.${buffId}`, "必须使用 driveDisc4pc:<套装>.self 或 .team 格式。")
            continue
        }
        const [, setId, part] = match
        if (!recommendedSetIds.has(setId)) {
            add(errors, `preferredDriveDiscs.defaultFourPieceBuffRuntimeInputs.${buffId}`, "默认触发参数只能配置推荐的 4 件套。")
            continue
        }
        if (!driveDiscSets.length) continue
        const set = driveDiscSets.find(item => item?.id === setId)
        const fourPiece = set?.fourPiece
        const buff = part === "team"
            ? fourPiece?.teamBuff
            : fourPiece?.selfBuff ?? (!fourPiece?.selfBuff && rulesOf(fourPiece).length ? fourPiece : null)
        if (!buff || !rulesOf(buff).length) {
            add(errors, `preferredDriveDiscs.defaultFourPieceBuffRuntimeInputs.${buffId}`, "对应套装没有可配置的 4 件套 Buff。")
            continue
        }
        if (!runtime || typeof runtime !== "object" || Array.isArray(runtime)) {
            add(errors, `preferredDriveDiscs.defaultFourPieceBuffRuntimeInputs.${buffId}`, "默认触发参数必须是对象。")
            continue
        }
        const effects = runtime.effects
        if (effects === undefined) continue
        if (!effects || typeof effects !== "object" || Array.isArray(effects)) {
            add(errors, `preferredDriveDiscs.defaultFourPieceBuffRuntimeInputs.${buffId}.effects`, "效果默认参数必须是对象。")
            continue
        }
        for (const [effectId, effectRuntime] of Object.entries(effects)) {
            const path = `preferredDriveDiscs.defaultFourPieceBuffRuntimeInputs.${buffId}.effects.${effectId}`
            const rule = findRule(buff, effectId)
            if (!rule) {
                add(errors, path, "效果规则不存在。")
                continue
            }
            if (!effectRuntime || typeof effectRuntime !== "object" || Array.isArray(effectRuntime)) {
                add(errors, path, "效果默认参数必须是对象。")
                continue
            }
            if (effectRuntime.stacks !== undefined) {
                const stacks = requireFinite(errors, effectRuntime.stacks, `${path}.stacks`)
                const maxStacks = Number(rule.maxStacks)
                if (Number.isFinite(stacks) && (!Number.isInteger(stacks) || stacks < 0 || (Number.isFinite(maxStacks) && stacks > maxStacks))) {
                    add(errors, `${path}.stacks`, "默认层数必须是范围内的整数。")
                }
            }
            if (effectRuntime.coverage !== undefined) {
                const coverage = requireFinite(errors, effectRuntime.coverage, `${path}.coverage`)
                const metadata = rule.coverage ?? buff.coverage
                if (!metadata) {
                    add(errors, `${path}.coverage`, "该效果规则未开放覆盖率配置。")
                    continue
                }
                const min = Number(metadata.min ?? 0)
                const max = Number(metadata.max ?? 1)
                if (Number.isFinite(coverage) && (coverage < min || coverage > max)) {
                    add(errors, `${path}.coverage`, "默认覆盖率超出规则范围。")
                }
            }
        }
    }
}

function validateImportantSubStats(errors, importantSubStats) {
    if (importantSubStats === undefined || importantSubStats === null) {
        return
    }
    if (!Array.isArray(importantSubStats)) {
        add(errors, "importantSubStats", "重要副词条必须是数组。")
        return
    }
    for (const [index, stat] of importantSubStats.entries()) {
        if (typeof stat !== "string" || !stat.trim()) {
            add(errors, `importantSubStats[${index}]`, "必须是非空属性标识。")
            continue
        }
        if (!STAT_VALUES.has(stat)) {
            add(errors, `importantSubStats[${index}]`, "不是支持的属性。")
        }
    }
}

function validateImportantPanelStats(errors, importantPanelStats) {
    if (importantPanelStats === undefined || importantPanelStats === null) {
        return
    }
    if (!Array.isArray(importantPanelStats)) {
        add(errors, "importantPanelStats", "重要面板属性必须是数组。")
        return
    }
    for (const [index, stat] of importantPanelStats.entries()) {
        if (typeof stat !== "string" || !stat.trim()) {
            add(errors, `importantPanelStats[${index}]`, "必须是非空属性标识。")
            continue
        }
        if (!IMPORTANT_PANEL_STAT_VALUES.has(stat)) {
            add(errors, `importantPanelStats[${index}]`, "不是支持的面板属性。")
        }
    }
}

function anomalyTargetIds(context, settlementTypes) {
    // 纯乱流只匹配已登记的非风基底。异放和混合结算仍按原异常筛选。
    if (settlementTypes.length === 1 && settlementTypes[0] === "turbulence") {
        if (!Array.isArray(context.effects) && !Array.isArray(context.turbulenceEffects)) {
            return calculationAnomalyIds(context, "turbulence")
        }
        return new Set(turbulenceBaseEffects(context).map(effect => effect.id))
    }
    return new Set(settlementTypes.flatMap(type => [...calculationAnomalyIds(context, type === "disorder" ? "disorder" : "anomaly")]))
}

function calculationAnomalyIds(context = {}, maintenanceType) {
    const settlementType = maintenanceType === "disorder"
        ? "disorder"
        : maintenanceType === "turbulence" ? "turbulence" : "attribute"
    const fromUnified = Array.isArray(context.effects)
        ? context.effects
            .filter(item => (item?.settlementType === "disorder"
                ? "disorder"
                : item?.settlementType === "turbulence" ? "turbulence" : "attribute") === settlementType)
            .map(item => item?.id)
            .filter(Boolean)
        : []
    const explicit = settlementType === "disorder"
        ? context.disorderEffects
        : settlementType === "turbulence" ? context.turbulenceEffects : context.anomalyEffects
    const fromContext = Array.isArray(explicit)
        ? explicit.map(item => item?.id).filter(Boolean)
        : []
    const defaults = settlementType === "disorder"
        ? ["burn", "shock", "corruption", "frozen", "flinch"]
        : settlementType === "turbulence"
            ? ["assault", "shatter", "burn", "shock", "corruption", "frost_frozen"]
            : ["assault", "shatter", "burn", "shock", "corruption"]
    return new Set([...defaults, ...fromUnified, ...fromContext])
}

function skillCatalogForRef(context = {}, skillRef = {}) {
    const agentSkills = Array.isArray(context.agentSkills) ? context.agentSkills : []
    return agentSkills.find(skill => skill.id === skillRef.agentSkillId) ?? null
}

function validateEventCountRange(errors, range, path) {
    if (range === undefined || range === null) {
        return null
    }
    if (typeof range !== "object" || Array.isArray(range)) {
        add(errors, path, "事件次数范围必须是对象。")
        return null
    }
    const min = requireFinite(errors, range.min, `${path}.min`)
    const max = requireFinite(errors, range.max, `${path}.max`)
    const defaultValue = requireFinite(errors, range.default, `${path}.default`)
    for (const [key, value] of [["min", min], ["max", max], ["default", defaultValue]]) {
        if (Number.isFinite(value) && (!Number.isInteger(value) || value < 0)) {
            add(errors, `${path}.${key}`, "事件次数必须是非负整数。")
        }
    }
    if (Number.isFinite(min) && Number.isFinite(max) && min > max) {
        add(errors, path, "事件次数最小值不能大于最大值。")
    }
    if (Number.isFinite(defaultValue)
        && ((Number.isFinite(min) && defaultValue < min) || (Number.isFinite(max) && defaultValue > max))) {
        add(errors, `${path}.default`, "默认事件次数必须位于允许范围内。")
    }
    return Number.isFinite(min) && Number.isFinite(max) ? { min, max, default: defaultValue } : null
}

function validateCalculationSkillRef(errors, skillRef, path, context = {}, agentId = "") {
    if (!skillRef || typeof skillRef !== "object" || Array.isArray(skillRef)) {
        add(errors, path, "必须选择技能倍率。")
        return null
    }
    for (const key of ["agentSkillId", "categoryId", "moveId", "rowId"]) {
        if (!String(skillRef[key] ?? "").trim()) {
            add(errors, `${path}.${key}`, "必填。")
        }
    }
    if (skillRef.level !== undefined && skillRef.level !== null && skillRef.level !== "") {
        add(errors, `${path}.level`, "默认计算配置不保存技能等级。")
    }

    const skill = skillCatalogForRef(context, skillRef)
    if (!skill) {
        add(errors, `${path}.agentSkillId`, "技能倍率目录不存在。")
        return null
    }
    if (agentId && skill.agentId !== agentId) {
        add(errors, `${path}.agentSkillId`, "技能倍率目录不属于当前角色。")
    }
    const category = (skill.categories ?? []).find(item => item.id === skillRef.categoryId)
    if (!category) {
        add(errors, `${path}.categoryId`, "技能大类不存在。")
        return null
    }
    const move = (category.moves ?? []).find(item => item.id === skillRef.moveId)
    if (!move) {
        add(errors, `${path}.moveId`, "技能招式不存在。")
        return null
    }
    const row = damageSkillRowsWithGeneratedTotals(category, move).find(item => item.id === skillRef.rowId)
    if (!row) {
        add(errors, `${path}.rowId`, "技能倍率行不存在。")
        return null
    }
    if ((row.kind ?? "damageMultiplier") !== "damageMultiplier") {
        add(errors, `${path}.rowId`, "只能选择伤害倍率行。")
    }
    const minCinema = skillMoveMinimumCinemaLevel(move)
    if (minCinema > 0 && context.cinemaLevel !== undefined && Number(context.cinemaLevel) < minCinema) {
        add(errors, `${path}.moveId`, `该招式仅在${minCinema}影及以上解锁。`)
    }
    return { skill, category, move, row }
}

function validateReleaseSkillRef(errors, skillRef, path, context = {}, agentId = "") {
    if (!skillRef || typeof skillRef !== "object" || Array.isArray(skillRef)) {
        add(errors, path, "必须选择异放来源技能。")
        return null
    }
    for (const key of ["agentSkillId", "categoryId", "moveId", "rowId"]) {
        if (!String(skillRef[key] ?? "").trim()) add(errors, `${path}.${key}`, "必填。")
    }
    const skill = skillCatalogForRef(context, skillRef)
    if (!skill) {
        add(errors, `${path}.agentSkillId`, "技能倍率目录不存在。")
        return null
    }
    if (agentId && skill.agentId !== agentId) add(errors, `${path}.agentSkillId`, "技能倍率目录不属于当前角色。")
    const category = (skill.categories ?? []).find(item => item.id === skillRef.categoryId)
    if (!category) {
        add(errors, `${path}.categoryId`, "技能大类不存在。")
        return null
    }
    const move = (category.moves ?? []).find(item => item.id === skillRef.moveId)
    if (!move) {
        add(errors, `${path}.moveId`, "技能招式不存在。")
        return null
    }
    const row = (move.rows ?? []).find(item => item.id === skillRef.rowId)
    if (!row) {
        add(errors, `${path}.rowId`, "技能倍率行不存在。")
        return null
    }
    if (row.kind !== "releaseMultiplier") add(errors, `${path}.rowId`, "异放来源只能选择 releaseMultiplier 行。")
    return { skill, category, move, row }
}

function validatePolarizedDisorderSkillRef(errors, skillRef, path, context = {}, agentId = "") {
    if (!skillRef || typeof skillRef !== "object" || Array.isArray(skillRef)) {
        add(errors, path, "必须选择极性紊乱附加倍率来源技能。")
        return null
    }
    for (const key of ["agentSkillId", "categoryId", "moveId", "rowId"]) {
        if (!String(skillRef[key] ?? "").trim()) add(errors, `${path}.${key}`, "必填。")
    }
    const skill = skillCatalogForRef(context, skillRef)
    if (!skill) {
        add(errors, `${path}.agentSkillId`, "技能倍率目录不存在。")
        return null
    }
    if (agentId && skill.agentId !== agentId) add(errors, `${path}.agentSkillId`, "技能倍率目录不属于当前角色。")
    const category = (skill.categories ?? []).find(item => item.id === skillRef.categoryId)
    if (!category) {
        add(errors, `${path}.categoryId`, "技能大类不存在。")
        return null
    }
    const move = (category.moves ?? []).find(item => item.id === skillRef.moveId)
    if (!move) {
        add(errors, `${path}.moveId`, "技能招式不存在。")
        return null
    }
    const row = (move.rows ?? []).find(item => item.id === skillRef.rowId)
    if (!row) {
        add(errors, `${path}.rowId`, "技能倍率行不存在。")
        return null
    }
    if (row.kind !== "polarizedDisorderMultiplier") {
        add(errors, `${path}.rowId`, "极性紊乱附加倍率只能选择 polarizedDisorderMultiplier 行。")
    }
    return { skill, category, move, row }
}

function validateSkillBuffSourceRef(errors, skillRef, path, context = {}, agentId = "") {
    if (!skillRef || typeof skillRef !== "object" || Array.isArray(skillRef)) {
        add(errors, path, "必须选择来源技能，或填写来源标签。")
        return
    }
    for (const key of ["agentSkillId", "categoryId"]) {
        if (!String(skillRef[key] ?? "").trim()) {
            add(errors, `${path}.${key}`, "必填。")
        }
    }
    if (skillRef.rowId !== undefined && skillRef.rowId !== null && String(skillRef.rowId).trim()) {
        add(errors, `${path}.rowId`, "来源技能只需精确到招式，不能保存倍率行。")
    }

    const skill = skillCatalogForRef(context, skillRef)
    if (!skill) {
        add(errors, `${path}.agentSkillId`, "技能倍率目录不存在。")
        return
    }
    if (agentId && skill.agentId !== agentId) {
        add(errors, `${path}.agentSkillId`, "技能倍率目录不属于当前角色。")
    }
    const category = (skill.categories ?? []).find(item => item.id === skillRef.categoryId)
    if (!category) {
        add(errors, `${path}.categoryId`, "技能大类不存在。")
        return
    }
    if (skillRef.moveId !== undefined && !(category.moves ?? []).some(item => item.id === skillRef.moveId)) {
        add(errors, `${path}.moveId`, "技能招式不存在。")
    }
}

function validatePositiveNumber(errors, value, path, label = "数值") {
    const numericValue = requireFinite(errors, value, path)
    if (Number.isFinite(numericValue) && numericValue <= 0) {
        add(errors, path, `${label}必须大于 0。`)
    }
}

function validateNonNegativeNumber(errors, value, path, label = "数值") {
    const numericValue = requireFinite(errors, value, path)
    if (Number.isFinite(numericValue) && numericValue < 0) {
        add(errors, path, `${label}不能小于 0。`)
    }
}

function validateBuildupContributors(errors, contributors, path, context = {}, agentId = "") {
    if (contributors === undefined) {
        return
    }
    if (!Array.isArray(contributors)) {
        add(errors, path, "积蓄技能占比必须是数组。")
        return
    }
    let totalShare = 0
    contributors.forEach((entry, index) => {
        const itemPath = `${path}[${index}]`
        if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
            add(errors, itemPath, "积蓄技能占比项必须是对象。")
            return
        }
        validateCalculationSkillRef(errors, entry.skillRef, `${itemPath}.skillRef`, context, agentId)
        validatePositiveNumber(errors, entry.share, `${itemPath}.share`, "积蓄占比")
        const share = Number(entry.share)
        if (Number.isFinite(share) && share > 1) {
            add(errors, `${itemPath}.share`, "单项积蓄占比不能大于 1。")
        }
        if (Number.isFinite(share) && share > 0) {
            totalShare += share
        }
    })
    if (totalShare > 1 + 1e-6) {
        add(errors, path, "积蓄技能占比合计不能超过 1。")
    }
}

function validateCalculationEvent(errors, event, path, context = {}, agentId = "", options = {}) {
    if (!event || typeof event !== "object" || Array.isArray(event)) {
        add(errors, path, "必须是对象。")
        return
    }
    validateOptionalId(errors, event, `${path}.id`)
    requireEnum(errors, event.kind, options.allowSkillGroup ? CALCULATION_EVENT_KIND_VALUES : DAMAGE_EVENT_KIND_VALUES, `${path}.kind`)
    if (event.stunned !== undefined && typeof event.stunned !== "boolean") {
        add(errors, `${path}.stunned`, "是否失衡必须是布尔值。")
    }
    if (event.kind === "skillGroup") {
        if (!options.allowSkillGroup) {
            return
        }
        const skillGroupId = String(event.skillGroupId ?? event.groupId ?? "").trim()
        if (!skillGroupId) {
            add(errors, `${path}.skillGroupId`, "必须选择技能组。")
        }
        const group = options.skillGroupById?.get(skillGroupId)
        if (skillGroupId && !group) {
            add(errors, `${path}.skillGroupId`, "技能组不存在。")
        }
        const count = validateSkillGroupCount(errors, event.count ?? group?.defaultCount ?? 1, `${path}.count`)
        if (group) {
            const minCount = Number(group.minCount ?? 0)
            if (Number.isFinite(count) && Number.isFinite(minCount) && count < minCount) {
                add(errors, `${path}.count`, "次数不能小于技能组最小次数。")
            }
            if (context.cinemaLevel !== undefined) {
                const currentCinema = Number(context.cinemaLevel)
                for (const childEvent of group.events ?? []) {
                    const childRef = childEvent?.skillRef
                    if (!childRef || typeof childRef !== "object" || Array.isArray(childRef)) continue
                    const childSkill = skillCatalogForRef(context, childRef)
                    const childCategory = (childSkill?.categories ?? []).find(item => item.id === childRef.categoryId)
                    const childMove = (childCategory?.moves ?? []).find(item => item.id === childRef.moveId)
                    const minCinema = skillMoveMinimumCinemaLevel(childMove)
                    if (minCinema > 0 && currentCinema < minCinema) {
                        add(errors, `${path}.skillGroupId`, `技能组包含仅在${minCinema}影及以上解锁的招式。`)
                        break
                    }
                }
            }
        }
        return
    }
    if (event.damageRatioPct !== undefined) {
        validateNonNegativeNumber(errors, event.damageRatioPct, `${path}.damageRatioPct`, "伤害比例")
    }
    const isAttributeAnomalyEvent = event.kind === "anomaly"
        && (!ANOMALY_SETTLEMENT_TYPE_VALUES.has(event.settlementType) || event.settlementType === "attribute")
    if (event.buildupContributors !== undefined && !isAttributeAnomalyEvent) {
        add(errors, `${path}.buildupContributors`, "只有属性异常事件可以配置积蓄技能占比。")
    }

    if (event.kind === "sharp") {
        const hasSkillRef = event.skillRef && typeof event.skillRef === "object" && !Array.isArray(event.skillRef)
        const hasManualSkillMultiplier = event.skillMultiplier !== undefined
            && event.skillMultiplier !== null
            && String(event.skillMultiplier).trim() !== ""
        let resolvedSkillRef = null
        if (hasSkillRef) {
            resolvedSkillRef = validateCalculationSkillRef(errors, event.skillRef, `${path}.skillRef`, context, agentId)
            if (resolvedSkillRef?.row?.damageKind !== "sharp"
                && resolvedSkillRef?.move?.damageKind !== "sharp") {
                add(errors, `${path}.skillRef`, "锋御事件只能选择锐化伤害倍率行。")
            }
            const countRange = validateEventCountRange(errors, resolvedSkillRef?.row?.eventCountRange, `${path}.skillRef.eventCountRange`)
            if (countRange) {
                const count = validateSkillGroupCount(errors, event.count ?? countRange.default, `${path}.count`)
                if (Number.isFinite(count) && (!Number.isInteger(count) || count < countRange.min || count > countRange.max)) {
                    add(errors, `${path}.count`, `次数必须是 ${countRange.min} 到 ${countRange.max} 的整数。`)
                }
            } else {
                validatePositiveNumber(errors, event.count ?? 1, `${path}.count`, "次数")
            }
        } else if (hasManualSkillMultiplier) {
            validatePositiveNumber(errors, event.count ?? 1, `${path}.count`, "次数")
            validatePositiveNumber(errors, event.skillMultiplier, `${path}.skillMultiplier`, "手填倍率")
        } else {
            add(errors, `${path}.skillRef`, "必须选择技能倍率或填写手填倍率。")
        }
        if (event.damageElement !== undefined && event.damageElement !== "") {
            requireEnum(errors, event.damageElement, DAMAGE_ELEMENT_VALUES, `${path}.damageElement`)
        }
        if (event.critMode !== undefined) {
            requireEnum(errors, event.critMode, new Set(["expected", "nonCrit", "sharpCrit", "lacerationCrit"]), `${path}.critMode`)
        }
        return
    }

    if (event.kind === "direct" || event.kind === "sheer") {
        const hasSkillRef = event.skillRef && typeof event.skillRef === "object" && !Array.isArray(event.skillRef)
        const hasManualSkillMultiplier = event.skillMultiplier !== undefined
            && event.skillMultiplier !== null
            && String(event.skillMultiplier).trim() !== ""
        if (hasSkillRef) {
            const resolvedSkillRef = validateCalculationSkillRef(errors, event.skillRef, `${path}.skillRef`, context, agentId)
            const countRange = validateEventCountRange(errors, resolvedSkillRef?.row?.eventCountRange, `${path}.skillRef.eventCountRange`)
            if (countRange) {
                const count = validateSkillGroupCount(errors, event.count ?? countRange.default, `${path}.count`)
                if (Number.isFinite(count) && (!Number.isInteger(count) || count < countRange.min || count > countRange.max)) {
                    add(errors, `${path}.count`, `次数必须是 ${countRange.min} 到 ${countRange.max} 的整数。`)
                }
            } else {
                validatePositiveNumber(errors, event.count ?? 1, `${path}.count`, "次数")
            }
        } else if (hasManualSkillMultiplier) {
            validatePositiveNumber(errors, event.count ?? 1, `${path}.count`, "次数")
            validatePositiveNumber(errors, event.skillMultiplier, `${path}.skillMultiplier`, "手填倍率")
            if (event.damageElement !== undefined && event.damageElement !== "") {
                requireEnum(
                    errors,
                    event.damageElement,
                    event.kind === "direct" ? DIRECT_DAMAGE_ELEMENT_VALUES : DAMAGE_ELEMENT_VALUES,
                    `${path}.damageElement`,
                )
            }
        } else {
            add(errors, `${path}.skillRef`, "必须选择技能倍率或填写手填倍率。")
        }
        if (event.critMode !== undefined) {
            requireEnum(errors, event.critMode, new Set(["expected", "crit", "nonCrit"]), `${path}.critMode`)
        }
        if (event.damageBasis !== undefined) {
            requireEnum(errors, event.damageBasis, new Set(["atk", "anomalyProficiency"]), `${path}.damageBasis`)
        }
        return
    }
    validatePositiveNumber(errors, event.count ?? 1, `${path}.count`, "次数")
    const settlementType = event.kind === "disorder"
        ? "disorder"
        : (ANOMALY_SETTLEMENT_TYPE_VALUES.has(event.settlementType) ? event.settlementType : "attribute")
    if (event.settlementType !== undefined) {
        requireEnum(errors, event.settlementType, ANOMALY_SETTLEMENT_TYPE_VALUES, `${path}.settlementType`)
    }
    if (["attribute", "turbulence", "release"].includes(settlementType) && event.critMode !== undefined) {
        requireEnum(errors, event.critMode, new Set(["expected", "crit", "nonCrit"]), `${path}.critMode`)
    }
    if (settlementType === "attribute") {
        if (!calculationAnomalyIds(context, "anomaly").has(event.anomalyEffect)) {
            add(errors, `${path}.anomalyEffect`, "属性异常不存在。")
        }
        validatePositiveNumber(errors, event.procCount ?? 1, `${path}.procCount`, "结算次数")
        if (event.anomalyVariant !== undefined) {
            requireEnum(errors, event.anomalyVariant, ANOMALY_VARIANT_VALUES, `${path}.anomalyVariant`)
            if (event.anomalyVariant === "polarizedAssault" && event.anomalyEffect !== "assault") {
                add(errors, `${path}.anomalyVariant`, "极性强击只能用于强击结算。")
            }
        }
        validateBuildupContributors(errors, event.buildupContributors, `${path}.buildupContributors`, context, agentId)
        return
    }
    if (settlementType === "turbulence") {
        const currentAgent = context.currentAgent?.id === agentId
            ? context.currentAgent
            : (context.agents ?? []).find(item => item?.id === agentId)
        if (currentAgent?.attribute === "wind") {
            add(errors, path, "风属性角色不能配置乱流事件。")
        }
        const baseId = String(event.anomalyEffect ?? "").trim()
        if (!baseId || baseId === "wind_corrosion" || !calculationAnomalyIds(context, "turbulence").has(baseId)) {
            add(errors, `${path}.anomalyEffect`, "乱流必须选择已登记的非风属性异常基底。")
        }
        for (const legacyField of [
            "windSource",
            "anomalySource",
            "secondaryAnomalyEffect",
            "secondAnomalyEffect",
            "secondaryAnomalyRemainingSeconds",
            "turbulenceEffect",
            "turbulenceVariant",
            "turbulenceMultiplierStatus",
        ]) {
            if (event[legacyField] !== undefined) {
                add(errors, `${path}.${legacyField}`, "乱流事件不得保存旧双来源字段。")
            }
        }
        validateNonNegativeNumber(errors, event.elapsedSeconds ?? 0, `${path}.elapsedSeconds`, "已流逝秒数")
        return
    }
    if (settlementType === "release") {
        const currentAgent = context.currentAgent?.id === agentId
            ? context.currentAgent
            : (context.agents ?? []).find(item => item?.id === agentId)
        if (currentAgent?.id === "velina") {
            if (event.anomalyEffect !== "wind_corrosion") {
                add(errors, `${path}.anomalyEffect`, "维琳娜异放的原异常必须是风化。")
            }
            if (event.procCount !== undefined) {
                add(errors, `${path}.procCount`, "异放不保存普通异常触发次数。")
            }
            if (event.anomalyVariant !== undefined) {
                add(errors, `${path}.anomalyVariant`, "异放不能保存为异常形态。")
            }
            const releaseSource = String(event.releaseSource ?? event.triggerActorRef?.profileId ?? "")
            if (!releaseSource) {
                add(errors, `${path}.releaseSource`, "必须选择异放来源。")
            } else if (!VELINA_RELEASE_SOURCES.some(source => source.value === releaseSource)
                || !currentAgent.anomalyReleaseProfiles?.some(profile => profile?.id === releaseSource)) {
                add(errors, `${path}.releaseSource`, "异放来源不存在。")
            }
            for (const legacyField of ["triggerActorRef", "anomalySource"]) {
                if (event[legacyField] !== undefined) {
                    add(errors, `${path}.${legacyField}`, "维琳娜异放不得保存旧触发者或来源字段。")
                }
            }
            return
        }
        if (!calculationAnomalyIds(context, "anomaly").has(event.anomalyEffect)) {
            add(errors, `${path}.anomalyEffect`, "原异常不存在。")
        }
        if (event.procCount !== undefined) {
            add(errors, `${path}.procCount`, "异放不保存普通异常触发次数。")
        }
        if (event.anomalyVariant !== undefined) {
            add(errors, `${path}.anomalyVariant`, "异放不能保存为异常形态。")
        }
        const triggerAgentId = String(event.triggerActorRef?.agentId ?? "")
        const profileId = String(event.triggerActorRef?.profileId ?? "")
        const releaseProfile = currentAgent?.anomalyReleaseProfiles?.find(profile => profile?.id === profileId)
        if (event.releaseSkillRef !== undefined || (releaseProfile?.expression?.kind === "skillMultiplier" && !releaseProfile?.releaseSkillRef)) {
            validateReleaseSkillRef(errors, event.releaseSkillRef, `${path}.releaseSkillRef`, context, agentId)
        }
        if (!triggerAgentId || triggerAgentId !== String(agentId ?? "")) {
            add(errors, `${path}.triggerActorRef.agentId`, "异放触发者必须是当前角色。")
        }
        if (!profileId) {
            add(errors, `${path}.triggerActorRef.profileId`, "必须选择异放倍率方案。")
        } else {
            const triggerAgent = context.currentAgent?.id === triggerAgentId
                ? context.currentAgent
                : (context.agents ?? []).find(item => item?.id === triggerAgentId)
            if (!triggerAgent?.anomalyReleaseProfiles?.some(profile => profile?.id === profileId)) {
                add(errors, `${path}.triggerActorRef.profileId`, "异放倍率方案不存在。")
            }
            const minimumCinemaLevel = minimumCinemaLevelForReleaseProfile(releaseProfile)
            if (Number.isFinite(minimumCinemaLevel) && Number(context.cinemaLevel ?? 0) < minimumCinemaLevel) {
                add(errors, `${path}.triggerActorRef.profileId`, `该异放方案仅在${minimumCinemaLevel}影及以上开放。`)
            }
        }
        const sourceAgentId = String(event.anomalySource?.actorRef?.agentId ?? "")
        if (currentAgent?.id === "fioni" && sourceAgentId !== triggerAgentId) add(errors, `${path}.anomalySource.actorRef.agentId`, "菲欧妮异放固定使用自身面板。")
        if (!sourceAgentId) {
            add(errors, `${path}.anomalySource.actorRef.agentId`, "必须选择原异常施加者。")
        } else if (sourceAgentId !== triggerAgentId) {
            const snapshot = event.anomalySource?.snapshot
            if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) {
                add(errors, `${path}.anomalySource.snapshot`, "外部原异常施加者必须提供冻结快照。")
            } else if (String(snapshot.agentId ?? "") !== sourceAgentId) {
                add(errors, `${path}.anomalySource.snapshot.agentId`, "冻结快照与原异常施加者不一致。")
            }
        }
        return
    }
    if (settlementType === "luminescence") {
        const triggerAgentId = String(event.triggerActorRef?.agentId ?? "")
        if (!triggerAgentId || triggerAgentId !== String(agentId ?? "")) {
            add(errors, `${path}.triggerActorRef.agentId`, "耀变触发者必须是当前角色。")
        }
        const teammateAttackPath = `${path}.teammateAttack`
        const rawTeammateAttack = event.teammateAttack
        const missingTeammateAttack = rawTeammateAttack == null
            || typeof rawTeammateAttack === "boolean"
            || (typeof rawTeammateAttack === "string" && !rawTeammateAttack.trim())
        if (missingTeammateAttack) {
            add(errors, teammateAttackPath, "必须是有效数字。")
        } else {
            validateNonNegativeNumber(errors, rawTeammateAttack, teammateAttackPath, "队友初始攻击力")
        }
        const sharePath = `${path}.luminescenceDamageSharePct`
        const rawLuminescenceDamageSharePct = event.luminescenceDamageSharePct
        const missingLuminescenceDamageSharePct = rawLuminescenceDamageSharePct === null
            || typeof rawLuminescenceDamageSharePct === "boolean"
            || (typeof rawLuminescenceDamageSharePct === "string" && !rawLuminescenceDamageSharePct.trim())
        const luminescenceDamageSharePct = missingLuminescenceDamageSharePct
            ? NaN
            : requireFinite(errors, rawLuminescenceDamageSharePct, sharePath)
        if (missingLuminescenceDamageSharePct) {
            add(errors, sharePath, "必须是有效数字。")
        }
        if (Number.isFinite(luminescenceDamageSharePct) && luminescenceDamageSharePct < 0) {
            add(errors, sharePath, "耀变伤害占比不能小于 0。")
        }
        if (Number.isFinite(luminescenceDamageSharePct) && luminescenceDamageSharePct > 100) {
            add(errors, sharePath, "耀变伤害占比不能大于 100。")
        }
        return
    }
    const disorderEffectId = event.anomalyEffect ?? event.previousAnomalyEffect
    const currentAgent = context.currentAgent?.id === agentId
        ? context.currentAgent
        : (context.agents ?? []).find(item => item?.id === agentId)
    if (currentAgent?.attribute === "wind") {
        add(errors, path, "风属性角色不能配置紊乱事件。")
    }
    if (!calculationAnomalyIds(context, "disorder").has(disorderEffectId)) {
        add(errors, event.anomalyEffect === undefined ? `${path}.previousAnomalyEffect` : `${path}.anomalyEffect`, "紊乱类型不存在。")
    }
    if (disorderEffectId === "wind_corrosion") {
        add(errors, `${path}.anomalyEffect`, "紊乱事件不支持风化。")
    }
    if (event.disorderType !== undefined) {
        requireEnum(errors, event.disorderType, DISORDER_TYPE_VALUES, `${path}.disorderType`)
    }
    if (event.polarizedRatioPct !== undefined) {
        if (event.disorderType !== "polarized") {
            add(errors, `${path}.polarizedRatioPct`, "极性紊乱比例仅适用于极性紊乱事件。")
        } else {
            validatePositiveNumber(errors, event.polarizedRatioPct, `${path}.polarizedRatioPct`, "极性紊乱比例")
        }
    }
    if (event.additionalProficiencySkillRef !== undefined) {
        if (event.disorderType !== "polarized") {
            add(errors, `${path}.additionalProficiencySkillRef`, "极性紊乱附加精通倍率来源仅适用于极性紊乱事件。")
        } else {
            validatePolarizedDisorderSkillRef(errors, event.additionalProficiencySkillRef, `${path}.additionalProficiencySkillRef`, context, agentId)
        }
    }
    if (event.additionalProficiencyMultiplierPct !== undefined) {
        if (event.disorderType !== "polarized") {
            add(errors, `${path}.additionalProficiencyMultiplierPct`, "极性紊乱附加精通倍率仅适用于极性紊乱事件。")
        } else {
            validateNonNegativeNumber(errors, event.additionalProficiencyMultiplierPct, `${path}.additionalProficiencyMultiplierPct`, "极性紊乱附加精通倍率")
        }
    }
    validateNonNegativeNumber(errors, event.elapsedSeconds ?? 0, `${path}.elapsedSeconds`, "已生效秒数")
}

function validateCalculationEventList(errors, events, path, context = {}, agentId = "", options = {}) {
    if (!Array.isArray(events)) {
        add(errors, path, "必须是数组。")
        return new Set()
    }
    if (!events.length) {
        if (!options.allowEmpty) {
            add(errors, path, "至少需要一个事件。")
        }
        return new Set()
    }
    const ids = new Set()
    events.forEach((event, index) => {
        validateCalculationEvent(errors, event, `${path}[${index}]`, { ...context, cinemaLevel: options.cinemaLevel ?? context.cinemaLevel }, agentId, options)
        if (event?.id) {
            if (ids.has(event.id)) {
                add(errors, `${path}[${index}].id`, "事件 ID 不能重复。")
            }
            ids.add(event.id)
        }
    })
    if (events.some(event => event?.settlementType === "luminescence") && events.length !== 1) {
        add(errors, path, "队伍异常评分必须作为单独事件使用，不能与实际伤害事件合计。")
    }
    return ids
}

function validateSkillGroupCount(errors, value, path, label = "次数") {
    const numericValue = requireFinite(errors, value, path)
    if (Number.isFinite(numericValue) && numericValue < 0) {
        add(errors, path, `${label}不能小于 0。`)
    }
    return numericValue
}

function validateCalculationSkillGroups(errors, groups, path, context = {}, agentId = "") {
    if (groups === undefined || groups === null) {
        return new Map()
    }
    if (!Array.isArray(groups)) {
        add(errors, path, "必须是数组。")
        return new Map()
    }
    const groupById = new Map()
    groups.forEach((group, index) => {
        const groupPath = `${path}[${index}]`
        if (!group || typeof group !== "object" || Array.isArray(group)) {
            add(errors, groupPath, "必须是对象。")
            return
        }
        requireId(errors, group, `${groupPath}.id`)
        const id = String(group.id ?? "").trim()
        if (id) {
            if (groupById.has(id)) {
                add(errors, `${groupPath}.id`, "技能组 ID 不能重复。")
            }
            groupById.set(id, group)
        }
        if (group.name !== undefined) {
            requireName(errors, group.name, `${groupPath}.name.zhCN`)
        }
        if (group.description !== undefined && hasText(group.description)) {
            requireName(errors, group.description, `${groupPath}.description.zhCN`)
        }
        if (group.authoredCountRange !== undefined && group.authoredCountRange !== true) {
            add(errors, `${groupPath}.authoredCountRange`, "仅在需要保留游戏规则限定的次数范围时设为 true。")
        }
        if (group.orderSensitive !== undefined && typeof group.orderSensitive !== "boolean") {
            add(errors, `${groupPath}.orderSensitive`, "顺序敏感标记必须是布尔值。")
        }
        const minCount = validateSkillGroupCount(errors, group.minCount ?? 0, `${groupPath}.minCount`)
        const defaultCount = validateSkillGroupCount(errors, group.defaultCount ?? 0, `${groupPath}.defaultCount`)
        const step = requireFinite(errors, group.step ?? 1, `${groupPath}.step`)
        if (Number.isFinite(step) && step <= 0) {
            add(errors, `${groupPath}.step`, "步长必须大于 0。")
        }
        if (Number.isFinite(defaultCount) && Number.isFinite(minCount) && defaultCount < minCount) {
            add(errors, `${groupPath}.defaultCount`, "默认次数不能小于最小次数。")
        }
        validateCalculationEventList(errors, group.events, `${groupPath}.events`, context, agentId)
    })
    return groupById
}

function mergedSkillGroupMap(primary = new Map(), legacy = new Map()) {
    const merged = new Map(primary)
    for (const [id, group] of legacy.entries()) {
        if (!merged.has(id)) {
            merged.set(id, group)
        }
    }
    return merged
}

function validateDefaultCalculationCinemaLevel(errors, value, path, seenLevels) {
    if (!isDefaultCalculationCinemaLevel(value)) {
        add(errors, path, "影画等级必须是 0 到 6 的整数。")
        return null
    }
    const level = Number(value)
    if (seenLevels.has(level)) {
        add(errors, path, "默认循环影画等级不能重复。")
    }
    seenLevels.add(level)
    return level
}

function validateDefaultCalculationConfigEntry(errors, config, path, context = {}, agentId = "", roleSkillGroupById = new Map(), options = {}) {
    if (!config || typeof config !== "object" || Array.isArray(config)) {
        add(errors, path, "必须是对象。")
        return { legacyGroupById: new Map(), eventIds: new Set() }
    }
    requireEnum(errors, config.mode ?? "custom", CALCULATION_MODE_VALUES, `${path}.mode`)
    if (config.name !== undefined) {
        requireName(errors, config.name, `${path}.name.zhCN`)
    }
    const legacyGroupById = options.allowLegacySkillGroups
        ? validateCalculationSkillGroups(errors, config.skillGroups, `${path}.skillGroups`, context, agentId)
        : new Map()
    const skillGroupById = mergedSkillGroupMap(roleSkillGroupById, legacyGroupById)
    const eventIds = validateCalculationEventList(errors, config.events, `${path}.events`, context, agentId, {
        allowEmpty: true,
        allowSkillGroup: true,
        skillGroupById,
        cinemaLevel: config.cinemaLevel ?? context.cinemaLevel ?? 0,
    })
    if (config.selectedEventId && !eventIds.has(config.selectedEventId)) {
        add(errors, `${path}.selectedEventId`, "必须指向一个已配置事件。")
    }
    if (!eventIds.size && !legacyGroupById.size) {
        add(errors, `${path}.events`, "至少需要一个事件或技能组。")
    }
    return { legacyGroupById, eventIds }
}

function validateDefaultCalculationConfig(errors, config, context = {}, agentId = "", roleSkillGroupById = new Map()) {
    if (config === undefined || config === null) {
        return
    }
    if (typeof config !== "object" || Array.isArray(config)) {
        add(errors, "defaultCalculationConfig", "必须是对象。")
        return
    }
    const seenLevels = new Set()
    const baseCinemaLevel = validateDefaultCalculationCinemaLevel(errors, config.cinemaLevel ?? 0, "defaultCalculationConfig.cinemaLevel", seenLevels)
    if (baseCinemaLevel !== null && baseCinemaLevel !== 0) {
        add(errors, "defaultCalculationConfig.cinemaLevel", "基础默认循环必须是 0 影。")
    }
    const { legacyGroupById } = validateDefaultCalculationConfigEntry(
        errors,
        config,
        "defaultCalculationConfig",
        { ...context, potentialLevel: 0 },
        agentId,
        roleSkillGroupById,
        { allowLegacySkillGroups: true },
    )
    const skillGroupById = mergedSkillGroupMap(roleSkillGroupById, legacyGroupById)
    if (config.variants !== undefined) {
        if (!Array.isArray(config.variants)) {
            add(errors, "defaultCalculationConfig.variants", "必须是数组。")
        } else {
            config.variants.forEach((variant, index) => {
                const path = `defaultCalculationConfig.variants[${index}]`
                if (!variant || typeof variant !== "object" || Array.isArray(variant)) {
                    add(errors, path, "必须是对象。")
                    return
                }
                validateDefaultCalculationCinemaLevel(errors, variant.cinemaLevel, `${path}.cinemaLevel`, seenLevels)
                validateDefaultCalculationConfigEntry(errors, variant, path, { ...context, potentialLevel: 0 }, agentId, skillGroupById)
            })
        }
    }
    if (config.potentialVariants !== undefined) {
        if (!Array.isArray(config.potentialVariants)) {
            add(errors, "defaultCalculationConfig.potentialVariants", "必须是数组。")
        } else {
            const ranges = []
            config.potentialVariants.forEach((variant, index) => {
                const path = `defaultCalculationConfig.potentialVariants[${index}]`
                if (!variant || typeof variant !== "object" || Array.isArray(variant)) {
                    add(errors, path, "必须是对象。")
                    return
                }
                const minPotentialLevel = Number(variant.minPotentialLevel)
                const maxPotentialLevel = Number(variant.maxPotentialLevel ?? minPotentialLevel)
                if (!Number.isInteger(minPotentialLevel) || minPotentialLevel < 1 || minPotentialLevel > 6) {
                    add(errors, `${path}.minPotentialLevel`, "潜能方案起始等级必须是 1 到 6 的整数。")
                }
                if (!Number.isInteger(maxPotentialLevel)
                    || maxPotentialLevel < minPotentialLevel
                    || maxPotentialLevel > Number(context.currentAgent?.potentialVision?.maxLevel ?? 6)) {
                    add(errors, `${path}.maxPotentialLevel`, "潜能方案结束等级必须不小于起始等级且不超过角色最高潜能。")
                }
                for (const range of ranges) {
                    if (minPotentialLevel <= range.max && maxPotentialLevel >= range.min) {
                        add(errors, path, "潜能方案等级范围不能重叠。")
                        break
                    }
                }
                ranges.push({ min: minPotentialLevel, max: maxPotentialLevel })
                if (variant.potentialVariants !== undefined) {
                    add(errors, `${path}.potentialVariants`, "潜能方案不能继续嵌套潜能方案。")
                }
                const variantSeenLevels = new Set()
                const baseVariantCinemaLevel = validateDefaultCalculationCinemaLevel(
                    errors,
                    variant.cinemaLevel ?? 0,
                    `${path}.cinemaLevel`,
                    variantSeenLevels,
                )
                if (baseVariantCinemaLevel !== null && baseVariantCinemaLevel !== 0) {
                    add(errors, `${path}.cinemaLevel`, "潜能方案的基础默认循环必须是 0 影。")
                }
                validateDefaultCalculationConfigEntry(
                    errors,
                    variant,
                    path,
                    { ...context, potentialLevel: minPotentialLevel, cinemaLevel: variant.cinemaLevel ?? 0 },
                    agentId,
                    skillGroupById,
                )
                if (variant.variants !== undefined) {
                    if (!Array.isArray(variant.variants)) {
                        add(errors, `${path}.variants`, "必须是数组。")
                    } else {
                        variant.variants.forEach((cinemaVariant, cinemaIndex) => {
                            const cinemaPath = `${path}.variants[${cinemaIndex}]`
                            if (!cinemaVariant || typeof cinemaVariant !== "object" || Array.isArray(cinemaVariant)) {
                                add(errors, cinemaPath, "必须是对象。")
                                return
                            }
                            validateDefaultCalculationCinemaLevel(
                                errors,
                                cinemaVariant.cinemaLevel,
                                `${cinemaPath}.cinemaLevel`,
                                variantSeenLevels,
                            )
                            validateDefaultCalculationConfigEntry(
                                errors,
                                cinemaVariant,
                                cinemaPath,
                                { ...context, potentialLevel: minPotentialLevel, cinemaLevel: cinemaVariant.cinemaLevel ?? 0 },
                                agentId,
                                skillGroupById,
                            )
                        })
                    }
                }
            })
        }
    }
}

function validateSkillLevelRange(errors, range, path, fallback = null, levelScale = "skill") {
    const source = range ?? fallback
    if (!source) {
        add(errors, path, "等级范围必填。")
        return null
    }
    if (typeof source !== "object" || Array.isArray(source)) {
        add(errors, path, "必须是对象。")
        return null
    }

    if (levelScale === "coreSkill") {
        const levels = Array.isArray(source.levels)
            ? source.levels.map(level => String(level ?? "").trim())
            : []
        if (!levels.length) {
            add(errors, `${path}.levels`, "核心技等级至少需要一项。")
            return null
        }
        const seenLevels = new Set()
        levels.forEach((level, index) => {
            if (!CORE_SKILL_LEVEL_VALUES.has(level)) {
                add(errors, `${path}.levels[${index}]`, "核心技等级必须是 0 或 A-F。")
            } else if (seenLevels.has(level)) {
                add(errors, `${path}.levels[${index}]`, "核心技等级不能重复。")
            }
            seenLevels.add(level)
        })
        const defaultLevel = String(source.default ?? "").trim()
        if (!defaultLevel) {
            add(errors, `${path}.default`, "默认核心技等级必填。")
        } else if (!levels.includes(defaultLevel)) {
            add(errors, `${path}.default`, "默认核心技等级必须在等级列表内。")
        }
        return {
            levels,
            default: defaultLevel || levels.at(-1),
        }
    }

    const min = requireFinite(errors, source.min, `${path}.min`)
    const max = requireFinite(errors, source.max, `${path}.max`)
    const defaultLevel = requireFinite(errors, source.default, `${path}.default`)
    if (![min, max, defaultLevel].every(Number.isFinite)) {
        return null
    }
    if (![min, max, defaultLevel].every(Number.isInteger)) {
        add(errors, path, "等级范围必须使用整数。")
    }
    if (min < 1) {
        add(errors, `${path}.min`, "最低等级必须大于等于 1。")
    }
    if (max < min) {
        add(errors, `${path}.max`, "最高等级不能小于最低等级。")
    }
    if (defaultLevel < min || defaultLevel > max) {
        add(errors, `${path}.default`, "默认等级必须在范围内。")
    }

    return {
        min,
        max,
        default: defaultLevel,
    }
}

function validateSkillValues(errors, row, levelRange, path) {
    if (!Array.isArray(row?.values)) {
        add(errors, `${path}.values`, "必须是数组。")
        return
    }

    const expectedLength = Array.isArray(levelRange?.levels)
        ? levelRange.levels.length
        : levelRange
            ? levelRange.max - levelRange.min + 1
            : NaN
    if (Number.isFinite(expectedLength) && row.values.length !== expectedLength) {
        add(errors, `${path}.values`, `数量必须等于等级范围长度 ${expectedLength}。`)
    }

    row.values.forEach((value, index) => {
        const numericValue = requireFinite(errors, value, `${path}.values[${index}]`)
        if (Number.isFinite(numericValue) && numericValue <= 0 && ["damageMultiplier", "releaseMultiplier", "polarizedDisorderMultiplier"].includes(row.kind ?? "damageMultiplier")) {
            add(errors, `${path}.values[${index}]`, "伤害倍率必须大于 0。")
        }
    })
}

function validateAgentSkill(item, context) {
    const errors = []
    requireId(errors, item)
    requireId(errors, { id: item?.agentId }, "agentId")
    if (item?.name) {
        requireName(errors, item.name, "name.zhCN")
    }

    if (!Array.isArray(item?.categories)) {
        add(errors, "categories", "必须是数组。")
    } else if (!item.categories.length) {
        add(errors, "categories", "至少需要一个技能大类。")
    } else {
        const seenCategories = new Set()
        const skillTypeCategoryOwners = new Map()
        item.categories.forEach((category, categoryIndex) => {
            const categoryPath = `categories[${categoryIndex}]`
            requireId(errors, category, `${categoryPath}.id`)
            if (category?.id) {
                if (seenCategories.has(category.id)) {
                    add(errors, `${categoryPath}.id`, "同一角色技能中不能重复。")
                }
                seenCategories.add(category.id)
            }
            requireName(errors, category?.name, `${categoryPath}.name.zhCN`)
            const levelScale = category?.levelScale ?? "skill"
            requireEnum(errors, levelScale, SKILL_LEVEL_SCALE_VALUES, `${categoryPath}.levelScale`)
            const categoryRange = validateSkillLevelRange(errors, category?.levelRange, `${categoryPath}.levelRange`, null, levelScale)

            if (!Array.isArray(category?.moves)) {
                add(errors, `${categoryPath}.moves`, "必须是数组。")
                return
            }
            if (!category.moves.length) {
                add(errors, `${categoryPath}.moves`, "至少需要一个有倍率的招式。")
            }

            const seenMoves = new Set()
            category.moves.forEach((move, moveIndex) => {
                const movePath = `${categoryPath}.moves[${moveIndex}]`
                requireId(errors, move, `${movePath}.id`)
                if (move?.id) {
                    if (seenMoves.has(move.id)) {
                        add(errors, `${movePath}.id`, "同一技能大类中不能重复。")
                    }
                    seenMoves.add(move.id)
                }
                requireName(errors, move?.name, `${movePath}.name.zhCN`)
                requireEnum(errors, move?.skillType, SKILL_TYPE_VALUES, `${movePath}.skillType`)
                if (move?.requiresStun !== undefined && typeof move.requiresStun !== "boolean") {
                    add(errors, `${movePath}.requiresStun`, "直伤招式的失衡触发条件必须是布尔值。")
                }
                if (move?.minimumCinemaLevel !== undefined) {
                    const rawMinCinema = move.minimumCinemaLevel
                    if (rawMinCinema === null
                        || typeof rawMinCinema === "boolean"
                        || typeof rawMinCinema === "object"
                        || (typeof rawMinCinema === "string" && !rawMinCinema.trim())) {
                        add(errors, `${movePath}.minimumCinemaLevel`, "招式最低影画必须是 0 到 6 之间的整数。")
                    } else {
                        const minCinema = Number(rawMinCinema)
                        if (!Number.isInteger(minCinema) || minCinema < 0 || minCinema > 6) {
                            add(errors, `${movePath}.minimumCinemaLevel`, "招式最低影画必须是 0 到 6 之间的整数。")
                        }
                    }
                }
                if (move?.skillTags !== undefined) {
                    if (!Array.isArray(move.skillTags)) {
                        add(errors, `${movePath}.skillTags`, "必须是数组。")
                    } else {
                        const seenTags = new Set()
                        move.skillTags.forEach((tag, tagIndex) => {
                            requireEnum(errors, tag, SKILL_TAG_VALUES, `${movePath}.skillTags[${tagIndex}]`)
                            if (seenTags.has(tag)) {
                                add(errors, `${movePath}.skillTags[${tagIndex}]`, "同一招式不能重复标签。")
                            }
                            seenTags.add(tag)
                        })
                    }
                }
                if (SKILL_TYPE_VALUES.has(move?.skillType)) {
                    const owner = skillTypeCategoryOwners.get(move.skillType)
                    if (owner && owner.category !== category) {
                        add(errors, `${movePath}.skillType`, `同一角色的${SKILL_TYPE_LABELS[move.skillType] ?? move.skillType}不能拆到多个技能目录。`)
                    } else if (!owner) {
                        skillTypeCategoryOwners.set(move.skillType, { category, categoryPath })
                    }
                }
                if (move?.damageElement) {
                    requireEnum(errors, move.damageElement, DIRECT_DAMAGE_ELEMENT_VALUES, `${movePath}.damageElement`)
                }
                if (move?.damageKind !== undefined && move.damageKind !== "sharp") {
                    add(errors, `${movePath}.damageKind`, "当前独立伤害类型只能是 sharp。")
                }
                const moveRange = move?.levelRange
                    ? validateSkillLevelRange(errors, move.levelRange, `${movePath}.levelRange`, categoryRange, levelScale)
                    : categoryRange

                if (!Array.isArray(move?.rows)) {
                    add(errors, `${movePath}.rows`, "必须是数组。")
                    return
                }
                if (!move.rows.length) {
                    add(errors, `${movePath}.rows`, "至少需要一条倍率。")
                }

                const seenRows = new Set()
                move.rows.forEach((row, rowIndex) => {
                    const rowPath = `${movePath}.rows[${rowIndex}]`
                    requireId(errors, row, `${rowPath}.id`)
                    if (row?.id) {
                        if (seenRows.has(row.id)) {
                            add(errors, `${rowPath}.id`, "同一招式中不能重复。")
                        }
                        seenRows.add(row.id)
                    }
                    requireName(errors, row?.label, `${rowPath}.label.zhCN`)
                    requireEnum(errors, row?.kind ?? "damageMultiplier", SKILL_ROW_KIND_VALUES, `${rowPath}.kind`)
                    if (row?.damageBasis !== undefined && row.damageBasis !== "") {
                        requireEnum(errors, row.damageBasis, SKILL_ROW_DAMAGE_BASIS_VALUES, `${rowPath}.damageBasis`)
                    }
                    if (row?.damageKind !== undefined && row.damageKind !== "sharp") {
                        add(errors, `${rowPath}.damageKind`, "当前独立伤害类型只能是 sharp。")
                    }
                    const rowRange = row?.levelRange
                        ? validateSkillLevelRange(errors, row.levelRange, `${rowPath}.levelRange`, moveRange, levelScale)
                        : moveRange
                    validateSkillValues(errors, { ...row, kind: row?.kind ?? "damageMultiplier" }, rowRange, rowPath)
                    validateEventCountRange(errors, row?.eventCountRange, `${rowPath}.eventCountRange`)
                })
            })
        })
    }

    validateDuplicateId(errors, item?.id, context, "id")
    return errors
}

function validateCinemaBuffs(errors, cinemaBuffs, context = {}) {
    if (cinemaBuffs === undefined || cinemaBuffs === null) {
        return
    }
    if (!Array.isArray(cinemaBuffs)) {
        add(errors, "combatBuffs.cinemaBuffs", "必须是数组。")
        return
    }

    const seenLevels = new Set()
    cinemaBuffs.forEach((buff, index) => {
        const path = `combatBuffs.cinemaBuffs[${index}]`
        const level = Number(buff?.cinemaLevel)
        if (!Number.isInteger(level) || level < 1 || level > 6) {
            add(errors, `${path}.cinemaLevel`, "影画序号必须是 1 到 6 的整数。")
        } else if (seenLevels.has(level)) {
            add(errors, `${path}.cinemaLevel`, "同一角色不能重复录入同一影画。")
        } else {
            seenLevels.add(level)
        }

        requireName(errors, buff?.cinemaName, `${path}.cinemaName.zhCN`)
        if (!hasText(buff?.description)) {
            add(errors, `${path}.description`, "Buff 描述必填。")
        }
        if (buff?.defaultChecked !== undefined && buff.defaultChecked !== false) {
            add(errors, `${path}.defaultChecked`, "影画 Buff 由所选影画等级决定是否生效，不能设为默认启用。")
        }
        if (usesSharedMechanism(buff)) {
            validateLinkedSelfBuff(errors, buff, context, path)
        } else {
            validateEffectSet(errors, buff, path, { requireRule: false, sourceType: "self", context })
        }
    })
}

function validateSharedMechanisms(errors, item, context = {}) {
    const mechanisms = item?.combatBuffs?.sharedMechanisms
    if (mechanisms === undefined || mechanisms === null) return
    if (!Array.isArray(mechanisms)) {
        add(errors, "combatBuffs.sharedMechanisms", "必须是数组。")
        return
    }
    const mechanismById = new Map()
    for (const mechanism of mechanisms) {
        if (mechanism?.id) {
            mechanismById.set(mechanism.id, mechanism)
        }
    }

    mechanisms.forEach((mechanism, index) => {
        const path = `combatBuffs.sharedMechanisms[${index}]`
        if (!mechanism || typeof mechanism !== "object" || Array.isArray(mechanism)) {
            add(errors, path, "共享机制必须是对象。")
            return
        }
        const mechanismId = mechanism.id
        requireId(errors, mechanism, `${path}.id`)
        if (mechanismId) {
            if (mechanisms.filter(entry => entry?.id === mechanismId).length > 1) {
                add(errors, `${path}.id`, "同一角色的共享机制 ID 不能重复。")
            }
        }
        requireName(errors, mechanism.name, `${path}.name.zhCN`)

        const scaling = mechanism.skillScaling
        const scalingParameterNames = []
        if (scaling !== undefined) {
            if (!scaling || typeof scaling !== "object" || Array.isArray(scaling)) {
                add(errors, `${path}.skillScaling`, "技能成长必须是对象。")
            } else {
                if (typeof scaling.categoryId !== "string" || !scaling.categoryId.trim()) {
                    add(errors, `${path}.skillScaling.categoryId`, "技能成长必须指定技能类别 ID。")
                }
                const parameters = scaling.parameters
                if (!parameters || typeof parameters !== "object" || Array.isArray(parameters) || !Object.keys(parameters).length) {
                    add(errors, `${path}.skillScaling.parameters`, "技能成长参数必须是非空对象。")
                } else {
                    for (const [name, values] of Object.entries(parameters)) {
                        const paramPath = `${path}.skillScaling.parameters.${name}`
                        if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(name) || name === "x") {
                            add(errors, paramPath, "成长参数名必须是有效标识符且不能使用 x。")
                            continue
                        }
                        scalingParameterNames.push(name)
                        if (!Array.isArray(values) || values.length !== SHARED_MECHANISM_SKILL_LEVEL_COUNT
                            || !values.every(value => Number.isFinite(value))) {
                            add(errors, paramPath, `必须填写 1–${SHARED_MECHANISM_SKILL_LEVEL_COUNT} 级共 ${SHARED_MECHANISM_SKILL_LEVEL_COUNT} 个有限数值。`)
                        }
                    }
                }
            }
        }

        const rules = Array.isArray(mechanism.effects) ? mechanism.effects : []
        const ruleIds = new Set()
        rules.forEach((rule, ruleIndex) => {
            const rulePath = `${path}.effects[${ruleIndex}]`
            const ruleId = String(rule?.id ?? "").trim()
            if (!ruleId) add(errors, `${rulePath}.id`, "共享机制规则必须填写模板 ID。")
            else if (ruleIds.has(ruleId)) add(errors, `${rulePath}.id`, "共享机制内的规则模板 ID 不能重复。")
            ruleIds.add(ruleId)

            const parameterSources = rule?.formula?.parameterSources
            if (parameterSources !== undefined) {
                if (rule?.type !== "formula" || !parameterSources || typeof parameterSources !== "object" || Array.isArray(parameterSources)) {
                    add(errors, `${rulePath}.formula.parameterSources`, "公式参数来源必须是非空对象且仅用于公式规则。")
                } else {
                    for (const [paramName, source] of Object.entries(parameterSources)) {
                        if (source?.kind !== "corePassiveScaling") {
                            add(errors, `${rulePath}.formula.parameterSources.${paramName}`, "共享机制参数来源仅支持 corePassiveScaling；技能成长请统一写在 skillScaling.parameters。")
                        } else if (scalingParameterNames.includes(paramName)) {
                            add(errors, `${rulePath}.formula.parameterSources.${paramName}`, "同一参数不能同时绑定 skillScaling 与 corePassiveScaling。")
                        }
                    }
                }
            }

            if (rule?.valueSource) {
                if (rule.valueSource.kind !== "corePassiveScaling" || rule.type !== "fixed") {
                    add(errors, `${rulePath}.valueSource`, "共享机制固定规则 valueSource 仅支持 corePassiveScaling；技能成长请使用 skillScalingField。")
                }
                if (rule?.skillScalingField !== undefined) {
                    add(errors, `${rulePath}.valueSource`, "同一固定规则不能同时使用 valueSource 与 skillScalingField。")
                }
            }

            if (rule?.skillScalingField !== undefined) {
                const field = typeof rule.skillScalingField === "string" ? rule.skillScalingField.trim() : ""
                const values = field ? scaling.parameters?.[field] : undefined
                if (rule.type !== "fixed") {
                    add(errors, `${rulePath}.skillScalingField`, "skillScalingField 仅支持固定值规则。")
                }
                if (!field || !Array.isArray(values) || values.length !== SHARED_MECHANISM_SKILL_LEVEL_COUNT) {
                    add(errors, `${rulePath}.skillScalingField`, "skillScalingField 必须指向 skillScaling.parameters 中完整的 16 级成长参数。")
                } else if (Number.isFinite(rule.value) && Number(rule.value) !== Number(values[11])) {
                    add(errors, `${rulePath}.value`, "固定规则 12 级基础值必须与 skillScaling.parameters 的 12 级数值一致。")
                }
            }
            if (rule?.teamValue !== undefined) {
                if (rule.type !== "fixed") add(errors, `${rulePath}.teamValue`, "teamValue 仅支持固定值规则。")
                requireFinite(errors, rule.teamValue, `${rulePath}.teamValue`)
            }
            if (rule?.selfOnly !== undefined && typeof rule.selfOnly !== "boolean") {
                add(errors, `${rulePath}.selfOnly`, "selfOnly 必须是布尔值。")
            }
            if (rule?.selfOnly === true && rule?.teamValue !== undefined) {
                add(errors, `${rulePath}.teamValue`, "仅主控生效的规则不能配置队友数值 teamValue。")
            }
        })
        for (const name of scalingParameterNames) {
            const formulaRules = rules.filter(rule => rule?.type === "formula"
                && Object.prototype.hasOwnProperty.call(rule.formula?.parameters ?? {}, name))
            const fixedRules = rules.filter(rule => rule?.type === "fixed" && rule.skillScalingField === name)
            if (!formulaRules.length && !fixedRules.length) {
                add(errors, `${path}.skillScaling.parameters.${name}`, "成长参数未被任何公式参数或固定规则 skillScalingField 声明。")
            }
            for (const rule of formulaRules) {
                if (Array.isArray(scaling.parameters[name])
                    && Number(rule.formula.parameters[name]) !== Number(scaling.parameters[name][11])) {
                    add(errors, `${path}.skillScaling.parameters.${name}`, "公式初始参数值必须与技能成长表 12 级数值一致。")
                }
            }
        }

        const mechanismModifiers = Array.isArray(mechanism.buffModifiers) ? mechanism.buffModifiers : []
        validateEffectSet(errors, { scope: "inCombat", effects: rules, buffModifiers: [] }, path, {
            sharedTemplate: true,
            requireRule: !(rules.length || mechanismModifiers.length),
            sourceType: "self",
            context: {
                ...context,
                agent: item,
                allowCorePassiveScalingSource: true,
                allowPotentialVisionScalingSource: false,
            },
        })

        if (mechanism.buffModifiers !== undefined && !Array.isArray(mechanism.buffModifiers)) {
            add(errors, `${path}.buffModifiers`, "必须是数组。")
        }
        const seenModifierIds = new Set()
        mechanismModifiers.forEach((modifier, modIndex) => {
            const modPath = `${path}.buffModifiers[${modIndex}]`
            const modifierId = String(modifier?.id ?? "").trim()
            if (!modifierId) add(errors, `${modPath}.id`, "共享机制修饰器必须填写模板 ID。")
            else if (seenModifierIds.has(modifierId)) add(errors, `${modPath}.id`, "共享机制内的修饰器模板 ID 不能重复。")
            seenModifierIds.add(modifierId)
            const targetMechanismId = String(modifier?.targetMechanismId ?? "").trim()
            const targetMechanism = mechanismById.get(targetMechanismId)
            validateBuffModifier(errors, {
                ...modifier,
                targetBuffIds: targetMechanismId ? [`mechanism:${targetMechanismId}`] : [],
            }, modPath, "inCombat", context, "self")
            for (const key of ["legacyEffectId", "legacyTeamEffectId"]) {
                if (modifier?.[key] !== undefined && (typeof modifier[key] !== "string" || !modifier[key].trim())) {
                    add(errors, `${modPath}.${key}`, "旧效果 ID 必须是非空字符串。")
                }
            }
            if (!targetMechanismId || !targetMechanism) {
                add(errors, `${modPath}.targetMechanismId`, "修饰器引用的目标共享机制不存在。")
                return
            }
            const targetRules = Array.isArray(targetMechanism.effects) ? targetMechanism.effects : []
            const targetRuleIds = new Set(targetRules.map(rule => rule?.id))
            for (const effectId of Array.isArray(modifier?.targetEffectIds) ? modifier.targetEffectIds : []) {
                const targetRule = targetRules.find(rule => rule?.id === effectId)
                if (!targetRuleIds.has(effectId) || !targetRule) {
                    add(errors, `${modPath}.targetEffectIds`, `目标共享机制中不存在效果模板 ID：${effectId}。`)
                    continue
                }
                if (modifier?.operation === ADD_FORMULA_PARAMETERS_OPERATION) {
                    if (targetRule.type !== "formula") {
                        add(errors, `${modPath}.targetEffectIds`, "addFormulaParameters 只能修饰公式规则。")
                    }
                    const parameterNames = new Set(Object.keys(targetRule.formula?.parameters ?? {}))
                    for (const paramName of Object.keys(modifier.parameterDeltas ?? {})) {
                        if (!parameterNames.has(paramName)) {
                            add(errors, `${modPath}.parameterDeltas.${paramName}`, `目标公式不存在参数：${paramName}。`)
                        }
                    }
                } else if (modifier?.operation === FOLLOW_BUFF_COVERAGE_OPERATION
                    && targetRule.coverage === undefined && targetMechanism.coverage === undefined) {
                    add(errors, `${modPath}.targetEffectIds`, `followBuffCoverage 的目标规则未配置覆盖率：${effectId}。`)
                } else if (modifier?.operation === SCALE_FORMULA_PARAMETER_BY_COVERAGE_OPERATION) {
                    if ((targetRule.type ?? "fixed") !== "formula") {
                        add(errors, `${modPath}.targetEffectIds`, `scaleFormulaParameterByCoverage 只能修饰公式（formula）规则：${effectId}。`)
                    } else if (!Object.prototype.hasOwnProperty.call(targetRule.formula?.parameters ?? {}, String(modifier.parameter ?? "").trim())) {
                        add(errors, `${modPath}.parameter`, `目标公式不存在参数：${modifier.parameter}。`)
                    }
                }
            }
            if (modifier?.operation === SCALE_FORMULA_PARAMETER_BY_COVERAGE_OPERATION) {
                if (modifier.sourceBuffId !== undefined && String(modifier.sourceBuffId ?? "").trim()) {
                    add(errors, `${modPath}.sourceBuffId`, "共享机制模板中的 scaleFormulaParameterByCoverage 暂不支持跨 Buff sourceBuffId，请省略以读取本机制模板规则。")
                }
                const sourceTemplateRule = rules.find(rule => rule?.id === String(modifier?.sourceEffectId ?? "").trim())
                if (!sourceTemplateRule) {
                    add(errors, `${modPath}.sourceEffectId`, `共享机制中不存在来源规则模板：${modifier.sourceEffectId}。`)
                } else if (!hasValidSourceCoverageConfig(sourceTemplateRule, mechanism)) {
                    add(errors, `${modPath}.sourceEffectId`, "来源规则模板覆盖率声明不合法，无法作为参数缩放依据。")
                }
            }
            if (mechanismModifiers.length && modifier.targetMechanismId) {
                const allSelfConsumers = listSelfMechanismConsumers(item)
                const ownSelfCount = allSelfConsumers.filter(entry => entry.buff.mechanismRef.mechanismId === mechanism.id).length
                const targetSelfCount = allSelfConsumers.filter(entry => entry.buff.mechanismRef.mechanismId === targetMechanismId).length
                if (ownSelfCount > 0 && targetSelfCount === 0) {
                    add(errors, `${modPath}.targetMechanismId`, "修饰目标共享机制在主控侧缺少对应的链接 Buff。")
                }
            }
        })

        const selfConsumers = listSelfMechanismConsumers(item)
            .filter(entry => entry.buff.mechanismRef.mechanismId === mechanism.id)
        if (selfConsumers.length > 1) {
            add(errors, `${path}.id`, "同一共享机制在同一角色自身 Buff（核心、额外能力、影画、技能）中只能链接一次。")
        }
    })
}

function validateLinkedSelfBuff(errors, buff, context, path) {
    const agent = context?.agent ?? {}
    if (buff.mechanismRef.agentId !== undefined
        && String(buff.mechanismRef.agentId).trim() !== String(agent.id ?? "")) {
        add(errors, `${path}.mechanismRef.agentId`, "自身 Buff 的共享机制不能指向其他角色。")
    }
    const mechanism = findSharedMechanism(agent, buff.mechanismRef.mechanismId)
    if (!mechanism) {
        add(errors, `${path}.mechanismRef.mechanismId`, "引用的共享机制不存在于 combatBuffs.sharedMechanisms。")
        return
    }
    for (const issue of inspectMechanismConsumerBindings(mechanism, buff)) {
        add(errors, `${path}.effectIds`, issue)
    }
    const allSelfConsumers = listSelfMechanismConsumers(agent)
    const resolveConsumer = targetMechanismId => {
        const targets = allSelfConsumers.filter(entry => entry.buff.mechanismRef.mechanismId === targetMechanismId)
        return targets.length === 1 ? { buffId: targets[0].buffId, effectIds: targets[0].buff.effectIds ?? {} } : null
    }
    let projected
    try {
        projected = projectSelfMechanismBuff(agent, buff, mechanism, resolveConsumer)
    } catch (error) {
        add(errors, `${path}.mechanismRef`, error?.message ?? "共享机制投影失败。")
        return
    }
    const projectionContext = {
        ...context,
        agent,
        allowCorePassiveScalingSource: true,
        allowPotentialVisionScalingSource: false,
    }
    validateEffectSet(errors, projected, path, { requireRule: true, sourceType: "self", context: projectionContext })
    if (Array.isArray(buff.effects) && buff.effects.length > 0) {
        validateEffectSet(errors, buff, path, { requireRule: true, sourceType: "self", context: projectionContext })
        if (JSON.stringify(buff.effects) !== JSON.stringify(projected.effects)) {
            add(errors, `${path}.effects`, "引用共享机制后不在 Buff 内单独维护派生规则，请修改 combatBuffs.sharedMechanisms。")
        }
    }
    if (Array.isArray(buff.buffModifiers) && buff.buffModifiers.length > 0
        && JSON.stringify(buff.buffModifiers) !== JSON.stringify(projected.buffModifiers)) {
        add(errors, `${path}.buffModifiers`, "引用共享机制后不在 Buff 内单独维护派生修饰器，请修改 combatBuffs.sharedMechanisms。")
    }
}

function validateSkillBuffs(errors, skillBuffs, context = {}, agentId = "") {
    if (skillBuffs === undefined || skillBuffs === null) {
        return
    }
    if (!Array.isArray(skillBuffs)) {
        add(errors, "combatBuffs.skillBuffs", "必须是数组。")
        return
    }

    const seenIds = new Set()
    skillBuffs.forEach((buff, index) => {
        const path = `combatBuffs.skillBuffs[${index}]`
        const id = String(buff?.id ?? "").trim()
        requireId(errors, buff, `${path}.id`)
        if (id) {
            if (seenIds.has(id)) {
                add(errors, `${path}.id`, "同一角色的技能来源 Buff ID 不能重复。")
            }
            seenIds.add(id)
        }

        requireName(errors, buff?.name, `${path}.name.zhCN`)
        if (!hasText(buff?.description)) {
            add(errors, `${path}.description`, "Buff 描述必填。")
        }
        if (buff?.defaultChecked !== undefined && typeof buff.defaultChecked !== "boolean") {
            add(errors, `${path}.defaultChecked`, "默认启用状态必须是布尔值。")
        }
        const sourceRef = buff?.sourceSkillRef
        const hasSourceRef = sourceRef && typeof sourceRef === "object" && !Array.isArray(sourceRef)
            && ["agentSkillId", "categoryId", "moveId", "rowId"].some(key => String(sourceRef[key] ?? "").trim())
        // 非技能来源（如异常效果）：不绑定技能目录，用来源标签显示。
        if (hasSourceRef || !hasText(buff?.source)) {
            validateSkillBuffSourceRef(errors, sourceRef, `${path}.sourceSkillRef`, context, agentId)
        }
        if (usesSharedMechanism(buff)) {
            validateLinkedSelfBuff(errors, buff, context, path)
        } else {
            validateEffectSet(errors, buff, path, { requireRule: true, sourceType: "self", context })
        }
    })
}

function validateAnomalyReleaseProfiles(errors, profiles, context = {}, agentId = "") {
    if (profiles === undefined || profiles === null) return
    if (!Array.isArray(profiles)) {
        add(errors, "anomalyReleaseProfiles", "必须是数组。")
        return
    }
    const ids = new Set()
    let defaultCount = 0
    profiles.forEach((profile, index) => {
        const path = `anomalyReleaseProfiles[${index}]`
        const id = String(profile?.id ?? "")
        if (ids.has(id)) add(errors, `${path}.id`, "同一角色的异放倍率方案 ID 不能重复。")
        ids.add(id)
        if (profile?.minCinemaLevel !== undefined && profile?.minimumCinemaLevel !== undefined
            && profile.minCinemaLevel !== profile.minimumCinemaLevel) {
            add(errors, `${path}.minimumCinemaLevel`, "minimumCinemaLevel 与旧字段 minCinemaLevel 冲突，请统一最低影画。")
        }
        for (const field of ["minimumCinemaLevel", "minCinemaLevel"]) {
            if (profile?.[field] === undefined) continue
            if (profile[field] === null || typeof profile[field] === "boolean"
                || (typeof profile[field] === "string" && !profile[field].trim())) {
                add(errors, `${path}.${field}`, "最低影画必须是 0 到 6 的整数。")
                continue
            }
            const level = requireFinite(errors, profile[field], `${path}.${field}`)
            if (Number.isFinite(level) && (!Number.isInteger(level) || level < 0 || level > 6)) {
                add(errors, `${path}.${field}`, "最低影画必须是 0 到 6 的整数。")
            }
        }
        if (profile?.releaseSkillRef !== undefined) {
            validateReleaseSkillRef(errors, profile.releaseSkillRef, `${path}.releaseSkillRef`, context, agentId)
        }
        if (profile?.default === true) defaultCount += 1
        for (const message of validateAnomalyReleaseProfile(profile)) {
            add(errors, path, message)
        }
    })
    if (defaultCount > 1) {
        add(errors, "anomalyReleaseProfiles", "最多只能有一个默认异放倍率方案。")
    }
}

function validatePotentialVision(errors, potentialVision) {
    if (potentialVision === undefined || potentialVision === null) {
        return
    }
    if (typeof potentialVision !== "object" || Array.isArray(potentialVision)) {
        add(errors, "potentialVision", "必须是对象。")
        return
    }
    requireName(errors, potentialVision.name, "potentialVision.name.zhCN")
    const maxLevel = requireFinite(errors, potentialVision.maxLevel, "potentialVision.maxLevel")
    if (!Number.isInteger(maxLevel) || maxLevel < 1 || maxLevel > 6) {
        add(errors, "potentialVision.maxLevel", "最高潜能等级必须是 1 到 6 的整数。")
    }
    const defaultLevel = requireFinite(errors, potentialVision.defaultLevel, "potentialVision.defaultLevel")
    if (!Number.isInteger(defaultLevel) || defaultLevel < 0 || (Number.isFinite(maxLevel) && defaultLevel > maxLevel)) {
        add(errors, "potentialVision.defaultLevel", "默认潜能等级必须位于 P0 到最高潜能等级之间。")
    }
    const unlockLevel = requireFinite(errors, potentialVision.mechanicUnlockLevel, "potentialVision.mechanicUnlockLevel")
    if (!Number.isInteger(unlockLevel) || unlockLevel < 1 || (Number.isFinite(maxLevel) && unlockLevel > maxLevel)) {
        add(errors, "potentialVision.mechanicUnlockLevel", "机制解锁等级必须位于 P1 到最高潜能等级之间。")
    }

    const scaling = potentialVision.scaling
    if (!scaling || typeof scaling !== "object" || Array.isArray(scaling)) {
        add(errors, "potentialVision.scaling", "潜能数值成长必须是对象。")
        return
    }
    requireName(errors, scaling.name, "potentialVision.scaling.name.zhCN")
    if (!Array.isArray(scaling.levels)) {
        add(errors, "potentialVision.scaling.levels", "必须是数组。")
        return
    }
    const expectedLength = Number.isInteger(maxLevel) ? maxLevel + 1 : 0
    if (expectedLength && scaling.levels.length !== expectedLength) {
        add(errors, "potentialVision.scaling.levels", `必须完整包含 P0 到 P${maxLevel}。`)
    }
    scaling.levels.forEach((level, index) => {
        const path = `potentialVision.scaling.levels[${index}]`
        if (!level || typeof level !== "object" || Array.isArray(level)) {
            add(errors, path, "必须是对象。")
            return
        }
        if (Number(level.level) !== index) {
            add(errors, `${path}.level`, "潜能等级必须从 P0 连续排列。")
        }
        const numericFields = Object.entries(level).filter(([key]) => key !== "level")
        if (!numericFields.length) {
            add(errors, path, "每个潜能档位至少需要一个数值字段。")
        }
        numericFields.forEach(([key, value]) => requireFinite(errors, value, `${path}.${key}`))
    })
}

function validateAgent(item, context) {
    const errors = []
    requireId(errors, item)
    requireName(errors, item?.name, "name.zhCN")
    requireEnum(errors, item?.rarity, RARITY_VALUES, "rarity")
    requireEnum(errors, item?.attribute, ATTRIBUTE_VALUES, "attribute")
    requireEnum(errors, item?.specialty, SPECIALTY_VALUES, "specialty")
    if (item?.damageElement) {
        requireEnum(errors, item.damageElement, DIRECT_DAMAGE_ELEMENT_VALUES, "damageElement")
    } else if (item?.attribute && !DAMAGE_ELEMENT_VALUES.has(item.attribute)) {
        add(errors, "damageElement", "特殊显示属性必须填写真实伤害结算属性。")
    }
    validateOptionalSources(errors, item, item?.images?.portrait ?? item?.images?.icon)
    if (item?.defaultTeammates !== undefined) {
        if (!Array.isArray(item.defaultTeammates) || item.defaultTeammates.length > 2) {
            add(errors, "defaultTeammates", "默认队友必须是最多两项的数组。")
        } else {
            const seen = new Set([item.id])
            const teammates = context.combatBuffs?.teammates ?? context.teammateCombatBuffGroups ?? []
            item.defaultTeammates.forEach((slot, index) => {
                const path = `defaultTeammates[${index}]`
                const id = slot?.teammateId
                requireId(errors, { id }, `${path}.teammateId`)
                if (seen.has(id)) add(errors, `${path}.teammateId`, "默认队友不能重复或选择自身。")
                seen.add(id)
                if (teammates.length && !teammates.some(teammate => teammate.id === id)) {
                    add(errors, `${path}.teammateId`, "队友 Buff 目录中不存在此角色。")
                }
                if (!isDefaultCalculationCinemaLevel(slot?.cinemaLevel)) {
                    add(errors, `${path}.cinemaLevel`, "队友影画必须是 0 到 6 的整数。")
                }
            })
        }
    }

    for (const stat of AGENT_LEVEL_STATS) {
        const value = requireFinite(errors, item?.level60?.[stat], `level60.${stat}`)
        if (!Number.isFinite(value)) {
            continue
        }
        const mustBePositive = ["hpBase", "atkBase", "defBase", "energyRegen"].includes(stat)
        if (mustBePositive ? value <= 0 : value < 0) {
            add(errors, `level60.${stat}`, mustBePositive ? "必须大于 0。" : "不能小于 0。")
        }
    }

    if (item?.level60?.lacerationDmg !== undefined) {
        validateNonNegativeNumber(errors, item.level60.lacerationDmg, "level60.lacerationDmg", "锐暴伤害")
    } else if (item?.specialty === "armorer") {
        add(errors, "level60.lacerationDmg", "锋御角色必须填写基础锐暴伤害。")
    }
    if (item?.sharpProfile !== undefined) {
        const profile = item.sharpProfile
        if (!profile || typeof profile !== "object" || Array.isArray(profile)) {
            add(errors, "sharpProfile", "锋御伤害档案必须是对象。")
        } else {
            requireId(errors, { id: profile.id }, "sharpProfile.id")
            if (profile.basisStat !== "def") add(errors, "sharpProfile.basisStat", "当前锋御档案必须使用防御力。")
            for (const [key, label] of [["baseLacerationDmgPct", "基础锐暴伤害"], ["critRateCapPct", "暴击上限"], ["initialCritDmgToCritRateRatio", "初始暴伤转化比例"]]) {
                const value = requireFinite(errors, profile[key], `sharpProfile.${key}`)
                if (Number.isFinite(value) && value < 0) add(errors, `sharpProfile.${key}`, `${label}不能小于 0。`)
            }
            if (profile.ember !== undefined) {
                const ember = profile.ember
                if (!ember || typeof ember !== "object" || Array.isArray(ember)) {
                    add(errors, "sharpProfile.ember", "烬痕结算档案必须是对象。")
                } else {
                    for (const [key, label] of [["primaryMoves", "主积攒招式列表"], ["releaseMoves", "结算招式列表"]]) {
                        if (!Array.isArray(ember[key]) || !ember[key].length || ember[key].some(id => !String(id ?? "").trim())) {
                            add(errors, `sharpProfile.ember.${key}`, `${label}必须是非空招式 ID 数组。`)
                        }
                    }
                    for (const [key, label] of [["maimRow", "毁伤倍率行"], ["spearMove", "投枪招式"], ["ultimateReleaseMove", "终结技结算招式"]]) {
                        if (!String(ember[key] ?? "").trim()) {
                            add(errors, `sharpProfile.ember.${key}`, `${label}必填。`)
                        }
                    }
                    const ownSkillEntry = (context.agentSkills ?? []).find(entry => entry?.agentId === item?.id || entry?.id === item?.id)
                    if (ownSkillEntry) {
                        const ownMoves = (ownSkillEntry.categories ?? []).flatMap(category => category?.moves ?? [])
                        const ownMoveIds = new Set(ownMoves.map(move => String(move?.id ?? "").trim()).filter(Boolean))
                        const ownRowIds = new Set(ownMoves.flatMap(move => (move?.rows ?? []).map(row => String(row?.id ?? "").trim())).filter(Boolean))
                        for (const [key, label] of [["primaryMoves", "主积攒招式列表"], ["releaseMoves", "结算招式列表"]]) {
                            if (Array.isArray(ember[key])) {
                                ember[key].forEach((moveId, idx) => {
                                    const normalized = String(moveId ?? "").trim()
                                    if (normalized && !ownMoveIds.has(normalized)) {
                                        add(errors, `sharpProfile.ember.${key}[${idx}]`, `${label}中的招式 ${normalized} 不存在于当前角色技能表。`)
                                    }
                                })
                            }
                        }
                        for (const [key, label] of [["spearMove", "投枪招式"], ["ultimateReleaseMove", "终结技结算招式"]]) {
                            const normalized = String(ember[key] ?? "").trim()
                            if (normalized && !ownMoveIds.has(normalized)) {
                                add(errors, `sharpProfile.ember.${key}`, `${label} ${normalized} 不存在于当前角色技能表。`)
                            }
                        }
                        const normalizedMaimRow = String(ember.maimRow ?? "").trim()
                        if (normalizedMaimRow && !ownRowIds.has(normalizedMaimRow)) {
                            add(errors, "sharpProfile.ember.maimRow", `毁伤倍率行 ${normalizedMaimRow} 不存在于当前角色技能表。`)
                        }
                    }
                    for (const [key, label] of [
                        ["primaryPct", "主招式积攒比例"],
                        ["maimPct", "毁伤积攒比例"],
                        ["cinema2OtherPct", "2影其余招式积攒比例"],
                        ["cinema2BuildupBonusPct", "2影积攒量提升"],
                        ["cinema4FirstReleaseBonusPct", "4影首次结算额外提升"],
                        ["cinema6UltimateRepeatPct", "6影追加烬灭比例"],
                    ]) {
                        const value = requireFinite(errors, ember[key], `sharpProfile.ember.${key}`)
                        if (Number.isFinite(value) && value < 0) add(errors, `sharpProfile.ember.${key}`, `${label}不能小于 0。`)
                    }
                }
            }
        }
    } else if (item?.specialty === "armorer") {
        add(errors, "sharpProfile", "锋御角色必须填写伤害档案。")
    }

    if (usesSharedMechanism(item?.combatBuffs?.corePassive)) {
        validateLinkedSelfBuff(errors, item.combatBuffs.corePassive, { ...context, agent: item }, "combatBuffs.corePassive")
    } else {
        validateEffectSet(errors, item?.combatBuffs?.corePassive, "combatBuffs.corePassive", {
            sourceType: "self",
            ownerBuffId: item?.id ? `agent:${item.id}.corePassive` : undefined,
            context: { ...context, agent: item, allowCorePassiveScalingSource: true, allowPotentialVisionScalingSource: true },
        })
    }
    validatePotentialVision(errors, item?.potentialVision)
    if (usesSharedMechanism(item?.combatBuffs?.additionalAbility)) {
        validateLinkedSelfBuff(errors, item.combatBuffs.additionalAbility, { ...context, agent: item }, "combatBuffs.additionalAbility")
    } else {
        validateEffectSet(errors, item?.combatBuffs?.additionalAbility, "combatBuffs.additionalAbility", {
            sourceType: "self",
            ownerBuffId: item?.id ? `agent:${item.id}.additionalAbility` : undefined,
            context: { ...context, agent: item, allowPotentialVisionScalingSource: true },
        })
    }
    validateSharedMechanisms(errors, item, context)
    validateSkillBuffs(errors, item?.combatBuffs?.skillBuffs, {
        ...context, agent: item, allowCorePassiveScalingSource: true,
    }, item?.id)
    validateCinemaBuffs(errors, item?.combatBuffs?.cinemaBuffs, { ...context, agent: item })
    validateCrossBuffAgentStackGroups(errors, item?.combatBuffs)
    validateAnomalyReleaseProfiles(errors, item?.anomalyReleaseProfiles, context, item?.id)
    validatePreferredDriveDiscs(errors, item?.preferredDriveDiscs, { ...context, agent: item })
    validateImportantSubStats(errors, item?.importantSubStats)
    validateImportantPanelStats(errors, item?.importantPanelStats)
    const agentContext = { ...context, currentAgent: item }
    const roleSkillGroupById = validateCalculationSkillGroups(errors, item?.skillGroups, "skillGroups", agentContext, item?.id)
    validateDefaultCalculationConfig(errors, item?.defaultCalculationConfig, agentContext, item?.id, roleSkillGroupById)

    if (item?.coreSkill) {
        if (typeof item.coreSkill !== "object" || Array.isArray(item.coreSkill)) {
            add(errors, "coreSkill", "必须是 JSON 对象。")
        } else if (item.coreSkill.levels !== undefined && !Array.isArray(item.coreSkill.levels)) {
            add(errors, "coreSkill.levels", "必须是数组。")
        } else if (Array.isArray(item.coreSkill.levels)) {
            item.coreSkill.levels.forEach((levelEntry, levelIndex) => {
                if (!Array.isArray(levelEntry?.stats)) return
                levelEntry.stats.forEach((statRule, statIndex) => {
                    const statPath = `coreSkill.levels[${levelIndex}].stats[${statIndex}]`
                    const statName = String(statRule?.stat ?? "")
                    const hasNumericValue = typeof statRule?.value === "number" && Number.isFinite(statRule.value)
                    if (!hasNumericValue) {
                        add(errors, `${statPath}.value`, "核心技属性强化数值必须是有限数字。")
                        return
                    }
                    if (statName === "energyRegenBase") {
                        if (statRule?.mode !== "flat") {
                            add(errors, `${statPath}.mode`, "基础回能核心技节点必须使用固定值模式（flat），不可使用百分比模式。")
                        }
                        if (statRule?.target !== undefined && statRule.target !== "base") {
                            add(errors, `${statPath}.target`, "基础回能核心技节点目标必须为 base。")
                        }
                        if (statRule.value < 0) {
                            add(errors, `${statPath}.value`, "基础回能核心技节点数值必须为非负数。")
                        }
                    } else if (statName === "energyRegen") {
                        if (statRule.value < 0) {
                            add(errors, `${statPath}.value`, "能量自动回复核心技节点数值必须为非负数。")
                        }
                    }
                })
            })
        }
        const scaling = item.coreSkill.corePassiveScaling
        if (scaling?.levels !== undefined) {
            if (!Array.isArray(scaling.levels)) {
                add(errors, "coreSkill.corePassiveScaling.levels", "必须是数组。")
            } else if (scaling.levels.length !== (item.coreSkill.levels?.length ?? 0) + 1) {
                add(errors, "coreSkill.corePassiveScaling.levels", "核心被动成长必须包含基础档和每个核心技节点档。")
            }
        }
    }

    validateDuplicateId(errors, item?.id, context, "id")
    return errors
}

function validateWEngine(item, context) {
    const errors = []
    requireId(errors, item)
    requireName(errors, item?.name, "name.zhCN")
    requireEnum(errors, item?.rarity, RARITY_VALUES, "rarity")
    requireEnum(errors, item?.specialty, SPECIALTY_VALUES, "specialty")
    if (item?.attribute) {
        requireEnum(errors, item.attribute, ATTRIBUTE_VALUES, "attribute")
    }
    if (item?.effect?.requirement?.specialty) {
        requireEnum(errors, item.effect.requirement.specialty, SPECIALTY_VALUES, "effect.requirement.specialty")
        if (item?.specialty && item.effect.requirement.specialty !== item.specialty) {
            add(errors, "effect.requirement.specialty", "必须与音擎适配特性一致；跨职业佩戴只提供基础攻击力和高级属性，不触发音擎被动。")
        }
    }
    if (item?.effect?.requirement?.attribute) {
        requireEnum(errors, item.effect.requirement.attribute, ATTRIBUTE_VALUES, "effect.requirement.attribute")
    }
    validateOptionalSources(errors, item, item?.images?.icon ?? item?.images?.portrait)

    const hasAtkBase = item?.level60?.atkBase !== undefined
        && item?.level60?.atkBase !== null
        && item?.level60?.atkBase !== ""
    const hasDefBase = item?.level60?.defBase !== undefined
        && item?.level60?.defBase !== null
        && item?.level60?.defBase !== ""
    if (hasAtkBase === hasDefBase) {
        add(errors, "level60", "音擎必须且只能提供一个正的基础攻击力或基础防御力。")
    } else {
        const baseKey = hasDefBase ? "defBase" : "atkBase"
        const baseValue = requireFinite(errors, item?.level60?.[baseKey], `level60.${baseKey}`)
        if (Number.isFinite(baseValue) && baseValue <= 0) {
            add(errors, `level60.${baseKey}`, "必须大于 0。")
        }
    }

    if (!item?.level60?.advancedStat) {
        add(errors, "level60.advancedStat", "高级属性必填。")
    } else {
        validateEffectRule(errors, { type: "fixed", ...item.level60.advancedStat }, "level60.advancedStat")
    }

    requireName(errors, item?.effect?.name, "effect.name.zhCN")
    requireName(errors, item?.effect?.description, "effect.description.zhCN")
    const selfBuff = item?.effect?.selfBuff ?? item?.effect?.buff
    const teamBuff = item?.effect?.teamBuff
    validateEffectSet(errors, selfBuff, "effect.selfBuff", {
        sourceType: "wEngine",
        context: { ...context, modification: item?.modification ?? { minLevel: 1, maxLevel: 5 } },
    })
    validateEffectSet(errors, teamBuff, "effect.teamBuff", {
        sourceType: "wEngineTeam",
        context: { ...context, modification: item?.modification ?? { minLevel: 1, maxLevel: 5 } },
    })
    validateDuplicateId(errors, item?.id, context, "id")
    return errors
}

function hasEffectText(effect) {
    return hasText(effect?.effectText) || hasText(effect?.effectText?.zhCN)
}

function validateDriveDiscSet(item, context) {
    const errors = []
    requireId(errors, item)
    requireName(errors, item?.name, "name.zhCN")
    validateOptionalSources(errors, item, item?.images?.icon)

    if (item?.twoPiece) {
        validateEffectSet(errors, item.twoPiece, "twoPiece", { requireRule: true, sourceType: "driveDisc2pc", context })
    }

    if (item?.fourPiece) {
        const selfBuff = item.fourPiece.selfBuff ?? (
            hasRulesOrModifiers(item.fourPiece) ? item.fourPiece : null
        )
        const teamBuff = item.fourPiece.teamBuff
        const rules = [
            ...rulesOf(selfBuff),
            ...rulesOf(teamBuff),
        ]
        const buffModifierCount = buffModifiersOf(selfBuff).length + buffModifiersOf(teamBuff).length
        if (!rules.length && !buffModifierCount && !hasEffectText(item.fourPiece)) {
            add(errors, "fourPiece", "需要中文效果文案或至少一条有效规则。")
        }
        validateEffectSet(errors, selfBuff, "fourPiece.selfBuff", { sourceType: "driveDisc4pc", context })
        validateEffectSet(errors, teamBuff, "fourPiece.teamBuff", { sourceType: "driveDisc4pcTeam", context })
        if (teamBuff?.wearerRequirement !== undefined && teamBuff?.wearerRequirement !== null) {
            if (typeof teamBuff.wearerRequirement !== "object" || Array.isArray(teamBuff.wearerRequirement)) {
                add(errors, "fourPiece.teamBuff.wearerRequirement", "装备者条件必须是对象。")
            } else {
                if (teamBuff.wearerRequirement.specialty !== undefined) {
                    requireEnum(errors, teamBuff.wearerRequirement.specialty, SPECIALTY_VALUES, "fourPiece.teamBuff.wearerRequirement.specialty")
                }
                if (teamBuff.wearerRequirement.attribute !== undefined) {
                    requireEnum(errors, teamBuff.wearerRequirement.attribute, ATTRIBUTE_VALUES, "fourPiece.teamBuff.wearerRequirement.attribute")
                }
            }
        }
    }

    validateDuplicateId(errors, item?.id, context, "id")
    return errors
}

function validateBuffPayload(item, context) {
    if (item?.teammate || item?.buff) {
        return validateTeammateBuff(item, context)
    }

    return validateGenericBuff(item, context)
}

function validateAnomalyMaintenanceItem(item, context) {
    const errors = []
    const maintenanceType = item?.settlementType === "disorder" || item?.maintenanceType === "disorder"
        ? "disorder"
        : item?.settlementType === "turbulence" || item?.maintenanceType === "turbulence"
            ? "turbulence"
        : "anomaly"
    requireEnum(errors, maintenanceType, ANOMALY_MAINTENANCE_TYPE_VALUES, "maintenanceType")
    if (item?.settlementType !== undefined) {
        requireEnum(errors, item.settlementType, ANOMALY_SETTLEMENT_TYPE_VALUES, "settlementType")
    }
    requireId(errors, item)
    requireName(errors, item?.label, "label.zhCN")
    requireEnum(errors, item?.element, DAMAGE_ELEMENT_VALUES, "element")
    if ((item?.settlementType === "turbulence" || item?.maintenanceType === "turbulence") && item?.element === "wind") {
        add(errors, "element", "乱流结算属性不能是风。")
    }

    if (maintenanceType === "disorder" || maintenanceType === "turbulence") {
        for (const stat of ["fixedMultiplier", "tickMultiplier", "tickIntervalSeconds", "defaultDurationSeconds"]) {
            const value = requireFinite(errors, item?.[stat], stat)
            if (Number.isFinite(value)) {
                if (stat === "tickIntervalSeconds" && value <= 0) {
                    add(errors, stat, "跳间隔必须大于 0。")
                } else if (stat !== "tickIntervalSeconds" && value < 0) {
                    add(errors, stat, "不能小于 0。")
                }
            }
        }
        if (maintenanceType === "turbulence") {
            const sourceAnomalyEffect = String(item?.sourceAnomalyEffect ?? item?.id ?? "").trim()
            if (!sourceAnomalyEffect || sourceAnomalyEffect === "wind_corrosion" || sourceAnomalyEffect === "turbulence") {
                add(errors, "sourceAnomalyEffect", "乱流必须关联非风属性异常基底。")
            }
        }
    } else {
        const baseMultiplier = requireFinite(errors, item?.baseMultiplier, "baseMultiplier")
        if (Number.isFinite(baseMultiplier) && baseMultiplier < 0) {
            add(errors, "baseMultiplier", "不能小于 0。")
        }
        const defaultProcCount = requireFinite(errors, item?.defaultProcCount, "defaultProcCount")
        if (Number.isFinite(defaultProcCount) && (!Number.isInteger(defaultProcCount) || defaultProcCount < 0)) {
            add(errors, "defaultProcCount", "默认结算次数必须是非负整数。")
        }
    }

    validateDuplicateId(errors, item?.id, context, "id")
    return errors
}

function validateGenericBuff(item, context) {
    const errors = []
    validateOptionalId(errors, item)
    requireEnum(errors, item?.sourceType, SOURCE_TYPE_VALUES, "sourceType")
    requireEnum(errors, item?.scope, EFFECT_SCOPE_VALUES, "scope")
    requireName(errors, item?.name, "name.zhCN")
    validateCoverage(errors, item?.coverage, "coverage")
    validateEffectSet(errors, item, "effects", { requireRule: true, sourceType: item?.sourceType ?? "manual", context })
    validateDuplicateId(errors, item?.id, context, "id")
    return errors
}

function validateTeammateBuff(item, context) {
    const errors = []
    requireId(errors, item?.teammate, "teammate.id")
    requireName(errors, item?.teammate?.name, "teammate.name.zhCN")
    requireEnum(errors, item?.teammate?.attribute, ATTRIBUTE_VALUES, "teammate.attribute")
    requireEnum(errors, item?.teammate?.specialty, SPECIALTY_VALUES, "teammate.specialty")
    validateOptionalSources(errors, item?.teammate, item?.teammate?.images?.icon ?? item?.teammate?.images?.portrait)
    validateOptionalId(errors, item?.buff, "buff.id")
    requireName(errors, item?.buff?.source, "buff.source.zhCN")
    if (item?.buff?.abilityType != null) {
        requireEnum(errors, item.buff.abilityType, TEAMMATE_ABILITY_TYPES, "buff.abilityType")
    }
    const level = item?.buff?.cinemaLevel
    if (level != null && (!Number.isInteger(level) || level < 0 || level > 6)) {
        add(errors, "buff.cinemaLevel", "影画要求必须是 0 到 6 的整数。")
    }
    requireEnum(errors, item?.buff?.scope, EFFECT_SCOPE_VALUES, "buff.scope")
    validateCoverage(errors, item?.buff?.coverage, "buff.coverage")
    validateRuntimeParameters(errors, item?.buff?.runtimeParameters, "buff.runtimeParameters")

    const linked = usesSharedMechanism(item?.buff)
    let rulesForScalingCheck = item?.buff
    if (linked) {
        const ref = item.buff.mechanismRef
        const ownerAgentId = String(ref.agentId ?? item.teammate.id ?? "").trim()
        const agents = Array.isArray(context?.agents) ? context.agents : []
        const ownerAgent = agents.find(agent => agent?.id === ownerAgentId)
        const mechanism = findSharedMechanism(ownerAgent, ref.mechanismId)
        if (!ownerAgent || !mechanism) {
            add(errors, "buff.mechanismRef", `找不到共享机制所属角色或定义：${ownerAgentId} / ${ref.mechanismId}。`)
            return errors
        }
        for (const issue of inspectMechanismConsumerBindings(mechanism, item.buff)) {
            add(errors, "buff.effectIds", issue)
        }
        const persistedGroup = (Array.isArray(context?.teammates) ? context.teammates : [])
            .find(group => String(group?.id ?? "") === String(item.teammate?.id ?? ""))
        const baseSiblings = Array.isArray(item.teammate?.buffs)
            ? item.teammate.buffs
            : (Array.isArray(persistedGroup?.buffs) ? persistedGroup.buffs : [])
        const siblingById = new Map()
        for (const entry of baseSiblings) {
            if (entry?.id) siblingById.set(entry.id, entry)
        }
        if (item.buff?.id) siblingById.set(item.buff.id, item.buff)
        const groupForProjection = { ...item.teammate, buffs: [...siblingById.values()] }
        let projected
        try {
            projected = projectTeammateMechanismBuff(groupForProjection, item.buff, agents)
        } catch (error) {
            add(errors, "buff.mechanismRef", error?.message ?? "共享机制投影失败。")
            return errors
        }
        rulesForScalingCheck = projected
        const ruleValidationContext = {
            ...context,
            modifierGroup: groupForProjection,
            runtimeParameters: item?.buff?.runtimeParameters ?? [],
        }
        validateEffectSet(errors, projected, "buff", {
            requireRule: true,
            sourceType: "teammate",
            context: ruleValidationContext,
        })
        if (Array.isArray(item.buff.effects) && item.buff.effects.length > 0) {
            validateEffectSet(errors, item.buff, "buff", {
                requireRule: true,
                sourceType: "teammate",
                context: ruleValidationContext,
            })
            if (JSON.stringify(item.buff.effects) !== JSON.stringify(projected.effects)) {
                add(errors, "buff.effects", "引用共享机制后不在队友 Buff 内单独维护派生规则，请修改主控角色的 sharedMechanisms。")
            }
        }
        if (Array.isArray(item.buff.buffModifiers) && item.buff.buffModifiers.length > 0
            && JSON.stringify(item.buff.buffModifiers) !== JSON.stringify(projected.buffModifiers)) {
            add(errors, "buff.buffModifiers", "引用共享机制后不在队友 Buff 内单独维护派生修饰器，请修改主控角色的 sharedMechanisms。")
        }
    } else {
        validateEffectSet(errors, item?.buff, "buff", {
            requireRule: true,
            sourceType: "teammate",
            context: {
                ...context,
                runtimeParameters: item?.buff?.runtimeParameters ?? [],
            },
        })
    }

    const skillParameters = new Set()
    const registerParameter = name => {
        if (skillParameters.has(name)) add(errors, "buff.effects", `队友技能成长参数 ${name} 重复。`)
        skillParameters.add(name)
    }
    for (const rule of rulesOf(rulesForScalingCheck)) {
        if (rule.type === "fixed" && rule.valueSource?.kind === "teammateSkillScaling") {
            registerParameter(rule.valueSource.field)
        }
        if (rule.type !== "formula") continue
        for (const [name, source] of Object.entries(rule.formula?.parameterSources ?? {})) {
            if (source?.kind === "teammateSkillScaling") registerParameter(name)
        }
    }
    for (const [, name] of zh(item?.buff?.description).matchAll(/\{(\w+)\}/g)) {
        if (!skillParameters.has(name)) add(errors, "buff.description.zhCN", `未定义队友技能成长参数 ${name}。`)
    }
    const teammate = (context?.teammates ?? []).find(entry => entry.id === item?.teammate?.id)
    validateDuplicateId(errors, item?.buff?.id, {
        items: teammate?.buffs,
        currentId: context?.currentBuffId,
    }, "buff.id")
    return errors
}

function validateFieldBuff(item, context) {
    const errors = []
    validateOptionalId(errors, item)
    if (item?.sourceType !== undefined) {
        requireEnum(errors, item.sourceType, new Set(["field"]), "sourceType")
    }
    requireEnum(errors, item?.scope, new Set(["inCombat"]), "scope")
    requireName(errors, item?.name, "name.zhCN")
    requireName(errors, item?.source, "source.zhCN")
    validateFieldPeriod(errors, item?.period)
    requireName(errors, item?.description, "description.zhCN")
    validateCoverage(errors, item?.coverage, "coverage")
    validateEffectSet(errors, item, "effects", { requireRule: true, sourceType: "field", context })
    validateDuplicateId(errors, item?.id, context, "id")
    return errors
}

function validateFieldPeriod(errors, period = {}) {
    if (!period || typeof period !== "object" || Array.isArray(period)) {
        add(errors, "period", "必须填写版本和期数信息。")
        return
    }

    const modeId = String(period.modeId ?? "").trim()
    if (!modeId) {
        add(errors, "period.modeId", "必填。")
    } else if (!FIELD_BUFF_MODE_IDS.has(modeId)) {
        add(errors, "period.modeId", "只能选择防卫战或危局。")
    }

    const version = String(period.gameVersion ?? "").trim()
    if (!version) {
        add(errors, "period.gameVersion", "必填。")
    } else if (!FIELD_BUFF_GAME_VERSION_VALUES.has(version)) {
        add(errors, "period.gameVersion", "只能选择 3.0、3.1、3.2、3.3 或 3.4。")
    }

    const phaseNo = requireFinite(errors, period.phaseNo, "period.phaseNo")
    if (Number.isFinite(phaseNo) && (!Number.isInteger(phaseNo) || !FIELD_BUFF_PHASE_VALUES.has(phaseNo))) {
        add(errors, "period.phaseNo", "只能选择第 1 到第 4 期。")
    }

    requireName(errors, period.phaseName, "period.phaseName.zhCN")
}

function validateBossBuff(item, context) {
    if (item?.boss && item?.encounter) {
        return validateBossEncounterPayload(item, context)
    }
    const errors = []
    validateOptionalId(errors, item)
    if (item?.sourceType !== undefined) {
        requireEnum(errors, item.sourceType, new Set(["boss"]), "sourceType")
    }
    requireEnum(errors, item?.scope, new Set(["inCombat"]), "scope")
    requireName(errors, item?.bossName, "bossName.zhCN")
    requireName(errors, item?.bossSource, "bossSource.zhCN")
    requireName(errors, item?.sourcePeriod, "sourcePeriod.zhCN")
    requireName(errors, item?.description, "description.zhCN")
    validateCoverage(errors, item?.coverage, "coverage")
    validateEffectSet(errors, item, "effects", { requireRule: true, sourceType: "boss", context })
    validateDuplicateId(errors, item?.id, context, "id")
    return errors
}

function validateBossEffectEntries(errors, entries, path, context) {
    if (!Array.isArray(entries)) {
        add(errors, path, "必须是数组。")
        return
    }
    entries.forEach((entry, index) => {
        const entryPath = `${path}[${index}]`
        requireId(errors, entry, `${entryPath}.id`)
        requireName(errors, entry?.name, `${entryPath}.name.zhCN`)
        requireName(errors, entry?.description, `${entryPath}.description.zhCN`)
        requireEnum(errors, entry?.calculationStatus, new Set(["modeled", "descriptiveOnly"]), `${entryPath}.calculationStatus`)
        const effects = Array.isArray(entry?.effects) ? entry.effects : []
        if (entry?.calculationStatus === "modeled") {
            validateEffectSet(errors, { scope: "inCombat", effects, buffModifiers: [] }, entryPath, { requireRule: true, sourceType: "boss", context })
        } else {
            if (effects.length > 0) {
                add(errors, `${entryPath}.effects`, "仅说明条目不能携带计算规则。")
            }
            requireName(errors, entry?.unmodeledReason, `${entryPath}.unmodeledReason.zhCN`)
        }
    })
}

function bossAppearanceKey(appearance = {}) {
    return [appearance.modeId, appearance.gameVersion, appearance.phaseNo].join(":")
}

function validateBossEncounterPayload(item, context) {
    const errors = []
    const boss = item?.boss ?? {}
    const encounter = item?.encounter ?? {}
    requireId(errors, boss, "boss.id")
    requireName(errors, boss?.name, "boss.name.zhCN")
    if (!Array.isArray(boss?.aliases)) {
        add(errors, "boss.aliases", "必须是数组。")
    }
    if (!String(boss?.images?.icon ?? "").trim()) {
        add(errors, "boss.images.icon", "Boss 图片必填。")
    }
    if (!String(boss?.images?.source ?? "").trim()) {
        add(errors, "boss.images.source", "图片来源必填。")
    }
    validateOptionalSources(errors, boss, boss?.images?.icon)

    const defense = requireFinite(errors, boss?.target?.defense, "boss.target.defense")
    if (Number.isFinite(defense) && (defense < 0 || Math.abs(Math.round(defense * 10) - defense * 10) > 1e-9)) {
        add(errors, "boss.target.defense", "必须是大于等于 0 且最多保留 1 位小数的数值。")
    }
    const weaknessElements = Array.isArray(boss?.target?.weaknessElements) ? boss.target.weaknessElements : []
    const resistanceElements = Array.isArray(boss?.target?.resistanceElements) ? boss.target.resistanceElements : []
    weaknessElements.forEach((element, index) => requireEnum(errors, element, DAMAGE_ELEMENT_VALUES, `boss.target.weaknessElements[${index}]`))
    resistanceElements.forEach((element, index) => requireEnum(errors, element, DAMAGE_ELEMENT_VALUES, `boss.target.resistanceElements[${index}]`))
    const overlap = weaknessElements.filter(element => resistanceElements.includes(element))
    if (overlap.length > 0) {
        add(errors, "boss.target.resistanceElements", `弱点与抗性不能重叠：${overlap.join("、")}。`)
    }
    for (const [element, value] of Object.entries(boss?.target?.resistanceOverrides ?? {})) {
        requireEnum(errors, element, DAMAGE_ELEMENT_VALUES, `boss.target.resistanceOverrides.${element}`)
        requireFinite(errors, value, `boss.target.resistanceOverrides.${element}`)
    }

    requireId(errors, encounter, "encounter.id")
    requireName(errors, encounter?.enemyIntel, "encounter.enemyIntel.zhCN")
    if (!Array.isArray(encounter?.appearances) || encounter.appearances.length === 0) {
        add(errors, "encounter.appearances", "至少需要一个来源期数。")
    }
    const localAppearanceKeys = new Set()
    for (const [index, appearance] of (encounter?.appearances ?? []).entries()) {
        const path = `encounter.appearances[${index}]`
        if (!String(appearance?.modeId ?? "").trim()) add(errors, `${path}.modeId`, "必填。")
        if (!String(appearance?.gameVersion ?? "").trim()) add(errors, `${path}.gameVersion`, "必填。")
        const phaseNo = requireFinite(errors, appearance?.phaseNo, `${path}.phaseNo`)
        if (Number.isFinite(phaseNo) && (!Number.isInteger(phaseNo) || phaseNo < 1)) add(errors, `${path}.phaseNo`, "必须是大于 0 的整数。")
        const key = bossAppearanceKey(appearance)
        if (localAppearanceKeys.has(key)) add(errors, path, "同一规则版本内期数不能重复。")
        localAppearanceKeys.add(key)
    }

    const existingBoss = (context?.bosses ?? []).find(candidate => candidate?.id === boss.id)
    for (const sibling of existingBoss?.encounters ?? []) {
        if (sibling?.id === (context?.currentEncounterId ?? encounter.id)) continue
        const siblingKeys = new Set((sibling.appearances ?? []).map(bossAppearanceKey))
        for (const [index, appearance] of (encounter.appearances ?? []).entries()) {
            if (siblingKeys.has(bossAppearanceKey(appearance))) {
                add(errors, `encounter.appearances[${index}]`, "该 Boss 的同一期数已绑定其他规则版本。")
            }
        }
    }

    validateBossEffectEntries(errors, encounter?.playerBuffs, "encounter.playerBuffs", context)
    validateBossEffectEntries(errors, encounter?.playerDebuffs, "encounter.playerDebuffs", context)
    if (!Array.isArray(encounter?.sources) || encounter.sources.length === 0) {
        add(errors, "encounter.sources", "至少需要一个资料来源。")
    } else {
        encounter.sources.forEach((source, index) => {
            requireName(errors, source?.label, `encounter.sources[${index}].label.zhCN`)
            if (!isValidHttpUrl(String(source?.url ?? ""))) add(errors, `encounter.sources[${index}].url`, "必须是 http(s) URL。")
        })
    }
    validateDuplicateId(errors, boss?.id, { items: context?.bosses, currentId: context?.currentBossId ?? boss?.id }, "boss.id")
    return errors
}

function validateDuplicateId(errors, id, context = {}, path) {
    const items = context?.items ?? []
    if (!id || !Array.isArray(items)) {
        return
    }

    const count = items.filter(item => item?.id === id).length
    const allowed = context?.currentId === id ? 1 : 0
    if (count > allowed) {
        add(errors, path, "同分类内存在重复 ID。")
    }
}

function normalizeKind(kind) {
    switch (kind) {
        case "w-engines":
            return "wEngines"
        case "drive-disc-sets":
            return "driveDiscSets"
        case "agent-skills":
            return "agentSkills"
        case "combat-buffs":
        case "teammate-buffs":
        case "teammateBuffs":
            return "buffs"
        case "field-buffs":
            return "fieldBuffs"
        case "boss-buffs":
            return "bossBuffs"
        case "anomaly-effects":
            return "anomalyEffects"
        default:
            return kind
    }
}

export function validateMaintenanceItem(kind, item, context = {}) {
    const normalized = normalizeKind(kind)
    let errors
    if (normalized === "agents") {
        errors = validateAgent(item, context)
    } else if (normalized === "wEngines") {
        errors = validateWEngine(item, context)
    } else if (normalized === "driveDiscSets") {
        errors = validateDriveDiscSet(item, context)
    } else if (normalized === "agentSkills") {
        errors = validateAgentSkill(item, context)
    } else if (normalized === "buffs") {
        errors = validateBuffPayload(item, context)
    } else if (normalized === "fieldBuffs") {
        errors = validateFieldBuff(item, context)
    } else if (normalized === "bossBuffs") {
        errors = validateBossBuff(item, context)
    } else if (normalized === "anomalyEffects") {
        errors = validateAnomalyMaintenanceItem(item, context)
    } else {
        errors = [`kind: unsupported maintenance kind ${kind}`]
    }

    return {
        ok: errors.length === 0,
        errors,
    }
}

export function assertValidMaintenanceItem(kind, item, context = {}) {
    const result = validateMaintenanceItem(kind, item, context)
    if (!result.ok) {
        throw new Error(result.errors.join("\n"))
    }
    return item
}
