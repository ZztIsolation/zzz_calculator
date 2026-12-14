import { DOMWrapper, flushPromises, mount } from "@vue/test-utils"
import { afterEach, describe, expect, it, vi } from "vitest"
import { nextTick } from "vue"
import { NInputNumber } from "naive-ui"
import CalculationConfigModal from "@/components/CalculationConfigModal.vue"
import LuminescenceEventEditor from "@/components/LuminescenceEventEditor.vue"
import agentsData from "../../../data/agents.json"
import agentSkillsData from "../../../data/agent_skills.json"
import anomalyEffectsData from "../../../data/anomaly_effects.json"

const miyabi = (agentsData as any).agents.find((agent: any) => agent.id === "hoshimi_miyabi")
const miyabiSkillCatalog = (agentSkillsData as any).agentSkills.find((skill: any) => skill.id === "hoshimi_miyabi")
const anomalyEffects = (anomalyEffectsData as any).effects.filter((effect: any) => effect.settlementType === "attribute")
const turbulenceEffects = (anomalyEffectsData as any).effects.filter((effect: any) => effect.settlementType === "turbulence")
const disorderEffects = (anomalyEffectsData as any).effects.filter((effect: any) => effect.settlementType === "disorder")
const yixuan = (agentsData as any).agents.find((agent: any) => agent.id === "yixuan")
const yixuanSkillCatalog = (agentSkillsData as any).agentSkills.find((skill: any) => skill.id === "yixuan")
const alice = (agentsData as any).agents.find((agent: any) => agent.id === "alice_thymefield")
const aria = (agentsData as any).agents.find((agent: any) => agent.id === "aria")
const vivian = (agentsData as any).agents.find((agent: any) => agent.id === "vivian")
const velina = (agentsData as any).agents.find((agent: any) => agent.id === "velina")
const dan = (agentsData as any).agents.find((agent: any) => agent.id === "remielle_dan")
const claret = (agentsData as any).agents.find((agent: any) => agent.id === "claret")
const claretSkillCatalog = (agentSkillsData as any).agentSkills.find((skill: any) => skill.id === "claret")
const soldier11 = (agentsData as any).agents.find((agent: any) => agent.id === "soldier_11")
const soldier11SkillCatalog = (agentSkillsData as any).agentSkills.find((skill: any) => skill.id === "soldier_11")

const miyabiWithSkillGroups = {
  ...JSON.parse(JSON.stringify(miyabi)),
  skillGroups: [
    {
      id: "loop",
      name: { zhCN: "一变" },
      defaultCount: 10,
      minCount: 0,
      step: 1,
      events: [
        {
          id: "charge",
          kind: "direct",
          count: 2,
          critMode: "expected",
          skillRef: {
            agentSkillId: "hoshimi_miyabi",
            categoryId: "basic",
            moveId: "frost_moon",
            rowId: "charge_3",
          },
        },
      ],
    },
    {
      id: "ultimate",
      name: { zhCN: "一大" },
      defaultCount: 2,
      minCount: 0,
      step: 1,
      events: [
        {
          id: "ult",
          kind: "direct",
          count: 1,
          critMode: "expected",
          skillRef: {
            agentSkillId: "hoshimi_miyabi",
            categoryId: "chain",
            moveId: "ultimate_lingering_snow",
            rowId: "damage",
          },
        },
      ],
    },
  ],
  defaultCalculationConfig: {
    ...JSON.parse(JSON.stringify(miyabi.defaultCalculationConfig)),
    selectedEventId: "loop-ref",
    events: [
      {
        id: "loop-ref",
        kind: "skillGroup",
        skillGroupId: "loop",
        count: 10,
      },
      {
        id: "ultimate-ref",
        kind: "skillGroup",
        skillGroupId: "ultimate",
        count: 2,
      },
    ],
  },
}

const miyabiWithOnlySkillGroups = {
  ...JSON.parse(JSON.stringify(miyabiWithSkillGroups)),
  defaultCalculationConfig: {
    ...JSON.parse(JSON.stringify(miyabiWithSkillGroups.defaultCalculationConfig)),
    selectedEventId: null,
    events: [],
  },
}

const naiveStubs = {
  NButton: {
    props: ["disabled"],
    emits: ["click"],
    template: "<button :disabled=\"disabled\" @click=\"$emit('click', $event)\"><slot /></button>",
  },
  NInputNumber: {
    props: ["value", "disabled", "step", "max", "precision"],
    emits: ["update:value"],
    template: "<input type=\"number\" :value=\"value\" :disabled=\"disabled\" :step=\"step\" :max=\"max\" :data-precision=\"precision\" @input=\"$emit('update:value', Number($event.target.value))\">",
  },
  NModal: {
    props: ["show"],
    emits: ["update:show"],
    template: "<div v-if=\"show\" role=\"dialog\"><slot /><slot name=\"footer\" /></div>",
  },
  NRadioGroup: {
    name: "RadioGroup",
    inheritAttrs: false,
    props: ["value", "disabled"],
    template: "<div v-bind=\"$attrs\" role=\"radiogroup\"><slot /></div>",
  },
  NRadioButton: {
    name: "RadioButton",
    inheritAttrs: false,
    props: ["value", "label", "disabled"],
    emits: ["click"],
    template: "<button v-bind=\"$attrs\" type=\"button\" role=\"radio\" :disabled=\"disabled\" @click=\"$emit('click', $event)\">{{ label }}<slot /></button>",
  },
  NSelect: {
    props: ["value", "options", "disabled"],
    emits: ["update:value"],
    template: `
      <select :value="value" :disabled="disabled" @change="$emit('update:value', $event.target.value)">
        <option v-for="option in options" :key="option.value" :value="option.value">{{ option.label }}</option>
      </select>
    `,
  },
  NSwitch: {
    name: "Switch",
    inheritAttrs: false,
    props: ["value", "disabled"],
    emits: ["update:value"],
    template: "<button v-bind=\"$attrs\" type=\"button\" role=\"switch\" :aria-checked=\"value\" :disabled=\"disabled\" @click=\"$emit('update:value', !value)\"><slot v-if=\"value\" name=\"checked\" /><slot v-else name=\"unchecked\" /></button>",
  },
  NTag: {
    template: "<span><slot /></span>",
  },
  SkillPickerModal: {
    template: "<div />",
  },
}

let wrappers: Array<ReturnType<typeof mount>> = []

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value))
}

