import { mount } from "@vue/test-utils"
import { createPinia } from "pinia"
import { describe, expect, it, vi } from "vitest"
import { nextTick, reactive } from "vue"
import CustomPanelInputCard from "./CustomPanelInputCard.vue"
import CustomSetPicker from "./CustomSetPicker.vue"

describe("自定义面板", () => {
  it.each([
    ["def", 1312.768, "1312"], ["critRate", 78.444, "78.4"], ["anomalyMastery", 148.48, "148"],
    ["hp", 12000.1, "12001"], ["atk", 3000.9, "3000"], ["energyRegen", 2.496, "2.5"],
  ] as const)("未修改 %s 时只切换展示精度", async (key, raw, display) => {
    const panel = reactive<Record<string, number>>({ [key]: raw })
    const updateStatValue = vi.fn((stat: string, value: number) => { panel[stat] = value })
    const wrapper = mount(CustomPanelInputCard, {
      global: { plugins: [createPinia()], stubs: { CustomSetPicker: true } },
      props: { selectedAgent: null, meta: {}, catalog: {}, driveDiscSets: [], canImportFromEquipped: false,
        draftEditor: { panel, fourPieceSetId: "", twoPieceSetId: "", validationErrors: [], validationWarnings: [], updateStatValue, setEditing: vi.fn() } as any },
    })
    const input = wrapper.get<HTMLInputElement>('[data-testid="custom-stat-' + key + '"] input')
    expect(input.element.value).toBe(display)
    await input.trigger("focus")
    expect(input.element.value).toBe(String(raw))
    await input.trigger("blur")
    expect(input.element.value).toBe(display)
    expect(updateStatValue).not.toHaveBeenCalled()
    await input.trigger("focus")
    await input.setValue("23.45")
    await input.trigger("blur")
    expect(updateStatValue).toHaveBeenCalledTimes(1)
    expect(panel[key]).toBe(23.45)
    wrapper.unmount()
  })

  it.each([
    ["critRate", 19.400000000000002, "19.4", "19.4"],
    ["penRatio", 28.999999999999996, "29", "29"],
    ["critDmg", 219.60000000000002, "219.6", "219.6"],
    ["energyRegen", 2.4960000000000004, "2.5", "2.496"],
  ] as const)("旧数据 %s 聚焦去除浮点噪声且无编辑失焦不重写原值", async (key, noisyRaw, display, focusedText) => {
    const panel = reactive<Record<string, number>>({ [key]: noisyRaw })
    const updateStatValue = vi.fn((stat: string, value: number) => { panel[stat] = value })
    const wrapper = mount(CustomPanelInputCard, {
      global: { plugins: [createPinia()], stubs: { CustomSetPicker: true } },
      props: { selectedAgent: null, meta: {}, catalog: {}, driveDiscSets: [], canImportFromEquipped: false,
        draftEditor: { panel, fourPieceSetId: "", twoPieceSetId: "", validationErrors: [], validationWarnings: [], updateStatValue, setEditing: vi.fn() } as any },
    })
    const input = wrapper.get<HTMLInputElement>('[data-testid="custom-stat-' + key + '"] input')
    expect(input.element.value).toBe(display)
    await input.trigger("focus")
    expect(input.element.value).toBe(focusedText)
    await input.trigger("blur")
    expect(input.element.value).toBe(display)
    expect(updateStatValue).not.toHaveBeenCalled()
    expect(panel[key]).toBe(noisyRaw)
    wrapper.unmount()
  })

  it.each([
    ["def", "-0.4", -0.4],
    ["atk", "-0.4", -0.4],
    ["hp", "-0.4", -0.4],
    ["anomalyMastery", "-0.4", -0.4],
    ["critRate", "-0.04", -0.04],
    ["energyRegen", "-0.004", -0.004],
    ["def", "-1e-12", -1e-12],
  ] as const)("无效负小数 %s 输入 %s 失焦后仍保留负值展示", async (key, rawText, numericValue) => {
    const panel = reactive<Record<string, number>>({ [key]: 100 })
    const updateStatValue = vi.fn((stat: string, value: number) => { panel[stat] = value })
    const wrapper = mount(CustomPanelInputCard, {
      global: { plugins: [createPinia()], stubs: { CustomSetPicker: true } },
      props: { selectedAgent: null, meta: {}, catalog: {}, driveDiscSets: [], canImportFromEquipped: false,
        draftEditor: { panel, fourPieceSetId: "", twoPieceSetId: "", validationErrors: [{ stat: key, reason: "negativeValue" }], validationWarnings: [], updateStatValue, setEditing: vi.fn() } as any },
    })
    const input = wrapper.get<HTMLInputElement>('[data-testid="custom-stat-' + key + '"] input')
    await input.trigger("focus")
    await input.setValue(rawText)
    await input.trigger("blur")
    expect(updateStatValue).toHaveBeenCalledTimes(1)
    expect(panel[key]).toBe(numericValue)
    expect(input.element.value).toBe(String(numericValue))
    await input.trigger("focus")
    expect(input.element.value).toBe(String(numericValue))
    await input.trigger("blur")
    expect(updateStatValue).toHaveBeenCalledTimes(1)
    expect(input.element.value).toBe(String(numericValue))
    wrapper.unmount()
  })

  it("focus 值变化时同步更新 DOM 并全选，值不变时不改选区", async () => {
    const panel = reactive<Record<string, number>>({ def: 1312.76, atk: 3000 })
    const updateStatValue = vi.fn((stat: string, value: number) => { panel[stat] = value })
    const wrapper = mount(CustomPanelInputCard, {
      attachTo: document.body,
      global: { plugins: [createPinia()], stubs: { CustomSetPicker: true } },
      props: { selectedAgent: null, meta: {}, catalog: {}, driveDiscSets: [], canImportFromEquipped: false,
        draftEditor: { panel, fourPieceSetId: "", twoPieceSetId: "", validationErrors: [], validationWarnings: [], updateStatValue, setEditing: vi.fn() } as any },
    })
    const defInput = wrapper.get<HTMLInputElement>('[data-testid="custom-stat-def"] input')
    const defEl = defInput.element
    expect(defEl.value).toBe("1312")

    // 模拟 Playwright fill：focus 触发时 selectionStart/End 可能是 0,0，但值变化后需同步更新 DOM 并全选，且 Vue 微任务不取消全选
    defEl.setSelectionRange(0, 0)
    defEl.dispatchEvent(new FocusEvent("focus"))
    expect(defEl.value).toBe("1312.76")
    expect(defEl.selectionStart).toBe(0)
    expect(defEl.selectionEnd).toBe("1312.76".length)
    await nextTick()
    expect(defEl.value).toBe("1312.76")
    expect(defEl.selectionStart).toBe(0)
    expect(defEl.selectionEnd).toBe("1312.76".length)

    // 展示值与精确值一致时，focus 不强行改写选区
    const atkEl = wrapper.get<HTMLInputElement>('[data-testid="custom-stat-atk"] input').element
    expect(atkEl.value).toBe("3000")
    atkEl.setSelectionRange(1, 3)
    atkEl.dispatchEvent(new FocusEvent("focus"))
    expect(atkEl.value).toBe("3000")
    expect(atkEl.selectionStart).toBe(1)
    expect(atkEl.selectionEnd).toBe(3)
    await nextTick()
    expect(atkEl.selectionStart).toBe(1)
    expect(atkEl.selectionEnd).toBe(3)
    expect(updateStatValue).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it("套装按效果搜索并用回车选中，可查看效果、清空", async () => {
    const sets = ["甲", "乙"].map(id => ({ id, name: { zhCN: id }, fourPiece: { effectText: { zhCN: id + "效果" } } }))
    const wrapper = mount(CustomSetPicker, { props: { pieces: 4, sets, value: "甲", meta: {} },
      global: { stubs: { teleport: true } } })
    await wrapper.get(".set-trigger").trigger("click")
    expect(wrapper.get('[aria-pressed="true"]').text()).toContain("甲")
    const input = wrapper.get("input")
    await input.setValue("乙效果")
    expect(wrapper.findAll(".set-option")).toHaveLength(1)
    await wrapper.get(".set-info").trigger("click")
    expect(wrapper.get(".set-detail").text()).toContain("乙效果")
    await input.trigger("keydown", { key: "Enter" })
    expect(wrapper.emitted("select")?.[0]).toEqual(["乙"])
    await wrapper.get(".set-trigger").trigger("click")
    await wrapper.get(".set-search button").trigger("click")
    expect(wrapper.emitted("select")?.[1]).toEqual([""])
  })
})
