import {
    DAMAGE_ELEMENTS,
    ELEMENT_RES_IGNORE_STAT_BY_ELEMENT,
    ELEMENT_RES_REDUCTION_STAT_BY_ELEMENT,
} from "./effectRuleTargets.js"
import { skillTypeForMove } from "./skillTargets.js"

const DAMAGE_ELEMENT_SHORT_LABELS = Object.freeze({
    physical: "物理",
    fire: "火",
    ice: "冰",
    electric: "电",
    ether: "以太",
    wind: "风",
    lumiflux: "流明",
})

export const CUSTOM_BUFF_GROUPS = Object.freeze([
    Object.freeze({ key: "panel", label: "基础面板" }),
    Object.freeze({ key: "critAndPen", label: "暴击与穿透" }),
    Object.freeze({ key: "anomalyPanel", label: "异常属性" }),
    Object.freeze({ key: "damage", label: "通用与属性增伤" }),
    Object.freeze({ key: "sheerAndSharp", label: "贯穿与锐化" }),
    Object.freeze({ key: "anomalyAndDisorder", label: "异常与紊乱" }),
    Object.freeze({ key: "enemyAndStun", label: "敌方与失衡" }),
    Object.freeze({ key: "skillMultiplier", label: "技能倍率" }),
])

export const CUSTOM_BUFF_UI_CATEGORIES = Object.freeze([
    Object.freeze({ key: "common", label: "常用" }),
    Object.freeze({ key: "panel", label: "面板" }),
    Object.freeze({ key: "damage", label: "增伤" }),
    Object.freeze({ key: "sheerAndSharp", label: "贯穿与锐化" }),
    Object.freeze({ key: "anomaly", label: "异常" }),
    Object.freeze({ key: "enemy", label: "敌方与失衡" }),
    Object.freeze({ key: "skillMultiplier", label: "技能倍率" }),
])

export const CUSTOM_BUFF_GROUP_LABELS = Object.freeze(
    Object.fromEntries(CUSTOM_BUFF_GROUPS.map(group => [group.key, group.label])),
)

export const ELEMENT_RES_REDUCTION_STATS = Object.freeze(Object.values(ELEMENT_RES_REDUCTION_STAT_BY_ELEMENT))
export const ELEMENT_RES_IGNORE_STATS = Object.freeze(Object.values(ELEMENT_RES_IGNORE_STAT_BY_ELEMENT))

const ELEMENT_BY_RES_REDUCTION_STAT = Object.freeze(
    Object.fromEntries(Object.entries(ELEMENT_RES_REDUCTION_STAT_BY_ELEMENT).map(([element, stat]) => [stat, element])),
)
const ELEMENT_BY_RES_IGNORE_STAT = Object.freeze(
    Object.fromEntries(Object.entries(ELEMENT_RES_IGNORE_STAT_BY_ELEMENT).map(([element, stat]) => [stat, element])),
)

export function customBuffElementShortLabel(element = "") {
    return DAMAGE_ELEMENT_SHORT_LABELS[String(element ?? "").trim()] ?? "当前属性"
}

