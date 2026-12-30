import path from "node:path"
import { fileURLToPath } from "node:url"
import { markRaw, nextTick } from "vue"
import { flushPromises, mount } from "@vue/test-utils"
import { NModal } from "naive-ui"
import { createPinia, setActivePinia } from "pinia"
import { beforeEach, expect, it, vi } from "vitest"
import { loadCalculatorContext } from "../../../../backend/calculator.js"
import { buildMeta } from "@core/calculator-core.js"
import { defaultCustomPanelValues } from "@core/customPanel-core.js"
import { useCatalogStore } from "@/stores/catalog"
import { useInventoryStore } from "@/stores/inventory"
import { useBuildStore } from "@/stores/build"
import { captureDiscScenario, type ScenarioDraft } from "@/stores/scenario"
import ScenarioModal from "./ScenarioModal.vue"
import ScenarioDetails from "./ScenarioDetails.vue"

const catalog = markRaw(await loadCalculatorContext(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..")))
const meta = markRaw(buildMeta(catalog))
const example = catalog.examples.yeShunguang.input
beforeEach(() => {
  setActivePinia(createPinia())
  const store = useCatalogStore()
  store.catalog = catalog
  store.meta = meta
})
async function fixture(options: {
  initial?: ScenarioDraft
  equipped?: any[]
  attach?: boolean
  stubModal?: boolean
  rankStub?: { draftA?: ScenarioDraft; rankA?: number; draftB?: ScenarioDraft; rankB?: number }
} = {}) {
  const build = useBuildStore()
  build.applyAgentConfig(example.agentId, meta, { wEngineId: example.wEngineId })
  const initial = options.initial ?? captureDiscScenario(build, "default", example.driveDiscs)
  const stubs: Record<string, any> = { teleport: true }
  if (options.stubModal) stubs.Modal = { name: "Modal", props: ["closeOnEsc"], emits: ["update:show"], template: '<div><slot /><slot name="footer" /></div>' }
  if (options.rankStub) {
    let pickCount = 0
    const { draftA, rankA = 1, draftB, rankB = 2 } = options.rankStub
    stubs.ScenarioRankPicker = {
      name: "ScenarioRankPicker",
      emits: ["select", "close"],
      template: '<button type="button" data-testid="stub-pick-rank" @click="pick">pick</button>',
      methods: {
        pick(this: any) {
          const isSecond = pickCount++ > 0 && draftB
          this.$emit("select", isSecond ? draftB : (draftA ?? draftB), isSecond ? rankB : rankA)
        },
      },
    }
  }
  const wrapper = mount(ScenarioModal, {
    props: {
      initial,
      inventoryReady: true,
      equipped: options.equipped ?? example.driveDiscs,
      publish: vi.fn(),
    },
    attachTo: options.attach ? document.body : undefined,
    global: { stubs },
  })
  await flushPromises()
  return { wrapper, initial, get: (id: string) => wrapper.get('[data-testid="' + id + '"]') }
}

it("连续增加、直接输入、切页与归零保持完整试算", async () => {
  const { wrapper, get } = await fixture()
  try {
    const baseline = get("scenario-a").text()
    expect(baseline).not.toBe("—")
    expect(get("scenario-b").text()).toBe(baseline)
    for (let i = 0; i < 5; i++) await get("roll-critDmg").trigger("click")
    await flushPromises()
    expect(get("scenario-counts").text()).toContain("净 +5")
    expect(get("scenario-b").text()).not.toBe(baseline)
    expect(get("scenario-apply").attributes("disabled")).toBeDefined()
    await get("reset-critDmg").trigger("click")
    await get("count-atkPct").setValue("-3")
    await get("count-critRate").setValue("3")
    await flushPromises()
    expect(get("scenario-counts").text()).toMatch(/增加 3\s+减少 3\s+净 0/)
    await get("scenario-tab-details").trigger("click")
    await get("scenario-tab-adjust").trigger("click")
    expect((get("count-atkPct").element as HTMLInputElement).value).toBe("-3")
    await get("scenario-reset-adjustments").trigger("click")
    await flushPromises()
    expect(get("scenario-b").text()).toBe(baseline)
    expect(get("scenario-a").text()).toBe(baseline)
  } finally { wrapper.unmount() }
})

it("标记原主属性不加值，三槽联动后还原", async () => {
  const { wrapper, get } = await fixture()
  try {
    await get("scenario-tab-gear").trigger("click")
    await wrapper.get('[role="radio"]:last-child').trigger("click")
    await flushPromises()
    await get("scenario-tab-adjust").trigger("click")
    const baseline = get("scenario-b").text()
    expect(baseline).not.toBe("—")
    for (const slot of ["4", "5", "6"]) await get("mark-" + slot).setValue("atkPct")
    await flushPromises()
    expect(get("scenario-b").text()).toBe(baseline)
    await get("target-4").setValue("critDmg")
    await get("target-5").setValue("penRatio")
    await get("target-6").setValue("impact")
    await flushPromises()
    expect(get("scenario-b").text()).not.toBe("—")
    expect(get("scenario-b").text()).not.toBe(baseline)
    await get("scenario-tab-details").trigger("click")
    await get("scenario-only-changes").setValue(true)
    await get("scenario-tab-adjust").trigger("click")
    expect((get("target-4").element as HTMLSelectElement).value).toBe("critDmg")
    await get("scenario-reset-adjustments").trigger("click")
    await flushPromises()
    expect(get("scenario-b").text()).toBe(baseline)
  } finally { wrapper.unmount() }
})

it("输入清空与负号中间态保持聚焦，按键步进同步且失焦恢复有效值", async () => {
  const { wrapper, get } = await fixture({ attach: true, stubModal: true })
  try {
    const input = get("count-atkPct")
    const el = input.element as HTMLInputElement
    el.focus()
    await input.trigger("focus")
    expect(document.activeElement).toBe(el)

    await input.setValue("")
    await flushPromises()
    expect(document.activeElement).toBe(el)
    expect(el.value).toBe("")

    await input.setValue("-")
    await flushPromises()
    expect(document.activeElement).toBe(el)
    expect(el.value).toBe("-")

    await input.setValue("-3")
    await flushPromises()
    expect(document.activeElement).toBe(el)
    expect(el.value).toBe("-3")
    expect(get("scenario-counts").text()).toContain("减少 3")

    await input.trigger("keydown", { key: "ArrowUp" })
    await flushPromises()
    expect(document.activeElement).toBe(el)
    expect(el.value).toBe("-2")

    await input.setValue("abc")
    await input.trigger("blur")
    await flushPromises()
    expect(el.value).toBe("-2")
  } finally { wrapper.unmount() }
})

it("不渲染方案库、保存 B 与统一战斗条件入口，A/B 选优化排名后可分别回选当前且互不污染", async () => {
  const build = useBuildStore()
  build.applyAgentConfig(example.agentId, meta, { wEngineId: example.wEngineId })
  const initial = captureDiscScenario(build, "default", example.driveDiscs)
  const rankA = captureDiscScenario(build, "default", example.driveDiscs.slice(1))
  const rankB = captureDiscScenario(build, "default", example.driveDiscs.slice(0, 4))
  const { wrapper, get } = await fixture({
    initial,
    rankStub: { draftA: rankA, rankA: 1, draftB: rankB, rankB: 3 },
  })
  try {
    expect(wrapper.find('[data-testid="scenario-library-a"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="scenario-library-b"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="scenario-save-b"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="scenario-unify"]').exists()).toBe(false)

    const baseline = get("scenario-a").text()
    await get("scenario-rank-a").trigger("click")
    await flushPromises()
    await get("stub-pick-rank").trigger("click")
    await flushPromises()
    expect(wrapper.get(".side--a .side-title").attributes("title")).toBe("优化排名 #1")
    expect(wrapper.find('[data-testid="scenario-current-a"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="scenario-current-b"]').exists()).toBe(false)
    const totalA = get("scenario-a").text()
    expect(totalA).not.toBe(baseline)

    await get("scenario-rank-b").trigger("click")
    await flushPromises()
    await get("stub-pick-rank").trigger("click")
    await flushPromises()
    expect(wrapper.get(".side--b .side-title").attributes("title")).toBe("优化排名 #3")
    expect(wrapper.find('[data-testid="scenario-current-b"]').exists()).toBe(true)
    const totalB = get("scenario-b").text()
    expect(totalB).not.toBe(totalA)

    await get("scenario-current-a").trigger("click")
    await flushPromises()
    expect(wrapper.find('[data-testid="scenario-current-a"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="scenario-current-b"]').exists()).toBe(true)
    expect(get("scenario-a").text()).toBe(baseline)
    expect(get("scenario-b").text()).toBe(totalB)

    await get("scenario-current-b").trigger("click")
    await flushPromises()
    expect(wrapper.find('[data-testid="scenario-current-b"]').exists()).toBe(false)
    expect(get("scenario-a").text()).toBe(baseline)
    expect(get("scenario-b").text()).toBe(baseline)
  } finally { wrapper.unmount() }
})

it("载入实盘排名、切换来源与白盒 Esc 均不污染外层对比状态", async () => {
  const build = useBuildStore()
  build.applyAgentConfig(example.agentId, meta, { wEngineId: example.wEngineId })
  build.discMode = "optimized"
  useInventoryStore().store = { currentOwnerId: "default", driveDiscs: [] } as any
  const initial = captureDiscScenario(build, "default", [])
  initial.source = {
    kind: "customPanel",
    record: {
      panel: defaultCustomPanelValues(catalog, example),
      fourPieceSetId: "",
      twoPieceSetId: "",
      mainStats: {},
      fourPieceRuntimeInputs: {},
      lastAnomalySourceSnapshot: null,
    },
  }
  const beforeInitial = JSON.stringify(initial)
  const discRank = captureDiscScenario(build, "default", example.driveDiscs)
  const { wrapper, get } = await fixture({
    initial,
    rankStub: { draftA: discRank, rankA: 1 },
    stubModal: true,
    equipped: [],
  })
  try {
    const aBaseline = get("scenario-a").text()
    expect(aBaseline).not.toBe("—")

    await get("scenario-rank-b").trigger("click")
    await flushPromises()
    await get("stub-pick-rank").trigger("click")
    await flushPromises()

    // B 载入实盘排名时，不应被当前工作台缺失优化排名误禁用驱动盘选项
    await get("scenario-tab-gear").trigger("click")
    const radios = () => wrapper.findAll('[role="radio"]')
    expect(radios()[0].attributes("disabled")).toBeUndefined()
    expect(wrapper.text()).not.toContain("上次优化方案已失效")

    // 切到自定义面板再切回驱动盘，A 与 initial 不被污染
    await radios()[1].trigger("click")
    await flushPromises()
    await radios()[0].trigger("click")
    await flushPromises()
    expect(get("scenario-a").text()).toBe(aBaseline)
    expect(JSON.stringify(initial)).toBe(beforeInitial)

    // 加词条并打开白盒：白盒打开期间外层禁用 Esc，关闭白盒后恢复且不触发外层关闭与数据污染
    await get("scenario-tab-adjust").trigger("click")
    await get("roll-critDmg").trigger("click")
    await get("roll-critDmg").trigger("click")
    await flushPromises()
    const bAfterRolls = get("scenario-b").text()

    await get("scenario-tab-details").trigger("click")
    await flushPromises()
    const outerModal = wrapper.findAllComponents(NModal)[0]
    expect(outerModal.props("closeOnEsc")).toBe(true)

    const inspectBtn = wrapper.findAll("button").find(btn => /^查看 A /.test(btn.attributes("aria-label") ?? ""))
    expect(inspectBtn).toBeDefined()
    const details = wrapper.findComponent(ScenarioDetails)
    await inspectBtn!.trigger("click")
    await nextTick()
    await flushPromises()
    expect(details.emitted("inspect")).toEqual([[true]])
    expect(outerModal.props("closeOnEsc")).toBe(false)
    expect(wrapper.find('[data-testid="scenario-whitebox"]').exists()).toBe(true)

    const whiteboxModal = details.getComponent(NModal)
    whiteboxModal.vm.$emit("update:show", false)
    await flushPromises()
    expect(wrapper.find('[data-testid="scenario-whitebox"]').exists()).toBe(false)
    expect(details.emitted("inspect")).toEqual([[true], [false]])
    expect(outerModal.props("closeOnEsc")).toBe(true)
    expect(wrapper.emitted("close")).toBeUndefined()
    expect(get("scenario-b").text()).toBe(bAfterRolls)

    await get("scenario-tab-adjust").trigger("click")
    expect((get("count-critDmg").element as HTMLInputElement).value).toBe("2")

    // 将 B 换回当前工作台（自定义面板且无有效优化盘）后，缺失排名限制正确恢复
    await get("scenario-current-b").trigger("click")
    await flushPromises()
    await get("scenario-tab-gear").trigger("click")
    expect(radios()[0].attributes("disabled")).toBeDefined()
    expect(wrapper.text()).toContain("上次优化方案已失效")
  } finally { wrapper.unmount() }
})

it("同为实盘时应用优化排名 B 须二次确认且只提示实际覆盖范围", async () => {
  const build = useBuildStore()
  build.applyAgentConfig(example.agentId, meta, { wEngineId: example.wEngineId })
  const rankB = captureDiscScenario(build, "default", [])
  const { wrapper, get } = await fixture({ rankStub: { draftA: rankB, rankA: 2 } })
  try {
    await get("scenario-rank-b").trigger("click")
    await flushPromises()
    await get("stub-pick-rank").trigger("click")
    await flushPromises()

    const apply = get("scenario-apply")
    expect(apply.attributes("disabled")).toBeUndefined()
    await apply.trigger("click")
    expect(apply.text()).toBe("确认应用")
    const warning = wrapper.get(".scenario-banner--warn").text()
    expect(warning).toContain("驱动盘配装与队友配置")
    expect(warning).not.toContain("角色练度")
    expect(warning).not.toContain("切换工作台模式")
    expect(wrapper.props("publish")).not.toHaveBeenCalled()
    await wrapper.findAll("button").find(node => node.text() === "取消")!.trigger("click")
    expect(apply.text()).toBe("应用 B")
    expect(wrapper.props("publish")).not.toHaveBeenCalled()
  } finally { wrapper.unmount() }
})
