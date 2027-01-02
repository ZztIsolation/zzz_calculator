import { mount } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import { defineComponent, h, reactive } from "vue"
import { beforeEach, describe, expect, it, vi } from "vitest"
import App from "@/App.vue"
import { useTheme } from "@/runtime/theme"
import { storageIssues } from "@runtime/storage-guard.js"
import { sharedExternalSyncConflict, type AppDataSyncEvent } from "@runtime/cross-tab-sync"
import { useBuildStore } from "@/stores/build"
import { useCatalogStore } from "@/stores/catalog"
import { useInventoryStore } from "@/stores/inventory"

const syncSubscribers = vi.hoisted(() => [] as Array<(event: AppDataSyncEvent) => void>)

vi.mock("@runtime/cross-tab-sync", async (importOriginal) => {
  const actual = await importOriginal<any>()
  return {
    ...actual,
    subscribeAppDataSync: vi.fn((cb: (event: AppDataSyncEvent) => void) => {
      syncSubscribers.push(cb)
      return () => {
        const index = syncSubscribers.indexOf(cb)
        if (index >= 0) syncSubscribers.splice(index, 1)
      }
    }),
  }
})

vi.mock("naive-ui", () => ({
  NAlert: { props: ["title"], template: '<div role="alert"><span>{{ title }}</span><slot /></div>' },
  NButton: { emits: ["click"], template: '<button @click="$emit(\'click\')"><slot name="icon" /><slot /></button>' },
  NCheckbox: { template: '<label><input type="checkbox"><slot /></label>' },
  NConfigProvider: { template: "<div><slot /></div>" },
  NInput: {
    props: ["value", "disabled", "placeholder"],
    emits: ["update:value"],
    template: '<input :value="value" :disabled="disabled" :placeholder="placeholder" @input="$emit(\'update:value\', $event.target.value)" />',
  },
  NMessageProvider: { template: "<div><slot /></div>" },
  darkTheme: { name: "dark" },
  NModal: { props: ["show"], template: '<div v-if="show"><slot /><slot name="footer" /></div>' },
}))

const routeFixture = vi.hoisted(() => ({ path: "/", name: "workbench", query: {} as Record<string, string> }))
const routerFixture = vi.hoisted(() => ({
  guards: [] as Array<(to: { path: string }) => unknown>,
  beforeEach: vi.fn(),
  push: vi.fn(),
}))
const accountFixture = vi.hoisted(() => ({
  currentOwnerLabel: "myself" as string | null,
  currentOwnerId: "internal-owner-id",
  loadState: "ready" as "idle" | "loading" | "ready" | "error",
  error: "",
  operation: "",
  operationError: "",
  owners: [
    { id: "internal-owner-id", label: "myself", driveDiscCount: 12 },
    { id: "alt-owner-id", label: "小号", driveDiscCount: 4 },
  ] as Array<{ id: string; label: string; driveDiscCount?: number }>,
  ensureLoaded: vi.fn(async () => null),
  load: vi.fn(async (_options?: { canApply?: () => boolean }) => null),
  readFreshSummaryReadOnly: vi.fn(async () => null),
  switchTo: vi.fn(async () => {}),
  create: vi.fn(async () => {}),
  externalReloadVersion: 0,
  notifyExternalReload: vi.fn(() => {
    accountFixture.externalReloadVersion += 1
  }),
}))
const packetCaptureFixture = vi.hoisted(() => ({
  modalOpen: false,
  modalInitialTab: "capture" as "ocr" | "capture",
  modalInitialScope: "discs_only" as "discs_only" | "full_account",
  setModalOpen: vi.fn((open: boolean) => {
    packetCaptureFixture.modalOpen = open
  }),
  closeImportModalIfSafe: vi.fn(() => {
    packetCaptureFixture.modalOpen = false
  }),
}))

vi.mock("vue-router", () => ({
  useRoute: () => routeFixture,
  useRouter: () => routerFixture,
}))

vi.mock("@/stores/account", () => ({
  useAccountStore: () => accountFixture,
}))

const appConfigFixture = vi.hoisted(() => ({
  packetCaptureUiEnabled: false,
  config: {
    maintenanceEnabled: false,
    scanTelemetryEnabled: false,
    scanTelemetryRetentionDays: 30,
    enkaImportEnabled: false,
    driveDiscReservationsUiEnabled: false,
    driveDiscExclusionsUiEnabled: false,
  },
}))

vi.mock("@/stores/app-config", () => ({
  useAppConfigStore: () => appConfigFixture,
}))

vi.mock("@/stores/packet-capture", () => ({
  usePacketCaptureStore: () => packetCaptureFixture,
}))

