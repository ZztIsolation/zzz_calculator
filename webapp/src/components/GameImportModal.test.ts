import { flushPromises, mount } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import GameImportModal from "@/components/GameImportModal.vue"
import { useAccountStore } from "@/stores/account"
import { helperVersionAtLeast, REQUIRED_HELPER_VERSION, useInventoryStore } from "@/stores/inventory"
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
    template: `<select :value="value" :disabled="disabled" @change="$emit('update:value', $event.target.value)"><option v-for="o in options" :key="o.value" :value="o.value">{{ o.label }}</option></select>`,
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
  vi.spyOn(accountStore, "load").mockResolvedValue(accountStore.summary as any)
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

  it("supports dual-tab switching by click and keyboard arrows while keeping a single inline helper status pill", async () => {
    // Default tab is Packet Capture (left) and OCR tab (right) has no "推荐" or "极速" badge
    const defaultMount = mountModal({ initialTab: undefined })
    await flushPromises()
    expect(defaultMount.wrapper.text()).toContain("从游戏导入")
    expect(defaultMount.wrapper.get('[data-testid="tab-packet-capture"]').attributes("aria-selected")).toBe("true")
    expect(defaultMount.wrapper.get('[data-testid="tab-ocr-scan"]').attributes("aria-selected")).toBe("false")
    expect(defaultMount.wrapper.get('[data-testid="tab-packet-capture"]').text()).not.toContain("极速")
    expect(defaultMount.wrapper.get('[data-testid="tab-ocr-scan"]').text()).not.toContain("推荐")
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
    expect(statusPill.attributes("title")).toContain("扫描助手 v1.4.0")
    expect(wrapper.get('[data-testid="tab-packet-capture"]').attributes("aria-selected")).toBe("true")
    expect(wrapper.get('[data-testid="tab-ocr-scan"]').attributes("aria-selected")).toBe("false")

    // Tab order: capture left (index 0), OCR right (index 1)
    const tabIds = wrapper.findAll('[role="tab"]').map(el => el.attributes("data-testid"))
    expect(tabIds).toEqual(["tab-packet-capture", "tab-ocr-scan"])

    // Prepare panel: compact quick hint instead of 3-step cards, scope cards only (overwrite moved to preview), user's PktMon disclaimer kept verbatim
    expect(wrapper.find('[data-testid="capture-step-cards"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="capture-quick-hint"]').text()).toContain("进入游戏")
    expect(wrapper.get('[data-testid="capture-disclaimer-bar"]').text()).toContain("Windows 系统自带网络监视器（PktMon）被动读取登录数据包")
    expect(wrapper.find('[data-testid="capture-mode-live"]').exists()).toBe(false)
    const scopeCards = wrapper.findAll('[name="capture-scope"]')
    expect(scopeCards.map(el => (el.element as HTMLInputElement).value)).toEqual(["full_account", "discs_only"])
    expect((scopeCards[0].element as HTMLInputElement).checked).toBe(true)
    expect(wrapper.findAll('[name="capture-overwrite"]')).toHaveLength(0)
    expect(wrapper.text()).not.toContain("保留局内 Buff")

    await wrapper.get('[role="tablist"]').trigger("keydown", { key: "ArrowRight" })
    await flushPromises()
    expect(wrapper.get('[data-testid="tab-ocr-scan"]').attributes("aria-selected")).toBe("true")
    expect(wrapper.get('[data-testid="tab-packet-capture"]').attributes("aria-selected")).toBe("false")

    await wrapper.get('[role="tablist"]').trigger("keydown", { key: "Home" })
    await flushPromises()
    expect(wrapper.get('[data-testid="tab-packet-capture"]').attributes("aria-selected")).toBe("true")

    await wrapper.get('[role="tablist"]').trigger("keydown", { key: "End" })
    await flushPromises()
    expect(wrapper.get('[data-testid="tab-ocr-scan"]').attributes("aria-selected")).toBe("true")
  })

  it("shows a single Helper 1.3.1 upgrade card without duplicate top bar and preserves upgrade progress across restart disconnect", async () => {
    const { wrapper, captureStore } = mountModal()
    captureStore.$patch({
      connected: true,
      helperVersion: "1.3.1",
      protocolVersion: 4,
      capabilities: [],
      status: "idle",
    })
    await flushPromises()

    // No duplicate top status bar with second upgrade button
    expect(wrapper.find('[data-testid="helper-inline-upgrade-btn"]').exists()).toBe(false)
    const upgradeCard = wrapper.get('[data-testid="capture-helper-upgrade-card"]')
    expect(upgradeCard.text()).toContain("1.3.1")
    expect(upgradeCard.text()).toContain("1.4.0")

    const upgradeSpy = vi.spyOn(captureStore, "upgradeHelperForCapture").mockResolvedValue(undefined)
    await wrapper.get('[data-testid="capture-upgrade-helper-btn"]').trigger("click")
    expect(upgradeSpy).toHaveBeenCalledOnce()

    // During restart disconnect while helperUpdating is true, stay on upgrade card and do NOT flash disconnected card
    captureStore.$patch({
      connected: false,
      helperUpdating: true,
      helperUpdatePercent: 100,
      helperUpdateMessage: "新版已就绪，正在重启并重新连接…",
    })
    await flushPromises()
    expect(wrapper.find('[data-testid="capture-disconnected-card"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="capture-helper-upgrade-card"]').text()).toContain("正在更新扫描助手")
    expect(wrapper.find('[data-testid="capture-disclaimer-bar"]').exists()).toBe(false)

    // Stop updating and verify OCR fallback matches the actual OCR minimum Helper version
    captureStore.$patch({ connected: true, helperUpdating: false })
    await flushPromises()
    const canFallbackToOcr = helperVersionAtLeast("1.3.1", REQUIRED_HELPER_VERSION)
    if (canFallbackToOcr) {
      expect(wrapper.get('[data-testid="capture-helper-upgrade-card"]').text()).toContain("更新前仍可使用屏幕扫描")
      await wrapper.get('[data-testid="upgrade-fallback-ocr-btn"]').trigger("click")
      await flushPromises()
      expect(wrapper.get('[data-testid="tab-ocr-scan"]').attributes("aria-selected")).toBe("true")
    } else {
      expect(wrapper.get('[data-testid="capture-helper-upgrade-card"]').text()).toContain("请先更新扫描助手后再继续导入")
      expect(wrapper.get('[data-testid="capture-helper-upgrade-card"]').text()).not.toContain("更新前仍可使用屏幕扫描")
      expect(wrapper.find('[data-testid="upgrade-fallback-ocr-btn"]').exists()).toBe(false)
    }
  })

  it("hides OCR fallback guidance and button when the connected Helper is below the OCR minimum version", async () => {
    const { wrapper, captureStore } = mountModal()
    captureStore.$patch({
      connected: true,
      helperVersion: "1.2.0",
      protocolVersion: 3,
      capabilities: [],
      status: "idle",
    })
    await flushPromises()

    const upgradeCard = wrapper.get('[data-testid="capture-helper-upgrade-card"]')
    expect(upgradeCard.text()).toContain("1.2.0")
    expect(upgradeCard.text()).toContain("1.4.0")
    expect(upgradeCard.text()).toContain("请先更新扫描助手后再继续导入")
    expect(upgradeCard.text()).not.toContain("更新前仍可使用屏幕扫描")
    expect(wrapper.find('[data-testid="upgrade-fallback-ocr-btn"]').exists()).toBe(false)
  })

  it("displays precise immediateTraffic=true (3.5s) vs immediateTraffic=false (15s timeout -> stop capture & switch OCR) guidance", async () => {
    const { wrapper, captureStore } = mountModal()
    const stopSpy = vi.spyOn(captureStore, "stopCapture").mockImplementation(async () => {
      captureStore.setStatus("ready")
    })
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

    // 15s with immediateTraffic=false and 0 packets -> timeout guidance replaces hero spinner cleanly
    vi.advanceTimersByTime(NO_TRAFFIC_TIMEOUT_GUIDANCE_DELAY_MS)
    await flushPromises()
    const timeoutAlert = wrapper.get('[data-testid="capture-guidance-timeout"]')
    expect(timeoutAlert.text()).toContain("还未检测到进入游戏")
    expect(wrapper.find('[data-testid="capture-listening-hero"]').exists()).toBe(false)

    // Clicking the timeout OCR button stops capture FIRST, then switches to OCR tab (no mutex dead-loop)
    await wrapper.get('[data-testid="capture-timeout-switch-ocr"]').trigger("click")
    await flushPromises()
    expect(stopSpy).toHaveBeenCalledOnce()
    expect(wrapper.get('[data-testid="tab-ocr-scan"]').attributes("aria-selected")).toBe("true")

    // Switch back and test immediateTraffic=true -> 3.5s shows keycap hero card and folds packet count in tech details
    await wrapper.get('[data-testid="tab-packet-capture"]').trigger("click")
    captureStore.$patch({ status: "waiting_login", taskId: "t-1", immediateTraffic: false, guidanceKind: "" })
    captureStore.handleCaptureStatusEvent({ taskId: "t-1", immediateTraffic: true, packetCount: 18 })
    vi.advanceTimersByTime(IMMEDIATE_TRAFFIC_GUIDANCE_DELAY_MS + 50)
    await flushPromises()
    const inTownCard = wrapper.get('[data-testid="capture-guidance-already-in-town"]')
    expect(inTownCard.text()).toContain("检测到你已在游戏内")
    expect(inTownCard.text()).toContain("请返回登录页，重新进入游戏")
    expect(inTownCard.text()).toContain("ESC 菜单")
    expect(wrapper.get('[data-testid="capture-tech-details"]').text()).toContain("18")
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

  it("hides agents/W-engine metric card completely in preview when scope is discs_only", async () => {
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

    expect(wrapper.find('[data-testid="preview-agents-metric"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain("音擎 2 件")
  })

  it("renders preview refresh notice and expandable full deletion list with manual-disc tags", async () => {
    const { wrapper, captureStore } = mountModal()
    captureStore.$patch({
      connected: true,
      helperVersion: "1.4.0",
      protocolVersion: 5,
      capabilities: ["packet-capture"],
      scope: "full_account",
      overwriteMode: "overwrite",
      status: "preview",
      previewRefreshNotice: "仓库数据刚发生变化，已重新计算变更，请再次核对后导入。",
      pendingSnapshot: { wEngines: [], agents: [] },
      previewPlan: {
        removedDiscs: [{
            id: "manual-1",
            setId: "woodpecker_electro",
            setName: "啄木鸟电音",
            partition: 4,
            level: 15,
            mainStat: { stat: "critRate", value: 24 },
            provenance: { manual: { createdAt: "2026-12-01" } },
          }],
        preview: {
          driveDiscs: { currentCount: 1, nextCount: 0, summary: { added: 0, updated: 0, skipped: 0, removed: 1 } },
          agents: [],
          warnings: [],
        },
      },
    })
    await flushPromises()

    expect(wrapper.get('[data-testid="preview-refresh-notice"]').text()).toContain("仓库数据刚发生变化")
    const removedDetails = wrapper.get('[data-testid="capture-removed-details"]')
    expect(removedDetails.text()).toContain("查看将被删除的 1 张驱动盘")
    expect(removedDetails.text()).toContain("啄木鸟电音")
    expect(removedDetails.text()).toContain("4号位")
    expect(removedDetails.text()).toContain("手动添加")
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
    expect(agentMetric.text()).toContain("含队友 2 名")
    expect(agentMetric.text()).toContain("更新角色 3 名")
  })

  it("warns and disables overwrite option when capture integrity is incomplete, and renders multi-account target selector instead of noisy UID alert", async () => {
    const { wrapper, captureStore } = mountModal()
    const accountStore = useAccountStore()
    accountStore.summary = {
      currentOwnerId: "default",
      owners: [
        { id: "default", label: "主账号", driveDiscCount: 10 },
        { id: "alt", label: "小号", driveDiscCount: 2 },
      ],
    }
    const updateOwnerSpy = vi.spyOn(captureStore, "updatePreviewTargetOwner").mockResolvedValue(undefined)

    captureStore.$patch({
      connected: true,
      helperVersion: "1.4.0",
      protocolVersion: 5,
      capabilities: ["packet-capture"],
      scope: "full_account",
      overwriteMode: "overwrite",
      status: "preview",
      targetOwnerId: "default",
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
    expect(integrityAlert.text()).toContain("已暂停删除旧盘")
    expect(integrityAlert.text()).toContain("音擎")
    expect(integrityAlert.text()).not.toContain("缓冲区")

    const overwriteCard = wrapper.get('[data-testid="preview-overwrite-card"]')
    expect(overwriteCard.classes()).toContain("disabled")
    expect((overwriteCard.get('input[type="radio"]').element as HTMLInputElement).disabled).toBe(true)

    expect(wrapper.find('[data-testid="preview-multi-account-confirm-alert"]').exists()).toBe(false)
    const ownerSelect = wrapper.get('[data-testid="preview-owner-select"]')
    expect(ownerSelect.text()).toContain("主账号（现有 10 张）")
    expect(ownerSelect.text()).toContain("小号（现有 2 张）")
    await ownerSelect.setValue("alt")
    await flushPromises()
    expect(updateOwnerSpy).toHaveBeenCalledWith("alt")
  })

  it("supports selecting target account before capture and prioritizes primary finish button without undo in done state", async () => {
    const { wrapper, captureStore, accountStore } = mountModal()
    accountStore.summary = {
      currentOwnerId: "default",
      owners: [
        { id: "default", label: "主账号", driveDiscCount: 946 },
        { id: "alt", label: "小号", driveDiscCount: 12 },
      ],
    }
    const startSpy = vi.spyOn(captureStore, "startCapture").mockResolvedValue(true)

    captureStore.$patch({
      connected: true,
      helperVersion: "1.4.0",
      protocolVersion: 5,
      capabilities: ["packet-capture"],
      manifestStatus: "ready",
      status: "ready",
    })
    await flushPromises()

    const configSelect = wrapper.get('[data-testid="capture-config-owner-select"]')
    expect(configSelect.text()).toContain("主账号（现有 946 张）")
    expect(configSelect.text()).toContain("小号（现有 12 张）")
    await configSelect.setValue("alt")
    await flushPromises()

    expect(wrapper.get('[data-testid="capture-config-owner-switch-hint"]').text()).toContain("小号")
    await wrapper.get('[data-testid="capture-start-button"]').trigger("click")
    await flushPromises()
    expect(startSpy).toHaveBeenCalledWith(expect.objectContaining({ ownerId: "alt" }))

    // Done panel: no undo button, clean target description, primary close button ("完成") over secondary recapture
    captureStore.$patch({
      status: "done",
      targetOwnerId: "alt",
      targetOwnerLabel: "小号",
      lastImportSummary: {
        added: 120,
        updated: 0,
        skipped: 0,
        removed: 0,
        agentCount: 18,
        changedAgentCount: 18,
        wEngineCount: 30,
        idempotent: false,
        isNoop: false,
        importedAt: "2026-12-11T10:00:00Z",
      },
    })
    await flushPromises()

    const donePanel = wrapper.get('[data-testid="capture-done-panel"]')
    expect(donePanel.find('[data-testid="undo-stub"]').exists()).toBe(false)
    expect(donePanel.get('[data-testid="capture-done-description"]').text()).toContain("已写入账号「小号」")
    expect(donePanel.get('[data-testid="capture-done-close-btn"]').attributes("data-button-type")).toBe("primary")
    expect(donePanel.get('[data-testid="capture-done-recapture-btn"]').attributes("data-button-type")).toBeUndefined()

    await donePanel.get('[data-testid="capture-done-close-btn"]').trigger("click")
    expect(wrapper.emitted("update:show")?.at(-1)).toEqual([false])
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
    expect(alert.text()).toContain("另一个标签页正在抓包")
    const startBtn = wrapper.get('[data-testid="capture-start-button"]')
    expect((startBtn.element as HTMLButtonElement).disabled).toBe(true)
  })

  it("keeps preview panel open with replan error alert, disables confirm, and reconciles deleted owner", async () => {
    const { wrapper, captureStore, accountStore } = mountModal()
    accountStore.summary = {
      currentOwnerId: "default",
      owners: [
        { id: "default", label: "主账号", driveDiscCount: 5 },
        { id: "alt", label: "小号", driveDiscCount: 0 },
      ],
    }
    const reconcileSpy = vi.spyOn(captureStore, "reconcileDeletedTargetOwner")
    captureStore.$patch({
      connected: true,
      helperVersion: "1.4.0",
      protocolVersion: 5,
      capabilities: ["packet-capture"],
      status: "preview",
      targetOwnerId: "alt",
      targetOwnerLabel: "小号",
      pendingSnapshot: { driveDiscs: [], agents: [] },
      previewPlan: null,
      previewError: {
        code: "PACKET_CAPTURE_EMPTY_OVERWRITE_REJECTED",
        phase: "import",
        severity: "warning",
        title: "已阻止空背包覆盖清空",
        message: "本次抓包未读取到任何驱动盘。",
        remedy: "请改用安全合并模式。",
        retryable: true,
        actions: [{ kind: "retry_capture", label: "重试抓包" }],
        diagnosticId: "",
        details: {},
      },
    })
    await flushPromises()

    expect(wrapper.get('[data-testid="capture-preview-panel"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="preview-replan-error"]').text()).toContain("已阻止空背包覆盖清空")
    expect(wrapper.get('[data-testid="preview-owner-select"]').exists()).toBe(true)
    expect((wrapper.get('[data-testid="capture-confirm-import-btn"]').element as HTMLButtonElement).disabled).toBe(true)

    // Deleting "alt" from accountStore.owners triggers reconcileDeletedTargetOwner
    accountStore.summary = {
      currentOwnerId: "default",
      owners: [{ id: "default", label: "主账号", driveDiscCount: 5 }],
    }
    await flushPromises()
    expect(reconcileSpy).toHaveBeenCalledOnce()
    expect(captureStore.targetOwnerId).toBe("")
    expect(wrapper.get('[data-testid="preview-owner-select"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="preview-replan-error"]').text()).toContain("重新选择")
    expect((wrapper.get('[data-testid="capture-confirm-import-btn"]').element as HTMLButtonElement).disabled).toBe(true)
  })

  it("hides undo hint on noop/idempotent done, resets on recapture, passes options on repair, and refreshes account counts on open", async () => {
    const { wrapper, captureStore, accountStore } = mountModal({ show: false })
    accountStore.summary = {
      currentOwnerId: "default",
      owners: [
        { id: "default", label: "主账号", driveDiscCount: 5 },
        { id: "alt", label: "小号", driveDiscCount: 2 },
      ],
    }
    const loadSpy = vi.spyOn(accountStore, "load").mockResolvedValue(accountStore.summary as any)
    const syncClaimSpy = vi.spyOn(captureStore, "syncExternalTabClaim")

    await wrapper.setProps({ show: true })
    await flushPromises()
    expect(loadSpy).toHaveBeenCalledOnce()

    window.dispatchEvent(new Event("focus"))
    expect(syncClaimSpy).toHaveBeenCalled()

    // Noop done state hides undo hint, and recapture calls resetForNewCapture
    const resetSpy = vi.spyOn(captureStore, "resetForNewCapture")
    captureStore.$patch({
      connected: true,
      helperVersion: "1.4.0",
      protocolVersion: 5,
      capabilities: ["packet-capture"],
      status: "done",
      lastImportSummary: {
        added: 0,
        updated: 0,
        skipped: 5,
        removed: 0,
        agentCount: 1,
        changedAgentCount: 0,
        wEngineCount: 1,
        idempotent: true,
        isNoop: true,
        importedAt: "2026-12-11T10:00:00Z",
      },
    })
    await flushPromises()
    expect(wrapper.find('[data-testid="capture-done-undo-hint"]').exists()).toBe(false)
    await wrapper.get('[data-testid="capture-done-recapture-btn"]').trigger("click")
    expect(resetSpy).toHaveBeenCalledOnce()

    // repair_capture forwards user scope, overwriteMode, and selected ownerId
    const startSpy = vi.spyOn(captureStore, "startCapture").mockResolvedValue(true)
    captureStore.$patch({
      scope: "discs_only",
      overwriteMode: "overwrite",
      status: "error",
      failure: {
        code: "capture_package_corrupt",
        phase: "prepare",
        severity: "error",
        title: "抓包组件校验失败",
        message: "文件已损坏",
        remedy: "请修复",
        retryable: true,
        actions: [{ kind: "repair_capture", label: "重新下载并修复组件" }],
        diagnosticId: "",
        details: {},
      },
    })
    await flushPromises()
    const repairBtn = wrapper.findAll("button").find(btn => btn.text().includes("重新下载并修复组件"))!
    await repairBtn.trigger("click")
    expect(startSpy).toHaveBeenCalledWith({
      mode: "once",
      scope: "discs_only",
      overwriteMode: "overwrite",
      ownerId: "default",
      forceRepair: true,
    })

    // Helper disconnect while status === "importing" must keep importing spinner visible and NOT flip to disconnected card
    captureStore.$patch({
      connected: false,
      connecting: false,
      status: "importing",
      statusMessage: "正在保存到本地账号…",
    })
    await flushPromises()
    expect(wrapper.find('[data-testid="capture-disconnected-card"]').exists()).toBe(false)
    expect(wrapper.text()).toContain("正在保存到本地账号")
  })

  it("cancels pending open flow if modal closes before accountStore.load resolves", async () => {
    const { wrapper, captureStore, accountStore } = mountModal({ show: false, initialTab: "capture" })
    let resolveLoad!: (val: any) => void
    vi.spyOn(accountStore, "load").mockImplementation(() => new Promise(resolve => { resolveLoad = resolve }))
    const connectSpy = vi.spyOn(captureStore, "connectForCapture").mockResolvedValue(true)

    await wrapper.setProps({ show: true })
    // Close modal before accountStore.load() finishes
    await wrapper.setProps({ show: false })
    resolveLoad({ currentOwnerId: "default", owners: [{ id: "default", label: "主账号" }] })
    await flushPromises()

    expect(connectSpy).not.toHaveBeenCalled()
  })

  it("does not misreport OCR scanning or close the scanner bridge while Helper 1.3.1 is upgrading", async () => {
    const { wrapper, captureStore, inventoryStore } = mountModal({ initialTab: "capture" })
    captureStore.$patch({
      connected: true,
      helperVersion: "1.3.1",
      protocolVersion: 4,
      capabilities: [],
      status: "idle",
      helperUpdating: true,
      helperUpdatePercent: 45,
      helperUpdateMessage: "正在下载扫描助手更新...",
    })
    inventoryStore.scanStatus = "preparing"
    await flushPromises()

    expect(wrapper.find('[data-testid="capture-ocr-mutex-alert"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="capture-helper-upgrade-card"]').text()).toContain("45%")

    const closeSpy = vi.spyOn(inventoryStore, "closeScannerPanel")
    await wrapper.setProps({ show: false })
    await flushPromises()

    expect(closeSpy).not.toHaveBeenCalled()
    expect(messageMock.info).toHaveBeenCalledWith(expect.stringContaining("后台更新"))
  })

  it("distinguishes first-time download-first onboarding, download polling wait, returning auto-launch, and terminal connect errors", async () => {
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null)
    const { wrapper, captureStore } = mountModal()
    captureStore.$patch({
      connected: false,
      connecting: false,
      helperEverConnected: false,
      helperWaitMode: "",
      failure: null,
      status: "idle",
    })
    await flushPromises()

    // 1. First-time user sees clean onboarding card with primary Download button and NO warning alert
    const card = wrapper.get('[data-testid="capture-disconnected-card"]')
    expect(card.text()).toContain("下载并运行扫描助手")
    expect(card.find('[role="alert"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="capture-download-helper-btn"]').attributes("data-button-type")).toBe("primary")
    expect(wrapper.get('[data-testid="capture-launch-connect-btn"]').attributes("data-button-type")).toBeUndefined()

    // 2. Clicking Download opens installer and switches to calm polling wait state
    await wrapper.get('[data-testid="capture-download-helper-btn"]').trigger("click")
    await flushPromises()
    expect(openSpy).toHaveBeenCalledOnce()
    expect(captureStore.helperWaitMode).toBe("downloading")
    expect(wrapper.get('[data-testid="capture-downloading-wait-card"]').text()).toContain("等待扫描助手运行")

    // 3. Returning-user auto-launch shows calm launching card
    captureStore.helperWaitMode = "launching"
    await flushPromises()
    expect(wrapper.get('[data-testid="capture-launching-card"]').text()).toContain("正在启动扫描助手")

    // 4. Terminal connection error (e.g. 403 origin rejection or browser permission denial) renders ScannerErrorState directly
    captureStore.stopCaptureHelperPolling()
    captureStore.failure = {
      code: "loopback_permission_denied",
      phase: "connect",
      severity: "warning",
      title: "浏览器已阻止连接扫描助手",
      message: "当前网站没有访问本机扫描助手的权限。",
      remedy: "请在地址栏左侧允许访问。",
      retryable: true,
      actions: [{ kind: "retry_connect", label: "重新连接" }],
      diagnosticId: "",
      details: {},
    }
    await flushPromises()
    const errorState = wrapper.get('[data-testid="capture-connect-error-state"]')
    expect(errorState.text()).toContain("浏览器已阻止连接扫描助手")
    expect(wrapper.find('[data-testid="capture-disconnected-card"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it("shows live refresh warning and live write error simultaneously without masking, and shows OCR refresh recovery inside the modal", async () => {
    const { wrapper, captureStore, inventoryStore } = mountModal()
    captureStore.$patch({
      isWindowsPlatform: true,
      status: "live",
      connected: true,
      helperVersion: "1.4.0",
      protocolVersion: 5,
      capabilities: ["packet-capture", "ocr-scan"],
      targetOwnerId: "default",
      refreshOwner: "default",
      liveSyncCount: 1,
      liveLastError: "第二次同步未写入",
    })
    await flushPromises()
    expect(wrapper.find('[data-testid="capture-live-refresh-alert"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="capture-live-error-alert"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="capture-live-error-alert"]').text()).toContain("第二次同步未写入")

    const retrySpy = vi.spyOn(captureStore, "retryImportRefresh")
      .mockResolvedValueOnce("failed")
      .mockResolvedValueOnce("loaded")
    await wrapper.get('[data-testid="capture-retry-refresh-btn"]').trigger("click")
    await flushPromises()
    expect(messageMock.warning).toHaveBeenCalledWith(expect.stringContaining("页面刷新仍失败"))

    await wrapper.get('[data-testid="capture-retry-refresh-btn"]').trigger("click")
    await flushPromises()
    expect(retrySpy).toHaveBeenCalledTimes(2)
    expect(messageMock.success).toHaveBeenCalledWith("页面已重新加载。")

    // Switch to OCR tab and verify OCR refresh-failed alert and hidden green imported tag
    await wrapper.get('[data-testid="tab-ocr-scan"]').trigger("click")
    await flushPromises()
    inventoryStore.$patch({
      importRefreshOwner: "default",
      scanStatus: "complete",
      scanSession: {
        imported: true,
        refreshFailed: true,
        preview: { summary: { added: 1, updated: 0, skipped: 0, removed: 0, conflicts: 0 }, added: [], updated: [], removed: [] },
      },
    })
    await flushPromises()
    expect(wrapper.find('[data-testid="ocr-import-refresh-alert"]').exists()).toBe(true)
    expect(wrapper.text()).not.toContain("已导入仓库")
    const ocrRetry = vi.spyOn(inventoryStore, "retryCommittedImportRefresh").mockResolvedValueOnce("failed").mockResolvedValueOnce("loaded")
    await wrapper.get('[data-testid="ocr-retry-import-refresh"]').trigger("click")
    await flushPromises()
    expect(messageMock.warning).toHaveBeenCalledWith(expect.stringContaining("页面刷新仍失败"))
    await wrapper.get('[data-testid="ocr-retry-import-refresh"]').trigger("click")
    await flushPromises()
    expect(ocrRetry).toHaveBeenCalledTimes(2)
    wrapper.unmount()
  })
})
