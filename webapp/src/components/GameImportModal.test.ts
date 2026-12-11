import { flushPromises, mount } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import GameImportModal from "@/components/GameImportModal.vue"
import { useAccountStore } from "@/stores/account"
import { useInventoryStore } from "@/stores/inventory"
import {
  IMMEDIATE_TRAFFIC_GUIDANCE_DELAY_MS,
  NO_TRAFFIC_TIMEOUT_GUIDANCE_DELAY_MS,
  usePacketCaptureStore,
} from "@/stores/packet-capture"

const messageMock = vi.hoisted(() => ({
  info: vi.fn(),
  success: vi.fn(),
  warning: vi.fn(),
  error: vi.fn(),
}))

vi.mock("naive-ui", () => ({
  NAlert: {
    props: ["title"],
    template: `<aside role="alert"><strong>{{ title }}</strong><slot /></aside>`,
  },
  NButton: {
    props: ["disabled", "type", "loading"],
    emits: ["click"],
    template: `<button :disabled="disabled" :data-button-type="type || undefined" @click="$emit('click', $event)"><slot name="icon" /><slot /></button>`,
  },
  NCheckbox: {
    props: ["checked", "disabled"],
    emits: ["update:checked"],
    template: `<label><input type="checkbox" :checked="checked" :disabled="disabled" @change="$emit('update:checked', $event.target.checked)" /><slot /></label>`,
  },
  NInputNumber: {
    props: ["value", "disabled"],
    emits: ["update:value"],
    template: `<input type="number" :value="value" :disabled="disabled" />`,
  },
  NModal: {
    props: ["show", "title"],
    emits: ["update:show"],
    template: `<div v-if="show" class="test-game-import-modal" role="dialog"><h2>{{ title }}</h2><slot /></div>`,
  },
  NProgress: {
    props: ["percentage"],
    template: `<div class="progress">{{ percentage }}%</div>`,
  },
  NSelect: {
    props: ["value", "options", "disabled"],
    emits: ["update:value"],
    template: `<select :value="value" :disabled="disabled"><option v-for="o in options" :key="o.value" :value="o.value">{{ o.label }}</option></select>`,
  },
  NSpin: { template: `<div class="spin" />` },
  NTag: { template: `<span class="tag"><slot /></span>` },
  useMessage: () => messageMock,
}))

function mountModal(props: Record<string, any> = {}) {
  const pinia = createPinia()
  setActivePinia(pinia)
  const accountStore = useAccountStore(pinia)
  accountStore.$patch({
    loadState: "ready",
    summary: {
      currentOwnerId: "default",
      owners: [{ id: "default", label: "主账号" }],
    },
  })
  const inventoryStore = useInventoryStore(pinia)
  const captureStore = usePacketCaptureStore(pinia)
  captureStore.manifestLoaded = true
  captureStore.manifestStatus = "ready"
  vi.spyOn(inventoryStore, "openScannerPanel").mockResolvedValue(undefined)
  vi.spyOn(inventoryStore, "closeScannerPanel").mockImplementation(() => {})
  vi.spyOn(captureStore, "connectForCapture").mockResolvedValue(true)
  vi.spyOn(captureStore, "syncFromBridge").mockImplementation(() => {})

  const wrapper = mount(GameImportModal, {
    props: {
      show: true,
      initialTab: "capture",
      ...props,
    },
    global: {
      plugins: [pinia],
      stubs: {
        RouterLink: { template: `<a><slot /></a>` },
        ConfirmDialog: { template: `<div />` },
        DriveDiscImportUndo: { template: `<button type="button" data-testid="undo-stub">撤销上次导入</button>` },
      },
    },
  })
  return { wrapper, inventoryStore, captureStore, accountStore }
}

