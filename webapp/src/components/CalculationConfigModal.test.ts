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
  NInput: {
    props: ["value", "placeholder"],
    emits: ["update:value"],
    template: "<input type=\"text\" :value=\"value\" :placeholder=\"placeholder\" @input=\"$emit('update:value', $event.target.value)\">",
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
}

let wrappers: Array<ReturnType<typeof mount>> = []

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value))
}

const TEST_DAMAGE_TARGET_PRESETS = [
  { id: "wandering-hunter", name: { zhCN: "彷徨猎手", en: "Wandering Hunter" }, defense: 1588 },
  { id: "taichu-nightmare", name: { zhCN: "低防怪如太初梦魇", en: "Low DEF Enemy such as Taichu Nightmare" }, defense: 476.4 },
  { id: "normal-boss", name: { zhCN: "正常boss", en: "Normal Boss" }, defense: 952.8 },
]

function mountModal(overrides: { agent?: any, damageConfig?: any, meta?: any, skillCatalog?: any, cinemaLevel?: number, potentialLevel?: number, combatEffects?: any[], releaseContext?: any, sourceSnapshotProvider?: (agentId: string) => any, targetConfig?: any, linkedBoss?: any, damageElement?: string, saveHandler?: (payload: { damageConfig: any, targetConfig?: any, detachBoss?: boolean }) => Promise<void> | void } = {}) {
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
        damageTargetPresets: TEST_DAMAGE_TARGET_PRESETS,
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
      linkedBoss: overrides.linkedBoss,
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

async function openCustomEventEditor(index = 0) {
  const trigger = document.body.querySelector(`[data-testid="custom-event-edit-${index}"]`) as HTMLButtonElement | null
  expect(trigger, `expected custom-event-edit-${index}`).toBeTruthy()
  trigger!.click()
  await nextTick()
}

async function openCustomEventEditorById(eventId: string) {
  const row = document.body.querySelector(`[data-event-id="${eventId}"]`) as HTMLElement | null
  const trigger = row?.querySelector(".calc-row-edit-trigger") as HTMLButtonElement | null
  expect(trigger, `expected edit trigger for ${eventId}`).toBeTruthy()
  trigger!.click()
  await nextTick()
}

async function deleteCustomRow(index = 0) {
  const moreBtn = document.body.querySelector(`[data-testid="custom-event-more-${index}"]`) as HTMLButtonElement | null
  expect(moreBtn, `expected custom-event-more-${index}`).toBeTruthy()
  moreBtn!.click()
  await nextTick()
  const deleteItem = document.body.querySelector('[data-testid="custom-row-menu-delete"]') as HTMLButtonElement | null
  expect(deleteItem, "expected custom-row-menu-delete").toBeTruthy()
  deleteItem!.click()
  await nextTick()
}

async function clickHeaderAnomalyOption(settlementType: string) {
  const btn = document.body.querySelector('[data-testid="custom-add-anomaly-btn"]') as HTMLButtonElement | null
  expect(btn, "expected custom-add-anomaly-btn").toBeTruthy()
  btn!.click()
  await nextTick()
  const item = document.body.querySelector(`[data-testid="custom-add-anomaly-${settlementType}"]`) as HTMLButtonElement | null
  expect(item, `expected custom-add-anomaly-${settlementType}`).toBeTruthy()
  item!.click()
  await nextTick()
}

async function clickHeaderPresetAdd(groupId: string) {
  const btn = document.body.querySelector('[data-testid="custom-add-preset-btn"]') as HTMLButtonElement | null
  expect(btn, "expected custom-add-preset-btn").toBeTruthy()
  btn!.click()
  await nextTick()
  const item = document.body.querySelector(`[data-testid="custom-preset-add-${groupId}"]`) as HTMLButtonElement | null
  expect(item, `expected custom-preset-add-${groupId}`).toBeTruthy()
  item!.click()
  await nextTick()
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
    await openCustomEventEditor(0)
    selectComponentWithOption(wrapper, "crit")!.vm.$emit("update:value", "crit")
    await nextTick()
    await wrapper.setProps({ combatEffects: [] })
    expect(selectComponentWithOption(wrapper, "crit")).toBeUndefined()
    const dormant = await saveModal(wrapper)
    expect(dormant.events[0].critMode).toBe("crit")
    await wrapper.setProps({ show: false, damageConfig: dormant })
    await openModal(wrapper)
    await wrapper.setProps({ combatEffects })
    await openCustomEventEditor(0)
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
    await openCustomEventEditor(0)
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
    await openCustomEventEditor(0)
    await wrapper.findAllComponents({ name: "RadioButton" }).find(button => button.props("value") === "turbulence")!.vm.$emit("click")
    await nextTick()
    expect(turbulenceSelect(wrapper).props("value")).toBe(expected)
    expect(modalDom().get('[data-layout-field="turbulence-source"]').text()).toContain("原异常")
    expect((turbulenceSelect(wrapper).props("options") as any[]).map(option => option.label)).toEqual(turbulenceCases.map(row => row[2]))
    expect(modalDom().get('[data-testid="custom-edit-pane"] .calc-side-title').text()).toContain(`乱流 · ${label}`)
    const saved = await saveModal(wrapper)
    expect(saved.events[0]).toMatchObject({ settlementType: "turbulence", anomalyEffect: expected, elapsedSeconds: 0 })
    expect(saved.events[0]).not.toHaveProperty("anomalyVariant")
    await clickHeaderAnomalyOption("turbulence")
    expect((await saveModal(wrapper)).events[1]).toMatchObject({ anomalyEffect: expected, elapsedSeconds: 0 })
  })

  it("retains manual turbulence choices and custom labels through repeat clicks, copies and reopening", async () => {
    const wrapper = mountModal({ agent: vivian, damageConfig: {
      mode: "custom", selectedEventId: "source",
      events: [{ id: "source", kind: "anomaly", settlementType: "turbulence", anomalyEffect: "corruption", elapsedSeconds: 0.5, label: "自定义异常测试", count: 1 }],
    } })
    await openModal(wrapper)
    await openCustomEventEditor(0)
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
    await openCustomEventEditor(0)
    expect(turbulenceSelect(wrapper).props("value")).toBe("shock")
    expect(modalDom().get('[data-testid="custom-edit-pane"] .calc-side-title').text()).toContain("乱流 · 自定义异常测试")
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
    await openCustomEventEditor(0)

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
    ;(document.body.querySelector('[data-testid="calc-mode-custom"]') as HTMLButtonElement).click()
    await nextTick()
    expect(document.body.querySelector('[data-testid="velina-turbulence-note"]')).not.toBeNull()
    ;(document.body.querySelector('[data-testid="calc-mode-anomaly"]') as HTMLButtonElement).click()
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
    ;(document.body.querySelector('[data-testid="calc-mode-custom"]') as HTMLButtonElement).click()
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

    const modeTabsText = document.body.querySelector('[data-testid="calc-mode-bar"]')?.textContent ?? ""
    expect(modeTabsText).toContain("计算目标")
    expect(modeTabsText).toContain("单个技能伤害")
    expect(modeTabsText).toContain("直伤")
    expect(modeTabsText).not.toContain("贯穿伤害")
    const addButtons = Array.from(document.body.querySelectorAll(".toolbar button"))
      .map(button => button.textContent?.trim())
      .filter(text => ["添加技能", "添加贯穿", "添加异常事件", "添加技能组", "紊乱"].includes(text ?? ""))
    expect(addButtons).toEqual([])
    expect(document.body.querySelector(".calculation-event-inline-actions")).toBeNull()

    const catalogChoices = Array.from(document.body.querySelectorAll('[data-testid^="skill-pick-"]')) as HTMLButtonElement[]
    expect(catalogChoices.length).toBeGreaterThan(2)
    const targetChoice = catalogChoices.find(btn => btn.dataset.moveId === "windflower_frost")
      ?? catalogChoices.find(btn => !btn.classList.contains("is-active"))
    expect(targetChoice).toBeTruthy()
    const pickedMoveId = targetChoice!.dataset.moveId
    expect(pickedMoveId).toBeTruthy()
    targetChoice!.click()
    await nextTick()
    expect(document.body.querySelector(".calculation-readonly-tag")).toBeNull()

    const stunSwitch = wrapper.findComponent('[data-testid="event-stunned-switch"]')
    expect(stunSwitch.exists()).toBe(true)
    await stunSwitch.vm.$emit("update:value", false)
    await nextTick()

    const saved = await saveModal(wrapper)
    expect(saved.mode).toBe("single")
    expect(saved.events).toHaveLength(1)
    expect(saved.events[0].skillRef.moveId).toBe(pickedMoveId)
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

    const modeTabsText = document.body.querySelector('[data-testid="calc-mode-bar"]')?.textContent ?? ""
    expect(modeTabsText).toContain("单个技能伤害")
    expect(modeTabsText).toContain("贯穿伤害")
    expect(modeTabsText).not.toContain("直伤")
    const addButtons = Array.from(document.body.querySelectorAll(".toolbar button"))
      .map(button => button.textContent?.trim())
      .filter(text => ["添加技能", "添加贯穿", "添加异常事件", "添加技能组", "紊乱"].includes(text ?? ""))
    expect(addButtons).toEqual([])
    expect(document.body.querySelector(".calculation-event-inline-actions")).toBeNull()

    const detailTitle = document.body.querySelector(".calculation-editor-panel h3.panel-title")?.textContent ?? ""
    expect(detailTitle).toContain("贯穿 ·")

    const catalogChoices = Array.from(document.body.querySelectorAll('[data-testid^="skill-pick-"]')) as HTMLButtonElement[]
    expect(catalogChoices.length).toBeGreaterThan(2)
    const targetChoice = catalogChoices.find(btn => btn.dataset.moveId === "ink_shadow_condensing_cloud")
      ?? catalogChoices.find(btn => !btn.classList.contains("is-active"))
    expect(targetChoice).toBeTruthy()
    const pickedMoveId = targetChoice!.dataset.moveId
    expect(pickedMoveId).toBeTruthy()
    targetChoice!.click()
    await nextTick()

    const saved = await saveModal(wrapper)
    expect(saved.mode).toBe("sheer")
    expect(saved.events).toHaveLength(1)
    expect(saved.events[0].skillRef.moveId).toBe(pickedMoveId)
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
    await openCustomEventEditor(0)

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
    await openCustomEventEditor(0)

    const settlementButtons = wrapper.findAllComponents({ name: "RadioButton" })
    expect(settlementButtons.map(button => button.props("label"))).toEqual(["属性异常", "乱流", "紊乱结算", "异放"])
    expect(settlementButtons[3].props("disabled")).toBe(false)
    expect(document.body.querySelector('[data-layout-field="release-source"]')?.textContent).toContain("爱芮")
    expect(document.body.querySelector('[data-layout-field="release-source"]')?.textContent).toContain("当前面板实时读取")
    expect(document.body.querySelector('[data-layout-field="release-snapshot"]')).toBeNull()
    expect(selectComponentWithOption(wrapper, alice.id)).toBeUndefined()
    expect(document.body.querySelector('[data-layout-field="event-multiplier"]')?.textContent).toContain("684.936%")
    expect(document.body.textContent).not.toContain("异常形态")

    const explanation = document.body.querySelector(".release-explanation")?.textContent ?? ""
    expect(explanation).toContain("异放倍率说明")
    expect(explanation).toContain("局外异常掌控")
    expect(explanation).toContain("异放失衡倍率修正")
    expect(explanation).toContain("异放最终倍率")
    expect(explanation).toContain("F级倍率为每10点初始异常掌控18%")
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
    await openCustomEventEditor(0)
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
    expect(explanation).not.toContain("异放倍率提升修正")
    expect(explanation).not.toContain("异放失衡倍率修正")
    expect(document.body.querySelector('[data-layout-field="event-multiplier"]')?.textContent).toContain("131.2%")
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
    expect(document.body.querySelector('[data-layout-field="event-multiplier"]')?.textContent).toContain("170.56%")
  })

  it("shows Vivian Cinema 2 + P6 releaseMultiplierBonus independently from proficiency yield", async () => {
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
      combatEffects: [
        {
          key: "vivian.cinema_2.release_proficiency_yield",
          name: { zhCN: "薇薇安｜影画2" },
          resolvedDamageModifiers: [{
            kind: "releaseProficiencyYieldBonus",
            value: 0.3,
            appliesTo: { damageKinds: ["anomaly"], settlementTypes: ["release"] },
          }],
        },
        {
          key: "vivian.core.potential_release_multiplier",
          name: { zhCN: "薇薇安｜潜能觉醒" },
          resolvedDamageModifiers: [{
            kind: "releaseMultiplierBonus",
            value: 0.65,
            appliesTo: { damageKinds: ["anomaly"], settlementTypes: ["release"] },
          }],
        },
      ],
      releaseContext: {
        inCombatPanel: { anomalyProficiency: 328 },
        outOfCombatPanel: { anomalyProficiency: 208, anomalyMastery: 144 },
        coreSkillLevel: "F",
      },
    })
    await openModal(wrapper)

    const explanation = document.body.querySelector(".release-explanation")?.textContent ?? ""
    expect(explanation).toContain("异放精通收益修正")
    expect(explanation).toContain("× 1.3")
    expect(explanation).toContain("异放倍率提升修正")
    expect(explanation).toContain("× 1.65")
    expect(document.body.querySelector('[data-layout-field="event-multiplier"]')?.textContent).toContain("281.424%")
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
    await openCustomEventEditor(0)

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
    await openCustomEventEditor(0)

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
    await openCustomEventEditor(0)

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
    await openCustomEventEditor(0)

    expect(selectComponentWithOption(wrapper, "assault")?.props("value")).toBe("assault")
    expect(document.body.querySelector(".calculation-current-multiplier")?.textContent).toBe("713%")
    expect(document.body.textContent).not.toContain("当前倍率 -")
    expect((await saveModal(wrapper)).events[0].anomalyEffect).toBe("assault")
  })

  it("renders target events as a compact selectable table in adminDefault mode", async () => {
    const wrapper = mountModal()

    await openModal(wrapper)

    const rows = Array.from(document.body.querySelectorAll(".calc-default-row"))
    expect(rows).toHaveLength(8)
    expect(document.body.querySelector(".calc-default-table select")).toBeNull()
    const rowTitle = rows[0].querySelector(".calc-rotation-name")?.textContent?.trim() ?? ""
    expect(rowTitle).toBe("强化普攻：霜月 · 三段蓄力斩击")
    const skillRow = miyabiSkillCatalog.categories
      .flatMap((category: any) => category.moves)
      .find((move: any) => move.id === "frost_moon")
      ?.rows.find((row: any) => row.id === "charge_3")
    const expectedMultiplier = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 3 }).format(skillRow.values[11])
    expect(rows[0].textContent).toContain(`${expectedMultiplier}%`)
    expect(rowTitle).not.toContain("直伤 ·")
    expect(rowTitle).not.toContain("伤害倍率")
    rows[4].dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await nextTick()
    expect(document.body.querySelector('[data-testid="calc-default-inspector-head"]')?.textContent).toContain("紊乱 · 烈霜霜寒紊乱（星见雅）")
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
    expect(items[0].querySelector(".calc-row-mult")?.textContent?.trim()).toBe("17.825%")
    expect((items[0].querySelector(".calc-step-input") as HTMLInputElement | null)?.value).toBe("7")
    await openCustomEventEditor(0)
    expect(document.body.querySelector(".calculation-current-multiplier")?.textContent).toBe("17.825%")
    expect(document.body.textContent).not.toContain("伤害比例")
    expect(document.body.querySelector('[aria-label="事件伤害比例"]')).toBeNull()

    await openCustomEventEditor(1)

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
    expect(items[1].querySelector(".calc-row-mult")?.textContent?.trim()).toBe("1,400%")
    expect((items[1].querySelector(".calc-step-input") as HTMLInputElement | null)?.value).toBe("9")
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
    await openCustomEventEditor(0)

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
    await openCustomEventEditor(0)

    const explanation = () => document.body.querySelector(".disorder-explanation")?.textContent ?? ""
    expect(document.body.querySelector(".calculation-current-multiplier")?.textContent).toBe("562.5%")
    expect(document.body.querySelector(".calculation-event-list-item .calc-row-mult")?.textContent?.trim()).toBe("562.5%")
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
    await openCustomEventEditor(0)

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
    await openCustomEventEditor(0)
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
    await openCustomEventEditor(0)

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
    await openCustomEventEditor(0)
    expect(document.body.querySelector(".disorder-explanation")).toBeNull()
    expect(document.body.querySelector('[data-testid="anomaly-settlement-selector"]')).toBeNull()

    await openCustomEventEditor(1)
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
    const moreButton = document.body.querySelector('[data-testid="custom-event-more-0"]') as HTMLButtonElement
    expect(copyButton).toBeTruthy()
    expect(copyButton.title).toBe("复制目标事件")
    expect(moreButton).toBeTruthy()
    expect(document.body.querySelector('[data-testid="custom-add-skill-btn"]')?.textContent?.trim()).toBe("招式")
    expect(document.body.querySelector('[data-testid="custom-add-anomaly-btn"]')?.textContent?.trim()).toBe("异常")

    moreButton.click()
    await nextTick()
    expect(document.body.querySelector('[data-testid="custom-row-menu-delete"]')).toBeTruthy()

    copyButton.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await nextTick()
    expect(document.body.querySelectorAll(".calculation-event-list-item")).toHaveLength(2)

    const saved = await saveModal(wrapper)
    expect(saved.mode).toBe("custom")
    expect(saved.events).toHaveLength(2)
  })

  it("switches the active row when a complex event in adminDefault is selected while keeping simple rows static", async () => {
    const wrapper = mountModal()

    await openModal(wrapper)
    const rows = document.body.querySelectorAll(".calculation-event-select")
    expect(rows[1].tagName).toBe("DIV")
    expect(rows[1].textContent).toContain("连携技：春临")
    expect(rows[1].classList.contains("active")).toBe(false)

    expect(rows[4].tagName).toBe("BUTTON")
    rows[4].dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await nextTick()
    expect(rows[4].textContent).toContain("烈霜霜寒紊乱")
    expect(rows[4].classList.contains("active")).toBe(true)
  })

  it("renders admin default skill and anomaly events in a compact read-only table with contextual derivation", async () => {
    const wrapper = mountModal()

    await openModal(wrapper)

    expect(document.body.querySelector(".calculation-event-inline-actions")).toBeNull()
    const addButtons = Array.from(document.body.querySelectorAll(".toolbar button"))
      .filter(button => ["添加技能", "添加贯穿", "添加异常事件", "添加技能组", "紊乱"].includes(button.textContent?.trim() ?? ""))
    expect(addButtons).toHaveLength(0)
    expect(document.body.querySelector(".calculation-readonly-tag")).toBeNull()

    const rows = document.body.querySelectorAll(".calculation-event-select")
    expect(rows[0].tagName).toBe("DIV")
    expect(rows[4].tagName).toBe("BUTTON")
    expect(rows[0].textContent).toContain("强化普攻：霜月 · 三段蓄力斩击")
    expect(rows[0].textContent).toContain("普通攻击")
    expect(rows[0].textContent).toContain("×3")
    expect(rows[0].textContent).toContain("失衡")
    expect(rows[0].textContent).toContain("期望")
    const editor = document.body.querySelector(".calculation-editor-panel") as HTMLElement
    expect(editor.querySelector("input")).toBeNull()
    expect(editor.querySelector("select")).toBeNull()
    expect(editor.textContent).not.toContain("选择技能倍率")
    expect(editor.querySelector("[data-testid='calculation-fork-custom']")?.textContent).toContain("复制并编辑")
    expect(editor.querySelector("[data-testid='calc-rotation-overview']")).toBeTruthy()
    expect(document.body.querySelector('[data-testid="calc-default-inspector-head"]')).toBeNull()

    rows[4].dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await nextTick()
    // 仅点选默认表里复杂事件查看推导，不应把底栏误标为有未保存修改
    expect(document.body.querySelector(".calculation-modal-footer")?.textContent).toContain("保存前不会改动当前方案")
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

    rows[5].dispatchEvent(new MouseEvent("click", { bubbles: true }))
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

  it("renders admin default sheer events as compact read-only table rows", async () => {
    const wrapper = mountModal({
      agent: yixuan,
      skillCatalog: yixuanSkillCatalog,
      damageConfig: {
        ...clone(yixuan.defaultCalculationConfig),
        mode: "adminDefault",
      },
    })

    await openModal(wrapper)

    expect(document.body.querySelector(".calculation-readonly-tag")).toBeNull()
    const rows = [...document.body.querySelectorAll(".calc-default-row")]
    expect(rows.every(row => row.tagName === "DIV")).toBe(true)
    const targetRow = rows.find(row => row.textContent?.includes("强化特殊技：墨烬影消")) as HTMLElement
    expect(targetRow).toBeTruthy()
    const activeRowText = targetRow?.textContent ?? ""
    expect(activeRowText).toContain("强化特殊技：墨烬影消")
    expect(activeRowText).not.toContain("伤害倍率")
    expect(activeRowText).toContain("特殊技")
    expect(activeRowText).toContain("468.6%")
    expect(activeRowText).toContain("×2")
    expect(activeRowText).toContain("失衡")
    expect(activeRowText).toContain("期望")
    expect(document.body.querySelector(".calc-default-head")?.textContent).toContain("贯穿")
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

    const adminTab = document.body.querySelector('[data-testid="calc-mode-adminDefault"]') as HTMLButtonElement
    const singleTab = document.body.querySelector('[data-testid="calc-mode-single"]') as HTMLButtonElement
    expect(adminTab).toBeTruthy()
    expect(adminTab.disabled).toBe(true)
    expect(adminTab.textContent).toContain("默认方案")
    expect(adminTab.textContent).toContain("暂未配置")
    expect(singleTab.getAttribute("aria-selected")).toBe("true")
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
    await openCustomEventEditorById("miyabi_frozen_disorder")

    expect(document.body.textContent).toContain("原异常")
    expect(document.body.textContent).toContain("烈霜霜寒紊乱（星见雅）")
    expect(document.body.textContent).not.toContain("前置异常")
    expect(document.body.textContent).not.toContain("frost_frozen")
    expect(document.body.textContent).not.toContain("紊乱事件需要选择")
    expect(document.body.querySelector('[data-testid="custom-edit-pane"] .calc-side-title')?.textContent).toContain("紊乱 · 烈霜霜寒紊乱（星见雅）")
    expect(document.body.querySelector('[data-testid="custom-edit-pane"] .calc-side-title')?.textContent).not.toContain("异常紊乱")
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
    await openCustomEventEditor(0)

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
    expect(document.body.querySelector('[data-testid="custom-edit-pane"] .calc-side-title')?.textContent).toContain("紊乱 · 灼烧紊乱")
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

    await clickHeaderPresetAdd("loop")

    expect(document.body.textContent).toContain("一变")
    await openCustomEventEditor(1)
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
    await openCustomEventEditor(0)

    const countField = document.body.querySelector(".calculation-skill-group-count-field") as HTMLElement
    const selectField = document.body.querySelector(".calculation-skill-group-select-field") as HTMLElement
    const skillGroupSelect = selectComponentWithOption(wrapper, "loop")
    expect(countField.querySelector("input")?.getAttribute("value")).toBe("12")
    expect(skillGroupSelect?.props("value")).toBe("loop")
    expect(selectField.textContent).toContain("预设组合")
    expect(selectLabelsWithOption(wrapper, "loop")).toContain("2命叶变身短轴（不含归尘）")
    expect(document.body.querySelector(".calc-row-meta")?.textContent).toContain("1 项")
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
    await openCustomEventEditor(0)

    const preview = document.body.querySelector(".skill-group-child-preview") as HTMLElement
    expect(preview).toBeTruthy()
    expect(preview.textContent).toContain("组内招式明细（只读）")
    expect(preview.textContent).toContain("强化普攻：霜月")
    expect(preview.textContent).toContain("三段蓄力斩击伤害倍率")
    expect(preview.textContent).toContain("倍率")
    expect(preview.textContent).toContain("每轮 ×2")
    expect(preview.textContent).toContain("合计 ×20")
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
    await openCustomEventEditor(0)

    expect(document.body.querySelector(".skill-group-child-preview")?.textContent).toContain("三段蓄力斩击伤害倍率")
    const skillGroupSelect = selectComponentWithOption(wrapper, "ultimate")
    expect(skillGroupSelect).toBeTruthy()
    await skillGroupSelect!.vm.$emit("update:value", "ultimate")
    await nextTick()

    const preview = document.body.querySelector(".skill-group-child-preview") as HTMLElement
    expect(preview.textContent).toContain("终结技")
    expect(preview.textContent).toContain("合计 ×10")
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

    expect(document.body.querySelector(".calculation-readonly-tag")).toBeNull()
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

    expect(document.body.textContent).toContain("预设组合 · 一变")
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
    expect(document.body.textContent).toContain("一段")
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
    await openCustomEventEditor(0)
    const rowButton = document.body.querySelector('[data-testid="custom-edit-pane"] [data-testid="skill-pick-basic-windflower_opening-hit_2"]') as HTMLButtonElement | null
    expect(rowButton).toBeTruthy()
    rowButton!.click()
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
    expect(document.body.querySelector(".calc-row-mult")?.textContent?.trim()).toBe(`${expectedRow.values[11]}%`)

    await wrapper.setProps({
      skillLevels: { basic: 1, dodge: 12, assist: 12, special: 12, chain: 12, core_skill: "F" },
    })
    await nextTick()

    expect(document.body.querySelector(".calc-row-mult")?.textContent?.trim()).toBe(`${expectedRow.values[0]}%`)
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

  it.each([
    [{ min: 2, default: 3 }, 4, 4],
    [{ min: 2, max: 5, default: 3 }, 4, 4],
    [{ min: 2, max: 5, default: 3 }, 7, 3],
    [{ min: 0, max: 0, default: 0 }, 1, 0],
  ] as const)("preserves valid counts when selecting a row with range %j", async (range, count, expected) => {
    const skillCatalog = structuredClone(miyabiSkillCatalog)
    const target = skillCatalog.categories[0].moves[0].rows.find((row: any) => row.id === "hit_2")
    target.eventCountRange = range
    const wrapper = mountModal({
      skillCatalog,
      damageConfig: { mode: "custom", selectedEventId: "old",
        events: [{ id: "old", kind: "direct", count, critMode: "expected", skillMultiplier: 100 }] },
    })
    await openModal(wrapper)
    await openCustomEventEditor(0)
    const button = document.body.querySelector<HTMLButtonElement>(
      '[data-testid="custom-edit-pane"] [data-testid="skill-pick-basic-windflower_opening-hit_2"]',
    )!
    button.click()
    await nextTick()
    const saved = await saveModal(wrapper)
    expect(saved.events[0].skillRef.rowId).toBe("hit_2")
    expect(saved.events[0].count).toBe(expected)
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
    const countInput = document.body.querySelector(".calc-step-input") as HTMLInputElement | null
    expect(countInput?.getAttribute("max")).toBe("6")
    expect(countInput?.value).toBe("6")
    const saved = await saveModal(wrapper)
    expect(saved.events[0].count).toBe(6)
    await wrapper.setProps({ show: false, damageConfig: saved })
    await openModal(wrapper)
    expect((document.body.querySelector(".calc-step-input") as HTMLInputElement).value).toBe("6")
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
    const addSharpButton = document.body.querySelector('[data-testid="custom-add-skill-btn"]') as HTMLButtonElement
    expect(addSharpButton.textContent?.trim()).toBe("招式（锐化）")
    addSharpButton.click()
    await nextTick()
    ;(document.body.querySelector('[data-testid^="skill-pick-"]') as HTMLButtonElement).click()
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
    const addSheerButton = document.body.querySelector('[data-testid="custom-add-skill-btn"]') as HTMLButtonElement
    expect(addSheerButton.textContent?.trim()).toBe("招式（贯穿）")
    addSheerButton.click()
    await nextTick()
    ;(document.body.querySelector('[data-testid^="skill-pick-"]') as HTMLButtonElement).click()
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
  await openCustomEventEditorById("yanagi_ex_polarized_disorder")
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
  await openCustomEventEditorById("yanagi_ex_polarized_disorder")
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
      presetId: "normal-boss",
      defense: 952.8,
      stunMultiplierPercent: 150,
      resistanceByElement: { physical: 0, fire: 0, ice: 0, electric: 0, ether: 0, wind: 0 },
    },
    damageElement: "fire",
    saveHandler,
  })
  await openModal(wrapper)

  // 敌方目标默认常驻展开，无折叠切换按钮
  const inlineTarget = document.body.querySelector("[data-testid='calculation-inline-target']") as HTMLElement
  expect(inlineTarget).toBeTruthy()
  expect(document.body.querySelector("[data-testid='calculation-target-toggle']")).toBeNull()
  expect(document.body.querySelector("[data-testid='calculation-target-editor']")).toBeTruthy()
  expect(inlineTarget.textContent).toContain("敌方目标")
  const targetPanel = wrapper.findComponent({ name: "EnemyTargetConfigPanel" })
  expect((targetPanel.props("targetConfig") as any).defense).toBe(952.8)
  targetPanel.vm.$emit("update:targetConfig", {
    presetId: "custom",
    defense: 1120,
    stunMultiplierPercent: 180,
    resistanceByElement: { physical: 0, fire: 20, ice: 0, electric: 0, ether: 0, wind: 0 },
  })
  await nextTick()
  expect(document.body.querySelector(".calculation-modal-footer")?.textContent).toContain("有未保存修改")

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
    stunMultiplierPercent: 180,
  })
  expect(wrapper.emitted("update:show")?.at(-1)).toEqual([false])
  wrapper.unmount()
})

