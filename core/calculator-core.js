import { evaluateFormulaExpression } from "./formulaEvaluator.js"
import { buildGameIdIndex, compactGameIdMapping } from "./game-id-mapping.js"
import { anomalyCritMultiplierForMode, anomalyDamageVariants, normalizeAnomalyCritMode, resolveAnomalyCritState, supportsAnomalyCrit } from "./anomalyCrit.js"
import {
    damageSkillRowsWithGeneratedTotals,
    defaultSkillLevel as defaultLevelForSkill,
    isCoreSkillLevelScale,
    isSkillMoveUnlockedForCinema,
    isValidSkillLevel,
    skillLevelLabel,
    skillLevelScale,
    skillMoveMinimumCinemaLevel,
    skillRowValue,
} from "./skillMultiplierCandidates.js"
import { isTurbulenceSettlement, isWindAgent, isLegacyTurbulenceEvent } from "./anomalySettlement.js"
export { isTurbulenceSettlement } from "./anomalySettlement.js"
import { expandCalculationConfigSkillGroups } from "./calculationSkillGroups.js"
import { emberScoreRequest, planEmberSettlement, settleEmberResults } from "./emberSettlement.js"
import { skillMultiplierTargetId, skillTagsForMove, skillTargetMatches, skillTypeForMove } from "./skillTargets.js"
import {
    disorderBaseMultiplier,
    disorderMultiplierScale,
    normalizeDamageScale,
    normalizeElapsedSeconds,
    resolvePolarizedDisorderSkillRef,
    turbulenceBaseMultiplier,
} from "./damageEventMultipliers.js"
import {
    decorateWhiteBoxEvent,
    finalDamageWhiteBoxRow,
    imbuementWhiteBoxRow,
    defenseWhiteBoxRow,
    formatDamageNumber,
    formatDamagePercent,
    resistanceWhiteBoxRow,
    stunWhiteBoxRow,
    whiteBoxRowIdentity,
} from "./damageWhiteBox.js"
import {
    ANOMALY_SETTLEMENT_TYPE_VALUES,
    anomalySettlementTypes,
    ELEMENT_CRIT_DMG_STAT_BY_ELEMENT,
    ELEMENT_CRIT_DMG_STATS,
    ELEMENT_DEF_IGNORE_STAT_BY_ELEMENT,
    ELEMENT_DEF_IGNORE_STATS,
    ELEMENT_SHARP_DMG_STAT_BY_ELEMENT,
    ELEMENT_SHARP_DMG_STATS,
} from "./effectRuleTargets.js"
import {
    ARMORER_SHARP_PROFILE,
    SHARP_CRIT_MODES,
    sharpCritBreakdown,
    sharpDamageValue,
    sharpStatDependencies,
    normalizeSharpCritMode,
    normalizeSharpDamageEvent,
    resolveSharpProfile,
    sharpWhiteBoxRows,
} from "./sharpDamage.js"
import {
    corePassiveScalingRow,
    materializeCorePassiveScalingEffect,
} from "./corePassiveScaling.js"
import {
    materializePotentialVisionEffect,
    normalizePotentialLevel,
} from "./potentialVision.js"
import {
    anomalyReleaseProfile,
    resolveReleaseSkillRef,
    evaluateAnomalyReleaseProfile,
    evaluateAnomalyReleaseProfileInterval,
    evaluateReleaseExpression,
    evaluateReleaseExpressionInterval,
    isVelinaReleaseAgent,
    isReleaseSettlement,
    normalizeAnomalySourceSnapshot,
    normalizeCinemaLevel,
    releaseFormulaStatDependencies,
    velinaReleaseSourceId,
    VELINA_RELEASE_SOURCES,
} from "./anomalyRelease.js"
import {
    evaluateLuminescence,
    isLuminescenceSettlement,
    LUMINESCENCE_SHARE_RATE,
    LUMINESCENCE_SHARED_ATK_CAP,
    normalizeLuminescenceEvent,
    resolveLuminescenceAlpha,
} from "./luminescence.js"
import {
    materializeTeammateSkillBuff,
    mergeLegacySplitBuffRuntimeInput,
    normalizedRuntimeParameterValue,
    runtimeParameterDefaults,
    runtimeParameterRequirementMatches,
    synchronizeSharedStackGroupRuntimeInputs,
} from "./shared-combat.js"
import {
    compileInitialEnergyFormula,
    compileInitialMasteryAnomalyCritFormula,
    compileInitialMasteryReleaseDamageFormula,
    compileMonotonicInCombatFormula,
    compileMonotonicOutOfCombatFormula,
    evaluateInCombatFormulaRule,
    formulaParameterValues,
    formulaSourceValue,
    isAllowedInCombatFormulaOutput,
    isAllowedInCombatFormulaSourceStat,
    isAllowedInCombatFormulaSourceType,
    isInCombatFormulaRule,
    isOutOfCombatFormulaRule,
    isInitialMasteryAnomalyCritRule,
    isInitialMasteryReleaseDamageRule,
    materializeFormulaRuleForModificationLevel,
    migrateLegacyBloodMarrowWEngine,
} from "./effectFormula.js"

const BONUS_KEY_MAP = {
    hpFlat: "hpFlat",
    hpPct: "hpPct",
    atkFlat: "atkFlat",
    atkPct: "atkPct",
    defFlat: "defFlat",
    defPct: "defPct",
    critRate: "critRate",
    critDmg: "critDmg",
    lacerationDmg: "lacerationDmg",
    impact: "impactPct",
    impactPct: "impactPct",
    impactFlat: "impactFlat",
    anomalyProficiency: "anomalyProficiencyFlat",
    anomalyProficiencyFlat: "anomalyProficiencyFlat",
    anomalyMastery: "anomalyMasteryPct",
    anomalyMasteryFlat: "anomalyMasteryFlat",
    energyRegen: "energyRegenPct",
    energyRegenPct: "energyRegenPct",
    penFlat: "penFlat",
    penRatio: "penRatio",
    allResIgnore: "allResIgnore",
    physicalResIgnore: "physicalResIgnore",
    fireResIgnore: "fireResIgnore",
    iceResIgnore: "iceResIgnore",
    electricResIgnore: "electricResIgnore",
    etherResIgnore: "etherResIgnore",
    windResIgnore: "windResIgnore",
    dmgBonus: "dmgBonus",
    physicalDmg: "physicalDmg",
    fireDmg: "fireDmg",
    iceDmg: "iceDmg",
    electricDmg: "electricDmg",
    etherDmg: "etherDmg",
    windDmg: "windDmg",
    sheerForceFlat: "sheerForceFlat",
    anomalyProficiencyPerMasteryAbove140: "anomalyProficiencyPerMasteryAbove140",
}

const BONUS_KEYS = [
    "hpFlat",
    "hpPct",
    "atkFlat",
    "atkPct",
    "defFlat",
    "defPct",
    "critRate",
    "critDmg",
    "lacerationDmg",
    "impactPct",
    "impactFlat",
    "anomalyProficiencyFlat",
    "anomalyMasteryPct",
    "anomalyMasteryFlat",
    "energyRegenPct",
    "penFlat",
    "penRatio",
    "allResIgnore",
    "physicalResIgnore",
    "fireResIgnore",
    "iceResIgnore",
    "electricResIgnore",
    "etherResIgnore",
    "windResIgnore",
    "dmgBonus",
    "physicalDmg",
    "fireDmg",
    "iceDmg",
    "electricDmg",
    "etherDmg",
    "windDmg",
    "sheerForceFlat",
    "anomalyProficiencyPerMasteryAbove140",
]

const OUTPUT_PANEL_KEYS = [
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
    "allResIgnore",
    "physicalResIgnore",
    "fireResIgnore",
    "iceResIgnore",
    "electricResIgnore",
    "etherResIgnore",
    "windResIgnore",
    "dmgBonus",
    "physicalDmg",
    "fireDmg",
    "iceDmg",
    "electricDmg",
    "etherDmg",
    "windDmg",
    "sheerForce",
    "sheerForceFlat",
]

const OPTIMIZER_INPUT_STATS_BY_PANEL_STAT = {
    hp: ["hpFlat", "hpPct"],
    atk: ["atkFlat", "atkPct"],
    def: ["defFlat", "defPct"],
    critRate: ["critRate"],
    critDmg: ["critDmg"],
    impact: ["impact", "impactPct", "impactFlat"],
    anomalyProficiency: ["anomalyProficiency", "anomalyProficiencyFlat"],
    anomalyMastery: ["anomalyMastery", "anomalyMasteryFlat"],
    energyRegen: ["energyRegen", "energyRegenPct"],
    penFlat: ["penFlat"],
    penRatio: ["penRatio"],
    allResIgnore: ["allResIgnore"],
    physicalResIgnore: ["physicalResIgnore"],
    fireResIgnore: ["fireResIgnore"],
    iceResIgnore: ["iceResIgnore"],
    electricResIgnore: ["electricResIgnore"],
    etherResIgnore: ["etherResIgnore"],
    windResIgnore: ["windResIgnore"],
    dmgBonus: ["dmgBonus"],
    physicalDmg: ["physicalDmg"],
    fireDmg: ["fireDmg"],
    iceDmg: ["iceDmg"],
    electricDmg: ["electricDmg"],
    etherDmg: ["etherDmg"],
    windDmg: ["windDmg"],
    sheerForce: ["hpFlat", "hpPct", "atkFlat", "atkPct", "sheerForceFlat"],
    sheerForceFlat: ["sheerForceFlat"],
}

const CORE_BASE_STAT_MAP = {
    hpBase: "hp",
    atkBase: "atk",
    defBase: "def",
}

const COMBAT_PCT_BASIS_BY_STAT = {
    hpPct: {
        defaultBasis: "baseHp",
        baseKey: "hpPctBase",
        outOfCombatKey: "hpPctOutOfCombat",
    },
    atkPct: {
        defaultBasis: "baseAtk",
        baseKey: "atkPctBase",
        outOfCombatKey: "atkPctOutOfCombat",
    },
    defPct: {
        defaultBasis: "outOfCombatDef",
        baseKey: "defPctBase",
        outOfCombatKey: "defPctOutOfCombat",
    },
}

const COMBAT_PCT_KEY_BY_BASIS = {
    baseHp: "hpPctBase",
    outOfCombatHp: "hpPctOutOfCombat",
    baseAtk: "atkPctBase",
    outOfCombatAtk: "atkPctOutOfCombat",
    baseDef: "defPctBase",
    outOfCombatDef: "defPctOutOfCombat",
}

const COMBAT_BONUS_EXTRA_KEYS = [
    "hpPctBase",
    "hpPctOutOfCombat",
    "atkPctBase",
    "atkPctOutOfCombat",
    "defPctBase",
    "defPctOutOfCombat",
]

const COMBAT_TARGET_BONUS_KEYS = [
    "enemyDefReduction",
    "enemyDefFlatReduction",
    "enemyResReduction",
    "enemyPhysicalResReduction",
    "enemyFireResReduction",
    "enemyIceResReduction",
    "enemyElectricResReduction",
    "enemyEtherResReduction",
    "enemyWindResReduction",
]

const COMBAT_BONUS_KEYS = [
    ...BONUS_KEYS,
    ...COMBAT_BONUS_EXTRA_KEYS,
    ...COMBAT_TARGET_BONUS_KEYS,
]
const BONUS_KEY_INDEX = new Map(BONUS_KEYS.map((key, index) => [key, index]))
const COMBAT_BONUS_KEY_INDEX = new Map(COMBAT_BONUS_KEYS.map((key, index) => [key, index]))
const PANEL_KEY_INDEX = new Map(OUTPUT_PANEL_KEYS.map((key, index) => [key, index]))
const BONUS_KEY_LOOKUP = Object.freeze(Object.fromEntries(BONUS_KEY_INDEX))
const COMBAT_BONUS_KEY_LOOKUP = Object.freeze(Object.fromEntries(COMBAT_BONUS_KEY_INDEX))
const PANEL_KEY_LOOKUP = Object.freeze(Object.fromEntries(PANEL_KEY_INDEX))

const DAMAGE_ELEMENTS = ["physical", "fire", "ice", "electric", "ether", "wind"]
const LUMIFLUX_DAMAGE_ELEMENT = "lumiflux"
const DIRECT_DAMAGE_ELEMENTS = new Set([...DAMAGE_ELEMENTS, LUMIFLUX_DAMAGE_ELEMENT])
const DAMAGE_ELEMENT_LABELS = {
    physical: "物理",
    fire: "火",
    ice: "冰",
    electric: "电",
    ether: "以太",
    wind: "风",
    lumiflux: "流明",
}
const RES_IGNORE_KEY_BY_ELEMENT = {
    physical: "physicalResIgnore",
    fire: "fireResIgnore",
    ice: "iceResIgnore",
    electric: "electricResIgnore",
    ether: "etherResIgnore",
    wind: "windResIgnore",
}
const RES_REDUCTION_KEY_BY_ELEMENT = {
    physical: "enemyPhysicalResReduction",
    fire: "enemyFireResReduction",
    ice: "enemyIceResReduction",
    electric: "enemyElectricResReduction",
    ether: "enemyEtherResReduction",
    wind: "enemyWindResReduction",
}
const ALL_RES_IGNORE_KEY = "allResIgnore"
const RES_IGNORE_KEYS = [ALL_RES_IGNORE_KEY, ...Object.values(RES_IGNORE_KEY_BY_ELEMENT)]

const SHEER_DMG_KEY_BY_ELEMENT = {
    physical: "physicalSheerDmg",
    fire: "fireSheerDmg",
    ice: "iceSheerDmg",
    electric: "electricSheerDmg",
    ether: "etherSheerDmg",
    wind: "windSheerDmg",
}

const SHARP_DMG_KEY_BY_ELEMENT = ELEMENT_SHARP_DMG_STAT_BY_ELEMENT

const CRIT_DMG_KEY_BY_ELEMENT = ELEMENT_CRIT_DMG_STAT_BY_ELEMENT
const DEF_IGNORE_KEY_BY_ELEMENT = ELEMENT_DEF_IGNORE_STAT_BY_ELEMENT

const DAMAGE_EVENT_KINDS = ["direct", "anomaly", "disorder", "sheer", "sharp"]
const DISORDER_TYPE_VALUES = new Set(["normal", "polarized"])
// Kept in the accepted data vocabulary for old saved effects, but this legacy
// modifier is intentionally ignored by every calculation path.
const IGNORED_DAMAGE_MODIFIER_KINDS = new Set(["enemyDamageTakenBonus"])
const DAMAGE_MODIFIER_KINDS = ["imbuementDmgBonus", "finalDmgBonus", "enemyDamageTakenBonus", "anomalyDamageBonus", "turbulenceDamageBonus", "disorderDamageBonus", "alienationCoefficientBonus", "baseMultiplierBonus", "turbulenceBaseMultiplierBonus", "disorderBaseMultiplierBonus", "anomalyCritRate", "anomalyCritDmg", "anomalyCritRatePerInitialMasteryAbove100", "anomalyDurationBonusSeconds", "releaseProficiencyYieldBonus", "releaseMultiplierBonus", "stunDmgMultiplierBonus", "stunDmgMultiplierBonusAlways", "stunDmgMultiplierBonusCapAlways", "directDamageBonus", "sheerDmgBonus", "physicalSheerDmg", "fireSheerDmg", "iceSheerDmg", "electricSheerDmg", "etherSheerDmg", "windSheerDmg", "sharpDmgBonus", ...ELEMENT_SHARP_DMG_STATS, "lacerationDmg", "critRate", "skillMultiplierBonus", "skillMultiplierScaleBonus", ...ELEMENT_CRIT_DMG_STATS, ...ELEMENT_DEF_IGNORE_STATS]
const EVENT_MODIFIER_STAT_KEYS = new Set([
    "imbuementDmgBonus",
    "finalDmgBonus",
    "enemyDamageTakenBonus",
    "anomalyDamageBonus",
    "turbulenceDamageBonus",
    "disorderDamageBonus",
    "alienationCoefficientBonus",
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
    "sheerDmgBonus",
    "physicalSheerDmg",
    "fireSheerDmg",
    "iceSheerDmg",
    "electricSheerDmg",
    "etherSheerDmg",
    "windSheerDmg",
    "sharpDmgBonus",
    ...ELEMENT_SHARP_DMG_STATS,
    "skillMultiplierBonus",
    "skillMultiplierScaleBonus",
    ...ELEMENT_CRIT_DMG_STATS,
    ...ELEMENT_DEF_IGNORE_STATS,
])
const SKILL_TARGET_STAT_KEYS = new Set([
    "imbuementDmgBonus",
    "finalDmgBonus",
    "penRatio",
    "allResIgnore",
    "physicalResIgnore",
    "fireResIgnore",
    "iceResIgnore",
    "electricResIgnore",
    "etherResIgnore",
    "windResIgnore",
    "enemyDefReduction",
    "enemyResReduction",
    "enemyPhysicalResReduction",
    "enemyFireResReduction",
    "enemyIceResReduction",
    "enemyElectricResReduction",
    "enemyEtherResReduction",
    "enemyWindResReduction",
    "dmgBonus",
    "physicalDmg",
    "fireDmg",
    "iceDmg",
    "electricDmg",
    "etherDmg",
    "windDmg",
    "sharpDmgBonus",
    ...ELEMENT_SHARP_DMG_STATS,
    "lacerationDmg",
    "critRate",
    "critDmg",
    "anomalyDamageBonus",
    "turbulenceDamageBonus",
    "disorderDamageBonus",
    "stunDmgMultiplierBonus",
    "stunDmgMultiplierBonusAlways",
    "stunDmgMultiplierBonusCapAlways",
    "stunDmgMultiplierBonusFloorAlways",
    "sheerDmgBonus",
    "physicalSheerDmg",
    "fireSheerDmg",
    "iceSheerDmg",
    "electricSheerDmg",
    "etherSheerDmg",
    "windSheerDmg",
    "skillMultiplierBonus",
    "skillMultiplierScaleBonus",
    ...ELEMENT_CRIT_DMG_STATS,
    ...ELEMENT_DEF_IGNORE_STATS,
])
const EVENT_MODIFIER_KIND_VALUES = new Set([
    ...DAMAGE_MODIFIER_KINDS,
    ...EVENT_MODIFIER_STAT_KEYS,
    ...SKILL_TARGET_STAT_KEYS,
])
export const COMBAT_BUFF_GOVERNED_STATS = Object.freeze([
    ...new Set([
        ...Object.keys(BONUS_KEY_MAP),
        ...COMBAT_TARGET_BONUS_KEYS,
        ...EVENT_MODIFIER_KIND_VALUES,
        "enemyDefIgnore",
    ]),
])
const TEAM_ANOMALY_DAMAGE_MODIFIER_SUM_KEY = "teamAnomalyDamageBonus"
const DAMAGE_MODIFIER_SUM_KEYS = [...EVENT_MODIFIER_KIND_VALUES, TEAM_ANOMALY_DAMAGE_MODIFIER_SUM_KEY]
const DAMAGE_MODIFIER_SUM_KEY_INDEX = new Map(DAMAGE_MODIFIER_SUM_KEYS.map((key, index) => [key, index]))
const DAMAGE_MODIFIER_SUM_KEY_LOOKUP = Object.freeze(Object.fromEntries(DAMAGE_MODIFIER_SUM_KEY_INDEX))

const DAMAGE_TARGET_PRESETS = [
    {
        id: "wandering-hunter",
        name: {
            zhCN: "彷徨猎手",
            en: "Wandering Hunter",
        },
        defense: 1588,
    },
    {
        id: "taichu-nightmare",
        name: {
            zhCN: "低防怪如太初梦魇",
            en: "Low DEF Enemy such as Taichu Nightmare",
        },
        defense: 476.4,
    },
    {
        id: "normal-boss",
        name: {
            zhCN: "正常boss",
            en: "Normal Boss",
        },
        defense: 952.8,
    },
]

const DEFAULT_DAMAGE_TARGET_PRESET_ID = "normal-boss"
const DEFAULT_DAMAGE_LEVEL_COEFFICIENT = 794
const DEFAULT_DAMAGE_STUN_MULTIPLIER_PERCENT = 150
const SHEER_FORCE_ATK_RATIO = 0.3
const SHEER_FORCE_HP_RATIO = 0.1

const OUT_OF_COMBAT_BASIS_SOURCE_TYPES = new Set(["teammate", "wEngineTeam", "driveDisc4pcTeam", "field", "boss", "manual"])
const REQUIRED_ATK_PCT_BASIS_SOURCE_TYPES = new Set(["self", "wEngine", "driveDisc4pc"])
const TARGET_STAT_KEYS = new Set(COMBAT_TARGET_BONUS_KEYS)
const STAT_ALIAS_MAP = {
    enemyDefIgnore: "enemyDefReduction",
    sharpCritRate: "critRate",
}

const STORED_PERCENT_STATS = new Set([
    "hpPct",
    "atkPct",
    "defPct",
    "critRate",
    "critDmg",
    "impact",
    "impactPct",
    "anomalyMastery",
    "energyRegen",
    "energyRegenPct",
    "penRatio",
    "allResIgnore",
    "physicalResIgnore",
    "fireResIgnore",
    "iceResIgnore",
    "electricResIgnore",
    "etherResIgnore",
    "windResIgnore",
    "dmgBonus",
    "physicalDmg",
    "fireDmg",
    "iceDmg",
    "electricDmg",
    "etherDmg",
    "windDmg",
    "imbuementDmgBonus",
    "finalDmgBonus",
    "enemyDamageTakenBonus",
    "anomalyDamageBonus",
    "turbulenceDamageBonus",
    "disorderDamageBonus",
    "alienationCoefficientBonus",
    "sheerDmgBonus",
    "physicalSheerDmg",
    "fireSheerDmg",
    "iceSheerDmg",
    "electricSheerDmg",
    "etherSheerDmg",
    "windSheerDmg",
    "sharpDmgBonus",
    ...ELEMENT_SHARP_DMG_STATS,
    "lacerationDmg",
    ...ELEMENT_CRIT_DMG_STATS,
    ...ELEMENT_DEF_IGNORE_STATS,
    "baseMultiplierBonus",
    "turbulenceBaseMultiplierBonus",
    "disorderBaseMultiplierBonus",
    "anomalyCritRate",
    "anomalyCritDmg",
    "stunDmgMultiplierBonus",
    "stunDmgMultiplierBonusAlways",
    "stunDmgMultiplierBonusCapAlways",
    "stunDmgMultiplierBonusFloorAlways",
    "skillMultiplierBonus",
    "skillMultiplierScaleBonus",
    "enemyDefReduction",
    "enemyDefIgnore",
    "enemyResReduction",
    "enemyPhysicalResReduction",
    "enemyFireResReduction",
    "enemyIceResReduction",
    "enemyElectricResReduction",
    "enemyEtherResReduction",
    "enemyWindResReduction",
])

const BASE_PERCENT_STATS = new Set([
    "critRate",
    "critDmg",
    "energyRegen",
    "penRatio",
    "allResIgnore",
    "physicalResIgnore",
    "fireResIgnore",
    "iceResIgnore",
    "electricResIgnore",
    "etherResIgnore",
    "windResIgnore",
    "dmgBonus",
    "physicalDmg",
    "fireDmg",
    "iceDmg",
    "electricDmg",
    "etherDmg",
    "windDmg",
    "lacerationDmg",
])

function roundNumbers(value) {
    if (typeof value === "number") {
        return Number(value.toFixed(12))
    }

    if (Array.isArray(value)) {
        return value.map(item => roundNumbers(item))
    }

    if (value && typeof value === "object") {
        return Object.fromEntries(
            Object.entries(value).map(([key, item]) => [key, roundNumbers(item)])
        )
    }

    return value
}

function createBonusTotals() {
    return Object.fromEntries(BONUS_KEYS.map(key => [key, 0]))
}

function createCombatBonusTotals() {
    const totals = {
        ...createBonusTotals(),
        ...Object.fromEntries(COMBAT_BONUS_EXTRA_KEYS.map(key => [key, 0])),
        ...Object.fromEntries(COMBAT_TARGET_BONUS_KEYS.map(key => [key, 0])),
        damageModifiers: [],
    }
    Object.defineProperty(totals, "dynamicFormulas", {
        value: [],
        writable: true,
        configurable: true,
        enumerable: false,
    })
    return totals
}

function createPanel() {
    return Object.fromEntries(OUTPUT_PANEL_KEYS.map(key => [key, 0]))
}

function calculateAnomalyMastery(baseAnomalyMastery, anomalyMasteryPct = 0, anomalyMasteryFlat = 0) {
    return Number(baseAnomalyMastery ?? 0) * (1 + Number(anomalyMasteryPct ?? 0))
        + Number(anomalyMasteryFlat ?? 0)
}

const ANOMALY_MASTERY_PROFICIENCY_THRESHOLD = 140
const INITIAL_ANOMALY_MASTERY_CRIT_THRESHOLD = 100

function calculateMasteryConvertedProficiency(anomalyMastery, proficiencyPerPoint = 0) {
    const wholeMastery = Math.floor(Math.max(0, Number(anomalyMastery ?? 0)))
    const masteryAboveThreshold = Math.max(0, wholeMastery - ANOMALY_MASTERY_PROFICIENCY_THRESHOLD)
    return Math.floor(masteryAboveThreshold * Math.max(0, Number(proficiencyPerPoint ?? 0)))
}

function isStoredPercentStat(stat, mode) {
    return mode === "pct" || STORED_PERCENT_STATS.has(stat)
}

function canonicalBuffStat(stat) {
    return STAT_ALIAS_MAP[stat] ?? stat
}

function toCalcValue(stat, value, mode) {
    const numeric = Number(value ?? 0)
    return isStoredPercentStat(stat, mode) ? numeric / 100 : numeric
}

function toBaseCalcValue(stat, value) {
    const numeric = Number(value ?? 0)
    return BASE_PERCENT_STATS.has(stat) ? numeric / 100 : numeric
}

function toDamageModifierCalcValue(value, valueUnit = null) {
    const numeric = Number(value ?? 0)
    if (!Number.isFinite(numeric)) {
        return 0
    }

    if (valueUnit === "decimal") {
        return numeric
    }

    return Math.abs(numeric) > 1 ? numeric / 100 : numeric
}

function addBonus(totals, stat, value, mode) {
    const key = BONUS_KEY_MAP[stat]
    if (!key) {
        return
    }

    totals[key] += toCalcValue(stat, value, mode)
}

function addBonusCalcValue(totals, stat, value) {
    const key = BONUS_KEY_MAP[stat]
    if (!key) {
        return
    }

    totals[key] += Number(value ?? 0)
}

function basisValue(outOfCombat, basis) {
    switch (basis) {
        case "baseHp":
            return Number(outOfCombat.base?.hp ?? 0)
        case "outOfCombatHp":
            return Number(outOfCombat.panel?.hp ?? 0)
        case "baseAtk":
            return Number(outOfCombat.base?.atk ?? 0)
        case "outOfCombatAtk":
            return Number(outOfCombat.panel?.atk ?? 0)
        case "baseDef":
            return Number(outOfCombat.base?.def ?? 0)
        case "outOfCombatDef":
            return Number(outOfCombat.panel?.def ?? 0)
        default:
            throw new Error(`Unsupported combat buff basis: ${basis}`)
    }
}

function flatStatForPct(stat) {
    if (stat === "hpPct") {
        return "hpFlat"
    }

    if (stat === "atkPct") {
        return "atkFlat"
    }

    if (stat === "defPct") {
        return "defFlat"
    }

    return stat
}

function defaultCombatBasis(stat, sourceType) {
    if (stat.basis) {
        return stat.basis
    }

    if (stat.stat === "atkPct" && OUT_OF_COMBAT_BASIS_SOURCE_TYPES.has(sourceType)) {
        return "outOfCombatAtk"
    }

    return COMBAT_PCT_BASIS_BY_STAT[stat.stat]?.defaultBasis ?? null
}

function missingRequiredCombatBasis(stats, sourceType) {
    return stats.find(stat =>
        stat.stat === "atkPct"
        && (stat.mode ?? "flat") === "pct"
        && !stat.basis
        && !OUT_OF_COMBAT_BASIS_SOURCE_TYPES.has(sourceType)
    ) ?? null
}

function clampNumber(value, min, max) {
    const numeric = Number(value)
    if (!Number.isFinite(numeric)) {
        return Number(min ?? 0)
    }

    return Math.max(Number(min ?? numeric), Math.min(Number(max ?? numeric), numeric))
}

export function clampWEngineModificationLevel(value, wEngine = {}) {
    const modification = wEngine?.modification ?? {}
    const min = Number.isInteger(Number(modification.minLevel)) ? Number(modification.minLevel) : 1
    const max = Number.isInteger(Number(modification.maxLevel)) ? Number(modification.maxLevel) : 5
    const defaultLevel = Number.isInteger(Number(modification.defaultLevel)) ? Number(modification.defaultLevel) : min
    const numeric = Number(value ?? defaultLevel)
    const level = Number.isFinite(numeric) ? Math.trunc(numeric) : defaultLevel
    return clampNumber(level, min, max)
}

function wEngineModificationRange(wEngine = {}) {
    const modification = wEngine?.modification ?? {}
    return {
        min: Number.isInteger(Number(modification.minLevel)) ? Number(modification.minLevel) : 1,
        max: Number.isInteger(Number(modification.maxLevel)) ? Number(modification.maxLevel) : 5,
        defaultLevel: Number.isInteger(Number(modification.defaultLevel)) ? Number(modification.defaultLevel) : 1,
    }
}

function strictWEngineModificationLevel(value, wEngine = {}) {
    const { min, max, defaultLevel } = wEngineModificationRange(wEngine)
    const numeric = Number(value)
    if (!Number.isInteger(numeric) || numeric < min || numeric > max) {
        return defaultLevel
    }
    return numeric
}

function normalizeWEngineBuffKey(catalog, key) {
    const match = /^wEngine:([^.]+)\.(self|team)$/.exec(String(key ?? ""))
    if (!match) {
        return key
    }
    const wEngine = catalog.wEnginesMap?.get(match[1])
        ?? catalog.wEngines?.find(item => item.id === match[1] || (item.legacyIds ?? []).includes(match[1]))
    return wEngine ? `wEngine:${wEngine.id}.${match[2]}` : key
}

function normalizeWEngineKeyedRecord(catalog, value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        return {}
    }
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [normalizeWEngineBuffKey(catalog, key), entry]))
}

function wEngineTeamModificationLevelMap(catalog, combatInput = {}) {
    return normalizeWEngineKeyedRecord(catalog, combatInput.wEngineTeamModificationLevels)
}

function materializedTeamWEngineEntry(sourceWEngine, levelMap = {}) {
    const key = wEngineTeamBuffKey(sourceWEngine)
    const modificationLevel = strictWEngineModificationLevel(levelMap[key], sourceWEngine)
    const materializedSourceWEngine = materializeWEngineForModificationLevel(sourceWEngine, modificationLevel)
    return {
        key,
        sourceWEngine: materializedSourceWEngine,
        teamBuff: wEngineEffectTeamBuff(materializedSourceWEngine),
        wEngineModificationLevel: modificationLevel,
    }
}

function modificationValueForLevel(rule, key, level, minLevel = 1) {
    const values = rule?.modificationValues?.[key]
    if (!Array.isArray(values)) {
        return null
    }

    const index = Math.max(0, Math.trunc(Number(level) || Number(minLevel)) - Number(minLevel))
    const value = Number(values[index])
    if (!Number.isFinite(value)) {
        return null
    }

    return {
        value,
        displayValue: value,
    }
}

function materializeEffectRuleForModificationLevel(rule, level, minLevel = 1) {
    let next = materializeFormulaRuleForModificationLevel(rule, level, minLevel)
    if (!rule?.modificationValues) {
        return next
    }

    next = { ...next }
    const fixedValue = modificationValueForLevel(rule, "value", level, minLevel)
    if (fixedValue) {
        next.value = fixedValue.value
        if (fixedValue.displayValue !== undefined) {
            next.displayValue = fixedValue.displayValue
        }
    }

    const valuePerStack = modificationValueForLevel(rule, "valuePerStack", level, minLevel)
    if (valuePerStack) {
        next.valuePerStack = valuePerStack.value
        if (valuePerStack.displayValue !== undefined) {
            next.displayValuePerStack = valuePerStack.displayValue
        }
    }

    return next
}

function materializeEffectSetForModificationLevel(effect, level, minLevel = 1) {
    if (!effect || !Array.isArray(effect.effects)) {
        return effect
    }

    return {
        ...effect,
        effects: effect.effects.map(rule => materializeEffectRuleForModificationLevel(rule, level, minLevel)),
    }
}

export function materializeWEngineForModificationLevel(wEngine, value) {
    if (!wEngine) {
        return wEngine
    }

    const level = clampWEngineModificationLevel(value, wEngine)
    const minLevel = Number(wEngine.modification?.minLevel ?? 1)
    const effect = wEngine.effect
        ? {
            ...wEngine.effect,
            selfBuff: materializeEffectSetForModificationLevel(wEngine.effect.selfBuff, level, minLevel),
            teamBuff: materializeEffectSetForModificationLevel(wEngine.effect.teamBuff, level, minLevel),
            buff: materializeEffectSetForModificationLevel(wEngine.effect.buff, level, minLevel),
        }
        : wEngine.effect

    return {
        ...wEngine,
        selectedModificationLevel: level,
        ...(effect ? { effect } : {}),
        ...(wEngine.selfBuff ? { selfBuff: materializeEffectSetForModificationLevel(wEngine.selfBuff, level, minLevel) } : {}),
        ...(wEngine.teamBuff ? { teamBuff: materializeEffectSetForModificationLevel(wEngine.teamBuff, level, minLevel) } : {}),
        ...(wEngine.passive ? { passive: materializeEffectSetForModificationLevel(wEngine.passive, level, minLevel) } : {}),
    }
}

function coverageConfigForRule(rule, effect) {
    return rule?.coverage ?? effect?.coverage ?? null
}

function defaultCoverage(rule, effect) {
    const coverage = coverageConfigForRule(rule, effect)
    if (!coverage) {
        return 1
    }
    return clampNumber(coverage.default ?? 1, coverage.min ?? 0, coverage.max ?? 1)
}

function coverageFromRuntime(rule, effect, runtimeInput = {}) {
    const coverage = coverageConfigForRule(rule, effect)
    if (!coverage) {
        return 1
    }
    const ruleRuntime = effectRuntimeFor(rule, runtimeInput)
    return clampNumber(
        ruleRuntime.coverage ?? runtimeInput.coverage ?? defaultCoverage(rule, effect),
        coverage.min ?? 0,
        coverage.max ?? 1,
    )
}

function legacyStatsToEffects(stats = []) {
    return stats.map((stat, index) => ({
        id: stat.id ?? `legacy-${index + 1}`,
        type: "fixed",
        stat: stat.stat,
        value: Number(stat.value ?? 0),
        mode: stat.mode ?? "flat",
        basis: stat.basis ?? null,
        label: stat.label ?? null,
        ...(stat.coverage ? { coverage: stat.coverage } : {}),
    }))
}

function effectRules(effect) {
    if (Array.isArray(effect?.effects)) {
        return effect.effects
    }

    const stats = Array.isArray(effect?.stats)
        ? effect.stats
        : effect?.statsByPhase?.["1"] ?? effect?.statsByPhase?.[1] ?? []
    return legacyStatsToEffects(stats)
}

function effectRuntimeFor(rule, runtimeInput = {}) {
    const id = rule.id ?? rule.stat ?? "effect"
    return runtimeInput.effects?.[id] ?? runtimeInput[id] ?? {}
}

function runtimeStackGroupKey(rule = {}) {
    if ((rule.type ?? "fixed") !== "stacked") {
        return ""
    }
    const stackGroup = String(rule.stackGroup ?? "").trim()
    return stackGroup
        ? `stackGroup:${stackGroup}`
        : `rule:${rule.id ?? rule.stat ?? "effect"}`
}

function normalizeEffectRuntimeInput(effect, runtimeInput = {}) {
    const input = runtimeInput && typeof runtimeInput === "object" ? runtimeInput : {}
    const rules = effectRules(effect)
    const effects = {}
    for (const rule of rules) {
        const id = rule.id ?? rule.stat ?? "effect"
        const legacyRuleRuntime = input[id] && typeof input[id] === "object" ? input[id] : {}
        const nestedRuleRuntime = input.effects?.[id] && typeof input.effects[id] === "object" ? input.effects[id] : {}
        const ruleRuntime = {
            ...legacyRuleRuntime,
            ...nestedRuleRuntime,
        }
        const coverage = coverageConfigForRule(rule, effect)
        if (coverage) {
            ruleRuntime.coverage = clampNumber(
                ruleRuntime.coverage ?? input.coverage ?? coverage.default ?? 1,
                coverage.min ?? 0,
                coverage.max ?? 1,
            )
        } else {
            delete ruleRuntime.coverage
        }
        effects[id] = ruleRuntime
    }

    const grouped = new Map()
    for (const rule of rules) {
        const key = runtimeStackGroupKey(rule)
        if (!key) {
            continue
        }
        const id = rule.id ?? rule.stat ?? "effect"
        if (!grouped.has(key)) {
            grouped.set(key, [])
        }
        grouped.get(key).push(id)
    }

    for (const ids of grouped.values()) {
        if (ids.length < 2) {
            continue
        }
        let stacks = undefined
        for (const id of ids) {
            if (effects[id]?.stacks !== undefined) {
                stacks = effects[id].stacks
                break
            }
        }
        if (stacks === undefined) {
            continue
        }
        for (const id of ids) {
            effects[id] = {
                ...(effects[id] ?? {}),
                stacks,
            }
        }
    }
    const { coverage, ...rest } = input
    return { ...rest, effects }
}

function effectRuleEnabled(rule, runtimeInput = {}) {
    return effectRuntimeFor(rule, runtimeInput).enabled !== false
        && runtimeParameterRequirementMatches(rule, runtimeInput)
}

function effectRuleScope(rule, effect = {}) {
    return rule?.scope ?? effect?.scope ?? "outOfCombat"
}

function effectRuleMatchesScope(rule, effect, scope) {
    return effectRuleScope(rule, effect) === scope
}

function effectBuffModifiers(effect) {
    return Array.isArray(effect?.buffModifiers) ? effect.buffModifiers : []
}

function stringArray(value) {
    return Array.isArray(value)
        ? value.map(item => String(item ?? "").trim()).filter(Boolean)
        : []
}

function normalizeBuffModifier(modifier = {}, source = {}) {
    const operation = modifier.operation ?? "multiplyResolvedValue"
    const targetBuffIds = stringArray(modifier.targetBuffIds)
    const targetEffectIds = stringArray(modifier.targetEffectIds)
    if (!targetBuffIds.length || !targetEffectIds.length) {
        return null
    }

    if (operation === "addValue") {
        const value = Number(modifier.value)
        if (!Number.isFinite(value) || value === 0) {
            return null
        }
        return {
            id: modifier.id ?? `${source.key ?? "buff"}.modifier`,
            label: modifier.label ?? null,
            operation,
            value,
            targetBuffIds,
            targetEffectIds,
            sourceKey: source.key ?? null,
            sourceType: source.sourceType ?? null,
            sourceName: source.name ?? null,
        }
    }

    if (operation === "addSkillTag") {
        const skillTag = String(modifier.skillTag ?? "").trim()
        if (!skillTag) {
            return null
        }
        return {
            id: modifier.id ?? `${source.key ?? "buff"}.modifier`,
            label: modifier.label ?? null,
            operation,
            skillTag,
            targetBuffIds,
            targetEffectIds,
            sourceKey: source.key ?? null,
            sourceType: source.sourceType ?? null,
            sourceName: source.name ?? null,
        }
    }

    const factor = Number(modifier.factor ?? 1)
    if (operation !== "multiplyResolvedValue" || !Number.isFinite(factor) || factor <= 0) {
        return null
    }

    return {
        id: modifier.id ?? `${source.key ?? "buff"}.modifier`,
        label: modifier.label ?? null,
        operation,
        factor,
        targetBuffIds,
        targetEffectIds,
        sourceKey: source.key ?? null,
        sourceType: source.sourceType ?? null,
        sourceName: source.name ?? null,
    }
}

function collectBuffModifiers(effect, source = {}) {
    if ((effect?.scope ?? "outOfCombat") !== "inCombat") {
        return []
    }

    return effectBuffModifiers(effect)
        .map(modifier => normalizeBuffModifier(modifier, source))
        .filter(Boolean)
}

function skillRowBuffModifierFactor(buffModifiers = [], skillRef = {}, rowId = "") {
    const targetBuffId = skillMultiplierTargetId(skillRef)
    const targetEffectId = String(rowId ?? "").trim()
    if (!targetBuffId || !targetEffectId) {
        return 1
    }

    return (Array.isArray(buffModifiers) ? buffModifiers : [])
        .filter(modifier => (modifier?.operation ?? "multiplyResolvedValue") === "multiplyResolvedValue")
        .filter(modifier => Array.isArray(modifier?.targetBuffIds) && modifier.targetBuffIds.includes(targetBuffId))
        .filter(modifier => Array.isArray(modifier?.targetEffectIds) && modifier.targetEffectIds.includes(targetEffectId))
        .reduce((total, modifier) => {
            const factor = Number(modifier.factor ?? 1)
            return Number.isFinite(factor) && factor > 0 ? total * factor : total
        }, 1)
}

function skillRowBuffModifierTags(buffModifiers = [], skillRef = {}, rowId = "") {
    const targetBuffId = skillMultiplierTargetId(skillRef)
    const targetEffectId = String(rowId ?? "").trim()
    if (!targetBuffId || !targetEffectId) {
        return []
    }

    return [...new Set(
        (Array.isArray(buffModifiers) ? buffModifiers : [])
            .filter(modifier => modifier?.operation === "addSkillTag" && String(modifier?.skillTag ?? "").trim())
            .filter(modifier => Array.isArray(modifier?.targetBuffIds) && modifier.targetBuffIds.includes(targetBuffId))
            .filter(modifier => Array.isArray(modifier?.targetEffectIds) && modifier.targetEffectIds.includes(targetEffectId))
            .map(modifier => String(modifier.skillTag).trim()),
    )]
}

function buffModifierAppliesToRule(modifier, sourceKey, rule = {}) {
    if (modifier?.operation === "addSkillTag") {
        return false
    }
    const ruleId = String(rule.id ?? rule.stat ?? "").trim()
    if (!sourceKey || !ruleId) {
        return false
    }
    if (!modifier.targetBuffIds.includes(sourceKey)) {
        return false
    }
    if (!modifier.targetEffectIds.includes(ruleId)) {
        return false
    }
    return true
}

function applyBuffModifiersToResolvedRule(resolved, rule, modifierContext = {}) {
    const sourceKey = modifierContext.sourceKey
    const modifiers = Array.isArray(modifierContext.buffModifiers) ? modifierContext.buffModifiers : []
    const appliedBuffModifiers = modifiers.filter(modifier => buffModifierAppliesToRule(modifier, sourceKey, rule))
    if (!appliedBuffModifiers.length) {
        return resolved
    }

    const addModifiers = appliedBuffModifiers.filter(modifier => modifier.operation === "addValue")
    const mulModifiers = appliedBuffModifiers.filter(modifier => modifier.operation === "multiplyResolvedValue")
    const rawAddition = addModifiers.reduce((total, modifier) => total + Number(modifier.value ?? 0), 0)
    const buffModifierFactor = mulModifiers.reduce((total, modifier) => total * Number(modifier.factor ?? 1), 1)
    const stackedInactive = (resolved.type ?? rule?.type ?? "fixed") === "stacked"
        && (
            Number(resolved.stacks ?? 0) <= 0
            || (resolved.activationStacks !== null
                && resolved.activationStacks !== undefined
                && Number(resolved.stacks ?? 0) < Number(resolved.activationStacks))
        )
    const coverage = Number.isFinite(Number(resolved.coverage)) ? Number(resolved.coverage) : 1
    const effectiveAddition = stackedInactive ? 0 : rawAddition * coverage
    return {
        ...resolved,
        value: (Number(resolved.value ?? 0) + effectiveAddition) * buffModifierFactor,
        buffModifierFactor,
        ...(rawAddition !== 0 ? { buffModifierAddition: stackedInactive ? 0 : rawAddition } : {}),
        appliedBuffModifiers,
    }
}

function normalizedRuleTarget(rule = {}) {
    const target = rule.target ?? {}
    if (target.kind === "skill") {
        return {
            kind: "skill",
            skillTargets: Array.isArray(target.skillTargets) ? target.skillTargets : [],
            damageKinds: Array.isArray(target.damageKinds) ? target.damageKinds : [],
        }
    }
    if (target.kind === "anomaly") {
        const settlementTypes = anomalySettlementTypes(target)
        return {
            kind: "anomaly",
            settlementTypes,
            settlementType: settlementTypes.length === 1 ? settlementTypes[0] : null,
            anomalyEffects: Array.isArray(target.anomalyEffects) ? target.anomalyEffects : [],
            anomalyVariants: Array.isArray(target.anomalyVariants) ? target.anomalyVariants : [],
            releaseTargets: Array.isArray(target.releaseTargets) ? target.releaseTargets : [],
        }
    }
    return { kind: "default" }
}

function ruleTargetKind(rule = {}) {
    return normalizedRuleTarget(rule).kind
}

function hasEventAppliesToFilters(rule = {}) {
    const appliesTo = rule.appliesTo ?? null
    return Boolean(appliesTo) && [
        appliesTo.damageKinds,
        appliesTo.settlementTypes,
        appliesTo.anomalyEffects,
        appliesTo.anomalyVariants,
        appliesTo.elements,
        appliesTo.releaseTargets,
        appliesTo.skillTargets,
    ].some(values => Array.isArray(values) && values.length > 0)
}

function hasEventRequirement(requirement = null) {
    return Boolean(requirement && (
        requirement.eventDamageKind
        || Object.prototype.hasOwnProperty.call(requirement, "eventStunned")
    ))
}

function isRuleEventModifier(rule = {}) {
    if ((rule.type ?? "fixed") === "damageModifier") {
        return true
    }
    const stat = canonicalBuffStat(rule.stat)
    return ["skill", "anomaly"].includes(ruleTargetKind(rule))
        || (hasEventRequirement(rule?.requirement) && EVENT_MODIFIER_KIND_VALUES.has(stat))
        || EVENT_MODIFIER_STAT_KEYS.has(stat)
        || (hasEventAppliesToFilters(rule) && EVENT_MODIFIER_KIND_VALUES.has(stat))
}

function isDynamicFormulaEventModifier(rule = {}) {
    const stat = canonicalBuffStat(rule?.stat)
    return (rule?.target?.kind ?? "default") !== "default"
        || (hasEventRequirement(rule?.requirement) && EVENT_MODIFIER_KIND_VALUES.has(stat))
}

function isDeferredInCombatFormula(rule = {}, effect = {}, scope = "outOfCombat") {
    return scope === "inCombat" && (
        isInCombatFormulaRule(rule)
        || isInitialMasteryAnomalyCritRule(rule)
        || isInitialMasteryReleaseDamageRule(rule)
    )
        && effectRuleScope(rule, effect) === "inCombat"
}

function eventModifierCalcValue(rule = {}) {
    const value = Number(rule.value ?? rule.valuePerStack ?? 0)
    if (!Number.isFinite(value)) {
        return 0
    }
    const stat = canonicalBuffStat(rule.stat)
    if (stat === "skillMultiplierBonus") {
        return value / 100
    }
    if (stat === "anomalyDurationBonusSeconds") {
        return value
    }
    if (EVENT_MODIFIER_STAT_KEYS.has(stat)) {
        return value / 100
    }
    return toCalcValue(stat, value, rule.mode)
}

function outOfCombatStatRequirement(requirement = {}) {
    const config = requirement?.outOfCombatStat
    const stat = String(config?.stat ?? "").trim()
    if (!stat) {
        return null
    }
    const optionalFinite = value => {
        if (value === undefined || value === null || value === "") return null
        return Number.isFinite(Number(value)) ? Number(value) : null
    }
    return {
        stat,
        min: optionalFinite(config.min),
        max: optionalFinite(config.max),
    }
}

function outOfCombatStatRequirementMatches(requirement = {}, panel = null) {
    const config = outOfCombatStatRequirement(requirement)
    if (!config) {
        return true
    }
    if (!panel) {
        return false
    }
    const value = Number(panel[config.stat])
    return Number.isFinite(value)
        && (config.min === null || value >= config.min)
        && (config.max === null || value <= config.max)
}

function hasOutOfCombatStatRequirement(rule = {}) {
    return Boolean(outOfCombatStatRequirement(rule?.requirement))
}

function effectRuleRequirementMatches(rule = {}, modifierContext = {}) {
    const requiredAgentIds = rule?.requirement?.agentIds
    if (requiredAgentIds !== undefined && (!Array.isArray(requiredAgentIds)
        || (requiredAgentIds.length && !requiredAgentIds.includes(String(modifierContext.agent?.id ?? ""))))) {
        return false
    }
    const requiredSpecialty = String(rule?.requirement?.specialty ?? "").trim()
    const requiredAttribute = String(rule?.requirement?.attribute ?? "").trim()
    const excludedAgentIds = stringArray(rule?.requirement?.excludedAgentIds)
    const excludedSpecialties = stringArray(rule?.requirement?.excludedSpecialties)
    return (!requiredSpecialty || requiredSpecialty === modifierContext.agent?.specialty)
        && (!requiredAttribute || requiredAttribute === modifierContext.agent?.attribute)
        && (!excludedAgentIds.length || !excludedAgentIds.includes(String(modifierContext.agent?.id ?? "")))
        && (!excludedSpecialties.length || !excludedSpecialties.includes(String(modifierContext.agent?.specialty ?? "")))
        && (
            !hasOutOfCombatStatRequirement(rule)
            || outOfCombatStatRequirementMatches(rule.requirement, modifierContext.outOfCombat?.panel)
            || modifierContext.deferOutOfCombatStatRequirements === true
        )
}

function resolveEffectRule(rule, effect, runtimeInput = {}, modifierContext = {}) {
    const type = rule.type ?? "fixed"
    const runtime = effectRuntimeFor(rule, runtimeInput)
    const coverage = coverageFromRuntime(rule, effect, runtimeInput)
    const canonicalStat = canonicalBuffStat(rule.stat)
    const common = {
        id: rule.id ?? rule.stat ?? type,
        label: rule.label ?? null,
        type,
        stat: canonicalStat,
        ...(rule.stat && canonicalStat !== rule.stat ? { displayStat: rule.stat } : {}),
        mode: rule.mode ?? "flat",
        basis: rule.basis ?? null,
        target: normalizedRuleTarget(rule),
        coverage,
        condition: rule.condition ?? null,
        durationSeconds: rule.durationSeconds ?? null,
        cooldownSeconds: rule.cooldownSeconds ?? null,
        requirement: rule.requirement ?? null,
    }

    if (type === "damageModifier") {
        return applyBuffModifiersToResolvedRule({
            ...common,
            kind: rule.kind,
            value: toDamageModifierCalcValue(rule.value, rule.valueUnit) * coverage,
            valueUnit: rule.valueUnit ?? null,
            appliesTo: rule.appliesTo ?? null,
        }, rule, modifierContext)
    }

    if (type === "derived") {
        const source = rule.source ?? {}
        const readsOutOfCombatPanel = source.kind === "outOfCombatStat"
        const sourcePanelValue = readsOutOfCombatPanel
            ? Number(modifierContext.outOfCombat?.panel?.[source.stat] ?? 0)
            : Number.NaN
        const rawSourceValue = readsOutOfCombatPanel
            ? sourcePanelValue
            : Number(runtime.sourceValue ?? rule.defaultSourceValue ?? 0)
        const sourceValue = readsOutOfCombatPanel && isStoredPercentStat(source.stat, source.unit)
            ? rawSourceValue * 100
            : rawSourceValue
        const ratio = Number(rule.ratio ?? rule.ratioPct ?? 0) / 100
        const uncappedValue = sourceValue * ratio
        const cappedValue = Number.isFinite(Number(rule.cap))
            ? Math.min(uncappedValue, Number(rule.cap))
            : uncappedValue
        const value = cappedValue * coverage
        return applyBuffModifiersToResolvedRule({
            ...common,
            ...(readsOutOfCombatPanel ? { source } : {}),
            sourceLabel: rule.sourceLabel ?? source.label ?? null,
            sourceValue,
            rawSourceValue,
            sourceUnit: readsOutOfCombatPanel ? source.unit ?? null : null,
            ratio: Number(rule.ratio ?? rule.ratioPct ?? 0),
            cap: Number.isFinite(Number(rule.cap)) ? Number(rule.cap) : null,
            uncappedValue,
            value,
        }, rule, modifierContext)
    }

    if (type === "formula") {
        const source = rule.source ?? {}
        const variable = source.variable ?? "x"
        const readsOutOfCombatPanel = source.kind === "outOfCombatStat"
        const panelSource = readsOutOfCombatPanel
            ? formulaSourceValue(rule, modifierContext.outOfCombat?.panel)
            : null
        const inputSourceValue = readsOutOfCombatPanel
            ? panelSource.sourceValue
            : Number(runtime.sourceValue ?? source.defaultValue ?? rule.defaultSourceValue ?? 0)
        const rawSourceValue = source.integer === true ? Math.round(inputSourceValue) : inputSourceValue
        const min = Number(source.min)
        const max = Number(source.max)
        const sourceValue = clampNumber(
            rawSourceValue,
            Number.isFinite(min) ? min : rawSourceValue,
            Number.isFinite(max) ? max : rawSourceValue,
        )
        const expression = rule.formula?.expression ?? ""
        const formulaValue = evaluateFormulaExpression(expression, {
            [variable]: sourceValue,
            ...formulaParameterValues(rule),
        })
        const value = formulaValue * coverage
        return applyBuffModifiersToResolvedRule({
            ...common,
            source,
            sourceLabel: source.label ?? rule.sourceLabel ?? null,
            variable,
            rawSourceValue,
            sourceValue,
            sourceUnit: readsOutOfCombatPanel ? panelSource.sourceUnit : source.unit ?? "storedValue",
            expression,
            valueUnit: rule.formula?.valueUnit ?? "storedValue",
            formulaValue,
            value,
        }, rule, modifierContext)
    }

    if (type === "stacked") {
        const maxStacks = Math.max(0, Number(rule.maxStacks ?? 1))
        const stacks = clampNumber(runtime.stacks ?? rule.defaultStacks ?? maxStacks, 0, maxStacks)
        const valuePerStack = Number(rule.valuePerStack ?? rule.value ?? 0)
        const hasActivationStacks = rule.activationStacks !== undefined
            && rule.activationStacks !== null
            && rule.activationStacks !== ""
            && Number.isFinite(Number(rule.activationStacks))
        const activationStacks = hasActivationStacks
            ? clampNumber(Number(rule.activationStacks), 0, maxStacks)
            : null
        const hasActivationValue = activationStacks !== null
            && rule.value !== undefined
            && rule.value !== null
            && rule.value !== ""
            && Number.isFinite(Number(rule.value))
        const activeValue = hasActivationValue
            ? Number(rule.value)
            : valuePerStack * stacks
        const value = (activationStacks === null || stacks >= activationStacks ? activeValue : 0) * coverage
        return applyBuffModifiersToResolvedRule({
            ...common,
            value,
            valuePerStack,
            stacks,
            maxStacks,
            defaultStacks: Number(rule.defaultStacks ?? maxStacks),
            activationStacks,
        }, rule, modifierContext)
    }

    return applyBuffModifiersToResolvedRule({
        ...common,
        value: Number(rule.value ?? 0) * coverage,
    }, rule, modifierContext)
}

function resolveEffectStats(effect, runtimeInput = {}, modifierContext = {}) {
    const scope = modifierContext.scope ?? effect?.scope ?? "outOfCombat"
    return effectRules(effect)
        .filter(rule => effectRuleEnabled(rule, runtimeInput))
        .filter(rule => effectRuleMatchesScope(rule, effect, scope))
        .filter(rule => effectRuleRequirementMatches(rule, modifierContext))
        .filter(rule => !isDeferredInCombatFormula(rule, effect, scope))
        .filter(rule => !modifierContext.deferOutOfCombatFormulas || !isOutOfCombatFormulaRule(rule))
        .filter(rule => !isRuleEventModifier(rule))
        .map(rule => resolveEffectRule(rule, effect, runtimeInput, modifierContext))
        .filter(rule => rule.stat && Number.isFinite(Number(rule.value)))
}

function resolveEffectDamageModifiers(effect, runtimeInput = {}, modifierContext = {}) {
    const scope = modifierContext.scope ?? effect?.scope ?? "outOfCombat"
    return effectRules(effect)
        .filter(rule => effectRuleEnabled(rule, runtimeInput))
        .filter(rule => effectRuleMatchesScope(rule, effect, scope))
        .filter(rule => effectRuleRequirementMatches(rule, modifierContext))
        .filter(rule => !isDeferredInCombatFormula(rule, effect, scope))
        .filter(rule => !modifierContext.deferOutOfCombatFormulas || !isOutOfCombatFormulaRule(rule))
        .filter(rule => isRuleEventModifier(rule))
        .map(rule => {
            const resolved = resolveEffectRule(rule, effect, runtimeInput, modifierContext)
            if ((rule.type ?? "fixed") === "damageModifier") {
                return resolved
            }
            const target = normalizedRuleTarget(rule)
            const targetAppliesTo = target.kind === "skill"
                ? {
                    ...(rule.appliesTo ?? {}),
                    skillTargets: target.skillTargets,
                    ...(target.damageKinds.length ? { damageKinds: target.damageKinds } : {}),
                }
                : target.kind === "anomaly"
                    ? {
                        ...(rule.appliesTo ?? {}),
                        damageKinds: [
                            ...(target.settlementTypes.includes("disorder") ? ["disorder"] : []),
                            ...(target.settlementTypes.some(type => type !== "disorder") ? ["anomaly"] : []),
                            ...(target.settlementTypes.includes("turbulence") ? ["turbulence"] : []),
                        ],
                        settlementTypes: target.settlementTypes,
                        ...(target.anomalyEffects.length ? { anomalyEffects: target.anomalyEffects } : {}),
                        ...(target.anomalyVariants.length ? { anomalyVariants: target.anomalyVariants } : {}),
                        ...(target.releaseTargets.length ? { releaseTargets: target.releaseTargets } : {}),
                    }
                    : rule.appliesTo ?? null
            return {
                ...resolved,
                type: "eventModifier",
                kind: resolved.stat,
                value: eventModifierCalcValue(resolved),
                appliesTo: targetAppliesTo,
            }
        })
        .filter(rule => !IGNORED_DAMAGE_MODIFIER_KINDS.has(rule.kind)
            && !IGNORED_DAMAGE_MODIFIER_KINDS.has(rule.stat))
        .filter(rule => EVENT_MODIFIER_KIND_VALUES.has(rule.kind) && Number.isFinite(Number(rule.value)))
}

function addCombatStat(totals, stat, sourceType, outOfCombat, resolvedStats) {
    const statKey = canonicalBuffStat(stat.stat)
    const value = toCalcValue(statKey, stat.value, stat.mode)
    const mode = stat.mode ?? "flat"
    const pctMeta = COMBAT_PCT_BASIS_BY_STAT[statKey]

    if (TARGET_STAT_KEYS.has(statKey)) {
        totals[statKey] += value
        resolvedStats?.push({
            ...stat,
            stat: statKey,
            value,
            mode,
        })
        return
    }

    if (pctMeta && (mode === "pct" || statKey === "defPct")) {
        const basis = defaultCombatBasis(stat, sourceType)
        const resolvedKey = COMBAT_PCT_KEY_BY_BASIS[basis]
        const key = resolvedKey === pctMeta.baseKey || resolvedKey === pctMeta.outOfCombatKey
            ? resolvedKey
            : null
        if (!key) {
            throw new Error(`Unsupported combat buff basis for ${statKey}: ${basis}`)
        }

        totals[key] += value
        resolvedStats?.push({
            ...stat,
            stat: statKey,
            value,
            mode,
            basis,
            resolvedStat: flatStatForPct(statKey),
            resolvedValue: basisValue(outOfCombat, basis) * value,
        })
        return
    }

    addBonusCalcValue(totals, statKey, value)
    resolvedStats?.push({
        ...stat,
        stat: statKey,
        value,
        mode,
    })
}

function normalizeEffect(effect, runtimeInput = {}, modifierContext = {}) {
    if (!effect) {
        return null
    }

    const scope = modifierContext.scope ?? effect.scope ?? "outOfCombat"
    const normalizedRuntimeInput = normalizeEffectRuntimeInput(effect, runtimeInput)
    const scopedContext = { ...modifierContext, scope }
    const stats = resolveEffectStats(effect, normalizedRuntimeInput, scopedContext)
    const damageModifiers = resolveEffectDamageModifiers(effect, normalizedRuntimeInput, scopedContext)
    const dynamicFormulas = effectRules(effect)
        .filter(rule => effectRuleEnabled(rule, normalizedRuntimeInput))
        .filter(rule => effectRuleMatchesScope(rule, effect, scope))
        .filter(rule => isDeferredInCombatFormula(rule, effect, scope))

    return {
        name: effect.name ?? null,
        scope,
        condition: effect.condition ?? null,
        stats,
        damageModifiers,
        dynamicFormulas,
        effects: effectRules(effect).filter(rule => effectRuleMatchesScope(rule, effect, scope)),
        buffModifiers: effectBuffModifiers(effect),
        coverage: effect.coverage ?? null,
        runtime: normalizedRuntimeInput,
        appliesToOutOfCombatPanel: effect.appliesToOutOfCombatPanel ?? true,
    }
}

function densePanelValue(panelValues, key) {
    const index = PANEL_KEY_LOOKUP[key]
    return index === undefined ? 0 : Number(panelValues[index] ?? 0)
}

function denseCombatValue(combatValues, key) {
    const index = COMBAT_BONUS_KEY_LOOKUP[key]
    return index === undefined ? 0 : Number(combatValues[index] ?? 0)
}

function addDenseCombatStat(totals, stat, sourceType, outBase, outPanelValues) {
    const statKey = canonicalBuffStat(stat.stat)
    const value = toCalcValue(statKey, stat.value, stat.mode)
    const mode = stat.mode ?? "flat"
    const pctMeta = COMBAT_PCT_BASIS_BY_STAT[statKey]

    if (TARGET_STAT_KEYS.has(statKey)) {
        const index = COMBAT_BONUS_KEY_INDEX.get(statKey)
        if (index !== undefined) {
            totals[index] += value
        }
        return
    }

    if (pctMeta && (mode === "pct" || statKey === "defPct")) {
        const basis = defaultCombatBasis(stat, sourceType)
        const resolvedKey = COMBAT_PCT_KEY_BY_BASIS[basis]
        const key = resolvedKey === pctMeta.baseKey || resolvedKey === pctMeta.outOfCombatKey
            ? resolvedKey
            : null
        const index = COMBAT_BONUS_KEY_INDEX.get(key)
        if (index !== undefined) {
            totals[index] += value
        }
        return
    }

    addBonusArrayCalcValue(totals, COMBAT_BONUS_KEY_INDEX, statKey, value)
}

const DENSE_SUPPORTED_OUT_OF_COMBAT_FORMULA_STATS = new Set([
    "dmgBonus",
    "anomalyMasteryFlat",
    "anomalyProficiencyFlat",
    "impactFlat",
    "atkFlat",
])

const DENSE_SUPPORTED_OUT_OF_COMBAT_EVENT_MODIFIER_STATS = new Set([
    "enemyDefReduction",
    "physicalDefIgnore",
    "fireDefIgnore",
    "iceDefIgnore",
    "electricDefIgnore",
    "etherDefIgnore",
    "windDefIgnore",
])

function compileDenseCombatEffectEntry({
    effect,
    key,
    sourceType,
    runtimeInput,
    buffModifiers = [],
    setIndex = null,
    minSetCount = 0,
    agent = null,
} = {}) {
    const normalized = normalizeEffect(effect, runtimeInput, {
        sourceKey: key,
        buffModifiers,
        agent,
        deferOutOfCombatStatRequirements: true,
        deferOutOfCombatFormulas: true,
    })
    if (!normalized || normalized.scope !== "inCombat") {
        return null
    }
    if (missingRequiredCombatBasis(normalized.stats, sourceType)) {
        return null
    }
    const outOfCombatFormulas = []
    const outOfCombatEventFormulas = []
    for (const rule of effectRules(effect)) {
        if (!isOutOfCombatFormulaRule(rule)
            || isInitialMasteryAnomalyCritRule(rule)
            || isInitialMasteryReleaseDamageRule(rule)
            || !effectRuleEnabled(rule, normalized.runtime)
            || !effectRuleMatchesScope(rule, effect, "inCombat")
            || !effectRuleRequirementMatches(rule, { agent, deferOutOfCombatStatRequirements: true })) continue
        const compiled = compileMonotonicOutOfCombatFormula(rule)
        const canonicalStat = canonicalBuffStat(rule.stat)
        if (!compiled || hasOutOfCombatStatRequirement(rule)) {
            return { unsupported: true }
        }
        const coverage = coverageFromRuntime(rule, effect, normalized.runtime)
        const modifierProbe = applyBuffModifiersToResolvedRule({ value: 1, coverage: 1 }, rule, { sourceKey: key, buffModifiers })
        const modifierFactor = Number(modifierProbe.buffModifierFactor ?? 1)
        const modifierAddition = Number(modifierProbe.buffModifierAddition ?? 0)
        if (!Number.isFinite(coverage) || coverage < 0 || !Number.isFinite(modifierFactor) || modifierFactor < 0 || modifierAddition !== 0) {
            return { unsupported: true }
        }
        if (isRuleEventModifier(rule)) {
            const kindIndex = DAMAGE_MODIFIER_SUM_KEY_LOOKUP[canonicalStat]
            if (!DENSE_SUPPORTED_OUT_OF_COMBAT_EVENT_MODIFIER_STATS.has(canonicalStat) || kindIndex === undefined) {
                return { unsupported: true }
            }
            outOfCombatEventFormulas.push({
                kind: canonicalStat,
                kindIndex,
                target: rule.target,
                appliesTo: dynamicFormulaTargetAppliesTo(rule),
                requirement: rule.requirement ?? null,
                sourceStat: compiled.sourceStat,
                evaluate: rawSource => toCalcValue(canonicalStat, (compiled.evaluate(rawSource) * coverage) * modifierFactor, rule.mode),
            })
            continue
        }
        if (rule.requirement?.eventDamageKind
            || Object.prototype.hasOwnProperty.call(rule.requirement ?? {}, "eventStunned")) {
            return { unsupported: true }
        }
        const bonusKey = BONUS_KEY_MAP[canonicalStat] ?? canonicalStat
        const statIndex = COMBAT_BONUS_KEY_INDEX.get(bonusKey)
        if (!DENSE_SUPPORTED_OUT_OF_COMBAT_FORMULA_STATS.has(bonusKey)
            || COMBAT_PCT_BASIS_BY_STAT[canonicalStat]
            || statIndex === undefined) {
            return { unsupported: true }
        }
        outOfCombatFormulas.push({
            stat: bonusKey,
            statIndex,
            sourceStat: compiled.sourceStat,
            evaluate: rawSource => toCalcValue(canonicalStat, (compiled.evaluate(rawSource) * coverage) * modifierFactor, rule.mode),
        })
    }
    const damageModifiers = normalized.damageModifiers.map(modifier => ({
        ...modifier,
        sourceKey: key,
        sourceType,
    }))
    const dynamicFormulas = normalized.dynamicFormulas.map(rule => {
        let initialMasteryCrit = null
        const supportedRule = isInitialMasteryAnomalyCritRule(rule)
            && !rule?.requirement
            && !rule?.condition
            && isAllowedInCombatFormulaSourceType(sourceType)
            && isAllowedInCombatFormulaSourceStat(rule?.source?.stat)
        if (supportedRule) {
            const evaluate = compileInitialMasteryAnomalyCritFormula(rule)
            if (evaluate) {
                const coverage = coverageFromRuntime(rule, effect, runtimeInput)
                const modifierProbe = applyBuffModifiersToResolvedRule(
                    { value: 1, coverage: 1 },
                    rule,
                    { sourceKey: key, buffModifiers },
                )
                const modifierFactor = Number(modifierProbe.buffModifierFactor ?? 1)
                const modifierAddition = Number(modifierProbe.buffModifierAddition ?? 0)
                if (Number.isFinite(coverage) && coverage >= 0
                    && Number.isFinite(modifierFactor) && modifierFactor >= 0
                    && modifierAddition === 0) {
                    initialMasteryCrit = { evaluate, coverage, modifierFactor }
                }
            }
        }
        let initialMasteryReleaseDamage = null
        const supportedReleaseDamageRule = isInitialMasteryReleaseDamageRule(rule)
            && !rule?.requirement
            && !rule?.condition
            && isAllowedInCombatFormulaSourceType(sourceType)
            && isAllowedInCombatFormulaSourceStat(rule?.source?.stat)
        if (supportedReleaseDamageRule) {
            const evaluate = compileInitialMasteryReleaseDamageFormula(rule)
            if (evaluate) {
                const coverage = coverageFromRuntime(rule, effect, runtimeInput)
                const modifierProbe = applyBuffModifiersToResolvedRule(
                    { value: 1, coverage: 1 },
                    rule,
                    { sourceKey: key, buffModifiers },
                )
                const modifierFactor = Number(modifierProbe.buffModifierFactor ?? 1)
                const modifierAddition = Number(modifierProbe.buffModifierAddition ?? 0)
                if (Number.isFinite(coverage) && coverage >= 0
                    && Number.isFinite(modifierFactor) && modifierFactor >= 0
                    && modifierAddition === 0) {
                    initialMasteryReleaseDamage = { evaluate, coverage, modifierFactor }
                }
            }
        }
        let compiledInCombat = null
        if (!initialMasteryCrit
            && !initialMasteryReleaseDamage
            && isInCombatFormulaRule(rule)
            && isAllowedInCombatFormulaSourceType(sourceType)
            && isAllowedInCombatFormulaSourceStat(rule?.source?.stat)
            && isAllowedInCombatFormulaOutput(rule, sourceType)
            && !hasOutOfCombatStatRequirement(rule)
            && effectRuleRequirementMatches(rule, { agent, deferOutOfCombatStatRequirements: true })) {
            const compiled = compileMonotonicInCombatFormula(rule)
            if (compiled) {
                const coverage = coverageFromRuntime(rule, effect, runtimeInput)
                const modifierProbe = applyBuffModifiersToResolvedRule(
                    { value: 1, coverage: 1 },
                    rule,
                    { sourceKey: key, buffModifiers },
                )
                const modifierFactor = Number(modifierProbe.buffModifierFactor ?? 1)
                const modifierAddition = Number(modifierProbe.buffModifierAddition ?? 0)
                if (Number.isFinite(coverage) && coverage >= 0
                    && Number.isFinite(modifierFactor) && modifierFactor >= 0
                    && modifierAddition === 0) {
                    const target = normalizedRuleTarget(rule)
                    const stat = canonicalBuffStat(rule.stat ?? "dmgBonus")
                    const scale = coverage * modifierFactor
                    compiledInCombat = {
                        stat,
                        sourceStat: compiled.sourceStat,
                        target,
                        appliesTo: dynamicFormulaTargetAppliesTo(rule),
                        requirement: rule.requirement ?? null,
                        evaluate: rawPanelValue => compiled.evaluate(rawPanelValue) * scale,
                    }
                }
            }
        }
        return {
            rule,
            effect,
            runtimeInput,
            sourceKey: key,
            sourceType,
            sourceName: effect?.name ?? null,
            buffModifiers,
            agent,
            initialMasteryCrit,
            initialMasteryReleaseDamage,
            compiledInCombat,
        }
    })
    return {
        key,
        sourceType,
        setIndex,
        minSetCount,
        exclusiveGroup: String(effect.exclusiveGroup ?? "").trim() || null,
        stats: normalized.stats,
        damageModifiers,
        dynamicFormulas,
        outOfCombatFormulas,
        outOfCombatEventFormulas,
        hasOutOfCombatStatRequirements: [...normalized.stats, ...damageModifiers]
            .some(hasOutOfCombatStatRequirement),
    }
}

function compileDenseDamageModifierEntries(effectEntries = [], compiledEvents = []) {
    return (compiledEvents ?? []).map(compiledEvent => {
        const result = []
        effectEntries.forEach((entry, entryIndex) => {
            for (const modifier of entry.damageModifiers ?? []) {
                if (IGNORED_DAMAGE_MODIFIER_KINDS.has(modifier?.kind)) {
                    continue
                }
                if (!damageModifierAppliesToCompiledEvent(modifier, compiledEvent.event)) {
                    continue
                }
                const kindIndex = DAMAGE_MODIFIER_SUM_KEY_INDEX.get(modifier.kind)
                if (kindIndex !== undefined) {
                    result.push({
                        entryIndex,
                        kindIndex,
                        value: modifierValueForEvent(modifier, compiledEvent.event),
                        requirement: modifier.requirement ?? null,
                    })
                }
                if (isTeamAnomalyDamageModifier(modifier)) {
                    result.push({
                        entryIndex,
                        kindIndex: DAMAGE_MODIFIER_SUM_KEY_INDEX.get(TEAM_ANOMALY_DAMAGE_MODIFIER_SUM_KEY),
                        value: modifierValueForEvent(modifier, compiledEvent.event),
                        requirement: modifier.requirement ?? null,
                    })
                }
            }
        })
        return result
    })
}

function normalizeCatalogLabel(label, fallback) {
    if (typeof label === "string") {
        return { zhCN: label }
    }

    return {
        zhCN: String(label?.zhCN ?? fallback ?? "").trim(),
        ...(label?.en ? { en: String(label.en).trim() } : {}),
    }
}

function normalizeAnomalyCatalogEffect(effect = {}) {
    const id = String(effect.id ?? "").trim()
    return {
        id,
        settlementType: effect.settlementType === "turbulence" ? "turbulence" : "attribute",
        label: normalizeCatalogLabel(effect.label, id),
        element: DAMAGE_ELEMENTS.includes(effect.element) ? effect.element : "physical",
        baseMultiplier: Math.max(0, Number(effect.baseMultiplier ?? 0)),
        defaultProcCount: Math.max(0, Number(effect.defaultProcCount ?? 1)),
        baseDurationSeconds: Math.max(0, Number(effect.baseDurationSeconds ?? 0)),
        tickIntervalSeconds: Math.max(0, Number(effect.tickIntervalSeconds ?? 0)),
        sourceStatus: String(effect.sourceStatus ?? effect.metadata?.sourceStatus ?? ""),
        sources: Array.isArray(effect.sources)
            ? structuredClone(effect.sources)
            : Array.isArray(effect.metadata?.sources) ? structuredClone(effect.metadata.sources) : [],
        version: String(effect.version ?? ""),
        metadata: effect.metadata && typeof effect.metadata === "object" ? structuredClone(effect.metadata) : null,
    }
}

function normalizeTurbulenceCatalogEffect(effect = {}) {
    if (effect.element === "wind" || effect.id === "wind_corrosion") throw new Error("乱流目录不支持风化基底。")
    return {
        ...normalizeDisorderCatalogEffect(effect),
        settlementType: "turbulence",
        sourceStatus: String(effect.sourceStatus ?? "confirmed"),
        version: String(effect.version ?? ""),
        metadata: effect.metadata && typeof effect.metadata === "object" ? structuredClone(effect.metadata) : null,
    }
}

function normalizeDisorderCatalogEffect(effect = {}) {
    if (effect.element === "wind" || effect.id === "wind_corrosion") throw new Error("紊乱目录不支持风化或风属性。")
    const id = String(effect.id ?? "").trim()
    return {
        id,
        settlementType: "disorder",
        label: normalizeCatalogLabel(effect.label, id),
        element: DAMAGE_ELEMENTS.includes(effect.element) ? effect.element : "physical",
        fixedMultiplier: Math.max(0, Number(effect.fixedMultiplier ?? 4.5)),
        tickMultiplier: Math.max(0, Number(effect.tickMultiplier ?? 0)),
        tickIntervalSeconds: Math.max(0.0001, Number(effect.tickIntervalSeconds ?? 1)),
        defaultDurationSeconds: Math.max(0, Number(effect.defaultDurationSeconds ?? 10)),
    }
}

function rawAnomalyCatalogEffects(payload = {}) {
    if (Array.isArray(payload.effects)) {
        return payload.effects
    }
    return [
        ...(payload.anomalyEffects ?? []).map(effect => ({
            ...effect,
            settlementType: "attribute",
        })),
        ...(payload.turbulenceEffects ?? []).map(effect => ({ ...effect, settlementType: "turbulence" })),
        ...(payload.disorderEffects ?? []).map(effect => ({
            ...effect,
            settlementType: "disorder",
        })),
    ]
}

function normalizeAnomalyCatalogPayload(payload = {}) {
    const effects = rawAnomalyCatalogEffects(payload)
    const anomalyEffects = effects
        .filter(effect => effect?.settlementType !== "disorder" && effect?.settlementType !== "turbulence" && effect?.maintenanceType !== "disorder" && effect?.maintenanceType !== "turbulence")
        .map(effect => normalizeAnomalyCatalogEffect(effect))
    const turbulenceEffects = effects
        .filter(effect => effect?.settlementType === "turbulence" || effect?.maintenanceType === "turbulence")
        .map(effect => normalizeTurbulenceCatalogEffect(effect))
    const disorderEffects = effects
        .filter(effect => effect?.settlementType === "disorder" || effect?.maintenanceType === "disorder")
        .map(effect => normalizeDisorderCatalogEffect(effect))
    return {
        anomalyEffects,
        turbulenceEffects,
        turbulenceMultipliers: Array.isArray(payload.turbulenceMultipliers)
            ? structuredClone(payload.turbulenceMultipliers)
            : [],
        disorderEffects,
        anomalySettlementEffects: [
            ...anomalyEffects,
            ...turbulenceEffects,
            ...disorderEffects,
        ],
    }
}

function buildMaps(catalog) {
    const agents = new Map(catalog.agents.map(agent => [agent.id, agent]))
    const wEngines = new Map(catalog.wEngines.map(item => [item.id, item]))
    for (const item of catalog.wEngines ?? []) {
        for (const legacyId of item.legacyIds ?? []) {
            if (legacyId && !wEngines.has(legacyId)) {
                wEngines.set(legacyId, item)
            }
        }
    }
    const sets = new Map(catalog.driveDiscSets.map(item => [item.id, item]))
    const combatBuffs = new Map((catalog.combatBuffs ?? []).map(item => [item.id, item]))
    const agentSkills = new Map((catalog.agentSkills ?? []).map(item => [item.id, item]))
    const agentSkillsByAgent = new Map((catalog.agentSkills ?? []).map(item => [item.agentId, item]))
    const anomalyEffects = new Map((catalog.anomalyEffects ?? []).map(item => [item.id, item]))
    const turbulenceEffects = new Map((catalog.turbulenceEffects ?? []).map(item => [item.id, item]))
    const disorderEffects = new Map((catalog.disorderEffects ?? []).map(item => [item.id, item]))
    const anomalySettlementEffects = new Map((catalog.anomalySettlementEffects ?? [
        ...(catalog.anomalyEffects ?? []),
        ...(catalog.disorderEffects ?? []),
    ]).map(item => [`${item.settlementType ?? "attribute"}:${item.id}`, item]))
    return {
        agentsMap: agents,
        wEnginesMap: wEngines,
        driveDiscSetsMap: sets,
        combatBuffsMap: combatBuffs,
        agentSkillsMap: agentSkills,
        agentSkillsByAgentMap: agentSkillsByAgent,
        anomalyEffectsMap: anomalyEffects,
        turbulenceEffectsMap: turbulenceEffects,
        disorderEffectsMap: disorderEffects,
        anomalySettlementEffectsMap: anomalySettlementEffects,
    }
}

function catalogItemVisible(item = {}) {
    return item?.hidden !== true
}

function visibleTeammateCombatBuffGroups(groups = []) {
    return groups
        .filter(catalogItemVisible)
        .map(group => ({
            ...group,
            buffs: (group.buffs ?? [])
                .filter(catalogItemVisible)
                .map(buff => normalizeTeammateCombatBuffForGroup(group, buff)),
        }))
        .filter(group => group.buffs.length > 0)
}

function normalizeTeammateCombatBuffForGroup(teammate = {}, buff = {}) {
    const sourceLabel = buff.source ?? buff.sourceLabel ?? {}
    const description = buff.description ?? buff.conditionLabel ?? null
    return {
        ...buff,
        sourceType: "teammate",
        sourceCategory: "agent",
        sourceKind: "teammate",
        ownerId: teammate.id,
        ownerName: teammate.name,
        teammateId: teammate.id,
        teammateName: teammate.name,
        teammateImages: teammate.images ?? null,
        runtimeParameters: buff.runtimeParameters ?? [],
        source: buff.source ?? sourceLabel,
        sourceLabel,
        name: buff.name ?? nameWithSource(teammate.name, sourceLabel),
        description,
        conditionLabel: buff.conditionLabel ?? description,
        scope: buff.scope ?? "inCombat",
    }
}

const RELEASE_SOURCE_INHERITED_MODIFIER_KINDS = new Set([
    "anomalyDamageBonus",
    "alienationCoefficientBonus",
    "dmgBonus",
    ...DAMAGE_ELEMENTS.map(element => `${element}Dmg`),
    "enemyDefReduction",
    ...ELEMENT_DEF_IGNORE_STATS,
    "penRatio",
    "enemyResReduction",
    ...Object.values(RES_REDUCTION_KEY_BY_ELEMENT),
    ALL_RES_IGNORE_KEY,
    ...Object.values(RES_IGNORE_KEY_BY_ELEMENT),
    "stunDmgMultiplierBonus",
    "stunDmgMultiplierBonusAlways",
    "stunDmgMultiplierBonusCapAlways",
])

function damageModifierAppliesToCompiledEvent(modifier, event) {
    if (isReleaseSettlement(event)) {
        const isExplicitReleaseModifier = Array.isArray(modifier?.appliesTo?.settlementTypes)
            && modifier.appliesTo.settlementTypes.includes("release")
        if (isExplicitReleaseModifier) {
            return damageModifierAppliesTo(modifier, event)
        }
        if (!RELEASE_SOURCE_INHERITED_MODIFIER_KINDS.has(modifier?.kind)
            || !isReleaseSourceModifier(modifier)) {
            return false
        }
        return damageModifierAppliesTo(modifier, {
            ...event,
            settlementType: "attribute",
            anomalyVariant: "normal",
        })
    }
    return damageModifierAppliesTo(modifier, event)
}

function activeCatalogBuffsForInput(catalog, activeBuffIds, combatInput) {
    return (catalog.combatBuffs ?? []).filter(buff => activeBuffIds.has(buff.id)).map(buff => {
        if (buff.sourceType !== "teammate") return buff
        const cinema = combatInput.teammateCinemaLevels?.[buff.teammateId]
        const resolved = materializeTeammateSkillBuff(buff, cinema)
        return resolved === buff ? buff : { ...resolved, name: nameWithSource(buff.teammateName, resolved.source) }
    })
}

function combatBuffRuntimeInput(buff = {}, runtimeInputs = {}) {
    const ownRuntime = mergeLegacySplitBuffRuntimeInput(buff.id, runtimeInputs)
    const legacyGroupRuntime = buff.teammateId
        ? runtimeInputs?.[`teammate:${buff.teammateId}`] ?? {}
        : {}
    const rawParameters = {
        ...runtimeParameterDefaults(buff),
        ...(legacyGroupRuntime?.parameters ?? {}),
        ...(ownRuntime?.parameters ?? {}),
    }
    const parameters = Object.fromEntries((buff.runtimeParameters ?? []).flatMap(definition => {
        const id = String(definition?.id ?? "").trim()
        if (!id) return []
        return [[id, normalizedRuntimeParameterValue(definition, rawParameters[id])]]
    }))
    return {
        ...ownRuntime,
        ...(Object.keys(parameters).length ? { parameters } : {}),
    }
}

function resolveDefaultAgentId(defaultAgentId, displayAgents = []) {
    const candidate = typeof defaultAgentId === "string" ? defaultAgentId.trim() : ""
    if (candidate && displayAgents.some(agent => agent?.id === candidate)) {
        return candidate
    }
    return null
}

function visibleCatalogCollections(catalog = {}) {
    const displayAgents = (catalog.agents ?? []).filter(catalogItemVisible)
    return {
        defaultAgentId: resolveDefaultAgentId(catalog.defaultAgentId, displayAgents),
        displayAgents,
        displayWEngines: (catalog.wEngines ?? []).filter(catalogItemVisible),
        displayDriveDiscSets: (catalog.driveDiscSets ?? []).filter(catalogItemVisible),
        displayCombatBuffs: (catalog.combatBuffs ?? []).filter(catalogItemVisible),
        displayTeammateCombatBuffGroups: visibleTeammateCombatBuffGroups(catalog.teammateCombatBuffGroups ?? []),
        displayTeammateCombatBuffs: (catalog.teammateCombatBuffs ?? []).filter(catalogItemVisible),
        displayFieldCombatBuffs: (catalog.fieldCombatBuffs ?? []).filter(catalogItemVisible),
        displayBossCombatBuffs: (catalog.bossCombatBuffs ?? []).filter(catalogItemVisible),
        displaySystemCombatBuffs: (catalog.systemCombatBuffs ?? []).filter(catalogItemVisible),
    }
}

function applyEffectSet(bonusTotals, effect, label, appliedEffects, ignoredEffects) {
    const normalized = normalizeEffect(effect)
    if (!normalized) {
        return
    }

    const isOutOfCombat = normalized.scope === "outOfCombat" && normalized.condition == null && normalized.appliesToOutOfCombatPanel !== false
    if (!isOutOfCombat) {
        ignoredEffects?.push(label)
        return
    }

    for (const stat of normalized.stats) {
        addBonus(bonusTotals, stat.stat, stat.value, stat.mode)
    }

    if (!appliedEffects) {
        return
    }

    appliedEffects.push({
        key: label,
        scope: normalized.scope,
        condition: normalized.condition,
        stats: normalized.stats.map(stat => ({
            ...stat,
            value: toCalcValue(stat.stat, stat.value, stat.mode),
        })),
    })
}

function resolveOutOfCombatEffectStats(effect, agent, panel) {
    if (!effect) {
        return []
    }
    const normalized = normalizeEffect(effect, {}, {
        scope: "outOfCombat",
        agent,
        outOfCombat: { panel },
    })
    return normalized?.stats ?? []
}

function applyOutOfCombatEffectToPanel(panel, effect, agent, appliedEffects, key) {
    const stats = resolveOutOfCombatEffectStats(effect, agent, panel)
    for (const stat of stats) {
        if (!Object.prototype.hasOwnProperty.call(panel, stat.stat)) {
            continue
        }
        panel[stat.stat] += toCalcValue(stat.stat, stat.value, stat.mode)
    }
    if (stats.length && appliedEffects) {
        appliedEffects.push({
            key,
            scope: "outOfCombat",
            condition: null,
            stats: stats.map(stat => ({
                ...stat,
                value: toCalcValue(stat.stat, stat.value, stat.mode),
            })),
        })
    }
}

function applyOutOfCombatEffectToPanelValues(panelValues, effect, agent) {
    const panel = densePanelProxy(panelValues)
    const stats = resolveOutOfCombatEffectStats(effect, agent, panel)
    for (const stat of stats) {
        const index = PANEL_KEY_LOOKUP[stat.stat]
        if (index !== undefined) {
            panelValues[index] += toCalcValue(stat.stat, stat.value, stat.mode)
        }
    }
}

function evaluateDerivedOutOfCombatRule(entry, rawSourceValue) {
    const sourceValue = rawSourceValue * entry.sourceScale
    const uncappedValue = sourceValue * entry.ratio
    const cappedValue = entry.hasCap ? Math.min(uncappedValue, entry.cap) : uncappedValue
    const value = cappedValue * entry.coverage
    return Number.isFinite(value) ? toCalcValue(entry.stat, value, entry.mode) : 0
}

function compileOutOfCombatEffect(effect, agent) {
    if (!effect) {
        return { hasRules: false, fallback: false, affectedStats: null, rulesByStat: null, allRules: [] }
    }
    const scope = "outOfCombat"
    const normalizedRuntimeInput = normalizeEffectRuntimeInput(effect, {})
    const staticContext = { scope, agent, deferOutOfCombatStatRequirements: true }
    const matchingRules = effectRules(effect)
        .filter(rule => effectRuleEnabled(rule, normalizedRuntimeInput))
        .filter(rule => effectRuleMatchesScope(rule, effect, scope))
        .filter(rule => effectRuleRequirementMatches(rule, staticContext))
        .filter(rule => !isDeferredInCombatFormula(rule, effect, scope))
        .filter(rule => !isRuleEventModifier(rule))

    if (!matchingRules.length) {
        return { hasRules: false, fallback: false, affectedStats: null, rulesByStat: null, allRules: [] }
    }

    const compiledRules = []
    const rulesByStat = new Map()
    for (const rule of matchingRules) {
        const type = rule.type ?? "fixed"
        if (type === "formula" || type === "damageModifier" || hasOutOfCombatStatRequirement(rule)) {
            return { hasRules: true, fallback: true, affectedStats: null, rulesByStat: null, allRules: [] }
        }
        const stat = canonicalBuffStat(rule.stat)
        if (!stat) {
            continue
        }
        const mode = rule.mode ?? "flat"
        const panelIndex = PANEL_KEY_LOOKUP[stat]
        if (type === "derived" && rule.source?.kind === "outOfCombatStat") {
            const sourceStat = rule.source.stat
            const sourcePanelIndex = PANEL_KEY_LOOKUP[sourceStat]
            const entry = {
                kind: "derivedOutOfCombat",
                stat,
                mode,
                panelIndex,
                sourceStat,
                sourcePanelIndex,
                sourceScale: isStoredPercentStat(sourceStat, rule.source.unit) ? 100 : 1,
                ratio: Number(rule.ratio ?? rule.ratioPct ?? 0) / 100,
                hasCap: Number.isFinite(Number(rule.cap)),
                cap: Number.isFinite(Number(rule.cap)) ? Number(rule.cap) : 0,
                coverage: coverageFromRuntime(rule, effect, normalizedRuntimeInput),
            }
            compiledRules.push(entry)
            if (!rulesByStat.has(stat)) {
                rulesByStat.set(stat, [])
            }
            rulesByStat.get(stat).push(entry)
        } else {
            const resolved = resolveEffectRule(rule, effect, normalizedRuntimeInput, staticContext)
            if (!Number.isFinite(Number(resolved.value))) {
                continue
            }
            const calcDelta = toCalcValue(stat, resolved.value, mode)
            if (calcDelta === 0) {
                continue
            }
            const entry = {
                kind: "constant",
                stat,
                panelIndex,
                calcDelta,
            }
            compiledRules.push(entry)
            if (!rulesByStat.has(stat)) {
                rulesByStat.set(stat, [])
            }
            rulesByStat.get(stat).push(entry)
        }
    }

    if (!compiledRules.length) {
        return { hasRules: false, fallback: false, affectedStats: null, rulesByStat: null, allRules: [] }
    }

    return {
        hasRules: true,
        fallback: false,
        affectedStats: new Set(rulesByStat.keys()),
        rulesByStat,
        allRules: compiledRules,
    }
}

function applyCompiledOutOfCombatEffectToPanelValues(panelValues, compiled, deltaBuffer, effect, agent) {
    if (!compiled.hasRules) {
        return
    }
    if (compiled.fallback) {
        applyOutOfCombatEffectToPanelValues(panelValues, effect, agent)
        return
    }
    const rules = compiled.allRules
    if (rules.length === 1) {
        const entry = rules[0]
        if (entry.panelIndex === undefined) {
            return
        }
        const delta = entry.kind === "constant"
            ? entry.calcDelta
            : evaluateDerivedOutOfCombatRule(
                entry,
                entry.sourcePanelIndex !== undefined ? Number(panelValues[entry.sourcePanelIndex] ?? 0) : 0,
            )
        panelValues[entry.panelIndex] += delta
        return
    }
    for (let i = 0; i < rules.length; i += 1) {
        const entry = rules[i]
        deltaBuffer[i] = entry.kind === "constant"
            ? entry.calcDelta
            : evaluateDerivedOutOfCombatRule(
                entry,
                entry.sourcePanelIndex !== undefined ? Number(panelValues[entry.sourcePanelIndex] ?? 0) : 0,
            )
    }
    for (let i = 0; i < rules.length; i += 1) {
        const entry = rules[i]
        if (entry.panelIndex !== undefined) {
            panelValues[entry.panelIndex] += deltaBuffer[i]
        }
    }
}

function wEngineEffectData(wEngine) {
    if (wEngine?.effect) {
        return wEngine.effect
    }

    if (wEngine?.passive) {
        return {
            name: wEngine.passive.name,
            description: null,
            requirement: wEngine.specialty
                ? {
                    specialty: wEngine.specialty,
                }
                : null,
            buff: wEngine.passive,
        }
    }

    return null
}

function wEngineEffectSelfBuff(wEngine) {
    const effect = wEngineEffectData(wEngine)
    return effect?.selfBuff ?? effect?.buff ?? null
}

function wEngineEffectTeamBuff(wEngine) {
    return wEngineEffectData(wEngine)?.teamBuff ?? null
}

function wEngineEffectBuff(wEngine) {
    return wEngineEffectSelfBuff(wEngine)
}

function wEngineSelfBuffKey(wEngine) {
    return `wEngine:${wEngine.id}.self`
}

function wEngineTeamBuffKey(wEngine) {
    return `wEngine:${wEngine.id}.team`
}

function wEngineCombatBuffEntries(wEngine) {
    const effectData = wEngineEffectData(wEngine)
    return [
        {
            key: wEngineSelfBuffKey(wEngine),
            effect: wEngineEffectSelfBuff(wEngine),
            sourceType: "wEngine",
            name: effectData?.name ?? wEngine.name,
            conditionLabel: wEngineEffectSelfBuff(wEngine)?.condition,
            requiresCurrentWearer: true,
        },
        {
            key: wEngineTeamBuffKey(wEngine),
            effect: wEngineEffectTeamBuff(wEngine),
            sourceType: "wEngineTeam",
            name: effectData?.name ?? wEngine.name,
            conditionLabel: wEngineEffectTeamBuff(wEngine)?.condition,
            requiresCurrentWearer: true,
        },
    ].filter(entry => entry.effect)
}

function driveDiscFourPiece(set) {
    return set?.fourPiece ?? null
}

function driveDiscTwoPieceCombatBuff(set) {
    const twoPiece = set?.twoPiece ?? null
    const effects = effectRules(twoPiece).filter(isRuleEventModifier)
    return effects.length
        ? {
            ...twoPiece,
            scope: "inCombat",
            appliesToOutOfCombatPanel: false,
            effects,
        }
        : null
}

function driveDisc2pcKey(setId) {
    return `driveDisc2pc:${setId}`
}

function legacyFourPieceBuff(fourPiece) {
    if (!fourPiece || fourPiece.selfBuff || !effectRules(fourPiece).length) {
        return null
    }

    return {
        scope: "inCombat",
        condition: fourPiece.condition ?? null,
        durationSeconds: fourPiece.durationSeconds ?? null,
        cooldownSeconds: fourPiece.cooldownSeconds ?? null,
        appliesToOutOfCombatPanel: false,
        ...(fourPiece.coverage ? { coverage: fourPiece.coverage } : {}),
        effects: effectRules(fourPiece),
    }
}

function driveDiscFourPieceSelfBuff(set) {
    const fourPiece = driveDiscFourPiece(set)
    const buff = fourPiece?.selfBuff ?? legacyFourPieceBuff(fourPiece)
    return effectRules(buff).length ? { ...buff, scope: "inCombat" } : null
}

function driveDiscFourPieceTeamBuff(set) {
    const buff = driveDiscFourPiece(set)?.teamBuff ?? null
    return effectRules(buff).length ? { ...buff, scope: "inCombat" } : null
}

function driveDiscWearerRequirementMatches(effect, agent) {
    const req = effect?.wearerRequirement
    if (!req || typeof req !== "object") {
        return true
    }
    if (req.specialty && String(agent?.specialty ?? "") !== String(req.specialty)) {
        return false
    }
    if (req.attribute && String(agent?.attribute ?? "") !== String(req.attribute)) {
        return false
    }
    return true
}

function resolveEmberActiveCinemaLevels(agent, cinemaLevel, combatInput) {
    if (!Array.isArray(combatInput?.activeBuffIds)) {
        return null
    }
    const activeBuffIds = new Set(combatInput.activeBuffIds)
    const activeLevels = new Set()
    for (const level of [2, 4, 6]) {
        if (Number(cinemaLevel ?? 0) >= level && activeBuffIds.has(`agent:${agent.id}.cinema.${level}`)) {
            activeLevels.add(level)
        }
    }
    return activeLevels
}

function driveDisc4pcSelfKey(setId) {
    return `driveDisc4pc:${setId}.self`
}

function driveDisc4pcTeamKey(setId) {
    return `driveDisc4pc:${setId}.team`
}

function driveDisc4pcLegacyKey(setId) {
    return `driveDisc4pc:${setId}`
}

function cinemaBuffName(buff = {}) {
    const level = Number(buff.cinemaLevel)
    const prefix = Number.isInteger(level) ? `影画${level}` : "影画"
    const zhName = buff.cinemaName?.zhCN ?? buff.name?.zhCN ?? ""
    const enName = buff.cinemaName?.en ?? buff.name?.en ?? ""
    const name = {
        zhCN: [prefix, zhName].filter(Boolean).join("｜"),
    }
    if (enName) {
        name.en = [prefix, enName].filter(Boolean).join(" | ")
    }
    return name
}

function agentCombatBuffEntries(agent, coreSkillLevel, potentialLevel) {
    const combatBuffs = agent?.combatBuffs ?? {}
    const fixedEntries = [
        ["corePassive", combatBuffs.corePassive],
        ["additionalAbility", combatBuffs.additionalAbility],
    ]
        .filter(([, buff]) => buff)
        .map(([key, buff]) => {
            const coreMaterializedBuff = key === "corePassive"
                ? materializeCorePassiveScalingEffect(buff, agent, coreSkillLevel)
                : buff
            const materializedBuff = materializePotentialVisionEffect(
                coreMaterializedBuff,
                agent,
                potentialLevel,
            )
            return {
                id: `agent:${agent.id}.${key}`,
                key,
                buff: materializedBuff,
                name: materializedBuff.name,
                conditionLabel: materializedBuff.conditionLabel,
            }
        })
    const skillEntries = (Array.isArray(combatBuffs.skillBuffs) ? combatBuffs.skillBuffs : [])
        .filter(buff => buff)
        .map(buff => materializeCorePassiveScalingEffect(buff, agent, coreSkillLevel))
        .map(buff => materializePotentialVisionEffect(buff, agent, potentialLevel))
        .map(buff => ({
            id: `agent:${agent.id}.skill.${buff.id}`,
            key: `skill.${buff.id}`,
            buff,
            name: buff.name,
            conditionLabel: buff.conditionLabel ?? buff.description ?? null,
        }))
    const cinemaEntries = (combatBuffs.cinemaBuffs ?? [])
        .filter(buff => buff)
        .map(buff => {
            const materializedBuff = materializePotentialVisionEffect(buff, agent, potentialLevel)
            return {
                id: `agent:${agent.id}.cinema.${buff.cinemaLevel}`,
                key: `cinema.${buff.cinemaLevel}`,
                buff: materializedBuff,
                name: materializedBuff.name ?? cinemaBuffName(materializedBuff),
                conditionLabel: materializedBuff.conditionLabel ?? materializedBuff.description ?? null,
            }
        })
    return [...fixedEntries, ...skillEntries, ...cinemaEntries]
}

function nameWithSource(teammateName, sourceLabel) {
    const name = {
        zhCN: [teammateName?.zhCN, sourceLabel?.zhCN].filter(Boolean).join("｜"),
    }
    if (teammateName?.en || sourceLabel?.en) {
        name.en = [teammateName?.en, sourceLabel?.en].filter(Boolean).join(" | ")
    }
    return name
}

function flattenTeammateCombatBuffs(teammates) {
    return (teammates ?? []).flatMap(teammate =>
        (teammate.buffs ?? []).map(buff => normalizeTeammateCombatBuffForGroup(teammate, buff))
    )
}

function flattenFieldCombatBuffs(fieldBuffs) {
    return (fieldBuffs ?? []).map(buff => {
        const sourceLabel = buff.source ?? buff.sourceLabel ?? null
        const description = buff.description ?? buff.conditionLabel ?? null
        return {
            ...buff,
            sourceType: "field",
            sourceCategory: "field",
            sourceKind: "field",
            sourceLabel,
            period: buff.period ?? null,
            description,
            conditionLabel: buff.conditionLabel ?? description,
            scope: buff.scope ?? "inCombat",
        }
    })
}

function bossBuffName(buff = {}) {
    const name = {
        zhCN: [
            buff.bossName?.zhCN ?? buff.name?.zhCN,
            buff.bossSource?.zhCN ?? buff.source?.zhCN,
        ].filter(Boolean).join("｜"),
    }
    if (buff.bossName?.en || buff.name?.en || buff.bossSource?.en || buff.source?.en) {
        name.en = [
            buff.bossName?.en ?? buff.name?.en,
            buff.bossSource?.en ?? buff.source?.en,
        ].filter(Boolean).join(" | ")
    }
    return name
}

function flattenBossCombatBuffs(bossBuffs) {
    return (bossBuffs ?? []).map(buff => {
        const bossSource = buff.bossSource ?? buff.source ?? buff.sourceLabel ?? null
        const description = buff.description ?? buff.conditionLabel ?? null
        return {
            ...buff,
            sourceType: "boss",
            sourceCategory: "boss",
            sourceKind: "boss",
            bossSource,
            sourceLabel: bossSource,
            name: buff.name ?? bossBuffName(buff),
            description,
            conditionLabel: buff.conditionLabel ?? description,
            scope: buff.scope ?? "inCombat",
        }
    })
}

function legacyCombatBuffBuckets(buffs) {
    const buckets = {
        fieldBuffs: [],
        bossBuffs: [],
        systemBuffs: [],
    }

    for (const buff of buffs ?? []) {
        if (buff?.sourceType === "field") {
            buckets.fieldBuffs.push(buff)
        } else if (buff?.sourceType === "boss") {
            buckets.bossBuffs.push(buff)
        } else {
            buckets.systemBuffs.push(buff)
        }
    }

    return buckets
}

function collectMissingAtkPctBasis(violations, sourceType, label, effect) {
    const isImplicitInCombat = sourceType === "driveDisc4pc"
    if (!REQUIRED_ATK_PCT_BASIS_SOURCE_TYPES.has(sourceType) || (!isImplicitInCombat && effect?.scope !== "inCombat")) {
        return
    }

    effectRules(effect).forEach((rule, index) => {
        if (rule.stat === "atkPct" && (rule.mode ?? "flat") === "pct" && !rule.basis) {
            violations.push(`${label}.effects[${index}]`)
        }
    })
}

function collectCinemaBuffViolations(violations, agent) {
    const cinemaBuffs = agent?.combatBuffs?.cinemaBuffs
    if (cinemaBuffs === undefined || cinemaBuffs === null) {
        return
    }
    if (!Array.isArray(cinemaBuffs)) {
        violations.push(`agent:${agent.id}.combatBuffs.cinemaBuffs must be an array`)
        return
    }

    const seenLevels = new Set()
    cinemaBuffs.forEach((buff, index) => {
        const level = Number(buff?.cinemaLevel)
        const label = `agent:${agent.id}.combatBuffs.cinemaBuffs[${index}].cinemaLevel`
        if (!Number.isInteger(level) || level < 1 || level > 6) {
            violations.push(`${label} must be an integer from 1 to 6`)
            return
        }
        if (seenLevels.has(level)) {
            violations.push(`${label} duplicates cinema ${level}`)
            return
        }
        seenLevels.add(level)
    })
}

function validateCatalogModeling(catalog) {
    const violations = []

    for (const agent of catalog.agents ?? []) {
        collectCinemaBuffViolations(violations, agent)
        for (const entry of agentCombatBuffEntries(agent)) {
            collectMissingAtkPctBasis(violations, "self", entry.id, entry.buff)
        }
    }

    for (const wEngine of catalog.wEngines ?? []) {
        collectMissingAtkPctBasis(violations, "wEngine", wEngineSelfBuffKey(wEngine), wEngineEffectSelfBuff(wEngine))
        collectMissingAtkPctBasis(violations, "wEngineTeam", wEngineTeamBuffKey(wEngine), wEngineEffectTeamBuff(wEngine))
    }

    for (const set of catalog.driveDiscSets ?? []) {
        collectMissingAtkPctBasis(violations, "driveDisc4pc", driveDisc4pcSelfKey(set.id), driveDiscFourPieceSelfBuff(set))
        collectMissingAtkPctBasis(violations, "driveDisc4pcTeam", driveDisc4pcTeamKey(set.id), driveDiscFourPieceTeamBuff(set))
    }

    for (const buff of catalog.combatBuffs ?? []) {
        collectMissingAtkPctBasis(violations, buff.sourceType, buff.id, buff)
    }

    if (violations.length) {
        throw new Error(`Catalog modeling violations: ${violations.join(", ")}`)
    }
}

function applyCombatEffect({ bonusTotals, effect, key, name, sourceType, conditionLabel, outOfCombat, runtimeInput, buffModifiers, activeEffects, ignoredEffects, agent, exclusiveGroups }) {
    const exclusiveGroup = String(effect?.exclusiveGroup ?? "").trim()
    if (exclusiveGroup && exclusiveGroups?.has(exclusiveGroup)) {
        ignoredEffects?.push({ key, sourceType, reason: "exclusiveGroup", exclusiveGroup })
        return
    }
    const normalized = normalizeEffect(effect, runtimeInput, {
        sourceKey: key,
        buffModifiers,
        agent,
        outOfCombat,
    })
    if (!normalized) {
        ignoredEffects?.push({
            key,
            sourceType,
            reason: "missingEffect",
        })
        return
    }

    if (normalized.scope !== "inCombat") {
        ignoredEffects?.push({
            key,
            sourceType,
            scope: normalized.scope,
            reason: "notInCombat",
        })
        return
    }

    const missingBasisStat = missingRequiredCombatBasis(normalized.stats, sourceType)
    if (missingBasisStat) {
        ignoredEffects?.push({
            key,
            sourceType,
            reason: "missingAtkPctBasis",
            stat: missingBasisStat.stat,
        })
        return
    }

    const resolvedStats = activeEffects ? [] : null
    for (const stat of normalized.stats) {
        addCombatStat(bonusTotals, stat, sourceType, outOfCombat, resolvedStats)
    }
    const resolvedDamageModifiers = normalized.damageModifiers.map(modifier => ({
        ...modifier,
        sourceKey: key,
        sourceType,
    }))
    bonusTotals.damageModifiers.push(...resolvedDamageModifiers)
    const dynamicFormulas = normalized.dynamicFormulas.map(rule => ({
        rule,
        effect,
        runtimeInput,
        sourceKey: key,
        sourceType,
        sourceName: name ?? normalized.name,
        buffModifiers,
        agent,
        activeEffect: null,
    }))
    bonusTotals.dynamicFormulas ??= []
    bonusTotals.dynamicFormulas.push(...dynamicFormulas)
    if (exclusiveGroup) {
        exclusiveGroups?.add(exclusiveGroup)
    }

    if (!activeEffects) {
        return
    }

    const activeEffect = {
        key,
        name: name ?? normalized.name,
        sourceType,
        scope: normalized.scope,
        condition: normalized.condition,
        conditionLabel: conditionLabel ?? effect.conditionLabel ?? normalized.condition ?? null,
        stats: normalized.stats.map(stat => ({
            ...stat,
            value: toCalcValue(stat.stat, stat.value, stat.mode),
        })),
        effects: normalized.effects,
        buffModifiers: normalized.buffModifiers,
        coverage: normalized.coverage,
        runtime: normalized.runtime,
        resolvedStats,
        resolvedDamageModifiers,
        resolvedDynamicFormulas: [],
    }
    activeEffects.push(activeEffect)
    for (const dynamicFormula of dynamicFormulas) {
        dynamicFormula.activeEffect = activeEffect
    }
}

function collectActiveBuffModifiers({
    activeCatalogBuffs = [],
    activeAgentBuffs = [],
    activeCurrentWEngineEntries = [],
    activeTeamWEngineEntries = [],
    activeDriveDisc4pcIds = [],
    teammateDriveDiscSetIds = [],
    driveDiscSets = new Map(),
    setCounts = new Map(),
    getSetCount = null,
    currentWEngineRequirement = null,
    agent = null,
} = {}) {
    const modifiers = []
    const readSetCount = typeof getSetCount === "function"
        ? getSetCount
        : setId => setCounts.get(setId) ?? 0

    for (const buff of activeCatalogBuffs) {
        modifiers.push(...collectBuffModifiers(buff, {
            key: buff.id,
            name: buff.name,
            sourceType: buff.sourceType ?? "manual",
        }))
    }

    for (const entry of activeAgentBuffs) {
        modifiers.push(...collectBuffModifiers(entry.buff, {
            key: entry.id,
            name: entry.name,
            sourceType: "self",
        }))
    }

    for (const entry of activeCurrentWEngineEntries) {
        if (entry.requiresCurrentWearer && currentWEngineRequirement && currentWEngineRequirement !== agent?.specialty) {
            continue
        }

        modifiers.push(...collectBuffModifiers(entry.effect, {
            key: entry.key,
            name: entry.effect?.name ?? entry.name,
            sourceType: entry.sourceType,
        }))
    }

    for (const entry of activeTeamWEngineEntries) {
        modifiers.push(...collectBuffModifiers(entry.teamBuff, {
            key: entry.key,
            name: entry.teamBuff?.name ?? wEngineEffectData(entry.sourceWEngine)?.name ?? entry.sourceWEngine?.name,
            sourceType: "wEngineTeam",
        }))
    }

    for (const activeId of activeDriveDisc4pcIds) {
        const rawKey = String(activeId).slice("driveDisc4pc:".length)
        const [setId, part = "self"] = rawKey.split(".")
        const set = driveDiscSets.get(setId)
        const count = readSetCount(setId)
        if (!set || count < 4) {
            continue
        }

        const effect = part === "team"
            ? driveDiscFourPieceTeamBuff(set)
            : driveDiscFourPieceSelfBuff(set)
        if (!driveDiscWearerRequirementMatches(effect, agent)) {
            continue
        }
        modifiers.push(...collectBuffModifiers(effect, {
            key: activeId,
            name: set.name,
            sourceType: part === "team" ? "driveDisc4pcTeam" : "driveDisc4pc",
        }))
    }

    teammateDriveDiscSetIds.forEach((setId, index) => {
        if (!setId) {
            return
        }

        const set = driveDiscSets.get(setId)
        if (!set) {
            return
        }

        const key = `teammateDriveDisc4pc:${index + 1}:${setId}`
        const teamBuff = driveDiscFourPieceTeamBuff(set)
        modifiers.push(...collectBuffModifiers(teamBuff, {
            key,
            name: set.name,
            sourceType: "driveDisc4pcTeam",
        }))
    })

    return modifiers
}

function indexedSetCountGetter(setCountValues, setIds = [], setIndexById = null) {
    return setId => {
        const mappedIndex = setIndexById?.get?.(setId)
        const index = mappedIndex !== undefined
            ? mappedIndex
            : Array.isArray(setIds)
                ? setIds.indexOf(setId)
                : -1
        return index >= 0 ? Number(setCountValues?.[index] ?? 0) : 0
    }
}

function addIndexedStatTotals(bonusTotals, statValues = [], statIds = []) {
    const length = Math.min(statValues.length ?? 0, statIds.length ?? 0)
    for (let index = 0; index < length; index += 1) {
        const value = Number(statValues[index] ?? 0)
        if (value !== 0) {
            addBonus(bonusTotals, statIds[index], value)
        }
    }
}

function addBonusArrayValue(totals, keyIndex, stat, value, mode) {
    const key = BONUS_KEY_MAP[stat]
    const index = keyIndex.get(key)
    if (index === undefined) {
        return
    }
    totals[index] += toCalcValue(stat, value, mode)
}

function addBonusArrayCalcValue(totals, keyIndex, stat, value) {
    const key = BONUS_KEY_MAP[stat]
    const index = keyIndex.get(key)
    if (index === undefined) {
        return
    }
    totals[index] += Number(value ?? 0)
}

function denseValue(values, keyIndex, key) {
    const index = keyIndex === BONUS_KEY_INDEX ? BONUS_KEY_LOOKUP[key] : keyIndex.get(key)
    return index === undefined ? 0 : Number(values[index] ?? 0)
}

function compileDenseOutOfCombatSetBonuses(driveDiscSets = new Map(), setIds = []) {
    return (setIds ?? []).map(setId => {
        const set = driveDiscSets.get(setId)
        const normalized = normalizeEffect(set?.twoPiece)
        if (
            !normalized
            || normalized.scope !== "outOfCombat"
            || normalized.condition != null
            || normalized.appliesToOutOfCombatPanel === false
        ) {
            return []
        }
        return normalized.stats
            .map(stat => {
                const key = BONUS_KEY_MAP[stat.stat]
                const index = BONUS_KEY_INDEX.get(key)
                return index === undefined
                    ? null
                    : { index, stat: stat.stat, value: toCalcValue(stat.stat, stat.value, stat.mode) }
            })
            .filter(Boolean)
    })
}

function addDenseSetBonuses(bonusTotals, setCountValues = [], compiledSetBonuses = []) {
    const length = Math.min(setCountValues.length ?? 0, compiledSetBonuses.length ?? 0)
    for (let index = 0; index < length; index += 1) {
        if (Number(setCountValues[index] ?? 0) < 2) {
            continue
        }
        for (const stat of compiledSetBonuses[index] ?? []) {
            bonusTotals[stat.index] += stat.value
        }
    }
}

function setCountsSignature(setCounts = new Map()) {
    return [...setCounts.entries()]
        .filter(([, count]) => Number(count ?? 0) > 0)
        .sort(([left], [right]) => String(left).localeCompare(String(right)))
        .map(([setId, count]) => `${setId}:${Number(count ?? 0)}`)
        .join("|")
}

function indexedSetCountsSignature(setCountValues = [], setIds = []) {
    const entries = []
    const length = Math.min(setCountValues.length ?? 0, setIds.length ?? 0)
    for (let index = 0; index < length; index += 1) {
        const count = Number(setCountValues[index] ?? 0)
        if (count > 0) {
            entries.push(`${setIds[index]}:${count}`)
        }
    }
    return entries.sort().join("|")
}

function combatFlatFromPct(totals, outOfCombat) {
    return {
        hp: (outOfCombat.base.hp * totals.hpPctBase) + (outOfCombat.panel.hp * totals.hpPctOutOfCombat),
        atk: (outOfCombat.base.atk * totals.atkPctBase) + (outOfCombat.panel.atk * totals.atkPctOutOfCombat),
        def: (outOfCombat.base.def * totals.defPctBase) + (outOfCombat.panel.def * totals.defPctOutOfCombat),
    }
}

function calculateCombatPanelFromTotals(agent, outOfCombat, bonusTotals) {
    const panel = {
        ...createPanel(),
        ...outOfCombat.panel,
    }

    const outHp = Number(outOfCombat.panel.hp ?? 0)
    const outAtk = Number(outOfCombat.panel.atk ?? 0)
    const inCombatHpDelta = bonusTotals.hpFlat
        + outOfCombat.base.hp * (bonusTotals.hpPct + bonusTotals.hpPctBase)
        + outHp * bonusTotals.hpPctOutOfCombat
    const inCombatAtkDelta = bonusTotals.atkFlat
        + outOfCombat.base.atk * (bonusTotals.atkPct + bonusTotals.atkPctBase)
        + outAtk * bonusTotals.atkPctOutOfCombat
    panel.hp = outHp + inCombatHpDelta
    panel.atk = outAtk + inCombatAtkDelta
    panel.def = outOfCombat.panel.def
        + bonusTotals.defFlat
        + outOfCombat.base.def * (bonusTotals.defPct + bonusTotals.defPctBase)
        + outOfCombat.panel.def * bonusTotals.defPctOutOfCombat
    panel.critRate = outOfCombat.panel.critRate + bonusTotals.critRate
    panel.critDmg = outOfCombat.panel.critDmg + bonusTotals.critDmg
    panel.lacerationDmg = outOfCombat.panel.lacerationDmg + bonusTotals.lacerationDmg
    panel.impact = (outOfCombat.panel.impact * (1 + bonusTotals.impactPct)) + bonusTotals.impactFlat
    panel.anomalyMastery = calculateAnomalyMastery(
        outOfCombat.panel.anomalyMastery,
        bonusTotals.anomalyMasteryPct,
        bonusTotals.anomalyMasteryFlat,
    )
    panel.anomalyProficiency = outOfCombat.panel.anomalyProficiency
        + bonusTotals.anomalyProficiencyFlat
        + calculateMasteryConvertedProficiency(
            panel.anomalyMastery,
            bonusTotals.anomalyProficiencyPerMasteryAbove140,
        )
    panel.energyRegen = outOfCombat.panel.energyRegen * (1 + bonusTotals.energyRegenPct)
    panel.penFlat = outOfCombat.panel.penFlat + bonusTotals.penFlat
    panel.penRatio = outOfCombat.panel.penRatio + bonusTotals.penRatio
    for (const key of RES_IGNORE_KEYS) {
        panel[key] = outOfCombat.panel[key] + bonusTotals[key]
    }
    panel.dmgBonus = outOfCombat.panel.dmgBonus + bonusTotals.dmgBonus
    for (const element of DAMAGE_ELEMENTS) {
        const key = `${element}Dmg`
        panel[key] = outOfCombat.panel[key] + bonusTotals[key]
    }
    applyInCombatPanelSheerForce(agent, panel, outOfCombat.panel, bonusTotals, inCombatHpDelta, inCombatAtkDelta)

    const selectedAttributeBonusKey = resolveAttributeBonusKey(agent)
    const selectedDmgBonus = (panel.dmgBonus ?? 0) + (panel[selectedAttributeBonusKey] ?? 0)

    return {
        panel,
        selectedDmgBonus,
    }
}

function resolveDynamicCombatFormula(entry, panel, outOfCombatPanel) {
    const rule = entry?.rule
    const initialAnomalyFormula = isInitialMasteryAnomalyCritRule(rule)
        || isInitialMasteryReleaseDamageRule(rule)
    if ((!isInCombatFormulaRule(rule) && !initialAnomalyFormula)
        || !isAllowedInCombatFormulaSourceType(entry?.sourceType)
        || !isAllowedInCombatFormulaSourceStat(rule?.source?.stat)
        || (!initialAnomalyFormula && !isAllowedInCombatFormulaOutput(rule, entry?.sourceType))) {
        return null
    }
    if (!effectRuleRequirementMatches(rule, {
        agent: entry.agent,
        outOfCombat: { panel: outOfCombatPanel },
    })) {
        return null
    }
    const coverage = coverageFromRuntime(rule, entry.effect, entry.runtimeInput)
    let evaluated
    try {
        evaluated = initialAnomalyFormula
            ? resolveEffectRule(rule, entry.effect, entry.runtimeInput, {
                agent: entry.agent, scope: "inCombat", outOfCombat: { panel: outOfCombatPanel },
            })
            : evaluateInCombatFormulaRule(rule, panel)
        if (initialAnomalyFormula) evaluated.value = Number(evaluated.formulaValue ?? 0) / 100
    } catch {
        return null
    }
    if (!evaluated || !Number.isFinite(Number(evaluated.value))) {
        return null
    }
    const rawStat = rule.stat ?? "dmgBonus"
    const canonicalStat = canonicalBuffStat(rawStat)
    const resolved = {
        ...evaluated,
        id: rule.id ?? rule.stat ?? "formula",
        label: rule.label ?? null,
        type: "formula",
        stat: canonicalStat,
        ...(canonicalStat !== rawStat ? { displayStat: rawStat } : {}),
        mode: rule.mode ?? "flat",
        basis: null,
        target: normalizedRuleTarget(rule),
        coverage,
        condition: rule.condition ?? null,
        durationSeconds: rule.durationSeconds ?? null,
        cooldownSeconds: rule.cooldownSeconds ?? null,
        requirement: rule.requirement ?? null,
        sourceKey: entry.sourceKey ?? null,
        sourceType: entry.sourceType ?? null,
        sourceName: entry.sourceName ?? null,
        value: Number(evaluated.value) * coverage,
    }
    return applyBuffModifiersToResolvedRule(resolved, rule, {
        sourceKey: entry.sourceKey,
        buffModifiers: entry.buffModifiers,
    })
}

function dynamicFormulaTargetAppliesTo(rule = {}) {
    const target = normalizedRuleTarget(rule)
    if (target.kind === "skill") {
        return {
            ...(rule.appliesTo ?? {}),
            skillTargets: target.skillTargets,
            ...(target.damageKinds.length ? { damageKinds: target.damageKinds } : {}),
        }
    }
    if (target.kind === "anomaly") {
        return {
            ...(rule.appliesTo ?? {}),
            damageKinds: [
                ...(target.settlementTypes.includes("disorder") ? ["disorder"] : []),
                ...(target.settlementTypes.some(type => type !== "disorder") ? ["anomaly"] : []),
                ...(target.settlementTypes.includes("turbulence") ? ["turbulence"] : []),
            ],
            settlementTypes: target.settlementTypes,
            ...(target.anomalyEffects.length ? { anomalyEffects: target.anomalyEffects } : {}),
            ...(target.anomalyVariants.length ? { anomalyVariants: target.anomalyVariants } : {}),
            ...(target.releaseTargets.length ? { releaseTargets: target.releaseTargets } : {}),
        }
    }
    return rule.appliesTo ?? null
}

// Panel-producing dynamic rules convert AP or global CRIT Rate to ATK. Damage formulas then
// read that updated panel, while target-specific crit stays in event modifiers.
function resolveDynamicCombatFormulas(entries, panel, outOfCombatPanel) {
    if (!entries.length) return []
    const attack = entries.filter(entry => entry.rule.stat === "atkFlat")
        .map(entry => ({ entry, resolved: resolveDynamicCombatFormula(entry, panel, outOfCombatPanel) }))
        .filter(item => item.resolved)
    const attackBonus = attack.reduce((total, item) => total + item.resolved.value, 0)
    const withAttack = attackBonus ? new Proxy(panel, {
        get(target, key) {
            return key === "atk" ? Number(target.atk ?? 0) + attackBonus : target[key]
        },
    }) : panel
    const rest = entries.filter(entry => entry.rule.stat !== "atkFlat")
        .map(entry => ({ entry, resolved: resolveDynamicCombatFormula(entry, withAttack, outOfCombatPanel) }))
        .filter(item => item.resolved)
    return [...attack, ...rest]
}

function applyDynamicCombatFormulas(agent, outOfCombat, bonusTotals) {
    const base = calculateCombatPanelFromTotals(agent, outOfCombat, bonusTotals)
    const entries = bonusTotals.dynamicFormulas ?? []
    const resolvedEntries = resolveDynamicCombatFormulas(entries, base.panel, outOfCombat.panel)
    const effectiveBonusTotals = entries.length
        ? { ...bonusTotals, damageModifiers: [...bonusTotals.damageModifiers] }
        : bonusTotals
    let dynamicDmgBonus = 0
    for (const { entry, resolved } of resolvedEntries) {
        const isEvent = isDynamicFormulaEventModifier(resolved)
        if (isEvent) {
            const modifier = { ...resolved, type: "eventModifier", kind: resolved.stat,
                appliesTo: dynamicFormulaTargetAppliesTo(resolved) }
            effectiveBonusTotals.damageModifiers.push(modifier)
            entry.activeEffect?.resolvedDamageModifiers.push(modifier)
        } else {
            effectiveBonusTotals[resolved.stat] += resolved.value
            if (resolved.stat === "dmgBonus") dynamicDmgBonus += resolved.value
            entry.activeEffect?.resolvedStats.push(resolved)
            entry.activeEffect?.stats.push(resolved)
        }
        entry.activeEffect?.resolvedDynamicFormulas.push(resolved)
    }
    const calculated = resolvedEntries.length
        ? calculateCombatPanelFromTotals(agent, outOfCombat, effectiveBonusTotals)
        : base
    if (entries.length) effectiveBonusTotals.dynamicDmgBonus = dynamicDmgBonus
    return { ...calculated, dynamicDmgBonus,
        dynamicFormulaResults: resolvedEntries.map(item => item.resolved),
        bonusTotals: effectiveBonusTotals }
}

function damageTargetPreset(id) {
    return DAMAGE_TARGET_PRESETS.find(item => item.id === id)
        ?? DAMAGE_TARGET_PRESETS.find(item => item.id === DEFAULT_DAMAGE_TARGET_PRESET_ID)
        ?? DAMAGE_TARGET_PRESETS[0]
}

function normalizeResistancePercent(value, fallback = 0) {
    const numeric = Number(value)
    return Number.isFinite(numeric) ? numeric / 100 : fallback
}

function normalizeResistanceByElement(targetInput, damageElement) {
    const source = targetInput.resistanceByElement && typeof targetInput.resistanceByElement === "object"
        ? targetInput.resistanceByElement
        : {}
    const fallbackResistance = normalizeResistancePercent(targetInput.resistance, 0)
    const resistanceByElement = {}
    for (const element of DAMAGE_ELEMENTS) {
        if (source[element] !== undefined && source[element] !== null && source[element] !== "") {
            resistanceByElement[element] = normalizeResistancePercent(source[element])
        } else {
            resistanceByElement[element] = fallbackResistance
        }
    }

    if (DAMAGE_ELEMENTS.includes(damageElement) && resistanceByElement[damageElement] === undefined) {
        resistanceByElement[damageElement] = fallbackResistance
    }

    return resistanceByElement
}

function normalizeStunMultiplierPercent(targetInput = {}) {
    const rawValue = targetInput.stunMultiplierPercent !== undefined
        ? targetInput.stunMultiplierPercent
        : targetInput.stunMultiplier !== undefined
            ? Number(targetInput.stunMultiplier) * 100
            : DEFAULT_DAMAGE_STUN_MULTIPLIER_PERCENT
    const numeric = Number(rawValue)
    return Number.isFinite(numeric) ? Math.max(0, numeric) : DEFAULT_DAMAGE_STUN_MULTIPLIER_PERCENT
}

function normalizeStunned(value) {
    return value === true || value === "true" || value === 1 || value === "1"
}

function normalizeEventStunned(value, fallback = true) {
    return value === undefined ? fallback : normalizeStunned(value)
}

function localizedName(value, fallback = "") {
    if (typeof value === "string") {
        return value || fallback
    }

    return value?.zhCN ?? value?.en ?? fallback
}

function resolveDamageSkillRef(catalog, agent, skillRef = null, options = {}) {
    if (!skillRef || typeof skillRef !== "object") {
        return null
    }

    const agentSkillId = String(skillRef.agentSkillId ?? "").trim()
    const skillSet = agentSkillId
        ? (typeof catalog.agentSkillsMap?.get === "function" ? catalog.agentSkillsMap.get(agentSkillId) : null)
            ?? (catalog.agentSkills ?? []).find(item => item.id === agentSkillId)
        : (typeof catalog.agentSkillsByAgentMap?.get === "function" ? catalog.agentSkillsByAgentMap.get(agent.id) : null)
            ?? (catalog.agentSkills ?? []).find(item => item.agentId === agent.id)
    if (!skillSet) {
        throw new Error(`Unknown agent skill catalog: ${agentSkillId || agent.id}`)
    }
    if (skillSet.agentId !== agent.id) {
        throw new Error(`Skill catalog ${skillSet.id} does not belong to agent ${agent.id}`)
    }

    const categoryId = String(skillRef.categoryId ?? "").trim()
    const moveId = String(skillRef.moveId ?? "").trim()
    const rowId = String(skillRef.rowId ?? "").trim()
    const category = (skillSet.categories ?? []).find(item => item.id === categoryId)
    if (!category) {
        throw new Error(`Unknown skill category for ${skillSet.id}: ${categoryId}`)
    }
    const move = (category.moves ?? []).find(item => item.id === moveId)
    if (!move) {
        throw new Error(`Unknown skill move for ${skillSet.id}.${categoryId}: ${moveId}`)
    }
    const row = damageSkillRowsWithGeneratedTotals(category, move).find(item => item.id === rowId)
    if (!row) {
        throw new Error(`Unknown skill multiplier row for ${skillSet.id}.${categoryId}.${moveId}: ${rowId}`)
    }
    if ((row.kind ?? "damageMultiplier") !== "damageMultiplier") {
        throw new Error(`Skill row is not a damage multiplier: ${skillSet.id}.${categoryId}.${moveId}.${rowId}`)
    }
    const isCoreSkillLevel = isCoreSkillLevelScale(category)
    const defaultLevel = defaultLevelForSkill(category, move, row)
    const currentLevel = isCoreSkillLevel
        ? options.coreSkillLevel
        : options.skillLevelsByCategory?.[categoryId]
    const rawRequestedLevel = currentLevel
        ?? skillRef.level
        ?? defaultLevel
    const requestedLevel = isCoreSkillLevel
        ? (String(rawRequestedLevel ?? "").trim() === "" || rawRequestedLevel === "none" ? "0" : String(rawRequestedLevel).trim())
        : Number(rawRequestedLevel)
    if (!isValidSkillLevel(category, move, row, requestedLevel)) {
        throw new Error(`Skill level out of range for ${skillSet.id}.${categoryId}.${moveId}.${rowId}: ${rawRequestedLevel}`)
    }

    const rawValue = skillRowValue(category, move, row, requestedLevel)
    if (!Number.isFinite(rawValue)) {
        throw new Error(`Missing skill multiplier for ${skillSet.id}.${categoryId}.${moveId}.${rowId} level ${requestedLevel}`)
    }

    const skillRefForModifier = {
        agentSkillId: skillSet.id,
        categoryId,
        moveId,
    }
    const skillRowFactor = resolvedRow => skillRowBuffModifierFactor(
        options.buffModifiers,
        skillRefForModifier,
        resolvedRow?.id,
    )
    const value = rawValue * skillRowFactor(row)

    const skillType = skillTypeForMove(category, move)
    if (!skillType) {
        throw new Error(`Skill move has invalid skillType: ${skillSet.id}.${categoryId}.${moveId}`)
    }

    const skillSourceForRow = resolvedRow => {
        const damageKind = resolvedRow.damageKind ?? move.damageKind ?? null
        const resolvedRowValue = skillRowValue(category, move, resolvedRow, requestedLevel)
        const factor = skillRowFactor(resolvedRow)
        const sourceLabelParts = [
            localizedName(category.name, category.id),
            localizedName(move.name, move.id),
            localizedName(resolvedRow.label, resolvedRow.id),
        ].filter(Boolean)
        return {
            agentSkillId: skillSet.id,
            categoryId,
            moveId,
            rowId: resolvedRow.id,
            skillType,
            ...(move.requiresStun === true ? { requiresStun: true } : {}),
            ...(skillMoveMinimumCinemaLevel(move) > 0 ? { minimumCinemaLevel: skillMoveMinimumCinemaLevel(move) } : {}),
            skillTags: [...new Set([
                ...skillTagsForMove(move),
                ...skillRowBuffModifierTags(options.buffModifiers, skillRefForModifier, resolvedRow?.id),
                ...(resolvedRow.damageKind === "sharp" || move.damageKind === "sharp" ? ["sharp"] : []),
            ])],
            generatedFromRowIds: Array.isArray(resolvedRow.generatedFromRowIds) ? resolvedRow.generatedFromRowIds : [],
            level: requestedLevel,
            levelScale: skillLevelScale(category),
            levelLabel: skillLevelLabel(category, requestedLevel),
            damageBasis: damageKind === "sharp" ? "def" : resolvedRow.damageBasis ?? "atk",
            damageKind,
            damageElement: DIRECT_DAMAGE_ELEMENTS.has(move.damageElement) ? move.damageElement : null,
            ...(factor !== 1 && Number.isFinite(resolvedRowValue)
                ? {
                    baseSkillMultiplier: Math.max(0, resolvedRowValue / 100),
                    skillMultiplierFactor: factor,
                }
                : {}),
            categoryName: category.name,
            moveName: move.name,
            rowLabel: resolvedRow.label,
            label: sourceLabelParts.join(" / "),
            eventCountRange: normalizeSkillEventCountRange(resolvedRow.eventCountRange, {
                label: `${skillSet.id}.${categoryId}.${moveId}.${resolvedRow.id}`,
            }),
        }
    }
    const generatedSkillComponents = (Array.isArray(row.generatedFromRowIds) ? row.generatedFromRowIds : [])
        .map(componentRowId => (move.rows ?? []).find(item => item.id === componentRowId))
        .filter(Boolean)
        .map(componentRow => {
            const rawComponentValue = skillRowValue(category, move, componentRow, requestedLevel)
            if (!Number.isFinite(rawComponentValue)) {
                throw new Error(`Missing generated skill component for ${skillSet.id}.${categoryId}.${moveId}.${componentRow.id} level ${requestedLevel}`)
            }
            const componentValue = rawComponentValue * skillRowFactor(componentRow)
            return {
                skillMultiplier: Math.max(0, componentValue / 100),
                skillPercent: componentValue,
                skillSource: skillSourceForRow(componentRow),
            }
        })

    const factor = skillRowFactor(row)
    return {
        skillMultiplier: Math.max(0, value / 100),
        skillPercent: value,
        ...(factor !== 1 ? { skillMultiplierFactor: factor } : {}),
        eventCountRange: normalizeSkillEventCountRange(row.eventCountRange, {
            label: `${skillSet.id}.${categoryId}.${moveId}.${rowId}`,
        }),
        skillSource: skillSourceForRow(row),
        generatedSkillComponents,
    }
}

function normalizeDamageTarget(input = {}, damageElement) {
    const targetInput = input.target ?? {}
    const preset = damageTargetPreset(targetInput.presetId ?? DEFAULT_DAMAGE_TARGET_PRESET_ID)
    const defense = Number(targetInput.defense ?? preset?.defense ?? 952.8)
    const levelCoefficient = DEFAULT_DAMAGE_LEVEL_COEFFICIENT
    const stunMultiplierPercent = normalizeStunMultiplierPercent(targetInput)
    const stunMultiplier = stunMultiplierPercent / 100

    return {
        presetId: targetInput.presetId ?? preset?.id ?? DEFAULT_DAMAGE_TARGET_PRESET_ID,
        defense: Number.isFinite(defense) ? Math.max(0, defense) : Number(preset?.defense ?? 952.8),
        levelCoefficient,
        resistanceByElement: normalizeResistanceByElement(targetInput, damageElement),
        stunMultiplier,
    }
}

function normalizeDamageCount(value, fallback = 1) {
    const numeric = Number(value ?? fallback)
    return Number.isFinite(numeric) ? Math.max(0, numeric) : fallback
}

function normalizeSkillEventCountRange(range, { label = "skill row" } = {}) {
    if (range === undefined || range === null) {
        return null
    }
    if (!range || typeof range !== "object" || Array.isArray(range)) {
        throw new Error(`Invalid event count range for ${label}`)
    }
    const min = Number(range.min ?? 0)
    const max = Number(range.max)
    const defaultCount = Number(range.default ?? min)
    if (!Number.isInteger(min) || !Number.isInteger(max) || !Number.isInteger(defaultCount)
        || min < 0 || max < min || defaultCount < min || defaultCount > max) {
        throw new Error(`Invalid event count range for ${label}`)
    }
    return { min, max, default: defaultCount }
}

function normalizeSkillEventCount(value, range, fallback = 1, label = "skill event") {
    if (!range) {
        return normalizeDamageCount(value, fallback)
    }
    const count = value === undefined || value === null || value === ""
        ? range.default
        : Number(value)
    if (!Number.isInteger(count) || count < range.min || count > range.max) {
        throw new Error(`Event count out of range for ${label}: ${value} (expected ${range.min}..${range.max})`)
    }
    return count
}

function normalizeSkillEventCountData(event = {}, range, fallback = 1, label = "skill event") {
    const expansion = event.skillGroupExpansion
    if (!expansion) {
        return { count: normalizeSkillEventCount(event.count, range, fallback, label) }
    }
    if (!expansion || typeof expansion !== "object" || Array.isArray(expansion)) {
        throw new Error(`Invalid skill group expansion for ${label}`)
    }
    const groupId = String(expansion.groupId ?? "").trim()
    const repeatCount = Number(expansion.repeatCount)
    if (!groupId || !Number.isFinite(repeatCount) || repeatCount <= 0) {
        throw new Error(`Invalid skill group expansion for ${label}`)
    }
    const childCount = normalizeSkillEventCount(expansion.childCount, range, fallback, label)
    return {
        count: childCount * repeatCount,
        skillGroupExpansion: { groupId, repeatCount, childCount },
    }
}

function bossAppearanceLabel(appearance = {}) {
    const version = String(appearance.gameVersion ?? "").trim()
    const phaseNo = Number(appearance.phaseNo)
    if (!version && !Number.isFinite(phaseNo)) {
        return "敌情规则"
    }
    return `${version ? `${version}版本` : ""}${Number.isFinite(phaseNo) ? `第${phaseNo}期` : ""}`
}

function modeledBossEncounterEffects(encounter = {}) {
    return [
        ...(encounter.playerBuffs ?? []),
        ...(encounter.playerDebuffs ?? []),
    ].flatMap(item => item?.calculationStatus === "modeled" ? (item.effects ?? []) : [])
}

export function flattenBossCatalog(bosses = []) {
    return (bosses ?? []).flatMap(boss => (boss.encounters ?? []).map(encounter => {
        const appearance = encounter.appearances?.at(-1) ?? {}
        const sourcePeriod = { zhCN: bossAppearanceLabel(appearance) }
        const bossName = boss.name ?? { zhCN: "未命名 Boss" }
        return {
            id: encounter.id,
            bossId: boss.id,
            sourceType: "boss",
            sourceCategory: "boss",
            sourceKind: "boss",
            scope: "inCombat",
            bossName,
            aliases: boss.aliases ?? [],
            images: boss.images ?? null,
            target: boss.target ?? null,
            bossSource: { zhCN: "危局强袭战" },
            sourcePeriod,
            period: appearance,
            appearances: encounter.appearances ?? [],
            name: { zhCN: `${bossName.zhCN ?? "未命名 Boss"}｜${sourcePeriod.zhCN}敌情` },
            description: encounter.enemyIntel ?? null,
            conditionLabel: encounter.enemyIntel ?? null,
            enemyIntel: encounter.enemyIntel ?? null,
            recommendedSpecialties: encounter.recommendedSpecialties ?? [],
            playerBuffs: encounter.playerBuffs ?? [],
            playerDebuffs: encounter.playerDebuffs ?? [],
            sources: encounter.sources ?? [],
            effects: modeledBossEncounterEffects(encounter),
            buffModifiers: [],
            hidden: boss.hidden === true || encounter.hidden === true,
        }
    }))
}

function normalizeDamageEventLabel(event = {}) {
    const label = typeof event.label === "string"
        ? event.label.trim()
        : localizedName(event.label, "").trim()
    return label || null
}

function normalizeAgentLevel(value) {
    const numeric = Number(value ?? 60)
    return Number.isFinite(numeric) ? clampNumber(numeric, 1, 60) : 60
}

function trunc4(value) {
    return Math.trunc(Number(value ?? 0) * 10000) / 10000
}

function anomalyLevelMultiplier(agentLevel) {
    return clampNumber(trunc4(1 + (normalizeAgentLevel(agentLevel) - 1) / 59), 1, 2)
}

function anomalyEffectData(catalog, effectId) {
    const key = String(effectId ?? "").trim()
    const effect = (typeof catalog?.anomalyEffectsMap?.get === "function" ? catalog.anomalyEffectsMap.get(key) : null)
        ?? (catalog?.anomalyEffects ?? []).find(item => item.id === key)
    if (!effect) {
        throw new Error(`Unknown anomaly effect: ${effectId}`)
    }
    return effect
}

function turbulenceEffectData(catalog, effectId = "turbulence") {
    const key = String(effectId ?? "turbulence").trim() || "turbulence"
    const effect = (typeof catalog?.turbulenceEffectsMap?.get === "function" ? catalog.turbulenceEffectsMap.get(key) : null)
        ?? (catalog?.turbulenceEffects ?? []).find(item => item.id === key)
    if (!effect) {
        throw new Error(`Unknown turbulence effect: ${effectId}`)
    }
    return effect
}

function settlementTypeForEvent(event = {}) {
    if (isLuminescenceSettlement(event)) return "luminescence"
    if (isReleaseSettlement(event)) return "release"
    if (isTurbulenceSettlement(event)) return "turbulence"
    if (isDisorderDamageEvent(event)) return "disorder"
    return "attribute"
}

function disorderEffectData(catalog, effectId) {
    const key = String(effectId ?? "").trim()
    const effect = (typeof catalog?.disorderEffectsMap?.get === "function" ? catalog.disorderEffectsMap.get(key) : null)
        ?? (catalog?.disorderEffects ?? []).find(item => item.id === key)
    if (!effect) {
        throw new Error(`Unknown disorder anomaly effect: ${effectId}`)
    }
    return effect
}

function normalizeDisorderType(value) {
    return DISORDER_TYPE_VALUES.has(value) ? value : "normal"
}

function normalizeDirectDamageBasis(value) {
    return value === "anomalyProficiency" ? value : "atk"
}

function directDamageBasisValue(panel = {}, event = {}) {
    return event.damageBasis === "anomalyProficiency"
        ? Number(panel.anomalyProficiency ?? 0)
        : Number(panel.atk ?? 0)
}

function lockedByCinemaLevelForSkillSource(source, options = {}) {
    const minCinema = skillMoveMinimumCinemaLevel(source)
    if (minCinema <= 0) {
        return 0
    }
    return isSkillMoveUnlockedForCinema(source, options.cinemaLevel ?? 0) ? 0 : minCinema
}

function skillEventDamageScale(event, source, options = {}) {
    // Group expansion supplies the actual stun state. Keep the original multiplier
    // for the breakdown, but suppress the whole hit including additive bonuses.
    if (source?.requiresStun && !normalizeEventStunned(event.stunned)) {
        return 0
    }
    if (lockedByCinemaLevelForSkillSource(source, options) > 0) {
        return 0
    }
    return normalizeDamageScale(event)
}

function normalizeDirectDamageEvent(event = {}, agent = {}, catalog = {}, index = 0, options = {}) {
    if (event.normalized === true) {
        const eventCountRange = normalizeSkillEventCountRange(
            event.eventCountRange ?? event.skillSource?.eventCountRange,
            { label: event.skillSource?.label ?? event.id ?? `direct-${index + 1}` },
        )
        const damageElement = DIRECT_DAMAGE_ELEMENTS.has(event.damageElement)
            ? event.damageElement
            : DIRECT_DAMAGE_ELEMENTS.has(event.skillSource?.damageElement)
                ? event.skillSource.damageElement
                : resolveDirectDamageElement(agent)
        const countData = normalizeSkillEventCountData(
            event,
            eventCountRange,
            1,
            event.id ?? `direct-${index + 1}`,
        )
        const lockedByCinemaLevel = lockedByCinemaLevelForSkillSource(event.skillSource, options)
        return {
            ...event,
            id: String(event.id ?? `direct-${index + 1}`),
            kind: "direct",
            normalized: true,
            skillMultiplier: Math.max(0, Number(event.skillMultiplier ?? 1)),
            skillSource: event.skillSource ?? null,
            damageBasis: normalizeDirectDamageBasis(event.damageBasis ?? event.skillSource?.damageBasis),
            damageScale: skillEventDamageScale(event, event.skillSource, options),
            lockedByCinemaLevel,
            label: normalizeDamageEventLabel(event),
            critMode: ["expected", "crit", "nonCrit"].includes(event.critMode)
                ? event.critMode
                : "expected",
            damageElement,
            ...countData,
            eventCountRange,
            stunned: normalizeEventStunned(event.stunned),
        }
    }

    const skillRefResult = resolveDamageSkillRef(catalog, agent, event.skillRef, options)
    const skillMultiplier = skillRefResult?.skillMultiplier
        ?? (event.normalized === true ? Number(event.skillMultiplier ?? 1) : Number(event.skillMultiplier ?? 100) / 100)
    const critMode = ["expected", "crit", "nonCrit"].includes(event.critMode)
        ? event.critMode
        : "expected"
    const damageElement = DIRECT_DAMAGE_ELEMENTS.has(event.damageElement)
        ? event.damageElement
        : skillRefResult?.skillSource?.damageElement ?? resolveDirectDamageElement(agent)
    const countData = normalizeSkillEventCountData(
        event,
        skillRefResult?.eventCountRange,
        1,
        event.id ?? skillRefResult?.skillSource?.label ?? `direct-${index + 1}`,
    )
    const lockedByCinemaLevel = lockedByCinemaLevelForSkillSource(skillRefResult?.skillSource, options)

    return {
        id: String(event.id ?? `direct-${index + 1}`),
        kind: "direct",
        normalized: true,
        skillMultiplier: Number.isFinite(skillMultiplier) ? Math.max(0, skillMultiplier) : 1,
        skillSource: skillRefResult?.skillSource ?? null,
        generatedSkillComponents: skillRefResult?.generatedSkillComponents ?? [],
        damageBasis: normalizeDirectDamageBasis(skillRefResult?.skillSource?.damageBasis ?? event.damageBasis),
        damageScale: skillEventDamageScale(event, skillRefResult?.skillSource, options),
        lockedByCinemaLevel,
        label: normalizeDamageEventLabel(event),
        critMode,
        damageElement,
        ...countData,
        eventCountRange: skillRefResult?.eventCountRange ?? null,
        stunned: normalizeEventStunned(event.stunned),
    }
}

function generatedDirectDamageComponentEvents(event = {}) {
    const rawComponents = Array.isArray(event.generatedSkillComponents)
        ? event.generatedSkillComponents
        : []
    const components = rawComponents.filter(component =>
        component?.skillSource && Number.isFinite(Number(component.skillMultiplier)))
    if (event.kind !== "direct"
        || components.length < 2
        || components.length !== rawComponents.length) {
        return [event]
    }

    const totalMultiplier = components.reduce(
        (total, component) => total + Math.max(0, Number(component.skillMultiplier ?? 0)),
        0,
    )
    return components.map((component, index) => {
        const skillMultiplier = Math.max(0, Number(component.skillMultiplier ?? 0))
        return {
            ...event,
            id: `${event.id}::${component.skillSource.rowId ?? index + 1}`,
            skillMultiplier,
            skillSource: component.skillSource,
            generatedSkillComponents: [],
            generatedParentEventId: event.id,
            generatedParentSkillSource: event.skillSource,
            generatedComponentIndex: index,
            generatedComponentCount: components.length,
            generatedComponentWeight: totalMultiplier > 0 ? skillMultiplier / totalMultiplier : 1 / components.length,
            damageBasis: normalizeDirectDamageBasis(component.skillSource.damageBasis ?? event.damageBasis),
        }
    })
}

function normalizeSheerDamageEvent(event = {}, agent = {}, catalog = {}, index = 0, options = {}) {
    if (event.normalized === true) {
        const eventCountRange = normalizeSkillEventCountRange(
            event.eventCountRange ?? event.skillSource?.eventCountRange,
            { label: event.skillSource?.label ?? event.id ?? `sheer-${index + 1}` },
        )
        const damageElement = DAMAGE_ELEMENTS.includes(event.damageElement)
            ? event.damageElement
            : resolveDamageElement(agent)
        const countData = normalizeSkillEventCountData(
            event,
            eventCountRange,
            1,
            event.id ?? `sheer-${index + 1}`,
        )
        const lockedByCinemaLevel = lockedByCinemaLevelForSkillSource(event.skillSource, options)
        return {
            ...event,
            id: String(event.id ?? `sheer-${index + 1}`),
            kind: "sheer",
            normalized: true,
            skillMultiplier: Math.max(0, Number(event.skillMultiplier ?? 1)),
            skillSource: event.skillSource ?? null,
            generatedSkillComponents: Array.isArray(event.generatedSkillComponents)
                ? event.generatedSkillComponents
                : [],
            damageScale: skillEventDamageScale(event, event.skillSource, options),
            lockedByCinemaLevel,
            label: normalizeDamageEventLabel(event),
            critMode: ["expected", "crit", "nonCrit"].includes(event.critMode)
                ? event.critMode
                : "expected",
            damageElement,
            ...countData,
            eventCountRange,
            stunned: normalizeEventStunned(event.stunned),
        }
    }

    const skillRefResult = resolveDamageSkillRef(catalog, agent, event.skillRef, options)
    const skillMultiplier = skillRefResult?.skillMultiplier
        ?? Number(event.skillMultiplier ?? 100) / 100
    const critMode = ["expected", "crit", "nonCrit"].includes(event.critMode)
        ? event.critMode
        : "expected"
    const skillDamageElement = skillRefResult?.skillSource?.damageElement
    const damageElement = DAMAGE_ELEMENTS.includes(event.damageElement)
        ? event.damageElement
        : DAMAGE_ELEMENTS.includes(skillDamageElement) ? skillDamageElement : resolveDamageElement(agent)
    const countData = normalizeSkillEventCountData(
        event,
        skillRefResult?.eventCountRange,
        1,
        event.id ?? skillRefResult?.skillSource?.label ?? `sheer-${index + 1}`,
    )
    const lockedByCinemaLevel = lockedByCinemaLevelForSkillSource(skillRefResult?.skillSource, options)

    return {
        id: String(event.id ?? `sheer-${index + 1}`),
        kind: "sheer",
        normalized: true,
        skillMultiplier: Number.isFinite(skillMultiplier) ? Math.max(0, skillMultiplier) : 1,
        skillSource: skillRefResult?.skillSource ?? null,
        generatedSkillComponents: skillRefResult?.generatedSkillComponents ?? [],
        damageScale: skillEventDamageScale(event, skillRefResult?.skillSource, options),
        lockedByCinemaLevel,
        label: normalizeDamageEventLabel(event),
        critMode,
        damageElement,
        ...countData,
        eventCountRange: skillRefResult?.eventCountRange ?? null,
        stunned: normalizeEventStunned(event.stunned),
    }
}

function generatedSheerDamageComponentEvents(event = {}) {
    const rawComponents = Array.isArray(event.generatedSkillComponents)
        ? event.generatedSkillComponents
        : []
    const components = rawComponents.filter(component =>
        component?.skillSource && Number.isFinite(Number(component.skillMultiplier)))
    if (event.kind !== "sheer"
        || components.length < 2
        || components.length !== rawComponents.length) {
        return [event]
    }

    const totalMultiplier = components.reduce(
        (total, component) => total + Math.max(0, Number(component.skillMultiplier ?? 0)),
        0,
    )
    return components.map((component, index) => {
        const skillMultiplier = Math.max(0, Number(component.skillMultiplier ?? 0))
        return {
            ...event,
            id: `${event.id}::${component.skillSource.rowId ?? index + 1}`,
            skillMultiplier,
            skillSource: component.skillSource,
            generatedSkillComponents: [],
            generatedParentEventId: event.id,
            generatedParentSkillSource: event.skillSource,
            generatedComponentIndex: index,
            generatedComponentCount: components.length,
            generatedComponentWeight: totalMultiplier > 0 ? skillMultiplier / totalMultiplier : 1 / components.length,
        }
    })
}

function normalizeSharpDamageEventCore(event = {}, agent = {}, catalog = {}, index = 0, options = {}) {
    const skillRefResult = event.normalized === true
        ? null
        : resolveDamageSkillRef(catalog, agent, event.skillRef, options)
    const skillMultiplier = event.normalized === true
        ? Number(event.skillMultiplier ?? 1)
        : skillRefResult?.skillMultiplier ?? Number(event.skillMultiplier ?? 100) / 100
    const skillSource = event.skillSource ?? skillRefResult?.skillSource ?? null
    const damageElement = DAMAGE_ELEMENTS.includes(event.damageElement)
        ? event.damageElement
        : DAMAGE_ELEMENTS.includes(skillSource?.damageElement)
            ? skillSource.damageElement
            : resolveDamageElement(agent)
    const eventCountRange = normalizeSkillEventCountRange(
        event.eventCountRange ?? skillRefResult?.eventCountRange ?? skillSource?.eventCountRange,
        { label: skillSource?.label ?? event.id ?? `sharp-${index + 1}` },
    )
    const countData = normalizeSkillEventCountData(
        event,
        eventCountRange,
        1,
        event.id ?? skillSource?.label ?? `sharp-${index + 1}`,
    )
    const lockedByCinemaLevel = lockedByCinemaLevelForSkillSource(skillSource, options)
    const normalized = normalizeSharpDamageEvent({
        ...event,
        id: String(event.id ?? `sharp-${index + 1}`),
        skillMultiplier: Number.isFinite(skillMultiplier) ? Math.max(0, skillMultiplier) : 1,
        skillSource,
        damageElement,
        damageScale: skillEventDamageScale(event, skillSource, options),
        ...countData,
        eventCountRange,
        stunned: normalizeEventStunned(event.stunned),
    }, {
        agent,
        profile: agent?.sharpProfile ?? ARMORER_SHARP_PROFILE,
        damageElement,
    })
    return {
        ...normalized,
        skillSource,
        lockedByCinemaLevel,
        generatedSkillComponents: skillRefResult?.generatedSkillComponents ?? event.generatedSkillComponents ?? [],
        eventCountRange,
    }
}

function generatedSharpDamageComponentEvents(event = {}) {
    const rawComponents = Array.isArray(event.generatedSkillComponents)
        ? event.generatedSkillComponents
        : []
    const components = rawComponents.filter(component =>
        component?.skillSource && Number.isFinite(Number(component.skillMultiplier)),
    )
    if (event.kind !== "sharp"
        || components.length < 2
        || components.length !== rawComponents.length) {
        return [event]
    }

    const totalMultiplier = components.reduce(
        (total, component) => total + Math.max(0, Number(component.skillMultiplier ?? 0)),
        0,
    )
    return components.map((component, index) => {
        const skillMultiplier = Math.max(0, Number(component.skillMultiplier ?? 0))
        return {
            ...event,
            id: `${event.id}::${component.skillSource.rowId ?? index + 1}`,
            skillMultiplier,
            skillSource: component.skillSource,
            generatedSkillComponents: [],
            generatedParentEventId: event.id,
            generatedParentSkillSource: event.skillSource,
            generatedComponentIndex: index,
            generatedComponentCount: components.length,
            generatedComponentWeight: totalMultiplier > 0 ? skillMultiplier / totalMultiplier : 1 / components.length,
        }
    })
}


function anomalyReleaseEventData(event = {}, agent = {}, damageElement = "physical", options = {}, catalog = {}) {
    const velina = isVelinaReleaseAgent(agent)
    const requestedTriggerAgentId = velina
        ? String(agent.id ?? "")
        : String(event.triggerActorRef?.agentId ?? agent.id ?? "")
    if (requestedTriggerAgentId !== String(agent.id ?? "")) {
        throw new Error("异放触发者必须是当前配装角色。")
    }
    const requestedProfileId = velina
        ? velinaReleaseSourceId(event) || "broad_vortex"
        : String(event.triggerActorRef?.profileId ?? "")
    if (velina && !VELINA_RELEASE_SOURCES.some(source => source.value === requestedProfileId)) {
        throw new Error("维琳娜异放来源不存在。")
    }
    const cinemaLevel = normalizeCinemaLevel(options.cinemaLevel ?? 0)
    const profile = anomalyReleaseProfile(agent, requestedProfileId, damageElement, cinemaLevel)
    if (!profile) {
        throw new Error(`角色 ${agent.id ?? "unknown"} 暂不支持 ${damageElement} 属性异放。`)
    }
    const sourceAgentId = (velina || agent.id === "fioni")
        ? String(agent.id ?? "")
        : String(event.anomalySource?.actorRef?.agentId ?? agent.id ?? "")
    const sourceSnapshot = (velina || agent.id === "fioni") ? null : normalizeAnomalySourceSnapshot(event.anomalySource?.snapshot)
    if (sourceAgentId !== String(agent.id ?? "") && (!sourceSnapshot || sourceSnapshot.agentId !== sourceAgentId)) {
        throw new Error("外部原异常施加者必须提供与角色一致的冻结快照。")
    }
    const releaseSkill = resolveReleaseSkillRef(catalog, agent, profile.releaseSkillRef ?? event.releaseSkillRef, options)
    return {
        profile,
        cinemaLevel,
        coreScalingRow: corePassiveScalingRow(agent, options.coreSkillLevel),
        ...(releaseSkill ?? {}),
        releaseAnomalyCritDmgBonus: Number(profile.critDmgBonus ?? 0),
        triggerActorRef: {
            agentId: requestedTriggerAgentId,
            profileId: profile.id,
        },
        anomalySource: {
            actorRef: { agentId: sourceAgentId },
            ...(sourceSnapshot ? { snapshot: sourceSnapshot } : {}),
        },
    }
}

function normalizeTurbulenceDamageEvent(event = {}, agent = {}, catalog = {}, index = 0) {
    if (isWindAgent(agent)) throw new Error("风属性角色不能配置乱流事件。")
    if (isLegacyTurbulenceEvent(event)) throw new Error("旧乱流事件已停用，请重新添加乱流事件。")
    const effect = turbulenceEffectData(catalog, event.anomalyEffect)
    if (effect.element === "wind" || effect.id === "wind_corrosion") {
        throw new Error("乱流必须选择非风属性异常基底。")
    }
    const elapsed = normalizeElapsedSeconds(event.elapsedSeconds, Infinity, effect.tickIntervalSeconds)
    const timing = turbulenceBaseMultiplier(effect, elapsed)
    return {
        id: String(event.id ?? `turbulence-${index + 1}`),
        kind: "anomaly",
        settlementType: "turbulence",
        normalized: true,
        critMode: normalizeAnomalyCritMode(event.critMode),
        anomalyEffect: effect.id,
        anomalyLabel: effect.label,
        label: normalizeDamageEventLabel(event),
        damageElement: effect.element,
        damageScale: normalizeDamageScale(event),
        baseMultiplier: timing.baseMultiplier,
        fixedMultiplier: effect.fixedMultiplier,
        tickMultiplier: effect.tickMultiplier,
        tickIntervalSeconds: timing.tickIntervalSeconds,
        baseDurationSeconds: timing.baseDuration,
        durationBonusSeconds: 0,
        durationSeconds: timing.duration,
        tickCount: timing.tickCount,
        // Preserve authored elapsed time until duration modifiers are known.
        elapsedSeconds: elapsed,
        remainingSeconds: timing.remaining,
        count: normalizeDamageCount(event.count, 1),
        stunned: normalizeEventStunned(event.stunned),
    }
}

function normalizeLuminescenceDamageEvent(event = {}, agent = {}, index = 0, options = {}) {
    const triggerAgentId = String(event.triggerActorRef?.agentId ?? agent.id ?? "")
    if (!triggerAgentId || triggerAgentId !== String(agent.id ?? "")) {
        throw new Error("耀变触发者必须是当前配装角色。")
    }
    const cinemaLevel = clampNumber(Math.trunc(Number(options.cinemaLevel ?? event.cinemaLevel ?? 0)), 0, 6)
    return {
        ...normalizeLuminescenceEvent({
            ...event,
            id: String(event.id ?? `luminescence-${index + 1}`),
            triggerActorRef: { agentId: triggerAgentId },
            coreSkillLevel: options.coreSkillLevel ?? event.coreSkillLevel ?? "F",
            cinemaLevel,
        }),
        id: String(event.id ?? `luminescence-${index + 1}`),
        label: normalizeDamageEventLabel(event) ?? "队伍异常评分",
        damageElement: LUMIFLUX_DAMAGE_ELEMENT,
    }
}

function normalizeAnomalyBuildupContributors(rawContributors, agent = {}, catalog = {}, options = {}) {
    if (!Array.isArray(rawContributors) || !rawContributors.length) {
        return []
    }
    const contributors = []
    let totalShare = 0
    for (let index = 0; index < rawContributors.length; index += 1) {
        const entry = rawContributors[index]
        const share = Number(entry?.share)
        if (!Number.isFinite(share) || share <= 0) {
            throw new Error(`属性异常积蓄技能占比 buildupContributors[${index}].share 必须是大于 0 的有限数值。`)
        }
        let skillRef = entry?.skillRef ?? null
        let skillSource = entry?.skillSource ?? null
        const hasCatalogSkills = Boolean(
            (typeof catalog?.agentSkillsMap?.size === "number" && catalog.agentSkillsMap.size > 0)
            || (Array.isArray(catalog?.agentSkills) && catalog.agentSkills.length > 0),
        )
        if (skillRef && hasCatalogSkills) {
            const resolved = resolveDamageSkillRef(catalog, agent, skillRef, options)
            if (!resolved?.skillSource) {
                throw new Error(`属性异常积蓄技能引用 buildupContributors[${index}].skillRef 无法解析。`)
            }
            skillRef = resolved.skillRef
            skillSource = resolved.skillSource
        } else if (!skillSource) {
            throw new Error(`属性异常积蓄技能引用 buildupContributors[${index}].skillRef 缺失。`)
        }
        totalShare += share
        contributors.push({
            ...(skillRef ? { skillRef } : {}),
            skillSource,
            share,
        })
    }
    if (totalShare > 1 + 1e-6) {
        throw new Error(`属性异常积蓄技能占比合计不能超过 1（当前 ${totalShare}）。`)
    }
    return contributors
}

function buildupContributorAnomalyEvents(event = {}) {
    const contributors = Array.isArray(event?.buildupContributors) ? event.buildupContributors : []
    if (event?.kind !== "anomaly"
        || event?.settlementType !== "attribute"
        || !contributors.length) {
        return [event]
    }
    let totalShare = 0
    const baseCount = Number(event.count ?? 1)
    const components = contributors.map((contributor, index) => {
        const share = Number(contributor.share ?? 0)
        totalShare += share
        return {
            ...event,
            id: `${event.id}::buildup:${index + 1}`,
            label: contributor.skillSource?.label ?? `积蓄来源 ${index + 1}`,
            buildupContributors: [],
            buildupSkillSource: contributor.skillSource ?? null,
            buildupShare: share,
            buildupParentEventId: event.id,
            count: baseCount * share,
        }
    })
    const remainder = 1 - totalShare
    if (remainder > 1e-9) {
        components.push({
            ...event,
            id: `${event.id}::buildup:unattributed`,
            label: "其他积蓄来源",
            buildupContributors: [],
            buildupSkillSource: null,
            buildupShare: remainder,
            buildupParentEventId: event.id,
            count: baseCount * remainder,
        })
    }
    return components
}

function normalizeAnomalyDamageEvent(event = {}, agent = {}, catalog = {}, index = 0, options = {}) {
    const releaseSettlement = isReleaseSettlement(event)
    if (releaseSettlement && isVelinaReleaseAgent(agent)) {
        event = { ...event, anomalyEffect: "wind_corrosion", damageElement: "wind" }
    }
    if (event.normalized === true) {
        const damageElement = DAMAGE_ELEMENTS.includes(event.damageElement) ? event.damageElement : "physical"
        const release = releaseSettlement ? anomalyReleaseEventData(event, agent, damageElement, options, catalog) : null
        const buildupContributors = releaseSettlement
            ? []
            : normalizeAnomalyBuildupContributors(event.buildupContributors, agent, catalog, options)
        return {
            ...event,
            id: String(event.id ?? `anomaly-${index + 1}`),
            kind: "anomaly",
            settlementType: releaseSettlement ? "release" : "attribute",
            normalized: true,
            critMode: normalizeAnomalyCritMode(event.critMode),
            anomalyEffect: String(event.anomalyEffect ?? ""),
            anomalyVariant: releaseSettlement
                ? undefined
                : event.anomalyVariant === "polarizedAssault" ? "polarizedAssault" : "normal",
            label: normalizeDamageEventLabel(event),
            damageScale: normalizeDamageScale(event),
            damageElement,
            baseMultiplier: Math.max(0, Number(event.baseMultiplier ?? 0)),
            baseMultiplierPerProc: Math.max(0, Number(event.baseMultiplierPerProc ?? event.baseMultiplier ?? 0)),
            procCount: releaseSettlement ? 1 : normalizeDamageCount(event.procCount, 1),
            usesDefaultProcCount: releaseSettlement ? false : event.usesDefaultProcCount === true,
            baseDurationSeconds: Math.max(0, Number(event.baseDurationSeconds ?? 0)),
            tickIntervalSeconds: Math.max(0, Number(event.tickIntervalSeconds ?? 0)),
            ...(buildupContributors.length ? { buildupContributors } : {}),
            ...(release ? {
                releaseProfile: release.profile,
                cinemaLevel: release.cinemaLevel,
                releaseCoreScalingRow: release.coreScalingRow,
                ...(release.releaseSkillRef ? { releaseSkillRef: release.releaseSkillRef } : {}),
                ...(release.releaseSkillSource ? { releaseSkillSource: release.releaseSkillSource } : {}),
                ...(release.releaseSkillMultiplier !== undefined ? { releaseSkillMultiplier: release.releaseSkillMultiplier } : {}),
                releaseAnomalyCritDmgBonus: release.releaseAnomalyCritDmgBonus,
                triggerActorRef: release.triggerActorRef,
                anomalySource: release.anomalySource,
            } : {}),
            count: normalizeDamageCount(event.count, 1),
            stunned: normalizeEventStunned(event.stunned),
        }
    }

    const effect = anomalyEffectData(catalog, event.anomalyEffect ?? "assault")
    const anomalyVariant = releaseSettlement
        ? undefined
        : event.anomalyVariant === "polarizedAssault" && effect.id === "assault"
            ? "polarizedAssault"
            : "normal"
    const release = releaseSettlement ? anomalyReleaseEventData(event, agent, effect.element, options, catalog) : null
    const buildupContributors = releaseSettlement
        ? []
        : normalizeAnomalyBuildupContributors(event.buildupContributors, agent, catalog, options)
    const usesDefaultProcCount = event.procCount === undefined || event.procCount === null || event.procCount === ""
    const procCount = releaseSettlement
        ? 1
        : normalizeDamageCount(event.procCount, effect.defaultProcCount)
    return {
        id: String(event.id ?? `anomaly-${index + 1}`),
        kind: "anomaly",
        settlementType: releaseSettlement ? "release" : "attribute",
        normalized: true,
        critMode: normalizeAnomalyCritMode(event.critMode),
        anomalyEffect: effect.id,
        anomalyLabel: effect.label,
        anomalyVariant,
        label: normalizeDamageEventLabel(event),
        damageScale: normalizeDamageScale(event),
        damageElement: effect.element,
        baseMultiplier: Number(effect.baseMultiplier ?? 0) * procCount,
        baseMultiplierPerProc: Number(effect.baseMultiplier ?? 0),
        procCount,
        usesDefaultProcCount: releaseSettlement ? false : usesDefaultProcCount,
        baseDurationSeconds: Math.max(0, Number(effect.baseDurationSeconds ?? 0)),
        tickIntervalSeconds: Math.max(0, Number(effect.tickIntervalSeconds ?? 0)),
        ...(buildupContributors.length ? { buildupContributors } : {}),
        ...(release ? {
            releaseProfile: release.profile,
            cinemaLevel: release.cinemaLevel,
            releaseCoreScalingRow: release.coreScalingRow,
            ...(release.releaseSkillRef ? { releaseSkillRef: release.releaseSkillRef } : {}),
            ...(release.releaseSkillSource ? { releaseSkillSource: release.releaseSkillSource } : {}),
            ...(release.releaseSkillMultiplier !== undefined ? { releaseSkillMultiplier: release.releaseSkillMultiplier } : {}),
            releaseAnomalyCritDmgBonus: release.releaseAnomalyCritDmgBonus,
            triggerActorRef: release.triggerActorRef,
            anomalySource: release.anomalySource,
        } : {}),
        count: normalizeDamageCount(event.count, 1),
        stunned: normalizeEventStunned(event.stunned),
    }
}

function normalizePolarizedDisorderExtras(event = {}, disorderType = "normal", catalog = {}, agent = {}, options = {}) {
    if (disorderType !== "polarized") {
        return { additionalProficiencyMultiplier: 0 }
    }
    const result = { additionalProficiencyMultiplier: 0 }
    if (event.polarizedRatioPct !== undefined && event.polarizedRatioPct !== null && event.polarizedRatioPct !== "") {
        const ratio = Number(event.polarizedRatioPct)
        if (Number.isFinite(ratio) && ratio > 0) {
            result.polarizedRatioPct = ratio
        }
    }
    const hasSkillCatalog = Boolean(
        catalog?.agentSkillsMap?.size
        || (Array.isArray(catalog?.agentSkills) && catalog.agentSkills.length)
        || (Array.isArray(catalog?.agentSkills?.agentSkills) && catalog.agentSkills.agentSkills.length),
    )
    if (event.additionalProficiencySkillRef && hasSkillCatalog) {
        const resolved = resolvePolarizedDisorderSkillRef(catalog, agent, event.additionalProficiencySkillRef, options)
        if (resolved) {
            result.additionalProficiencySkillRef = resolved.additionalProficiencySkillRef
            result.additionalProficiencySkillSource = resolved.additionalProficiencySkillSource
            result.additionalProficiencyMultiplierPct = resolved.additionalProficiencyMultiplierPct
            result.additionalProficiencyMultiplier = resolved.additionalProficiencyMultiplier
            return result
        }
    }
    if (event.additionalProficiencySkillRef) {
        result.additionalProficiencySkillRef = { ...event.additionalProficiencySkillRef }
    }
    if (event.additionalProficiencySkillSource) {
        result.additionalProficiencySkillSource = { ...event.additionalProficiencySkillSource }
    }
    if (event.additionalProficiencyMultiplierPct !== undefined
        && event.additionalProficiencyMultiplierPct !== null
        && event.additionalProficiencyMultiplierPct !== "") {
        const pct = Number(event.additionalProficiencyMultiplierPct)
        if (Number.isFinite(pct) && pct >= 0) {
            result.additionalProficiencyMultiplierPct = pct
            result.additionalProficiencyMultiplier = pct / 100
            return result
        }
    }
    if (event.additionalProficiencyMultiplier !== undefined && Number.isFinite(Number(event.additionalProficiencyMultiplier))) {
        const mult = Math.max(0, Number(event.additionalProficiencyMultiplier))
        result.additionalProficiencyMultiplier = mult
        if (mult > 0) {
            result.additionalProficiencyMultiplierPct = mult * 100
        }
    }
    return result
}

function normalizeDisorderDamageEvent(event = {}, catalog = {}, index = 0, agent = {}, options = {}) {
    if ((event.anomalyEffect ?? event.previousAnomalyEffect) === "wind_corrosion" || event.damageElement === "wind") {
        throw new Error("紊乱事件不支持风化或风属性。")
    }
    const disorderType = normalizeDisorderType(event.disorderType)
    const polarizedExtras = normalizePolarizedDisorderExtras(event, disorderType, catalog, agent, options)
    if (event.normalized === true) {
        let effect = null
        try {
            effect = disorderEffectData(catalog, event.anomalyEffect ?? event.previousAnomalyEffect ?? "burn")
        } catch {
            effect = null
        }
        const fixedMultiplier = effect ? Number(effect.fixedMultiplier ?? 4.5) : Math.max(0, Number(event.fixedMultiplier ?? 4.5))
        const tickMultiplier = effect ? Number(effect.tickMultiplier ?? 0) : Math.max(0, Number(event.tickMultiplier ?? 0))
        const tickIntervalSeconds = effect ? Number(effect.tickIntervalSeconds ?? 1) : Math.max(0.0001, Number(event.tickIntervalSeconds ?? 1))
        const baseDurationSeconds = effect
            ? Number(effect.defaultDurationSeconds ?? 10)
            : Math.max(0, Number(event.baseDurationSeconds ?? event.durationSeconds ?? 10))
        const elapsed = normalizeElapsedSeconds(event.elapsedSeconds, Number.POSITIVE_INFINITY, tickIntervalSeconds)
        const disorder = disorderBaseMultiplier({
            defaultDurationSeconds: baseDurationSeconds,
            fixedMultiplier,
            tickMultiplier,
            tickIntervalSeconds,
        }, elapsed)
        const cleanedEvent = { ...event }
        if (disorderType !== "polarized") {
            delete cleanedEvent.polarizedRatioPct
            delete cleanedEvent.additionalProficiencySkillRef
            delete cleanedEvent.additionalProficiencySkillSource
            delete cleanedEvent.additionalProficiencyMultiplierPct
        }
        return {
            ...cleanedEvent,
            id: String(event.id ?? `disorder-${index + 1}`),
            kind: "anomaly",
            settlementType: "disorder",
            disorderType,
            ...polarizedExtras,
            normalized: true,
            previousAnomalyEffect: effect?.id ?? String(event.previousAnomalyEffect ?? event.anomalyEffect ?? ""),
            anomalyEffect: effect?.id ?? String(event.anomalyEffect ?? event.previousAnomalyEffect ?? ""),
            anomalyLabel: effect?.label ?? event.anomalyLabel,
            label: normalizeDamageEventLabel(event),
            damageScale: normalizeDamageScale(event),
            damageElement: DAMAGE_ELEMENTS.includes(effect?.element) ? effect.element : DAMAGE_ELEMENTS.includes(event.damageElement) ? event.damageElement : "physical",
            baseMultiplier: disorder.baseMultiplier,
            fixedMultiplier,
            tickMultiplier,
            tickIntervalSeconds,
            tickCount: disorder.tickCount,
            baseDurationSeconds: disorder.baseDuration,
            durationBonusSeconds: 0,
            durationSeconds: disorder.duration,
            elapsedSeconds: elapsed,
            remainingSeconds: disorder.remaining,
            count: normalizeDamageCount(event.count, 1),
            stunned: normalizeEventStunned(event.stunned),
        }
    }

    const effect = disorderEffectData(catalog, event.anomalyEffect ?? event.previousAnomalyEffect ?? "burn")
    const elapsed = normalizeElapsedSeconds(
        event.elapsedSeconds,
        Number.POSITIVE_INFINITY,
        Number(effect.tickIntervalSeconds ?? 1),
    )
    const disorder = disorderBaseMultiplier(effect, elapsed)
    return {
        id: String(event.id ?? `disorder-${index + 1}`),
        kind: "anomaly",
        settlementType: "disorder",
        disorderType,
        ...polarizedExtras,
        normalized: true,
        previousAnomalyEffect: effect.id,
        anomalyEffect: effect.id,
        anomalyLabel: effect.label,
        label: normalizeDamageEventLabel(event),
        damageScale: normalizeDamageScale(event),
        damageElement: effect.element,
        baseMultiplier: disorder.baseMultiplier,
        fixedMultiplier: Number(effect.fixedMultiplier ?? 4.5),
        tickMultiplier: Number(effect.tickMultiplier ?? 0),
        tickIntervalSeconds: Number(effect.tickIntervalSeconds ?? 1),
        tickCount: disorder.tickCount,
        baseDurationSeconds: disorder.baseDuration,
        durationBonusSeconds: 0,
        durationSeconds: disorder.duration,
        elapsedSeconds: elapsed,
        remainingSeconds: disorder.remaining,
        count: normalizeDamageCount(event.count, 1),
        stunned: normalizeEventStunned(event.stunned),
    }
}

function normalizeDamageEvent(event = {}, agent = {}, catalog = {}, index = 0, options = {}) {
    if (event.kind === "skillGroup") {
        throw new Error(`技能组引用无法展开：事件 ${event.id ?? index + 1} 仍是技能组引用。`)
    }
    const kind = event.kind === undefined || event.kind === null || event.kind === ""
        ? "direct"
        : event.kind
    if (!DAMAGE_EVENT_KINDS.includes(kind)) {
        throw new Error(`不支持的伤害事件类型：${kind}`)
    }
    if (kind === "anomaly" && event.settlementType === "disorder" && isWindAgent(agent)) {
        throw new Error("风属性角色不能配置紊乱事件。")
    }
    if (kind === "disorder" && isWindAgent(agent)) {
        throw new Error("风属性角色不能配置紊乱事件。")
    }
    if (kind === "anomaly" && event.settlementType === "disorder") {
        return normalizeDisorderDamageEvent(event, catalog, index, agent, options)
    }
    if (kind === "anomaly" && (event.settlementType === "turbulence" || event.anomalyVariant === "turbulence")) {
        return normalizeTurbulenceDamageEvent(event, agent, catalog, index)
    }
    if (kind === "anomaly" && isLuminescenceSettlement(event)) {
        return normalizeLuminescenceDamageEvent(event, agent, index, options)
    }
    if (kind === "anomaly") {
        return normalizeAnomalyDamageEvent(event, agent, catalog, index, options)
    }
    if (kind === "disorder") {
        return normalizeDisorderDamageEvent(event, catalog, index, agent, options)
    }
    if (kind === "sheer") {
        return normalizeSheerDamageEvent(event, agent, catalog, index, options)
    }
    if (kind === "sharp") {
        return normalizeSharpDamageEventCore(event, agent, catalog, index, options)
    }
    return normalizeDirectDamageEvent(event, agent, catalog, index, options)
}

function legacyDirectDamageEvent(input = {}) {
    return {
        id: "direct-1",
        kind: "direct",
        skillMultiplier: input.skillMultiplier,
        skillRef: input.skillRef,
        critMode: input.critMode,
        count: input.count,
        damageElement: input.damageElement,
    }
}

function normalizeDamageRequest(input = {}, agent = {}, catalog = {}, options = {}) {
    const legacyTargetInput = input.target ?? {}
    const legacyStunnedFallback = input.mode === "adminDefault"
        ? true
        : Object.prototype.hasOwnProperty.call(legacyTargetInput, "stunned")
            ? normalizeStunned(legacyTargetInput.stunned)
            : true
    const potentialLevel = normalizePotentialLevel(agent, options.potentialLevel)
    const expandedInput = expandCalculationConfigSkillGroups(input, agent, {
        strict: true,
        defaultStunned: legacyStunnedFallback,
        potentialLevel,
    })
    const skillOptions = {
        ...options,
        potentialLevel,
        skillLevelsByCategory: expandedInput.skillLevelsByCategory ?? options.skillLevelsByCategory,
    }
    const hasConfiguredEvents = Array.isArray(input.events) && input.events.length > 0
    if (hasConfiguredEvents && (!Array.isArray(expandedInput.events) || !expandedInput.events.length)) {
        throw new Error("技能组引用无法展开：没有可用于计算的普通事件。")
    }
    const rawEvents = Array.isArray(expandedInput.events) && expandedInput.events.length
        ? expandedInput.events
        : [legacyDirectDamageEvent(expandedInput)]
    const events = rawEvents.map((event, index) => normalizeDamageEvent({
        ...event,
        stunned: normalizeEventStunned(event?.stunned, legacyStunnedFallback),
    }, agent, catalog, index, skillOptions))
    if (events.some(isLuminescenceSettlement) && events.length !== 1) {
        throw new Error("队伍异常评分必须作为单独事件使用，不能与实际伤害事件合计。")
    }
    const firstElement = events[0]?.damageElement ?? resolveDamageElement(agent)
    return {
        agentLevel: normalizeAgentLevel(expandedInput.agentLevel),
        target: normalizeDamageTarget(expandedInput, firstElement),
        selectedEventId: expandedInput.selectedEventId ?? events[0]?.id ?? null,
        events,
    }
}

function normalizeDamageInput(input = {}, agent = {}, catalog = {}, options = {}) {
    const request = normalizeDamageRequest(input, agent, catalog, options)
    return {
        ...request.events[0],
        target: request.target,
        agentLevel: request.agentLevel,
    }
}

function damageCritRate(panel) {
    return Math.max(0, Math.min(1, Number(panel.critRate ?? 0)))
}

function critMultiplierForMode(panel, mode, critDmgBonus = 0, critRateBonus = 0) {
    const critRate = Math.max(0, Math.min(1, damageCritRate(panel) + Number(critRateBonus ?? 0)))
    const critDmg = Number(panel.critDmg ?? 0) + Number(critDmgBonus ?? 0)

    if (mode === "crit") {
        return 1 + critDmg
    }

    if (mode === "nonCrit") {
        return 1
    }

    return critRate * (1 + critDmg) + (1 - critRate)
}

function isDisorderDamageEvent(event = {}) {
    return event.kind === "disorder" || event.settlementType === "disorder"
}

function eventDamageKindKeys(event = {}) {
    if (event.kind === "direct") {
        return ["direct"]
    }
    if (event.kind === "sheer") {
        return ["sheer"]
    }
    if (event.kind === "sharp") {
        return ["sharp"]
    }
    if (isDisorderDamageEvent(event)) return ["disorder"]
    return isTurbulenceSettlement(event) ? ["anomaly", "turbulence"] : ["anomaly"]
}

function selectedDmgBonusForElement(panel, damageElement) {
    const elementKey = `${damageElement}Dmg`
    return Number(panel.dmgBonus ?? 0) + Number(panel[elementKey] ?? 0)
}

const PANEL_STAT_ROUNDING_EPSILON = 1e-9

export function ceilPanelStatInteger(value) {
    const numeric = Number(value ?? 0)
    if (!Number.isFinite(numeric) || numeric <= 0) {
        return 0
    }
    return Math.ceil(numeric - PANEL_STAT_ROUNDING_EPSILON)
}

export function floorPanelStatInteger(value) {
    const numeric = Number(value ?? 0)
    if (!Number.isFinite(numeric) || numeric <= 0) {
        return 0
    }
    return Math.floor(numeric + PANEL_STAT_ROUNDING_EPSILON)
}

function isExplicitFiniteNumber(value) {
    return value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value))
}

export function ceilDamageDisplayInteger(value) {
    if (!isExplicitFiniteNumber(value)) {
        return null
    }
    const numeric = Number(value)
    if (numeric <= 0) {
        return 0
    }
    return Math.ceil(numeric - PANEL_STAT_ROUNDING_EPSILON)
}

function isDeterministicCritMode(mode) {
    return mode === "crit"
        || mode === "nonCrit"
        || mode === "sharpCrit"
        || mode === "lacerationCrit"
}

function outOfCombatSheerForceFromRoundedValues(outHp, outAtk, outSheerForceFlat = 0) {
    const hpContribution = Math.floor(outHp * SHEER_FORCE_HP_RATIO + PANEL_STAT_ROUNDING_EPSILON)
    const atkContribution = Math.floor(outAtk * SHEER_FORCE_ATK_RATIO + PANEL_STAT_ROUNDING_EPSILON)
    return Math.max(0, hpContribution + atkContribution + Number(outSheerForceFlat ?? 0))
}

function inCombatSheerForceFromDeltas(outSheerForce, inCombatHpDelta = 0, inCombatAtkDelta = 0, inCombatSheerForceFlat = 0) {
    return Math.max(
        0,
        Number(outSheerForce ?? 0)
            + Number(inCombatHpDelta ?? 0) * SHEER_FORCE_HP_RATIO
            + Number(inCombatAtkDelta ?? 0) * SHEER_FORCE_ATK_RATIO
            + Number(inCombatSheerForceFlat ?? 0),
    )
}

function sheerForceBreakdown({
    outHp,
    outAtk,
    rawOutHp = outHp,
    rawOutAtk = outAtk,
    outSheerForceFlat = 0,
    outSheerForce = null,
    inHp = outHp,
    inAtk = outAtk,
    inSheerForceFlat = outSheerForceFlat,
} = {}) {
    const roundedOutHp = ceilPanelStatInteger(outHp)
    const roundedOutAtk = floorPanelStatInteger(outAtk)
    const outFlat = Number(outSheerForceFlat ?? 0)
    const outHpContribution = Math.floor(roundedOutHp * SHEER_FORCE_HP_RATIO + PANEL_STAT_ROUNDING_EPSILON)
    const outAtkContribution = Math.floor(roundedOutAtk * SHEER_FORCE_ATK_RATIO + PANEL_STAT_ROUNDING_EPSILON)
    const resolvedOutSheerForce = isExplicitFiniteNumber(outSheerForce)
        ? Number(outSheerForce)
        : Math.max(0, outHpContribution + outAtkContribution + outFlat)
    const resolvedInHp = Number(inHp ?? roundedOutHp)
    const resolvedInAtk = Number(inAtk ?? roundedOutAtk)
    const inCombatHpDelta = resolvedInHp - roundedOutHp
    const inCombatAtkDelta = resolvedInAtk - roundedOutAtk
    const inCombatSheerForceFlat = Number(inSheerForceFlat ?? outFlat) - outFlat
    const inCombatHpContribution = inCombatHpDelta * SHEER_FORCE_HP_RATIO
    const inCombatAtkContribution = inCombatAtkDelta * SHEER_FORCE_ATK_RATIO
    const total = inCombatSheerForceFromDeltas(
        resolvedOutSheerForce,
        inCombatHpDelta,
        inCombatAtkDelta,
        inCombatSheerForceFlat,
    )
    return {
        rawOutHp: Number(rawOutHp ?? roundedOutHp),
        rawOutAtk: Number(rawOutAtk ?? roundedOutAtk),
        outHp: roundedOutHp,
        outAtk: roundedOutAtk,
        outHpContribution,
        outAtkContribution,
        outSheerForceFlat: outFlat,
        outSheerForce: resolvedOutSheerForce,
        inHp: resolvedInHp,
        inAtk: resolvedInAtk,
        inCombatHpDelta,
        inCombatAtkDelta,
        inCombatHpContribution,
        inCombatAtkContribution,
        inCombatSheerForceFlat,
        totalSheerForceFlat: Number(inSheerForceFlat ?? outFlat),
        total,
    }
}

function sheerForceFromPanel(panel = {}) {
    return outOfCombatSheerForceFromRoundedValues(
        ceilPanelStatInteger(panel.hp),
        floorPanelStatInteger(panel.atk),
        panel.sheerForceFlat,
    )
}

function isRuptureAgent(agent = {}) {
    return agent?.specialty === "rupture"
}

function effectiveSheerForceFromPanel(agent = {}, panel = {}) {
    if (!isRuptureAgent(agent)) {
        return 0
    }
    return isExplicitFiniteNumber(panel.sheerForce)
        ? Number(panel.sheerForce)
        : sheerForceFromPanel(panel)
}

function applyOutOfCombatPanelSheerForce(agent = {}, panel = {}, bonusTotals = {}) {
    if (!isRuptureAgent(agent)) {
        panel.sheerForceFlat = 0
        panel.sheerForce = 0
        return
    }
    panel.sheerForceFlat = Number(bonusTotals.sheerForceFlat ?? 0)
    panel.sheerForce = outOfCombatSheerForceFromRoundedValues(panel.hp, panel.atk, panel.sheerForceFlat)
}

function applyInCombatPanelSheerForce(
    agent = {},
    panel = {},
    outOfCombatPanel = {},
    bonusTotals = {},
    inCombatHpDelta = null,
    inCombatAtkDelta = null,
) {
    if (!isRuptureAgent(agent)) {
        panel.sheerForceFlat = 0
        panel.sheerForce = 0
        return
    }
    const outHp = Number(outOfCombatPanel.hp ?? panel.hp ?? 0)
    const outAtk = Number(outOfCombatPanel.atk ?? panel.atk ?? 0)
    const outSheerForceFlat = Number(outOfCombatPanel.sheerForceFlat ?? 0)
    const combatSheerForceFlat = Number(bonusTotals.sheerForceFlat ?? 0)
    const outSheerForce = isExplicitFiniteNumber(outOfCombatPanel.sheerForce)
        ? Number(outOfCombatPanel.sheerForce)
        : outOfCombatSheerForceFromRoundedValues(ceilPanelStatInteger(outHp), floorPanelStatInteger(outAtk), outSheerForceFlat)
    const resolvedHpDelta = inCombatHpDelta !== null
        ? Number(inCombatHpDelta)
        : Number(panel.hp ?? outHp) - outHp
    const resolvedAtkDelta = inCombatAtkDelta !== null
        ? Number(inCombatAtkDelta)
        : Number(panel.atk ?? outAtk) - outAtk
    panel.sheerForceFlat = outSheerForceFlat + combatSheerForceFlat
    panel.sheerForce = inCombatSheerForceFromDeltas(
        outSheerForce,
        resolvedHpDelta,
        resolvedAtkDelta,
        combatSheerForceFlat,
    )
}

function damageElementLabel(damageElement) {
    return DAMAGE_ELEMENT_LABELS[damageElement] ?? damageElement
}

function targetConfiguredStunMultiplier(target = {}) {
    const explicitMultiplier = Number(target.stunMultiplier)
    if (Number.isFinite(explicitMultiplier)) {
        return Math.max(0, explicitMultiplier)
    }
    const percent = Number(target.stunMultiplierPercent)
    if (Number.isFinite(percent)) {
        return Math.max(0, percent) / 100
    }
    const explicitActiveMultiplier = Number(target.activeStunMultiplier)
    if (Number.isFinite(explicitActiveMultiplier) && explicitActiveMultiplier !== 1) {
        return Math.max(0, explicitActiveMultiplier)
    }
    return DEFAULT_DAMAGE_STUN_MULTIPLIER_PERCENT / 100
}

function targetActiveStunMultiplier(target = {}, stunned = true, eventTotals = {}) {
    const stunDmgMultiplierBonus = Number(eventTotals.stunDmgMultiplierBonus ?? 0)
    const alwaysStunDmgMultiplierBonus = Number(eventTotals.stunDmgMultiplierBonusAlways ?? 0)
    const alwaysStunDmgMultiplierBonusCap = Number(eventTotals.stunDmgMultiplierBonusCapAlways ?? 0)
    const alwaysStunDmgMultiplierBonusFloor = Number(eventTotals.stunDmgMultiplierBonusFloorAlways ?? 0)
    if (alwaysStunDmgMultiplierBonusCap > 0) {
        const capturedStunMultiplier = Math.max(
            0,
            targetConfiguredStunMultiplier(target) + stunDmgMultiplierBonus + alwaysStunDmgMultiplierBonus,
        )
        const flooredStunMultiplier = alwaysStunDmgMultiplierBonusFloor > 0
            ? Math.max(capturedStunMultiplier, 1 + alwaysStunDmgMultiplierBonusFloor)
            : capturedStunMultiplier
        return Math.min(flooredStunMultiplier, 1 + alwaysStunDmgMultiplierBonusCap)
    }
    if (normalizeEventStunned(stunned)) {
        const activeMultiplier = Math.max(
            0,
            targetConfiguredStunMultiplier(target) + stunDmgMultiplierBonus + alwaysStunDmgMultiplierBonus,
        )
        return alwaysStunDmgMultiplierBonusFloor > 0
            ? Math.max(activeMultiplier, 1 + alwaysStunDmgMultiplierBonusFloor)
            : activeMultiplier
    }
    return Math.max(0, 1 + alwaysStunDmgMultiplierBonus + alwaysStunDmgMultiplierBonusFloor)
}

function targetBreakdownForElement(panel, bonusTotals, target, damageElement, eventTotals = {}, stunned = true) {
    const targetDefense = target.defense
    const levelCoefficient = target.levelCoefficient
    const enemyDefReduction = Number(bonusTotals.enemyDefReduction ?? 0) + Number(eventTotals.enemyDefReduction ?? 0)
    const enemyDefFlatReduction = Number(bonusTotals.enemyDefFlatReduction ?? 0)
    const panelPenRatio = Number(panel.penRatio ?? 0)
    const targetedPenRatio = Number(eventTotals.penRatio ?? 0)
    const penRatio = panelPenRatio + targetedPenRatio
    const penFlat = Number(panel.penFlat ?? 0)
    const targetDefenseAfterReduction = Math.max(0, targetDefense * (1 - enemyDefReduction) - enemyDefFlatReduction)
    const effectiveDefense = Math.max(0, targetDefenseAfterReduction * (1 - penRatio) - penFlat)
    const defenseMultiplier = Math.min(1, levelCoefficient / (levelCoefficient + effectiveDefense))
    const resistanceFixedOne = damageElement === LUMIFLUX_DAMAGE_ELEMENT
    const targetResistance = resistanceFixedOne ? 0 : Number(target.resistanceByElement?.[damageElement] ?? 0)
    const enemyResReductionKey = RES_REDUCTION_KEY_BY_ELEMENT[damageElement]
    const enemyResReduction = resistanceFixedOne
        ? 0
        : Number(bonusTotals.enemyResReduction ?? 0)
            + Number(bonusTotals[enemyResReductionKey] ?? 0)
            + Number(eventTotals.enemyResReduction ?? 0)
            + Number(eventTotals[enemyResReductionKey] ?? 0)
    const resIgnoreKey = RES_IGNORE_KEY_BY_ELEMENT[damageElement]
    const resIgnore = resistanceFixedOne
        ? 0
        : Number(panel[ALL_RES_IGNORE_KEY] ?? 0)
            + Number(panel[resIgnoreKey] ?? 0)
            + Number(eventTotals[ALL_RES_IGNORE_KEY] ?? 0)
            + Number(eventTotals[resIgnoreKey] ?? 0)
    const effectiveResistance = targetResistance - enemyResReduction - resIgnore
    const rawResistanceMultiplier = 1 - effectiveResistance
    const resistanceMultiplier = resistanceFixedOne ? 1 : clampNumber(rawResistanceMultiplier, 0.01, 2)
    const stunDmgMultiplierBonus = Number(eventTotals.stunDmgMultiplierBonus ?? 0)
    const stunDmgMultiplierBonusAlways = Number(eventTotals.stunDmgMultiplierBonusAlways ?? 0)
    const stunDmgMultiplierBonusCapAlways = Number(eventTotals.stunDmgMultiplierBonusCapAlways ?? 0)
    const stunDmgMultiplierBonusFloorAlways = Number(eventTotals.stunDmgMultiplierBonusFloorAlways ?? 0)
    const stunMultiplier = targetConfiguredStunMultiplier(target)
    const capturedStunMultiplier = Math.max(0, stunMultiplier + stunDmgMultiplierBonus + stunDmgMultiplierBonusAlways)
    const normalizedStunned = normalizeEventStunned(stunned)
    const activeStunMultiplier = targetActiveStunMultiplier(target, normalizedStunned, eventTotals)

    return {
        presetId: target.presetId,
        damageElement,
        targetDefense,
        levelCoefficient,
        enemyDefReduction,
        enemyDefFlatReduction,
        targetDefenseAfterReduction,
        panelPenRatio,
        targetedPenRatio,
        penRatio,
        penFlat,
        effectiveDefense,
        defenseMultiplier,
        targetResistance,
        enemyResReduction,
        enemyResReductionKey,
        resIgnore,
        resIgnoreKey,
        effectiveResistance,
        rawResistanceMultiplier,
        resistanceMultiplier,
        resistanceFixedOne,
        stunned: normalizedStunned,
        stunMultiplier,
        stunDmgMultiplierBonus,
        stunDmgMultiplierBonusAlways,
        stunDmgMultiplierBonusCapAlways,
        stunDmgMultiplierBonusFloorAlways,
        capturedStunMultiplier,
        activeStunMultiplier,
    }
}

function sheerTargetBreakdownForElement(panel, bonusTotals, target, damageElement, eventTotals = {}, stunned = true) {
    const breakdown = targetBreakdownForElement(panel, bonusTotals, target, damageElement, eventTotals, stunned)
    return {
        ...breakdown,
        enemyDefReduction: 0,
        enemyDefFlatReduction: 0,
        targetDefenseAfterReduction: breakdown.targetDefense,
        panelPenRatio: 0,
        targetedPenRatio: 0,
        penRatio: 0,
        penFlat: 0,
        effectiveDefense: 0,
        defenseMultiplier: 1,
    }
}

function generatedModifierSkillTargets(modifier = {}) {
    const appliesToTargets = modifier?.appliesTo?.skillTargets
    if (Array.isArray(appliesToTargets) && appliesToTargets.length > 0) {
        return appliesToTargets
    }
    const targetTargets = modifier?.target?.skillTargets
    return Array.isArray(targetTargets) ? targetTargets : []
}

function generatedModifierTargetRowId(target = {}) {
    const rowId = String(target?.rowId ?? "").trim()
    return rowId || null
}

// Child events already match ordinary broad and source-row targets directly;
// only an explicit synthetic total-row target needs the parent source.
function generatedModifierParentRowTargetMatches(modifier = {}, event = {}) {
    const parentSource = event?.generatedParentSkillSource
    if (!parentSource) {
        return false
    }
    return generatedModifierSkillTargets(modifier).some(target =>
        generatedModifierTargetRowId(target) === String(parentSource.rowId ?? "")
        && skillTargetMatches(target, parentSource))
}

function generatedModifierMatchingTargets(modifier = {}, event = {}) {
    const targets = generatedModifierSkillTargets(modifier)
    if (!targets.length || !event?.skillSource) {
        return []
    }

    const matchingTargets = targets.filter(target => skillTargetMatches(target, event.skillSource))
    if (generatedModifierParentRowTargetMatches(modifier, event)) {
        matchingTargets.push(...targets.filter(target =>
            generatedModifierTargetRowId(target) === String(event.generatedParentSkillSource.rowId ?? "")
            && !matchingTargets.includes(target)))
    }
    return matchingTargets
}

function generatedModifierParentSource(modifier = {}, event = {}) {
    return generatedModifierParentRowTargetMatches(modifier, event)
        ? event.generatedParentSkillSource
        : null
}

function modifierMatchingEvent(modifier = {}, event = {}) {
    const parentSource = generatedModifierParentSource(modifier, event)
    return parentSource ? { ...event, skillSource: parentSource } : event
}

function modifierValueForEvent(modifier = {}, event = {}) {
    const value = Number(modifier?.value ?? 0)
    if (String(modifier?.kind ?? "") !== "skillMultiplierBonus"
        || !event?.generatedParentSkillSource) {
        return value
    }

    const aggregateTarget = generatedModifierMatchingTargets(modifier, event).some(target => {
        const rowId = generatedModifierTargetRowId(target)
        return !rowId || rowId === String(event.generatedParentSkillSource.rowId ?? "")
    })
    if (!aggregateTarget) {
        return value
    }

    const weight = Number(event.generatedComponentWeight)
    return Number.isFinite(weight) ? value * weight : value
}

function isBuildupInheritedModifierKind(kind, damageElement) {
    return kind === "dmgBonus" || (Boolean(damageElement) && kind === `${damageElement}Dmg`)
}

export function damageModifierAppliesTo(modifier, event) {
    const matchingEvent = modifierMatchingEvent(modifier, event)
    if ((modifier.kind === "imbuementDmgBonus" || modifier.kind === "finalDmgBonus")
        && !["direct", "sheer", "sharp"].includes(matchingEvent.kind)) {
        return false
    }
    const appliesTo = modifier.appliesTo ?? {}
    const skillTargets = generatedModifierSkillTargets(modifier)
    const hasSkillTargets = skillTargets.length > 0
    if (modifier.requirement?.eventDamageKind && modifier.requirement.eventDamageKind !== matchingEvent.kind) {
        return false
    }
    if (Object.prototype.hasOwnProperty.call(modifier?.requirement ?? {}, "eventStunned")
        && normalizeEventStunned(matchingEvent?.stunned) !== normalizeStunned(modifier.requirement.eventStunned)) {
        return false
    }
    if (modifier.target?.kind === "skill"
        && !hasSkillTargets) {
        return false
    }
    if (["directDamageBonus", "skillMultiplierBonus", "skillMultiplierScaleBonus"].includes(modifier.kind) && !hasSkillTargets) {
        return false
    }
    if (Array.isArray(appliesTo.damageKinds) && appliesTo.damageKinds.length) {
        const eventKinds = eventDamageKindKeys(matchingEvent)
        if (!eventKinds.some(kind => appliesTo.damageKinds.includes(kind))) {
            return false
        }
    }
    if (Array.isArray(appliesTo.anomalyEffects) && appliesTo.anomalyEffects.length) {
        const effectIds = [
            matchingEvent.anomalyEffect,
            matchingEvent.previousAnomalyEffect,
        ].filter(Boolean)
        if (!effectIds.some(effectId => appliesTo.anomalyEffects.includes(effectId))) {
            return false
        }
    }
    if (Array.isArray(appliesTo.settlementTypes) && appliesTo.settlementTypes.length) {
        const settlementType = settlementTypeForEvent(matchingEvent)
        if (!appliesTo.settlementTypes.includes(settlementType)) {
            return false
        }
    }
    if (Array.isArray(appliesTo.anomalyVariants) && appliesTo.anomalyVariants.length
        && !appliesTo.anomalyVariants.includes(matchingEvent.anomalyVariant ?? "normal")) {
        return false
    }
    if (Array.isArray(appliesTo.releaseTargets) && appliesTo.releaseTargets.length) {
        const actorId = String(matchingEvent.triggerActorRef?.agentId ?? "")
        const profileId = String(matchingEvent.triggerActorRef?.profileId
            ?? matchingEvent.releaseProfile?.id ?? "")
        if (!appliesTo.releaseTargets.some(target =>
            String(target?.agentId ?? "") === actorId
            && String(target?.profileId ?? "") === profileId)) {
            return false
        }
    }
    if (Array.isArray(appliesTo.elements) && appliesTo.elements.length && !appliesTo.elements.includes(matchingEvent.damageElement)) {
        return false
    }
    if (skillTargets.length) {
        if (matchingEvent.skillSource) {
            if (!skillTargetsApplyTo(skillTargets, matchingEvent)) {
                return false
            }
        } else if (matchingEvent.kind === "anomaly"
            && matchingEvent.settlementType === "attribute"
            && matchingEvent.buildupSkillSource
            && modifier.target?.kind === "skill"
            && isBuildupInheritedModifierKind(modifier.kind, matchingEvent.damageElement)) {
            if (!skillTargets.some(target => skillTargetMatches(target, matchingEvent.buildupSkillSource))) {
                return false
            }
        } else {
            return false
        }
    }
    return true
}

const TEAM_ANOMALY_DAMAGE_SOURCE_TYPES = new Set(["field", "boss"])
const DAMAGE_MODIFIER_FILTER_KEYS = [
    "damageKinds",
    "settlementTypes",
    "anomalyEffects",
    "anomalyVariants",
    "elements",
    "releaseTargets",
    "skillTargets",
]

export function isTeamAnomalyDamageModifier(modifier = {}) {
    const requirement = modifier.requirement
    const hasRequirement = requirement !== undefined
        && requirement !== null
        && (
            typeof requirement !== "object"
            || Array.isArray(requirement)
            || Object.keys(requirement).length > 0
        )
    if (modifier.kind !== "anomalyDamageBonus"
        || !TEAM_ANOMALY_DAMAGE_SOURCE_TYPES.has(modifier.sourceType)
        || (modifier.target?.kind ?? "default") !== "default"
        || hasRequirement) {
        return false
    }
    const appliesTo = modifier.appliesTo ?? {}
    return !DAMAGE_MODIFIER_FILTER_KEYS.some(key =>
        Array.isArray(appliesTo[key]) && appliesTo[key].length > 0)
}

function skillTargetsApplyTo(skillTargets, event) {
    const source = event.skillSource
    if (!source) {
        return false
    }

    return skillTargets.some(target => skillTargetMatches(target, source))
}

function matchingDamageModifiers(bonusTotals, event, kind) {
    return (bonusTotals.damageModifiers ?? [])
        .filter(modifier => !IGNORED_DAMAGE_MODIFIER_KINDS.has(modifier?.kind)
            && modifier.kind === kind
            && damageModifierAppliesTo(modifier, event))
        .map(modifier => {
            const value = modifierValueForEvent(modifier, event)
            return value === Number(modifier.value ?? 0)
                ? modifier
                : { ...modifier, value }
        })
}

const MAX_COMBINED_DAMAGE_MODIFIER_KINDS = new Set([
    "imbuementDmgBonus",
    "stunDmgMultiplierBonusFloorAlways",
])

// Imbuement and disorder stun-vulnerability floor take the strongest active value after coverage is applied.
function combineDamageModifierValue(kind, total, value) {
    return MAX_COMBINED_DAMAGE_MODIFIER_KINDS.has(kind) ? Math.max(total, value) : total + value
}

function sumDamageModifiers(bonusTotals, event, kind) {
    return matchingDamageModifiers(bonusTotals, event, kind)
        .reduce((total, modifier) => combineDamageModifierValue(kind, total, Number(modifier.value ?? 0)), 0)
}

function alienationBreakdownForEvent(bonusTotals, event) {
    const modifiers = matchingDamageModifiers(bonusTotals, event, "alienationCoefficientBonus")
    const coefficientBonus = modifiers.reduce((total, modifier) => total + Number(modifier.value ?? 0), 0)
    return {
        active: modifiers.length > 0,
        coefficientBonus,
        multiplier: Math.max(0, 1 + coefficientBonus),
        modifiers,
    }
}

function alienationModifierFormulaPart(modifier = {}) {
    const sourceValue = Number(modifier.sourceValue)
    const formulaValue = Number(modifier.formulaValue)
    if (Number.isFinite(sourceValue) && sourceValue !== 0 && Number.isFinite(formulaValue)) {
        const ratio = formulaValue / sourceValue / 100
        const coverage = Number(modifier.coverage ?? 1)
        return `${formatDamageNumber(sourceValue)} × ${formatDamagePercent(ratio, 4)}${coverage !== 1 ? ` × 覆盖率 ${formatDamagePercent(coverage)}` : ""}`
    }
    const label = localizedName(modifier.label, modifier.sourceKey ?? "异化系数")
    return `${label} ${formatDamagePercent(Number(modifier.value ?? 0))}`
}

function alienationWhiteBoxFormula(alienation) {
    const parts = (alienation?.modifiers ?? []).map(alienationModifierFormulaPart)
    return `1${parts.length ? ` + ${parts.join(" + ")}` : ""} = ${formatDamageNumber(alienation?.multiplier ?? 1, 4)}`
}

function luminescenceDamageMultipliersFromModifiers(modifiers = [], event = {}) {
    let luminescenceDamageBonus = 0
    let teamAnomalyDamageBonus = 0
    for (const modifier of modifiers) {
        if (modifier?.kind !== "anomalyDamageBonus" || !damageModifierAppliesTo(modifier, event)) {
            continue
        }
        const value = Number(modifier.value ?? 0)
        luminescenceDamageBonus += value
        if (isTeamAnomalyDamageModifier(modifier)) {
            teamAnomalyDamageBonus += value
        }
    }
    return {
        luminescenceDamageMultiplier: Math.max(0, 1 + luminescenceDamageBonus),
        teamAnomalyDamageMultiplier: Math.max(0, 1 + teamAnomalyDamageBonus),
    }
}

function eventTargetTotalsForElement(bonusTotals, event) {
    const damageElement = event.damageElement
    const elementDmgKey = `${damageElement}Dmg`
    const elementSheerDmgKey = SHEER_DMG_KEY_BY_ELEMENT[damageElement]
    const elementSharpDmgKey = SHARP_DMG_KEY_BY_ELEMENT[damageElement]
    const elementCritDmgKey = CRIT_DMG_KEY_BY_ELEMENT[damageElement]
    const elementDefIgnoreKey = DEF_IGNORE_KEY_BY_ELEMENT[damageElement]
    const resIgnoreKey = RES_IGNORE_KEY_BY_ELEMENT[damageElement]
    const resReductionKey = RES_REDUCTION_KEY_BY_ELEMENT[damageElement]
    const isDisorder = isDisorderDamageEvent(event)
    const attributeAnomalyDamageBonus = isDisorder
        ? 0
        : sumDamageModifiers(bonusTotals, event, "anomalyDamageBonus")
    const disorderDamageBonus = isDisorder
        ? sumDamageModifiers(bonusTotals, event, "disorderDamageBonus")
        : 0
    const turbulenceDamageBonus = isTurbulenceSettlement(event)
        ? sumDamageModifiers(bonusTotals, event, "turbulenceDamageBonus")
        : 0
    return {
        imbuementDmgBonus: sumDamageModifiers(bonusTotals, event, "imbuementDmgBonus"),
        finalDmgBonus: sumDamageModifiers(bonusTotals, event, "finalDmgBonus"),
        critRate: sumDamageModifiers(bonusTotals, event, "critRate"),
        critDmg: sumDamageModifiers(bonusTotals, event, "critDmg"),
        dmgBonus: sumDamageModifiers(bonusTotals, event, "dmgBonus"),
        [elementDmgKey]: sumDamageModifiers(bonusTotals, event, elementDmgKey),
        enemyDefReduction: sumDamageModifiers(bonusTotals, event, "enemyDefReduction")
            + sumDamageModifiers(bonusTotals, event, elementDefIgnoreKey),
        penRatio: sumDamageModifiers(bonusTotals, event, "penRatio"),
        enemyResReduction: sumDamageModifiers(bonusTotals, event, "enemyResReduction"),
        [resReductionKey]: sumDamageModifiers(bonusTotals, event, resReductionKey),
        [ALL_RES_IGNORE_KEY]: sumDamageModifiers(bonusTotals, event, ALL_RES_IGNORE_KEY),
        [resIgnoreKey]: sumDamageModifiers(bonusTotals, event, resIgnoreKey),
        stunDmgMultiplierBonus: sumDamageModifiers(bonusTotals, event, "stunDmgMultiplierBonus"),
        stunDmgMultiplierBonusAlways: sumDamageModifiers(bonusTotals, event, "stunDmgMultiplierBonusAlways"),
        stunDmgMultiplierBonusCapAlways: sumDamageModifiers(bonusTotals, event, "stunDmgMultiplierBonusCapAlways"),
        stunDmgMultiplierBonusFloorAlways: sumDamageModifiers(bonusTotals, event, "stunDmgMultiplierBonusFloorAlways"),
        sheerDmgBonus: sumDamageModifiers(bonusTotals, event, "sheerDmgBonus"),
        ...(elementSheerDmgKey ? { [elementSheerDmgKey]: sumDamageModifiers(bonusTotals, event, elementSheerDmgKey) } : {}),
        sharpDmgBonus: sumDamageModifiers(bonusTotals, event, "sharpDmgBonus"),
        ...(elementSharpDmgKey ? { [elementSharpDmgKey]: sumDamageModifiers(bonusTotals, event, elementSharpDmgKey) } : {}),
        lacerationDmg: sumDamageModifiers(bonusTotals, event, "lacerationDmg"),
        ...(elementCritDmgKey ? { [elementCritDmgKey]: sumDamageModifiers(bonusTotals, event, elementCritDmgKey) } : {}),
        anomalyDamageBonus: isDisorder ? disorderDamageBonus : attributeAnomalyDamageBonus,
        attributeAnomalyDamageBonus,
        turbulenceDamageBonus,
        disorderDamageBonus,
        skillMultiplierBonus: sumDamageModifiers(bonusTotals, event, "skillMultiplierBonus"),
        skillMultiplierScaleBonus: sumDamageModifiers(bonusTotals, event, "skillMultiplierScaleBonus"),
    }
}

function releaseBreakdownForEvent(event, panel = {}, outOfCombatPanel = panel, releaseModifiers = {}) {
    if (!isReleaseSettlement(event)) {
        return {
            resultMode: null,
            originalBaseMultiplier: Number(event?.baseMultiplierPerProc ?? event?.baseMultiplier ?? 0),
            formulaValue: 1,
            finalBaseMultiplier: Number(event?.baseMultiplier ?? 0),
            releaseScale: 1,
            trace: null,
        }
    }
    return evaluateAnomalyReleaseProfile(event.releaseProfile, {
        originalBaseMultiplier: Number(event.baseMultiplierPerProc ?? event.baseMultiplier ?? 0),
        trigger: { inCombatPanel: panel, outOfCombatPanel },
        releaseModifiers,
        cinemaLevel: event.cinemaLevel,
        coreScalingRow: event.releaseCoreScalingRow,
        releaseSkillMultiplier: event.releaseSkillMultiplier,
        event,
        eventElement: event.damageElement,
    })
}

function releaseModifierValuesForEvent(bonusTotals, event) {
    return {
        releaseProficiencyYieldBonus: sumDamageModifiers(bonusTotals, event, "releaseProficiencyYieldBonus"),
        releaseMultiplierBonus: sumDamageModifiers(bonusTotals, event, "releaseMultiplierBonus"),
    }
}

function releaseCritRateBonusForEvent(event, panel = {}, outOfCombatPanel = panel) {
    if (!isReleaseSettlement(event) || !event.releaseProfile?.critRateBonusExpression) {
        return 0
    }
    return Math.max(0, evaluateReleaseExpression(event.releaseProfile.critRateBonusExpression, {
        trigger: { inCombatPanel: panel, outOfCombatPanel },
        cinemaLevel: event.cinemaLevel,
        coreScalingRow: event.releaseCoreScalingRow,
        event,
        eventElement: event.damageElement,
    }).value)
}

export function resolveAnomalyCritForEvent(event, bonusTotals = {}, panel = {}, outOfCombatPanel = panel) {
    if (!supportsAnomalyCrit(event)) {
        return {
            baseCritRate: 0,
            convertedCritRate: 0,
            ...resolveAnomalyCritState({ critMode: event.critMode, supported: false }),
        }
    }
    // Preserve Release's existing trigger-only, explicitly targeted CRIT rules.
    if (isReleaseSettlement(event)) bonusTotals = releaseOnlyBonusTotals(bonusTotals)
    const baseCritRate = sumDamageModifiers(bonusTotals, event, "anomalyCritRate")
    const conversionModifiers = matchingDamageModifiers(
        bonusTotals,
        event,
        "anomalyCritRatePerInitialMasteryAbove100",
    )
    const critRatePerInitialMasteryPoint = conversionModifiers
        .reduce((total, modifier) => total + Number(modifier.value ?? 0), 0)
    const initialAnomalyMastery = Number(outOfCombatPanel?.anomalyMastery ?? panel?.anomalyMastery ?? 0)
    const convertedCritRate = conversionModifiers.length
        ? calculateInitialMasteryConvertedAnomalyCritRate(
            initialAnomalyMastery,
            critRatePerInitialMasteryPoint,
        )
        : baseCritRate > 0
            ? releaseCritRateBonusForEvent(event, panel, outOfCombatPanel)
            : 0
    const critRate = clampNumber(baseCritRate + convertedCritRate, 0, 1)
    const critDmg = Math.max(
        0,
        sumDamageModifiers(bonusTotals, event, "anomalyCritDmg")
            + releaseAnomalyCritDmgBonusForEvent(event),
    )
    return {
        baseCritRate,
        convertedCritRate,
        critRatePerInitialMasteryPoint,
        initialAnomalyMastery,
        ...resolveAnomalyCritState({ critRate, critDmg, critMode: event.critMode }),
    }
}

function releaseAnomalyCritDmgBonusForEvent(event = {}) {
    return isReleaseSettlement(event) ? Number(event.releaseAnomalyCritDmgBonus ?? 0) : 0
}

function effectiveAttributeAnomalyDamageEvent(event, bonusTotals) {
    if (isDisorderDamageEvent(event) || isReleaseSettlement(event) || !event.usesDefaultProcCount) {
        return event
    }
    const baseDurationSeconds = Number(event.baseDurationSeconds ?? 0)
    const tickIntervalSeconds = Number(event.tickIntervalSeconds ?? 0)
    if (!(baseDurationSeconds > 0) || !(tickIntervalSeconds > 0)) {
        return event
    }
    const durationBonusSeconds = sumDamageModifiers(bonusTotals, event, "anomalyDurationBonusSeconds")
    if (!(durationBonusSeconds > 0)) {
        return event
    }
    const extraProcCount = Math.max(0, Math.floor((durationBonusSeconds + 1e-9) / tickIntervalSeconds))
    const procCount = Number(event.procCount ?? 0) + extraProcCount
    return {
        ...event,
        durationBonusSeconds,
        durationSeconds: baseDurationSeconds + durationBonusSeconds,
        procCount,
        baseMultiplier: Number(event.baseMultiplierPerProc ?? 0) * procCount,
    }
}

function effectiveDisorderDamageEvent(event, bonusTotals) {
    if (!isDisorderDamageEvent(event)) {
        return event
    }
    const durationBonusSeconds = sumDamageModifiers(bonusTotals, event, "anomalyDurationBonusSeconds")
    const timing = disorderBaseMultiplier({
        defaultDurationSeconds: event.baseDurationSeconds ?? event.durationSeconds ?? 10,
        fixedMultiplier: event.fixedMultiplier ?? 4.5,
        tickMultiplier: event.tickMultiplier ?? 0,
        tickIntervalSeconds: event.tickIntervalSeconds ?? 0.5,
    }, event.elapsedSeconds, durationBonusSeconds)
    return {
        ...event,
        baseMultiplier: timing.baseMultiplier,
        baseDurationSeconds: timing.baseDuration,
        durationBonusSeconds: timing.durationBonus,
        durationSeconds: timing.duration,
        elapsedSeconds: timing.elapsed,
        remainingSeconds: timing.remaining,
        tickIntervalSeconds: timing.tickIntervalSeconds,
        tickCount: timing.tickCount,
    }
}

function effectiveTurbulenceDamageEvent(event, bonusTotals) {
    if (!isTurbulenceSettlement(event)) {
        return event
    }
    const durationBonusSeconds = sumDamageModifiers(bonusTotals, event, "anomalyDurationBonusSeconds")
    const timing = turbulenceBaseMultiplier({
        defaultDurationSeconds: event.baseDurationSeconds ?? event.durationSeconds ?? 10,
        fixedMultiplier: event.fixedMultiplier ?? 0,
        tickMultiplier: event.tickMultiplier ?? 0,
        tickIntervalSeconds: event.tickIntervalSeconds ?? 1,
    }, event.elapsedSeconds, durationBonusSeconds)
    return {
        ...event,
        baseMultiplier: timing.baseMultiplier,
        baseMultiplierPerProc: timing.baseMultiplier,
        baseDurationSeconds: timing.baseDuration,
        durationBonusSeconds: timing.durationBonus,
        durationSeconds: timing.duration,
        elapsedSeconds: timing.elapsed,
        remainingSeconds: timing.remaining,
        tickIntervalSeconds: timing.tickIntervalSeconds,
        tickCount: timing.tickCount,
    }
}

function critDmgBonusWhiteBoxText(skillTargetedCritDmgBonus, elementCritDmgBonus) {
    return [
        skillTargetedCritDmgBonus ? `定向暴击伤害 ${formatDamagePercent(skillTargetedCritDmgBonus)}` : "",
        elementCritDmgBonus ? `属性伤害暴击伤害 ${formatDamagePercent(elementCritDmgBonus)}` : "",
    ].filter(Boolean).join(" + ")
}

function critRateBonusWhiteBoxText(skillTargetedCritRateBonus) {
    return skillTargetedCritRateBonus
        ? `定向暴击率 ${formatDamagePercent(skillTargetedCritRateBonus)}`
        : ""
}

function directDamageWhiteBoxRows({ event, damageBasisValue, outOfCombatPanel = null, rawOutOfCombatPanel = null, critMultiplier, critRateForDamage, critDmg, baseCritDmg, skillTargetedCritRateBonus = 0, skillTargetedCritDmgBonus, elementCritDmgBonus, selectedDmgBonus, directDamageBonus, dmgMultiplier, imbuementMultiplier = 1, finalDamageMultiplier = 1, targetBreakdown, skillMultiplierBonus, skillMultiplierScaleBonus = 0, effectiveSkillMultiplier, finalDamage, singleDamage }) {
    const critModeLabel = {
        expected: "期望",
        crit: "暴击",
        nonCrit: "非暴击",
    }[event.critMode]
    const damageElementText = damageElementLabel(event.damageElement)
    const critRateBonusText = critRateBonusWhiteBoxText(skillTargetedCritRateBonus)
    const critDmgBonusText = critDmgBonusWhiteBoxText(skillTargetedCritDmgBonus, elementCritDmgBonus)
    const outAtk = Number(outOfCombatPanel?.atk ?? damageBasisValue)
    const rawOutAtk = Number(rawOutOfCombatPanel?.atk ?? outAtk)
    const inCombatAtkDelta = Number(damageBasisValue) - outAtk
    const hasOutAtkRounding = Math.abs(rawOutAtk - outAtk) > PANEL_STAT_ROUNDING_EPSILON
    const hasInCombatAtkDelta = Math.abs(inCombatAtkDelta) > PANEL_STAT_ROUNDING_EPSILON
    const atkFormula = hasOutAtkRounding || hasInCombatAtkDelta
        ? `局外攻击力 ${hasOutAtkRounding ? `${formatDamageNumber(rawOutAtk, 4)} → ${formatDamageNumber(outAtk, 0)}（向下取整）` : formatDamageNumber(outAtk, 0)}${hasInCombatAtkDelta ? ` ${inCombatAtkDelta >= 0 ? "+" : "-"} 局内增量 ${formatDamageNumber(Math.abs(inCombatAtkDelta), 4)}` : ""}`
        : "来自局内面板攻击力"
    const rows = [
        {
            label: event.damageBasis === "anomalyProficiency" ? "局内异常精通" : "局内攻击力",
            formula: event.damageBasis === "anomalyProficiency" ? "本次伤害以局内异常精通为基础值" : atkFormula,
            value: damageBasisValue,
            displayValue: formatDamageNumber(damageBasisValue, 4),
        },
        {
            label: "技能倍率",
            formula: skillMultiplierScaleBonus
                ? `${event.skillSource?.label ?? event.label ?? "本次直伤倍率"}：${formatDamagePercent(event.skillMultiplier)} × (1 + 倍率乘算 ${formatDamagePercent(skillMultiplierScaleBonus)})${skillMultiplierBonus ? ` + 技能倍率加算 ${formatDamagePercent(skillMultiplierBonus)}` : ""}`
                : event.skillSource
                ? `${event.skillSource.label} ${event.skillSource.levelLabel ?? `LV${event.skillSource.level}`}${skillMultiplierBonus ? `：基础倍率 ${formatDamagePercent(event.skillMultiplier)} + 技能倍率加算 ${formatDamagePercent(skillMultiplierBonus)}` : ""}`
                : `${event.label ?? "本次直伤倍率"}${skillMultiplierBonus ? ` + 技能倍率加算 ${formatDamagePercent(skillMultiplierBonus)}` : ""}`,
            value: effectiveSkillMultiplier,
            displayValue: formatDamagePercent(effectiveSkillMultiplier),
        },
        {
            label: "暴击乘区",
            formula: event.critMode === "expected"
                ? `${formatDamagePercent(critRateForDamage)}${critRateBonusText ? `（${critRateBonusText}）` : ""} × (1 + ${formatDamagePercent(baseCritDmg)}${critDmgBonusText ? ` + ${critDmgBonusText}` : ""}) + (1 - ${formatDamagePercent(critRateForDamage)})`
                : critDmgBonusText
                    ? `${critModeLabel}（面板暴击伤害 ${formatDamagePercent(baseCritDmg)} + ${critDmgBonusText}）`
                    : critModeLabel,
            value: critMultiplier,
            displayValue: formatDamageNumber(critMultiplier, 4),
        },
        {
            label: "增伤乘区",
            formula: `1 + 通用/属性增伤 ${formatDamagePercent(selectedDmgBonus)}${directDamageBonus ? ` + 技能目标增伤 ${formatDamagePercent(directDamageBonus)}` : ""}`,
            value: dmgMultiplier,
            displayValue: formatDamageNumber(dmgMultiplier, 4),
        },
        defenseWhiteBoxRow(targetBreakdown),
        resistanceWhiteBoxRow({ targetBreakdown, damageElementText }),
        stunWhiteBoxRow(targetBreakdown),
        imbuementWhiteBoxRow(imbuementMultiplier),
    ]
    if (finalDamageMultiplier !== 1) {
        rows.push(finalDamageWhiteBoxRow(finalDamageMultiplier))
    }
    if (event.damageScale !== 1) {
        rows.push({
            label: "伤害比例",
            formula: event.lockedByCinemaLevel > 0
                ? `该招式需 ${event.lockedByCinemaLevel} 影及以上解锁，当前影画未触发`
                : event.skillSource?.requiresStun && !event.stunned
                    ? "目标未失衡，本次攻击未触发"
                    : `本次额外伤害为原伤害的 ${formatDamagePercent(event.damageScale)}`,
            value: event.damageScale,
            displayValue: formatDamagePercent(event.damageScale),
        })
    }
    if (event.count !== 1) {
        rows.push({
            label: "事件次数",
            formula: "单次伤害 × 次数",
            value: event.count,
            displayValue: formatDamageNumber(event.count),
        })
    }
    rows.push({
        label: "最终伤害",
        formula: event.count === 1
            ? `${formatDamageNumber(damageBasisValue)} × ${formatDamagePercent(effectiveSkillMultiplier)} × ${formatDamageNumber(critMultiplier, 4)} × ${formatDamageNumber(dmgMultiplier, 4)} × ${formatDamageNumber(targetBreakdown.defenseMultiplier, 4)} × ${formatDamageNumber(targetBreakdown.resistanceMultiplier, 4)} × ${formatDamageNumber(targetBreakdown.activeStunMultiplier, 4)} × ${formatDamageNumber(imbuementMultiplier, 4)}${finalDamageMultiplier !== 1 ? ` × ${formatDamageNumber(finalDamageMultiplier, 4)}` : ""}${event.damageScale !== 1 ? ` × ${formatDamagePercent(event.damageScale)}` : ""}`
            : `${formatDamageNumber(singleDamage)} × ${formatDamageNumber(event.count)}`,
        value: finalDamage,
        displayValue: formatDamageNumber(finalDamage),
    })
    return rows
}

function sheerDefenseWhiteBoxRow() {
    return {
        label: "防御乘区",
        formula: "贯穿伤害不计算防御、减防、防御无视、穿透率或穿透值",
        value: 1,
        displayValue: "1",
    }
}

function sheerDamageWhiteBoxRows({ event, hp, atk, sheerForceFlat, sheerForce, outOfCombatPanel = null, rawOutOfCombatPanel = null, critMultiplier, critRateForDamage, critDmg, baseCritDmg, skillTargetedCritRateBonus = 0, skillTargetedCritDmgBonus, elementCritDmgBonus, selectedDmgBonus, skillDamageBonus, dmgMultiplier, imbuementMultiplier = 1, finalDamageMultiplier = 1, targetBreakdown, skillMultiplierBonus, effectiveSkillMultiplier, sheerDmgBonus, sheerDmgMultiplier, finalDamage, singleDamage }) {
    const critModeLabel = {
        expected: "期望",
        crit: "暴击",
        nonCrit: "非暴击",
    }[event.critMode]
    const damageElementText = damageElementLabel(event.damageElement)
    const critDmgBonusText = critDmgBonusWhiteBoxText(skillTargetedCritDmgBonus, elementCritDmgBonus)
    const critRateBonusText = critRateBonusWhiteBoxText(skillTargetedCritRateBonus)
    const outHp = Number(outOfCombatPanel?.hp ?? hp)
    const outAtk = Number(outOfCombatPanel?.atk ?? atk)
    const outSheerForceFlat = Number(outOfCombatPanel?.sheerForceFlat ?? 0)
    const sheerBreakdown = sheerForceBreakdown({
        outHp,
        outAtk,
        rawOutHp: Number(rawOutOfCombatPanel?.hp ?? outHp),
        rawOutAtk: Number(rawOutOfCombatPanel?.atk ?? outAtk),
        outSheerForceFlat,
        outSheerForce: outOfCombatPanel?.sheerForce,
        inHp: hp,
        inAtk: atk,
        inSheerForceFlat: sheerForceFlat,
    })
    const hasOutHpRounding = Math.abs(sheerBreakdown.rawOutHp - sheerBreakdown.outHp) > PANEL_STAT_ROUNDING_EPSILON
    const hasOutAtkRounding = Math.abs(sheerBreakdown.rawOutAtk - sheerBreakdown.outAtk) > PANEL_STAT_ROUNDING_EPSILON
    const hasInCombatDelta = Math.abs(sheerBreakdown.inCombatHpDelta) > PANEL_STAT_ROUNDING_EPSILON
        || Math.abs(sheerBreakdown.inCombatAtkDelta) > PANEL_STAT_ROUNDING_EPSILON
        || Math.abs(sheerBreakdown.inCombatSheerForceFlat) > PANEL_STAT_ROUNDING_EPSILON
    const outSheerExpr = `⌊${formatDamageNumber(sheerBreakdown.outHp, 0)} × ${formatDamagePercent(SHEER_FORCE_HP_RATIO)}⌋ + ⌊${formatDamageNumber(sheerBreakdown.outAtk, 0)} × ${formatDamagePercent(SHEER_FORCE_ATK_RATIO)}⌋${sheerBreakdown.outSheerForceFlat ? ` + ${formatDamageNumber(sheerBreakdown.outSheerForceFlat, 4)}` : ""}`
    const breakdownFormula = hasInCombatDelta
        ? `局外 ${formatDamageNumber(sheerBreakdown.outSheerForce, 4)}（${outSheerExpr}）+ 局内生命增量 ${formatDamageNumber(sheerBreakdown.inCombatHpDelta, 4)} × ${formatDamagePercent(SHEER_FORCE_HP_RATIO)} + 局内攻击增量 ${formatDamageNumber(sheerBreakdown.inCombatAtkDelta, 4)} × ${formatDamagePercent(SHEER_FORCE_ATK_RATIO)} + 局内固定 ${formatDamageNumber(sheerBreakdown.inCombatSheerForceFlat, 4)}`
        : `${outSheerExpr} + ${formatDamageNumber(sheerBreakdown.inCombatSheerForceFlat, 4)}`
    const breakdownFormulaLines = [
        `局外取整：生命 ${hasOutHpRounding ? `${formatDamageNumber(sheerBreakdown.rawOutHp, 4)} → ${formatDamageNumber(sheerBreakdown.outHp, 0)}（向上取整）` : formatDamageNumber(sheerBreakdown.outHp, 0)}，攻击 ${hasOutAtkRounding ? `${formatDamageNumber(sheerBreakdown.rawOutAtk, 4)} → ${formatDamageNumber(sheerBreakdown.outAtk, 0)}（向下取整）` : formatDamageNumber(sheerBreakdown.outAtk, 0)}`,
        `局外贯穿力 = ⌊${formatDamageNumber(sheerBreakdown.outHp, 0)} × 10%⌋（${formatDamageNumber(sheerBreakdown.outHpContribution, 0)}）+ ⌊${formatDamageNumber(sheerBreakdown.outAtk, 0)} × 30%⌋（${formatDamageNumber(sheerBreakdown.outAtkContribution, 0)}）${sheerBreakdown.outSheerForceFlat ? ` + 局外固定 ${formatDamageNumber(sheerBreakdown.outSheerForceFlat, 4)}` : ""} = ${formatDamageNumber(sheerBreakdown.outSheerForce, 4)}`,
        ...(hasInCombatDelta
            ? [
                `局内贯穿力 = 局外 ${formatDamageNumber(sheerBreakdown.outSheerForce, 4)} + 局内生命增量 ${formatDamageNumber(sheerBreakdown.inCombatHpDelta, 4)} × 10%（${formatDamageNumber(sheerBreakdown.inCombatHpContribution, 4)}）+ 局内攻击增量 ${formatDamageNumber(sheerBreakdown.inCombatAtkDelta, 4)} × 30%（${formatDamageNumber(sheerBreakdown.inCombatAtkContribution, 4)}）+ 局内固定贯穿力 ${formatDamageNumber(sheerBreakdown.inCombatSheerForceFlat, 4)} = ${formatDamageNumber(sheerForce, 4)}`,
            ]
            : []),
    ]
    const rows = [
        {
            label: "局内贯穿力",
            formula: hasInCombatDelta
                ? `局外贯穿力 ${formatDamageNumber(sheerBreakdown.outSheerForce, 4)} + 局内增量 ${formatDamageNumber(sheerForce - sheerBreakdown.outSheerForce, 4)}`
                : "来自局外取整生命值、攻击力和固定贯穿力",
            value: sheerForce,
            displayValue: formatDamageNumber(sheerForce, 4),
        },
        {
            label: "贯穿力换算",
            formula: breakdownFormula,
            formulaLines: breakdownFormulaLines,
            value: sheerForce,
            displayValue: formatDamageNumber(sheerForce, 4),
        },
        {
            label: "贯穿倍率",
            formula: event.skillSource
                ? `${event.skillSource.label} ${event.skillSource.levelLabel ?? `LV${event.skillSource.level}`}${skillMultiplierBonus ? ` + 技能倍率加算 ${formatDamagePercent(skillMultiplierBonus)}` : ""}`
                : `${event.label ?? "本次贯穿倍率"}${skillMultiplierBonus ? ` + 技能倍率加算 ${formatDamagePercent(skillMultiplierBonus)}` : ""}`,
            value: effectiveSkillMultiplier,
            displayValue: formatDamagePercent(effectiveSkillMultiplier),
        },
        {
            label: "暴击乘区",
            formula: event.critMode === "expected"
                ? `${formatDamagePercent(critRateForDamage)}${critRateBonusText ? `（${critRateBonusText}）` : ""} × (1 + ${formatDamagePercent(baseCritDmg)}${critDmgBonusText ? ` + ${critDmgBonusText}` : ""}) + (1 - ${formatDamagePercent(critRateForDamage)})`
                : critDmgBonusText
                    ? `${critModeLabel}（面板暴击伤害 ${formatDamagePercent(baseCritDmg)} + ${critDmgBonusText}）`
                    : critModeLabel,
            value: critMultiplier,
            displayValue: formatDamageNumber(critMultiplier, 4),
        },
        {
            label: "普通增伤区",
            formula: `1 + 通用/属性增伤 ${formatDamagePercent(selectedDmgBonus)}${skillDamageBonus ? ` + 技能目标增伤 ${formatDamagePercent(skillDamageBonus)}` : ""}`,
            value: dmgMultiplier,
            displayValue: formatDamageNumber(dmgMultiplier, 4),
        },
        {
            label: "贯穿增伤区",
            formula: `1 + 贯穿增伤 ${formatDamagePercent(sheerDmgBonus)}`,
            value: sheerDmgMultiplier,
            displayValue: formatDamageNumber(sheerDmgMultiplier, 4),
        },
        sheerDefenseWhiteBoxRow(),
        resistanceWhiteBoxRow({ targetBreakdown, damageElementText }),
        stunWhiteBoxRow(targetBreakdown),
        imbuementWhiteBoxRow(imbuementMultiplier),
    ]
    if (finalDamageMultiplier !== 1) {
        rows.push(finalDamageWhiteBoxRow(finalDamageMultiplier))
    }
    if (event.damageScale !== 1) {
        rows.push({
            label: "伤害比例",
            formula: event.lockedByCinemaLevel > 0
                ? `该招式需 ${event.lockedByCinemaLevel} 影及以上解锁，当前影画未触发`
                : event.skillSource?.requiresStun && !event.stunned
                    ? "目标未失衡，本次攻击未触发"
                    : `本次额外伤害为原伤害的 ${formatDamagePercent(event.damageScale)}`,
            value: event.damageScale,
            displayValue: formatDamagePercent(event.damageScale),
        })
    }
    if (event.count !== 1) {
        rows.push({
            label: "事件次数",
            formula: "单次伤害 × 次数",
            value: event.count,
            displayValue: formatDamageNumber(event.count),
        })
    }
    rows.push({
        label: "最终伤害",
        formula: event.count === 1
            ? `${formatDamageNumber(sheerForce)} × ${formatDamagePercent(effectiveSkillMultiplier)} × ${formatDamageNumber(critMultiplier, 4)} × ${formatDamageNumber(dmgMultiplier, 4)} × ${formatDamageNumber(sheerDmgMultiplier, 4)} × 1 × ${formatDamageNumber(targetBreakdown.resistanceMultiplier, 4)} × ${formatDamageNumber(targetBreakdown.activeStunMultiplier, 4)} × ${formatDamageNumber(imbuementMultiplier, 4)}${finalDamageMultiplier !== 1 ? ` × ${formatDamageNumber(finalDamageMultiplier, 4)}` : ""}${event.damageScale !== 1 ? ` × ${formatDamagePercent(event.damageScale)}` : ""}`
            : `${formatDamageNumber(singleDamage)} × ${formatDamageNumber(event.count)}`,
        value: finalDamage,
        displayValue: formatDamageNumber(finalDamage),
    })
    return rows
}

function releaseTraceWhiteBoxRows(trace) {
    if (!trace) return []
    const nodes = []
    const visit = node => {
        nodes.push(node)
        for (const child of node.children ?? []) visit(child)
    }
    visit(trace)
    const conversionSource = nodes.find(node => node.whiteBoxRole === "conversionSource")
    const conditionRows = nodes
        .filter(node => node.kind === "condition" && node !== conversionSource)
        .map(node => ({
            label: node.label,
            formula: node.expression,
            value: Number(node.value ?? 0),
            displayValue: formatDamageNumber(node.value),
        }))
    return [
        conversionSource ? {
            label: "转换数据来源",
            formula: conversionSource.label,
            value: Number(conversionSource.rawValue ?? conversionSource.value ?? 0),
            displayValue: conversionSource.unit === "percent"
                ? `${formatDamageNumber(conversionSource.rawValue ?? Number(conversionSource.value ?? 0) * 100)}%`
                : formatDamageNumber(conversionSource.rawValue ?? conversionSource.value),
        } : null,
        ...conditionRows,
        {
            label: `异放公式：${trace.label}`,
            formula: trace.expression,
            value: Number(trace.value ?? 0),
            displayValue: formatDamageNumber(trace.value),
        },
    ].filter(Boolean)
}

function calculateInitialMasteryConvertedAnomalyCritRate(initialAnomalyMastery, critRatePerPoint = 0) {
    const wholeMastery = Math.floor(Math.max(0, Number(initialAnomalyMastery ?? 0)))
    const masteryAboveThreshold = Math.max(0, wholeMastery - INITIAL_ANOMALY_MASTERY_CRIT_THRESHOLD)
    return masteryAboveThreshold * Math.max(0, Number(critRatePerPoint ?? 0))
}

function anomalyDamageWhiteBoxRows({ event, atk, anomalyProficiencyValue = 0, additionalProficiencyMultiplier = 0, additionalBaseDamage = 0, baseDamage = null, selectedDmgBonus, skillDamageBonus, dmgMultiplier, targetBreakdown, anomalyProficiencyMultiplier, levelMultiplier, anomalyDamageBonus, attributeAnomalyDamageBonus = null, turbulenceDamageBonusMultiplier = null, alienation, anomalyCrit, releaseBreakdown = null, baseMultiplierBonus, effectiveBaseMultiplier, finalDamage, singleDamage }) {
    const damageElementText = damageElementLabel(event.damageElement)
    const effectLabel = localizedName(event.anomalyLabel, event.anomalyEffect ?? event.previousAnomalyEffect)
    const isDisorder = isDisorderDamageEvent(event)
    const isTurbulence = isTurbulenceSettlement(event)
    const multiplierScale = disorderMultiplierScale(event.disorderType, event.polarizedRatioPct)
    const hasPolarizedAdditional = isDisorder && event.disorderType === "polarized" && additionalProficiencyMultiplier > 0
    const effectiveBaseDamage = baseDamage === null ? atk * effectiveBaseMultiplier : baseDamage
    const isRelease = isReleaseSettlement(event)
    const fixedReleaseSource = isRelease
        && releaseBreakdown?.resultMode === "fixedAnomalyMultiplier"
        && releaseBreakdown.trace?.whiteBoxRole === "conversionSource"
        && ["constant", "coreSkillScaling", "triggerStat", "skillMultiplier"].includes(releaseBreakdown.trace.kind)
        && !releaseBreakdown.trace.children?.length
        ? releaseBreakdown.trace
        : null
    const rows = [
        {
            label: "局内攻击力",
            formula: "来自局内面板攻击力",
            value: atk,
            displayValue: formatDamageNumber(atk),
        },
        {
            label: isDisorder ? "紊乱倍率" : isTurbulence ? "乱流倍率" : isRelease ? "异放最终倍率" : "异常倍率",
            formula: isDisorder
                ? multiplierScale === 1
                    ? `${effectLabel}${event.durationBonusSeconds ? `（基础 ${formatDamageNumber(event.baseDurationSeconds)} 秒 + 延长 ${formatDamageNumber(event.durationBonusSeconds)} 秒 = ${formatDamageNumber(event.durationSeconds)} 秒；已流逝 ${formatDamageNumber(event.elapsedSeconds)} 秒，剩余 ${formatDamageNumber(event.remainingSeconds)} 秒）` : ""}：${formatDamagePercent(event.fixedMultiplier)} + ${event.tickCount} × ${formatDamagePercent(event.tickMultiplier)}${baseMultiplierBonus ? ` + 倍率修正 ${formatDamagePercent(baseMultiplierBonus)}` : ""}`
                    : `${effectLabel}${event.durationBonusSeconds ? `（基础 ${formatDamageNumber(event.baseDurationSeconds)} 秒 + 延长 ${formatDamageNumber(event.durationBonusSeconds)} 秒 = ${formatDamageNumber(event.durationSeconds)} 秒；已流逝 ${formatDamageNumber(event.elapsedSeconds)} 秒，剩余 ${formatDamageNumber(event.remainingSeconds)} 秒）` : ""}：(${formatDamagePercent(event.fixedMultiplier)} + ${event.tickCount} × ${formatDamagePercent(event.tickMultiplier)}${baseMultiplierBonus ? ` + 倍率修正 ${formatDamagePercent(baseMultiplierBonus)}` : ""}) × 极性紊乱 ${formatDamagePercent(multiplierScale)}`
                : isTurbulence
                    ? `${effectLabel}：${formatDamagePercent(event.baseMultiplier)}（基底 ${effectLabel}；已流逝 ${formatDamageNumber(event.elapsedSeconds)} 秒；剩余 ${formatDamageNumber(event.remainingSeconds)} 秒）${baseMultiplierBonus ? ` + 乱流倍率修正 ${formatDamagePercent(baseMultiplierBonus)}` : ""}`
                : isRelease
                    ? releaseBreakdown?.resultMode === "fixedAnomalyMultiplier"
                        ? fixedReleaseSource
                            ? `${fixedReleaseSource.label}${baseMultiplierBonus ? ` ${formatDamagePercent(releaseBreakdown.finalBaseMultiplier)} + 倍率修正 ${formatDamagePercent(baseMultiplierBonus)}` : ""}`
                            : `固定异放倍率 ${formatDamagePercent(releaseBreakdown.finalBaseMultiplier)}${baseMultiplierBonus ? ` + 倍率修正 ${formatDamagePercent(baseMultiplierBonus)}` : ""}`
                        : `${effectLabel}单次 ${formatDamagePercent(event.baseMultiplierPerProc)} × 异放比例 ${formatDamageNumber(releaseBreakdown?.releaseScale, 6)}${baseMultiplierBonus ? ` + 倍率修正 ${formatDamagePercent(baseMultiplierBonus)}` : ""}`
                    : `${effectLabel}：${formatDamagePercent(event.baseMultiplierPerProc)} × ${formatDamageNumber(event.procCount)}${baseMultiplierBonus ? ` + 倍率修正 ${formatDamagePercent(baseMultiplierBonus)}` : ""}`,
            value: effectiveBaseMultiplier,
            displayValue: formatDamagePercent(effectiveBaseMultiplier),
        },
        ...(hasPolarizedAdditional
            ? [
                {
                    label: "极性紊乱附加伤害",
                    formula: `${event.additionalProficiencySkillSource?.label ? `${event.additionalProficiencySkillSource.label}（${event.additionalProficiencySkillSource.levelLabel}）：` : ""}局内异常精通 ${formatDamageNumber(anomalyProficiencyValue)} × ${formatDamagePercent(additionalProficiencyMultiplier)}`,
                    value: additionalBaseDamage,
                    displayValue: formatDamageNumber(additionalBaseDamage),
                },
                {
                    label: "极性紊乱基础伤害",
                    formula: `局内攻击力 ${formatDamageNumber(atk)} × 紊乱倍率 ${formatDamagePercent(effectiveBaseMultiplier)} + 附加伤害 ${formatDamageNumber(additionalBaseDamage)}`,
                    value: effectiveBaseDamage,
                    displayValue: formatDamageNumber(effectiveBaseDamage),
                },
            ]
            : []),
        {
            label: "增伤乘区",
            formula: `1 + 通用/属性增伤 ${formatDamagePercent(selectedDmgBonus)}${skillDamageBonus ? ` + 技能目标增伤 ${formatDamagePercent(skillDamageBonus)}` : ""}`,
            value: dmgMultiplier,
            displayValue: formatDamageNumber(dmgMultiplier, 4),
        },
        defenseWhiteBoxRow(targetBreakdown),
        resistanceWhiteBoxRow({ targetBreakdown, damageElementText }),
        stunWhiteBoxRow(targetBreakdown),
        {
            label: "异常精通区",
            formula: "异常精通 / 100",
            value: anomalyProficiencyMultiplier,
            displayValue: formatDamageNumber(anomalyProficiencyMultiplier, 4),
        },
        {
            label: "等级区",
            formula: "trunc(1 + (角色等级 - 1) / 59, 4)",
            value: levelMultiplier,
            displayValue: formatDamageNumber(levelMultiplier, 4),
        },
        ...(isTurbulence && attributeAnomalyDamageBonus !== null && turbulenceDamageBonusMultiplier !== null
            ? [
                {
                    label: "异常增伤区",
                    formula: `1 + 异常增伤 ${formatDamagePercent(attributeAnomalyDamageBonus - 1)}`,
                    value: attributeAnomalyDamageBonus,
                    displayValue: formatDamageNumber(attributeAnomalyDamageBonus, 4),
                },
                {
                    label: "乱流增伤区",
                    formula: `1 + 乱流增伤 ${formatDamagePercent(turbulenceDamageBonusMultiplier - 1)}`,
                    value: turbulenceDamageBonusMultiplier,
                    displayValue: formatDamageNumber(turbulenceDamageBonusMultiplier, 4),
                },
                {
                    label: "异常增伤合计",
                    formula: `1 + ${formatDamagePercent(attributeAnomalyDamageBonus - 1)} + ${formatDamagePercent(turbulenceDamageBonusMultiplier - 1)}`,
                    value: anomalyDamageBonus,
                    displayValue: formatDamageNumber(anomalyDamageBonus, 4),
                },
            ]
            : [{
                label: isDisorder ? "紊乱增伤区" : "属性异常增伤区",
                formula: `1 + ${isDisorder ? "紊乱增伤" : "属性异常增伤"} ${formatDamagePercent(anomalyDamageBonus - 1)}`,
                value: anomalyDamageBonus,
                displayValue: formatDamageNumber(anomalyDamageBonus, 4),
            }]),
    ]
    if (isRelease) {
        rows.splice(1, 0,
            {
                label: "原异常单次倍率",
                formula: effectLabel,
                value: Number(event.baseMultiplierPerProc ?? 0),
                displayValue: formatDamagePercent(event.baseMultiplierPerProc),
            },
            ...(fixedReleaseSource ? [] : releaseTraceWhiteBoxRows(releaseBreakdown?.trace)),
        )
    }
    if (alienation?.active) {
        rows.push({
            label: "异化乘区",
            formula: alienationWhiteBoxFormula(alienation),
            value: alienation.multiplier,
            displayValue: formatDamageNumber(alienation.multiplier, 4),
        })
    }
    if (anomalyCrit.available) {
        const anomalyCritFormula = anomalyCrit.effectiveMode === "nonCrit"
            ? "1"
            : anomalyCrit.effectiveMode === "crit"
                ? `1 + ${formatDamagePercent(anomalyCrit.critDmg)}`
                : `1 + ${formatDamagePercent(anomalyCrit.critRate)} × ${formatDamagePercent(anomalyCrit.critDmg)}`
        rows.push({
            label: "异常暴击区",
            formulaLines: [
                `当前模式：${{ expected: "期望", crit: "暴击", nonCrit: "非暴击" }[anomalyCrit.effectiveMode]}；异常暴击率 ${formatDamagePercent(anomalyCrit.critRate)}；异常暴击伤害 ${formatDamagePercent(anomalyCrit.critDmg)}`,
                `${anomalyCrit.effectiveMode === "nonCrit" ? "非暴击" : anomalyCrit.effectiveMode === "crit" ? "暴击" : "期望"}乘区 = ${anomalyCritFormula}`,
            ],
            formula: anomalyCritFormula,
            value: anomalyCrit.multiplier,
            displayValue: formatDamageNumber(anomalyCrit.multiplier, 4),
        })
    }
    if (event.damageScale !== 1) {
        rows.push({
            label: "伤害比例",
            formula: `本次额外伤害为原异常伤害的 ${formatDamagePercent(event.damageScale)}`,
            value: event.damageScale,
            displayValue: formatDamagePercent(event.damageScale),
        })
    }
    if (event.count !== 1) {
        rows.push({
            label: "事件次数",
            formula: "单次伤害 × 次数",
            value: event.count,
            displayValue: formatDamageNumber(event.count),
        })
    }
    rows.push({
        label: "最终伤害",
        formula: event.count === 1
            ? [
                ...(hasPolarizedAdditional
                    ? [formatDamageNumber(effectiveBaseDamage)]
                    : [formatDamageNumber(atk), formatDamagePercent(effectiveBaseMultiplier)]),
                formatDamageNumber(dmgMultiplier, 4),
                formatDamageNumber(targetBreakdown.defenseMultiplier, 4),
                formatDamageNumber(targetBreakdown.resistanceMultiplier, 4),
                formatDamageNumber(targetBreakdown.activeStunMultiplier, 4),
                formatDamageNumber(anomalyProficiencyMultiplier, 4),
                formatDamageNumber(levelMultiplier, 4),
                formatDamageNumber(anomalyDamageBonus, 4),
                ...(alienation?.active ? [formatDamageNumber(alienation.multiplier, 4)] : []),
                ...(anomalyCrit.available ? [formatDamageNumber(anomalyCrit.multiplier, 4)] : []),
                ...(event.damageScale !== 1 ? [formatDamagePercent(event.damageScale)] : []),
            ].join(" × ")
            : `${formatDamageNumber(singleDamage)} × ${formatDamageNumber(event.count)}`,
        value: finalDamage,
        displayValue: formatDamageNumber(finalDamage),
    })
    return rows
}

function calculateDirectDamageEventCore({ event, panel, outOfCombatPanel = panel, rawOutOfCombatPanel = null, bonusTotals, target, includeWhiteBox }) {
    const atk = Number(panel.atk ?? 0)
    const damageBasisValue = directDamageBasisValue(panel, event)
    const rawCritRate = Number(panel.critRate ?? 0)
    const baseCritRateForDamage = damageCritRate(panel)
    const baseCritDmg = Number(panel.critDmg ?? 0)
    const selectedDmgBonus = selectedDmgBonusForElement(panel, event.damageElement)
    const eventTotals = eventTargetTotalsForElement(bonusTotals, event)
    const imbuementMultiplier = 1 + Number(eventTotals.imbuementDmgBonus ?? 0)
    const finalDamageMultiplier = Math.max(0, 1 + Number(eventTotals.finalDmgBonus ?? 0))
    const elementDmgKey = `${event.damageElement}Dmg`
    const elementCritDmgKey = CRIT_DMG_KEY_BY_ELEMENT[event.damageElement]
    const elementCritDmgBonus = Number(eventTotals[elementCritDmgKey] ?? 0)
    const skillTargetedCritRateBonus = Number(eventTotals.critRate ?? 0)
    const critRateForDamage = Math.max(0, Math.min(1, baseCritRateForDamage + skillTargetedCritRateBonus))
    const skillTargetedCritDmgBonus = Number(eventTotals.critDmg ?? 0)
    const targetedCritDmgBonus = skillTargetedCritDmgBonus + elementCritDmgBonus
    const critDmg = baseCritDmg + targetedCritDmgBonus
    const directDamageBonus = sumDamageModifiers(bonusTotals, event, "directDamageBonus")
        + Number(eventTotals.dmgBonus ?? 0)
        + Number(eventTotals[elementDmgKey] ?? 0)
    const dmgMultiplier = 1 + selectedDmgBonus + directDamageBonus
    const skillMultiplierBonus = Number(eventTotals.skillMultiplierBonus ?? 0)
    const skillMultiplierScaleBonus = Number(eventTotals.skillMultiplierScaleBonus ?? 0)
    const effectiveSkillMultiplier = Math.max(0, Number(event.skillMultiplier ?? 0) * (1 + skillMultiplierScaleBonus) + skillMultiplierBonus)
    const targetBreakdown = targetBreakdownForElement(panel, bonusTotals, target, event.damageElement, eventTotals, event.stunned)
    const baseSingleDamage = damageBasisValue
        * effectiveSkillMultiplier
        * imbuementMultiplier
        * finalDamageMultiplier
        * dmgMultiplier
        * targetBreakdown.defenseMultiplier
        * targetBreakdown.resistanceMultiplier
        * targetBreakdown.activeStunMultiplier
        * event.damageScale
    const damageVariant = mode => {
        const critMultiplier = critMultiplierForMode(panel, mode, targetedCritDmgBonus, skillTargetedCritRateBonus)
        const singleDamage = baseSingleDamage * critMultiplier
        return {
            critMode: mode,
            critMultiplier,
            singleDamage,
            finalDamage: singleDamage * event.count,
        }
    }
    const damageVariants = {
        expected: damageVariant("expected"),
        crit: damageVariant("crit"),
        nonCrit: damageVariant("nonCrit"),
    }
    const selectedVariant = damageVariants[event.critMode] ?? damageVariants.expected
    const critMultiplier = selectedVariant.critMultiplier
    const singleDamage = selectedVariant.singleDamage
    const finalDamage = singleDamage * event.count

    return {
        id: event.id,
        kind: event.kind,
        settlementType: event.settlementType ?? null,
        label: event.skillSource?.label ?? event.label ?? "直伤",
        ...(event.lockedByCinemaLevel > 0 ? { lockedByCinemaLevel: event.lockedByCinemaLevel } : {}),
        finalDamage,
        singleDamage,
        damageVariants,
        count: event.count,
        input: {
            ...event,
            target,
        },
        panelSnapshot: {
            atk,
            anomalyProficiency: Number(panel.anomalyProficiency ?? 0),
            critRate: rawCritRate,
            effectiveCritRate: critRateForDamage,
            targetedCritRateBonus: skillTargetedCritRateBonus,
            critDmg,
            baseCritDmg,
            elementCritDmgBonus,
            targetedCritDmgBonus,
            dmgBonus: Number(panel.dmgBonus ?? 0),
            ...(DAMAGE_ELEMENTS.includes(event.damageElement)
                ? { [elementDmgKey]: Number(panel[elementDmgKey] ?? 0) }
                : {}),
            penRatio: Number(panel.penRatio ?? 0),
            panelPenRatio: targetBreakdown.panelPenRatio,
            targetedPenRatio: targetBreakdown.targetedPenRatio,
            effectivePenRatio: targetBreakdown.penRatio,
            penFlat: Number(panel.penFlat ?? 0),
        },
        multipliers: {
            imbuement: imbuementMultiplier,
            ...(finalDamageMultiplier !== 1 ? { finalDmg: finalDamageMultiplier } : {}),
            atk,
            damageBasis: event.damageBasis,
            damageBasisValue,
            damageScale: event.damageScale,
            skill: effectiveSkillMultiplier,
            baseSkill: Number(event.skillSource?.baseSkillMultiplier ?? event.skillMultiplier),
            ...(event.skillSource?.skillMultiplierFactor !== undefined
                ? { skillMultiplierFactor: Number(event.skillSource.skillMultiplierFactor) }
                : {}),
            skillMultiplierBonus,
            ...(skillMultiplierScaleBonus ? { skillMultiplierScaleBonus } : {}),
            crit: critMultiplier,
            critRate: critRateForDamage,
            rawCritRate,
            critDmg,
            dmg: dmgMultiplier,
            directDamageBonus,
            defense: targetBreakdown.defenseMultiplier,
            resistance: targetBreakdown.resistanceMultiplier,
            stun: targetBreakdown.activeStunMultiplier,
        },
        targetBreakdown,
        whiteBoxRows: includeWhiteBox
            ? directDamageWhiteBoxRows({
                event,
                damageBasisValue,
                outOfCombatPanel,
                rawOutOfCombatPanel,
                critMultiplier,
                critRateForDamage,
                critDmg,
                baseCritDmg,
                skillTargetedCritRateBonus,
                skillTargetedCritDmgBonus,
                elementCritDmgBonus,
                selectedDmgBonus,
                directDamageBonus,
                dmgMultiplier,
                imbuementMultiplier,
                finalDamageMultiplier,
                targetBreakdown,
                skillMultiplierBonus,
                skillMultiplierScaleBonus,
                effectiveSkillMultiplier,
                finalDamage,
                singleDamage,
            })
            : [],
    }
}

function calculateSharpDamageEventCore({ event, panel, outOfCombatPanel = panel, bonusTotals, target, agent, includeWhiteBox }) {
    const eventTotals = eventTargetTotalsForElement(bonusTotals, event)
    const damageElement = event.damageElement
    const elementDmgKey = `${damageElement}Dmg`
    const elementSharpDmgKey = SHARP_DMG_KEY_BY_ELEMENT[damageElement]
    const selectedDmgBonus = selectedDmgBonusForElement(panel, damageElement)
    const targetedDmgBonus = sumDamageModifiers(bonusTotals, event, "directDamageBonus")
        + Number(eventTotals.dmgBonus ?? 0)
        + Number(eventTotals[elementDmgKey] ?? 0)
    const damageMultiplier = 1 + selectedDmgBonus + targetedDmgBonus
    const sharpDmgBonus = Number(eventTotals.sharpDmgBonus ?? 0)
        + Number(eventTotals[elementSharpDmgKey] ?? 0)
    const sharpDmgMultiplier = 1 + sharpDmgBonus
    const skillMultiplierBonus = Number(eventTotals.skillMultiplierBonus ?? 0)
    const targetBreakdown = targetBreakdownForElement(
        panel,
        bonusTotals,
        target,
        damageElement,
        eventTotals,
        event.stunned,
    )
    const targetMultiplier = targetBreakdown.defenseMultiplier
        * targetBreakdown.resistanceMultiplier
        * targetBreakdown.activeStunMultiplier
    const profile = resolveSharpProfile(agent)
    const variantForMode = mode => sharpDamageValue({
        event: { ...event, critMode: mode },
        profile,
        panel,
        outOfCombatPanel,
        eventTotals,
        targetMultiplier,
        damageMultiplier,
        sharpDamageMultiplier: sharpDmgMultiplier,
        skillMultiplierBonus,
    })
    const damageVariants = Object.fromEntries(SHARP_CRIT_MODES.map(mode => {
        const result = variantForMode(mode)
        return [mode, {
            critMode: mode,
            critMultiplier: result.critMultiplier,
            singleDamage: result.singleDamage,
            finalDamage: result.finalDamage,
        }]
    }))
    const selectedMode = normalizeSharpCritMode(event.critMode)
    const selectedResult = variantForMode(selectedMode)
    const finalDamage = selectedResult.finalDamage
    const sharpCrit = selectedResult.crit

    return {
        id: event.id,
        kind: "sharp",
        settlementType: event.settlementType ?? null,
        label: event.skillSource?.label ?? event.label ?? "锐化伤害",
        ...(event.lockedByCinemaLevel > 0 ? { lockedByCinemaLevel: event.lockedByCinemaLevel } : {}),
        finalDamage,
        singleDamage: selectedResult.singleDamage,
        damageVariants,
        count: event.count,
        input: { ...event, target },
        panelSnapshot: {
            def: Number(panel.def ?? 0),
            critRate: Number(panel.critRate ?? 0),
            effectiveCritRate: sharpCrit.effectiveCritRate,
            targetedCritRateBonus: sharpCrit.skillTargetedCritRateBonus,
            outOfCombatCritRate: Number(outOfCombatPanel?.critRate ?? 0),
            outOfCombatCritDmg: Number(outOfCombatPanel?.critDmg ?? 0),
            lacerationDmg: sharpCrit.value,
            sharpDmgBonus,
            dmgBonus: Number(panel.dmgBonus ?? 0),
            ...(DAMAGE_ELEMENTS.includes(damageElement)
                ? { [elementDmgKey]: Number(panel[elementDmgKey] ?? 0) }
                : {}),
        },
        multipliers: {
            imbuement: selectedResult.imbuementMultiplier,
            ...(selectedResult.finalDamageMultiplier !== 1 ? { finalDmg: selectedResult.finalDamageMultiplier } : {}),
            def: selectedResult.basis,
            panelDef: selectedResult.panelBasis,
            damageBasis: "def",
            damageBasisValue: selectedResult.basis,
            skill: selectedResult.skill,
            baseSkill: Number(event.skillSource?.baseSkillMultiplier ?? event.skillMultiplier),
            ...(event.skillSource?.skillMultiplierFactor !== undefined
                ? { skillMultiplierFactor: Number(event.skillSource.skillMultiplierFactor) }
                : {}),
            skillMultiplierBonus,
            crit: selectedResult.critMultiplier,
            critRate: sharpCrit.effectiveCritRate,
            rawCritRate: sharpCrit.rawInCombatCritRate,
            lacerationDmg: sharpCrit.value,
            sharpDmg: selectedResult.sharpDamageMultiplier,
            sharpDmgBonus,
            damage: selectedResult.damageMultiplier,
            defense: targetBreakdown.defenseMultiplier,
            resistance: targetBreakdown.resistanceMultiplier,
            stun: targetBreakdown.activeStunMultiplier,
        },
        targetBreakdown,
        sharp: {
            profile,
            crit: sharpCrit,
        },
        whiteBoxRows: includeWhiteBox
            ? sharpWhiteBoxRows({
                event,
                result: selectedResult,
                outOfCombatPanel,
                profile,
                targetBreakdown,
                damageMultiplier,
                sharpDamageMultiplier: sharpDmgMultiplier,
                selectedDmgBonus,
                targetedDmgBonus,
                sharpDmgBonus,
                skillMultiplierBonus,
                damageElementText: damageElementLabel(damageElement),
            })
            : [],
    }
}

function generatedSharpDamageVariant(componentResults, mode, count) {
    let finalDamage = 0
    let singleDamage = 0
    let weightedCritMultiplier = 0
    let critWeight = 0
    for (const component of componentResults) {
        const variant = component?.damageVariants?.[mode]
        if (!variant) continue
        const componentSingleDamage = Number(variant.singleDamage ?? 0)
        finalDamage += Number(variant.finalDamage ?? componentSingleDamage * Number(count ?? 1))
        singleDamage += componentSingleDamage
        const componentCritMultiplier = Number(variant.critMultiplier ?? 1)
        const preCritDamage = componentCritMultiplier !== 0
            ? componentSingleDamage / componentCritMultiplier
            : componentSingleDamage
        weightedCritMultiplier += componentCritMultiplier * Math.max(0, preCritDamage)
        critWeight += Math.max(0, preCritDamage)
    }
    return {
        critMode: mode,
        critMultiplier: critWeight > 0 ? weightedCritMultiplier / critWeight : 1,
        singleDamage,
        finalDamage,
    }
}

function aggregateGeneratedSharpDamageEvent({ event, parentResult, componentResults, target, includeWhiteBox }) {
    const damageVariants = Object.fromEntries(SHARP_CRIT_MODES.map(mode => [
        mode,
        generatedSharpDamageVariant(componentResults, mode, event.count),
    ]))
    const selectedVariant = damageVariants[normalizeSharpCritMode(event.critMode)] ?? damageVariants.expected
    const componentBreakdowns = componentResults.map(component => component.targetBreakdown)
    const componentMultipliers = componentResults.map(component => component.multipliers)
    const aggregateInput = { ...parentResult.input, ...event, target }
    return {
        ...parentResult,
        id: event.id,
        kind: "sharp",
        finalDamage: selectedVariant.finalDamage,
        singleDamage: selectedVariant.singleDamage,
        damageVariants,
        input: aggregateInput,
        multipliers: {
            ...parentResult.multipliers,
            crit: selectedVariant.critMultiplier,
            segmented: true,
            componentMultipliers,
        },
        targetBreakdown: {
            ...parentResult.targetBreakdown,
            segmented: true,
            componentBreakdowns,
        },
        components: componentResults,
        whiteBoxRows: includeWhiteBox
            ? generatedDirectDamageWhiteBoxRows(parentResult.whiteBoxRows, componentResults, selectedVariant.finalDamage)
            : [],
    }
}

function calculateSharpDamageEvent({ event, panel, outOfCombatPanel = panel, bonusTotals, target, agent, includeWhiteBox }) {
    const componentEvents = generatedSharpDamageComponentEvents(event)
    if (componentEvents.length < 2) {
        return calculateSharpDamageEventCore({
            event,
            panel,
            outOfCombatPanel,
            bonusTotals,
            target,
            agent,
            includeWhiteBox,
        })
    }
    const componentResults = componentEvents.map(componentEvent => calculateSharpDamageEventCore({
        event: componentEvent,
        panel,
        outOfCombatPanel,
        bonusTotals,
        target,
        agent,
        includeWhiteBox,
    }))
    const parentResult = calculateSharpDamageEventCore({
        event: { ...event, generatedSkillComponents: [] },
        panel,
        outOfCombatPanel,
        bonusTotals,
        target,
        agent,
        includeWhiteBox,
    })
    return aggregateGeneratedSharpDamageEvent({
        event,
        parentResult,
        componentResults,
        target,
        includeWhiteBox,
    })
}

function generatedDirectDamageVariant(componentResults, mode, count) {
    let finalDamage = 0
    let singleDamage = 0
    let weightedCritMultiplier = 0
    let critWeight = 0
    for (const component of componentResults) {
        const variant = component?.damageVariants?.[mode]
        if (!variant) {
            continue
        }
        const componentSingleDamage = Number(variant.singleDamage ?? 0)
        finalDamage += Number(variant.finalDamage ?? componentSingleDamage * Number(count ?? 1))
        singleDamage += componentSingleDamage
        const componentCritMultiplier = Number(variant.critMultiplier ?? 1)
        const preCritDamage = componentCritMultiplier !== 0
            ? componentSingleDamage / componentCritMultiplier
            : componentSingleDamage
        weightedCritMultiplier += componentCritMultiplier * Math.max(0, preCritDamage)
        critWeight += Math.max(0, preCritDamage)
    }

    return {
        critMode: mode,
        critMultiplier: critWeight > 0 ? weightedCritMultiplier / critWeight : 1,
        singleDamage,
        finalDamage,
    }
}

function generatedUniformComponentValue(componentResults = [], key, fallback = null) {
    const values = componentResults.map(component => component?.[key])
    if (!values.length || values.some(value => value === undefined)) {
        return fallback
    }
    const first = values[0]
    const uniform = values.every(value => {
        if (typeof value === "number" && typeof first === "number") {
            return Math.abs(value - first) <= 1e-12 * Math.max(1, Math.abs(value), Math.abs(first))
        }
        return value === first
    })
    return uniform ? first : null
}

function generatedSummedComponentValue(componentResults = [], key, fallback = 0) {
    let sum = 0
    let found = false
    for (const component of componentResults) {
        const value = Number(component?.[key])
        if (!Number.isFinite(value)) {
            continue
        }
        sum += value
        found = true
    }
    return found ? sum : fallback
}

function generatedSegmentedNumericFields(parentValue = {}, componentValues = [], excludedKeys = new Set()) {
    const result = { ...parentValue }
    for (const [key, value] of Object.entries(parentValue)) {
        if (excludedKeys.has(key) || typeof value !== "number") {
            continue
        }
        result[key] = generatedUniformComponentValue(componentValues, key, value)
    }
    return result
}

function generatedWhiteBoxRowVaries(componentResults = [], rowKey) {
    const componentRows = componentResults
        .map(component => (component.whiteBoxRows ?? []).find(row => whiteBoxRowIdentity(row) === rowKey))
        .filter(Boolean)
    if (componentRows.length > 0 && componentRows.length < componentResults.length) {
        return true
    }
    return componentRows.length > 1
        && generatedUniformComponentValue(componentRows, "value", null) === null
}

function generatedDirectDamageWhiteBoxRows(parentRows = [], componentResults = [], finalDamage = 0) {
    const rows = parentRows.map(row => ({
        ...row,
        ...(Array.isArray(row?.formulaLines) ? { formulaLines: [...row.formulaLines] } : {}),
    }))
    const componentLines = componentResults.map((component, index) =>
        `${index + 1}. ${component.label ?? component.input?.skillSource?.label ?? "分段"} = ${formatDamageNumber(component.finalDamage)}`)
    const segmentedRowKeys = new Set([
        "crit.ordinary",
        "crit.sharp",
        "bonus.damage",
        "bonus.ordinary",
        "bonus.sharp",
        "bonus.sheer",
        "target.defense",
        "target.resistance",
        "target.stun",
        "extra.imbuement",
        "extra.finalDmg",
    ])
    for (const row of rows) {
        const rowKey = whiteBoxRowIdentity(row)
        if (!segmentedRowKeys.has(rowKey) || !generatedWhiteBoxRowVaries(componentResults, rowKey)) {
            continue
        }
        const componentLinesForRow = componentResults.map((component, index) => {
            const componentRow = (component.whiteBoxRows ?? []).find(item => whiteBoxRowIdentity(item) === rowKey)
            if (!componentRow) {
                return `${index + 1}. ${component.label ?? "分段"}: 1.0000（无额外加成）`
            }
            const lines = Array.isArray(componentRow.formulaLines)
                ? componentRow.formulaLines
                : String(componentRow.formula ?? "").split(/\r?\n/u).filter(Boolean)
            return `${index + 1}. ${component.label ?? "分段"}: ${lines.join("；")}`
        })
        row.formulaLines = [
            "本事件按各段分别匹配目标乘区",
            ...componentLinesForRow,
        ]
        delete row.formula
        row.value = null
        row.displayValue = "分段"
    }
    const finalRow = rows.find(row => whiteBoxRowIdentity(row) === "result.finalDamage")
    if (finalRow) {
        finalRow.formulaLines = [
            "各段最终伤害相加",
            ...componentLines,
        ]
        delete finalRow.formula
        finalRow.value = finalDamage
        finalRow.displayValue = formatDamageNumber(finalDamage)
    }
    if (componentLines.length) {
        rows.push({
            label: "分段明细",
            formulaLines: componentLines,
            value: finalDamage,
            displayValue: formatDamageNumber(finalDamage),
        })
    }
    return rows
}

function aggregateGeneratedDirectDamageEvent({ event, parentResult, componentResults, target, includeWhiteBox }) {
    const damageVariants = Object.fromEntries(
        ["expected", "crit", "nonCrit"].map(mode => [
            mode,
            generatedDirectDamageVariant(componentResults, mode, event.count),
        ]),
    )
    const selectedVariant = damageVariants[event.critMode] ?? damageVariants.expected
    const componentBreakdowns = componentResults.map(component => component.targetBreakdown)
    const componentMultipliers = componentResults.map(component => component.multipliers)
    const componentSnapshots = componentResults.map(component => component.panelSnapshot)
    const componentDamageBases = [...new Set(componentMultipliers
        .map(multipliers => String(multipliers?.damageBasis ?? "").trim())
        .filter(Boolean))]
    const aggregateMultipliers = {
        ...generatedSegmentedNumericFields(
            parentResult.multipliers,
            componentMultipliers,
            new Set(["skill", "baseSkill", "skillMultiplierBonus", "crit", "segmented", "componentMultipliers"]),
        ),
        damageBasis: componentDamageBases.length === 1 ? componentDamageBases[0] : null,
        baseSkill: generatedSummedComponentValue(componentMultipliers, "baseSkill", parentResult.multipliers.baseSkill),
        skillMultiplierBonus: generatedSummedComponentValue(
            componentMultipliers,
            "skillMultiplierBonus",
            parentResult.multipliers.skillMultiplierBonus,
        ),
        skill: generatedSummedComponentValue(componentMultipliers, "skill", parentResult.multipliers.skill),
        crit: selectedVariant.critMultiplier,
        segmented: true,
        componentMultipliers,
    }
    const aggregatePanelSnapshot = {
        ...generatedSegmentedNumericFields(
            parentResult.panelSnapshot,
            componentSnapshots,
            new Set(["segmented", "componentSnapshots"]),
        ),
        segmented: true,
        componentSnapshots,
    }
    const aggregateTargetBreakdown = {
        ...generatedSegmentedNumericFields(
            parentResult.targetBreakdown,
            componentBreakdowns,
            new Set(["segmented", "componentBreakdowns"]),
        ),
        segmented: true,
        componentBreakdowns,
    }
    const aggregateInput = {
        ...parentResult.input,
        ...event,
        target,
        generatedDamageBases: componentDamageBases,
        damageBasis: componentDamageBases.length === 1 ? componentDamageBases[0] : null,
        skillSource: event.skillSource
            ? {
                ...event.skillSource,
                damageBasis: componentDamageBases.length === 1 ? componentDamageBases[0] : null,
            }
            : event.skillSource,
    }
    return {
        ...parentResult,
        id: event.id,
        kind: event.kind,
        settlementType: event.settlementType ?? null,
        label: event.skillSource?.label ?? event.label ?? parentResult.label,
        finalDamage: selectedVariant.finalDamage,
        singleDamage: selectedVariant.singleDamage,
        damageVariants,
        count: event.count,
        input: aggregateInput,
        panelSnapshot: aggregatePanelSnapshot,
        multipliers: aggregateMultipliers,
        targetBreakdown: aggregateTargetBreakdown,
        components: componentResults,
        whiteBoxRows: includeWhiteBox
            ? generatedDirectDamageWhiteBoxRows(parentResult.whiteBoxRows, componentResults, selectedVariant.finalDamage)
            : [],
    }
}

function calculateDirectDamageEvent({ event, panel, outOfCombatPanel = panel, rawOutOfCombatPanel = null, bonusTotals, target, includeWhiteBox }) {
    const componentEvents = generatedDirectDamageComponentEvents(event)
    if (componentEvents.length < 2) {
        return calculateDirectDamageEventCore({ event, panel, outOfCombatPanel, rawOutOfCombatPanel, bonusTotals, target, includeWhiteBox })
    }

    const componentResults = componentEvents.map(componentEvent =>
        calculateDirectDamageEventCore({
            event: componentEvent,
            panel,
            outOfCombatPanel,
            rawOutOfCombatPanel,
            bonusTotals,
            target,
            includeWhiteBox,
        }))
    const parentResult = calculateDirectDamageEventCore({
        event: {
            ...event,
            generatedSkillComponents: [],
        },
        panel,
        outOfCombatPanel,
        rawOutOfCombatPanel,
        bonusTotals,
        target,
        includeWhiteBox,
    })
    return aggregateGeneratedDirectDamageEvent({
        event,
        parentResult,
        componentResults,
        target,
        includeWhiteBox,
    })
}

function calculateSheerDamageEventCore({ event, agent, panel, outOfCombatPanel = panel, rawOutOfCombatPanel = null, bonusTotals, target, includeWhiteBox }) {
    const hp = Number(panel.hp ?? 0)
    const atk = Number(panel.atk ?? 0)
    const sheerForceFlat = isRuptureAgent(agent) ? Number(panel.sheerForceFlat ?? 0) : 0
    const sheerForce = effectiveSheerForceFromPanel(agent, panel)
    const rawCritRate = Number(panel.critRate ?? 0)
    const baseCritRateForDamage = damageCritRate(panel)
    const baseCritDmg = Number(panel.critDmg ?? 0)
    const selectedDmgBonus = selectedDmgBonusForElement(panel, event.damageElement)
    const eventTotals = eventTargetTotalsForElement(bonusTotals, event)
    const imbuementMultiplier = 1 + Number(eventTotals.imbuementDmgBonus ?? 0)
    const finalDamageMultiplier = Math.max(0, 1 + Number(eventTotals.finalDmgBonus ?? 0))
    const elementDmgKey = `${event.damageElement}Dmg`
    const elementSheerDmgKey = SHEER_DMG_KEY_BY_ELEMENT[event.damageElement]
    const elementCritDmgKey = CRIT_DMG_KEY_BY_ELEMENT[event.damageElement]
    const elementCritDmgBonus = Number(eventTotals[elementCritDmgKey] ?? 0)
    const skillTargetedCritRateBonus = Number(eventTotals.critRate ?? 0)
    const critRateForDamage = Math.max(0, Math.min(1, baseCritRateForDamage + skillTargetedCritRateBonus))
    const skillTargetedCritDmgBonus = Number(eventTotals.critDmg ?? 0)
    const targetedCritDmgBonus = skillTargetedCritDmgBonus + elementCritDmgBonus
    const critDmg = baseCritDmg + targetedCritDmgBonus
    const skillDamageBonus = Number(eventTotals.dmgBonus ?? 0) + Number(eventTotals[elementDmgKey] ?? 0)
    const dmgMultiplier = 1 + selectedDmgBonus + skillDamageBonus
    const sheerDmgBonus = Number(eventTotals.sheerDmgBonus ?? 0) + Number(eventTotals[elementSheerDmgKey] ?? 0)
    const sheerDmgMultiplier = 1 + sheerDmgBonus
    const skillMultiplierBonus = Number(eventTotals.skillMultiplierBonus ?? 0)
    const effectiveSkillMultiplier = Math.max(0, Number(event.skillMultiplier ?? 0) + skillMultiplierBonus)
    const targetBreakdown = sheerTargetBreakdownForElement(panel, bonusTotals, target, event.damageElement, eventTotals, event.stunned)
    const baseSingleDamage = sheerForce
        * effectiveSkillMultiplier
        * imbuementMultiplier
        * finalDamageMultiplier
        * dmgMultiplier
        * sheerDmgMultiplier
        * targetBreakdown.resistanceMultiplier
        * targetBreakdown.activeStunMultiplier
        * event.damageScale
    const damageVariant = mode => {
        const critMultiplier = critMultiplierForMode(panel, mode, targetedCritDmgBonus, skillTargetedCritRateBonus)
        const singleDamage = baseSingleDamage * critMultiplier
        return {
            critMode: mode,
            critMultiplier,
            singleDamage,
            finalDamage: singleDamage * event.count,
        }
    }
    const damageVariants = {
        expected: damageVariant("expected"),
        crit: damageVariant("crit"),
        nonCrit: damageVariant("nonCrit"),
    }
    const selectedVariant = damageVariants[event.critMode] ?? damageVariants.expected
    const critMultiplier = selectedVariant.critMultiplier
    const singleDamage = selectedVariant.singleDamage
    const finalDamage = singleDamage * event.count

    return {
        id: event.id,
        kind: event.kind,
        settlementType: event.settlementType ?? null,
        label: event.skillSource?.label ?? event.label ?? "贯穿伤害",
        ...(event.lockedByCinemaLevel > 0 ? { lockedByCinemaLevel: event.lockedByCinemaLevel } : {}),
        finalDamage,
        singleDamage,
        damageVariants,
        count: event.count,
        input: {
            ...event,
            target,
        },
        panelSnapshot: {
            hp,
            atk,
            sheerForceFlat,
            damageScale: event.damageScale,
            sheerForce,
            critRate: rawCritRate,
            effectiveCritRate: critRateForDamage,
            targetedCritRateBonus: skillTargetedCritRateBonus,
            critDmg,
            baseCritDmg,
            elementCritDmgBonus,
            targetedCritDmgBonus,
            dmgBonus: Number(panel.dmgBonus ?? 0),
            [elementDmgKey]: Number(panel[elementDmgKey] ?? 0),
        },
        multipliers: {
            imbuement: imbuementMultiplier,
            ...(finalDamageMultiplier !== 1 ? { finalDmg: finalDamageMultiplier } : {}),
            hp,
            atk,
            sheerForce,
            sheerForceFlat,
            skill: effectiveSkillMultiplier,
            baseSkill: Number(event.skillSource?.baseSkillMultiplier ?? event.skillMultiplier),
            ...(event.skillSource?.skillMultiplierFactor !== undefined
                ? { skillMultiplierFactor: Number(event.skillSource.skillMultiplierFactor) }
                : {}),
            skillMultiplierBonus,
            crit: critMultiplier,
            critRate: critRateForDamage,
            rawCritRate,
            critDmg,
            dmg: dmgMultiplier,
            skillDamageBonus,
            sheerDamage: sheerDmgMultiplier,
            sheerDmgBonus,
            defense: 1,
            resistance: targetBreakdown.resistanceMultiplier,
            stun: targetBreakdown.activeStunMultiplier,
        },
        targetBreakdown,
        whiteBoxRows: includeWhiteBox
            ? sheerDamageWhiteBoxRows({
                event,
                hp,
                atk,
                sheerForceFlat,
                sheerForce,
                outOfCombatPanel,
                rawOutOfCombatPanel,
                critMultiplier,
                critRateForDamage,
                critDmg,
                baseCritDmg,
                skillTargetedCritRateBonus,
                skillTargetedCritDmgBonus,
                elementCritDmgBonus,
                selectedDmgBonus,
                skillDamageBonus,
                dmgMultiplier,
                imbuementMultiplier,
                finalDamageMultiplier,
                targetBreakdown,
                skillMultiplierBonus,
                effectiveSkillMultiplier,
                sheerDmgBonus,
                sheerDmgMultiplier,
                finalDamage,
                singleDamage,
            })
            : [],
    }
}

function aggregateGeneratedSheerDamageEvent({ event, parentResult, componentResults, target, includeWhiteBox }) {
    const damageVariants = Object.fromEntries(
        ["expected", "crit", "nonCrit"].map(mode => [
            mode,
            generatedDirectDamageVariant(componentResults, mode, event.count),
        ]),
    )
    const selectedVariant = damageVariants[event.critMode] ?? damageVariants.expected
    const componentBreakdowns = componentResults.map(component => component.targetBreakdown)
    const componentMultipliers = componentResults.map(component => component.multipliers)
    const componentSnapshots = componentResults.map(component => component.panelSnapshot)
    const aggregateMultipliers = {
        ...generatedSegmentedNumericFields(
            parentResult.multipliers,
            componentMultipliers,
            new Set(["skill", "baseSkill", "skillMultiplierBonus", "crit", "segmented", "componentMultipliers"]),
        ),
        baseSkill: generatedSummedComponentValue(componentMultipliers, "baseSkill", parentResult.multipliers.baseSkill),
        skillMultiplierBonus: generatedSummedComponentValue(
            componentMultipliers,
            "skillMultiplierBonus",
            parentResult.multipliers.skillMultiplierBonus,
        ),
        skill: generatedSummedComponentValue(componentMultipliers, "skill", parentResult.multipliers.skill),
        crit: selectedVariant.critMultiplier,
        segmented: true,
        componentMultipliers,
    }
    const aggregatePanelSnapshot = {
        ...generatedSegmentedNumericFields(
            parentResult.panelSnapshot,
            componentSnapshots,
            new Set(["segmented", "componentSnapshots"]),
        ),
        segmented: true,
        componentSnapshots,
    }
    const aggregateTargetBreakdown = {
        ...generatedSegmentedNumericFields(
            parentResult.targetBreakdown,
            componentBreakdowns,
            new Set(["segmented", "componentBreakdowns"]),
        ),
        segmented: true,
        componentBreakdowns,
    }
    const aggregateInput = {
        ...parentResult.input,
        ...event,
        target,
    }
    return {
        ...parentResult,
        id: event.id,
        kind: event.kind,
        settlementType: event.settlementType ?? null,
        label: event.skillSource?.label ?? event.label ?? parentResult.label,
        finalDamage: selectedVariant.finalDamage,
        singleDamage: selectedVariant.singleDamage,
        damageVariants,
        count: event.count,
        input: aggregateInput,
        panelSnapshot: aggregatePanelSnapshot,
        multipliers: aggregateMultipliers,
        targetBreakdown: aggregateTargetBreakdown,
        components: componentResults,
        whiteBoxRows: includeWhiteBox
            ? generatedDirectDamageWhiteBoxRows(parentResult.whiteBoxRows, componentResults, selectedVariant.finalDamage)
            : [],
    }
}

function calculateSheerDamageEvent({ event, agent, panel, outOfCombatPanel = panel, rawOutOfCombatPanel = null, bonusTotals, target, includeWhiteBox }) {
    const componentEvents = generatedSheerDamageComponentEvents(event)
    if (componentEvents.length < 2) {
        return calculateSheerDamageEventCore({ event, agent, panel, outOfCombatPanel, rawOutOfCombatPanel, bonusTotals, target, includeWhiteBox })
    }

    const componentResults = componentEvents.map(componentEvent =>
        calculateSheerDamageEventCore({
            event: componentEvent,
            agent,
            panel,
            outOfCombatPanel,
            rawOutOfCombatPanel,
            bonusTotals,
            target,
            includeWhiteBox,
        }))
    const parentResult = calculateSheerDamageEventCore({
        event: {
            ...event,
            generatedSkillComponents: [],
        },
        agent,
        panel,
        outOfCombatPanel,
        rawOutOfCombatPanel,
        bonusTotals,
        target,
        includeWhiteBox,
    })
    return aggregateGeneratedSheerDamageEvent({
        event,
        parentResult,
        componentResults,
        target,
        includeWhiteBox,
    })
}

function releaseOnlyBonusTotals(bonusTotals = {}) {
    return {
        damageModifiers: (bonusTotals.damageModifiers ?? []).filter(modifier =>
            Array.isArray(modifier?.appliesTo?.settlementTypes)
            && modifier.appliesTo.settlementTypes.includes("release")),
    }
}

function isReleaseSourceModifier(modifier) {
    const settlementTypes = modifier?.appliesTo?.settlementTypes
    if (Array.isArray(settlementTypes) && settlementTypes.length && settlementTypes.includes("release")) {
        return false
    }
    return modifier?.id !== "velina-c6-wind-corrosion-recast-damage"
        && (
            modifier?.kind !== "anomalyDamageBonus"
            || !Array.isArray(modifier?.appliesTo?.settlementTypes)
            || modifier.appliesTo.settlementTypes.length === 0
            || modifier.appliesTo.settlementTypes.includes("attribute")
        )
}

function releaseSourceBonusTotals(bonusTotals = {}) {
    return {
        ...bonusTotals,
        damageModifiers: (bonusTotals.damageModifiers ?? []).filter(isReleaseSourceModifier),
    }
}

function addEventTotals(...totals) {
    const result = Object.create(null)
    for (const source of totals) {
        for (const [key, value] of Object.entries(source ?? {})) {
            const current = Number(result[key] ?? 0)
            const next = Number(value ?? 0)
            result[key] = key === "stunDmgMultiplierBonusFloorAlways" ? Math.max(current, next) : current + next
        }
    }
    return result
}

function releaseSourceContext(event, panel, outOfCombatPanel, bonusTotals, agentLevel) {
    const sourceAgentId = String(event.anomalySource?.actorRef?.agentId ?? event.triggerActorRef?.agentId ?? "")
    const triggerAgentId = String(event.triggerActorRef?.agentId ?? "")
    const snapshot = normalizeAnomalySourceSnapshot(event.anomalySource?.snapshot)
    if (sourceAgentId && sourceAgentId !== triggerAgentId) {
        if (!snapshot || snapshot.agentId !== sourceAgentId) {
            throw new Error("外部原异常施加者缺少有效的冻结快照。")
        }
        return {
            agentId: sourceAgentId,
            panel: snapshot.panel,
            outOfCombatPanel: snapshot.outOfCombatPanel,
            bonusTotals: snapshot.buffTotals,
            agentLevel: snapshot.agentLevel,
            snapshot,
        }
    }
    return {
        agentId: triggerAgentId,
        panel,
        outOfCombatPanel,
        bonusTotals,
        agentLevel,
        snapshot: null,
    }
}

export function calculateAnomalyUnitDamage({
    event,
    panel,
    bonusTotals,
    target,
    agentLevel,
    includeCrit = false,
    outOfCombatPanel = panel,
} = {}) {
    const sourceEvent = {
        ...event,
        settlementType: "attribute",
        anomalyVariant: "normal",
        baseMultiplier: Number(event.baseMultiplierPerProc ?? event.baseMultiplier ?? 0),
        procCount: 1,
        count: 1,
        damageScale: 1,
    }
    const eventTotals = eventTargetTotalsForElement(bonusTotals, sourceEvent)
    const selectedDmgBonus = selectedDmgBonusForElement(panel, sourceEvent.damageElement)
    const elementDmgKey = `${sourceEvent.damageElement}Dmg`
    const targetedDmgBonus = Number(eventTotals.dmgBonus ?? 0) + Number(eventTotals[elementDmgKey] ?? 0)
    const dmgMultiplier = 1 + selectedDmgBonus + targetedDmgBonus
    const baseMultiplierBonus = sumDamageModifiers(bonusTotals, sourceEvent, "baseMultiplierBonus")
    const effectiveBaseMultiplier = Math.max(0, Number(sourceEvent.baseMultiplier ?? 0) + baseMultiplierBonus)
    const targetBreakdown = targetBreakdownForElement(
        panel,
        bonusTotals,
        target,
        sourceEvent.damageElement,
        eventTotals,
        sourceEvent.stunned,
    )
    const anomalyProficiencyMultiplier = Math.max(0, Number(panel.anomalyProficiency ?? 0)) / 100
    const levelMultiplier = anomalyLevelMultiplier(agentLevel)
    const anomalyDamageBonus = 1 + Number(eventTotals.anomalyDamageBonus ?? 0)
    const alienation = alienationBreakdownForEvent(bonusTotals, sourceEvent)
    const anomalyCrit = includeCrit
        ? resolveAnomalyCritForEvent(sourceEvent, bonusTotals, panel, outOfCombatPanel)
        : { critRate: 0, critDmg: 0, multiplier: 1 }
    const damage = Number(panel.atk ?? 0)
        * effectiveBaseMultiplier
        * dmgMultiplier
        * targetBreakdown.defenseMultiplier
        * targetBreakdown.resistanceMultiplier
        * targetBreakdown.activeStunMultiplier
        * anomalyProficiencyMultiplier
        * levelMultiplier
        * anomalyDamageBonus
        * alienation.multiplier
        * anomalyCrit.multiplier
    return {
        damage,
        sourceEvent,
        eventTotals,
        selectedDmgBonus,
        targetedDmgBonus,
        dmgMultiplier,
        baseMultiplierBonus,
        effectiveBaseMultiplier,
        targetBreakdown,
        anomalyProficiencyMultiplier,
        levelMultiplier,
        anomalyDamageBonus,
        alienation,
        anomalyCrit,
    }
}

function calculateTurbulenceDamageEvent({ event, panel, outOfCombatPanel = panel, bonusTotals, target, agentLevel, includeWhiteBox }) {
    const sourceEvent = {
        ...event,
        settlementType: "turbulence",
        damageElement: event.damageElement,
        count: 1,
        damageScale: event.damageScale,
    }
    const eventTotals = eventTargetTotalsForElement(bonusTotals, sourceEvent)
    const selectedDmgBonus = selectedDmgBonusForElement(panel, sourceEvent.damageElement)
    const elementDmgKey = `${sourceEvent.damageElement}Dmg`
    const skillDamageBonus = Number(eventTotals.dmgBonus ?? 0) + Number(eventTotals[elementDmgKey] ?? 0)
    const dmgMultiplier = 1 + selectedDmgBonus + skillDamageBonus
    const targetBreakdown = targetBreakdownForElement(panel, bonusTotals, target, sourceEvent.damageElement, eventTotals, sourceEvent.stunned)
    const anomalyProficiencyMultiplier = Math.max(0, Number(panel.anomalyProficiency ?? 0)) / 100
    const levelMultiplier = anomalyLevelMultiplier(agentLevel)
    const anomalyDamageBonus = 1
        + Number(eventTotals.anomalyDamageBonus ?? 0)
        + Number(eventTotals.turbulenceDamageBonus ?? 0)
    const attributeAnomalyDamageBonus = 1 + Number(eventTotals.anomalyDamageBonus ?? 0)
    const turbulenceDamageBonusMultiplier = 1 + Number(eventTotals.turbulenceDamageBonus ?? 0)
    const baseMultiplierBonus = sumDamageModifiers(bonusTotals, sourceEvent, "turbulenceBaseMultiplierBonus")
    const effectiveBaseMultiplier = Math.max(0, Number(event.baseMultiplier ?? 0) + baseMultiplierBonus)
    const anomalyCrit = resolveAnomalyCritForEvent(sourceEvent, bonusTotals, panel, outOfCombatPanel)
    const baseSingleDamage = Number(panel.atk ?? 0)
        * effectiveBaseMultiplier
        * dmgMultiplier
        * targetBreakdown.defenseMultiplier
        * targetBreakdown.resistanceMultiplier
        * targetBreakdown.activeStunMultiplier
        * anomalyProficiencyMultiplier
        * levelMultiplier
        * anomalyDamageBonus
        * event.damageScale
    const singleDamage = baseSingleDamage * anomalyCrit.multiplier
    const finalDamage = singleDamage * event.count
    return {
        id: event.id,
        kind: event.kind,
        settlementType: "turbulence",
        label: event.label ?? `乱流（${localizedName(event.anomalyLabel, event.anomalyEffect)}）`,
        finalDamage,
        singleDamage,
        critInfo: anomalyCrit,
        ...(includeWhiteBox && anomalyCrit.available ? { damageVariants: anomalyDamageVariants(baseSingleDamage, event.count, anomalyCrit) } : {}),
        count: event.count,
        input: { ...event, target, agentLevel: normalizeAgentLevel(agentLevel) },
        panelSnapshot: {
            atk: Number(panel.atk ?? 0),
            anomalyProficiency: Number(panel.anomalyProficiency ?? 0),
            initialAnomalyMastery: Number(outOfCombatPanel?.anomalyMastery ?? panel.anomalyMastery ?? 0),
            baseAnomalyEffect: event.anomalyEffect,
            damageElement: sourceEvent.damageElement,
        },
        multipliers: {
            atk: Number(panel.atk ?? 0),
            anomaly: effectiveBaseMultiplier,
            baseMultiplier: Number(event.baseMultiplier ?? 0),
            baseMultiplierBonus,
            turbulenceBaseMultiplierBonus: baseMultiplierBonus,
            dmg: dmgMultiplier,
            defense: targetBreakdown.defenseMultiplier,
            resistance: targetBreakdown.resistanceMultiplier,
            stun: targetBreakdown.activeStunMultiplier,
            anomalyProficiency: anomalyProficiencyMultiplier,
            anomalyLevel: levelMultiplier,
            anomalyDamage: anomalyDamageBonus,
            anomalyCrit: anomalyCrit.multiplier,
            anomalyCritRate: anomalyCrit.critRate,
            anomalyCritDmg: anomalyCrit.critDmg,
            remainingSeconds: Number(event.remainingSeconds ?? 0),
            elapsedSeconds: Number(event.elapsedSeconds ?? 0),
            tickCount: Number(event.tickCount ?? 0),
            damageScale: event.damageScale,
        },
        targetBreakdown,
        turbulence: {
            baseAnomalyEffect: event.anomalyEffect,
            remainingSeconds: Number(event.remainingSeconds ?? 0),
            elapsedSeconds: Number(event.elapsedSeconds ?? 0),
        },
        whiteBoxRows: includeWhiteBox
            ? anomalyDamageWhiteBoxRows({
                event,
                atk: Number(panel.atk ?? 0),
                selectedDmgBonus,
                skillDamageBonus,
                dmgMultiplier,
                targetBreakdown,
                anomalyProficiencyMultiplier,
                levelMultiplier,
                anomalyDamageBonus,
                attributeAnomalyDamageBonus,
                turbulenceDamageBonusMultiplier,
                alienation: null,
                anomalyCrit,
                baseMultiplierBonus,
                effectiveBaseMultiplier,
                finalDamage,
                singleDamage,
            })
            : [],
    }
}

function calculateReleaseDamageEvent({ event, panel, outOfCombatPanel, bonusTotals, target, agentLevel, includeWhiteBox }) {
    const source = releaseSourceContext(event, panel, outOfCombatPanel, bonusTotals, agentLevel)
    const sourceUnit = calculateAnomalyUnitDamage({
        event,
        panel: source.panel,
        outOfCombatPanel: source.outOfCombatPanel,
        bonusTotals: releaseSourceBonusTotals(source.bonusTotals),
        target,
        agentLevel: source.agentLevel,
    })
    const triggerBonusTotals = releaseOnlyBonusTotals(bonusTotals)
    const releaseModifiers = releaseModifierValuesForEvent(triggerBonusTotals, event)
    const releaseBreakdown = releaseBreakdownForEvent(event, panel, outOfCombatPanel, releaseModifiers)
    const triggerEventTotals = eventTargetTotalsForElement(triggerBonusTotals, event)
    const combinedEventTotals = addEventTotals(sourceUnit.eventTotals, triggerEventTotals)
    const elementDmgKey = `${event.damageElement}Dmg`
    const releaseTargetedDmgBonus = Number(triggerEventTotals.dmgBonus ?? 0)
        + Number(triggerEventTotals[elementDmgKey] ?? 0)
    const dmgMultiplier = sourceUnit.dmgMultiplier + releaseTargetedDmgBonus
    const isFixedReleaseMultiplier = releaseBreakdown.resultMode === "fixedAnomalyMultiplier"
    const releaseBaseMultiplierBonus = sumDamageModifiers(triggerBonusTotals, event, "baseMultiplierBonus")
    const effectiveBaseMultiplierBonus = (isFixedReleaseMultiplier ? 0 : sourceUnit.baseMultiplierBonus)
        + releaseBaseMultiplierBonus
    const effectiveBaseMultiplier = Math.max(
        0,
        (isFixedReleaseMultiplier
            ? releaseBreakdown.finalBaseMultiplier
            : sourceUnit.effectiveBaseMultiplier * releaseBreakdown.releaseScale) + releaseBaseMultiplierBonus,
    )
    const targetBreakdown = targetBreakdownForElement(
        source.panel,
        source.bonusTotals,
        target,
        event.damageElement,
        combinedEventTotals,
        event.stunned,
    )
    const sourceAnomalyDamageBonus = sourceUnit.anomalyDamageBonus
    const releaseAnomalyDamageBonus = Number(triggerEventTotals.anomalyDamageBonus ?? 0)
    const anomalyDamageBonus = sourceAnomalyDamageBonus + releaseAnomalyDamageBonus
    const alienation = sourceUnit.alienation
    const anomalyCrit = resolveAnomalyCritForEvent(event, triggerBonusTotals, panel, outOfCombatPanel)
    const baseSingleDamage = Number(source.panel.atk ?? 0)
        * effectiveBaseMultiplier
        * dmgMultiplier
        * targetBreakdown.defenseMultiplier
        * targetBreakdown.resistanceMultiplier
        * targetBreakdown.activeStunMultiplier
        * sourceUnit.anomalyProficiencyMultiplier
        * sourceUnit.levelMultiplier
        * anomalyDamageBonus
        * alienation.multiplier
        * event.damageScale
    const singleDamage = baseSingleDamage * anomalyCrit.multiplier
    const finalDamage = singleDamage * event.count

    return {
        id: event.id,
        kind: event.kind,
        settlementType: "release",
        label: event.label ?? "异放",
        finalDamage,
        singleDamage,
        critInfo: anomalyCrit,
        ...(includeWhiteBox && anomalyCrit.available ? { damageVariants: anomalyDamageVariants(baseSingleDamage, event.count, anomalyCrit) } : {}),
        count: event.count,
        input: { ...event, target, agentLevel: normalizeAgentLevel(agentLevel) },
        panelSnapshot: {
            atk: Number(source.panel.atk ?? 0),
            anomalyProficiency: Number(source.panel.anomalyProficiency ?? 0),
            penRatio: Number(source.panel.penRatio ?? 0),
            panelPenRatio: targetBreakdown.panelPenRatio,
            targetedPenRatio: targetBreakdown.targetedPenRatio,
            effectivePenRatio: targetBreakdown.penRatio,
            penFlat: Number(source.panel.penFlat ?? 0),
            triggerOutOfCombatPanel: outOfCombatPanel,
            sourceAgentId: source.agentId,
            sourceSnapshot: source.snapshot,
        },
        multipliers: {
            atk: Number(source.panel.atk ?? 0),
            anomaly: effectiveBaseMultiplier,
            baseMultiplier: releaseBreakdown.finalBaseMultiplier,
            originalAnomalyBaseMultiplier: releaseBreakdown.originalBaseMultiplier,
            releaseScale: releaseBreakdown.releaseScale,
            releaseFormulaValue: releaseBreakdown.formulaValue,
            releaseResultMode: releaseBreakdown.resultMode,
            releaseProficiencyYieldBonus: releaseModifiers.releaseProficiencyYieldBonus,
            releaseProficiencyYieldFactor: Math.max(
                0,
                1 + releaseModifiers.releaseProficiencyYieldBonus,
            ),
            releaseMultiplierBonus: releaseModifiers.releaseMultiplierBonus,
            releaseMultiplierFactor: Math.max(
                0,
                1 + releaseModifiers.releaseMultiplierBonus,
            ),
            releaseTrace: releaseBreakdown.trace,
            baseMultiplierBonus: effectiveBaseMultiplierBonus,
            releaseBaseMultiplierBonus,
            baseMultiplierScale: 1,
            dmg: dmgMultiplier,
            defense: targetBreakdown.defenseMultiplier,
            resistance: targetBreakdown.resistanceMultiplier,
            stun: targetBreakdown.activeStunMultiplier,
            anomalyProficiency: sourceUnit.anomalyProficiencyMultiplier,
            anomalyLevel: sourceUnit.levelMultiplier,
            attributeAnomalyDamage: anomalyDamageBonus,
            disorderDamage: 1,
            anomalyDamage: anomalyDamageBonus,
            ...(alienation.active ? {
                alienation: alienation.multiplier,
                alienationCoefficientBonus: alienation.coefficientBonus,
            } : {}),
            anomalyCrit: anomalyCrit.multiplier,
            anomalyCritBaseRate: anomalyCrit.baseCritRate,
            anomalyCritConvertedRate: anomalyCrit.convertedCritRate,
            anomalyCritRate: anomalyCrit.critRate,
            anomalyCritDmg: anomalyCrit.critDmg,
            damageScale: event.damageScale,
        },
        targetBreakdown,
        releaseBreakdown,
        sourceUnit,
        whiteBoxRows: includeWhiteBox
            ? anomalyDamageWhiteBoxRows({
                event,
                atk: Number(source.panel.atk ?? 0),
                selectedDmgBonus: sourceUnit.selectedDmgBonus,
                skillDamageBonus: sourceUnit.targetedDmgBonus + releaseTargetedDmgBonus,
                dmgMultiplier,
                targetBreakdown,
                anomalyProficiencyMultiplier: sourceUnit.anomalyProficiencyMultiplier,
                levelMultiplier: sourceUnit.levelMultiplier,
                anomalyDamageBonus,
                alienation,
                anomalyCrit,
                releaseBreakdown,
                baseMultiplierBonus: effectiveBaseMultiplierBonus,
                effectiveBaseMultiplier,
                finalDamage,
                singleDamage,
            })
            : [],
    }
}

function luminescenceRuntimeInput(event, panel = {}, outOfCombatPanel = panel, overrides = {}) {
    const danInitialAtk = Math.max(0, Number(overrides.danInitialAtk ?? outOfCombatPanel?.atk ?? panel?.atk ?? 0))
    const danAnomalyProficiency = Math.max(0, Number(overrides.danAnomalyProficiency ?? panel?.anomalyProficiency ?? 0))
    return {
        ...event,
        A: danInitialAtk,
        danInitialAtk,
        P: danAnomalyProficiency,
        danAnomalyProficiency,
    }
}

function evaluateLuminescenceForPanels(event, panel, outOfCombatPanel, bonusTotals, overrides = {}) {
    const modifierMultipliers = luminescenceDamageMultipliersFromModifiers(
        bonusTotals.damageModifiers ?? [],
        event,
    )
    const luminescenceDamageMultiplier = Number.isFinite(Number(overrides.luminescenceDamageMultiplier))
        ? Number(overrides.luminescenceDamageMultiplier)
        : modifierMultipliers.luminescenceDamageMultiplier
    const teamAnomalyDamageMultiplier = Number.isFinite(Number(overrides.teamAnomalyDamageMultiplier))
        ? Number(overrides.teamAnomalyDamageMultiplier)
        : modifierMultipliers.teamAnomalyDamageMultiplier
    return evaluateLuminescence({
        ...luminescenceRuntimeInput(event, panel, outOfCombatPanel, overrides),
        teamAnomalyDamageMultiplier,
        luminescenceDamageMultiplier,
    })
}

function luminescenceScoreWhiteBoxRows(evaluated) {
    const T = Number(evaluated.teammateAttack ?? 0)
    const A = Number(evaluated.danInitialAtk ?? 0)
    const P = Number(evaluated.danAnomalyProficiency ?? 0)
    const sharePct = Number(evaluated.luminescenceDamageSharePct ?? 50)
    const share = Number(evaluated.luminescenceDamageShare ?? sharePct / 100)
    const m2Term = Number(evaluated.cinemaTwoBonus ?? 0) > 0 ? " + 0.20" : ""
    const conversionCoefficient = Number(evaluated.conversionCoefficient ?? 1)
    const coreCoefficient = Number(evaluated.alpha ?? 0)
    const teamAnomalyMultiplier = Number(evaluated.teamAnomalyDamageMultiplier ?? 1)
    const luminescenceMultiplier = Number(evaluated.luminescenceDamageMultiplier ?? 1)
    const proficiencyMultiplier = Number(evaluated.proficiencyMultiplier ?? 1)
    const relativeDamageMultiplier = Number(
        evaluated.luminescenceRelativeDamageMultiplier
            ?? luminescenceMultiplier / teamAnomalyMultiplier,
    )
    const candidateCoreExpression = `[1 + ${formatDamageNumber(coreCoefficient, 6)} × ${formatDamageNumber(P)}]`
    const relativeDamageExpression = `[${formatDamageNumber(luminescenceMultiplier, 6)}`
        + ` / ${formatDamageNumber(teamAnomalyMultiplier, 6)}]`
    const formula = `[${formatDamageNumber(T)} + min(0.40 × ${formatDamageNumber(A)}, 1600)]`
        + ` × [1 + 0.10${m2Term} + 0.0002 × ${formatDamageNumber(P)}]`
        + ` × ${formatDamageNumber(teamAnomalyMultiplier, 6)}`
        + ` × (${candidateCoreExpression} × ${relativeDamageExpression})`
        + `^${formatDamageNumber(share, 6)} × k`
    const numericWeightedExpression = `(${formatDamageNumber(proficiencyMultiplier, 6)}`
        + ` × ${formatDamageNumber(relativeDamageMultiplier, 6)})`
        + `^${formatDamageNumber(share, 6)}`
    return [
        {
            label: "队友初始攻击力",
            value: T,
        },
        {
            label: "丹局外攻击力",
            value: A,
        },
        {
            label: "丹局内异常精通",
            value: P,
        },
        {
            label: "耀变在队伍总伤害中的占比",
            value: sharePct,
            displayValue: `${formatDamageNumber(sharePct, 3)}%`,
        },
        {
            label: "异化倍率",
            value: conversionCoefficient,
            displayValue: formatDamageNumber(conversionCoefficient, 6),
            formula: `1 + 0.10${m2Term} + 0.0002 × ${formatDamageNumber(P)}`
                + ` = ${formatDamageNumber(conversionCoefficient, 6)}`,
        },
        {
            label: "队伍异常评分",
            value: evaluated.score,
            displayValue: `${formatDamageNumber(evaluated.score)} × k`,
            formulaLines: [
                formula,
                `= ${formatDamageNumber(evaluated.commonDamageFactor)}`
                    + ` × ${formatDamageNumber(teamAnomalyMultiplier, 6)}`
                    + ` × ${numericWeightedExpression} × k`,
                `= ${formatDamageNumber(evaluated.score)} × k`,
                "丹所在队伍伤害的最大化，主要取决于队友攻击力、队友其他属性（如异常精通、穿透等）、耀变伤害占比、丹初始攻击力、丹局内精通。为了简化计算，我们将队友攻击力、耀变伤害占比设置为变量，队友其他属性设置为恒变量k，从而得到关于丹攻击力以及异常精通配置的最优解。",
                "该结果用于比较丹的驱动盘方案，不是实际伤害。",
            ],
        },
    ]
}

function calculateLuminescenceDamageEvent({ event, panel, outOfCombatPanel = panel, bonusTotals, includeWhiteBox }) {
    const evaluated = evaluateLuminescenceForPanels(event, panel, outOfCombatPanel, bonusTotals)
    const finalDamage = Number(evaluated.score)
    return {
        id: event.id,
        kind: "anomaly",
        settlementType: "luminescence",
        label: event.label ?? "队伍异常评分",
        objectiveKind: evaluated.objectiveKind,
        scoreSuffix: evaluated.scoreSuffix,
        score: finalDamage,
        finalDamage,
        singleDamage: finalDamage,
        count: 1,
        scalarReady: true,
        scalarBlockReasons: [],
        input: evaluated.event,
        panelSnapshot: {
            atk: Number(outOfCombatPanel?.atk ?? panel?.atk ?? 0),
            anomalyProficiency: Number(panel?.anomalyProficiency ?? 0),
        },
        multipliers: {
            alienation: evaluated.conversionCoefficient,
            proficiency: evaluated.proficiencyMultiplier,
            teamAnomalyDamage: evaluated.teamAnomalyDamageMultiplier,
            luminescenceDamage: evaluated.luminescenceDamageMultiplier,
            luminescenceShare: evaluated.luminescenceDamageShare,
            otherAnomaly: evaluated.otherAnomalyFactor,
            luminescenceFactor: evaluated.luminescenceFactor,
            weightedOtherAnomaly: evaluated.weightedOtherAnomalyMultiplier,
            weightedLuminescence: evaluated.weightedExclusiveMultiplier,
            weightedTeamScore: evaluated.weightedTeamScoreMultiplier,
        },
        targetBreakdown: {},
        luminescence: {
            teammateAttack: evaluated.teammateAttack,
            sharedAttack: evaluated.sharedAttack,
            attackPool: evaluated.attackPool,
            conversionCoefficient: evaluated.conversionCoefficient,
            proficiencyMultiplier: evaluated.proficiencyMultiplier,
            teamAnomalyDamageMultiplier: evaluated.teamAnomalyDamageMultiplier,
            teamAnomalyDamageBonus: evaluated.teamAnomalyDamageBonus,
            luminescenceDamageMultiplier: evaluated.luminescenceDamageMultiplier,
            luminescenceDamageBonus: evaluated.luminescenceDamageBonus,
            luminescenceExclusiveDamageBonus: evaluated.luminescenceExclusiveDamageBonus,
            luminescenceRelativeDamageMultiplier: evaluated.luminescenceRelativeDamageMultiplier,
            luminescenceDamageSharePct: evaluated.luminescenceDamageSharePct,
            luminescenceDamageShare: evaluated.luminescenceDamageShare,
            commonDamageFactor: evaluated.commonDamageFactor,
            otherAnomalyFactor: evaluated.otherAnomalyFactor,
            luminescenceFactor: evaluated.luminescenceFactor,
            luminescenceRelativeFactor: evaluated.luminescenceRelativeFactor,
            exclusiveLuminescenceFactor: evaluated.exclusiveLuminescenceFactor,
            weightedOtherAnomalyMultiplier: evaluated.weightedOtherAnomalyMultiplier,
            weightedExclusiveMultiplier: evaluated.weightedExclusiveMultiplier,
            weightedTeamScoreMultiplier: evaluated.weightedTeamScoreMultiplier,
            score: finalDamage,
        },
        whiteBoxRows: includeWhiteBox ? luminescenceScoreWhiteBoxRows(evaluated) : [],
    }
}

function calculateAnomalyDamageEventCore({ event, panel, outOfCombatPanel = panel, bonusTotals, target, agentLevel, includeWhiteBox }) {
    const atk = Number(panel.atk ?? 0)
    const isDisorder = isDisorderDamageEvent(event)
    const selectedDmgBonus = selectedDmgBonusForElement(panel, event.damageElement)
    const eventTotals = eventTargetTotalsForElement(bonusTotals, event)
    const elementDmgKey = `${event.damageElement}Dmg`
    const skillDamageBonus = Number(eventTotals.dmgBonus ?? 0) + Number(eventTotals[elementDmgKey] ?? 0)
    const dmgMultiplier = 1 + selectedDmgBonus + skillDamageBonus
    const targetBreakdown = targetBreakdownForElement(panel, bonusTotals, target, event.damageElement, eventTotals, event.stunned)
    const anomalyProficiencyMultiplier = Math.max(0, Number(panel.anomalyProficiency ?? 0)) / 100
    const levelMultiplier = anomalyLevelMultiplier(agentLevel)
    const attributeAnomalyDamageBonus = isDisorder ? 1 : 1 + Number(eventTotals.attributeAnomalyDamageBonus ?? 0)
    const disorderDamageBonus = isDisorder ? 1 + Number(eventTotals.disorderDamageBonus ?? 0) : 1
    const anomalyDamageBonus = isDisorder ? disorderDamageBonus : attributeAnomalyDamageBonus
    const alienation = alienationBreakdownForEvent(bonusTotals, event)
    const baseMultiplierBonus = isDisorder
        ? sumDamageModifiers(bonusTotals, event, "disorderBaseMultiplierBonus")
        : sumDamageModifiers(bonusTotals, event, "baseMultiplierBonus")
    const baseMultiplierScale = isDisorder ? disorderMultiplierScale(event.disorderType, event.polarizedRatioPct) : 1
    const baseMultiplier = Number(event.baseMultiplier ?? 0)
    const effectiveBaseMultiplier = Math.max(0, baseMultiplier + baseMultiplierBonus) * baseMultiplierScale
    const anomalyProficiencyValue = Math.max(0, Number(panel.anomalyProficiency ?? 0))
    const additionalProficiencyMultiplier = isDisorder && event.disorderType === "polarized"
        ? Math.max(0, Number(event.additionalProficiencyMultiplier ?? 0))
        : 0
    const additionalBaseDamage = additionalProficiencyMultiplier > 0
        ? anomalyProficiencyValue * additionalProficiencyMultiplier
        : 0
    const baseDamage = additionalProficiencyMultiplier > 0
        ? atk * effectiveBaseMultiplier + additionalBaseDamage
        : atk * effectiveBaseMultiplier
    const anomalyCrit = resolveAnomalyCritForEvent(event, bonusTotals, panel, outOfCombatPanel)
    const baseSingleDamage = baseDamage
        * dmgMultiplier
        * targetBreakdown.defenseMultiplier
        * targetBreakdown.resistanceMultiplier
        * targetBreakdown.activeStunMultiplier
        * anomalyProficiencyMultiplier
        * levelMultiplier
        * anomalyDamageBonus
        * alienation.multiplier
        * event.damageScale
    const singleDamage = baseSingleDamage * anomalyCrit.multiplier
    const finalDamage = singleDamage * event.count

    return {
        id: event.id,
        kind: event.kind,
        settlementType: event.settlementType ?? (isDisorderDamageEvent(event) ? "disorder" : "attribute"),
        label: event.label ?? (event.anomalyVariant === "polarizedAssault"
            ? "极性强击"
            : event.anomalyVariant === "release"
                ? "异放"
            : localizedName(event.anomalyLabel, event.anomalyEffect ?? event.previousAnomalyEffect)),
        finalDamage,
        singleDamage,
        critInfo: anomalyCrit,
        ...(includeWhiteBox && anomalyCrit.available ? { damageVariants: anomalyDamageVariants(baseSingleDamage, event.count, anomalyCrit) } : {}),
        count: event.count,
        input: {
            ...event,
            target,
            agentLevel: normalizeAgentLevel(agentLevel),
        },
        panelSnapshot: {
            atk,
            anomalyProficiency: Number(panel.anomalyProficiency ?? 0),
            initialAnomalyMastery: Number(outOfCombatPanel?.anomalyMastery ?? panel.anomalyMastery ?? 0),
            dmgBonus: Number(panel.dmgBonus ?? 0),
            [`${event.damageElement}Dmg`]: Number(panel[`${event.damageElement}Dmg`] ?? 0),
            penRatio: Number(panel.penRatio ?? 0),
            panelPenRatio: targetBreakdown.panelPenRatio,
            targetedPenRatio: targetBreakdown.targetedPenRatio,
            effectivePenRatio: targetBreakdown.penRatio,
            penFlat: Number(panel.penFlat ?? 0),
        },
        multipliers: {
            atk,
            anomaly: effectiveBaseMultiplier,
            baseMultiplier,
            originalAnomalyBaseMultiplier: Number(event.baseMultiplierPerProc ?? event.baseMultiplier ?? 0),
            releaseScale: 1,
            baseMultiplierBonus,
            disorderBaseMultiplierBonus: isDisorder ? baseMultiplierBonus : 0,
            baseMultiplierScale,
            additionalProficiencyMultiplier,
            additionalBaseDamage,
            baseDamage,
            dmg: dmgMultiplier,
            skillDamageBonus,
            defense: targetBreakdown.defenseMultiplier,
            resistance: targetBreakdown.resistanceMultiplier,
            stun: targetBreakdown.activeStunMultiplier,
            anomalyProficiency: anomalyProficiencyMultiplier,
            anomalyLevel: levelMultiplier,
            attributeAnomalyDamage: attributeAnomalyDamageBonus,
            disorderDamage: disorderDamageBonus,
            anomalyDamage: anomalyDamageBonus,
            ...(alienation.active ? {
                alienation: alienation.multiplier,
                alienationCoefficientBonus: alienation.coefficientBonus,
            } : {}),
            anomalyCrit: anomalyCrit.multiplier,
            anomalyCritBaseRate: anomalyCrit.baseCritRate,
            anomalyCritConvertedRate: anomalyCrit.convertedCritRate,
            anomalyCritRate: anomalyCrit.critRate,
            anomalyCritDmg: anomalyCrit.critDmg,
            baseDurationSeconds: Number(event.baseDurationSeconds ?? 0),
            durationBonusSeconds: Number(event.durationBonusSeconds ?? 0),
            durationSeconds: Number(event.durationSeconds ?? 0),
            elapsedSeconds: Number(event.elapsedSeconds ?? 0),
            remainingSeconds: Number(event.remainingSeconds ?? 0),
            tickCount: Number(event.tickCount ?? 0),
            damageScale: event.damageScale,
        },
        targetBreakdown,
        whiteBoxRows: includeWhiteBox
            ? anomalyDamageWhiteBoxRows({
                event,
                atk,
                anomalyProficiencyValue,
                additionalProficiencyMultiplier,
                additionalBaseDamage,
                baseDamage,
                selectedDmgBonus,
                skillDamageBonus,
                dmgMultiplier,
                targetBreakdown,
                anomalyProficiencyMultiplier,
                levelMultiplier,
                anomalyDamageBonus,
                alienation,
                anomalyCrit,
                baseMultiplierBonus,
                effectiveBaseMultiplier,
                finalDamage,
                singleDamage,
            })
            : [],
    }
}

function aggregateBuildupContributorAnomalyEvent({ event, panel, outOfCombatPanel = panel, bonusTotals, target, agentLevel, includeWhiteBox }) {
    const componentEvents = buildupContributorAnomalyEvents(event)
    const componentResults = componentEvents.map(componentEvent =>
        calculateAnomalyDamageEventCore({
            event: componentEvent,
            panel,
            outOfCombatPanel,
            bonusTotals,
            target,
            agentLevel,
            includeWhiteBox,
        }))
    const parentBaseResult = calculateAnomalyDamageEventCore({
        event: {
            ...event,
            buildupContributors: [],
        },
        panel,
        outOfCombatPanel,
        bonusTotals,
        target,
        agentLevel,
        includeWhiteBox: false,
    })
    const selectedDmgBonus = selectedDmgBonusForElement(panel, event.damageElement)
    const weightedDmgMultiplier = componentResults.reduce(
        (sum, component, index) => sum + Number(componentEvents[index].buildupShare ?? 0) * Number(component.multipliers?.dmg ?? 1),
        0,
    )
    const weightedSkillDamageBonus = weightedDmgMultiplier - 1 - selectedDmgBonus
    const totalFinalDamage = componentResults.reduce((sum, component) => sum + Number(component.finalDamage ?? 0), 0)
    const totalSingleDamage = event.count > 0 ? totalFinalDamage / event.count : 0
    const anomalyCrit = parentBaseResult.critInfo
    const baseSingleDamage = anomalyCrit?.multiplier > 0 ? totalSingleDamage / anomalyCrit.multiplier : totalSingleDamage
    const alienation = alienationBreakdownForEvent(bonusTotals, event)
    let whiteBoxRows = []
    if (includeWhiteBox) {
        whiteBoxRows = anomalyDamageWhiteBoxRows({
            event,
            atk: parentBaseResult.multipliers.atk,
            selectedDmgBonus,
            skillDamageBonus: weightedSkillDamageBonus,
            dmgMultiplier: weightedDmgMultiplier,
            targetBreakdown: parentBaseResult.targetBreakdown,
            anomalyProficiencyMultiplier: parentBaseResult.multipliers.anomalyProficiency,
            levelMultiplier: parentBaseResult.multipliers.anomalyLevel,
            anomalyDamageBonus: parentBaseResult.multipliers.anomalyDamage,
            alienation,
            anomalyCrit,
            baseMultiplierBonus: parentBaseResult.multipliers.baseMultiplierBonus,
            effectiveBaseMultiplier: parentBaseResult.multipliers.anomaly,
            finalDamage: totalFinalDamage,
            singleDamage: totalSingleDamage,
        })
        const dmgRow = whiteBoxRows.find(row => row.label === "增伤乘区")
        if (dmgRow) {
            const contributorLines = componentResults.map((component, index) => {
                const share = Number(componentEvents[index].buildupShare ?? 0)
                const compSkillDmg = Number(component.multipliers?.skillDamageBonus ?? 0)
                return `${index + 1}. ${component.label}（积蓄占比 ${formatDamagePercent(share)}）：技能增伤 ${formatDamagePercent(compSkillDmg)} → 加权 ${formatDamagePercent(share * compSkillDmg)}`
            })
            dmgRow.formulaLines = [
                `1 + 通用/属性增伤 ${formatDamagePercent(selectedDmgBonus)} + 积蓄技能加权增伤 ${formatDamagePercent(weightedSkillDamageBonus)}`,
                ...contributorLines,
            ]
            delete dmgRow.formula
        }
        whiteBoxRows.push({
            label: "分段明细",
            formulaLines: componentResults.map((component, index) => {
                const share = Number(componentEvents[index].buildupShare ?? 0)
                return `${index + 1}. ${component.label}（积蓄占比 ${formatDamagePercent(share)}）= ${formatDamageNumber(component.finalDamage)}`
            }),
            value: totalFinalDamage,
            displayValue: formatDamageNumber(totalFinalDamage),
        })
    }
    return {
        ...parentBaseResult,
        id: event.id,
        kind: event.kind,
        settlementType: event.settlementType ?? "attribute",
        label: event.label ?? (event.anomalyVariant === "polarizedAssault"
            ? "极性强击"
            : localizedName(event.anomalyLabel, event.anomalyEffect)),
        finalDamage: totalFinalDamage,
        singleDamage: totalSingleDamage,
        ...(includeWhiteBox && anomalyCrit?.available ? { damageVariants: anomalyDamageVariants(baseSingleDamage, event.count, anomalyCrit) } : {}),
        count: event.count,
        input: {
            ...event,
            target,
            agentLevel: normalizeAgentLevel(agentLevel),
        },
        multipliers: {
            ...parentBaseResult.multipliers,
            dmg: weightedDmgMultiplier,
            skillDamageBonus: weightedSkillDamageBonus,
            buildupWeighted: true,
        },
        components: componentResults,
        whiteBoxRows,
    }
}

function calculateAnomalyDamageEvent({ event, panel, outOfCombatPanel = panel, bonusTotals, target, agentLevel, includeWhiteBox }) {
    if (isLuminescenceSettlement(event)) {
        return calculateLuminescenceDamageEvent({ event, panel, outOfCombatPanel, bonusTotals, includeWhiteBox })
    }
    event = effectiveDisorderDamageEvent(event, bonusTotals)
    event = effectiveTurbulenceDamageEvent(event, bonusTotals)
    event = effectiveAttributeAnomalyDamageEvent(event, bonusTotals)
    if (isTurbulenceSettlement(event)) {
        return calculateTurbulenceDamageEvent({ event, panel, outOfCombatPanel, bonusTotals, target, agentLevel, includeWhiteBox })
    }
    if (isReleaseSettlement(event)) {
        return calculateReleaseDamageEvent({ event, panel, outOfCombatPanel, bonusTotals, target, agentLevel, includeWhiteBox })
    }
    if (event.settlementType === "attribute" && Array.isArray(event.buildupContributors) && event.buildupContributors.length > 0) {
        return aggregateBuildupContributorAnomalyEvent({ event, panel, outOfCombatPanel, bonusTotals, target, agentLevel, includeWhiteBox })
    }
    return calculateAnomalyDamageEventCore({ event, panel, outOfCombatPanel, bonusTotals, target, agentLevel, includeWhiteBox })
}

function whiteBoxDecoratorHelpers() {
    return {
        canonicalBuffStat,
        toCalcValue,
        toBaseCalcValue,
        baseLacerationDmgForAgent,
        localizedName,
        normalizeEventStunned,
        matchingDamageModifiers,
        calculateInitialMasteryConvertedAnomalyCritRate,
        calculateMasteryConvertedProficiency,
        releaseSourceBonusTotals,
        releaseOnlyBonusTotals,
        resReductionKeyByElement: RES_REDUCTION_KEY_BY_ELEMENT,
    }
}

function attachDeterministicDamageDisplay(eventResult) {
    if (!eventResult || typeof eventResult !== "object") return eventResult
    const kind = eventResult.kind
    const isOrdinaryCrittable = kind === "direct" || kind === "sheer" || kind === "sharp"
    const isAnomalyCrittable = kind === "anomaly" && eventResult.critInfo?.available === true
    if (!isOrdinaryCrittable && !isAnomalyCrittable) {
        return eventResult
    }
    const count = Number(eventResult.count ?? 1)
    const isSingleOccurrence = Number.isFinite(count) && Math.abs(count - 1) <= PANEL_STAT_ROUNDING_EPSILON
    let damageVariants = eventResult.damageVariants
    if (damageVariants && typeof damageVariants === "object") {
        damageVariants = Object.fromEntries(
            Object.entries(damageVariants).map(([mode, variant]) => {
                if (!variant || !isDeterministicCritMode(mode) || !Number.isFinite(Number(variant.singleDamage))) {
                    return [mode, variant]
                }
                const displaySingleDamage = ceilDamageDisplayInteger(variant.singleDamage)
                return [
                    mode,
                    {
                        ...variant,
                        displaySingleDamage,
                        ...(isSingleOccurrence ? { displayDamage: displaySingleDamage } : {}),
                    },
                ]
            }),
        )
    }
    const activeMode = kind === "sharp"
        ? normalizeSharpCritMode(eventResult.input?.critMode)
        : isAnomalyCrittable
            ? String(eventResult.critInfo?.effectiveMode ?? eventResult.input?.critMode ?? "expected")
            : String(eventResult.input?.critMode ?? "expected")
    const isDeterministicActive = isDeterministicCritMode(activeMode) && Number.isFinite(Number(eventResult.singleDamage))
    const displaySingleDamage = isDeterministicActive ? ceilDamageDisplayInteger(eventResult.singleDamage) : null
    const displayDamage = isDeterministicActive && isSingleOccurrence ? displaySingleDamage : null
    return {
        ...eventResult,
        ...(damageVariants ? { damageVariants } : {}),
        ...(displaySingleDamage !== null ? { displaySingleDamage } : {}),
        ...(displayDamage !== null ? { displayDamage } : {}),
    }
}

function calculateDamageResult({ catalog, agent, panel, outOfCombatPanel = panel, bonusTotals, input, includeWhiteBox = true, skillOptions = {}, whiteBoxContext = {} }) {
    const rawOutOfCombatPanel = whiteBoxContext?.outOfCombat?.rawPanel ?? null
    const damageRequest = normalizeDamageRequest(input, agent, catalog, skillOptions)
    const hits = damageRequest.events.map(event => {
        if (event.kind === "direct") {
            return calculateDirectDamageEvent({
                event,
                panel,
                outOfCombatPanel,
                rawOutOfCombatPanel,
                bonusTotals,
                target: damageRequest.target,
                includeWhiteBox,
            })
        }
        if (event.kind === "sheer") {
            return calculateSheerDamageEvent({
                event,
                agent,
                panel,
                outOfCombatPanel,
                rawOutOfCombatPanel,
                bonusTotals,
                target: damageRequest.target,
                includeWhiteBox,
            })
        }
        if (event.kind === "sharp") {
            return calculateSharpDamageEvent({
                event,
                agent,
                panel,
                outOfCombatPanel,
                bonusTotals,
                target: damageRequest.target,
                includeWhiteBox,
            })
        }
        return calculateAnomalyDamageEvent({
            event,
            panel,
            outOfCombatPanel,
            bonusTotals,
            target: damageRequest.target,
            agentLevel: damageRequest.agentLevel,
            includeWhiteBox,
        })
    })
    const emberPlan = planEmberSettlement(damageRequest.events, agent.sharpProfile?.ember, skillOptions.cinemaLevel, {
        activeCinemaLevels: skillOptions.emberActiveCinemaLevels ?? null,
    })
    const { events: rawSettledEvents, ember } = settleEmberResults(hits, emberPlan)
    const events = rawSettledEvents.map(attachDeterministicDamageDisplay)
    const decoratorHelpers = includeWhiteBox ? whiteBoxDecoratorHelpers() : null
    const decoratedEvents = includeWhiteBox
        ? events.map(event => decorateWhiteBoxEvent(event, {
            ...whiteBoxContext,
            agents: catalog.agentsMap,
            statRules: catalog.statRules,
            bonusTotals,
            panel,
            outOfCombatPanel,
        }, decoratorHelpers))
        : events
    const selectedEvent = decoratedEvents.find(event => event.id === damageRequest.selectedEventId) ?? decoratedEvents[0] ?? null
    const totalFinalDamage = decoratedEvents.reduce((total, event) => total + Number(event.finalDamage ?? 0), 0)
    const displayTotalDamage = decoratedEvents.length === 1
        && typeof decoratedEvents[0]?.displayDamage === "number"
        && Number.isFinite(decoratedEvents[0].displayDamage)
        ? decoratedEvents[0].displayDamage
        : null

    return {
        finalDamage: Number(selectedEvent?.finalDamage ?? 0),
        totalFinalDamage,
        ...(displayTotalDamage !== null ? { displayTotalDamage } : {}),
        ...(ember ? { ember } : {}),
        scalarReady: selectedEvent?.scalarReady ?? true,
        scalarBlockReasons: selectedEvent?.scalarBlockReasons ?? [],
        objectiveKind: selectedEvent?.objectiveKind ?? null,
        scoreSuffix: selectedEvent?.scoreSuffix ?? null,
        selectedEventId: selectedEvent?.id ?? null,
        input: selectedEvent?.input ?? normalizeDamageInput(input, agent, catalog, skillOptions),
        multipliers: selectedEvent?.multipliers ?? {},
        targetBreakdown: selectedEvent?.targetBreakdown ?? {},
        whiteBoxRows: selectedEvent?.whiteBoxRows ?? [],
        events: decoratedEvents,
        request: {
            agentLevel: damageRequest.agentLevel,
            target: damageRequest.target,
            selectedEventId: damageRequest.selectedEventId,
        },
    }
}

function targetDamageMultiplierForElement(panel, bonusTotals, target, damageElement, eventTotals = {}, stunned = true) {
    const targetDefense = Number(target.defense ?? 0)
    const levelCoefficient = Number(target.levelCoefficient ?? DEFAULT_DAMAGE_LEVEL_COEFFICIENT)
    const enemyDefReduction = Number(bonusTotals.enemyDefReduction ?? 0) + Number(eventTotals.enemyDefReduction ?? 0)
    const enemyDefFlatReduction = Number(bonusTotals.enemyDefFlatReduction ?? 0)
    const penRatio = Number(panel.penRatio ?? 0) + Number(eventTotals.penRatio ?? 0)
    const penFlat = Number(panel.penFlat ?? 0)
    const targetDefenseAfterReduction = Math.max(0, targetDefense * (1 - enemyDefReduction) - enemyDefFlatReduction)
    const effectiveDefense = Math.max(0, targetDefenseAfterReduction * (1 - penRatio) - penFlat)
    const defenseMultiplier = Math.min(1, levelCoefficient / (levelCoefficient + effectiveDefense))
    return defenseMultiplier
        * targetResistanceMultiplierForElement(panel, bonusTotals, target, damageElement, eventTotals)
        * targetActiveStunMultiplier(target, stunned, eventTotals)
}

function targetResistanceMultiplierForElement(panel, bonusTotals, target, damageElement, eventTotals = {}) {
    if (damageElement === LUMIFLUX_DAMAGE_ELEMENT) return 1
    const targetResistance = Number(target.resistanceByElement?.[damageElement] ?? 0)
    const enemyResReductionKey = RES_REDUCTION_KEY_BY_ELEMENT[damageElement]
    const enemyResReduction = Number(bonusTotals.enemyResReduction ?? 0)
        + Number(bonusTotals[enemyResReductionKey] ?? 0)
        + Number(eventTotals.enemyResReduction ?? 0)
        + Number(eventTotals[enemyResReductionKey] ?? 0)
    const resIgnoreKey = RES_IGNORE_KEY_BY_ELEMENT[damageElement]
    const resIgnore = Number(panel[ALL_RES_IGNORE_KEY] ?? 0)
        + Number(panel[resIgnoreKey] ?? 0)
        + Number(eventTotals[ALL_RES_IGNORE_KEY] ?? 0)
        + Number(eventTotals[resIgnoreKey] ?? 0)
    return clampNumber(1 - (targetResistance - enemyResReduction - resIgnore), 0.01, 2)
}

function calculateDirectDamageFinalValueCore(event, panel, bonusTotals, target) {
    const eventTotals = eventTargetTotalsForElement(bonusTotals, event)
    const elementDmgKey = `${event.damageElement}Dmg`
    const elementCritDmgKey = CRIT_DMG_KEY_BY_ELEMENT[event.damageElement]
    const selectedDmgBonus = selectedDmgBonusForElement(panel, event.damageElement)
    const targetedCritRateBonus = Number(eventTotals.critRate ?? 0)
    const directDamageBonus = sumDamageModifiers(bonusTotals, event, "directDamageBonus")
        + Number(eventTotals.dmgBonus ?? 0)
        + Number(eventTotals[elementDmgKey] ?? 0)
    const skillMultiplierBonus = Number(eventTotals.skillMultiplierBonus ?? 0)
    const effectiveSkillMultiplier = Math.max(0, Number(event.skillMultiplier ?? 0) * (1 + Number(eventTotals.skillMultiplierScaleBonus ?? 0)) + skillMultiplierBonus)
    return directDamageBasisValue(panel, event)
        * effectiveSkillMultiplier
        * (1 + Number(eventTotals.imbuementDmgBonus ?? 0))
        * Math.max(0, 1 + Number(eventTotals.finalDmgBonus ?? 0))
        * (1 + selectedDmgBonus + directDamageBonus)
        * targetDamageMultiplierForElement(panel, bonusTotals, target, event.damageElement, eventTotals, event.stunned)
        * critMultiplierForMode(
            panel,
            event.critMode,
            Number(eventTotals.critDmg ?? 0) + Number(eventTotals[elementCritDmgKey] ?? 0),
            targetedCritRateBonus,
        )
        * event.damageScale
        * Number(event.count ?? 1)
}

function calculateAnomalyDamageFinalValueCore(event, panel, bonusTotals, target, agentLevel, outOfCombatPanel = panel) {
    const isDisorder = isDisorderDamageEvent(event)
    const eventTotals = eventTargetTotalsForElement(bonusTotals, event)
    const elementDmgKey = `${event.damageElement}Dmg`
    const selectedDmgBonus = selectedDmgBonusForElement(panel, event.damageElement)
    const skillDamageBonus = Number(eventTotals.dmgBonus ?? 0) + Number(eventTotals[elementDmgKey] ?? 0)
    const anomalyProficiencyValue = Math.max(0, Number(panel.anomalyProficiency ?? 0))
    const anomalyProficiencyMultiplier = anomalyProficiencyValue / 100
    const baseMultiplierBonus = isDisorder
        ? sumDamageModifiers(bonusTotals, event, "disorderBaseMultiplierBonus")
        : sumDamageModifiers(bonusTotals, event, "baseMultiplierBonus")
    const baseMultiplierScale = isDisorder ? disorderMultiplierScale(event.disorderType, event.polarizedRatioPct) : 1
    const baseMultiplier = Number(event.baseMultiplier ?? 0)
    const effectiveBaseMultiplier = Math.max(0, baseMultiplier + baseMultiplierBonus) * baseMultiplierScale
    const additionalProficiencyMultiplier = isDisorder && event.disorderType === "polarized"
        ? Math.max(0, Number(event.additionalProficiencyMultiplier ?? 0))
        : 0
    const baseDamage = additionalProficiencyMultiplier > 0
        ? Number(panel.atk ?? 0) * effectiveBaseMultiplier + anomalyProficiencyValue * additionalProficiencyMultiplier
        : Number(panel.atk ?? 0) * effectiveBaseMultiplier
    const anomalyDamageBonus = 1 + Number(eventTotals.anomalyDamageBonus ?? 0)
    const alienationMultiplier = alienationBreakdownForEvent(bonusTotals, event).multiplier
    const anomalyCritMultiplierValue = resolveAnomalyCritForEvent(event, bonusTotals, panel, outOfCombatPanel).multiplier
    return baseDamage
        * (1 + selectedDmgBonus + skillDamageBonus)
        * targetDamageMultiplierForElement(panel, bonusTotals, target, event.damageElement, eventTotals, event.stunned)
        * anomalyProficiencyMultiplier
        * anomalyLevelMultiplier(agentLevel)
        * anomalyDamageBonus
        * alienationMultiplier
        * anomalyCritMultiplierValue
        * event.damageScale
        * Number(event.count ?? 1)
}

function calculateAnomalyDamageFinalValue(event, panel, bonusTotals, target, agentLevel, outOfCombatPanel = panel) {
    if (isLuminescenceSettlement(event)) {
        return evaluateLuminescenceForPanels(event, panel, outOfCombatPanel, bonusTotals).score
    }
    event = effectiveDisorderDamageEvent(event, bonusTotals)
    event = effectiveTurbulenceDamageEvent(event, bonusTotals)
    event = effectiveAttributeAnomalyDamageEvent(event, bonusTotals)
    if (isTurbulenceSettlement(event)) {
        return calculateTurbulenceDamageEvent({
            event,
            panel,
            outOfCombatPanel,
            bonusTotals,
            target,
            agentLevel,
            includeWhiteBox: false,
        }).finalDamage
    }
    if (isReleaseSettlement(event)) {
        return calculateReleaseDamageEvent({
            event,
            panel,
            outOfCombatPanel,
            bonusTotals,
            target,
            agentLevel,
            includeWhiteBox: false,
        }).finalDamage
    }
    if (event.settlementType === "attribute" && Array.isArray(event.buildupContributors) && event.buildupContributors.length > 0) {
        return buildupContributorAnomalyEvents(event).reduce(
            (total, componentEvent) => total + calculateAnomalyDamageFinalValueCore(componentEvent, panel, bonusTotals, target, agentLevel, outOfCombatPanel),
            0,
        )
    }
    return calculateAnomalyDamageFinalValueCore(event, panel, bonusTotals, target, agentLevel, outOfCombatPanel)
}

function calculateSheerDamageFinalValueCore(event, panel, bonusTotals, target, agent = {}) {
    const eventTotals = eventTargetTotalsForElement(bonusTotals, event)
    const elementDmgKey = `${event.damageElement}Dmg`
    const elementSheerDmgKey = SHEER_DMG_KEY_BY_ELEMENT[event.damageElement]
    const elementCritDmgKey = CRIT_DMG_KEY_BY_ELEMENT[event.damageElement]
    const selectedDmgBonus = selectedDmgBonusForElement(panel, event.damageElement)
    const targetedCritRateBonus = Number(eventTotals.critRate ?? 0)
    const skillDamageBonus = Number(eventTotals.dmgBonus ?? 0) + Number(eventTotals[elementDmgKey] ?? 0)
    const sheerDmgBonus = Number(eventTotals.sheerDmgBonus ?? 0) + Number(eventTotals[elementSheerDmgKey] ?? 0)
    const skillMultiplierBonus = Number(eventTotals.skillMultiplierBonus ?? 0)
    const effectiveSkillMultiplier = Math.max(0, Number(event.skillMultiplier ?? 0) + skillMultiplierBonus)
    return effectiveSheerForceFromPanel(agent, panel)
        * effectiveSkillMultiplier
        * (1 + Number(eventTotals.imbuementDmgBonus ?? 0))
        * Math.max(0, 1 + Number(eventTotals.finalDmgBonus ?? 0))
        * critMultiplierForMode(
            panel,
            event.critMode,
            Number(eventTotals.critDmg ?? 0) + Number(eventTotals[elementCritDmgKey] ?? 0),
            targetedCritRateBonus,
        )
        * (1 + selectedDmgBonus + skillDamageBonus)
        * targetResistanceMultiplierForElement(panel, bonusTotals, target, event.damageElement, eventTotals)
        * (1 + sheerDmgBonus)
        * targetActiveStunMultiplier(target, event.stunned, eventTotals)
        * event.damageScale
        * Number(event.count ?? 1)
}

function calculateSheerDamageFinalValue(event, panel, bonusTotals, target, agent = {}) {
    const componentEvents = generatedSheerDamageComponentEvents(event)
    if (componentEvents.length < 2) {
        return calculateSheerDamageFinalValueCore(event, panel, bonusTotals, target, agent)
    }

    return componentEvents.reduce(
        (total, componentEvent) => total + calculateSheerDamageFinalValueCore(componentEvent, panel, bonusTotals, target, agent),
        0,
    )
}

function calculateDirectDamageFinalValue(event, panel, bonusTotals, target) {
    const componentEvents = generatedDirectDamageComponentEvents(event)
    if (componentEvents.length < 2) {
        return calculateDirectDamageFinalValueCore(event, panel, bonusTotals, target)
    }

    return componentEvents.reduce(
        (total, componentEvent) => total + calculateDirectDamageFinalValueCore(componentEvent, panel, bonusTotals, target),
        0,
    )
}

function calculateDamageTotalFinalValue({ agent, panel, outOfCombatPanel = panel, bonusTotals, damageRequest }) {
    const target = damageRequest.target
    let total = 0
    for (const event of damageRequest.events ?? []) {
        if (event.kind === "direct") {
            total += calculateDirectDamageFinalValue(event, panel, bonusTotals, target)
        } else if (event.kind === "sheer") {
            total += calculateSheerDamageFinalValue(event, panel, bonusTotals, target, agent)
        } else if (event.kind === "sharp") {
            total += calculateSharpDamageEvent({
                event,
                panel,
                outOfCombatPanel,
                bonusTotals,
                target,
                agent,
                includeWhiteBox: false,
            }).finalDamage
        } else {
            total += calculateAnomalyDamageFinalValue(event, panel, bonusTotals, target, damageRequest.agentLevel, outOfCombatPanel)
        }
    }
    return total
}

function compileDamageScoreEvent(event = {}) {
    const damageElement = event.damageElement
    return {
        event,
        kind: event.kind,
        settlementType: event.settlementType ?? null,
        isLuminescence: isLuminescenceSettlement(event),
        isRelease: isReleaseSettlement(event),
        isDisorder: isDisorderDamageEvent(event),
        isTurbulence: isTurbulenceSettlement(event),
        damageElement,
        resistanceFixedOne: damageElement === LUMIFLUX_DAMAGE_ELEMENT,
        elementDmgKey: `${damageElement}Dmg`,
        elementSheerDmgKey: SHEER_DMG_KEY_BY_ELEMENT[damageElement],
        elementSharpDmgKey: SHARP_DMG_KEY_BY_ELEMENT[damageElement],
        elementCritDmgKey: CRIT_DMG_KEY_BY_ELEMENT[damageElement],
        elementDefIgnoreKey: DEF_IGNORE_KEY_BY_ELEMENT[damageElement],
        resIgnoreKey: RES_IGNORE_KEY_BY_ELEMENT[damageElement],
        resReductionKey: RES_REDUCTION_KEY_BY_ELEMENT[damageElement],
        skillMultiplier: Number(event.skillMultiplier ?? 0),
        baseMultiplier: Number(event.baseMultiplier ?? 0),
        baseMultiplierPerProc: Number(event.baseMultiplierPerProc ?? event.baseMultiplier ?? 0),
        procCount: Number(event.procCount ?? 1),
        usesDefaultProcCount: event.usesDefaultProcCount === true,
        anomalyVariant: event.anomalyVariant ?? "normal",
        releaseProfile: event.releaseProfile ?? null,
        cinemaLevel: event.cinemaLevel,
        releaseCoreScalingRow: event.releaseCoreScalingRow ?? null,
        releaseSkillMultiplier: Number(event.releaseSkillMultiplier ?? 0),
        releaseAnomalyCritDmgBonus: releaseAnomalyCritDmgBonusForEvent(event),
        triggerActorRef: event.triggerActorRef ?? null,
        anomalySource: event.anomalySource ?? null,
        fixedMultiplier: Number(event.fixedMultiplier ?? 0),
        tickMultiplier: Number(event.tickMultiplier ?? 0),
        tickIntervalSeconds: Number(event.tickIntervalSeconds ?? 0.5),
        baseDurationSeconds: Number(event.baseDurationSeconds ?? event.durationSeconds ?? 0),
        elapsedSeconds: Number(event.elapsedSeconds ?? 0),
        baseMultiplierScale: isDisorderDamageEvent(event) ? disorderMultiplierScale(event.disorderType, event.polarizedRatioPct) : 1,
        additionalProficiencyMultiplier: isDisorderDamageEvent(event) && event.disorderType === "polarized"
            ? Math.max(0, Number(event.additionalProficiencyMultiplier ?? 0))
            : 0,
        damageBasis: normalizeDirectDamageBasis(event.damageBasis),
        damageScale: Number(event.damageScale ?? 1),
        remainingSeconds: Number(event.remainingSeconds ?? 0),
        count: Number(event.count ?? 1),
        critMode: event.critMode,
        stunned: normalizeEventStunned(event.stunned),
    }
}

function compileDamageScoreTarget(damageRequest = {}, agent = {}) {
    return {
        target: damageRequest.target,
        agentLevel: damageRequest.agentLevel,
        anomalyLevelMultiplier: anomalyLevelMultiplier(damageRequest.agentLevel),
        isRuptureAgent: isRuptureAgent(agent),
        // Keep the stored parent event intact for the UI, while compiled score
        // kernels evaluate generated hit totals and anomaly buildup contributors
        // one constituent at a time.
        events: (damageRequest.events ?? [])
            .flatMap(event => event.kind === "sharp"
                ? generatedSharpDamageComponentEvents(event)
                : event.kind === "sheer"
                    ? generatedSheerDamageComponentEvents(event)
                    : event.kind === "anomaly" && event.settlementType === "attribute"
                        ? buildupContributorAnomalyEvents(event)
                        : generatedDirectDamageComponentEvents(event))
            .map(event => compileDamageScoreEvent(event)),
    }
}

function compiledEventBaseMultiplier(compiledEvent, durationBonusSeconds = 0, panel = {}, outOfCombatPanel = panel, releaseModifiers = {}) {
    if (compiledEvent.isRelease) {
        return releaseBreakdownForEvent(compiledEvent, panel, outOfCombatPanel, releaseModifiers).finalBaseMultiplier
    }
    if (compiledEvent.isTurbulence) {
        return turbulenceBaseMultiplier({
            defaultDurationSeconds: compiledEvent.baseDurationSeconds,
            fixedMultiplier: compiledEvent.fixedMultiplier,
            tickMultiplier: compiledEvent.tickMultiplier,
            tickIntervalSeconds: compiledEvent.tickIntervalSeconds,
        }, compiledEvent.elapsedSeconds, durationBonusSeconds).baseMultiplier
    }
    if (!compiledEvent.isDisorder) {
        if (compiledEvent.usesDefaultProcCount
            && compiledEvent.baseDurationSeconds > 0
            && compiledEvent.tickIntervalSeconds > 0
            && durationBonusSeconds > 0) {
            const extraProcCount = Math.max(0, Math.floor((durationBonusSeconds + 1e-9) / compiledEvent.tickIntervalSeconds))
            return compiledEvent.baseMultiplierPerProc * (compiledEvent.procCount + extraProcCount)
        }
        return compiledEvent.baseMultiplier
    }
    return disorderBaseMultiplier({
        defaultDurationSeconds: compiledEvent.baseDurationSeconds,
        fixedMultiplier: compiledEvent.fixedMultiplier,
        tickMultiplier: compiledEvent.tickMultiplier,
        tickIntervalSeconds: compiledEvent.tickIntervalSeconds,
    }, compiledEvent.elapsedSeconds, durationBonusSeconds).baseMultiplier
}

function modifierSumsForCompiledEvent(modifiers = [], event = {}) {
    let sums = null
    for (const modifier of modifiers) {
        if (!modifier?.kind
            || IGNORED_DAMAGE_MODIFIER_KINDS.has(modifier.kind)
            || !damageModifierAppliesTo(modifier, event)) {
            continue
        }
        const value = modifierValueForEvent(modifier, event)
        sums ??= Object.create(null)
        sums[modifier.kind] = combineDamageModifierValue(modifier.kind, Number(sums[modifier.kind] ?? 0), value)
        if (isTeamAnomalyDamageModifier(modifier)) {
            sums[TEAM_ANOMALY_DAMAGE_MODIFIER_SUM_KEY] = Number(
                sums[TEAM_ANOMALY_DAMAGE_MODIFIER_SUM_KEY] ?? 0,
            ) + value
        }
    }
    return sums
}

function compiledModifierSum(sums, kind) {
    return Number(sums?.[kind] ?? 0)
}

function compiledResistanceMultiplier(panel, bonusTotals, target, compiledEvent, sums) {
    if (compiledEvent.resistanceFixedOne) return 1
    const targetResistance = Number(target.resistanceByElement?.[compiledEvent.damageElement] ?? 0)
    const enemyResReduction = Number(bonusTotals.enemyResReduction ?? 0)
        + Number(bonusTotals[compiledEvent.resReductionKey] ?? 0)
        + compiledModifierSum(sums, "enemyResReduction")
        + compiledModifierSum(sums, compiledEvent.resReductionKey)
    const resIgnore = Number(panel[ALL_RES_IGNORE_KEY] ?? 0)
        + Number(panel[compiledEvent.resIgnoreKey] ?? 0)
        + compiledModifierSum(sums, ALL_RES_IGNORE_KEY)
        + compiledModifierSum(sums, compiledEvent.resIgnoreKey)
    return clampNumber(1 - (targetResistance - enemyResReduction - resIgnore), 0.01, 2)
}

function compiledTargetDamageMultiplier(panel, bonusTotals, target, compiledEvent, sums) {
    const targetDefense = Number(target.defense ?? 0)
    const levelCoefficient = Number(target.levelCoefficient ?? DEFAULT_DAMAGE_LEVEL_COEFFICIENT)
    const enemyDefReduction = Number(bonusTotals.enemyDefReduction ?? 0)
        + compiledModifierSum(sums, "enemyDefReduction")
        + compiledModifierSum(sums, compiledEvent.elementDefIgnoreKey)
    const enemyDefFlatReduction = Number(bonusTotals.enemyDefFlatReduction ?? 0)
    const penRatio = Number(panel.penRatio ?? 0) + compiledModifierSum(sums, "penRatio")
    const penFlat = Number(panel.penFlat ?? 0)
    const targetDefenseAfterReduction = Math.max(0, targetDefense * (1 - enemyDefReduction) - enemyDefFlatReduction)
    const effectiveDefense = Math.max(0, targetDefenseAfterReduction * (1 - penRatio) - penFlat)
    const defenseMultiplier = Math.min(1, levelCoefficient / (levelCoefficient + effectiveDefense))
    return defenseMultiplier
        * compiledResistanceMultiplier(panel, bonusTotals, target, compiledEvent, sums)
        * targetActiveStunMultiplier(target, compiledEvent.stunned, {
            stunDmgMultiplierBonus: compiledModifierSum(sums, "stunDmgMultiplierBonus"),
            stunDmgMultiplierBonusAlways: compiledModifierSum(sums, "stunDmgMultiplierBonusAlways"),
            stunDmgMultiplierBonusCapAlways: compiledModifierSum(sums, "stunDmgMultiplierBonusCapAlways"),
            stunDmgMultiplierBonusFloorAlways: compiledModifierSum(sums, "stunDmgMultiplierBonusFloorAlways"),
        })
}

function compiledCritMultiplier(panel, critMode, compiledEvent, sums) {
    const critRate = Math.max(0, Math.min(1, damageCritRate(panel) + compiledModifierSum(sums, "critRate")))
    const critDmg = Number(panel.critDmg ?? 0)
        + compiledModifierSum(sums, "critDmg")
        + compiledModifierSum(sums, compiledEvent.elementCritDmgKey)
    if (critMode === "crit") {
        return 1 + critDmg
    }
    if (critMode === "nonCrit") {
        return 1
    }
    return critRate * (1 + critDmg) + (1 - critRate)
}

function compiledAnomalyCritMultiplier(compiledEvent, sums, initialAnomalyMastery = 0) {
    if (compiledEvent.isDisorder) {
        return 1
    }
    const baseCritRate = compiledModifierSum(sums, "anomalyCritRate")
    const masteryCritRate = compiledEvent.anomalyVariant === "release" && baseCritRate > 0
        ? Math.max(initialAnomalyMastery - compiledEvent.releaseCritRateMasteryThreshold, 0)
            * compiledEvent.releaseCritRatePerMasteryPoint
        : 0
    const critRate = clampNumber(baseCritRate + masteryCritRate, 0, 1)
    const critDmg = Math.max(0, compiledModifierSum(sums, "anomalyCritDmg"))
    return anomalyCritMultiplierForMode(critRate, critDmg, compiledEvent.critMode)
}

function calculateCompiledDamageScoreValue({ agent, panel, outOfCombatPanel = panel, bonusTotals, compiledDamageTarget }) {
    const modifiers = bonusTotals.damageModifiers ?? []
    const target = compiledDamageTarget.target
    let total = 0
    for (const compiledEvent of compiledDamageTarget.events ?? []) {
        const event = compiledEvent.event
        const initialAnomalyMastery = Number(outOfCombatPanel?.anomalyMastery ?? panel.anomalyMastery ?? 0)
        const sums = modifierSumsForCompiledEvent(modifiers, event)
        const selectedDmgBonus = selectedDmgBonusForElement(panel, compiledEvent.damageElement)
        const skillDamageBonus = compiledModifierSum(sums, "dmgBonus")
            + compiledModifierSum(sums, compiledEvent.elementDmgKey)

        if (compiledEvent.isLuminescence) {
            total += evaluateLuminescenceForPanels(event, panel, outOfCombatPanel, bonusTotals, {
                luminescenceDamageMultiplier: Math.max(
                    0,
                    1 + compiledModifierSum(sums, "anomalyDamageBonus"),
                ),
                teamAnomalyDamageMultiplier: Math.max(
                    0,
                    1 + compiledModifierSum(sums, TEAM_ANOMALY_DAMAGE_MODIFIER_SUM_KEY),
                ),
            }).score
            continue
        }

        if (compiledEvent.isRelease) {
            total += calculateReleaseDamageEvent({
                event,
                panel,
                outOfCombatPanel,
                bonusTotals,
                target,
                agentLevel: compiledDamageTarget.agentLevel,
                includeWhiteBox: false,
            }).finalDamage
            continue
        }

        if (compiledEvent.isTurbulence) {
            const effectiveBaseMultiplier = Math.max(
                0,
                compiledEventBaseMultiplier(
                    compiledEvent,
                    compiledModifierSum(sums, "anomalyDurationBonusSeconds"),
                )
                    + compiledModifierSum(sums, "turbulenceBaseMultiplierBonus"),
            )
            const anomalyDamageBonus = 1
                + compiledModifierSum(sums, "anomalyDamageBonus")
                + compiledModifierSum(sums, "turbulenceDamageBonus")
            total += Number(panel.atk ?? 0)
                * effectiveBaseMultiplier
                * (1 + selectedDmgBonus + skillDamageBonus)
                * compiledTargetDamageMultiplier(panel, bonusTotals, target, compiledEvent, sums)
                * (Math.max(0, Number(panel.anomalyProficiency ?? 0)) / 100)
                * compiledDamageTarget.anomalyLevelMultiplier
                * anomalyDamageBonus
                * compiledAnomalyCritMultiplier(compiledEvent, sums, initialAnomalyMastery)
                * compiledEvent.damageScale
                * compiledEvent.count
            continue
        }

        if (compiledEvent.kind === "sharp") {
            total += calculateSharpDamageEvent({
                event,
                agent,
                panel,
                outOfCombatPanel,
                bonusTotals,
                target,
                includeWhiteBox: false,
            }).finalDamage
            continue
        }

        if (compiledEvent.kind === "direct") {
            const effectiveSkillMultiplier = Math.max(
                0,
                compiledEvent.skillMultiplier * (1 + compiledModifierSum(sums, "skillMultiplierScaleBonus")) + compiledModifierSum(sums, "skillMultiplierBonus"),
            )
            const directDamageBonus = compiledModifierSum(sums, "directDamageBonus") + skillDamageBonus
            total += directDamageBasisValue(panel, compiledEvent)
                * effectiveSkillMultiplier
                * (1 + compiledModifierSum(sums, "imbuementDmgBonus"))
                * Math.max(0, 1 + compiledModifierSum(sums, "finalDmgBonus"))
                * (1 + selectedDmgBonus + directDamageBonus)
                * compiledTargetDamageMultiplier(panel, bonusTotals, target, compiledEvent, sums)
                * compiledCritMultiplier(panel, compiledEvent.critMode, compiledEvent, sums)
                * compiledEvent.damageScale
                * compiledEvent.count
            continue
        }

        if (compiledEvent.kind === "sheer") {
            const effectiveSkillMultiplier = Math.max(
                0,
                compiledEvent.skillMultiplier + compiledModifierSum(sums, "skillMultiplierBonus"),
            )
            const sheerDmgBonus = compiledModifierSum(sums, "sheerDmgBonus")
                + compiledModifierSum(sums, compiledEvent.elementSheerDmgKey)
            total += (compiledDamageTarget.isRuptureAgent
                ? effectiveSheerForceFromPanel(agent, panel)
                : 0)
                * effectiveSkillMultiplier
                * (1 + compiledModifierSum(sums, "imbuementDmgBonus"))
                * Math.max(0, 1 + compiledModifierSum(sums, "finalDmgBonus"))
                * compiledCritMultiplier(panel, compiledEvent.critMode, compiledEvent, sums)
                * (1 + selectedDmgBonus + skillDamageBonus)
                * compiledResistanceMultiplier(panel, bonusTotals, target, compiledEvent, sums)
                * (1 + sheerDmgBonus)
                * targetActiveStunMultiplier(target, compiledEvent.stunned, {
                    stunDmgMultiplierBonus: compiledModifierSum(sums, "stunDmgMultiplierBonus"),
                    stunDmgMultiplierBonusAlways: compiledModifierSum(sums, "stunDmgMultiplierBonusAlways"),
                    stunDmgMultiplierBonusCapAlways: compiledModifierSum(sums, "stunDmgMultiplierBonusCapAlways"),
                    stunDmgMultiplierBonusFloorAlways: compiledModifierSum(sums, "stunDmgMultiplierBonusFloorAlways"),
                })
                * compiledEvent.damageScale
                * compiledEvent.count
            continue
        }

        const effectiveBaseMultiplier = Math.max(
            0,
            compiledEventBaseMultiplier(
                compiledEvent,
                compiledModifierSum(sums, "anomalyDurationBonusSeconds"),
                panel,
                outOfCombatPanel,
                {
                    releaseProficiencyYieldBonus: compiledModifierSum(
                        sums,
                        "releaseProficiencyYieldBonus",
                    ),
                    releaseMultiplierBonus: compiledModifierSum(
                        sums,
                        "releaseMultiplierBonus",
                    ),
                },
            ) + compiledModifierSum(
                sums,
                compiledEvent.isTurbulence
                    ? "turbulenceBaseMultiplierBonus"
                    : compiledEvent.isDisorder ? "disorderBaseMultiplierBonus" : "baseMultiplierBonus",
            ),
        ) * compiledEvent.baseMultiplierScale
        const anomalyDamageBonus = 1 + (
                compiledEvent.isDisorder
                ? compiledModifierSum(sums, "disorderDamageBonus")
                : compiledModifierSum(sums, "anomalyDamageBonus")
                    + (compiledEvent.isTurbulence ? compiledModifierSum(sums, "turbulenceDamageBonus") : 0)
        )
        const alienationMultiplier = Math.max(
            0,
            1 + (compiledEvent.isTurbulence ? 0 : compiledModifierSum(sums, "alienationCoefficientBonus")),
        )
        const anomalyProficiencyValue = Math.max(0, Number(panel.anomalyProficiency ?? 0))
        const baseDamage = compiledEvent.additionalProficiencyMultiplier > 0
            ? Number(panel.atk ?? 0) * effectiveBaseMultiplier + anomalyProficiencyValue * compiledEvent.additionalProficiencyMultiplier
            : Number(panel.atk ?? 0) * effectiveBaseMultiplier
        total += baseDamage
            * (1 + selectedDmgBonus + skillDamageBonus)
            * compiledTargetDamageMultiplier(panel, bonusTotals, target, compiledEvent, sums)
            * (anomalyProficiencyValue / 100)
            * compiledDamageTarget.anomalyLevelMultiplier
            * anomalyDamageBonus
            * alienationMultiplier
            * compiledAnomalyCritMultiplier(compiledEvent, sums, initialAnomalyMastery)
            * compiledEvent.damageScale
            * compiledEvent.count
    }
    return total
}

function denseModifierSum(sums, kind) {
    const index = DAMAGE_MODIFIER_SUM_KEY_LOOKUP[kind]
    return index === undefined ? 0 : Number(sums[index] ?? 0)
}

function denseOutOfCombatStatRequirementMatches(requirement = {}, panelValues = null) {
    const config = outOfCombatStatRequirement(requirement)
    if (!config) {
        return true
    }
    if (!panelValues) {
        return false
    }
    const value = densePanelValue(panelValues, config.stat)
    return Number.isFinite(value)
        && (config.min === null || value >= config.min)
        && (config.max === null || value <= config.max)
}

function fillDenseModifierSums(sums, eventModifierEntries = [], activeEntryFlags = [], outOfCombatPanelValues = null) {
    sums.fill(0)
    for (const modifier of eventModifierEntries ?? []) {
        if ((modifier.entryIndex === null || modifier.entryIndex === undefined || activeEntryFlags[modifier.entryIndex])
            && denseOutOfCombatStatRequirementMatches(modifier.requirement, outOfCombatPanelValues)) {
            sums[modifier.kindIndex] = combineDamageModifierValue(
                DAMAGE_MODIFIER_SUM_KEYS[modifier.kindIndex], sums[modifier.kindIndex], modifier.value,
            )
        }
    }
}

function denseResistanceMultiplier(panelValues, combatValues, target, compiledEvent, sums) {
    if (compiledEvent.resistanceFixedOne) return 1
    const targetResistance = Number(target.resistanceByElement?.[compiledEvent.damageElement] ?? 0)
    const enemyResReduction = denseCombatValue(combatValues, "enemyResReduction")
        + denseCombatValue(combatValues, compiledEvent.resReductionKey)
        + denseModifierSum(sums, "enemyResReduction")
        + denseModifierSum(sums, compiledEvent.resReductionKey)
    const resIgnore = densePanelValue(panelValues, ALL_RES_IGNORE_KEY)
        + densePanelValue(panelValues, compiledEvent.resIgnoreKey)
        + denseModifierSum(sums, ALL_RES_IGNORE_KEY)
        + denseModifierSum(sums, compiledEvent.resIgnoreKey)
    return clampNumber(1 - (targetResistance - enemyResReduction - resIgnore), 0.01, 2)
}

function denseTargetDamageMultiplier(panelValues, combatValues, target, compiledEvent, sums) {
    const targetDefense = Number(target.defense ?? 0)
    const levelCoefficient = Number(target.levelCoefficient ?? DEFAULT_DAMAGE_LEVEL_COEFFICIENT)
    const enemyDefReduction = denseCombatValue(combatValues, "enemyDefReduction")
        + denseModifierSum(sums, "enemyDefReduction")
        + denseModifierSum(sums, compiledEvent.elementDefIgnoreKey)
    const enemyDefFlatReduction = denseCombatValue(combatValues, "enemyDefFlatReduction")
    const penRatio = densePanelValue(panelValues, "penRatio") + denseModifierSum(sums, "penRatio")
    const penFlat = densePanelValue(panelValues, "penFlat")
    const targetDefenseAfterReduction = Math.max(0, targetDefense * (1 - enemyDefReduction) - enemyDefFlatReduction)
    const effectiveDefense = Math.max(0, targetDefenseAfterReduction * (1 - penRatio) - penFlat)
    const defenseMultiplier = Math.min(1, levelCoefficient / (levelCoefficient + effectiveDefense))
    return defenseMultiplier
        * denseResistanceMultiplier(panelValues, combatValues, target, compiledEvent, sums)
        * targetActiveStunMultiplier(target, compiledEvent.stunned, {
            stunDmgMultiplierBonus: denseModifierSum(sums, "stunDmgMultiplierBonus"),
            stunDmgMultiplierBonusAlways: denseModifierSum(sums, "stunDmgMultiplierBonusAlways"),
            stunDmgMultiplierBonusCapAlways: denseModifierSum(sums, "stunDmgMultiplierBonusCapAlways"),
            stunDmgMultiplierBonusFloorAlways: denseModifierSum(sums, "stunDmgMultiplierBonusFloorAlways"),
        })
}

function denseCritMultiplier(panelValues, critMode, compiledEvent, sums) {
    const critRate = clampNumber(densePanelValue(panelValues, "critRate") + denseModifierSum(sums, "critRate"), 0, 1)
    const critDmg = densePanelValue(panelValues, "critDmg")
        + denseModifierSum(sums, "critDmg")
        + denseModifierSum(sums, compiledEvent.elementCritDmgKey)
    if (critMode === "crit") {
        return 1 + critDmg
    }
    if (critMode === "nonCrit") {
        return 1
    }
    return critRate * (1 + critDmg) + (1 - critRate)
}

function denseAnomalyCritMultiplier(compiledEvent, sums, panel = {}, outOfCombatPanel = panel) {
    if (compiledEvent.isDisorder) {
        return 1
    }
    const baseCritRate = denseModifierSum(sums, "anomalyCritRate")
    const critRatePerInitialMasteryPoint = denseModifierSum(
        sums,
        "anomalyCritRatePerInitialMasteryAbove100",
    )
    const convertedCritRate = critRatePerInitialMasteryPoint !== 0
        ? calculateInitialMasteryConvertedAnomalyCritRate(
            outOfCombatPanel?.anomalyMastery ?? panel?.anomalyMastery,
            critRatePerInitialMasteryPoint,
        )
        : baseCritRate > 0
            ? releaseCritRateBonusForEvent(compiledEvent, panel, outOfCombatPanel)
            : 0
    const critRate = clampNumber(baseCritRate + convertedCritRate, 0, 1)
    const critDmg = Math.max(0, denseModifierSum(sums, "anomalyCritDmg") + releaseAnomalyCritDmgBonusForEvent(compiledEvent))
    return anomalyCritMultiplierForMode(critRate, critDmg, compiledEvent.critMode)
}

function denseSelectedDmgBonusForElement(panelValues, damageElement) {
    return densePanelValue(panelValues, "dmgBonus") + densePanelValue(panelValues, `${damageElement}Dmg`)
}

function densePanelProxy(panelValues) {
    return new Proxy({}, {
        get(_target, property) {
            return typeof property === "string" ? densePanelValue(panelValues, property) : undefined
        },
    })
}

function denseSharpEventTotals(sums, damageElement) {
    const keys = [
        "imbuementDmgBonus",
        "finalDmgBonus",
        "critRate",
        "directDamageBonus",
        "dmgBonus",
        `${damageElement}Dmg`,
        "sharpDmgBonus",
        SHARP_DMG_KEY_BY_ELEMENT[damageElement],
        "lacerationDmg",
        "skillMultiplierBonus",
        "penRatio",
        "enemyDefReduction",
        "enemyDefFlatReduction",
        "enemyResReduction",
        RES_REDUCTION_KEY_BY_ELEMENT[damageElement],
        ALL_RES_IGNORE_KEY,
        RES_IGNORE_KEY_BY_ELEMENT[damageElement],
        "stunDmgMultiplierBonus",
        "stunDmgMultiplierBonusAlways",
        "stunDmgMultiplierBonusCapAlways",
        "stunDmgMultiplierBonusFloorAlways",
    ].filter(Boolean)
    const totals = Object.fromEntries(keys.map(key => [key, denseModifierSum(sums, key)]))
    totals.enemyDefReduction += denseModifierSum(sums, DEF_IGNORE_KEY_BY_ELEMENT[damageElement])
    return totals
}

function denseSharpCombatTotals(combatValues) {
    return Object.fromEntries(COMBAT_TARGET_BONUS_KEYS.map(key => [
        key,
        denseCombatValue(combatValues, key),
    ]))
}

function calculateDenseSharpEventValue({
    compiledEvent,
    panelProxy,
    outOfCombatPanelProxy,
    combatValues,
    sums,
    target,
    agent,
} = {}) {
    const event = compiledEvent.event
    const eventTotals = denseSharpEventTotals(sums, compiledEvent.damageElement)
    const combatTotals = denseSharpCombatTotals(combatValues)
    const targetBreakdown = targetBreakdownForElement(
        panelProxy,
        combatTotals,
        target,
        compiledEvent.damageElement,
        eventTotals,
        compiledEvent.stunned,
    )
    const targetMultiplier = targetBreakdown.defenseMultiplier
        * targetBreakdown.resistanceMultiplier
        * targetBreakdown.activeStunMultiplier
    const elementDmgKey = compiledEvent.elementDmgKey
    const elementSharpDmgKey = compiledEvent.elementSharpDmgKey
    const selectedDmgBonus = selectedDmgBonusForElement(panelProxy, compiledEvent.damageElement)
    const damageMultiplier = 1 + selectedDmgBonus
        + Number(eventTotals.directDamageBonus ?? 0)
        + Number(eventTotals.dmgBonus ?? 0)
        + Number(eventTotals[elementDmgKey] ?? 0)
    const sharpDamageMultiplier = 1 + Number(eventTotals.sharpDmgBonus ?? 0)
        + Number(eventTotals[elementSharpDmgKey] ?? 0)
    return sharpDamageValue({
        event,
        profile: agent,
        panel: panelProxy,
        outOfCombatPanel: outOfCombatPanelProxy,
        eventTotals,
        targetMultiplier,
        damageMultiplier,
        sharpDamageMultiplier,
        skillMultiplierBonus: Number(eventTotals.skillMultiplierBonus ?? 0),
    }).finalDamage
}

function calculateCompiledDamageScoreValueDense({
    agent,
    panelValues,
    outOfCombatPanelValues = panelValues,
    combatValues,
    compiledDamageTarget,
    eventModifierEntries,
    activeEntryFlags,
    modifierSums,
}) {
    const target = compiledDamageTarget.target
    let total = 0
    const events = compiledDamageTarget.events ?? []
    const panelProxy = densePanelProxy(panelValues)
    const outOfCombatPanelProxy = densePanelProxy(outOfCombatPanelValues)
    for (let index = 0; index < events.length; index += 1) {
        const compiledEvent = events[index]
        fillDenseModifierSums(
            modifierSums,
            eventModifierEntries[index],
            activeEntryFlags,
            outOfCombatPanelValues,
        )
        if (compiledEvent.isLuminescence) {
            const evaluated = evaluateLuminescence({
                ...luminescenceRuntimeInput(
                    compiledEvent.event,
                    panelProxy,
                    outOfCombatPanelProxy,
                ),
                luminescenceDamageMultiplier: Math.max(
                    0,
                    1 + denseModifierSum(modifierSums, "anomalyDamageBonus"),
                ),
                teamAnomalyDamageMultiplier: Math.max(
                    0,
                    1 + denseModifierSum(modifierSums, TEAM_ANOMALY_DAMAGE_MODIFIER_SUM_KEY),
                ),
            })
            total += evaluated.score
            continue
        }
        if (compiledEvent.isTurbulence) {
            const selectedDmgBonus = denseSelectedDmgBonusForElement(panelValues, compiledEvent.damageElement)
            const skillDamageBonus = denseModifierSum(modifierSums, "dmgBonus")
                + denseModifierSum(modifierSums, compiledEvent.elementDmgKey)
            const effectiveBaseMultiplier = Math.max(
                0,
                turbulenceBaseMultiplier({
                    defaultDurationSeconds: compiledEvent.baseDurationSeconds,
                    fixedMultiplier: compiledEvent.fixedMultiplier,
                    tickMultiplier: compiledEvent.tickMultiplier,
                    tickIntervalSeconds: compiledEvent.tickIntervalSeconds,
                }, compiledEvent.elapsedSeconds, denseModifierSum(modifierSums, "anomalyDurationBonusSeconds")).baseMultiplier
                    + denseModifierSum(modifierSums, "turbulenceBaseMultiplierBonus"),
            )
            const anomalyDamageBonus = 1
                + denseModifierSum(modifierSums, "anomalyDamageBonus")
                + denseModifierSum(modifierSums, "turbulenceDamageBonus")
            total += densePanelValue(panelValues, "atk")
                * effectiveBaseMultiplier
                * (1 + selectedDmgBonus + skillDamageBonus)
                * denseTargetDamageMultiplier(panelValues, combatValues, target, compiledEvent, modifierSums)
                * (Math.max(0, densePanelValue(panelValues, "anomalyProficiency")) / 100)
                * compiledDamageTarget.anomalyLevelMultiplier
                * anomalyDamageBonus
                * denseAnomalyCritMultiplier(compiledEvent, modifierSums, panelProxy, outOfCombatPanelProxy)
                * compiledEvent.damageScale
                * compiledEvent.count
            continue
        }
        const selectedDmgBonus = denseSelectedDmgBonusForElement(panelValues, compiledEvent.damageElement)
        const skillDamageBonus = denseModifierSum(modifierSums, "dmgBonus")
            + denseModifierSum(modifierSums, compiledEvent.elementDmgKey)

        if (compiledEvent.kind === "sharp") {
            total += calculateDenseSharpEventValue({
                compiledEvent,
                panelProxy,
                outOfCombatPanelProxy,
                combatValues,
                sums: modifierSums,
                target,
                agent,
            })
            continue
        }

        if (compiledEvent.kind === "direct") {
            const effectiveSkillMultiplier = Math.max(
                0,
                compiledEvent.skillMultiplier * (1 + denseModifierSum(modifierSums, "skillMultiplierScaleBonus")) + denseModifierSum(modifierSums, "skillMultiplierBonus"),
            )
            const directDamageBonus = denseModifierSum(modifierSums, "directDamageBonus") + skillDamageBonus
            total += densePanelValue(panelValues, compiledEvent.damageBasis === "anomalyProficiency" ? "anomalyProficiency" : "atk")
                * effectiveSkillMultiplier
                * (1 + denseModifierSum(modifierSums, "imbuementDmgBonus"))
                * Math.max(0, 1 + denseModifierSum(modifierSums, "finalDmgBonus"))
                * (1 + selectedDmgBonus + directDamageBonus)
                * denseTargetDamageMultiplier(panelValues, combatValues, target, compiledEvent, modifierSums)
                * denseCritMultiplier(panelValues, compiledEvent.critMode, compiledEvent, modifierSums)
                * compiledEvent.damageScale
                * compiledEvent.count
            continue
        }

        if (compiledEvent.kind === "sheer") {
            const effectiveSkillMultiplier = Math.max(
                0,
                compiledEvent.skillMultiplier + denseModifierSum(modifierSums, "skillMultiplierBonus"),
            )
            const sheerDmgBonus = denseModifierSum(modifierSums, "sheerDmgBonus")
                + denseModifierSum(modifierSums, compiledEvent.elementSheerDmgKey)
            total += (compiledDamageTarget.isRuptureAgent
                ? densePanelValue(panelValues, "sheerForce")
                : 0)
                * effectiveSkillMultiplier
                * (1 + denseModifierSum(modifierSums, "imbuementDmgBonus"))
                * Math.max(0, 1 + denseModifierSum(modifierSums, "finalDmgBonus"))
                * denseCritMultiplier(panelValues, compiledEvent.critMode, compiledEvent, modifierSums)
                * (1 + selectedDmgBonus + skillDamageBonus)
                * denseResistanceMultiplier(panelValues, combatValues, target, compiledEvent, modifierSums)
                * (1 + sheerDmgBonus)
                * targetActiveStunMultiplier(target, compiledEvent.stunned, {
                    stunDmgMultiplierBonus: denseModifierSum(modifierSums, "stunDmgMultiplierBonus"),
                    stunDmgMultiplierBonusAlways: denseModifierSum(modifierSums, "stunDmgMultiplierBonusAlways"),
                    stunDmgMultiplierBonusCapAlways: denseModifierSum(modifierSums, "stunDmgMultiplierBonusCapAlways"),
                    stunDmgMultiplierBonusFloorAlways: denseModifierSum(modifierSums, "stunDmgMultiplierBonusFloorAlways"),
                })
                * compiledEvent.damageScale
                * compiledEvent.count
            continue
        }

        const effectiveBaseMultiplier = Math.max(
            0,
            compiledEventBaseMultiplier(
                compiledEvent,
                denseModifierSum(modifierSums, "anomalyDurationBonusSeconds"),
                panelProxy,
                outOfCombatPanelProxy,
                {
                    releaseProficiencyYieldBonus: denseModifierSum(
                        modifierSums,
                        "releaseProficiencyYieldBonus",
                    ),
                    releaseMultiplierBonus: denseModifierSum(
                        modifierSums,
                        "releaseMultiplierBonus",
                    ),
                },
            ) + denseModifierSum(
                modifierSums,
                compiledEvent.isTurbulence
                    ? "turbulenceBaseMultiplierBonus"
                    : compiledEvent.isDisorder ? "disorderBaseMultiplierBonus" : "baseMultiplierBonus",
            ),
        ) * compiledEvent.baseMultiplierScale
        const anomalyDamageBonus = 1 + (
                compiledEvent.isDisorder
                ? denseModifierSum(modifierSums, "disorderDamageBonus")
                : denseModifierSum(modifierSums, "anomalyDamageBonus")
                    + (compiledEvent.isTurbulence ? denseModifierSum(modifierSums, "turbulenceDamageBonus") : 0)
        )
        const alienationMultiplier = Math.max(
            0,
            1 + (compiledEvent.isTurbulence ? 0 : denseModifierSum(modifierSums, "alienationCoefficientBonus")),
        )
        const anomalyProficiencyValue = Math.max(0, densePanelValue(panelValues, "anomalyProficiency"))
        const baseDamage = compiledEvent.additionalProficiencyMultiplier > 0
            ? densePanelValue(panelValues, "atk") * effectiveBaseMultiplier + anomalyProficiencyValue * compiledEvent.additionalProficiencyMultiplier
            : densePanelValue(panelValues, "atk") * effectiveBaseMultiplier
        total += baseDamage
            * (1 + selectedDmgBonus + skillDamageBonus)
            * denseTargetDamageMultiplier(panelValues, combatValues, target, compiledEvent, modifierSums)
            * (anomalyProficiencyValue / 100)
            * compiledDamageTarget.anomalyLevelMultiplier
            * anomalyDamageBonus
            * alienationMultiplier
            * denseAnomalyCritMultiplier(compiledEvent, modifierSums, panelProxy, outOfCombatPanelProxy)
            * compiledEvent.damageScale
            * compiledEvent.count
    }
    return total
}

function calculateDamageFinalValue({ agent, panel, outOfCombatPanel = panel, bonusTotals, damageInput }) {
    const damageRequest = Array.isArray(damageInput?.events) && damageInput?.target
        ? damageInput
        : normalizeDamageRequest(damageInput, agent, {})
    return calculateDamageTotalFinalValue({
        agent,
        panel,
        outOfCombatPanel,
        bonusTotals,
        damageRequest,
    })
}

function calculateDamageWhiteBox({ catalog, agent, panel, outOfCombatPanel = panel, selectedDmgBonus, bonusTotals, input, skillOptions = {}, whiteBoxContext = {} }) {
    void selectedDmgBonus
    return calculateDamageResult({
        catalog,
        agent,
        panel,
        outOfCombatPanel,
        bonusTotals,
        input,
        includeWhiteBox: true,
        skillOptions,
        whiteBoxContext,
    })
}

function outOfCombatHpBreakdown(baseBreakdown, bonusTotals, panel, rawHp = panel.hp) {
    return {
        baseHp: {
            agent: baseBreakdown.agent.hp,
            wEngine: baseBreakdown.wEngine.hp,
            coreSkill: baseBreakdown.coreSkill.hp,
            total: baseBreakdown.total.hp,
        },
        hpPanel: {
            baseHp: baseBreakdown.total.hp,
            hpPct: bonusTotals.hpPct,
            hpFromPct: baseBreakdown.total.hp * bonusTotals.hpPct,
            hpFlat: bonusTotals.hpFlat,
            rawTotal: rawHp,
            roundingDelta: panel.hp - rawHp,
            total: panel.hp,
        },
    }
}

function outOfCombatAtkBreakdown(baseBreakdown, bonusTotals, panel, rawAtk = panel.atk) {
    return {
        baseAtk: {
            agent: baseBreakdown.agent.atk,
            wEngine: baseBreakdown.wEngine.atk,
            coreSkill: baseBreakdown.coreSkill.atk,
            total: baseBreakdown.total.atk,
        },
        atkPanel: {
            baseAtk: baseBreakdown.total.atk,
            atkPct: bonusTotals.atkPct,
            atkFromPct: baseBreakdown.total.atk * bonusTotals.atkPct,
            atkFlat: bonusTotals.atkFlat,
            rawTotal: rawAtk,
            roundingDelta: panel.atk - rawAtk,
            total: panel.atk,
        },
    }
}

function inCombatAtkBreakdown(outOfCombat, bonusTotals, panel) {
    const basePct = bonusTotals.atkPct + bonusTotals.atkPctBase
    const outOfCombatPct = bonusTotals.atkPctOutOfCombat
    return {
        atkPanel: {
            outOfCombatAtk: outOfCombat.panel.atk,
            atkFlat: bonusTotals.atkFlat,
            baseAtk: outOfCombat.base.atk,
            baseAtkPct: basePct,
            atkFromBasePct: outOfCombat.base.atk * basePct,
            outOfCombatAtkPct: outOfCombatPct,
            atkFromOutOfCombatPct: outOfCombat.panel.atk * outOfCombatPct,
            total: panel.atk,
        },
    }
}

function resolveDamageElement(agent = {}) {
    const damageElement = agent.damageElement ?? agent.attribute
    return DAMAGE_ELEMENTS.includes(damageElement) ? damageElement : "physical"
}

function resolveDirectDamageElement(agent = {}) {
    const damageElement = agent.damageElement ?? agent.attribute
    return DIRECT_DAMAGE_ELEMENTS.has(damageElement) ? damageElement : resolveDamageElement(agent)
}

function resolveAttributeBonusKey(agent) {
    const damageElement = resolveDirectDamageElement(agent)
    return DAMAGE_ELEMENTS.includes(damageElement) ? `${damageElement}Dmg` : null
}

function defaultCoreSkillLevel(agent) {
    const levels = agent.coreSkill?.levels ?? []
    return agent.coreSkill?.defaultLevel ?? levels.at(-1)?.level ?? "none"
}

function activeCoreSkillLevels(agent, requestedLevel) {
    const levels = agent.coreSkill?.levels ?? []
    const selectedLevel = requestedLevel ?? defaultCoreSkillLevel(agent)
    if (!levels.length || selectedLevel === "none" || selectedLevel == null || selectedLevel === "") {
        return {
            selectedLevel: "none",
            levels: [],
        }
    }

    const selectedIndex = levels.findIndex(item => item.level === selectedLevel)
    if (selectedIndex < 0) {
        throw new Error(`Unknown core skill level for ${agent.id}: ${selectedLevel}`)
    }

    return {
        selectedLevel,
        levels: levels.slice(0, selectedIndex + 1),
    }
}

// Core nodes such as Caesar's "+6 Impact" (Nanoka prop 12201, the base Impact family,
// next to 12101 base ATK) add to base Impact, so Impact % multiplies the sum:
// panel = (base + core) * (1 + impactPct) + impactFlat.
function isCoreBaseImpactStat(stat = {}) {
    return stat.stat === "impact" && stat.mode === "flat" && stat.target === "base"
}

function collectCoreSkillBonuses(agent, requestedLevel) {
    const active = activeCoreSkillLevels(agent, requestedLevel)
    const baseAdditions = {
        hp: 0,
        atk: 0,
        def: 0,
    }
    const panelBaseAdditions = {
        anomalyMastery: 0,
        energyRegen: 0,
        // Points added to base Impact before Impact %.
        impact: 0,
    }
    const panelBonuses = []
    const appliedEffects = []

    for (const level of active.levels) {
        const stats = (level.stats ?? []).map(item => ({
            stat: item.stat,
            value: Number(item.value ?? 0),
            mode: item.mode ?? "flat",
            target: item.target ?? ((CORE_BASE_STAT_MAP[item.stat] || item.stat === "energyRegenBase") ? "base" : "panel"),
        }))

        for (const stat of stats) {
            const baseKey = CORE_BASE_STAT_MAP[stat.stat]
            if (stat.target === "base" && baseKey) {
                baseAdditions[baseKey] += stat.value
            } else if (stat.target === "panel" && stat.stat === "anomalyMasteryFlat" && stat.mode === "flat") {
                panelBaseAdditions.anomalyMastery += stat.value
            } else if (isCoreBaseImpactStat(stat)) {
                panelBaseAdditions.impact += stat.value
            } else if (stat.stat === "energyRegenBase" && stat.mode === "flat") {
                panelBaseAdditions.energyRegen += stat.value
            } else {
                panelBonuses.push(stat)
            }
        }

        appliedEffects.push({
            key: `${agent.id}.coreSkill.${level.level}`,
            scope: "outOfCombat",
            condition: null,
            stats: stats.map(stat => ({
                ...stat,
                value: (CORE_BASE_STAT_MAP[stat.stat] || stat.stat === "energyRegenBase" || isCoreBaseImpactStat(stat))
                    ? stat.value
                    : toCalcValue(stat.stat, stat.value, stat.mode),
            })),
        })
    }

    return {
        selectedLevel: active.selectedLevel,
        appliedLevels: active.levels.map(level => level.level),
        baseAdditions,
        panelBaseAdditions,
        panelBonuses,
        appliedEffects,
    }
}

function inCombatDefBreakdown(outOfCombat, bonusTotals, panel) {
    const basePct = bonusTotals.defPct + bonusTotals.defPctBase
    const outOfCombatPct = bonusTotals.defPctOutOfCombat
    return {
        defPanel: {
            outOfCombatDef: outOfCombat.panel.def,
            defFlat: bonusTotals.defFlat,
            baseDef: outOfCombat.base.def,
            baseDefPct: basePct,
            defFromBasePct: outOfCombat.base.def * basePct,
            outOfCombatDefPct: outOfCombatPct,
            defFromOutOfCombatPct: outOfCombat.panel.def * outOfCombatPct,
            total: panel.def,
        },
    }
}

function outOfCombatDefBreakdown(baseBreakdown, bonusTotals, panel) {
    return {
        baseDef: {
            agent: baseBreakdown.agent.def,
            wEngine: baseBreakdown.wEngine.def,
            coreSkill: baseBreakdown.coreSkill.def,
            total: baseBreakdown.total.def,
        },
        defPanel: {
            baseDef: baseBreakdown.total.def,
            defPct: bonusTotals.defPct,
            defFromPct: baseBreakdown.total.def * bonusTotals.defPct,
            defFlat: bonusTotals.defFlat,
            total: panel.def,
        },
    }
}

function wEngineBaseValue(wEngine = {}, stat) {
    const key = `${stat}Base`
    return Number(wEngine?.level60?.[key] ?? 0)
}

function baseLacerationDmgForAgent(agent = {}) {
    if (agent?.specialty !== "armorer") {
        return 0
    }
    const profile = resolveSharpProfile(agent)
    return toBaseCalcValue(
        "lacerationDmg",
        agent?.level60?.lacerationDmg ?? profile.baseLacerationDmgPct,
    )
}

function simplePanelScore(agent = {}, panel = {}, selectedDmgBonus = 0) {
    if (agent?.specialty === "armorer") {
        const sharp = sharpCritBreakdown({
            panel,
            outOfCombatPanel: panel,
            eventTotals: {},
            profile: agent,
        })
        return Number(panel.def ?? 0) * sharp.expected * (1 + Number(selectedDmgBonus ?? 0))
    }
    return Number(panel.atk ?? 0)
        * (1 + Math.min(Number(panel.critRate ?? 0), 1) * Number(panel.critDmg ?? 0))
        * (1 + Number(selectedDmgBonus ?? 0))
}

function calculatePanel({ agent, wEngine, driveDiscs, driveDiscSets, coreSkillLevel }) {
    const coreSkill = collectCoreSkillBonuses(agent, coreSkillLevel)
    const base = {
        hp: Number(agent.level60.hpBase ?? 0) + coreSkill.baseAdditions.hp,
        atk: Number(agent.level60.atkBase ?? 0) + wEngineBaseValue(wEngine, "atk") + coreSkill.baseAdditions.atk,
        def: Number(agent.level60.defBase ?? 0) + wEngineBaseValue(wEngine, "def") + coreSkill.baseAdditions.def,
    }

    const baseBreakdown = {
        agent: {
            hp: Number(agent.level60.hpBase ?? 0),
            atk: Number(agent.level60.atkBase ?? 0),
            def: Number(agent.level60.defBase ?? 0),
        },
        wEngine: {
            hp: 0,
            atk: wEngineBaseValue(wEngine, "atk"),
            def: wEngineBaseValue(wEngine, "def"),
        },
        coreSkill: coreSkill.baseAdditions,
        total: base,
    }

    const basePanelStats = {
        critRate: toBaseCalcValue("critRate", agent.level60.critRate ?? 0),
        critDmg: toBaseCalcValue("critDmg", agent.level60.critDmg ?? 0),
        lacerationDmg: baseLacerationDmgForAgent(agent),
        impact: Number(agent.level60.impact ?? 0) + coreSkill.panelBaseAdditions.impact,
        anomalyProficiency: Number(agent.level60.anomalyProficiency ?? 0),
        anomalyMastery: Number(agent.level60.anomalyMastery ?? 0) + coreSkill.panelBaseAdditions.anomalyMastery,
        energyRegen: toBaseCalcValue("energyRegen", agent.level60.energyRegen ?? 100) + coreSkill.panelBaseAdditions.energyRegen,
        penFlat: Number(agent.level60.penFlat ?? 0),
        penRatio: toBaseCalcValue("penRatio", agent.level60.penRatio ?? 0),
        dmgBonus: toBaseCalcValue("dmgBonus", agent.level60.dmgBonus ?? 0),
    }

    const bonusTotals = createBonusTotals()

    if (wEngine.level60.advancedStat) {
        addBonus(
            bonusTotals,
            wEngine.level60.advancedStat.stat,
            wEngine.level60.advancedStat.value ?? 0,
            wEngine.level60.advancedStat.mode
        )
    }

    for (const bonus of coreSkill.panelBonuses) {
        addBonus(bonusTotals, bonus.stat, bonus.value, bonus.mode)
    }

    const setCounts = new Map()
    for (const disc of driveDiscs) {
        setCounts.set(disc.setId, (setCounts.get(disc.setId) ?? 0) + 1)

        addBonus(bonusTotals, disc.mainStat.stat, disc.mainStat.value ?? 0, disc.mainStat.mode)
        for (const subStat of disc.subStats ?? []) {
            addBonus(bonusTotals, subStat.stat, subStat.value ?? 0, subStat.mode)
        }
    }

    const appliedEffects = []
    const ignoredEffects = []

    for (const [setId, count] of setCounts.entries()) {
        const set = driveDiscSets.get(setId)
        if (!set) {
            ignoredEffects.push(`${setId}.missing`)
            continue
        }

        if (count >= 2) {
            applyEffectSet(
                bonusTotals,
                set.twoPiece,
                `${setId}.twoPiece`,
                appliedEffects,
                ignoredEffects
            )
        }

    }

    appliedEffects.unshift(...coreSkill.appliedEffects)

    const panel = createPanel()
    const rawHp = base.hp * (1 + bonusTotals.hpPct) + bonusTotals.hpFlat
    const rawAtk = base.atk * (1 + bonusTotals.atkPct) + bonusTotals.atkFlat
    panel.hp = ceilPanelStatInteger(rawHp)
    panel.atk = floorPanelStatInteger(rawAtk)
    panel.def = base.def * (1 + bonusTotals.defPct) + bonusTotals.defFlat
    panel.critRate = basePanelStats.critRate + bonusTotals.critRate
    panel.critDmg = basePanelStats.critDmg + bonusTotals.critDmg
    panel.lacerationDmg = basePanelStats.lacerationDmg + bonusTotals.lacerationDmg
    applyOutOfCombatEffectToPanel(
        panel,
        agent.combatBuffs?.corePassive,
        agent,
        appliedEffects,
        `${agent.id}.corePassive.outOfCombat`,
    )
    panel.impact = (basePanelStats.impact * (1 + bonusTotals.impactPct)) + bonusTotals.impactFlat
    panel.anomalyProficiency = basePanelStats.anomalyProficiency + bonusTotals.anomalyProficiencyFlat
    panel.anomalyMastery = calculateAnomalyMastery(
        basePanelStats.anomalyMastery,
        bonusTotals.anomalyMasteryPct,
        bonusTotals.anomalyMasteryFlat,
    )
    panel.energyRegen = basePanelStats.energyRegen * (1 + bonusTotals.energyRegenPct)
    panel.penFlat = basePanelStats.penFlat + bonusTotals.penFlat
    panel.penRatio = basePanelStats.penRatio + bonusTotals.penRatio
    for (const key of RES_IGNORE_KEYS) {
        panel[key] = bonusTotals[key]
    }
    panel.dmgBonus = basePanelStats.dmgBonus + bonusTotals.dmgBonus
    for (const element of DAMAGE_ELEMENTS) {
        const key = `${element}Dmg`
        panel[key] = bonusTotals[key]
    }
    applyOutOfCombatPanelSheerForce(agent, panel, bonusTotals)

    const selectedAttributeBonusKey = resolveAttributeBonusKey(agent)
    const selectedDmgBonus = (panel.dmgBonus ?? 0) + (panel[selectedAttributeBonusKey] ?? 0)

    const simpleTargetScore = simplePanelScore(agent, panel, selectedDmgBonus)

    return roundNumbers({
        base,
        baseBreakdown,
        rawPanel: {
            hp: rawHp,
            atk: rawAtk,
        },
        breakdown: {
            ...outOfCombatHpBreakdown(baseBreakdown, bonusTotals, panel, rawHp),
            ...outOfCombatAtkBreakdown(baseBreakdown, bonusTotals, panel, rawAtk),
            ...outOfCombatDefBreakdown(baseBreakdown, bonusTotals, panel),
        },
        bonusTotals,
        panel,
        simpleTargetScore,
        selectedDmgBonus,
        coreSkill,
        appliedEffects,
        ignoredEffects,
    })
}

function createPreparedOutOfCombatPanelCalculator({ agent, wEngine, driveDiscSets, coreSkillLevel }) {
    const coreSkill = collectCoreSkillBonuses(agent, coreSkillLevel)
    const base = {
        hp: Number(agent.level60.hpBase ?? 0) + coreSkill.baseAdditions.hp,
        atk: Number(agent.level60.atkBase ?? 0) + wEngineBaseValue(wEngine, "atk") + coreSkill.baseAdditions.atk,
        def: Number(agent.level60.defBase ?? 0) + wEngineBaseValue(wEngine, "def") + coreSkill.baseAdditions.def,
    }

    const baseBreakdown = {
        agent: {
            hp: Number(agent.level60.hpBase ?? 0),
            atk: Number(agent.level60.atkBase ?? 0),
            def: Number(agent.level60.defBase ?? 0),
        },
        wEngine: {
            hp: 0,
            atk: wEngineBaseValue(wEngine, "atk"),
            def: wEngineBaseValue(wEngine, "def"),
        },
        coreSkill: coreSkill.baseAdditions,
        total: base,
    }

    const basePanelStats = {
        critRate: toBaseCalcValue("critRate", agent.level60.critRate ?? 0),
        critDmg: toBaseCalcValue("critDmg", agent.level60.critDmg ?? 0),
        lacerationDmg: baseLacerationDmgForAgent(agent),
        impact: Number(agent.level60.impact ?? 0) + coreSkill.panelBaseAdditions.impact,
        anomalyProficiency: Number(agent.level60.anomalyProficiency ?? 0),
        anomalyMastery: Number(agent.level60.anomalyMastery ?? 0) + coreSkill.panelBaseAdditions.anomalyMastery,
        energyRegen: toBaseCalcValue("energyRegen", agent.level60.energyRegen ?? 100) + coreSkill.panelBaseAdditions.energyRegen,
        penFlat: Number(agent.level60.penFlat ?? 0),
        penRatio: toBaseCalcValue("penRatio", agent.level60.penRatio ?? 0),
        dmgBonus: toBaseCalcValue("dmgBonus", agent.level60.dmgBonus ?? 0),
    }

    const staticBonusTotals = createBonusTotals()

    if (wEngine.level60.advancedStat) {
        addBonus(
            staticBonusTotals,
            wEngine.level60.advancedStat.stat,
            wEngine.level60.advancedStat.value ?? 0,
            wEngine.level60.advancedStat.mode
        )
    }

    for (const bonus of coreSkill.panelBonuses) {
        addBonus(staticBonusTotals, bonus.stat, bonus.value, bonus.mode)
    }

    const scoreOnlySetBonusCache = new Map()

    function scoreOnlyBaseBonusTotalsForSetCounts(setCounts = new Map()) {
        const signature = setCountsSignature(setCounts)
        if (scoreOnlySetBonusCache.has(signature)) {
            return scoreOnlySetBonusCache.get(signature)
        }

        const bonusTotals = { ...staticBonusTotals }
        for (const [setId, count] of setCounts.entries()) {
            const set = driveDiscSets.get(setId)
            if (!set || count < 2) {
                continue
            }
            applyEffectSet(
                bonusTotals,
                set.twoPiece,
                `${setId}.twoPiece`,
                null,
                null
            )
        }
        scoreOnlySetBonusCache.set(signature, bonusTotals)
        return bonusTotals
    }

    function scoreOnlyBaseBonusTotalsForIndexedSetCounts(setCountValues = [], setIds = []) {
        const signature = indexedSetCountsSignature(setCountValues, setIds)
        if (scoreOnlySetBonusCache.has(signature)) {
            return scoreOnlySetBonusCache.get(signature)
        }

        const bonusTotals = { ...staticBonusTotals }
        const length = Math.min(setCountValues.length ?? 0, setIds.length ?? 0)
        for (let index = 0; index < length; index += 1) {
            const count = Number(setCountValues[index] ?? 0)
            if (count < 2) {
                continue
            }
            const setId = setIds[index]
            const set = driveDiscSets.get(setId)
            if (!set) {
                continue
            }
            applyEffectSet(
                bonusTotals,
                set.twoPiece,
                `${setId}.twoPiece`,
                null,
                null
            )
        }
        scoreOnlySetBonusCache.set(signature, bonusTotals)
        return bonusTotals
    }

    function compileDenseOutOfCombatTarget(statIds = [], setIds = [], candidateStatIndexes = []) {
        const baseBonusValues = new Float64Array(BONUS_KEYS.length)
        for (const key of BONUS_KEYS) {
            baseBonusValues[BONUS_KEY_INDEX.get(key)] = Number(staticBonusTotals[key] ?? 0)
        }
        const statToBonusIndexes = (statIds ?? []).map(stat => ({
            index: BONUS_KEY_INDEX.get(BONUS_KEY_MAP[stat]),
            factor: STORED_PERCENT_STATS.has(stat) ? 0.01 : 1,
        }))
        const statTermsByBonusIndex = Array.from({ length: BONUS_KEYS.length }, () => [])
        for (let statIndex = 0; statIndex < statToBonusIndexes.length; statIndex += 1) {
            const target = statToBonusIndexes[statIndex]
            if (target.index !== undefined) {
                statTermsByBonusIndex[target.index].push({ statIndex, factor: target.factor })
            }
        }
        const compiledSetBonuses = compileDenseOutOfCombatSetBonuses(driveDiscSets, setIds)
        const allStatIndexes = statToBonusIndexes.map((_, index) => index)
        const bonusValues = new Float64Array(BONUS_KEYS.length)
        const panelValues = new Float64Array(OUTPUT_PANEL_KEYS.length)
        const isRupture = isRuptureAgent(agent)
        const compiledCoreOutOfCombat = compileOutOfCombatEffect(agent.combatBuffs?.corePassive, agent)
        const compiledCoreDeltas = compiledCoreOutOfCombat.allRules.length > 1
            ? new Float64Array(compiledCoreOutOfCombat.allRules.length)
            : null

        function scorePrepared(statValues = [], activeStatIndexes = null) {
            const indexes = activeStatIndexes?.length
                ? activeStatIndexes
                : allStatIndexes
            for (const index of indexes) {
                const value = Number(statValues[index] ?? 0)
                const target = statToBonusIndexes[index]
                if (value !== 0 && target.index !== undefined) {
                    bonusValues[target.index] += value * target.factor
                }
            }

            const hp = ceilPanelStatInteger(
                base.hp * (1 + denseValue(bonusValues, BONUS_KEY_INDEX, "hpPct"))
                    + denseValue(bonusValues, BONUS_KEY_INDEX, "hpFlat"),
            )
            const atk = floorPanelStatInteger(
                base.atk * (1 + denseValue(bonusValues, BONUS_KEY_INDEX, "atkPct"))
                    + denseValue(bonusValues, BONUS_KEY_INDEX, "atkFlat"),
            )
            const def = base.def * (1 + denseValue(bonusValues, BONUS_KEY_INDEX, "defPct"))
                + denseValue(bonusValues, BONUS_KEY_INDEX, "defFlat")
            panelValues[PANEL_KEY_LOOKUP.hp] = hp
            panelValues[PANEL_KEY_LOOKUP.atk] = atk
            panelValues[PANEL_KEY_LOOKUP.def] = def
            panelValues[PANEL_KEY_LOOKUP.critRate] = basePanelStats.critRate + denseValue(bonusValues, BONUS_KEY_INDEX, "critRate")
            panelValues[PANEL_KEY_LOOKUP.critDmg] = basePanelStats.critDmg + denseValue(bonusValues, BONUS_KEY_INDEX, "critDmg")
            panelValues[PANEL_KEY_LOOKUP.lacerationDmg] = basePanelStats.lacerationDmg + denseValue(bonusValues, BONUS_KEY_INDEX, "lacerationDmg")
            applyCompiledOutOfCombatEffectToPanelValues(
                panelValues,
                compiledCoreOutOfCombat,
                compiledCoreDeltas,
                agent.combatBuffs?.corePassive,
                agent,
            )
            panelValues[PANEL_KEY_LOOKUP.impact] = (basePanelStats.impact * (1 + denseValue(bonusValues, BONUS_KEY_INDEX, "impactPct")))
                + denseValue(bonusValues, BONUS_KEY_INDEX, "impactFlat")
            panelValues[PANEL_KEY_LOOKUP.anomalyProficiency] = basePanelStats.anomalyProficiency
                + denseValue(bonusValues, BONUS_KEY_INDEX, "anomalyProficiencyFlat")
            panelValues[PANEL_KEY_LOOKUP.anomalyMastery] = calculateAnomalyMastery(
                basePanelStats.anomalyMastery,
                denseValue(bonusValues, BONUS_KEY_INDEX, "anomalyMasteryPct"),
                denseValue(bonusValues, BONUS_KEY_INDEX, "anomalyMasteryFlat"),
            )
            panelValues[PANEL_KEY_LOOKUP.energyRegen] = basePanelStats.energyRegen
                * (1 + denseValue(bonusValues, BONUS_KEY_INDEX, "energyRegenPct"))
            panelValues[PANEL_KEY_LOOKUP.penFlat] = basePanelStats.penFlat + denseValue(bonusValues, BONUS_KEY_INDEX, "penFlat")
            panelValues[PANEL_KEY_LOOKUP.penRatio] = basePanelStats.penRatio + denseValue(bonusValues, BONUS_KEY_INDEX, "penRatio")
            for (const key of RES_IGNORE_KEYS) {
                panelValues[PANEL_KEY_LOOKUP[key]] = denseValue(bonusValues, BONUS_KEY_INDEX, key)
            }
            panelValues[PANEL_KEY_LOOKUP.dmgBonus] = basePanelStats.dmgBonus + denseValue(bonusValues, BONUS_KEY_INDEX, "dmgBonus")
            for (const element of DAMAGE_ELEMENTS) {
                const key = `${element}Dmg`
                panelValues[PANEL_KEY_LOOKUP[key]] = denseValue(bonusValues, BONUS_KEY_INDEX, key)
            }
            panelValues[PANEL_KEY_LOOKUP.sheerForceFlat] = isRupture
                ? denseValue(bonusValues, BONUS_KEY_INDEX, "sheerForceFlat")
                : 0
            panelValues[PANEL_KEY_LOOKUP.sheerForce] = isRupture
                ? outOfCombatSheerForceFromRoundedValues(hp, atk, panelValues[PANEL_KEY_LOOKUP.sheerForceFlat])
                : 0

            return {
                base,
                bonusValues,
                panelValues,
            }
        }

        return {
            score(statValues = [], setCountValues = []) {
                bonusValues.set(baseBonusValues)
                addDenseSetBonuses(bonusValues, setCountValues, compiledSetBonuses)
                return scorePrepared(statValues)
            },
            compileForSetCounts(setCountValues = []) {
                const fixedBonusValues = new Float64Array(baseBonusValues)
                addDenseSetBonuses(fixedBonusValues, setCountValues, compiledSetBonuses)

                function indexedVectorValue(vector, statIndex) {
                    if (!vector) {
                        return 0
                    }
                    for (let cursor = 0; cursor < vector.indexes.length; cursor += 1) {
                        if (vector.indexes[cursor] === statIndex) {
                            return Number(vector.values[cursor] ?? 0)
                        }
                    }
                    return 0
                }

                function bonusValue(statValues, key, denseVector = null, indexedVectorA = null, indexedVectorB = null) {
                    const bonusIndex = BONUS_KEY_INDEX.get(key)
                    if (bonusIndex === undefined) {
                        return 0
                    }
                    let value = Number(fixedBonusValues[bonusIndex] ?? 0)
                    for (const term of statTermsByBonusIndex[bonusIndex]) {
                        const statIndex = term.statIndex
                        const statValue = Number(statValues[statIndex] ?? 0)
                            + Number(denseVector?.[statIndex] ?? 0)
                            + indexedVectorValue(indexedVectorA, statIndex)
                            + indexedVectorValue(indexedVectorB, statIndex)
                        value += statValue * term.factor
                    }
                    return value
                }

                function rawPanelValue(statValues, key, denseVector = null, indexedVectorA = null, indexedVectorB = null) {
                    if (key === "hp") return ceilPanelStatInteger(
                        base.hp * (1 + bonusValue(statValues, "hpPct", denseVector, indexedVectorA, indexedVectorB))
                            + bonusValue(statValues, "hpFlat", denseVector, indexedVectorA, indexedVectorB),
                    )
                    if (key === "atk") return floorPanelStatInteger(
                        base.atk * (1 + bonusValue(statValues, "atkPct", denseVector, indexedVectorA, indexedVectorB))
                            + bonusValue(statValues, "atkFlat", denseVector, indexedVectorA, indexedVectorB),
                    )
                    if (key === "def") return base.def * (1 + bonusValue(statValues, "defPct", denseVector, indexedVectorA, indexedVectorB))
                        + bonusValue(statValues, "defFlat", denseVector, indexedVectorA, indexedVectorB)
                    if (key === "critRate") return basePanelStats.critRate
                        + bonusValue(statValues, "critRate", denseVector, indexedVectorA, indexedVectorB)
                    if (key === "critDmg") return basePanelStats.critDmg
                        + bonusValue(statValues, "critDmg", denseVector, indexedVectorA, indexedVectorB)
                    if (key === "lacerationDmg") return basePanelStats.lacerationDmg
                        + bonusValue(statValues, "lacerationDmg", denseVector, indexedVectorA, indexedVectorB)
                    if (key === "impact") return basePanelStats.impact
                        * (1 + bonusValue(statValues, "impactPct", denseVector, indexedVectorA, indexedVectorB))
                        + bonusValue(statValues, "impactFlat", denseVector, indexedVectorA, indexedVectorB)
                    if (key === "anomalyProficiency") return basePanelStats.anomalyProficiency
                        + bonusValue(statValues, "anomalyProficiencyFlat", denseVector, indexedVectorA, indexedVectorB)
                    if (key === "anomalyMastery") return calculateAnomalyMastery(
                        basePanelStats.anomalyMastery,
                        bonusValue(statValues, "anomalyMasteryPct", denseVector, indexedVectorA, indexedVectorB),
                        bonusValue(statValues, "anomalyMasteryFlat", denseVector, indexedVectorA, indexedVectorB),
                    )
                    if (key === "energyRegen") return basePanelStats.energyRegen
                        * (1 + bonusValue(statValues, "energyRegenPct", denseVector, indexedVectorA, indexedVectorB))
                    if (key === "penFlat") return basePanelStats.penFlat
                        + bonusValue(statValues, "penFlat", denseVector, indexedVectorA, indexedVectorB)
                    if (key === "penRatio") return basePanelStats.penRatio
                        + bonusValue(statValues, "penRatio", denseVector, indexedVectorA, indexedVectorB)
                    if (key === "dmgBonus") return basePanelStats.dmgBonus
                        + bonusValue(statValues, "dmgBonus", denseVector, indexedVectorA, indexedVectorB)
                    if (key === "sheerForceFlat") return isRupture
                        ? bonusValue(statValues, "sheerForceFlat", denseVector, indexedVectorA, indexedVectorB)
                        : 0
                    if (key === "sheerForce") {
                        if (!isRupture) return 0
                        const hp = ceilPanelStatInteger(
                            base.hp * (1 + bonusValue(statValues, "hpPct", denseVector, indexedVectorA, indexedVectorB))
                                + bonusValue(statValues, "hpFlat", denseVector, indexedVectorA, indexedVectorB),
                        )
                        const atk = floorPanelStatInteger(
                            base.atk * (1 + bonusValue(statValues, "atkPct", denseVector, indexedVectorA, indexedVectorB))
                                + bonusValue(statValues, "atkFlat", denseVector, indexedVectorA, indexedVectorB),
                        )
                        const sfFlat = bonusValue(statValues, "sheerForceFlat", denseVector, indexedVectorA, indexedVectorB)
                        return outOfCombatSheerForceFromRoundedValues(hp, atk, sfFlat)
                    }
                    return bonusValue(statValues, key, denseVector, indexedVectorA, indexedVectorB)
                }

                function panelValue(statValues, key, denseVector = null, indexedVectorA = null, indexedVectorB = null) {
                    const raw = rawPanelValue(statValues, key, denseVector, indexedVectorA, indexedVectorB)
                    if (!compiledCoreOutOfCombat.hasRules) {
                        return raw
                    }
                    if (compiledCoreOutOfCombat.fallback) {
                        if (key === "critRate") {
                            const panel = {
                                critRate: raw,
                                critDmg: rawPanelValue(statValues, "critDmg", denseVector, indexedVectorA, indexedVectorB),
                            }
                            applyOutOfCombatEffectToPanel(panel, agent.combatBuffs?.corePassive, agent, null, null)
                            return panel.critRate
                        }
                        if (key === "lacerationDmg") {
                            const panel = {
                                critRate: rawPanelValue(statValues, "critRate", denseVector, indexedVectorA, indexedVectorB),
                                critDmg: rawPanelValue(statValues, "critDmg", denseVector, indexedVectorA, indexedVectorB),
                                lacerationDmg: raw,
                            }
                            applyOutOfCombatEffectToPanel(panel, agent.combatBuffs?.corePassive, agent, null, null)
                            return panel.lacerationDmg
                        }
                        return raw
                    }
                    if (!compiledCoreOutOfCombat.affectedStats.has(key)) {
                        return raw
                    }
                    let total = raw
                    const rules = compiledCoreOutOfCombat.rulesByStat.get(key)
                    for (let i = 0; i < rules.length; i += 1) {
                        const entry = rules[i]
                        if (entry.kind === "constant") {
                            total += entry.calcDelta
                        } else {
                            const rawSource = rawPanelValue(
                                statValues,
                                entry.sourceStat,
                                denseVector,
                                indexedVectorA,
                                indexedVectorB,
                            )
                            total += evaluateDerivedOutOfCombatRule(entry, rawSource)
                        }
                    }
                    return total
                }

                return {
                    base,
                    panelValue,
                    score(statValues = []) {
                        bonusValues.set(fixedBonusValues)
                        return scorePrepared(statValues, candidateStatIndexes)
                    },
                }
            },
        }
    }

    return {
        compileDenseOutOfCombatTarget,
        calculate(driveDiscs = [], options = {}) {
            const bonusTotals = { ...staticBonusTotals }
            const setCounts = new Map()
            for (const disc of driveDiscs) {
                setCounts.set(disc.setId, (setCounts.get(disc.setId) ?? 0) + 1)

                addBonus(bonusTotals, disc.mainStat.stat, disc.mainStat.value ?? 0, disc.mainStat.mode)
                for (const subStat of disc.subStats ?? []) {
                    addBonus(bonusTotals, subStat.stat, subStat.value ?? 0, subStat.mode)
                }
            }

            const appliedEffects = []
            const ignoredEffects = []

            for (const [setId, count] of setCounts.entries()) {
                const set = driveDiscSets.get(setId)
                if (!set) {
                    ignoredEffects.push(`${setId}.missing`)
                    continue
                }

                if (count >= 2) {
                    applyEffectSet(
                        bonusTotals,
                        set.twoPiece,
                        `${setId}.twoPiece`,
                        appliedEffects,
                        ignoredEffects
                    )
                }
            }

            appliedEffects.unshift(...coreSkill.appliedEffects)

            const panel = createPanel()
            const rawHp = base.hp * (1 + bonusTotals.hpPct) + bonusTotals.hpFlat
            const rawAtk = base.atk * (1 + bonusTotals.atkPct) + bonusTotals.atkFlat
            panel.hp = ceilPanelStatInteger(rawHp)
            panel.atk = floorPanelStatInteger(rawAtk)
            panel.def = base.def * (1 + bonusTotals.defPct) + bonusTotals.defFlat
            panel.critRate = basePanelStats.critRate + bonusTotals.critRate
            panel.critDmg = basePanelStats.critDmg + bonusTotals.critDmg
            panel.lacerationDmg = basePanelStats.lacerationDmg + bonusTotals.lacerationDmg
            applyOutOfCombatEffectToPanel(
                panel,
                agent.combatBuffs?.corePassive,
                agent,
                appliedEffects,
                `${agent.id}.corePassive.outOfCombat`,
            )
            panel.impact = (basePanelStats.impact * (1 + bonusTotals.impactPct)) + bonusTotals.impactFlat
            panel.anomalyProficiency = basePanelStats.anomalyProficiency + bonusTotals.anomalyProficiencyFlat
            panel.anomalyMastery = calculateAnomalyMastery(
                basePanelStats.anomalyMastery,
                bonusTotals.anomalyMasteryPct,
                bonusTotals.anomalyMasteryFlat,
            )
            panel.energyRegen = basePanelStats.energyRegen * (1 + bonusTotals.energyRegenPct)
            panel.penFlat = basePanelStats.penFlat + bonusTotals.penFlat
            panel.penRatio = basePanelStats.penRatio + bonusTotals.penRatio
            for (const key of RES_IGNORE_KEYS) {
                panel[key] = bonusTotals[key]
            }
            panel.dmgBonus = basePanelStats.dmgBonus + bonusTotals.dmgBonus
            for (const element of DAMAGE_ELEMENTS) {
                const key = `${element}Dmg`
                panel[key] = bonusTotals[key]
            }
            applyOutOfCombatPanelSheerForce(agent, panel, bonusTotals)

            const selectedAttributeBonusKey = resolveAttributeBonusKey(agent)
            const selectedDmgBonus = (panel.dmgBonus ?? 0) + (panel[selectedAttributeBonusKey] ?? 0)

            const simpleTargetScore = simplePanelScore(agent, panel, selectedDmgBonus)

            const result = {
                base,
                baseBreakdown,
                rawPanel: {
                    hp: rawHp,
                    atk: rawAtk,
                },
                breakdown: {
                    ...outOfCombatHpBreakdown(baseBreakdown, bonusTotals, panel, rawHp),
                    ...outOfCombatAtkBreakdown(baseBreakdown, bonusTotals, panel, rawAtk),
                    ...outOfCombatDefBreakdown(baseBreakdown, bonusTotals, panel),
                },
                bonusTotals,
                panel,
                simpleTargetScore,
                selectedDmgBonus,
                coreSkill,
                appliedEffects,
                ignoredEffects,
            }

            return options.round === false ? result : roundNumbers(result)
        },
        calculateFromSummary(statTotals = new Map(), setCounts = new Map(), options = {}) {
            const scoreOnly = options.scoreOnly === true
            const bonusTotals = scoreOnly
                ? { ...scoreOnlyBaseBonusTotalsForSetCounts(setCounts) }
                : { ...staticBonusTotals }
            for (const [stat, value] of statTotals.entries()) {
                addBonus(bonusTotals, stat, value)
            }

            const appliedEffects = scoreOnly ? null : []
            const ignoredEffects = scoreOnly ? null : []

            if (!scoreOnly) {
                for (const [setId, count] of setCounts.entries()) {
                    const set = driveDiscSets.get(setId)
                    if (!set) {
                        ignoredEffects.push(`${setId}.missing`)
                        continue
                    }

                    if (count >= 2) {
                        applyEffectSet(
                            bonusTotals,
                            set.twoPiece,
                            `${setId}.twoPiece`,
                            appliedEffects,
                            ignoredEffects
                        )
                    }
                }
            }

            appliedEffects?.unshift(...coreSkill.appliedEffects)

            const panel = createPanel()
            const rawHp = base.hp * (1 + bonusTotals.hpPct) + bonusTotals.hpFlat
            const rawAtk = base.atk * (1 + bonusTotals.atkPct) + bonusTotals.atkFlat
            panel.hp = ceilPanelStatInteger(rawHp)
            panel.atk = floorPanelStatInteger(rawAtk)
            panel.def = base.def * (1 + bonusTotals.defPct) + bonusTotals.defFlat
            panel.critRate = basePanelStats.critRate + bonusTotals.critRate
            panel.critDmg = basePanelStats.critDmg + bonusTotals.critDmg
            panel.lacerationDmg = basePanelStats.lacerationDmg + bonusTotals.lacerationDmg
            applyOutOfCombatEffectToPanel(
                panel,
                agent.combatBuffs?.corePassive,
                agent,
                appliedEffects,
                `${agent.id}.corePassive.outOfCombat`,
            )
            panel.impact = (basePanelStats.impact * (1 + bonusTotals.impactPct)) + bonusTotals.impactFlat
            panel.anomalyProficiency = basePanelStats.anomalyProficiency + bonusTotals.anomalyProficiencyFlat
            panel.anomalyMastery = calculateAnomalyMastery(
                basePanelStats.anomalyMastery,
                bonusTotals.anomalyMasteryPct,
                bonusTotals.anomalyMasteryFlat,
            )
            panel.energyRegen = basePanelStats.energyRegen * (1 + bonusTotals.energyRegenPct)
            panel.penFlat = basePanelStats.penFlat + bonusTotals.penFlat
            panel.penRatio = basePanelStats.penRatio + bonusTotals.penRatio
            for (const key of RES_IGNORE_KEYS) {
                panel[key] = bonusTotals[key]
            }
            panel.dmgBonus = basePanelStats.dmgBonus + bonusTotals.dmgBonus
            for (const element of DAMAGE_ELEMENTS) {
                const key = `${element}Dmg`
                panel[key] = bonusTotals[key]
            }
            applyOutOfCombatPanelSheerForce(agent, panel, bonusTotals)

            const selectedAttributeBonusKey = resolveAttributeBonusKey(agent)
            const selectedDmgBonus = (panel.dmgBonus ?? 0) + (panel[selectedAttributeBonusKey] ?? 0)

            const result = scoreOnly ? {
                base,
                bonusTotals,
                panel,
                selectedDmgBonus,
            } : {
                base,
                baseBreakdown,
                rawPanel: {
                    hp: rawHp,
                    atk: rawAtk,
                },
                breakdown: {
                    ...outOfCombatHpBreakdown(baseBreakdown, bonusTotals, panel, rawHp),
                    ...outOfCombatAtkBreakdown(baseBreakdown, bonusTotals, panel, rawAtk),
                    ...outOfCombatDefBreakdown(baseBreakdown, bonusTotals, panel),
                },
                bonusTotals,
                panel,
                simpleTargetScore: simplePanelScore(agent, panel, selectedDmgBonus),
                selectedDmgBonus,
                coreSkill,
                appliedEffects,
                ignoredEffects,
            }

            return options.round === false ? result : roundNumbers(result)
        },
        calculateFromIndexedSummary(statValues = [], statIds = [], setCountValues = [], setIds = [], _setIndexById = null, options = {}) {
            const scoreOnly = options.scoreOnly === true
            const bonusTotals = scoreOnly
                ? { ...scoreOnlyBaseBonusTotalsForIndexedSetCounts(setCountValues, setIds) }
                : { ...staticBonusTotals }
            addIndexedStatTotals(bonusTotals, statValues, statIds)

            const appliedEffects = scoreOnly ? null : []
            const ignoredEffects = scoreOnly ? null : []

            if (!scoreOnly) {
                const setLength = Math.min(setCountValues.length ?? 0, setIds.length ?? 0)
                for (let index = 0; index < setLength; index += 1) {
                    const count = Number(setCountValues[index] ?? 0)
                    if (count <= 0) {
                        continue
                    }
                    const setId = setIds[index]
                    const set = driveDiscSets.get(setId)
                    if (!set) {
                        ignoredEffects?.push(`${setId}.missing`)
                        continue
                    }

                    if (count >= 2) {
                        applyEffectSet(
                            bonusTotals,
                            set.twoPiece,
                            `${setId}.twoPiece`,
                            appliedEffects,
                            ignoredEffects
                        )
                    }
                }
            }

            appliedEffects?.unshift(...coreSkill.appliedEffects)

            const panel = createPanel()
            const rawHp = base.hp * (1 + bonusTotals.hpPct) + bonusTotals.hpFlat
            const rawAtk = base.atk * (1 + bonusTotals.atkPct) + bonusTotals.atkFlat
            panel.hp = ceilPanelStatInteger(rawHp)
            panel.atk = floorPanelStatInteger(rawAtk)
            panel.def = base.def * (1 + bonusTotals.defPct) + bonusTotals.defFlat
            panel.critRate = basePanelStats.critRate + bonusTotals.critRate
            panel.critDmg = basePanelStats.critDmg + bonusTotals.critDmg
            panel.lacerationDmg = basePanelStats.lacerationDmg + bonusTotals.lacerationDmg
            applyOutOfCombatEffectToPanel(
                panel,
                agent.combatBuffs?.corePassive,
                agent,
                appliedEffects,
                `${agent.id}.corePassive.outOfCombat`,
            )
            panel.impact = (basePanelStats.impact * (1 + bonusTotals.impactPct)) + bonusTotals.impactFlat
            panel.anomalyProficiency = basePanelStats.anomalyProficiency + bonusTotals.anomalyProficiencyFlat
            panel.anomalyMastery = calculateAnomalyMastery(
                basePanelStats.anomalyMastery,
                bonusTotals.anomalyMasteryPct,
                bonusTotals.anomalyMasteryFlat,
            )
            panel.energyRegen = basePanelStats.energyRegen * (1 + bonusTotals.energyRegenPct)
            panel.penFlat = basePanelStats.penFlat + bonusTotals.penFlat
            panel.penRatio = basePanelStats.penRatio + bonusTotals.penRatio
            for (const key of RES_IGNORE_KEYS) {
                panel[key] = bonusTotals[key]
            }
            panel.dmgBonus = basePanelStats.dmgBonus + bonusTotals.dmgBonus
            for (const element of DAMAGE_ELEMENTS) {
                const key = `${element}Dmg`
                panel[key] = bonusTotals[key]
            }
            applyOutOfCombatPanelSheerForce(agent, panel, bonusTotals)

            const selectedAttributeBonusKey = resolveAttributeBonusKey(agent)
            const selectedDmgBonus = (panel.dmgBonus ?? 0) + (panel[selectedAttributeBonusKey] ?? 0)

            const result = scoreOnly ? {
                base,
                bonusTotals,
                panel,
                selectedDmgBonus,
            } : {
                base,
                baseBreakdown,
                rawPanel: {
                    hp: rawHp,
                    atk: rawAtk,
                },
                breakdown: {
                    ...outOfCombatHpBreakdown(baseBreakdown, bonusTotals, panel, rawHp),
                    ...outOfCombatAtkBreakdown(baseBreakdown, bonusTotals, panel, rawAtk),
                    ...outOfCombatDefBreakdown(baseBreakdown, bonusTotals, panel),
                },
                bonusTotals,
                panel,
                simpleTargetScore: simplePanelScore(agent, panel, selectedDmgBonus),
                selectedDmgBonus,
                coreSkill,
                appliedEffects,
                ignoredEffects,
            }

            return options.round === false ? result : roundNumbers(result)
        },
    }
}

function attachGameIdIndex(target) {
    Object.defineProperty(target, "gameIdIndex", {
        value: buildGameIdIndex(target.gameIdMapping ?? null, target),
        enumerable: false,
        configurable: true,
        writable: true,
    })
    return target
}

export function normalizeCatalogPayload({
    agentsRaw = {},
    agentSkillsRaw = {},
    wEnginesRaw = {},
    driveDiscSetsRaw = {},
    combatBuffsRaw = {},
    bossesRaw = {},
    anomalyEffectsRaw = {},
    statRulesRaw = {},
    exampleRaw = {},
    yeShunguangExampleRaw = {},
    gameIdMappingRaw = null,
} = {}) {
    const legacyCombatBuffs = legacyCombatBuffBuckets(combatBuffsRaw.buffs ?? [])
    const rawFieldBuffs = [
        ...(combatBuffsRaw.fieldBuffs ?? []),
        ...legacyCombatBuffs.fieldBuffs,
    ]
    const rawBossBuffs = [
        ...(combatBuffsRaw.bossBuffs ?? []),
        ...legacyCombatBuffs.bossBuffs,
    ]
    const rawSystemBuffs = [
        ...(combatBuffsRaw.systemBuffs ?? []),
        ...legacyCombatBuffs.systemBuffs,
    ]
    const teammateCombatBuffs = flattenTeammateCombatBuffs(combatBuffsRaw.teammates ?? [])
    const fieldCombatBuffs = flattenFieldCombatBuffs(rawFieldBuffs)
    const archivedBossCombatBuffs = flattenBossCatalog(bossesRaw.bosses ?? [])
    const allBossCombatBuffs = [...rawBossBuffs, ...archivedBossCombatBuffs]
    const bossCombatBuffs = flattenBossCombatBuffs(allBossCombatBuffs)
    const anomalyCatalog = normalizeAnomalyCatalogPayload(anomalyEffectsRaw)
    const catalog = {
        defaultAgentId: typeof agentsRaw.defaultAgentId === "string" ? agentsRaw.defaultAgentId.trim() || null : null,
        agents: agentsRaw.agents ?? [],
        agentSkills: agentSkillsRaw.agentSkills ?? [],
        wEngines: (wEnginesRaw.wEngines ?? []).map(migrateLegacyBloodMarrowWEngine),
        driveDiscSets: driveDiscSetsRaw.sets ?? [],
        anomalyEffects: anomalyCatalog.anomalyEffects,
        turbulenceEffects: anomalyCatalog.turbulenceEffects,
        turbulenceMultipliers: anomalyCatalog.turbulenceMultipliers,
        disorderEffects: anomalyCatalog.disorderEffects,
        anomalySettlementEffects: anomalyCatalog.anomalySettlementEffects,
        combatBuffs: [
            ...teammateCombatBuffs,
            ...fieldCombatBuffs,
            ...bossCombatBuffs,
            ...rawSystemBuffs,
        ],
        teammateCombatBuffGroups: visibleTeammateCombatBuffGroups(combatBuffsRaw.teammates ?? []),
        bosses: bossesRaw.bosses ?? [],
        teammateCombatBuffs,
        fieldCombatBuffs: rawFieldBuffs,
        bossCombatBuffs: allBossCombatBuffs,
        systemCombatBuffs: rawSystemBuffs,
        statRules: statRulesRaw,
        example: exampleRaw,
        examples: {
            outOfCombat: exampleRaw,
            yeShunguang: yeShunguangExampleRaw,
        },
    }

    const gameIdMapping = gameIdMappingRaw
        ? compactGameIdMapping(gameIdMappingRaw, { catalog })
        : null
    if (gameIdMapping) {
        catalog.gameIdMapping = gameIdMapping
    }

    const maps = buildMaps(catalog)
    validateCatalogModeling(catalog)
    return attachGameIdIndex({
        ...catalog,
        ...visibleCatalogCollections(catalog),
        ...maps,
    })
}

const DERIVED_CATALOG_WIRE_KEYS = new Set([
    "displayAgents",
    "displayWEngines",
    "displayDriveDiscSets",
    "displayCombatBuffs",
    "displayTeammateCombatBuffGroups",
    "displayTeammateCombatBuffs",
    "displayFieldCombatBuffs",
    "displayBossCombatBuffs",
    "displaySystemCombatBuffs",
    "agentsMap",
    "wEnginesMap",
    "driveDiscSetsMap",
    "combatBuffsMap",
    "agentSkillsMap",
    "agentSkillsByAgentMap",
    "anomalyEffectsMap",
    "turbulenceEffectsMap",
    "disorderEffectsMap",
    "anomalySettlementEffectsMap",
])

export function toWireCatalog(catalog = {}) {
    const wire = {}
    for (const [key, value] of Object.entries(catalog ?? {})) {
        if (DERIVED_CATALOG_WIRE_KEYS.has(key) || value instanceof Map) {
            continue
        }
        wire[key] = value
    }
    return wire
}

export function normalizeCatalog(catalog = {}) {
    const migratedWEngines = (catalog.wEngines ?? []).map(migrateLegacyBloodMarrowWEngine)
    catalog = { ...catalog, wEngines: migratedWEngines }
    const maps = buildMaps(catalog)
    validateCatalogModeling(catalog)
    return attachGameIdIndex({
        ...catalog,
        ...visibleCatalogCollections(catalog),
        ...maps,
    })
}

export function buildMeta(catalog) {
    const agents = (catalog.agents ?? []).map(agent => ({
        id: agent.id,
        name: agent.name,
        rarity: agent.rarity,
        attribute: agent.attribute,
        damageElement: agent.damageElement,
        specialty: agent.specialty,
        faction: agent.faction,
        images: agent.images,
        coreSkill: agent.coreSkill,
        potentialVision: agent.potentialVision ?? null,
        anomalyReleaseProfiles: agent.anomalyReleaseProfiles ?? [],
        sharpProfile: agent.sharpProfile ?? null,
        combatBuffs: agent.combatBuffs ?? {},
        cinemaDescriptions: agent.cinemaDescriptions ?? [],
        preferredDriveDiscs: agent.preferredDriveDiscs ?? null,
        defaultTeammates: agent.defaultTeammates ?? [],
        importantSubStats: agent.importantSubStats ?? [],
        importantPanelStats: agent.importantPanelStats ?? [],
        skillGroups: agent.skillGroups ?? [],
        defaultCalculationConfig: agent.defaultCalculationConfig ?? null,
    }))
    const visibleAgentIds = new Set(
        (catalog.displayAgents ?? (catalog.agents ?? []).filter(catalogItemVisible))
            .map(agent => agent.id),
    )
    const agentSkills = (catalog.agentSkills ?? []).map(item => ({
        id: item.id,
        agentId: item.agentId,
        name: item.name,
        categories: item.categories ?? [],
        sources: item.sources ?? [],
        verification: item.verification ?? null,
    }))
    const wEngines = (catalog.wEngines ?? []).map(item => ({
        id: item.id,
        name: item.name,
        rarity: item.rarity,
        specialty: item.specialty,
        attribute: item.attribute,
        level60: item.level60,
        modification: item.modification ?? { minLevel: 1, maxLevel: 5, defaultLevel: 1 },
        effect: item.effect ?? null,
        passive: wEngineEffectSelfBuff(item),
        selfBuff: wEngineEffectSelfBuff(item),
        teamBuff: wEngineEffectTeamBuff(item),
        relatedAgentId: item.relatedAgentId,
        legacyIds: item.legacyIds ?? [],
        images: item.images,
    }))
    const visibleWEngineIds = new Set(
        (catalog.displayWEngines ?? (catalog.wEngines ?? []).filter(catalogItemVisible))
            .map(item => item.id),
    )
    const driveDiscSets = (catalog.driveDiscSets ?? []).map(item => ({
        id: item.id,
        name: item.name,
        images: item.images,
        twoPiece: item.twoPiece,
        fourPiece: item.fourPiece,
    }))
    const visibleDriveDiscSetIds = new Set(
        (catalog.displayDriveDiscSets ?? (catalog.driveDiscSets ?? []).filter(catalogItemVisible))
            .map(item => item.id),
    )

    const displayAgents = agents.filter(agent => visibleAgentIds.has(agent.id))

    return {
        bosses: (catalog.bosses ?? []).filter(catalogItemVisible),
        defaultAgentId: resolveDefaultAgentId(catalog.defaultAgentId, displayAgents),
        agents,
        displayAgents,
        agentSkills,
        displayAgentSkills: agentSkills.filter(item => visibleAgentIds.has(item.agentId ?? item.id)),
        wEngines,
        displayWEngines: wEngines.filter(item => visibleWEngineIds.has(item.id)),
        driveDiscSets,
        displayDriveDiscSets: driveDiscSets.filter(item => visibleDriveDiscSetIds.has(item.id)),
        combatBuffs: (catalog.combatBuffs ?? [])
            .filter(item => !item.hidden)
            .map(item => ({
                id: item.id,
                sourceType: item.sourceType,
                sourceCategory: item.sourceCategory,
                sourceKind: item.sourceKind,
                ownerId: item.ownerId,
                ownerName: item.ownerName,
                teammateId: item.teammateId,
                teammateName: item.teammateName,
                teammateImages: item.teammateImages ?? null,
                runtimeParameters: item.runtimeParameters ?? [],
                source: item.source,
                sourceLabel: item.sourceLabel,
                sourcePeriod: item.sourcePeriod,
                period: item.period ?? null,
                bossName: item.bossName,
                bossSource: item.bossSource,
                name: item.name,
                description: item.description,
                conditionLabel: item.conditionLabel,
                stats: item.stats ?? [],
                effects: item.effects ?? null,
                buffModifiers: item.buffModifiers ?? null,
                coverage: item.coverage ?? null,
            })),
        teammateCombatBuffGroups: (catalog.displayTeammateCombatBuffGroups ?? catalog.teammateCombatBuffGroups ?? []).map(teammate => ({
            id: teammate.id,
            name: teammate.name,
            attribute: teammate.attribute,
            specialty: teammate.specialty,
            images: teammate.images ?? null,
            buffs: (teammate.buffs ?? []).map(buff => {
                const normalizedBuff = normalizeTeammateCombatBuffForGroup(teammate, buff)
                return {
                    id: buff.id,
                    sourceType: normalizedBuff.sourceType,
                    sourceCategory: normalizedBuff.sourceCategory,
                    sourceKind: normalizedBuff.sourceKind,
                    ownerId: normalizedBuff.ownerId,
                    ownerName: normalizedBuff.ownerName,
                    teammateId: normalizedBuff.teammateId,
                    teammateName: normalizedBuff.teammateName,
                    teammateImages: normalizedBuff.teammateImages,
                    runtimeParameters: normalizedBuff.runtimeParameters,
                    source: normalizedBuff.source,
                    sourceLabel: normalizedBuff.sourceLabel,
                    name: normalizedBuff.name,
                    description: normalizedBuff.description,
                    conditionLabel: normalizedBuff.conditionLabel,
                    stats: normalizedBuff.stats ?? [],
                    effects: normalizedBuff.effects ?? null,
                    buffModifiers: normalizedBuff.buffModifiers ?? null,
                    coverage: normalizedBuff.coverage ?? null,
                }
            }),
        })),
        fieldCombatBuffs: flattenFieldCombatBuffs(catalog.displayFieldCombatBuffs ?? catalog.fieldCombatBuffs ?? [])
            .filter(item => !item.hidden)
            .map(item => ({
                id: item.id,
                sourceType: item.sourceType,
                sourceCategory: item.sourceCategory,
                sourceKind: item.sourceKind,
                source: item.source,
                sourceLabel: item.sourceLabel,
                sourcePeriod: item.sourcePeriod,
                period: item.period ?? null,
                name: item.name,
                description: item.description,
                conditionLabel: item.conditionLabel,
                stats: item.stats ?? [],
                effects: item.effects ?? null,
                buffModifiers: item.buffModifiers ?? null,
                coverage: item.coverage ?? null,
            })),
        bossCombatBuffs: flattenBossCombatBuffs(catalog.displayBossCombatBuffs ?? catalog.bossCombatBuffs ?? [])
            .filter(item => !item.hidden)
            .map(item => ({
                id: item.id,
                sourceType: item.sourceType,
                sourceCategory: item.sourceCategory,
                sourceKind: item.sourceKind,
                bossName: item.bossName,
                bossId: item.bossId,
                aliases: item.aliases ?? [],
                images: item.images ?? null,
                target: item.target ?? null,
                bossSource: item.bossSource,
                sourceLabel: item.sourceLabel,
                sourcePeriod: item.sourcePeriod,
                name: item.name,
                description: item.description,
                conditionLabel: item.conditionLabel,
                stats: item.stats ?? [],
                effects: item.effects ?? null,
                buffModifiers: item.buffModifiers ?? null,
                coverage: item.coverage ?? null,
                appearances: item.appearances ?? [],
                enemyIntel: item.enemyIntel ?? null,
                recommendedSpecialties: item.recommendedSpecialties ?? [],
                playerBuffs: item.playerBuffs ?? [],
                playerDebuffs: item.playerDebuffs ?? [],
                sources: item.sources ?? [],
            })),
        statRules: catalog.statRules,
        damageTargetPresets: DAMAGE_TARGET_PRESETS,
        anomalySettlementEffects: catalog.anomalySettlementEffects ?? [
            ...(catalog.anomalyEffects ?? []),
            ...(catalog.turbulenceEffects ?? []),
            ...(catalog.disorderEffects ?? []),
        ],
        anomalyEffects: catalog.anomalyEffects ?? [],
        turbulenceEffects: catalog.turbulenceEffects ?? [],
        turbulenceMultipliers: catalog.turbulenceMultipliers ?? [],
        disorderEffects: catalog.disorderEffects ?? [],
    }
}

export function calculateOutOfCombatPanel(catalog, input) {
    const agent = catalog.agentsMap?.get(input.agentId) ?? catalog.agents.find(item => item.id === input.agentId)
    if (!agent) {
        throw new Error(`Unknown agent: ${input.agentId}`)
    }

    const rawWEngine = catalog.wEnginesMap?.get(input.wEngineId) ?? catalog.wEngines.find(item => item.id === input.wEngineId)
    if (!rawWEngine) {
        throw new Error(`Unknown W-Engine: ${input.wEngineId}`)
    }
    const wEngine = materializeWEngineForModificationLevel(rawWEngine, input.wEngineModificationLevel)

    const driveDiscSets = catalog.driveDiscSetsMap ?? new Map(catalog.driveDiscSets.map(item => [item.id, item]))
    const driveDiscs = Array.isArray(input.driveDiscs) ? input.driveDiscs : []

    return calculatePanel({ agent, wEngine, driveDiscs, driveDiscSets, coreSkillLevel: input.coreSkillLevel })
}

export function createInCombatPanelCalculator(catalog, input, calculatorOptions = {}) {
    const agent = catalog.agentsMap?.get(input.agentId) ?? catalog.agents.find(item => item.id === input.agentId)
    if (!agent) {
        throw new Error(`Unknown agent: ${input.agentId}`)
    }

    const rawWEngine = catalog.wEnginesMap?.get(input.wEngineId) ?? catalog.wEngines.find(item => item.id === input.wEngineId)
    if (!rawWEngine) {
        throw new Error(`Unknown W-Engine: ${input.wEngineId}`)
    }
    const wEngine = materializeWEngineForModificationLevel(rawWEngine, input.wEngineModificationLevel)

    const driveDiscSets = catalog.driveDiscSetsMap ?? new Map(catalog.driveDiscSets.map(item => [item.id, item]))
    const combatInput = input.combatBuffs ?? input.combat ?? {}
    const activeBuffIds = new Set(
        (Array.isArray(combatInput.activeBuffIds) ? combatInput.activeBuffIds : [])
            .map(id => normalizeWEngineBuffKey(catalog, id)),
    )
    const teammateDriveDiscSetIds = Array.isArray(combatInput.teammateDriveDiscSetIds)
        ? combatInput.teammateDriveDiscSetIds
        : []
    const manualStats = Array.isArray(combatInput.manualStats) ? combatInput.manualStats : []
    const manualEffects = Array.isArray(combatInput.manualEffects) ? combatInput.manualEffects : []
    const rawRuntimeInputs = normalizeWEngineKeyedRecord(catalog, combatInput.runtimeInputs)
    const wEngineTeamModificationLevels = wEngineTeamModificationLevelMap(catalog, combatInput)
    const outOfCombatCalculator = createPreparedOutOfCombatPanelCalculator({
        agent,
        wEngine,
        driveDiscSets,
        coreSkillLevel: input.coreSkillLevel,
    })
    const activeCatalogBuffs = activeCatalogBuffsForInput(catalog, activeBuffIds, combatInput)
    const potentialLevel = normalizePotentialLevel(agent, input.potentialLevel)
    const allAgentBuffEntries = agentCombatBuffEntries(agent, input.coreSkillLevel, potentialLevel)
    const runtimeInputs = synchronizeSharedStackGroupRuntimeInputs(allAgentBuffEntries, rawRuntimeInputs, { activeBuffIds })
    const activeAgentBuffs = allAgentBuffEntries
        .filter(entry => activeBuffIds.has(entry.id))
    const currentWEngineRequirement = wEngineEffectData(wEngine)?.requirement?.specialty ?? wEngine.specialty
    const activeCurrentWEngineEntries = wEngineCombatBuffEntries(wEngine).filter(entry => activeBuffIds.has(entry.key))
    const appliedCurrentWEngineKeys = new Set(activeCurrentWEngineEntries.map(entry => entry.key))
    // External team W-Engine Buffs represent another wearer that has already met its specialty/trigger requirements.
    const activeTeamWEngineEntries = (catalog.wEngines ?? [])
        .map(sourceWEngine => materializedTeamWEngineEntry(sourceWEngine, wEngineTeamModificationLevels))
        .filter(entry => activeBuffIds.has(entry.key) && !appliedCurrentWEngineKeys.has(entry.key))
    const activeDriveDisc4pcIds = [...activeBuffIds].filter(activeId => String(activeId).startsWith("driveDisc4pc:"))
    const initialSetCounts = calculatorOptions?.initialSetCounts instanceof Map
        ? calculatorOptions.initialSetCounts
        : new Map()
    const initialSkillBuffModifiers = collectActiveBuffModifiers({
        activeCatalogBuffs,
        activeAgentBuffs,
        activeCurrentWEngineEntries,
        activeTeamWEngineEntries,
        activeDriveDisc4pcIds,
        teammateDriveDiscSetIds,
        driveDiscSets,
        setCounts: initialSetCounts,
        currentWEngineRequirement,
        agent,
    })
    const damageRequest = normalizeDamageRequest(input.damage, agent, catalog, {
        coreSkillLevel: input.coreSkillLevel,
        cinemaLevel: input.cinemaLevel,
        potentialLevel,
        buffModifiers: initialSkillBuffModifiers,
    })
    const emberActiveCinemaLevels = resolveEmberActiveCinemaLevels(agent, input.cinemaLevel, combatInput)
    const emberPlan = planEmberSettlement(damageRequest.events, agent.sharpProfile?.ember, input.cinemaLevel, {
        activeCinemaLevels: emberActiveCinemaLevels,
    })
    const normalizedDamageInput = emberScoreRequest(damageRequest, emberPlan)
    const compiledDamageTarget = compileDamageScoreTarget(normalizedDamageInput, agent)
    const hasMasteryToProficiencyConversion = activeAgentBuffs.some(entry =>
        effectRules(entry.buff).some(rule => rule?.stat === "anomalyProficiencyPerMasteryAbove140")
    )
    const hasInitialMasteryToAnomalyCritConversion = activeAgentBuffs.some(entry =>
        effectRules(entry.buff).some(rule => rule?.stat === "anomalyCritRatePerInitialMasteryAbove100")
    )
    const activeOutOfCombatRequirementStats = new Set()
    let hasNonMonotonicOutOfCombatRequirement = false
    const isNegativeRuleOutput = rule => {
        const rawVal = Number(rule?.value ?? rule?.valuePerStack ?? 0)
        const rawRatio = Number(rule?.ratio ?? rule?.ratioPct ?? 0)
        return (Number.isFinite(rawVal) && rawVal < 0) || (Number.isFinite(rawRatio) && rawRatio < 0)
    }
    const collectOutOfCombatRequirementStats = effect => {
        for (const rule of effectRules(effect)) {
            const requirement = outOfCombatStatRequirement(rule?.requirement)
            if (requirement) {
                activeOutOfCombatRequirementStats.add(requirement.stat)
                if (requirement.max !== null || isNegativeRuleOutput(rule)) {
                    hasNonMonotonicOutOfCombatRequirement = true
                }
            }
        }
    }
    for (const buff of activeCatalogBuffs) collectOutOfCombatRequirementStats(buff)
    for (const entry of activeAgentBuffs) collectOutOfCombatRequirementStats(entry.buff)
    for (const entry of activeCurrentWEngineEntries) collectOutOfCombatRequirementStats(entry.effect)
    for (const entry of activeTeamWEngineEntries) collectOutOfCombatRequirementStats(entry.teamBuff)
    for (const activeId of activeDriveDisc4pcIds) {
        const rawKey = String(activeId).slice("driveDisc4pc:".length)
        const [setId, part = "self"] = rawKey.split(".")
        const set = driveDiscSets.get(setId)
        const effect = part === "team"
            ? driveDiscFourPieceTeamBuff(set)
            : driveDiscFourPieceSelfBuff(set)
        collectOutOfCombatRequirementStats(effect)
    }

    const activeManualEntries = manualStats
        .map((item, index) => {
            const value = Number(item?.value ?? 0)
            if (!item?.stat || !Number.isFinite(value) || value === 0) {
                return null
            }
            const ruleId = String(item.ruleId ?? item.id ?? `manual-stat-${index + 1}`)
            const runtimeInput = item.runtimeInput
                ?? (item.buffId ? runtimeInputs[item.buffId] : undefined)
                ?? (item.id ? runtimeInputs[item.id] : undefined)
                ?? {}
            const rule = {
                id: ruleId,
                type: "fixed",
                stat: item.stat,
                value,
                mode: item.mode ?? "flat",
                basis: item.basis ?? null,
                target: { kind: "default" },
                label: null,
                ...(item.coverage ? { coverage: item.coverage } : {}),
            }

            return {
                key: item.id ? `manual:${item.id}` : `manual:${index + 1}`,
                name: {
                    zhCN: item.label ?? "手动修正",
                    en: item.label ?? "Manual Correction",
                },
                runtimeInput,
                effect: {
                    scope: "inCombat",
                    condition: null,
                    effects: [rule],
                },
            }
        })
        .filter(Boolean)
    const activeManualEffectEntries = manualEffects
        .map((item, index) => {
            const effects = Array.isArray(item?.effects) ? item.effects : []
            if (!effects.length) {
                return null
            }
            const runtimeInput = item.runtimeInput
                ?? (item.buffId ? runtimeInputs[item.buffId] : undefined)
                ?? (item.id ? runtimeInputs[item.id] : undefined)
                ?? {}
            return {
                key: item.id ? `manualEffect:${item.id}` : `manualEffect:${index + 1}`,
                name: {
                    zhCN: item.label ?? item.name ?? "手动修正",
                    en: item.label ?? item.name ?? "Manual Correction",
                },
                runtimeInput,
                effect: {
                    scope: "inCombat",
                    condition: null,
                    ...(item.coverage ? { coverage: item.coverage } : {}),
                    effects,
                },
            }
        })
        .filter(Boolean)

    function hasActiveNegativeManualEffect() {
        const manualEntries = [...activeManualEntries, ...activeManualEffectEntries]
        for (const entry of manualEntries) {
            for (const rule of effectRules(entry.effect)) {
                if (!effectRuleEnabled(rule, entry.runtimeInput)) {
                    continue
                }
                const coverage = coverageFromRuntime(rule, entry.effect, entry.runtimeInput)
                if (!Number.isFinite(coverage) || coverage <= 0) {
                    continue
                }
                const type = rule?.type ?? "fixed"
                if (type === "stacked") {
                    const maxStacks = Math.max(0, Number(rule.maxStacks ?? 1))
                    const runtime = effectRuntimeFor(rule, entry.runtimeInput)
                    const stacks = clampNumber(runtime.stacks ?? rule.defaultStacks ?? maxStacks, 0, maxStacks)
                    const valuePerStack = Number(rule.valuePerStack ?? rule.value ?? 0)
                    const activeValue = rule.activationStacks !== undefined && rule.activationStacks !== null && rule.activationStacks !== ""
                        ? (stacks >= Number(rule.activationStacks) ? Number(rule.value ?? valuePerStack * stacks) : 0)
                        : valuePerStack * stacks
                    if (Number.isFinite(activeValue) && activeValue * coverage < 0) {
                        return true
                    }
                    continue
                }
                if (type === "derived" || type === "formula") {
                    if (isNegativeRuleOutput(rule)) {
                        return true
                    }
                    continue
                }
                const effectiveValue = Number(rule?.value ?? 0) * coverage
                if (Number.isFinite(effectiveValue) && effectiveValue < 0) {
                    return true
                }
            }
        }
        return false
    }

    function optimizerStatMetadata({ minimums = {} } = {}) {
        const panelStats = new Set()
        let hasManualOutOfCombatRequirement = false
        let hasManualNonMonotonicRequirement = false
        for (const entry of activeManualEffectEntries) {
            for (const rule of effectRules(entry.effect)) {
                const requirement = outOfCombatStatRequirement(rule?.requirement)
                if (requirement) {
                    hasManualOutOfCombatRequirement = true
                    panelStats.add(requirement.stat)
                    if (requirement.max !== null || isNegativeRuleOutput(rule)) {
                        hasManualNonMonotonicRequirement = true
                    }
                }
            }
        }
        for (const event of compiledDamageTarget.events ?? []) {
            if (event.isLuminescence) {
                panelStats.add("atk")
                panelStats.add("anomalyProficiency")
                continue
            }
            const damageElement = String(event.damageElement ?? "physical")
            panelStats.add("dmgBonus")
            if (DAMAGE_ELEMENTS.includes(damageElement)) {
                panelStats.add(`${damageElement}Dmg`)
                panelStats.add(`${damageElement}ResIgnore`)
            }

            const usesAnomalyFormula = !["direct", "sheer", "sharp"].includes(event.kind)
            if (event.kind === "sheer") {
                if (compiledDamageTarget.isRuptureAgent) {
                    panelStats.add("sheerForce")
                }
            } else if (event.kind === "sharp") {
                panelStats.add("def")
                for (const stat of sharpStatDependencies(event.event, { agent })) {
                    panelStats.add(stat)
                }
                panelStats.add("penFlat")
                panelStats.add("penRatio")
            } else {
                if (event.kind === "direct" && event.damageBasis === "anomalyProficiency") {
                    panelStats.add("anomalyProficiency")
                } else {
                    panelStats.add("atk")
                }
                panelStats.add("penFlat")
                panelStats.add("penRatio")
            }

            if (!usesAnomalyFormula) {
                if (event.kind !== "sharp" && event.critMode !== "nonCrit") {
                    panelStats.add("critDmg")
                }
                if (event.kind !== "sharp" && event.critMode !== "crit" && event.critMode !== "nonCrit") {
                    panelStats.add("critRate")
                }
            } else {
                panelStats.add("anomalyProficiency")
                if (event.isRelease) {
                    for (const stat of releaseFormulaStatDependencies(event.releaseProfile)) {
                        panelStats.add(stat)
                    }
                }
            }
        }
        const dynamicFormulaEffects = [
            ...activeCatalogBuffs.map(effect => ({
                effect,
                sourceType: effect?.sourceType ?? "manual",
            })),
            ...activeAgentBuffs.map(entry => ({ effect: entry.buff, sourceType: "self" })),
            ...activeCurrentWEngineEntries.map(entry => ({ effect: entry.effect, sourceType: entry.sourceType })),
            ...activeTeamWEngineEntries.map(entry => ({ effect: entry.teamBuff, sourceType: "wEngineTeam" })),
            ...activeDriveDisc4pcIds.map(activeId => {
                const rawKey = String(activeId).slice("driveDisc4pc:".length)
                const [setId, part = "self"] = rawKey.split(".")
                const set = driveDiscSets.get(setId)
                return {
                    effect: part === "team"
                        ? driveDiscFourPieceTeamBuff(set)
                        : driveDiscFourPieceSelfBuff(set),
                    sourceType: part === "team" ? "driveDisc4pcTeam" : "driveDisc4pc",
                }
            }),
            ...activeManualEffectEntries.map(entry => ({ effect: entry.effect, sourceType: "manual" })),
        ]
        let hasDynamicCombatFormula = false
        let hasUnprovenDynamicFormula = false
        for (const { effect, sourceType } of dynamicFormulaEffects) {
            for (const rule of effectRules(effect)) {
                if (effectRuleScope(rule, effect) !== "inCombat") {
                    continue
                }
                if (rule?.type === "derived" && rule?.source?.kind === "outOfCombatStat") {
                    if (rule.source?.stat) panelStats.add(rule.source.stat)
                    if (isNegativeRuleOutput(rule)) {
                        hasUnprovenDynamicFormula = true
                    }
                    continue
                }
                if (isOutOfCombatFormulaRule(rule)) {
                    hasDynamicCombatFormula = true
                    if (rule.source?.stat) panelStats.add(rule.source.stat)
                    const proven = isInitialMasteryAnomalyCritRule(rule)
                        ? Boolean(compileInitialMasteryAnomalyCritFormula(rule))
                        : isInitialMasteryReleaseDamageRule(rule)
                            ? Boolean(compileInitialMasteryReleaseDamageFormula(rule))
                            : Boolean(compileMonotonicOutOfCombatFormula(rule))
                    if (!proven) hasUnprovenDynamicFormula = true
                    continue
                }
                if (!isAllowedInCombatFormulaSourceType(sourceType) || !isInCombatFormulaRule(rule)) continue
                hasDynamicCombatFormula = true
                if (isAllowedInCombatFormulaSourceStat(rule.source?.stat)) {
                    panelStats.add(rule.source.stat)
                }
                if (!compileMonotonicInCombatFormula(rule)) {
                    hasUnprovenDynamicFormula = true
                }
            }
        }
        if (hasMasteryToProficiencyConversion && panelStats.has("anomalyProficiency")) {
            panelStats.add("anomalyMastery")
        }
        if (hasInitialMasteryToAnomalyCritConversion
            && (compiledDamageTarget.events ?? []).some(event => event.isRelease)) {
            panelStats.add("anomalyMastery")
        }
        for (const stat of activeOutOfCombatRequirementStats) {
            panelStats.add(stat)
        }
        for (const [stat, value] of Object.entries(minimums ?? {})) {
            if (value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value))) {
                panelStats.add(stat)
            }
        }

        const relevantStatIds = new Set()
        for (const panelStat of panelStats) {
            for (const stat of OPTIMIZER_INPUT_STATS_BY_PANEL_STAT[panelStat] ?? [panelStat]) {
                relevantStatIds.add(stat)
            }
        }
        const hasReleaseFormula = (compiledDamageTarget.events ?? []).some(event => event.isRelease)
        const hasNonMonotonicRequirement = hasNonMonotonicOutOfCombatRequirement || hasManualNonMonotonicRequirement
        const hasNegativeManual = hasActiveNegativeManualEffect()
        return {
            strictMonotonic: !hasReleaseFormula
                && activeOutOfCombatRequirementStats.size === 0
                && !hasManualOutOfCombatRequirement
                && !hasDynamicCombatFormula
                && !hasNegativeManual,
            safeForSuperBound: !hasNonMonotonicRequirement
                && !hasUnprovenDynamicFormula
                && !hasNegativeManual,
            requiresReleaseIntervalBound: hasReleaseFormula,
            panelStatIds: [...panelStats].sort(),
            relevantStatIds: [...relevantStatIds].sort(),
        }
    }

    function compileDensePanelScoreTarget({ statIds = [], setIds = [], setIndexById = null, candidateStatIndexes = [] } = {}) {
        if (typeof outOfCombatCalculator.compileDenseOutOfCombatTarget !== "function") {
            return null
        }
        if ((compiledDamageTarget.events ?? []).some(event => event.isRelease
            && String(event.anomalySource?.actorRef?.agentId ?? agent.id) !== String(agent.id))) {
            return null
        }

        for (const activeId of activeDriveDisc4pcIds) {
            const rawKey = String(activeId).slice("driveDisc4pc:".length)
            const [setId, part = "self"] = rawKey.split(".")
            const set = driveDiscSets.get(setId)
            const effect = part === "team"
                ? driveDiscFourPieceTeamBuff(set)
                : driveDiscFourPieceSelfBuff(set)
            if (effectBuffModifiers(effect).length) {
                return null
            }
        }
        const denseBuffModifiers = collectActiveBuffModifiers({
            activeCatalogBuffs,
            activeAgentBuffs,
            activeCurrentWEngineEntries,
            activeTeamWEngineEntries,
            activeDriveDisc4pcIds: [],
            teammateDriveDiscSetIds,
            driveDiscSets,
            setCounts: new Map(),
            currentWEngineRequirement,
            agent,
        })
        const entries = []
        const pushEntry = options => {
            const effect = options?.effect
            if (!effect) {
                return true
            }
            const entry = compileDenseCombatEffectEntry({
                ...options,
                buffModifiers: denseBuffModifiers,
                agent,
            })
            if (entry?.unsupported) return false
            if (entry) {
                entries.push(entry)
            }
            return true
        }

        for (const buff of activeCatalogBuffs) {
            if (!pushEntry({
                effect: buff,
                key: buff.id,
                sourceType: buff.sourceType ?? "manual",
                runtimeInput: combatBuffRuntimeInput(buff, runtimeInputs),
            })) {
                return null
            }
        }

        for (const entry of activeAgentBuffs) {
            if (!pushEntry({
                effect: entry.buff,
                key: entry.id,
                sourceType: "self",
                runtimeInput: runtimeInputs[entry.id],
            })) {
                return null
            }
        }

        for (const entry of activeCurrentWEngineEntries) {
            if (entry.requiresCurrentWearer && currentWEngineRequirement && currentWEngineRequirement !== agent.specialty) {
                continue
            }
            if (!pushEntry({
                effect: entry.effect,
                key: entry.key,
                sourceType: entry.sourceType,
                runtimeInput: runtimeInputs[entry.key],
            })) {
                return null
            }
        }

        for (const entry of activeTeamWEngineEntries) {
            if (!pushEntry({
                effect: entry.teamBuff,
                key: entry.key,
                sourceType: "wEngineTeam",
                runtimeInput: runtimeInputs[entry.key],
            })) {
                return null
            }
        }

        for (let setIndex = 0; setIndex < setIds.length; setIndex += 1) {
            const setId = setIds[setIndex]
            const set = driveDiscSets.get(setId)
            const effect = driveDiscTwoPieceCombatBuff(set)
            if (!effect) continue
            if (!pushEntry({
                effect,
                key: driveDisc2pcKey(setId),
                sourceType: "driveDisc2pc",
                setIndex,
                minSetCount: 2,
            })) {
                return null
            }
        }

        for (const activeId of activeDriveDisc4pcIds) {
            const rawKey = String(activeId).slice("driveDisc4pc:".length)
            const [setId, part = "self"] = rawKey.split(".")
            const set = driveDiscSets.get(setId)
            if (!set) {
                continue
            }
            const effect = part === "team"
                ? driveDiscFourPieceTeamBuff(set)
                : driveDiscFourPieceSelfBuff(set)
            if (!driveDiscWearerRequirementMatches(effect, agent)) {
                continue
            }
            const setIndex = setIndexById?.get?.(setId) ?? setIds.indexOf(setId)
            if (setIndex < 0) {
                continue
            }
            if (!pushEntry({
                effect,
                key: activeId,
                sourceType: part === "team" ? "driveDisc4pcTeam" : "driveDisc4pc",
                runtimeInput: runtimeInputs[activeId],
                setIndex,
                minSetCount: 4,
            })) {
                return null
            }
        }

        for (let index = 0; index < teammateDriveDiscSetIds.length; index += 1) {
            const setId = teammateDriveDiscSetIds[index]
            if (!setId) {
                continue
            }
            const key = `teammateDriveDisc4pc:${index + 1}:${setId}`
            const set = driveDiscSets.get(setId)
            if (!set) {
                continue
            }
            const teamBuff = driveDiscFourPieceTeamBuff(set)
            if (!pushEntry({
                effect: teamBuff,
                key,
                sourceType: "driveDisc4pcTeam",
                runtimeInput: runtimeInputs[key] ?? runtimeInputs[`teammateDriveDisc4pc:${setId}`],
            })) {
                return null
            }
        }

        for (const entry of activeManualEntries) {
            if (!pushEntry({
                effect: entry.effect,
                key: entry.key,
                sourceType: "manual",
                runtimeInput: entry.runtimeInput,
            })) {
                return null
            }
        }

        for (const entry of activeManualEffectEntries) {
            if (!pushEntry({
                effect: entry.effect,
                key: entry.key,
                sourceType: "manual",
                runtimeInput: entry.runtimeInput,
            })) {
                return null
            }
        }

        const denseOutOfCombat = outOfCombatCalculator.compileDenseOutOfCombatTarget(statIds, setIds, candidateStatIndexes)
        const combatValues = new Float64Array(COMBAT_BONUS_KEYS.length)
        const panelValues = new Float64Array(OUTPUT_PANEL_KEYS.length)
        const panel = createPanel()
        const result = {
            panel,
            outOfCombatPanelValues: null,
            selectedDmgBonus: 0,
            finalDamage: 0,
            minPanelPass: true,
            requiredPanel: null,
        }
        const scalarResult = {
            panelValues,
            outOfCombatPanelValues: null,
            selectedDmgBonus: 0,
            finalDamage: 0,
        }
        const activeEntryFlags = new Uint8Array(entries.length)
        const activeExclusiveGroups = new Set()
        const allEntryIndexes = entries.map((_, index) => index)
        const eventModifierEntries = compileDenseDamageModifierEntries(entries, compiledDamageTarget.events)
        const dynamicFormulaEntries = entries.flatMap((entry, entryIndex) =>
            (entry.dynamicFormulas ?? []).map(dynamicFormula => ({
                ...dynamicFormula,
                entryIndex,
            })),
        )
        const initialFormulaEntries = entries.flatMap((entry, entryIndex) =>
            (entry.outOfCombatFormulas ?? []).map(formula => ({ ...formula, entryIndex })),
        )
        const initialEventFormulaEntries = entries.flatMap((entry, entryIndex) =>
            (entry.outOfCombatEventFormulas ?? []).map(formula => ({ ...formula, entryIndex })),
        )
        function initialFormulaBonus(formulas, stat, readOutPanelValue) {
            let value = 0
            for (let index = 0; index < formulas.length; index += 1) {
                const formula = formulas[index]
                if (formula.stat === stat) {
                    value += formula.evaluate(readOutPanelValue(formula.sourceStat))
                }
            }
            return value
        }
        const modifierSums = new Float64Array(DAMAGE_MODIFIER_SUM_KEYS.length)
        const selectedAttributeBonusKey = resolveAttributeBonusKey(agent)
        const isRupture = isRuptureAgent(agent)

        function scoreDense(
            statValues = [],
            setCountValues = [],
            includePanel = true,
            fixedOutOfCombatTarget = null,
            fixedActiveEntryIndexes = null,
            fixedCombatValues = null,
            fixedEntryFlags = null,
        ) {
                const outOfCombat = fixedOutOfCombatTarget
                    ? fixedOutOfCombatTarget.score(statValues)
                    : denseOutOfCombat.score(statValues, setCountValues)
                const outPanelValues = outOfCombat.panelValues
                result.outOfCombatPanelValues = outPanelValues
                const outBase = outOfCombat.base
                if (fixedCombatValues && fixedEntryFlags) {
                    combatValues.set(fixedCombatValues)
                    activeEntryFlags.set(fixedEntryFlags)
                } else {
                    combatValues.fill(0)
                    activeEntryFlags.fill(0)
                    activeExclusiveGroups.clear()
                    const entryIndexes = fixedActiveEntryIndexes ?? allEntryIndexes
                    for (const entryIndex of entryIndexes) {
                        const entry = entries[entryIndex]
                        if (!fixedActiveEntryIndexes && entry.setIndex !== null && Number(setCountValues[entry.setIndex] ?? 0) < Number(entry.minSetCount ?? 0)) {
                            continue
                        }
                        if (entry.exclusiveGroup && activeExclusiveGroups.has(entry.exclusiveGroup)) {
                            continue
                        }
                        if (entry.exclusiveGroup) activeExclusiveGroups.add(entry.exclusiveGroup)
                        activeEntryFlags[entryIndex] = 1
                        for (const stat of entry.stats ?? []) {
                            if (!denseOutOfCombatStatRequirementMatches(stat.requirement, outPanelValues)) {
                                continue
                            }
                            addDenseCombatStat(combatValues, stat, entry.sourceType, outBase, outPanelValues)
                        }
                    }
                }

                for (const formula of initialFormulaEntries) {
                    if (activeEntryFlags[formula.entryIndex] && formula.statIndex !== undefined) {
                        combatValues[formula.statIndex] += formula.evaluate(densePanelValue(outPanelValues, formula.sourceStat))
                    }
                }
                const outHp = densePanelValue(outPanelValues, "hp")
                const inCombatHpDelta = denseCombatValue(combatValues, "hpFlat")
                    + Number(outBase.hp ?? 0) * (denseCombatValue(combatValues, "hpPct") + denseCombatValue(combatValues, "hpPctBase"))
                    + outHp * denseCombatValue(combatValues, "hpPctOutOfCombat")
                const hp = outHp + inCombatHpDelta
                const outAtk = densePanelValue(outPanelValues, "atk")
                let inCombatAtkDelta = denseCombatValue(combatValues, "atkFlat")
                    + Number(outBase.atk ?? 0) * (denseCombatValue(combatValues, "atkPct") + denseCombatValue(combatValues, "atkPctBase"))
                    + outAtk * denseCombatValue(combatValues, "atkPctOutOfCombat")
                const atk = outAtk + inCombatAtkDelta
                const def = densePanelValue(outPanelValues, "def")
                    + denseCombatValue(combatValues, "defFlat")
                    + Number(outBase.def ?? 0) * (denseCombatValue(combatValues, "defPct") + denseCombatValue(combatValues, "defPctBase"))
                    + densePanelValue(outPanelValues, "def") * denseCombatValue(combatValues, "defPctOutOfCombat")

                panelValues[PANEL_KEY_LOOKUP.hp] = hp
                panelValues[PANEL_KEY_LOOKUP.atk] = atk
                panelValues[PANEL_KEY_LOOKUP.def] = def
                panelValues[PANEL_KEY_LOOKUP.critRate] = densePanelValue(outPanelValues, "critRate")
                    + denseCombatValue(combatValues, "critRate")
                panelValues[PANEL_KEY_LOOKUP.critDmg] = densePanelValue(outPanelValues, "critDmg")
                    + denseCombatValue(combatValues, "critDmg")
                panelValues[PANEL_KEY_LOOKUP.lacerationDmg] = densePanelValue(outPanelValues, "lacerationDmg")
                    + denseCombatValue(combatValues, "lacerationDmg")
                panelValues[PANEL_KEY_LOOKUP.impact] = (densePanelValue(outPanelValues, "impact") * (1 + denseCombatValue(combatValues, "impactPct")))
                    + denseCombatValue(combatValues, "impactFlat")
                panelValues[PANEL_KEY_LOOKUP.anomalyMastery] = calculateAnomalyMastery(
                    densePanelValue(outPanelValues, "anomalyMastery"),
                    denseCombatValue(combatValues, "anomalyMasteryPct"),
                    denseCombatValue(combatValues, "anomalyMasteryFlat"),
                )
                panelValues[PANEL_KEY_LOOKUP.anomalyProficiency] = densePanelValue(outPanelValues, "anomalyProficiency")
                    + denseCombatValue(combatValues, "anomalyProficiencyFlat")
                    + calculateMasteryConvertedProficiency(
                        panelValues[PANEL_KEY_LOOKUP.anomalyMastery],
                        denseCombatValue(combatValues, "anomalyProficiencyPerMasteryAbove140"),
                    )
                panelValues[PANEL_KEY_LOOKUP.energyRegen] = densePanelValue(outPanelValues, "energyRegen")
                    * (1 + denseCombatValue(combatValues, "energyRegenPct"))
                panelValues[PANEL_KEY_LOOKUP.penFlat] = densePanelValue(outPanelValues, "penFlat")
                    + denseCombatValue(combatValues, "penFlat")
                panelValues[PANEL_KEY_LOOKUP.penRatio] = densePanelValue(outPanelValues, "penRatio")
                    + denseCombatValue(combatValues, "penRatio")
                for (const key of RES_IGNORE_KEYS) {
                    panelValues[PANEL_KEY_LOOKUP[key]] = densePanelValue(outPanelValues, key) + denseCombatValue(combatValues, key)
                }
                panelValues[PANEL_KEY_LOOKUP.dmgBonus] = densePanelValue(outPanelValues, "dmgBonus")
                    + denseCombatValue(combatValues, "dmgBonus")
                const activeDynamicEntries = dynamicFormulaEntries.length
                    ? dynamicFormulaEntries.filter(entry => activeEntryFlags[entry.entryIndex])
                    : []
                let dynamicDmgBonus = 0
                let dynamicEventModifierEntries = null
                if (activeDynamicEntries.length) {
                    const allCompiledInCombat = activeDynamicEntries.every(entry => entry.compiledInCombat)
                    if (allCompiledInCombat) {
                        for (let i = 0; i < activeDynamicEntries.length; i += 1) {
                            const compiled = activeDynamicEntries[i].compiledInCombat
                            if (compiled.stat !== "atkFlat") continue
                            if (!isDynamicFormulaEventModifier(compiled)) {
                                const dynamicAtkFlat = compiled.evaluate(densePanelValue(panelValues, compiled.sourceStat))
                                inCombatAtkDelta += dynamicAtkFlat
                                panelValues[PANEL_KEY_LOOKUP.atk] = outAtk + inCombatAtkDelta
                            }
                        }
                        for (let i = 0; i < activeDynamicEntries.length; i += 1) {
                            const compiled = activeDynamicEntries[i].compiledInCombat
                            if (compiled.stat === "atkFlat") continue
                            const value = compiled.evaluate(densePanelValue(panelValues, compiled.sourceStat))
                            if (!isDynamicFormulaEventModifier(compiled)) {
                                if (compiled.stat === "dmgBonus") {
                                    dynamicDmgBonus += value
                                    panelValues[PANEL_KEY_LOOKUP.dmgBonus] += value
                                }
                            } else {
                                if (!dynamicEventModifierEntries) {
                                    dynamicEventModifierEntries = compiledDamageTarget.events.map(() => [])
                                }
                                const kindIndex = DAMAGE_MODIFIER_SUM_KEY_LOOKUP[compiled.stat]
                                if (kindIndex !== undefined) {
                                    for (let evIdx = 0; evIdx < compiledDamageTarget.events.length; evIdx += 1) {
                                        const ev = compiledDamageTarget.events[evIdx].event ?? compiledDamageTarget.events[evIdx]
                                        if (damageModifierAppliesToCompiledEvent({
                                            target: compiled.target,
                                            kind: compiled.stat,
                                            value,
                                            appliesTo: compiled.appliesTo,
                                            requirement: compiled.requirement ?? null,
                                        }, ev)) {
                                            dynamicEventModifierEntries[evIdx].push({
                                                entryIndex: null,
                                                kindIndex,
                                                value,
                                                requirement: compiled.requirement ?? null,
                                            })
                                        }
                                    }
                                }
                            }
                        }
                    } else {
                        const dynamicFormulaResults = resolveDynamicCombatFormulas(
                            activeDynamicEntries,
                            densePanelProxy(panelValues), densePanelProxy(outPanelValues),
                        ).map(item => item.resolved)
                        dynamicDmgBonus = dynamicFormulaResults
                            .filter(result => result.stat === "dmgBonus" && !isDynamicFormulaEventModifier(result))
                            .reduce((total, result) => total + result.value, 0)
                        panelValues[PANEL_KEY_LOOKUP.dmgBonus] += dynamicDmgBonus
                        for (const result of dynamicFormulaResults) {
                            if (result.stat === "atkFlat" && !isDynamicFormulaEventModifier(result)) {
                                inCombatAtkDelta += result.value
                                panelValues[PANEL_KEY_LOOKUP.atk] = outAtk + inCombatAtkDelta
                            }
                        }
                        if (dynamicFormulaResults.some(result => isDynamicFormulaEventModifier(result))) {
                            dynamicEventModifierEntries = compiledDamageTarget.events.map(compiledEvent => {
                                const event = compiledEvent.event ?? compiledEvent
                                return dynamicFormulaResults
                                    .filter(result => isDynamicFormulaEventModifier(result))
                                    .filter(result => damageModifierAppliesToCompiledEvent({
                                        ...result,
                                        kind: canonicalBuffStat(result.stat),
                                        value: Number(result.value ?? 0),
                                        appliesTo: dynamicFormulaTargetAppliesTo(result),
                                    }, event))
                                    .map(result => ({
                                        entryIndex: null,
                                        kindIndex: DAMAGE_MODIFIER_SUM_KEY_LOOKUP[canonicalBuffStat(result.stat)],
                                        value: Number(result.value ?? 0),
                                        requirement: result.requirement ?? null,
                                    }))
                                    .filter(modifier => modifier.kindIndex !== undefined)
                            })
                        }
                    }
                }
                if (initialEventFormulaEntries.length) {
                    for (let i = 0; i < initialEventFormulaEntries.length; i += 1) {
                        const formula = initialEventFormulaEntries[i]
                        if (!activeEntryFlags[formula.entryIndex]) continue
                        const value = formula.evaluate(densePanelValue(outPanelValues, formula.sourceStat))
                        if (!dynamicEventModifierEntries) {
                            dynamicEventModifierEntries = compiledDamageTarget.events.map(() => [])
                        }
                        for (let evIdx = 0; evIdx < compiledDamageTarget.events.length; evIdx += 1) {
                            const ev = compiledDamageTarget.events[evIdx].event ?? compiledDamageTarget.events[evIdx]
                            if (damageModifierAppliesToCompiledEvent({
                                target: formula.target,
                                kind: formula.kind,
                                value,
                                appliesTo: formula.appliesTo,
                                requirement: formula.requirement ?? null,
                            }, ev)) {
                                dynamicEventModifierEntries[evIdx].push({
                                    entryIndex: null,
                                    kindIndex: formula.kindIndex,
                                    value,
                                    requirement: formula.requirement ?? null,
                                })
                            }
                        }
                    }
                }
                result.dynamicDmgBonus = dynamicDmgBonus
                scalarResult.dynamicDmgBonus = dynamicDmgBonus
                for (const element of DAMAGE_ELEMENTS) {
                    const key = `${element}Dmg`
                    panelValues[PANEL_KEY_LOOKUP[key]] = densePanelValue(outPanelValues, key)
                        + denseCombatValue(combatValues, key)
                }
                const outSheerForceFlat = isRupture ? densePanelValue(outPanelValues, "sheerForceFlat") : 0
                const combatSheerForceFlat = isRupture ? denseCombatValue(combatValues, "sheerForceFlat") : 0
                panelValues[PANEL_KEY_LOOKUP.sheerForceFlat] = outSheerForceFlat + combatSheerForceFlat
                panelValues[PANEL_KEY_LOOKUP.sheerForce] = isRupture
                    ? inCombatSheerForceFromDeltas(
                        densePanelValue(outPanelValues, "sheerForce"),
                        inCombatHpDelta,
                        inCombatAtkDelta,
                        combatSheerForceFlat,
                    )
                    : 0

                if (includePanel) for (const key of OUTPUT_PANEL_KEYS) {
                    panel[key] = panelValues[PANEL_KEY_LOOKUP[key]] ?? 0
                }
                result.selectedDmgBonus = densePanelValue(panelValues, "dmgBonus")
                    + densePanelValue(panelValues, selectedAttributeBonusKey)
                result.finalDamage = calculateCompiledDamageScoreValueDense({
                    agent,
                    panelValues,
                    outOfCombatPanelValues: outPanelValues,
                    combatValues,
                    compiledDamageTarget,
                    eventModifierEntries: dynamicEventModifierEntries ? eventModifierEntries.map((entries, index) => [
                        ...entries,
                        ...(dynamicEventModifierEntries[index] ?? []),
                    ]) : eventModifierEntries,
                    activeEntryFlags,
                    modifierSums,
                })
            return result
        }

        const INLINE_CONDITIONAL_PANEL_STATS = new Set([
            "critRate",
            "critDmg",
            "lacerationDmg",
            "dmgBonus",
            "atkFlat",
            "defFlat",
            "hpFlat",
            "penFlat",
            "penRatio",
            "anomalyProficiencyFlat",
            "anomalyMasteryFlat",
        ])

        function readInlineDynamicSourceStat(sourceStat, rawCritRate, critDmg, anomalyProficiency) {
            if (sourceStat === "critRate") return rawCritRate
            if (sourceStat === "critDmg") return critDmg
            return anomalyProficiency
        }

        function buildInlineEventFormulaEntry(compiled, kind, events) {
            const modifier = {
                target: compiled.target,
                kind,
                value: 1,
                appliesTo: compiled.appliesTo,
                requirement: compiled.requirement ?? null,
            }
            return {
                ...compiled,
                hitByEvent: events.map(ev => damageModifierAppliesToCompiledEvent(modifier, ev.event ?? ev)),
            }
        }

        function compileInlineDynamicInCombatPlan(activeDynamicEntries, events) {
            const atkFormulas = []
            const defaultDmgFormulas = []
            const eventDmgFormulas = []
            const eventCritDmgFormulas = []
            const eventSkillScaleFormulas = []
            const eventAnomalyCritFormulas = []
            let needsProficiencySource = false
            let needsCritRateSource = false
            let needsCritDmgSource = false
            for (const entry of activeDynamicEntries) {
                if (entry.initialMasteryCrit || entry.initialMasteryReleaseDamage) continue
                const compiled = entry.compiledInCombat
                if (!compiled) return null
                if (compiled.sourceStat !== "critRate"
                    && compiled.sourceStat !== "critDmg"
                    && compiled.sourceStat !== "anomalyProficiency") {
                    return null
                }
                if (compiled.sourceStat === "anomalyProficiency") needsProficiencySource = true
                if (compiled.sourceStat === "critRate") needsCritRateSource = true
                if (compiled.sourceStat === "critDmg") needsCritDmgSource = true
                const isEventTarget = isDynamicFormulaEventModifier(compiled)
                if (!isEventTarget && hasEventRequirement(compiled.requirement)) {
                    return null
                }
                if (compiled.stat === "atkFlat" && !isEventTarget) {
                    atkFormulas.push(compiled)
                } else if (compiled.stat === "dmgBonus" && !isEventTarget) {
                    defaultDmgFormulas.push(compiled)
                } else if (compiled.stat === "dmgBonus" && isEventTarget) {
                    eventDmgFormulas.push(buildInlineEventFormulaEntry(compiled, "dmgBonus", events))
                } else if (compiled.stat === "critDmg" && isEventTarget) {
                    eventCritDmgFormulas.push(buildInlineEventFormulaEntry(compiled, "critDmg", events))
                } else if (compiled.stat === "skillMultiplierScaleBonus" && isEventTarget) {
                    eventSkillScaleFormulas.push(buildInlineEventFormulaEntry(compiled, "skillMultiplierScaleBonus", events))
                } else if (compiled.stat === "anomalyCritRate" && isEventTarget) {
                    eventAnomalyCritFormulas.push(buildInlineEventFormulaEntry(compiled, "anomalyCritRate", events))
                } else {
                    return null
                }
            }
            return {
                hasAny: atkFormulas.length > 0
                    || defaultDmgFormulas.length > 0
                    || eventDmgFormulas.length > 0
                    || eventCritDmgFormulas.length > 0
                    || eventSkillScaleFormulas.length > 0
                    || eventAnomalyCritFormulas.length > 0,
                atkFormulas,
                defaultDmgFormulas,
                eventDmgFormulas,
                eventCritDmgFormulas,
                eventSkillScaleFormulas,
                eventAnomalyCritFormulas,
                needsProficiencySource,
                needsCritRateSource,
                needsCritDmgSource,
            }
        }

        function conditionalStatBonus(conditionalStats, targetStat, outPanelValue) {
            if (!conditionalStats.length) return 0
            let total = 0
            for (let i = 0; i < conditionalStats.length; i += 1) {
                const item = conditionalStats[i]
                if (item.targetStat === targetStat && outPanelValue(item.reqStat) >= item.min) {
                    total += item.calcValue
                }
            }
            return total
        }

        function compileFixedDirectScoreKernel(fixedOutOfCombatTarget, fixedCombatValues, fixedEntryFlags, conditionalStats = []) {
            const events = compiledDamageTarget.events ?? []
            const activeDynamicEntries = dynamicFormulaEntries.filter(entry => fixedEntryFlags[entry.entryIndex])
            const dynamicPlan = compileInlineDynamicInCombatPlan(activeDynamicEntries, events)
            if (!events.length
                || !dynamicPlan
                || events.some(event => event.kind !== "direct" || event.damageBasis === "anomalyProficiency")
                || typeof fixedOutOfCombatTarget.panelValue !== "function") {
                return null
            }
            const initialFormulas = initialFormulaEntries.filter(formula => fixedEntryFlags[formula.entryIndex])
            if (initialFormulas.some(formula => !DENSE_SUPPORTED_OUT_OF_COMBAT_FORMULA_STATS.has(formula.stat))) {
                return null
            }
            const activeInitialEventFormulas = initialEventFormulaEntries.filter(formula => fixedEntryFlags[formula.entryIndex])
            const target = compiledDamageTarget.target
            const compiledEvents = events.map((event, eventIndex) => {
                const sums = new Float64Array(DAMAGE_MODIFIER_SUM_KEYS.length)
                fillDenseModifierSums(sums, eventModifierEntries[eventIndex], fixedEntryFlags)
                const rawTargetDefense = Number(target.defense ?? 0)
                const staticDefReduction = fixedCombatValues[COMBAT_BONUS_KEY_LOOKUP.enemyDefReduction]
                    + denseModifierSum(sums, "enemyDefReduction")
                    + denseModifierSum(sums, event.elementDefIgnoreKey)
                const enemyDefFlatReduction = fixedCombatValues[COMBAT_BONUS_KEY_LOOKUP.enemyDefFlatReduction]
                const targetDefenseAfterReduction = Math.max(
                    0,
                    rawTargetDefense * (1 - staticDefReduction) - enemyDefFlatReduction,
                )
                const initialDefIgnoreFormulas = activeInitialEventFormulas.filter(formula =>
                    (formula.kind === "enemyDefReduction" || formula.kind === event.elementDefIgnoreKey)
                    && damageModifierAppliesToCompiledEvent({
                        target: formula.target,
                        kind: formula.kind,
                        value: 1,
                        appliesTo: formula.appliesTo,
                        requirement: formula.requirement ?? null,
                    }, event.event ?? event),
                )
                const staticSkillMultiplierScaleBonus = denseModifierSum(sums, "skillMultiplierScaleBonus")
                const staticSkillMultiplierBonus = denseModifierSum(sums, "skillMultiplierBonus")
                return {
                    count: event.count,
                    damageScale: event.damageScale,
                    critMode: event.critMode,
                    resistanceFixedOne: event.resistanceFixedOne,
                    damageIndex: PANEL_KEY_LOOKUP[`${event.damageElement}Dmg`],
                    resIgnoreIndex: PANEL_KEY_LOOKUP[event.resIgnoreKey],
                    rawSkillMultiplier: event.skillMultiplier,
                    staticSkillMultiplierScaleBonus,
                    staticSkillMultiplierBonus,
                    effectiveSkillMultiplier: Math.max(0, event.skillMultiplier * (1 + staticSkillMultiplierScaleBonus) + staticSkillMultiplierBonus),
                    imbuementMultiplier: 1 + denseModifierSum(sums, "imbuementDmgBonus"),
                    finalDamageMultiplier: Math.max(0, 1 + denseModifierSum(sums, "finalDmgBonus")),
                    directDamageBonus: denseModifierSum(sums, "directDamageBonus")
                        + denseModifierSum(sums, "dmgBonus")
                        + denseModifierSum(sums, event.elementDmgKey),
                    targetedCritDmgBonus: denseModifierSum(sums, "critDmg")
                        + denseModifierSum(sums, event.elementCritDmgKey),
                    targetedCritRateBonus: denseModifierSum(sums, "critRate"),
                    targetedPenRatio: denseModifierSum(sums, "penRatio"),
                    rawTargetDefense,
                    staticDefReduction,
                    enemyDefFlatReduction,
                    targetDefenseAfterReduction,
                    initialDefIgnoreFormulas,
                    levelCoefficient: Number(target.levelCoefficient ?? DEFAULT_DAMAGE_LEVEL_COEFFICIENT),
                    targetResistance: event.resistanceFixedOne
                        ? 0
                        : Number(target.resistanceByElement?.[event.damageElement] ?? 0),
                    enemyResReduction: event.resistanceFixedOne
                        ? 0
                        : denseCombatValue(fixedCombatValues, "enemyResReduction")
                            + denseCombatValue(fixedCombatValues, event.resReductionKey)
                            + denseModifierSum(sums, "enemyResReduction")
                            + denseModifierSum(sums, event.resReductionKey),
                    modifierResIgnore: event.resistanceFixedOne
                        ? 0
                        : denseModifierSum(sums, ALL_RES_IGNORE_KEY)
                            + denseModifierSum(sums, event.resIgnoreKey),
                    stunMultiplier: targetActiveStunMultiplier(target, event.stunned, {
                        stunDmgMultiplierBonus: denseModifierSum(sums, "stunDmgMultiplierBonus"),
                        stunDmgMultiplierBonusAlways: denseModifierSum(sums, "stunDmgMultiplierBonusAlways"),
                        stunDmgMultiplierBonusCapAlways: denseModifierSum(sums, "stunDmgMultiplierBonusCapAlways"),
                        stunDmgMultiplierBonusFloorAlways: denseModifierSum(sums, "stunDmgMultiplierBonusFloorAlways"),
                    }),
                }
            })

            const hasCond = conditionalStats.length > 0
            function scoreObjectiveScalar(
                statValues = [],
                suffixDenseVector = null,
                branchIndexedVector = null,
                optimisticIndexedVector = null,
            ) {
                scalarResult.outOfCombatPanelValues = null
                const outPanelValue = key => fixedOutOfCombatTarget.panelValue(
                    statValues,
                    key,
                    suffixDenseVector,
                    branchIndexedVector,
                    optimisticIndexedVector,
                )
                const outBase = fixedOutOfCombatTarget.base
                const rawCritRate = outPanelValue("critRate")
                    + denseCombatValue(fixedCombatValues, "critRate")
                    + (hasCond ? conditionalStatBonus(conditionalStats, "critRate", outPanelValue) : 0)
                const critRate = clampNumber(rawCritRate, 0, 1)
                const critDmg = outPanelValue("critDmg")
                    + denseCombatValue(fixedCombatValues, "critDmg")
                    + (hasCond ? conditionalStatBonus(conditionalStats, "critDmg", outPanelValue) : 0)
                let anomalyProficiency = 0
                if (dynamicPlan.needsProficiencySource) {
                    const masteryBonus = initialFormulas.length
                        ? initialFormulaBonus(initialFormulas, "anomalyMasteryFlat", outPanelValue)
                        : 0
                    const anomalyMastery = calculateAnomalyMastery(
                        outPanelValue("anomalyMastery"),
                        denseCombatValue(fixedCombatValues, "anomalyMasteryPct"),
                        denseCombatValue(fixedCombatValues, "anomalyMasteryFlat")
                            + masteryBonus
                            + (hasCond ? conditionalStatBonus(conditionalStats, "anomalyMasteryFlat", outPanelValue) : 0),
                    )
                    anomalyProficiency = outPanelValue("anomalyProficiency")
                        + denseCombatValue(fixedCombatValues, "anomalyProficiencyFlat")
                        + (initialFormulas.length ? initialFormulaBonus(initialFormulas, "anomalyProficiencyFlat", outPanelValue) : 0)
                        + (hasCond ? conditionalStatBonus(conditionalStats, "anomalyProficiencyFlat", outPanelValue) : 0)
                        + calculateMasteryConvertedProficiency(
                            anomalyMastery,
                            denseCombatValue(fixedCombatValues, "anomalyProficiencyPerMasteryAbove140"),
                        )
                }
                const outAtk = outPanelValue("atk")
                let atk = outAtk
                    + denseCombatValue(fixedCombatValues, "atkFlat")
                    + (initialFormulas.length ? initialFormulaBonus(initialFormulas, "atkFlat", outPanelValue) : 0)
                    + (hasCond ? conditionalStatBonus(conditionalStats, "atkFlat", outPanelValue) : 0)
                    + Number(outBase.atk ?? 0) * (
                        denseCombatValue(fixedCombatValues, "atkPct")
                        + denseCombatValue(fixedCombatValues, "atkPctBase")
                    )
                    + outAtk * denseCombatValue(fixedCombatValues, "atkPctOutOfCombat")
                for (let i = 0; i < dynamicPlan.atkFormulas.length; i += 1) {
                    const f = dynamicPlan.atkFormulas[i]
                    atk += f.evaluate(readInlineDynamicSourceStat(f.sourceStat, rawCritRate, critDmg, anomalyProficiency))
                }
                const penFlat = outPanelValue("penFlat")
                    + denseCombatValue(fixedCombatValues, "penFlat")
                    + (hasCond ? conditionalStatBonus(conditionalStats, "penFlat", outPanelValue) : 0)
                const penRatio = outPanelValue("penRatio")
                    + denseCombatValue(fixedCombatValues, "penRatio")
                    + (hasCond ? conditionalStatBonus(conditionalStats, "penRatio", outPanelValue) : 0)
                let dmgBonus = outPanelValue("dmgBonus")
                    + denseCombatValue(fixedCombatValues, "dmgBonus")
                    + (hasCond ? conditionalStatBonus(conditionalStats, "dmgBonus", outPanelValue) : 0)
                    + (initialFormulas.length ? initialFormulaBonus(initialFormulas, "dmgBonus", outPanelValue) : 0)
                for (let i = 0; i < dynamicPlan.defaultDmgFormulas.length; i += 1) {
                    const f = dynamicPlan.defaultDmgFormulas[i]
                    dmgBonus += f.evaluate(readInlineDynamicSourceStat(f.sourceStat, rawCritRate, critDmg, anomalyProficiency))
                }
                let total = 0
                for (let eventIndex = 0; eventIndex < compiledEvents.length; eventIndex += 1) {
                    const event = compiledEvents[eventIndex]
                    const resIgnoreKey = OUTPUT_PANEL_KEYS[event.resIgnoreIndex]
                    const damageKey = OUTPUT_PANEL_KEYS[event.damageIndex]
                    const resIgnore = event.resistanceFixedOne
                        ? 0
                        : outPanelValue(ALL_RES_IGNORE_KEY)
                            + denseCombatValue(fixedCombatValues, ALL_RES_IGNORE_KEY)
                            + outPanelValue(resIgnoreKey)
                            + denseCombatValue(fixedCombatValues, resIgnoreKey)
                    const elementDmg = damageKey
                        ? outPanelValue(damageKey) + denseCombatValue(fixedCombatValues, damageKey)
                        : 0
                    let defAfterReduction = event.targetDefenseAfterReduction
                    if (event.initialDefIgnoreFormulas.length) {
                        let dynDefIgnore = 0
                        for (let i = 0; i < event.initialDefIgnoreFormulas.length; i += 1) {
                            const f = event.initialDefIgnoreFormulas[i]
                            dynDefIgnore += f.evaluate(outPanelValue(f.sourceStat))
                        }
                        defAfterReduction = Math.max(
                            0,
                            event.rawTargetDefense * (1 - (event.staticDefReduction + dynDefIgnore)) - event.enemyDefFlatReduction,
                        )
                    }
                    const effectiveDefense = Math.max(
                        0,
                        defAfterReduction * (1 - (penRatio + event.targetedPenRatio)) - penFlat,
                    )
                    const defenseMultiplier = Math.min(1, event.levelCoefficient / (event.levelCoefficient + effectiveDefense))
                    const resistanceMultiplier = event.resistanceFixedOne
                        ? 1
                        : clampNumber(
                            1 - (event.targetResistance - event.enemyResReduction - (resIgnore + event.modifierResIgnore)),
                            0.01,
                            2,
                        )
                    let eventDynCritDmg = 0
                    for (let i = 0; i < dynamicPlan.eventCritDmgFormulas.length; i += 1) {
                        const f = dynamicPlan.eventCritDmgFormulas[i]
                        if (f.hitByEvent[eventIndex]) {
                            eventDynCritDmg += f.evaluate(readInlineDynamicSourceStat(f.sourceStat, rawCritRate, critDmg, anomalyProficiency))
                        }
                    }
                    const effectiveCritRate = clampNumber(critRate + event.targetedCritRateBonus, 0, 1)
                    const effectiveCritDmg = critDmg + event.targetedCritDmgBonus + eventDynCritDmg
                    const critMultiplier = event.critMode === "crit"
                        ? 1 + effectiveCritDmg
                        : event.critMode === "nonCrit"
                            ? 1
                            : effectiveCritRate * (1 + effectiveCritDmg) + (1 - effectiveCritRate)
                    let eventSkillMultiplier = event.effectiveSkillMultiplier
                    if (dynamicPlan.eventSkillScaleFormulas.length) {
                        let dynScale = 0
                        for (let i = 0; i < dynamicPlan.eventSkillScaleFormulas.length; i += 1) {
                            const f = dynamicPlan.eventSkillScaleFormulas[i]
                            if (f.hitByEvent[eventIndex]) {
                                dynScale += f.evaluate(readInlineDynamicSourceStat(f.sourceStat, rawCritRate, critDmg, anomalyProficiency))
                            }
                        }
                        if (dynScale !== 0) {
                            eventSkillMultiplier = Math.max(
                                0,
                                event.rawSkillMultiplier * (1 + event.staticSkillMultiplierScaleBonus + dynScale)
                                    + event.staticSkillMultiplierBonus,
                            )
                        }
                    }
                    let eventDynDmg = 0
                    for (let i = 0; i < dynamicPlan.eventDmgFormulas.length; i += 1) {
                        const f = dynamicPlan.eventDmgFormulas[i]
                        if (f.hitByEvent[eventIndex]) {
                            eventDynDmg += f.evaluate(readInlineDynamicSourceStat(f.sourceStat, rawCritRate, critDmg, anomalyProficiency))
                        }
                    }
                    total += atk
                        * eventSkillMultiplier
                        * event.imbuementMultiplier
                        * event.finalDamageMultiplier
                        * (1 + dmgBonus + elementDmg + event.directDamageBonus + eventDynDmg)
                        * defenseMultiplier
                        * resistanceMultiplier
                        * event.stunMultiplier
                        * critMultiplier
                        * event.damageScale
                        * event.count
                }
                scalarResult.selectedDmgBonus = dmgBonus
                scalarResult.finalDamage = total
                return scalarResult
            }

            return {
                scoreObjectiveScalar,
                scoreCombinedScalar(statValues = [], branchIndexedVector = null, suffixDenseVector = null, optimisticIndexedVector = null) {
                    return scoreObjectiveScalar(statValues, suffixDenseVector, branchIndexedVector, optimisticIndexedVector)
                },
                scoreScalar(statValues = []) {
                    const outOfCombat = fixedOutOfCombatTarget.score(statValues)
                    const outPanelValues = outOfCombat.panelValues
                    scalarResult.outOfCombatPanelValues = outPanelValues
                    const outBase = outOfCombat.base
                    const outHp = outPanelValues[PANEL_KEY_LOOKUP.hp]
                    const inCombatHpDelta = fixedCombatValues[COMBAT_BONUS_KEY_LOOKUP.hpFlat]
                        + Number(outBase.hp ?? 0) * (
                            fixedCombatValues[COMBAT_BONUS_KEY_LOOKUP.hpPct]
                            + fixedCombatValues[COMBAT_BONUS_KEY_LOOKUP.hpPctBase]
                        )
                        + outHp * fixedCombatValues[COMBAT_BONUS_KEY_LOOKUP.hpPctOutOfCombat]
                    const hp = outHp + inCombatHpDelta
                    const outAtk = outPanelValues[PANEL_KEY_LOOKUP.atk]
                    const inCombatAtkDelta = fixedCombatValues[COMBAT_BONUS_KEY_LOOKUP.atkFlat]
                        + Number(outBase.atk ?? 0) * (
                            fixedCombatValues[COMBAT_BONUS_KEY_LOOKUP.atkPct]
                            + fixedCombatValues[COMBAT_BONUS_KEY_LOOKUP.atkPctBase]
                        )
                        + outAtk * fixedCombatValues[COMBAT_BONUS_KEY_LOOKUP.atkPctOutOfCombat]
                    const atk = outAtk + inCombatAtkDelta
                    const def = outPanelValues[PANEL_KEY_LOOKUP.def]
                        + fixedCombatValues[COMBAT_BONUS_KEY_LOOKUP.defFlat]
                        + Number(outBase.def ?? 0) * (
                            fixedCombatValues[COMBAT_BONUS_KEY_LOOKUP.defPct]
                            + fixedCombatValues[COMBAT_BONUS_KEY_LOOKUP.defPctBase]
                        )
                        + outPanelValues[PANEL_KEY_LOOKUP.def] * fixedCombatValues[COMBAT_BONUS_KEY_LOOKUP.defPctOutOfCombat]

                    panelValues[PANEL_KEY_LOOKUP.hp] = hp
                    panelValues[PANEL_KEY_LOOKUP.atk] = atk
                    panelValues[PANEL_KEY_LOOKUP.def] = def
                    panelValues[PANEL_KEY_LOOKUP.critRate] = outPanelValues[PANEL_KEY_LOOKUP.critRate]
                        + fixedCombatValues[COMBAT_BONUS_KEY_LOOKUP.critRate]
                    panelValues[PANEL_KEY_LOOKUP.critDmg] = outPanelValues[PANEL_KEY_LOOKUP.critDmg]
                        + fixedCombatValues[COMBAT_BONUS_KEY_LOOKUP.critDmg]
                    panelValues[PANEL_KEY_LOOKUP.lacerationDmg] = outPanelValues[PANEL_KEY_LOOKUP.lacerationDmg]
                        + fixedCombatValues[COMBAT_BONUS_KEY_LOOKUP.lacerationDmg]
                    panelValues[PANEL_KEY_LOOKUP.impact] = outPanelValues[PANEL_KEY_LOOKUP.impact]
                        * (1 + fixedCombatValues[COMBAT_BONUS_KEY_LOOKUP.impactPct])
                        + fixedCombatValues[COMBAT_BONUS_KEY_LOOKUP.impactFlat]
                    panelValues[PANEL_KEY_LOOKUP.anomalyMastery] = calculateAnomalyMastery(
                        outPanelValues[PANEL_KEY_LOOKUP.anomalyMastery],
                        fixedCombatValues[COMBAT_BONUS_KEY_LOOKUP.anomalyMasteryPct],
                        fixedCombatValues[COMBAT_BONUS_KEY_LOOKUP.anomalyMasteryFlat],
                    )
                    panelValues[PANEL_KEY_LOOKUP.anomalyProficiency] = outPanelValues[PANEL_KEY_LOOKUP.anomalyProficiency]
                        + fixedCombatValues[COMBAT_BONUS_KEY_LOOKUP.anomalyProficiencyFlat]
                        + calculateMasteryConvertedProficiency(
                            panelValues[PANEL_KEY_LOOKUP.anomalyMastery],
                            fixedCombatValues[COMBAT_BONUS_KEY_LOOKUP.anomalyProficiencyPerMasteryAbove140],
                        )
                    panelValues[PANEL_KEY_LOOKUP.energyRegen] = outPanelValues[PANEL_KEY_LOOKUP.energyRegen]
                        * (1 + fixedCombatValues[COMBAT_BONUS_KEY_LOOKUP.energyRegenPct])
                    panelValues[PANEL_KEY_LOOKUP.penFlat] = outPanelValues[PANEL_KEY_LOOKUP.penFlat]
                        + fixedCombatValues[COMBAT_BONUS_KEY_LOOKUP.penFlat]
                    panelValues[PANEL_KEY_LOOKUP.penRatio] = outPanelValues[PANEL_KEY_LOOKUP.penRatio]
                        + fixedCombatValues[COMBAT_BONUS_KEY_LOOKUP.penRatio]
                    for (const key of RES_IGNORE_KEYS) {
                        panelValues[PANEL_KEY_LOOKUP[key]] = outPanelValues[PANEL_KEY_LOOKUP[key]]
                            + fixedCombatValues[COMBAT_BONUS_KEY_LOOKUP[key]]
                    }
                    panelValues[PANEL_KEY_LOOKUP.dmgBonus] = outPanelValues[PANEL_KEY_LOOKUP.dmgBonus]
                        + fixedCombatValues[COMBAT_BONUS_KEY_LOOKUP.dmgBonus]
                    for (const element of DAMAGE_ELEMENTS) {
                        const key = `${element}Dmg`
                        panelValues[PANEL_KEY_LOOKUP[key]] = outPanelValues[PANEL_KEY_LOOKUP[key]]
                            + fixedCombatValues[COMBAT_BONUS_KEY_LOOKUP[key]]
                    }
                    const outSheerForceFlat = isRupture ? outPanelValues[PANEL_KEY_LOOKUP.sheerForceFlat] : 0
                    const combatSheerForceFlat = isRupture ? fixedCombatValues[COMBAT_BONUS_KEY_LOOKUP.sheerForceFlat] : 0
                    panelValues[PANEL_KEY_LOOKUP.sheerForceFlat] = outSheerForceFlat + combatSheerForceFlat
                    panelValues[PANEL_KEY_LOOKUP.sheerForce] = isRupture
                        ? inCombatSheerForceFromDeltas(
                            outPanelValues[PANEL_KEY_LOOKUP.sheerForce],
                            inCombatHpDelta,
                            inCombatAtkDelta,
                            combatSheerForceFlat,
                        )
                        : 0

                    let total = 0
                    for (const event of compiledEvents) {
                        const effectiveDefense = Math.max(
                            0,
                            event.targetDefenseAfterReduction * (1 - (
                                panelValues[PANEL_KEY_LOOKUP.penRatio] + event.targetedPenRatio
                            ))
                                - panelValues[PANEL_KEY_LOOKUP.penFlat],
                        )
                        const defenseMultiplier = Math.min(
                            1,
                            event.levelCoefficient / (event.levelCoefficient + effectiveDefense),
                        )
                        const resistanceMultiplier = event.resistanceFixedOne
                            ? 1
                            : clampNumber(
                                1 - (
                                    event.targetResistance
                                    - event.enemyResReduction
                                    - (
                                        panelValues[PANEL_KEY_LOOKUP[ALL_RES_IGNORE_KEY]]
                                        + panelValues[event.resIgnoreIndex]
                                        + event.modifierResIgnore
                                    )
                                ),
                                0.01,
                                2,
                            )
                        const critRate = clampNumber(panelValues[PANEL_KEY_LOOKUP.critRate] + event.targetedCritRateBonus, 0, 1)
                        const critDmg = panelValues[PANEL_KEY_LOOKUP.critDmg]
                        const effectiveCritDmg = critDmg + event.targetedCritDmgBonus
                        const critMultiplier = event.critMode === "crit"
                            ? 1 + effectiveCritDmg
                            : event.critMode === "nonCrit"
                                ? 1
                                : critRate * (1 + effectiveCritDmg) + (1 - critRate)
                        const targetMultiplier = defenseMultiplier
                            * resistanceMultiplier
                            * event.stunMultiplier
                        total += atk
                            * event.effectiveSkillMultiplier
                            * event.imbuementMultiplier
                            * event.finalDamageMultiplier
                            * (1 + panelValues[PANEL_KEY_LOOKUP.dmgBonus] + densePanelValue(panelValues, OUTPUT_PANEL_KEYS[event.damageIndex]) + event.directDamageBonus)
                            * targetMultiplier
                            * critMultiplier
                            * event.damageScale
                            * event.count
                    }
                    scalarResult.selectedDmgBonus = panelValues[PANEL_KEY_LOOKUP.dmgBonus]
                        + densePanelValue(panelValues, selectedAttributeBonusKey)
                    scalarResult.finalDamage = total
                    return scalarResult
                },
            }
        }

        function compileFixedNonDirectObjectiveKernel(fixedOutOfCombatTarget, fixedCombatValues, fixedEntryFlags, conditionalStats = []) {
            const events = compiledDamageTarget.events ?? []
            const hasRelease = events.some(event => event.isRelease)
            const activeDynamicFormulaEntries = dynamicFormulaEntries.filter(entry => fixedEntryFlags[entry.entryIndex])
            const dynamicPlan = compileInlineDynamicInCombatPlan(activeDynamicFormulaEntries, events)
            const hasDynamicReleasePanelFormula = Boolean(dynamicPlan)
                && hasRelease
                && (dynamicPlan.atkFormulas.length > 0 || dynamicPlan.defaultDmgFormulas.length > 0)
                && events.some(event => event.isRelease && releaseFormulaStatDependencies(event.releaseProfile).length > 0)
            if (!events.length
                || !dynamicPlan
                || hasDynamicReleasePanelFormula
                || (hasRelease && conditionalStats.length > 0)
                || events.every(event => event.kind === "direct")
                || events.some(event => !["direct", "anomaly", "disorder", "sheer", "sharp"].includes(event.kind))
                || events.some(event => event.isRelease
                    && String(event.anomalySource?.actorRef?.agentId ?? agent.id) !== String(agent.id))
                || typeof fixedOutOfCombatTarget.panelValue !== "function") {
                return null
            }
            const initialFormulas = initialFormulaEntries.filter(formula => fixedEntryFlags[formula.entryIndex])
            if (initialFormulas.some(formula => !DENSE_SUPPORTED_OUT_OF_COMBAT_FORMULA_STATS.has(formula.stat))) {
                return null
            }
            const activeInitialEventFormulas = initialEventFormulaEntries.filter(formula => fixedEntryFlags[formula.entryIndex])
            const target = compiledDamageTarget.target
            const sharpCritRateCap = Math.max(0, Number(resolveSharpProfile(agent).critRateCapPct ?? 200)) / 100
            const compiledEvents = events.map((event, eventIndex) => {
                const sums = new Float64Array(DAMAGE_MODIFIER_SUM_KEYS.length)
                fillDenseModifierSums(sums, eventModifierEntries[eventIndex], fixedEntryFlags)
                if (event.isLuminescence) {
                    const normLum = normalizeLuminescenceEvent(event.event ?? event)
                    const lumDmgMult = Math.max(0, 1 + denseModifierSum(sums, "anomalyDamageBonus"))
                    const teamAnomMult = Math.max(0, 1 + denseModifierSum(sums, TEAM_ANOMALY_DAMAGE_MODIFIER_SUM_KEY))
                    return {
                        kind: event.kind,
                        isLuminescence: true,
                        isRelease: false,
                        isDisorder: false,
                        isTurbulence: false,
                        resistanceFixedOne: true,
                        damageKey: null,
                        resIgnoreKey: null,
                        teammateAttack: normLum.teammateAttack,
                        cinemaTwoBonus: normLum.cinemaLevel >= 2 ? 0.20 : 0,
                        alpha: resolveLuminescenceAlpha(normLum.coreSkillLevel),
                        luminescenceDamageShare: normLum.luminescenceDamageSharePct / 100,
                        teamAnomalyDamageMultiplier: teamAnomMult,
                        luminescenceRelativeDamageMultiplier: teamAnomMult > 0 ? lumDmgMult / teamAnomMult : 0,
                    }
                }
                const rawTargetDefense = Number(target.defense ?? 0)
                const staticDefReduction = denseCombatValue(fixedCombatValues, "enemyDefReduction")
                    + denseModifierSum(sums, "enemyDefReduction")
                    + denseModifierSum(sums, event.elementDefIgnoreKey)
                const enemyDefFlatReduction = denseCombatValue(fixedCombatValues, "enemyDefFlatReduction")
                const targetDefenseAfterReduction = Math.max(
                    0,
                    rawTargetDefense * (1 - staticDefReduction) - enemyDefFlatReduction,
                )
                const initialDefIgnoreFormulas = activeInitialEventFormulas.filter(formula =>
                    (formula.kind === "enemyDefReduction" || formula.kind === event.elementDefIgnoreKey)
                    && damageModifierAppliesToCompiledEvent({
                        target: formula.target,
                        kind: formula.kind,
                        value: 1,
                        appliesTo: formula.appliesTo,
                        requirement: formula.requirement ?? null,
                    }, event.event ?? event),
                )
                const skillDamageBonus = denseModifierSum(sums, "dmgBonus")
                    + denseModifierSum(sums, event.elementDmgKey)
                const staticSkillMultiplierScaleBonus = event.kind === "direct" ? denseModifierSum(sums, "skillMultiplierScaleBonus") : 0
                const staticSkillMultiplierBonus = denseModifierSum(sums, "skillMultiplierBonus")
                return {
                    kind: event.kind,
                    rawTargetDefense,
                    staticDefReduction,
                    enemyDefFlatReduction,
                    initialDefIgnoreFormulas,
                    settlementType: event.settlementType,
                    isLuminescence: false,
                    isRelease: event.isRelease,
                    isDisorder: event.isDisorder,
                    isTurbulence: event.isTurbulence,
                    anomalyVariant: event.anomalyVariant,
                    baseMultiplier: event.baseMultiplier,
                    baseMultiplierPerProc: event.baseMultiplierPerProc,
                    procCount: event.procCount,
                    usesDefaultProcCount: event.usesDefaultProcCount,
                    baseDurationSeconds: event.baseDurationSeconds,
                    tickIntervalSeconds: event.tickIntervalSeconds,
                    fixedMultiplier: event.fixedMultiplier,
                    tickMultiplier: event.tickMultiplier,
                    elapsedSeconds: event.elapsedSeconds,
                    releaseProfile: event.releaseProfile,
                    cinemaLevel: event.cinemaLevel,
                    releaseCoreScalingRow: event.releaseCoreScalingRow,
                    releaseSkillMultiplier: event.releaseSkillMultiplier,
                    releaseAnomalyCritDmgBonus: event.releaseAnomalyCritDmgBonus,
                    triggerActorRef: event.triggerActorRef,
                    anomalySource: event.anomalySource,
                    stunned: event.stunned,
                    count: event.count,
                    damageElement: event.damageElement,
                    resistanceFixedOne: event.resistanceFixedOne,
                    damageBasis: event.damageBasis,
                    damageScale: event.damageScale,
                    critMode: event.critMode,
                    damageKey: `${event.damageElement}Dmg`,
                    sharpDamageKey: event.elementSharpDmgKey,
                    resIgnoreKey: event.resIgnoreKey,
                    rawSkillMultiplier: event.skillMultiplier,
                    staticSkillMultiplierScaleBonus,
                    staticSkillMultiplierBonus,
                    effectiveSkillMultiplier: Math.max(0, event.skillMultiplier * (1 + staticSkillMultiplierScaleBonus) + staticSkillMultiplierBonus),
                    imbuementMultiplier: 1 + denseModifierSum(sums, "imbuementDmgBonus"),
                    finalDamageMultiplier: Math.max(0, 1 + denseModifierSum(sums, "finalDmgBonus")),
                    directDamageBonus: denseModifierSum(sums, "directDamageBonus") + skillDamageBonus,
                    skillDamageBonus,
                    targetedCritDmgBonus: denseModifierSum(sums, "critDmg")
                        + denseModifierSum(sums, event.elementCritDmgKey),
                    targetedCritRateBonus: denseModifierSum(sums, "critRate"),
                    targetedPenRatio: denseModifierSum(sums, "penRatio"),
                    sheerDmgBonus: denseModifierSum(sums, "sheerDmgBonus")
                        + denseModifierSum(sums, event.elementSheerDmgKey),
                    sharpDmgBonus: denseModifierSum(sums, "sharpDmgBonus")
                        + denseModifierSum(sums, event.elementSharpDmgKey),
                    lacerationDmgBonus: denseModifierSum(sums, "lacerationDmg"),
                    effectiveBaseMultiplier: event.isRelease
                        ? 0
                        : Math.max(
                            0,
                            compiledEventBaseMultiplier(
                                event,
                                denseModifierSum(sums, "anomalyDurationBonusSeconds"),
                            ) + denseModifierSum(
                                sums,
                                event.isTurbulence
                                    ? "turbulenceBaseMultiplierBonus"
                                    : event.isDisorder ? "disorderBaseMultiplierBonus" : "baseMultiplierBonus",
                            ),
                        ) * event.baseMultiplierScale,
                    baseMultiplierBonus: denseModifierSum(
                        sums,
                        event.isTurbulence
                            ? "turbulenceBaseMultiplierBonus"
                            : event.isDisorder ? "disorderBaseMultiplierBonus" : "baseMultiplierBonus",
                    ),
                    durationBonusSeconds: denseModifierSum(sums, "anomalyDurationBonusSeconds"),
                    releaseProficiencyYieldBonus: denseModifierSum(
                        sums,
                        "releaseProficiencyYieldBonus",
                    ),
                    releaseMultiplierBonus: denseModifierSum(
                        sums,
                        "releaseMultiplierBonus",
                    ),
                    baseMultiplierScale: event.baseMultiplierScale,
                    additionalProficiencyMultiplier: event.additionalProficiencyMultiplier,
                    anomalyDamageBonus: 1
                        + denseModifierSum(
                            sums,
                            event.isDisorder ? "disorderDamageBonus" : "anomalyDamageBonus",
                        )
                        + (event.isTurbulence ? denseModifierSum(sums, "turbulenceDamageBonus") : 0),
                    alienationMultiplier: Math.max(
                        0,
                        1 + (event.isTurbulence ? 0 : denseModifierSum(sums, "alienationCoefficientBonus")),
                    ),
                    anomalyCritRate: denseModifierSum(sums, "anomalyCritRate"),
                    anomalyCritDmg: Math.max(0, denseModifierSum(sums, "anomalyCritDmg") + releaseAnomalyCritDmgBonusForEvent(event)),
                    anomalyCritRatePerInitialMasteryAbove100: denseModifierSum(
                        sums,
                        "anomalyCritRatePerInitialMasteryAbove100",
                    ),
                    anomalyCritMultiplier: denseAnomalyCritMultiplier(event, sums),
                    targetDefenseAfterReduction,
                    levelCoefficient: Number(target.levelCoefficient ?? DEFAULT_DAMAGE_LEVEL_COEFFICIENT),
                    targetResistance: event.resistanceFixedOne
                        ? 0
                        : Number(target.resistanceByElement?.[event.damageElement] ?? 0),
                    enemyResReduction: event.resistanceFixedOne
                        ? 0
                        : denseCombatValue(fixedCombatValues, "enemyResReduction")
                            + denseCombatValue(fixedCombatValues, event.resReductionKey)
                            + denseModifierSum(sums, "enemyResReduction")
                            + denseModifierSum(sums, event.resReductionKey),
                    modifierResIgnore: event.resistanceFixedOne
                        ? 0
                        : denseModifierSum(sums, ALL_RES_IGNORE_KEY)
                            + denseModifierSum(sums, event.resIgnoreKey),
                    stunMultiplier: targetActiveStunMultiplier(target, event.stunned, {
                        stunDmgMultiplierBonus: denseModifierSum(sums, "stunDmgMultiplierBonus"),
                        stunDmgMultiplierBonusAlways: denseModifierSum(sums, "stunDmgMultiplierBonusAlways"),
                        stunDmgMultiplierBonusCapAlways: denseModifierSum(sums, "stunDmgMultiplierBonusCapAlways"),
                        stunDmgMultiplierBonusFloorAlways: denseModifierSum(sums, "stunDmgMultiplierBonusFloorAlways"),
                    }),
                }
            })
            const dynamicCritSources = activeDynamicFormulaEntries
                .filter(entry => entry.initialMasteryCrit)
                .map(entry => {
                    const rule = entry.rule ?? {}
                    const modifier = {
                        kind: "anomalyCritRate",
                        target: rule.target ?? null,
                        appliesTo: dynamicFormulaTargetAppliesTo(rule),
                        requirement: rule.requirement ?? null,
                        value: 1,
                    }
                    return {
                        coverage: entry.initialMasteryCrit.coverage,
                        modifierFactor: entry.initialMasteryCrit.modifierFactor,
                        evaluate: entry.initialMasteryCrit.evaluate,
                        hitByEvent: events.map(event => damageModifierAppliesToCompiledEvent(
                            modifier,
                            event.event ?? event,
                        )),
                    }
                })
            const dynamicReleaseDamageSources = activeDynamicFormulaEntries
                .filter(entry => entry.initialMasteryReleaseDamage)
                .map(entry => {
                    const rule = entry.rule ?? {}
                    const modifier = {
                        kind: "anomalyDamageBonus",
                        target: rule.target ?? null,
                        appliesTo: dynamicFormulaTargetAppliesTo(rule),
                        requirement: rule.requirement ?? null,
                        value: 1,
                    }
                    return {
                        coverage: entry.initialMasteryReleaseDamage.coverage,
                        modifierFactor: entry.initialMasteryReleaseDamage.modifierFactor,
                        evaluate: entry.initialMasteryReleaseDamage.evaluate,
                        hitByEvent: events.map(event => damageModifierAppliesToCompiledEvent(
                            modifier,
                            event.event ?? event,
                        )),
                    }
                })
            const needsSheer = compiledEvents.some(event => event.kind === "sheer")
            const needsSharp = compiledEvents.some(event => event.kind === "sharp")
            const needsRelease = compiledEvents.some(event => event.isRelease)
            const needsLuminescence = compiledEvents.some(event => event.isLuminescence)
            const needsAnomaly = dynamicPlan.needsProficiencySource
                || needsLuminescence
                || compiledEvents.some(event => !["direct", "sheer", "sharp"].includes(event.kind)
                    || (event.kind === "direct" && event.damageBasis === "anomalyProficiency"))
            const needsAtk = needsLuminescence
                || compiledEvents.some(event => event.kind === "sheer"
                    || (event.kind === "direct" && event.damageBasis !== "anomalyProficiency")
                    || !["direct", "sheer", "sharp"].includes(event.kind))
            const needsDef = needsSharp
            const needsCrit = dynamicPlan.needsCritRateSource
                || dynamicPlan.needsCritDmgSource
                || compiledEvents.some(event => ["direct", "sheer"].includes(event.kind))
            const needsDefense = compiledEvents.some(event => !event.isLuminescence && event.kind !== "sheer")
            const allResistanceFixedOne = compiledEvents.every(event => event.resistanceFixedOne)
            const hasCond = conditionalStats.length > 0

            // Reusable release panel proxies avoid allocating 2-4 Proxy objects per score call.
            let curStatValues = null
            let curSuffixDense = null
            let curBranchIndexed = null
            let curOptimisticIndexed = null
            let curAtk = 0
            let curLowerAtk = 0
            let curAM = 0
            let curLowerAM = 0
            let curAP = 0
            let curLowerAP = 0
            let curDmgBonus = 0
            let curLowerDmgBonus = 0
            const readUpperOut = key => fixedOutOfCombatTarget.panelValue(
                curStatValues, key, curSuffixDense, curBranchIndexed, curOptimisticIndexed,
            )
            const readLowerOut = key => fixedOutOfCombatTarget.panelValue(curStatValues, key)
            const sharedOutOfCombatPanel = needsRelease
                ? new Proxy({}, {
                    get(_t, prop) { return typeof prop === "string" ? readUpperOut(prop) : undefined },
                })
                : null
            const sharedInCombatPanel = needsRelease
                ? new Proxy({}, {
                    get(_t, prop) {
                        if (prop === "anomalyMastery") return curAM
                        if (prop === "anomalyProficiency") return curAP
                        if (prop === "atk") return curAtk
                        if (prop === "dmgBonus") return curDmgBonus
                        return typeof prop === "string"
                            ? readUpperOut(prop) + denseCombatValue(fixedCombatValues, prop)
                            : undefined
                    },
                })
                : null
            const sharedOutIntervalPanel = needsRelease
                ? new Proxy({}, {
                    get(_t, prop) {
                        if (typeof prop !== "string") return undefined
                        return { min: readLowerOut(prop), max: readUpperOut(prop) }
                    },
                })
                : null
            const sharedInIntervalPanel = needsRelease
                ? new Proxy({}, {
                    get(_t, prop) {
                        if (prop === "anomalyMastery") return { min: curLowerAM, max: curAM }
                        if (prop === "anomalyProficiency") return { min: curLowerAP, max: curAP }
                        if (prop === "atk") return { min: curLowerAtk, max: curAtk }
                        if (prop === "dmgBonus") return { min: curLowerDmgBonus, max: curDmgBonus }
                        if (typeof prop !== "string") return undefined
                        const c = denseCombatValue(fixedCombatValues, prop)
                        return { min: readLowerOut(prop) + c, max: readUpperOut(prop) + c }
                    },
                })
                : null

            function scoreObjectiveScalar(
                statValues = [],
                suffixDenseVector = null,
                branchIndexedVector = null,
                optimisticIndexedVector = null,
            ) {
                scalarResult.outOfCombatPanelValues = null
                curStatValues = statValues
                curSuffixDense = suffixDenseVector
                curBranchIndexed = branchIndexedVector
                curOptimisticIndexed = optimisticIndexedVector
                const hasFormulaInterval = Boolean(suffixDenseVector || branchIndexedVector || optimisticIndexedVector)
                const outPanelValue = readUpperOut
                const lowerOutPanelValue = readLowerOut
                const masteryBonus = initialFormulas.length
                    ? initialFormulaBonus(initialFormulas, "anomalyMasteryFlat", outPanelValue)
                    : 0
                const lowerMasteryBonus = initialFormulas.length && hasFormulaInterval
                    ? initialFormulaBonus(initialFormulas, "anomalyMasteryFlat", lowerOutPanelValue)
                    : masteryBonus
                const outBase = fixedOutOfCombatTarget.base
                const rawCritRate = (needsCrit || needsSharp)
                    ? outPanelValue("critRate")
                        + denseCombatValue(fixedCombatValues, "critRate")
                        + (hasCond ? conditionalStatBonus(conditionalStats, "critRate", outPanelValue) : 0)
                    : 0
                const critRate = needsCrit ? clampNumber(rawCritRate, 0, 1) : 0
                const critDmg = needsCrit
                    ? outPanelValue("critDmg")
                        + denseCombatValue(fixedCombatValues, "critDmg")
                        + (hasCond ? conditionalStatBonus(conditionalStats, "critDmg", outPanelValue) : 0)
                    : 0
                const baseSharpCritRate = needsSharp ? rawCritRate : 0
                const baseLacerationDmg = needsSharp
                    ? outPanelValue("lacerationDmg")
                        + denseCombatValue(fixedCombatValues, "lacerationDmg")
                        + (hasCond ? conditionalStatBonus(conditionalStats, "lacerationDmg", outPanelValue) : 0)
                    : 0
                const anomalyMastery = needsAnomaly
                    ? calculateAnomalyMastery(
                        outPanelValue("anomalyMastery"),
                        denseCombatValue(fixedCombatValues, "anomalyMasteryPct"),
                        denseCombatValue(fixedCombatValues, "anomalyMasteryFlat")
                            + masteryBonus
                            + (hasCond ? conditionalStatBonus(conditionalStats, "anomalyMasteryFlat", outPanelValue) : 0),
                    )
                    : 0
                const anomalyProficiency = needsAnomaly
                    ? outPanelValue("anomalyProficiency")
                        + denseCombatValue(fixedCombatValues, "anomalyProficiencyFlat")
                        + (initialFormulas.length ? initialFormulaBonus(initialFormulas, "anomalyProficiencyFlat", outPanelValue) : 0)
                        + (hasCond ? conditionalStatBonus(conditionalStats, "anomalyProficiencyFlat", outPanelValue) : 0)
                        + calculateMasteryConvertedProficiency(
                            anomalyMastery,
                            denseCombatValue(fixedCombatValues, "anomalyProficiencyPerMasteryAbove140"),
                        )
                    : 0
                const outAtk = needsAtk ? outPanelValue("atk") : 0
                let inCombatAtkDelta = needsAtk
                    ? denseCombatValue(fixedCombatValues, "atkFlat")
                        + (initialFormulas.length ? initialFormulaBonus(initialFormulas, "atkFlat", outPanelValue) : 0)
                        + (hasCond ? conditionalStatBonus(conditionalStats, "atkFlat", outPanelValue) : 0)
                        + Number(outBase.atk ?? 0) * (
                            denseCombatValue(fixedCombatValues, "atkPct")
                            + denseCombatValue(fixedCombatValues, "atkPctBase")
                        )
                        + outAtk * denseCombatValue(fixedCombatValues, "atkPctOutOfCombat")
                    : 0
                for (let i = 0; i < dynamicPlan.atkFormulas.length; i += 1) {
                    const f = dynamicPlan.atkFormulas[i]
                    inCombatAtkDelta += f.evaluate(readInlineDynamicSourceStat(f.sourceStat, rawCritRate, critDmg, anomalyProficiency))
                }
                const atk = needsAtk ? outAtk + inCombatAtkDelta : 0
                const outDef = needsDef ? outPanelValue("def") : 0
                const def = needsDef
                    ? outDef
                        + denseCombatValue(fixedCombatValues, "defFlat")
                        + (hasCond ? conditionalStatBonus(conditionalStats, "defFlat", outPanelValue) : 0)
                        + Number(outBase.def ?? 0) * (
                            denseCombatValue(fixedCombatValues, "defPct")
                            + denseCombatValue(fixedCombatValues, "defPctBase")
                        )
                        + outDef * denseCombatValue(fixedCombatValues, "defPctOutOfCombat")
                    : 0
                const penFlat = needsDefense
                    ? outPanelValue("penFlat")
                        + denseCombatValue(fixedCombatValues, "penFlat")
                        + (hasCond ? conditionalStatBonus(conditionalStats, "penFlat", outPanelValue) : 0)
                    : 0
                const penRatio = needsDefense
                    ? outPanelValue("penRatio")
                        + denseCombatValue(fixedCombatValues, "penRatio")
                        + (hasCond ? conditionalStatBonus(conditionalStats, "penRatio", outPanelValue) : 0)
                    : 0
                let dmgBonus = outPanelValue("dmgBonus")
                    + denseCombatValue(fixedCombatValues, "dmgBonus")
                    + (hasCond ? conditionalStatBonus(conditionalStats, "dmgBonus", outPanelValue) : 0)
                    + (initialFormulas.length ? initialFormulaBonus(initialFormulas, "dmgBonus", outPanelValue) : 0)
                for (let i = 0; i < dynamicPlan.defaultDmgFormulas.length; i += 1) {
                    const f = dynamicPlan.defaultDmgFormulas[i]
                    dmgBonus += f.evaluate(readInlineDynamicSourceStat(f.sourceStat, rawCritRate, critDmg, anomalyProficiency))
                }
                const allResIgnore = allResistanceFixedOne
                    ? 0
                    : outPanelValue(ALL_RES_IGNORE_KEY) + denseCombatValue(fixedCombatValues, ALL_RES_IGNORE_KEY)
                let sheerForce = 0
                if (needsSheer && compiledDamageTarget.isRuptureAgent) {
                    const outHp = outPanelValue("hp")
                    const inCombatHpDelta = denseCombatValue(fixedCombatValues, "hpFlat")
                        + (hasCond ? conditionalStatBonus(conditionalStats, "hpFlat", outPanelValue) : 0)
                        + Number(outBase.hp ?? 0) * (
                            denseCombatValue(fixedCombatValues, "hpPct")
                            + denseCombatValue(fixedCombatValues, "hpPctBase")
                        )
                        + outHp * denseCombatValue(fixedCombatValues, "hpPctOutOfCombat")
                    const outSheerForceFlat = outPanelValue("sheerForceFlat")
                    const outSheerForce = outOfCombatSheerForceFromRoundedValues(outHp, outAtk, outSheerForceFlat)
                    const combatSheerForceFlat = denseCombatValue(fixedCombatValues, "sheerForceFlat")
                    sheerForce = inCombatSheerForceFromDeltas(
                        outSheerForce,
                        inCombatHpDelta,
                        inCombatAtkDelta,
                        combatSheerForceFlat,
                    )
                }

                if (needsRelease) {
                    curAtk = atk
                    curAM = anomalyMastery
                    curAP = anomalyProficiency
                    curDmgBonus = dmgBonus
                    if (hasFormulaInterval) {
                        curLowerAM = calculateAnomalyMastery(
                            lowerOutPanelValue("anomalyMastery"),
                            denseCombatValue(fixedCombatValues, "anomalyMasteryPct"),
                            denseCombatValue(fixedCombatValues, "anomalyMasteryFlat") + lowerMasteryBonus,
                        )
                        curLowerAP = lowerOutPanelValue("anomalyProficiency")
                            + denseCombatValue(fixedCombatValues, "anomalyProficiencyFlat")
                            + (initialFormulas.length ? initialFormulaBonus(initialFormulas, "anomalyProficiencyFlat", lowerOutPanelValue) : 0)
                            + calculateMasteryConvertedProficiency(
                                curLowerAM,
                                denseCombatValue(fixedCombatValues, "anomalyProficiencyPerMasteryAbove140"),
                            )
                        const lowerOutAtk = lowerOutPanelValue("atk")
                        curLowerAtk = lowerOutAtk
                            + denseCombatValue(fixedCombatValues, "atkFlat")
                            + (initialFormulas.length ? initialFormulaBonus(initialFormulas, "atkFlat", lowerOutPanelValue) : 0)
                            + Number(outBase.atk ?? 0) * (
                                denseCombatValue(fixedCombatValues, "atkPct")
                                + denseCombatValue(fixedCombatValues, "atkPctBase")
                            )
                            + lowerOutAtk * denseCombatValue(fixedCombatValues, "atkPctOutOfCombat")
                        curLowerDmgBonus = lowerOutPanelValue("dmgBonus")
                            + denseCombatValue(fixedCombatValues, "dmgBonus")
                            + (initialFormulas.length ? initialFormulaBonus(initialFormulas, "dmgBonus", lowerOutPanelValue) : 0)
                    } else {
                        curLowerAtk = atk
                        curLowerAM = anomalyMastery
                        curLowerAP = anomalyProficiency
                        curLowerDmgBonus = dmgBonus
                    }
                }

                const dynamicCritValues = dynamicCritSources.length
                    ? dynamicCritSources.map(source =>
                        ((source.evaluate(outPanelValue("anomalyMastery")) * source.coverage) * source.modifierFactor))
                    : null
                const dynamicReleaseDamageValues = dynamicReleaseDamageSources.length
                    ? dynamicReleaseDamageSources.map(source =>
                        ((source.evaluate(outPanelValue("anomalyMastery")) * source.coverage) * source.modifierFactor))
                    : null
                let total = 0
                let cachedDamageKey = null
                let cachedElementDmg = 0
                let cachedResIgnoreKey = null
                let cachedElementResIgnore = 0
                for (let eventIndex = 0; eventIndex < compiledEvents.length; eventIndex += 1) {
                    const event = compiledEvents[eventIndex]
                    if (event.isLuminescence) {
                        const danInitialAtk = Math.max(0, outAtk)
                        const danAP = Math.max(0, anomalyProficiency)
                        const sharedAttack = Math.min(LUMINESCENCE_SHARE_RATE * danInitialAtk, LUMINESCENCE_SHARED_ATK_CAP)
                        const attackPool = event.teammateAttack + sharedAttack
                        const conversionCoefficient = 1.10 + event.cinemaTwoBonus + 0.0002 * danAP
                        const proficiencyMultiplier = 1 + event.alpha * danAP
                        const relativeFactor = proficiencyMultiplier * event.luminescenceRelativeDamageMultiplier
                        total += attackPool
                            * conversionCoefficient
                            * event.teamAnomalyDamageMultiplier
                            * Math.pow(relativeFactor, event.luminescenceDamageShare)
                        continue
                    }
                    if (event.damageKey !== cachedDamageKey) {
                        cachedDamageKey = event.damageKey
                        cachedElementDmg = outPanelValue(cachedDamageKey) + denseCombatValue(fixedCombatValues, cachedDamageKey)
                    }
                    const elementDmg = cachedElementDmg
                    let resistanceMultiplier = 1
                    if (!event.resistanceFixedOne) {
                        if (event.resIgnoreKey !== cachedResIgnoreKey) {
                            cachedResIgnoreKey = event.resIgnoreKey
                            cachedElementResIgnore = outPanelValue(cachedResIgnoreKey)
                                + denseCombatValue(fixedCombatValues, cachedResIgnoreKey)
                        }
                        const resIgnore = allResIgnore + cachedElementResIgnore + event.modifierResIgnore
                        resistanceMultiplier = clampNumber(
                            1 - (event.targetResistance - event.enemyResReduction - resIgnore),
                            0.01,
                            2,
                        )
                    }
                    let eventDynDmg = 0
                    for (let i = 0; i < dynamicPlan.eventDmgFormulas.length; i += 1) {
                        const f = dynamicPlan.eventDmgFormulas[i]
                        if (f.hitByEvent[eventIndex]) {
                            eventDynDmg += f.evaluate(readInlineDynamicSourceStat(f.sourceStat, rawCritRate, critDmg, anomalyProficiency))
                        }
                    }
                    let eventDynCritDmg = 0
                    for (let i = 0; i < dynamicPlan.eventCritDmgFormulas.length; i += 1) {
                        const f = dynamicPlan.eventCritDmgFormulas[i]
                        if (f.hitByEvent[eventIndex]) {
                            eventDynCritDmg += f.evaluate(readInlineDynamicSourceStat(f.sourceStat, rawCritRate, critDmg, anomalyProficiency))
                        }
                    }
                    if (event.kind === "sheer") {
                        const effectiveCritRate = clampNumber(critRate + event.targetedCritRateBonus, 0, 1)
                        const effectiveCritDmg = critDmg + event.targetedCritDmgBonus + eventDynCritDmg
                        const critMultiplier = event.critMode === "crit"
                            ? 1 + effectiveCritDmg
                            : event.critMode === "nonCrit"
                                ? 1
                                : effectiveCritRate * (1 + effectiveCritDmg) + (1 - effectiveCritRate)
                        total += sheerForce
                            * event.effectiveSkillMultiplier
                            * event.imbuementMultiplier
                            * event.finalDamageMultiplier
                            * critMultiplier
                            * (1 + dmgBonus + elementDmg + event.skillDamageBonus + eventDynDmg)
                            * resistanceMultiplier
                            * (1 + event.sheerDmgBonus)
                            * event.stunMultiplier
                            * event.damageScale
                            * event.count
                        continue
                    }
                    let defAfterReduction = event.targetDefenseAfterReduction
                    if (event.initialDefIgnoreFormulas.length) {
                        let dynDefIgnore = 0
                        for (let i = 0; i < event.initialDefIgnoreFormulas.length; i += 1) {
                            const f = event.initialDefIgnoreFormulas[i]
                            dynDefIgnore += f.evaluate(outPanelValue(f.sourceStat))
                        }
                        defAfterReduction = Math.max(
                            0,
                            event.rawTargetDefense * (1 - (event.staticDefReduction + dynDefIgnore)) - event.enemyDefFlatReduction,
                        )
                    }
                    const effectiveDefense = Math.max(
                        0,
                        defAfterReduction * (1 - (penRatio + event.targetedPenRatio)) - penFlat,
                    )
                    const defenseMultiplier = Math.min(1, event.levelCoefficient / (event.levelCoefficient + effectiveDefense))
                    if (event.kind === "direct") {
                        const effectiveCritRate = clampNumber(critRate + event.targetedCritRateBonus, 0, 1)
                        const effectiveCritDmg = critDmg + event.targetedCritDmgBonus + eventDynCritDmg
                        const critMultiplier = event.critMode === "crit"
                            ? 1 + effectiveCritDmg
                            : event.critMode === "nonCrit"
                                ? 1
                                : effectiveCritRate * (1 + effectiveCritDmg) + (1 - effectiveCritRate)
                        let eventSkillMultiplier = event.effectiveSkillMultiplier
                        if (dynamicPlan.eventSkillScaleFormulas.length) {
                            let dynScale = 0
                            for (let i = 0; i < dynamicPlan.eventSkillScaleFormulas.length; i += 1) {
                                const f = dynamicPlan.eventSkillScaleFormulas[i]
                                if (f.hitByEvent[eventIndex]) {
                                    dynScale += f.evaluate(readInlineDynamicSourceStat(f.sourceStat, rawCritRate, critDmg, anomalyProficiency))
                                }
                            }
                            if (dynScale !== 0) {
                                eventSkillMultiplier = Math.max(
                                    0,
                                    event.rawSkillMultiplier * (1 + event.staticSkillMultiplierScaleBonus + dynScale)
                                        + event.staticSkillMultiplierBonus,
                                )
                            }
                        }
                        total += (event.damageBasis === "anomalyProficiency" ? anomalyProficiency : atk)
                            * eventSkillMultiplier
                            * event.imbuementMultiplier
                            * event.finalDamageMultiplier
                            * (1 + dmgBonus + elementDmg + event.directDamageBonus + eventDynDmg)
                            * defenseMultiplier
                            * resistanceMultiplier
                            * event.stunMultiplier
                            * critMultiplier
                            * event.damageScale
                            * event.count
                        continue
                    }
                    if (event.kind === "sharp") {
                        const effectiveCritRate = clampNumber(
                            baseSharpCritRate + Number(event.targetedCritRateBonus ?? 0),
                            0,
                            sharpCritRateCap,
                        )
                        const laceration = Math.max(0, baseLacerationDmg + Number(event.lacerationDmgBonus ?? 0))
                        const p1 = Math.max(0, Math.min(1, effectiveCritRate))
                        const p2 = Math.max(0, Math.min(1, effectiveCritRate - 1))
                        const expectedCrit = (1 + p1 * laceration) * (1 + p2 * laceration)
                        const sharpCrit = event.critMode === "nonCrit"
                            ? 1
                            : event.critMode === "sharpCrit"
                                ? 1 + laceration
                                : event.critMode === "lacerationCrit"
                                    ? (1 + laceration) * (1 + laceration)
                                    : expectedCrit
                        total += def
                            * event.effectiveSkillMultiplier
                            * event.imbuementMultiplier
                            * event.finalDamageMultiplier
                            * (1 + dmgBonus + elementDmg + event.directDamageBonus + eventDynDmg)
                            * (1 + Number(event.sharpDmgBonus ?? 0))
                            * sharpCrit
                            * defenseMultiplier
                            * resistanceMultiplier
                            * event.stunMultiplier
                            * event.damageScale
                            * event.count
                        continue
                    }
                    const releaseBaseMultiplier = event.isRelease && hasFormulaInterval
                        ? evaluateAnomalyReleaseProfileInterval(event.releaseProfile, {
                            originalBaseMultiplier: Number(event.baseMultiplierPerProc ?? event.baseMultiplier ?? 0),
                            trigger: {
                                inCombatPanel: sharedInIntervalPanel,
                                outOfCombatPanel: sharedOutIntervalPanel,
                            },
                            cinemaLevel: event.cinemaLevel,
                            coreScalingRow: event.releaseCoreScalingRow,
                            releaseSkillMultiplier: event.releaseSkillMultiplier,
                            releaseModifiers: {
                                releaseProficiencyYieldBonus: event.releaseProficiencyYieldBonus,
                                releaseMultiplierBonus: event.releaseMultiplierBonus,
                            },
                            event,
                            eventElement: event.damageElement,
                        }).finalBaseMultiplier.max
                        : null
                    const effectiveBaseMultiplier = event.isRelease
                        ? Math.max(
                            0,
                            (releaseBaseMultiplier ?? compiledEventBaseMultiplier(
                                event,
                                event.durationBonusSeconds,
                                sharedInCombatPanel,
                                sharedOutOfCombatPanel,
                                {
                                    releaseProficiencyYieldBonus: event.releaseProficiencyYieldBonus,
                                    releaseMultiplierBonus: event.releaseMultiplierBonus,
                                },
                            )) + event.baseMultiplierBonus,
                        ) * event.baseMultiplierScale
                        : event.effectiveBaseMultiplier
                    const explicitCritConversion = Number(event.anomalyCritRatePerInitialMasteryAbove100 ?? 0)
                    const releaseMasteryCritRate = event.isRelease && explicitCritConversion !== 0
                        ? calculateInitialMasteryConvertedAnomalyCritRate(
                            outPanelValue("anomalyMastery"),
                            explicitCritConversion,
                        )
                        : event.isRelease && event.anomalyCritRate > 0
                            ? hasFormulaInterval && event.releaseProfile?.critRateBonusExpression
                                ? Math.max(0, evaluateReleaseExpressionInterval(event.releaseProfile.critRateBonusExpression, {
                                    trigger: {
                                        inCombatPanel: sharedInIntervalPanel,
                                        outOfCombatPanel: sharedOutIntervalPanel,
                                    },
                                    cinemaLevel: event.cinemaLevel,
                                    coreScalingRow: event.releaseCoreScalingRow,
                                    releaseSkillMultiplier: event.releaseSkillMultiplier,
                                    event,
                                    eventElement: event.damageElement,
                                }).max)
                                : releaseCritRateBonusForEvent(event, sharedInCombatPanel, sharedOutOfCombatPanel)
                            : 0
                    let dynamicCritRate = 0
                    if (dynamicCritValues) {
                        for (let sourceIndex = 0; sourceIndex < dynamicCritSources.length; sourceIndex += 1) {
                            if (dynamicCritSources[sourceIndex].hitByEvent[eventIndex]) {
                                dynamicCritRate += dynamicCritValues[sourceIndex]
                            }
                        }
                    }
                    for (let i = 0; i < dynamicPlan.eventAnomalyCritFormulas.length; i += 1) {
                        const f = dynamicPlan.eventAnomalyCritFormulas[i]
                        if (f.hitByEvent[eventIndex]) {
                            dynamicCritRate += f.evaluate(readInlineDynamicSourceStat(f.sourceStat, rawCritRate, critDmg, anomalyProficiency))
                        }
                    }
                    const anomalyCritMultiplier = anomalyCritMultiplierForMode(
                        event.anomalyCritRate + releaseMasteryCritRate + dynamicCritRate,
                        event.anomalyCritDmg,
                        event.critMode,
                        !event.isDisorder,
                    )
                    let dynamicAnomalyDamageBonus = 0
                    if (dynamicReleaseDamageValues && !event.isDisorder) {
                        for (let sourceIndex = 0; sourceIndex < dynamicReleaseDamageSources.length; sourceIndex += 1) {
                            if (dynamicReleaseDamageSources[sourceIndex].hitByEvent[eventIndex]) {
                                dynamicAnomalyDamageBonus += dynamicReleaseDamageValues[sourceIndex]
                            }
                        }
                    }
                    const anomalyProficiencyValue = Math.max(0, anomalyProficiency)
                    const baseDamage = event.additionalProficiencyMultiplier > 0
                        ? atk * effectiveBaseMultiplier + anomalyProficiencyValue * event.additionalProficiencyMultiplier
                        : atk * effectiveBaseMultiplier
                    total += baseDamage
                        * (1 + dmgBonus + elementDmg + event.skillDamageBonus + eventDynDmg)
                        * defenseMultiplier
                        * resistanceMultiplier
                        * event.stunMultiplier
                        * (anomalyProficiencyValue / 100)
                        * compiledDamageTarget.anomalyLevelMultiplier
                        * (event.anomalyDamageBonus + dynamicAnomalyDamageBonus)
                        * event.alienationMultiplier
                        * anomalyCritMultiplier
                        * event.damageScale
                        * event.count
                }
                scalarResult.selectedDmgBonus = dmgBonus
                scalarResult.finalDamage = total
                return scalarResult
            }

            return {
                releaseIntervalBound: compiledEvents.some(event => event.isRelease),
                scoreObjectiveScalar,
                scoreCombinedScalar(statValues = [], branchIndexedVector = null, suffixDenseVector = null, optimisticIndexedVector = null) {
                    return scoreObjectiveScalar(statValues, suffixDenseVector, branchIndexedVector, optimisticIndexedVector)
                },
            }
        }

        return {
            scoreKernel: "compiled-dense",
            panelStatIds: OUTPUT_PANEL_KEYS,
            scoreDense,
            compileForSetCounts(setCountValues = []) {
                const fixedSetCountValues = new Int16Array(setCountValues)
                const fixedOutOfCombatTarget = denseOutOfCombat.compileForSetCounts?.(fixedSetCountValues) ?? null
                const fixedCandidates = entries
                    .map((entry, index) => ({ entry, index }))
                    .filter(({ entry }) => entry.setIndex === null || Number(fixedSetCountValues[entry.setIndex] ?? 0) >= Number(entry.minSetCount ?? 0))
                const fixedExclusiveGroups = new Set()
                const fixedActiveEntryIndexes = fixedCandidates
                    .filter(({ entry }) => {
                        if (!entry.exclusiveGroup) return true
                        if (fixedExclusiveGroups.has(entry.exclusiveGroup)) return false
                        fixedExclusiveGroups.add(entry.exclusiveGroup)
                        return true
                    })
                    .map(({ index }) => index)
                const hasReleaseEvent = (compiledDamageTarget.events ?? []).some(event => event.isRelease)
                const hasDynamicOutOfCombatRequirements = fixedActiveEntryIndexes
                    .some(index => entries[index]?.hasOutOfCombatStatRequirements)
                const fixedCombatValues = new Float64Array(COMBAT_BONUS_KEYS.length)
                const fixedEntryFlags = new Uint8Array(entries.length)
                const conditionalStats = []
                let canInlineConditionalStats = true
                for (const entryIndex of fixedActiveEntryIndexes) {
                    const entry = entries[entryIndex]
                    fixedEntryFlags[entryIndex] = 1
                    if ((entry.damageModifiers ?? []).some(hasOutOfCombatStatRequirement)) {
                        canInlineConditionalStats = false
                    }
                    for (const stat of entry.stats ?? []) {
                        const req = outOfCombatStatRequirement(stat.requirement)
                        if (!req) {
                            addDenseCombatStat(fixedCombatValues, stat, entry.sourceType, null, null)
                            continue
                        }
                        const targetStat = canonicalBuffStat(stat.stat)
                        const calcValue = toCalcValue(targetStat, stat.value, stat.mode)
                        if (hasReleaseEvent
                            || req.min === null
                            || req.max !== null
                            || !INLINE_CONDITIONAL_PANEL_STATS.has(targetStat)
                            || !Number.isFinite(calcValue)
                            || calcValue < 0) {
                            canInlineConditionalStats = false
                        } else {
                            conditionalStats.push({
                                reqStat: req.stat,
                                min: req.min,
                                targetStat,
                                calcValue,
                            })
                        }
                    }
                }
                const allowObjectiveKernel = Boolean(fixedOutOfCombatTarget)
                    && (!hasDynamicOutOfCombatRequirements || (canInlineConditionalStats && !hasReleaseEvent))
                const fixedDirectKernel = allowObjectiveKernel
                    ? compileFixedDirectScoreKernel(fixedOutOfCombatTarget, fixedCombatValues, fixedEntryFlags, conditionalStats)
                    : null
                const fixedObjectiveKernel = fixedDirectKernel ?? (allowObjectiveKernel
                    ? compileFixedNonDirectObjectiveKernel(fixedOutOfCombatTarget, fixedCombatValues, fixedEntryFlags, conditionalStats)
                    : null)
                const activeDynamicFormulaEntries = dynamicFormulaEntries
                    .filter(entry => fixedEntryFlags[entry.entryIndex])
                const releaseIntervalBoundReason = !hasReleaseEvent || fixedObjectiveKernel?.releaseIntervalBound === true
                    ? null
                    : fixedObjectiveKernel
                        ? "interval-bound-unsafe"
                        : hasDynamicOutOfCombatRequirements
                            ? "dynamic-out-of-combat-requirement"
                            : activeDynamicFormulaEntries.some(entry => !entry.initialMasteryCrit && !entry.initialMasteryReleaseDamage)
                                ? "dynamic-formula-unsupported"
                                : "fixed-kernel-unavailable"
                return {
                    scoreKernel: fixedObjectiveKernel ? "compiled-objective-fixed-sets" : "compiled-dense-fixed-sets",
                    releaseIntervalBound: fixedObjectiveKernel?.releaseIntervalBound === true,
                    releaseIntervalBoundReason,
                    outOfCombatPanelValue: fixedOutOfCombatTarget
                        ? (key, statValues = [], suffixDenseVector = null, branchIndexedVector = null, optimisticIndexedVector = null) =>
                            fixedOutOfCombatTarget.panelValue(
                                statValues,
                                key,
                                suffixDenseVector,
                                branchIndexedVector,
                                optimisticIndexedVector,
                            )
                        : null,
                    scoreObjectiveScalar: fixedObjectiveKernel?.scoreObjectiveScalar,
                    scoreCombinedScalar: fixedObjectiveKernel?.scoreCombinedScalar,
                    scoreScalar(statValues = []) {
                        if (fixedDirectKernel
                            && !initialFormulaEntries.length
                            && !initialEventFormulaEntries.length
                            && !hasDynamicOutOfCombatRequirements
                            && !activeDynamicFormulaEntries.length) {
                            return fixedDirectKernel.scoreScalar(statValues)
                        }
                        const summary = scoreDense(
                            statValues,
                            fixedSetCountValues,
                            false,
                            fixedOutOfCombatTarget,
                            fixedActiveEntryIndexes,
                            hasDynamicOutOfCombatRequirements ? null : fixedCombatValues,
                            hasDynamicOutOfCombatRequirements ? null : fixedEntryFlags,
                        )
                        scalarResult.outOfCombatPanelValues = summary.outOfCombatPanelValues
                        scalarResult.selectedDmgBonus = summary.selectedDmgBonus
                        scalarResult.finalDamage = summary.finalDamage
                        return scalarResult
                    },
                }
            },
        }
    }

    function scoreOnlyFromPreparedSummary(outOfCombat, { setCounts = new Map(), getSetCount = null, useCompiledDamage = true } = {}) {
        const bonusTotals = createCombatBonusTotals()
        const activeEffects = null
        const ignoredEffects = null
        const exclusiveGroups = new Set()
        const readSetCount = typeof getSetCount === "function"
            ? getSetCount
            : setId => setCounts.get(setId) ?? 0
        const activeBuffModifiers = collectActiveBuffModifiers({
            activeCatalogBuffs,
            activeAgentBuffs,
            activeCurrentWEngineEntries,
            activeTeamWEngineEntries,
            activeDriveDisc4pcIds,
            teammateDriveDiscSetIds,
            driveDiscSets,
            setCounts,
            getSetCount: readSetCount,
            currentWEngineRequirement,
            agent,
        })

        for (const buff of activeCatalogBuffs) {
            applyCombatEffect({
                bonusTotals,
                agent,
                effect: buff,
                key: buff.id,
                name: buff.name,
                sourceType: buff.sourceType ?? "manual",
                conditionLabel: buff.conditionLabel,
                outOfCombat,
                runtimeInput: combatBuffRuntimeInput(buff, runtimeInputs),
                buffModifiers: activeBuffModifiers,
                activeEffects,
                ignoredEffects,
            })
        }

        for (const entry of activeAgentBuffs) {
            applyCombatEffect({
                bonusTotals,
                agent,
                effect: entry.buff,
                key: entry.id,
                name: entry.buff.name,
                sourceType: "self",
                conditionLabel: entry.buff.conditionLabel,
                outOfCombat,
                runtimeInput: runtimeInputs[entry.id],
                buffModifiers: activeBuffModifiers,
                activeEffects,
                ignoredEffects,
            })
        }

        for (const entry of activeCurrentWEngineEntries) {
            if (entry.requiresCurrentWearer && currentWEngineRequirement && currentWEngineRequirement !== agent.specialty) {
                continue
            }

            applyCombatEffect({
                bonusTotals,
                agent,
                effect: entry.effect,
                key: entry.key,
                name: entry.effect.name ?? entry.name,
                sourceType: entry.sourceType,
                conditionLabel: entry.conditionLabel,
                outOfCombat,
                runtimeInput: runtimeInputs[entry.key],
                buffModifiers: activeBuffModifiers,
                activeEffects,
                ignoredEffects,
            })
        }

        for (const entry of activeTeamWEngineEntries) {
            applyCombatEffect({
                bonusTotals,
                agent,
                effect: entry.teamBuff,
                key: entry.key,
                name: entry.teamBuff?.name ?? wEngineEffectData(entry.sourceWEngine)?.name ?? entry.sourceWEngine.name,
                sourceType: "wEngineTeam",
                conditionLabel: entry.teamBuff?.condition,
                outOfCombat,
                runtimeInput: runtimeInputs[entry.key],
                buffModifiers: activeBuffModifiers,
                activeEffects,
                ignoredEffects,
            })
        }

        for (const [setId, set] of driveDiscSets) {
            if (readSetCount(setId) < 2) continue
            const effect = driveDiscTwoPieceCombatBuff(set)
            if (!effect) continue
            applyCombatEffect({
                bonusTotals,
                agent,
                effect,
                key: driveDisc2pcKey(setId),
                name: set.name,
                sourceType: "driveDisc2pc",
                outOfCombat,
                runtimeInput: runtimeInputs[driveDisc2pcKey(setId)],
                buffModifiers: activeBuffModifiers,
                activeEffects,
                ignoredEffects,
            })
        }

        for (const activeId of activeDriveDisc4pcIds) {
            const rawKey = String(activeId).slice("driveDisc4pc:".length)
            const [setId, part = "self"] = rawKey.split(".")
            const set = driveDiscSets.get(setId)
            const count = readSetCount(setId)
            if (!set || count < 4) {
                continue
            }

            const effect = part === "team"
                ? driveDiscFourPieceTeamBuff(set)
                : driveDiscFourPieceSelfBuff(set)
            if (!driveDiscWearerRequirementMatches(effect, agent)) {
                continue
            }
            applyCombatEffect({
                bonusTotals,
                agent,
                effect,
                key: activeId,
                name: set.name,
                sourceType: part === "team" ? "driveDisc4pcTeam" : "driveDisc4pc",
                conditionLabel: effect?.condition,
                outOfCombat,
                runtimeInput: runtimeInputs[activeId],
                buffModifiers: activeBuffModifiers,
                activeEffects,
                ignoredEffects,
                exclusiveGroups,
            })
        }

        teammateDriveDiscSetIds.forEach((setId, index) => {
            if (!setId) {
                return
            }

            const key = `teammateDriveDisc4pc:${index + 1}:${setId}`
            const set = driveDiscSets.get(setId)
            if (!set) {
                return
            }

            const teamBuff = driveDiscFourPieceTeamBuff(set)
            applyCombatEffect({
                bonusTotals,
                agent,
                effect: teamBuff,
                key,
                name: set.name,
                sourceType: "driveDisc4pcTeam",
                conditionLabel: teamBuff?.condition,
                outOfCombat,
                runtimeInput: runtimeInputs[key] ?? runtimeInputs[`teammateDriveDisc4pc:${setId}`],
                buffModifiers: activeBuffModifiers,
                activeEffects,
                ignoredEffects,
                exclusiveGroups,
            })
        })

        for (const entry of activeManualEntries) {
            applyCombatEffect({
                bonusTotals,
                agent,
                effect: entry.effect,
                key: entry.key,
                name: entry.name,
                sourceType: "manual",
                conditionLabel: null,
                outOfCombat,
                runtimeInput: entry.runtimeInput,
                buffModifiers: activeBuffModifiers,
                activeEffects,
                ignoredEffects,
            })
        }
        for (const entry of activeManualEffectEntries) {
            applyCombatEffect({
                bonusTotals,
                agent,
                effect: entry.effect,
                key: entry.key,
                name: entry.name,
                sourceType: "manual",
                conditionLabel: null,
                outOfCombat,
                runtimeInput: entry.runtimeInput,
                buffModifiers: activeBuffModifiers,
                activeEffects,
                ignoredEffects,
            })
        }

        const inCombatPanel = applyDynamicCombatFormulas(agent, outOfCombat, bonusTotals)
        const effectiveBonusTotals = inCombatPanel.bonusTotals ?? bonusTotals
        return {
            panel: inCombatPanel.panel,
            outOfCombatPanel: outOfCombat.panel,
            selectedDmgBonus: inCombatPanel.selectedDmgBonus,
            dynamicDmgBonus: inCombatPanel.dynamicDmgBonus,
            dynamicFormulaResults: inCombatPanel.dynamicFormulaResults,
            finalDamage: useCompiledDamage
                ? calculateCompiledDamageScoreValue({
                    agent,
                    panel: inCombatPanel.panel,
                    outOfCombatPanel: outOfCombat.panel,
                    bonusTotals: effectiveBonusTotals,
                    compiledDamageTarget,
                })
                : calculateDamageTotalFinalValue({
                    agent,
                    panel: inCombatPanel.panel,
                    outOfCombatPanel: outOfCombat.panel,
                    bonusTotals: effectiveBonusTotals,
                    damageRequest: normalizedDamageInput,
                }),
        }
    }

    function calculateFromPreparedSummary(outOfCombat, setCounts = new Map(), { driveDiscs = [], round = true } = {}) {
        const bonusTotals = createCombatBonusTotals()
        const activeEffects = []
        const ignoredEffects = []
        const exclusiveGroups = new Set()

        const activeBuffModifiers = collectActiveBuffModifiers({
            activeCatalogBuffs,
            activeAgentBuffs,
            activeCurrentWEngineEntries,
            activeTeamWEngineEntries,
            activeDriveDisc4pcIds,
            teammateDriveDiscSetIds,
            driveDiscSets,
            setCounts,
            currentWEngineRequirement,
            agent,
        })

        for (const buff of activeCatalogBuffs) {
            applyCombatEffect({
                bonusTotals,
                agent,
                effect: buff,
                key: buff.id,
                name: buff.name,
                sourceType: buff.sourceType ?? "manual",
                conditionLabel: buff.conditionLabel,
                outOfCombat,
                runtimeInput: combatBuffRuntimeInput(buff, runtimeInputs),
                buffModifiers: activeBuffModifiers,
                activeEffects,
                ignoredEffects,
            })
        }

        for (const entry of activeAgentBuffs) {
            applyCombatEffect({
                bonusTotals,
                agent,
                effect: entry.buff,
                key: entry.id,
                name: entry.name,
                sourceType: "self",
                conditionLabel: entry.conditionLabel,
                outOfCombat,
                runtimeInput: runtimeInputs[entry.id],
                buffModifiers: activeBuffModifiers,
                activeEffects,
                ignoredEffects,
            })
        }

        for (const entry of activeCurrentWEngineEntries) {
            if (entry.requiresCurrentWearer && currentWEngineRequirement && currentWEngineRequirement !== agent.specialty) {
                ignoredEffects.push({
                    key: entry.key,
                    sourceType: entry.sourceType,
                    reason: "specialtyMismatch",
                })
                continue
            }

            applyCombatEffect({
                bonusTotals,
                agent,
                effect: entry.effect,
                key: entry.key,
                name: entry.effect.name ?? entry.name,
                sourceType: entry.sourceType,
                conditionLabel: entry.conditionLabel,
                outOfCombat,
                runtimeInput: runtimeInputs[entry.key],
                buffModifiers: activeBuffModifiers,
                activeEffects,
                ignoredEffects,
            })
        }

        for (const entry of activeTeamWEngineEntries) {
            applyCombatEffect({
                bonusTotals,
                agent,
                effect: entry.teamBuff,
                key: entry.key,
                name: entry.teamBuff?.name ?? wEngineEffectData(entry.sourceWEngine)?.name ?? entry.sourceWEngine.name,
                sourceType: "wEngineTeam",
                conditionLabel: entry.teamBuff?.condition,
                outOfCombat,
                runtimeInput: runtimeInputs[entry.key],
                buffModifiers: activeBuffModifiers,
                activeEffects,
                ignoredEffects,
            })
        }

        for (const [setId, set] of driveDiscSets) {
            if ((setCounts.get(setId) ?? 0) < 2) continue
            const effect = driveDiscTwoPieceCombatBuff(set)
            if (!effect) continue
            applyCombatEffect({
                bonusTotals,
                agent,
                effect,
                key: driveDisc2pcKey(setId),
                name: set.name,
                sourceType: "driveDisc2pc",
                outOfCombat,
                runtimeInput: runtimeInputs[driveDisc2pcKey(setId)],
                buffModifiers: activeBuffModifiers,
                activeEffects,
                ignoredEffects,
            })
        }

        for (const activeId of activeDriveDisc4pcIds) {
            const rawKey = String(activeId).slice("driveDisc4pc:".length)
            const [setId, part = "self"] = rawKey.split(".")
            const set = driveDiscSets.get(setId)
            const count = setCounts.get(setId) ?? 0
            const effect = part === "team"
                ? driveDiscFourPieceTeamBuff(set)
                : driveDiscFourPieceSelfBuff(set)
            const sourceType = part === "team" ? "driveDisc4pcTeam" : "driveDisc4pc"

            if (!set) {
                ignoredEffects.push({
                    key: activeId,
                    sourceType,
                    reason: "missingSet",
                })
                continue
            }

            if (count < 4) {
                ignoredEffects.push({
                    key: activeId,
                    sourceType,
                    reason: "notEquipped4pc",
                })
                continue
            }

            if (!driveDiscWearerRequirementMatches(effect, agent)) {
                ignoredEffects.push({
                    key: activeId,
                    sourceType,
                    reason: "specialtyMismatch",
                })
                continue
            }

            applyCombatEffect({
                bonusTotals,
                agent,
                effect,
                key: activeId,
                name: set.name,
                sourceType,
                conditionLabel: effect?.condition,
                outOfCombat,
                runtimeInput: runtimeInputs[activeId],
                buffModifiers: activeBuffModifiers,
                activeEffects,
                ignoredEffects,
                exclusiveGroups,
            })
        }

        teammateDriveDiscSetIds.forEach((setId, index) => {
            if (!setId) {
                return
            }

            const key = `teammateDriveDisc4pc:${index + 1}:${setId}`
            const set = driveDiscSets.get(setId)
            if (!set) {
                ignoredEffects.push({
                    key,
                    sourceType: "driveDisc4pcTeam",
                    reason: "missingSet",
                })
                return
            }

            const teamBuff = driveDiscFourPieceTeamBuff(set)
            applyCombatEffect({
                bonusTotals,
                agent,
                effect: teamBuff,
                key,
                name: set.name,
                sourceType: "driveDisc4pcTeam",
                conditionLabel: teamBuff?.condition,
                outOfCombat,
                runtimeInput: runtimeInputs[key] ?? runtimeInputs[`teammateDriveDisc4pc:${setId}`],
                buffModifiers: activeBuffModifiers,
                activeEffects,
                ignoredEffects,
                exclusiveGroups,
            })
        })

        for (const entry of activeManualEntries) {
            applyCombatEffect({
                bonusTotals,
                agent,
                effect: entry.effect,
                key: entry.key,
                name: entry.name,
                sourceType: "manual",
                conditionLabel: null,
                outOfCombat,
                runtimeInput: entry.runtimeInput,
                buffModifiers: activeBuffModifiers,
                activeEffects,
                ignoredEffects,
            })
        }
        for (const entry of activeManualEffectEntries) {
            applyCombatEffect({
                bonusTotals,
                agent,
                effect: entry.effect,
                key: entry.key,
                name: entry.name,
                sourceType: "manual",
                conditionLabel: null,
                outOfCombat,
                runtimeInput: entry.runtimeInput,
                buffModifiers: activeBuffModifiers,
                activeEffects,
                ignoredEffects,
            })
        }

        const inCombatPanel = applyDynamicCombatFormulas(agent, outOfCombat, bonusTotals)
        const effectiveBonusTotals = inCombatPanel.bonusTotals ?? bonusTotals
        const flatFromPct = combatFlatFromPct(effectiveBonusTotals, outOfCombat)
        const damage = calculateDamageWhiteBox({
            catalog,
            agent,
            panel: inCombatPanel.panel,
            outOfCombatPanel: outOfCombat.panel,
            selectedDmgBonus: inCombatPanel.selectedDmgBonus,
            bonusTotals: effectiveBonusTotals,
            input: input.damage,
            skillOptions: {
                coreSkillLevel: input.coreSkillLevel,
                cinemaLevel: input.cinemaLevel,
                potentialLevel,
                outOfCombatBaseAtk: outOfCombat.base?.atk,
                buffModifiers: activeBuffModifiers,
                emberActiveCinemaLevels,
            },
            whiteBoxContext: { activeEffects, outOfCombat, agent, wEngine, wEngines: catalog.wEnginesMap, driveDiscs, driveDiscSets },
        })

        const result = {
            outOfCombat,
            inCombat: {
                panel: inCombatPanel.panel,
                selectedDmgBonus: inCombatPanel.selectedDmgBonus,
                buffTotals: effectiveBonusTotals,
                dynamicDmgBonus: inCombatPanel.dynamicDmgBonus,
                dynamicFormulaResults: inCombatPanel.dynamicFormulaResults,
                activeEffects,
                ignoredEffects,
                breakdown: {
                    flatFromPct,
                    ...inCombatAtkBreakdown(outOfCombat, effectiveBonusTotals, inCombatPanel.panel),
                    ...inCombatDefBreakdown(outOfCombat, effectiveBonusTotals, inCombatPanel.panel),
                    basis: {
                        base: outOfCombat.base,
                        outOfCombatPanel: outOfCombat.panel,
                    },
                },
            },
            damage,
        }

        return round === false ? result : roundNumbers(result)
    }

    return {
        compiledScoreOnly: true,
        compileDensePanelScoreTarget,
        optimizerStatMetadata,
        calculate(driveDiscs = [], options = {}) {
            const outOfCombat = outOfCombatCalculator.calculate(driveDiscs, { round: false })
            const setCounts = new Map()
            for (const disc of driveDiscs) {
                if (!disc.setId) {
                    continue
                }

                setCounts.set(disc.setId, (setCounts.get(disc.setId) ?? 0) + 1)
            }
            return calculateFromPreparedSummary(outOfCombat, setCounts, {
                driveDiscs,
                round: options.round !== false,
            })
        },
        calculateFromPreparedPanel(outOfCombat, setCounts = new Map(), options = {}) {
            return calculateFromPreparedSummary(outOfCombat, setCounts, {
                driveDiscs: [],
                round: options.round !== false,
            })
        },
        scoreFromPreparedPanel(outOfCombat, setCounts = new Map(), options = {}) {
            return scoreOnlyFromPreparedSummary(outOfCombat, {
                setCounts,
                useCompiledDamage: options.useCompiledDamage !== false,
            })
        },
        scoreOnlyFromSummary(statTotals = new Map(), setCounts = new Map()) {
            const outOfCombat = outOfCombatCalculator.calculateFromSummary(statTotals, setCounts, { round: false, scoreOnly: true })
            return scoreOnlyFromPreparedSummary(outOfCombat, { setCounts })
        },
        scoreOnlyFromSummaryLegacy(statTotals = new Map(), setCounts = new Map()) {
            const outOfCombat = outOfCombatCalculator.calculateFromSummary(statTotals, setCounts, { round: false, scoreOnly: true })
            return scoreOnlyFromPreparedSummary(outOfCombat, { setCounts, useCompiledDamage: false })
        },
        scoreOnlyFromIndexedSummary(statValues = [], statIds = [], setCountValues = [], setIds = [], setIndexById = null) {
            const outOfCombat = outOfCombatCalculator.calculateFromIndexedSummary(
                statValues,
                statIds,
                setCountValues,
                setIds,
                setIndexById,
                { round: false, scoreOnly: true },
            )
            return scoreOnlyFromPreparedSummary(outOfCombat, {
                getSetCount: indexedSetCountGetter(setCountValues, setIds, setIndexById),
            })
        },
        scoreFromSummary(statTotals = new Map(), setCounts = new Map()) {
            return this.scoreOnlyFromSummary(statTotals, setCounts)
        },
    }
}

export function calculateInCombatPanel(catalog, input) {
    const agent = catalog.agentsMap?.get(input.agentId) ?? catalog.agents.find(item => item.id === input.agentId)
    if (!agent) {
        throw new Error(`Unknown agent: ${input.agentId}`)
    }

    const rawWEngine = catalog.wEnginesMap?.get(input.wEngineId) ?? catalog.wEngines.find(item => item.id === input.wEngineId)
    if (!rawWEngine) {
        throw new Error(`Unknown W-Engine: ${input.wEngineId}`)
    }
    const wEngine = materializeWEngineForModificationLevel(rawWEngine, input.wEngineModificationLevel)

    const driveDiscSets = catalog.driveDiscSetsMap ?? new Map(catalog.driveDiscSets.map(item => [item.id, item]))
    const driveDiscs = Array.isArray(input.driveDiscs) ? input.driveDiscs : []
    const combatInput = input.combatBuffs ?? input.combat ?? {}
    const activeBuffIds = new Set(
        (Array.isArray(combatInput.activeBuffIds) ? combatInput.activeBuffIds : [])
            .map(id => normalizeWEngineBuffKey(catalog, id)),
    )
    const teammateDriveDiscSetIds = Array.isArray(combatInput.teammateDriveDiscSetIds)
        ? combatInput.teammateDriveDiscSetIds
        : []
    const manualStats = Array.isArray(combatInput.manualStats) ? combatInput.manualStats : []
    const manualEffects = Array.isArray(combatInput.manualEffects) ? combatInput.manualEffects : []
    const rawRuntimeInputs = normalizeWEngineKeyedRecord(catalog, combatInput.runtimeInputs)
    const wEngineTeamModificationLevels = wEngineTeamModificationLevelMap(catalog, combatInput)

    const outOfCombat = calculateOutOfCombatPanel(catalog, input)
    const bonusTotals = createCombatBonusTotals()
    const activeEffects = []
    const ignoredEffects = []
    const exclusiveGroups = new Set()
    const activeCatalogBuffs = activeCatalogBuffsForInput(catalog, activeBuffIds, combatInput)
    const potentialLevel = normalizePotentialLevel(agent, input.potentialLevel)
    const allAgentBuffEntries = agentCombatBuffEntries(agent, input.coreSkillLevel, potentialLevel)
    const runtimeInputs = synchronizeSharedStackGroupRuntimeInputs(allAgentBuffEntries, rawRuntimeInputs, { activeBuffIds })
    const activeAgentBuffs = allAgentBuffEntries
        .filter(entry => activeBuffIds.has(entry.id))
    const currentWEngineRequirement = wEngineEffectData(wEngine)?.requirement?.specialty ?? wEngine.specialty
    const activeCurrentWEngineEntries = wEngineCombatBuffEntries(wEngine).filter(entry => activeBuffIds.has(entry.key))
    const appliedWEngineKeys = new Set(activeCurrentWEngineEntries.map(entry => entry.key))
    // External team W-Engine Buffs represent another wearer that has already met its specialty/trigger requirements.
    const activeTeamWEngineEntries = (catalog.wEngines ?? [])
        .map(sourceWEngine => materializedTeamWEngineEntry(sourceWEngine, wEngineTeamModificationLevels))
        .filter(entry => activeBuffIds.has(entry.key) && !appliedWEngineKeys.has(entry.key))
    const activeDriveDisc4pcIds = [...activeBuffIds].filter(activeId => String(activeId).startsWith("driveDisc4pc:"))
    const setCounts = new Map()
    for (const disc of driveDiscs) {
        if (!disc.setId) {
            continue
        }

        setCounts.set(disc.setId, (setCounts.get(disc.setId) ?? 0) + 1)
    }
    const activeBuffModifiers = collectActiveBuffModifiers({
        activeCatalogBuffs,
        activeAgentBuffs,
        activeCurrentWEngineEntries,
        activeTeamWEngineEntries,
        activeDriveDisc4pcIds,
        teammateDriveDiscSetIds,
        driveDiscSets,
        setCounts,
        currentWEngineRequirement,
        agent,
    })

    for (const buff of activeCatalogBuffs) {
        applyCombatEffect({
            bonusTotals,
            agent,
            effect: buff,
            key: buff.id,
            name: buff.name,
            sourceType: buff.sourceType ?? "manual",
            conditionLabel: buff.conditionLabel,
            outOfCombat,
            runtimeInput: combatBuffRuntimeInput(buff, runtimeInputs),
            buffModifiers: activeBuffModifiers,
            activeEffects,
            ignoredEffects,
        })
    }

    for (const entry of activeAgentBuffs) {
        applyCombatEffect({
            bonusTotals,
            agent,
            effect: entry.buff,
            key: entry.id,
            name: entry.name,
            sourceType: "self",
            conditionLabel: entry.conditionLabel,
            outOfCombat,
            runtimeInput: runtimeInputs[entry.id],
            buffModifiers: activeBuffModifiers,
            activeEffects,
            ignoredEffects,
        })
    }

    for (const entry of activeCurrentWEngineEntries) {
        if (entry.requiresCurrentWearer && currentWEngineRequirement && currentWEngineRequirement !== agent.specialty) {
            ignoredEffects.push({
                key: entry.key,
                sourceType: entry.sourceType,
                reason: "specialtyMismatch",
            })
            continue
        }

        applyCombatEffect({
            bonusTotals,
            agent,
            effect: entry.effect,
            key: entry.key,
            name: entry.effect.name ?? entry.name,
            sourceType: entry.sourceType,
            conditionLabel: entry.conditionLabel,
            outOfCombat,
            runtimeInput: runtimeInputs[entry.key],
            buffModifiers: activeBuffModifiers,
            activeEffects,
            ignoredEffects,
        })
    }

    for (const entry of activeTeamWEngineEntries) {
        applyCombatEffect({
            bonusTotals,
            agent,
            effect: entry.teamBuff,
            key: entry.key,
            name: entry.teamBuff?.name ?? wEngineEffectData(entry.sourceWEngine)?.name ?? entry.sourceWEngine.name,
            sourceType: "wEngineTeam",
            conditionLabel: entry.teamBuff?.condition,
            outOfCombat,
            runtimeInput: runtimeInputs[entry.key],
            buffModifiers: activeBuffModifiers,
            activeEffects,
            ignoredEffects,
        })
    }

    for (const [setId, set] of driveDiscSets) {
        if ((setCounts.get(setId) ?? 0) < 2) continue
        const effect = driveDiscTwoPieceCombatBuff(set)
        if (!effect) continue
        applyCombatEffect({
            bonusTotals,
            agent,
            effect,
            key: driveDisc2pcKey(setId),
            name: set.name,
            sourceType: "driveDisc2pc",
            outOfCombat,
            runtimeInput: runtimeInputs[driveDisc2pcKey(setId)],
            buffModifiers: activeBuffModifiers,
            activeEffects,
            ignoredEffects,
        })
    }

    for (const activeId of activeDriveDisc4pcIds) {
        const rawKey = activeId.slice("driveDisc4pc:".length)
        const [setId, part = "self"] = rawKey.split(".")
        const set = driveDiscSets.get(setId)
        const count = setCounts.get(setId) ?? 0
        const effect = part === "team"
            ? driveDiscFourPieceTeamBuff(set)
            : driveDiscFourPieceSelfBuff(set)
        const sourceType = part === "team" ? "driveDisc4pcTeam" : "driveDisc4pc"

        if (!set) {
            ignoredEffects.push({
                key: activeId,
                sourceType,
                reason: "missingSet",
            })
            continue
        }

        if (count < 4) {
            ignoredEffects.push({
                key: activeId,
                sourceType,
                reason: "notEquipped4pc",
            })
            continue
        }

        if (!driveDiscWearerRequirementMatches(effect, agent)) {
            ignoredEffects.push({
                key: activeId,
                sourceType,
                reason: "specialtyMismatch",
            })
            continue
        }

        applyCombatEffect({
            bonusTotals,
            agent,
            effect,
            key: activeId,
            name: set.name,
            sourceType,
            conditionLabel: effect?.condition,
            outOfCombat,
            runtimeInput: runtimeInputs[activeId],
            buffModifiers: activeBuffModifiers,
            activeEffects,
            ignoredEffects,
            exclusiveGroups,
        })
    }

    teammateDriveDiscSetIds.forEach((setId, index) => {
        if (!setId) {
            return
        }

        const key = `teammateDriveDisc4pc:${index + 1}:${setId}`
        const set = driveDiscSets.get(setId)
        if (!set) {
            ignoredEffects.push({
                key,
                sourceType: "driveDisc4pcTeam",
                reason: "missingSet",
            })
            return
        }

        const teamBuff = driveDiscFourPieceTeamBuff(set)
        applyCombatEffect({
            bonusTotals,
            agent,
            effect: teamBuff,
            key,
            name: set.name,
            sourceType: "driveDisc4pcTeam",
            conditionLabel: teamBuff?.condition,
            outOfCombat,
            runtimeInput: runtimeInputs[key] ?? runtimeInputs[`teammateDriveDisc4pc:${setId}`],
            buffModifiers: activeBuffModifiers,
            activeEffects,
            ignoredEffects,
            exclusiveGroups,
        })
    })

    manualStats.forEach((item, index) => {
        const value = Number(item?.value ?? 0)
        if (!item?.stat || !Number.isFinite(value) || value === 0) {
            return
        }

        const key = item.id ? `manual:${item.id}` : `manual:${index + 1}`
        const ruleId = String(item.ruleId ?? item.id ?? `manual-stat-${index + 1}`)
        const runtimeInput = item.runtimeInput
            ?? (item.buffId ? runtimeInputs[item.buffId] : undefined)
            ?? (item.id ? runtimeInputs[item.id] : undefined)
            ?? {}
        applyCombatEffect({
            bonusTotals,
            agent,
            effect: {
                scope: "inCombat",
                condition: null,
                effects: [
                    {
                        id: ruleId,
                        type: "fixed",
                        stat: item.stat,
                        value,
                        mode: item.mode ?? "flat",
                        basis: item.basis ?? null,
                        target: { kind: "default" },
                        label: null,
                        ...(item.coverage ? { coverage: item.coverage } : {}),
                    },
                ],
            },
            key,
            name: {
                zhCN: item.label ?? "手动修正",
                en: item.label ?? "Manual Correction",
            },
            sourceType: "manual",
            conditionLabel: null,
            outOfCombat,
            runtimeInput,
            buffModifiers: activeBuffModifiers,
            activeEffects,
            ignoredEffects,
        })
    })
    manualEffects.forEach((item, index) => {
        const effects = Array.isArray(item?.effects) ? item.effects : []
        if (!effects.length) {
            return
        }

        const key = item.id ? `manualEffect:${item.id}` : `manualEffect:${index + 1}`
        const runtimeInput = item.runtimeInput
            ?? (item.buffId ? runtimeInputs[item.buffId] : undefined)
            ?? (item.id ? runtimeInputs[item.id] : undefined)
            ?? {}
        applyCombatEffect({
            bonusTotals,
            agent,
            effect: {
                scope: "inCombat",
                condition: null,
                ...(item.coverage ? { coverage: item.coverage } : {}),
                effects,
            },
            key,
            name: {
                zhCN: item.label ?? item.name ?? "手动修正",
                en: item.label ?? item.name ?? "Manual Correction",
            },
            sourceType: "manual",
            conditionLabel: null,
            outOfCombat,
            runtimeInput,
            buffModifiers: activeBuffModifiers,
            activeEffects,
            ignoredEffects,
        })
    })

    const inCombatPanel = applyDynamicCombatFormulas(agent, outOfCombat, bonusTotals)
    const effectiveBonusTotals = inCombatPanel.bonusTotals ?? bonusTotals
    const flatFromPct = combatFlatFromPct(effectiveBonusTotals, outOfCombat)
    const damage = calculateDamageWhiteBox({
        catalog,
        agent,
        panel: inCombatPanel.panel,
        outOfCombatPanel: outOfCombat.panel,
        selectedDmgBonus: inCombatPanel.selectedDmgBonus,
        bonusTotals: effectiveBonusTotals,
        input: input.damage,
        skillOptions: {
            coreSkillLevel: input.coreSkillLevel,
            cinemaLevel: input.cinemaLevel,
            potentialLevel,
            outOfCombatBaseAtk: outOfCombat.base?.atk,
            buffModifiers: activeBuffModifiers,
            emberActiveCinemaLevels: resolveEmberActiveCinemaLevels(agent, input.cinemaLevel, combatInput),
        },
        whiteBoxContext: {
            activeEffects,
            outOfCombat,
            agent,
            wEngine,
            wEngines: catalog.wEnginesMap,
            driveDiscs,
            driveDiscSets,
        },
    })

    return roundNumbers({
        outOfCombat,
        inCombat: {
            panel: inCombatPanel.panel,
            selectedDmgBonus: inCombatPanel.selectedDmgBonus,
            buffTotals: effectiveBonusTotals,
            dynamicDmgBonus: inCombatPanel.dynamicDmgBonus,
            dynamicFormulaResults: inCombatPanel.dynamicFormulaResults,
            activeEffects,
            ignoredEffects,
            breakdown: {
                flatFromPct,
                ...inCombatAtkBreakdown(outOfCombat, effectiveBonusTotals, inCombatPanel.panel),
                ...inCombatDefBreakdown(outOfCombat, effectiveBonusTotals, inCombatPanel.panel),
                basis: {
                    base: outOfCombat.base,
                    outOfCombatPanel: outOfCombat.panel,
                },
            },
        },
        damage,
    })
}

export function resolvePreparedPanelBaseContext(catalog, input) {
    const agent = catalog.agentsMap?.get(input.agentId) ?? catalog.agents.find(item => item.id === input.agentId)
    if (!agent) {
        throw new Error(`Unknown agent: ${input.agentId}`)
    }

    const rawWEngine = catalog.wEnginesMap?.get(input.wEngineId) ?? catalog.wEngines.find(item => item.id === input.wEngineId)
    if (!rawWEngine) {
        throw new Error(`Unknown W-Engine: ${input.wEngineId}`)
    }
    const wEngine = materializeWEngineForModificationLevel(rawWEngine, input.wEngineModificationLevel)
    const driveDiscSets = catalog.driveDiscSetsMap ?? new Map((catalog.driveDiscSets ?? []).map(item => [item.id, item]))
    const coreSkill = collectCoreSkillBonuses(agent, input.coreSkillLevel)
    const base = {
        hp: Number(agent.level60.hpBase ?? 0) + coreSkill.baseAdditions.hp,
        atk: Number(agent.level60.atkBase ?? 0) + wEngineBaseValue(wEngine, "atk") + coreSkill.baseAdditions.atk,
        def: Number(agent.level60.defBase ?? 0) + wEngineBaseValue(wEngine, "def") + coreSkill.baseAdditions.def,
    }
    const baseBreakdown = {
        agent: {
            hp: Number(agent.level60.hpBase ?? 0),
            atk: Number(agent.level60.atkBase ?? 0),
            def: Number(agent.level60.defBase ?? 0),
        },
        wEngine: {
            hp: 0,
            atk: wEngineBaseValue(wEngine, "atk"),
            def: wEngineBaseValue(wEngine, "def"),
        },
        coreSkill: coreSkill.baseAdditions,
        total: base,
    }
    const basePanelStats = {
        critRate: toBaseCalcValue("critRate", agent.level60.critRate ?? 0),
        critDmg: toBaseCalcValue("critDmg", agent.level60.critDmg ?? 0),
        lacerationDmg: baseLacerationDmgForAgent(agent),
        impact: Number(agent.level60.impact ?? 0) + coreSkill.panelBaseAdditions.impact,
        anomalyProficiency: Number(agent.level60.anomalyProficiency ?? 0),
        anomalyMastery: Number(agent.level60.anomalyMastery ?? 0) + coreSkill.panelBaseAdditions.anomalyMastery,
        energyRegen: toBaseCalcValue("energyRegen", agent.level60.energyRegen ?? 100) + coreSkill.panelBaseAdditions.energyRegen,
        penFlat: Number(agent.level60.penFlat ?? 0),
        penRatio: toBaseCalcValue("penRatio", agent.level60.penRatio ?? 0),
        dmgBonus: toBaseCalcValue("dmgBonus", agent.level60.dmgBonus ?? 0),
    }

    return {
        agent,
        wEngine,
        coreSkill,
        driveDiscSets,
        base,
        baseBreakdown,
        basePanelStats,
        selectedAttributeBonusKey: resolveAttributeBonusKey(agent),
        damageElements: [...DAMAGE_ELEMENTS],
        resIgnoreKeys: [...RES_IGNORE_KEYS],
        isRupture: isRuptureAgent(agent),
        helpers: {
            createPanel,
            createBonusTotals,
            applyOutOfCombatPanelSheerForce,
            resolveOutOfCombatEffectStats,
            toCalcValue,
            simplePanelScore,
            roundNumbers,
            outOfCombatHpBreakdown,
            outOfCombatAtkBreakdown,
            outOfCombatDefBreakdown,
            driveDiscFourPieceSelfBuff,
            driveDiscFourPieceTeamBuff,
            driveDiscTwoPieceCombatBuff,
        },
    }
}
