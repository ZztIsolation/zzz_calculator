import { AGENT_ATTRIBUTE_LABELS } from "./agentAttributes.js"
import { evaluateFormulaExpression } from "./formulaEvaluator.js"
import { isGuaranteedCritRule } from "./guaranteedCrit.js"
import { cinemaSkillBonus } from "./skillLevels.js"
import {
    SKILL_TYPES,
    normalizeSkillTarget,
    normalizeSkillTargets,
    normalizeSkillTargetsInValue,
    skillTagLabel,
    skillTypeLabel,
    unknownLegacySkillTargetPrefixes,
} from "./skillTargets.js"
import {
    anomalySettlementTypes,
    ELEMENT_CRIT_DMG_STATS,
    ELEMENT_DEF_IGNORE_STATS,
    ELEMENT_SHARP_DMG_STATS,
} from "./effectRuleTargets.js"
import {
    evaluateInCombatFormulaRule,
    formulaParameterValues,
    isInCombatFormulaRule,
    isOutOfCombatFormulaRule,
    materializeFormulaRuleForModificationLevel,
    parseFormulaSourceBound,
    prepareFormulaSourceInput,
} from "./effectFormula.js"
import {
    CUSTOM_BUFF_GROUPS,
    CUSTOM_BUFF_GROUP_LABELS,
    CUSTOM_BUFF_OPTION_DEFINITIONS,
    CUSTOM_BUFF_SKILL_STAT_OPTIONS,
    CUSTOM_BUFF_STAT_GOVERNANCE,
    CUSTOM_BUFF_STAT_OPTIONS,
    CUSTOM_BUFF_UI_CATEGORIES,
    ELEMENT_RES_IGNORE_STATS,
    ELEMENT_RES_REDUCTION_STATS,
    buildCustomBuffManualEntries,
    canonicalCustomEffectRuleId,
    canonicalCustomStatRuleId,
    customBuffCoverageConfigFor,
    customBuffElementForBoundStat,
    customBuffElementShortLabel,
    customBuffOptionById,
    customBuffOptionGroupsForTarget,
    customBuffOptionMatchesQuery,
    customBuffOptionSearchHaystack,
    customBuffOptionsForTarget,
    customBuffQuickPresetsForTarget,
    customBuffScopeForTargetKind,
    customBuffUiCategoriesForTarget,
    findCustomBuffOptionMatchForRule,
    isCustomBuffEnabled,
    isLegacyFullResReductionRule,
    mergeBuffRuntimeInputs,
    normalizeCustomBuffCoverageConfig,
    resolveCustomBuffOptionLabel,
    resolveCustomBuffOptionStat,
    resolveCustomBuffRuleCoverage,
    resolveCustomBuffTargetElement,
    unclassifiedCustomBuffCombatStats,
} from "./customBuffDefinitions.js"

export {
    CUSTOM_BUFF_GROUPS,
    CUSTOM_BUFF_GROUP_LABELS,
    CUSTOM_BUFF_OPTION_DEFINITIONS,
    CUSTOM_BUFF_SKILL_STAT_OPTIONS,
    CUSTOM_BUFF_STAT_GOVERNANCE,
    CUSTOM_BUFF_STAT_OPTIONS,
    CUSTOM_BUFF_UI_CATEGORIES,
    ELEMENT_RES_IGNORE_STATS,
    ELEMENT_RES_REDUCTION_STATS,
    buildCustomBuffManualEntries,
    canonicalCustomEffectRuleId,
    canonicalCustomStatRuleId,
    customBuffCoverageConfigFor,
    customBuffElementForBoundStat,
    customBuffElementShortLabel,
    customBuffOptionById,
    customBuffOptionGroupsForTarget,
    customBuffOptionMatchesQuery,
    customBuffOptionSearchHaystack,
    customBuffOptionsForTarget,
    customBuffQuickPresetsForTarget,
    customBuffScopeForTargetKind,
    customBuffUiCategoriesForTarget,
    findCustomBuffOptionMatchForRule,
    isCustomBuffEnabled,
    isLegacyFullResReductionRule,
    mergeBuffRuntimeInputs,
    normalizeCustomBuffCoverageConfig,
    resolveCustomBuffOptionLabel,
    resolveCustomBuffOptionStat,
    resolveCustomBuffRuleCoverage,
    resolveCustomBuffTargetElement,
    unclassifiedCustomBuffCombatStats,
}

export const DEFAULT_DAMAGE_TARGET_PRESET_ID = "normal-boss"
export const DEFAULT_DAMAGE_LEVEL_COEFFICIENT = 794
export const DAMAGE_ELEMENTS = ["physical", "fire", "ice", "electric", "ether", "wind"]
export const DIRECT_DAMAGE_ELEMENTS = [...DAMAGE_ELEMENTS, "lumiflux"]
const LEGACY_SHARP_OVERFLOW_RULE_IDS = new Set([
    "marrow-overflow-rate",
    "marrow-overflow-cap",
])

function stripLegacySharpOverflowRuntime(value) {
    if (Array.isArray(value)) {
        return value.map(stripLegacySharpOverflowRuntime)
    }
    if (!value || typeof value !== "object") {
        return value
    }
    return Object.fromEntries(Object.entries(value)
        .filter(([key]) => !LEGACY_SHARP_OVERFLOW_RULE_IDS.has(key)
            && !["sharpOverflowPerCritRate", "sharpOverflowCap"].includes(key))
        .map(([key, child]) => [key, stripLegacySharpOverflowRuntime(child)]))
}
export const DAMAGE_ELEMENT_SHORT_LABELS = {
    physical: "物理",
    fire: "火",
    ice: "冰",
    electric: "电",
    ether: "以太",
    wind: "风",
    lumiflux: "流明",
}
export const DAMAGE_KIND_LABELS = {
    direct: "直伤",
    anomaly: "异常",
    disorder: "紊乱",
    sheer: "贯穿",
    sharp: "锐化",
}
export const DAMAGE_MODIFIER_KIND_LABELS = {
    imbuementDmgBonus: "浸染增伤",
    finalDmgBonus: "最终伤害提升",
    enemyDamageTakenBonus: "敌方承伤提升",
    anomalyDamageBonus: "属性异常增伤",
    turbulenceDamageBonus: "乱流增伤",
    disorderDamageBonus: "紊乱增伤",
    alienationCoefficientBonus: "异化系数加成",
    baseMultiplierBonus: "伤害倍率修正",
    turbulenceBaseMultiplierBonus: "乱流倍率修正",
    disorderBaseMultiplierBonus: "紊乱倍率加算",
    anomalyCritRate: "异常暴击率",
    anomalyCritDmg: "异常暴击伤害",
    anomalyCritRatePerInitialMasteryAbove100: "初始异常掌控转异常暴击率",
    releaseProficiencyYieldBonus: "异放精通收益提升",
    releaseMultiplierBonus: "异放倍率提升",
    anomalyDurationBonusSeconds: "异常持续时间延长",
    stunDmgMultiplierBonus: "失衡易伤倍率加算",
    stunDmgMultiplierBonusAlways: "失衡易伤倍率加算（未失衡生效）",
    stunDmgMultiplierBonusCapAlways: "捕获的失衡易伤加成上限",
    stunDmgMultiplierBonusFloorAlways: "紊乱特殊失衡易伤（未失衡加算/失衡保底）",
    sheerDmgBonus: "贯穿增伤",
    physicalSheerDmg: "物理贯穿增伤",
    fireSheerDmg: "火贯穿增伤",
    iceSheerDmg: "冰贯穿增伤",
    electricSheerDmg: "电贯穿增伤",
    etherSheerDmg: "以太贯穿增伤",
    windSheerDmg: "风贯穿增伤",
    lacerationDmg: "锐暴伤害",
    sharpDmgBonus: "锐化伤害加成",
    physicalSharpDmg: "物理锐化伤害加成",
    fireSharpDmg: "火锐化伤害加成",
    iceSharpDmg: "冰锐化伤害加成",
    electricSharpDmg: "电锐化伤害加成",
    etherSharpDmg: "以太锐化伤害加成",
    windSharpDmg: "风锐化伤害加成",
    physicalCritDmg: "物理伤害暴击伤害",
    fireCritDmg: "火属性伤害暴击伤害",
    iceCritDmg: "冰属性伤害暴击伤害",
    electricCritDmg: "电属性伤害暴击伤害",
    etherCritDmg: "以太伤害暴击伤害",
    windCritDmg: "风属性伤害暴击伤害",
    physicalDefIgnore: "物理伤害无视防御",
    fireDefIgnore: "火属性伤害无视防御",
    iceDefIgnore: "冰属性伤害无视防御",
    electricDefIgnore: "电属性伤害无视防御",
    etherDefIgnore: "以太伤害无视防御",
    windDefIgnore: "风属性伤害无视防御",
    skillMultiplierBonus: "技能倍率加算",
    skillMultiplierScaleBonus: "直伤技能倍率乘算",
    hpDamageMultiplier: "生命附加倍率",
}
export const ANOMALY_EFFECT_LABELS = {
    assault: "强击",
    shatter: "碎冰",
    burn: "灼烧",
    shock: "感电",
    corruption: "侵蚀",
    frozen: "霜寒",
    frost_frozen: "烈霜霜寒紊乱（星见雅）",
    flinch: "畏缩",
    wind_corrosion: "风化",
}
export const DISORDER_EFFECT_LABELS = {
    burn: "灼烧紊乱",
    shock: "感电紊乱",
    corruption: "侵蚀紊乱",
    frozen: "霜寒紊乱",
    frost_frozen: "烈霜霜寒紊乱（星见雅）",
    flinch: "畏缩紊乱",
}
export const RES_IGNORE_STAT_BY_ELEMENT = {
    physical: "physicalResIgnore",
    fire: "fireResIgnore",
    ice: "iceResIgnore",
    electric: "electricResIgnore",
    ether: "etherResIgnore",
    wind: "windResIgnore",
}
export const RESISTANCE_PRESET_VALUES = new Set(["-20", "0", "20"])
export const TEAMMATE_DRIVE_DISC_LIMIT = 2