it("supports 1-click fork from adminDefault to custom, event reordering, bulk stun toggles, and dirty footer hint", async () => {
  const wrapper = mountModal()
  await openModal(wrapper)

  expect(document.body.querySelector(".calculation-modal-footer")?.textContent).toContain("保存前不会改动当前方案")
  const initialCount = document.body.querySelectorAll(".calc-default-row").length
  expect(initialCount).toBeGreaterThan(2)

  // 一键复制并编辑：保留全部事件、显示轻提示并切到自定义编辑态
  ;(document.body.querySelector("[data-testid='calculation-fork-custom']") as HTMLButtonElement).click()
  await nextTick()
  expect(document.body.querySelector(".calculation-readonly-tag")).toBeNull()
  expect(document.body.querySelector("[data-testid='calc-fork-notice']")?.textContent).toContain("已复制默认方案")
  expect(document.body.querySelectorAll(".calculation-event-list-item")).toHaveLength(initialCount)
  expect(document.body.querySelector(".calculation-modal-footer")?.textContent).toContain("有未保存修改")

  // 下移第 1 个事件 -> 原第 1 项与原第 2 项对调
  const titlesBefore = [...document.body.querySelectorAll(".calc-row-name")].map(el => el.textContent?.trim())
  const moveDownButtons = [...document.body.querySelectorAll("button[aria-label='下移目标事件']")] as HTMLButtonElement[]
  expect(moveDownButtons.length).toBe(initialCount)
  moveDownButtons[0].click()
  await nextTick()
  const titlesAfter = [...document.body.querySelectorAll(".calc-row-name")].map(el => el.textContent?.trim())
  expect(titlesAfter[0]).toBe(titlesBefore[1])
  expect(titlesAfter[1]).toBe(titlesBefore[0])

  // 一键全非失衡 / 全失衡
  ;(document.body.querySelector("[data-testid='calc-bulk-stun-off']") as HTMLButtonElement).click()
  await nextTick()
  const savedOff = await saveModal(wrapper)
  expect(savedOff.mode).toBe("custom")
  expect(savedOff.events.every((e: any) => e.stunned === false)).toBe(true)
  wrapper.unmount()
})

