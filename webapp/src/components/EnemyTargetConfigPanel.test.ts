import { mount } from "@vue/test-utils"
import { describe, expect, it } from "vitest"
import EnemyTargetConfigPanel from "@/components/EnemyTargetConfigPanel.vue"
import { defaultTargetConfig } from "@/stores/build"

const naiveStubs = {
  NButton: {
    template: "<button><slot /></button>",
  },
  NCheckbox: {
    props: ["checked"],
    emits: ["update:checked"],
    template: "<label><input type=\"checkbox\" :checked=\"checked\" @change=\"$emit('update:checked', $event.target.checked)\"><slot /></label>",
  },
  NInputNumber: {
    inheritAttrs: false,
    props: ["value", "min", "max", "step"],
    emits: ["update:value"],
    template: "<input v-bind=\"$attrs\" :value=\"value\" :data-step=\"step\" @input=\"$emit('update:value', Number($event.target.value))\">",
  },
  NSelect: {
    props: ["value", "options"],
    emits: ["update:value"],
    template: "<select :value=\"value\" @change=\"$emit('update:value', $event.target.value)\"></select>",
  },
  NTag: {
    template: "<span><slot /></span>",
  },
}

function mountPanel(targetConfig: any = {}, metaOverrides: any = {}, damageElement = "ice", extraProps: Record<string, any> = {}) {
  return mount(EnemyTargetConfigPanel, {
    props: {
      damageElement,
      meta: {
        damageTargetPresets: [
          { id: "wandering-hunter", name: { zhCN: "彷徨猎手" }, defense: 1588 },
          { id: "taichu-nightmare", name: { zhCN: "低防怪如太初梦魇" }, defense: 476.4 },
          { id: "normal-boss", name: { zhCN: "正常boss" }, defense: 952.8 },
        ],
        ...metaOverrides,
      },
      targetConfig: {
        ...defaultTargetConfig(),
        resistanceByElement: {
          ...defaultTargetConfig().resistanceByElement,
          ice: -20,
        },
        ...targetConfig,
      },
      ...extraProps,
    },
    global: {
      stubs: naiveStubs,
    },
  })
}

