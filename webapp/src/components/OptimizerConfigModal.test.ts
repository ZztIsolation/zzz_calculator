import { mount } from "@vue/test-utils"
import { afterEach, describe, expect, it } from "vitest"
import { nextTick } from "vue"
import OptimizerConfigModal from "@/components/OptimizerConfigModal.vue"

let wrappers: Array<ReturnType<typeof mount>> = []

function mountModal(propOverrides: Record<string, any> = {}) {
  const wrapper = mount(OptimizerConfigModal, {
    attachTo: document.body,
    props: {
      show: false,
      optimizerConfig: {
        algorithm: "exact-super-bound",
        fourPieceBuffMode: "manual",
        fourPieceBuffRuntimeInputs: {},
        mainStatLimits: { "4": [], "5": [], "6": [] },
        minimums: {},
      },
      mainStatOptionsBySlot: {
        "4": [{ label: "暴击率", value: "critRate" }, { label: "暴击伤害", value: "critDmg" }],
        "5": [{ label: "攻击力%", value: "atkPct" }],
        "6": [{ label: "异常掌控", value: "anomalyMastery" }],
      },
      agent: { specialty: "anomaly", importantPanelStats: ["atk", "anomalyProficiency", "critRate", "critDmg"] },
      fourPieceRuntimeBuffs: [],
      ...propOverrides,
    },
  })
  wrappers.push(wrapper)
  return wrapper
}

async function openModal(wrapper: ReturnType<typeof mount>) {
  await wrapper.setProps({ show: true })
  await nextTick()
}

async function saveModal(wrapper: ReturnType<typeof mount>) {
  const saveButton = Array.from(document.body.querySelectorAll("button"))
    .find(button => button.textContent?.trim() === "保存配置")
  expect(saveButton).toBeTruthy()
  saveButton?.dispatchEvent(new MouseEvent("click", { bubbles: true }))
  await nextTick()
  const emitted = wrapper.emitted("save") ?? []
  return emitted[emitted.length - 1]?.[0] as any
}

afterEach(() => {
  for (const wrapper of wrappers) {
    wrapper.unmount()
  }
  wrappers = []
  document.body.innerHTML = ""
})