function mountApp(props: Record<string, unknown> = {}, extraStubs: Record<string, unknown> = {}) {
  return mount(App, {
    props,
    global: {
      plugins: [createPinia()],
      stubs: {
        RouterLink: { props: ["to"], template: '<a :href="to"><slot /></a>' },
        RouterView: { template: '<div data-testid="router-view" />' },
        GameImportModal: { props: ["show", "initialTab", "initialScope"], template: '<div data-testid="game-import-modal-stub" :data-show="String(show)" />' },
        ...extraStubs,
      },
    },
  })
}

beforeEach(() => {
  appConfigFixture.packetCaptureUiEnabled = false
  appConfigFixture.config.maintenanceEnabled = false
  appConfigFixture.config.enkaImportEnabled = false
  routeFixture.path = "/"
  routeFixture.name = "workbench"
  routeFixture.query = {}
  accountFixture.currentOwnerLabel = "myself"
  accountFixture.currentOwnerId = "internal-owner-id"
  accountFixture.loadState = "ready"
  accountFixture.error = ""
  accountFixture.operation = ""
  accountFixture.operationError = ""
  accountFixture.owners = [
    { id: "internal-owner-id", label: "myself", driveDiscCount: 12 },
    { id: "alt-owner-id", label: "小号", driveDiscCount: 4 },
  ]
  accountFixture.ensureLoaded.mockReset()
  accountFixture.ensureLoaded.mockResolvedValue(null)
  accountFixture.load.mockReset()
  accountFixture.load.mockResolvedValue(null)
  accountFixture.readFreshSummaryReadOnly.mockReset()
  accountFixture.readFreshSummaryReadOnly.mockResolvedValue(null)
  accountFixture.switchTo.mockReset()
  accountFixture.switchTo.mockResolvedValue(undefined)
  accountFixture.create.mockReset()
  accountFixture.create.mockResolvedValue(undefined)
  accountFixture.externalReloadVersion = 0
  accountFixture.notifyExternalReload.mockClear()
  sharedExternalSyncConflict.value = ""
  syncSubscribers.length = 0
  routerFixture.push.mockReset()
  packetCaptureFixture.modalOpen = false
  packetCaptureFixture.modalInitialTab = "capture"
  packetCaptureFixture.modalInitialScope = "discs_only"
  packetCaptureFixture.setModalOpen.mockClear()
  packetCaptureFixture.closeImportModalIfSafe.mockClear()
  storageIssues.value = []
  useTheme().setPreference("system")
  routerFixture.guards = []
  routerFixture.beforeEach.mockReset()
  routerFixture.beforeEach.mockImplementation((guard: (to: { path: string }) => unknown) => {
    routerFixture.guards.push(guard)
    return () => {}
  })
})

describe("App maintenance navigation", () => {
  it("hides maintenance when the API disables it", async () => {
    const wrapper = mountApp()
    await vi.waitFor(() => expect(wrapper.text()).toContain("账号 / myself"))
    expect(wrapper.text()).not.toContain("internal-owner-id")
    expect(wrapper.text()).not.toContain("维护")
  })

  it("does not expose the raw owner id when account loading fails", () => {
    accountFixture.currentOwnerLabel = null
    accountFixture.loadState = "error"
    accountFixture.error = "IndexedDB unavailable"
    const wrapper = mountApp()

    expect(wrapper.text()).toContain("账号加载失败")
    expect(wrapper.text()).not.toContain("internal-owner-id")
  })

  it("shows maintenance when the preloaded runtime config enables it", async () => {
    appConfigFixture.config.maintenanceEnabled = true
    const wrapper = mountApp()
    await vi.waitFor(() => expect(wrapper.text()).toContain("维护"))
  })

  it("keeps the showcase navigation permanently visible even when enkaImportEnabled is false", async () => {
    appConfigFixture.config.enkaImportEnabled = false
    const wrapper = mountApp()
    await vi.waitFor(() => expect(wrapper.text()).toContain("展柜"))
    expect(wrapper.text()).not.toContain("导入")
  })

  it("shows a notice after a disabled direct import route is redirected", () => {
    routeFixture.query = { notice: "enka-import-disabled" }
    const wrapper = mountApp()
    expect(wrapper.get('[role="alert"]').text()).toContain("展柜数据导入当前未启用")
  })

  it("surfaces a startup recovery failure", () => {
    const wrapper = mountApp({ startupError: "恢复失败" })
    expect(wrapper.get('[role="alert"]').text()).toContain("恢复失败")
    expect(wrapper.find('[data-testid="router-view"]').exists()).toBe(false)
    expect(wrapper.text()).toContain("完整个人备份")
  })

  it("hides the backup panel when startup succeeds", () => {
    const wrapper = mountApp()
    expect(wrapper.text()).not.toContain("完整个人备份")
  })

  it("shows the raw-data export action when storage parsing fails", () => {
    storageIssues.value = [{ key: "zzz-calculator.webapp.build.v1", raw: "{broken" }]
    const wrapper = mountApp()

    expect(wrapper.text()).toContain("本地数据读取失败，原始内容已保留")
    expect(wrapper.get('[role="alert"] button').text()).toBe("导出原始内容")
  })

  it("does not show a raw-data export action for a transaction recovery failure", () => {
    const wrapper = mountApp({ startupError: "未完成的驱动盘导入自动恢复失败，请刷新页面后再修改配置：数据库锁定" })

    expect(wrapper.text()).toContain("请刷新页面后再修改配置")
    expect(wrapper.findAll("button").map(button => button.text())).toContain("从备份恢复…")
  })
})

