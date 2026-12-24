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
  switchAccount: vi.fn(async (id: string) => {
    memory.store.currentOwnerId = id
    return {
      currentOwnerId: id,
      owners: clone(memory.store.owners),
    }
  }),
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
    // Default test platform to Windows so Linux CI runners test Windows-only manifest reasons deterministically.
    usePacketCaptureStore(pinia).setPlatformOverrideForTest(true)
  })

  afterEach(() => {
    const captureStore = usePacketCaptureStore()
    captureStore.resetForTest()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it.each(["replaced", "updated", "reference", "unrelated", "keyOrder", "reordered"])("confirms only the previewed disc changes after switching (%s)", async change => {
    const inventory = useInventoryStore()
    const accounts = useAccountStore()
    const capture = usePacketCaptureStore()
    attachConnectedBridge(inventory, { version: "1.4.0", protocolVersion: 5, capabilities: ["packet-capture"] })
    capture.manifestStatus = "ready"
    const disc = {
      id: "preview-disc", ownerId: "alt", setId: "woodpecker_electro", partition: 2, rarity: "S", level: 15,
      mainStat: { stat: "atkFlat", value: 316 }, subStats: [{ stat: "critRate", value: 4.8 }],
      equippedBy: null, locked: false, source: { type: "manual" }, provenance: { manual: { createdAt: "2026-01-31T00:00:00Z" } },
    }
    memory.store.driveDiscs.push(disc)
    if (change === "reordered") memory.store.driveDiscs.push({ ...disc, id: "second" })
    await capture.startCapture({ mode: "once", scope: "discs_only", overwriteMode: "overwrite" })
    await capture.handleCaptureSnapshot({
      taskId: "task-v5", snapshotSeq: 1, snapshotSha256: "8".repeat(64), snapshot: sampleSnapshot,
    })
    await capture.updatePreviewTargetOwner("alt")
    expect(capture.previewPlan.preview.driveDiscs.summary.removed).toBe(change === "reordered" ? 2 : 1)
    vi.spyOn(accounts, "switchTo").mockImplementation(async (id: string) => {
      memory.store.currentOwnerId = id
      if (change === "reordered") memory.store.driveDiscs.reverse()
      if (change === "keyOrder") memory.store.driveDiscs[0] = Object.fromEntries(Object.entries(disc).reverse())
      if (change === "replaced") memory.store.driveDiscs[0] = { ...disc, id: "other-manual" }
      if (change === "updated") memory.store.driveDiscs[0] = { ...disc, subStats: [{ stat: "critRate", value: 7.2 }] }
      if (change === "reference") memory.store.driveDiscLoadouts.push({
        id: "new-set", ownerId: id, agentId: "soldier_11", driveDiscIdsBySlot: { 2: disc.id },
      })
      if (change === "unrelated") memory.store.driveDiscs.push({ ...disc, id: "unrelated", ownerId: "default" })
      accounts.$patch({ summary: { currentOwnerId: id, owners: clone(memory.store.owners) } })
    })
    const result = await capture.confirmPreviewImport()
    if (change === "keyOrder" || change === "reordered") {
      expect(result).toBeTruthy()
      expect(capture.status).toBe("done")
    } else if (change === "unrelated") {
      expect(result).toBeTruthy()
      expect(memory.store.driveDiscs.some((row: any) => row.id === "unrelated")).toBe(true)
    } else {
      expect(result).toBeNull()
      expect(capture.status).toBe("preview")
      expect(capture.previewRefreshNotice).toContain("再次核对")
      expect(memory.store.driveDiscs[0].id).toBe(change === "replaced" ? "other-manual" : disc.id)
      expect(capture.previewPlan.removedDiscs[0].id).toBe(memory.store.driveDiscs[0].id)
      expect(await capture.confirmPreviewImport()).toBeTruthy()
    }
  })


  it.each(["switch", "replan"])("retains selection UI after target deletion during %s with a stale account list", async phase => {
    const runtime = await import("@runtime/local-store.js")
    const core = await import("@core/inventory-model.js")
    const inventory = useInventoryStore()
    const accounts = useAccountStore()
    const capture = usePacketCaptureStore()
    await accounts.load()
    attachConnectedBridge(inventory, { version: "1.4.0", protocolVersion: 5, capabilities: ["packet-capture"] })
    capture.manifestStatus = "ready"
    await capture.startCapture({ mode: "once", scope: "discs_only", overwriteMode: "merge" })
    await capture.handleCaptureSnapshot({
      taskId: "task-v5", snapshotSeq: 1, snapshotSha256: "7".repeat(64), snapshot: sampleSnapshot,
    })
    await capture.updatePreviewTargetOwner("alt")
    vi.mocked(runtime.switchAccount).mockImplementationOnce(async (id: string) => {
      memory.store = core.deleteAccount(memory.store, id).nextStore
      if (phase === "switch") return core.switchAccount(memory.store, id)
      return { currentOwnerId: id, owners: clone(accounts.owners) }
    })
    await expect(capture.confirmPreviewImport()).resolves.toBeNull()
    expect(capture.status).toBe("preview")
    expect(capture.targetOwnerId).toBe("")
    expect(capture.previewError?.code).toBe("TARGET_OWNER_MISSING")
    expect(capture.pendingSnapshot).toBeTruthy()
    expect(memory.store.driveDiscs).toEqual([])
  })


  it("keeps the captured commit but warns on a failed inventory read", async () => {
    const inventory = useInventoryStore()
    const capture = usePacketCaptureStore()
    capture.targetOwnerId = "default"
    capture.overwriteMode = "merge"
    capture.pendingSnapshot = clone(sampleSnapshot)
    await capture.buildPreviewPlan()
    expect(capture.previewPlan).toBeTruthy()
    vi.spyOn(inventory, "load").mockImplementationOnce(async () => { inventory.error = "read failed" })
    const { useBuildStore } = await import("@/stores/build")
    const initialize = vi.spyOn(useBuildStore(), "initialize")
    await capture.confirmPreviewImport()
    expect(memory.store.driveDiscs).toHaveLength(1)
    expect(capture.status).toBe("done")
    expect(capture.statusMessage).toContain("刷新失败")
    expect(initialize).not.toHaveBeenCalled()
    const record = clone(memory.store)
    vi.mocked(inventory.load).mockRejectedValueOnce(new Error("read timeout"))
    expect(await capture.retryImportRefresh()).toBe("failed")
    expect(capture.refreshOwner).toBe("default")
    expect(initialize).not.toHaveBeenCalled()
    inventory.error = ""
    vi.mocked(inventory.load).mockResolvedValueOnce("loaded")
    await capture.retryImportRefresh()
    expect(capture.refreshOwner).toBe("")
    expect(memory.store).toEqual(record)
    expect(initialize).toHaveBeenCalledOnce()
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
    expect(sent.map(item => item.cmd)).toEqual(["get_capture_status", "ensure_capture", "start_capture"])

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
    expect(captureStore.statusMessage).toContain("登录连接")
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
    expect(captureStore.pendingIntegrityReason).toContain("丢失了部分数据")
    expect(captureStore.pendingIntegrityReason).not.toContain("缓冲区")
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

  it("recomputes preview when changing target owner and switches current account on confirm", async () => {
    const inventoryStore = useInventoryStore()
    const accountStore = useAccountStore()
    const captureStore = usePacketCaptureStore()
    attachConnectedBridge(inventoryStore, {
      version: "1.4.0",
      protocolVersion: 5,
      capabilities: ["packet-capture"],
    })
    captureStore.manifestStatus = "ready"

    // Seed an existing disc on "default", while "alt" is empty
    memory.store.driveDiscs.push({
      id: "disc-default-existing",
      ownerId: "default",
      setId: "woodpecker_electro",
      partition: 1,
      rarity: "S",
      level: 15,
      mainStat: { stat: "hpFlat", value: 2200 },
      subStats: [{ stat: "critRate", value: 4.8 }],
      equippedBy: null,
      locked: false,
      source: "manual",
    })
    accountStore.$patch({
      summary: {
        currentOwnerId: "default",
        owners: clone(memory.store.owners),
      },
    })
    const switchSpy = vi.spyOn(accountStore, "switchTo").mockImplementation(async (id: string) => {
      memory.store.currentOwnerId = id
      accountStore.$patch({
        summary: {
          currentOwnerId: id,
          owners: clone(memory.store.owners),
        },
      })
    })

    await captureStore.startCapture({ mode: "once", scope: "discs_only", overwriteMode: "merge" })
    await captureStore.handleCaptureSnapshot({
      taskId: "task-v5",
      snapshotSeq: 1,
      snapshotSha256: "9999999999999999999999999999999999999999999999999999999999999999",
      snapshot: sampleSnapshot,
    })

    expect(captureStore.status).toBe("preview")
    expect(captureStore.targetOwnerId).toBe("default")
    expect(captureStore.previewPlan?.preview?.driveDiscs?.currentCount).toBe(1)
    expect(captureStore.willSwitchAccountOnConfirm).toBe(false)

    // Switch target owner inside preview to "alt" -> recomputes preview without switching active account yet
    await captureStore.updatePreviewTargetOwner("alt")
    expect(captureStore.targetOwnerId).toBe("alt")
    expect(captureStore.targetOwnerLabel).toBe("小号")
    expect(captureStore.previewPlan?.preview?.driveDiscs?.currentCount).toBe(0)
    expect(captureStore.previewPlan?.preview?.driveDiscs?.nextCount).toBe(1)
    expect(captureStore.willSwitchAccountOnConfirm).toBe(true)
    expect(captureStore.previewAccountSwitchedBlocked).toBe(false)
    expect(switchSpy).not.toHaveBeenCalled()

    // Confirming switches active account to "alt" and commits the snapshot there
    const committed = await captureStore.confirmPreviewImport()
    expect(committed).toBeTruthy()
    expect(switchSpy).toHaveBeenCalledWith("alt")
    expect(captureStore.status).toBe("done")
    expect(memory.store.currentOwnerId).toBe("alt")
    expect(memory.store.driveDiscs.filter((disc: any) => disc.ownerId === "alt")).toHaveLength(1)
    expect(memory.store.driveDiscs.filter((disc: any) => disc.ownerId === "default")).toHaveLength(1)
  })

  it("keeps preview open with previewError on replan rejection and recovers when switching overwrite mode", async () => {
    const captureStore = usePacketCaptureStore()
    // Seed existing disc and newer watermark so overwrite with empty discs or stale snapshot fails during replan
    memory.store.driveDiscs.push({
      id: "disc-keep-1",
      ownerId: "default",
      setId: "zzz_wiki_2121",
      partition: 1,
      rarity: "S",
      level: 15,
      mainStat: { stat: "hpFlat", value: 2200 },
      subStats: [{ stat: "critRate", value: 4.8 }],
      source: "manual",
    })
    captureStore.overwriteMode = "merge"

    const emptyDiscSnapshot = {
      format: ACCOUNT_SNAPSHOT_FORMAT,
      version: ACCOUNT_SNAPSHOT_VERSION,
      exportedAt: "2026-12-09T12:00:00.000Z",
      source: { name: "zzz-packet-capture", version: "1.0.3", kind: "packet-capture" },
      driveDiscs: [],
      wEngines: [],
      agents: [],
    }
    await captureStore.handleCaptureSnapshot({
      taskId: "cap-replan-err",
      snapshotSeq: 1,
      snapshot: emptyDiscSnapshot,
    })
    expect(captureStore.status).toBe("preview")
    expect(captureStore.previewPlan).toBeTruthy()
    expect(captureStore.previewError).toBeNull()

    // Switching to overwrite on an empty-disc snapshot triggers PACKET_CAPTURE_EMPTY_OVERWRITE_REJECTED,
    // which must keep status="preview" and preserve pendingSnapshot instead of kicking out to error screen!
    await captureStore.updateOverwriteMode("overwrite")
    expect(captureStore.status).toBe("preview")
    expect(captureStore.pendingSnapshot).toBeTruthy()
    expect(captureStore.previewPlan).toBeNull()
    expect(captureStore.previewError?.code).toBe("PACKET_CAPTURE_EMPTY_OVERWRITE_REJECTED")
    expect(captureStore.previewError?.title).toContain("没有读到驱动盘")

    // Switching back to merge recovers previewPlan cleanly
    await captureStore.updateOverwriteMode("merge")
    expect(captureStore.status).toBe("preview")
    expect(captureStore.previewError).toBeNull()
    expect(captureStore.previewPlan).toBeTruthy()
  })

  it("resets stale state via resetForNewCapture, prunes leaked claims, and ignores disconnect during local importing", async () => {
    const inventoryStore = useInventoryStore()
    const captureStore = usePacketCaptureStore()
    const { bridge } = attachConnectedBridge(inventoryStore, {
      version: "1.4.0",
      protocolVersion: 5,
      capabilities: ["packet-capture"],
    })
    captureStore.manifestStatus = "ready"

    // 1. Stale foreign claim in localStorage is pruned when Helper reports idle via connectForCapture()
    localStorage.setItem(PACKET_CAPTURE_ACTIVE_OWNER_STORAGE_KEY, JSON.stringify({
      taskId: "task-crashed-tab",
      tabId: "dead-tab-id",
      updatedAt: Date.now(),
    }))
    captureStore.externalCaptureTaskId = "task-crashed-tab"
    await captureStore.connectForCapture()
    expect(captureStore.externalCaptureTaskId).toBe("")
    expect(localStorage.getItem(PACKET_CAPTURE_ACTIVE_OWNER_STORAGE_KEY)).toBeNull()

    // 2. Fallback timeout clears active owner claim
    await captureStore.startCapture({ mode: "once" })
    expect(localStorage.getItem(PACKET_CAPTURE_ACTIVE_OWNER_STORAGE_KEY)).toContain("task-v5")
    vi.advanceTimersByTime(CAPTURE_CLIENT_FALLBACK_TIMEOUT_MS + 100)
    await vi.runOnlyPendingTimersAsync()
    expect(captureStore.status).toBe("error")
    expect(localStorage.getItem(PACKET_CAPTURE_ACTIVE_OWNER_STORAGE_KEY)).toBeNull()

    // 3. Bridge disconnect during "importing" does NOT fail local IndexedDB transaction
    captureStore.connected = true
    captureStore.failure = null
    captureStore.setStatus("importing")
    captureStore.handleBridgeDisconnect({ code: "helper_disconnected", phase: "helper" })
    expect(captureStore.status).toBe("importing")
    expect(captureStore.failure).toBeNull()

    // 4. Bridge disconnect while waiting_login DOES fail and clear owner claim
    captureStore.connected = true
    captureStore.setStatus("ready")
    await captureStore.startCapture({ mode: "once" })
    expect(localStorage.getItem(PACKET_CAPTURE_ACTIVE_OWNER_STORAGE_KEY)).toContain("task-v5")
    captureStore.handleBridgeDisconnect({ code: "helper_disconnected", phase: "helper" })
    expect(captureStore.status).toBe("error")
    expect(localStorage.getItem(PACKET_CAPTURE_ACTIVE_OWNER_STORAGE_KEY)).toBeNull()

    // 5. resetForNewCapture clears pending snapshot/target/integrity/summary
    captureStore.connected = true
    captureStore.$patch({
      status: "done",
      pendingSnapshot: sampleSnapshot,
      targetOwnerId: "alt",
      targetOwnerLabel: "小号",
      targetOwnerManuallySelected: true,
      lastImportSummary: {
        added: 1,
        updated: 0,
        skipped: 0,
        removed: 0,
        agentCount: 1,
        changedAgentCount: 1,
        wEngineCount: 1,
        idempotent: false,
        isNoop: false,
        importedAt: "2026-12-11T00:00:00Z",
      },
    })
    captureStore.resetForNewCapture()
    expect(captureStore.status).toBe("ready")
    expect(captureStore.pendingSnapshot).toBeNull()
    expect(captureStore.targetOwnerId).toBe("")
    expect(captureStore.lastImportSummary).toBeNull()

    // 6. Empty snapshot clears active owner claim & taskId
    await captureStore.startCapture({ mode: "once" })
    expect(localStorage.getItem(PACKET_CAPTURE_ACTIVE_OWNER_STORAGE_KEY)).toContain("task-v5")
    await captureStore.handleCaptureSnapshot({ taskId: "task-v5", snapshot: null })
    expect(captureStore.status).toBe("error")
    expect(captureStore.taskId).toBe("")
    expect(localStorage.getItem(PACKET_CAPTURE_ACTIVE_OWNER_STORAGE_KEY)).toBeNull()
    void bridge
  })

  it("locks startCapture into starting before async account switch, zeroes noop summary, and reconciles deleted preview owner", async () => {
    const inventoryStore = useInventoryStore()
    const accountStore = useAccountStore()
    const captureStore = usePacketCaptureStore()
    attachConnectedBridge(inventoryStore, {
      version: "1.4.0",
      protocolVersion: 5,
      capabilities: ["packet-capture"],
    })
    captureStore.manifestStatus = "ready"

    // 1. Concurrent startCapture while accountStore.switchTo is in flight is rejected without clobbering status
    let resolveSwitch!: () => void
    let switchStarted!: () => void
    const switchDeferred = new Promise<void>(resolve => { resolveSwitch = resolve })
    const switchStartedPromise = new Promise<void>(resolve => { switchStarted = resolve })
    vi.spyOn(accountStore, "switchTo").mockImplementation(async (id: string) => {
      switchStarted()
      await switchDeferred
      memory.store.currentOwnerId = id
      accountStore.$patch({
        summary: { currentOwnerId: id, owners: clone(memory.store.owners) },
      })
    })

    const firstStart = captureStore.startCapture({ mode: "once", ownerId: "alt" })
    await switchStartedPromise
    expect(captureStore.status).toBe("starting")
    expect(captureStore.isActive).toBe(true)

    // Second concurrent click must fail fast without clobbering status OR mutating active mode/scope/overwriteMode
    const secondStart = await captureStore.startCapture({
      mode: "live",
      scope: "discs_only",
      overwriteMode: "overwrite",
      ownerId: "default",
    })
    expect(secondStart).toBe(false)
    expect(captureStore.status).toBe("starting")
    expect(captureStore.mode).toBe("once")
    expect(captureStore.failure).toBeNull()
    resolveSwitch()
    await firstStart
    expect(captureStore.status).toBe("waiting_login")

    // Re-audit check: connectForCapture catch preserves "importing" status and closeImportModalIfSafe respects "importing"
    await captureStore.stopCapture()
    captureStore.modalOpen = true
    captureStore.closeImportModalIfSafe()
    expect(captureStore.modalOpen).toBe(false)
    captureStore.modalOpen = true
    captureStore.setStatus("importing")
    captureStore.closeImportModalIfSafe()
    expect(captureStore.modalOpen).toBe(true)
    const bridge = inventoryStore.ensureScannerBridge()
    bridge.disconnect()
    bridge.connect = vi.fn(async () => { throw new Error("unreachable") })
    await captureStore.connectForCapture({ launchIfMissing: false })
    expect(captureStore.status).toBe("importing")
    attachConnectedBridge(inventoryStore, {
      version: "1.4.0",
      protocolVersion: 5,
      capabilities: ["packet-capture"],
    })
    captureStore.setStatus("ready")
    captureStore.modalOpen = false

    // Deletion must invalidate the old decision, even when only one owner remains.
    await captureStore.stopCapture()
    captureStore.resetForNewCapture()
    memory.store.currentOwnerId = "default"
    accountStore.$patch({
      summary: {
        currentOwnerId: "default",
        owners: clone(memory.store.owners),
      },
    })
    await captureStore.handleCaptureSnapshot({
      taskId: "cap-del-owner",
      snapshotSeq: 1,
      snapshot: sampleSnapshot,
    })
    await captureStore.updatePreviewTargetOwner("alt")
    expect(captureStore.status).toBe("preview")
    expect(captureStore.targetOwnerId).toBe("alt")
    memory.store.owners = [{ id: "default", label: "主账号" }]
    accountStore.$patch({
      summary: {
        currentOwnerId: "default",
        owners: [{ id: "default", label: "主账号" }],
      },
    })
    await captureStore.reconcileDeletedTargetOwner()
    expect(captureStore.targetOwnerId).toBe("")
    expect(captureStore.previewPlan).toBeNull()
    expect(captureStore.previewError?.code).toBe("TARGET_OWNER_MISSING")
    await captureStore.updateScope("discs_only")
    expect(await captureStore.confirmPreviewImport()).toBeNull()
    expect(captureStore.pendingSnapshot).toBeTruthy()
    await captureStore.updatePreviewTargetOwner("default")
    expect(captureStore.previewPlan?.ownerId).toBe("default")

    // 3. Committing once increments lastImportCompletedSeq, and replaying the same snapshot produces zeroed noop summary
    const seqBefore = captureStore.lastImportCompletedSeq
    const firstCommit = await captureStore.confirmPreviewImport()
    expect(firstCommit?.isNoop).toBe(false)
    expect(captureStore.lastImportCompletedSeq).toBe(seqBefore + 1)

    await captureStore.handleCaptureSnapshot({
      taskId: "cap-del-owner",
      snapshotSeq: 1,
      snapshot: sampleSnapshot,
    })
    const replayCommit = await captureStore.confirmPreviewImport()
    expect(replayCommit?.idempotent || replayCommit?.isNoop).toBe(true)
    expect(captureStore.lastImportSummary?.added).toBe(0)
    expect(captureStore.lastImportSummary?.updated).toBe(0)
    expect(captureStore.lastImportSummary?.removed).toBe(0)
    expect(captureStore.lastImportSummary?.changedAgentCount).toBe(0)
  })

  it("preserves initial PktMon detail, detected region, counts, elapsed time, and deduplicated status timeline in copied diagnostics", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-12-12T04:10:00.000Z"))
    const inventoryStore = useInventoryStore()
    const captureStore = usePacketCaptureStore()
    const { bridge } = attachConnectedBridge(inventoryStore, {
      version: "1.4.0",
      protocolVersion: 5,
      capabilities: ["packet-capture"],
    })
    captureStore.manifestStatus = "ready"
    captureStore.manifestSupportedGameVersion = "3.4"
    captureStore.captureState = {
      installedVersion: "1.0.3",
      windowsBuild: 26300,
    }

    await captureStore.startCapture({ mode: "once" })

    bridge._handleMessage({
      cmd: "capture_status",
      data: {
        taskId: "task-v5",
        phase: "waiting_login",
        backend: "pktmon",
        region: "auto",
        immediateTraffic: false,
        packetCount: 0,
        counts: { driveDiscs: 0, wEngines: 0, agents: 0 },
        detail: "Listening for UDP port 20501 login traffic (pktmon-realtime, sources=3)",
      },
    })

    // Multiple periodic heartbeats collapse into a single timeline slot
    vi.advanceTimersByTime(2000)
    bridge._handleMessage({
      cmd: "capture_status",
      data: {
        taskId: "task-v5",
        phase: "waiting_login",
        region: "auto",
        immediateTraffic: false,
        packetCount: 15,
        counts: { driveDiscs: 0, wEngines: 0, agents: 0 },
        detail: "Listening for login traffic (15 packets)",
      },
    })
    vi.advanceTimersByTime(5000)
    bridge._handleMessage({
      cmd: "capture_status",
      data: {
        taskId: "task-v5",
        phase: "waiting_login",
        region: "auto",
        immediateTraffic: false,
        packetCount: 420,
        counts: { driveDiscs: 0, wEngines: 0, agents: 0 },
        detail: "Listening for login traffic (420 packets)",
      },
    })

    // Capturing phase identifies region and partial counts
    vi.advanceTimersByTime(3000)
    bridge._handleMessage({
      cmd: "capture_status",
      data: {
        taskId: "task-v5",
        phase: "capturing",
        region: "CN",
        immediateTraffic: false,
        packetCount: 900,
        counts: { driveDiscs: 0, wEngines: 12, agents: 18 },
        detail: "Decoding traffic for region CN",
      },
    })

    vi.advanceTimersByTime(170000)
    bridge._handleMessage({
      cmd: "capture_status",
      data: {
        taskId: "task-v5",
        phase: "timed_out",
        region: "CN",
        immediateTraffic: false,
        packetCount: 1653,
        counts: { driveDiscs: 0, wEngines: 12, agents: 18 },
        detail: "Timed out after 180s without receiving drive disc inventory (1653 packets; in=980 out=673 hs=2 fresh=4 mid=1640 disc=0 other=7 maxB=1248; region=CN msgs=84 dec=80 fail=4 srvKey=1 sesKey=1 gaps=0 ovf=0 inv=0/12/18; pktmon-realtime, sources=3)",
      },
    })
    bridge._handleMessage({
      cmd: "capture_error",
      data: {
        taskId: "task-v5",
        code: "UNSUPPORTED_VERSION",
        title: "当前游戏版本暂未适配抓包",
        message: "已检测到游戏登录流量，但未能解析出背包数据，可能是游戏刚更新了版本。",
        diagnosticId: "diag-test-1",
        details: {
          taskId: "task-v5",
          rawMessage: "Timed out after 180s without receiving drive disc inventory (1653 packets; in=980 out=673 hs=2 fresh=4 mid=1640 disc=0 other=7 maxB=1248; region=CN msgs=84 dec=80 fail=4 srvKey=1 sesKey=1 gaps=0 ovf=0 inv=0/12/18; pktmon-realtime, sources=3)",
        },
      },
    })

    const diag = captureStore.buildDiagnosticSummary()
    expect(diag).toContain("适配游戏: 3.4")
    expect(diag).toContain("taskId=task-v5, mode=once, 请求区服=auto, 识别区服=CN, 耗时=180.0s")
    expect(diag).toContain("已解析计数: 驱动盘=0, 音擎=12, 角色=18")
    expect(diag).toContain("初始抓包环境: Listening for UDP port 20501 login traffic (pktmon-realtime, sources=3)")
    expect(diag).toContain("原始详情: Timed out after 180s")
    expect(diag).toContain("状态轨迹:")
    // First heartbeat (15 packets) was collapsed into the 420-packet heartbeat slot
    expect(diag).not.toContain("Listening for login traffic (15 packets)")
    expect(diag).toContain("Listening for login traffic (420 packets)")
    expect(diag).toContain("Decoding traffic for region CN")
  })

  it("blocks confirmPreviewImport while an option replan is still in flight and pauses commit if target owner changed during switch", async () => {
    const inventoryStore = useInventoryStore()
    const accountStore = useAccountStore()
    const captureStore = usePacketCaptureStore()
    attachConnectedBridge(inventoryStore, {
      version: "1.4.0",
      protocolVersion: 5,
      capabilities: ["packet-capture"],
    })
    captureStore.manifestStatus = "ready"
    accountStore.$patch({
      summary: {
        currentOwnerId: "default",
        owners: clone(memory.store.owners),
      },
    })

    await captureStore.startCapture({ mode: "once", scope: "discs_only", overwriteMode: "merge" })
    await captureStore.handleCaptureSnapshot({
      taskId: "task-v5",
      snapshotSeq: 1,
      snapshotSha256: "8888888888888888888888888888888888888888888888888888888888888888",
      snapshot: sampleSnapshot,
    })
    expect(captureStore.status).toBe("preview")

    // Simulate replan in flight -> confirmPreviewImport must return null immediately
    captureStore.previewPlanning = true
    expect(await captureStore.confirmPreviewImport()).toBeNull()
    captureStore.previewPlanning = false

    // Switch target owner to "alt" and mutate "alt" concurrently inside switchTo so diff summary changes
    await captureStore.updatePreviewTargetOwner("alt")
    captureStore.overwriteMode = "overwrite"
    await captureStore.buildPreviewPlan()
    vi.spyOn(accountStore, "switchTo").mockImplementation(async (id: string) => {
      memory.store.currentOwnerId = id
      memory.store.driveDiscs.push({
        id: "disc-alt-concurrent",
        ownerId: "alt",
        setId: "woodpecker_electro",
        partition: 2,
        rarity: "S",
        level: 15,
        mainStat: { stat: "atkFlat", value: 316 },
        subStats: [{ stat: "critRate", value: 4.8 }],
        equippedBy: null,
        locked: false,
        source: "manual",
      })
      accountStore.$patch({
        summary: {
          currentOwnerId: id,
          owners: clone(memory.store.owners),
        },
      })
    })

    const paused = await captureStore.confirmPreviewImport()
    expect(paused).toBeNull()
    expect(captureStore.status).toBe("preview")
    expect(captureStore.previewRefreshNotice).toContain("仓库数据刚发生变化")
    expect(captureStore.statusMessage).toContain("仓库数据刚发生变化")
    expect(captureStore.previewPlan?.preview?.driveDiscs?.summary?.removed).toBe(1)
  })

  it("degrades loadCaptureManifest to disabled with Chinese guidance on 404 or network failure while preserving cached ready state", async () => {
    const captureStore = usePacketCaptureStore()

    // 404 from unknown -> disabled with clear OCR guidance
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 404 })))
    await captureStore.loadCaptureManifest(true)
    expect(captureStore.manifestLoaded).toBe(true)
    expect(captureStore.manifestStatus).toBe("disabled")
    expect(captureStore.captureRecommended).toBe(false)
    expect(captureStore.manifestStatusMessage).toContain("屏幕扫描")
    expect(captureStore.captureNotRecommendedReason).toContain("屏幕扫描")

    // Network error from unknown -> disabled
    captureStore.manifestStatus = "unknown"
    captureStore.manifestStatusMessage = ""
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("network down") }))
    await captureStore.loadCaptureManifest(true)
    expect(captureStore.manifestStatus).toBe("disabled")
    expect(captureStore.captureRecommended).toBe(false)

    // Cached ready manifest is NOT downgraded on transient network failure
    captureStore.manifestStatus = "ready"
    captureStore.manifestStatusMessage = ""
    await captureStore.loadCaptureManifest(true)
    expect(captureStore.manifestStatus).toBe("ready")
    expect(captureStore.captureRecommended).toBe(true)
  })

  it("passes safe switch hooks in startCapture, guards against concurrent build autosave during preview switch-confirm, and initializes buildStore with explicit targetOwnerId", async () => {
    const { useBuildStore } = await import("@/stores/build")
    const { useOptimizerStore } = await import("@/stores/optimizer")
    const inventoryStore = useInventoryStore()
    const accountStore = useAccountStore()
    const captureStore = usePacketCaptureStore()
    const buildStore = useBuildStore()
    const optimizerStore = useOptimizerStore()
    attachConnectedBridge(inventoryStore, {
      version: "1.4.0",
      protocolVersion: 5,
      capabilities: ["packet-capture"],
    })
    captureStore.manifestStatus = "ready"
    localStorage.setItem("zzz-calculator.currentAccount.v1", "default")
    buildStore.initialize(mockCatalog, mockCatalog, { ownerId: "default" })

    const initSpy = vi.spyOn(buildStore, "initialize")
    const suspendSpy = vi.spyOn(buildStore, "suspendPersistence")
    const cancelSpy = vi.spyOn(optimizerStore, "cancel")
    optimizerStore.$patch({ status: "running" })

    // 1. startCapture with ownerId delegates to accountStore.switchTo, cancelling optimizer & suspending buildStore
    await captureStore.startCapture({ mode: "once", ownerId: "alt" })
    expect(cancelSpy).toHaveBeenCalledOnce()
    expect(suspendSpy).toHaveBeenCalledOnce()
    expect(accountStore.currentOwnerId).toBe("alt")

    // Concurrent old-context autosave before WorkbenchView re-initializes is suppressed without setting conflict
    buildStore.agentLevel = 55
    await buildStore.persist()
    expect(buildStore.externalSyncConflict).toBe("")

    // 2. Preview switch-confirm to "default" must suppress concurrent buildStore.persist() until commit succeeds
    await captureStore.handleCaptureSnapshot({
      taskId: "task-v5",
      snapshotSeq: 1,
      snapshotSha256: "7777777777777777777777777777777777777777777777777777777777777777",
      snapshot: sampleSnapshot,
    })
    await captureStore.updatePreviewTargetOwner("default")
    initSpy.mockClear()

    const committed = await captureStore.confirmPreviewImport()
    expect(committed).toBeTruthy()
    expect(captureStore.status).toBe("done")
    expect(initSpy).toHaveBeenCalledWith(
      mockCatalog,
      mockCatalog,
      expect.objectContaining({ preserveSavedSelection: true, ownerId: "default" }),
    )
  })

  it("defaults openImportModal to capture unless an OCR scan is active or awaiting review", () => {
    const inventoryStore = useInventoryStore()
    const captureStore = usePacketCaptureStore()

    captureStore.openImportModal()
    expect(captureStore.modalInitialTab).toBe("capture")

    inventoryStore.scanStatus = "scanning"
    captureStore.openImportModal()
    expect(captureStore.modalInitialTab).toBe("ocr")

    inventoryStore.scanStatus = "idle"
    captureStore.openImportModal({ tab: "ocr" })
    expect(captureStore.modalInitialTab).toBe("ocr")
  })

  it("cancels pending OCR preparation, reconnects a clean session, avoids OCR mutex false positives, and confirms the 1.4.0 update transaction", async () => {
    vi.useFakeTimers()
    const inventoryStore = useInventoryStore()
    const captureStore = usePacketCaptureStore()
    inventoryStore.bindScannerEvents()

    const bridge = inventoryStore.ensureScannerBridge() as any
    let upgraded = false
    let ensured = true
    bridge._mode = "helper"
    bridge._ws = { readyState: 1, close: vi.fn(), send: vi.fn() }
    bridge._helloData = { version: "1.3.1", protocolVersion: 4, capabilities: [] }
    Object.defineProperty(bridge, "ensuringScanner", {
      get: () => ensured,
      configurable: true,
    })
    bridge.disconnect = vi.fn(() => {
      ensured = false
      bridge._ws = null
    })
    bridge.connect = vi.fn(async () => {
      bridge._ws = { readyState: 1, close: vi.fn(), send: vi.fn() }
      if (!upgraded) {
        bridge._helloData = { version: "1.3.1", protocolVersion: 4, capabilities: [] }
        return bridge._helloData
      }
      bridge._helloData = {
        version: "1.4.0",
        protocolVersion: 5,
        capabilities: ["ocr-scan", "packet-capture"],
        helperUpdate: { state: "pending_confirmation", transactionId: "tx-cap-140", previousVersion: "1.3.1" },
      }
      return bridge._helloData
    })
    bridge.updateHelper = vi.fn(async () => {
      bridge.onHelperUpdateProgress?.({ stage: "download", percent: 55, message: "正在下载扫描助手更新..." })
      upgraded = true
      return { updateAvailable: true, restarting: true, availableVersion: "1.4.0" }
    })
    bridge.getDiagnostics = vi.fn(async () => ({ helperVersion: "1.4.0", protocolVersion: 5 }))
    bridge.confirmHelperUpdate = vi.fn(async (transactionId: string) => ({
      committed: true,
      transactionId,
      previousVersion: "1.3.1",
    }))

    // Simulate opening OCR preparation before switching to capture upgrade
    inventoryStore.scanStatus = "preparing"
    captureStore.syncFromBridge()

    const upgradePromise = captureStore.upgradeHelperForCapture()
    await upgradePromise

    // Old OCR preparation was cleared and progress callbacks must NOT set scanStatus = "downloading"
    expect(inventoryStore.scanStatus).toBe("idle")
    expect(captureStore.isOcrScanRunning).toBe(false)
    expect(captureStore.isOcrPreparing).toBe(false)
    expect(bridge.updateHelper).toHaveBeenCalledTimes(1)
    expect(captureStore.helperUpdating).toBe(true)

    await vi.advanceTimersByTimeAsync(2500)

    expect(bridge.getDiagnostics).toHaveBeenCalledTimes(1)
    expect(bridge.confirmHelperUpdate).toHaveBeenCalledWith("tx-cap-140")
    expect(captureStore.helperUpdating).toBe(false)
    expect(captureStore.supportsPacketCapture).toBe(true)
    expect(captureStore.status).toBe("ready")
  })

  it("skips blind launch for first-time users, auto-launches & polls for returning users, and separates terminal errors", async () => {
    const inventoryStore = useInventoryStore()
    inventoryStore.closeScannerPanel()
    const captureStore = usePacketCaptureStore()
    const bridge: any = inventoryStore.ensureScannerBridge()
    bridge._ws = null
    const launchSpy = vi.spyOn(bridge, "launchHelper").mockImplementation(() => {})
    const connectSpy = vi.spyOn(bridge, "connect").mockRejectedValue(
      Object.assign(new Error("connect failed"), { code: "helper_unreachable" }),
    )

    // 1. First-time user (no localStorage history): does NOT auto-launch and does NOT show a warning failure
    const firstResult = await captureStore.connectForCapture({ launchIfMissing: "auto" })
    expect(firstResult).toBe(false)
    expect(launchSpy).not.toHaveBeenCalled()
    expect(captureStore.helperWaitMode).toBe("")
    expect(captureStore.failure).toBeNull()

    // 2. Clicking download starts calm polling and auto-connects once Helper starts
    captureStore.beginHelperDownloadWait()
    expect(captureStore.helperWaitMode).toBe("downloading")
    vi.spyOn(bridge, "getCaptureStatus").mockResolvedValue({ active: false, state: "idle" })
    connectSpy.mockImplementationOnce(async () => {
      bridge._mode = "helper"
      bridge._helloData = { version: "1.4.0", protocolVersion: 5, capabilities: ["ocr-scan", "packet-capture"] }
      bridge._ws = { readyState: WebSocket.OPEN, send: vi.fn(), close: vi.fn() }
      return bridge._helloData
    })

    await vi.advanceTimersByTimeAsync(3000)
    expect(captureStore.connected).toBe(true)
    expect(captureStore.helperWaitMode).toBe("")
    expect(captureStore.helperEverConnected).toBe(true)
    expect(localStorage.getItem("zzz-calculator.helper.ever-connected.v1")).toBe("1")

    // 3. Returning user (helper disconnected later): auto-launches once & polls, timing out cleanly after 60s
    bridge._ws = null
    captureStore.connected = false
    captureStore.status = "idle"
    connectSpy.mockRejectedValue(Object.assign(new Error("connect failed"), { code: "helper_unreachable" }))

    await captureStore.connectForCapture({ launchIfMissing: "auto" })
    expect(launchSpy).toHaveBeenCalledTimes(1)
    expect(captureStore.helperWaitMode).toBe("launching")
    expect(captureStore.failure).toBeNull()

    await vi.advanceTimersByTimeAsync(60_000)
    expect(captureStore.helperWaitMode).toBe("launch_timeout")
    expect(captureStore.failure?.code).toBe("helper_launch_timeout")

    // 4. Terminal error (403 origin rejection) skips launch & polling and exposes structured failure directly
    launchSpy.mockClear()
    connectSpy.mockRejectedValueOnce(Object.assign(new Error("rejected"), { code: "helper_origin_rejected" }))
    await captureStore.connectForCapture({ launchIfMissing: "auto" })
    expect(launchSpy).not.toHaveBeenCalled()
    expect(captureStore.helperWaitMode).toBe("")
    expect(captureStore.failure?.code).toBe("helper_origin_rejected")
  })

  it.each(["reset", "switch", "newer"])("discards a late capture read before notifying or initializing on %s", async trigger => {
    const store = usePacketCaptureStore()
    const inventory = useInventoryStore()
    const account = useAccountStore()
    vi.spyOn(account, "load").mockResolvedValue(account.summary)
    vi.spyOn(useCatalogStore(), "load").mockResolvedValue(undefined)
    const { useBuildStore } = await import("@/stores/build")
    const init = vi.spyOn(useBuildStore(), "initialize")
    const notify = vi.spyOn(account, "notifyExternalReload")
    inventory.store = clone(memory.store)
    let finish!: (value: "loaded") => void
    let ready!: () => void
    const started = new Promise<void>(resolve => { ready = resolve })
    vi.spyOn(inventory, "load").mockImplementationOnce(() => new Promise(resolve => {
      finish = resolve
      ready()
    }))
    store.$patch({ status: "done", refreshOwner: "default", refreshTaskId: "old", refreshCommitSeq: 1 })
    const pending = store.retryImportRefresh()
    await started
    if (trigger === "reset") store.resetCompletedOrFailedState()
    if (trigger === "switch") {
      account.summary = { currentOwnerId: "alt" }
      account.summary = { currentOwnerId: "default" }
    }
    if (trigger === "newer") {
      vi.mocked(inventory.load).mockResolvedValueOnce("failed")
      await store.refreshStoresAfterCommit("default", "new-task")
    }
    finish("loaded")
    expect(await pending).toBe("switched")
    expect(init).not.toHaveBeenCalled()
    expect(notify).not.toHaveBeenCalled()
    expect(store.lastImportCompletedSeq).toBe(0)
    expect(store.refreshingImport).toBe(false)
    if (trigger === "newer") expect(store.refreshTaskId).toBe("new-task")
  })

  it("isolates capture refresh failure from later live write errors and clears stale refreshOwner on reset/stop", async () => {
    const accountStore = useAccountStore()
    const inventoryStore = useInventoryStore()
    const catalogStore = useCatalogStore()
    accountStore.$patch({
      loadState: "ready",
      summary: { currentOwnerId: "default", owners: [{ id: "default", label: "主账号" }] },
    })
    catalogStore.$patch({ loaded: true, catalog: {}, meta: {}, error: "" })
    vi.spyOn(catalogStore, "load").mockResolvedValue(undefined as any)
    vi.spyOn(accountStore, "load").mockResolvedValue(accountStore.summary as any)
    const captureStore = usePacketCaptureStore()
    captureStore.$patch({ status: "live", targetOwnerId: "default", taskId: "task-live-1" })

    // 1. First sync committed, refresh fails -> refreshOwner is set
    const invLoad = vi.spyOn(inventoryStore, "load").mockImplementationOnce(async () => {
      inventoryStore.error = "读库失败"
      return "failed"
    })
    expect(await captureStore.refreshStoresAfterCommit("default", "task-live-1")).toBe("failed")
    expect(captureStore.refreshOwner).toBe("default")
    expect(captureStore.refreshTaskId).toBe("task-live-1")

    // 2. Later live sync fails to write -> liveLastError recorded alongside refreshOwner
    captureStore.liveLastError = "第二次同步写入失败：数据库忙"

    // 3. Read-only retry recovers first sync readback, but MUST preserve liveLastError
    invLoad.mockImplementationOnce(async () => {
      inventoryStore.error = ""
      inventoryStore.store = { currentOwnerId: "default", owners: [{ id: "default", label: "主账号" }], driveDiscs: [], driveDiscLoadouts: [] } as any
      return "loaded"
    })
    expect(await captureStore.retryImportRefresh()).toBe("loaded")
    expect(captureStore.refreshOwner).toBe("")
    expect(captureStore.liveLastError).toBe("第二次同步写入失败：数据库忙")

    // 4. Resetting completed/new capture or stopping clears stale refreshOwner so next run never inherits old warning
    captureStore.$patch({ status: "done", refreshOwner: "default", refreshTaskId: "old-task" })
    captureStore.resetCompletedOrFailedState()
    expect(captureStore.refreshOwner).toBe("")
    expect(captureStore.refreshTaskId).toBe("")

    captureStore.$patch({ status: "done", refreshOwner: "default", refreshTaskId: "old-task-2" })
    captureStore.resetForNewCapture()
    expect(captureStore.refreshOwner).toBe("")
    expect(captureStore.refreshTaskId).toBe("")

    captureStore.$patch({ status: "live", refreshOwner: "default", refreshTaskId: "old-task-3" })
    await captureStore.stopCapture()
    expect(captureStore.refreshOwner).toBe("")
    expect(captureStore.refreshTaskId).toBe("")
  })
})