export const FALLBACK_LABELS = {
    selectedSkillCritDmgPct: "指定招式暴伤加成%",
    stormCritDmgPerStackPct: "风暴潮每层额外暴伤%",
    stormIceResIgnorePct: "风暴潮满层冰抗无视%",
    hp: "生命值",
    atk: "攻击力",
    def: "防御力",
    hpBase: "基础生命值",
    atkBase: "基础攻击力",
    defBase: "基础防御力",
    hpFlat: "生命值",
    atkFlat: "攻击力",
    defFlat: "防御力",
    hpPct: "生命值",
    atkPct: "攻击力",
    defPct: "防御力",
    hpPctBase: "生命值%（基础）",
    hpPctOutOfCombat: "生命值%（局外）",
    atkPctBase: "攻击力%（基础）",
    atkPctOutOfCombat: "攻击力%（局外）",
    defPctBase: "防御力%（基础）",
    defPctOutOfCombat: "防御力%（局外）",
    critRate: "暴击率",
    critDmg: "暴击伤害",
    impact: "冲击力",
    impactPct: "冲击力",
    impactFlat: "冲击力",
    anomalyProficiency: "异常精通",
    anomalyProficiencyFlat: "异常精通",
    anomalyProficiencyPerMasteryAbove140: "异常掌控转异常精通",
    anomalyMastery: "异常掌控",
    anomalyMasteryFlat: "异常掌控",
    penFlat: "穿透值",
    penRatio: "穿透率",
    sheerForce: "贯穿力",
    sheerForceFlat: "固定贯穿力",
    allResIgnore: "全属性抗性无视",
    physicalResIgnore: "物理抗性无视",
    fireResIgnore: "火抗性无视",
    iceResIgnore: "冰抗性无视",
    electricResIgnore: "电抗性无视",
    etherResIgnore: "以太抗性无视",
    windResIgnore: "风抗性无视",
    energyRegen: "能量自动回复",
    energyRegenPct: "能量自动回复",
    physicalDmg: "物理伤害加成",
    fireDmg: "火属性伤害加成",
    iceDmg: "冰属性伤害加成",
    electricDmg: "电属性伤害加成",
    etherDmg: "以太伤害加成",
    windDmg: "风属性伤害加成",
    dmgBonus: "通用伤害加成",
    imbuementDmgBonus: "浸染增伤",
    finalDmgBonus: "最终伤害提升",
    enemyDamageTakenBonus: "敌方承伤提升",
    enemyDefReduction: "敌方减防率",
    enemyDefIgnore: "无视防御率",
    enemyDefFlatReduction: "敌方固定减防",
    enemyResReduction: "敌方当前属性减抗",
    enemyPhysicalResReduction: "敌方物理减抗",
    enemyFireResReduction: "敌方火减抗",
    enemyIceResReduction: "敌方冰减抗",
    enemyElectricResReduction: "敌方电减抗",
    enemyEtherResReduction: "敌方以太减抗",
    enemyWindResReduction: "敌方风减抗",
    anomalyDamageBonus: "属性异常增伤",
    turbulenceDamageBonus: "乱流增伤",
    disorderDamageBonus: "紊乱增伤",
    alienationCoefficientBonus: "异化系数加成",
    sheerDmgBonus: "贯穿增伤",
    physicalSheerDmg: "物理贯穿增伤",
    fireSheerDmg: "火贯穿增伤",
    iceSheerDmg: "冰贯穿增伤",
    electricSheerDmg: "电贯穿增伤",
    etherSheerDmg: "以太贯穿增伤",
    windSheerDmg: "风贯穿增伤",
    sharpDmgBonus: "锐化伤害加成",
    physicalSharpDmg: "物理锐化伤害加成",
    fireSharpDmg: "火锐化伤害加成",
    iceSharpDmg: "冰锐化伤害加成",
    electricSharpDmg: "电锐化伤害加成",
    etherSharpDmg: "以太锐化伤害加成",
    windSharpDmg: "风锐化伤害加成",
    lacerationDmg: "锐暴伤害",
    physicalCritDmg: "物理伤害暴击伤害",
    fireCritDmg: "火属性伤害暴击伤害",
    iceCritDmg: "冰属性伤害暴击伤害",
    electricCritDmg: "电属性伤害暴击伤害",
    etherCritDmg: "以太伤害暴击伤害",
    windCritDmg: "风属性伤害暴击伤害",
    physicalDefIgnore: "物理伤害无视防御",
    fireDefIgnore: "火属性伤害无视防御",
    iceDefIgnore: "冰属性伤害无视防御",
    electricDefIgnore: "电属性伤害无视防御",
    etherDefIgnore: "以太伤害无视防御",
    windDefIgnore: "风属性伤害无视防御",
    baseMultiplierBonus: "异常倍率加算",
    turbulenceBaseMultiplierBonus: "乱流倍率修正",
    disorderBaseMultiplierBonus: "紊乱倍率加算",
    anomalyCritRate: "异常暴击率",
    anomalyCritDmg: "异常暴击伤害",
    anomalyCritRatePerInitialMasteryAbove100: "初始异常掌控转异常暴击率",
    releaseProficiencyYieldBonus: "异放精通收益提升",
    releaseMultiplierBonus: "异放倍率提升",
    anomalyDurationBonusSeconds: "异常持续时间延长（秒）",
    stunDmgMultiplierBonus: "失衡易伤倍率加算",
    stunDmgMultiplierBonusAlways: "失衡易伤倍率加算（未失衡生效）",
    stunDmgMultiplierBonusCapAlways: "捕获的失衡易伤加成上限",
    stunDmgMultiplierBonusFloorAlways: "紊乱特殊失衡易伤（未失衡加算/失衡保底）",
    skillMultiplierBonus: "技能倍率加算",
    skillMultiplierScaleBonus: "直伤技能倍率乘算",
    hpDamageMultiplier: "生命附加倍率",
}

export const ENUM_LABELS = {
    attribute: AGENT_ATTRIBUTE_LABELS,
    specialty: {
        attack: "强攻",
        stun: "击破",
        anomaly: "异常",
        support: "支援",
        defense: "防护",
        rupture: "命破",
        armorer: "锋御",
    },
    faction: {
        cunning_hares: "狡兔屋",
        yunkui_summit: "云岿山",
        belobog: "白祇重工",
        victoria: "维多利亚家政",
        obol: "奥波勒斯小队",
        sons_of_calydon: "卡吕冬之子",
        section_6: "对空洞特别行动部第六课",
        stars_of_lyra: "天琴座",
        mock: "测试",
    },
}

export const PERCENT_KEYS = new Set([
    "hpPct",
    "atkPct",
    "defPct",
    "hpPctBase",
    "hpPctOutOfCombat",
    "atkPctBase",
    "atkPctOutOfCombat",
    "defPctBase",
    "defPctOutOfCombat",
    "critRate",
    "critDmg",
    "impactPct",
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
    "physicalDmg",
    "fireDmg",
    "iceDmg",
    "electricDmg",
    "etherDmg",
    "windDmg",
    "dmgBonus",
    "turbulenceDamageBonus",
    "turbulenceBaseMultiplierBonus",
    "imbuementDmgBonus",
    "finalDmgBonus",
    "enemyDamageTakenBonus",
    "enemyDefReduction",
    "enemyDefIgnore",
    "enemyResReduction",
    "enemyPhysicalResReduction",
    "enemyFireResReduction",
    "enemyIceResReduction",
    "enemyElectricResReduction",
    "enemyEtherResReduction",
    "enemyWindResReduction",
    "anomalyDamageBonus",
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
    "disorderBaseMultiplierBonus",
    "anomalyCritRate",
    "anomalyCritDmg",
    "anomalyCritRatePerInitialMasteryAbove100",
    "releaseProficiencyYieldBonus",
    "releaseMultiplierBonus",
    "stunDmgMultiplierBonus",
    "stunDmgMultiplierBonusAlways",
    "stunDmgMultiplierBonusCapAlways",
    "stunDmgMultiplierBonusFloorAlways",
    "skillMultiplierBonus",
    "skillMultiplierScaleBonus",
    "hpDamageMultiplier",
])
export const PERCENT_MODE_KEY = {
    hp: "hpPct",
    atk: "atkPct",
    def: "defPct",
    impact: "impactPct",
    energyRegen: "energyRegenPct",
}
export const STORED_PERCENT_STATS = new Set([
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
    "physicalDmg",
    "fireDmg",
    "iceDmg",
    "electricDmg",
    "etherDmg",
    "windDmg",
    "dmgBonus",
    "turbulenceDamageBonus",
    "turbulenceBaseMultiplierBonus",
    "imbuementDmgBonus",
    "finalDmgBonus",
    "enemyDamageTakenBonus",
    "enemyDefReduction",
    "enemyDefIgnore",
    "enemyResReduction",
    "enemyPhysicalResReduction",
    "enemyFireResReduction",
    "enemyIceResReduction",
    "enemyElectricResReduction",
    "enemyEtherResReduction",
    "enemyWindResReduction",
    "anomalyDamageBonus",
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
    "disorderBaseMultiplierBonus",
    "anomalyCritRate",
    "anomalyCritDmg",
    "anomalyCritRatePerInitialMasteryAbove100",
    "releaseProficiencyYieldBonus",
    "releaseMultiplierBonus",
    "stunDmgMultiplierBonus",
    "stunDmgMultiplierBonusAlways",
    "stunDmgMultiplierBonusCapAlways",
    "stunDmgMultiplierBonusFloorAlways",
    "skillMultiplierBonus",
    "skillMultiplierScaleBonus",
    "hpDamageMultiplier",
])
export const STORED_STAT_LABELS = {
    hpPct: "百分比生命值%",
    atkPct: "百分比攻击力%",
    defPct: "百分比防御力%",
    critRate: "暴击率%",
    critDmg: "暴击伤害%",
    impact: "冲击力%",
    impactPct: "百分比冲击力%",
    anomalyMastery: "异常掌控%",
    energyRegen: "能量自动回复%",
    energyRegenPct: "百分比能量自动回复%",
    penRatio: "穿透率%",
    allResIgnore: "全属性抗性无视%",
    physicalResIgnore: "物理抗性无视%",
    fireResIgnore: "火抗性无视%",
    iceResIgnore: "冰抗性无视%",
    electricResIgnore: "电抗性无视%",
    etherResIgnore: "以太抗性无视%",
    windResIgnore: "风抗性无视%",
    physicalDmg: "物理伤害加成%",
    fireDmg: "火属性伤害加成%",
    iceDmg: "冰属性伤害加成%",
    electricDmg: "电属性伤害加成%",
    etherDmg: "以太伤害加成%",
    windDmg: "风属性伤害加成%",
    dmgBonus: "通用伤害加成%",
    imbuementDmgBonus: "浸染增伤%",
    finalDmgBonus: "最终伤害提升%",
    enemyDamageTakenBonus: "敌方承伤提升%",
    enemyDefReduction: "敌方减防率%",
    enemyDefIgnore: "无视防御率%",
    enemyResReduction: "敌方当前属性减抗%",
    enemyPhysicalResReduction: "敌方物理减抗%",
    enemyFireResReduction: "敌方火减抗%",
    enemyIceResReduction: "敌方冰减抗%",
    enemyElectricResReduction: "敌方电减抗%",
    enemyEtherResReduction: "敌方以太减抗%",
    enemyWindResReduction: "敌方风减抗%",
    anomalyDamageBonus: "属性异常增伤%",
    turbulenceDamageBonus: "乱流增伤%",
    disorderDamageBonus: "紊乱增伤%",
    alienationCoefficientBonus: "异化系数加成%",
    sheerDmgBonus: "贯穿增伤%",
    physicalSheerDmg: "物理贯穿增伤%",
    fireSheerDmg: "火贯穿增伤%",
    iceSheerDmg: "冰贯穿增伤%",
    electricSheerDmg: "电贯穿增伤%",
    etherSheerDmg: "以太贯穿增伤%",
    windSheerDmg: "风贯穿增伤%",
    sharpDmgBonus: "锐化伤害加成%",
    physicalSharpDmg: "物理锐化伤害加成%",
    fireSharpDmg: "火锐化伤害加成%",
    iceSharpDmg: "冰锐化伤害加成%",
    electricSharpDmg: "电锐化伤害加成%",
    etherSharpDmg: "以太锐化伤害加成%",
    windSharpDmg: "风锐化伤害加成%",
    lacerationDmg: "锐暴伤害%",
    physicalCritDmg: "物理伤害暴击伤害%",
    fireCritDmg: "火属性伤害暴击伤害%",
    iceCritDmg: "冰属性伤害暴击伤害%",
    electricCritDmg: "电属性伤害暴击伤害%",
    etherCritDmg: "以太伤害暴击伤害%",
    windCritDmg: "风属性伤害暴击伤害%",
    physicalDefIgnore: "物理伤害无视防御率%",
    fireDefIgnore: "火属性伤害无视防御率%",
    iceDefIgnore: "冰属性伤害无视防御率%",
    electricDefIgnore: "电属性伤害无视防御率%",
    etherDefIgnore: "以太伤害无视防御率%",
    windDefIgnore: "风属性伤害无视防御率%",
    baseMultiplierBonus: "异常倍率加算%",
    turbulenceBaseMultiplierBonus: "乱流倍率修正%",
    disorderBaseMultiplierBonus: "紊乱倍率加算%",
    anomalyCritRate: "异常暴击率%",
    anomalyCritDmg: "异常暴击伤害%",
    anomalyCritRatePerInitialMasteryAbove100: "初始异常掌控超过100时每点转异常暴击率%",
    releaseProficiencyYieldBonus: "异放精通收益提升",
    releaseMultiplierBonus: "异放倍率提升",
    anomalyDurationBonusSeconds: "异常持续时间延长（秒）",
    stunDmgMultiplierBonus: "失衡易伤倍率加算%",
    stunDmgMultiplierBonusAlways: "失衡易伤倍率加算（未失衡生效）%",
    stunDmgMultiplierBonusCapAlways: "捕获的失衡易伤加成上限%",
    stunDmgMultiplierBonusFloorAlways: "紊乱特殊失衡易伤（未失衡加算/失衡保底）%",
    skillMultiplierBonus: "技能倍率加算%",
    skillMultiplierScaleBonus: "直伤技能倍率乘算%",
    hpDamageMultiplier: "生命附加倍率%",
}