describe("OptimizerConfigModal", () => {
  it("does not show the old algorithm and mode controls", async () => {
    const wrapper = mountModal()
    await openModal(wrapper)
    expect(document.body.textContent).not.toMatch(/算法|启发式|手动配置触发参数/)
    expect(wrapper.findAllComponents({ name: "Select" })).toHaveLength(0)
  })

  it("saves optimizer constraints from the dedicated optimization config modal", async () => {
    const wrapper = mountModal()

    await openModal(wrapper)

    expect(document.body.textContent).toContain("驱动盘优化条件")
    expect(document.body.textContent).not.toContain("高级设置")
    expect(document.body.textContent).toContain("4 号位")
    expect(document.body.textContent).toContain("攻击力")
    expect(document.body.textContent).toContain("异常精通")
    expect(document.body.textContent).toContain("不计入局内增益")
    expect(document.body.textContent).not.toContain("能量自动回复")

    const minimumInputs = document.body.querySelectorAll(".optimizer-minimum-grid input")
    expect(minimumInputs).toHaveLength(4)
    const minimumComponents = wrapper.findAllComponents({ name: "InputNumber" })
    expect(minimumComponents.map(input => input.props("value") ?? null)).toEqual([null, null, null, null])
    expect(minimumComponents.map(input => input.props("step"))).toEqual([50, 10, 1, 1])
    expect(minimumComponents.map(input => input.props("min"))).toEqual([0, 0, 0, 0])
    expect(minimumComponents.map(input => input.props("precision"))).toEqual([0, 0, 1, 1])

    for (const [index, value] of [2521, 257, 83.5, 167].entries()) {
      await minimumComponents[index].vm.$emit("update:value", value)
    }
    await nextTick()

    const mainStatToggle = document.body.querySelector(".main-stat-choice input")
    expect(mainStatToggle).toBeTruthy()
    ;(mainStatToggle as HTMLInputElement).click()
    await nextTick()

    const saved = await saveModal(wrapper)

    expect(saved).toMatchObject({
      fourPieceBuffMode: "manual",
      mainStatLimits: {
        "4": ["critRate"],
      },
      minimums: {
        atk: 2521,
        anomalyProficiency: 257,
        critRate: 83.5,
        critDmg: 167,
      },
    })
    expect(saved.minimums).not.toHaveProperty("energyRegen")
  })

  it("discards draft changes when cancelled", async () => {
    const wrapper = mountModal()
    await openModal(wrapper)
    document.body.querySelector<HTMLInputElement>(".main-stat-choice input")!.click()
    await nextTick()

    const cancelButton = Array.from(document.body.querySelectorAll("button"))
      .find(button => button.textContent?.trim() === "取消")
    cancelButton?.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await nextTick()
    expect(wrapper.emitted("save")).toBeUndefined()

    await wrapper.setProps({ show: false })
    await openModal(wrapper)
    expect((await saveModal(wrapper)).mainStatLimits["4"]).toEqual([])
  })

  it("distinguishes unrestricted, recommended and unavailable stats and only resets visible buffs", async () => {
    const wrapper = mountModal({
      availableMainStats: { 4: new Set(["critDmg"]) },
      currentPanel: { critRate: 0.724 },
      optimizerConfig: {
        mainStatLimits: { 4: ["critRate"] }, minimums: { atk: 2000 },
        fourPieceBuffRuntimeInputs: { inactive: { coverage: 0.7 }, visible: { coverage: 0.25 } },
      },
      recommendations: { mainStatLimits: { 4: ["critDmg"] }, fourPieceBuffRuntimeInputs: { visible: { coverage: 0.6 } } },
      fourPieceRuntimeBuffs: [{ id: "visible", effects: [{ id: "crit", type: "fixed", stat: "critRate", value: 20 }] }],
    })
    await openModal(wrapper)
    expect(document.body.textContent).toContain("当前 72.4%")
    expect(document.body.textContent).toContain("4 号位暂无")
    document.body.querySelector<HTMLButtonElement>(".unlimited")!.click()
    await nextTick()
    expect(document.body.textContent).not.toContain("4 号位暂无")
    expect((await saveModal(wrapper)).mainStatLimits["4"]).toEqual([])
    document.body.querySelector<HTMLButtonElement>(".section-title button")!.click()
    await nextTick()
    expect(await saveModal(wrapper)).toMatchObject({ mainStatLimits: { 4: ["critDmg"] }, minimums: { atk: 2000 } })
    document.body.querySelector<HTMLButtonElement>(".reset-action")!.click()
    await nextTick()
    const saved = await saveModal(wrapper)
    expect(saved.minimums).toEqual({})
    expect(saved.fourPieceBuffRuntimeInputs).toEqual({ inactive: { coverage: 0.7 }, visible: { coverage: 0.6 } })
    expect(wrapper.props("optimizerConfig").minimums.atk).toBe(2000)
  })

  it("starts explicit auto from rule defaults, links shared stacks and preserves differing overrides", async () => {
    const buff = {
      id: "linked", name: { zhCN: "如影相随" },
      effects: ["critRate", "atkPct"].map(stat => ({
        id: stat, stat, type: "stacked", valuePerStack: 4, maxStacks: 3, stackGroup: "stack",
        coverage: { default: 1, min: 0, max: 1, step: 0.1 },
      })),
    }
    const wrapper = mountModal({
      optimizerConfig: { fourPieceBuffMode: "auto", fourPieceBuffRuntimeInputs: { linked: { coverage: 0.2 }, other: { coverage: 0.7 } } },
      fourPieceRuntimeBuffs: [buff],
    })
    await openModal(wrapper)
    const controls = () => wrapper.findAllComponents({ name: "InputNumber" })
    expect(controls().map(c => c.props("value"))).toContain(100)
    expect((await saveModal(wrapper)).fourPieceBuffMode).toBe("auto")
    await controls().at(-1)!.vm.$emit("update:value", 60)
    await nextTick()
    const linked = await saveModal(wrapper)
    expect(linked.fourPieceBuffMode).toBe("manual")
    expect(linked.fourPieceBuffRuntimeInputs.linked.effects).toMatchObject({ critRate: { coverage: 0.6 }, atkPct: { coverage: 0.6 } })
    expect(linked.fourPieceBuffRuntimeInputs).not.toHaveProperty("other")
    document.body.querySelector<HTMLButtonElement>(".rule-actions button")!.click()
    await nextTick()
    await controls().at(-1)!.vm.$emit("update:value", 30)
    await nextTick()
    const saved = await saveModal(wrapper)
    await wrapper.setProps({ show: false, optimizerConfig: saved })
    await openModal(wrapper)
    expect(controls().slice(-2).map(c => c.props("value"))).toEqual([60, 30])
  })

  it("resets an automatic draft without activating hidden overrides", async () => {
    const wrapper = mountModal({
      optimizerConfig: { fourPieceBuffMode: "auto", fourPieceBuffRuntimeInputs: { other: { coverage: 0.7 } } },
      fourPieceRuntimeBuffs: [{ id: "visible", effects: [{ id: "crit", type: "fixed", stat: "critRate", value: 20 }] }],
      recommendations: { mainStatLimits: {}, fourPieceBuffRuntimeInputs: { visible: { coverage: 0.6 } } },
    })
    await openModal(wrapper)
    document.body.querySelector<HTMLButtonElement>(".reset-action")!.click()
    await nextTick()
    expect((await saveModal(wrapper)).fourPieceBuffRuntimeInputs).toEqual({ visible: { coverage: 0.6 } })
    expect(wrapper.props("optimizerConfig").fourPieceBuffRuntimeInputs.other.coverage).toBe(0.7)
  })

  it("round-trips the armorer laceration minimum", async () => {
    const wrapper = mountModal({
      agent: { specialty: "armorer", importantPanelStats: ["critRate", "lacerationDmg", "def"] },
      currentPanel: { def: 1312.8 },
      optimizerConfig: {
        algorithm: "exact-super-bound",
        fourPieceBuffMode: "auto",
        mainStatLimits: { "4": [], "5": [], "6": [] },
        minimums: { lacerationDmg: 175 },
      },
    })
    await openModal(wrapper)

    const minimumComponents = wrapper.findAllComponents({ name: "InputNumber" })
    expect(minimumComponents).toHaveLength(4)
    expect(minimumComponents[2].props("value")).toBe(175)
    expect(document.body.textContent).toContain("当前 1,312")
    expect(document.body.textContent).not.toContain("1,312.8")
    const saved = await saveModal(wrapper)
    expect(saved.minimums.lacerationDmg).toBe(175)
  })

  it("shows active limits outside the new recommendations and remembers empty extras until removed", async () => {
    const wrapper = mountModal({
      agent: { specialty: "rupture", importantPanelStats: ["hp", "sheerForce", "critRate", "critDmg"] },
      currentPanel: { energyRegen: 1.65, anomalyMastery: 141.6 },
      minimumExtras: ["energyRegen", "critDmg", "unknown", "energyRegen"],
      optimizerConfig: { minimums: { anomalyMastery: 120, def: 800, impact: null } },
    })
    await openModal(wrapper)
    const keys = () => [...document.body.querySelectorAll<HTMLElement>(".minimum-field")].map(field => field.dataset.stat)
    expect(keys()).toEqual(["hp", "sheerForce", "critRate", "critDmg", "energyRegen", "anomalyMastery", "def"])
    expect(document.body.textContent).toContain("当前 141")
    expect(document.body.textContent).toContain("当前 1.65")
    expect((await saveModal(wrapper)).minimumExtras).toEqual(["energyRegen", "anomalyMastery", "def"])
    document.body.querySelector<HTMLButtonElement>('[aria-label="移除防御力下限"]')!.click()
    await nextTick()
    expect(keys()).not.toContain("def")
    const saved = await saveModal(wrapper)
    expect(saved.minimums).not.toHaveProperty("def")
    expect(saved.minimums.anomalyMastery).toBe(120)
    expect(saved.minimumExtras).toEqual(["energyRegen", "anomalyMastery"])
    document.body.querySelector<HTMLButtonElement>(".reset-action")!.click()
    await nextTick()
    expect(keys()).toEqual(["hp", "sheerForce", "critRate", "critDmg"])
    expect(await saveModal(wrapper)).toMatchObject({ minimumExtras: [], minimums: {} })
  })

  it("writes one stack value to every rule in a shared runtime group", async () => {
    const buff = {
      id: "shared-stack-runtime",
      name: { zhCN: "共享层数" },
      effects: [
        { id: "stack-dmg", type: "stacked", stat: "etherDmg", mode: "flat", valuePerStack: 8, maxStacks: 2, defaultStacks: 2, stackGroup: "shared", stackLabel: { zhCN: "共享层数" } },
        { id: "stack-sheer", type: "stacked", stat: "etherSheerDmg", mode: "flat", valuePerStack: 10, maxStacks: 2, defaultStacks: 2, stackGroup: "shared", stackLabel: { zhCN: "共享层数" } },
      ],
    }
    const wrapper = mountModal({
      optimizerConfig: {
        algorithm: "exact-super-bound",
        fourPieceBuffMode: "manual",
        fourPieceBuffRuntimeInputs: {},
        mainStatLimits: { "4": [], "5": [], "6": [] },
        minimums: {},
      },
      fourPieceRuntimeBuffs: [buff],
    })
    await openModal(wrapper)
    const stackInput = document.body.querySelector(".optimizer-runtime-layer input") as HTMLInputElement | null
    expect(stackInput).toBeTruthy()
    stackInput!.value = "1"
    stackInput!.dispatchEvent(new Event("input", { bubbles: true }))
    await nextTick()
    const saved = await saveModal(wrapper)
    expect(saved.fourPieceBuffRuntimeInputs["shared-stack-runtime"].effects).toMatchObject({
      "stack-dmg": { stacks: 1 },
      "stack-sheer": { stacks: 1 },
    })
  })

  it("writes independent per-rule coverage and migrates legacy parent runtime", async () => {
    const buff = {
      id: "independent-coverage-runtime",
      name: { zhCN: "独立覆盖率" },
      description: { zhCN: "命中敌人后获得伤害加成，持续 8 秒。" },
      effects: [
        { id: "covered-dmg", type: "fixed", stat: "dmgBonus", mode: "flat", value: 20, coverage: { default: 0.6, min: 0, max: 1, step: 0.1 } },
        { id: "fixed-crit", type: "fixed", stat: "critRate", mode: "flat", value: 10 },
      ],
    }
    const wrapper = mountModal({
      optimizerConfig: {
        algorithm: "exact-super-bound",
        fourPieceBuffMode: "manual",
        fourPieceBuffRuntimeInputs: { "independent-coverage-runtime": { coverage: 0.4 } },
        mainStatLimits: { "4": [], "5": [], "6": [] },
        minimums: {},
      },
      fourPieceRuntimeBuffs: [buff],
    })
    await openModal(wrapper)
    expect(document.body.textContent).not.toContain("命中敌人后获得伤害加成，持续 8 秒。")
    document.body.querySelector<HTMLButtonElement>(".secondary-action")!.click()
    await nextTick()
    expect(document.body.textContent).toContain("命中敌人后获得伤害加成，持续 8 秒。")
    expect(document.body.querySelector(".optimizer-effect-value")?.textContent).toBe("通用伤害加成 +20%")
    expect(document.body.textContent).not.toContain("通用伤害加成 +8%")
    expect(document.body.querySelector(".optimizer-rule-coverage-control")?.textContent).toContain("覆盖率")

    const enabledControls = wrapper.findAllComponents({ name: "Checkbox" })
    expect(enabledControls).toHaveLength(2)
    expect(enabledControls[0].text()).toMatch(/启用.*独立覆盖率.*通用伤害加成 \+20%/)
    expect(enabledControls[1].text()).toMatch(/启用.*独立覆盖率.*暴击率 \+10%/)
    expect(enabledControls.every(checkbox => checkbox.props("checked") === true)).toBe(true)

    const inputs = document.body.querySelectorAll(".optimizer-rule-coverage-control input")
    expect(inputs).toHaveLength(1)
    expect((inputs[0] as HTMLInputElement).value).toBe("40")
    ;(inputs[0] as HTMLInputElement).value = "30"
    inputs[0].dispatchEvent(new Event("input", { bubbles: true }))
    await nextTick()

    await enabledControls[0].vm.$emit("update:checked", false)
    await nextTick()
    expect((document.body.querySelector(".optimizer-rule-coverage-control input") as HTMLInputElement).disabled).toBe(true)

    const saved = await saveModal(wrapper)
    const runtime = saved.fourPieceBuffRuntimeInputs["independent-coverage-runtime"]
    expect(runtime.coverage).toBeUndefined()
    expect(runtime.effects["covered-dmg"]).toMatchObject({ enabled: false, coverage: 0.3 })
    expect(runtime.effects["fixed-crit"].enabled).toBe(true)
    expect(runtime.effects["fixed-crit"].coverage).toBeUndefined()

    await wrapper.setProps({ show: false, optimizerConfig: saved })
    await openModal(wrapper)
    const reopenedEnabledControls = wrapper.findAllComponents({ name: "Checkbox" })
    expect(reopenedEnabledControls.map(checkbox => checkbox.props("checked"))).toEqual([false, true])
    expect((document.body.querySelector(".optimizer-rule-coverage-control input") as HTMLInputElement).disabled).toBe(true)
  })
})