describe("App filing information", () => {
  it("links the ICP filing number to the MIIT filing system", () => {
    const wrapper = mountApp()
    const footer = wrapper.get("footer.site-footer")
    const filingLink = footer.get('a[href="https://beian.miit.gov.cn/"]')

    expect(filingLink.text()).toBe("浙ICP备2026054969号-1")
    expect(filingLink.attributes("target")).toBe("_blank")
    expect(filingLink.attributes("rel")).toBe("noopener noreferrer")
  })
})

describe("App GitHub star link", () => {
  it("renders a compact GitHub star link to the left of the theme button", () => {
    const wrapper = mountApp()
    const actions = wrapper.get(".topbar-actions")
    const link = actions.get('[data-testid="github-star-link"]')

    expect(link.attributes("href")).toBe("https://github.com/ZztIsolation/zzz_calculator")
    expect(link.attributes("target")).toBe("_blank")
    expect(link.attributes("rel")).toBe("noopener noreferrer")
    expect(link.attributes("aria-label")).toBe("开源仓库 · 觉得好用欢迎点颗 Star 支持")
    expect(link.attributes("title")).toBe("开源仓库 · 觉得好用欢迎点颗 Star 支持")
    expect(link.text()).toContain("Star")
    expect(actions.element.children[0]).toBe(link.element)
    expect(actions.element.children[1]).toBe(actions.get('[data-testid="theme-toggle"]').element)
  })
})

describe("App topbar account switcher", () => {
  it("preserves full long account name in title/aria-label and switches account from the dropdown", async () => {
    accountFixture.currentOwnerLabel = "这是一个非常非常长的绝区零测试账号名称"
    accountFixture.owners = [
      { id: "internal-owner-id", label: "这是一个非常非常长的绝区零测试账号名称", driveDiscCount: 18 },
      { id: "alt-owner-id", label: "小号", driveDiscCount: 5 },
    ]
    const wrapper = mountApp()
    const trigger = wrapper.get('[data-testid="topbar-account-trigger"]')

    expect(trigger.find(".account-chip__label").text()).toBe("账号 / 这是一个非常非常长的绝区零测试账号名称")
    expect(trigger.attributes("title")).toContain("这是一个非常非常长的绝区零测试账号名称")
    expect(trigger.attributes("aria-label")).toContain("这是一个非常非常长的绝区零测试账号名称")

    await trigger.trigger("click")
    expect(wrapper.find('[data-testid="topbar-account-menu"]').exists()).toBe(true)

    await wrapper.get('[data-testid="topbar-account-option-alt-owner-id"]').trigger("click")
    expect(accountFixture.switchTo).toHaveBeenCalledWith("alt-owner-id")
    wrapper.unmount()
  })
})

it("cycles the visible theme button and announces current and next modes", async () => {
  const wrapper = mountApp()
  const button = wrapper.get('[data-testid="theme-toggle"]')
  for (const [current, next] of [["跟随系统", "浅色"], ["浅色", "深色"], ["深色", "跟随系统"]]) {
    const label = `主题：${current}（点击切换为${next}）`
    expect(button.attributes("aria-label")).toBe(label)
    expect(button.attributes("title")).toBe(label)
    await button.trigger("click")
  }
  expect(localStorage.getItem("zzz-calculator.webapp.theme.v1")).toBe("system")
  wrapper.unmount()
})

