// 角色显示属性与伤害元素分开。筛选归类不自动扩大增益适用范围。
const variants = new Map([
    ["honed_edge", { label: "凛刃", group: "physical" }],
    ["frost", { label: "烈霜", group: "ice" }],
    ["xuanmo", { label: "玄墨", group: "ether" }],
    ["liaoyuan", { label: "燎源", group: "fire", inheritsRequirements: true }],
])

export const AGENT_ATTRIBUTE_LABELS = Object.freeze({
    physical: "物理属性",
    fire: "火属性",
    ice: "冰属性",
    electric: "电属性",
    ether: "以太属性",
    wind: "风属性",
    ...Object.fromEntries(Array.from(variants, ([id, variant]) => [id, variant.label])),
    lumiflux: "流明",
})

export function attributeFilterGroup(attribute) {
    return variants.get(attribute)?.group ?? attribute
}

// 单向继承。普通火角色不能触发燎源专属条件。
export function matchesAgentAttribute(agent, required) {
    if (agent?.attribute === required) return true
    const variant = variants.get(agent?.attribute)
    return variant?.inheritsRequirements === true && variant.group === required
}
