import { defineStore, getActivePinia } from "pinia"
import { refreshCommittedImport, trackOwner } from "@/utils/importRefresh"
import { useAccountStore } from "@/stores/account"
import { useCatalogStore } from "@/stores/catalog"
import { useInventoryStore } from "@/stores/inventory"
import {
  applyAccountSnapshotImportPlan,
  computeSnapshotSha256,
  canonicalJson,
  planAccountSnapshotImport,
  type PacketCaptureReceiptInput,
} from "@runtime/account-snapshot-import-transaction"
import { broadcastAppDataSync } from "@runtime/cross-tab-sync"
import { setHelperUpdateActiveForBridge, setPacketCaptureActiveForBridge } from "@runtime/game-import-coordination"
import {
  CAPTURE_MIN_HELPER_VERSION,
  compareReleaseVersions,
  getLatestHelperVersion,
  loadHelperManifest,
} from "@runtime/helper-manifest"
import {
  confirmPendingHelperUpdateOnBridge,
  startHelperRestartReconnect,
} from "@runtime/helper-update-session"
import { hasEverConnectedHelper, markHelperEverConnected } from "@runtime/scanner-storage-cache"
import { loadUserDriveDiscStoreFresh } from "@runtime/local-store.js"
import { normalizeScannerFailure, type ScannerFailure } from "@runtime/scanner-errors"

export type PacketCaptureStatus =
  | "idle"
  | "ensuring"
  | "ready"
  | "starting"
  | "waiting_login"
  | "capturing"
  | "live"
  | "preview"
  | "importing"
  | "done"
  | "error"

export type PacketCaptureMode = "once" | "live"
export type PacketCaptureScope = "discs_only" | "full_account"
export type PacketCaptureOverwriteMode = "overwrite" | "merge"
export type PacketCaptureManifestStatus = "unknown" | "ready" | "updating" | "disabled"
export type PacketCaptureGuidanceKind = "" | "already_in_town" | "slow_or_unadapted"

export const PACKET_CAPTURE_REQUIRED_HELPER_VERSION = CAPTURE_MIN_HELPER_VERSION
export const PACKET_CAPTURE_MIN_PROTOCOL_VERSION = 5
export const IMMEDIATE_TRAFFIC_GUIDANCE_DELAY_MS = 500
export const NO_TRAFFIC_TIMEOUT_GUIDANCE_DELAY_MS = 15000
export const CAPTURE_ENGINE_TIMEOUT_MS = 180_000
export const CAPTURE_CLIENT_FALLBACK_TIMEOUT_MS = 190_000
export const CAPTURE_MANIFEST_URL = "/downloads/zzz-scanner/capture-manifest.json"
export const PACKET_CAPTURE_PREFS_STORAGE_KEY = "zzz-calculator.webapp.packet-capture.prefs.v1"
export const PACKET_CAPTURE_ACTIVE_OWNER_STORAGE_KEY = "zzz-calculator.webapp.packet-capture.active-owner.v1"
const PACKET_CAPTURE_TAB_ID_SESSION_KEY = "zzz-calculator.webapp.packet-capture.tab-id.v1"
const ACTIVE_OWNER_CLAIM_TTL_MS = 10 * 60 * 1000
const HELPER_RECONNECT_POLL_INTERVAL_MS = 2500
const HELPER_RECONNECT_TIMEOUT_MS = 60_000
const TERMINAL_CAPTURE_PHASES = new Set(["succeeded", "failed", "timed_out", "cancelled", "canceled", "stopped"])

interface ActiveCaptureOwnerClaim {
  taskId: string
  tabId: string
  updatedAt: number
}

let cachedTabInstanceId = ""
let unloadClaimCleanupRegistered = false
// Only used after switching owners. The journal scopes this comparison to
// the affected inventory, loadouts and configs, not unrelated accounts or positions.
function sameCaptureChanges(previous: any, next: any) {
  function changes(plan: any) {
    const phase = (snapshot: any) => {
      const { inventory, buildConfigs, legacyConfigs } = snapshot
      const rows = (collection: any) => Object.fromEntries(
        collection.entries.map(({ id, value }: any) => [id, value]),
      )
      return {
        discs: rows(inventory.driveDiscs), loadouts: rows(inventory.driveDiscLoadouts),
        build: buildConfigs.configs, legacy: legacyConfigs.configs,
      }
    }
    return canonicalJson({
      ownerId: plan.ownerId, overwrite: plan.preview.removeMissing, uidMismatch: plan.preview.uidMismatch,
      summary: plan.preview.driveDiscs?.summary, agents: plan.preview.agents,
      before: phase(plan.journal.before), after: phase(plan.journal.after),
    })
  }
  return changes(previous) === changes(next)
}

let previewPlanGeneration = 0

function ensureUnloadClaimCleanupRegistered() {
  if (unloadClaimCleanupRegistered || typeof window === "undefined") return
  unloadClaimCleanupRegistered = true
  const cleanup = () => clearActiveOwnerClaim()
  window.addEventListener("pagehide", cleanup)
  window.addEventListener("beforeunload", cleanup)
}

