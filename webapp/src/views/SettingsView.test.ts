import { mount } from "@vue/test-utils"
import { reactive } from "vue"
import { beforeEach, describe, expect, it, vi } from "vitest"
import SettingsView from "@/views/SettingsView.vue"
import { useTheme } from "@/runtime/theme"
import { DEFAULT_SCANNER_STORAGE_ROOT, SCANNER_STORAGE_ROOT_CACHE_KEY } from "@runtime/scanner-storage-cache"

const syncBroadcastMock = vi.hoisted(() => vi.fn())
vi.mock("@runtime/cross-tab-sync", async (importOriginal) => {
  const actual = await importOriginal<any>()
  return {
    ...actual,
    broadcastAppDataSync: syncBroadcastMock,
  }
})

const telemetryMocks = vi.hoisted(() => ({
  setPreference: vi.fn(),
  resetClientId: vi.fn(),
}))

const appConfigFixture = vi.hoisted(() => ({
  scanTelemetryEnabled: true,
  scanTelemetryRetentionDays: 30,
}))

const routerPush = vi.hoisted(() => vi.fn())
const routeState = vi.hoisted(() => ({ hash: "" }))
const inventoryMockState = vi.hoisted(() => ({
  scanIsActive: false,
  scanPreparing: false,
}))

vi.mock("vue-router", () => ({
  useRouter: () => ({ push: routerPush }),
  useRoute: () => routeState,
}))

vi.mock("@/runtime/app-config", () => ({
  loadAppConfig: vi.fn(async () => ({ ...appConfigFixture })),
}))

vi.mock("@runtime/scan-telemetry", () => ({
  scanTelemetryPreferenceEnabled: () => true,
  setScanTelemetryPreference: telemetryMocks.setPreference,
  resetScanTelemetryClientId: telemetryMocks.resetClientId,
}))

const scanner = {
  mode: "helper",
  helperVersion: "1.3.1",
  protocolVersion: 4,
  onHelperUpdateProgress: null as any,
  connect: vi.fn(async () => ({ version: scanner.helperVersion, protocolVersion: scanner.protocolVersion })),
  getStorageInfo: vi.fn(async () => ({
    storage: {
      root: "C:\\Users\\test\\AppData\\Local\\ZZZScannerNext",
      totalBytes: 1024 * 1024 * 120,
      helperBytes: 8 * 1024 * 1024,
      runtimeBytes: 40 * 1024 * 1024,
      packageBytes: 60 * 1024 * 1024,
      outputBytes: 10 * 1024 * 1024,
      logBytes: 2 * 1024 * 1024,
      reclaimableBytes: 70 * 1024 * 1024,
    },
  })),
  cleanupStorage: vi.fn(async () => ({
    result: {
      reclaimedBytes: 70 * 1024 * 1024,
      errors: [],
      after: { totalBytes: 50 * 1024 * 1024, reclaimableBytes: 0 },
    },
  })),
  updateHelper: vi.fn(async () => ({ updateAvailable: false })),
  getDiagnostics: vi.fn(async () => ({ helperVersion: scanner.helperVersion, protocolVersion: scanner.protocolVersion })),
  confirmHelperUpdate: vi.fn(async (transactionId: string) => ({ committed: true, transactionId, previousVersion: "1.3.1" })),
  launchHelper: vi.fn(),
  disconnect: vi.fn(),
}

vi.mock("@/stores/inventory", () => ({
  REQUIRED_HELPER_VERSION: "1.3.1",
  helperVersionAtLeast: (actual = "", required = "1.3.1") => {
    const current = actual.split(".").map(Number)
    const target = required.split(".").map(Number)
    for (let index = 0; index < Math.max(current.length, target.length); index += 1) {
      if ((current[index] ?? 0) !== (target[index] ?? 0)) return (current[index] ?? 0) > (target[index] ?? 0)
    }
    return true
  },
  useInventoryStore: () => ({
    scanHelperDownloadUrl: "https://example.com/helper.exe",
    get scanIsActive() { return inventoryMockState.scanIsActive },
    get scanPreparing() { return inventoryMockState.scanPreparing },
    ensureScannerBridge: () => scanner,
  }),
}))