describe("App navigation indicator", () => {
  it("slides from cached link boxes with a transform-only animation and settles to the real width", async () => {
    const boxes: Record<string, { left: number, width: number }> = { "/": { left: 3, width: 80 }, "/discs": { left: 85, width: 96 } }
    const left = vi.spyOn(HTMLElement.prototype, "offsetLeft", "get").mockImplementation(function (this: HTMLElement) { return boxes[this.getAttribute("href") ?? ""]?.left ?? 0 })
    const width = vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (this: HTMLElement) { return boxes[this.getAttribute("href") ?? ""]?.width ?? 0 })
    try {
      const wrapper = mountApp()
      const indicator = wrapper.get(".nav-indicator")
      await vi.waitFor(() => expect(indicator.attributes("style")).toContain("translateX(3px) scaleX(1)"))

      // 切页时不再读取布局：此后的位置都来自缓存。
      left.mockClear()
      width.mockClear()
      await routerFixture.guards[0]!({ path: "/discs" })
      await wrapper.vm.$nextTick()
      expect(left).not.toHaveBeenCalled()
      expect(width).not.toHaveBeenCalled()
      expect(indicator.classes()).toContain("is-animated")
      expect(indicator.attributes("style")).toContain("width: 80px")
      expect(indicator.attributes("style")).toContain("translateX(85px) scaleX(1.2)")

      await indicator.trigger("transitionend")
      expect(indicator.attributes("style")).toContain("width: 96px")
      expect(indicator.attributes("style")).toContain("translateX(85px) scaleX(1)")
      expect(indicator.classes()).not.toContain("is-animated")
    } finally {
      left.mockRestore()
      width.mockRestore()
    }
  })

  it("does not delay navigation to routes without a nav link", async () => {
    mountApp()
    await vi.waitFor(() => expect(routerFixture.guards).toHaveLength(1))
    vi.useFakeTimers()
    try {
      let settled = false
      void Promise.resolve(routerFixture.guards[0]!({ path: "/internal/scans" })).then(() => { settled = true })
      await Promise.resolve()
      await Promise.resolve()
      expect(settled).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it("moves the indicator without waiting when reduced motion is requested", async () => {
    const boxes: Record<string, { left: number, width: number }> = { "/": { left: 3, width: 80 }, "/discs": { left: 85, width: 96 } }
    const left = vi.spyOn(HTMLElement.prototype, "offsetLeft", "get").mockImplementation(function (this: HTMLElement) { return boxes[this.getAttribute("href") ?? ""]?.left ?? 0 })
    const width = vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (this: HTMLElement) { return boxes[this.getAttribute("href") ?? ""]?.width ?? 0 })
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: true, addEventListener() {}, removeEventListener() {} })))
    try {
      const wrapper = mountApp()
      const indicator = wrapper.get(".nav-indicator")
      await vi.waitFor(() => expect(indicator.attributes("style")).toContain("translateX(3px) scaleX(1)"))
      vi.useFakeTimers()
      let settled = false
      void Promise.resolve(routerFixture.guards[0]!({ path: "/discs" })).then(() => { settled = true })
      await Promise.resolve()
      await Promise.resolve()
      // 没有过渡可播：守卫立即放行，滑块直接落到目标位置且不进入动画态。
      expect(settled).toBe(true)
      expect(indicator.classes()).not.toContain("is-animated")
      expect(indicator.attributes("style")).toContain("translateX(85px) scaleX(1)")
      wrapper.unmount()
    } finally {
      vi.useRealTimers()
      vi.unstubAllGlobals()
      left.mockRestore()
      width.mockRestore()
    }
  })
})