it("preserves custom mode drafts across mode switches inside one modal session and hides redundant single-row fields", async () => {
  const sunbringer = (agentsData as any).agents.find((agent: any) => agent.id === "sunbringer")
  const sunbringerSkills = (agentSkillsData as any).agentSkills.find((skill: any) => skill.id === "sunbringer")
  const wrapper = mountModal({
    agent: sunbringer,
    skillCatalog: sunbringerSkills,
    damageConfig: { ...clone(sunbringer.defaultCalculationConfig), mode: "adminDefault" },
  })
  await openModal(wrapper)

  // 1) 默认循环紧凑表隐藏单行招式的「/ 伤害倍率」，多行招式仅留短段名（如 · 毁伤）
  const tableText = document.body.querySelector("[data-testid='calc-rotation-overview']")?.textContent ?? ""
  expect(tableText).not.toContain("伤害倍率")
  expect(tableText).toContain("普通攻击：斩棘 · 毁伤")

  // 2) 进入自定义并删除 1 项事件
  ;(document.body.querySelector("[data-testid='calculation-fork-custom']") as HTMLButtonElement).click()
  await nextTick()
  expect(document.body.querySelector('[data-layout-field="skill-row"]')).toBeNull()
  const beforeCount = document.body.querySelectorAll(".calculation-event-list-item").length
  await deleteCustomRow(0)
  expect(document.body.querySelectorAll(".calculation-event-list-item")).toHaveLength(beforeCount - 1)

  // 3) 切去「单个技能伤害（锐化伤害）」和「异常伤害」再切回「自定义循环」，保留刚才编辑的自定义草稿
  const modeBar = document.body.querySelector('[data-testid="calc-mode-bar"]') as HTMLElement
  expect(modeBar.textContent).toContain("单个技能伤害")
  expect(modeBar.textContent).toContain("锐化伤害")
  expect(modeBar.textContent).toContain("属性异常 / 紊乱 / 乱流")
  ;(document.body.querySelector('[data-testid="calc-mode-sharp"]') as HTMLButtonElement).click()
  await nextTick()
  ;(document.body.querySelector('[data-testid="calc-mode-anomaly"]') as HTMLButtonElement).click()
  await nextTick()
  ;(document.body.querySelector('[data-testid="calc-mode-custom"]') as HTMLButtonElement).click()
  await nextTick()
  expect(document.body.querySelectorAll(".calculation-event-list-item")).toHaveLength(beforeCount - 1)

  // 4) 已编辑过自定义草稿后，切回默认方案点「复制并编辑」应弹出防覆盖确认，支持「保留原草稿」或「覆盖并复制」
  ;(document.body.querySelector('[data-testid="calc-mode-adminDefault"]') as HTMLButtonElement).click()
  await nextTick()
  ;(document.body.querySelector("[data-testid='calculation-fork-custom']") as HTMLButtonElement).click()
  await nextTick()
  expect(document.body.querySelector("[data-testid='calc-confirm-overwrite-custom']")).toBeTruthy()
  ;(document.body.querySelector("[data-testid='calc-confirm-overwrite-resume']") as HTMLButtonElement).click()
  await nextTick()
  expect(document.body.querySelectorAll(".calculation-event-list-item")).toHaveLength(beforeCount - 1)

  ;(document.body.querySelector('[data-testid="calc-mode-adminDefault"]') as HTMLButtonElement).click()
  await nextTick()
  ;(document.body.querySelector("[data-testid='calculation-fork-custom']") as HTMLButtonElement).click()
  await nextTick()
  ;(document.body.querySelector("[data-testid='calc-confirm-overwrite-yes']") as HTMLButtonElement).click()
  await nextTick()
  expect(document.body.querySelectorAll(".calculation-event-list-item")).toHaveLength(beforeCount)
  wrapper.unmount()
})

