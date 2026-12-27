import { mount } from "@vue/test-utils"
import { NInputNumber, NSelect, NSwitch } from "naive-ui"
import { reactive } from "vue"
import combatBuffCatalog from "../../../../data/combat_buffs.json"
import { SKILL_TARGET_STAT_KEYS } from "@core/effectRuleTargets.js"
import { validateMaintenanceItem } from "@core/maintenanceValidation.js"
import { statOptions } from "./maintenance-options"
import { prepareDraft } from "./maintenance-model"
import EffectRulesEditor from "./EffectRulesEditor.vue"

describe("EffectRulesEditor", () => {
  it("keeps ordinary +100 CRIT separate from a guaranteed CRIT window and pairs only panel CRIT DMG", async () => {
    const skill = { kind: "skill", skillTargets: [{ kind: "skillType", skillType: "ultimate" }] }
    const rule = reactive<any>({ id: "rate", type: "fixed", mode: "flat", value: 100, stat: "critRate", target: skill })
    const model = { scope: "inCombat", effects: [
      rule,
      { id: "bonus", type: "fixed", mode: "flat", stat: "critDmg", value: 30, target: { kind: "default" } },
      { id: "other", type: "fixed", mode: "flat", stat: "critDmg", value: 10, target: skill },
    ] }
    const wrapper = mount(EffectRulesEditor, { props: { model, catalog: { meta: {} } } })
    const field = '[data-field-key="guaranteedCrit"]'
    expect(wrapper.find(field).exists()).toBe(false)
    await wrapper.setProps({ allowGuaranteedCrit: true })
    const toggle = wrapper.get(field).getComponent(NSwitch)
    expect(toggle.props("value")).toBe(false)
    toggle.vm.$emit("update:value", true)
    await wrapper.vm.$nextTick()
    const pairs = wrapper.get(field).getComponent(NSelect)
    expect(pairs.props("options")).toEqual([{ value: "bonus", label: "增幅 2 · 暴击伤害" }])
    pairs.vm.$emit("update:value", ["bonus"])
    expect(rule.pairedCritDmgEffectIds).toEqual(["bonus"])
    toggle.vm.$emit("update:value", false)
    expect(rule.pairedCritDmgEffectIds).toBeUndefined()
    expect(rule.guaranteedCrit).toBeUndefined()
    expect(rule.value).toBe(100)
    wrapper.unmount()
  })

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
        expect(values).toEqual(expect.arrayContaining(["critDmg", "dmgBonus", "skillMultiplierBonus", "hpDamageMultiplier", "windDmg", "enemyIceResReduction"]))
        for (const key of blocked) {
          expect(values).not.toContain(key)
          expect(validate(key).ok).toBe(false)
        }
      } else {
        expect(values).toContain("anomalyCritRate")
        expect(values).not.toContain("hpDamageMultiplier")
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

  it("edits two independent fixed skill values for each cinema tier in standalone teammate buffs", () => {
    const model = reactive<any>({
      id: "standalone_fixed_skill_buff",
      scope: "inCombat",
      buffModifiers: [],
      effects: [
        {
          id: "standalone_aria_dmg_bonus",
          type: "fixed",
          target: { kind: "default" },
          stat: "dmgBonus",
          mode: "flat",
          value: 20,
          valueSource: { kind: "teammateSkillScaling", field: "damage", level14: 22, level16: 24 },
          coverage: { default: 1, min: 0, max: 1, step: 0.1 },
        },
        {
          id: "standalone_aria_crit_dmg",
          type: "fixed",
          target: { kind: "default" },
          stat: "critDmg",
          mode: "flat",
          value: 25,
          valueSource: { kind: "teammateSkillScaling", field: "critDamage", level14: 28, level16: 31 },
          coverage: { default: 1, min: 0, max: 1, step: 0.1 },
        },
      ],
    })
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

  it("edits shared mechanism teamValue (including 0), skillScalingField LV12 sync, and teammate formula source bounds", () => {
    const model = reactive<any>({
      id: "shared_mech_fixture",
      scope: "inCombat",
      effects: [
        {
          id: "shared_fixed_atk",
          type: "fixed",
          target: { kind: "default" },
          stat: "atkPct",
          mode: "pct",
          basis: "outOfCombatAtk",
          value: 20,
          teamValue: 15,
        },
        {
          id: "shared_fixed_dmg",
          type: "fixed",
          target: { kind: "default" },
          stat: "dmgBonus",
          mode: "flat",
          value: 20,
        },
        {
          id: "shared_formula_atk",
          type: "formula",
          target: { kind: "default" },
          stat: "atkFlat",
          mode: "flat",
          source: {
            kind: "outOfCombatStat",
            stat: "atk",
            unit: "storedValue",
            variable: "x",
            label: { zhCN: "初始攻击力" },
            defaultValue: 3429,
            min: 0,
            max: 5000,
            step: 100,
          },
          formula: {
            expression: "clamp(x * rate / 100, 0, cap)",
            valueUnit: "storedValue",
            parameters: { rate: 35, cap: 1200 },
          },
        },
      ],
    })
    const skillScalingParameters = {
      damage: Array.from({ length: 16 }, (_, idx) => 9 + idx),
    }
    const wrapper = mount(EffectRulesEditor, {
      props: {
        model,
        catalog: { meta: {} },
        allowCoverage: true,
        sharedMechanismMode: true,
        skillScalingParameters,
      },
    })

    const cards = wrapper.findAll("article.maintenance-rule-card")
    // Card 0: teamValue supports explicit 0 and clearing
    const teamValueInput = cards[0].findAll("label").find(node => node.text().includes("队友数值"))!.getComponent(NInputNumber)
    expect(teamValueInput.props("value")).toBe(15)
    teamValueInput.vm.$emit("update:value", 0)
    expect(model.effects[0].teamValue).toBe(0)
    teamValueInput.vm.$emit("update:value", null)
    expect("teamValue" in model.effects[0]).toBe(false)

    // Card 1: binding skillScalingField syncs LV12 value automatically (9 + 11 = 20)
    const scalingSelect = cards[1].findAll("label").find(node => node.text().includes("技能成长字段"))!.getComponent(NSelect)
    scalingSelect.vm.$emit("update:value", "damage")
    expect(model.effects[1].skillScalingField).toBe("damage")
    expect(model.effects[1].value).toBe(20)

    // Card 2: shared outOfCombatStat formula exposes teammate defaultValue/step/min/max
    expect(cards[2].text()).toContain("队友默认来源数值")
    const defaultInput = cards[2].findAll("label").find(node => node.text().includes("队友默认来源数值"))!.getComponent(NInputNumber)
    expect(defaultInput.props("value")).toBe(3429)
    defaultInput.vm.$emit("update:value", 2963)
    expect(model.effects[2].source.defaultValue).toBe(2963)
    wrapper.unmount()
  })

  it("edits shared mechanism selfOnly flag, clears teamValue and hides team value input", async () => {
    const model = reactive<any>({
      id: "shared_self_only_fixture",
      scope: "inCombat",
      buffModifiers: [],
      effects: [{
        id: "self_only_rule",
        type: "fixed",
        mode: "flat",
        value: 15,
        stat: "allResIgnore",
        teamValue: 10,
        target: { kind: "default" },
      }],
    })
    const wrapper = mount(EffectRulesEditor, {
      props: { model, catalog: { meta: {} }, sharedMechanismMode: true, allowCoverage: true },
    })
    const label = wrapper.get('[data-field-key="selfOnly"]')
    const toggle = label.getComponent(NSwitch)
    expect(toggle.props("value")).toBe(false)
    toggle.vm.$emit("update:value", true)
    await wrapper.vm.$nextTick()
    expect(model.effects[0].selfOnly).toBe(true)
    expect("teamValue" in model.effects[0]).toBe(false)
    expect(wrapper.get('[data-field-key="selfOnly"]').getComponent(NSwitch).props("value")).toBe(true)
    expect(wrapper.findAll("label").some(node => node.text().includes("队友数值"))).toBe(false)
    wrapper.get('[data-field-key="selfOnly"]').getComponent(NSwitch).vm.$emit("update:value", false)
    await wrapper.vm.$nextTick()
    expect("selfOnly" in model.effects[0]).toBe(false)
    expect(wrapper.findAll("label").some(node => node.text().includes("队友数值"))).toBe(true)
    wrapper.unmount()
  })

  it("edits all three skill tiers independently and preserves them in the teammate draft", () => {
    const model = reactive<any>({
      id: "standalone_skill_buff",
      scope: "inCombat",
      buffModifiers: [],
      effects: [{
        id: "standalone_def_rule",
        type: "formula",
        stat: "defFlat",
        mode: "flat",
        target: { kind: "default" },
        source: { variable: "x", label: { zhCN: "知更鸟初始最大生命值" }, defaultValue: 26000, min: 0, step: 500 },
        formula: {
          expression: "clamp(floor((x - 16000) / 1000) * rate, 0, cap)",
          parameters: { rate: 80, cap: 800 },
          parameterSources: {
            rate: { kind: "teammateSkillScaling", level14: 86, level16: 92 },
            cap: { kind: "teammateSkillScaling", level14: 860, level16: 920 },
          },
          valueUnit: "storedValue",
        },
        coverage: { default: 1, min: 0, max: 1, step: 0.1 },
      }],
    })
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