export const CUSTOM_BUFF_OPTION_DEFINITIONS = Object.freeze([
    // 基础面板
    Object.freeze({
        id: "atkFlat",
        stat: "atkFlat",
        label: "固定攻击力",
        shortLabel: "固定攻击",
        group: "panel",
        uiCategory: "panel",
        panelMatrixRow: "atk",
        panelMatrixCol: "flat",
        unit: "flat",
        step: 1,
        mode: "flat",
        basis: null,
        scopes: Object.freeze(["default"]),
        commonOrder: 2,
        quickPresetLabel: "固定攻击",
        quickPresetOrder: 2,
        aliases: Object.freeze(["固攻", "小攻击", "攻击", "攻击力", "白字攻击", "atk"]),
    }),
    Object.freeze({
        id: "atkPctBase",
        stat: "atkPct",
        label: "基础攻击力%",
        shortLabel: "基础攻击%",
        group: "panel",
        uiCategory: "panel",
        panelMatrixRow: "atk",
        panelMatrixCol: "base",
        unit: "pct",
        step: 0.1,
        mode: "pct",
        basis: "baseAtk",
        scopes: Object.freeze(["default"]),
        aliases: Object.freeze(["大攻击", "基础攻", "白值攻击", "攻击百分比", "atk%"]),
    }),
    Object.freeze({
        id: "atkPctOutOfCombat",
        stat: "atkPct",
        label: "局外攻击力%",
        shortLabel: "局外攻击%",
        group: "panel",
        uiCategory: "panel",
        panelMatrixRow: "atk",
        panelMatrixCol: "outOfCombat",
        unit: "pct",
        step: 0.1,
        mode: "pct",
        basis: "outOfCombatAtk",
        scopes: Object.freeze(["default"]),
        commonOrder: 1,
        quickPresetLabel: "局外攻击%",
        quickPresetOrder: 1,
        aliases: Object.freeze(["局外攻", "局内大攻击", "攻击百分比", "进战攻击", "atk%"]),
    }),
    Object.freeze({
        id: "hpFlat",
        stat: "hpFlat",
        label: "固定生命值",
        shortLabel: "固定生命",
        group: "panel",
        uiCategory: "panel",
        panelMatrixRow: "hp",
        panelMatrixCol: "flat",
        unit: "flat",
        step: 1,
        mode: "flat",
        basis: null,
        scopes: Object.freeze(["default"]),
        aliases: Object.freeze(["固生", "小生命", "生命", "血量", "hp"]),
    }),
    Object.freeze({
        id: "hpPctBase",
        stat: "hpPct",
        label: "基础生命值%",
        shortLabel: "基础生命%",
        group: "panel",
        uiCategory: "panel",
        panelMatrixRow: "hp",
        panelMatrixCol: "base",
        unit: "pct",
        step: 0.1,
        mode: "pct",
        basis: "baseHp",
        scopes: Object.freeze(["default"]),
        aliases: Object.freeze(["大生命", "基础血量", "生命百分比", "hp%"]),
    }),
    Object.freeze({
        id: "hpPctOutOfCombat",
        stat: "hpPct",
        label: "局外生命值%",
        shortLabel: "局外生命%",
        group: "panel",
        uiCategory: "panel",
        panelMatrixRow: "hp",
        panelMatrixCol: "outOfCombat",
        unit: "pct",
        step: 0.1,
        mode: "pct",
        basis: "outOfCombatHp",
        scopes: Object.freeze(["default"]),
        aliases: Object.freeze(["局外生命", "局外血量", "生命百分比", "hp%"]),
    }),
    Object.freeze({
        id: "defFlat",
        stat: "defFlat",
        label: "固定防御力",
        shortLabel: "固定防御",
        group: "panel",
        uiCategory: "panel",
        panelMatrixRow: "def",
        panelMatrixCol: "flat",
        unit: "flat",
        step: 1,
        mode: "flat",
        basis: null,
        scopes: Object.freeze(["default"]),
        commonOrder: 3,
        quickPresetLabel: "固定防御",
        quickPresetOrder: 3,
        aliases: Object.freeze(["固防", "小防御", "防御", "防", "def"]),
    }),
    Object.freeze({
        id: "defPctBase",
        stat: "defPct",
        label: "基础防御力%",
        shortLabel: "基础防御%",
        group: "panel",
        uiCategory: "panel",
        panelMatrixRow: "def",
        panelMatrixCol: "base",
        unit: "pct",
        step: 0.1,
        mode: "pct",
        basis: "baseDef",
        scopes: Object.freeze(["default"]),
        aliases: Object.freeze(["大防御", "基础防", "防御百分比", "def%"]),
    }),
    Object.freeze({
        id: "defPctOutOfCombat",
        stat: "defPct",
        label: "局外防御力%",
        shortLabel: "局外防御%",
        group: "panel",
        uiCategory: "panel",
        panelMatrixRow: "def",
        panelMatrixCol: "outOfCombat",
        unit: "pct",
        step: 0.1,
        mode: "pct",
        basis: "outOfCombatDef",
        scopes: Object.freeze(["default"]),
        aliases: Object.freeze(["局外防", "防御百分比", "def%"]),
    }),
    Object.freeze({
        id: "impactFlat",
        stat: "impactFlat",
        label: "固定冲击力",
        group: "panel",
        uiCategory: "panel",
        unit: "flat",
        step: 1,
        mode: "flat",
        basis: null,
        scopes: Object.freeze(["default"]),
        aliases: Object.freeze(["固冲击", "冲击", "失衡值", "impact"]),
    }),
    Object.freeze({
        id: "impactPct",
        stat: "impactPct",
        label: "冲击力%",
        group: "panel",
        uiCategory: "panel",
        unit: "pct",
        step: 0.1,
        mode: "flat",
        basis: null,
        scopes: Object.freeze(["default"]),
        aliases: Object.freeze(["冲击", "冲击百分比", "impact%"]),
    }),
    Object.freeze({
        id: "energyRegenPct",
        stat: "energyRegenPct",
        label: "能量自动回复%",
        group: "panel",
        uiCategory: "panel",
        unit: "pct",
        step: 0.1,
        mode: "flat",
        basis: null,
        scopes: Object.freeze(["default"]),
        aliases: Object.freeze(["回能", "充能", "能量回复", "er"]),
    }),

    // 暴击与穿透
    Object.freeze({
        id: "critRate",
        stat: "critRate",
        label: "暴击率%",
        group: "critAndPen",
        uiCategory: "panel",
        unit: "pct",
        step: 0.1,
        mode: "flat",
        basis: null,
        scopes: Object.freeze(["default"]),
        commonOrder: 4,
        quickPresetLabel: "暴击率%",
        quickPresetOrder: 4,
        aliases: Object.freeze(["暴率", "爆率", "暴击", "爆击率", "双暴", "cr", "crit"]),
    }),
    Object.freeze({
        id: "critDmg",
        stat: "critDmg",
        label: "暴击伤害%",
        group: "critAndPen",
        uiCategory: "panel",
        unit: "pct",
        step: 0.1,
        mode: "flat",
        basis: null,
        scopes: Object.freeze(["default"]),
        commonOrder: 5,
        quickPresetLabel: "暴击伤害%",
        quickPresetOrder: 5,
        aliases: Object.freeze(["暴伤", "爆伤", "爆击伤害", "暴击", "双暴", "cd", "cdmg"]),
    }),
    Object.freeze({
        id: "penRatio",
        stat: "penRatio",
        label: "穿透率%",
        group: "critAndPen",
        uiCategory: "panel",
        unit: "pct",
        step: 0.1,
        mode: "flat",
        basis: null,
        scopes: Object.freeze(["default"]),
        aliases: Object.freeze(["穿透", "大穿透", "pen"]),
    }),
    Object.freeze({
        id: "penFlat",
        stat: "penFlat",
        label: "穿透值",
        group: "critAndPen",
        uiCategory: "panel",
        unit: "flat",
        step: 1,
        mode: "flat",
        basis: null,
        scopes: Object.freeze(["default"]),
        aliases: Object.freeze(["穿透", "小穿透", "固定穿透", "pen"]),
    }),

    // 异常属性
    Object.freeze({
        id: "anomalyProficiency",
        stat: "anomalyProficiency",
        label: "异常精通",
        group: "anomalyPanel",
        uiCategory: "anomaly",
        unit: "flat",
        step: 1,
        mode: "flat",
        basis: null,
        scopes: Object.freeze(["default"]),
        commonOrder: 7,
        aliases: Object.freeze(["精通", "异常", "ap"]),
    }),
    Object.freeze({
        id: "anomalyMasteryFlat",
        stat: "anomalyMasteryFlat",
        label: "固定异常掌控",
        group: "anomalyPanel",
        uiCategory: "anomaly",
        unit: "flat",
        step: 1,
        mode: "flat",
        basis: null,
        scopes: Object.freeze(["default"]),
        aliases: Object.freeze(["掌控", "固掌控", "异常掌控", "am"]),
    }),
    Object.freeze({
        id: "anomalyMasteryPct",
        stat: "anomalyMastery",
        label: "异常掌控%",
        group: "anomalyPanel",
        uiCategory: "anomaly",
        unit: "pct",
        step: 0.1,
        mode: "flat",
        basis: null,
        scopes: Object.freeze(["default"]),
        aliases: Object.freeze(["掌控", "掌控百分比", "异常掌控", "am%"]),
    }),

    // 通用与属性增伤
    Object.freeze({
        id: "dmgBonus",
        stat: "dmgBonus",
        label: "通用伤害%",
        skillLabel: "技能目标伤害加成%",
        group: "damage",
        uiCategory: "damage",
        unit: "pct",
        step: 0.1,
        mode: "flat",
        basis: null,
        scopes: Object.freeze(["default", "skill"]),
        commonOrder: 6,
        skillCommonOrder: 1,
        quickPresetLabel: "通用增伤%",
        quickPresetOrder: 6,
        aliases: Object.freeze(["增伤", "伤害加成", "全增伤", "通用增伤", "技能增伤", "dmg"]),
    }),
    Object.freeze({
        id: "imbuementDmgBonus",
        stat: "imbuementDmgBonus",
        label: "浸染增伤%",
        group: "damage",
        uiCategory: "damage",
        unit: "pct",
        step: 0.1,
        mode: "eventModifier",
        basis: null,
        scopes: Object.freeze(["default"]),
        aliases: Object.freeze(["浸染", "增伤"]),
    }),
    Object.freeze({
        id: "finalDmgBonus",
        stat: "finalDmgBonus",
        label: "最终伤害提升%",
        group: "damage",
        uiCategory: "damage",
        unit: "pct",
        step: 0.1,
        mode: "eventModifier",
        basis: null,
        scopes: Object.freeze(["default", "skill"]),
        skillCommonOrder: 2,
        aliases: Object.freeze(["终伤", "独立增伤", "增伤", "最终增伤"]),
    }),
    Object.freeze({
        id: "physicalDmg",
        stat: "physicalDmg",
        label: "物理伤害%",
        skillLabel: "物理伤害加成%",
        group: "damage",
        uiCategory: "damage",
        element: "physical",
        unit: "pct",
        step: 0.1,
        mode: "flat",
        basis: null,
        scopes: Object.freeze(["default", "skill"]),
        aliases: Object.freeze(["物伤", "物理增伤", "增伤", "属性增伤"]),
    }),
    Object.freeze({
        id: "fireDmg",
        stat: "fireDmg",
        label: "火属性伤害%",
        skillLabel: "火属性伤害加成%",
        group: "damage",
        uiCategory: "damage",
        element: "fire",
        unit: "pct",
        step: 0.1,
        mode: "flat",
        basis: null,
        scopes: Object.freeze(["default", "skill"]),
        aliases: Object.freeze(["火伤", "火增伤", "增伤", "属性增伤"]),
    }),
    Object.freeze({
        id: "iceDmg",
        stat: "iceDmg",
        label: "冰属性伤害%",
        skillLabel: "冰属性伤害加成%",
        group: "damage",
        uiCategory: "damage",
        element: "ice",
        unit: "pct",
        step: 0.1,
        mode: "flat",
        basis: null,
        scopes: Object.freeze(["default", "skill"]),
        aliases: Object.freeze(["冰伤", "冰增伤", "增伤", "属性增伤"]),
    }),
    Object.freeze({
        id: "electricDmg",
        stat: "electricDmg",
        label: "电属性伤害%",
        skillLabel: "电属性伤害加成%",
        group: "damage",
        uiCategory: "damage",
        element: "electric",
        unit: "pct",
        step: 0.1,
        mode: "flat",
        basis: null,
        scopes: Object.freeze(["default", "skill"]),
        aliases: Object.freeze(["电伤", "电增伤", "增伤", "属性增伤"]),
    }),
    Object.freeze({
        id: "etherDmg",
        stat: "etherDmg",
        label: "以太伤害%",
        skillLabel: "以太伤害加成%",
        group: "damage",
        uiCategory: "damage",
        element: "ether",
        unit: "pct",
        step: 0.1,
        mode: "flat",
        basis: null,
        scopes: Object.freeze(["default", "skill"]),
        aliases: Object.freeze(["以太伤", "以太增伤", "增伤", "属性增伤"]),
    }),
    Object.freeze({
        id: "windDmg",
        stat: "windDmg",
        label: "风属性伤害%",
        skillLabel: "风属性伤害加成%",
        group: "damage",
        uiCategory: "damage",
        element: "wind",
        unit: "pct",
        step: 0.1,
        mode: "flat",
        basis: null,
        scopes: Object.freeze(["default", "skill"]),
        aliases: Object.freeze(["风伤", "风增伤", "增伤", "属性增伤"]),
    }),

    // 贯穿与锐化
    Object.freeze({
        id: "sheerForceFlat",
        stat: "sheerForceFlat",
        label: "固定贯穿力",
        group: "sheerAndSharp",
        uiCategory: "sheerAndSharp",
        unit: "flat",
        step: 1,
        mode: "flat",
        basis: null,
        scopes: Object.freeze(["default"]),
        aliases: Object.freeze(["贯穿", "贯穿力", "命破"]),
    }),
    Object.freeze({
        id: "sheerDmgBonus",
        stat: "sheerDmgBonus",
        label: "贯穿增伤%",
        group: "sheerAndSharp",
        uiCategory: "sheerAndSharp",
        unit: "pct",
        step: 0.1,
        mode: "eventModifier",
        basis: null,
        scopes: Object.freeze(["default", "skill"]),
        skillCommonOrder: 5,
        aliases: Object.freeze(["贯穿", "贯穿伤害", "增伤", "命破"]),
    }),
    Object.freeze({
        id: "sharpDmgBonus",
        stat: "sharpDmgBonus",
        label: "锐化伤害加成%",
        group: "sheerAndSharp",
        uiCategory: "sheerAndSharp",
        unit: "pct",
        step: 0.1,
        mode: "eventModifier",
        basis: null,
        scopes: Object.freeze(["default", "skill"]),
        commonOrder: 8,
        skillCommonOrder: 6,
        aliases: Object.freeze(["锐化", "锐化增伤", "增伤", "锋御"]),
    }),
    Object.freeze({
        id: "lacerationDmg",
        stat: "lacerationDmg",
        label: "锐暴伤害%",
        skillLabel: "锐暴伤害加成%",
        group: "sheerAndSharp",
        uiCategory: "sheerAndSharp",
        unit: "pct",
        step: 0.1,
        mode: "flat",
        basis: null,
        scopes: Object.freeze(["default", "skill"]),
        commonOrder: 9,
        skillCommonOrder: 7,
        aliases: Object.freeze(["锐暴", "锐爆", "锋御"]),
    }),
    Object.freeze({
        id: "physicalSharpDmg",
        stat: "physicalSharpDmg",
        label: "物理锐化伤害%",
        skillLabel: "物理锐化伤害加成%",
        group: "sheerAndSharp",
        uiCategory: "sheerAndSharp",
        element: "physical",
        unit: "pct",
        step: 0.1,
        mode: "eventModifier",
        basis: null,
        scopes: Object.freeze(["default", "skill"]),
        aliases: Object.freeze(["物理锐化", "物锐化", "锐化", "增伤"]),
    }),
    Object.freeze({
        id: "fireSharpDmg",
        stat: "fireSharpDmg",
        label: "火锐化伤害%",
        skillLabel: "火锐化伤害加成%",
        group: "sheerAndSharp",
        uiCategory: "sheerAndSharp",
        element: "fire",
        unit: "pct",
        step: 0.1,
        mode: "eventModifier",
        basis: null,
        scopes: Object.freeze(["default", "skill"]),
        aliases: Object.freeze(["火锐化", "锐化", "增伤"]),
    }),
    Object.freeze({
        id: "iceSharpDmg",
        stat: "iceSharpDmg",
        label: "冰锐化伤害%",
        skillLabel: "冰锐化伤害加成%",
        group: "sheerAndSharp",
        uiCategory: "sheerAndSharp",
        element: "ice",
        unit: "pct",
        step: 0.1,
        mode: "eventModifier",
        basis: null,
        scopes: Object.freeze(["default", "skill"]),
        aliases: Object.freeze(["冰锐化", "锐化", "增伤"]),
    }),
    Object.freeze({
        id: "electricSharpDmg",
        stat: "electricSharpDmg",
        label: "电锐化伤害%",
        skillLabel: "电锐化伤害加成%",
        group: "sheerAndSharp",
        uiCategory: "sheerAndSharp",
        element: "electric",
        unit: "pct",
        step: 0.1,
        mode: "eventModifier",
        basis: null,
        scopes: Object.freeze(["default", "skill"]),
        aliases: Object.freeze(["电锐化", "锐化", "增伤"]),
    }),
    Object.freeze({
        id: "etherSharpDmg",
        stat: "etherSharpDmg",
        label: "以太锐化伤害%",
        skillLabel: "以太锐化伤害加成%",
        group: "sheerAndSharp",
        uiCategory: "sheerAndSharp",
        element: "ether",
        unit: "pct",
        step: 0.1,
        mode: "eventModifier",
        basis: null,
        scopes: Object.freeze(["default", "skill"]),
        aliases: Object.freeze(["以太锐化", "锐化", "增伤"]),
    }),
    Object.freeze({
        id: "windSharpDmg",
        stat: "windSharpDmg",
        label: "风锐化伤害%",
        skillLabel: "风锐化伤害加成%",
        group: "sheerAndSharp",
        uiCategory: "sheerAndSharp",
        element: "wind",
        unit: "pct",
        step: 0.1,
        mode: "eventModifier",
        basis: null,
        scopes: Object.freeze(["default", "skill"]),
        aliases: Object.freeze(["风锐化", "锐化", "增伤"]),
    }),

    // 异常与紊乱
    Object.freeze({
        id: "anomalyDamageBonus",
        stat: "anomalyDamageBonus",
        label: "属性异常增伤%",
        group: "anomalyAndDisorder",
        uiCategory: "anomaly",
        unit: "pct",
        step: 0.1,
        mode: "eventModifier",
        basis: null,
        scopes: Object.freeze(["default"]),
        aliases: Object.freeze(["异常增伤", "增伤", "异常"]),
    }),
    Object.freeze({
        id: "disorderDamageBonus",
        stat: "disorderDamageBonus",
        label: "紊乱增伤%",
        group: "anomalyAndDisorder",
        uiCategory: "anomaly",
        unit: "pct",
        step: 0.1,
        mode: "eventModifier",
        basis: null,
        scopes: Object.freeze(["default"]),
        aliases: Object.freeze(["紊乱", "增伤"]),
    }),
    Object.freeze({
        id: "baseMultiplierBonus",
        stat: "baseMultiplierBonus",
        label: "异常倍率加算%",
        group: "anomalyAndDisorder",
        uiCategory: "anomaly",
        unit: "pct",
        step: 0.1,
        mode: "eventModifier",
        basis: null,
        scopes: Object.freeze(["default"]),
        aliases: Object.freeze(["异常倍率", "倍率"]),
    }),
    Object.freeze({
        id: "disorderBaseMultiplierBonus",
        stat: "disorderBaseMultiplierBonus",
        label: "紊乱倍率加算%",
        group: "anomalyAndDisorder",
        uiCategory: "anomaly",
        unit: "pct",
        step: 0.1,
        mode: "eventModifier",
        basis: null,
        scopes: Object.freeze(["default"]),
        aliases: Object.freeze(["紊乱倍率", "倍率"]),
    }),
    Object.freeze({
        id: "anomalyCritRate",
        stat: "anomalyCritRate",
        label: "异常暴击率%",
        group: "anomalyAndDisorder",
        uiCategory: "anomaly",
        unit: "pct",
        step: 0.1,
        mode: "eventModifier",
        basis: null,
        scopes: Object.freeze(["default"]),
        aliases: Object.freeze(["异常暴率", "异常爆率", "暴率"]),
    }),
    Object.freeze({
        id: "anomalyCritDmg",
        stat: "anomalyCritDmg",
        label: "异常暴击伤害%",
        group: "anomalyAndDisorder",
        uiCategory: "anomaly",
        unit: "pct",
        step: 0.1,
        mode: "eventModifier",
        basis: null,
        scopes: Object.freeze(["default"]),
        aliases: Object.freeze(["异常暴伤", "异常爆伤", "暴伤", "爆伤"]),
    }),

    // 敌方与失衡
    Object.freeze({
        id: "enemyDefReduction",
        stat: "enemyDefReduction",
        label: "敌方减防率%",
        group: "enemyAndStun",
        uiCategory: "enemy",
        unit: "pct",
        step: 0.1,
        mode: "flat",
        basis: null,
        scopes: Object.freeze(["default", "skill"]),
        commonOrder: 10,
        skillCommonOrder: 8,
        quickPresetLabel: "减防%",
        quickPresetOrder: 7,
        aliases: Object.freeze(["减防", "降防", "防减"]),
    }),
    Object.freeze({
        id: "enemyDefIgnore",
        stat: "enemyDefIgnore",
        label: "无视防御率%",
        group: "enemyAndStun",
        uiCategory: "enemy",
        unit: "pct",
        step: 0.1,
        mode: "flat",
        basis: null,
        scopes: Object.freeze(["default", "skill"]),
        commonOrder: 11,
        skillCommonOrder: 9,
        aliases: Object.freeze(["无视防御", "无视防", "减防", "穿防"]),
    }),
    Object.freeze({
        id: "enemyDefFlatReduction",
        stat: "enemyDefFlatReduction",
        label: "敌方固定减防",
        group: "enemyAndStun",
        uiCategory: "enemy",
        unit: "flat",
        step: 1,
        mode: "flat",
        basis: null,
        scopes: Object.freeze(["default"]),
        aliases: Object.freeze(["固定减防", "减防"]),
    }),
    Object.freeze({
        id: "enemyResReduction",
        stat: "enemyResReduction",
        label: "全属性减抗%",
        group: "enemyAndStun",
        uiCategory: "enemy",
        unit: "pct",
        step: 0.1,
        mode: "flat",
        basis: null,
        scopes: Object.freeze(["default", "skill"]),
        commonOrder: 13,
        skillCommonOrder: 11,
        hideForLumiflux: true,
        aliases: Object.freeze(["减抗", "全减抗", "全抗性", "降抗"]),
    }),
    Object.freeze({
        id: "currentResReduction",
        stat: "currentResReduction",
        label: "当前属性减抗%",
        group: "enemyAndStun",
        uiCategory: "enemy",
        unit: "pct",
        step: 0.1,
        mode: "flat",
        basis: null,
        scopes: Object.freeze(["default", "skill"]),
        commonOrder: 12,
        skillCommonOrder: 10,
        quickPresetLabel: "减抗%",
        quickPresetOrder: 8,
        hideForLumiflux: true,
        elementBoundKind: "resReduction",
        aliases: Object.freeze(["减抗", "属性减抗", "单属性减抗", "降抗"]),
    }),
    Object.freeze({
        id: "allResIgnore",
        stat: "allResIgnore",
        label: "全属性抗性无视%",
        group: "enemyAndStun",
        uiCategory: "enemy",
        unit: "pct",
        step: 0.1,
        mode: "flat",
        basis: null,
        scopes: Object.freeze(["default", "skill"]),
        hideForLumiflux: true,
        aliases: Object.freeze(["抗性无视", "无视抗性", "无视", "全穿抗", "减抗"]),
    }),
    Object.freeze({
        id: "currentResIgnore",
        stat: "currentResIgnore",
        label: "当前属性抗性无视%",
        group: "enemyAndStun",
        uiCategory: "enemy",
        unit: "pct",
        step: 0.1,
        mode: "flat",
        basis: null,
        scopes: Object.freeze(["default", "skill"]),
        hideForLumiflux: true,
        elementBoundKind: "resIgnore",
        aliases: Object.freeze(["抗性无视", "无视抗性", "无视", "穿抗", "减抗"]),
    }),
    Object.freeze({
        id: "stunDmgMultiplierBonus",
        stat: "stunDmgMultiplierBonus",
        label: "失衡易伤倍率加算%",
        group: "enemyAndStun",
        uiCategory: "enemy",
        unit: "pct",
        step: 0.1,
        mode: "eventModifier",
        basis: null,
        scopes: Object.freeze(["default", "skill"]),
        commonOrder: 14,
        skillCommonOrder: 12,
        quickPresetLabel: "失衡易伤%",
        quickPresetOrder: 9,
        aliases: Object.freeze(["失衡易伤", "易伤", "失衡倍率"]),
    }),
    Object.freeze({
        id: "stunDmgMultiplierBonusAlways",
        stat: "stunDmgMultiplierBonusAlways",
        label: "失衡易伤倍率加算（未失衡生效）%",
        group: "enemyAndStun",
        uiCategory: "enemy",
        unit: "pct",
        step: 0.1,
        mode: "eventModifier",
        basis: null,
        scopes: Object.freeze(["default", "skill"]),
        aliases: Object.freeze(["未失衡易伤", "常驻易伤", "失衡易伤", "易伤"]),
    }),

    // 技能倍率
    Object.freeze({
        id: "skillMultiplierBonus",
        stat: "skillMultiplierBonus",
        label: "技能倍率加算%",
        group: "skillMultiplier",
        uiCategory: "skillMultiplier",
        unit: "pct",
        step: 1,
        mode: "eventModifier",
        basis: null,
        scopes: Object.freeze(["skill"]),
        skillCommonOrder: 3,
        aliases: Object.freeze(["倍率", "倍率加算", "加倍率"]),
    }),
    Object.freeze({
        id: "skillMultiplierScaleBonus",
        stat: "skillMultiplierScaleBonus",
        label: "直伤技能倍率乘算%",
        group: "skillMultiplier",
        uiCategory: "skillMultiplier",
        unit: "pct",
        step: 0.1,
        mode: "eventModifier",
        basis: null,
        scopes: Object.freeze(["skill"]),
        skillCommonOrder: 4,
        aliases: Object.freeze(["倍率", "倍率乘算", "乘倍率"]),
    }),
    Object.freeze({
        id: "hpDamageMultiplier",
        stat: "hpDamageMultiplier",
        label: "生命附加倍率%",
        group: "skillMultiplier",
        uiCategory: "skillMultiplier",
        unit: "pct",
        step: 1,
        mode: "flat",
        basis: null,
        scopes: Object.freeze(["skill"]),
        skillCommonOrder: 5,
        aliases: Object.freeze(["生命倍率", "生命附加", "生命附伤", "生命系数"]),
    }),
])

