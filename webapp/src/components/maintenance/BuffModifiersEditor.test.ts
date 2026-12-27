import { describe, expect, it } from "vitest"
import { mount } from "@vue/test-utils"
import { NInputNumber, NSelect } from "naive-ui"
import BuffModifiersEditor from "./BuffModifiersEditor.vue"
import { maskedPreview } from "./maintenance-model"
import agentsJson from "../../../../data/agents.json"
import combatBuffsJson from "../../../../data/combat_buffs.json"
import agentSkillsJson from "../../../../data/agent_skills.json"
import { validateMaintenanceItem } from "@core/maintenanceValidation.js"

const catalog = {
  agents: agentsJson,
  combatBuffs: combatBuffsJson,
  agentSkills: agentSkillsJson,
  meta: {},
}

describe("BuffModifiersEditor scaleFormulaParameterByCoverage (4D)", () => {
  it("renders Chinese labels, base value and source/parameter selects for Rina inline sync modifiers without factor input", () => {
    const rawRina = structuredClone(agentsJson.agents.find((item: any) => item.id === "rina")!)
    const model = structuredClone(rawRina.combatBuffs.corePassive)
    const wrapper = mount(BuffModifiersEditor, { props: { model, catalog } })

    const cards = wrapper.findAll(".modifier-card")
    expect(cards).toHaveLength(2)
    for (const card of cards) {
      const text = card.text()
      expect(text).toContain("按规则覆盖率缩放公式参数")
      expect(text).toContain("潜能穿透增量")
      expect(text).toContain("参数基准值")
      expect(text).not.toContain("scaleFormulaParameterByCoverage")
      const factorLabel = card.find(".modifier-factor")
      expect(factorLabel.text()).toContain("参数基准值")
      expect(factorLabel.text()).not.toContain("倍率")
      const numInput = card.getComponent(NInputNumber).find("input")
      expect((numInput.element as HTMLInputElement).value).toBe("1.6")
    }
    wrapper.unmount()
  })

  it("supports editing baseValue and switching operations cleanly with valid maintenance output", async () => {
    const rawRina = structuredClone(agentsJson.agents.find((item: any) => item.id === "rina")!)
    const model = structuredClone(rawRina.combatBuffs.corePassive)
    const wrapper = mount(BuffModifiersEditor, { props: { model, catalog } })

    // Edit baseValue of first modifier via NInputNumber component emit.
    await wrapper.findAllComponents(NInputNumber)[0]!.vm.$emit("update:value", 1.2)
    expect(model.buffModifiers[0].baseValue).toBe(1.2)

    // Switch first modifier to multiplyResolvedValue: custom scale fields cleaned, factor default applied.
    const firstCardSelects = wrapper.findAll(".modifier-card")[0]!.findAllComponents(NSelect)
    await firstCardSelects[0]!.vm.$emit("update:value", "multiplyResolvedValue")
    expect(model.buffModifiers[0].operation).toBe("multiplyResolvedValue")
    expect(model.buffModifiers[0].factor).toBeGreaterThan(0)
    expect(model.buffModifiers[0].parameter).toBeUndefined()
    expect(model.buffModifiers[0].baseValue).toBeUndefined()
    expect(model.buffModifiers[0].sourceEffectId).toBeUndefined()

    // Switch back to scaleFormulaParameterByCoverage: factor removed, defaults restored.
    await wrapper.findAll(".modifier-card")[0]!.findAllComponents(NSelect)[0]!.vm.$emit("update:value", "scaleFormulaParameterByCoverage")
    expect(model.buffModifiers[0].operation).toBe("scaleFormulaParameterByCoverage")
    expect(model.buffModifiers[0].factor).toBeUndefined()
    expect(model.buffModifiers[0].parameter).toBe("penBonus")
    expect(Number.isFinite(model.buffModifiers[0].baseValue)).toBe(true)
    expect(typeof model.buffModifiers[0].sourceEffectId).toBe("string")

    // Schema validation on edited draft passes.
    const draftAgent = structuredClone(rawRina)
    draftAgent.combatBuffs.corePassive = model
    const res = validateMaintenanceItem("agents", draftAgent, {
      combatBuffs: combatBuffsJson,
      agentSkills: agentSkillsJson.agentSkills,
    })
    expect(res.ok, JSON.stringify(res.errors)).toBe(true)
    expect(res.errors).toEqual([])

    // Masked maintenance preview keeps structured keys, hides ID keys; fieldLabel supplies Chinese labels for forms.
    const preview = maskedPreview(model.buffModifiers) as any[]
    const first = preview[0]
    expect(first.operation).toBe("scaleFormulaParameterByCoverage")
    expect(first.baseValue).toBe(model.buffModifiers[0].baseValue)
    expect(first.parameter).toBe("penBonus")
    expect(Object.keys(first)).not.toContain("sourceEffectId")
    expect(Object.keys(first)).not.toContain("targetBuffIds")
    const { fieldLabel } = await import("./maintenance-model")
    expect(fieldLabel("operation")).toBe("处理方式")
    expect(fieldLabel("baseValue")).toBe("参数基准值")
    expect(fieldLabel("parameter")).toBe("目标公式参数")
    wrapper.unmount()
  })

  it("labels skill-target incompatibility specifically for scaleFormulaParameterByCoverage instead of generic coverage link", () => {
    const rawRina = structuredClone(agentsJson.agents.find((item: any) => item.id === "rina")!)
    const model = structuredClone(rawRina.combatBuffs.corePassive)
    model.buffModifiers[0].targetBuffIds = ["skill:rina:chain:ultimate_queens_attendants"]
    const wrapper = mount(BuffModifiersEditor, { props: { model, catalog } })
    const firstCard = wrapper.findAll(".modifier-card")[0]!
    const hint = firstCard.get(".modifier-invalid-hint").text()
    expect(hint).toContain("按规则覆盖率缩放公式参数")
    expect(hint).not.toContain("覆盖率联动")
    // Target Buff NSelect fallback option also uses specific labelPrefix.
    const targetBuffSelect = firstCard.findAllComponents(NSelect)[1]!
    const propsOptions = (targetBuffSelect.props("options") as any[]) ?? []
    const fallback = propsOptions.find(o => o.value === model.buffModifiers[0].targetBuffIds[0])
    expect(String(fallback?.label ?? "")).toContain("不支持按规则覆盖率缩放公式参数")
    expect(String(fallback?.label ?? "")).not.toContain("不支持覆盖率联动")
    wrapper.unmount()
  })
})
