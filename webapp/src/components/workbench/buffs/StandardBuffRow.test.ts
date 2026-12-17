import { describe, expect, it, vi } from "vitest"
import { mount } from "@vue/test-utils"
import { defineComponent, h } from "vue"
import StandardBuffRow from "./StandardBuffRow.vue"
import type { BuffEffectRow } from "./useBuffDraftSession"

vi.mock("naive-ui", () => ({
  NCheckbox: {
    props: ["checked", "disabled"],
    emits: ["update:checked"],
    template: "<label><input type=\"checkbox\" :checked=\"checked\" :disabled=\"disabled\" @change=\"$emit('update:checked', $event.target.checked)\"><slot /></label>",
  },
  NInputNumber: {
    props: ["value", "disabled", "min", "max", "step", "size"],
    emits: ["update:value"],
    template: "<input type=\"number\" :value=\"value\" :disabled=\"disabled\" :min=\"min\" :max=\"max\" :step=\"step\" @input=\"$emit('update:value', Number($event.target.value))\">",
  },
  NPopover: {
    name: "NPopover",
    props: ["show", "trigger", "placement", "delay", "duration", "showArrow"],
    emits: ["update:show", "clickoutside"],
    template: "<span class=\"n-popover-stub\"><slot name=\"trigger\" /><div v-if=\"show\" class=\"n-popover-content\"><slot /></div></span>",
  },
  NRadioGroup: {
    props: ["value", "size"],
    template: "<div class=\"n-radio-group\"><slot /></div>",
  },
  NRadioButton: {
    props: ["value", "label"],
    emits: ["click"],
    template: "<button type=\"button\" @click=\"$emit('click', $event)\">{{ label }}</button>",
  },
}))

const uiStubs = {
  ImageAvatar: defineComponent({
    props: ["name"],
    template: "<span class=\"avatar\">{{ name }}</span>",
  }),
  ExpandToggle: defineComponent({
    props: ["expanded"],
    emits: ["toggle"],
    template: "<button type=\"button\" class=\"buff-expand-toggle\" :aria-expanded=\"String(Boolean(expanded))\" @click=\"$emit('toggle')\">toggle</button>",
  }),
  LayerSlider: defineComponent({
    props: ["label", "value", "min", "max", "step"],
    emits: ["update:value"],
    setup(props, { emit }) {
      return () => h("input", {
        type: "range",
        "aria-label": props.label,
        value: props.value,
        min: props.min,
        max: props.max,
        step: props.step,
        onInput: (event: Event) => emit("update:value", Number((event.target as HTMLInputElement).value)),
      })
    },
  }),
}

function makeBuff(overrides: Record<string, any> = {}) {
  return {
    id: "self.core",
    name: { zhCN: "核心被动：测试增益" },
    description: { zhCN: "短描述文案" },
    conditionLabel: { zhCN: "命中敌人后触发" },
    effects: [],
    ...overrides,
  }
}

function mountRow(propOverrides: Record<string, any> = {}) {
  return mount(StandardBuffRow, {
    props: {
      buff: makeBuff(),
      selected: false,
      expanded: false,
      summary: "攻击力 +200",
      runtime: { effects: {}, parameters: {} },
      effectRows: [] as BuffEffectRow[],
      loreExpanded: false,
      ruleCoveragePercent: () => 100,
      runtimeParameterValue: (_buff: any, def: any) => def.defaultValue,
      ...propOverrides,
    },
    global: { stubs: uiStubs },
  })
}