const OPTION_BY_ID = new Map(CUSTOM_BUFF_OPTION_DEFINITIONS.map(item => [item.id, item]))

export const CUSTOM_BUFF_STAT_OPTIONS = Object.freeze(
    CUSTOM_BUFF_OPTION_DEFINITIONS
        .filter(item => item.scopes.includes("default"))
        .map(item => Object.freeze([item.stat, item.label, item.mode, item.basis])),
)

export const CUSTOM_BUFF_SKILL_STAT_OPTIONS = Object.freeze(
    CUSTOM_BUFF_OPTION_DEFINITIONS
        .filter(item => item.scopes.includes("skill"))
        .map(item => Object.freeze([item.stat, item.skillLabel ?? item.label, "skill", null])),
)

export const CUSTOM_BUFF_STAT_GOVERNANCE = Object.freeze({
    direct: Object.freeze([
        ...new Set(
            CUSTOM_BUFF_OPTION_DEFINITIONS
                .filter(item => !item.elementBoundKind)
                .map(item => item.stat),
        ),
    ]),
    simplified: Object.freeze([
        ...ELEMENT_RES_REDUCTION_STATS,
        ...ELEMENT_RES_IGNORE_STATS,
    ]),
    internalOrMaintenanceOnly: Object.freeze([
        "physicalSheerDmg",
        "fireSheerDmg",
        "iceSheerDmg",
        "electricSheerDmg",
        "etherSheerDmg",
        "windSheerDmg",
        "physicalCritDmg",
        "fireCritDmg",
        "iceCritDmg",
        "electricCritDmg",
        "etherCritDmg",
        "windCritDmg",
        "physicalDefIgnore",
        "fireDefIgnore",
        "iceDefIgnore",
        "electricDefIgnore",
        "etherDefIgnore",
        "windDefIgnore",
        "enemyDamageTakenBonus",
        "turbulenceDamageBonus",
        "turbulenceBaseMultiplierBonus",
        "alienationCoefficientBonus",
        "releaseProficiencyYieldBonus",
        "releaseMultiplierBonus",
        "anomalyDurationBonusSeconds",
        "stunDmgMultiplierBonusCapAlways",
        "stunDmgMultiplierBonusFloorAlways",
        "anomalyProficiencyPerMasteryAbove140",
        "anomalyCritRatePerInitialMasteryAbove100",
        "directDamageBonus",
        "teamAnomalyDamageBonus",
        "impact",
        "energyRegen",
        "anomalyProficiencyFlat",
        "anomalyMasteryPct",
        "hpPctBase",
        "hpPctOutOfCombat",
        "atkPctBase",
        "atkPctOutOfCombat",
        "defPctBase",
        "defPctOutOfCombat",
        "sharpCritRate",
    ]),
})

