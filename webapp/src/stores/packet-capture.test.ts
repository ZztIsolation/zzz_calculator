import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createPinia, setActivePinia } from "pinia"

import { buildGameIdIndex } from "@core/game-id-mapping.js"
import { ACCOUNT_SNAPSHOT_FORMAT, ACCOUNT_SNAPSHOT_VERSION } from "@core/account-import/index.js"
import { useAccountStore } from "@/stores/account"
import { useCatalogStore } from "@/stores/catalog"
import { useInventoryStore } from "@/stores/inventory"
import {
  CAPTURE_CLIENT_FALLBACK_TIMEOUT_MS,
  IMMEDIATE_TRAFFIC_GUIDANCE_DELAY_MS,
  NO_TRAFFIC_TIMEOUT_GUIDANCE_DELAY_MS,
  PACKET_CAPTURE_ACTIVE_OWNER_STORAGE_KEY,
  usePacketCaptureStore,
} from "@/stores/packet-capture"

const memory = vi.hoisted(() => ({
  store: null as any,
  buildSelection: null as any,
  legacySelection: null as any,
  fetchMock: null as any,
}))

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value ?? null))
}

vi.mock("@runtime/local-store.js", () => ({
  loadUserDriveDiscStore: vi.fn(async () => clone(memory.store)),
  loadUserDriveDiscStoreFresh: vi.fn(async () => clone(memory.store)),
  loadCurrentUserDriveDiscStoreFresh: vi.fn(async () => clone(memory.store)),
  currentInventoryWriteRevision: vi.fn(() => 1),
  saveUserDriveDiscStoreUnlocked: vi.fn(async (store: any) => {
    memory.store = clone(store)
    return clone(store)
  }),
  listAccounts: vi.fn(async () => ({
    currentOwnerId: memory.store.currentOwnerId,
    owners: clone(memory.store.owners),
  })),
  accountSummary: vi.fn(async () => ({
    currentOwnerId: memory.store.currentOwnerId,
    owners: clone(memory.store.owners),
  })),
  clearUserDriveDiscStore: vi.fn(),
  deleteDriveDiscLoadout: vi.fn(),
  deleteUserDriveDisc: vi.fn(),
  exportCurrentUserDriveDiscs: vi.fn(),
  planScannerExportImport: vi.fn(),
  setDriveDiscExclusions: vi.fn(),
  setDriveDiscReservations: vi.fn(),
  upsertDriveDiscLoadout: vi.fn(),
  upsertUserDriveDisc: vi.fn(),
}))

vi.mock("@runtime/build-storage", async (importOriginal) => {
  const actual = await importOriginal<any>()
  return {
    ...actual,
    readBuildSelectionDocument: vi.fn(() => clone(memory.buildSelection)),
    readLegacySelectionDocument: vi.fn(() => clone(memory.legacySelection)),
    writeSelectionDocuments: vi.fn((buildSelection: any, legacySelection: any) => {
      memory.buildSelection = clone(buildSelection)
      memory.legacySelection = clone(legacySelection)
    }),
  }
})

const mockCatalog: any = {
  agents: [{ id: "soldier_11", name: { zhCN: "11号" }, potentialVision: { maxLevel: 6 } }],
  displayAgents: [{ id: "soldier_11", name: { zhCN: "11号" }, potentialVision: { maxLevel: 6 } }],
  wEngines: [{ id: "hailfall_star_palace", name: { zhCN: "霰落星殿" }, modification: { minLevel: 1, maxLevel: 5 } }],
  displayWEngines: [{ id: "hailfall_star_palace", name: { zhCN: "霰落星殿" }, modification: { minLevel: 1, maxLevel: 5 } }],
  driveDiscSets: [{ id: "zzz_wiki_2121", name: { zhCN: "荆棘玫瑰" } }],
  displayDriveDiscSets: [{ id: "zzz_wiki_2121", name: { zhCN: "荆棘玫瑰" } }],
  statRules: { driveDisc: { sRankSubStatBaseStep: { critRate: 2.4, critDmg: 4.8 } } },
}
mockCatalog.gameIdIndex = buildGameIdIndex({
  agents: { "1041": { id: "soldier_11", name: "11号" } },
  wEngines: { "14109": { id: "hailfall_star_palace", name: "霰落星殿" } },
  driveDiscSuits: { "34200": { id: "zzz_wiki_2121", name: "荆棘玫瑰" } },
}, mockCatalog)