describe("StandardBuffRow", () => {
  it("emits toggle from checkbox and main toggle button, and renders static mode when not selectable", async () => {
    const wrapper = mountRow({ selected: false })
    expect(wrapper.classes()).toContain("is-selectable")
    expect(wrapper.classes()).not.toContain("is-selected")

    await wrapper.get('input[type="checkbox"]').setValue(true)
    await wrapper.get(".buff-row-toggle").trigger("click")
    expect(wrapper.emitted("toggle")).toEqual([[true], [true]])

    const staticWrapper = mountRow({ selectable: false })
    expect(staticWrapper.find('input[type="checkbox"]').exists()).toBe(false)
    expect(staticWrapper.find(".buff-row-toggle.is-static").exists()).toBe(true)
  })

  it("exposes expand toggle and hides detail sections while collapsed", async () => {
    const wrapper = mountRow({
      expanded: false,
      effectRows: [{ id: "e1", rule: { id: "e1" }, text: "攻击力 +200", coverage: null, enabled: true }],
    })
    expect(wrapper.find(".buff-effect-lines").exists()).toBe(false)
    expect(wrapper.get(".buff-expand-toggle").attributes("aria-expanded")).toBe("false")

    await wrapper.get(".buff-expand-toggle").trigger("click")
    expect(wrapper.emitted("toggle-expand")).toHaveLength(1)
  })

  it("shows long skill target lists (>3 skills) in a hover/click popover and keeps short ones inline", async () => {
    const longRow: BuffEffectRow = {
      id: "long",
      rule: { id: "long" },
      text: "伤害加成% +30%（技能：普攻一；普攻二；特殊技；终结技）",
      coverage: null,
      enabled: true,
    }
    const shortRow: BuffEffectRow = {
      id: "short",
      rule: { id: "short" },
      text: "暴击率% +15%（技能：连携技；终结技）",
      coverage: null,
      enabled: true,
    }
    const wrapper = mountRow({
      expanded: true,
      selected: true,
      effectRows: [longRow, shortRow],
    })

    const toggleBtn = wrapper.get(".skill-target-toggle")
    expect(toggleBtn.text()).toBe("适用 4 个技能")
    expect(toggleBtn.attributes("aria-expanded")).toBe("false")
    expect(wrapper.find(".skill-target-popover").exists()).toBe(false)
    expect(wrapper.text()).toContain("暴击率% +15%（技能：连携技；终结技）")

    const popover = wrapper.findComponent({ name: "NPopover" })
    await popover.vm.$emit("update:show", true)
    expect(toggleBtn.attributes("aria-expanded")).toBe("true")
    expect(wrapper.findAll(".skill-target-popover-item").map(item => item.text())).toEqual([
      "普攻一",
      "普攻二",
      "特殊技",
      "终结技",
    ])

    await popover.vm.$emit("update:show", false)
    expect(toggleBtn.attributes("aria-expanded")).toBe("false")
    expect(wrapper.find(".skill-target-popover").exists()).toBe(false)

    await toggleBtn.trigger("click")
    expect(toggleBtn.attributes("aria-expanded")).toBe("true")
    expect(wrapper.find(".skill-target-popover").exists()).toBe(true)
  })

  it("emits decimal-precision percentage coverage updates and respects disabled states", async () => {
    const row: BuffEffectRow = {
      id: "cov",
      rule: { id: "cov" },
      text: "暴击伤害% +25%",
      coverage: { default: 1, min: 0, max: 1, step: 0.05 },
      enabled: true,
    }
    const wrapper = mountRow({
      expanded: true,
      selected: false,
      effectRows: [row],
      ruleCoveragePercent: () => 12.5,
    })

    const input = wrapper.get('.rule-coverage-control input[type="number"]')
    expect((input.element as HTMLInputElement).disabled).toBe(true)
    expect((input.element as HTMLInputElement).value).toBe("12.5")

    await wrapper.setProps({ selected: true })
    expect((input.element as HTMLInputElement).disabled).toBe(false)
    await input.setValue("0")
    await input.setValue("12.5")
    expect(wrapper.emitted("update-rule-coverage")).toEqual([
      [row, 0],
      [row, 12.5],
    ])
  })

  it("renders independent rule enable checkbox for field/boss buffs and disables coverage when rule is off", async () => {
    const row: BuffEffectRow = {
      id: "field-r1",
      rule: { id: "field-r1" },
      text: "攻击力 +20%",
      coverage: { default: 1, min: 0, max: 1, step: 0.1 },
      enabled: false,
    }
    const wrapper = mountRow({
      buff: makeBuff({ sourceType: "field" }),
      selected: true,
      expanded: true,
      effectRows: [row],
    })

    expect(wrapper.get(".buff-effect-row").classes()).toContain("is-disabled")
    expect((wrapper.get('.rule-coverage-control input[type="number"]').element as HTMLInputElement).disabled).toBe(true)
    await wrapper.get('.rule-enabled-control input[type="checkbox"]').setValue(true)
    expect(wrapper.emitted("update-rule-enabled")).toEqual([[row.rule, true]])
  })

  it("folds verbose lore behind buff-lore-toggle while keeping condition pill visible", async () => {
    const longDesc = "这是一段超过三十六个字符的详细游戏内技能原文描述，用于验证角色弹窗中长原文默认折叠展开交互。"
    const wrapper = mountRow({
      buff: makeBuff({ description: { zhCN: longDesc }, conditionLabel: { zhCN: "失衡状态下触发" } }),
      expanded: true,
      selected: true,
      loreExpanded: false,
    })

    expect(wrapper.get(".buff-condition-pill").text()).toContain("失衡状态下触发")
    expect(wrapper.find(".buff-detail-description").exists()).toBe(false)
    const loreBtn = wrapper.get('[data-testid="buff-lore-toggle"]')
    expect(loreBtn.attributes("aria-expanded")).toBe("false")
    await loreBtn.trigger("click")
    expect(wrapper.emitted("toggle-lore")).toHaveLength(1)

    await wrapper.setProps({ loreExpanded: true })
    expect(wrapper.get(".buff-detail-description").text()).toBe(longDesc)
  })

  it("shows short description directly without lore toggle when no condition pill is present", () => {
    const wrapper = mountRow({
      buff: makeBuff({ conditionLabel: undefined, description: { zhCN: "短说明文案" } }),
      expanded: true,
      selected: true,
    })
    expect(wrapper.find('[data-testid="buff-lore-toggle"]').exists()).toBe(false)
    expect(wrapper.get(".buff-detail-description").text()).toBe("短说明文案")
  })

  it("renders modifier lines alongside effect rules and filters internal key condition labels", () => {
    const wrapper = mountRow({
      buff: makeBuff({
        conditionLabel: { zhCN: "internal_cond_key" },
        buffModifiers: [{ id: "m1", operation: "multiplyResolvedValue", factor: 1.5, label: { zhCN: "提升核心效果" } }],
      }),
      expanded: true,
      selected: true,
      effectRows: [{ id: "e1", rule: { id: "e1" }, text: "攻击力 +100", coverage: null, enabled: true }],
    })
    expect(wrapper.find(".buff-condition-pill").exists()).toBe(false)
    expect(wrapper.find(".buff-effect-lines").text()).toContain("攻击力 +100")
    expect(wrapper.find(".buff-effect-lines").text()).toContain("提升核心效果")
  })

  it("emits runtime parameter, source value, and stack slider updates", async () => {
    const buff = makeBuff({
      runtimeParameters: [{ id: "mode", label: { zhCN: "模式" }, kind: "enum", values: ["A", "B"], defaultValue: "A" }],
      effects: [
        {
          id: "src-rule",
          type: "derived",
          stat: "atkFlat",
          sourceLabel: { zhCN: "初始攻击" },
          defaultSourceValue: 3000,
          ratio: 10,
        },
        {
          id: "stack-rule",
          type: "stacked",
          stat: "dmgBonus",
          valuePerStack: 5,
          maxStacks: 4,
          defaultStacks: 2,
          stackLabel: { zhCN: "蓄能层数" },
        },
      ],
    })
    const wrapper = mountRow({
      buff,
      selected: true,
      expanded: true,
      runtime: {
        parameters: { mode: "A" },
        effects: {
          "src-rule": { sourceValue: 3000 },
          "stack-rule": { stacks: 2 },
        },
      },
    })

    await wrapper.findAll(".buff-runtime-parameter button").find(btn => btn.text() === "B")!.trigger("click")
    expect(wrapper.emitted("update-parameter")?.[0]?.[1]).toBe("B")

    await wrapper.get('.runtime-metric input[type="number"]').setValue("3500")
    expect(wrapper.emitted("update-source-value")?.[0]?.[1]).toBe(3500)

    await wrapper.get('input[type="range"]').setValue("4")
    expect(wrapper.emitted("update-stacks")?.[0]?.[1]).toBe(4)
  })
})