export function nameOf(item) {
    if (typeof item?.name === "string") {
        return item.name
    }
    return item?.name?.zhCN ?? item?.name?.en
        ?? item?.bossName?.zhCN ?? item?.bossName?.en
        ?? item?.setName ?? item?.id ?? "-"
}

export function localizedText(value) {
    if (!value) {
        return ""
    }
    if (typeof value === "string") {
        return value
    }
    return value.zhCN ?? value.en ?? ""
}

export function compareGameVersions(left = "", right = "") {
    const leftParts = String(left ?? "").split(".").map(part => Number(part))
    const rightParts = String(right ?? "").split(".").map(part => Number(part))
    const length = Math.max(leftParts.length, rightParts.length)
    for (let index = 0; index < length; index += 1) {
        const leftValue = Number.isFinite(leftParts[index]) ? leftParts[index] : 0
        const rightValue = Number.isFinite(rightParts[index]) ? rightParts[index] : 0
        if (leftValue !== rightValue) {
            return leftValue - rightValue
        }
    }
    return 0
}

// A slot counts even when all of its buffs are off. Only the active agent
// and the two distinct teammates participate in a field requirement.
export function teamSpecialtyCount(catalog, agent, teammateIds, specialty) {
    let count = agent?.specialty === specialty ? 1 : 0
    const ids = Array.isArray(teammateIds) ? teammateIds.slice(0, 2) : []
    for (const id of new Set(ids)) {
        if (!id || id === agent?.id) continue
        const group = catalog?.teammateCombatBuffGroups?.find(item => item.id === id)
        const actual = group?.specialty ?? catalog?.agents?.find(item => item.id === id)?.specialty
        if (actual === specialty) count++
    }
    return count
}

export function teamRequirementMatches(team, catalog, agent, teammateIds) {
    return teamSpecialtyCount(catalog, agent, teammateIds, team.specialty) >= team.minimum
}

export function fieldBuffPeriod(buff = {}) {
    const period = buff?.period ?? {}
    const phaseNo = Number(period.phaseNo)
    return {
        modeId: String(period.modeId ?? "").trim(),
        gameVersion: String(period.gameVersion ?? "").trim(),
        phaseNo: Number.isFinite(phaseNo) ? phaseNo : 0,
        phaseName: period.phaseName ?? null,
    }
}

export function fieldBuffPeriodKey(buff = {}) {
    const period = fieldBuffPeriod(buff)
    if (!period.modeId && !period.gameVersion && !period.phaseNo) {
        return ""
    }
    return [
        period.modeId,
        period.gameVersion,
        period.phaseNo ? String(period.phaseNo) : "",
    ].join("|")
}

export function fieldBuffPhaseLabel(buff = {}) {
    const period = fieldBuffPeriod(buff)
    return localizedText(period.phaseName)
        || localizedText(buff?.sourcePeriod)
        || (period.phaseNo ? `第${period.phaseNo}期` : "")
}

export function fieldBuffPeriodLabel(buff = {}) {
    const period = fieldBuffPeriod(buff)
    return [
        localizedText(buff?.source) || localizedText(buff?.sourceLabel),
        period.gameVersion ? `${period.gameVersion}版本` : "",
        fieldBuffPhaseLabel(buff),
    ].filter(Boolean).join(" · ")
}

export function usesTeammateSkillScaling(buff) {
    return Array.isArray(buff?.effects) && buff.effects.some(rule =>
        (rule?.type === "fixed" && rule.valueSource?.kind === "teammateSkillScaling")
        || (rule?.type === "formula" && rule.formula?.parameterSources
            && Object.values(rule.formula.parameterSources).some(source => source?.kind === "teammateSkillScaling")))
}

// Only the teammate slot determines the skill tier. Individual cinema Buffs
// can be toggled independently of that slot, including above its cinema.
export function materializeTeammateSkillBuff(buff, cinemaLevel = 0) {
    if (!usesTeammateSkillScaling(buff)) return buff
    const level = 12 + cinemaSkillBonus(cinemaLevel)
    const values = new Map()
    const tierValue = (name, base, source) => {
        const value = level === 12 ? base : source[`level${level}`]
        values.set(name, value)
        return value
    }
    const effects = buff.effects.map(rule => {
        if (rule.type === "fixed" && rule.valueSource?.kind === "teammateSkillScaling") {
            return { ...rule, value: tierValue(rule.valueSource.field, rule.value, rule.valueSource) }
        }
        if (rule.type !== "formula" || !rule.formula?.parameterSources) return rule
        const parameters = { ...rule.formula.parameters }
        for (const [name, source] of Object.entries(rule.formula.parameterSources)) {
            if (source?.kind !== "teammateSkillScaling") continue
            parameters[name] = tierValue(name, parameters[name], source)
        }
        return { ...rule, formula: { ...rule.formula, parameters } }
    })
    const source = { ...buff.source, zhCN: `${localizedText(buff.source)}（${level}级）` }
    const description = buff.description && {
        ...buff.description,
        zhCN: buff.description.zhCN?.replace(/\{(\w+)\}/g, (token, name) => values.get(name) ?? token),
    }
    const conditionLabel = buff.conditionLabel?.zhCN && buff.conditionLabel.zhCN !== buff.description?.zhCN
        ? buff.conditionLabel : description
    return { ...buff, source, sourceLabel: source, description, conditionLabel, effects }
}

export function combatBuffDisplayName(buff) {
    if (buff?.sourceKind === "teammate" || buff?.sourceCategory === "agent") {
        const owner = localizedText(buff?.ownerName)
            || localizedText(buff?.teammateName)
            || localizedText(buff?.agentName)
        const source = localizedText(buff?.source)
            || localizedText(buff?.sourceLabel)
            || localizedText(buff?.name)
            || buff?.id
            || "-"
        return owner ? `${owner} | ${source}` : source
    }

    return localizedText(buff?.name)
        || localizedText(buff?.source)
        || localizedText(buff?.sourceLabel)
        || localizedText(buff?.bossName)
        || localizedText(buff?.bossSource)
        || buff?.setName
        || buff?.id
        || "-"
}

export function enumLabel(type, value) {
    return ENUM_LABELS[type]?.[value] ?? value ?? "-"
}

export function rarityLabel(value) {
    return value ? `${value}级` : "-"
}

export function statLabel(key, meta) {
    return FALLBACK_LABELS[key] ?? meta?.statRules?.statDisplay?.[key]?.label ?? key
}

export function storedStatLabel(key, mode = "", meta) {
    if (mode === "pct" || STORED_PERCENT_STATS.has(key)) {
        return STORED_STAT_LABELS[key] ?? statLabel(key, meta)
    }
    return statLabel(key, meta)
}

export function formatValue(value, key = "") {
    if (typeof value !== "number" || Number.isNaN(value)) {
        return "-"
    }
    if (PERCENT_KEYS.has(key)) {
        return `${Number((value * 100).toFixed(1))}%`
    }
    return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(3)))
}

export function formatStoredStatValue(stat, value, context = {}) {
    if (typeof value !== "number" || Number.isNaN(value)) {
        return "-"
    }
    if (context.percentMode || context.mode === "pct" || STORED_PERCENT_STATS.has(stat)) {
        return `${Number(value.toFixed(3))}%`
    }
    return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(3)))
}

export function formatContextStatValue(stat, value, context = {}) {
    const displayKey = context.percentMode ? (PERCENT_MODE_KEY[stat] ?? stat) : stat
    return formatValue(value, displayKey)
}

export function coreSkillDefaultLevel(agent) {
    const levels = agent?.coreSkill?.levels ?? []
    return agent?.coreSkill?.defaultLevel ?? levels.at(-1)?.level ?? "none"
}

export function coreSkillLevelLabel(agent, level) {
    if (!agent?.coreSkill || level === "none") {
        return "未强化"
    }
    const item = agent.coreSkill.levels?.find(coreLevel => coreLevel.level === level)
    return item ? item.label ?? `强化${item.level}` : "未强化"
}

export function coreSkillSummary(agent, selectedLevel, meta) {
    if (!agent?.coreSkill?.levels?.length) {
        return "未建模"
    }
    const activeIndex = agent.coreSkill.levels.findIndex(level => level.level === selectedLevel)
    if (activeIndex < 0) {
        return "未强化"
    }
    const totals = new Map()
    for (const level of agent.coreSkill.levels.slice(0, activeIndex + 1)) {
        for (const stat of level.stats ?? []) {
            const current = totals.get(stat.stat) ?? {
                value: 0,
                mode: stat.mode ?? "flat",
                target: stat.target,
            }
            totals.set(stat.stat, {
                value: current.value + Number(stat.value ?? 0),
                mode: current.mode,
                target: current.target,
            })
        }
    }
    const text = [...totals.entries()]
        .map(([stat, item]) => {
            // Base Energy Regen (/s) and base Impact (points) are flat additions, not percentages.
            if (stat === "energyRegenBase") return `基础能量自动回复 +${Number(item.value.toFixed(4))}`
            if (stat === "impact" && item.mode === "flat" && item.target === "base") return `基础冲击力 +${item.value}`
            return `${statLabel(stat, meta)} +${formatStoredStatValue(stat, item.value, { percentMode: item.mode === "pct" })}`
        })
        .join(" / ")
    return `${coreSkillLevelLabel(agent, selectedLevel)}${text ? ` · ${text}` : ""}`
}

export function clampWEngineModificationLevel(value, wEngine = {}) {
    const modification = wEngine?.modification ?? {}
    const min = Number.isInteger(Number(modification.minLevel)) ? Number(modification.minLevel) : 1
    const max = Number.isInteger(Number(modification.maxLevel)) ? Number(modification.maxLevel) : 5
    const defaultLevel = Number.isInteger(Number(modification.defaultLevel)) ? Number(modification.defaultLevel) : min
    const numeric = Number(value ?? defaultLevel)
    const level = Number.isFinite(numeric) ? Math.trunc(numeric) : defaultLevel
    return Math.max(min, Math.min(max, level))
}

const W_ENGINE_RARITY_PRIORITY = {
    S: 3,
    A: 2,
    B: 1,
}

