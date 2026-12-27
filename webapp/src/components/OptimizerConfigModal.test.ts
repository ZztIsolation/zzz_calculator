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

  it("supports single-page priority objective editing, overlap warning, and recommendation restore for Robin", async () => {
    const robinAgent = {
      id: "robin",
      specialty: "defense",
      importantPanelStats: ["hp", "energyRegen", "critRate", "critDmg"],
      preferredDriveDiscs: {
        optimizationPriorities: [
          { type: "reach", stat: "hp", value: 26000 },
          { type: "maximize", stat: "energyRegen" },
          { type: "output" },
        ],
      },
    }
    const wrapper = mountModal({
      agent: robinAgent,
      optimizerConfig: {
        objectiveMode: "priority",
        objectiveModeSource: "preferred",
        optimizationPriorities: robinAgent.preferredDriveDiscs.optimizationPriorities,
        prioritiesSource: "preferred",
        mainStatLimits: { "4": ["hpPct"], "5": ["hpPct"], "6": ["energyRegen"] },
        minimums: { hp: 27000 },
        fourPieceBuffMode: "manual",
        fourPieceBuffRuntimeInputs: {},
      },
    })
    await openModal(wrapper)

    expect(document.body.querySelector('[data-testid="priority-preview"]')?.textContent)
      .toContain("生命 26,000 → 回能最高 → 伤害最高")
    expect(document.body.querySelector('[data-testid="minimum-priority-overlap-warning"]')?.textContent)
      .toContain("27000")

    // Move energyRegen up to #1 priority
    const row2Up = document.body.querySelector<HTMLButtonElement>('[data-testid="priority-row-1"] button[aria-label="上移第 2 项"]')
    expect(row2Up).toBeTruthy()
    row2Up!.click()
    await nextTick()
    expect(document.body.querySelector('[data-testid="priority-preview"]')?.textContent)
      .toContain("回能最高 → 生命 26,000 → 伤害最高")

    const saved = await saveModal(wrapper)
    expect(saved.objectiveMode).toBe("priority")
    expect(saved.prioritiesSource).toBe("manual")
    expect(saved.optimizationPriorities[0]).toEqual({ type: "maximize", stat: "energyRegen" })

    // Restore recommendation resets back to HP 26,000 -> ER max -> output
    document.body.querySelector<HTMLButtonElement>('[data-testid="modal-objective-restore"]')!.click()
    await nextTick()
    const restored = await saveModal(wrapper)
    expect(restored.prioritiesSource).toBe("preferred")
    expect(restored.optimizationPriorities[0]).toEqual({ type: "reach", stat: "hp", value: 26000 })
  })

  it("displays out-of-combat stat labels, resolves dynamic mechanismCap targets, and detaches on manual numeric edit", async () => {
    const yaojiayinAgent = {
      id: "yaojiayin",
      specialty: "support",
      importantPanelStats: ["atk", "energyRegen", "critRate", "critDmg"],
      coreSkill: {
        defaultLevel: "F",
        levels: ["A", "B", "C", "D", "E", "F"].map(level => ({ level, stats: [] })),
        corePassiveScaling: {
          levels: [
            { level: 1, andanteAtkRatioPct: 22 },
            { level: 2, andanteAtkRatioPct: 24 },
            { level: 3, andanteAtkRatioPct: 26 },
            { level: 4, andanteAtkRatioPct: 28 },
            { level: 5, andanteAtkRatioPct: 30 },
            { level: 6, andanteAtkRatioPct: 32 },
            { level: 7, andanteAtkRatioPct: 35 },
          ],
        },
      },
      combatBuffs: {
        sharedMechanisms: [
          {
            id: "core_andante_atk",
            name: { zhCN: "《如歌的行板》核心加攻" },
            effects: [{
              id: "core_andante_atk_flat",
              type: "formula",
              stat: "atkFlat",
              source: { kind: "outOfCombatStat", stat: "atk", unit: "storedValue", variable: "x" },
              formula: {
                expression: "clamp(x * rate / 100, 0, cap)",
                parameters: { rate: 22, cap: 1200 },
                parameterSources: { rate: { kind: "corePassiveScaling", field: "andanteAtkRatioPct" } },
              },
            }],
          },
          {
            id: "core_andante_c2",
            name: { zhCN: "影画二" },
            effects: [],
            buffModifiers: [{
              id: "c2_boost",
              operation: "addFormulaParameters",
              parameterDeltas: { rate: 19, cap: 400 },
              targetMechanismId: "core_andante_atk",
              targetEffectIds: ["core_andante_atk_flat"],
            }],
          },
        ],
        corePassive: { defaultChecked: true, mechanismRef: { mechanismId: "core_andante_atk" } },
        cinemaBuffs: [{ cinemaLevel: 2, mechanismRef: { mechanismId: "core_andante_c2" } }],
      },
      preferredDriveDiscs: {
        optimizationPriorities: [
          { type: "reach", stat: "atk", targetSource: { kind: "mechanismCap", mechanismId: "core_andante_atk" } },
          { type: "maximize", stat: "energyRegen" },
          { type: "output" },
        ],
      },
    }

    const wrapper = mountModal({
      agent: yaojiayinAgent,
      priorityContext: {
        agent: yaojiayinAgent,
        coreSkillLevel: "F",
        cinemaLevel: 2,
        activeBuffIds: ["agent:yaojiayin.corePassive", "agent:yaojiayin.cinema.2"],
      },
      optimizerConfig: {
        objectiveMode: "priority",
        objectiveModeSource: "preferred",
        optimizationPriorities: yaojiayinAgent.preferredDriveDiscs.optimizationPriorities,
        prioritiesSource: "preferred",
        mainStatLimits: { "4": ["atkPct"], "5": ["atkPct"], "6": ["atkPct", "energyRegen"] },
        minimums: { atk: 3000 },
        fourPieceBuffMode: "manual",
        fourPieceBuffRuntimeInputs: {},
      },
    })
    await openModal(wrapper)

    expect(document.body.querySelector('[data-testid="modal-objective-scope-note"]')?.textContent)
      .toContain("按局外面板比较，不计入局内增益")
    const statSelect = document.body.querySelector<HTMLSelectElement>('[data-testid="priority-row-0"] select')
    const optionTexts = [...(statSelect?.options ?? [])].map(o => o.textContent)
    expect(optionTexts).toContain("局外生命值")
    expect(optionTexts).toContain("局外攻击力")
    expect(optionTexts).toContain("局外能量自动回复")

    const numInput = document.body.querySelector<HTMLInputElement>('[data-testid="priority-row-0"] input[type="number"]')
    expect(numInput?.value).toBe("2963")
    expect(document.body.querySelector('[data-testid="priority-dynamic-tag"]')?.textContent).toBe("随机制")
    expect(document.body.querySelector('[data-testid="priority-preview"]')?.textContent)
      .toContain("攻击 2,963 → 回能最高 → 伤害最高")
    // Hard minimum 3000 >= resolved dynamic target 2963 triggers overlap warning
    expect(document.body.querySelector('[data-testid="minimum-priority-overlap-warning"]')?.textContent)
      .toContain("局外攻击力")

    // Manually editing value detaches targetSource into a fixed rule
    numInput!.value = "3200"
    numInput!.dispatchEvent(new Event("change"))
    await nextTick()
    expect(document.body.querySelector('[data-testid="priority-dynamic-tag"]')).toBeNull()
    const savedManual = await saveModal(wrapper)
    expect(savedManual.prioritiesSource).toBe("manual")
    expect(savedManual.optimizationPriorities[0]).toEqual({ type: "reach", stat: "atk", value: 3200 })

    // Restoring recommendation brings back dynamic targetSource
    document.body.querySelector<HTMLButtonElement>('[data-testid="modal-objective-restore"]')!.click()
    await nextTick()
    expect(document.body.querySelector('[data-testid="priority-dynamic-tag"]')?.textContent).toBe("随机制")
    const restored = await saveModal(wrapper)
    expect(restored.prioritiesSource).toBe("preferred")
    expect(restored.optimizationPriorities[0]).toEqual({
      type: "reach",
      stat: "atk",
      targetSource: { kind: "mechanismCap", mechanismId: "core_andante_atk" },
    })
  })

  it("keeps manual objectiveModeSource and prioritiesSource when saving without edits", async () => {
    const yaojiayinAgent = {
      id: "yaojiayin",
      specialty: "support",
      importantPanelStats: ["atk", "energyRegen", "critRate", "critDmg"],
      preferredDriveDiscs: {
        optimizationPriorities: [
          { type: "reach", stat: "atk", value: 3429 },
          { type: "maximize", stat: "energyRegen" },
          { type: "output" },
        ],
      },
    }
    const wrapper = mountModal({
      agent: yaojiayinAgent,
      optimizerConfig: {
        objectiveMode: "priority",
        objectiveModeSource: "manual",
        optimizationPriorities: [
          { type: "reach", stat: "atk", value: 2100 },
          { type: "maximize", stat: "energyRegen" },
          { type: "output" },
        ],
        prioritiesSource: "manual",
        mainStatLimits: { "4": [], "5": [], "6": [] },
        minimums: {},
        fourPieceBuffMode: "manual",
        fourPieceBuffRuntimeInputs: {},
      },
    })
    await openModal(wrapper)
    const saved = await saveModal(wrapper)
    expect(saved.objectiveMode).toBe("priority")
    expect(saved.objectiveModeSource).toBe("manual")
    expect(saved.prioritiesSource).toBe("manual")
    expect(saved.optimizationPriorities[0]).toEqual({ type: "reach", stat: "atk", value: 2100 })
  })

  it("blocks saving and displays an error when priority mode has no stat rules", async () => {
    const noRecAgent = {
      id: "miyabi",
      specialty: "anomaly",
      importantPanelStats: ["atk", "anomalyProficiency", "critRate", "critDmg"],
    }
    const wrapper = mountModal({
      agent: noRecAgent,
      initialObjectiveMode: "priority",
      optimizerConfig: {
        objectiveMode: "damage",
        objectiveModeSource: "preferred",
        optimizationPriorities: [],
        prioritiesSource: "preferred",
        mainStatLimits: { "4": [], "5": [], "6": [] },
        minimums: {},
        fourPieceBuffMode: "manual",
        fourPieceBuffRuntimeInputs: {},
      },
    })
    await openModal(wrapper)

    const errorBanner = document.body.querySelector('[data-testid="priority-empty-error"]')
    expect(errorBanner?.textContent).toContain("至少需要 1 条局外属性目标")
    const saveButton = Array.from(document.body.querySelectorAll("button"))
      .find(button => button.textContent?.trim() === "保存配置") as HTMLButtonElement | undefined
    expect(saveButton?.disabled).toBe(true)

    // Adding a rule clears the error and re-enables save
    document.body.querySelector<HTMLButtonElement>('[data-testid="priority-add-btn"]')!.click()
    await nextTick()
    expect(document.body.querySelector('[data-testid="priority-empty-error"]')).toBeNull()
    expect(saveButton?.disabled).toBe(false)

    // Removing the last rule brings back the error and disables save again
    document.body.querySelector<HTMLButtonElement>('[data-testid="priority-row-0"] button[aria-label="删除第 1 项"]')!.click()
    await nextTick()
    expect(document.body.querySelector('[data-testid="priority-empty-error"]')).toBeTruthy()
    expect(saveButton?.disabled).toBe(true)
  })

  it("keeps dynamic mechanismCap source and restores display value when clearing input and blurring", async () => {
    const yaojiayinAgent = {
      id: "yaojiayin",
      specialty: "support",
      importantPanelStats: ["atk", "energyRegen", "critRate", "critDmg"],
      coreSkill: {
        defaultLevel: "F",
        levels: ["A", "B", "C", "D", "E", "F"].map(level => ({ level, stats: [] })),
        corePassiveScaling: {
          levels: [
            { level: 1, andanteAtkRatioPct: 22 },
            { level: 2, andanteAtkRatioPct: 24 },
            { level: 3, andanteAtkRatioPct: 26 },
            { level: 4, andanteAtkRatioPct: 28 },
            { level: 5, andanteAtkRatioPct: 30 },
            { level: 6, andanteAtkRatioPct: 32 },
            { level: 7, andanteAtkRatioPct: 35 },
          ],
        },
      },
      combatBuffs: {
        sharedMechanisms: [{
          id: "core_andante_atk",
          name: { zhCN: "《如歌的行板》核心加攻" },
          effects: [{
            id: "core_andante_atk_flat",
            type: "formula",
            stat: "atkFlat",
            source: { kind: "outOfCombatStat", stat: "atk", unit: "storedValue", variable: "x" },
            formula: {
              expression: "clamp(x * rate / 100, 0, cap)",
              parameters: { rate: 22, cap: 1200 },
              parameterSources: { rate: { kind: "corePassiveScaling", field: "andanteAtkRatioPct" } },
            },
          }],
        }],
        corePassive: { defaultChecked: true, mechanismRef: { mechanismId: "core_andante_atk" } },
      },
      preferredDriveDiscs: {
        optimizationPriorities: [
          { type: "reach", stat: "atk", targetSource: { kind: "mechanismCap", mechanismId: "core_andante_atk" } },
          { type: "maximize", stat: "energyRegen" },
          { type: "output" },
        ],
      },
    }
    const wrapper = mountModal({
      agent: yaojiayinAgent,
      priorityContext: {
        agent: yaojiayinAgent,
        coreSkillLevel: "F",
        cinemaLevel: 0,
        activeBuffIds: ["agent:yaojiayin.corePassive"],
      },
      optimizerConfig: {
        objectiveMode: "priority",
        objectiveModeSource: "preferred",
        optimizationPriorities: yaojiayinAgent.preferredDriveDiscs.optimizationPriorities,
        prioritiesSource: "preferred",
        mainStatLimits: { "4": [], "5": [], "6": [] },
        minimums: {},
        fourPieceBuffMode: "manual",
        fourPieceBuffRuntimeInputs: {},
      },
    })
    await openModal(wrapper)

    document.body.querySelector<HTMLButtonElement>(".reset-action")!.click()
    await nextTick()
    const numInput = document.body.querySelector<HTMLInputElement>('[data-testid="priority-row-0"] input[type="number"]')!
    expect(numInput.value).toBe("3429")
    expect(document.body.querySelector('[data-testid="priority-dynamic-tag"]')?.textContent).toBe("随机制")

    numInput.value = ""
    numInput.dispatchEvent(new Event("change"))
    await nextTick()

    expect(numInput.value).toBe("3429")
    expect(document.body.querySelector('[data-testid="priority-dynamic-tag"]')?.textContent).toBe("随机制")
    const saved = await saveModal(wrapper)
    expect(saved.optimizationPriorities[0]).toEqual({
      type: "reach",
      stat: "atk",
      targetSource: { kind: "mechanismCap", mechanismId: "core_andante_atk" },
    })
  })

  it("blocks saving and displays unresolved error when a dynamic mechanismCap reference is stale", async () => {
    const staleAgent = {
      id: "yaojiayin",
      specialty: "support",
      importantPanelStats: ["atk", "energyRegen"],
      combatBuffs: {
        sharedMechanisms: [{
          id: "core_andante_atk",
          name: { zhCN: "《如歌的行板》核心加攻" },
          effects: [{
            id: "real_effect",
            type: "formula",
            stat: "atkFlat",
            source: { kind: "outOfCombatStat", stat: "atk", unit: "storedValue", variable: "x" },
            formula: { expression: "clamp(x * 0.35, 0, 1200)", parameters: {} },
          }],
        }],
      },
    }
    const wrapper = mountModal({
      agent: staleAgent,
      optimizerConfig: {
        objectiveMode: "priority",
        objectiveModeSource: "manual",
        optimizationPriorities: [
          { type: "reach", stat: "atk", targetSource: { kind: "mechanismCap", mechanismId: "core_andante_atk", effectId: "stale_id" } },
          { type: "output" },
        ],
        prioritiesSource: "manual",
        mainStatLimits: { "4": [], "5": [], "6": [] },
        minimums: {},
        fourPieceBuffMode: "manual",
        fourPieceBuffRuntimeInputs: {},
      },
    })
    await openModal(wrapper)

    expect(document.body.querySelector('[data-testid="priority-unresolved-tag"]')?.textContent).toBe("机制已失效")
    expect(document.body.querySelector('[data-testid="priority-unresolved-error"]')?.textContent)
      .toContain("存在已失效的动态机制目标")
    const saveButton = Array.from(document.body.querySelectorAll("button"))
      .find(button => button.textContent?.trim() === "保存配置") as HTMLButtonElement | undefined
    expect(saveButton?.disabled).toBe(true)
    saveButton?.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await nextTick()
    expect(wrapper.emitted("save")).toBeUndefined()
  })

  it("preserves unknown deleted_mech reference in draft, blocks priority save, and lets user switch to damage", async () => {
    const yaojiayinAgent = {
      id: "yaojiayin",
      specialty: "support",
      importantPanelStats: ["atk", "energyRegen"],
      combatBuffs: {
        sharedMechanisms: [{
          id: "core_andante_atk",
          name: { zhCN: "《如歌的行板》核心加攻" },
          effects: [{
            id: "core_andante_atk_flat",
            type: "formula",
            stat: "atkFlat",
            source: { kind: "outOfCombatStat", stat: "atk", unit: "storedValue", variable: "x" },
            formula: { expression: "clamp(x * 0.35, 0, 1200)", parameters: {} },
          }],
        }],
      },
    }
    const wrapper = mountModal({
      agent: yaojiayinAgent,
      optimizerConfig: {
        objectiveMode: "priority",
        objectiveModeSource: "manual",
        optimizationPriorities: [
          { type: "reach", stat: "atk", targetSource: { kind: "mechanismCap", mechanismId: "deleted_mech" } },
          { type: "maximize", stat: "energyRegen" },
          { type: "output" },
        ],
        prioritiesSource: "manual",
        mainStatLimits: { "4": [], "5": [], "6": [] },
        minimums: {},
        fourPieceBuffMode: "manual",
        fourPieceBuffRuntimeInputs: {},
      },
    })
    await openModal(wrapper)

    expect(document.body.querySelectorAll('[data-testid^="priority-row-"]')).toHaveLength(2)
    expect(document.body.querySelector('[data-testid="priority-unresolved-tag"]')?.textContent).toBe("机制已失效")
    expect(document.body.querySelector('[data-testid="priority-unresolved-error"]')?.textContent)
      .toContain("存在已失效的动态机制目标")
    const saveButton = Array.from(document.body.querySelectorAll("button"))
      .find(button => button.textContent?.trim() === "保存配置") as HTMLButtonElement | undefined
    expect(saveButton?.disabled).toBe(true)

    // Switching explicitly to damage mode unlocks saving cleanly
    document.body.querySelector<HTMLButtonElement>('[data-testid="modal-objective-mode-damage"]')!.click()
    await nextTick()
    expect(saveButton?.disabled).toBe(false)
    const saved = await saveModal(wrapper)
    expect(saved.objectiveMode).toBe("damage")
  })
})