it("handles 4A linked Boss target inside Step 4 with change-boss navigation and draft detachBoss save", async () => {
  const saveHandler = vi.fn().mockResolvedValue(undefined)
  const wrapper = mountModal({
    targetConfig: {
      presetId: "boss",
      defense: 476.4,
      stunMultiplierPercent: 150,
      resistanceByElement: { physical: 20, fire: -20, ice: 0, electric: 0, ether: 0, wind: -20 },
    },
    linkedBoss: {
      id: "boss.replica_v3_3",
      name: "复写体·猎血清道夫",
      period: "危局强袭战 · 3.3版本第2期",
      icon: "",
      defense: 476.4,
      resistanceByElement: { physical: 20, fire: -20, ice: 0, electric: 0, ether: 0, wind: -20 },
    },
    damageElement: "fire",
    saveHandler,
  })
  await openModal(wrapper)

  // Boss 联动目标直接常驻展开，无折叠切换按钮
  const inlineTarget = document.body.querySelector("[data-testid='calculation-inline-target']") as HTMLElement
  expect(document.body.querySelector("[data-testid='calculation-target-toggle']")).toBeNull()
  expect(document.body.querySelector("[data-testid='enemy-target-boss-linked']")).toBeTruthy()
  expect(inlineTarget.textContent).toContain("跟随 Boss")
  expect(inlineTarget.textContent).toContain("复写体·猎血清道夫")
  expect(inlineTarget.textContent).toContain("476.4")
  expect(inlineTarget.textContent).toContain("-20%")

  // 无未保存修改时点击更换 Boss 直接发出 change-boss 事件
  ;(document.body.querySelector("[data-testid='target-change-boss']") as HTMLButtonElement).click()
  await nextTick()
  expect(wrapper.emitted("change-boss")).toHaveLength(1)

  // 有未保存修改时点击更换 Boss 先弹出确认条，避免静默丢草稿
  ;(document.body.querySelector('[data-testid="calc-mode-single"]') as HTMLButtonElement).click()
  await nextTick()
  ;(document.body.querySelector("[data-testid='target-change-boss']") as HTMLButtonElement).click()
  await nextTick()
  expect(document.body.querySelector("[data-testid='calc-confirm-change-boss']")).toBeTruthy()
  expect(wrapper.emitted("change-boss")).toHaveLength(1)
  ;(document.body.querySelector("[data-testid='calc-confirm-change-boss-yes']") as HTMLButtonElement).click()
  await nextTick()
  expect(wrapper.emitted("change-boss")).toHaveLength(2)

  // 点击改为自定义后草稿解除 Boss 联动，准确归位预设且绝不出现裸字符串 "boss" 或多余自定义防御输入框
  ;(document.body.querySelector("[data-testid='target-detach-boss']") as HTMLButtonElement).click()
  await nextTick()
  expect(document.body.querySelector("[data-testid='enemy-target-boss-linked']")).toBeNull()
  expect(inlineTarget.textContent).not.toContain("跟随 Boss")
  const presetSelectEl = document.body.querySelector("[data-testid='target-preset-select']") as HTMLElement
  expect(presetSelectEl).toBeTruthy()
  expect(presetSelectEl.textContent).toContain("476.4")
  expect(presetSelectEl.textContent?.trim()).not.toBe("boss")
  const presetSelectComp = wrapper.findAllComponents({ name: "Select" })
    .find(select => select.attributes("data-testid") === "target-preset-select")!
  expect(presetSelectComp.props("value")).toBe("taichu-nightmare")
  expect(document.body.querySelector("[data-testid='target-defense-input']")).toBeNull()

  const saveBtn = [...document.body.querySelectorAll("button")].find(btn => btn.textContent?.trim() === "保存配置") as HTMLButtonElement
  saveBtn.click()
  await flushPromises()
  expect(saveHandler).toHaveBeenCalledTimes(1)
  expect(saveHandler.mock.calls[0][0].detachBoss).toBe(true)
  expect(saveHandler.mock.calls[0][0].targetConfig.presetId).toBe("taichu-nightmare")
  expect(saveHandler.mock.calls[0][0].targetConfig.defense).toBe(476.4)
  wrapper.unmount()
})