export function unclassifiedCustomBuffCombatStats(stats = []) {
    const classified = new Set([
        ...CUSTOM_BUFF_STAT_GOVERNANCE.direct,
        ...CUSTOM_BUFF_STAT_GOVERNANCE.simplified,
        ...CUSTOM_BUFF_STAT_GOVERNANCE.internalOrMaintenanceOnly,
    ])
    return [...new Set((Array.isArray(stats) ? stats : []).map(String).filter(Boolean))]
        .filter(stat => !classified.has(stat))
}

export function customBuffOptionById(optionId = "") {
    return OPTION_BY_ID.get(String(optionId ?? "")) ?? null
}

export function customBuffScopeForTargetKind(targetKind = "default") {
    return targetKind === "default" ? "default" : "skill"
}

export function resolveCustomBuffTargetElement({
    targetKind = "default",
    skillTarget = null,
    skillCatalog = null,
    fallbackElement = "physical",
} = {}) {
    const normalizedFallback = String(fallbackElement || "physical").trim() || "physical"
    if (targetKind !== "specific" || !skillTarget || !skillCatalog) {
        return normalizedFallback
    }
    const categories = Array.isArray(skillCatalog.categories) ? skillCatalog.categories : []
    const category = categories.find(item => item?.id === skillTarget.categoryId)
        ?? categories.find(item =>
            (item?.moves ?? []).some(move => skillTypeForMove(item, move) === skillTarget.skillType),
        )
        ?? null
    if (!category) {
        return normalizedFallback
    }
    const matchingMoves = (category.moves ?? []).filter(move =>
        !skillTarget.skillType || skillTypeForMove(category, move) === skillTarget.skillType,
    )
    if (skillTarget.moveId) {
        const move = matchingMoves.find(item => item?.id === skillTarget.moveId) ?? null
        if (!move) {
            return normalizedFallback
        }
        const row = skillTarget.rowId
            ? (move.rows ?? []).find(item => item?.id === skillTarget.rowId) ?? null
            : null
        const resolved = String(row?.damageElement ?? move?.damageElement ?? "").trim()
        return resolved || normalizedFallback
    }
    const uniqueElements = [...new Set(
        matchingMoves
            .map(move => String(move?.damageElement ?? "").trim())
            .filter(Boolean),
    )]
    return uniqueElements.length === 1 ? uniqueElements[0] : normalizedFallback
}