describe("App-hosted GameImportModal persistence", () => {
  it("keeps GameImportModal mounted and open when /discs remounts on currentOwnerId switch", async () => {
    const reactiveAccount = reactive({
      currentOwnerLabel: "主账号",
      currentOwnerId: "default",
      loadState: "ready",
      error: "",
    })
    Object.defineProperty(accountFixture, "currentOwnerId", {
      get: () => reactiveAccount.currentOwnerId,
      set: (v: string) => { reactiveAccount.currentOwnerId = v },
      configurable: true,
    })
    Object.defineProperty(accountFixture, "currentOwnerLabel", {
      get: () => reactiveAccount.currentOwnerLabel,
      set: (v: string | null) => { reactiveAccount.currentOwnerLabel = v ?? "" },
      configurable: true,
    })
    appConfigFixture.packetCaptureUiEnabled = true
    packetCaptureFixture.modalOpen = true
    routeFixture.path = "/discs"
    routeFixture.name = "discs"

    let modalMountCount = 0
    let modalUnmountCount = 0
    let viewMountCount = 0
    const StubDiscsView = defineComponent({
      name: "StubDiscsView",
      mounted() { viewMountCount += 1 },
      render() { return h("div", { "data-testid": "stub-discs-view" }) },
    })
    const SlotRouterViewStub = defineComponent({
      name: "RouterView",
      setup(_props, { slots }) {
        return () => slots.default?.({ Component: StubDiscsView }) ?? null
      },
    })
    const CountingModalStub = {
      props: ["show", "initialTab", "initialScope"],
      mounted() { modalMountCount += 1 },
      beforeUnmount() { modalUnmountCount += 1 },
      template: '<div data-testid="counting-game-import-modal" :data-show="String(show)" />',
    }
    const wrapper = mountApp({}, {
      RouterView: SlotRouterViewStub,
      GameImportModal: CountingModalStub,
    })
    await wrapper.vm.$nextTick()
    expect(viewMountCount).toBe(1)
    expect(modalMountCount).toBe(1)
    expect(modalUnmountCount).toBe(0)
    expect(wrapper.get('[data-testid="counting-game-import-modal"]').attributes("data-show")).toBe("true")

    // Switch account while modal is open on /discs: keyed RouterView child remounts,
    // but App-hosted GameImportModal stays mounted without unmounting!
    reactiveAccount.currentOwnerId = "alt"
    reactiveAccount.currentOwnerLabel = "小号"
    await wrapper.vm.$nextTick()

    expect(viewMountCount).toBe(2)
    expect(modalMountCount).toBe(1)
    expect(modalUnmountCount).toBe(0)
    expect(wrapper.get('[data-testid="counting-game-import-modal"]').attributes("data-show")).toBe("true")
    wrapper.unmount()
    expect(modalUnmountCount).toBe(1)

    // Restore plain properties on accountFixture for subsequent tests
    Object.defineProperty(accountFixture, "currentOwnerId", {
      value: "internal-owner-id",
      writable: true,
      configurable: true,
    })
    Object.defineProperty(accountFixture, "currentOwnerLabel", {
      value: "myself",
      writable: true,
      configurable: true,
    })
  })

  it("closes GameImportModal via closeImportModalIfSafe when route.path changes", async () => {
    const reactiveRoute = reactive({ path: "/discs", name: "discs", query: {} as Record<string, string> })
    Object.defineProperty(routeFixture, "path", {
      get: () => reactiveRoute.path,
      set: (v: string) => { reactiveRoute.path = v },
      configurable: true,
    })
    appConfigFixture.packetCaptureUiEnabled = true
    packetCaptureFixture.modalOpen = true
    const wrapper = mountApp()
    await wrapper.vm.$nextTick()

    reactiveRoute.path = "/settings"
    await wrapper.vm.$nextTick()
    expect(packetCaptureFixture.closeImportModalIfSafe).toHaveBeenCalledOnce()

    wrapper.unmount()
    Object.defineProperty(routeFixture, "path", {
      value: "/",
      writable: true,
      configurable: true,
    })
  })

  it("defers mounting GameImportModal until opened even when packetCaptureUiEnabled is true", async () => {
    const reactiveModal = reactive({ open: false })
    Object.defineProperty(packetCaptureFixture, "modalOpen", {
      get: () => reactiveModal.open,
      set: (v: boolean) => { reactiveModal.open = v },
      configurable: true,
    })
    appConfigFixture.packetCaptureUiEnabled = true
    let modalMountCount = 0
    const CountingModalStub = {
      props: ["show", "initialTab", "initialScope"],
      mounted() { modalMountCount += 1 },
      template: '<div data-testid="lazy-game-import-modal" :data-show="String(show)" />',
    }
    const wrapper = mountApp({}, {
      GameImportModal: CountingModalStub,
    })
    await wrapper.vm.$nextTick()
    expect(modalMountCount).toBe(0)
    expect(wrapper.find('[data-testid="lazy-game-import-modal"]').exists()).toBe(false)

    reactiveModal.open = true
    await wrapper.vm.$nextTick()
    expect(modalMountCount).toBe(1)
    expect(wrapper.get('[data-testid="lazy-game-import-modal"]').attributes("data-show")).toBe("true")

    // Closing keeps the already-loaded modal instance sticky for close transitions
    reactiveModal.open = false
    await wrapper.vm.$nextTick()
    expect(modalMountCount).toBe(1)
    expect(wrapper.get('[data-testid="lazy-game-import-modal"]').attributes("data-show")).toBe("false")

    wrapper.unmount()
    Object.defineProperty(packetCaptureFixture, "modalOpen", {
      value: false,
      writable: true,
      configurable: true,
    })
  })
})