export function getPacketCaptureTabId(): string {
  if (cachedTabInstanceId) return cachedTabInstanceId
  try {
    if (typeof sessionStorage !== "undefined") {
      const existing = sessionStorage.getItem(PACKET_CAPTURE_TAB_ID_SESSION_KEY)
      if (existing && existing.trim()) {
        cachedTabInstanceId = existing.trim()
        return cachedTabInstanceId
      }
    }
  } catch {
    // Ignore storage access errors in restricted frames.
  }
  const generated = globalThis.crypto?.randomUUID?.()
    ?? `tab-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  cachedTabInstanceId = generated
  try {
    if (typeof sessionStorage !== "undefined") {
      sessionStorage.setItem(PACKET_CAPTURE_TAB_ID_SESSION_KEY, generated)
    }
  } catch {
    // Ignore storage access errors.
  }
  return cachedTabInstanceId
}

function readActiveOwnerClaim(nowMs = Date.now()): ActiveCaptureOwnerClaim | null {
  try {
    if (typeof localStorage === "undefined") return null
    const raw = localStorage.getItem(PACKET_CAPTURE_ACTIVE_OWNER_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    const taskId = String(parsed?.taskId ?? "").trim()
    const tabId = String(parsed?.tabId ?? "").trim()
    const updatedAt = Number(parsed?.updatedAt ?? 0)
    if (!taskId || !tabId || !Number.isFinite(updatedAt)) return null
    if (nowMs - updatedAt > ACTIVE_OWNER_CLAIM_TTL_MS) {
      localStorage.removeItem(PACKET_CAPTURE_ACTIVE_OWNER_STORAGE_KEY)
      return null
    }
    return { taskId, tabId, updatedAt }
  } catch {
    return null
  }
}

function writeActiveOwnerClaim(taskId: string) {
  const cleanTaskId = String(taskId ?? "").trim()
  if (!cleanTaskId) return
  ensureUnloadClaimCleanupRegistered()
  try {
    if (typeof localStorage === "undefined") return
    const payload: ActiveCaptureOwnerClaim = {
      taskId: cleanTaskId,
      tabId: getPacketCaptureTabId(),
      updatedAt: Date.now(),
    }
    localStorage.setItem(PACKET_CAPTURE_ACTIVE_OWNER_STORAGE_KEY, JSON.stringify(payload))
  } catch {
    // Ignore storage quota or privacy-mode errors.
  }
}

function clearActiveOwnerClaim(expectedTaskId = "") {
  try {
    if (typeof localStorage === "undefined") return
    const existing = readActiveOwnerClaim()
    if (!existing) {
      localStorage.removeItem(PACKET_CAPTURE_ACTIVE_OWNER_STORAGE_KEY)
      return
    }
    const cleanExpected = String(expectedTaskId ?? "").trim()
    if (existing.tabId === getPacketCaptureTabId() && (!cleanExpected || existing.taskId === cleanExpected)) {
      localStorage.removeItem(PACKET_CAPTURE_ACTIVE_OWNER_STORAGE_KEY)
    }
  } catch {
    // Ignore storage errors.
  }
}

function isTaskOwnedByAnotherTab(taskId: string): boolean {
  const cleanTaskId = String(taskId ?? "").trim()
  if (!cleanTaskId) return false
  const claim = readActiveOwnerClaim()
  if (!claim) return false
  return claim.taskId === cleanTaskId && claim.tabId !== getPacketCaptureTabId()
}

const ACTIVE_CAPTURE_STATUSES = new Set<PacketCaptureStatus>([
  "ensuring",
  "starting",
  "waiting_login",
  "capturing",
  "live",
  "importing",
])

export interface CaptureIntegrityInfo {
  complete: boolean
  allThreeLoaded?: boolean
  settledByTimeout?: boolean
  missedPackets?: number
  kcpGapsSkipped?: number
  kcpBacklogOverflows?: number
  missingCategories?: string[]
}

export interface CaptureCountsInfo {
  driveDiscs: number
  wEngines: number
  agents: number
}

export interface CaptureDiagnosticTimelineEntry {
  atMs: number
  phase: string
  packetCount: number
  immediateTraffic: boolean
  region: string
  detail: string
  kindKey: string
}

const MAX_DIAGNOSTIC_TIMELINE_ENTRIES = 10

function normalizeCaptureCounts(raw: any): CaptureCountsInfo | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const driveDiscs = Number(raw.driveDiscs ?? raw.drive_discs)
  const wEngines = Number(raw.wEngines ?? raw.w_engines)
  const agents = Number(raw.agents)
  if (!Number.isFinite(driveDiscs) && !Number.isFinite(wEngines) && !Number.isFinite(agents)) {
    return null
  }
  return {
    driveDiscs: Number.isFinite(driveDiscs) ? Math.max(0, Math.floor(driveDiscs)) : 0,
    wEngines: Number.isFinite(wEngines) ? Math.max(0, Math.floor(wEngines)) : 0,
    agents: Number.isFinite(agents) ? Math.max(0, Math.floor(agents)) : 0,
  }
}

function normalizeDetectedRegion(raw: unknown): string {
  const text = String(raw ?? "").trim()
  if (!text) return ""
  const lower = text.toLowerCase()
  if (lower === "auto" || lower === "unknown") return ""
  return text
}

function classifyDiagnosticDetailKind(detail: string): string {
  const trimmed = detail.trim()
  if (!trimmed) return ""
  if (/^Listening for login traffic \(\d+ packets\)$/i.test(trimmed)) {
    return "listening_heartbeat"
  }
  if (/^Detected existing in-game session \(\d+ packets\); waiting for re-login$/i.test(trimmed)) {
    return "in_town_heartbeat"
  }
  const capturingMatch = /^Capturing \(\d+ packets: (\d+) drive discs, (\d+) w-engines, (\d+) agents\)$/i.exec(trimmed)
  if (capturingMatch) {
    return `capturing_heartbeat:${capturingMatch[1]}/${capturingMatch[2]}/${capturingMatch[3]}`
  }
  return `detail:${trimmed.slice(0, 140)}`
}

function formatUtcOffsetLabel(date = new Date()): string {
  const offsetMinutes = -date.getTimezoneOffset()
  const sign = offsetMinutes >= 0 ? "+" : "-"
  const abs = Math.abs(offsetMinutes)
  const hours = Math.floor(abs / 60)
  const mins = abs % 60
  return mins > 0
    ? `UTC${sign}${hours}:${String(mins).padStart(2, "0")}`
    : `UTC${sign}${hours}`
}

function normalizeCaptureIntegrity(raw: any): CaptureIntegrityInfo | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const missingCategories = Array.isArray(raw.missingCategories)
    ? raw.missingCategories.map((item: unknown) => String(item ?? "").trim()).filter(Boolean)
    : []
  const missedPackets = Number.isFinite(Number(raw.missedPackets)) ? Math.max(0, Math.floor(Number(raw.missedPackets))) : 0
  const kcpGapsSkipped = Number.isFinite(Number(raw.kcpGapsSkipped)) ? Math.max(0, Math.floor(Number(raw.kcpGapsSkipped))) : 0
  const kcpBacklogOverflows = Number.isFinite(Number(raw.kcpBacklogOverflows))
    ? Math.max(0, Math.floor(Number(raw.kcpBacklogOverflows)))
    : 0
  const settledByTimeout = Boolean(raw.settledByTimeout)
  const complete = raw.complete === false
    ? false
    : (!settledByTimeout && missedPackets === 0 && kcpGapsSkipped === 0 && kcpBacklogOverflows === 0 && missingCategories.length === 0)
  return {
    complete,
    allThreeLoaded: typeof raw.allThreeLoaded === "boolean" ? raw.allThreeLoaded : undefined,
    settledByTimeout,
    missedPackets,
    kcpGapsSkipped,
    kcpBacklogOverflows,
    missingCategories,
  }
}

function isIntegrityIncomplete(integrity: CaptureIntegrityInfo | null | undefined): boolean {
  if (!integrity) return false
  return integrity.complete === false
    || Boolean(integrity.settledByTimeout)
    || (integrity.missedPackets ?? 0) > 0
    || (integrity.kcpGapsSkipped ?? 0) > 0
    || (integrity.kcpBacklogOverflows ?? 0) > 0
    || (integrity.missingCategories?.length ?? 0) > 0
}

function formatCaptureIntegrityReason(integrity: CaptureIntegrityInfo | null | undefined): string {
  if (!integrity) return ""
  const categoryLabels: Record<string, string> = {
    driveDiscs: "驱动盘",
    wEngines: "音擎",
    agents: "角色",
  }
  const reasons: string[] = []
  if (integrity.missingCategories?.length) {
    const names = integrity.missingCategories.map(key => categoryLabels[key] ?? key).join("、")
    reasons.push(`未完整收到${names}列表`)
  }
  const hasPacketLoss = (integrity.missedPackets ?? 0) > 0
    || (integrity.kcpGapsSkipped ?? 0) > 0
    || (integrity.kcpBacklogOverflows ?? 0) > 0
  if (hasPacketLoss) {
    reasons.push("传输中丢失了部分数据")
  }
  if (integrity.settledByTimeout && reasons.length === 0) {
    reasons.push("等待数据收齐超时，可能仅收到部分内容")
  }
  return reasons.join("；") || "数据校验未通过"
}

interface PendingCaptureSnapshotEntry {
  payload: any
  receipt: PacketCaptureReceiptInput
  integrity: CaptureIntegrityInfo | null
  receivedAt: string
}

let guidanceTimer: ReturnType<typeof setTimeout> | null = null
let fallbackTimeoutTimer: ReturnType<typeof setTimeout> | null = null
let stopHelperUpgradeReconnect: (() => void) | null = null
let helperConnectPollTimer: ReturnType<typeof setInterval> | null = null
let helperLaunchDeadlineTimer: ReturnType<typeof setTimeout> | null = null
let liveQueue: PendingCaptureSnapshotEntry[] = []
let liveQueueRunning = false

const HELPER_CONNECT_POLL_INTERVAL_MS = 3000
const HELPER_CONNECT_LAUNCH_TIMEOUT_MS = 60_000
const TERMINAL_CAPTURE_CONNECT_CODES = new Set([
  "loopback_permission_denied",
  "helper_origin_rejected",
  "helper_websocket_blocked",
])

function clearCaptureHelperConnectTimers() {
  if (helperConnectPollTimer) {
    clearInterval(helperConnectPollTimer)
    helperConnectPollTimer = null
  }
  if (helperLaunchDeadlineTimer) {
    clearTimeout(helperLaunchDeadlineTimer)
    helperLaunchDeadlineTimer = null
  }
}

function clearGuidanceTimer() {
  if (guidanceTimer) {
    clearTimeout(guidanceTimer)
    guidanceTimer = null
  }
}

function clearFallbackTimeoutTimer() {
  if (fallbackTimeoutTimer) {
    clearTimeout(fallbackTimeoutTimer)
    fallbackTimeoutTimer = null
  }
}

function clearHelperUpgradeTimers() {
  if (stopHelperUpgradeReconnect) {
    stopHelperUpgradeReconnect()
    stopHelperUpgradeReconnect = null
  }
}

export function detectWindowsPlatform(nav: Partial<Navigator> | undefined = typeof navigator !== "undefined" ? navigator : undefined): boolean {
  if (!nav) return true
  const uaDataPlatform = String((nav as any).userAgentData?.platform ?? "")
  if (uaDataPlatform) {
    return /windows/i.test(uaDataPlatform)
  }
  const ua = String(nav.userAgent ?? "")
  const platform = String(nav.platform ?? "")
  if (!ua && !platform) return true
  if (/windows|win32|win64|wow64/i.test(ua) || /win/i.test(platform)) return true
  // jsdom default userAgent contains "jsdom" without OS token; treat unknown test env as Windows unless another OS is named
  if (/macintosh|mac os|iphone|ipad|android|linux|cros/i.test(ua) || /mac|linux|iphone|ipad|android/i.test(platform)) {
    return false
  }
  return true
}

function hasChineseText(value: unknown): boolean {
  return /[\u3400-\u9fff]/.test(String(value ?? ""))
}

function defaultListeningStatusMessage(
  status: PacketCaptureStatus,
  immediateTraffic: boolean,
  packetCount: number,
  mode: PacketCaptureMode,
): string {
  if (mode === "live" && status === "live") {
    return "后台同步运行中，获取或强化驱动盘时将自动更新。"
  }
  if (status === "starting") {
    return "正在启动抓包，请在系统授权窗口中点「是」…"
  }
  if (status === "capturing") {
    return "已识别到登录，正在读取驱动盘与角色数据…"
  }
  if (immediateTraffic) {
    return "检测到你已在游戏内，请退回登录页再进一次。"
  }
  if (packetCount > 0) {
    return "已检测到登录连接，正在接收数据…"
  }
  return "请进入游戏；如果已在街区，按 ESC 返回登录页重进即可。"
}

function ensurePacketCaptureSource(snapshot: any) {
  const cloned = JSON.parse(JSON.stringify(snapshot ?? null))
  if (!cloned || typeof cloned !== "object" || Array.isArray(cloned)) {
    throw new Error("抓包返回的账号快照格式无效。")
  }
  const rawSource = cloned.source && typeof cloned.source === "object" && !Array.isArray(cloned.source)
    ? cloned.source
    : typeof cloned.source === "string"
      ? { name: cloned.source }
      : {}
  cloned.source = {
    name: String(rawSource.name ?? "").trim() || "zzz-packet-capture",
    ...(rawSource.version ? { version: String(rawSource.version) } : {}),
    kind: "packet-capture",
  }
  return cloned
}

function normalizeManifestStatus(value: unknown): PacketCaptureManifestStatus {
  const raw = String(value ?? "").trim()
  if (raw === "ready" || raw === "updating" || raw === "disabled") {
    return raw
  }
  return "unknown"
}

function snapshotConsumptionKey(receipt: PacketCaptureReceiptInput | null | undefined): string {
  if (!receipt) return ""
  const taskId = String(receipt.captureTaskId ?? "").trim()
  const seq = Number(receipt.snapshotSeq ?? 0)
  const sha = String(receipt.snapshotSha256 ?? "").trim().toLowerCase()
  if (!taskId && !sha) return ""
  return `${taskId}:${Number.isFinite(seq) ? seq : 0}:${sha}`
}

function countWEngines(snapshot: any): number {
  if (Array.isArray(snapshot?.wEngines) && snapshot.wEngines.length > 0) {
    return snapshot.wEngines.length
  }
  if (!Array.isArray(snapshot?.agents)) return 0
  return snapshot.agents.filter((agent: any) => Boolean(agent?.equipped?.wEngine || agent?.equipped?.wEngineRef)).length
}

interface PacketCapturePreferences {
  mode: PacketCaptureMode
  scope: PacketCaptureScope
  overwriteMode: PacketCaptureOverwriteMode
}

const DEFAULT_PREFERENCES: PacketCapturePreferences = {
  mode: "once",
  scope: "full_account",
  overwriteMode: "merge",
}

function loadSavedPreferences(): PacketCapturePreferences {
  try {
    if (typeof localStorage === "undefined") return { ...DEFAULT_PREFERENCES }
    const raw = localStorage.getItem(PACKET_CAPTURE_PREFS_STORAGE_KEY)
    if (!raw) return { ...DEFAULT_PREFERENCES }
    const parsed = JSON.parse(raw)
    return {
      mode: "once",
      scope: parsed?.scope === "discs_only" ? "discs_only" : "full_account",
      overwriteMode: parsed?.overwriteMode === "overwrite" ? "overwrite" : "merge",
    }
  } catch {
    return { ...DEFAULT_PREFERENCES }
  }
}

function savePreferences(prefs: PacketCapturePreferences) {
  try {
    if (typeof localStorage === "undefined") return
    localStorage.setItem(PACKET_CAPTURE_PREFS_STORAGE_KEY, JSON.stringify(prefs))
  } catch {
    // Ignore storage quota or privacy-mode failures.
  }
}

function clearSavedPreferences() {
  try {
    if (typeof localStorage === "undefined") return
    localStorage.removeItem(PACKET_CAPTURE_PREFS_STORAGE_KEY)
  } catch {
    // Ignore storage failures in test cleanup.
  }
}

export const usePacketCaptureStore = defineStore("packet-capture", {
  state: () => {
    const prefs = loadSavedPreferences()
    return {
      status: "idle" as PacketCaptureStatus,
      mode: prefs.mode as PacketCaptureMode,
      scope: prefs.scope as PacketCaptureScope,
      overwriteMode: prefs.overwriteMode as PacketCaptureOverwriteMode,
      region: "auto" as string,

    connected: false,
    connecting: false,
    helperVersion: "",
    protocolVersion: 0,
    capabilities: [] as string[],
    captureState: null as Record<string, any> | null,

    helperUpdating: false,
    helperUpdatePercent: 0,
    helperUpdateMessage: "",
    helperUpdateError: "",
    helperEverConnected: hasEverConnectedHelper(),
    helperWaitMode: "" as "" | "launching" | "downloading" | "launch_timeout",

    manifestLoaded: false,
    manifestStatus: "unknown" as PacketCaptureManifestStatus,
    manifestStatusMessage: "",
    manifestHelperMinVersion: PACKET_CAPTURE_REQUIRED_HELPER_VERSION,
    manifestSupportedGameVersion: "",
    isWindowsPlatform: detectWindowsPlatform(),

    taskId: "",
    lastTaskId: "",
    externalCaptureTaskId: "",
    targetOwnerId: "",
    targetOwnerLabel: "",
    targetOwnerManuallySelected: false,
    ensureProgressPercent: 0,
    ensureProgressText: "",
    statusMessage: "",
    immediateTraffic: false,
    receivedFirstList: false,
    guidanceKind: "" as PacketCaptureGuidanceKind,
    packetCount: 0,
    listeningStartedAt: 0,
    captureStartedAtMs: 0,
    lastElapsedMs: 0,
    lastPhase: "",
    lastBackend: "",
    detectedRegion: "",
    lastCounts: null as CaptureCountsInfo | null,
    initialEngineDetail: "",
    lastEngineDetail: "",
    diagnosticTimeline: [] as CaptureDiagnosticTimelineEntry[],

    pendingSnapshot: null as any,
    pendingReceipt: null as PacketCaptureReceiptInput | null,
    pendingIntegrity: null as CaptureIntegrityInfo | null,
    lastIntegrity: null as CaptureIntegrityInfo | null,
    previewPlan: null as any,
    previewPlanning: false,
    previewError: null as ScannerFailure | null,
    previewRefreshNotice: "",
    lastSnapshotSeq: 0,
    lastConsumedSnapshotKey: "",

    modalOpen: false,
    modalInitialTab: "capture" as "capture" | "ocr",
    modalInitialScope: undefined as PacketCaptureScope | undefined,
    lastImportCompletedSeq: 0,
    refreshOwner: "",
    refreshTaskId: "",
    refreshRequestSeq: 0,
    refreshCommitSeq: 0,
    refreshingImport: false,

    liveSyncCount: 0,
    lastSyncedAt: "",
    liveLastError: "",
    lastImportSummary: null as {
      added: number
      updated: number
      skipped: number
      removed: number
      agentCount: number
      changedAgentCount: number
      wEngineCount: number
      idempotent: boolean
      isNoop: boolean
      importedAt: string
    } | null,

    failure: null as ScannerFailure | null,
    }
  },
  getters: {
    supportsPacketCapture: state => (
      state.connected
      && state.protocolVersion >= PACKET_CAPTURE_MIN_PROTOCOL_VERSION
      && state.capabilities.includes("packet-capture")
    ),
    helperUpgradeRequired(): boolean {
      return this.connected && !this.supportsPacketCapture
    },
    helperCanSelfUpdate: state => state.connected && state.protocolVersion >= 3,
    isActive: state => ACTIVE_CAPTURE_STATUSES.has(state.status),
    isListening: state => ["starting", "waiting_login", "capturing", "live"].includes(state.status),
    captureRecommended: state => (
      state.isWindowsPlatform
      && state.manifestStatus !== "updating"
      && state.manifestStatus !== "disabled"
    ),
    captureNotRecommendedReason(state): string {
      if (!state.isWindowsPlatform) {
        return "抓包读取仅支持 Windows 电脑客户端，当前设备请使用屏幕扫描或 Enka / JSON 导入。"
      }
      if (state.manifestStatus === "updating") {
        return state.manifestStatusMessage || "抓包功能正在适配最新游戏版本，请先使用屏幕扫描。"
      }
      if (state.manifestStatus === "disabled") {
        return state.manifestStatusMessage || "抓包功能暂未开放，请先使用屏幕扫描。"
      }
      return ""
    },
    accountSwitchedAway(state): boolean {
      if (!state.targetOwnerId) return false
      const accountStore = useAccountStore()
      const currentId = String(accountStore.currentOwnerId ?? "")
      return Boolean(currentId && currentId !== state.targetOwnerId)
    },
    previewAccountSwitchedBlocked(state): boolean {
      if (!state.targetOwnerId || state.targetOwnerManuallySelected) return false
      const accountStore = useAccountStore()
      const currentId = String(accountStore.currentOwnerId ?? "")
      return Boolean(currentId && currentId !== state.targetOwnerId)
    },
    willSwitchAccountOnConfirm(state): boolean {
      if (!state.targetOwnerId || !state.targetOwnerManuallySelected) return false
      const accountStore = useAccountStore()
      const currentId = String(accountStore.currentOwnerId ?? "")
      return Boolean(currentId && currentId !== state.targetOwnerId)
    },
    backgroundBadgeText(state): string {
      if (state.status === "ensuring") return "抓包准备中"
      if (state.status === "starting" || state.status === "waiting_login") return "抓包等待中"
      if (state.status === "capturing") return "抓包读取中"
      if (state.status === "live") return "实时同步中"
      if (state.status === "preview") return "抓包待确认"
      if (state.status === "importing") return "抓包导入中"
      return ""
    },
    previewWEngineCount: state => countWEngines(state.pendingSnapshot),
    isExternalTabCapturing: state => Boolean(state.externalCaptureTaskId) && !ACTIVE_CAPTURE_STATUSES.has(state.status),
    isPendingCaptureIncomplete: state => isIntegrityIncomplete(state.pendingIntegrity),
    pendingIntegrityReason: state => formatCaptureIntegrityReason(state.pendingIntegrity),
    effectiveOverwriteMode(state): PacketCaptureOverwriteMode {
      return isIntegrityIncomplete(state.pendingIntegrity) ? "merge" : state.overwriteMode
    },
    targetHelperVersion(state): string {
      const required = String(state.manifestHelperMinVersion || PACKET_CAPTURE_REQUIRED_HELPER_VERSION).trim()
      const published = getLatestHelperVersion()
      return compareReleaseVersions(published, required) >= 0 ? published : required
    },
    isOcrScanRunning(): boolean {
      const inventoryStore = useInventoryStore()
      const bridge = inventoryStore.ensureScannerBridge()
      return Boolean(inventoryStore.scanIsActive || bridge.scanning)
    },
    isOcrPreparing(): boolean {
      if (this.helperUpdating) return false
      const inventoryStore = useInventoryStore()
      return Boolean(inventoryStore.scanOcrPreparing)
    },
    isOcrScanBusy(): boolean {
      return this.isOcrScanRunning || this.isOcrPreparing
    },
  },
  actions: {
    setPlatformOverrideForTest(isWindows: boolean) {
      this.isWindowsPlatform = isWindows
    },
    openImportModal(options: { tab?: "capture" | "ocr"; scope?: PacketCaptureScope } = {}) {
      const inventoryStore = useInventoryStore()
      if (options.tab) {
        this.modalInitialTab = options.tab
      } else if (inventoryStore.scanIsActive || inventoryStore.scanStatus === "review") {
        this.modalInitialTab = "ocr"
      } else if (this.isActive || this.status === "preview") {
        this.modalInitialTab = "capture"
      } else {
        this.modalInitialTab = "capture"
      }
      this.modalInitialScope = options.scope
      this.modalOpen = true
    },
    closeImportModal() {
      this.modalOpen = false
    },
    closeImportModalIfSafe() {
      if (!this.modalOpen) return
      const inventoryStore = useInventoryStore()
      if (this.status === "importing" || inventoryStore.importApplying) return
      this.modalOpen = false
    },
    setModalOpen(visible: boolean) {
      this.modalOpen = Boolean(visible)
    },
    syncExternalTabClaim() {
      const claim = readActiveOwnerClaim()
      if (claim && claim.tabId !== getPacketCaptureTabId()) {
        this.externalCaptureTaskId = claim.taskId
      } else {
        this.externalCaptureTaskId = ""
      }
    },
    syncBridgeActiveFlag() {
      const inventoryStore = useInventoryStore()
      const bridge = inventoryStore.ensureScannerBridge()
      setPacketCaptureActiveForBridge(bridge, ACTIVE_CAPTURE_STATUSES.has(this.status))
      setHelperUpdateActiveForBridge(bridge, this.helperUpdating)
    },
    setHelperUpdating(active: boolean) {
      this.helperUpdating = Boolean(active)
      this.syncBridgeActiveFlag()
    },
    setStatus(next: PacketCaptureStatus) {
      this.status = next
      this.syncBridgeActiveFlag()
    },
    applyManifestMetadata(statusValue: unknown, messageValue: unknown) {
      const normalized = normalizeManifestStatus(statusValue)
      const messageText = String(messageValue ?? "").trim()
      if (normalized !== "unknown") {
        this.manifestStatus = normalized
        if (messageText || normalized === "ready") {
          this.manifestStatusMessage = messageText
        }
      } else if (messageText) {
        this.manifestStatusMessage = messageText
      }
    },
    syncFromBridge() {
      const inventoryStore = useInventoryStore()
      const bridge = inventoryStore.ensureScannerBridge()
      this.connected = Boolean(bridge.connected)
      this.helperVersion = bridge.helperVersion || inventoryStore.scanHelperVersion || ""
      this.protocolVersion = bridge.protocolVersion || inventoryStore.scanHelperProtocolVersion || 0
      this.capabilities = Array.isArray(bridge.capabilities) ? [...bridge.capabilities] : []
      this.captureState = bridge.captureState ? JSON.parse(JSON.stringify(bridge.captureState)) : null
      this.applyManifestMetadata(this.captureState?.manifestStatus, this.captureState?.manifestMessage)
    },
    bindCaptureEvents() {
      const inventoryStore = useInventoryStore()
      const bridge = inventoryStore.ensureScannerBridge()
      bridge.onCaptureEnsureProgress = (progress: any = {}) => {
        const percent = Number(progress?.percent)
        if (Number.isFinite(percent)) {
          this.ensureProgressPercent = Math.min(100, Math.max(0, Math.round(percent)))
        }
        this.ensureProgressText = String(progress?.message ?? "正在准备抓包组件...")
        this.statusMessage = this.ensureProgressText
      }
      bridge.onCaptureStatus = (data: any = {}) => {
        this.handleCaptureStatusEvent(data)
      }
      bridge.onCaptureSnapshot = (data: any = {}) => {
        void this.handleCaptureSnapshot(data)
      }
      bridge.onCaptureError = (error: any = {}) => {
        this.handleCaptureErrorEvent(error)
      }
      bridge.onCaptureDisconnect = (error: any = {}) => {
        this.handleBridgeDisconnect(error)
      }
    },
    async loadCaptureManifest(force = false) {
      if (this.manifestLoaded && !force) return
      const applyUnavailableFallback = () => {
        if (this.manifestStatus === "unknown") {
          this.manifestStatus = "disabled"
          if (!this.manifestStatusMessage) {
            this.manifestStatusMessage = "暂无法获取抓包组件清单，请先使用屏幕扫描（OCR）。"
          }
        }
        this.manifestLoaded = true
      }
      try {
        const response = await fetch(CAPTURE_MANIFEST_URL, { cache: "no-store" })
        if (!response.ok) {
          applyUnavailableFallback()
          return
        }
        const manifest = await response.json()
        const normalizedStatus = normalizeManifestStatus(manifest?.status)
        if (normalizedStatus === "unknown") {
          applyUnavailableFallback()
          return
        }
        this.manifestStatus = normalizedStatus
        this.manifestStatusMessage = String(manifest?.statusMessage ?? "").trim()
        const minVersion = String(manifest?.launcherMinVersion ?? manifest?.helperMinVersion ?? "").trim()
        if (minVersion) {
          this.manifestHelperMinVersion = minVersion
        }
        const supportedGame = String(manifest?.supportedGameVersion ?? "").trim()
        if (supportedGame) {
          this.manifestSupportedGameVersion = supportedGame
        }
        this.manifestLoaded = true
      } catch {
        applyUnavailableFallback()
      }
    },
    async connectForCapture(options: { launchIfMissing?: boolean | "auto"; syncExistingStatus?: boolean; silentPoll?: boolean } = {}) {
      const inventoryStore = useInventoryStore()
      const bridge = inventoryStore.ensureScannerBridge()
      inventoryStore.bindScannerEvents()
      this.bindCaptureEvents()
      this.helperUpdateError = ""
      this.helperEverConnected = hasEverConnectedHelper()

      if (bridge.connected) {
        this.stopCaptureHelperPolling()
        markHelperEverConnected()
        this.helperEverConnected = true
        this.syncFromBridge()
        if (this.supportsPacketCapture) {
          if (this.status === "idle") {
            this.setStatus("ready")
          }
          if (options.syncExistingStatus !== false) {
            await this.syncExistingCaptureStatusIfNeeded()
          }
        }
        return true
      }

      if (!options.silentPoll) {
        this.stopCaptureHelperPolling()
        this.connecting = true
        this.failure = null
        this.statusMessage = "正在连接扫描助手..."
      }
      try {
        const hello = await bridge.connect()
        this.stopCaptureHelperPolling()
        markHelperEverConnected()
        this.helperEverConnected = true
        inventoryStore.scanConnected = true
        inventoryStore.scanHelperVersion = String(hello?.version ?? bridge.helperVersion ?? "")
        inventoryStore.scanHelperProtocolVersion = Number(hello?.protocolVersion ?? bridge.protocolVersion ?? 0)
        if (hello?.helperUpdate?.state === "pending_confirmation" && hello?.helperUpdate?.transactionId) {
          try {
            await confirmPendingHelperUpdateOnBridge(bridge, hello)
          } catch {
            // Leave confirmation retryable on next connect or explicit update.
          }
        }
        this.syncFromBridge()
        if (this.supportsPacketCapture) {
          if (this.status === "idle" || this.status === "error") {
            this.setStatus("ready")
            this.statusMessage = `已连接扫描助手 v${this.helperVersion}，支持抓包读取`
          }
          if (options.syncExistingStatus !== false) {
            await this.syncExistingCaptureStatusIfNeeded()
          }
        } else {
          this.statusMessage = `已连接旧版扫描助手 ${this.helperVersion ? `v${this.helperVersion}` : ""}，需要更新到 v${this.targetHelperVersion} 后使用抓包`
        }
        return true
      } catch (error) {
        this.connected = false
        const normalized = normalizeScannerFailure(error, { phase: "connect", code: "helper_unreachable" })
        const isTerminal = TERMINAL_CAPTURE_CONNECT_CODES.has(normalized.code)
        if (isTerminal) {
          this.stopCaptureHelperPolling()
          this.failure = normalized
          this.statusMessage = normalized.message
        } else if (options.silentPoll) {
          // Keep current waiting mode calmly while polling for helper startup/installation.
          return false
        } else {
          const shouldLaunch = options.launchIfMissing === true
            || (options.launchIfMissing === "auto" && this.helperEverConnected)
          if (shouldLaunch) {
            bridge.launchHelper()
            this.failure = null
            this.statusMessage = "正在启动扫描助手…"
            this.startCaptureHelperPolling({ mode: "launching", launchDeadline: true })
          } else {
            this.helperWaitMode = ""
            this.failure = null
            this.statusMessage = ""
          }
        }
        if (this.status !== "preview" && this.status !== "done" && this.status !== "importing") {
          this.setStatus("idle")
        }
        return false
      } finally {
        if (!options.silentPoll) {
          this.connecting = false
        }
      }
    },
    startCaptureHelperPolling(options: { mode: "launching" | "downloading"; launchDeadline?: boolean }) {
      clearCaptureHelperConnectTimers()
      this.helperWaitMode = options.mode
      let inFlight = false
      const timer = setInterval(async () => {
        if (inFlight || helperConnectPollTimer !== timer) return
        if (this.connected || this.helperUpdating || this.isActive) {
          this.stopCaptureHelperPolling()
          return
        }
        inFlight = true
        try {
          await this.connectForCapture({ launchIfMissing: false, silentPoll: true })
        } finally {
          inFlight = false
        }
      }, HELPER_CONNECT_POLL_INTERVAL_MS)
      helperConnectPollTimer = timer
      if (options.launchDeadline) {
        helperLaunchDeadlineTimer = setTimeout(() => {
          if (helperConnectPollTimer !== timer) return
          clearCaptureHelperConnectTimers()
          this.helperWaitMode = "launch_timeout"
          this.failure = normalizeScannerFailure({ code: "helper_launch_timeout", phase: "connect" }, {
            phase: "connect",
            code: "helper_launch_timeout",
          })
          this.statusMessage = this.failure.message
        }, HELPER_CONNECT_LAUNCH_TIMEOUT_MS)
      }
    },
    stopCaptureHelperPolling() {
      clearCaptureHelperConnectTimers()
      this.helperWaitMode = ""
    },
    beginHelperDownloadWait() {
      this.failure = null
      this.statusMessage = "下载后请运行安装器，完成后会自动连接…"
      this.startCaptureHelperPolling({ mode: "downloading", launchDeadline: false })
    },
    async syncExistingCaptureStatusIfNeeded() {
      const inventoryStore = useInventoryStore()
      const accountStore = useAccountStore()
      const bridge = inventoryStore.ensureScannerBridge()
      if (!bridge.connected || !bridge.supportsPacketCapture) return
      try {
        const statusResult = await bridge.getCaptureStatus()
        if (!statusResult || typeof statusResult !== "object") return

        const captureInfo = statusResult.capture && typeof statusResult.capture === "object"
          ? statusResult.capture
          : statusResult
        this.captureState = { ...(this.captureState ?? {}), ...captureInfo }
        this.applyManifestMetadata(
          captureInfo.manifestStatus ?? statusResult.manifestStatus,
          captureInfo.manifestMessage ?? statusResult.manifestMessage,
        )

        const activeTask = captureInfo.activeTask && typeof captureInfo.activeTask === "object"
          ? captureInfo.activeTask
          : statusResult.active && statusResult.taskId
            ? statusResult
            : null
        const activePhase = String(activeTask?.phase ?? activeTask?.state ?? "").trim()
        const isActivePhase = ["preparing", "waiting_login", "capturing", "live"].includes(activePhase)
        if (activeTask && activeTask.taskId && isActivePhase) {
          const activeTaskId = String(activeTask.taskId)
          if (activeTask.backend) {
            this.lastBackend = String(activeTask.backend).trim()
          }
          if (isTaskOwnedByAnotherTab(activeTaskId)) {
            this.externalCaptureTaskId = activeTaskId
            return
          }
        }
        if (activeTask && activeTask.taskId && isActivePhase && this.status === "ready") {
          this.taskId = String(activeTask.taskId)
          this.lastTaskId = this.taskId
          this.externalCaptureTaskId = ""
          writeActiveOwnerClaim(this.taskId)
          this.mode = activeTask.mode === "live" ? "live" : "once"
          this.immediateTraffic = Boolean(activeTask.immediateTraffic)
          this.lastPhase = activePhase
          if (activeTask.backend) {
            this.lastBackend = String(activeTask.backend).trim()
          }
          const syncedRegion = normalizeDetectedRegion(activeTask.region)
          if (syncedRegion) {
            this.detectedRegion = syncedRegion
          }
          const syncedCounts = normalizeCaptureCounts(activeTask.counts)
          if (syncedCounts) {
            this.lastCounts = syncedCounts
          }
          const activePackets = Number(activeTask.packetCount)
          this.packetCount = Number.isFinite(activePackets) && activePackets >= 0 ? Math.floor(activePackets) : 0
          const nowMs = Date.now()
          this.listeningStartedAt = nowMs
          if (!this.captureStartedAtMs) {
            this.captureStartedAtMs = nowMs
          }
          if (!this.targetOwnerId) {
            const ownerId = String(accountStore.currentOwnerId ?? "default")
            this.targetOwnerId = ownerId
            this.targetOwnerLabel = String(accountStore.ownerLabelById(ownerId) ?? ownerId)
          }
          const activeMessage = String(activeTask.message ?? activeTask.detail ?? "").trim()
          if (activeMessage) {
            if (!this.initialEngineDetail) {
              this.initialEngineDetail = activeMessage
            }
            this.lastEngineDetail = activeMessage
          }
          this.recordDiagnosticMilestone({
            phase: activePhase,
            packetCount: this.packetCount,
            immediateTraffic: this.immediateTraffic,
            region: this.detectedRegion,
            detail: activeMessage,
          })
          if (activePhase === "preparing") {
            this.setStatus("starting")
            this.armFallbackTimeoutTimer()
          } else if (activePhase === "capturing") {
            this.setStatus("capturing")
            this.armGuidanceTimers()
            this.armFallbackTimeoutTimer()
          } else if (activePhase === "live") {
            this.setStatus("live")
          } else {
            this.setStatus("waiting_login")
            this.armGuidanceTimers()
            this.armFallbackTimeoutTimer()
          }
          this.statusMessage = hasChineseText(activeMessage)
            ? activeMessage
            : defaultListeningStatusMessage(this.status, this.immediateTraffic, this.packetCount, this.mode)
          return
        }

        const latestSnapshot = statusResult.latestSnapshot ?? captureInfo.latestSnapshot ?? null
        if (!(activeTask && activeTask.taskId && isActivePhase)) {
          const latestTaskIdForClaim = String(latestSnapshot?.captureTaskId ?? latestSnapshot?.taskId ?? "").trim()
          const staleClaim = readActiveOwnerClaim()
          if (staleClaim && (!latestTaskIdForClaim || staleClaim.taskId !== latestTaskIdForClaim)) {
            this.externalCaptureTaskId = ""
            try {
              if (typeof localStorage !== "undefined") {
                localStorage.removeItem(PACKET_CAPTURE_ACTIVE_OWNER_STORAGE_KEY)
              }
            } catch {
              // Ignore storage errors.
            }
          }
          if (!latestSnapshot) {
            this.externalCaptureTaskId = ""
          }
        }

        if (latestSnapshot && this.status === "ready" && !this.pendingSnapshot) {
          const latestTaskId = String(latestSnapshot?.captureTaskId ?? latestSnapshot?.taskId ?? "").trim()
          if (latestTaskId && isTaskOwnedByAnotherTab(latestTaskId)) {
            return
          }
          const latestSeq = Number(latestSnapshot?.snapshotSeq ?? latestSnapshot?.seq ?? 0)
          const latestSha = String(latestSnapshot?.snapshotSha256 ?? latestSnapshot?.sha256 ?? "").trim().toLowerCase()
          const candidateKey = latestTaskId || latestSha
            ? `${latestTaskId}:${Number.isFinite(latestSeq) ? latestSeq : 0}:${latestSha}`
            : ""
          if (!candidateKey || candidateKey !== this.lastConsumedSnapshotKey) {
            if (!this.targetOwnerId) {
              const ownerId = String(accountStore.currentOwnerId ?? "default")
              this.targetOwnerId = ownerId
              this.targetOwnerLabel = String(accountStore.ownerLabelById(ownerId) ?? ownerId)
            }
            await this.handleCaptureSnapshot(latestSnapshot, { forcePreview: true })
          }
        }
      } catch {
        // Best-effort status check; ignore if idle or not supported yet.
      }
    },
    async upgradeHelperForCapture() {
      if (this.helperUpdating) return
      const inventoryStore = useInventoryStore()
      const bridge = inventoryStore.ensureScannerBridge()
      void loadHelperManifest()
      const targetVersion = this.targetHelperVersion
      if (this.isOcrScanRunning) {
        this.helperUpdateError = "屏幕扫描正在进行中，请先停止扫描后再更新助手。"
        return
      }
      if (!bridge.connected || bridge.protocolVersion < 3) {
        window.open(inventoryStore.scanHelperDownloadUrl, "_blank")
        this.helperUpdateMessage = "请运行下载的新版安装器，安装完成后重新连接。"
        return
      }
      clearHelperUpgradeTimers()
      this.setHelperUpdating(true)
      this.helperUpdatePercent = 10
      this.helperUpdateMessage = "正在下载更新…"
      this.helperUpdateError = ""

      // Helper processes commands sequentially per WebSocket session; if OCR
      // preparation (`ensure_scanner`) is still in flight on the shared socket,
      // cancel it and reconnect a clean session so `update_helper` runs immediately.
      if (bridge.ensuringScanner || inventoryStore.scanOcrPreparing) {
        inventoryStore.abortScannerPreparationForHelperUpgrade()
        try {
          const reconnectedHello = await bridge.connect()
          inventoryStore.scanConnected = true
          inventoryStore.scanHelperVersion = String(reconnectedHello?.version ?? bridge.helperVersion ?? "")
          inventoryStore.scanHelperProtocolVersion = Number(reconnectedHello?.protocolVersion ?? bridge.protocolVersion ?? 0)
          this.syncFromBridge()
        } catch (reconnectError) {
          this.setHelperUpdating(false)
          this.helperUpdateError = reconnectError instanceof Error
            ? reconnectError.message
            : "重新连接本机助手失败，请稍后重试或手动下载安装器。"
          return
        }
      }

      const prevProgressHandler = bridge.onHelperUpdateProgress
      const captureProgressHandler = (progress: any = {}) => {
        const percent = Number(progress?.percent)
        if (Number.isFinite(percent)) {
          this.helperUpdatePercent = Math.min(100, Math.max(0, Math.round(percent)))
        }
        if (progress?.message) {
          this.helperUpdateMessage = String(progress.message)
        }
      }
      bridge.onHelperUpdateProgress = captureProgressHandler
      try {
        const result = await bridge.updateHelper()
        if (!result?.restarting) {
          throw new Error(`当前更新清单暂未发布 v${targetVersion}，请稍后再试或手动下载。`)
        }
        this.helperUpdatePercent = 100
        this.helperUpdateMessage = "新版已就绪，正在重启并重新连接…"
        bridge.disconnect()
        this.connected = false
        inventoryStore.scanConnected = false
        this.startHelperUpgradeReconnectPolling()
      } catch (error) {
        this.setHelperUpdating(false)
        this.helperUpdateError = error instanceof Error ? error.message : String(error)
      } finally {
        if (bridge.onHelperUpdateProgress === captureProgressHandler) {
          bridge.onHelperUpdateProgress = prevProgressHandler
        }
      }
    },
    startHelperUpgradeReconnectPolling() {
      clearHelperUpgradeTimers()
      const inventoryStore = useInventoryStore()
      const bridge = inventoryStore.ensureScannerBridge()
      stopHelperUpgradeReconnect = startHelperRestartReconnect(bridge, {
        pollIntervalMs: HELPER_RECONNECT_POLL_INTERVAL_MS,
        timeoutMs: HELPER_RECONNECT_TIMEOUT_MS,
        shouldContinue: () => this.helperUpdating,
        onConnected: (hello, activeBridge) => {
          inventoryStore.scanConnected = true
          inventoryStore.scanHelperVersion = String(hello?.version ?? activeBridge.helperVersion ?? "")
          inventoryStore.scanHelperProtocolVersion = Number(hello?.protocolVersion ?? activeBridge.protocolVersion ?? 0)
          this.syncFromBridge()
        },
        isReady: () => this.supportsPacketCapture,
        onReady: () => {
          stopHelperUpgradeReconnect = null
          this.setHelperUpdating(false)
          this.helperUpdateError = ""
          this.helperUpdateMessage = `Helper 已升级到 ${this.helperVersion}，现在可以开始抓包读取。`
          if (inventoryStore.scanErrorContext === "helper-outdated") {
            inventoryStore.scanStatus = "idle"
            inventoryStore.scanErrorContext = ""
            inventoryStore.scanFailure = null
            inventoryStore.scanHelperUpgradeMode = ""
          }
          this.setStatus("ready")
        },
        onConfirmationError: error => {
          stopHelperUpgradeReconnect = null
          this.setHelperUpdating(false)
          const detail = error instanceof Error ? error.message : String(error)
          this.helperUpdateError = `新版 Helper 更新确认失败：${detail}。旧版助手会自动恢复，请稍后重试或手动下载安装器。`
        },
        onTimeout: () => {
          stopHelperUpgradeReconnect = null
          this.setHelperUpdating(false)
          this.helperUpdateError = "等待新版 Helper 重启超时，请手动启动或下载最新版 Helper 后重试。"
        },
      })
    },
    armGuidanceTimers() {
      clearGuidanceTimer()
      if (this.receivedFirstList) {
        this.guidanceKind = ""
        return
      }
      if (!["waiting_login", "capturing"].includes(this.status)) {
        this.guidanceKind = ""
        return
      }
      if (this.immediateTraffic) {
        // 仅当 immediateTraffic === true 且 3.5s 未见列表才提示退回登录页
        if (this.guidanceKind === "slow_or_unadapted") this.guidanceKind = ""
        guidanceTimer = setTimeout(() => {
          if (
            ["waiting_login", "capturing"].includes(this.status)
            && this.immediateTraffic
            && !this.receivedFirstList
          ) {
            this.guidanceKind = "already_in_town"
          }
        }, IMMEDIATE_TRAFFIC_GUIDANCE_DELAY_MS)
      } else {
        // immediateTraffic === false 超过 15s 未见列表提示版本未适配或网络受阻并引导切 OCR
        if (this.guidanceKind === "already_in_town") this.guidanceKind = ""
        guidanceTimer = setTimeout(() => {
          if (
            ["waiting_login", "capturing"].includes(this.status)
            && !this.immediateTraffic
            && !this.receivedFirstList
          ) {
            this.guidanceKind = "slow_or_unadapted"
          }
        }, NO_TRAFFIC_TIMEOUT_GUIDANCE_DELAY_MS)
      }
    },
    armFallbackTimeoutTimer() {
      clearFallbackTimeoutTimer()
      if (this.mode === "live" || this.receivedFirstList) return
      if (!["starting", "waiting_login", "capturing"].includes(this.status)) return
      fallbackTimeoutTimer = setTimeout(() => {
        if (!["starting", "waiting_login", "capturing"].includes(this.status) || this.receivedFirstList) {
          return
        }
        const currentTaskId = this.taskId
        const inventoryStore = useInventoryStore()
        const bridge = inventoryStore.ensureScannerBridge()
        if (bridge.connected && bridge.supportsPacketCapture && currentTaskId) {
          void bridge.stopCapture(currentTaskId).catch(() => {})
        }
        clearActiveOwnerClaim(currentTaskId)
        this.taskId = ""
        this.listeningStartedAt = 0
        this.applyCaptureFailure({ code: "capture_client_timeout", phase: "capture" }, { phase: "capture" })
      }, CAPTURE_CLIENT_FALLBACK_TIMEOUT_MS)
    },
    async ensureCaptureComponent(forceRepair = false) {
      if (this.isOcrScanBusy) {
        this.applyCaptureFailure({ code: "scanner_busy", phase: "capture" })
        return false
      }
      const connected = await this.connectForCapture({ launchIfMissing: false, syncExistingStatus: false })
      if (!connected) return false
      if (!this.supportsPacketCapture) {
        this.applyCaptureFailure({ code: "capture_unsupported", phase: "helper" })
        return false
      }

      const inventoryStore = useInventoryStore()
      const bridge = inventoryStore.ensureScannerBridge()
      this.bindCaptureEvents()
      this.failure = null
      this.ensureProgressPercent = 10
      this.ensureProgressText = forceRepair ? "正在重新下载并修复抓包组件..." : "正在检查并准备抓包组件..."
      this.statusMessage = this.ensureProgressText
      this.setStatus("ensuring")
      try {
        const ready = await bridge.ensureCapture({ forceRepair })
        this.syncFromBridge()
        const readyCapture = ready?.capture && typeof ready.capture === "object" ? ready.capture : null
        const readyManifestStatus = normalizeManifestStatus(ready?.manifestStatus ?? readyCapture?.manifestStatus)
        const readyManifestMessage = String(ready?.manifestMessage ?? readyCapture?.manifestMessage ?? "").trim()
        this.applyManifestMetadata(readyManifestStatus, readyManifestMessage)

        const supported = ready?.supported !== undefined ? ready.supported : readyCapture?.supported
        if (supported === false) {
          const unsupportedReason = String(ready?.unsupportedReason ?? readyCapture?.unsupportedReason ?? "").trim()
          this.applyCaptureFailure({
            code: "capture_unsupported",
            phase: "prepare",
            message: unsupportedReason || "当前系统不支持原生抓包",
          }, { phase: "prepare" })
          return false
        }

        if (
          ready?.ready === false
          || readyManifestStatus === "updating"
          || readyManifestStatus === "disabled"
        ) {
          this.applyCaptureFailure({
            code: "capture_manifest_updating",
            phase: "prepare",
            message: readyManifestMessage || undefined,
          }, { phase: "prepare" })
          return false
        }

        const engineVersion = String(
          ready?.engineVersion
          ?? ready?.installedVersion
          ?? readyCapture?.engineVersion
          ?? readyCapture?.installedVersion
          ?? "",
        ).trim()
        this.ensureProgressPercent = 100
        this.ensureProgressText = "抓包组件已就绪"
        this.statusMessage = engineVersion
          ? `抓包组件 ${engineVersion} 已就绪`
          : "抓包组件已就绪"
        this.setStatus("ready")
        return true
      } catch (error) {
        this.applyCaptureFailure(error, { phase: "prepare" })
        return false
      }
    },
    async startCapture(options: {
      mode?: PacketCaptureMode
      scope?: PacketCaptureScope
      overwriteMode?: PacketCaptureOverwriteMode
      ownerId?: string
      region?: string
      forceRepair?: boolean
    } = {}) {
      if (this.isOcrScanBusy) {
        this.applyCaptureFailure({ code: "scanner_busy", phase: "capture" })
        return false
      }
      if (this.isActive) {
        return false
      }
      if (options.mode) this.mode = options.mode
      if (options.scope) this.scope = options.scope
      if (options.overwriteMode) this.overwriteMode = options.overwriteMode
      if (options.region) this.region = options.region
      this.syncExternalTabClaim()
      if (this.externalCaptureTaskId) {
        this.applyCaptureFailure({
          code: "capture_busy",
          phase: "capture",
          message: "另一个计算器标签页正在进行抓包任务，请切回该标签页查看进度或取消后再试。",
        })
        return false
      }
      if (this.manifestStatus === "updating" || this.manifestStatus === "disabled") {
        this.applyCaptureFailure({
          code: "capture_manifest_updating",
          phase: "prepare",
          message: this.manifestStatusMessage || undefined,
        }, { phase: "prepare" })
        return false
      }

      const inventoryStore = useInventoryStore()
      const accountStore = useAccountStore()
      const bridge = inventoryStore.ensureScannerBridge()

      const ensured = await this.ensureCaptureComponent(Boolean(options.forceRepair))
      if (!ensured) return false
      if (this.isOcrScanBusy) {
        this.applyCaptureFailure({ code: "scanner_busy", phase: "capture" })
        return false
      }
      if (this.isActive) {
        return false
      }

      // Lock active capture state immediately before async storage reads / account switches
      // so concurrent clicks or OCR scan starts cannot interleave.
      this.clearImportRefreshState()
      this.failure = null
      this.previewError = null
      this.pendingSnapshot = null
      this.pendingReceipt = null
      this.pendingIntegrity = null
      this.lastIntegrity = null
      this.previewPlan = null
      this.liveLastError = ""
      this.lastImportSummary = null
      this.immediateTraffic = false
      this.receivedFirstList = false
      this.guidanceKind = ""
      this.packetCount = 0
      this.lastTaskId = ""
      this.lastPhase = "preparing"
      this.detectedRegion = ""
      this.lastCounts = null
      this.initialEngineDetail = ""
      this.lastEngineDetail = ""
      this.diagnosticTimeline = []
      this.lastElapsedMs = 0
      this.captureStartedAtMs = Date.now()
      this.listeningStartedAt = this.captureStartedAtMs
      this.lastSnapshotSeq = 0
      this.targetOwnerManuallySelected = false
      this.statusMessage = "正在启动抓包，请在弹出的授权窗口中点「是」…"
      this.setStatus("starting")

      // Freeze target account at capture start (switching first if the user explicitly picked another account)
      let freshStore: any = null
      try {
        freshStore = await loadUserDriveDiscStoreFresh()
      } catch (error) {
        this.applyCaptureFailure({
          code: "capture_start_failed",
          phase: "capture",
          message: error instanceof Error ? error.message : String(error),
        }, { phase: "capture" })
        return false
      }
      const currentOwnerId = String(freshStore?.currentOwnerId ?? accountStore.currentOwnerId ?? "default")
      const requestedOwnerId = String(options.ownerId ?? "").trim()
      let ownerId = currentOwnerId
      if (requestedOwnerId && requestedOwnerId !== currentOwnerId) {
        const knownOwners = Array.isArray(freshStore?.owners) && freshStore.owners.length > 0
          ? freshStore.owners
          : accountStore.owners
        const targetExists = knownOwners.some((owner: any) => String(owner?.id ?? "") === requestedOwnerId)
        if (!targetExists) {
          this.applyCaptureFailure({
            code: "TARGET_OWNER_MISSING",
            phase: "capture",
            message: "选定的目标账号不存在或已被删除，请重新选择账号后再试。",
          }, { phase: "capture" })
          return false
        }
        try {
          await accountStore.switchTo(requestedOwnerId)
        } catch (error) {
          this.applyCaptureFailure({
            code: "CURRENT_OWNER_MISMATCH",
            phase: "capture",
            message: error instanceof Error ? error.message : String(error),
          }, { phase: "capture" })
          return false
        }
        ownerId = requestedOwnerId
      }
      const ownerLabel = accountStore.ownerLabelById(ownerId)
        ?? freshStore?.owners?.find((owner: any) => String(owner?.id) === ownerId)?.label
        ?? ownerId

      this.targetOwnerId = ownerId
      this.targetOwnerLabel = String(ownerLabel)

      try {
        const started = await bridge.startCapture({
          mode: this.mode,
          region: this.region,
        })
        this.taskId = String(started?.taskId ?? `capture-${Date.now()}`)
        this.lastTaskId = this.taskId
        this.externalCaptureTaskId = ""
        writeActiveOwnerClaim(this.taskId)
        this.immediateTraffic = Boolean(started?.immediateTraffic)
        const startedPhase = String(started?.phase ?? started?.state ?? "").trim()
        this.lastPhase = startedPhase || "waiting_login"
        const startedAtMs = Date.now()
        this.listeningStartedAt = startedAtMs
        this.captureStartedAtMs = startedAtMs
        const startedRegion = normalizeDetectedRegion(started?.region)
        if (startedRegion) {
          this.detectedRegion = startedRegion
        }
        const startedCounts = normalizeCaptureCounts(started?.counts)
        if (startedCounts) {
          this.lastCounts = startedCounts
        }
        const startedMessage = String(started?.message ?? started?.detail ?? "").trim()
        if (startedMessage) {
          this.initialEngineDetail = startedMessage
          this.lastEngineDetail = startedMessage
        }
        this.recordDiagnosticMilestone({
          phase: this.lastPhase,
          packetCount: this.packetCount,
          immediateTraffic: this.immediateTraffic,
          region: this.detectedRegion,
          detail: startedMessage,
        })
        if (startedPhase === "preparing") {
          this.setStatus("starting")
          this.armFallbackTimeoutTimer()
        } else if (startedPhase === "capturing") {
          this.setStatus("capturing")
          this.armGuidanceTimers()
          this.armFallbackTimeoutTimer()
        } else if (startedPhase === "live") {
          this.setStatus("live")
        } else {
          this.setStatus("waiting_login")
          this.armGuidanceTimers()
          this.armFallbackTimeoutTimer()
        }
        this.statusMessage = hasChineseText(startedMessage)
          ? startedMessage
          : defaultListeningStatusMessage(this.status, this.immediateTraffic, this.packetCount, this.mode)
        return true
      } catch (error) {
        this.applyCaptureFailure(error, { phase: "capture" })
        return false
      }
    },
    async stopCapture() {
      clearGuidanceTimer()
      clearFallbackTimeoutTimer()
      this.guidanceKind = ""
      liveQueue = []
      const currentTaskId = this.taskId
      const inventoryStore = useInventoryStore()
      const bridge = inventoryStore.ensureScannerBridge()
      if (bridge.connected && bridge.supportsPacketCapture && (this.isListening || currentTaskId)) {
        try {
          await bridge.stopCapture(currentTaskId)
        } catch {
          // Ensure local state always resets cleanly even if Helper already stopped the task.
        }
      }
      clearActiveOwnerClaim(currentTaskId)
      this.taskId = ""
      this.immediateTraffic = false
      this.receivedFirstList = false
      this.packetCount = 0
      this.listeningStartedAt = 0
      this.lastPhase = ""
      this.liveLastError = ""
      this.clearImportRefreshState()
      this.statusMessage = bridge.connected ? "已停止抓包，可随时重新开始。" : "已停止抓包。"
      this.setStatus(bridge.connected && this.supportsPacketCapture ? "ready" : "idle")
    },
    handleCaptureStatusEvent(data: any = {}) {
      const eventTaskId = String(data?.taskId ?? "").trim()
      const nextPhase = String(data?.phase ?? data?.state ?? "").trim()
      if (data?.backend) {
        this.lastBackend = String(data.backend).trim()
      }
      if (eventTaskId && isTaskOwnedByAnotherTab(eventTaskId)) {
        if (TERMINAL_CAPTURE_PHASES.has(nextPhase)) {
          if (this.externalCaptureTaskId === eventTaskId) {
            this.externalCaptureTaskId = ""
          }
        } else {
          this.externalCaptureTaskId = eventTaskId
        }
        return
      }
      if (eventTaskId && this.taskId && eventTaskId !== this.taskId) {
        return
      }
      if (!this.isListening) return
      if (this.taskId) {
        writeActiveOwnerClaim(this.taskId)
      }

      const prevStatus = this.status
      let immediateTrafficChanged = false
      if (typeof data?.immediateTraffic === "boolean") {
        immediateTrafficChanged = data.immediateTraffic !== this.immediateTraffic
        this.immediateTraffic = data.immediateTraffic
      }
      const nextPacketCount = Number(data?.packetCount)
      if (Number.isFinite(nextPacketCount) && nextPacketCount >= 0) {
        this.packetCount = Math.floor(nextPacketCount)
      }
      if (eventTaskId) {
        this.lastTaskId = eventTaskId
      }
      const nextRegion = normalizeDetectedRegion(data?.region)
      if (nextRegion) {
        this.detectedRegion = nextRegion
      }
      const nextCounts = normalizeCaptureCounts(data?.counts)
      if (nextCounts) {
        this.lastCounts = nextCounts
      }
      const nextIntegrity = normalizeCaptureIntegrity(data?.integrity)
      if (nextIntegrity) {
        this.lastIntegrity = nextIntegrity
      }

      if (nextPhase) {
        this.lastPhase = nextPhase
      }
      if (nextPhase === "preparing") {
        if (this.status === "starting" || this.status === "waiting_login") {
          this.setStatus("starting")
          clearGuidanceTimer()
          this.guidanceKind = ""
        }
      } else if (nextPhase === "waiting_login") {
        if (this.status !== "waiting_login") {
          this.setStatus("waiting_login")
        }
      } else if (nextPhase === "capturing") {
        if (this.status === "starting" || this.status === "waiting_login") {
          this.setStatus("capturing")
        }
      } else if (nextPhase === "live") {
        this.setStatus("live")
        clearGuidanceTimer()
        clearFallbackTimeoutTimer()
        this.guidanceKind = ""
      }

      const enteredListeningGuidancePhase = !["waiting_login", "capturing"].includes(prevStatus)
        && ["waiting_login", "capturing"].includes(this.status)
      if (immediateTrafficChanged && !this.immediateTraffic && this.guidanceKind === "already_in_town") {
        this.guidanceKind = ""
      }
      if ((immediateTrafficChanged || enteredListeningGuidancePhase) && !this.receivedFirstList) {
        this.armGuidanceTimers()
      }

      const statusText = String(data?.message ?? data?.detail ?? "").trim()
      if (statusText) {
        if (!this.initialEngineDetail) {
          this.initialEngineDetail = statusText
        }
        this.lastEngineDetail = statusText
      }
      this.recordDiagnosticMilestone({
        phase: nextPhase || this.lastPhase || this.status,
        packetCount: this.packetCount,
        immediateTraffic: this.immediateTraffic,
        region: this.detectedRegion,
        detail: statusText,
      })
      if (hasChineseText(statusText)) {
        this.statusMessage = statusText
      } else {
        this.statusMessage = defaultListeningStatusMessage(
          this.status,
          this.immediateTraffic,
          this.packetCount,
          this.mode,
        )
      }
    },
    handleCaptureErrorEvent(error: any = {}) {
      const eventTaskId = String(error?.taskId ?? "").trim()
      if (eventTaskId && isTaskOwnedByAnotherTab(eventTaskId)) {
        if (this.externalCaptureTaskId === eventTaskId) {
          this.externalCaptureTaskId = ""
        }
        return
      }
      if (eventTaskId && this.taskId && eventTaskId !== this.taskId) {
        return
      }
      clearGuidanceTimer()
      clearFallbackTimeoutTimer()
      clearActiveOwnerClaim(this.taskId || eventTaskId)
      if (eventTaskId) {
        this.lastTaskId = eventTaskId
      }
      this.guidanceKind = ""
      this.taskId = ""
      this.applyCaptureFailure(error, { phase: "capture" })
    },
    handleBridgeDisconnect(error: any = {}) {
      clearGuidanceTimer()
      clearFallbackTimeoutTimer()
      this.connected = false
      this.guidanceKind = ""
      if (this.helperUpdating) return
      if (this.isListening || this.status === "ensuring") {
        clearActiveOwnerClaim(this.taskId)
        this.taskId = ""
        this.listeningStartedAt = 0
        this.applyCaptureFailure(error ?? { code: "helper_disconnected", phase: "helper" }, { phase: "helper" })
      } else if (this.status === "ready") {
        this.setStatus("idle")
      }
    },
    recordDiagnosticMilestone(entry: {
      phase: string
      packetCount: number
      immediateTraffic: boolean
      region: string
      detail: string
    }) {
      const nowMs = Date.now()
      const baseMs = this.captureStartedAtMs || this.listeningStartedAt || nowMs
      if (!this.captureStartedAtMs) {
        this.captureStartedAtMs = baseMs
      }
      const cleanPhase = String(entry.phase ?? "").trim() || this.status
      const cleanDetail = String(entry.detail ?? "").trim()
      const cleanRegion = String(entry.region ?? "").trim()
      const detailKind = classifyDiagnosticDetailKind(cleanDetail)
      const kindKey = `${cleanPhase}|${entry.immediateTraffic ? "1" : "0"}|${cleanRegion}|${detailKind}`
      const nextItem: CaptureDiagnosticTimelineEntry = {
        atMs: Math.max(0, nowMs - baseMs),
        phase: cleanPhase,
        packetCount: entry.packetCount,
        immediateTraffic: entry.immediateTraffic,
        region: cleanRegion,
        detail: cleanDetail,
        kindKey,
      }
      const last = this.diagnosticTimeline[this.diagnosticTimeline.length - 1]
      if (last && last.kindKey === kindKey) {
        this.diagnosticTimeline[this.diagnosticTimeline.length - 1] = nextItem
        return
      }
      this.diagnosticTimeline.push(nextItem)
      if (this.diagnosticTimeline.length > MAX_DIAGNOSTIC_TIMELINE_ENTRIES) {
        // Keep the initial entry (often carries PktMon backend/sources summary) plus the newest entries.
        this.diagnosticTimeline = [
          this.diagnosticTimeline[0],
          ...this.diagnosticTimeline.slice(-(MAX_DIAGNOSTIC_TIMELINE_ENTRIES - 1)),
        ]
      }
    },
    applyCaptureFailure(error: unknown, fallback: { phase?: "connect" | "helper" | "prepare" | "capture" | "import"; code?: string } = {}) {
      clearGuidanceTimer()
      clearFallbackTimeoutTimer()
      const startedRef = this.captureStartedAtMs || this.listeningStartedAt
      if (startedRef > 0) {
        this.lastElapsedMs = Math.max(this.lastElapsedMs, Date.now() - startedRef)
      }
      this.guidanceKind = ""
      this.listeningStartedAt = 0
      this.previewError = null
      const normalized = normalizeScannerFailure(error, {
        phase: fallback.phase ?? "capture",
        code: fallback.code,
        helperVersion: this.helperVersion,
      })
      this.failure = normalized
      this.statusMessage = normalized.message
      const errorDetail = typeof normalized.details?.rawMessage === "string" && normalized.details.rawMessage.trim()
        ? normalized.details.rawMessage.trim()
        : normalized.code
      if (this.captureStartedAtMs > 0 || this.diagnosticTimeline.length > 0) {
        this.recordDiagnosticMilestone({
          phase: this.lastPhase || "error",
          packetCount: this.packetCount,
          immediateTraffic: this.immediateTraffic,
          region: this.detectedRegion,
          detail: `${normalized.code}: ${errorDetail}`,
        })
      }
      this.setStatus("error")
      return normalized
    },
    resetCompletedOrFailedState() {
      if (this.isActive || this.status === "preview") return
      if (this.status === "done" || this.status === "error") {
        clearActiveOwnerClaim(this.taskId || this.pendingReceipt?.captureTaskId || "")
        this.taskId = ""
        this.lastTaskId = ""
        this.pendingSnapshot = null
        this.pendingReceipt = null
        this.pendingIntegrity = null
        this.lastIntegrity = null
        this.previewPlan = null
        this.previewError = null
        this.previewRefreshNotice = ""
        this.targetOwnerId = ""
        this.targetOwnerLabel = ""
        this.targetOwnerManuallySelected = false
        this.failure = null
        this.statusMessage = ""
        this.clearImportRefreshState()
        this.detectedRegion = ""
        this.lastCounts = null
        this.initialEngineDetail = ""
        this.lastEngineDetail = ""
        this.diagnosticTimeline = []
        this.captureStartedAtMs = 0
        this.lastElapsedMs = 0
        this.setStatus(this.connected && this.supportsPacketCapture ? "ready" : "idle")
      }
    },
    resetForNewCapture() {
      if (this.isActive) return
      clearActiveOwnerClaim(this.taskId || this.pendingReceipt?.captureTaskId || "")
      this.taskId = ""
      this.lastTaskId = ""
      this.pendingSnapshot = null
      this.pendingReceipt = null
      this.pendingIntegrity = null
      this.lastIntegrity = null
      this.previewPlan = null
      this.previewError = null
      this.previewRefreshNotice = ""
      this.targetOwnerId = ""
      this.targetOwnerLabel = ""
      this.targetOwnerManuallySelected = false
      this.lastImportSummary = null
      this.failure = null
      this.statusMessage = ""
      this.clearImportRefreshState()
      this.detectedRegion = ""
      this.lastCounts = null
      this.initialEngineDetail = ""
      this.lastEngineDetail = ""
      this.diagnosticTimeline = []
      this.captureStartedAtMs = 0
      this.lastElapsedMs = 0
      this.setStatus(this.connected && this.supportsPacketCapture ? "ready" : "idle")
    },
    buildDiagnosticSummary(): string {
      const now = new Date()
      const engineVer = String(
        this.captureState?.engineVersion
        ?? this.captureState?.installedVersion
        ?? "",
      ).trim()
      const supportedGameVer = String(
        this.captureState?.supportedGameVersion
        ?? this.manifestSupportedGameVersion
        ?? "",
      ).trim()
      const windowsBuild = Number(this.captureState?.windowsBuild ?? 0)
      const backend = String(
        this.lastBackend
        || this.captureState?.activeTask?.backend
        || "",
      ).trim()
      const activeOrLastTaskId = String(
        this.taskId
        || this.lastTaskId
        || this.failure?.details?.taskId
        || this.captureState?.activeTask?.taskId
        || "",
      ).trim()
      const detectedRegion = this.detectedRegion
        || normalizeDetectedRegion(this.captureState?.activeTask?.region)
      const elapsedMs = this.listeningStartedAt > 0
        ? Math.max(0, now.getTime() - (this.captureStartedAtMs || this.listeningStartedAt))
        : this.lastElapsedMs
      const counts = this.lastCounts ?? normalizeCaptureCounts(this.captureState?.activeTask?.counts)
      const manifestParts = [`清单状态: ${this.manifestStatus}`]
      if (supportedGameVer) {
        manifestParts.push(`适配游戏: ${supportedGameVer}`)
      }
      const lines = [
        "ZZZ Calculator 抓包诊断信息",
        `时间: ${now.toISOString()} (${formatUtcOffsetLabel(now)})`,
        `助手版本: ${this.helperVersion || "未连接"} (协议 v${this.protocolVersion || 0})`,
        `抓包组件: ${engineVer || "未安装"} (${manifestParts.join(", ")})`,
        ...(Number.isFinite(windowsBuild) && windowsBuild > 0 ? [`系统版本: Windows Build ${windowsBuild}`] : []),
        ...(backend ? [`抓包后端: ${backend}`] : []),
        `当前状态: ${this.status}${this.lastPhase ? ` / ${this.lastPhase}` : ""}`,
        `任务信息: taskId=${activeOrLastTaskId || "无"}, mode=${this.mode}, 请求区服=${this.region || "auto"}, 识别区服=${detectedRegion || "未识别"}${elapsedMs > 0 ? `, 耗时=${(elapsedMs / 1000).toFixed(1)}s` : ""}`,
        `流量状态: immediateTraffic=${this.immediateTraffic ? "是" : "否"}, packetCount=${this.packetCount}`,
      ]
      if (counts) {
        lines.push(`已解析计数: 驱动盘=${counts.driveDiscs}, 音擎=${counts.wEngines}, 角色=${counts.agents}`)
      } else if (activeOrLastTaskId || this.packetCount > 0) {
        lines.push("已解析计数: 驱动盘=0, 音擎=0, 角色=0")
      }
      if (this.externalCaptureTaskId) {
        lines.push(`外部标签页任务: ${this.externalCaptureTaskId}`)
      }
      if (this.initialEngineDetail && this.initialEngineDetail !== this.lastEngineDetail) {
        lines.push(`初始抓包环境: ${this.initialEngineDetail}`)
      }
      if (this.lastEngineDetail) {
        lines.push(`引擎状态详情: ${this.lastEngineDetail}`)
      }
      const diagIntegrity = this.pendingIntegrity ?? this.lastIntegrity
      if (diagIntegrity) {
        lines.push(
          `抓包完整度: complete=${diagIntegrity.complete ? "是" : "否"}, missed=${diagIntegrity.missedPackets ?? 0}, kcpGaps=${diagIntegrity.kcpGapsSkipped ?? 0}, timeout=${diagIntegrity.settledByTimeout ? "是" : "否"}`,
        )
      }
      if (this.failure) {
        lines.push(`错误代码: ${this.failure.code}`)
        if (this.failure.diagnosticId) {
          lines.push(`诊断编号: ${this.failure.diagnosticId}`)
        }
        lines.push(`错误说明: ${this.failure.title} - ${this.failure.message}`)
        const rawMessage = typeof this.failure.details?.rawMessage === "string"
          ? this.failure.details.rawMessage
          : ""
        if (rawMessage) {
          lines.push(`原始详情: ${rawMessage}`)
        }
      }
      if (this.diagnosticTimeline.length > 0) {
        lines.push("状态轨迹:")
        for (const item of this.diagnosticTimeline) {
          const sec = (item.atMs / 1000).toFixed(1)
          const regionTag = item.region ? ` region=${item.region}` : ""
          const detailTag = item.detail ? ` | ${item.detail}` : ""
          lines.push(`  +${sec}s [${item.phase}] pkt=${item.packetCount}${regionTag}${detailTag}`)
        }
      }
      return lines.join("\n")
    },
    async handleCaptureSnapshot(event: any = {}, options: { forcePreview?: boolean } = {}) {
      const eventTaskId = String(event?.captureTaskId ?? event?.taskId ?? this.taskId ?? "").trim()
      if (!options.forcePreview && eventTaskId && isTaskOwnedByAnotherTab(eventTaskId)) {
        if (TERMINAL_CAPTURE_PHASES.has(String(event?.phase ?? "").trim()) && this.externalCaptureTaskId === eventTaskId) {
          this.externalCaptureTaskId = ""
        }
        return
      }
      if (this.taskId && eventTaskId && eventTaskId !== this.taskId) {
        return
      }
      const rawSnapshot = event?.snapshot ?? event?.payload ?? (event?.format === "zzz-calculator-account-snapshot" ? event : null)
      if (!rawSnapshot) {
        clearActiveOwnerClaim(eventTaskId || this.taskId)
        this.taskId = ""
        this.applyCaptureFailure({
          code: "scan_result_invalid",
          phase: "capture",
          message: "抓包返回了空的账号快照数据。",
        }, { phase: "capture" })
        return
      }

      this.receivedFirstList = true
      if (eventTaskId) {
        this.lastTaskId = eventTaskId
      }
      const snapshotRegion = normalizeDetectedRegion(event?.region ?? rawSnapshot?.account?.server)
      if (snapshotRegion) {
        this.detectedRegion = snapshotRegion
      }
      const snapshotCounts = normalizeCaptureCounts(event?.counts) ?? {
        driveDiscs: Array.isArray(rawSnapshot?.driveDiscs) ? rawSnapshot.driveDiscs.length : 0,
        wEngines: Array.isArray(rawSnapshot?.wEngines) ? rawSnapshot.wEngines.length : 0,
        agents: Array.isArray(rawSnapshot?.agents) ? rawSnapshot.agents.length : 0,
      }
      this.lastCounts = snapshotCounts
      if (this.captureStartedAtMs > 0 || this.listeningStartedAt > 0) {
        this.lastElapsedMs = Math.max(this.lastElapsedMs, Date.now() - (this.captureStartedAtMs || this.listeningStartedAt))
      }
      clearGuidanceTimer()
      clearFallbackTimeoutTimer()
      this.guidanceKind = ""
      this.listeningStartedAt = 0

      let normalizedSnapshot: any
      try {
        normalizedSnapshot = ensurePacketCaptureSource(rawSnapshot)
      } catch (error) {
        clearActiveOwnerClaim(eventTaskId || this.taskId)
        this.taskId = ""
        this.applyCaptureFailure(error, { phase: "capture" })
        return
      }

      const rawSeq = event?.snapshotSeq ?? event?.seq
      const snapshotSeq = Number.isInteger(Number(rawSeq)) && Number(rawSeq) >= 0
        ? Number(rawSeq)
        : this.lastSnapshotSeq + 1
      this.lastSnapshotSeq = Math.max(this.lastSnapshotSeq, snapshotSeq)

      const rawSha = String(event?.snapshotSha256 ?? event?.sha256 ?? "").trim().toLowerCase()
      const snapshotSha256 = rawSha || await computeSnapshotSha256(normalizedSnapshot)
      const receipt: PacketCaptureReceiptInput = {
        captureTaskId: eventTaskId || `capture-${Date.now()}`,
        snapshotSeq,
        snapshotSha256,
        exportedAt: normalizedSnapshot.exportedAt ?? null,
      }

      const integrity = normalizeCaptureIntegrity(event?.integrity) ?? this.lastIntegrity
      const entry: PendingCaptureSnapshotEntry = {
        payload: normalizedSnapshot,
        receipt,
        integrity,
        receivedAt: new Date().toISOString(),
      }

      if (this.mode === "live" && this.isListening && !options.forcePreview) {
        this.setStatus("live")
        this.enqueueLiveSnapshot(entry)
        return
      }

      this.pendingSnapshot = normalizedSnapshot
      this.pendingReceipt = receipt
      this.pendingIntegrity = integrity
      this.previewError = null
      this.previewRefreshNotice = ""
      this.taskId = ""
      await this.buildPreviewPlan()
    },
    async recoverDeletedTarget() {
      this.setStatus("preview")
      this.reconcileDeletedTargetOwner(true)
      // Reconcile the selector only after a verified deletion. A failed
      // reload must not discard the snapshot or select a fallback.
      await useAccountStore().load().catch(() => {})
    },
    async buildPreviewPlan() {
      if (!this.targetOwnerId && this.previewError?.code === "TARGET_OWNER_MISSING") return
      if (!this.pendingSnapshot) {
        this.previewPlanning = false
        return
      }
      const generation = ++previewPlanGeneration
      this.previewPlan = null
      this.previewPlanning = true
      const catalogStore = useCatalogStore()
      const accountStore = useAccountStore()
      try {
        if (!catalogStore.catalog) {
          await catalogStore.load()
        }
        if (generation !== previewPlanGeneration || !this.pendingSnapshot) return
        const targetOwnerId = this.targetOwnerId || String(accountStore.currentOwnerId ?? "default")
        const allowRemoveMissing = !isIntegrityIncomplete(this.pendingIntegrity) && this.overwriteMode === "overwrite"
        this.failure = null
        this.previewError = null
        this.previewRefreshNotice = ""
        const plan = await planAccountSnapshotImport({
          input: this.pendingSnapshot,
          catalog: catalogStore.catalog,
          ownerId: targetOwnerId,
          selectedAgentIds: this.scope === "discs_only" ? [] : null,
          includeDriveDiscs: true,
          removeMissing: allowRemoveMissing,
          requireCurrentOwner: false,
          captureReceipt: this.pendingReceipt,
        })
        if (generation !== previewPlanGeneration || !this.pendingSnapshot) return
        this.previewPlan = plan
        this.previewError = null
        this.statusMessage = plan?.idempotentReplay
          ? "这份数据之前已导入过，点击确认不会重复写入。"
          : "数据已读取完成，核对下方内容后点击确认导入。"
        this.setStatus("preview")
      } catch (error) {
        if (generation !== previewPlanGeneration) return
        if (this.pendingSnapshot && (error as any)?.code === "TARGET_OWNER_MISSING") {
          await this.recoverDeletedTarget()
          return
        }
        this.previewPlan = null
        const normalized = normalizeScannerFailure({
          code: (error as any)?.code || "capture_import_failed",
          phase: "import",
          message: error instanceof Error ? error.message : String(error),
        }, { phase: "import", code: "capture_import_failed" })
        if (this.pendingSnapshot) {
          this.previewError = normalized
          this.failure = null
          this.statusMessage = normalized.message
          this.setStatus("preview")
        } else {
          this.applyCaptureFailure(normalized, { phase: "import", code: "capture_import_failed" })
        }
      } finally {
        if (generation === previewPlanGeneration) {
          this.previewPlanning = false
        }
      }
    },
    persistPreferences() {
      savePreferences({
        mode: this.mode,
        scope: this.scope,
        overwriteMode: this.overwriteMode,
      })
    },
    updateMode(mode: PacketCaptureMode) {
      this.mode = mode
      this.persistPreferences()
    },
    async updateScope(scope: PacketCaptureScope) {
      this.scope = scope
      this.persistPreferences()
      if (this.status === "preview" && this.pendingSnapshot) {
        await this.buildPreviewPlan()
      }
    },
    async updateOverwriteMode(overwriteMode: PacketCaptureOverwriteMode) {
      this.overwriteMode = overwriteMode
      this.persistPreferences()
      if (this.status === "preview" && this.pendingSnapshot) {
        await this.buildPreviewPlan()
      }
    },
    async updatePreviewTargetOwner(ownerId: string) {
      const nextOwnerId = String(ownerId ?? "").trim()
      if (!nextOwnerId) return
      const accountStore = useAccountStore()
      const nextLabel = accountStore.ownerLabelById(nextOwnerId) ?? nextOwnerId
      if (this.targetOwnerId === nextOwnerId && this.targetOwnerManuallySelected && this.previewPlan && !this.previewError) {
        this.targetOwnerLabel = nextLabel
        return
      }
      this.targetOwnerId = nextOwnerId
      this.targetOwnerLabel = nextLabel
      this.targetOwnerManuallySelected = true
      if (this.status === "preview" && this.pendingSnapshot) {
        await this.buildPreviewPlan()
      }
    },
    reconcileDeletedTargetOwner(missing = false) {
      if (this.status !== "preview" || !this.targetOwnerId) return
      const accountStore = useAccountStore()
      const owners = accountStore.owners ?? []
      if (!missing && owners.length === 0) return
      const exists = owners.some((owner: any) => String(owner?.id ?? "") === this.targetOwnerId)
      if (exists && !missing) return
      ++previewPlanGeneration
      this.targetOwnerId = ""
      this.targetOwnerLabel = ""
      this.targetOwnerManuallySelected = false
      this.previewPlan = null
      this.previewPlanning = false
      this.previewRefreshNotice = ""
      this.previewError = {
        ...normalizeScannerFailure({ code: "TARGET_OWNER_MISSING", phase: "import" }, { phase: "import" }),
        code: "TARGET_OWNER_MISSING",
        title: "目标账号已删除",
        message: "请重新选择导入账号。",
        remedy: "",
      }
    },
    async confirmPreviewImport() {
      this.reconcileDeletedTargetOwner()
      if (!this.targetOwnerId || !this.previewPlan || this.previewPlanning || this.status !== "preview") return null
      if (this.previewAccountSwitchedBlocked) {
        this.applyCaptureFailure({
          code: "CURRENT_OWNER_MISMATCH",
          phase: "import",
          message: `当前账号已切换，请先切回目标账号「${this.targetOwnerLabel || this.targetOwnerId}」或在上方重新选择导入账号。`,
        }, { phase: "import", code: "capture_import_failed" })
        return null
      }

      let plan = this.previewPlan
      const receipt = this.pendingReceipt
      const wEngineCount = countWEngines(this.pendingSnapshot)
      const accountStore = useAccountStore()
      const needsOwnerSwitch = Boolean(
        this.targetOwnerManuallySelected
        && this.targetOwnerId
        && this.targetOwnerId !== String(accountStore.currentOwnerId ?? ""),
      )
      this.failure = null
      this.previewError = null
      this.previewRefreshNotice = ""
      this.setStatus("importing")
      this.statusMessage = needsOwnerSwitch ? "正在切换目标账号并保存到本地…" : "正在保存到本地账号…"
      const pinia = getActivePinia() as any
      const mountedBuildStore = pinia?._s?.get?.("build") ?? null
      let releaseBuildPause: (() => void) | undefined
      try {
        releaseBuildPause = await mountedBuildStore?.suspendPersistence?.()
        if (needsOwnerSwitch) {
          const targetExists = (accountStore.owners ?? []).length === 0
            || accountStore.owners.some((owner: any) => String(owner?.id ?? "") === this.targetOwnerId)
          if (!targetExists) {
            throw Object.assign(
              new Error("选定的目标账号不存在或已被删除，请重新选择账号后再试。"),
              { code: "TARGET_OWNER_MISSING" },
            )
          }
          await accountStore.switchTo(this.targetOwnerId)
          if (this.pendingSnapshot) {
            const catalogStore = useCatalogStore()
            if (!catalogStore.catalog) {
              await catalogStore.load()
            }
            const allowRemoveMissing = !isIntegrityIncomplete(this.pendingIntegrity) && this.overwriteMode === "overwrite"
            const previousPlan = plan
            plan = await planAccountSnapshotImport({
              input: this.pendingSnapshot,
              // Keep generated provenance stable across this confirmation.
              importId: previousPlan.importId,
              now: previousPlan.importedAt ? new Date(previousPlan.importedAt) : undefined,
              catalog: catalogStore.catalog,
              ownerId: this.targetOwnerId,
              selectedAgentIds: this.scope === "discs_only" ? [] : null,
              includeDriveDiscs: true,
              removeMissing: allowRemoveMissing,
              requireCurrentOwner: true,
              captureReceipt: receipt,
            })
            this.previewPlan = plan
            if (!sameCaptureChanges(previousPlan, plan)) {
              this.previewRefreshNotice = "仓库数据刚发生变化，已重新计算变更，请再次核对后导入。"
              this.statusMessage = this.previewRefreshNotice
              this.setStatus("preview")
              return null
            }
          }
        }
        const committed = await applyAccountSnapshotImportPlan(plan, {
          requireCurrentOwner: true,
          captureReceipt: receipt,
        })
        const committedOwnerId = String(plan?.ownerId || this.targetOwnerId || accountStore.currentOwnerId || "").trim()
        const discSummary = plan.preview?.driveDiscs?.summary ?? { added: 0, updated: 0, skipped: 0, removed: 0 }
        const agentPreviews = Array.isArray(plan.preview?.agents) ? plan.preview.agents : []
        const changedAgentCount = agentPreviews.filter((item: any) => item.hasChanges).length
        const isNoopOrIdempotent = Boolean(committed?.idempotent || committed?.isNoop)
        this.lastImportSummary = {
          added: isNoopOrIdempotent ? 0 : Number(discSummary.added ?? 0),
          updated: isNoopOrIdempotent ? 0 : Number(discSummary.updated ?? 0),
          skipped: Number(discSummary.skipped ?? 0),
          removed: isNoopOrIdempotent ? 0 : Number(discSummary.removed ?? 0),
          agentCount: agentPreviews.length,
          changedAgentCount: isNoopOrIdempotent ? 0 : changedAgentCount,
          wEngineCount,
          idempotent: Boolean(committed?.idempotent),
          isNoop: Boolean(committed?.isNoop),
          importedAt: new Date().toISOString(),
        }
        this.lastConsumedSnapshotKey = snapshotConsumptionKey(receipt)
        clearActiveOwnerClaim(receipt?.captureTaskId ?? "")
        this.previewPlan = null
        this.previewError = null
        this.pendingSnapshot = null
        this.pendingReceipt = null
        this.pendingIntegrity = null
        this.targetOwnerManuallySelected = false

        releaseBuildPause?.()
        releaseBuildPause = undefined
        if (!isNoopOrIdempotent) {
          broadcastAppDataSync("import-committed", { ownerId: committedOwnerId || undefined })
        }
        const committedTaskId = String(receipt?.captureTaskId ?? this.taskId ?? this.lastTaskId ?? "").trim()
        const refreshed = await this.refreshStoresAfterCommit(committedOwnerId, committedTaskId)
        this.statusMessage = refreshed === "failed" ? "抓包已导入，但页面刷新失败。"
          : refreshed === "switched" ? "账号已切换。"
          : committed?.idempotent
          ? "该结果已导入过，未重复写入。"
          : committed?.isNoop
            ? "当前账号数据已是最新，无需更改。"
            : `导入完成：新增 ${discSummary.added ?? 0}、更新 ${discSummary.updated ?? 0}、移除 ${discSummary.removed ?? 0}`
        if (refreshed === "loaded") this.lastImportCompletedSeq += 1
        this.setStatus("done")
        return committed
      } catch (error) {
        const owners = accountStore.owners ?? []
        const missing = (error as any)?.code === "TARGET_OWNER_MISSING"
          || (owners.length && !owners.some((owner: any) => owner.id === plan.ownerId))
        if (this.pendingSnapshot && missing) {
          await this.recoverDeletedTarget()
          return null
        }
        this.applyCaptureFailure({
          code: (error as any)?.code || "capture_import_failed",
          phase: "import",
          message: error instanceof Error ? error.message : String(error),
        }, { phase: "import", code: "capture_import_failed" })
        return null
      } finally {
        releaseBuildPause?.()
      }
    },
    discardPreview() {
      previewPlanGeneration += 1
      this.previewPlanning = false
      this.lastConsumedSnapshotKey = snapshotConsumptionKey(this.pendingReceipt)
      clearActiveOwnerClaim(this.pendingReceipt?.captureTaskId ?? "")
      this.previewPlan = null
      this.previewError = null
      this.previewRefreshNotice = ""
      this.pendingSnapshot = null
      this.pendingReceipt = null
      this.pendingIntegrity = null
      this.targetOwnerId = ""
      this.targetOwnerLabel = ""
      this.targetOwnerManuallySelected = false
      this.failure = null
      this.clearImportRefreshState()
      this.statusMessage = "已取消本次导入。"
      this.setStatus(this.connected && this.supportsPacketCapture ? "ready" : "idle")
    },
    enqueueLiveSnapshot(entry: PendingCaptureSnapshotEntry) {
      liveQueue.push(entry)
      if (!liveQueueRunning) {
        void this.drainLiveQueue()
      }
    },
    async drainLiveQueue() {
      if (liveQueueRunning) return
      liveQueueRunning = true
      try {
        while (liveQueue.length > 0 && this.status === "live") {
          const next = liveQueue.shift()!
          await this.processLiveSnapshotEntry(next)
        }
      } finally {
        liveQueueRunning = false
      }
    },
    async processLiveSnapshotEntry(entry: PendingCaptureSnapshotEntry) {
      if (this.accountSwitchedAway) {
        this.liveLastError = `当前账号已切换，实时同步已暂停写入目标账号「${this.targetOwnerLabel || this.targetOwnerId}」。请切回原账号或停止实时同步。`
        return
      }
      const owner = this.targetOwnerId
      const task = this.taskId
      const { unchanged, stop } = trackOwner(useAccountStore())
      const current = () => unchanged() && this.taskId === task && this.targetOwnerId === owner && !this.accountSwitchedAway
      const catalogStore = useCatalogStore()
      try {
        if (!catalogStore.catalog) await catalogStore.load()
        if (!current()) return
        const allowLiveRemoveMissing = !isIntegrityIncomplete(entry.integrity) && this.overwriteMode === "overwrite"
        const plan = await planAccountSnapshotImport({
          input: entry.payload,
          catalog: catalogStore.catalog,
          ownerId: this.targetOwnerId,
          selectedAgentIds: this.scope === "discs_only" ? [] : null,
          includeDriveDiscs: true,
          removeMissing: allowLiveRemoveMissing,
          requireCurrentOwner: true,
          captureReceipt: entry.receipt,
        })
        if (!current()) return
        const committed = await applyAccountSnapshotImportPlan(plan, {
          requireCurrentOwner: true,
          captureReceipt: entry.receipt,
        })
        if (!committed?.isNoop && !committed?.idempotent) {
          broadcastAppDataSync("import-committed", { ownerId: owner || undefined })
        }
        if (!current()) return
        const discSummary = plan.preview?.driveDiscs?.summary ?? { added: 0, updated: 0, skipped: 0, removed: 0 }
        const agentPreviews = Array.isArray(plan.preview?.agents) ? plan.preview.agents : []
        this.liveLastError = ""
        this.liveSyncCount += 1
        this.lastSyncedAt = entry.receivedAt
        this.lastImportSummary = {
          added: Number(discSummary.added ?? 0),
          updated: Number(discSummary.updated ?? 0),
          skipped: Number(discSummary.skipped ?? 0),
          removed: Number(discSummary.removed ?? 0),
          agentCount: agentPreviews.length,
          changedAgentCount: agentPreviews.filter((item: any) => item.hasChanges).length,
          wEngineCount: countWEngines(entry.payload),
          idempotent: Boolean(committed?.idempotent),
          isNoop: Boolean(committed?.isNoop),
          importedAt: entry.receivedAt,
        }
        if (!committed?.isNoop) {
          await this.refreshStoresAfterCommit(this.targetOwnerId, String(entry.receipt?.captureTaskId ?? this.taskId ?? "").trim())
        }
      } catch (error) {
        if (current()) this.liveLastError = error instanceof Error ? error.message : String(error)
      } finally {
        stop()
      }
    },
    clearImportRefreshState() {
      this.refreshRequestSeq += 1
      this.refreshOwner = ""
      this.refreshTaskId = ""
      this.refreshCommitSeq = 0
      this.refreshingImport = false
    },
    async refreshStoresAfterCommit(
      owner: string,
      taskId?: string,
      commitSeq?: number,
    ): Promise<"loaded" | "switched" | "failed"> {
      const resolvedTaskId = String(taskId ?? (this.refreshTaskId || this.taskId || this.lastTaskId || "")).trim()
      const expectedCommitSeq = commitSeq ?? (this.refreshCommitSeq + 1)
      if (commitSeq === undefined) {
        this.refreshCommitSeq = expectedCommitSeq
      }
      const request = ++this.refreshRequestSeq
      const accounts = useAccountStore()
      const { unchanged, stop } = trackOwner(accounts)
      const latest = () => request === this.refreshRequestSeq && expectedCommitSeq === this.refreshCommitSeq
      const current = () => latest() && unchanged()
      this.refreshingImport = true
      const catalog = useCatalogStore()
      const inventory = useInventoryStore()
      try {
        const { useBuildStore } = await import("@/stores/build")
        if (!current()) return "switched"
        const build = useBuildStore()
        const result = await refreshCommittedImport(owner, inventory, accounts, catalog, () => {
          build.initialize(catalog.catalog, catalog.meta, { preserveSavedSelection: true, resumePending: true, ownerId: owner })
          if (current()) accounts.notifyExternalReload?.()
        }, current)
        if (!current()) return "switched"
        this.refreshOwner = result === "failed" ? owner : ""
        this.refreshTaskId = result === "failed" ? resolvedTaskId : ""
        return result
      } catch {
        if (!current() || owner !== accounts.currentOwnerId) return "switched"
        this.refreshOwner = owner
        this.refreshTaskId = resolvedTaskId
        return "failed"
      } finally {
        stop()
        if (latest()) this.refreshingImport = false
      }
    },
    async retryImportRefresh(): Promise<"loaded" | "switched" | "failed"> {
      if (this.refreshingImport || !this.refreshOwner) return "switched"
      const owner = this.refreshOwner
      const taskId = this.refreshTaskId
      const commitSeq = this.refreshCommitSeq
      const expectedRequest = this.refreshRequestSeq + 1
      const result = await this.refreshStoresAfterCommit(owner, taskId, commitSeq)
      if (expectedRequest !== this.refreshRequestSeq || commitSeq !== this.refreshCommitSeq) return "switched"
      if (result === "loaded") {
        // Never wipe `liveLastError` here: a later live snapshot may have failed to write
        // while the user is retrying readback for an earlier committed snapshot.
        if (this.status === "done") {
          this.statusMessage = "页面已重新加载。"
        }
        this.lastImportCompletedSeq += 1
      }
      return result
    },
    resetForTest() {
      this.refreshRequestSeq += 1
      clearGuidanceTimer()
      clearFallbackTimeoutTimer()
      clearHelperUpgradeTimers()
      clearCaptureHelperConnectTimers()
      liveQueue = []
      liveQueueRunning = false
      clearSavedPreferences()
      try {
        if (typeof localStorage !== "undefined") {
          localStorage.removeItem(PACKET_CAPTURE_ACTIVE_OWNER_STORAGE_KEY)
        }
      } catch {
        // Ignore storage errors in test cleanup.
      }
      const inventoryStore = useInventoryStore()
      const bridge = inventoryStore.ensureScannerBridge()
      setPacketCaptureActiveForBridge(bridge, false)
      setHelperUpdateActiveForBridge(bridge, false)
      this.$reset()
      this.isWindowsPlatform = detectWindowsPlatform()
    },
  },
})