const sampleSnapshot = {
  format: ACCOUNT_SNAPSHOT_FORMAT,
  version: ACCOUNT_SNAPSHOT_VERSION,
  exportedAt: "2026-12-09T12:00:00.000Z",
  source: { name: "zzz-packet-capture", version: "0.2.0", kind: "packet-capture" },
  account: { uid: "1302309616" },
  skillLevelMode: "base",
  driveDiscs: [{
    id: "cap-d1",
    uid: "99001",
    equipmentId: 34241,
    level: 15,
    locked: true,
    mainStat: { propertyId: 11103, value: 2200 },
    subStats: [{ propertyId: 20103, value: 7.2, rolls: 3 }],
  }],
  wEngines: [{ id: "we-1", wEngineId: 14109, level: 60, modification: 5, phase: 2 }],
  agents: [{
    agentId: 1041,
    level: 60,
    mindscape: 3,
    coreSkill: "F",
    potential: 2,
    skills: { basic: 11 },
    equipped: { wEngineRef: "we-1", driveDiscRefs: { "1": "cap-d1" } },
  }],
}

function attachConnectedBridge(inventoryStore: ReturnType<typeof useInventoryStore>, hello: Record<string, any>) {
  const bridge: any = inventoryStore.ensureScannerBridge()
  const sent: any[] = []
  bridge._mode = "helper"
  bridge._helloData = clone(hello)
  bridge._ws = {
    readyState: WebSocket.OPEN,
    send: vi.fn((raw: string) => {
      const env = JSON.parse(raw)
      sent.push(env)
      const requestId = env.data?.requestId
      if (env.cmd === "ensure_capture") {
        queueMicrotask(() => {
          bridge._handleMessage({ cmd: "capture_ensure_progress", data: { stage: "download", percent: 60, message: "正在下载抓包组件..." } })
          bridge._handleMessage({ cmd: "capture_ready", data: { requestId, installed: true, engineVersion: "0.2.0" } })
        })
      } else if (env.cmd === "start_capture") {
        queueMicrotask(() => {
          bridge._handleMessage({ cmd: "capture_started", data: { requestId, taskId: "task-v5", mode: env.data.mode } })
        })
      } else if (env.cmd === "stop_capture") {
        queueMicrotask(() => {
          bridge._handleMessage({ cmd: "capture_stopped", data: { requestId, taskId: env.data.taskId, stopped: true } })
        })
      } else if (env.cmd === "get_capture_status") {
        queueMicrotask(() => {
          bridge._handleMessage({ cmd: "capture_status_result", data: { requestId, active: false, state: "idle" } })
        })
      }
    }),
    close: vi.fn(),
  }
  return { bridge, sent }
}