export function resolveCustomBuffOptionStat(optionId, damageElement = "physical") {
    const def = customBuffOptionById(optionId)
    if (!def) return ""
    if (def.elementBoundKind === "resReduction") {
        return ELEMENT_RES_REDUCTION_STAT_BY_ELEMENT[String(damageElement ?? "")] ?? ""
    }
    if (def.elementBoundKind === "resIgnore") {
        return ELEMENT_RES_IGNORE_STAT_BY_ELEMENT[String(damageElement ?? "")] ?? ""
    }
    return def.stat
}

export function resolveCustomBuffOptionLabel(optionId, { targetKind = "default", damageElement = "physical" } = {}) {
    const def = customBuffOptionById(optionId)
    if (!def) return ""
    const elementLabel = customBuffElementShortLabel(damageElement)
    if (def.elementBoundKind === "resReduction") {
        return `${elementLabel}属性减抗%`
    }
    if (def.elementBoundKind === "resIgnore") {
        return `${elementLabel}属性抗性无视%`
    }
    return customBuffScopeForTargetKind(targetKind) === "skill"
        ? (def.skillLabel ?? def.label)
        : def.label
}

export function customBuffOptionSearchHaystack(option) {
    if (!option) return ""
    const parts = [
        option.displayLabel,
        option.label,
        option.skillLabel,
        option.shortLabel,
        ...(Array.isArray(option.aliases) ? option.aliases : []),
    ]
    if (option.elementBoundKind && option.resolvedElement) {
        const short = customBuffElementShortLabel(option.resolvedElement)
        if (option.elementBoundKind === "resReduction") {
            parts.push(`${short}减抗`, `${short}属性减抗`)
        } else if (option.elementBoundKind === "resIgnore") {
            parts.push(`${short}无视`, `${short}抗性无视`, `${short}穿抗`)
        }
    }
    return parts.filter(Boolean).join(" ").toLowerCase()
}