describe("App cross-tab sync and same-account reload loop", () => {
  async function mountSyncApp() {
    const pinia = createPinia()
    setActivePinia(pinia)
    const catalogStore = useCatalogStore(pinia)
    const mockMeta = {
      agents: [{ id: "agent_a", name: { zhCN: "角色 A" } }],
      wEngines: [{ id: "engine_a", name: { zhCN: "音擎 A" } }],
      combatBuffs: [],
    }
    catalogStore.$patch({ catalog: { agents: mockMeta.agents } as any, meta: mockMeta as any })
    const buildStore = useBuildStore(pinia)
    buildStore.initialize(catalogStore.catalog, catalogStore.meta, { ownerId: "internal-owner-id" })
    const initSpy = vi.spyOn(buildStore, "initialize")
    const inventoryStore = useInventoryStore(pinia)
    const invLoadSpy = vi.spyOn(inventoryStore, "load").mockResolvedValue(undefined)
    accountFixture.readFreshSummaryReadOnly.mockResolvedValue({
      currentOwnerId: "internal-owner-id",
      owners: accountFixture.owners,
    })

    const wrapper = mount(App, {
      global: {
        plugins: [pinia],
        stubs: {
          RouterLink: { props: ["to"], template: '<a :href="to"><slot /></a>' },
          RouterView: { template: '<div data-testid="router-view" />' },
          GameImportModal: { template: "<div />" },
        },
      },
    })
    await wrapper.vm.$nextTick()
    expect(syncSubscribers.length).toBeGreaterThan(0)

    function notifyImport(ownerId = "internal-owner-id") {
      syncSubscribers[0]!({ kind: "import-committed", ownerId, sourceTabId: "other-tab", timestamp: Date.now() })
    }
    return { wrapper, buildStore, catalogStore, invLoadSpy, initSpy, notifyImport }
  }

  it("reloads the current account when the user resolves a conflict", async () => {
    sharedExternalSyncConflict.value = "当前角色配置已被其他页面或导入更新，未保存修改已保留，请刷新后再试。"
    const { wrapper, buildStore, catalogStore, invLoadSpy, initSpy } = await mountSyncApp()
    const clearSpy = vi.spyOn(buildStore, "discardForExternalReload")
    expect(wrapper.find('[data-testid="cross-tab-sync-banner"]').exists()).toBe(true)

    await wrapper.get('[data-testid="cross-tab-sync-reload"]').trigger("click")
    await vi.waitFor(() => expect(accountFixture.notifyExternalReload).toHaveBeenCalledOnce())

    expect(clearSpy).toHaveBeenCalledOnce()
    expect(accountFixture.load).toHaveBeenCalledOnce()
    expect(invLoadSpy).toHaveBeenCalledOnce()
    expect(initSpy).toHaveBeenCalledWith(catalogStore.catalog, catalogStore.meta, { ownerId: "internal-owner-id" })
    expect(sharedExternalSyncConflict.value).toBe("")
    expect(wrapper.find('[data-testid="cross-tab-sync-banner"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it.each([false, true])("blocks stale auto-saves until explicit reload has rebound the build (read failure %s)", async failed => {
    const owner = "internal-owner-id"
    const { wrapper, buildStore, invLoadSpy } = await mountSyncApp()
    const accountKey = "zzz-calculator.currentAccount.v1"
    const keys = ["zzz-calculator.webapp.build.v1", "zzz-calculator.homeSelection.v1"]
    const records = () => keys.map(key => JSON.parse(localStorage.getItem(key)!).byOwner[owner].byAgent.agent_a.cinemaLevel)
    const reload = () => wrapper.get('[data-testid="cross-tab-sync-reload"]').trigger("click")
    try {
      localStorage.setItem(accountKey, owner)
      buildStore.cinemaLevel = 2
      for (const key of keys) localStorage.setItem(key, JSON.stringify({
        version: 2, currentOwnerId: owner, byOwner: { [owner]: { currentAgentId: "agent_a", byAgent: { agent_a: { cinemaLevel: 6 } } } },
      }))
      sharedExternalSyncConflict.value = "配装已变化"
      await wrapper.vm.$nextTick()
      invLoadSpy.mockImplementationOnce(async () => {
        await buildStore.persist()
        return failed ? "failed" : "loaded"
      })
      await reload()
      if (failed) {
        await vi.waitFor(() => expect(wrapper.text()).toContain("重试"))
        expect(accountFixture.notifyExternalReload).not.toHaveBeenCalled()
        expect(records()).toEqual([6, 6])
        await reload()
      }
      await vi.waitFor(() => expect(accountFixture.notifyExternalReload).toHaveBeenCalledOnce())
      expect(records()).toEqual([6, 6])
      expect(buildStore.cinemaLevel).toBe(6)
      buildStore.cinemaLevel = 3
      await buildStore.persist()
      expect(records()).toEqual([3, 3])
    } finally {
      for (const key of [accountKey, ...keys]) localStorage.removeItem(key)
      wrapper.unmount()
    }
  })

  it("silently refreshes an idle build only for imports to this account", async () => {
    const { wrapper, catalogStore, invLoadSpy, initSpy, notifyImport } = await mountSyncApp()
    notifyImport("alt-owner-id")
    await vi.waitFor(() => expect(accountFixture.readFreshSummaryReadOnly).toHaveBeenCalledTimes(1))
    expect(accountFixture.notifyExternalReload).not.toHaveBeenCalled()
    notifyImport()
    await vi.waitFor(() => expect(accountFixture.notifyExternalReload).toHaveBeenCalledOnce())
    expect(invLoadSpy).toHaveBeenCalledOnce()
    expect(initSpy).toHaveBeenCalledWith(catalogStore.catalog, catalogStore.meta, {
      preserveSavedSelection: true, resumePending: true, ownerId: "internal-owner-id",
    })
    wrapper.unmount()
  })

  it("defers same-account imports until a failed build save can be retried", async () => {
    const { wrapper, buildStore, catalogStore, initSpy, notifyImport } = await mountSyncApp()
    const accountKey = "zzz-calculator.currentAccount.v1"
    localStorage.setItem(accountKey, "internal-owner-id")
    const fail = vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => { throw new Error("quota") })
    try {
      buildStore.agentLevel = 48
      await expect(buildStore.persist()).rejects.toThrow("quota")
      notifyImport()
      await vi.waitFor(() => expect(wrapper.find('[data-testid="cross-tab-sync-banner"]').exists()).toBe(true))
      expect(initSpy).not.toHaveBeenCalled()
      expect(accountFixture.notifyExternalReload).not.toHaveBeenCalled()
      expect(buildStore.agentLevel).toBe(48)
      buildStore.initialize(catalogStore.catalog, catalogStore.meta, {
        ownerId: "internal-owner-id", preserveSavedSelection: true, resumePending: true,
      })
      expect(buildStore.agentLevel).toBe(48)
      expect(buildStore.hasPendingSelections).toBe(true)
      await buildStore.persist()
      await wrapper.get('[data-testid="cross-tab-sync-reload"]').trigger("click")
      await vi.waitFor(() => expect(accountFixture.notifyExternalReload).toHaveBeenCalledOnce())
      expect(buildStore.agentLevel).toBe(48)
    } finally {
      fail.mockRestore()
      localStorage.removeItem(accountKey)
      wrapper.unmount()
    }
  })

  it.each(["before", "account", "inventory"])("protects a modal opened during same-account import (%s)", async timing => {
    const { wrapper, notifyImport, initSpy, invLoadSpy } = await mountSyncApp()
    const modalEl = document.createElement("div")
    modalEl.className = "n-modal-body-wrapper"
    const open = () => document.body.appendChild(modalEl)
    if (timing === "before") open()
    if (timing === "account") accountFixture.load.mockImplementationOnce(async () => { open(); return null })
    if (timing === "inventory") invLoadSpy.mockImplementationOnce(async () => { open() })
    try {
      notifyImport()
      await vi.waitFor(() => expect(wrapper.find('[data-testid="cross-tab-sync-banner"]').exists()).toBe(true))
      expect(initSpy).not.toHaveBeenCalled()
      expect(modalEl.isConnected).toBe(true)
      expect(accountFixture.notifyExternalReload).not.toHaveBeenCalled()
    } finally {
      modalEl.remove()
      wrapper.unmount()
    }
  })

  it("keeps the current owner when a dialog opens before the new account summary is applied", async () => {
    const { wrapper, initSpy, invLoadSpy } = await mountSyncApp()
    const modal = document.createElement("div")
    modal.className = "n-modal-body-wrapper"
    accountFixture.readFreshSummaryReadOnly.mockResolvedValueOnce({ currentOwnerId: "alt-owner-id" })
    accountFixture.load.mockImplementationOnce(async options => {
      document.body.appendChild(modal)
      if (options?.canApply?.() !== false) {
        accountFixture.currentOwnerId = "alt-owner-id"
        modal.remove()
      }
      return null
    })
    try {
      syncSubscribers[0]!({ kind: "account-switched", sourceTabId: "other-tab", timestamp: Date.now() })
      await vi.waitFor(() => expect(accountFixture.load).toHaveBeenCalledOnce())
      expect(accountFixture.currentOwnerId).toBe("internal-owner-id")
      expect(modal.isConnected).toBe(true)
      expect(wrapper.get('[data-testid="cross-tab-sync-banner"]').text()).toContain("暂缓")
      expect(invLoadSpy).not.toHaveBeenCalled()
      expect(initSpy).not.toHaveBeenCalled()
    } finally {
      modal.remove()
      wrapper.unmount()
    }
  })

  it("completes an explicit reload clicked while automatic sync is awaiting account summary", async () => {
    const { wrapper, catalogStore, initSpy, invLoadSpy } = await mountSyncApp()
    accountFixture.readFreshSummaryReadOnly.mockResolvedValueOnce({ currentOwnerId: "alt-owner-id" })
    let resolveLoad!: () => void
    let inFlight: Promise<null> | null = null
    let activeCanApply: (() => boolean) | undefined
    accountFixture.load.mockImplementation((options?: { canApply?: () => boolean; forceApply?: boolean }) => {
      if (inFlight) {
        if (options?.forceApply) activeCanApply = undefined
        else activeCanApply ??= options?.canApply
        return inFlight
      }
      activeCanApply = options?.forceApply ? undefined : options?.canApply
      inFlight = new Promise<null>(resolve => {
        resolveLoad = () => {
          if (activeCanApply?.() !== false) {
            accountFixture.currentOwnerId = "alt-owner-id"
          }
          inFlight = null
          resolve(null)
        }
      })
      return inFlight
    })
    try {
      syncSubscribers[0]!({ kind: "account-switched", sourceTabId: "other-tab", timestamp: Date.now() })
      await vi.waitFor(() => expect(accountFixture.load).toHaveBeenCalledTimes(1))

      // Conflict appears while automatic sync's account summary read is still in flight.
      sharedExternalSyncConflict.value = "其他页面已切换当前账号，未保存修改已保留，请刷新或核对账号后再试。"
      await wrapper.vm.$nextTick()
      await wrapper.get('[data-testid="cross-tab-sync-reload"]').trigger("click")
      await vi.waitFor(() => expect(accountFixture.load).toHaveBeenCalledTimes(2))

      resolveLoad()
      await vi.waitFor(() => expect(accountFixture.notifyExternalReload).toHaveBeenCalledOnce())
      await new Promise(resolve => setTimeout(resolve, 0))

      expect(accountFixture.currentOwnerId).toBe("alt-owner-id")
      expect(accountFixture.load).toHaveBeenNthCalledWith(2, { forceApply: true })
      expect(invLoadSpy).toHaveBeenCalledOnce()
      expect(initSpy).toHaveBeenCalledWith(catalogStore.catalog, catalogStore.meta, { ownerId: "alt-owner-id" })
      expect(accountFixture.notifyExternalReload).toHaveBeenCalledOnce()
      expect(wrapper.find('[data-testid="cross-tab-sync-banner"]').exists()).toBe(false)
    } finally {
      accountFixture.currentOwnerId = "internal-owner-id"
      wrapper.unmount()
    }
  })

  it("defers cross-tab workbench-mode-changed while optimizer is busy and ignores stale inactive custom panel dirty flags", async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const { useCustomPanelStore } = await import("@/stores/custom-panel")
    const { useOptimizerStore } = await import("@/stores/optimizer")
    const { setWorkbenchMode, readWorkbenchMode, WORKBENCH_MODE_STORAGE_KEY } = await import("@runtime/workbench-mode")
    setWorkbenchMode("driveDisc", { broadcast: false })
    const customPanelStore = useCustomPanelStore()
    const optimizerStore = useOptimizerStore()
    const wrapper = mount(App, {
      global: {
        plugins: [pinia],
        stubs: { RouterLink: true, RouterView: true, TopbarAccountMenu: true, PersonalBackupPanel: true, GameImportModal: true },
      },
    })
    try {
      // P1-3: running optimization blocks silent workbench-mode-changed reload
      optimizerStore.status = "running"
      localStorage.setItem(WORKBENCH_MODE_STORAGE_KEY, "customPanel")
      syncSubscribers[0]!({
        kind: "workbench-mode-changed",
        sourceTabId: "other-tab",
        timestamp: Date.now(),
      })
      await vi.waitFor(() => expect(wrapper.find('[data-testid="cross-tab-sync-banner"]').exists()).toBe(true))
      expect(wrapper.get('[data-testid="cross-tab-sync-banner"]').text()).toContain("运行中的优化任务")
      expect(readWorkbenchMode()).toBe("customPanel")

      // P0-3: once optimizer finishes, an inactive (ready=false) customPanelStore with dirty=true does NOT block sync
      optimizerStore.status = "idle"
      customPanelStore.$patch({ ready: false, dirty: true, isEditing: false })
      localStorage.setItem(WORKBENCH_MODE_STORAGE_KEY, "driveDisc")
      syncSubscribers[0]!({
        kind: "workbench-mode-changed",
        sourceTabId: "other-tab",
        timestamp: Date.now(),
      })
      await vi.waitFor(() => expect(wrapper.find('[data-testid="cross-tab-sync-banner"]').exists()).toBe(false))
    } finally {
      wrapper.unmount()
      localStorage.removeItem(WORKBENCH_MODE_STORAGE_KEY)
    }
  })
})