vi.mock("@runtime/local-store.js", () => ({ clearAllBrowserData: vi.fn() }))

const success = vi.fn()
const warning = vi.fn()
const errorMsg = vi.fn()
vi.mock("naive-ui", () => ({
  NAlert: { props: ["title"], template: "<div><strong>{{ title }}</strong><slot /></div>" },
  NButton: {
    emits: ["click"],
    template: "<button :disabled='$attrs.disabled' @click='$emit(\"click\")'><slot name='icon' /><slot /></button>",
  },
  NCheckbox: { template: "<label><input type='checkbox' /><slot /></label>" },
  NProgress: { template: "<div />" },
  NTag: { template: "<span><slot /></span>" },
  NModal: { template: "<div v-if='$attrs.show'><slot /><slot name='action' /></div>" },
  NSwitch: {
    props: ["value", "disabled"],
    emits: ["update:value"],
    template: "<button role='switch' :aria-checked='value' :disabled='disabled' @click='$emit(\"update:value\", !value)'>toggle</button>",
  },
  useMessage: () => ({ success, warning, error: errorMsg }),
}))

describe("SettingsView", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    appConfigFixture.scanTelemetryEnabled = true
    appConfigFixture.scanTelemetryRetentionDays = 30
    inventoryMockState.scanIsActive = false
    inventoryMockState.scanPreparing = false
    routeState.hash = ""
    scanner.helperVersion = "1.3.1"
    scanner.protocolVersion = 4
    scanner.onHelperUpdateProgress = null
    ;(scanner as any).scanning = false
    ;(scanner as any).packetCaptureActive = false
    useTheme().setPreference("system")
    localStorage.removeItem(SCANNER_STORAGE_ROOT_CACHE_KEY)
    vi.stubGlobal("navigator", {
      storage: { estimate: vi.fn(async () => ({ usage: 5 * 1024 * 1024 })) },
      clipboard: { writeText: vi.fn(async () => {}) },
    })
  })

  it("keeps browser and scanner cleanup separate and reports reclaimable storage", async () => {
    const wrapper = mount(SettingsView)
    await vi.waitFor(() => expect(wrapper.text()).toContain("Helper 1.3.1"))
    expect(wrapper.text()).toContain("网页数据")
    expect(wrapper.text()).toContain("扫描器存储")
    expect(wrapper.text()).toContain("70.00 MiB")

    const cleanup = wrapper.findAll("button").find(button => button.text().includes("释放扫描器空间"))
    expect(cleanup).toBeTruthy()
    await cleanup!.trigger("click")
    await wrapper.vm.$nextTick()
    const confirm = wrapper.findAll("button").find(button => button.text().includes("开始清理"))
    expect(confirm).toBeTruthy()
    await confirm!.trigger("click")
    await vi.waitFor(() => expect(scanner.cleanupStorage).toHaveBeenCalled())
    expect(success).toHaveBeenCalledWith("已释放 70.00 MiB。")
  })

  it("keeps the destructive clear action in a danger zone at the end of the page", async () => {
    const wrapper = mount(SettingsView)
    await vi.waitFor(() => expect(wrapper.text()).toContain("Helper 1.3.1"))
    const bands = wrapper.findAll(".settings-band")
    const dangerZone = bands.at(-1)!
    expect(dangerZone.classes()).toContain("settings-danger-zone")
    expect(dangerZone.text()).toContain("危险操作")
    expect(dangerZone.findAll("button").map(button => button.text().trim())).toEqual(["清除网页数据"])
    expect(bands.slice(0, -1).some(band => band.text().includes("清除网页数据"))).toBe(false)
  })

  it("offers the takeover installer instead of unsupported commands for Helper 1.1", async () => {
    scanner.helperVersion = "1.1.0"
    scanner.protocolVersion = 2

    const wrapper = mount(SettingsView)
    await vi.waitFor(() => expect(wrapper.text()).toContain("Helper 1.1.0"))

    expect(wrapper.text()).toContain("需要更新到 1.3.1")
    expect(wrapper.text()).toContain("下载并更新 Helper")
    expect(scanner.getStorageInfo).not.toHaveBeenCalled()
    expect(scanner.updateHelper).not.toHaveBeenCalled()
  })

  it("persists the anonymous diagnostics preference from the settings switch", async () => {
    const wrapper = mount(SettingsView)
    await vi.waitFor(() => expect(wrapper.get("[role='switch']").attributes("disabled")).toBeUndefined())

    await wrapper.get("[role='switch']").trigger("click")

    expect(telemetryMocks.setPreference).toHaveBeenCalledWith(false)
    expect(success).toHaveBeenCalledWith("匿名扫描诊断已关闭")
  })

  it("switches appearance theme via the segmented control", async () => {
    const wrapper = mount(SettingsView)
    const darkOption = wrapper.findAll('[role="radio"]').find(node => node.text().trim() === "深色")
    expect(darkOption).toBeTruthy()

    await darkOption!.trigger("click")
    expect(useTheme().preference.value).toBe("dark")
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark")

    const lightOption = wrapper.findAll('[role="radio"]').find(node => node.text().trim() === "浅色")
    await lightOption!.trigger("click")
    expect(useTheme().preference.value).toBe("light")
    expect(document.documentElement.getAttribute("data-theme")).toBe("light")
  })

  it("replaces disabled diagnostics controls with a concise privacy note when telemetry is disabled", async () => {
    appConfigFixture.scanTelemetryEnabled = false
    const wrapper = mount(SettingsView)
    await vi.waitFor(() => expect(wrapper.find('[data-testid="settings-telemetry-disabled"]').exists()).toBe(true))

    expect(wrapper.find("[role='switch']").exists()).toBe(false)
    expect(wrapper.text()).not.toContain("重置匿名标识")
    expect(wrapper.get('[data-testid="settings-telemetry-disabled"]').text()).toContain(
      "当前站点未启用扫描诊断上报，所有驱动盘与配置仅保存在当前浏览器。",
    )
  })

  it("shows friendly guidance and a route button when a single-account snapshot file is chosen in personal backup restore", async () => {
    const wrapper = mount(SettingsView)
    const fileInput = wrapper.get('input[type="file"]')
    const snapshotText = JSON.stringify({
      format: "zzz-calculator-account-snapshot",
      version: 1,
      account: { label: "主号" },
      driveDiscs: [],
      agents: [],
    })
    const fakeFile = {
      name: "zzz-account-snapshot.json",
      text: vi.fn(async () => snapshotText),
    }
    Object.defineProperty(fileInput.element, "files", {
      value: [fakeFile],
      configurable: true,
    })

    await fileInput.trigger("change")
    await vi.waitFor(() => expect(wrapper.find('[data-testid="backup-wrong-entry-alert"]').exists()).toBe(true))

    const alert = wrapper.get('[data-testid="backup-wrong-entry-alert"]')
    expect(alert.text()).toContain("单账号数据文件")
    expect(wrapper.text()).not.toContain("确认完整恢复范围")

    await wrapper.get('[data-testid="backup-wrong-entry-link"]').trigger("click")
    expect(routerPush).toHaveBeenCalledWith("/import#account-snapshot")
  })

  it("blocks Helper update/cleanup while OCR scan or capture is busy and restores previous onHelperUpdateProgress handler", async () => {
    const previousHandler = vi.fn()
    scanner.onHelperUpdateProgress = previousHandler
    const wrapper = mount(SettingsView)
    await vi.waitFor(() => expect(wrapper.text()).toContain("Helper 1.3.1"))

    // 1. Busy OCR scan blocks Helper update with warning without touching onHelperUpdateProgress or updateHelper
    inventoryMockState.scanIsActive = true
    const updateBtn = wrapper.findAll("button").find(btn => btn.text().includes("升级到 Helper") || btn.text().includes("检查 Helper 更新"))!
    await updateBtn.trigger("click")
    expect(warning).toHaveBeenCalledWith(expect.stringContaining("正在进行驱动盘扫描"))
    expect(scanner.updateHelper).not.toHaveBeenCalled()
    expect(scanner.onHelperUpdateProgress).toBe(previousHandler)

    // 2. Busy packet capture also blocks Helper update
    inventoryMockState.scanIsActive = false
    ;(scanner as any).packetCaptureActive = true
    await updateBtn.trigger("click")
    expect(warning).toHaveBeenCalledWith(expect.stringContaining("正在进行抓包同步"))
    expect(scanner.updateHelper).not.toHaveBeenCalled()

    // 3. When idle, updateHelper runs and restores previous onHelperUpdateProgress in finally (even on error)
    ;(scanner as any).packetCaptureActive = false
    scanner.updateHelper.mockRejectedValueOnce(new Error("manifest error"))
    await updateBtn.trigger("click")
    await vi.waitFor(() => expect(errorMsg).toHaveBeenCalledWith("manifest error"))
    expect(scanner.onHelperUpdateProgress).toBe(previousHandler)
    wrapper.unmount()
  })

  it("watches route.hash changes to scroll and focus #personal-backup and broadcasts browser-cleared on wipe", async () => {
    const reactiveRoute = reactive({ hash: "" })
    Object.defineProperty(routeState, "hash", {
      get: () => reactiveRoute.hash,
      set: (value: string) => { reactiveRoute.hash = value },
      configurable: true,
    })
    const scrollIntoView = vi.fn()
    const wrapper = mount(SettingsView, { attachTo: document.body })
    const backupBand = wrapper.get('[data-testid="settings-backup-band"]')
    backupBand.element.scrollIntoView = scrollIntoView

    reactiveRoute.hash = "#personal-backup"
    await wrapper.vm.$nextTick()
    await wrapper.vm.$nextTick()
    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: "smooth", block: "start" })

    // Clear browser data broadcasts browser-cleared before redirect
    const replaceSpy = vi.fn()
    vi.stubGlobal("location", { ...window.location, replace: replaceSpy })
    try {
      const clearBtn = wrapper.findAll("button").find(btn => btn.text().trim() === "清除网页数据")!
      await clearBtn.trigger("click")
      await wrapper.vm.$nextTick()
      const confirmClear = wrapper.findAll("button").find(btn => btn.text().trim() === "永久清除")!
      await confirmClear.trigger("click")
      await vi.waitFor(() => expect(syncBroadcastMock).toHaveBeenCalledWith("browser-cleared"))
    } finally {
      vi.unstubAllGlobals()
      Object.defineProperty(routeState, "hash", { value: "", writable: true, configurable: true })
      wrapper.unmount()
    }
  })

  it("shows the default scanner storage path before Helper connects, remembers the live root, and copies the path", async () => {
    const writeText = vi.fn(async () => {})
    vi.stubGlobal("navigator", {
      storage: { estimate: vi.fn(async () => ({ usage: 5 * 1024 * 1024 })) },
      clipboard: { writeText },
    })
    scanner.connect.mockRejectedValueOnce(new Error("Failed to fetch"))

    const firstWrapper = mount(SettingsView)
    await vi.waitFor(() => expect(firstWrapper.text()).toContain("未检测到正在运行的 Helper"))
    expect(firstWrapper.get('[data-testid="scanner-storage-path-row"]').text()).toContain("默认目录")
    expect(firstWrapper.get('[data-testid="scanner-storage-path"]').text()).toBe(DEFAULT_SCANNER_STORAGE_ROOT)

    await firstWrapper.get('[data-testid="copy-scanner-storage-path"]').trigger("click")
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith(DEFAULT_SCANNER_STORAGE_ROOT))
    expect(success).toHaveBeenCalledWith(expect.stringContaining("已复制目录路径"))
    firstWrapper.unmount()

    // Connect once -> caches the real Windows root path from Helper
    const connectedWrapper = mount(SettingsView)
    await vi.waitFor(() => expect(connectedWrapper.text()).toContain("Helper 1.3.1"))
    expect(connectedWrapper.get('[data-testid="scanner-storage-path"]').text()).toBe("C:\\Users\\test\\AppData\\Local\\ZZZScannerNext")
    expect(localStorage.getItem(SCANNER_STORAGE_ROOT_CACHE_KEY)).toBe("C:\\Users\\test\\AppData\\Local\\ZZZScannerNext")
    connectedWrapper.unmount()

    // Disconnected again -> displays remembered path instead of hiding it
    scanner.connect.mockRejectedValueOnce(new Error("Failed to fetch"))
    const offlineAgain = mount(SettingsView)
    await vi.waitFor(() => expect(offlineAgain.text()).toContain("未检测到正在运行的 Helper"))
    expect(offlineAgain.get('[data-testid="scanner-storage-path-row"]').text()).toContain("上次记录目录")
    expect(offlineAgain.get('[data-testid="scanner-storage-path"]').text()).toBe("C:\\Users\\test\\AppData\\Local\\ZZZScannerNext")

    writeText.mockClear()
    await offlineAgain.get('[data-testid="copy-scanner-storage-path"]').trigger("click")
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith("C:\\Users\\test\\AppData\\Local\\ZZZScannerNext"))
    offlineAgain.unmount()
  })

  it("offers upgrade to latest published Helper version from 1.3.1 and commits pending update transactions on reconnect", async () => {
    vi.useFakeTimers()
    try {
      const wrapper = mount(SettingsView)
      await vi.waitFor(() => expect(wrapper.text()).toContain("Helper 1.3.1"))
      expect(wrapper.get('[data-testid="settings-helper-update-available"]').text()).toContain("1.4.0")

      let restarted = false
      scanner.updateHelper.mockResolvedValueOnce({ updateAvailable: true, restarting: true, availableVersion: "1.4.0" })
      scanner.connect.mockImplementation(async () => {
        if (!restarted) {
          restarted = true
          throw new Error("restarting")
        }
        scanner.helperVersion = "1.4.0"
        scanner.protocolVersion = 5
        return {
          version: "1.4.0",
          protocolVersion: 5,
          helperUpdate: { state: "pending_confirmation", transactionId: "tx-settings-140", previousVersion: "1.3.1" },
        }
      })

      const upgradeBtn = wrapper.findAll("button").find(btn => btn.text().includes("升级到 Helper 1.4.0"))!
      await upgradeBtn.trigger("click")

      await vi.advanceTimersByTimeAsync(2500)
      expect(scanner.confirmHelperUpdate).not.toHaveBeenCalled()

      await vi.advanceTimersByTimeAsync(2500)
      await vi.waitFor(() => expect(scanner.confirmHelperUpdate).toHaveBeenCalledWith("tx-settings-140"))
      expect(scanner.getDiagnostics).toHaveBeenCalled()
      expect(success).toHaveBeenCalledWith("Helper 已升级到 1.4.0。")
      wrapper.unmount()
    } finally {
      vi.useRealTimers()
    }
  })

  it("switches workbench mode inside the first settings band without adding a fifth band or extra switch", async () => {
    const wrapper = mount(SettingsView)
    expect(wrapper.findAll(".settings-band")).toHaveLength(4)
    expect(wrapper.find('[data-testid="settings-workbench-mode-row"]').exists()).toBe(true)

    const customBtn = wrapper
      .get('[data-testid="settings-workbench-mode-row"]')
      .findAll("button")
      .find(btn => btn.text().trim() === "自定义面板")!
    await customBtn.trigger("click")
    expect(localStorage.getItem("zzz-calculator.webapp.workbench-mode.v1")).toBe("customPanel")

    const discBtn = wrapper
      .get('[data-testid="settings-workbench-mode-row"]')
      .findAll("button")
      .find(btn => btn.text().trim() === "驱动盘配装")!
    await discBtn.trigger("click")
    expect(localStorage.getItem("zzz-calculator.webapp.workbench-mode.v1")).toBe("driveDisc")
    wrapper.unmount()
  })
})