export function customBuffOptionMatchesQuery(option, rawQuery = "") {
    const needle = String(rawQuery ?? "").trim().toLowerCase()
    if (!needle) return true
    const haystack = customBuffOptionSearchHaystack(option)
    return needle.split(/\s+/u).every(token => haystack.includes(token))
}

export function customBuffOptionsForTarget(targetKind = "default", { damageElement = "physical" } = {}) {
    const scope = customBuffScopeForTargetKind(targetKind)
    const isLumiflux = String(damageElement ?? "") === "lumiflux"
    return CUSTOM_BUFF_OPTION_DEFINITIONS
        .filter(item => item.scopes.includes(scope))
        .filter(item => !(isLumiflux && item.hideForLumiflux))
        .map(item => ({
            ...item,
            resolvedStat: resolveCustomBuffOptionStat(item.id, damageElement),
            resolvedElement: item.elementBoundKind ? String(damageElement ?? "") : (item.element ?? ""),
            displayLabel: resolveCustomBuffOptionLabel(item.id, { targetKind, damageElement }),
        }))
}

export function customBuffUiCategoriesForTarget(targetKind = "default", { damageElement = "physical" } = {}) {
    const options = customBuffOptionsForTarget(targetKind, { damageElement })
    const present = new Set(options.map(item => item.uiCategory))
    return CUSTOM_BUFF_UI_CATEGORIES.filter(cat => cat.key === "common" || present.has(cat.key))
}

export function customBuffOptionGroupsForTarget(targetKind = "default", { damageElement = "physical" } = {}) {
    const options = customBuffOptionsForTarget(targetKind, { damageElement })
    const byGroup = new Map()
    for (const option of options) {
        if (!byGroup.has(option.group)) {
            byGroup.set(option.group, [])
        }
        byGroup.get(option.group).push({
            label: option.displayLabel,
            value: option.id,
            optionId: option.id,
            stat: option.resolvedStat,
            unit: option.unit,
            step: option.step,
        })
    }
    return CUSTOM_BUFF_GROUPS
        .filter(group => (byGroup.get(group.key)?.length ?? 0) > 0)
        .map(group => ({
            type: "group",
            key: group.key,
            label: group.label,
            children: byGroup.get(group.key),
        }))
}

export function customBuffQuickPresetsForTarget(targetKind = "default", { damageElement = "physical" } = {}) {
    if (customBuffScopeForTargetKind(targetKind) !== "default") {
        return []
    }
    return customBuffOptionsForTarget(targetKind, { damageElement })
        .filter(item => Boolean(item.quickPresetLabel))
        .sort((left, right) => Number(left.quickPresetOrder ?? 999) - Number(right.quickPresetOrder ?? 999))
        .map(item => ({
            label: item.elementBoundKind === "resReduction"
                ? `${customBuffElementShortLabel(damageElement)}减抗%`
                : item.quickPresetLabel,
            optionId: item.id,
        }))
}