it("maps 952.8 Boss to normal-boss preset and non-preset Boss defense to custom without exposing raw 'boss'", async () => {
  const normalWrapper = mountModal({
    targetConfig: {
      presetId: "boss",
      defense: 952.8,
      stunMultiplierPercent: 150,
      resistanceByElement: { physical: 0, fire: 0, ice: -20, electric: 0, ether: 0, wind: 0 },
    },
    linkedBoss: {
      id: "boss.normal_v3",
      name: "常规危局 Boss",
      defense: 952.8,
      resistanceByElement: { physical: 0, fire: 0, ice: -20, electric: 0, ether: 0, wind: 0 },
    },
    damageElement: "ice",
  })
  await openModal(normalWrapper)
  ;(document.body.querySelector("[data-testid='target-detach-boss']") as HTMLButtonElement).click()
  await nextTick()
  const normalSelectEl = document.body.querySelector("[data-testid='target-preset-select']") as HTMLElement
  expect(normalSelectEl.textContent).toContain("952.8")
  expect(normalSelectEl.textContent?.trim()).not.toBe("boss")
  const normalSelectComp = normalWrapper.findAllComponents({ name: "Select" })
    .find(select => select.attributes("data-testid") === "target-preset-select")!
  expect(normalSelectComp.props("value")).toBe("normal-boss")
  expect(document.body.querySelector("[data-testid='target-defense-input']")).toBeNull()
  normalWrapper.unmount()

  const customDefWrapper = mountModal({
    targetConfig: {
      presetId: "boss",
      defense: 720,
      stunMultiplierPercent: 150,
      resistanceByElement: { physical: 0, fire: 0, ice: 0, electric: 0, ether: 0, wind: 0 },
    },
    linkedBoss: {
      id: "boss.special_720",
      name: "特殊防御 Boss",
      defense: 720,
      resistanceByElement: { physical: 0, fire: 0, ice: 0, electric: 0, ether: 0, wind: 0 },
    },
    damageElement: "fire",
  })
  await openModal(customDefWrapper)
  ;(document.body.querySelector("[data-testid='target-detach-boss']") as HTMLButtonElement).click()
  await nextTick()
  const customSelectEl = document.body.querySelector("[data-testid='target-preset-select']") as HTMLElement
  expect(customSelectEl.textContent).toContain("自定义")
  expect(customSelectEl.textContent?.trim()).not.toBe("boss")
  const customSelectComp = customDefWrapper.findAllComponents({ name: "Select" })
    .find(select => select.attributes("data-testid") === "target-preset-select")!
  expect(customSelectComp.props("value")).toBe("custom")
  const defInputWrap = document.body.querySelector("[data-testid='target-defense-input']") as HTMLElement
  expect(defInputWrap).toBeTruthy()
  const defNativeInput = (defInputWrap.tagName === "INPUT" ? defInputWrap : defInputWrap.querySelector("input")) as HTMLInputElement
  expect(Number(defNativeInput.value)).toBe(720)
  customDefWrapper.unmount()
})