describe("usePacketCaptureStore", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    localStorage.clear()
    memory.store = {
      version: 1,
      currentOwnerId: "default",
      owners: [
        { id: "default", label: "主账号" },
        { id: "alt", label: "小号" },
      ],
      imports: [],
      driveDiscs: [],
      driveDiscLoadouts: [],
    }
    memory.buildSelection = {
      version: 2,
      currentOwnerId: "default",
      byOwner: { default: { currentAgentId: "soldier_11", byAgent: {} } },
    }
    memory.legacySelection = clone(memory.buildSelection)

    const pinia = createPinia()
    setActivePinia(pinia)
    const catalogStore = useCatalogStore(pinia)
    catalogStore.$patch({ catalog: mockCatalog, meta: mockCatalog })
    const accountStore = useAccountStore(pinia)
    accountStore.$patch({
      loadState: "ready",
      summary: {
        currentOwnerId: "default",
        owners: clone(memory.store.owners),
      },
    })
  })

  afterEach(() => {
    const captureStore = usePacketCaptureStore()
    captureStore.resetForTest()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it("reuses inventoryStore's shared ScannerBridge and completes once-mode capture -> preview -> commit", async () => {
    const inventoryStore = useInventoryStore()
    const captureStore = usePacketCaptureStore()
    const { bridge, sent } = attachConnectedBridge(inventoryStore, {
      version: "1.4.0",
      protocolVersion: 5,
      capabilities: ["ocr-scan", "packet-capture"],
      capture: { installed: true, engineVersion: "0.2.0" },
    })

    const connectSpy = vi.spyOn(bridge, "connect")
    captureStore.manifestStatus = "ready"
    await captureStore.connectForCapture()
    expect(connectSpy).not.toHaveBeenCalled()
    expect(captureStore.supportsPacketCapture).toBe(true)
    expect(captureStore.status).toBe("ready")

    const started = await captureStore.startCapture({
      mode: "once",
      scope: "full_account",
      overwriteMode: "merge",
    })
    expect(started).toBe(true)
    expect(captureStore.status).toBe("waiting_login")
    expect(captureStore.targetOwnerId).toBe("default")
    expect(sent.map(item => item.cmd)).toEqual(["ensure_capture", "start_capture"])

    // Receive snapshot -> auto-builds preview
    await captureStore.handleCaptureSnapshot({
      taskId: "task-v5",
      snapshotSeq: 1,
      snapshotSha256: "1111111111111111111111111111111111111111111111111111111111111111",
      snapshot: sampleSnapshot,
    })
    expect(captureStore.status).toBe("preview")
    expect(captureStore.previewPlan?.preview?.driveDiscs?.summary?.added).toBe(1)
    expect(captureStore.previewPlan?.preview?.agents).toHaveLength(1)

    // Confirm import commits transactionally
    const committed = await captureStore.confirmPreviewImport()
    expect(committed?.isNoop).toBe(false)
    expect(captureStore.status).toBe("done")
    expect(memory.store.driveDiscs).toHaveLength(1)
    expect(memory.buildSelection.byOwner.default.byAgent.soldier_11.potentialLevel).toBe(2)
  })

  it("distinguishes immediateTraffic=true (3.5s already_in_town) from immediateTraffic=false (15s slow_or_unadapted)", async () => {
    const inventoryStore = useInventoryStore()
    const captureStore = usePacketCaptureStore()
    const { bridge } = attachConnectedBridge(inventoryStore, {
      version: "1.4.0",
      protocolVersion: 5,
      capabilities: ["packet-capture"],
    })
    captureStore.manifestStatus = "ready"

    await captureStore.startCapture({ mode: "once" })
    expect(captureStore.immediateTraffic).toBe(false)
    expect(captureStore.guidanceKind).toBe("")

    // At 3.5s with immediateTraffic=false, MUST NOT claim already in town!
    vi.advanceTimersByTime(IMMEDIATE_TRAFFIC_GUIDANCE_DELAY_MS + 100)
    expect(captureStore.guidanceKind).toBe("")

    // At 15s with immediateTraffic=false, MUST show slow_or_unadapted
    vi.advanceTimersByTime(NO_TRAFFIC_TIMEOUT_GUIDANCE_DELAY_MS)
    expect(captureStore.guidanceKind).toBe("slow_or_unadapted")

    // When immediateTraffic flips to true, clears slow_or_unadapted and waits 3.5s for already_in_town
    bridge._handleMessage({ cmd: "capture_status", data: { taskId: "task-v5", immediateTraffic: true } })
    expect(captureStore.guidanceKind).toBe("")
    vi.advanceTimersByTime(IMMEDIATE_TRAFFIC_GUIDANCE_DELAY_MS - 100)
    expect(captureStore.guidanceKind).toBe("")
    vi.advanceTimersByTime(200)
    expect(captureStore.guidanceKind).toBe("already_in_town")
  })

  it("enforces mutual exclusion between OCR scan and packet capture and preserves bridge while capture is active", async () => {
    const inventoryStore = useInventoryStore()
    const captureStore = usePacketCaptureStore()
    const { bridge } = attachConnectedBridge(inventoryStore, {
      version: "1.4.0",
      protocolVersion: 5,
      capabilities: ["ocr-scan", "packet-capture"],
    })
    captureStore.manifestStatus = "ready"

    // 1. Active OCR scan blocks starting packet capture
    inventoryStore.scanStatus = "scanning"
    const blockedCapture = await captureStore.startCapture({ mode: "once" })
    expect(blockedCapture).toBe(false)
    expect(captureStore.status).toBe("error")
    expect(captureStore.failure?.code).toBe("scanner_busy")

    // 2. Active packet capture blocks starting OCR scan AND prevents closeScannerPanel from disconnecting shared bridge
    inventoryStore.scanStatus = "ready"
    inventoryStore.scanConnected = true
    captureStore.setStatus("ready")
    const started = await captureStore.startCapture({ mode: "live" })
    expect(started).toBe(true)

    const disconnectSpy = vi.spyOn(bridge, "disconnect")
    inventoryStore.closeScannerPanel()
    expect(disconnectSpy).not.toHaveBeenCalled()

    await inventoryStore.beginScanRequest()
    expect(inventoryStore.scanFailure?.code).toBe("capture_busy")

    await captureStore.stopCapture()
    expect(captureStore.status).toBe("ready")
  })

  it("processes live-mode snapshots serially and pauses writes if the user switches accounts", async () => {
    const inventoryStore = useInventoryStore()
    const accountStore = useAccountStore()
    const captureStore = usePacketCaptureStore()
    attachConnectedBridge(inventoryStore, {
      version: "1.4.0",
      protocolVersion: 5,
      capabilities: ["packet-capture"],
    })
    captureStore.manifestStatus = "ready"

    await captureStore.startCapture({ mode: "live", scope: "discs_only", overwriteMode: "merge" })
    await captureStore.handleCaptureSnapshot({
      taskId: "task-v5",
      snapshotSeq: 1,
      snapshotSha256: "2222222222222222222222222222222222222222222222222222222222222222",
      snapshot: sampleSnapshot,
    })
    await vi.runAllTimersAsync()
    expect(captureStore.status).toBe("live")
    expect(captureStore.liveSyncCount).toBe(1)
    expect(memory.store.driveDiscs).toHaveLength(1)

    // Switch account while live sync is running -> refuses write and sets liveLastError
    accountStore.$patch({
      summary: {
        currentOwnerId: "alt",
        owners: clone(memory.store.owners),
      },
    })
    memory.store.currentOwnerId = "alt"
    await captureStore.handleCaptureSnapshot({
      taskId: "task-v5",
      snapshotSeq: 2,
      snapshotSha256: "3333333333333333333333333333333333333333333333333333333333333333",
      snapshot: sampleSnapshot,
    })
    await vi.runAllTimersAsync()
    expect(captureStore.liveSyncCount).toBe(1)
    expect(captureStore.liveLastError).toContain("当前账号已切换")
  })

  it("loads capture-manifest.json with launcherMinVersion and disabled status", async () => {
    const captureStore = usePacketCaptureStore()
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      json: async () => ({
        schemaVersion: 1,
        launcherMinVersion: "1.4.2",
        status: "disabled",
        statusMessage: "抓包功能暂未开放。",
        support: { os: "windows", architectures: ["x64"], minWindowsBuild: 19041 },
        package: null,
        datamine: null,
      }),
    })))

    await captureStore.loadCaptureManifest(true)
    expect(captureStore.manifestStatus).toBe("disabled")
    expect(captureStore.manifestStatusMessage).toBe("抓包功能暂未开放。")
    expect(captureStore.manifestHelperMinVersion).toBe("1.4.2")
    expect(captureStore.captureRecommended).toBe(false)
    expect(captureStore.captureNotRecommendedReason).toContain("抓包功能暂未开放")
  })

  it("handles Helper 1.4.0 CaptureReadyResponse (ready=false/updating, supported=false, installedVersion fallback)", async () => {
    const inventoryStore = useInventoryStore()
    const captureStore = usePacketCaptureStore()
    const bridge: any = inventoryStore.ensureScannerBridge()
    const sent: any[] = []
    let nextReadyResponse: Record<string, any> = {
      ready: false,
      supported: true,
      manifestStatus: "updating",
      manifestMessage: "抓包组件暗发占位中，请稍候。",
      capture: { installed: false, manifestStatus: "updating", manifestMessage: "抓包组件暗发占位中，请稍候。" },
    }
    bridge._mode = "helper"
    bridge._helloData = {
      version: "1.4.0",
      protocolVersion: 5,
      capabilities: ["ocr-scan", "packet-capture"],
      capture: { installed: false },
    }
    bridge._ws = {
      readyState: WebSocket.OPEN,
      send: vi.fn((raw: string) => {
        const env = JSON.parse(raw)
        sent.push(env)
        if (env.cmd === "ensure_capture") {
          queueMicrotask(() => {
            bridge._handleMessage({
              cmd: "capture_ready",
              data: { requestId: env.data?.requestId, ...nextReadyResponse },
            })
          })
        } else if (env.cmd === "start_capture") {
          queueMicrotask(() => {
            bridge._handleMessage({
              cmd: "capture_started",
              data: { requestId: env.data?.requestId, taskId: "should-not-run", mode: env.data?.mode },
            })
          })
        }
      }),
      close: vi.fn(),
    }

    // 1. ready=false + manifestStatus="updating" -> stops before start_capture!
    captureStore.manifestStatus = "ready"
    const startedUpdating = await captureStore.startCapture({ mode: "once" })
    expect(startedUpdating).toBe(false)
    expect(sent.map(item => item.cmd)).toEqual(["ensure_capture"])
    expect(captureStore.status).toBe("error")
    expect(captureStore.manifestStatus).toBe("updating")
    expect(captureStore.manifestStatusMessage).toBe("抓包组件暗发占位中，请稍候。")
    expect(captureStore.failure?.code).toBe("capture_manifest_updating")
    expect(captureStore.failure?.message).toBe("抓包组件暗发占位中，请稍候。")
    expect(bridge.captureState?.installed).toBe(false)

    // 2. supported=false -> capture_unsupported with unsupportedReason
    sent.length = 0
    captureStore.manifestStatus = "ready"
    captureStore.setStatus("ready")
    nextReadyResponse = {
      ready: false,
      supported: false,
      unsupportedReason: "当前 Windows 版本过低，不支持原生抓包",
      manifestStatus: "ready",
    }
    const ensuredUnsupported = await captureStore.ensureCaptureComponent()
    expect(ensuredUnsupported).toBe(false)
    expect(captureStore.failure?.code).toBe("capture_unsupported")
    expect(captureStore.failure?.phase).toBe("prepare")
    expect(captureStore.failure?.message).toBe("当前 Windows 版本过低，不支持原生抓包")

    // 3. ready=true with installedVersion fallback when engineVersion omitted
    captureStore.setStatus("ready")
    nextReadyResponse = {
      ready: true,
      supported: true,
      installedVersion: "1.0.0",
      manifestStatus: "ready",
      manifestMessage: "",
    }
    const ensuredReady = await captureStore.ensureCaptureComponent()
    expect(ensuredReady).toBe(true)
    expect(captureStore.status).toBe("ready")
    expect(captureStore.statusMessage).toContain("1.0.0")
  })

  it("handles Helper 1.4.0 capture_status phase/detail transitions and immediateTraffic guidance", async () => {
    const inventoryStore = useInventoryStore()
    const captureStore = usePacketCaptureStore()
    const { bridge } = attachConnectedBridge(inventoryStore, {
      version: "1.4.0",
      protocolVersion: 5,
      capabilities: ["packet-capture"],
    })
    captureStore.manifestStatus = "ready"

    await captureStore.startCapture({ mode: "once" })
    expect(captureStore.status).toBe("waiting_login")

    bridge._handleMessage({
      cmd: "capture_status",
      data: { taskId: "task-v5", phase: "preparing", detail: "正在初始化捕获会话..." },
    })
    expect(captureStore.status).toBe("starting")
    expect(captureStore.statusMessage).toBe("正在初始化捕获会话...")

    bridge._handleMessage({
      cmd: "capture_status",
      data: { taskId: "task-v5", phase: "waiting_login", immediateTraffic: true, detail: "检测到实时流量，等待完整列表..." },
    })
    expect(captureStore.status).toBe("waiting_login")
    expect(captureStore.immediateTraffic).toBe(true)
    expect(captureStore.statusMessage).toBe("检测到实时流量，等待完整列表...")

    vi.advanceTimersByTime(IMMEDIATE_TRAFFIC_GUIDANCE_DELAY_MS + 50)
    expect(captureStore.guidanceKind).toBe("already_in_town")

    bridge._handleMessage({
      cmd: "capture_status",
      data: { taskId: "task-v5", phase: "capturing", detail: "正在解析账号快照..." },
    })
    expect(captureStore.status).toBe("capturing")
    expect(captureStore.statusMessage).toBe("正在解析账号快照...")

    bridge._handleMessage({
      cmd: "capture_status",
      data: { taskId: "task-v5", phase: "live", message: "局内实时同步中" },
    })
    expect(captureStore.status).toBe("live")
    expect(captureStore.statusMessage).toBe("局内实时同步中")
  })

  it("syncExistingCaptureStatusIfNeeded restores nested Helper 1.4.0 activeTask and latestSnapshot", async () => {
    const inventoryStore = useInventoryStore()
    const captureStore = usePacketCaptureStore()
    const bridge: any = inventoryStore.ensureScannerBridge()
    let statusPayload: Record<string, any> = {
      capture: {
        installed: true,
        installedVersion: "1.0.0",
        supported: true,
        manifestStatus: "ready",
        manifestMessage: "",
        activeTask: {
          taskId: "cap-rejoin-1",
          mode: "once",
          phase: "waiting_login",
          immediateTraffic: true,
          detail: "重连后继续等待登录列表",
        },
      },
      latestSnapshot: null,
    }
    bridge._mode = "helper"
    bridge._helloData = {
      version: "1.4.0",
      protocolVersion: 5,
      capabilities: ["ocr-scan", "packet-capture"],
      capture: { installed: true },
    }
    bridge._ws = {
      readyState: WebSocket.OPEN,
      send: vi.fn((raw: string) => {
        const env = JSON.parse(raw)
        if (env.cmd === "get_capture_status") {
          queueMicrotask(() => {
            bridge._handleMessage({
              cmd: "capture_status_result",
              data: { requestId: env.data?.requestId, ...statusPayload },
            })
          })
        }
      }),
      close: vi.fn(),
    }

    // 1. Restore nested capture.activeTask
    captureStore.syncFromBridge()
    captureStore.setStatus("ready")
    await captureStore.syncExistingCaptureStatusIfNeeded()
    expect(captureStore.manifestStatus).toBe("ready")
    expect(captureStore.taskId).toBe("cap-rejoin-1")
    expect(captureStore.mode).toBe("once")
    expect(captureStore.immediateTraffic).toBe(true)
    expect(captureStore.status).toBe("waiting_login")
    expect(captureStore.statusMessage).toBe("重连后继续等待登录列表")
    vi.advanceTimersByTime(IMMEDIATE_TRAFFIC_GUIDANCE_DELAY_MS + 50)
    expect(captureStore.guidanceKind).toBe("already_in_town")

    // 2. Restore unconsumed latestSnapshot into preview when ready
    captureStore.taskId = ""
    captureStore.guidanceKind = ""
    captureStore.setStatus("ready")
    statusPayload = {
      capture: {
        installed: true,
        supported: true,
        manifestStatus: "ready",
        manifestMessage: "",
        activeTask: null,
      },
      latestSnapshot: {
        taskId: "cap-rejoin-2",
        snapshotSeq: 1,
        snapshotSha256: "4444444444444444444444444444444444444444444444444444444444444444",
        snapshot: sampleSnapshot,
      },
    }
    await captureStore.syncExistingCaptureStatusIfNeeded()
    expect(captureStore.status).toBe("preview")
    expect(captureStore.previewPlan?.preview?.driveDiscs?.summary?.added).toBe(1)

    // 3. After discarding, re-syncing the same latestSnapshot does not reopen preview
    captureStore.discardPreview()
    expect(captureStore.status).toBe("ready")
    await captureStore.syncExistingCaptureStatusIfNeeded()
    expect(captureStore.status).toBe("ready")
  })

  it("tracks packetCount, triggers 190s fallback client timeout, and formats diagnostic summary", async () => {
    const inventoryStore = useInventoryStore()
    const captureStore = usePacketCaptureStore()
    const { bridge, sent } = attachConnectedBridge(inventoryStore, {
      version: "1.4.0",
      protocolVersion: 5,
      capabilities: ["ocr-scan", "packet-capture"],
      capture: { installed: true, engineVersion: "1.0.0" },
    })
    captureStore.manifestStatus = "ready"

    await captureStore.startCapture({ mode: "once" })
    expect(captureStore.listeningStartedAt).toBeGreaterThan(0)
    bridge._handleMessage({
      cmd: "capture_status",
      data: { taskId: "task-v5", phase: "waiting_login", packetCount: 42 },
    })
    expect(captureStore.packetCount).toBe(42)
    expect(captureStore.lastPhase).toBe("waiting_login")

    vi.advanceTimersByTime(CAPTURE_CLIENT_FALLBACK_TIMEOUT_MS + 100)
    await vi.runOnlyPendingTimersAsync()

    expect(captureStore.status).toBe("error")
    expect(captureStore.failure?.code).toBe("capture_client_timeout")
    expect(sent.some(item => item.cmd === "stop_capture")).toBe(true)

    const summary = captureStore.buildDiagnosticSummary()
    expect(summary).toContain("助手版本: 1.4.0")
    expect(summary).toContain("packetCount=42")
    expect(summary).toContain("错误代码: capture_client_timeout")
  })

  it("ignores raw English engine detail in user-facing statusMessage and clears already_in_town on fresh login", async () => {
    const inventoryStore = useInventoryStore()
    const captureStore = usePacketCaptureStore()
    const { bridge } = attachConnectedBridge(inventoryStore, {
      version: "1.4.0",
      protocolVersion: 5,
      capabilities: ["packet-capture"],
    })
    captureStore.manifestStatus = "ready"

    await captureStore.startCapture({ mode: "once" })
    bridge._handleMessage({
      cmd: "capture_status",
      data: {
        taskId: "task-v5",
        phase: "waiting_login",
        immediateTraffic: false,
        packetCount: 0,
        detail: "Listening for UDP port 20501 login traffic",
      },
    })
    expect(captureStore.statusMessage).not.toContain("Listening for UDP")
    expect(captureStore.lastEngineDetail).toBe("Listening for UDP port 20501 login traffic")

    // Mid-session in-town traffic triggers already_in_town quickly (500ms)
    bridge._handleMessage({
      cmd: "capture_status",
      data: {
        taskId: "task-v5",
        phase: "waiting_login",
        immediateTraffic: true,
        packetCount: 12,
        detail: "Detected existing in-game session (12 packets); waiting for re-login",
      },
    })
    vi.advanceTimersByTime(IMMEDIATE_TRAFFIC_GUIDANCE_DELAY_MS + 50)
    expect(captureStore.guidanceKind).toBe("already_in_town")
    expect(captureStore.statusMessage).toContain("退回登录页")

    // Re-login detected (immediateTraffic flips back to false) clears already_in_town immediately
    bridge._handleMessage({
      cmd: "capture_status",
      data: {
        taskId: "task-v5",
        phase: "waiting_login",
        immediateTraffic: false,
        packetCount: 13,
        detail: "New login session detected",
      },
    })
    expect(captureStore.guidanceKind).toBe("")
    expect(captureStore.statusMessage).toContain("新登录")
  })

  it("locks overwrite mode to safe merge when capture integrity reports packet loss or timeout", async () => {
    const captureStore = usePacketCaptureStore()
    memory.store.driveDiscs = [
      {
        id: "existing-disc-1",
        ownerId: "default",
        setId: "woodpecker_electro",
        setName: "啄木鸟电音",
        partition: 1,
        rarity: "S",
        level: 15,
        maxLevel: 15,
        mainStat: { stat: "hpFlat", value: 2200, mode: "flat", label: "生命值" },
        subStats: [{ stat: "critRate", value: 4.8, mode: "pct", label: "暴击率" }],
      },
    ]
    captureStore.overwriteMode = "overwrite"

    await captureStore.handleCaptureSnapshot({
      taskId: "cap-incomplete-1",
      snapshotSeq: 1,
      integrity: {
        complete: false,
        allThreeLoaded: false,
        settledByTimeout: true,
        missedPackets: 4,
        kcpGapsSkipped: 1,
        kcpBacklogOverflows: 0,
        missingCategories: ["agents"],
      },
      snapshot: {
        format: ACCOUNT_SNAPSHOT_FORMAT,
        version: ACCOUNT_SNAPSHOT_VERSION,
        driveDiscs: [
          {
            id: "new-disc-1",
            uid: "70001",
            equipmentId: 34241,
            level: 15,
            mainStat: { propertyId: 11103, value: 2200 },
            subStats: [{ propertyId: 20103, value: 4.8 }],
          },
        ],
        agents: [],
      },
    })

    expect(captureStore.status).toBe("preview")
    expect(captureStore.isPendingCaptureIncomplete).toBe(true)
    expect(captureStore.effectiveOverwriteMode).toBe("merge")
    expect(captureStore.pendingIntegrityReason).toContain("角色")
    expect(captureStore.pendingIntegrityReason).toContain("遗漏 4 次")
    expect(captureStore.pendingIntegrityReason).toContain("1 次")
    // Existing disc must NOT be marked for removal despite user preference "overwrite"
    expect(captureStore.previewPlan?.preview?.driveDiscs?.summary?.removed).toBe(0)
    expect(captureStore.previewPlan?.preview?.driveDiscs?.summary?.added).toBe(1)

    const diag = captureStore.buildDiagnosticSummary()
    expect(diag).toContain("抓包完整度: complete=否")
    expect(diag).toContain("missed=4")
    expect(diag).toContain("kcpGaps=1")
  })

  it("isolates capture status and snapshot broadcasts owned by another browser tab and includes Windows build/backend in diagnostics", async () => {
    const inventoryStore = useInventoryStore()
    const captureStore = usePacketCaptureStore()
    const { bridge } = attachConnectedBridge(inventoryStore, {
      version: "1.4.0",
      protocolVersion: 5,
      capabilities: ["packet-capture"],
    })
    captureStore.manifestStatus = "ready"
    captureStore.bindCaptureEvents()
    captureStore.captureState = {
      installedVersion: "1.0.3",
      windowsBuild: 26300,
    }
    captureStore.setStatus("ready")

    // Another browser tab owns task-foreign-1
    localStorage.setItem(PACKET_CAPTURE_ACTIVE_OWNER_STORAGE_KEY, JSON.stringify({
      taskId: "task-foreign-1",
      tabId: "other-browser-tab-id",
      updatedAt: Date.now(),
    }))

    bridge._handleMessage({
      cmd: "capture_status",
      data: {
        taskId: "task-foreign-1",
        phase: "waiting_login",
        backend: "pktmon",
        packetCount: 18,
      },
    })
    expect(captureStore.status).toBe("ready")
    expect(captureStore.isExternalTabCapturing).toBe(true)
    expect(captureStore.externalCaptureTaskId).toBe("task-foreign-1")

    // Snapshot broadcast for foreign tab must NOT hijack this tab into preview
    await captureStore.handleCaptureSnapshot({
      taskId: "task-foreign-1",
      phase: "succeeded",
      snapshotSeq: 1,
      snapshot: {
        format: ACCOUNT_SNAPSHOT_FORMAT,
        version: ACCOUNT_SNAPSHOT_VERSION,
        driveDiscs: [],
        agents: [],
      },
    })
    expect(captureStore.status).toBe("ready")
    expect(captureStore.pendingSnapshot).toBeNull()
    expect(captureStore.externalCaptureTaskId).toBe("")

    const diag = captureStore.buildDiagnosticSummary()
    expect(diag).toContain("系统版本: Windows Build 26300")
    expect(diag).toContain("抓包后端: pktmon")
  })
})