export function customBuffElementForBoundStat(stat = "") {
    return ELEMENT_BY_RES_REDUCTION_STAT[stat] ?? ELEMENT_BY_RES_IGNORE_STAT[stat] ?? ""
}

export function findCustomBuffOptionMatchForRule(rule, targetKind = "default") {
    if (!rule || typeof rule !== "object") {
        return null
    }
    const scope = customBuffScopeForTargetKind(targetKind)
    const stat = String(rule.stat ?? "").trim()
    if (!stat) {
        return null
    }

    if (stat === "enemyDefReduction" && String(rule.label ?? "").includes("无视")) {
        const defIgnore = customBuffOptionById("enemyDefIgnore")
        if (defIgnore && defIgnore.scopes.includes(scope)) {
            return { option: defIgnore, boundElement: "", preservedStat: "enemyDefIgnore" }
        }
    }

    if (ELEMENT_BY_RES_REDUCTION_STAT[stat]) {
        const def = customBuffOptionById("currentResReduction")
        if (def && def.scopes.includes(scope)) {
            return {
                option: def,
                boundElement: ELEMENT_BY_RES_REDUCTION_STAT[stat],
                preservedStat: stat,
            }
        }
        return null
    }
    if (ELEMENT_BY_RES_IGNORE_STAT[stat]) {
        const def = customBuffOptionById("currentResIgnore")
        if (def && def.scopes.includes(scope)) {
            return {
                option: def,
                boundElement: ELEMENT_BY_RES_IGNORE_STAT[stat],
                preservedStat: stat,
            }
        }
        return null
    }

    if (rule.optionId) {
        const byId = customBuffOptionById(rule.optionId)
        if (byId && byId.scopes.includes(scope) && !byId.elementBoundKind && byId.stat === stat) {
            return { option: byId, boundElement: "", preservedStat: stat }
        }
    }

    const normalizedMode = rule.mode === "percent" ? "pct" : (rule.mode ?? "flat")
    const normalizedBasis = rule.basis ?? null
    const candidates = CUSTOM_BUFF_OPTION_DEFINITIONS.filter(item =>
        item.scopes.includes(scope) && !item.elementBoundKind && item.stat === stat,
    )
    if (!candidates.length) {
        return null
    }
    if (candidates.length === 1) {
        const only = candidates[0]
        if (only.basis && normalizedBasis && only.basis !== normalizedBasis) {
            return null
        }
        return { option: only, boundElement: "", preservedStat: stat }
    }
    const exact = candidates.find(item =>
        item.mode === normalizedMode && (item.basis ?? null) === normalizedBasis,
    )
    if (exact) {
        return { option: exact, boundElement: "", preservedStat: stat }
    }
    const byBasis = candidates.find(item => (item.basis ?? null) === normalizedBasis)
    return byBasis ? { option: byBasis, boundElement: "", preservedStat: stat } : null
}

export function isCustomBuffEnabled(buff) {
    return buff?.enabled !== false
}

export function isLegacyFullResReductionRule(rule) {
    if (!rule || rule.stat !== "enemyResReduction") {
        return false
    }
    const label = String(rule.label ?? "").trim()
    if (!label) {
        return false
    }
    return DAMAGE_ELEMENTS.some(element => label.includes(`${DAMAGE_ELEMENT_SHORT_LABELS[element]}减抗`)
        || label.includes(`${DAMAGE_ELEMENT_SHORT_LABELS[element]}属性减抗`))
}

export function normalizeCustomBuffCoverageConfig(coverage) {
    if (!coverage || typeof coverage !== "object" || Array.isArray(coverage)) {
        return null
    }
    const min = Number.isFinite(Number(coverage.min)) ? Math.max(0, Math.min(1, Number(coverage.min))) : 0
    const max = Number.isFinite(Number(coverage.max)) ? Math.max(min, Math.min(1, Number(coverage.max))) : 1
    const step = Number.isFinite(Number(coverage.step)) && Number(coverage.step) > 0 ? Number(coverage.step) : 0.05
    const rawDefault = coverage.default ?? 1
    const defaultValue = Number.isFinite(Number(rawDefault))
        ? Math.max(min, Math.min(max, Number(rawDefault)))
        : 1
    return {
        default: defaultValue,
        min,
        max,
        step,
    }
}

export function customBuffCoverageConfigFor(defaultCoverage = 1) {
    const numeric = Number(defaultCoverage)
    const clamped = Number.isFinite(numeric) ? Math.max(0, Math.min(1, numeric)) : 1
    return {
        default: clamped,
        min: 0,
        max: 1,
        step: 0.05,
    }
}

export function canonicalCustomStatRuleId(rawStat, index = 0) {
    const explicit = String(rawStat?.id ?? "").trim()
    return explicit || `legacy-${index + 1}`
}

export function canonicalCustomEffectRuleId(rawEffect, index = 0) {
    const explicit = String(rawEffect?.id ?? "").trim()
    if (explicit) {
        return explicit
    }
    const fallback = String(rawEffect?.stat ?? rawEffect?.kind ?? "").trim()
    return fallback || `effect-${index + 1}`
}

export function mergeBuffRuntimeInputs(...layers) {
    let merged = null
    for (const layer of layers) {
        if (!layer || typeof layer !== "object" || Array.isArray(layer)) {
            continue
        }
        if (!merged) {
            merged = {}
        }
        for (const [key, value] of Object.entries(layer)) {
            if (value === undefined) {
                continue
            }
            if (key === "effects" && value && typeof value === "object" && !Array.isArray(value)) {
                const nextEffects = merged.effects && typeof merged.effects === "object" && !Array.isArray(merged.effects)
                    ? { ...merged.effects }
                    : {}
                for (const [ruleId, ruleVal] of Object.entries(value)) {
                    if (ruleVal === undefined) {
                        continue
                    }
                    if (ruleVal && typeof ruleVal === "object" && !Array.isArray(ruleVal)) {
                        const prevRule = nextEffects[ruleId] && typeof nextEffects[ruleId] === "object" && !Array.isArray(nextEffects[ruleId])
                            ? nextEffects[ruleId]
                            : {}
                        const nextRule = { ...prevRule }
                        for (const [field, fieldVal] of Object.entries(ruleVal)) {
                            if (fieldVal !== undefined) {
                                nextRule[field] = fieldVal
                            }
                        }
                        nextEffects[ruleId] = nextRule
                    } else {
                        nextEffects[ruleId] = ruleVal
                    }
                }
                merged.effects = nextEffects
            } else if (value && typeof value === "object" && !Array.isArray(value)
                && merged[key] && typeof merged[key] === "object" && !Array.isArray(merged[key])) {
                const nextObj = { ...merged[key] }
                for (const [field, fieldVal] of Object.entries(value)) {
                    if (fieldVal !== undefined) {
                        nextObj[field] = fieldVal
                    }
                }
                merged[key] = nextObj
            } else {
                merged[key] = value
            }
        }
    }
    return merged ?? {}
}

