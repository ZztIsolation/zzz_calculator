import { mount } from "@vue/test-utils"
import { NInputNumber, NSelect } from "naive-ui"
import { reactive } from "vue"
import combatBuffCatalog from "../../../../data/combat_buffs.json"
import { prepareDraft } from "./maintenance-model"
import EffectRulesEditor from "./EffectRulesEditor.vue"

describe("EffectRulesEditor", () => {
  it("edits Astra's two independent fixed skill values for each cinema tier", () => {
    const astra = combatBuffCatalog.teammates.find(group => group.id === "yaojiayin")!
    const draft = prepareDraft("teammate-buffs", structuredClone(astra))
    const model = reactive(draft.buffs.find((buff: any) => buff.id === "yaojiayin.special_aria_buff"))
    const wrapper = mount(EffectRulesEditor, { props: { model, catalog: { meta: {} }, allowCoverage: true } })
    const fields = wrapper.findAll("label").filter(node => /级（.*影）/.test(node.text())).map(node => node.getComponent(NInputNumber))
    expect(fields.map(field => field.props("value"))).toEqual([20, 22, 24, 25, 28, 31])
    fields[0].vm.$emit("update:value", 19)
    fields[4].vm.$emit("update:value", 29)
    expect(model.effects.map((rule: any) => rule.value)).toEqual([19, 25])
    expect(model.effects.map((rule: any) => rule.valueSource.level14)).toEqual([22, 29])
    expect(wrapper.emitted("change")).toHaveLength(2)
    wrapper.unmount()
  })

  it("edits all three skill tiers independently and preserves them in the teammate draft", () => {
    const robin = combatBuffCatalog.teammates.find(group => group.id === "robin")!
    const draft = prepareDraft("teammate-buffs", structuredClone(robin))
    const model = reactive(draft.buffs.find((buff: any) => buff.id === "robin.special.guardian_aria"))
    const wrapper = mount(EffectRulesEditor, { props: { model, catalog: { meta: {} }, allowCoverage: true } })
    const field = (label: string) => wrapper.findAll("label").find(node => node.text().includes(label))!.getComponent(NInputNumber)
    expect(field("rate · 12 级").props("value")).toBe(80)
    expect(field("rate · 14 级").props("value")).toBe(86)
    expect(field("rate · 16 级").props("value")).toBe(92)
    field("rate · 14 级").vm.$emit("update:value", 87)
    field("cap · 16 级").vm.$emit("update:value", 921)
    const formula = prepareDraft("teammate-buffs", JSON.parse(JSON.stringify(model))).effects[0].formula
    expect(formula.parameters).toEqual({ rate: 80, cap: 800 })
    expect(formula.parameterSources.rate).toEqual({ kind: "teammateSkillScaling", level14: 87, level16: 92 })
    expect(formula.parameterSources.cap.level16).toBe(921)
    wrapper.unmount()
  })

  it("displays and edits potentialVisionScaling formula parameter sources without corePassiveScaling", async () => {
    const model = reactive<any>({
      scope: "inCombat",
      effects: [
        {
          id: "burnice-potential-anomaly-mastery",
          type: "formula",
          scope: "inCombat",
          stat: "anomalyMasteryFlat",
          mode: "flat",
          target: { kind: "default" },
          source: {
            kind: "outOfCombatStat",
            stat: "energyRegen",
            unit: "storedValue",
            label: { zhCN: "柏妮思初始能量自动回复" },
            variable: "x",
          },
          formula: {
            expression: "clamp(floor(max(x - 1.8, 0) * 10 + 0.0001) * rate, 0, 25)",
            parameters: { rate: 0 },
            parameterSources: {
              rate: { kind: "potentialVisionScaling", field: "potentialMasteryPerTenth" },
            },
            valueUnit: "storedValue",
          },
        },
      ],
    })
    const potentialVisionScaling = {
      name: { zhCN: "潜能觉醒：沸点派对" },
      levels: [
        { level: 0, potentialMasteryPerTenth: 0, potentialDmgBonusPerTenth: 0 },
        { level: 1, potentialMasteryPerTenth: 0, potentialDmgBonusPerTenth: 0 },
        { level: 2, potentialMasteryPerTenth: 1, potentialDmgBonusPerTenth: 1 },
      ],
    }

    const wrapper = mount(EffectRulesEditor, {
      props: {
        model,
        catalog: { meta: {}, agents: { agents: [] }, agentSkills: { agentSkills: [] } },
        allowCoverage: true,
        corePassiveScaling: null,
        potentialVisionScaling,
      },
    })

    const sourceSelect = () => wrapper.findAllComponents(NSelect).find(component =>
      component.props("options")?.some((opt: any) => opt.value === "potential:potentialMasteryPerTenth"),
    )

    expect(sourceSelect()).toBeTruthy()
    expect(sourceSelect()!.props("value")).toBe("potential:potentialMasteryPerTenth")

    await sourceSelect()!.vm.$emit("update:value", "potential:potentialDmgBonusPerTenth")
    expect(model.effects[0].formula.parameterSources.rate).toEqual({
      kind: "potentialVisionScaling",
      field: "potentialDmgBonusPerTenth",
    })
    expect(model.effects[0].formula.parameters.rate).toBe(0)

    await sourceSelect()!.vm.$emit("update:value", "")
    expect(model.effects[0].formula.parameterSources).toBeUndefined()
    wrapper.unmount()
  })
})