function mountModal(overrides: { agent?: any, damageConfig?: any, meta?: any, skillCatalog?: any, cinemaLevel?: number, potentialLevel?: number, combatEffects?: any[], releaseContext?: any, sourceSnapshotProvider?: (agentId: string) => any, targetConfig?: any, damageElement?: string, saveHandler?: (payload: { damageConfig: any, targetConfig?: any }) => Promise<void> | void } = {}) {
  const agent = overrides.agent ?? miyabi
  const skillCatalog = overrides.skillCatalog
    ?? (agentSkillsData as any).agentSkills.find((skill: any) => skill.id === agent?.id)
    ?? miyabiSkillCatalog
  const wrapper = mount(CalculationConfigModal, {
    attachTo: document.body,
    props: {
      show: false,
      agent,
      damageConfig: overrides.damageConfig ?? {
        ...agent.defaultCalculationConfig,
        mode: "adminDefault",
      },
      meta: {
        anomalyEffects,
        turbulenceEffects,
        disorderEffects,
        agents: (agentsData as any).agents,
        agentSkills: [skillCatalog],
        ...(overrides.meta ?? {}),
      },
      skillCatalog,
      skillLevels: { basic: 12, dodge: 12, assist: 12, special: 12, chain: 12, core_skill: "F" },
      cinemaLevel: overrides.cinemaLevel ?? 0,
      potentialLevel: overrides.potentialLevel ?? 0,
      combatEffects: overrides.combatEffects ?? [],
      releaseContext: overrides.releaseContext,
      sourceSnapshotProvider: overrides.sourceSnapshotProvider,
      targetConfig: overrides.targetConfig,
      damageElement: overrides.damageElement,
      saveHandler: overrides.saveHandler,
    },
    global: {
      stubs: naiveStubs,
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

function selectComponentWithOption(wrapper: ReturnType<typeof mount>, value: string) {
  return wrapper.findAllComponents({ name: "Select" })
    .find(select => ((select.props("options") as Array<{ value: string }> | undefined) ?? [])
      .some(option => option.value === value))
}

function selectLabelsWithOption(wrapper: ReturnType<typeof mount>, value: string) {
  const select = selectComponentWithOption(wrapper, value)
  return ((select?.props("options") as Array<{ label: string }> | undefined) ?? [])
    .map(option => option.label)
}

function readonlyDetailText() {
  return Array.from(document.body.querySelectorAll(".calculation-readonly-value"))
    .map(element => element.textContent?.trim())
    .filter(Boolean)
}

afterEach(() => {
  for (const wrapper of wrappers) {
    wrapper.unmount()
  }
  wrappers = []
  document.body.innerHTML = ""
})

describe("CalculationConfigModal", () => {
  it.each(["attribute", "turbulence", "release"])("keeps %s CRIT preference through temporary Buff loss, copying and reopening", async settlementType => {
    const effectId = settlementType === "release" ? "corruption" : "assault"
    const event = settlementType === "release"
      ? { ...clone(aria.defaultCalculationConfig.events[0]), id: "crit-event", critMode: "expected" }
      : { id: "crit-event", kind: "anomaly", settlementType, anomalyEffect: effectId, count: 1, stunned: true, critMode: "expected", elapsedSeconds: 0 }
    const combatEffects = [{ resolvedDamageModifiers: [
      { kind: "anomalyCritRate", value: 0.72, appliesTo: { settlementTypes: [settlementType], anomalyEffects: [effectId] } },
      { kind: "anomalyCritDmg", value: 0.5, appliesTo: { settlementTypes: [settlementType], anomalyEffects: [effectId] } },
    ] }]
    const wrapper = mountModal({ agent: settlementType === "release" ? aria : alice, combatEffects,
      damageConfig: { mode: "custom", selectedEventId: event.id, events: [event] } })
    await openModal(wrapper)
    selectComponentWithOption(wrapper, "crit")!.vm.$emit("update:value", "crit")
    await nextTick()
    await wrapper.setProps({ combatEffects: [] })
    expect(selectComponentWithOption(wrapper, "crit")).toBeUndefined()
    const dormant = await saveModal(wrapper)
    expect(dormant.events[0].critMode).toBe("crit")
    await wrapper.setProps({ show: false, damageConfig: dormant })
    await openModal(wrapper)
    await wrapper.setProps({ combatEffects })
    expect(selectComponentWithOption(wrapper, "crit")!.props("value")).toBe("crit")
    const copy = modalDom().get('[aria-label="复制目标事件"]')
    await copy.trigger('click')
    const copied = await saveModal(wrapper)
    expect(copied.events).toHaveLength(2)
    expect(copied.events.every((item: any) => item.critMode === "crit")).toBe(true)
  })

  it("does not enable anomaly CRIT from damage alone, a mismatched target or panel CRIT", async () => {
    const wrapper = mountModal({ agent: alice,
      damageConfig: { mode: "custom", events: [{ id: "a", kind: "anomaly", settlementType: "attribute", anomalyEffect: "assault", critMode: "crit" }] },
      releaseContext: { inCombatPanel: { critRate: 1, critDmg: 3 } },
      combatEffects: [{ resolvedDamageModifiers: [
        { kind: "anomalyCritDmg", value: 0.5 },
        { kind: "anomalyCritRate", value: 1, appliesTo: { anomalyEffects: ["shock"] } },
      ] }],
    })
    await openModal(wrapper)
    expect(selectComponentWithOption(wrapper, "crit")).toBeUndefined()
  })

  const modalDom = () => new DOMWrapper(document.body)
  const turbulenceSelect = (wrapper: ReturnType<typeof mount>) => selectComponentWithOption(wrapper, "frost_frozen")!
  const turbulenceTime = (wrapper: ReturnType<typeof mount>) => wrapper.findAllComponents(NInputNumber)
    .find(input => input.attributes("aria-label") === "乱流已流逝时间")!
  const turbulenceCases = [
    ["physical", "assault", "强击"], ["ice", "shatter", "碎冰"],
    ["fire", "burn", "灼烧"], ["electric", "shock", "感电"],
    ["ether", "corruption", "侵蚀"], ["frost", "frost_frozen", "烈霜（星见雅）"],
  ]

  it.each(turbulenceCases)("selects and names %s turbulence on switching and adding", async (attribute, expected, label) => {
    const agent = (agentsData as any).agents.find((item: any) => item.attribute === attribute)
    const wrapper = mountModal({ agent, damageConfig: {
      mode: "custom", selectedEventId: "source",
      events: [{ id: "source", kind: "anomaly", settlementType: "attribute", anomalyEffect: attribute === "frost" ? "shatter" : "assault", anomalyVariant: "normal", count: 1 }],
    } })
    await openModal(wrapper)
    await wrapper.findAllComponents({ name: "RadioButton" }).find(button => button.props("value") === "turbulence")!.vm.$emit("click")
    await nextTick()
    expect(turbulenceSelect(wrapper).props("value")).toBe(expected)
    expect(modalDom().get('[data-layout-field="turbulence-source"]').text()).toContain("原异常")
    expect((turbulenceSelect(wrapper).props("options") as any[]).map(option => option.label)).toEqual(turbulenceCases.map(row => row[2]))
    expect(modalDom().get(".calculation-editor-panel h3.panel-title").text()).toBe(`乱流 · ${label}`)
    const saved = await saveModal(wrapper)
    expect(saved.events[0]).toMatchObject({ settlementType: "turbulence", anomalyEffect: expected, elapsedSeconds: 0 })
    expect(saved.events[0]).not.toHaveProperty("anomalyVariant")
    await modalDom().findAll("button").find(button => button.text() === "添加乱流事件")!.trigger("click")
    expect((await saveModal(wrapper)).events[1]).toMatchObject({ anomalyEffect: expected, elapsedSeconds: 0 })
  })

  it("retains manual turbulence choices and custom labels through repeat clicks, copies and reopening", async () => {
    const wrapper = mountModal({ agent: vivian, damageConfig: {
      mode: "custom", selectedEventId: "source",
      events: [{ id: "source", kind: "anomaly", settlementType: "turbulence", anomalyEffect: "corruption", elapsedSeconds: 0.5, label: "自定义异常测试", count: 1 }],
    } })
    await openModal(wrapper)
    turbulenceSelect(wrapper).vm.$emit("update:value", "shock")
    await nextTick()
    await wrapper.findAllComponents({ name: "RadioButton" }).find(button => button.props("value") === "turbulence")!.vm.$emit("click")
    await nextTick()
    await modalDom().get('[aria-label="复制目标事件"]').trigger("click")
    const saved = await saveModal(wrapper)
    expect(saved.events).toHaveLength(2)
    for (const event of saved.events) expect(event).toMatchObject({ anomalyEffect: "shock", elapsedSeconds: 1, label: "自定义异常测试" })
    await wrapper.setProps({ show: false, damageConfig: saved })
    await openModal(wrapper)
    expect(turbulenceSelect(wrapper).props("value")).toBe("shock")
    expect(modalDom().get(".calculation-editor-panel h3.panel-title").text()).toBe("乱流 · 自定义异常测试")
  })

  it.each(["", "not-an-effect"])("repairs an invalid turbulence source (%s) in the draft", async anomalyEffect => {
    const config = { mode: "anomaly", selectedEventId: "source", events: [{ id: "source", kind: "anomaly", settlementType: "turbulence", anomalyEffect, elapsedSeconds: 0.6, count: 1 }] }
    const wrapper = mountModal({ agent: vivian, damageConfig: config })
    await openModal(wrapper)
    expect(turbulenceSelect(wrapper).props("value")).toBe("corruption")
    expect((await saveModal(wrapper)).events[0]).toMatchObject({ anomalyEffect: "corruption", elapsedSeconds: 0.5 })
    expect(config.events[0].anomalyEffect).toBe(anomalyEffect)
  })

  it("uses the new turbulence source's interval and independent multiplier", async () => {
    const wrapper = mountModal({ agent: vivian, damageConfig: {
      mode: "anomaly", selectedEventId: "source",
      events: [{ id: "source", kind: "anomaly", settlementType: "attribute", anomalyEffect: "assault", elapsedSeconds: 0.6, count: 1 }],
    } })
    await openModal(wrapper)
    await wrapper.findAllComponents({ name: "RadioButton" }).find(button => button.props("value") === "turbulence")!.vm.$emit("click")
    await nextTick()
    expect(turbulenceTime(wrapper).props("value")).toBe(0.5)
    expect(turbulenceTime(wrapper).props("step")).toBe(0.5)
    expect(modalDom().get('[data-layout-field="turbulence-multiplier"]').text()).toContain("1,837.5%")
    turbulenceSelect(wrapper).vm.$emit("update:value", "shock")
    await nextTick()
    expect(turbulenceTime(wrapper).props("value")).toBe(1)
    expect(modalDom().get('[data-layout-field="turbulence-multiplier"]').text()).toContain("1,775%")
  })

  it("uses custom turbulence intervals and matching input precision", async () => {
    const customQuarter = {
      id: "custom-quarter-turbulence",
      settlementType: "turbulence",
      label: { zhCN: "自定义四分之一秒乱流" },
      element: "fire",
      fixedMultiplier: 9,
      tickMultiplier: 0.5,
      tickIntervalSeconds: 0.25,
      defaultDurationSeconds: 10,
    }
    const customTwoSeconds = {
      ...customQuarter,
      id: "custom-two-second-turbulence",
      tickIntervalSeconds: 2,
    }
    const wrapper = mountModal({
      agent: vivian,
      meta: { turbulenceEffects: [...turbulenceEffects, customQuarter, customTwoSeconds] },
      damageConfig: {
        mode: "anomaly", selectedEventId: "source",
        events: [{ id: "source", kind: "anomaly", settlementType: "turbulence", anomalyEffect: customQuarter.id, elapsedSeconds: 0, count: 1 }],
      },
    })
    await openModal(wrapper)
    expect(turbulenceTime(wrapper).props("step")).toBe(0.25)
    expect(turbulenceTime(wrapper).props("precision")).toBe(2)
    turbulenceTime(wrapper).vm.$emit("update:value", 0.37)
    await nextTick()
    expect((await saveModal(wrapper)).events[0].elapsedSeconds).toBe(0.25)

    await wrapper.setProps({ show: false })
    await wrapper.setProps({
      show: true,
      damageConfig: {
        mode: "anomaly", selectedEventId: "source",
        events: [{ id: "source", kind: "anomaly", settlementType: "turbulence", anomalyEffect: customTwoSeconds.id, elapsedSeconds: 0, count: 1 }],
      },
    })
    await nextTick()
    expect(turbulenceTime(wrapper).props("step")).toBe(2)
    expect(turbulenceTime(wrapper).props("precision")).toBe(0)
    turbulenceTime(wrapper).vm.$emit("update:value", 3.1)
    await nextTick()
    expect((await saveModal(wrapper)).events[0].elapsedSeconds).toBe(4)
  })

  it.each([{ effects: [] }, { effects: turbulenceEffects.filter((effect: any) => effect.id !== "corruption") }])("blocks saving unavailable turbulence data without choosing the first physical option", async ({ effects }) => {
    const wrapper = mountModal({ agent: vivian, meta: { turbulenceEffects: effects }, damageConfig: {
      mode: "anomaly", selectedEventId: "source",
      events: [{ id: "source", kind: "anomaly", settlementType: "turbulence", anomalyEffect: "", elapsedSeconds: 0, count: 1 }],
    } })
    await openModal(wrapper)
    const selected = wrapper.findAllComponents({ name: "Select" }).find(select => select.attributes("aria-label") === "乱流原异常")!
    expect(selected.props("value")).toBe("corruption")
    expect(modalDom().get('[role="alert"]').text()).toContain("乱流原异常")
    expect(modalDom().findAll("button").find(button => button.text() === "保存配置")!.attributes("disabled")).toBeDefined()
    await saveModal(wrapper)
    expect(wrapper.emitted("save")).toBeUndefined()
  })

  it("uses Velina releaseSource and removes generalized source fields from saved events", async () => {
    const wrapper = mountModal({
      agent: velina,
      damageConfig: {
        mode: "custom",
        selectedEventId: "velina-release",
        events: [{
          id: "velina-release",
          kind: "anomaly",
          settlementType: "release",
          anomalyEffect: "wind_corrosion",
          triggerActorRef: { agentId: "velina", profileId: "micro_vortex" },
          anomalySource: { actorRef: { agentId: "velina" } },
          count: 1,
        }],
      },
      releaseContext: {
        inCombatPanel: { anomalyMastery: 200, anomalyProficiency: 100 },
        outOfCombatPanel: { anomalyMastery: 200, anomalyProficiency: 100 },
        coreSkillLevel: "F",
      },
    })
    await openModal(wrapper)

    expect(document.body.querySelector('[data-layout-field="velina-release-source"]')?.textContent).toContain("异放来源")
    expect(document.body.querySelector('[data-layout-field="release-trigger"]')).toBeNull()
    expect(document.body.querySelector('[data-layout-field="release-source"]')).toBeNull()
    expect(document.body.querySelector('[aria-label="异放原异常"]')).toBeNull()
    const sourceSelect = selectComponentWithOption(wrapper, "broad_vortex")
    expect(sourceSelect).toBeTruthy()
    await sourceSelect!.vm.$emit("update:value", "ultimate_wind")
    await nextTick()

    const saved = await saveModal(wrapper)
    expect(saved.events[0]).toMatchObject({ settlementType: "release", anomalyEffect: "wind_corrosion", releaseSource: "ultimate_wind" })
    expect(saved.events[0].triggerActorRef).toBeUndefined()
    expect(saved.events[0].anomalySource).toBeUndefined()
  })

  it("only shows the wind panel notice for anomaly and custom modes", async () => {
    const wrapper = mountModal({
      agent: velina,
      damageConfig: {
        mode: "single",
        selectedEventId: "direct-1",
        events: [{ id: "direct-1", kind: "direct", skillMultiplier: 100, count: 1 }],
      },
    })
    await openModal(wrapper)
    expect(document.body.querySelector('[data-testid="velina-turbulence-note"]')).toBeNull()
    const modeSelect = selectComponentWithOption(wrapper, "custom")
    await modeSelect!.vm.$emit("update:value", "custom")
    await nextTick()
    expect(document.body.querySelector('[data-testid="velina-turbulence-note"]')).not.toBeNull()
    await modeSelect!.vm.$emit("update:value", "anomaly")
    await nextTick()
    expect(document.body.querySelector('[data-testid="velina-turbulence-note"]')).not.toBeNull()
  })

  it("keeps the wind turbulence notice off wind attack agents", async () => {
    const severian = (agentsData as any).agents.find((agent: any) => agent.id === "severian_lowell")
    const wrapper = mountModal({
      agent: severian,
      damageConfig: { ...clone(severian.defaultCalculationConfig), mode: "custom" },
    })
    await openModal(wrapper)

    expect(document.body.querySelector('[data-testid="velina-turbulence-note"]')).toBeNull()
    expect(document.body.textContent).not.toContain("乱流")
  })

  it("restores the saved configuration after cancelling draft changes", async () => {
    const wrapper = mountModal()
    await openModal(wrapper)
    const modeSelect = selectComponentWithOption(wrapper, "custom")
    await modeSelect!.vm.$emit("update:value", "custom")
    await nextTick()

    const cancelButton = Array.from(document.body.querySelectorAll("button"))
      .find(button => button.textContent?.trim() === "取消")
    cancelButton?.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await nextTick()
    expect(wrapper.emitted("save")).toBeUndefined()

    await wrapper.setProps({ show: false })
    await openModal(wrapper)
    expect((await saveModal(wrapper)).mode).toBe("adminDefault")
  })

  it("locks event structure while keeping right-side skill selection editable for single-skill objectives", async () => {
    const wrapper = mountModal({
      damageConfig: {
        mode: "single",
        selectedEventId: "direct-1",
        events: [{ id: "direct-1", kind: "direct", skillMultiplier: 100, count: 1 }],
      },
    })

    await openModal(wrapper)

    const modeOptions = selectLabelsWithOption(wrapper, "custom")
    expect(modeOptions).toContain("最大化单个技能伤害")
    expect(modeOptions).not.toContain("最大化贯穿伤害")
    const addButtons = Array.from(document.body.querySelectorAll(".toolbar button"))
      .map(button => button.textContent?.trim())
      .filter(text => ["添加技能", "添加贯穿", "添加异常事件", "添加技能组", "紊乱"].includes(text ?? ""))
    expect(addButtons).toEqual([])
    expect(document.body.querySelector(".calculation-event-inline-actions")).toBeNull()

    const moveSelect = selectComponentWithOption(wrapper, "windflower_frost")
    expect(moveSelect).toBeTruthy()
    expect(moveSelect?.props("disabled")).not.toBe(true)
    const moveOptions = (moveSelect?.props("options") as Array<{ value: string }> | undefined) ?? []
    const nextMoveId = moveOptions.find(option => option.value !== moveSelect?.props("value"))?.value
    expect(nextMoveId).toBeTruthy()
    await moveSelect!.vm.$emit("update:value", nextMoveId)
    await nextTick()
    expect(document.body.querySelector(".calculation-readonly-tag")).toBeNull()

    const stunSwitch = wrapper.findComponent('[data-testid="event-stunned-switch"]')
    expect(stunSwitch.exists()).toBe(true)
    await stunSwitch.vm.$emit("update:value", false)
    await nextTick()
    expect(document.body.textContent).toContain("未失衡")

    const saved = await saveModal(wrapper)
    expect(saved.mode).toBe("single")
    expect(saved.events).toHaveLength(1)
    expect(saved.events[0].skillRef.moveId).toBe(nextMoveId)
    expect(saved.events[0].stunned).toBe(false)
  })

  it("locks event structure while keeping right-side skill selection editable for sheer objectives", async () => {
    const wrapper = mountModal({
      agent: yixuan,
      skillCatalog: yixuanSkillCatalog,
      damageConfig: {
        mode: "sheer",
        selectedEventId: "sheer-1",
        events: [{ id: "sheer-1", kind: "sheer", skillMultiplier: 100, count: 1 }],
      },
    })

    await openModal(wrapper)

    const modeOptions = selectLabelsWithOption(wrapper, "custom")
    expect(modeOptions).not.toContain("最大化单个技能伤害")
    expect(modeOptions).toContain("最大化贯穿伤害")
    const addButtons = Array.from(document.body.querySelectorAll(".toolbar button"))
      .map(button => button.textContent?.trim())
      .filter(text => ["添加技能", "添加贯穿", "添加异常事件", "添加技能组", "紊乱"].includes(text ?? ""))
    expect(addButtons).toEqual([])
    expect(document.body.querySelector(".calculation-event-inline-actions")).toBeNull()

    const listTitle = document.body.querySelector(".calculation-event-copy strong")?.textContent ?? ""
    const detailTitle = document.body.querySelectorAll(".panel-title")[1]?.textContent ?? ""
    expect(listTitle).not.toContain("贯穿 ·")
    expect(detailTitle).toContain("贯穿 ·")

    const moveSelect = selectComponentWithOption(wrapper, "ink_shadow_condensing_cloud")
    expect(moveSelect).toBeTruthy()
    expect(moveSelect?.props("disabled")).not.toBe(true)
    const moveOptions = (moveSelect?.props("options") as Array<{ value: string }> | undefined) ?? []
    const nextMoveId = moveOptions.find(option => option.value !== moveSelect?.props("value"))?.value
    expect(nextMoveId).toBeTruthy()
    await moveSelect!.vm.$emit("update:value", nextMoveId)
    await nextTick()

    const saved = await saveModal(wrapper)
    expect(saved.mode).toBe("sheer")
    expect(saved.events).toHaveLength(1)
    expect(saved.events[0].skillRef.moveId).toBe(nextMoveId)
  })

  it("locks event structure while keeping right-side anomaly selection editable", async () => {
    const wrapper = mountModal({
      damageConfig: {
        mode: "anomaly",
        selectedEventId: "anomaly-1",
        events: [{ id: "anomaly-1", kind: "anomaly", settlementType: "attribute", anomalyEffect: "assault", procCount: 1, count: 1 }],
      },
    })

    await openModal(wrapper)

    expect(document.body.querySelector(".calculation-event-inline-actions")).toBeNull()
    expect(Array.from(document.body.querySelectorAll(".toolbar button"))
      .some(button => button.textContent?.trim().startsWith("添加"))).toBe(false)

    const settlementSelector = document.body.querySelector('[data-testid="anomaly-settlement-selector"]')
    const settlementButtons = wrapper.findAllComponents({ name: "RadioButton" })
    expect(settlementSelector?.nextElementSibling?.classList.contains("calculation-editor-grid")).toBe(true)
    expect(settlementSelector?.textContent).toContain("结算类型")
    expect(settlementButtons.map(button => button.props("label"))).toEqual(["属性异常", "乱流", "紊乱结算", "异放"])
    expect(settlementButtons[3].props("disabled")).toBe(true)
    expect(settlementButtons[3].attributes("title")).toBe("暂不支持")
    expect(wrapper.findComponent({ name: "RadioGroup" }).props("value")).toBe("attribute")
    expect(selectComponentWithOption(wrapper, "disorder")).toBeUndefined()

    const anomalySelect = selectComponentWithOption(wrapper, "assault")
    expect(anomalySelect).toBeTruthy()
    expect(anomalySelect?.props("disabled")).not.toBe(true)
    const anomalyOptions = (anomalySelect?.props("options") as Array<{ value: string }> | undefined) ?? []
    const nextEffectId = anomalyOptions.find(option => option.value !== anomalySelect?.props("value"))?.value
    expect(nextEffectId).toBeTruthy()
    await anomalySelect!.vm.$emit("update:value", nextEffectId)
    await nextTick()

    const saved = await saveModal(wrapper)
    expect(saved.mode).toBe("anomaly")
    expect(saved.events).toHaveLength(1)
    expect(saved.events[0].anomalyEffect).toBe(nextEffectId)
  })

  it("switches anomaly settlement through the prominent segmented control", async () => {
    const wrapper = mountModal({
      damageConfig: {
        mode: "custom",
        selectedEventId: "anomaly-1",
        events: [{ id: "anomaly-1", kind: "anomaly", settlementType: "attribute", anomalyEffect: "assault", procCount: 3, count: 1 }],
      },
    })

    await openModal(wrapper)

    const settlementButton = (value: string) => wrapper.findAllComponents({ name: "RadioButton" })
      .find(button => button.props("value") === value)

    await settlementButton("disorder")!.vm.$emit("click")
    await nextTick()

    expect(wrapper.findComponent({ name: "RadioGroup" }).props("value")).toBe("disorder")
    expect(document.body.textContent).toContain("原异常")
    expect(document.body.textContent).toContain("紊乱类型")
    expect(document.body.textContent).not.toContain("触发次数")
    expect(document.body.querySelector(".disorder-explanation")).toBeTruthy()
    expect(selectComponentWithOption(wrapper, "frost_frozen")?.props("value")).toBe("frost_frozen")
    expect(document.body.querySelector(".calculation-current-multiplier")?.textContent).toBe("2,100%")

    await settlementButton("attribute")!.vm.$emit("click")
    await nextTick()

    expect(wrapper.findComponent({ name: "RadioGroup" }).props("value")).toBe("attribute")
    expect(document.body.textContent).toContain("触发次数")
    expect(document.body.textContent).not.toContain("原异常")
    expect(document.body.querySelector(".disorder-explanation")).toBeNull()
    expect(selectComponentWithOption(wrapper, "assault")?.props("value")).toBe("shatter")
    expect(document.body.querySelector(".calculation-current-multiplier")?.textContent).toBe("500%")

    const saved = await saveModal(wrapper)
    expect(saved.events[0]).toMatchObject({
      kind: "anomaly",
      settlementType: "attribute",
      procCount: 1,
    })
    expect(saved.events[0]).not.toHaveProperty("disorderType")
    expect(saved.events[0]).not.toHaveProperty("elapsedSeconds")
  })

  it("normalizes Aria Release to Corruption and self source with a compact explanation", async () => {
    const sourceSnapshot = {
      schemaVersion: 1,
      agentId: alice.id,
      agentLevel: 60,
      capturedAt: "2026-07-23T00:00:00.000Z",
      sourceConfigHash: "test-source",
      panel: { atk: 3000, anomalyProficiency: 500, anomalyMastery: 200 },
      outOfCombatPanel: { atk: 2800, anomalyProficiency: 400, anomalyMastery: 195.96 },
      buffTotals: { damageModifiers: [] },
    }
    const wrapper = mountModal({
      agent: aria,
      damageConfig: {
        mode: "custom",
        selectedEventId: "aria-release",
        events: [{
          ...clone(aria.defaultCalculationConfig.events[0]),
          id: "aria-release",
          anomalyEffect: "burn",
          anomalyVariant: "release",
          procCount: 20,
          triggerActorRef: { agentId: alice.id, profileId: "missing-profile" },
          anomalySource: { actorRef: { agentId: alice.id }, snapshot: sourceSnapshot },
        }],
      },
      releaseContext: {
        inCombatPanel: { anomalyMastery: 353.68, anomalyProficiency: 296 },
        outOfCombatPanel: { anomalyMastery: 253.68, anomalyProficiency: 116 },
        coreSkillLevel: "F",
      },
      sourceSnapshotProvider: agentId => agentId === alice.id ? sourceSnapshot : null,
    })
    await openModal(wrapper)

    const settlementButtons = wrapper.findAllComponents({ name: "RadioButton" })
    expect(settlementButtons.map(button => button.props("label"))).toEqual(["属性异常", "乱流", "紊乱结算", "异放"])
    expect(settlementButtons[3].props("disabled")).toBe(false)
    expect(document.body.querySelector('[data-layout-field="release-source"]')?.textContent).toContain("爱芮")
    expect(document.body.querySelector('[data-layout-field="release-source"]')?.textContent).toContain("当前面板实时读取")
    expect(document.body.querySelector('[data-layout-field="release-snapshot"]')).toBeNull()
    expect(selectComponentWithOption(wrapper, alice.id)).toBeUndefined()
    expect(document.body.querySelector('[data-layout-field="event-multiplier"]')?.textContent).toContain("654.019%")
    expect(document.body.textContent).not.toContain("异常形态")

    const explanation = document.body.querySelector(".release-explanation")?.textContent ?? ""
    expect(explanation).toContain("异放倍率说明")
    expect(explanation).toContain("局外异常掌控")
    expect(explanation).toContain("异放失衡倍率修正")
    expect(explanation).toContain("异放最终倍率")
    expect(explanation).toContain("每10点初始异常掌控27.5%/14.3%/35.7%/2.5%/3.6%")
    expect(explanation).not.toContain("局外未取整异常掌控")
    expect(explanation).not.toContain("异常掌控除数")
    expect(explanation).not.toContain("局外异常掌控换算")
    expect(explanation).not.toContain("核心属性系数")
    expect(explanation).not.toContain("事件比例折算")
    expect(explanation).not.toContain("事件次数和防御、抗性")

    const saved = await saveModal(wrapper)
    expect(saved.events[0]).toMatchObject({
      settlementType: "release",
      anomalyEffect: "corruption",
      triggerActorRef: { agentId: "aria", profileId: "core_passive" },
      anomalySource: { actorRef: { agentId: "aria" } },
    })
    expect(saved.events[0].anomalySource).not.toHaveProperty("snapshot")
    expect(saved.events[0].anomalyVariant).toBeUndefined()
    expect(saved.events[0].procCount).toBeUndefined()
  })

  it("updates Nangongyu's release preview and six-cinema choices with the current build", async () => {
    const agent = (agentsData as any).agents.find((item: any) => item.id === "nangongyu")
    const wrapper = mountModal({ agent, cinemaLevel: 0,
      damageConfig: { ...clone(agent.defaultCalculationConfig), mode: "custom" },
      releaseContext: { coreSkillLevel: "F" },
    })
    await openModal(wrapper)
    const multiplier = () => document.body.querySelector('[data-layout-field="event-multiplier"]')?.textContent
    expect(multiplier()).toContain("900%")
    const choices = () => selectComponentWithOption(wrapper, "core_tremolo_4")!
    expect(choices().props("options")).toHaveLength(4)
    await wrapper.setProps({ cinemaLevel: 2 })
    expect(multiplier()).toContain("1,080%")
    await wrapper.setProps({ cinemaLevel: 6 })
    expect(choices().props("options")).toHaveLength(8)
    await choices().vm.$emit("update:value", "cinema6_tremolo_4")
    await nextTick()
    expect(multiplier()).toContain("1,000%")
    const saved = await saveModal(wrapper)
    expect(saved.events[0].triggerActorRef.profileId).toBe("cinema6_tremolo_4")
  })

  it("shows Vivian's current in-combat proficiency as the release conversion source", async () => {
    const wrapper = mountModal({
      agent: vivian,
      damageConfig: {
        mode: "anomaly",
        selectedEventId: "vivian-self-corruption-release",
        events: [{
          id: "vivian-self-corruption-release",
          kind: "anomaly",
          settlementType: "release",
          anomalyEffect: "corruption",
          count: 1,
          stunned: true,
          triggerActorRef: { agentId: "vivian", profileId: "core_passive" },
          anomalySource: { actorRef: { agentId: "vivian" } },
        }],
      },
      releaseContext: {
        inCombatPanel: { anomalyProficiency: 328 },
        outOfCombatPanel: { anomalyProficiency: 208, anomalyMastery: 144 },
        coreSkillLevel: "F",
      },
    })
    await openModal(wrapper)

    const explanation = document.body.querySelector(".release-explanation")?.textContent ?? ""
    expect(explanation).toContain("当前异常精通")
    expect(explanation).toContain("328")
    expect(explanation).not.toContain("局外异常掌控")
    expect(explanation).not.toContain("异放精通收益修正")
    expect(explanation).not.toContain("异放失衡倍率修正")
    expect(document.body.querySelector('[data-layout-field="event-multiplier"]')?.textContent).toContain("126.075%")
  })

  it("shows Vivian Cinema 2's release proficiency yield factor without changing the source anomaly", async () => {
    const wrapper = mountModal({
      agent: vivian,
      cinemaLevel: 2,
      damageConfig: {
        mode: "anomaly",
        selectedEventId: "vivian-self-corruption-release",
        events: [{
          id: "vivian-self-corruption-release",
          kind: "anomaly",
          settlementType: "release",
          anomalyEffect: "corruption",
          count: 1,
          stunned: true,
          triggerActorRef: { agentId: "vivian", profileId: "core_passive" },
          anomalySource: { actorRef: { agentId: "vivian" } },
        }],
      },
      combatEffects: [{
        key: "vivian.cinema_2.release_proficiency_yield",
        name: { zhCN: "薇薇安｜影画2" },
        resolvedDamageModifiers: [{
          kind: "releaseProficiencyYieldBonus",
          value: 0.3,
          appliesTo: { damageKinds: ["anomaly"], settlementTypes: ["release"] },
        }],
      }],
      releaseContext: {
        inCombatPanel: { anomalyProficiency: 328 },
        outOfCombatPanel: { anomalyProficiency: 208, anomalyMastery: 144 },
        coreSkillLevel: "F",
      },
    })
    await openModal(wrapper)

    const explanation = document.body.querySelector(".release-explanation")?.textContent ?? ""
    expect(explanation).toContain("当前异常精通")
    expect(explanation).toContain("328")
    expect(explanation).toContain("异放精通收益修正")
    expect(explanation).toContain("× 1.3")
    expect(document.body.querySelector('[data-layout-field="event-multiplier"]')?.textContent).toContain("163.898%")
  })

  it("locks Aria Release when switching from Attribute Anomaly", async () => {
    const wrapper = mountModal({
      agent: aria,
      damageConfig: {
        mode: "custom",
        selectedEventId: "aria-anomaly",
        events: [{
          id: "aria-anomaly",
          kind: "anomaly",
          settlementType: "attribute",
          anomalyEffect: "burn",
          anomalyVariant: "normal",
          procCount: 3,
          count: 1,
          stunned: true,
        }],
      },
      releaseContext: {
        inCombatPanel: { anomalyMastery: 253.68 },
        outOfCombatPanel: { anomalyMastery: 253.68 },
        coreSkillLevel: "F",
      },
    })
    await openModal(wrapper)

    const settlementButtons = wrapper.findAllComponents({ name: "RadioButton" })
    await settlementButtons.find(button => button.props("value") === "release")!.vm.$emit("click")
    await nextTick()

    expect(document.body.querySelector('[data-layout-field="release-source"]')?.textContent).toContain("爱芮")
    const saved = await saveModal(wrapper)
    expect(saved.events[0]).toMatchObject({
      kind: "anomaly",
      settlementType: "release",
      anomalyEffect: "corruption",
      triggerActorRef: { agentId: "aria", profileId: "core_passive" },
      anomalySource: { actorRef: { agentId: "aria" } },
    })
    expect(saved.events[0]).not.toHaveProperty("procCount")
    expect(saved.events[0]).not.toHaveProperty("anomalyVariant")
  })

  it("keeps the generalized source snapshot controls for non-Aria Release profiles", async () => {
    const sourceSnapshot = {
      schemaVersion: 1,
      agentId: alice.id,
      agentLevel: 60,
      capturedAt: "2026-07-23T00:00:00.000Z",
      sourceConfigHash: "test-source",
      panel: { atk: 3000, anomalyProficiency: 500, anomalyMastery: 200 },
      outOfCombatPanel: { atk: 2800, anomalyProficiency: 400, anomalyMastery: 195.96 },
      buffTotals: { damageModifiers: [] },
    }
    const genericReleaseAgent = {
      ...clone(aria),
      id: "generic_release_agent",
      name: { zhCN: "通用异放角色" },
    }
    const wrapper = mountModal({
      agent: genericReleaseAgent,
      skillCatalog: (agentSkillsData as any).agentSkills.find((skill: any) => skill.id === "aria"),
      meta: { agents: [...(agentsData as any).agents, genericReleaseAgent] },
      damageConfig: {
        mode: "custom",
        selectedEventId: "generic-release",
        events: [{
          id: "generic-release",
          kind: "anomaly",
          settlementType: "release",
          anomalyEffect: "corruption",
          count: 1,
          stunned: true,
          triggerActorRef: { agentId: genericReleaseAgent.id, profileId: "core_passive" },
          anomalySource: { actorRef: { agentId: alice.id }, snapshot: sourceSnapshot },
        }],
      },
      releaseContext: {
        inCombatPanel: { anomalyMastery: 253.68 },
        outOfCombatPanel: { anomalyMastery: 253.68 },
        coreSkillLevel: "F",
      },
    })
    await openModal(wrapper)

    expect(selectComponentWithOption(wrapper, alice.id)).toBeTruthy()
    expect(document.body.querySelector('[data-layout-field="release-snapshot"]')?.textContent).toContain("2026")

    const saved = await saveModal(wrapper)
    expect(saved.events[0].anomalySource).toMatchObject({
      actorRef: { agentId: alice.id },
      snapshot: { agentId: alice.id, sourceConfigHash: "test-source" },
    })
  })

  it("uses Alice defaults in both settlement directions and never leaks Flinch into attribute anomaly", async () => {
    const wrapper = mountModal({
      agent: alice,
      damageConfig: {
        mode: "custom",
        selectedEventId: "alice-anomaly",
        events: [{ id: "alice-anomaly", kind: "anomaly", settlementType: "attribute", anomalyEffect: "assault", procCount: 1, count: 1 }],
      },
    })
    await openModal(wrapper)

    const settlementButton = (value: string) => wrapper.findAllComponents({ name: "RadioButton" })
      .find(button => button.props("value") === value)
    await settlementButton("disorder")!.vm.$emit("click")
    await nextTick()
    expect(selectComponentWithOption(wrapper, "flinch")?.props("value")).toBe("flinch")
    expect(document.body.querySelector(".calculation-current-multiplier")?.textContent).toBe("525%")

    await settlementButton("attribute")!.vm.$emit("click")
    await nextTick()
    expect(selectComponentWithOption(wrapper, "assault")?.props("value")).toBe("assault")
    expect(document.body.querySelector(".calculation-current-multiplier")?.textContent).toBe("713%")

    const saved = await saveModal(wrapper)
    expect(saved.events[0]).toMatchObject({ settlementType: "attribute", anomalyEffect: "assault" })
  })

  it("repairs an invalid saved attribute anomaly before rendering its multiplier", async () => {
    const wrapper = mountModal({
      agent: alice,
      damageConfig: {
        mode: "custom",
        selectedEventId: "invalid-attribute",
        events: [{ id: "invalid-attribute", kind: "anomaly", settlementType: "attribute", anomalyEffect: "flinch", procCount: 1, count: 1 }],
      },
    })
    await openModal(wrapper)

    expect(selectComponentWithOption(wrapper, "assault")?.props("value")).toBe("assault")
    expect(document.body.querySelector(".calculation-current-multiplier")?.textContent).toBe("713%")
    expect(document.body.textContent).not.toContain("当前倍率 -")
    expect((await saveModal(wrapper)).events[0].anomalyEffect).toBe("assault")
  })

  it("renders target events as a full selectable list", async () => {
    const wrapper = mountModal()

    await openModal(wrapper)

    const items = Array.from(document.body.querySelectorAll(".calculation-event-list-item"))
    expect(items).toHaveLength(8)
    expect(document.body.querySelector(".calculation-event-list select")).toBeNull()
    const listTitle = items[0].querySelector("strong")?.textContent ?? ""
    expect(listTitle).toBe("强化普攻：霜月 / 三段蓄力斩击伤害倍率")
    const skillRow = miyabiSkillCatalog.categories
      .flatMap((category: any) => category.moves)
      .find((move: any) => move.id === "frost_moon")
      ?.rows.find((row: any) => row.id === "charge_3")
    const expectedMultiplier = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 3 }).format(skillRow.values[11])
    expect(items[0].querySelector("small")?.textContent).toContain(`当前倍率 ${expectedMultiplier}%`)
    expect(listTitle).not.toContain("直伤 ·")
    items[4].querySelector<HTMLButtonElement>(".calculation-event-select")
      ?.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await nextTick()
    expect(document.body.querySelectorAll(".panel-title")[1].textContent).toContain("紊乱 · 烈霜霜寒紊乱（星见雅）")
    expect(document.body.textContent).not.toContain("miyabi_frost_moon_charge_3")
    expect(document.body.textContent).not.toMatch(/\bcharge_3\b/)
  })

  it("shows live event multipliers, hides the ratio editor, and normalizes elapsed time by catalog interval", async () => {
    const wrapper = mountModal({
      damageConfig: {
        mode: "custom",
        selectedEventId: "scaled-assault",
        events: [
          { id: "scaled-assault", kind: "anomaly", settlementType: "attribute", anomalyEffect: "assault", procCount: 1, count: 7, damageRatioPct: 2.5 },
          { id: "burn-disorder", kind: "anomaly", settlementType: "disorder", anomalyEffect: "burn", disorderType: "normal", elapsedSeconds: 0, count: 9 },
        ],
      },
    })

    await openModal(wrapper)

    const items = Array.from(document.body.querySelectorAll(".calculation-event-list-item"))
    expect(items[0].querySelector("small")?.textContent).toContain("当前倍率 17.825% · 次数 ×7")
    expect(document.body.querySelector(".calculation-current-multiplier")?.textContent).toBe("17.825%")
    expect(document.body.textContent).not.toContain("伤害比例")
    expect(document.body.querySelector('[aria-label="事件伤害比例"]')).toBeNull()

    items[1].querySelector(".calculation-event-select")
      ?.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await nextTick()

    const elapsedControl = wrapper.findAllComponents({ name: "InputNumber" })
      .find(component => component.props("step") === 0.5)
    expect(elapsedControl).toBeTruthy()
    expect(elapsedControl?.props("max")).toBeUndefined()
    expect(document.body.querySelector(".calculation-current-multiplier")?.textContent).toBe("1,450%")
    expect(document.body.querySelector(".disorder-explanation")?.textContent).toContain("当前倍率")
    expect(document.body.querySelector(".disorder-explanation")?.textContent).toContain("450% + 20 × 50% = 1,450%")

    await elapsedControl!.vm.$emit("update:value", 0.6)
    await nextTick()

    expect(elapsedControl!.props("value")).toBe(0.5)
    expect(document.body.querySelector(".calculation-current-multiplier")?.textContent).toBe("1,400%")
    expect(items[1].querySelector("small")?.textContent).toContain("当前倍率 1,400% · 次数 ×9")
    expect(document.body.querySelector(".disorder-explanation")?.textContent).toContain("10.0 - 0.5 = 9.5 秒")
    expect(document.body.querySelector(".disorder-explanation")?.textContent).toContain("floor(T / 0.5) = floor(9.5 / 0.5) = 19 段")

    await elapsedControl!.vm.$emit("update:value", 12.4)
    await nextTick()
    expect(elapsedControl!.props("value")).toBe(12.5)
    expect(document.body.querySelector(".calculation-current-multiplier")?.textContent).toBe("450%")

    const saved = await saveModal(wrapper)
    expect(saved.events[1].elapsedSeconds).toBe(12.5)
    expect(saved.events[0].damageRatioPct).toBe(2.5)
  })

  it("explains frost, burn, and shock disorder timing with the selected catalog interval", async () => {
    const wrapper = mountModal({
      damageConfig: {
        mode: "custom",
        selectedEventId: "frost-disorder",
        events: [{
          id: "frost-disorder",
          kind: "anomaly",
          settlementType: "disorder",
          anomalyEffect: "frost_frozen",
          disorderType: "normal",
          elapsedSeconds: 4.5,
          count: 1,
        }],
      },
    })

    await openModal(wrapper)

    const explanation = () => document.body.querySelector(".disorder-explanation")?.textContent ?? ""
    const elapsedControl = () => wrapper.findAllComponents({ name: "InputNumber" })
      .find(component => component.attributes("aria-label") === "异常已流逝秒数")
    expect(elapsedControl()?.props("step")).toBe(1)
    expect(elapsedControl()?.props("precision")).toBe(0)
    expect(elapsedControl()?.props("value")).toBe(5)
    expect(explanation()).toContain("本次计算时长上限")
    expect(explanation()).toContain("20.0 秒")
    expect(explanation()).toContain("20.0 - 5.0 = 15.0 秒")
    expect(explanation()).toContain("floor(T) = floor(15.0) = 15 段")
    expect(explanation()).toContain("600% + 15 × 75% = 1,725%")
    expect(explanation()).toContain("灼烧、侵蚀每0.5秒一段；感电、畏缩、霜寒、烈霜霜寒每1秒一段")
    expect(explanation()).not.toContain("角色效果带来的异常持续时间延长会在最终伤害与白盒中结算")
    expect(explanation()).not.toContain("这里展示的是事件倍率，不是最终伤害")

    const disorderSelect = selectComponentWithOption(wrapper, "frost_frozen")
    await disorderSelect!.vm.$emit("update:value", "burn")
    await nextTick()
    expect(elapsedControl()?.props("step")).toBe(0.5)
    expect(elapsedControl()?.props("precision")).toBe(1)
    expect(explanation()).toContain("10.0 - 5.0 = 5.0 秒")
    expect(explanation()).toContain("floor(T / 0.5) = floor(5.0 / 0.5) = 10 段")
    expect(explanation()).toContain("450% + 10 × 50% = 950%")

    await elapsedControl()!.vm.$emit("update:value", 4.5)
    await nextTick()
    expect(elapsedControl()?.props("value")).toBe(4.5)

    await disorderSelect!.vm.$emit("update:value", "shock")
    await nextTick()
    expect(elapsedControl()?.props("step")).toBe(1)
    expect(elapsedControl()?.props("precision")).toBe(0)
    expect(elapsedControl()?.props("value")).toBe(5)
    expect(explanation()).toContain("floor(T) = floor(5.0) = 5 段")
    expect(explanation()).toContain("450% + 5 × 125% = 1,075%")
  })

  it("applies resolved Jane duration buffs to Flinch timing, multiplier, list summary, and notes", async () => {
    const wrapper = mountModal({
      agent: alice,
      damageConfig: {
        mode: "custom",
        selectedEventId: "flinch-disorder",
        events: [{ id: "flinch-disorder", kind: "anomaly", settlementType: "disorder", anomalyEffect: "flinch", disorderType: "normal", elapsedSeconds: 0, count: 1 }],
      },
      combatEffects: [{
        key: "jane_doe.core_passive.f",
        name: { zhCN: "简｜核心被动（F级）" },
        resolvedDamageModifiers: [{
          kind: "anomalyDurationBonusSeconds",
          value: 5,
          appliesTo: { damageKinds: ["disorder"], anomalyEffects: ["flinch"] },
        }],
      }],
    })
    await openModal(wrapper)

    const explanation = () => document.body.querySelector(".disorder-explanation")?.textContent ?? ""
    expect(document.body.querySelector(".calculation-current-multiplier")?.textContent).toBe("562.5%")
    expect(document.body.querySelector(".calculation-event-list-item small")?.textContent).toContain("当前倍率 562.5%")
    expect(explanation()).toContain("15.0 秒")
    expect(explanation()).toContain("450% + 15 × 7.5% = 562.5%")
    expect(explanation()).toContain("简｜核心被动（F级）：畏缩持续时间 +5.0 秒（10.0 → 15.0 秒）")

    await selectComponentWithOption(wrapper, "flinch")!.vm.$emit("update:value", "burn")
    await nextTick()
    expect(document.body.querySelector(".calculation-current-multiplier")?.textContent).toBe("1,450%")
    expect(explanation()).toContain("10.0 秒")
    expect(explanation()).not.toContain("简｜核心被动（F级）")
  })

  it("includes resolved Disorder multiplier additions in the formula and source notes", async () => {
    const wrapper = mountModal({
      agent: alice,
      damageConfig: {
        mode: "custom",
        selectedEventId: "flinch-disorder",
        events: [{ id: "flinch-disorder", kind: "anomaly", settlementType: "disorder", anomalyEffect: "flinch", disorderType: "normal", elapsedSeconds: 0, count: 1 }],
      },
      combatEffects: [{
        key: "youye.cinema_6.disorder_multiplier_bonus",
        name: { zhCN: "浮波柚叶｜影画六" },
        resolvedDamageModifiers: [{
          kind: "disorderBaseMultiplierBonus",
          value: 1.05,
          appliesTo: { damageKinds: ["disorder"] },
        }],
      }],
    })
    await openModal(wrapper)

    const explanation = document.body.querySelector(".disorder-explanation")?.textContent ?? ""
    expect(document.body.querySelector(".calculation-current-multiplier")?.textContent).toBe("630%")
    expect(explanation).toContain("525% + 105% = 630%")
    expect(explanation).toContain("浮波柚叶｜影画六：紊乱倍率 +105%")
  })

  it("preserves elapsed time beyond the base duration when switching disorder types", async () => {
    const wrapper = mountModal({
      damageConfig: {
        mode: "custom",
        selectedEventId: "frost-disorder",
        events: [{
          id: "frost-disorder",
          kind: "anomaly",
          settlementType: "disorder",
          anomalyEffect: "frost_frozen",
          disorderType: "normal",
          elapsedSeconds: 15.5,
          count: 1,
        }],
      },
    })

    await openModal(wrapper)
    const disorderSelect = selectComponentWithOption(wrapper, "frost_frozen")
    await disorderSelect!.vm.$emit("update:value", "burn")
    await nextTick()

    const elapsedControl = wrapper.findAllComponents({ name: "InputNumber" })
      .find(component => component.props("step") === 0.5)
    expect(elapsedControl?.props("value")).toBe(16)
    expect(elapsedControl?.props("max")).toBeUndefined()
    expect(document.body.querySelector(".disorder-explanation")?.textContent).toContain("10.0 - 10.0 = 0.0 秒")
    expect(document.body.querySelector(".disorder-explanation")?.textContent).toContain("450% + 0 × 50% = 450%")
  })

  it("shows polarized and event-ratio steps while keeping the final preview aligned", async () => {
    const wrapper = mountModal({
      damageConfig: {
        mode: "custom",
        selectedEventId: "scaled-polarized-frost",
        events: [{
          id: "scaled-polarized-frost",
          kind: "anomaly",
          settlementType: "disorder",
          anomalyEffect: "frost_frozen",
          disorderType: "polarized",
          elapsedSeconds: 4.5,
          damageRatioPct: 25,
          count: 1,
        }],
      },
    })

    await openModal(wrapper)

    const explanation = document.body.querySelector(".disorder-explanation")?.textContent ?? ""
    expect(explanation).toContain("基础紊乱倍率")
    expect(explanation).toContain("20.0 - 5.0 = 15.0 秒")
    expect(explanation).toContain("1,725% × 25% = 431.25%")
    expect(explanation).toContain("431.25% × 25% = 107.813%")
    expect(document.body.querySelector(".calculation-current-multiplier")?.textContent).toBe("107.813%")
  })

  it("only renders the multiplier explanation for disorder events", async () => {
    const wrapper = mountModal({
      damageConfig: {
        mode: "custom",
        selectedEventId: "direct-1",
        events: [
          { id: "direct-1", kind: "direct", skillMultiplier: 100, count: 1 },
          { id: "anomaly-1", kind: "anomaly", settlementType: "attribute", anomalyEffect: "assault", procCount: 1, count: 1 },
        ],
      },
    })

    await openModal(wrapper)
    expect(document.body.querySelector(".disorder-explanation")).toBeNull()
    expect(document.body.querySelector('[data-testid="anomaly-settlement-selector"]')).toBeNull()

    document.body.querySelectorAll(".calculation-event-select")[1]
      .dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await nextTick()
    expect(document.body.querySelector(".disorder-explanation")).toBeNull()
    expect(document.body.querySelector('[data-testid="anomaly-settlement-selector"]')).toBeTruthy()
  })

  it("keeps add, copy, and delete controls available as labeled icon actions in custom mode", async () => {
    const wrapper = mountModal({
      damageConfig: {
        mode: "custom",
        selectedEventId: "direct-1",
        events: [{ id: "direct-1", kind: "direct", skillMultiplier: 100, count: 1 }],
      },
    })

    await openModal(wrapper)

    const copyButton = document.body.querySelector('button[aria-label="复制目标事件"]') as HTMLButtonElement
    const deleteButton = document.body.querySelector('button[aria-label="删除目标事件"]') as HTMLButtonElement
    expect(copyButton).toBeTruthy()
    expect(copyButton.title).toBe("复制目标事件")
    expect(deleteButton).toBeTruthy()
    expect(deleteButton.title).toBe("删除目标事件")
    expect(Array.from(document.body.querySelectorAll(".calculation-add-toolbar button"))
      .map(button => button.textContent?.trim())).toEqual(["添加技能", "添加异常事件", "添加乱流事件", "添加技能组"])

    copyButton.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await nextTick()
    expect(document.body.querySelectorAll(".calculation-event-list-item")).toHaveLength(2)

    const saved = await saveModal(wrapper)
    expect(saved.mode).toBe("custom")
    expect(saved.events).toHaveLength(2)
  })

  it("switches the editor when another event is selected", async () => {
    const wrapper = mountModal()

    await openModal(wrapper)
    document.body.querySelectorAll(".calculation-event-select")[1]
      .dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await nextTick()

    expect(document.body.querySelectorAll(".panel-title")[1].textContent).toContain("连携技：春临")
    expect(document.body.querySelectorAll(".calculation-event-list-item")[1].classList.contains("active")).toBe(true)
  })

  it("renders admin default skill and anomaly events as high-contrast static details", async () => {
    const wrapper = mountModal()

    await openModal(wrapper)

    expect(document.body.querySelector(".calculation-event-inline-actions")).toBeNull()
    const addButtons = Array.from(document.body.querySelectorAll(".toolbar button"))
      .filter(button => ["添加技能", "添加贯穿", "添加异常事件", "添加技能组", "紊乱"].includes(button.textContent?.trim() ?? ""))
    expect(addButtons).toHaveLength(0)
    expect(document.body.querySelector(".calculation-readonly-tag")?.textContent).toContain("默认循环 · 只读")
    document.body.querySelectorAll(".calculation-event-select")[0]
      .dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await nextTick()
    expect(readonlyDetailText()).toEqual(expect.arrayContaining([
      "3",
      "普通攻击",
      "强化普攻：霜月",
      "三段蓄力斩击伤害倍率",
      "期望",
      "是",
    ]))
    const editor = document.body.querySelector(".calculation-editor-panel") as HTMLElement
    expect(editor.querySelector("input")).toBeNull()
    expect(editor.querySelector("select")).toBeNull()
    expect(editor.querySelector("button")).toBeNull()
    expect(editor.textContent).not.toContain("选择技能倍率")
    expect(editor.querySelector(".calculation-readonly-summary")?.textContent)
      .toContain("普通攻击 / 强化普攻：霜月 / 三段蓄力斩击伤害倍率")

    document.body.querySelectorAll(".calculation-event-select")[4]
      .dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await nextTick()
    expect(readonlyDetailText()).toEqual(expect.arrayContaining([
      "2",
      "紊乱结算",
      "烈霜霜寒紊乱（星见雅）",
      "普通紊乱",
      "4 秒",
    ]))
    const readonlySettlement = document.body.querySelector('[data-testid="anomaly-settlement-selector"]')
    expect(readonlySettlement?.textContent).toContain("结算类型")
    expect(readonlySettlement?.textContent).toContain("紊乱结算")
    expect(readonlySettlement?.querySelector('[role="radiogroup"]')).toBeNull()
    expect(document.body.querySelector(".disorder-explanation")?.textContent).toContain("紊乱倍率说明")
    expect(document.body.querySelector(".disorder-explanation")?.textContent).toContain("20.0 - 4.0 = 16.0 秒")
    expect(document.body.textContent).not.toContain("frost_frozen")

    document.body.querySelectorAll(".calculation-event-select")[5]
      .dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await nextTick()
    expect(readonlyDetailText()).toEqual(expect.arrayContaining(["2", "属性异常", "碎冰", "1"]))
    expect(document.body.querySelector(".disorder-explanation")).toBeNull()

    const saved = await saveModal(wrapper)
    expect(saved.mode).toBe("adminDefault")
    expect(saved.selectedEventId).toBe(miyabi.defaultCalculationConfig.selectedEventId)
    expect(saved.events).toEqual(clone(miyabi.defaultCalculationConfig.events).map((event: any) => ({
      ...event,
      stunned: event.stunned !== false,
    })))
  })

  it("renders admin default sheer events as static details", async () => {
    const wrapper = mountModal({
      agent: yixuan,
      skillCatalog: yixuanSkillCatalog,
      damageConfig: {
        ...clone(yixuan.defaultCalculationConfig),
        mode: "adminDefault",
      },
    })

    await openModal(wrapper)

    expect(document.body.querySelector(".calculation-readonly-tag")?.textContent).toContain("默认循环 · 只读")
    expect(readonlyDetailText()).toEqual(expect.arrayContaining([
      "2",
      "是",
      "468.6%",
      "特殊技",
      "强化特殊技：墨烬影消",
      "总伤害倍率",
      "期望",
    ]))
    expect(document.body.querySelectorAll(".panel-title")[1].textContent).toContain("贯穿 ·")
    expect(document.body.querySelector(".calculation-editor-panel input")).toBeNull()
    expect(document.body.querySelector(".calculation-editor-panel select")).toBeNull()
  })

  it("disables admin default when the agent has no default calculation", async () => {
    const wrapper = mountModal({
      agent: { id: "agent_no_default", name: { zhCN: "无默认循环角色" }, specialty: "attack" },
      skillCatalog: { id: "agent_no_default", agentId: "agent_no_default", categories: [] },
      damageConfig: {
        mode: "adminDefault",
        selectedEventId: "direct-1",
        events: [{ id: "direct-1", kind: "direct", skillMultiplier: 100, count: 1 }],
      },
    })

    await openModal(wrapper)

    const modeSelect = selectComponentWithOption(wrapper, "adminDefault")
    const adminOption = ((modeSelect?.props("options") as Array<{ label: string, value: string, disabled?: boolean }> | undefined) ?? [])
      .find(option => option.value === "adminDefault")

    expect(adminOption).toMatchObject({
      label: "管理员默认循环（未配置）",
      disabled: true,
    })
    expect(modeSelect?.props("value")).toBe("single")
  })

  it("uses the disorder anomalyEffect as the source effect without leaking raw ids", async () => {
    const wrapper = mountModal({
      damageConfig: {
        ...clone(miyabi.defaultCalculationConfig),
        mode: "custom",
        selectedEventId: "miyabi_frozen_disorder",
      },
    })

    await openModal(wrapper)

    expect(document.body.textContent).toContain("原异常")
    expect(document.body.textContent).toContain("烈霜霜寒紊乱（星见雅）")
    expect(document.body.textContent).not.toContain("前置异常")
    expect(document.body.textContent).not.toContain("frost_frozen")
    expect(document.body.textContent).not.toContain("紊乱事件需要选择")
    expect(document.body.querySelectorAll(".panel-title")[1].textContent).toContain("紊乱 · 烈霜霜寒紊乱（星见雅）")
    expect(document.body.querySelectorAll(".panel-title")[1].textContent).not.toContain("异常紊乱")
  })

  it("uses consistent disorder names for source anomalies with shared ids", async () => {
    const wrapper = mountModal({
      damageConfig: {
        mode: "custom",
        selectedEventId: "burn-disorder",
        events: [{
          id: "burn-disorder",
          kind: "anomaly",
          settlementType: "disorder",
          anomalyEffect: "burn",
          disorderType: "normal",
          elapsedSeconds: 0,
          count: 1,
        }],
      },
    })

    await openModal(wrapper)

    const disorderSelect = selectComponentWithOption(wrapper, "burn")
    const labels = (disorderSelect?.props("options") as Array<{ label: string }> | undefined) ?? []
    expect(labels.map(option => option.label)).toEqual([
      "灼烧紊乱",
      "感电紊乱",
      "侵蚀紊乱",
      "霜寒紊乱",
      "烈霜霜寒紊乱（星见雅）",
      "畏缩紊乱",
    ])
    expect(document.body.querySelectorAll(".panel-title")[1].textContent).toContain("紊乱 · 灼烧紊乱")
  })

  it("keeps optimizer constraints out of the event management modal", async () => {
    const wrapper = mountModal()

    await openModal(wrapper)

    expect(document.body.textContent).not.toContain("优化约束")
    expect(document.body.textContent).not.toContain("4号位主词条")
    await saveModal(wrapper)
    expect(wrapper.emitted("save-optimizer")).toBeUndefined()
  })

  it("adds editable skill group references to custom events", async () => {
    const wrapper = mountModal({
      agent: miyabiWithSkillGroups,
      damageConfig: {
        mode: "custom",
        selectedEventId: "direct-1",
        events: [{ id: "direct-1", kind: "direct", skillMultiplier: 100, count: 1 }],
      },
    })

    await openModal(wrapper)

    const addSkillGroupButton = Array.from(document.body.querySelectorAll("button"))
      .find(button => button.textContent?.trim() === "添加技能组")
    expect(addSkillGroupButton).toBeTruthy()
    addSkillGroupButton?.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await nextTick()

    expect(document.body.textContent).toContain("技能组 · 一变")
    const countInput = document.body.querySelector(".calculation-editor-grid input") as HTMLInputElement
    countInput.value = "3"
    countInput.dispatchEvent(new Event("input", { bubbles: true }))
    await nextTick()

    const saved = await saveModal(wrapper)
    expect(saved.mode).toBe("custom")
    expect(saved.events).toHaveLength(2)
    expect(saved.events[1]).toMatchObject({
      kind: "skillGroup",
      skillGroupId: "loop",
      count: 3,
    })
  })

  it("gives skill group count and long group names dedicated editor space", async () => {
    const agent = JSON.parse(JSON.stringify(miyabiWithSkillGroups))
    agent.skillGroups[0].name.zhCN = "2命叶变身短轴（不含归尘）"
    const wrapper = mountModal({
      agent,
      damageConfig: {
        mode: "custom",
        selectedEventId: "loop-ref",
        events: [{ id: "loop-ref", kind: "skillGroup", skillGroupId: "loop", count: 12 }],
      },
    })

    await openModal(wrapper)

    const countField = document.body.querySelector(".calculation-skill-group-count-field") as HTMLElement
    const selectField = document.body.querySelector(".calculation-skill-group-select-field") as HTMLElement
    const summaryField = document.body.querySelector(".calculation-skill-group-summary-field") as HTMLElement
    const skillGroupSelect = selectComponentWithOption(wrapper, "loop")
    expect(countField.querySelector("input")?.getAttribute("value")).toBe("12")
    expect(skillGroupSelect?.props("value")).toBe("loop")
    expect(selectField.textContent).toContain("技能组")
    expect(selectLabelsWithOption(wrapper, "loop")).toContain("2命叶变身短轴（不含归尘）")
    expect(summaryField.textContent).toContain("1 项")
  })

  it("shows skill group child events as a read-only resolved preview", async () => {
    const wrapper = mountModal({
      agent: miyabiWithSkillGroups,
      damageConfig: {
        mode: "custom",
        selectedEventId: "loop-ref",
        events: [{ id: "loop-ref", kind: "skillGroup", skillGroupId: "loop", count: 10 }],
      },
    })

    await openModal(wrapper)

    const preview = document.body.querySelector(".skill-group-child-preview") as HTMLElement
    expect(preview).toBeTruthy()
    expect(preview.textContent).toContain("组内技能（只读）")
    expect(preview.textContent).toContain("强化普攻：霜月")
    expect(preview.textContent).toContain("三段蓄力斩击伤害倍率")
    expect(preview.textContent).toContain("当前倍率")
    expect(preview.textContent).toContain("组内次数 ×2")
    expect(preview.textContent).toContain("当前合计 ×20")
    expect(preview.textContent).not.toContain("手填倍率")
    expect(preview.querySelector("input")).toBeNull()
    expect(preview.querySelector("select")).toBeNull()

    const saved = await saveModal(wrapper)
    expect(saved.events).toEqual([
      expect.objectContaining({
        kind: "skillGroup",
        skillGroupId: "loop",
        count: 10,
      }),
    ])
  })

  it("refreshes the read-only skill group preview when the selected group changes", async () => {
    const wrapper = mountModal({
      agent: miyabiWithSkillGroups,
      damageConfig: {
        mode: "custom",
        selectedEventId: "loop-ref",
        events: [{ id: "loop-ref", kind: "skillGroup", skillGroupId: "loop", count: 10 }],
      },
    })

    await openModal(wrapper)

    expect(document.body.querySelector(".skill-group-child-preview")?.textContent).toContain("三段蓄力斩击伤害倍率")
    const skillGroupSelect = selectComponentWithOption(wrapper, "ultimate")
    expect(skillGroupSelect).toBeTruthy()
    await skillGroupSelect!.vm.$emit("update:value", "ultimate")
    await nextTick()

    const preview = document.body.querySelector(".skill-group-child-preview") as HTMLElement
    expect(preview.textContent).toContain("终结技")
    expect(preview.textContent).toContain("当前合计 ×10")
    expect(preview.textContent).not.toContain("三段蓄力斩击伤害倍率")
  })

  it("uses skill group references when the admin config has no base events", async () => {
    const wrapper = mountModal({
      agent: miyabiWithOnlySkillGroups,
      damageConfig: {
        mode: "adminDefault",
        selectedEventId: null,
        events: [],
      },
    })

    await openModal(wrapper)

    expect(document.body.querySelector(".calculation-readonly-tag")?.textContent).toContain("默认循环 · 只读")
    expect(readonlyDetailText()).toEqual(expect.arrayContaining(["10", "一变", "1 项"]))
    expect(document.body.querySelector(".calculation-editor-panel input")).toBeNull()
    expect(document.body.querySelector(".calculation-editor-panel select")).toBeNull()
    const saved = await saveModal(wrapper)
    expect(saved.mode).toBe("adminDefault")
    expect(saved.selectedEventId).toBe("loop-ref-1")
    expect(saved.events.map((event: any) => event.kind)).toEqual(["skillGroup", "skillGroup"])
    expect(saved.events.map((event: any) => event.skillGroupId)).toEqual(["loop", "ultimate"])
    expect(saved.events.map((event: any) => event.count)).toEqual([10, 2])
  })

  it("uses the role admin default instead of stale saved admin events", async () => {
    const wrapper = mountModal({
      agent: miyabiWithSkillGroups,
      damageConfig: {
        mode: "adminDefault",
        selectedEventId: "stale-direct",
        events: [{ id: "stale-direct", kind: "direct", skillMultiplier: 100, count: 10 }],
      },
    })

    await openModal(wrapper)

    expect(document.body.textContent).toContain("技能组 · 一变")
    expect(document.body.textContent).not.toContain("快剑")
    const saved = await saveModal(wrapper)
    expect(saved.mode).toBe("adminDefault")
    expect(saved.selectedEventId).toBe("loop-ref")
    expect(saved.events.map((event: any) => event.kind)).toEqual(["skillGroup", "skillGroup"])
  })

  it("uses the current-cinema admin default variant instead of stale saved events", async () => {
    const agent = {
      id: "agent_variant",
      name: { zhCN: "变体角色" },
      specialty: "attack",
      defaultCalculationConfig: {
        mode: "custom",
        selectedEventId: "loop-0",
        events: [{ id: "loop-0", kind: "direct", count: 1, skillMultiplier: 100 }],
        variants: [
          {
            cinemaLevel: 2,
            mode: "custom",
            selectedEventId: "loop-2",
            events: [{ id: "loop-2", kind: "direct", count: 2, skillMultiplier: 200 }],
          },
        ],
      },
    }
    const wrapper = mountModal({
      agent,
      skillCatalog: { id: "agent_variant", agentId: "agent_variant", categories: [] },
      cinemaLevel: 5,
      damageConfig: {
        mode: "adminDefault",
        selectedEventId: "stale-direct",
        events: [{ id: "stale-direct", kind: "direct", skillMultiplier: 50, count: 10 }],
      },
    })

    await openModal(wrapper)

    expect(document.body.textContent).toContain("默认循环（2影）")
    expect(document.body.textContent).not.toContain("stale-direct")
    const saved = await saveModal(wrapper)
    expect(saved.mode).toBe("adminDefault")
    expect(saved.selectedEventId).toBe("loop-2")
    expect(saved.events).toEqual([
      expect.objectContaining({ id: "loop-2", count: 2, skillMultiplier: 200 }),
    ])
  })

  it("hydrates legacy direct events with the displayed skill ref instead of manual multiplier text", async () => {
    const wrapper = mountModal({
      damageConfig: {
        mode: "custom",
        selectedEventId: "legacy-direct",
        events: [{
          id: "legacy-direct",
          kind: "direct",
          count: 1,
          critMode: "expected",
          skillMultiplier: 100,
        }],
      },
    })

    await openModal(wrapper)

    expect(document.body.textContent).toContain("普通攻击：风花（一至二段）")
    expect(document.body.textContent).toContain("一段伤害倍率")
    expect(document.body.textContent).not.toContain("手填倍率")

    const saved = await saveModal(wrapper)
    expect(saved.events[0].skillRef).toMatchObject({
      agentSkillId: "hoshimi_miyabi",
      categoryId: "basic",
      moveId: "windflower_opening",
      rowId: "hit_1",
      level: 12,
    })
    const expectedRow = miyabiSkillCatalog.categories[0].moves[0].rows.find((row: any) => row.id === "hit_1")
    expect(saved.events[0].skillMultiplier).toBe(expectedRow.values[11])
  })

  it("saves the selected multiplier row and matching current-level multiplier", async () => {
    const wrapper = mountModal({
      damageConfig: {
        mode: "custom",
        selectedEventId: "legacy-direct",
        events: [{
          id: "legacy-direct",
          kind: "direct",
          count: 1,
          critMode: "expected",
          skillMultiplier: 100,
        }],
      },
    })

    await openModal(wrapper)
    const rowSelect = selectComponentWithOption(wrapper, "hit_2")
    expect(rowSelect).toBeTruthy()
    await rowSelect!.vm.$emit("update:value", "hit_2")
    await nextTick()

    const expectedRow = miyabiSkillCatalog.categories[0].moves[0].rows.find((row: any) => row.id === "hit_2")
    const saved = await saveModal(wrapper)

    expect(saved.events[0].skillRef).toMatchObject({
      agentSkillId: "hoshimi_miyabi",
      categoryId: "basic",
      moveId: "windflower_opening",
      rowId: "hit_2",
      level: 12,
    })
    expect(saved.events[0].skillMultiplier).toBe(expectedRow.values[11])
  })

  it("refreshes a stored skill snapshot when the current category level changes", async () => {
    const wrapper = mountModal({
      damageConfig: {
        mode: "custom",
        selectedEventId: "stored-direct",
        events: [{
          id: "stored-direct",
          kind: "direct",
          count: 1,
          critMode: "expected",
          skillRef: {
            agentSkillId: "hoshimi_miyabi",
            categoryId: "basic",
            moveId: "windflower_opening",
            rowId: "hit_1",
            level: 12,
          },
        }],
      },
    })
    const expectedRow = miyabiSkillCatalog.categories[0].moves[0].rows.find((row: any) => row.id === "hit_1")

    await openModal(wrapper)
    expect(document.body.querySelector(".calculation-current-multiplier")?.textContent).toBe(`${expectedRow.values[11]}%`)

    await wrapper.setProps({
      skillLevels: { basic: 1, dodge: 12, assist: 12, special: 12, chain: 12, core_skill: "F" },
    })
    await nextTick()

    expect(document.body.querySelector(".calculation-current-multiplier")?.textContent).toBe(`${expectedRow.values[0]}%`)
    const saved = await saveModal(wrapper)
    expect(saved.events[0].skillRef.level).toBe(1)
    expect(saved.events[0].skillMultiplier).toBe(expectedRow.values[0])
  })

  it("edits and preserves Dan's minimal Luminescence team-score event", async () => {
    const wrapper = mountModal({
      agent: dan,
      cinemaLevel: 0,
      damageConfig: {
        ...clone(dan.defaultCalculationConfig),
        mode: "custom",
      },
      releaseContext: {
        inCombatPanel: { atk: 1800, anomalyProficiency: 170 },
        outOfCombatPanel: { atk: 1447, anomalyProficiency: 170 },
        coreSkillLevel: "F",
        luminescenceDamageMultiplier: 1.2,
        teamAnomalyDamageMultiplier: 1.1,
      },
    })

    await openModal(wrapper)
    expect(document.body.textContent).toContain("结算类型")
    expect(document.body.textContent).toContain("耀变")
    const editor = wrapper.getComponent(LuminescenceEventEditor)
    expect(editor.text()).toContain("队友初始攻击力")
    expect(editor.text()).toContain("耀变在队伍总伤害中的占比")
    expect(editor.text()).toContain("可以参考危局、防卫战结束时蕾米埃尔的伤害占比，约等于耀变伤害占比。普遍而言，丹的影画越高，耀变伤害占比越高。")
    expect(document.body.querySelector(".calculation-event-list-item small")?.textContent)
      .toContain("耀变在队伍总伤害中的占比 50%")
    expect(editor.text()).toContain("队伍异常评分")
    expect(editor.text()).toContain("× k")
    expect(editor.props("teamAnomalyDamageMultiplier")).toBe(1.1)
    expect(editor.text()).toContain("5,095.83 × k")
    expect(editor.text()).toContain("队友其他属性设置为恒变量k，从而得到关于丹攻击力以及异常精通配置的最优解")
    for (const forbidden of ["归一化", "本次虚曜", "1 / 3", "原异常倍率 B", "固定系数 k", "来源属性", "抗性口径", "特殊虚曜", "共享封顶", "实测参考构筑", "更新参考", "旧模型"]) {
      expect(editor.text()).not.toContain(forbidden)
      expect(document.body.textContent).not.toContain(forbidden)
    }
    const inputs = editor.findAllComponents(NInputNumber)
    expect(inputs).toHaveLength(2)
    expect(inputs[0].props("value")).toBe(2800)
    expect(inputs[1].props("value")).toBe(50)
    expect(inputs[1].props("min")).toBe(0)
    expect(inputs[1].props("max")).toBe(100)
    await inputs[0].vm.$emit("update:value", null)
    await nextTick()
    expect(editor.text()).toContain("参数无效")
    expect(document.body.textContent).toContain("队友初始攻击力需要是非负数")
    await inputs[0].vm.$emit("update:value", 3200)
    await inputs[1].vm.$emit("update:value", null)
    await nextTick()
    expect(editor.text()).toContain("参数无效")
    expect(document.body.textContent).toContain("耀变在队伍总伤害中的占比需要在 0% 至 100% 之间")
    await inputs[1].vm.$emit("update:value", 62.5)
    await nextTick()
    const saved = await saveModal(wrapper)
    expect(saved.events[0]).toMatchObject({
      kind: "anomaly",
      settlementType: "luminescence",
      teammateAttack: 3200,
      luminescenceDamageSharePct: 62.5,
      triggerActorRef: { agentId: "remielle_dan" },
    })
    expect(saved.events[0].anomalyEffect).toBeUndefined()
    for (const removed of ["records", "moveRef", "anomalyAgentCount", "additionalAbilityActive", "m4MultiplierMode", "resistanceMode", "specialRecordBaseStrength", "stunned", "teamAnomalyDamageMultiplier", "luminescenceDamageMultiplier"]) {
      expect(saved.events[0][removed]).toBeUndefined()
    }
  })

  it("derives separate Luminescence and broad team anomaly multipliers from active effects", async () => {
    const wrapper = mountModal({
      agent: dan,
      cinemaLevel: 0,
      damageConfig: {
        ...clone(dan.defaultCalculationConfig),
        mode: "custom",
      },
      releaseContext: {
        inCombatPanel: { atk: 1800, anomalyProficiency: 170 },
        outOfCombatPanel: { atk: 1447, anomalyProficiency: 170 },
        coreSkillLevel: "F",
      },
      combatEffects: [
        {
          key: "field-broad-anomaly",
          sourceType: "field",
          resolvedDamageModifiers: [
            {
              kind: "anomalyDamageBonus",
              value: 0.5,
              sourceType: "field",
            },
            {
              kind: "anomalyDamageBonus",
              value: 0.1,
              sourceType: "field",
              appliesTo: { settlementTypes: ["luminescence"] },
            },
            {
              kind: "anomalyDamageBonus",
              value: 0.1,
              sourceType: "field",
              requirement: { attribute: "lumiflux" },
            },
          ],
        },
        {
          key: "personal-luminescence-effects",
          sourceType: "wEngine",
          resolvedDamageModifiers: [
            {
              kind: "anomalyDamageBonus",
              value: 0.15,
              sourceType: "wEngine",
              appliesTo: { settlementTypes: ["luminescence"] },
            },
            {
              kind: "anomalyDamageBonus",
              value: 0.5,
              sourceType: "wEngine",
              appliesTo: { settlementTypes: ["release"] },
            },
          ],
        },
      ],
    })

    await openModal(wrapper)
    const editor = wrapper.getComponent(LuminescenceEventEditor)
    expect(editor.props("luminescenceDamageMultiplier")).toBeCloseTo(1.85)
    expect(editor.props("teamAnomalyDamageMultiplier")).toBeCloseTo(1.5)
    expect(editor.text()).not.toContain("实测参考构筑")
    expect(editor.text()).toContain("丹所在队伍伤害的最大化，主要取决于队友攻击力")
    expect(editor.text()).toContain("队友其他属性设置为恒变量k")
  })

  it("drops legacy measured-reference fields instead of persisting them", async () => {
    const wrapper = mountModal({
      agent: dan,
      damageConfig: {
        ...clone(dan.defaultCalculationConfig),
        mode: "custom",
        events: [{
          ...clone(dan.defaultCalculationConfig.events[0]),
          referenceAnomalyProficiency: 170,
          referenceLuminescenceDamageMultiplier: 1.2,
        }],
      },
      releaseContext: {
        inCombatPanel: { atk: 1800, anomalyProficiency: 222 },
        outOfCombatPanel: { atk: 1447, anomalyProficiency: 170 },
        coreSkillLevel: "F",
        luminescenceDamageMultiplier: 1.4,
      },
    })

    await openModal(wrapper)
    const editor = wrapper.getComponent(LuminescenceEventEditor)
    expect(editor.text()).not.toContain("实测参考构筑")
    expect(editor.find('button[title="将当前显示构筑设为实测参考"]').exists()).toBe(false)

    const saved = await saveModal(wrapper)
    expect(saved.events[0].referenceAnomalyProficiency).toBeUndefined()
    expect(saved.events[0].referenceLuminescenceDamageMultiplier).toBeUndefined()
  })

  it("keeps Dan's admin score model fixed while preserving the editable score inputs", async () => {
    const baseEvent = clone(dan.defaultCalculationConfig.events[0])
    const wrapper = mountModal({
      agent: dan,
      damageConfig: {
        ...clone(dan.defaultCalculationConfig),
        mode: "adminDefault",
        events: [{ ...baseEvent, teammateAttack: 3100 }],
      },
      releaseContext: {
        inCombatPanel: { atk: 1800, anomalyProficiency: 170 },
        outOfCombatPanel: { atk: 1447, anomalyProficiency: 170 },
        coreSkillLevel: "F",
      },
    })

    await openModal(wrapper)
    expect(document.body.querySelector(".calculation-readonly-tag")?.textContent).toContain("固定评分模型")
    const editor = wrapper.getComponent(LuminescenceEventEditor)
    const [teammateAttackInput, damageShareInput] = editor.findAllComponents(NInputNumber)
    expect(teammateAttackInput.props("disabled")).not.toBe(true)
    expect(teammateAttackInput.props("value")).toBe(3100)
    expect(damageShareInput.props("disabled")).not.toBe(true)
    expect(damageShareInput.props("value")).toBe(50)

    await teammateAttackInput.vm.$emit("update:value", 3200)
    await damageShareInput.vm.$emit("update:value", 45)
    await nextTick()
    const saved = await saveModal(wrapper)
    expect(saved.mode).toBe("adminDefault")
    expect(saved.events).toEqual([{
      id: baseEvent.id,
      kind: "anomaly",
      settlementType: "luminescence",
      triggerActorRef: { agentId: "remielle_dan" },
      teammateAttack: 3200,
      luminescenceDamageSharePct: 45,
    }])
  })

  it("migrates a legacy Luminescence record to teammateAttack on save", async () => {
    const legacyEvent = {
      id: "legacy-luminescence",
      kind: "anomaly",
      settlementType: "luminescence",
      count: 3,
      stunned: true,
      triggerActorRef: { agentId: "remielle_dan" },
      moveRef: { moveId: "basic_vertical_rainbow" },
      records: [{ kind: "normal", T: 3150, k: 1.25, B: 7.13, sourceElement: "physical" }],
      anomalyAgentCount: 2,
      additionalAbilityActive: true,
      m4MultiplierMode: "multiplicative",
      resistanceMode: "sourceElement",
    }
    const wrapper = mountModal({
      agent: dan,
      damageConfig: {
        mode: "custom",
        selectedEventId: legacyEvent.id,
        events: [legacyEvent],
      },
      releaseContext: {
        inCombatPanel: { atk: 1800, anomalyProficiency: 200 },
        outOfCombatPanel: { atk: 1600, anomalyProficiency: 180 },
        coreSkillLevel: "F",
      },
    })

    await openModal(wrapper)
    const saved = await saveModal(wrapper)
    expect(saved.events[0]).toEqual({
      id: "legacy-luminescence",
      kind: "anomaly",
      settlementType: "luminescence",
      triggerActorRef: { agentId: "remielle_dan" },
      teammateAttack: 3150,
      luminescenceDamageSharePct: 50,
    })
  })

  it("allows a Potential move to remain selected and save at P0", async () => {
    const event = {
      id: "locked-potential-hit",
      kind: "direct",
      count: 1,
      stunned: true,
      critMode: "expected",
      skillRef: {
        agentSkillId: "soldier_11",
        categoryId: "basic",
        moveId: "potential_firepower_burst",
        rowId: "damage",
        level: 12,
      },
    }
    const wrapper = mountModal({
      agent: soldier11,
      skillCatalog: soldier11SkillCatalog,
      potentialLevel: 0,
      damageConfig: { mode: "custom", selectedEventId: event.id, events: [event] },
    })

    await openModal(wrapper)
    expect(document.body.textContent).not.toContain("需要潜能 P1")
    const saveButton = Array.from(document.body.querySelectorAll("button"))
      .find(button => button.textContent?.trim() === "保存配置") as HTMLButtonElement
    expect(saveButton.disabled).toBe(false)
    const saved = await saveModal(wrapper)
    expect(saved.events[0].skillRef.moveId).toBe("potential_firepower_burst")
  })

  it("clamps a potential extra-hit event to its authored count range", async () => {
    const event = {
      id: "potential-extra-hit",
      kind: "direct",
      count: 7,
      stunned: true,
      critMode: "expected",
      skillRef: {
        agentSkillId: "soldier_11",
        categoryId: "basic",
        moveId: "potential_empowered_fire_suppression_fifth",
        rowId: "extra_damage",
        level: 12,
      },
    }
    const wrapper = mountModal({
      agent: soldier11,
      skillCatalog: soldier11SkillCatalog,
      potentialLevel: 1,
      damageConfig: { mode: "custom", selectedEventId: event.id, events: [event] },
    })

    await openModal(wrapper)
    const countInput = wrapper.findAllComponents(NInputNumber)
      .find(input => input.props("max") === 6)
    expect(countInput?.props("value")).toBe(6)
    const saved = await saveModal(wrapper)
    expect(saved.events[0].count).toBe(6)
  })

  it("keeps sharp events on common fields and strips legacy sharp controls", async () => {
    const wrapper = mountModal({
      agent: claret,
      skillCatalog: claretSkillCatalog,
      damageConfig: {
        mode: "custom",
        selectedEventId: "sharp-event",
        events: [{
          id: "sharp-event",
          kind: "sharp",
          skillMultiplier: 100,
          damageElement: "electric",
          critMode: "expected",
          count: 1,
          stunned: true,
          sharpComponent: "maim",
          maimTrigger: "gash",
          sharpScenario: { crimsonInscription: true, gashStacks: 3 },
        }],
      },
    })

    await openModal(wrapper)
    for (const label of ["锐化组件", "毁伤触发方式", "猩红铭刻", "残痕层数", "残锋", "音擎触发效果"]) {
      expect(wrapper.text()).not.toContain(label)
    }
    const saved = await saveModal(wrapper)
    expect(saved.events[0]).not.toHaveProperty("sharpComponent")
    expect(saved.events[0]).not.toHaveProperty("maimTrigger")
    expect(saved.events[0]).not.toHaveProperty("sharpScenario")
  })

  it("shows only specialty-appropriate skill add buttons for armorer and rupture agents", async () => {
    const sunbringer = (agentsData as any).agents.find((agent: any) => agent.id === "sunbringer")
    const sunbringerSkills = (agentSkillsData as any).agentSkills.find((skill: any) => skill.id === "sunbringer")
    const armorerWrapper = mountModal({
      agent: sunbringer,
      skillCatalog: sunbringerSkills,
      damageConfig: {
        mode: "custom",
        selectedEventId: "sharp-1",
        events: [{ id: "sharp-1", kind: "sharp", skillMultiplier: 100, count: 1, stunned: true }],
      },
    })
    await openModal(armorerWrapper)
    const armorerButtons = Array.from(document.body.querySelectorAll(".calculation-add-toolbar button"))
      .map(button => button.textContent?.trim())
    expect(armorerButtons).toContain("添加技能（锐化）")
    expect(armorerButtons).not.toContain("添加技能")
    expect(armorerButtons).not.toContain("添加技能（贯穿）")
    const addSharpButton = Array.from(document.body.querySelectorAll(".calculation-add-toolbar button"))
      .find(button => button.textContent?.trim() === "添加技能（锐化）") as HTMLButtonElement
    addSharpButton.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await nextTick()
    const armorerSaved = await saveModal(armorerWrapper)
    expect(armorerSaved.events).toHaveLength(2)
    expect(armorerSaved.events[1].kind).toBe("sharp")
    armorerWrapper.unmount()

    const ruptureWrapper = mountModal({
      agent: yixuan,
      skillCatalog: yixuanSkillCatalog,
      damageConfig: {
        mode: "custom",
        selectedEventId: "sheer-1",
        events: [{ id: "sheer-1", kind: "sheer", skillMultiplier: 100, count: 1, stunned: true }],
      },
    })
    await openModal(ruptureWrapper)
    const ruptureButtons = Array.from(document.body.querySelectorAll(".calculation-add-toolbar button"))
      .map(button => button.textContent?.trim())
    expect(ruptureButtons).toContain("添加技能（贯穿）")
    expect(ruptureButtons).not.toContain("添加技能")
    expect(ruptureButtons).not.toContain("添加技能（锐化）")
    const addSheerButton = Array.from(document.body.querySelectorAll(".calculation-add-toolbar button"))
      .find(button => button.textContent?.trim() === "添加技能（贯穿）") as HTMLButtonElement
    addSheerButton.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await nextTick()
    const ruptureSaved = await saveModal(ruptureWrapper)
    expect(ruptureSaved.events).toHaveLength(2)
    expect(ruptureSaved.events[1].kind).toBe("sheer")
    ruptureWrapper.unmount()
  })
})

it('previews Fioni skill-bound release, switches profiles and preserves the choice on save', async () => {
 const agent=(agentsData as any).agents.find((a:any)=>a.id==='fioni')
 const wrapper=mountModal({agent,cinemaLevel:4,damageConfig:{...agent.defaultCalculationConfig,mode:'anomaly'}})
 await openModal(wrapper)
 expect(document.body.textContent).toContain('445%')
 const source=document.body.querySelector('[data-layout-field="fioni-release-profile"]')
 expect(document.body.querySelectorAll('[data-layout-field="fioni-release-profile"]')).toHaveLength(1)
 const selector=selectComponentWithOption(wrapper,'fioni_soul_searching_blaze_release')!
 await selector.vm.$emit('update:value','fioni_soul_searching_blaze_release')
 await nextTick()
 expect(document.body.textContent).toContain('597%')
 await wrapper.setProps({skillLevels:{basic:16,chain:16}})
 await nextTick()
 expect(document.body.textContent).toContain('705%')
 const saved=await saveModal(wrapper)
 expect(saved.events[0].releaseSkillRef.categoryId).toBe('chain')
 expect(saved.events[0].triggerActorRef.profileId).toBe('fioni_soul_searching_blaze_release')
 expect(document.body.querySelector('[aria-label="原异常施加者"]')).toBeNull()
 expect(source).not.toBeNull()
})

it("previews and edits Yanagi custom Polarized Disorder ratio and skill-bound AP multiplier", async () => {
  const yanagi = (agentsData as any).agents.find((a: any) => a.id === "tsukishiro_yanagi")
  const wrapper = mountModal({
    agent: yanagi,
    cinemaLevel: 2,
    skillLevels: { basic: 12, dodge: 12, assist: 12, special: 12, chain: 12 },
    damageConfig: {
      mode: "custom",
      selectedEventId: "yanagi_ex_polarized_disorder",
      events: JSON.parse(JSON.stringify(yanagi.defaultCalculationConfig.variants[0].events)),
    },
  })
  await openModal(wrapper)
  expect(document.body.textContent).toContain("50%")
  expect(document.body.textContent).toContain("3,200%")
  await wrapper.setProps({ skillLevels: { basic: 12, dodge: 12, assist: 12, special: 16, chain: 12 } })
  await nextTick()
  expect(document.body.textContent).toContain("4,100%")

  const ultOption = selectComponentWithOption(wrapper, "chain:ultimate_raiei_tenge:polarized_ap_bonus")!
  expect(ultOption).toBeTruthy()
  await ultOption.vm.$emit("update:value", "chain:ultimate_raiei_tenge:polarized_ap_bonus")
  await nextTick()
  expect(document.body.textContent).toContain("3,200%")

  const savedPolarized = await saveModal(wrapper)
  const savedPolarizedEvent = savedPolarized.events.find((e: any) => e.id === "yanagi_ex_polarized_disorder")
  expect(savedPolarizedEvent.polarizedRatioPct).toBe(50)
  expect(savedPolarizedEvent.additionalProficiencySkillRef).toEqual({
    agentSkillId: "tsukishiro_yanagi",
    categoryId: "chain",
    moveId: "ultimate_raiei_tenge",
    rowId: "polarized_ap_bonus",
  })

  // Switching to normal disorder clears polarized-only fields cleanly
  await openModal(wrapper)
  const disorderTypeSelect = selectComponentWithOption(wrapper, "normal")!
  await disorderTypeSelect.vm.$emit("update:value", "normal")
  await nextTick()
  const savedNormal = await saveModal(wrapper)
  const savedNormalEvent = savedNormal.events.find((e: any) => e.id === "yanagi_ex_polarized_disorder")
  expect(savedNormalEvent.disorderType).toBe("normal")
  expect(savedNormalEvent.polarizedRatioPct).toBeUndefined()
  expect(savedNormalEvent.additionalProficiencySkillRef).toBeUndefined()
  expect(savedNormalEvent.additionalProficiencyMultiplierPct).toBeUndefined()
  wrapper.unmount()
})

it("expands inline enemy target parameters sharing Step 4 draft and awaits saveHandler before closing", async () => {
  const saveHandler = vi.fn().mockRejectedValueOnce(new Error("落盘失败")).mockResolvedValueOnce(undefined)
  const wrapper = mountModal({
    targetConfig: {
      presetId: "normal_boss",
      defense: 953,
      stunMultiplier: 150,
      resistanceByElement: { physical: 0, fire: 0, ice: 0, electric: 0, ether: 0, wind: 0 },
    },
    damageElement: "fire",
    saveHandler,
  })
  await openModal(wrapper)

  const summary = document.body.querySelector("[data-testid='calculation-inline-target']") as HTMLElement
  expect(summary).toBeTruthy()
  expect(summary.textContent).toContain("防御 953")
  expect(summary.textContent).toContain("火抗 0%")
  expect(document.body.querySelector("[data-testid='calculation-target-editor']")).toBeNull()

  // 展开调整目标并修改草稿，取消后重新打开恢复原值
  ;(document.body.querySelector("[data-testid='calculation-target-toggle']") as HTMLButtonElement).click()
  await nextTick()
  expect(document.body.querySelector("[data-testid='calculation-target-editor']")).toBeTruthy()
  const targetPanel = wrapper.findComponent({ name: "EnemyTargetConfigPanel" })
  targetPanel.vm.$emit("update:targetConfig", {
    presetId: "custom",
    defense: 1120,
    stunMultiplier: 180,
    resistanceByElement: { physical: 0, fire: 20, ice: 0, electric: 0, ether: 0, wind: 0 },
  })
  await nextTick()
  expect(summary.textContent).toContain("防御 1120")
  expect(summary.textContent).toContain("火抗 20%")

  // 点击保存：首败留在本步展示错误且不关闭，重试成功后携带 damageConfig 与 targetConfig 一并提交
  const saveBtn = [...document.body.querySelectorAll("button")].find(btn => btn.textContent?.trim() === "保存配置") as HTMLButtonElement
  saveBtn.click()
  await flushPromises()
  expect(saveHandler).toHaveBeenCalledTimes(1)
  expect(document.body.textContent).toContain("落盘失败")
  expect(wrapper.emitted("update:show")).toBeUndefined()

  saveBtn.click()
  await flushPromises()
  expect(saveHandler).toHaveBeenCalledTimes(2)
  expect(saveHandler.mock.calls[1][0].targetConfig).toMatchObject({
    presetId: "custom",
    defense: 1120,
    stunMultiplier: 180,
  })
  expect(wrapper.emitted("update:show")?.at(-1)).toEqual([false])
  wrapper.unmount()
})
