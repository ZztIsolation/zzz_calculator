// 元素顺序同时用于抗性、面板和维护选项。流明只扩展直伤域。
export const RESISTANCE_ELEMENT_LABELS = Object.freeze({
    physical: "物理",
    fire: "火",
    ice: "冰",
    electric: "电",
    ether: "以太",
    wind: "风",
})
export const DAMAGE_ELEMENTS = Object.freeze(Object.keys(RESISTANCE_ELEMENT_LABELS))
export const LUMIFLUX_DAMAGE_ELEMENT = "lumiflux"
export const DAMAGE_ELEMENT_SHORT_LABELS = Object.freeze({
    ...RESISTANCE_ELEMENT_LABELS,
    [LUMIFLUX_DAMAGE_ELEMENT]: "流明",
})
export const DIRECT_DAMAGE_ELEMENTS = Object.freeze(Object.keys(DAMAGE_ELEMENT_SHORT_LABELS))

export const DAMAGE_KIND_LABELS = Object.freeze({
    direct: "直伤",
    anomaly: "异常",
    disorder: "紊乱",
    sheer: "贯穿",
    sharp: "锐化",
})
export const DAMAGE_EVENT_KINDS = Object.freeze(Object.keys(DAMAGE_KIND_LABELS))
export const DISORDER_TYPES = Object.freeze(/** @type {const} */ (["normal", "polarized"]))

// 队友增益的来源和解锁影画独立维护。名称只用于展示。
export const TEAMMATE_ABILITY_LABELS = Object.freeze({
    corePassive: "核心被动",
    additionalAbility: "额外能力",
    potential: "潜能",
    cinema: "影画",
    other: "招式或其他",
})

export const SPECIALTY_LABELS = Object.freeze({
    attack: "强攻",
    stun: "击破",
    anomaly: "异常",
    support: "支援",
    defense: "防护",
    rupture: "命破",
    armorer: "锋御",
})

export const OUT_OF_COMBAT_REQUIREMENT_STAT_LABELS = Object.freeze({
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
})