export function relatedWEngineForAgent(wEngines = [], agentId = "") {
    const normalizedAgentId = String(agentId ?? "").trim()
    if (!normalizedAgentId || !Array.isArray(wEngines)) {
        return null
    }

    return wEngines
        .map((wEngine, index) => ({ wEngine, index }))
        .filter(({ wEngine }) => wEngine?.relatedAgentId === normalizedAgentId)
        .sort((left, right) => {
            const leftPriority = W_ENGINE_RARITY_PRIORITY[left.wEngine?.rarity] ?? 0
            const rightPriority = W_ENGINE_RARITY_PRIORITY[right.wEngine?.rarity] ?? 0
            return rightPriority - leftPriority || left.index - right.index
        })[0]?.wEngine ?? null
}

export function defaultWEngineIdForAgent(wEngines = [], agentId = "", savedWEngineId = "") {
    if (!Array.isArray(wEngines) || wEngines.length === 0) {
        return ""
    }
    const saved = wEngines.find(wEngine => wEngine?.id === savedWEngineId
        || (wEngine?.legacyIds ?? []).includes(savedWEngineId))
    if (saved) {
        return saved.id
    }
    return relatedWEngineForAgent(wEngines, agentId)?.id ?? wEngines[0]?.id ?? ""
}

export function sortWEnginesForAgent(wEngines = [], agent = null) {
    if (!Array.isArray(wEngines) || wEngines.length === 0) {
        return []
    }
    const specialty = String(agent?.specialty ?? "").trim()
    if (!specialty) {
        return [...wEngines]
    }

    return wEngines
        .map((wEngine, index) => ({
            wEngine,
            index,
            matchingSpecialty: wEngine?.specialty === specialty,
        }))
        .sort((left, right) => {
            if (left.matchingSpecialty !== right.matchingSpecialty) {
                return left.matchingSpecialty ? -1 : 1
            }
            return left.index - right.index
        })
        .map(item => item.wEngine)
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

export function agentAttributeText(agent) {
    const attribute = enumLabel("attribute", agent?.attribute)
    if (agent?.damageElement && agent.damageElement !== agent.attribute) {
        return `${attribute}（${enumLabel("attribute", agent.damageElement)}结算）`
    }
    return attribute
}

export function damageElementForAgent(agent = {}) {
    const damageElement = agent.damageElement ?? agent.attribute
    return DIRECT_DAMAGE_ELEMENTS.includes(damageElement) ? damageElement : "physical"
}

export function damageElementShortLabel(element) {
    return DAMAGE_ELEMENT_SHORT_LABELS[element] ?? element ?? "-"
}

export function effectStats(effect) {
    return Array.isArray(effect?.stats)
        ? effect.stats
        : effect?.statsByPhase?.["1"] ?? effect?.statsByPhase?.[1] ?? []
}

export function effectRules(effect) {
    const mappedStats = effectStats(effect).map((stat, index) => ({
        id: stat.id ?? `legacy-${index + 1}`,
        type: "fixed",
        stat: stat.stat,
        value: stat.value,
        mode: stat.mode ?? "flat",
        basis: stat.basis ?? null,
        label: stat.label ?? null,
        ...(stat.optionId ? { optionId: stat.optionId } : {}),
        ...(stat.coverage ? { coverage: stat.coverage } : {}),
    }))
    const hasEffects = Array.isArray(effect?.effects) && effect.effects.length > 0
    if (effect?.sourceKind === "custom") {
        return [
            ...mappedStats,
            ...(hasEffects ? effect.effects : []),
        ]
    }
    if (hasEffects) {
        return effect.effects
    }
    return mappedStats
}

export function effectRuleId(rule = {}) {
    return rule.id ?? rule.stat ?? "effect"
}

export function runtimeParameterDefinitions(effect = {}) {
    return Array.isArray(effect?.runtimeParameters) ? effect.runtimeParameters : []
}

export function normalizedRuntimeParameterValue(definition = {}, value) {
    const values = Array.isArray(definition?.values) ? definition.values : []
    const selected = values.find(candidate => String(candidate) === String(value))
    const fallback = values.find(candidate => String(candidate) === String(definition?.defaultValue))
        ?? definition?.defaultValue
        ?? values[0]
    return selected ?? fallback
}

export function runtimeParameterDefaults(effect = {}) {
    return Object.fromEntries(runtimeParameterDefinitions(effect).flatMap(definition => {
        const id = String(definition?.id ?? "").trim()
        return id ? [[id, normalizedRuntimeParameterValue(definition, definition.defaultValue)]] : []
    }))
}

export function runtimeParameterRequirementMatches(rule = {}, runtimeInput = {}) {
    const requirement = rule?.requirement?.runtimeParameter
    if (!requirement) return true
    const id = String(requirement.id ?? "").trim()
    const oneOf = Array.isArray(requirement.oneOf) ? requirement.oneOf : []
    if (!id || !oneOf.length) return false
    const value = runtimeInput?.parameters?.[id]
    return oneOf.some(candidate => String(candidate) === String(value))
}

export function runtimeEffectRules(effect = {}, runtimeInput = {}) {
    return effectRules(effect).filter(rule => runtimeParameterRequirementMatches(rule, runtimeInput))
}

export function effectRuleCoverage(rule = {}, effect = {}) {
    return rule?.coverage ?? effect?.coverage ?? null
}

function clampCoverage(value, coverage) {
    const numeric = Number(value)
    const fallback = Number(coverage?.default ?? 1)
    const resolved = Number.isFinite(numeric) ? numeric : Number.isFinite(fallback) ? fallback : 1
    return Math.max(Number(coverage?.min ?? 0), Math.min(Number(coverage?.max ?? 1), resolved))
}

export function defaultCoverageForEffectRule(rule = {}, effect = {}) {
    const coverage = effectRuleCoverage(rule, effect)
    return coverage ? clampCoverage(coverage.default, coverage) : 1
}

export function runtimeCoverageForEffectRule(rule = {}, effect = {}, runtime = {}) {
    const coverage = effectRuleCoverage(rule, effect)
    if (!coverage) {
        return 1
    }
    const id = effectRuleId(rule)
    const ruleRuntime = runtime?.effects?.[id] ?? runtime?.[id] ?? {}
    return clampCoverage(ruleRuntime.coverage ?? runtime?.coverage ?? coverage.default, coverage)
}

export function buffModifiers(effect) {
    return Array.isArray(effect?.buffModifiers) ? effect.buffModifiers : []
}

function finiteSourceNumber(value, fallback = null) {
    const numeric = Number(value)
    return Number.isFinite(numeric) ? numeric : fallback
}

function parseOptionalSourceBound(value) {
    const parsed = parseFormulaSourceBound(value)
    return parsed.present && parsed.valid ? parsed.value : null
}

export function runtimeSourceConfigForRule(rule = {}) {
    if ((rule.type !== "derived" && rule.type !== "formula")
        || isInCombatFormulaRule(rule)
        || rule.source?.kind === "outOfCombatStat") {
        return null
    }
    const source = rule.source ?? {}
    return {
        label: localizedText(source.label ?? rule.sourceLabel) || "来源数值",
        defaultValue: finiteSourceNumber(source.defaultValue ?? rule.defaultSourceValue, 0),
        min: parseOptionalSourceBound(source.min),
        max: parseOptionalSourceBound(source.max),
        step: finiteSourceNumber(source.step),
        integer: source.integer === true,
    }
}

export function runtimeSourceGroupKey(rule = {}) {
    const config = runtimeSourceConfigForRule(rule)
    return config
        ? JSON.stringify([config.label, config.defaultValue, config.min, config.max, config.step, config.integer])
        : ""
}

export function runtimeSourceGroups(effect) {
    const groups = []
    const byKey = new Map()
    for (const rule of effectRules(effect)) {
        const key = runtimeSourceGroupKey(rule)
        if (!key) {
            continue
        }
        let group = byKey.get(key)
        if (!group) {
            const config = runtimeSourceConfigForRule(rule)
            group = {
                key,
                ...config,
                ruleIds: [],
                rules: [],
            }
            byKey.set(key, group)
            groups.push(group)
        }
        const id = effectRuleId(rule)
        group.rules.push(rule)
        if (!group.ruleIds.includes(id)) {
            group.ruleIds.push(id)
        }
    }
    return groups
}

export function runtimeSourceGroupForRule(effect, ruleOrId) {
    const id = typeof ruleOrId === "string" ? ruleOrId : effectRuleId(ruleOrId)
    const rule = typeof ruleOrId === "string"
        ? effectRules(effect).find(item => effectRuleId(item) === id)
        : ruleOrId
    const key = runtimeSourceGroupKey(rule)
    return key ? runtimeSourceGroupForKey(effect, key) : null
}

export function runtimeSourceGroupForKey(effect, key) {
    return runtimeSourceGroups(effect).find(group => group.key === key) ?? null
}

export function runtimeSourceRuleIdsForGroup(effect, key, fallbackRuleId = "") {
    const group = runtimeSourceGroupForKey(effect, key)
    return group?.ruleIds?.length
        ? [...group.ruleIds]
        : fallbackRuleId ? [fallbackRuleId] : []
}

export function runtimeStackConfigForRule(rule = {}) {
    if (rule.type !== "stacked") {
        return null
    }
    return {
        stackGroup: String(rule.stackGroup ?? "").trim(),
        label: localizedText(rule.stackLabel) || "层数",
        maxStacks: finiteSourceNumber(rule.maxStacks, 1),
        defaultStacks: finiteSourceNumber(rule.defaultStacks ?? rule.maxStacks, 1),
    }
}

export function runtimeStackGroupKey(rule = {}) {
    const config = runtimeStackConfigForRule(rule)
    if (!config) {
        return ""
    }
    return config.stackGroup
        ? JSON.stringify(["stackGroup", config.stackGroup])
        : JSON.stringify(["rule", effectRuleId(rule)])
}

export function runtimeStackGroups(effect) {
    const groups = []
    const byKey = new Map()
    for (const rule of effectRules(effect)) {
        const key = runtimeStackGroupKey(rule)
        if (!key) {
            continue
        }
        let group = byKey.get(key)
        if (!group) {
            const config = runtimeStackConfigForRule(rule)
            group = {
                key,
                ...config,
                ruleIds: [],
                rules: [],
            }
            byKey.set(key, group)
            groups.push(group)
        }
        const id = effectRuleId(rule)
        group.rules.push(rule)
        if (!group.ruleIds.includes(id)) {
            group.ruleIds.push(id)
        }
    }
    return groups
}

export function runtimeStackGroupForRule(effect, ruleOrId) {
    const id = typeof ruleOrId === "string" ? ruleOrId : effectRuleId(ruleOrId)
    const rule = typeof ruleOrId === "string"
        ? effectRules(effect).find(item => effectRuleId(item) === id)
        : ruleOrId
    const key = runtimeStackGroupKey(rule)
    return key ? runtimeStackGroupForKey(effect, key) : null
}

export function runtimeStackGroupForKey(effect, key) {
    return runtimeStackGroups(effect).find(group => group.key === key) ?? null
}

export function runtimeStackRuleIdsForGroup(effect, key, fallbackRuleId = "") {
    const group = runtimeStackGroupForKey(effect, key)
    return group?.ruleIds?.length
        ? [...group.ruleIds]
        : fallbackRuleId ? [fallbackRuleId] : []
}

export function agentSelfBuffEntriesForSharedStacks(agent = {}) {
    const agentId = String(agent?.id ?? "").trim()
    const combatBuffs = agent?.combatBuffs ?? {}
    if (!agentId) {
        return []
    }
    const entries = []
    if (combatBuffs.corePassive) {
        entries.push({ id: `agent:${agentId}.corePassive`, buff: combatBuffs.corePassive })
    }
    if (combatBuffs.additionalAbility) {
        entries.push({ id: `agent:${agentId}.additionalAbility`, buff: combatBuffs.additionalAbility })
    }
    for (const buff of Array.isArray(combatBuffs.skillBuffs) ? combatBuffs.skillBuffs : []) {
        if (buff?.id) {
            entries.push({ id: `agent:${agentId}.skill.${buff.id}`, buff })
        }
    }
    const cinemaBuffs = [...(Array.isArray(combatBuffs.cinemaBuffs) ? combatBuffs.cinemaBuffs : [])]
        .filter(Boolean)
        .sort((left, right) => Number(left?.cinemaLevel ?? 0) - Number(right?.cinemaLevel ?? 0))
    for (const buff of cinemaBuffs) {
        if (Number.isInteger(Number(buff?.cinemaLevel))) {
            entries.push({ id: `agent:${agentId}.cinema.${buff.cinemaLevel}`, buff })
        }
    }
    return entries
}

function explicitRuleStacksFromRuntime(runtimeInput, ruleId, maxStacks) {
    if (!runtimeInput || typeof runtimeInput !== "object") {
        return undefined
    }
    const raw = runtimeInput.effects?.[ruleId]?.stacks ?? runtimeInput[ruleId]?.stacks
    if (raw === undefined || raw === null || raw === "") {
        return undefined
    }
    const numeric = Number(raw)
    if (!Number.isFinite(numeric)) {
        return undefined
    }
    return Math.max(0, Math.min(maxStacks, numeric))
}

export function synchronizeSharedStackGroupRuntimeInputs(entries = [], runtimeInputs = {}, options = {}) {
    const base = runtimeInputs && typeof runtimeInputs === "object" ? runtimeInputs : {}
    const activeSet = options?.activeBuffIds instanceof Set
        ? options.activeBuffIds
        : Array.isArray(options?.activeBuffIds)
            ? new Set(options.activeBuffIds)
            : null

    const byGroup = new Map()
    for (const entry of Array.isArray(entries) ? entries : []) {
        const buffId = String(entry?.id ?? "").trim()
        const buff = entry?.buff ?? entry
        if (!buffId || !buff) {
            continue
        }
        const active = activeSet ? activeSet.has(buffId) : true
        const runtimeInput = base[buffId]
        for (const rule of effectRules(buff)) {
            const config = runtimeStackConfigForRule(rule)
            if (!config?.stackGroup) {
                continue
            }
            const ruleId = effectRuleId(rule)
            const maxStacks = Math.max(0, Number(config.maxStacks ?? 1))
            const defaultStacks = Math.max(0, Math.min(maxStacks, Number(config.defaultStacks ?? maxStacks)))
            if (!byGroup.has(config.stackGroup)) {
                byGroup.set(config.stackGroup, [])
            }
            byGroup.get(config.stackGroup).push({
                buffId,
                ruleId,
                maxStacks,
                defaultStacks,
                active,
                explicitStacks: explicitRuleStacksFromRuntime(runtimeInput, ruleId, maxStacks),
            })
        }
    }

    let next = null
    for (const members of byGroup.values()) {
        const distinctBuffIds = new Set(members.map(member => member.buffId))
        if (distinctBuffIds.size < 2) {
            continue
        }
        const activeExplicit = members.filter(member => member.active && member.explicitStacks !== undefined)
        const inactiveExplicit = members.filter(member => !member.active && member.explicitStacks !== undefined)
        let resolvedStacks
        if (activeExplicit.length > 0) {
            const activeNonDefault = activeExplicit.find(member => member.explicitStacks !== member.defaultStacks)
            resolvedStacks = activeNonDefault
                ? activeNonDefault.explicitStacks
                : activeExplicit[0].explicitStacks
        } else if (inactiveExplicit.length > 0) {
            const inactiveNonDefault = inactiveExplicit.find(member => member.explicitStacks !== member.defaultStacks)
            resolvedStacks = inactiveNonDefault
                ? inactiveNonDefault.explicitStacks
                : inactiveExplicit[0].explicitStacks
        } else {
            continue
        }

        for (const member of members) {
            const clamped = Math.max(0, Math.min(member.maxStacks, resolvedStacks))
            const shouldWrite = member.active || Object.prototype.hasOwnProperty.call(base, member.buffId)
            if (!shouldWrite) {
                continue
            }
            const existingRuntime = (next ?? base)[member.buffId]
            const currentStacks = existingRuntime?.effects?.[member.ruleId]?.stacks
            if (currentStacks === clamped) {
                continue
            }
            if (!next) {
                next = { ...base }
            }
            const prevRuntime = existingRuntime && typeof existingRuntime === "object" ? existingRuntime : {}
            const prevEffects = prevRuntime.effects && typeof prevRuntime.effects === "object" ? prevRuntime.effects : {}
            const prevRule = prevEffects[member.ruleId] && typeof prevEffects[member.ruleId] === "object"
                ? prevEffects[member.ruleId]
                : {}
            next[member.buffId] = {
                ...prevRuntime,
                effects: {
                    ...prevEffects,
                    [member.ruleId]: {
                        ...prevRule,
                        stacks: clamped,
                    },
                },
            }
        }
    }

    return next ?? base
}

export function synchronizeAgentSharedStackRuntimeInputs(agent = {}, runtimeInputs = {}, activeBuffIds = null) {
    return synchronizeSharedStackGroupRuntimeInputs(
        agentSelfBuffEntriesForSharedStacks(agent),
        runtimeInputs,
        activeBuffIds ? { activeBuffIds } : {},
    )
}

export function defaultRuntimeForBuff(buff = {}) {
    buff = buff ?? {}
    const parameterDefaults = runtimeParameterDefaults(buff)
    const runtime = {
        effects: {},
        ...(Object.keys(parameterDefaults).length ? { parameters: parameterDefaults } : {}),
    }
    for (const rule of effectRules(buff)) {
        const id = effectRuleId(rule)
        const coverage = effectRuleCoverage(rule, buff)
        if ((rule.type === "derived" || rule.type === "formula")
            && !isInCombatFormulaRule(rule)
            && rule.source?.kind !== "outOfCombatStat") {
            runtime.effects[id] = {
                enabled: true,
                sourceValue: Number(rule.source?.defaultValue ?? rule.defaultSourceValue ?? 0),
            }
        } else if (rule.type === "stacked") {
            runtime.effects[id] = {
                enabled: true,
                stacks: Number(rule.defaultStacks ?? rule.maxStacks ?? 1),
            }
        } else {
            runtime.effects[id] = {
                enabled: true,
            }
        }
        if (coverage) {
            runtime.effects[id].coverage = defaultCoverageForEffectRule(rule, buff)
        }
    }
    return runtime
}

export function normalizeRuntimeForBuff(buff = {}, runtime = {}) {
    const defaults = defaultRuntimeForBuff(buff)
    const input = runtime && typeof runtime === "object" ? runtime : {}
    const preservesRuleEnabled = ["field", "boss"].includes(buff?.sourceType)
    const { coverage: legacyCoverage, effects: inputEffects, ...inputWithoutLegacyCoverage } = input
    for (const id of LEGACY_SHARP_OVERFLOW_RULE_IDS) {
        delete inputWithoutLegacyCoverage[id]
    }
    const sanitizedInputEffects = inputEffects && typeof inputEffects === "object"
        ? Object.fromEntries(Object.entries(inputEffects)
            .filter(([id]) => !LEGACY_SHARP_OVERFLOW_RULE_IDS.has(id)))
        : {}
    const next = {
        ...defaults,
        ...inputWithoutLegacyCoverage,
        effects: {
            ...defaults.effects,
            ...sanitizedInputEffects,
        },
    }
    const parameters = Object.fromEntries(runtimeParameterDefinitions(buff).flatMap(definition => {
        const id = String(definition?.id ?? "").trim()
        if (!id) return []
        return [[id, normalizedRuntimeParameterValue(
            definition,
            input?.parameters?.[id] ?? defaults?.parameters?.[id],
        )]]
    }))
    if (Object.keys(parameters).length) next.parameters = parameters
    else delete next.parameters
    for (const rule of effectRules(buff)) {
        const id = effectRuleId(rule)
        const legacyRuleRuntime = input[id] && typeof input[id] === "object" ? input[id] : {}
        const configuredEnabled = sanitizedInputEffects[id]?.enabled ?? legacyRuleRuntime.enabled
        next.effects[id] = {
            ...(defaults.effects[id] ?? { enabled: true }),
            ...legacyRuleRuntime,
            ...(next.effects[id] ?? {}),
            enabled: preservesRuleEnabled ? configuredEnabled !== false : true,
        }
        if (rule.source?.kind === "outOfCombatStat" || rule.valueSource?.kind === "teammateSkillScaling") {
            delete next.effects[id].sourceValue
        }
        // The legacy flat entry has already been merged into effects[id].
        if (rule.valueSource?.kind === "teammateSkillScaling") delete next[id]
        const coverage = effectRuleCoverage(rule, buff)
        if (coverage) {
            const explicitCoverage = input.effects?.[id]?.coverage
                ?? legacyRuleRuntime.coverage
                ?? legacyCoverage
            next.effects[id].coverage = clampCoverage(
                explicitCoverage ?? coverage.default,
                coverage,
            )
        } else {
            delete next.effects[id].coverage
        }
    }
    for (const group of runtimeSourceGroups(buff)) {
        const primaryId = group.ruleIds[0]
        let sourceValue = finiteSourceNumber(
            next.effects?.[primaryId]?.sourceValue,
            group.defaultValue ?? 0,
        )
        if (group.integer) {
            sourceValue = Math.round(sourceValue)
            if (group.min !== null) {
                sourceValue = Math.max(group.min, sourceValue)
            }
            if (group.max !== null) {
                sourceValue = Math.min(group.max, sourceValue)
            }
        }
        for (const id of group.ruleIds) {
            next.effects[id] = {
                ...(next.effects[id] ?? {}),
                sourceValue,
            }
        }
    }
    for (const group of runtimeStackGroups(buff)) {
        const primaryId = group.ruleIds[0]
        let stacks = undefined
        for (const id of group.ruleIds) {
            if (sanitizedInputEffects[id]?.stacks !== undefined) {
                stacks = sanitizedInputEffects[id].stacks
                break
            }
        }
        if (stacks === undefined) {
            stacks = next.effects?.[primaryId]?.stacks ?? group.defaultStacks ?? group.maxStacks ?? 1
        }
        for (const id of group.ruleIds) {
            next.effects[id] = {
                ...(next.effects[id] ?? {}),
                stacks,
            }
        }
    }
    return next
}

export function runtimeForBuff(item, buff) {
    return normalizeRuntimeForBuff(buff, item?.runtime)
}

function ruleTargetText(rule = {}, meta) {
    const target = rule.target ?? {}
    if (target.kind === "skill") {
        const targets = Array.isArray(target.skillTargets) ? target.skillTargets : []
        return targets.length ? `（技能：${skillTargetLabels(targets, meta).join("；")}）` : "（技能：未选择）"
    }
    if (target.kind === "anomaly") {
        const settlementLabels = {
            attribute: "属性异常",
            turbulence: "乱流",
            disorder: "紊乱",
            release: "异放",
            luminescence: "耀变",
        }
        const settlementLabel = anomalySettlementTypes(target).map(type => settlementLabels[type] ?? type).join("、")
        const effects = Array.isArray(target.anomalyEffects) ? target.anomalyEffects : []
        const labels = effects.map(effect => ANOMALY_EFFECT_LABELS[effect] ?? effect)
        const agents = Array.isArray(meta?.agents) ? meta.agents : meta?.agents?.agents ?? []
        const releaseTargets = Array.isArray(target.releaseTargets) ? target.releaseTargets : []
        const releaseLabels = releaseTargets.map(item => {
            const agent = agents.find(entry => String(entry?.id ?? "") === String(item?.agentId ?? ""))
            const profile = agent?.anomalyReleaseProfiles?.find(entry => String(entry?.id ?? "") === String(item?.profileId ?? ""))
            const agentLabel = localizedText(agent?.name) || item?.agentId
            const profileLabel = localizedText(profile?.name) || item?.profileId
            return `${agentLabel}·${profileLabel}`
        })
        const releaseText = releaseLabels.length ? `；指定异放：${releaseLabels.join("、")}` : ""
        if (releaseLabels.length && settlementLabels.release && anomalySettlementTypes(target).every(type => type === "release")) {
            return `（指定异放：${releaseLabels.join("、")}）`
        }
        return labels.length
            ? `（${settlementLabel}：${labels.join("；")}${releaseText}）`
            : `（${settlementLabel}${releaseText}）`
    }
    return ""
}

function storedRuleStatLabel(rule = {}, meta) {
    const customLabel = localizedText(rule.label)
    if (customLabel) {
        return customLabel
    }
    if (rule.stat === "critRate"
        && rule.valueSource?.kind === "corePassiveScaling") {
        return "暴击率"
    }
    if (rule.target?.kind === "skill" && rule.stat === "dmgBonus") {
        return "技能目标伤害加成%"
    }
    if (rule.target?.kind === "anomaly" && rule.stat === "anomalyDamageBonus") {
        return "指定异常增伤%"
    }
    return storedStatLabel(rule.stat, rule.mode, meta)
}

const OUT_OF_COMBAT_REQUIREMENT_STAT_LABELS = {
    hp: "初始生命值",
    atk: "初始攻击力",
    def: "初始防御力",
    critRate: "初始暴击率",
    critDmg: "初始暴击伤害",
    impact: "初始冲击力",
    anomalyMastery: "初始异常掌控",
    anomalyProficiency: "初始异常精通",
    energyRegen: "初始能量自动回复",
    penFlat: "初始穿透值",
    penRatio: "初始穿透率",
}

function storedRuleRequirementText(rule = {}, meta = {}) {
    const ids = Array.isArray(rule.requirement?.agentIds) ? rule.requirement.agentIds : []
    const agents = Array.isArray(meta?.agents) ? meta.agents : meta?.agents?.agents ?? []
    const agentText = ids.length ? `（仅限 ${ids.map(id => localizedText(agents.find(agent => agent.id === id)?.name) || id).join("、")}）` : ""
    const requirement = rule.requirement?.outOfCombatStat
    const stat = String(requirement?.stat ?? "").trim()
    if (!stat) return agentText
    const label = OUT_OF_COMBAT_REQUIREMENT_STAT_LABELS[stat] ?? stat
    const min = Number(requirement.min)
    const max = Number(requirement.max)
    const hasMin = requirement.min !== undefined && requirement.min !== null && requirement.min !== "" && Number.isFinite(min)
    const hasMax = requirement.max !== undefined && requirement.max !== null && requirement.max !== "" && Number.isFinite(max)
    if (hasMin && hasMax) return `（${label} ${min} - ${max}）${agentText}`
    if (hasMin) return `（${label} >= ${min}）${agentText}`
    if (hasMax) return `（${label} <= ${max}）${agentText}`
    return agentText
}

export function storedEffectRuleText(rule, runtime, effect, meta, displayContext = {}) {
    const id = effectRuleId(rule)
    const ruleRuntime = runtime?.effects?.[id] ?? {}
    const coverageConfig = effectRuleCoverage(rule, effect)
    const coverage = runtimeCoverageForEffectRule(rule, effect, runtime)
    const coverageValue = Number(coverage.toFixed(4))
    const coverageText = coverageConfig && coverage !== 1 ? `（覆盖率 ${coverageValue}）` : ""
    const requirementText = storedRuleRequirementText(rule, meta)
    if (rule.type === "damageModifier") {
        const rawValue = Number(rule.value ?? 0)
        const value = (rule.valueUnit === "decimal" ? rawValue * 100 : Math.abs(rawValue) > 1 ? rawValue : rawValue * 100) * coverage
        const appliesTo = rule.appliesTo ?? {}
        const scopes = [
            ...(appliesTo.damageKinds ?? []).map(kind => DAMAGE_KIND_LABELS[kind] ?? kind),
            ...(appliesTo.anomalyEffects ?? []).map(item => ANOMALY_EFFECT_LABELS[item] ?? item),
            ...(appliesTo.elements ?? []).map(item => DAMAGE_ELEMENT_SHORT_LABELS[item] ?? item),
            ...skillTargetLabels(appliesTo.skillTargets ?? [], meta),
        ]
        return `${DAMAGE_MODIFIER_KIND_LABELS[rule.kind] ?? rule.kind} +${formatStoredStatValue("dmgBonus", value)}${scopes.length ? `（${scopes.join(" / ")}）` : ""}${requirementText}${coverageText}`
    }
    if (rule.type === "derived") {
        if (rule.source?.kind === "outOfCombatStat") {
            const sourceLabel = localizedText(rule.source.label) || rule.source.stat || "局外属性"
            const ratio = Number(rule.ratio ?? rule.ratioPct ?? 0)
            return `${storedRuleStatLabel(rule, meta).replace(/%$/u, "")}按${sourceLabel}的 ${ratio}% 转化（局外面板）${coverageText}`
        }
        const sourceValue = Number(ruleRuntime.sourceValue ?? rule.defaultSourceValue ?? 0)
        const ratio = Number(rule.ratio ?? rule.ratioPct ?? 0)
        const uncapped = sourceValue * ratio / 100
        const capped = Number.isFinite(Number(rule.cap)) ? Math.min(uncapped, Number(rule.cap)) : uncapped
        const finalValue = capped * coverage
        return `${storedRuleStatLabel(rule, meta)} +${formatStoredStatValue(rule.stat, finalValue, { percentMode: rule.mode === "pct" })}${ruleTargetText(rule, meta)}${requirementText}${coverageText}`
    }
    if (rule.type === "formula") {
        const source = rule.source ?? {}
        if (isOutOfCombatFormulaRule(rule)) {
            const parameters = formulaParameterValues(rule)
            const displayLabel = storedRuleStatLabel(rule, meta)
            let text = `${displayLabel}+公式值不可用`
            const panel = displayContext?.outOfCombatPanel
            if (panel && typeof panel === "object") {
                try {
                    const { sourceValue } = prepareFormulaSourceInput(rule, { panel, readsPanel: true, boundDir: 0 })
                    const formulaValue = evaluateFormulaExpression(rule.formula?.expression ?? "", {
                        [source.variable ?? "x"]: sourceValue,
                        ...parameters,
                    })
                    const displayValue = Number(formulaValue) * coverage
                    text = `${displayLabel}+${formatStoredStatValue(rule.stat, displayValue, { percentMode: rule.mode === "pct" })}`
                } catch {
                    // Keep the authored formula text if a live preview cannot evaluate it.
                }
            }
            return `${text}${ruleTargetText(rule, meta)}${requirementText}${coverageText}`
        }
        if (isInCombatFormulaRule(rule)) {
            const sourceLabel = localizedText(source.label) || source.stat || "局内面板属性"
            const compactSummary = source.stat === "anomalyProficiency"
                && ["atkFlat", "anomalyCritRate"].includes(rule.stat)
            // A self-sourced damage bonus aimed at one move is a plain multiplier
            // in the UI; the authored expression only matters when it cannot be
            // evaluated against the current panel.
            const conciseSkillDamage = !compactSummary
                && rule.stat === "dmgBonus"
                && rule.target?.kind === "skill"
            const summaryLabel = `${storedRuleStatLabel(rule, meta)}按${sourceLabel}提升：`
            const parameters = formulaParameterValues(rule)
            const threshold = Number(parameters.threshold)
            const rate = Number(parameters.rate)
            const cap = Number(parameters.cap)
            const thresholdSkillMultiplier = rule.stat === "skillMultiplierScaleBonus"
                && rule.target?.kind === "skill"
                && source.stat === "critRate"
                && source.unit === "storedPercent"
                && rule.formula?.valueUnit === "storedPercent"
                && Number.isFinite(threshold)
                && Number.isFinite(rate)
            const statLabel = storedRuleStatLabel(rule, meta)
            const cleanStatLabel = String(statLabel ?? "").replace(/%$/u, "")
            const formatDisplayNumber = value => String(Number(Number(value).toFixed(3)))
            const resolveExprToken = token => {
                const raw = String(token ?? "").trim()
                if (!raw) return Number.NaN
                const numeric = Number(raw)
                return Number.isFinite(numeric) ? numeric : Number(parameters[raw])
            }
            const compactExpr = String(rule.formula?.expression ?? "").replace(/\s+/g, "")
            const describeKnownInCombatFormula = () => {
                const ratioMatch = compactExpr.match(/^max\(x,0\)\*(?:\(([a-zA-Z0-9_.]+)\+([a-zA-Z0-9_.]+)\)|([a-zA-Z0-9_.]+))$/)
                if (ratioMatch) {
                    const ratio = ratioMatch[3]
                        ? resolveExprToken(ratioMatch[3])
                        : resolveExprToken(ratioMatch[1]) + resolveExprToken(ratioMatch[2])
                    if (Number.isFinite(ratio) && ratio > 0) {
                        if (source.unit === "storedPercent" && rule.formula?.valueUnit === "storedPercent") {
                            return `按${sourceLabel}的${formatDisplayNumber(ratio * 100)}%提升${cleanStatLabel}`
                        }
                        const srcUnit = source.unit === "storedPercent" ? "%" : "点"
                        const outUnit = rule.formula?.valueUnit === "storedPercent" ? "%" : ""
                        return `每1${srcUnit}${sourceLabel}使${cleanStatLabel}提升${formatDisplayNumber(ratio)}${outUnit}`
                    }
                }
                const clampMatch = compactExpr.match(/^clamp\(max\(x-([a-zA-Z0-9_.]+),0\)\*([a-zA-Z0-9_.]+),0,([a-zA-Z0-9_.]+)\)$/)
                if (clampMatch) {
                    const parsedThreshold = resolveExprToken(clampMatch[1])
                    const parsedRate = resolveExprToken(clampMatch[2])
                    const parsedCap = resolveExprToken(clampMatch[3])
                    if (Number.isFinite(parsedThreshold) && Number.isFinite(parsedRate) && Number.isFinite(parsedCap)) {
                        const srcUnit = source.unit === "storedPercent" ? "%" : "点"
                        const outUnit = rule.formula?.valueUnit === "storedPercent" ? "%" : ""
                        const targetPhrase = rule.stat === "dmgBonus" ? "造成的伤害提升" : `${cleanStatLabel}提升`
                        return `${sourceLabel}超过${formatDisplayNumber(parsedThreshold)}${srcUnit === "%" ? "%" : ""}时，每超出1${srcUnit}使${targetPhrase}${formatDisplayNumber(parsedRate)}${outUnit}，上限${formatDisplayNumber(parsedCap)}${outUnit}`
                    }
                }
                const cappedLinearMatch = compactExpr.match(/^min\(max\(x,0\),([a-zA-Z0-9_.]+)\)\*([a-zA-Z0-9_.]+)$/)
                if (cappedLinearMatch) {
                    const parsedMaxSource = resolveExprToken(cappedLinearMatch[1])
                    const parsedRate = resolveExprToken(cappedLinearMatch[2])
                    if (Number.isFinite(parsedMaxSource) && Number.isFinite(parsedRate)) {
                        const srcUnit = source.unit === "storedPercent" ? "%" : "点"
                        const outUnit = rule.formula?.valueUnit === "storedPercent" ? "%" : ""
                        const capValue = parsedMaxSource * parsedRate
                        return `每1${srcUnit}${sourceLabel}使${cleanStatLabel}提升${formatDisplayNumber(parsedRate)}${outUnit}，上限${formatDisplayNumber(capValue)}${outUnit}`
                    }
                }
                return null
            }
            let text
            if (compactSummary) {
                text = `${summaryLabel}待计算`
            } else if (rule.stat === "dmgBonus" && source.stat === "critRate"
                && Number.isFinite(threshold) && Number.isFinite(rate)) {
                text = `局内暴击率超过${threshold}%时，每超出1%暴击率使造成的伤害提升${rate}%，${Number.isFinite(cap) ? `上限${cap}%` : "不设上限"}`
            } else if (thresholdSkillMultiplier) {
                text = `局内暴击率达到${threshold}%时，原倍率提升至${100 + rate}%`
            } else if (conciseSkillDamage) {
                text = `${statLabel}：提升待计算`
            } else {
                const readable = describeKnownInCombatFormula()
                if (readable) {
                    text = readable
                } else {
                    const parameterText = Object.entries(parameters)
                        .map(([name, value]) => `${name}=${value}`)
                        .join("，")
                    text = `${statLabel}按${sourceLabel}计算：${rule.formula?.expression ?? ""}${parameterText ? `（${parameterText}）` : ""}`
                }
            }
            const panel = displayContext?.inCombatPanel
            if (panel && typeof panel === "object") {
                try {
                    const evaluated = evaluateInCombatFormulaRule(rule, panel)
                    if (evaluated) {
                        const displaySourceValue = Number(Number(evaluated.sourceValue ?? 0).toFixed(3))
                        const displayValue = Number(evaluated.value ?? 0) * coverage
                            * (rule.formula?.valueUnit === "storedPercent" ? 100 : 1)
                        const resultStatLabel = rule.formula?.valueUnit === "storedPercent" ? cleanStatLabel : statLabel
                        const resultLabel = rule.stat === "dmgBonus" ? "通用伤害提升" : `${resultStatLabel} +`
                        if (compactSummary) {
                            text = `${summaryLabel} ${displayValue >= 0 ? "+" : ""}${Number(displayValue.toFixed(3))}${rule.formula?.valueUnit === "storedPercent" ? "%" : ""}`
                        } else if (conciseSkillDamage) {
                            text = `${statLabel}：提升${Number(displayValue.toFixed(3))}%`
                        } else if (thresholdSkillMultiplier) {
                            const reached = displaySourceValue >= threshold
                            text += `；当前${sourceLabel}${displaySourceValue}%，${reached ? `已触发，原倍率 ×${100 + rate}%` : "未触发"}`
                        } else {
                            text += `；当前${sourceLabel}${displaySourceValue}${source.unit === "storedPercent" ? "%" : ""}，${resultLabel}${Number(displayValue.toFixed(3))}${rule.formula?.valueUnit === "storedPercent" ? "%" : ""}`
                        }
                    }
                } catch {
                    // Keep the authored formula text if a live preview cannot evaluate it.
                }
            }
            return `${text}${ruleTargetText(rule, meta)}${requirementText}${coverageText}`
        }
        const { sourceValue } = prepareFormulaSourceInput(rule, {
            runtimeValue: ruleRuntime.sourceValue,
            fallbackSourceValue: 0,
            readsPanel: false,
            boundDir: 0,
        })
        const expression = rule.formula?.expression ?? ""
        try {
            const finalValue = evaluateFormulaExpression(expression, {
                [source.variable ?? "x"]: sourceValue,
                ...formulaParameterValues(rule),
            }) * coverage
            return `${storedRuleStatLabel(rule, meta)} +${formatStoredStatValue(rule.stat, finalValue, { percentMode: rule.mode === "pct" })}${ruleTargetText(rule, meta)}${requirementText}${coverageText}`
        } catch {
            return `${storedRuleStatLabel(rule, meta)}：公式无效`
        }
    }
    if (rule.type === "stacked") {
        const stacks = Number(ruleRuntime.stacks ?? rule.defaultStacks ?? rule.maxStacks ?? 1)
        const displayValuePerStack = Number(rule.displayValuePerStack ?? rule.valuePerStack ?? rule.value ?? 0)
        const valuePerStack = Number.isFinite(displayValuePerStack)
            ? displayValuePerStack
            : Number(rule.valuePerStack ?? rule.value ?? 0)
        const hasActivationStacks = rule.activationStacks !== undefined
            && rule.activationStacks !== null
            && rule.activationStacks !== ""
            && Number.isFinite(Number(rule.activationStacks))
        const activationStacks = hasActivationStacks ? Number(rule.activationStacks) : null
        const displayActivationValue = Number(rule.displayValue ?? rule.value)
        const hasActivationValue = activationStacks !== null && Number.isFinite(displayActivationValue)
        const activeValue = hasActivationValue ? displayActivationValue : valuePerStack * stacks
        const value = (activationStacks === null || stacks >= activationStacks ? activeValue : 0) * coverage
        const runtimeText = coverageConfig
            ? `${stacks}/${rule.maxStacks ?? stacks} 层，覆盖率 ${coverageValue}`
            : `${stacks}/${rule.maxStacks ?? stacks} 层`
        return `${storedRuleStatLabel(rule, meta)} +${formatStoredStatValue(rule.stat, value, { percentMode: rule.mode === "pct" })}${ruleTargetText(rule, meta)}${requirementText}（${runtimeText}）`
    }
    if (isGuaranteedCritRule(rule)) {
        return `必定暴击${ruleTargetText(rule, meta)}${requirementText}${coverageText}`
    }
    const displayValue = Number(rule.displayValue ?? rule.value ?? 0)
    const value = (Number.isFinite(displayValue) ? displayValue : Number(rule.value ?? 0)) * coverage
    const sign = value < 0 ? "" : "+"
    return `${storedRuleStatLabel(rule, meta)} ${sign}${formatStoredStatValue(rule.stat, value, { percentMode: rule.mode === "pct" })}${ruleTargetText(rule, meta)}${requirementText}${coverageText}`
}

export function storedBuffModifierText(modifier = {}) {
    const operation = modifier.operation ?? "multiplyResolvedValue"
    if (operation === "addValue") {
        const value = Number(modifier.value)
        if (!Number.isFinite(value) || value === 0) {
            return ""
        }
        const label = localizedText(modifier.label)
        if (label) {
            return label
        }
        const sign = value > 0 ? "+" : ""
        return `关联 Buff 基础数值 ${sign}${Number(value.toFixed(3))}`
    }
    if (operation === "addSkillTag") {
        const skillTag = String(modifier.skillTag ?? "").trim()
        if (!skillTag) {
            return ""
        }
        const label = localizedText(modifier.label)
        if (label) {
            return label
        }
        return `招式视为[${skillTagLabel(skillTag)}]`
    }
    const factor = Number(modifier.factor ?? 1)
    if (operation !== "multiplyResolvedValue" || !Number.isFinite(factor)) {
        return ""
    }

    const label = localizedText(modifier.label)
    if (label) {
        return label
    }

    const targetBuffs = Array.isArray(modifier.targetBuffIds) ? modifier.targetBuffIds.filter(Boolean) : []
    const targetEffects = Array.isArray(modifier.targetEffectIds) ? modifier.targetEffectIds.filter(Boolean) : []
    const targetText = [
        targetBuffs.length ? `目标 Buff ${targetBuffs.join(" / ")}` : "",
        targetEffects.length ? `效果 ${targetEffects.join(" / ")}` : "",
    ].filter(Boolean).join("；")
    const factorText = `${Number((factor * 100).toFixed(3))}%`
    return `${label || "Buff 修饰"}：${targetText || "未选择目标"} × ${factorText}`
}

export function storedBuffModifierTexts(effect) {
    return buffModifiers(effect)
        .map(storedBuffModifierText)
        .filter(Boolean)
}

export function storedEffectRulesText(effect, runtime = defaultRuntimeForBuff(effect), meta, displayContext = {}) {
    return effectRules(effect)
        .map(rule => storedEffectRuleText(rule, runtime, effect ?? {}, meta, displayContext))
        .filter(Boolean)
        .join("，")
}

export function normalizeLegacyBuffStat(stat) {
    return stat === "sharpCritRate" ? "critRate" : stat
}

export function normalizeCustomBuffStat(stat, meta) {
    if (!stat?.stat) {
        return null
    }
    if (["sharpOverflowPerCritRate", "sharpOverflowCap"].includes(stat.stat)) {
        return null
    }
    const value = Number(stat.value ?? 0)
    if (!Number.isFinite(value) || value === 0) {
        return null
    }
    const normalizedStat = normalizeLegacyBuffStat(stat.stat)
    const coverage = normalizeCustomBuffCoverageConfig(stat.coverage)
    return {
        id: stat.id ?? `${normalizedStat}-${Date.now()}`,
        label: stat.label ?? statLabel(normalizedStat, meta),
        stat: normalizedStat,
        value,
        mode: stat.mode ?? "flat",
        basis: stat.basis ?? null,
        ...(stat.optionId ? { optionId: String(stat.optionId) } : {}),
        ...(coverage ? { coverage } : {}),
    }
}

export function normalizeCustomBuffEffect(effect) {
    if (!["damageModifier", "fixed"].includes(effect?.type ?? "")) {
        return null
    }
    const value = Number(effect.value ?? 0)
    if (!Number.isFinite(value) || value === 0) {
        return null
    }
    if (["sharpOverflowPerCritRate", "sharpOverflowCap"].includes(effect.stat)
        || ["sharpOverflowPerCritRate", "sharpOverflowCap"].includes(effect.kind)) {
        return null
    }
    const coverage = normalizeCustomBuffCoverageConfig(effect.coverage)
    if ((effect?.type ?? "") === "fixed") {
        const target = effect.target?.kind === "skill"
            ? {
                kind: "skill",
                skillTargets: normalizeSkillTargets(effect.target.skillTargets),
                ...(Array.isArray(effect.target.damageKinds) && effect.target.damageKinds.length
                    ? { damageKinds: [...new Set(effect.target.damageKinds.map(String).filter(Boolean))] }
                    : {}),
                ...(Array.isArray(effect.target.releaseTargets) && effect.target.releaseTargets.length
                    ? { releaseTargets: effect.target.releaseTargets.map(target => ({
                        agentId: String(target?.agentId ?? ""),
                        profileId: String(target?.profileId ?? ""),
                    })).filter(target => target.agentId && target.profileId) }
                    : {}),
            }
            : effect.target?.kind === "anomaly"
                ? {
                    kind: "anomaly",
                    ...(Array.isArray(effect.target.settlementTypes)
                        ? { settlementTypes: [...new Set(effect.target.settlementTypes.map(String).filter(Boolean))] }
                        : { settlementType: String(effect.target.settlementType ?? "attribute") }),
                    ...(Array.isArray(effect.target.anomalyEffects) && effect.target.anomalyEffects.length
                        ? { anomalyEffects: [...new Set(effect.target.anomalyEffects.map(String).filter(Boolean))] }
                        : {}),
                    ...(Array.isArray(effect.target.anomalyVariants) && effect.target.anomalyVariants.length
                        ? { anomalyVariants: [...new Set(effect.target.anomalyVariants.map(String).filter(Boolean))] }
                        : {}),
                    ...(Array.isArray(effect.target.releaseTargets) && effect.target.releaseTargets.length
                        ? { releaseTargets: effect.target.releaseTargets.map(target => ({
                            agentId: String(target?.agentId ?? ""),
                            profileId: String(target?.profileId ?? ""),
                        })).filter(target => target.agentId && target.profileId) }
                        : {}),
                }
            : { kind: "default" }
        if (target.kind === "skill" && !target.skillTargets.length) {
            return null
        }
        return {
            id: effect.id ?? `${effect.stat ?? "effect"}-${Date.now()}`,
            type: "fixed",
            stat: normalizeLegacyBuffStat(effect.stat),
            value,
            mode: effect.mode ?? "flat",
            ...(effect.basis ? { basis: effect.basis } : {}),
            ...(effect.optionId ? { optionId: String(effect.optionId) } : {}),
            ...(coverage ? { coverage } : {}),
            target,
            ...(effect.appliesTo ? { appliesTo: normalizeSkillTargetsInValue(effect.appliesTo) } : {}),
            label: effect.label ?? null,
        }
    }
    return {
        id: effect.id ?? `${effect.kind ?? "damage-modifier"}-${Date.now()}`,
        type: "damageModifier",
        kind: normalizeLegacyBuffStat(effect.kind),
        value,
        valueUnit: effect.valueUnit ?? null,
        appliesTo: effect.appliesTo ? normalizeSkillTargetsInValue(effect.appliesTo) : null,
        ...(coverage ? { coverage } : {}),
        label: effect.label ?? null,
    }
}

function wEngineIdFromTeamBuffKey(key) {
    const match = String(key ?? "").match(/^wEngine:(.+)\.team$/)
    return match?.[1] ?? ""
}

function wEngineForTeamBuffKey(key, meta) {
    const wEngineId = wEngineIdFromTeamBuffKey(key)
    return (meta?.wEngines ?? []).find(item => item.id === wEngineId) ?? null
}

function skillTargetDisplayOrder(target = {}) {
    const order = SKILL_TYPES.indexOf(String(target.skillType ?? ""))
    return order >= 0 ? order : 100
}

function skillTargetLabels(targets = [], meta = {}) {
    return targets
        .flatMap(target => normalizeSkillTarget(target))
        .map((target, index) => ({
            label: skillTargetLabel(target, meta),
            order: skillTargetDisplayOrder(target),
            index,
        }))
        .filter(item => item.label)
        .sort((a, b) => a.order - b.order || a.index - b.index)
        .map(item => item.label)
}

export function skillTargetLabel(target = {}, meta = {}) {
    const normalizedTargets = normalizeSkillTarget(target)
    if (normalizedTargets.length > 1) {
        return normalizedTargets.map(item => skillTargetLabel(item, meta)).filter(Boolean).join(" / ")
    }
    const normalized = normalizedTargets[0] ?? target
    if (normalized.kind === "skillType") {
        return skillTypeLabel(normalized.skillType) || "未选择技能大类"
    }
    if (normalized.kind === "skillTag") {
        return skillTagLabel(normalized.skillTag) || "未选择招式标签"
    }
    if (unknownLegacySkillTargetPrefixes(normalized).length) {
        return "旧版招式目标"
    }
    const skillSet = (meta?.agentSkills ?? []).find(item => item.id === normalized.agentSkillId)
    const agent = (meta?.agents ?? []).find(item => item.id === skillSet?.agentId || item.id === normalized.agentSkillId)
    const category = (skillSet?.categories ?? []).find(item => item.id === normalized.categoryId)
    const move = (category?.moves ?? []).find(item => item.id === normalized.moveId)
    const row = (move?.rows ?? []).find(item => item.id === normalized.rowId)
    const agentLabel = String(localizedText(agent?.name) || localizedText(skillSet?.name) || normalized.agentSkillId || "")
        .replace(/技能倍率$/, "")
        .trim()
    if (!normalized.moveId && !normalized.rowId) {
        return [
            agentLabel,
            skillTypeLabel(normalized.skillType) || localizedText(category?.name),
        ].filter(Boolean).join("/") || "全部角色"
    }
    return [
        agentLabel || "全部角色",
        localizedText(move?.name) || normalized.moveId,
        normalized.rowId ? localizedText(row?.label) || normalized.rowId : "",
    ].filter(Boolean).join("/")
}

export function sanitizeAddedCombatBuffs(addedBuffs = [], meta) {
    return (Array.isArray(addedBuffs) ? addedBuffs : [])
        .map(item => {
            if (!item?.id || !item?.sourceCategory || !item?.sourceKind) {
                return null
            }
            if (item.sourceKind === "custom") {
                const stats = (item.stats ?? []).map(stat => normalizeCustomBuffStat(stat, meta)).filter(Boolean)
                const effects = (item.effects ?? []).map(effect => normalizeCustomBuffEffect(effect)).filter(Boolean)
                if (!stats.length && !effects.length) {
                    return null
                }
                const coverage = normalizeCustomBuffCoverageConfig(item.coverage)
                return {
                    id: item.id,
                    sourceCategory: "custom",
                    sourceKind: "custom",
                    name: item.name || "自定义 Buff",
                    ...(item.enabled === false ? { enabled: false } : {}),
                    ...(coverage ? { coverage } : {}),
                    stats,
                    effects,
                    runtime: stripLegacySharpOverflowRuntime(item.runtime ?? null),
                }
            }
            if (item.sourceKind === "teammateDriveDisc4pc" && !item.setId) {
                return null
            }
            const wEngine = item.sourceKind === "wEngineTeam"
                ? wEngineForTeamBuffKey(item.id, meta)
                : null
            return {
                id: item.id,
                sourceCategory: item.sourceCategory,
                sourceKind: item.sourceKind,
                setId: item.setId ?? null,
                ...(item.sourceKind === "wEngineTeam" ? {
                    wEngineModificationLevel: clampWEngineModificationLevel(item.wEngineModificationLevel, wEngine ?? {}),
                } : {}),
                runtime: item.runtime ?? null,
            }
        })
        .filter(Boolean)
}

export const ZHAO_CORE_BUFF_ID = "buff_7a09645b2f"
export const ZHAO_ADDITIONAL_BUFF_ID = "zhao.additional.cohesion"
export const ZHAO_ADDITIONAL_EFFECT_ID = "effect_zhao_hp_to_dmg"

function isPlainRecord(value) {
    return Boolean(value && typeof value === "object" && !Array.isArray(value))
}

export function extractLegacyZhaoAdditionalEffectRuntime(runtimeInputs = {}) {
    const legacy = runtimeInputs?.[ZHAO_CORE_BUFF_ID]
    if (!isPlainRecord(legacy)) {
        return { effect: null, wasExplicitlyDisabled: false }
    }
    const legacyEffect = legacy.effects?.[ZHAO_ADDITIONAL_EFFECT_ID] ?? legacy[ZHAO_ADDITIONAL_EFFECT_ID]
    const effect = {}
    let wasExplicitlyDisabled = false
    if (isPlainRecord(legacyEffect)) {
        if (legacyEffect.enabled === false || Number(legacyEffect.coverage) === 0) {
            wasExplicitlyDisabled = true
        }
        if (legacyEffect.sourceValue !== undefined) effect.sourceValue = legacyEffect.sourceValue
        if (legacyEffect.coverage !== undefined) effect.coverage = legacyEffect.coverage
    }
    if (effect.sourceValue === undefined && legacy.sourceValue !== undefined) {
        effect.sourceValue = legacy.sourceValue
    }
    if (effect.coverage === undefined && legacy.coverage !== undefined) {
        effect.coverage = legacy.coverage
    }
    return {
        effect: Object.keys(effect).length ? effect : null,
        wasExplicitlyDisabled,
    }
}

export function mergeLegacySplitBuffRuntimeInput(buffId, runtimeInputs = {}) {
    const own = isPlainRecord(runtimeInputs?.[buffId]) ? runtimeInputs[buffId] : {}
    if (buffId !== ZHAO_ADDITIONAL_BUFF_ID) {
        return own
    }
    const { effect: legacyEffect } = extractLegacyZhaoAdditionalEffectRuntime(runtimeInputs)
    if (!legacyEffect) {
        return own
    }
    const ownEffect = isPlainRecord(own.effects?.[ZHAO_ADDITIONAL_EFFECT_ID])
        ? own.effects[ZHAO_ADDITIONAL_EFFECT_ID]
        : isPlainRecord(own[ZHAO_ADDITIONAL_EFFECT_ID])
            ? own[ZHAO_ADDITIONAL_EFFECT_ID]
            : {}
    return {
        ...own,
        effects: {
            ...(isPlainRecord(own.effects) ? own.effects : {}),
            [ZHAO_ADDITIONAL_EFFECT_ID]: {
                ...legacyEffect,
                ...ownEffect,
            },
        },
    }
}

export function combatConfigForAgent(agentId, meta) {
    const config = configForAgent(agentId)
    return {
        addedBuffs: sanitizeAddedCombatBuffs(config.combat?.addedBuffs, meta),
    }
}

export function createCombatUiController(options = {}) {
    const getMeta = options.getMeta ?? (() => null)
    return {
        nameOf,
        localizedText,
        statLabel: key => statLabel(key, getMeta()),
        storedStatLabel: (key, mode = "") => storedStatLabel(key, mode, getMeta()),
        formatValue,
        formatStoredStatValue,
        coreSkillSummary: (agent, level) => coreSkillSummary(agent, level, getMeta()),
        agentAttributeText,
        effectStats,
        effectRules,
        effectRuleId,
        effectRuleCoverage,
        defaultCoverageForEffectRule,
        runtimeCoverageForEffectRule,
        clampWEngineModificationLevel,
        materializeWEngineForModificationLevel,
        buffModifiers,
        defaultRuntimeForBuff,
        normalizeRuntimeForBuff,
        runtimeForBuff,
        runtimeSourceConfigForRule,
        runtimeSourceGroupKey,
        runtimeSourceGroups,
        runtimeSourceGroupForRule,
        runtimeSourceGroupForKey,
        runtimeSourceRuleIdsForGroup,
        runtimeStackConfigForRule,
        runtimeStackGroupKey,
        runtimeStackGroups,
        runtimeStackGroupForRule,
        runtimeStackGroupForKey,
        runtimeStackRuleIdsForGroup,
        storedBuffModifierText,
        storedBuffModifierTexts,
        storedEffectRulesText: (effect, runtime = defaultRuntimeForBuff(effect)) => storedEffectRulesText(effect, runtime, getMeta()),
        loadHomeSelection,
        saveHomeSelection,
        configForAgent,
        sanitizeAddedCombatBuffs: buffs => sanitizeAddedCombatBuffs(buffs, getMeta()),
        combatConfigForAgent: agentId => combatConfigForAgent(agentId, getMeta()),
        includeDriveDiscBuffs: options.includeDriveDiscBuffs !== false,
        preserveHiddenDriveDiscBuffs: Boolean(options.preserveHiddenDriveDiscBuffs),
    }
}