describe("GameImportModal", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers()
  })

  afterEach(() => {
    usePacketCaptureStore().resetForTest()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it("supports dual-tab switching by click and keyboard arrows while sharing the helper status bar", async () => {
    // Default tab is OCR (left) and modal title matches toolbar button
    const defaultMount = mountModal({ initialTab: undefined })
    await flushPromises()
    expect(defaultMount.wrapper.text()).toContain("扫描 / 读取")
    expect(defaultMount.wrapper.get('[data-testid="tab-ocr-scan"]').attributes("aria-selected")).toBe("true")
    expect(defaultMount.wrapper.get('[data-testid="tab-packet-capture"]').attributes("aria-selected")).toBe("false")
    defaultMount.wrapper.unmount()

    const { wrapper, captureStore } = mountModal()
    captureStore.$patch({
      connected: true,
      helperVersion: "1.4.0",
      protocolVersion: 5,
      capabilities: ["ocr-scan", "packet-capture"],
      status: "ready",
    })
    await flushPromises()

    expect(wrapper.get('[data-layout-surface="game-import-modal"]').exists()).toBe(true)
    const statusPill = wrapper.get('[data-testid="helper-status-bar"]')
    expect(statusPill.text()).toContain("助手已连接")
    expect(statusPill.attributes("title")).toContain("Helper v1.4.0")
    expect(wrapper.get('[data-testid="tab-packet-capture"]').attributes("aria-selected")).toBe("true")
    expect(wrapper.get('[data-testid="tab-ocr-scan"]').attributes("aria-selected")).toBe("false")

    // Tab order: OCR left (index 0), capture right (index 1)
    const tabIds = wrapper.findAll('[role="tab"]').map(el => el.attributes("data-testid"))
    expect(tabIds).toEqual(["tab-ocr-scan", "tab-packet-capture"])

    // Prepare panel: 3-step cards, full_account on left, merge on left, live hidden, permanent disclaimer bar shown
    expect(wrapper.get('[data-testid="capture-step-cards"]').text()).toContain("点击开始抓包")
    expect(wrapper.get('[data-testid="capture-disclaimer-bar"]').text()).toContain("PktMon")
    expect(wrapper.find('[data-testid="capture-mode-live"]').exists()).toBe(false)
    const scopeCards = wrapper.findAll('[name="capture-scope"]')
    expect(scopeCards.map(el => (el.element as HTMLInputElement).value)).toEqual(["full_account", "discs_only"])
    expect((scopeCards[0].element as HTMLInputElement).checked).toBe(true)
    const overwriteCards = wrapper.findAll('[name="capture-overwrite"]')
    expect(overwriteCards.map(el => (el.element as HTMLInputElement).value)).toEqual(["merge", "overwrite"])
    expect((overwriteCards[0].element as HTMLInputElement).checked).toBe(true)
    expect(wrapper.text()).not.toContain("保留局内 Buff")

    await wrapper.get('[role="tablist"]').trigger("keydown", { key: "ArrowLeft" })
    await flushPromises()
    expect(wrapper.get('[data-testid="tab-ocr-scan"]').attributes("aria-selected")).toBe("true")
    expect(wrapper.get('[data-testid="tab-packet-capture"]').attributes("aria-selected")).toBe("false")

    await wrapper.get('[role="tablist"]').trigger("keydown", { key: "End" })
    await flushPromises()
    expect(wrapper.get('[data-testid="tab-packet-capture"]').attributes("aria-selected")).toBe("true")
  })

  it("shows Helper 1.3.1 inline upgrade card and lets the user switch to OCR immediately", async () => {
    const { wrapper, captureStore } = mountModal()
    captureStore.$patch({
      connected: true,
      helperVersion: "1.3.1",
      protocolVersion: 4,
      capabilities: [],
      status: "idle",
    })
    await flushPromises()

    expect(wrapper.get('[data-testid="helper-status-bar"]').text()).toContain("1.3.1")
    expect(wrapper.get('[data-testid="capture-helper-upgrade-card"]').text()).toContain("1.4.0")

    const upgradeSpy = vi.spyOn(captureStore, "upgradeHelperForCapture").mockResolvedValue(undefined)
    await wrapper.get('[data-testid="capture-upgrade-helper-btn"]').trigger("click")
    expect(upgradeSpy).toHaveBeenCalledOnce()

    await wrapper.get('[data-testid="upgrade-fallback-ocr-btn"]').trigger("click")
    await flushPromises()
    expect(wrapper.get('[data-testid="tab-ocr-scan"]').attributes("aria-selected")).toBe("true")
  })

  it("displays precise immediateTraffic=true (3.5s) vs immediateTraffic=false (15s timeout -> OCR switch) guidance", async () => {
    const { wrapper, captureStore } = mountModal()
    captureStore.$patch({
      connected: true,
      helperVersion: "1.4.0",
      protocolVersion: 5,
      capabilities: ["packet-capture"],
      status: "waiting_login",
      taskId: "t-1",
      immediateTraffic: false,
      receivedFirstList: false,
    })
    captureStore.armGuidanceTimers()
    await flushPromises()

    // 3.5s with immediateTraffic=false -> NO already_in_town alert
    vi.advanceTimersByTime(IMMEDIATE_TRAFFIC_GUIDANCE_DELAY_MS + 100)
    await flushPromises()
    expect(wrapper.find('[data-testid="capture-guidance-already-in-town"]').exists()).toBe(false)

    // 15s with immediateTraffic=false and 0 packets -> timeout guidance with one-click OCR button
    vi.advanceTimersByTime(NO_TRAFFIC_TIMEOUT_GUIDANCE_DELAY_MS)
    await flushPromises()
    const timeoutAlert = wrapper.get('[data-testid="capture-guidance-timeout"]')
    expect(timeoutAlert.text()).toContain("还未检测到游戏进入街区")

    // Clicking the one-click OCR button switches tab inside the modal
    await wrapper.get('[data-testid="capture-timeout-switch-ocr"]').trigger("click")
    await flushPromises()
    expect(wrapper.get('[data-testid="tab-ocr-scan"]').attributes("aria-selected")).toBe("true")

    // Switch back and test immediateTraffic=true -> 3.5s shows keycap hero card
    await wrapper.get('[data-testid="tab-packet-capture"]').trigger("click")
    captureStore.handleCaptureStatusEvent({ taskId: "t-1", immediateTraffic: true, packetCount: 18 })
    vi.advanceTimersByTime(IMMEDIATE_TRAFFIC_GUIDANCE_DELAY_MS + 50)
    await flushPromises()
    const inTownCard = wrapper.get('[data-testid="capture-guidance-already-in-town"]')
    expect(inTownCard.text()).toContain("检测到你已在游戏内")
    expect(inTownCard.text()).toContain("请退回登录页再进一次")
    expect(inTownCard.text()).toContain("ESC 菜单")
    expect(wrapper.get('[data-testid="capture-packet-count"]').text()).toContain("18")
    expect(wrapper.get('[data-testid="capture-countdown"]').text()).toContain("剩余")
  })

  it("keeps capture running when modal closes and only sends stop_capture on explicit stop", async () => {
    const { wrapper, captureStore } = mountModal()
    captureStore.$patch({
      connected: true,
      helperVersion: "1.4.0",
      protocolVersion: 5,
      capabilities: ["packet-capture"],
      status: "live",
      mode: "live",
      taskId: "t-live",
    })
    await flushPromises()

    const stopSpy = vi.spyOn(captureStore, "stopCapture").mockResolvedValue(undefined)
    await wrapper.setProps({ show: false })
    await flushPromises()
    expect(stopSpy).not.toHaveBeenCalled()
    expect(messageMock.info).toHaveBeenCalledWith(expect.stringContaining("后台运行"))

    await wrapper.setProps({ show: true })
    await flushPromises()
    await wrapper.get('[data-testid="capture-stop-button"]').trigger("click")
    expect(stopSpy).toHaveBeenCalledOnce()
  })

  it("shows mutual-exclusion guard when OCR scan is active", async () => {
    const { wrapper, inventoryStore, captureStore } = mountModal()
    inventoryStore.scanStatus = "scanning"
    captureStore.$patch({
      connected: true,
      helperVersion: "1.4.0",
      protocolVersion: 5,
      capabilities: ["ocr-scan", "packet-capture"],
      status: "ready",
    })
    await flushPromises()

    expect(wrapper.get('[data-testid="capture-ocr-mutex-alert"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="capture-start-button"]').attributes("disabled")).toBeDefined()
  })

  it("renders error card with copy-diagnostics action instead of prominent raw error code banner", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    })
    const { wrapper, captureStore } = mountModal()
    captureStore.$patch({
      connected: true,
      helperVersion: "1.4.0",
      protocolVersion: 5,
      capabilities: ["packet-capture"],
    })
    captureStore.applyCaptureFailure({ code: "capture_client_timeout", phase: "capture" })
    await flushPromises()

    const errorPanel = wrapper.get('[data-testid="capture-error-panel"]')
    expect(errorPanel.text()).toContain("抓包等待超时")
    expect(errorPanel.find(".capture-error-code").exists()).toBe(false)

    await wrapper.get('[data-testid="capture-copy-diagnostics-btn"]').trigger("click")
    await flushPromises()
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining("capture_client_timeout"))
    expect(messageMock.success).toHaveBeenCalledWith("已复制诊断信息")

    // When Helper already provides a copy_diagnostics action and retry action, do not render duplicate copy buttons and wire retry to startCapture
    const startSpy = vi.spyOn(captureStore, "startCapture").mockResolvedValue(true)
    captureStore.applyCaptureFailure({
      code: "capture_manifest_invalid",
      phase: "prepare",
      title: "抓包引擎版本信息无效",
      actions: [
        { kind: "retry", label: "重试" },
        { kind: "copy_diagnostics", label: "复制诊断信息" },
      ],
    }, { phase: "prepare" })
    await flushPromises()

    const copyButtons = wrapper.findAll("button").filter(btn => btn.text().includes("复制诊断信息"))
    expect(copyButtons).toHaveLength(1)
    expect(wrapper.find('[data-testid="capture-error-panel"]').text()).not.toContain("扫描器准备过程中发生未分类错误")

    const retryBtn = wrapper.findAll("button").find(btn => btn.text().trim() === "重试")
    await retryBtn!.trigger("click")
    expect(startSpy).toHaveBeenCalledOnce()

    // Reopening the modal after an error resets stale failure back to ready config panel
    await wrapper.setProps({ show: false })
    await flushPromises()
    await wrapper.setProps({ show: true })
    await flushPromises()
    expect(captureStore.status).toBe("ready")
    expect(wrapper.find('[data-testid="capture-error-panel"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="capture-config-panel"]').exists()).toBe(true)
  })

  it("hides W-engine count in preview when scope is discs_only", async () => {
    const { wrapper, captureStore } = mountModal()
    captureStore.$patch({
      connected: true,
      helperVersion: "1.4.0",
      protocolVersion: 5,
      capabilities: ["packet-capture"],
      scope: "discs_only",
      status: "preview",
      pendingSnapshot: {
        wEngines: [{ id: "we-1" }, { id: "we-2" }],
        agents: [],
      },
      previewPlan: {
        preview: {
          driveDiscs: { currentCount: 10, nextCount: 12, summary: { added: 2, updated: 0, skipped: 10, removed: 0 } },
          agents: [],
          warnings: [],
        },
      },
    })
    await flushPromises()

    const agentMetric = wrapper.get('[data-testid="preview-agents-metric"]')
    expect(agentMetric.text()).toContain("本次不导入")
    expect(agentMetric.text()).not.toContain("音擎 2 件")
  })

  it("shows prominent UID mismatch warning in preview when captured UID differs from account history", async () => {
    const { wrapper, captureStore } = mountModal()
    captureStore.$patch({
      connected: true,
      helperVersion: "1.4.0",
      protocolVersion: 5,
      capabilities: ["packet-capture"],
      scope: "full_account",
      status: "preview",
      targetOwnerLabel: "主账号",
      pendingSnapshot: { wEngines: [], agents: [] },
      previewPlan: {
        preview: {
          uidMismatch: {
            incomingUid: "1399999999",
            existingUids: ["1302309616"],
            enkaUid: "1302309616",
          },
          driveDiscs: { currentCount: 10, nextCount: 12, summary: { added: 2, updated: 0, skipped: 10, removed: 0 } },
          agents: [],
          warnings: [],
        },
      },
    })
    await flushPromises()

    const alert = wrapper.get('[data-testid="preview-uid-mismatch-alert"]')
    expect(alert.text()).toContain("1399999999")
    expect(alert.text()).toContain("1302309616")
  })

  it("displays teammate-only sync badge in preview when teammate-only agents are mapped", async () => {
    const { wrapper, captureStore } = mountModal()
    captureStore.$patch({
      connected: true,
      helperVersion: "1.4.0",
      protocolVersion: 5,
      capabilities: ["packet-capture"],
      scope: "full_account",
      status: "preview",
      pendingSnapshot: { wEngines: [{ id: "we-1" }], agents: [] },
      previewPlan: {
        preview: {
          driveDiscs: { currentCount: 10, nextCount: 12, summary: { added: 2, updated: 0, skipped: 10, removed: 0 } },
          agents: [
            { agentId: "soldier_11", agentName: "11号", teammateOnly: false, hasChanges: true },
            { agentId: "yaojiayin", agentName: "耀嘉音", teammateOnly: true, hasChanges: true },
            { agentId: "nicole", agentName: "妮可", teammateOnly: true, hasChanges: true },
          ],
          skippedAgents: [],
          warnings: [],
        },
      },
    })
    await flushPromises()

    const agentMetric = wrapper.get('[data-testid="preview-agents-metric"]')
    expect(agentMetric.text()).toContain("含队友联动 2 个")
    expect(agentMetric.text()).toContain("更新角色 3 个")
  })

  it("warns and disables overwrite option when capture integrity is incomplete, and shows multi-account UID reminder", async () => {
    const { wrapper, captureStore } = mountModal()
    const accountStore = useAccountStore()
    accountStore.summary = {
      currentOwnerId: "default",
      owners: [
        { id: "default", label: "主账号" },
        { id: "alt", label: "小号" },
      ],
    }

    captureStore.$patch({
      connected: true,
      helperVersion: "1.4.0",
      protocolVersion: 5,
      capabilities: ["packet-capture"],
      scope: "full_account",
      overwriteMode: "overwrite",
      status: "preview",
      targetOwnerLabel: "主账号",
      pendingIntegrity: {
        complete: false,
        settledByTimeout: true,
        missedPackets: 2,
        kcpGapsSkipped: 0,
        kcpBacklogOverflows: 0,
        missingCategories: ["wEngines"],
      },
      pendingSnapshot: { wEngines: [], agents: [] },
      previewPlan: {
        preview: {
          driveDiscs: { currentCount: 10, nextCount: 12, summary: { added: 2, updated: 0, skipped: 10, removed: 0 } },
          agents: [],
          warnings: [],
        },
      },
    })
    await flushPromises()

    const integrityAlert = wrapper.get('[data-testid="preview-integrity-warning"]')
    expect(integrityAlert.text()).toContain("已锁定为安全合并模式")
    expect(integrityAlert.text()).toContain("音擎")

    const overwriteCard = wrapper.get('[data-testid="preview-overwrite-card"]')
    expect(overwriteCard.classes()).toContain("disabled")
    expect((overwriteCard.get('input[type="radio"]').element as HTMLInputElement).disabled).toBe(true)

    const multiAccountAlert = wrapper.get('[data-testid="preview-multi-account-confirm-alert"]')
    expect(multiAccountAlert.text()).toContain("共有 2 个账号")
    expect(multiAccountAlert.text()).toContain("主账号")
  })

  it("shows external tab notice and disables start capture when another tab owns an active capture", async () => {
    const { wrapper, captureStore } = mountModal()
    captureStore.$patch({
      connected: true,
      helperVersion: "1.4.0",
      protocolVersion: 5,
      capabilities: ["packet-capture"],
      manifestStatus: "ready",
      status: "ready",
      externalCaptureTaskId: "task-owned-by-tab-a",
    })
    await flushPromises()

    const alert = wrapper.get('[data-testid="capture-external-tab-alert"]')
    expect(alert.text()).toContain("另一个计算器标签页")
    const startBtn = wrapper.get('[data-testid="capture-start-button"]')
    expect((startBtn.element as HTMLButtonElement).disabled).toBe(true)
  })
})