export function resolveCustomBuffRuleCoverage(rule, buff = null, runtimeInput = null) {
    const ruleCoverage = normalizeCustomBuffCoverageConfig(rule?.coverage)
    const buffCoverage = normalizeCustomBuffCoverageConfig(buff?.coverage)
    const config = ruleCoverage ?? buffCoverage
    if (!config) {
        return {
            hasCoverage: false,
            coverage: 1,
            config: null,
        }
    }

    const ruleId = String(rule?.id ?? rule?.stat ?? rule?.kind ?? "effect")
    const externalRuntime = runtimeInput && typeof runtimeInput === "object" && !Array.isArray(runtimeInput) ? runtimeInput : null
    const ownRuntime = buff?.runtime && typeof buff.runtime === "object" && !Array.isArray(buff.runtime) ? buff.runtime : null
    const mergedRuntime = mergeBuffRuntimeInputs(ownRuntime, externalRuntime)
    const min = config.min ?? 0
    const max = config.max ?? 1

    const candidates = [
        mergedRuntime?.effects?.[ruleId]?.coverage,
        mergedRuntime?.[ruleId]?.coverage,
        mergedRuntime?.coverage,
        ruleCoverage?.default,
        buffCoverage?.default,
    ]
    for (const candidate of candidates) {
        if (candidate === undefined || candidate === null || candidate === "") {
            continue
        }
        const numeric = Number(candidate)
        if (Number.isFinite(numeric)) {
            return {
                hasCoverage: true,
                coverage: Math.max(min, Math.min(max, numeric)),
                config,
            }
        }
    }
    return {
        hasCoverage: true,
        coverage: config.default ?? 1,
        config,
    }
}

function customBuffDisplayName(buff) {
    if (!buff) return "自定义 Buff"
    if (typeof buff.name === "string" && buff.name.trim()) return buff.name.trim()
    const localized = String(buff?.name?.zhCN ?? buff?.name?.en ?? "").trim()
    return localized || String(buff.label ?? "").trim() || "自定义 Buff"
}

function customManualSourceLabel(buffName, ruleLabel) {
    const cleanBuff = String(buffName ?? "").trim()
    const cleanRule = String(ruleLabel ?? "").trim()
    if (!cleanBuff || cleanBuff === cleanRule || cleanBuff === "自定义 Buff") {
        return `自定义｜${cleanRule || "自定义 Buff"}`
    }
    return `${cleanBuff}｜${cleanRule}`
}

export function buildCustomBuffManualEntries(addedBuffs = [], runtimeInputs = {}, normalizers = {}) {
    const normalizeStat = typeof normalizers.normalizeStat === "function"
        ? normalizers.normalizeStat
        : (item => item)
    const normalizeEffect = typeof normalizers.normalizeEffect === "function"
        ? normalizers.normalizeEffect
        : (item => item)
    const runtimeById = runtimeInputs && typeof runtimeInputs === "object" ? runtimeInputs : {}

    const manualStats = []
    const manualEffects = []
    for (const buff of Array.isArray(addedBuffs) ? addedBuffs : []) {
        if (buff?.sourceKind !== "custom" || !isCustomBuffEnabled(buff)) {
            continue
        }
        const buffId = String(buff.id ?? "")
        const buffName = customBuffDisplayName(buff)
        const externalRuntime = buffId ? runtimeById[buffId] : null

        const stats = Array.isArray(buff.stats) ? buff.stats : []
        stats.forEach((rawStat, index) => {
            const ruleId = canonicalCustomStatRuleId(rawStat, index)
            const normalized = normalizeStat({
                ...rawStat,
                id: ruleId,
                label: rawStat?.label ?? buff.label,
                mode: rawStat?.mode === "percent" ? "pct" : (rawStat?.mode ?? "flat"),
            })
            if (!normalized) {
                return
            }
            const resolvedCoverage = resolveCustomBuffRuleCoverage(normalized, buff, externalRuntime)
            const legacyFullRes = isLegacyFullResReductionRule(normalized)
            const displayRuleLabel = legacyFullRes
                ? "全属性减抗%"
                : (normalized.label ?? normalized.stat)
            const effectiveBuffName = legacyFullRes && isLegacyFullResReductionRule({ stat: "enemyResReduction", label: buffName })
                ? ""
                : buffName
            manualStats.push({
                id: `${buffId || "custom"}::stat::${ruleId}::${index + 1}`,
                buffId,
                ruleId,
                label: customManualSourceLabel(effectiveBuffName, displayRuleLabel),
                stat: normalized.stat,
                value: normalized.value,
                mode: normalized.mode ?? "flat",
                basis: normalized.basis ?? null,
                ...(resolvedCoverage.hasCoverage
                    ? {
                        coverage: resolvedCoverage.config ?? customBuffCoverageConfigFor(resolvedCoverage.coverage),
                        runtimeInput: { effects: { [ruleId]: { coverage: resolvedCoverage.coverage } } },
                    }
                    : {}),
            })
        })

        const effects = Array.isArray(buff.effects) ? buff.effects : []
        effects.forEach((rawEffect, index) => {
            const ruleId = canonicalCustomEffectRuleId(rawEffect, index)
            const normalized = normalizeEffect({
                ...rawEffect,
                id: ruleId,
                mode: rawEffect?.mode === "percent" ? "pct" : (rawEffect?.mode ?? "flat"),
            })
            if (!normalized) {
                return
            }
            const resolvedCoverage = resolveCustomBuffRuleCoverage(normalized, buff, externalRuntime)
            const legacyFullRes = isLegacyFullResReductionRule(normalized)
            const displayRuleLabel = legacyFullRes
                ? "全属性减抗%"
                : (normalized.label ?? normalized.stat ?? normalized.kind ?? "效果")
            const effectiveBuffName = legacyFullRes && isLegacyFullResReductionRule({ stat: "enemyResReduction", label: buffName })
                ? ""
                : buffName
            const rule = {
                ...normalized,
                id: ruleId,
                label: null,
                ...(resolvedCoverage.hasCoverage
                    ? { coverage: resolvedCoverage.config ?? customBuffCoverageConfigFor(resolvedCoverage.coverage) }
                    : {}),
            }
            manualEffects.push({
                id: `${buffId || "custom"}::effect::${ruleId}::${index + 1}`,
                buffId,
                label: customManualSourceLabel(effectiveBuffName, displayRuleLabel),
                effects: [rule],
                ...(resolvedCoverage.hasCoverage
                    ? { runtimeInput: { effects: { [ruleId]: { coverage: resolvedCoverage.coverage } } } }
                    : {}),
            })
        })
    }

    return {
        manualStats,
        manualEffects,
    }
}