it("supports arrow-key navigation across calculation target cards and dynamic anomaly subtitles", async () => {
  const velina = (agentsData as any).agents.find((agent: any) => agent.id === "velina")
  const velinaSkills = (agentSkillsData as any).agentSkills.find((skill: any) => skill.id === "velina")
  const wrapper = mountModal({
    agent: velina,
    skillCatalog: velinaSkills,
    damageConfig: { ...clone(velina.defaultCalculationConfig), mode: "adminDefault" },
  })
  await openModal(wrapper)

  const anomalyTab = document.body.querySelector('[data-testid="calc-mode-anomaly"]') as HTMLButtonElement
  expect(anomalyTab.textContent).toContain("异常伤害")
  expect(anomalyTab.textContent).toContain("风化 / 异放")

  const adminTab = document.body.querySelector('[data-testid="calc-mode-adminDefault"]') as HTMLButtonElement
  adminTab.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }))
  await nextTick()
  const singleTab = document.body.querySelector('[data-testid="calc-mode-single"]') as HTMLButtonElement
  expect(singleTab.getAttribute("aria-selected")).toBe("true")
  expect(singleTab.textContent).toContain("单个技能伤害")
  wrapper.unmount()
})

describe("方案 X+ 自定义循环交互与约束", () => {
  const sunbringer = (agentsData as any).agents.find((agent: any) => agent.id === "sunbringer")
  const sunbringerSkills = (agentSkillsData as any).agentSkills.find((skill: any) => skill.id === "sunbringer")

  it("opens non-empty custom rotation full-width, keeps inline edits from stealing the right pane, and restores prior pane on Esc", async () => {
    const wrapper = mountModal({
      agent: sunbringer,
      skillCatalog: sunbringerSkills,
      damageConfig: { ...clone(sunbringer.defaultCalculationConfig), mode: "custom" },
    })
    await openModal(wrapper)

    // 1) 非空自定义循环默认全宽，不触发误报“有未保存修改”
    expect(document.body.querySelector('[data-testid="custom-right-pane"]')).toBeNull()
    expect(document.body.querySelector(".calculation-modal-footer")?.textContent).toContain("保存前不会改动当前方案")

    // 2) 行内增减次数、切失衡不打开右侧面板
    const plusBtn = document.body.querySelector('[aria-label="增加次数"]') as HTMLButtonElement
    plusBtn.click()
    await nextTick()
    expect(document.body.querySelector('[data-testid="custom-right-pane"]')).toBeNull()
    expect((document.body.querySelector(".calc-step-input") as HTMLInputElement).value).toBe("2")

    const stunBtn = document.body.querySelector('[data-testid="custom-event-stun-0"]') as HTMLButtonElement
    expect(stunBtn.textContent?.trim()).toBe("失衡")
    stunBtn.click()
    await nextTick()
    expect(stunBtn.textContent?.trim()).toBe("未失衡")
    expect(document.body.querySelector('[data-testid="custom-right-pane"]')).toBeNull()

    // 3) 点选事件名打开右侧编辑态，改锐化暴击模式后在行内显示真实非默认短标，按 Esc 返回全宽列表
    await openCustomEventEditor(0)
    expect(document.body.querySelector('[data-testid="custom-edit-pane"]')).toBeTruthy()
    const critSelect = selectComponentWithOption(wrapper, "lacerationCrit")
    expect(critSelect).toBeTruthy()
    await critSelect!.vm.$emit("update:value", "lacerationCrit")
    await nextTick()
    expect(document.body.querySelector(".calc-row-crit-tag")?.textContent?.trim()).toBe("二次锐暴")

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
    await nextTick()
    expect(document.body.querySelector('[data-testid="custom-right-pane"]')).toBeNull()
    expect(wrapper.emitted("update:show")).toBeUndefined()

    // 4) 先开目录再点事件编辑，返回后恢复回目录态并保留筛选条件
    ;(document.body.querySelector('[data-testid="custom-add-skill-btn"]') as HTMLButtonElement).click()
    await nextTick()
    expect(document.body.querySelector('[data-testid="custom-catalog-pane"]')).toBeTruthy()
    const searchInput = document.body.querySelector('[data-testid="skill-catalog-search"] input') as HTMLInputElement
    searchInput.value = "毁伤"
    searchInput.dispatchEvent(new Event("input", { bubbles: true }))
    await nextTick()
    await openCustomEventEditor(1)
    expect(document.body.querySelector('[data-testid="custom-edit-pane"]')).toBeTruthy()
    ;(document.body.querySelector('[data-testid="custom-edit-back-btn"]') as HTMLButtonElement).click()
    await nextTick()
    expect(document.body.querySelector('[data-testid="custom-catalog-pane"]')).toBeTruthy()
    expect((document.body.querySelector('[data-testid="skill-catalog-search"] input') as HTMLInputElement).value).toBe("毁伤")
  })

  it("allows deleting the last event to an empty custom draft, auto-opens catalog, disables save, and adds directly by Chinese search", async () => {
    const wrapper = mountModal({
      agent: sunbringer,
      skillCatalog: sunbringerSkills,
      damageConfig: {
        mode: "custom",
        selectedEventId: "only-one",
        events: [clone(sunbringer.defaultCalculationConfig.events[0])],
      },
    })
    await openModal(wrapper)

    await deleteCustomRow(0)
    expect(document.body.querySelector('[data-testid="calc-empty-custom-state"]')).toBeTruthy()
    expect(document.body.querySelector('[data-testid="custom-catalog-pane"]')).toBeTruthy()
    const saveButton = Array.from(document.body.querySelectorAll("button"))
      .find(button => button.textContent?.trim() === "保存配置") as HTMLButtonElement
    expect(saveButton.disabled).toBe(true)

    // 跨全部分类直接搜中文段名“毁伤”，绝不泄露英文 rowId
    const searchInput = document.body.querySelector('[data-testid="skill-catalog-search"] input') as HTMLInputElement
    searchInput.value = "毁伤"
    searchInput.dispatchEvent(new Event("input", { bubbles: true }))
    await nextTick()
    expect(document.body.textContent).not.toContain("maim")
    expect(document.body.textContent).not.toContain("damage_1")

    const pickBtn = document.body.querySelector('[data-testid^="skill-pick-"]') as HTMLButtonElement
    expect(pickBtn).toBeTruthy()
    pickBtn.click()
    await nextTick()

    expect(document.body.querySelectorAll(".calculation-event-list-item")).toHaveLength(1)
    expect(saveButton.disabled).toBe(false)
    const saved = await saveModal(wrapper)
    expect(saved.events).toHaveLength(1)
    expect(saved.events[0].skillRef.rowId).toBe("maim")
  })

  it("advances insert-after anchor sequentially on consecutive catalog picks", async () => {
    const events = clone(sunbringer.defaultCalculationConfig.events.slice(0, 2))
    const wrapper = mountModal({
      agent: sunbringer,
      skillCatalog: sunbringerSkills,
      damageConfig: { mode: "custom", selectedEventId: events[0].id, events },
    })
    await openModal(wrapper)

    ;(document.body.querySelector('[data-testid="custom-event-more-0"]') as HTMLButtonElement).click()
    await nextTick()
    ;(document.body.querySelector('[data-testid="custom-row-menu-insert-after"]') as HTMLButtonElement).click()
    await nextTick()
    expect(document.body.querySelector('[data-testid="custom-insert-anchor"]')?.textContent).toContain("#1")

    const picks = Array.from(document.body.querySelectorAll('[data-testid^="skill-pick-"]')) as HTMLButtonElement[]
    expect(picks.length).toBeGreaterThanOrEqual(2)
    picks[0].click()
    await nextTick()
    expect(document.body.querySelector('[data-testid="custom-insert-anchor"]')?.textContent).toContain("#2")
    picks[1].click()
    await nextTick()
    expect(document.body.querySelector('[data-testid="custom-insert-anchor"]')?.textContent).toContain("#3")

    const saved = await saveModal(wrapper)
    expect(saved.events).toHaveLength(4)
    expect(saved.events[0].id).toBe(events[0].id)
    expect(saved.events[3].id).toBe(events[1].id)
  })

  it("previews preset skill groups and inherits unanimous non-stunned state for Sunbringer's pre-stun combo", async () => {
    const wrapper = mountModal({
      agent: sunbringer,
      skillCatalog: sunbringerSkills,
      damageConfig: {
        mode: "custom",
        selectedEventId: sunbringer.defaultCalculationConfig.events[0].id,
        events: [clone(sunbringer.defaultCalculationConfig.events[0])],
      },
    })
    await openModal(wrapper)

    const presetBtn = document.body.querySelector('[data-testid="custom-add-preset-btn"]') as HTMLButtonElement
    expect(presetBtn).toBeTruthy()
    expect(presetBtn.textContent).toContain("预设组合 4")
    presetBtn.click()
    await nextTick()

    const presetMenu = document.body.querySelector('[data-testid="custom-preset-menu"]') as HTMLElement
    expect(presetMenu).toBeTruthy()
    const preStunCard = Array.from(presetMenu.querySelectorAll(".calc-preset-card"))
      .find(card => card.textContent?.includes("失衡前常规招式")) as HTMLElement
    expect(preStunCard).toBeTruthy()
    expect(preStunCard.textContent).toContain("13 项")
    expect(preStunCard.textContent).toContain("非失衡")

    // 展开预览子事件
    const previewToggle = preStunCard.querySelector(".calc-preset-preview-btn") as HTMLButtonElement
    previewToggle.click()
    await nextTick()
    expect(preStunCard.querySelectorAll(".calc-preset-detail-list li").length).toBe(13)

    // 添加该预设组合，应继承组内一致的 stunned: false
    const addPresetBtn = preStunCard.querySelector('[data-testid^="custom-preset-add-"]') as HTMLButtonElement
    addPresetBtn.click()
    await nextTick()

    expect(document.body.querySelector('[data-testid="custom-event-stun-1"]')?.textContent?.trim()).toBe("未失衡")
    const saved = await saveModal(wrapper)
    expect(saved.events[1].kind).toBe("skillGroup")
    expect(saved.events[1].stunned).toBe(false)
  })

  it("asks confirmation before switching an anomaly inside a multi-event custom rotation to Luminescence", async () => {
    const wrapper = mountModal({
      agent: dan,
      damageConfig: {
        mode: "custom",
        selectedEventId: "e-anom",
        events: [
          { id: "e-direct", kind: "direct", skillMultiplier: 100, count: 1, stunned: true },
          { id: "e-anom", kind: "anomaly", settlementType: "attribute", anomalyEffect: "assault", count: 1, stunned: true },
        ],
      },
    })
    await openModal(wrapper)
    await openCustomEventEditor(1)

    const lumBtn = wrapper.findAllComponents({ name: "RadioButton" })
      .find(button => button.props("value") === "luminescence")
    expect(lumBtn).toBeTruthy()
    await lumBtn!.vm.$emit("click")
    await nextTick()

    // 弹出确认条，未确认前不清空原多事件草稿
    expect(document.body.querySelector('[data-testid="calc-confirm-switch-luminescence"]')).toBeTruthy()
    expect(document.body.querySelectorAll(".calculation-event-list-item")).toHaveLength(2)

    // 确认后切换为单独耀变评分模型
    ;(document.body.querySelector('[data-testid="calc-confirm-luminescence-yes"]') as HTMLButtonElement).click()
    await nextTick()
    expect(wrapper.findComponent(LuminescenceEventEditor).exists()).toBe(true)
    const saved = await saveModal(wrapper)
    expect(saved.events).toHaveLength(1)
    expect(saved.events[0].settlementType).toBe("luminescence")
  })

  it("enforces strict layered Esc order: floating menu -> edit pane -> catalog pane -> modal close", async () => {
    const wrapper = mountModal({
      agent: sunbringer,
      skillCatalog: sunbringerSkills,
      damageConfig: { ...clone(sunbringer.defaultCalculationConfig), mode: "custom" },
    })
    await openModal(wrapper)

    // 先打开右侧目录，再打开编辑态，再打开行操作浮层菜单
    ;(document.body.querySelector('[data-testid="custom-add-skill-btn"]') as HTMLButtonElement).click()
    await nextTick()
    await openCustomEventEditor(0)
    ;(document.body.querySelector('[data-testid="custom-event-more-0"]') as HTMLButtonElement).click()
    await nextTick()
    expect(document.body.querySelector('[data-testid="custom-row-more-menu"]')).toBeTruthy()
    expect(document.body.querySelector('[data-testid="custom-edit-pane"]')).toBeTruthy()

    // 第 1 次 Esc：仅关闭浮层菜单，保留编辑面板
    const esc1 = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })
    document.dispatchEvent(esc1)
    await nextTick()
    expect(esc1.defaultPrevented).toBe(true)
    expect(document.body.querySelector('[data-testid="custom-row-more-menu"]')).toBeNull()
    expect(document.body.querySelector('[data-testid="custom-edit-pane"]')).toBeTruthy()

    // 第 2 次 Esc：关闭编辑面板并恢复回先前的招式目录面板
    const esc2 = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })
    document.dispatchEvent(esc2)
    await nextTick()
    expect(esc2.defaultPrevented).toBe(true)
    expect(document.body.querySelector('[data-testid="custom-edit-pane"]')).toBeNull()
    expect(document.body.querySelector('[data-testid="custom-catalog-pane"]')).toBeTruthy()

    // 第 3 次 Esc：非空循环下收起招式目录恢复全宽循环表
    const esc3 = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })
    document.dispatchEvent(esc3)
    await nextTick()
    expect(esc3.defaultPrevented).toBe(true)
    expect(document.body.querySelector('[data-testid="custom-right-pane"]')).toBeNull()

    // 第 4 次 Esc：浮层与侧栏均已关闭，不再拦截 Esc，交由外层弹窗关闭
    const esc4 = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })
    document.dispatchEvent(esc4)
    await nextTick()
    expect(esc4.defaultPrevented).toBe(false)
  })

  it("retains drafts across all 4 calculation modes within one session and handles cancel/resume branches of all 3 confirmation banners", async () => {
    const wrapper = mountModal({
      agent: dan,
      damageConfig: { ...clone(dan.defaultCalculationConfig), mode: "adminDefault" },
      targetConfig: {
        presetId: "taichu-nightmare",
        defense: 476.4,
        stunMultiplierPercent: 150,
        resistanceByElement: { physical: 20, fire: -20, ice: 0, electric: 0, ether: 0, wind: -20 },
      },
      linkedBoss: {
        id: "boss.replica_v3_3",
        name: "复写体·猎血清道夫",
        period: "危局强袭战 · 3.3版本第2期",
        icon: "",
        defense: 476.4,
        resistanceByElement: { physical: 20, fire: -20, ice: 0, electric: 0, ether: 0, wind: -20 },
      },
    })
    await openModal(wrapper)

    // 切到单技能模式修改次数为 4
    ;(document.body.querySelector('[data-testid="calc-mode-single"]') as HTMLButtonElement).click()
    await nextTick()
    const singleCountInput = wrapper.findAllComponents(NInputNumber)
      .find(input => input.attributes("aria-label") === "事件次数")!
    await singleCountInput.vm.$emit("update:value", 4)
    await nextTick()

    // 切到异常模式修改触发次数为 3
    ;(document.body.querySelector('[data-testid="calc-mode-anomaly"]') as HTMLButtonElement).click()
    await nextTick()
    const procInput = wrapper.findAllComponents(NInputNumber)
      .find(input => input.attributes("aria-label") === "异常触发次数")!
    await procInput.vm.$emit("update:value", 3)
    await nextTick()

    // 切回单技能模式，先前草稿次数 4 应完整保留
    ;(document.body.querySelector('[data-testid="calc-mode-single"]') as HTMLButtonElement).click()
    await nextTick()
    const restoredSingleCount = wrapper.findAllComponents(NInputNumber)
      .find(input => input.attributes("aria-label") === "事件次数")!
    expect(restoredSingleCount.props("value")).toBe(4)

    // 横幅 1（changeBoss）：点击更换 Boss 触发确认，点「留在此处」关闭横幅且不发出 change-boss
    ;(document.body.querySelector("[data-testid='target-change-boss']") as HTMLButtonElement).click()
    await nextTick()
    expect(document.body.querySelector("[data-testid='calc-confirm-change-boss']")).toBeTruthy()
    const stayBtn = Array.from(document.body.querySelectorAll("[data-testid='calc-confirm-change-boss'] button"))
      .find(btn => btn.textContent?.trim() === "留在此处") as HTMLButtonElement
    stayBtn.click()
    await nextTick()
    expect(document.body.querySelector("[data-testid='calc-confirm-change-boss']")).toBeNull()
    expect(wrapper.emitted("change-boss")).toBeUndefined()

    // 切到自定义循环并添加 2 个事件，触发 switchLuminescence 确认条后点「取消」保留多事件
    ;(document.body.querySelector('[data-testid="calc-mode-custom"]') as HTMLButtonElement).click()
    await nextTick()
    await clickHeaderAnomalyOption("attribute")
    await openCustomEventEditor(1)
    const lumBtn = wrapper.findAllComponents({ name: "RadioButton" })
      .find(button => button.props("value") === "luminescence")!
    await lumBtn.vm.$emit("click")
    await nextTick()
    expect(document.body.querySelector('[data-testid="calc-confirm-switch-luminescence"]')).toBeTruthy()
    const cancelLumBtn = Array.from(document.body.querySelectorAll('[data-testid="calc-confirm-switch-luminescence"] button'))
      .find(btn => btn.textContent?.trim() === "取消") as HTMLButtonElement
    cancelLumBtn.click()
    await nextTick()
    expect(document.body.querySelector('[data-testid="calc-confirm-switch-luminescence"]')).toBeNull()
    expect(document.body.querySelectorAll(".calculation-event-list-item")).toHaveLength(2)

    // 切回异常模式再确认先前触发次数 3 仍保留
    ;(document.body.querySelector('[data-testid="calc-mode-anomaly"]') as HTMLButtonElement).click()
    await nextTick()
    const restoredProc = wrapper.findAllComponents(NInputNumber)
      .find(input => input.attributes("aria-label") === "异常触发次数")!
    expect(restoredProc.props("value")).toBe(3)
  })

  it("yields capture-phase Escape to an open Naive UI dropdown before closing the edit pane", async () => {
    const wrapper = mountModal({
      agent: sunbringer,
      skillCatalog: sunbringerSkills,
      damageConfig: { ...clone(sunbringer.defaultCalculationConfig), mode: "custom" },
    })
    await openModal(wrapper)
    await openCustomEventEditor(0)
    expect(document.body.querySelector('[data-testid="custom-edit-pane"]')).toBeTruthy()

    const fakeSelectMenu = document.createElement("div")
    fakeSelectMenu.className = "n-base-select-menu n-select-menu"
    document.body.appendChild(fakeSelectMenu)
    try {
      // 第一次按 Esc：内层 NSelect 下拉打开时直接放行，不关闭编辑面板
      const firstEsc = new KeyboardEvent("keydown", { key: "Escape", cancelable: true, bubbles: true })
      document.dispatchEvent(firstEsc)
      await nextTick()
      expect(firstEsc.defaultPrevented).toBe(false)
      expect(document.body.querySelector('[data-testid="custom-edit-pane"]')).toBeTruthy()

      // 内层下拉进入退场态（leave-active）或隐藏后，第二次按 Esc 正常关闭编辑面板
      fakeSelectMenu.classList.add("fade-in-scale-up-transition-leave-active")
      const secondEsc = new KeyboardEvent("keydown", { key: "Escape", cancelable: true, bubbles: true })
      document.dispatchEvent(secondEsc)
      await nextTick()
      expect(secondEsc.defaultPrevented).toBe(true)
      expect(document.body.querySelector('[data-testid="custom-edit-pane"]')).toBeNull()
    } finally {
      fakeSelectMenu.remove()
    }
  })

  it("repositions open custom floating menus on scroll/resize, auto-closes when anchor scrolls away, and removes listeners", async () => {
    const addSpy = vi.spyOn(window, "addEventListener")
    const removeSpy = vi.spyOn(window, "removeEventListener")
    try {
      const wrapper = mountModal({
        agent: sunbringer,
        skillCatalog: sunbringerSkills,
        damageConfig: { ...clone(sunbringer.defaultCalculationConfig), mode: "custom" },
      })
      await openModal(wrapper)

      let anomalyRect = { top: 100, bottom: 130, left: 200, right: 280, width: 80, height: 30, x: 200, y: 100, toJSON: () => ({}) }
      const anomalyBtn = document.body.querySelector('[data-testid="custom-add-anomaly-btn"]') as HTMLElement
      vi.spyOn(anomalyBtn, "getBoundingClientRect").mockImplementation(() => anomalyRect as DOMRect)

      anomalyBtn.click()
      await nextTick()
      const menu = document.body.querySelector('[data-testid="custom-anomaly-menu"]') as HTMLElement
      expect(menu).toBeTruthy()
      expect(menu.style.top).toBe("136px")
      expect(addSpy.mock.calls.some(([type, , capture]) => type === "scroll" && capture === true)).toBe(true)
      expect(addSpy.mock.calls.some(([type]) => type === "resize")).toBe(true)

      // 锚点位移后触发 resize / scroll，菜单坐标实时同步
      anomalyRect = { ...anomalyRect, top: 180, bottom: 210, left: 260, right: 340, x: 260, y: 180 }
      window.dispatchEvent(new Event("resize"))
      await nextTick()
      expect(menu.style.top).toBe("216px")
      expect(menu.style.left).toBe("260px")

      // 菜单内部滚动不会误关菜单
      menu.dispatchEvent(new Event("scroll", { bubbles: false }))
      await nextTick()
      expect(document.body.querySelector('[data-testid="custom-anomaly-menu"]')).toBeTruthy()

      // 锚点滚出可视区后触发捕获期 scroll，自动关闭菜单并移除监听
      anomalyRect = { ...anomalyRect, top: -50, bottom: -20, y: -50 }
      window.dispatchEvent(new Event("scroll"))
      await nextTick()
      expect(document.body.querySelector('[data-testid="custom-anomaly-menu"]')).toBeNull()
      expect(removeSpy.mock.calls.some(([type, , capture]) => type === "scroll" && capture === true)).toBe(true)
      expect(removeSpy.mock.calls.some(([type]) => type === "resize")).toBe(true)

      // 行操作 ⋯ 菜单同样支持锚点滚出自动关闭与卸载清理
      const rowMoreBtn = document.body.querySelector('[data-testid="custom-event-more-0"]') as HTMLElement
      let rowRect = { top: 220, bottom: 244, left: 500, right: 524, width: 24, height: 24, x: 500, y: 220, toJSON: () => ({}) }
      vi.spyOn(rowMoreBtn, "getBoundingClientRect").mockImplementation(() => rowRect as DOMRect)
      rowMoreBtn.click()
      await nextTick()
      const rowMenu = document.body.querySelector('[data-testid="custom-row-more-menu"]') as HTMLElement
      expect(rowMenu).toBeTruthy()
      expect(rowMenu.style.top).toBe("250px")

      rowRect = { ...rowRect, top: 260, bottom: 284, y: 260 }
      window.dispatchEvent(new Event("scroll"))
      await nextTick()
      expect(rowMenu.style.top).toBe("290px")

      wrapper.unmount()
      expect(removeSpy.mock.calls.filter(([type, , capture]) => type === "scroll" && capture === true).length).toBeGreaterThanOrEqual(2)
    } finally {
      addSpy.mockRestore()
      removeSpy.mockRestore()
    }
  })

  it("warns on cinema-locked custom rotation moves at C0 and clears warning at C6", async () => {
    const zhuYuan = (agentsData as any).agents.find((agent: any) => agent.id === "zhu_yuan")
    const zhuYuanSkills = (agentSkillsData as any).agentSkills.find((skill: any) => skill.id === "zhu_yuan")
    const wrapper = mountModal({
      agent: zhuYuan,
      skillCatalog: zhuYuanSkills,
      cinemaLevel: 0,
      damageConfig: {
        mode: "custom",
        selectedEventId: "zy-c6-event",
        events: [{
          id: "zy-c6-event",
          kind: "direct",
          damageElement: "ether",
          skillMultiplier: 880,
          skillRef: {
            agentSkillId: "zhu_yuan",
            categoryId: "cinema",
            moveId: "cinema_6_ether_afterglow_buckshot",
            rowId: "four_buckshots",
            level: 1,
          },
          critMode: "expected",
          count: 1,
          stunned: true,
        }],
      },
    })
    await openModal(wrapper)

    const warnDot = document.body.querySelector(".calc-row-warn-dot") as HTMLElement
    expect(warnDot).toBeTruthy()
    expect(warnDot.getAttribute("title")).toContain("该招式需 6 影及以上解锁，当前影画不计伤害")

    await openCustomEventEditor(0)
    const editPane = document.body.querySelector('[data-testid="custom-edit-pane"]') as HTMLElement
    expect(editPane.textContent).toContain("该招式需 6 影及以上解锁，当前影画不计伤害")
    expect(editPane.querySelector('[data-testid="skill-pick-cinema-cinema_6_ether_afterglow_buckshot-four_buckshots"]')).toBeNull()

    await wrapper.setProps({ cinemaLevel: 6 })
    await nextTick()
    expect(document.body.querySelector(".calc-row-warn-dot")).toBeNull()
    expect(editPane.textContent).not.toContain("该招式需 6 影及以上解锁")
    expect(editPane.querySelector('[data-testid="skill-pick-cinema-cinema_6_ether_afterglow_buckshot-four_buckshots"]')).toBeTruthy()
    wrapper.unmount()
  })
})
