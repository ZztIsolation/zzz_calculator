import { mount } from "@vue/test-utils"
import { NInputNumber, NSelect, NSwitch } from "naive-ui"
import ReleaseExpressionEditor from "./ReleaseExpressionEditor.vue"
import { anomalyReleaseProfile, evaluateAnomalyReleaseProfile, validateAnomalyReleaseProfile } from "../../../../core/anomalyRelease.js"

describe("ReleaseExpressionEditor", () => {
  it("creates the supported Release event modifier leaf", async () => {
    const node: Record<string, unknown> = { kind: "constant", value: 1, unit: "raw" }
    const wrapper = mount(ReleaseExpressionEditor, {
      props: { node },
      global: {
        stubs: {
          NInput: true,
          NInputNumber: true,
          NButton: true,
        },
      },
    })

    const selectComponents = () => wrapper.findAllComponents(NSelect)
    const nodeTypeSelect = selectComponents().find(component =>
      component.props("options")?.some((option: any) => option.value === "releaseModifier"),
    )
    expect(nodeTypeSelect).toBeTruthy()

    await nodeTypeSelect!.vm.$emit("update:value", "releaseModifier")
    await wrapper.vm.$nextTick()

    expect(node).toEqual({
      kind: "releaseModifier",
      modifier: "releaseProficiencyYieldBonus",
      unit: "decimal",
    })
    expect(wrapper.text()).toContain("事件修正")
    const modifierSelect = selectComponents().find(component =>
      component.props("options")?.some((option: any) => option.value === "releaseProficiencyYieldBonus"),
    )
    expect(modifierSelect?.props("value")).toBe("releaseProficiencyYieldBonus")
    expect(wrapper.emitted("change")).toHaveLength(1)
  })

  it("edits all skill levels and switches coefficient modes without overlapping tables", async () => {
    const node: Record<string, any> = { kind: "constant", value: 225, unit: "percent", cinemaValues: Array(7).fill(225) }
    const wrapper = mount(ReleaseExpressionEditor, {
      props: { node },
      global: { stubs: { NInput: true, NInputNumber: true, NButton: true } },
    })
    await wrapper.findAllComponents(NSwitch)[1].vm.$emit("update:value", true)
    await wrapper.vm.$nextTick()
    expect(node.cinemaValues).toBeUndefined()
    expect(node.skillCategoryId).toBe("basic")
    expect(node.skillValues).toEqual(Array(16).fill(225))
    expect(wrapper.text()).toContain("1 级数值")
    expect(wrapper.text()).toContain("16 级数值")
    const categorySelect = wrapper.findAllComponents(NSelect).find(component =>
      component.props("options")?.some((option: any) => option.value === "chain"),
    )
    await categorySelect!.vm.$emit("update:value", "chain")
    await wrapper.findAllComponents(NInputNumber).at(-1)!.vm.$emit("update:value", 705)
    expect(node.skillCategoryId).toBe("chain")
    expect(node.skillValues[15]).toBe(705)
    await wrapper.findAllComponents(NSwitch)[0].vm.$emit("update:value", true)
    expect(node.skillValues).toBeUndefined()
    expect(node.skillCategoryId).toBeUndefined()
    expect(node.cinemaValues).toEqual(Array(7).fill(225))
  })

  it("resolves requested final skill levels before calculating and rejects invalid tables or levels", () => {
    const profile = {
      id: "basic", supportedElements: ["fire"], resultMode: "originalAnomalyRatio",
      expression: { kind: "constant", value: 225, unit: "percent", whiteBoxRole: "conversionSource",
        skillCategoryId: "basic", skillValues: Array.from({ length: 16 }, (_, index) => 225 + index * 20) },
    }
    const agent = { anomalyReleaseProfiles: [profile] }
    expect(validateAnomalyReleaseProfile(profile)).toEqual([])
    for (const [level, expected] of [[1, 225], [12, 445], [16, 525]]) {
      const selected = anomalyReleaseProfile(agent, "basic", "fire", { skillLevelsByCategory: { basic: level } })
      expect(selected.expression.value).toBe(expected)
      expect(evaluateAnomalyReleaseProfile(selected, { originalBaseMultiplier: 0.5 }).finalBaseMultiplier).toBeCloseTo(expected / 200)
    }
    expect(anomalyReleaseProfile(agent, "basic").expression.value).toBe(445)
    expect(profile.expression.value).toBe(225)
    for (const level of [0, 17, 1.5, NaN, Infinity, "bad"]) {
      expect(() => anomalyReleaseProfile(agent, "basic", "fire", { skillLevelsByCategory: { basic: level } })).toThrow("技能等级")
    }
    for (const expression of [
      { ...profile.expression, skillCategoryId: "core_skill" },
      { ...profile.expression, skillValues: [225] },
      { ...profile.expression, skillValues: Array(16).fill(NaN) },
      { ...profile.expression, cinemaValues: Array(7).fill(225) },
      { ...profile.expression, skillCategoryId: undefined },
      { ...profile.expression, kind: "triggerStat", stat: "atk", panel: "outOfCombat" },
    ]) {
      expect(validateAnomalyReleaseProfile({ ...profile, expression }).length).toBeGreaterThan(0)
      expect(() => anomalyReleaseProfile({ anomalyReleaseProfiles: [{ ...profile, expression }] }, "basic")).toThrow()
    }
    for (const critDmgBonusPct of [-1, Infinity, NaN, "40"]) {
      expect(validateAnomalyReleaseProfile({ ...profile, critDmgBonusPct }).length).toBeGreaterThan(0)
    }
    expect(validateAnomalyReleaseProfile({ ...profile, critDmgBonusPct: 40 })).toEqual([])
  })
})