describe("EnemyTargetConfigPanel", () => {
  it("groups preset, primary values, and resistance actions into compact rows", () => {
    const wrapper = mountPanel()

    expect(wrapper.find(".enemy-target-preset-field").find("[data-testid='target-preset-select']").exists()).toBe(true)

    const primaryFields = wrapper.find("[data-layout-row='enemy-target-primary-fields']")
    expect(primaryFields.find(".enemy-target-defense-field").exists()).toBe(true)
    expect(primaryFields.find("[data-testid='target-stun-multiplier-input']").exists()).toBe(true)

    const resistanceRow = wrapper.find("[data-layout-row='enemy-target-resistance']")
    expect(resistanceRow.find("[data-testid='target-resistance-input']").exists()).toBe(true)
    expect(resistanceRow.findAll(".enemy-target-resistance-actions button").map(button => button.text())).toEqual([
      "0%",
      "20%",
      "-20%",
    ])
  })

  it("uses the current damage element as the resistance field", async () => {
    const wrapper = mountPanel()

    expect(wrapper.find(".enemy-target-resistance-field dt").text()).toBe("冰抗性")
    expect(wrapper.text()).not.toContain("抗性元素")
    expect(wrapper.find(".target-resistance-input-wrap").text()).toContain("%")
    const resistanceInput = wrapper.findComponent("[data-testid='target-resistance-input']")
    expect(resistanceInput.props("step")).toBe(1)

    await resistanceInput.vm.$emit("update:value", 12.6)

    const emitted = wrapper.emitted("update:targetConfig")?.at(-1)?.[0] as any
    expect(emitted.resistanceByElement.ice).toBe(13)
  })

  it("shows a fixed resistance multiplier for Lumiflux without falling back to physical resistance", () => {
    const wrapper = mountPanel({}, {}, "lumiflux")

    expect(wrapper.text()).toContain("抗性配置")
    expect(wrapper.text()).toContain("不单独配置")
    expect(wrapper.text()).not.toContain("抗性乘区")
    expect(wrapper.text()).not.toContain("物理抗性")
    expect(wrapper.text()).not.toContain("流明抗性")
    expect(wrapper.find("[data-testid='target-resistance-input']").exists()).toBe(false)
    expect(wrapper.findAll("button").map(button => button.text())).not.toEqual(expect.arrayContaining(["0%", "20%", "-20%"] as string[]))
  })

  it("keeps only the stun multiplier in target configuration", async () => {
    const wrapper = mountPanel({ stunned: false, stunMultiplierPercent: 150 })

    expect(wrapper.text()).toContain("初始失衡倍率")
    expect(wrapper.text()).not.toContain("启用")
    expect(wrapper.find('input[type="checkbox"]').exists()).toBe(false)

    const multiplier = wrapper.findComponent("[data-testid='target-stun-multiplier-input']")
    expect(multiplier.props("step")).toBe(5)
    await multiplier.vm.$emit("update:value", 175)
    const emitted = wrapper.emitted("update:targetConfig")?.at(-1)?.[0] as any
    expect(emitted.stunMultiplierPercent).toBe(175)
    expect(emitted).not.toHaveProperty("stunned")
  })

  it("locks preset defense values and only edits custom defense", async () => {
    const presetWrapper = mountPanel({ presetId: "normal-boss", defense: 952.8 })

    expect(presetWrapper.text()).toContain("952.8")
    expect(presetWrapper.find("[data-testid='target-defense-input']").exists()).toBe(false)

    const customWrapper = mountPanel({ presetId: "custom", defense: 1234 })

    const defenseInput = customWrapper.findComponent("[data-testid='target-defense-input']")
    expect(defenseInput.exists()).toBe(true)
    expect(defenseInput.props("step")).toBe(50)
    await defenseInput.vm.$emit("update:value", 1000.46)

    const emitted = customWrapper.emitted("update:targetConfig")?.at(-1)?.[0] as any
    expect(emitted.defense).toBe(1000.5)
  })

  it("copies preset defense when selecting a normal preset", async () => {
    const wrapper = mountPanel({ presetId: "normal-boss", defense: 1200 })
    const select = wrapper.findComponent("[data-testid='target-preset-select']")

    await select.vm.$emit("update:value", "normal-boss")

    const emitted = wrapper.emitted("update:targetConfig")?.at(-1)?.[0] as any
    expect(emitted.presetId).toBe("normal-boss")
    expect(emitted.defense).toBe(952.8)
  })

  it("keeps the original preset order and has no concrete Boss controls", () => {
    const wrapper = mountPanel()
    const select = wrapper.findComponent("[data-testid='target-preset-select']")

    expect(select.props("options").map((option: any) => option.label)).toEqual([
      "1588（彷徨猎手）",
      "476.4（低防怪如太初梦魇）",
      "952.8（正常boss）",
      "自定义",
    ])
    expect(wrapper.text()).not.toContain("具体 Boss")
    expect(wrapper.find("[data-testid='boss-profile-select']").exists()).toBe(false)
    expect(wrapper.find("[data-testid='boss-encounter-select']").exists()).toBe(false)
  })

  it("renders read-only Boss defense and 6-element resistances when linkedBoss is active, keeping stun editable", async () => {
    const wrapper = mountPanel(
      {
        presetId: "taichu-nightmare",
        defense: 476.4,
        stunMultiplierPercent: 150,
        resistanceByElement: { physical: 20, fire: -20, ice: 0, electric: 0, ether: 0, wind: -20 },
      },
      {},
      "fire",
      {
        linkedBoss: {
          id: "boss.replica_v3_3",
          name: "复写体·猎血清道夫",
          period: "危局强袭战 · 3.3版本第2期",
          icon: "",
          defense: 476.4,
          resistanceByElement: { physical: 20, fire: -20, ice: 0, electric: 0, ether: 0, wind: -20 },
        },
      },
    )

    expect(wrapper.find("[data-testid='enemy-target-boss-linked']").exists()).toBe(true)
    expect(wrapper.find("[data-testid='target-preset-select']").exists()).toBe(false)
    expect(wrapper.text()).toContain("复写体·猎血清道夫")
    expect(wrapper.text()).toContain("跟随 Boss")
    expect(wrapper.text()).toContain("476.4")
    expect(wrapper.text()).toContain("通用默认 · 可调")
    expect(wrapper.text()).toContain("火")
    expect(wrapper.text()).toContain("-20%")
    expect(wrapper.text()).toContain("物理")
    expect(wrapper.text()).toContain("+20%")

    // 失衡倍率仍可编辑
    const stunInput = wrapper.findComponent("[data-testid='target-stun-multiplier-input']")
    await stunInput.vm.$emit("update:value", 200)
    expect((wrapper.emitted("update:targetConfig")?.at(-1)?.[0] as any).stunMultiplierPercent).toBe(200)

    await wrapper.get("[data-testid='target-change-boss']").trigger("click")
    expect(wrapper.emitted("change-boss")).toHaveLength(1)

    await wrapper.get("[data-testid='target-detach-boss']").trigger("click")
    expect(wrapper.emitted("detach-boss")).toHaveLength(1)
  })

  it("renders inline label and percent unit on resistance input in compactRow mode", () => {
    const wrapper = mountPanel(
      {
        presetId: "normal-boss",
        defense: 952.8,
        stunMultiplierPercent: 150,
        resistanceByElement: { physical: 0, fire: 0, ice: 0, electric: 0, ether: 0, wind: 0 },
      },
      {},
      "fire",
      {
        compactRow: true,
        hideHeader: true,
        inlineLabel: "敌方目标",
      },
    )

    expect(wrapper.find(".enemy-target-inline-label").text()).toBe("敌方目标")
    expect(wrapper.find(".target-resistance-input-wrap").text()).toContain("%")
  })
})
