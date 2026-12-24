import { mount } from "@vue/test-utils"
import { NInputNumber, NSelect } from "naive-ui"
import { reactive } from "vue"
import combatBuffCatalog from "../../../../data/combat_buffs.json"
import { SKILL_TARGET_STAT_KEYS } from "@core/effectRuleTargets.js"
import { validateMaintenanceItem } from "@core/maintenanceValidation.js"
import { statOptions } from "./maintenance-options"
import { prepareDraft } from "./maintenance-model"
import EffectRulesEditor from "./EffectRulesEditor.vue"

describe("EffectRulesEditor", () => {
  it("offers only savable fixed modifiers without losing valid skill or anomaly targets", () => {
    const sample = combatBuffCatalog.fieldBuffs[0]
    const blocked = ["turbulenceDamageBonus", "baseMultiplierBonus", "turbulenceBaseMultiplierBonus",
      "disorderBaseMultiplierBonus", "anomalyCritRate", "anomalyCritDmg"]
    const catalog = { meta: { statRules: { statDisplay: Object.fromEntries(blocked.map(key => [key, {}])) } } }
    for (const kind of ["skill", "attribute", "turbulence", "disorder", "release", "luminescence"]) {
      const target = kind === "skill"
        ? { kind, skillTargets: [{ kind: "skillType", skillType: "ultimate" }] }
        : { kind: "anomaly", settlementTypes: [kind] }
      const values = statOptions(catalog, target.kind, kind).map(option => option.value)
      const validate = (stat: string | number) => validateMaintenanceItem("fieldBuffs", {
        ...structuredClone(sample), scope: "inCombat", effects: [{
          id: "test_effect", type: "fixed", target, stat, mode: "flat", value: 10,
          coverage: { default: 1, min: 0, max: 1, step: 0.1 },
        }],
      })
      expect(values.filter(key => !validate(key).ok), kind).toEqual([])
      if (kind === "skill") {
        expect([...values].sort()).toEqual([...SKILL_TARGET_STAT_KEYS].sort())
        expect(values).toEqual(expect.arrayContaining(["critDmg", "dmgBonus", "skillMultiplierBonus", "windDmg", "enemyIceResReduction"]))
        for (const key of blocked) {
          expect(values).not.toContain(key)
          expect(validate(key).ok).toBe(false)
        }
      } else {
        expect(values).toContain("anomalyCritRate")
      }
    }
  })

  it("keeps the original unsupported skill value until the editor chooses a replacement", () => {
    const model = reactive({ scope: "inCombat", effects: [{
      id: "legacy", type: "fixed", mode: "flat", value: 10, stat: "legacyUnknown",
      target: { kind: "skill", skillTargets: [{ kind: "skillType", skillType: "ultimate" }] },
    }] })
    const wrapper = mount(EffectRulesEditor, { props: { model, catalog: { meta: {} } } })
    const field = wrapper.get('[data-field-key="stat"]')
    expect(field.text()).toContain("原增幅不适用于技能")
    expect(field.text()).not.toContain("legacyUnknown")
    expect(model.effects[0].stat).toBe("legacyUnknown")
    expect(wrapper.emitted("change")).toBeUndefined()
    field.getComponent(NSelect).vm.$emit("update:value", "critDmg")
    expect(model.effects[0].stat).toBe("critDmg")
    wrapper.unmount()
  })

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

  it("allows editing inCombatStat critDmg->critDmg(skill) output and hides event requirements on atkFlat", async () => {
    const model = reactive<any>({
      scope: "inCombat",
      effects: [
        {
          id: "s0anby_core_followup_crit_dmg",
          type: "formula",
          scope: "inCombat",
          stat: "critDmg",
          mode: "flat",
          target: {
            kind: "skill",
            skillTargets: [{ kind: "skillTag", skillTag: "followUp" }],
          },
          source: {
            kind: "inCombatStat",
            stat: "critDmg",
            variable: "x",
            unit: "storedPercent",
            label: { zhCN: "局内暴击伤害" },
          },
          formula: {
            expression: "max(x, 0) * 0.35",
            valueUnit: "storedPercent",
            parameters: {},
          },
        },
        {
          id: "fixed_atk_flat",
          type: "fixed",
          scope: "inCombat",
          stat: "atkFlat",
          mode: "flat",
          value: 500,
          target: { kind: "default" },
        },
      ],
    })

    const wrapper = mount(EffectRulesEditor, {
      props: {
        model,
        catalog: { meta: {}, agents: { agents: [] }, agentSkills: { agentSkills: [] } },
        allowCoverage: true,
      },
    })

    const cards = wrapper.findAll("article.maintenance-rule-card")
    const firstStatSelect = cards[0].find('[data-field-key="stat"]').getComponent(NSelect)
    expect(firstStatSelect.props("disabled")).toBe(false)
    expect(firstStatSelect.props("value")).toBe("critDmg")
    const allowedStats = (firstStatSelect.props("options") as any[]).map(opt => opt.value)
    expect(allowedStats).toContain("critDmg")
    expect(allowedStats).toContain("dmgBonus")

    // Event requirement controls appear on skill-targeted rule 0, NOT on default atkFlat rule 1
    expect(cards[0].text()).toContain("失衡状态要求")
    expect(cards[0].text()).toContain("事件域要求")
    expect(cards[1].text()).not.toContain("失衡状态要求")
    expect(cards[1].text()).not.toContain("事件域要求")

    wrapper.unmount()
  })
})
