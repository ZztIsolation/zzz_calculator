import type { FrozenInventoryPlan } from "@runtime/drive-disc-import-transaction"
import {
  driveDiscDisplayId,
  driveDiscSourceDescriptors,
} from "@/utils/driveDiscProvenance"
import { driveDiscAdditionalRolls, driveDiscSubStatRollCount } from "@/utils/driveDiscSubstats"
import { defineStore, getActivePinia } from "pinia"
import { accountSelectionNeedsRepair, isAccountSwitchInFlight, readExplicitCurrentAccountId } from "@runtime/selection-storage.js"
import { refreshCommittedImport, trackOwner } from "@/utils/importRefresh"
import { useAccountStore } from "@/stores/account"
import { useCatalogStore } from "@/stores/catalog"
import { broadcastAppDataSync } from "@runtime/cross-tab-sync"
import { labelOf } from "@/utils/format"
import {
  clearUserDriveDiscStore,
  deleteDriveDiscLoadout,
  deleteUserDriveDisc,
  exportCurrentUserDriveDiscs,
  loadCurrentUserDriveDiscStoreFresh,
  currentInventoryWriteRevision,
  loadUserDriveDiscStore,
  loadUserDriveDiscStoreFresh,
  planScannerExportImport,
  resetDriveDiscRestrictions,
  setDriveDiscExclusions,
  setDriveDiscReservations,
  upsertDriveDiscLoadout,
  upsertUserDriveDisc,
} from "@runtime/local-store.js"
import {
  commitDriveDiscImportPlan,
  freezeDriveDiscInventoryImportPlan,
} from "@runtime/drive-disc-import-transaction"
import { toCalculatorDriveDisc } from "@core/drive-disc-core.js"
import {
  driveDiscUsageStateForAgent,
  hasUnknownDriveDiscStat,
  normalizeScannerExport,
  resolveDriveDiscDisplaySetName,
} from "@core/inventory-model.js"
import { analyzeDriveDiscStatDiffs, analyzeDriveDiscStatGains, analyzeDriveDiscSubstats } from "@core/driveDiscAnalysis-core.js"
import statRules from "../../../data/stat_rules.json"
import { ScannerBridge } from "@runtime/scanner-bridge.js"
import { isHelperUpdateActiveForBridge, isPacketCaptureActiveForBridge } from "@runtime/game-import-coordination"
import { loadScannerPreferences, saveScannerPreferences, type ScannerPreferences } from "@runtime/scanner-preferences"
import {
  isScannerStartupRecovery,
  normalizeScannerFailure,
  type ScannerFailure,
  type ScannerFailurePhase,
} from "@runtime/scanner-errors"
import {
  getHelperDownloadUrl,
  getHelperMirrorDownloadUrl,
  getLatestHelperVersion,
  loadHelperManifest,
  OCR_MIN_HELPER_VERSION,
  releaseVersionAtLeast,
} from "@runtime/helper-manifest"
import { confirmPendingHelperUpdateOnBridge } from "@runtime/helper-update-session"
import { markHelperEverConnected } from "@runtime/scanner-storage-cache"
import {
  createScanTelemetrySession,
  finishScanTelemetryEvent,
  scanTelemetryBrowserContext,
  scanTelemetryVersions,
  startedScanTelemetryEvent,
  type ActiveScanTelemetrySession,
} from "@runtime/scan-telemetry"

const HELPER_POLL_INTERVAL_MS = 3000
const HELPER_LAUNCH_TIMEOUT_MS = 60_000
export const REQUIRED_HELPER_VERSION = OCR_MIN_HELPER_VERSION
const SCAN_CLIENTS = {
  local: {
    processName: "ZenlessZoneZero",
    visualProfileClient: "local",
  },
  cloud: {
    processName: "Zenless Zone Zero Cloud",
    visualProfileClient: "cloud",
  },
} as const

type ScanStatus = "idle" | "connecting" | "waiting-helper" | "preparing" | "downloading" | "ready" | "scanning" | "stopping" | "review" | "complete" | "warning" | "error"
type ScanClient = keyof typeof SCAN_CLIENTS
type ScanPhase = "a" | "b" | "c" | "d"
type ScanErrorContext = "" | "prepare" | "scan" | "helper-missing" | "helper-outdated" | "helper-rejected" | "browser-permission" | "browser-websocket" | "game-not-found"
type ScanErrorVariant = "helper-missing" | "helper-outdated" | "helper-rejected" | "browser-permission" | "browser-websocket" | "prepare-failed" | "scan-failed" | "game-not-found" | "diagnostic-failure"
type ScanHelperUpgradeMode = "" | "legacy-manual" | "manual-download" | "self-updating" | "awaiting-restart" | "confirming" | "self-update-failed"

type ScanRequestSnapshot = Readonly<ScannerPreferences & { ownerId: string; removeMissing: boolean }>

function invalidatesAdminRequest(code: string) {
  return code.startsWith("child_") || [
    "elevation_required", "uac_cancelled", "helper_disconnected", "helper_outdated",
    "helper_update_failed", "helper_update_confirmation_failed", "scanner_process_exited",
    "scanner_transport_failed", "scanner_prepare_timeout", "scanner_prepare_stalled",
  ].includes(code)
}

export interface DriveDiscLoadoutSaveOptions {
  ownerId?: string
  reserveDiscs?: boolean
  allowTransfer?: boolean
  waitTimeoutMs?: number
  lockTimeoutMs?: number
  storageTimeoutMs?: number
  purpose?: string
  signal?: AbortSignal
}

const GAME_NOT_FOUND_PATTERNS = [
  /未找到/,
  /找不到.*(进程|窗口|游戏)/,
  /process.*not.*found/i,
  /window.*not.*found/i,
  /ZenlessZoneZero/,
]

function detectGameNotFound(message: string) {
  return GAME_NOT_FOUND_PATTERNS.some(pattern => pattern.test(message))
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value ?? null))
}

function asSlot(slot: unknown) {
  const number = Number(slot)
  return number >= 1 && number <= 6 ? String(number) : ""
}

function discId() {
  return `disc-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`
}

function loadoutId() {
  return `loadout-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`
}

function exportFileSegment(value: unknown) {
  const cleaned = String(value ?? "")
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/g, "")
    .slice(0, 80)
  if (!cleaned) return "account"
  return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i.test(cleaned)
    ? `account-${cleaned}`
    : cleaned
}

function localDateStamp(date: Date) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, "0")
  const day = String(date.getDate()).padStart(2, "0")
  return `${year}-${month}-${day}`
}

function normalizeDiscDraft(input: any = {}, fallback: any = {}) {
  const partition = Number(input.partition ?? fallback.partition ?? 1)
  const mainStat = input.mainStat ?? fallback.mainStat ?? { stat: "hpFlat", value: 2200 }
  return {
    ...(fallback ?? {}),
    ...(input ?? {}),
    id: String(input.id ?? fallback.id ?? discId()),
    setId: String(input.setId ?? fallback.setId ?? "woodpecker_electro"),
    setName: input.setName ?? fallback.setName ?? "",
    partition: Math.max(1, Math.min(6, Number.isFinite(partition) ? partition : 1)),
    rarity: String(input.rarity ?? fallback.rarity ?? "S"),
    level: Math.max(0, Math.min(15, Number(input.level ?? fallback.level ?? 15))),
    maxLevel: Math.max(0, Math.min(15, Number(input.maxLevel ?? fallback.maxLevel ?? 15))),
    mainStat: {
      stat: String(mainStat.stat ?? "hpFlat"),
      value: Number(mainStat.value ?? 0),
      label: mainStat.label,
    },
    subStats: Array.isArray(input.subStats ?? fallback.subStats)
      ? clone(input.subStats ?? fallback.subStats).filter((item: any) => item?.stat)
      : [],
    equippedBy: String(input.equippedBy ?? fallback.equippedBy ?? ""),
    locked: Boolean(input.locked ?? fallback.locked ?? false),
  }
}

function normalizeLoadoutDraft(input: any = {}, fallback: any = {}) {
  const driveDiscIdsBySlot = Object.fromEntries(
    Object.entries(input.driveDiscIdsBySlot ?? input.idsBySlot ?? fallback.driveDiscIdsBySlot ?? {})
      .map(([slot, id]) => [asSlot(slot), String(id ?? "")])
      .filter(([slot, id]) => slot && id),
  )
  return {
    ...(fallback ?? {}),
    ...(input ?? {}),
    id: String(input.id ?? fallback.id ?? loadoutId()),
    name: String(input.name ?? fallback.name ?? "未命名套装"),
    agentId: String(input.agentId ?? fallback.agentId ?? ""),
    driveDiscIdsBySlot,
    source: input.source ?? fallback.source ?? { type: "manual" },
    score: Number.isFinite(Number(input.score)) ? Number(input.score) : fallback.score ?? null,
  }
}

let scanner: ScannerBridge | null = null
let scanPollTimer: ReturnType<typeof setInterval> | null = null
let helperLaunchTimer: ReturnType<typeof setTimeout> | null = null
let activeScanTelemetry: ActiveScanTelemetrySession | null = null
let lastFailureTelemetryKey = ""
let lastFailureTelemetryAt = 0

function currentScannerVersions(activeScanner: ScannerBridge | null, helperVersion = "", helperProtocolVersion = 0, payload: any = {}) {
  return scanTelemetryVersions({
    helperVersion,
    helperProtocolVersion,
    scannerVersion: activeScanner?.scannerVersion,
    scannerPackageId: activeScanner?.scannerInfo?.packageId,
    scannerPackageMode: activeScanner?.scannerInfo?.packageMode,
    scanner: payload?.scanner,
  })
}

function finishActiveScanTelemetry(eventType: "completed" | "failed" | "cancelled" | "import_failed", input: any = {}) {
  const session = activeScanTelemetry
  activeScanTelemetry = null
  void finishScanTelemetryEvent(session, eventType, input)
}

function numericProgressValue(value: unknown) {
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

function formatByteCount(bytes: unknown) {
  const number = Number(bytes)
  if (!Number.isFinite(number) || number < 0) {
    return ""
  }
  const units = ["B", "KB", "MB", "GB"]
  let value = number
  let unitIndex = 0
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024
    unitIndex += 1
  }
  const digits = unitIndex === 0 ? 0 : value >= 100 ? 1 : 2
  return `${value.toFixed(digits)} ${units[unitIndex]}`
}

function launcherProgressDisplay(data: any = {}) {
  const downloaded = numericProgressValue(data.bytesDownloaded)
  const total = numericProgressValue(data.totalBytes)
  const speed = numericProgressValue(data.bytesPerSecond)
  const rawPercent = numericProgressValue(data.percent)
  const percent = rawPercent !== null
    ? rawPercent
    : downloaded !== null && total !== null && total > 0
      ? (downloaded / total) * 100
      : null
  const parts: string[] = []
  if (downloaded !== null && total !== null && total > 0) {
    parts.push(`${formatByteCount(downloaded)} / ${formatByteCount(total)}`)
  } else if (downloaded !== null) {
    parts.push(`已下载 ${formatByteCount(downloaded)}`)
  }
  if (percent !== null) {
    parts.push(`${percent.toFixed(1)}%`)
  }
  if (speed !== null && speed > 0) {
    parts.push(`${formatByteCount(speed)}/s`)
  }
  if (Number(data.attempt) > 1 && Number(data.maxAttempts) > 1) {
    parts.push(`第 ${data.attempt}/${data.maxAttempts} 次尝试`)
  }
  const message = data.message || "正在下载 OCR 扫描器..."
  return {
    percent,
    text: parts.length ? `${message} ${parts.join("，")}` : `${message} 首次准备可能需要几分钟...`,
  }
}

export function helperVersionAtLeast(actual = "", required = REQUIRED_HELPER_VERSION) {
  return releaseVersionAtLeast(actual, required)
}

const inventoryReads = new WeakMap<object, InventoryReadState>()

class InventoryReadState {
  private generation = 0
  private revision = -1
  private cached: unknown
  ownerId = ""

  invalidate() {
    this.generation++
    this.cached = undefined
    this.revision = -1
  }

  begin() {
    this.invalidate()
    return { generation: this.generation, revision: currentInventoryWriteRevision() }
  }

  current(request: { generation: number }) {
    return request.generation === this.generation
  }

  accept(request: { generation: number; revision: number }, store: any) {
    if (!this.current(request)) return
    if (store?.currentOwnerId) this.ownerId = store.currentOwnerId
    if (request.revision === currentInventoryWriteRevision()) {
      this.revision = request.revision
      this.cached = store
    }
  }

  reusable(store: any, ownerId: string | null) {
    return this.cached === store && this.revision === currentInventoryWriteRevision()
      && store?.currentOwnerId === ownerId
  }
}

function inventoryReadState(instance: object) {
  let state = inventoryReads.get(instance)
  if (!state) {
    state = new InventoryReadState()
    inventoryReads.set(instance, state)
  }
  return state
}

// 跨页切号可能因未保存的配装而暂缓。库存不能自行改用另一账号。
function matchesPageOwner(ownerId: string | undefined, expected?: string | null) {
  const pageOwner = useAccountStore().currentOwnerId
  return (!pageOwner || pageOwner === ownerId) && (!expected || expected === ownerId)
}

function inventoryOwner(store: { currentOwnerId?: string } | null, expected?: string | null) {
  const ownerId = store?.currentOwnerId ?? useAccountStore().currentOwnerId ?? undefined
  if (!matchesPageOwner(ownerId, expected)) throw new Error("账号已变化，请重新加载最新数据。")
  return ownerId
}

function acceptInventoryWrite(view: { store: any }, result: any) {
  if (matchesPageOwner(result.currentOwnerId, view.store?.currentOwnerId)) view.store = result
}

// The scanner can report a successful terminal even when it stopped at maxItems.
function reachedScanLimit(request: ScanRequestSnapshot | null, raw: any, count: number) {
  const limit = request?.maxItems ?? 0
  return limit > 0 && [count, raw?.queued, raw?.completed, raw?.itemCount].some(value => Number(value) >= limit)
}

// 1.0.54 introduced explicit coverage. Keep legacy unversioned payloads,
// but never downgrade a known modern or malformed version to the old rules.
function requiresScanCoverage(raw: any) {
  if ("inventoryComplete" in raw || "eligibleForRemoveMissing" in raw) return true
  const versions = [raw.scanner?.appVersion, raw.scanner?.version,
    ...(Array.isArray(raw.scanVersions) ? raw.scanVersions : [])]
  return versions.some(version => {
    if (version === undefined) return false
    const numeric = /^v?(\d+\.\d+\.\d+)(?:[-+.].*)?$/i.exec(String(version).trim())
    return !numeric || releaseVersionAtLeast(numeric[1], "1.0.54")
  })
}

function incompleteScanResult(raw: any, code: string, count: number) {
  if (code && code !== "scan_complete") return true
  if (!raw) return false
  if (raw.visited !== undefined && (!Number.isSafeInteger(raw.visited) || raw.visited < count)) return true
  if (raw.partial || raw.streamIncomplete || Number(raw.failed) > 0
    || raw.taskComplete === false || raw.traversalComplete === false
    || (raw.status != null && raw.status !== "completed")) return true
  if ([raw.itemCount, raw.completed, raw.queued].some(n => n != null && Number(n) !== count)) return true
  if (requiresScanCoverage(raw)) {
    return raw.inventoryComplete !== true || (count > 0 && raw.eligibleForRemoveMissing !== true)
      || raw.taskComplete !== true || raw.traversalComplete !== true || raw.partial !== false
      || raw.failed !== 0 || raw.itemCount !== count || raw.completed !== count || raw.queued !== count
  }
  return false
}

// Live scans request S discs only. The manual importer tolerates missing
// fields, so validate the wire record before it can become a replacement.
function validScanStat(stat: any) {
  if (!stat || typeof stat !== "object" || Array.isArray(stat)) return false
  const keys = Object.keys(stat)
  if (keys.length !== 1 || !keys[0].trim()) return false
  const value = stat[keys[0]]
  return typeof value === "number" ? Number.isSafeInteger(value) && value > 0
    : typeof value === "string" && /^\d+(?:\.\d+)?%$/.test(value) && Number.isFinite(parseFloat(value)) && parseFloat(value) > 0
}

function validScanShape(item: any) {
  return item?.品质 === "S" && typeof item.名称 === "string" && !!item.名称.trim()
    && Number.isSafeInteger(item.序号) && item.序号 > 0
    && Number.isInteger(item.槽位) && item.槽位 >= 1 && item.槽位 <= 6
    && item.最大等级 === 15 && Number.isInteger(item.等级) && item.等级 >= 0 && item.等级 <= 15
    && validScanStat(item.主属性) && Array.isArray(item.副属性)
    && item.副属性.length >= 3 && item.副属性.length <= 4 && item.副属性.every(validScanStat)
}

function validScanDisc(item: any) {
  if (!validScanShape(item)) return false
  const [normalized] = normalizeScannerExport([item]).driveDiscs
  const { mainStat, subStats } = normalized
  const { mainStatPools, subStatPool, sRankMaxMainStat } = statRules.driveDisc
  const pool = mainStatPools[String(item.槽位) as keyof typeof mainStatPools]
  if (hasUnknownDriveDiscStat(normalized) || !pool.includes(mainStat.stat)) return false
  const max = sRankMaxMainStat[mainStat.stat as keyof typeof sRankMaxMainStat]
  // S main stats start at 25% of the final value and gain 5% per level.
  // Scanner exports integer flat values and percentages with one decimal.
  const scale = mainStat.mode === "flat" ? 1 : 10
  const expected = Math.round(max * (5 + item.等级) * scale / 20) / scale
  if (mainStat.value !== expected) return false
  if (subStats.some(stat => driveDiscSubStatRollCount(stat.stat, stat.value, { statRules }) === null)) return false
  const keys = subStats.map(stat => stat.stat)
  if (new Set(keys).size !== keys.length || !keys.every(key => subStatPool.includes(key))) return false
  return [mainStat, ...subStats].every(({ stat, mode }) =>
    mode === (stat.endsWith("Flat") || stat === "anomalyProficiency" ? "flat" : "pct"))
}

// Only the confirmed request captured before scanning can authorize deletion.
// A retained session may narrow that authorization, never expand it.
export function scanImportOptions(session: any, retry = false, forcePartial = false) {
  const request = session?.request
  const ownerId = String(request?.ownerId ?? "").trim()
  if (!ownerId || ownerId !== session.ownerId) throw new Error("扫描账号不一致，请重新扫描。")
  const count = session.payload?.length ?? 0
  const partial = forcePartial || session.partial !== false || reachedScanLimit(request, session.raw, count)
    || incompleteScanResult(session.raw, session.terminalCode || session.raw?.terminationCode, count)
    || !Array.isArray(session.payload) || !session.payload.every((disc: any, i: number) =>
      validScanDisc(disc) && disc.序号 === i + 1)
  const removeMissing = count > 0 && !partial && request.removeMissing === true && session.requestedRemoveMissing === true
  return {
    ownerId, removeMissing, partial,
    sourcePath: partial ? "webapp-scan-partial" : retry ? "webapp-scan-retry" : "webapp-scan",
    rarities: removeMissing ? ["S"] : null,
  }
}

export const useInventoryStore = defineStore("inventory", {
  state: () => ({
    store: null as any,
    loading: false,
    error: "",
    slotFilter: 0,
    setFilterIds: [] as string[],
    mainStatFilter: "",
    subStatFilterKeys: [] as string[],
    subStatFilterMode: "all" as "all" | "any",
    subStatMinRolls: 0,
    sortBy: "default" as "default" | "level_desc" | "level_asc" | "rolls_desc" | "set",
    reservationFilter: "",
    restrictionStatusFilter: "",
    restrictionAgentFilter: "",
    search: "",
    importPreview: null as any,
    importPlan: null as FrozenInventoryPlan | null,
    importRequest: 0,
    manualResolving: false,
    importDraft: null as any,
    importResolutions: {} as Record<string, any>,
    importApplying: false,
    scanResolving: false,
    importSummary: null as any,
    importRefreshOwner: "",
    importTransactionId: "",
    importRefreshBusy: false,
    scanStatus: "idle" as ScanStatus,
    scanMessage: "",
    scanProgress: null as any,
    scanProgressText: "",
    scanProgressPercent: null as number | null,
    scanClient: "local" as ScanClient,
    scanConnected: false,
    scanPolling: false,
    scanRarityS: true,
    scanRarityA: false,
    scanMaxItems: 0,
    scanStopAtNonLevel15: true,
    scanRemoveMissing: false,
    scanRunAsAdmin: false,
    scanPreferencesLoaded: false,
    scanPreferencesWarning: "",
    scanAccountWarning: "",
    scanConfigAvailable: false,
    scanStartPending: false,
    scanFinalizing: false,
    scanActionNonce: 0,
    scanAdminRequestCompleted: false,
    scanAdminRequestEpoch: null as number | null,
    scanRequiresElevation: false,
    scanDeleteConfirmation: null as ScanRequestSnapshot | null,
    scanActiveRequest: null as ScanRequestSnapshot | null,
    scanSession: null as any,
    scanRunNonce: 0,
    scanTerminalHandledNonce: -1,
    scanErrorContext: "" as ScanErrorContext,
    scanHelperVersion: "" as string,
    scanHelperProtocolVersion: 0,
    scanScannerVersion: "" as string,
    scanHelperUpgradeMode: "" as ScanHelperUpgradeMode,
    scanHelperUpdateStartedAt: 0,
    scanFailure: null as ScannerFailure | null,
    scanDiagnostics: null as any,
    scanLastHeartbeatAt: 0,
    scanLastProgressAt: 0,
  }),
  getters: {
    hasPendingImportRefresh: state => {
      const owner = useAccountStore().currentOwnerId ?? state.store?.currentOwnerId
      return Boolean(state.importRefreshOwner && (!owner || state.importRefreshOwner === owner))
    },
    importResolving: state => state.manualResolving || state.scanResolving,
    driveDiscs: state => state.store?.driveDiscs ?? [],
    loadouts: state => state.store?.driveDiscLoadouts ?? [],
    loadoutsForAgent: state => (agentId: string) => {
      const normalizedAgentId = String(agentId ?? "")
      if (!normalizedAgentId) {
        return []
      }
      return (state.store?.driveDiscLoadouts ?? [])
        .filter((loadout: any) => String(loadout?.agentId ?? "") === normalizedAgentId)
    },
    imports: state => state.store?.imports ?? [],
    slotCounts: state => {
      const counts: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 }
      for (const disc of state.store?.driveDiscs ?? []) {
        const slot = Number(disc.partition)
        if (slot >= 1 && slot <= 6) {
          counts[slot] += 1
        }
      }
      return counts
    },
    mainStatOptions(): string[] {
      return [...new Set(this.driveDiscs.map((disc: any) => disc.mainStat?.stat).filter(Boolean) as string[])].sort()
    },
    filteredDriveDiscsWithoutSlot(): any[] {
      const needle = this.search.trim().toLowerCase()
      const selectedSetIds = Array.isArray(this.setFilterIds) ? this.setFilterIds.filter(Boolean) : []
      const selectedSetIdSet = new Set(selectedSetIds)
      const selectedSetNames = new Set<string>()
      const catalogStore = useCatalogStore()
      if (selectedSetIds.length) {
        const catalogSets = catalogStore.driveDiscSets ?? []
        for (const set of catalogSets) {
          if (selectedSetIdSet.has(String(set?.id ?? ""))) {
            const name = labelOf(set)
            if (name) selectedSetNames.add(name)
            if (set?.name?.zhCN) selectedSetNames.add(String(set.name.zhCN))
            if (set?.name?.en) selectedSetNames.add(String(set.name.en))
          }
        }
      }
      const selectedSubStats = Array.isArray(this.subStatFilterKeys) ? this.subStatFilterKeys.filter(Boolean) : []
      const minAdditionalRolls = Math.max(0, Math.floor(Number(this.subStatMinRolls ?? 0) || 0))
      const meta = catalogStore.meta

      return this.driveDiscs.filter((disc: any) => {
        if (selectedSetIds.length) {
          const rawSetId = String(disc?.setId ?? "")
          const displaySetName = resolveDriveDiscDisplaySetName(disc)
          const rawSetName = String(disc?.setName ?? "")
          if (
            !selectedSetIdSet.has(rawSetId)
            && !(displaySetName && selectedSetNames.has(displaySetName))
            && !(rawSetName && selectedSetNames.has(rawSetName))
          ) {
            return false
          }
        }
        if (this.mainStatFilter && disc.mainStat?.stat !== this.mainStatFilter) {
          return false
        }
        if (selectedSubStats.length || minAdditionalRolls > 0) {
          const subStats = Array.isArray(disc?.subStats) ? disc.subStats : []
          const presentKeys = new Set(subStats.map((item: any) => String(item?.stat ?? "")).filter(Boolean))
          if (selectedSubStats.length) {
            const matched = this.subStatFilterMode === "any"
              ? selectedSubStats.some(key => presentKeys.has(key))
              : selectedSubStats.every(key => presentKeys.has(key))
            if (!matched) return false
          }
          if (minAdditionalRolls > 0) {
            const targetKeySet = selectedSubStats.length ? new Set(selectedSubStats) : null
            const hitRolls = subStats.reduce((sum: number, item: any) => {
              const key = String(item?.stat ?? "")
              if (targetKeySet && !targetKeySet.has(key)) return sum
              const extra = driveDiscAdditionalRolls(key, item?.value, meta)
              return sum + (extra ?? 0)
            }, 0)
            if (hitRolls < minAdditionalRolls) return false
          }
        }
        const restrictionStatus = this.restrictionStatusFilter
        const restrictionAgentId = this.restrictionAgentFilter
        const explicitExclusions = Array.isArray(disc.excludedForAgentIds) ? disc.excludedForAgentIds : []
        if (restrictionStatus || restrictionAgentId) {
          const usage = restrictionAgentId ? driveDiscUsageStateForAgent(disc, restrictionAgentId) : null
          if (restrictionStatus === "available" && (restrictionAgentId
            ? usage?.state !== "available"
            : Boolean(disc.reservedForAgentId) || explicitExclusions.length > 0)) return false
          if (restrictionStatus === "reserved" && (restrictionAgentId
            ? disc.reservedForAgentId !== restrictionAgentId
            : !disc.reservedForAgentId)) return false
          if (restrictionStatus === "excluded" && (restrictionAgentId
            ? !["excluded-explicit", "excluded-by-reservation"].includes(String(usage?.state))
            : !explicitExclusions.length)) return false
          if (!restrictionStatus && restrictionAgentId
            && disc.reservedForAgentId !== restrictionAgentId
            && !explicitExclusions.includes(restrictionAgentId)
            && usage?.state !== "excluded-by-reservation") return false
        } else {
          if (this.reservationFilter === "public" && disc.reservedForAgentId) return false
          if (this.reservationFilter === "reserved" && !disc.reservedForAgentId) return false
          if (this.reservationFilter && !["public", "reserved"].includes(this.reservationFilter)
            && disc.reservedForAgentId !== this.reservationFilter) return false
        }
        if (!needle) {
          return true
        }
        return [
          disc.id,
          driveDiscDisplayId(disc),
          ...driveDiscSourceDescriptors(disc).map(source => source.label),
          disc.setName,
          resolveDriveDiscDisplaySetName(disc),
          disc.setId,
          disc.mainStat?.label,
          disc.mainStat?.stat,
          disc.reservedForAgentId,
          ...explicitExclusions,
          ...(disc.subStats ?? []).flatMap((stat: any) => [stat.stat, stat.label]),
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase()
          .includes(needle)
      })
    },
    filteredSlotCounts(): Record<number, number> & { total: number } {
      const counts: Record<number, number> & { total: number } = { total: 0, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 }
      for (const disc of this.filteredDriveDiscsWithoutSlot) {
        counts.total += 1
        const slot = Number(disc.partition)
        if (slot >= 1 && slot <= 6) {
          counts[slot] += 1
        }
      }
      return counts
    },
    filteredDriveDiscs(): any[] {
      const base = this.slotFilter
        ? this.filteredDriveDiscsWithoutSlot.filter((disc: any) => Number(disc.partition) === this.slotFilter)
        : this.filteredDriveDiscsWithoutSlot
      if (this.sortBy === "default") return base

      const meta = useCatalogStore().meta
      const selectedSubStats = Array.isArray(this.subStatFilterKeys) ? this.subStatFilterKeys.filter(Boolean) : []
      const targetKeySet = selectedSubStats.length ? new Set(selectedSubStats) : null
      const rollScore = (disc: any) => (Array.isArray(disc?.subStats) ? disc.subStats : []).reduce((sum: number, item: any) => {
        const key = String(item?.stat ?? "")
        if (targetKeySet && !targetKeySet.has(key)) return sum
        return sum + (driveDiscAdditionalRolls(key, item?.value, meta) ?? 0)
      }, 0)

      return [...base].sort((left: any, right: any) => {
        if (this.sortBy === "level_desc") {
          return Number(right?.level ?? 0) - Number(left?.level ?? 0)
        }
        if (this.sortBy === "level_asc") {
          return Number(left?.level ?? 0) - Number(right?.level ?? 0)
        }
        if (this.sortBy === "rolls_desc") {
          const diff = rollScore(right) - rollScore(left)
          if (diff !== 0) return diff
          return Number(right?.level ?? 0) - Number(left?.level ?? 0)
        }
        if (this.sortBy === "set") {
          const nameDiff = String(resolveDriveDiscDisplaySetName(left) || left?.setName || left?.setId || "")
            .localeCompare(String(resolveDriveDiscDisplaySetName(right) || right?.setName || right?.setId || ""), "zh-CN")
          if (nameDiff !== 0) return nameDiff
          return Number(left?.partition ?? 0) - Number(right?.partition ?? 0)
        }
        return 0
      })
    },
    scanCanStart: state => Boolean(state.scanConnected)
      && !state.scanStartPending
      && !state.scanFinalizing
      && !["connecting", "waiting-helper", "preparing", "downloading", "scanning", "stopping", "review"].includes(state.scanStatus),
    scanStartupRecovery: state => isScannerStartupRecovery(state.scanFailure?.code),
    scanShowConfig: state => state.scanStatus === "ready" || (
      state.scanConfigAvailable && (["error", "warning"].includes(state.scanStatus) || state.scanStartPending)
      && !state.scanActiveRequest && !state.scanSession?.plan
      && state.scanErrorContext !== "helper-outdated"
    ),
    scanHelperDownloadUrl: () => getHelperDownloadUrl(),
    scanHelperMirrorDownloadUrl: () => getHelperMirrorDownloadUrl(),
    scanLatestHelperVersion: () => getLatestHelperVersion(),
    scanHelperUpdating: state => ["self-updating", "awaiting-restart", "confirming"].includes(state.scanHelperUpgradeMode),
    scanPreparing: state => ["connecting", "preparing", "downloading"].includes(state.scanStatus),
    scanOcrPreparing: state => (
      !["self-updating", "awaiting-restart", "confirming"].includes(state.scanHelperUpgradeMode)
      && ["connecting", "preparing", "downloading"].includes(state.scanStatus)
    ),
    scanWaitingForHelper: state => state.scanStatus === "waiting-helper",
    scanIsActive: state => Boolean(
      state.scanStartPending
      || state.scanFinalizing
      || ["scanning", "stopping"].includes(state.scanStatus),
    ),
    hasDriveDiscs: state => (state.store?.driveDiscs ?? []).length > 0,
    scanRaritySelected: () => true,
    scanHelperOutdated: state => Boolean(state.scanHelperVersion) && !helperVersionAtLeast(state.scanHelperVersion),
    scanHelperCanSelfUpdate: state => state.scanHelperProtocolVersion >= 3,
    scanPhase(state): ScanPhase {
      const status = state.scanStatus
      if (isScannerStartupRecovery(state.scanFailure?.code) && !state.scanActiveRequest) return "c"
      if (["scanning", "stopping", "review", "complete", "warning"].includes(status)) {
        return "d"
      }
      if (status === "ready") {
        return "c"
      }
      if (status === "preparing" || status === "downloading") {
        return "b"
      }
      if (status === "error" || status === "warning") {
        // 保持在最能反映错误发生位置的段位上
        if (state.scanErrorContext === "scan") {
          return "d"
        }
        if (state.scanErrorContext === "prepare") {
          return "b"
        }
        return "a"
      }
      return "a"
    },
    scanErrorVariant(state): ScanErrorVariant | "" {
      if (state.scanStatus === "waiting-helper" && state.scanErrorContext === "helper-missing") {
        return "helper-missing"
      }
      if (state.scanStatus !== "error" && state.scanStatus !== "warning") {
        return ""
      }
      if (state.scanHelperVersion && !helperVersionAtLeast(state.scanHelperVersion)) {
        return "helper-outdated"
      }
      if (state.scanErrorContext === "browser-permission") {
        return "browser-permission"
      }
      if (state.scanErrorContext === "browser-websocket") {
        return "browser-websocket"
      }
      if (state.scanErrorContext === "helper-rejected") {
        return "helper-rejected"
      }
      if (state.scanFailure) {
        return "diagnostic-failure"
      }
      if (state.scanErrorContext === "helper-missing") {
        return "helper-missing"
      }
      if (state.scanErrorContext === "game-not-found") {
        return "game-not-found"
      }
      if (state.scanErrorContext === "scan") {
        return detectGameNotFound(state.scanMessage) ? "game-not-found" : "scan-failed"
      }
      if (state.scanErrorContext === "prepare") {
        return "prepare-failed"
      }
      return "prepare-failed"
    },
  },
  actions: {
    loadScanPreferences() {
      if (this.scanPreferencesLoaded) return
      const preferences = loadScannerPreferences()
      this.scanClient = preferences.client
      this.scanMaxItems = preferences.maxItems
      this.scanStopAtNonLevel15 = preferences.stopAtNonLevel15
      this.scanRunAsAdmin = preferences.runAsAdmin
      this.scanPreferencesLoaded = true
    },
    updateScanPreferences(input: Partial<ScannerPreferences>) {
      this.loadScanPreferences()
      this.cancelScanStartConfirmation()
      if (input.client !== undefined) this.scanClient = input.client
      if (input.maxItems !== undefined) this.scanMaxItems = input.maxItems
      if (input.stopAtNonLevel15 !== undefined) this.scanStopAtNonLevel15 = input.stopAtNonLevel15
      if (input.runAsAdmin !== undefined) {
        this.scanRunAsAdmin = input.runAsAdmin
        if (!input.runAsAdmin) this.scanRequiresElevation = false
      }
      this.scanPreferencesWarning = saveScannerPreferences(this.scanPreferences())
        ? "" : "扫描设置未能保存到浏览器，本次设置仍可使用。"
    },
    scanPreferences(): ScannerPreferences {
      return {
        client: this.scanClient,
        maxItems: Math.max(0, Math.min(9999, Math.trunc(Number(this.scanMaxItems) || 0))),
        stopAtNonLevel15: this.scanStopAtNonLevel15,
        runAsAdmin: this.scanRunAsAdmin,
      }
    },
    scanTargetMatches(ownerId: string, persistedOwnerId: string) {
      const account = useAccountStore()
      const selection = readExplicitCurrentAccountId()
      return Boolean(ownerId) && ownerId === persistedOwnerId
        && (!this.store || ownerId === this.store.currentOwnerId)
        && (account.currentOwnerId ?? "default") === ownerId
        && account.loadState !== "error" && !account.operation
        && !accountSelectionNeedsRepair() && !isAccountSwitchInFlight()
        && (!selection || selection === ownerId)
    },
    rejectChangedScanTarget() {
      this.cancelScanStartConfirmation()
      this.clearAdminRequest()
      if (this.scanStatus === "preparing") {
        this.scanStatus = "ready"
        this.scanProgressText = ""
        this.scanProgressPercent = null
        this.scanMessage = ""
      }
      this.scanConfigAvailable = true
      this.scanAccountWarning = "账号已变化，请重新加载后再扫描。"
    },
    async captureScanRequest(): Promise<ScanRequestSnapshot> {
      const store = await loadUserDriveDiscStoreFresh()
      return Object.freeze({
        ...this.scanPreferences(),
        ownerId: String(store.currentOwnerId),
        removeMissing: this.scanRemoveMissing,
      })
    },
    cancelScanStartConfirmation() {
      this.scanDeleteConfirmation = null
    },
    async confirmScanStart() {
      const request = this.scanDeleteConfirmation
      this.scanDeleteConfirmation = null
      if (request) await this.beginScanRequest(request)
    },
    clearAdminRequest() {
      this.scanAdminRequestCompleted = false
      this.scanAdminRequestEpoch = null
    },
    hasPreparedAdminRequest(): boolean {
      return Boolean(scanner?.connected && this.scanAdminRequestCompleted
        && this.scanAdminRequestEpoch === scanner.connectionEpoch)
    },
    cancelScannerPreparation() {
      this.scanActionNonce += 1
      this.scanStartPending = false
      this.cancelScanStartConfirmation()
      this.clearAdminRequest()
    },
    abortScannerPreparationForHelperUpgrade() {
      if (this.scanIsActive || scanner?.scanning) {
        return false
      }
      this.cancelScannerPreparation()
      this.stopScannerPolling()
      if (scanner && (scanner.ensuringScanner || this.scanOcrPreparing)) {
        scanner.disconnect()
      }
      this.scanConnected = Boolean(scanner?.connected)
      if (!["complete", "review"].includes(this.scanStatus)) {
        this.scanStatus = "idle"
        this.scanMessage = ""
        this.scanProgress = null
        this.scanProgressText = ""
        this.scanProgressPercent = null
        this.scanErrorContext = ""
        this.scanFailure = null
      }
      return true
    },
    resetFilters() {
      this.search = ""
      this.setFilterIds = []
      this.mainStatFilter = ""
      this.slotFilter = 0
      this.reservationFilter = ""
      this.restrictionStatusFilter = ""
      this.restrictionAgentFilter = ""
    },
    async load(valid: () => boolean = () => true, expectedOwnerId?: string | null) {
      const reads = inventoryReadState(this)
      const request = reads.begin()
      const previousOwnerId = String(this.store?.currentOwnerId ?? reads.ownerId).trim()
      this.loading = true
      try {
        const store = await loadCurrentUserDriveDiscStoreFresh()
        if (!reads.current(request) || !valid()) return "superseded" as const
        const nextOwnerId = String(store?.currentOwnerId ?? "").trim()
        if (!matchesPageOwner(nextOwnerId, expectedOwnerId)) {
          if (!matchesPageOwner(this.store?.currentOwnerId)) this.store = null
          throw new Error("账号已变化，请重新加载最新数据。")
        }
        if (previousOwnerId && nextOwnerId && previousOwnerId !== nextOwnerId) {
          this.resetFilters()
        }
        this.error = ""
        this.store = store
        reads.accept(request, this.store)
        return "loaded" as const
      } catch (error) {
        if (!reads.current(request) || !valid()) return "superseded" as const
        this.error = error instanceof Error ? error.message : String(error)
        return "failed" as const
      } finally {
        if (reads.current(request)) this.loading = false
      }
    },
    async ensureLoaded(ownerId: string | null) {
      const reads = inventoryReadState(this)
      if (!this.loading && !this.error && reads.reusable(this.store, ownerId) && matchesPageOwner(ownerId ?? undefined)) return
      const previousOwnerId = String(this.store?.currentOwnerId ?? reads.ownerId).trim()
      if (this.store?.currentOwnerId !== ownerId) {
        this.store = null
        if (previousOwnerId && ownerId && previousOwnerId !== ownerId) {
          this.resetFilters()
        }
      }
      await this.load(undefined, ownerId)
    },
    // Full (all-owners) store + current owner id, for building an Enka drive-disc plan.
    async fullStoreWithOwner() {
      const store = await loadUserDriveDiscStore()
      inventoryOwner(store)
      return { store, ownerId: String(store?.currentOwnerId ?? "default") }
    },
    calculatorDriveDiscs(options: any = {}) {
      const selected = new Map<number, any>()
      const mode = options.mode ?? "loadout"
      const enforceAgentId = options.agentId !== undefined
      const agentId = String(options.agentId ?? "")
      const resultDiscs = Array.isArray(options.optimizedDriveDiscs) ? options.optimizedDriveDiscs : []
      if (mode === "optimized" && resultDiscs.length) {
        return resultDiscs.map((disc: any) => toCalculatorDriveDisc(disc)).filter(Boolean)
      }
      if (mode === "manual") {
        const idsBySlot = options.idsBySlot ?? {}
        for (const [slot, id] of Object.entries(idsBySlot)) {
          const disc = this.driveDiscs.find((item: any) => item.id === id)
          if (disc) {
            selected.set(Number(slot), disc)
          }
        }
      } else if (mode === "loadout") {
        const loadout = options.loadoutId
          ? this.loadouts.find((item: any) => item.id === options.loadoutId
            && (!enforceAgentId || (agentId && String(item?.agentId ?? "") === agentId)))
          : null
        const idsBySlot = loadout?.driveDiscIdsBySlot ?? loadout?.idsBySlot ?? null
        if (idsBySlot) {
          for (const [slot, id] of Object.entries(idsBySlot)) {
            const disc = this.driveDiscs.find((item: any) => item.id === id)
            if (disc) {
              selected.set(Number(slot), disc)
            }
          }
        }
      }
      if (!selected.size && mode === "auto" && options.autoFill !== false) {
        for (const disc of this.driveDiscs) {
          const slot = Number(disc.partition)
          if (slot >= 1 && slot <= 6 && !selected.has(slot)) {
            selected.set(slot, disc)
          }
        }
      }
      return [...selected.entries()]
        .sort(([left], [right]) => left - right)
        .map(([, disc]) => toCalculatorDriveDisc(disc))
        .filter(Boolean)
    },
    selectedCalculatorDriveDiscs(loadoutId = "") {
      return this.calculatorDriveDiscs({ mode: loadoutId ? "loadout" : "auto", loadoutId })
    },
    discOptionsForSlot(slot: number | string) {
      const slotNumber = Number(slot)
      return this.driveDiscs.filter((disc: any) => Number(disc.partition) === slotNumber)
    },
    async saveDisc(driveDisc: any) {
      const expectedOwnerId = inventoryOwner(this.store)
      if (driveDisc?.ownerId && expectedOwnerId && driveDisc.ownerId !== expectedOwnerId) {
        throw new Error("当前账号已变化，请重新打开驱动盘。")
      }
      acceptInventoryWrite(this, await upsertUserDriveDisc(normalizeDiscDraft(driveDisc), { expectedOwnerId }))
      await this.load()
    },
    async removeDisc(id: string) {
      const result = await deleteUserDriveDisc(id, { expectedOwnerId: inventoryOwner(this.store) })
      acceptInventoryWrite(this, result.store)
      await this.load()
    },
    async clearCurrentStore() {
      const result = await clearUserDriveDiscStore(null, { expectedOwnerId: inventoryOwner(this.store) })
      acceptInventoryWrite(this, result.store)
      return result.previous
    },
    async prepareCurrentAccountExport(now = new Date()) {
      const ownerId = inventoryOwner(this.store)
      const gameIdIndex = useCatalogStore().catalog?.gameIdIndex
      const payload = await exportCurrentUserDriveDiscs({
        exportedAt: now.toISOString(),
        ...(gameIdIndex ? { gameIdIndex } : {}),
      })
      inventoryOwner({ currentOwnerId: payload.sourceAccount?.id }, ownerId)
      const accountLabel = String(payload.sourceAccount?.label ?? "account")
      return {
        payload,
        fileName: `zzz-drive-discs-${exportFileSegment(accountLabel)}-${localDateStamp(now)}.json`,
        text: `${JSON.stringify(payload, null, 2)}\n`,
        mimeType: "application/json;charset=utf-8",
      }
    },
    async saveLoadout(loadout: any, options: DriveDiscLoadoutSaveOptions = {}) {
      const activeOwnerId = String(this.store?.currentOwnerId ?? "default")
      const expectedOwnerId = options.ownerId == null ? inventoryOwner(this.store, loadout?.ownerId) : undefined
      const ownerId = String(options.ownerId ?? expectedOwnerId ?? "default")
      const draft = normalizeLoadoutDraft({
        ...loadout,
        ownerId,
      })
      const result = await upsertDriveDiscLoadout(draft, {
        ...options,
        // A workbench save dialog explicitly pins its owner when it opens.
        expectedOwnerId,
        ownerId,
      })
      if (ownerId === activeOwnerId && this.store?.currentOwnerId === ownerId) {
        // A read started before this commit may still return a pre-save snapshot.
        // Refresh only on overlap, so an in-flight account switch also wins.
        // Keep the committed snapshot available even when the overlap refresh
        // fails. A newer successful read can still replace it.
        acceptInventoryWrite(this, result.store)
        if (this.loading) await this.load()
      }
      return result.loadout
    },
    async reserveDiscs(
      discIds: string[],
      reservedForAgentId: string | null,
      allowTransfer = false,
      allowExclusionOverride = false,
      options: { ownerId?: string, expectedReservedForAgentId?: string } = {},
    ) {
      const activeOwnerId = String(inventoryOwner(this.store ?? await loadUserDriveDiscStoreFresh()) ?? "default")
      const ownerId = String(options.ownerId ?? activeOwnerId)
      if (options.ownerId !== undefined && ownerId !== activeOwnerId) {
        throw new Error("账号已切换，请重新选择方案后操作")
      }
      const result = await setDriveDiscReservations({
        ownerId,
        discIds,
        reservedForAgentId,
        allowTransfer,
        allowExclusionOverride,
        expectedReservedForAgentId: options.expectedReservedForAgentId,
      }, { expectedOwnerId: ownerId })
      if (String(this.store?.currentOwnerId ?? "default") !== ownerId) {
        await this.load()
        return result
      }
      acceptInventoryWrite(this, result.store)
      if (result.applied) {
        await this.load()
      }
      return result
    },
    async excludeDiscs(
      discIds: string[],
      excludedForAgentId: string,
      excluded: boolean,
      allowReservationRelease = false,
    ) {
      const ownerId = inventoryOwner(this.store)
      const result = await setDriveDiscExclusions({
        ownerId,
        discIds,
        excludedForAgentId,
        excluded,
        allowReservationRelease,
      }, { expectedOwnerId: ownerId })
      if (this.store?.currentOwnerId !== ownerId) return result
      acceptInventoryWrite(this, result.store)
      if (result.applied) {
        await this.load()
      }
      return result
    },
    async resetDiscRestrictions(
      options: { ownerId?: string; clearReservations?: boolean; clearExclusions?: boolean } = {},
    ) {
      const activeOwnerId = String(inventoryOwner(this.store ?? await loadUserDriveDiscStoreFresh()) ?? "default")
      const ownerId = String(options.ownerId ?? activeOwnerId)
      if (options.ownerId !== undefined && ownerId !== activeOwnerId) {
        throw new Error("账号已切换，请重新操作")
      }
      const result = await resetDriveDiscRestrictions({
        ownerId,
        clearReservations: options.clearReservations !== false,
        clearExclusions: options.clearExclusions !== false,
      }, { expectedOwnerId: ownerId })
      if (String(this.store?.currentOwnerId ?? "default") !== ownerId) {
        await this.load()
        return result
      }
      acceptInventoryWrite(this, result.store)
      if (result.applied) {
        await this.load()
      }
      return result
    },
    async removeLoadout(id: string) {
      const result = await deleteDriveDiscLoadout(id, { expectedOwnerId: inventoryOwner(this.store) })
      acceptInventoryWrite(this, result.store)
      await this.load()
    },
    createImportDraft(payload: any, removeMissing = false, sourcePath = "webapp-paste", removeMissingRarities: string[] | null = null, ownerId?: string) {
      const nonce = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`
      return {
        payload: clone(payload),
        options: {
          ...(ownerId ? { ownerId } : {}),
          removeMissing,
          sourcePath,
          removeMissingRarities: clone(removeMissingRarities),
          importedAt: new Date().toISOString(),
          importId: `drive-disc-import-${nonce}`,
        },
        resolutions: {} as Record<string, any>,
      }
    },
    async createFrozenImportPlan(draft: any) {
      const gameIdIndex = useCatalogStore().catalog?.gameIdIndex
      const inventoryPlan = await planScannerExportImport(clone(draft.payload), {
        ...clone(draft.options),
        resolutions: clone(draft.resolutions ?? {}),
        ...(gameIdIndex ? { gameIdIndex } : {}),
      })
      if (draft.options.ownerId && !inventoryPlan.currentStore.owners.some((owner: any) => owner.id === draft.options.ownerId)) {
        throw new Error("本次扫描的目标账号已不存在，扫描结果已保留，未写入其他账号。")
      }
      return freezeDriveDiscInventoryImportPlan(inventoryPlan, {
        transactionId: globalThis.crypto?.randomUUID?.(),
      })
    },
    clearImportPreview() {
      // Invalidates file reads as well as plans, including outstanding conflict decisions.
      this.importRequest++
      this.manualResolving = false
      this.importPreview = null
      this.importPlan = null
      this.importDraft = null
      this.importResolutions = {}
      return this.importRequest
    },
    async rebuildManualPlan(draft: any, request: number) {
      try {
        const plan = await this.createFrozenImportPlan(draft)
        if (request !== this.importRequest) return null
        if (!matchesPageOwner(plan.ownerId) || this.store && (this.store.currentOwnerId !== plan.ownerId
          || !this.store.owners.some((owner: any) => owner.id === plan.ownerId))) {
          throw new Error("账号已变化，请重新预览。")
        }
        this.importDraft = draft
        this.importResolutions = draft.resolutions
        this.importPlan = plan
        this.importPreview = plan.preview
        return this.importPreview
      } catch (error) {
        if (request === this.importRequest) throw error
        return null
      }
    },
    async previewImportPayload(payload: any, removeMissing = false, sourcePath = "webapp-paste", removeMissingRarities: string[] | null = null) {
      const request = this.clearImportPreview()
      const draft = this.createImportDraft(payload, removeMissing, sourcePath, removeMissingRarities, inventoryOwner(this.store))
      return this.rebuildManualPlan(draft, request)
    },
    async previewImportText(text: string, removeMissing = false) {
      const request = this.clearImportPreview()
      const draft = this.createImportDraft(JSON.parse(text), removeMissing, "webapp-paste", null, inventoryOwner(this.store))
      return this.rebuildManualPlan(draft, request)
    },
    async resolveImportConflict(resolution: any) {
      if (!this.importDraft || this.importApplying || this.importResolving) return
      const request = ++this.importRequest
      this.manualResolving = true
      try {
        const resolutions = {
          ...this.importDraft.resolutions,
          [resolution.key]: resolution.action === "update"
            ? { action: "update", existingId: resolution.existingId }
            : { action: "add" },
        }
        await this.rebuildManualPlan({ ...this.importDraft, resolutions }, request)
      } finally {
        if (request === this.importRequest) this.manualResolving = false
      }
    },
    async commitFrozenImport(plan: FrozenInventoryPlan) {
      await commitDriveDiscImportPlan(plan)
      const owner = plan.ownerId
      const summary: { added?: number; updated?: number; skipped?: number; removed?: number; reviewRequired?: false } | null = clone(plan.summary)
      this.importSummary = summary
      this.importTransactionId = plan.transactionId
      this.importRefreshOwner = ""
      const accounts = useAccountStore()
      const { unchanged, stop } = trackOwner(accounts)
      const valid = () => unchanged() && this.importTransactionId === plan.transactionId
        && (!accounts.currentOwnerId || accounts.currentOwnerId === owner)
      broadcastAppDataSync("import-committed", { ownerId: owner })
      const result = await this.load(valid).catch(() => "failed").finally(stop)
      if (!valid()) return summary
      if (result !== "loaded" || this.error || !this.store) {
        this.importRefreshOwner = owner
      } else if (this.store.currentOwnerId === owner) {
        const mounted = (getActivePinia() as any)?._s?.get("build")
        const catalog = useCatalogStore()
        if (mounted?.loadedOwnerId === owner && catalog.catalog && catalog.meta) {
          mounted.initialize(catalog.catalog, catalog.meta, { ownerId: owner, preserveSavedSelection: true, resumePending: true })
        }
      }
      return summary
    },
    async retryCommittedImportRefresh(): Promise<"loaded" | "switched" | "failed"> {
      const owner = this.importRefreshOwner
      const transaction = this.importTransactionId
      if (!owner || this.importRefreshBusy) return "switched"
      const accounts = useAccountStore()
      const catalog = useCatalogStore()
      const valid = () => transaction === this.importTransactionId && this.importRefreshOwner === owner
      const mounted = (getActivePinia() as any)?._s?.get("build")
      this.importRefreshBusy = true
      try {
        if (accounts.currentOwnerId && accounts.currentOwnerId !== owner) return "switched"
        const outcome = accounts.currentOwnerId
          ? await refreshCommittedImport(owner, this, accounts, catalog, () => {
              mounted?.initialize?.(catalog.catalog, catalog.meta, { preserveSavedSelection: true, resumePending: true, ownerId: owner })
            }, valid)
          : await this.load(valid).catch(() => "failed")
        if (!valid() || outcome === "switched" || (accounts.currentOwnerId && accounts.currentOwnerId !== owner)) return "switched"
        if (outcome !== "loaded" || this.error || this.store?.currentOwnerId !== owner) return "failed"
        this.importRefreshOwner = ""
        if (this.scanSession?.refreshFailed && this.scanSession.transactionId === transaction) {
          this.scanSession = { ...this.scanSession, refreshFailed: false }
          if (!this.scanSession.partial) {
            this.scanMessage = "页面已重新加载。"
            this.scanProgressText = this.scanMessage
          }
        }
        return "loaded"
      } finally {
        this.importRefreshBusy = false
      }
    },
    async confirmImportPreview(confirmedRemovalPlan?: object) {
      const plan = this.importPlan
      if (this.importResolving) throw new Error("正在重新预览，请稍候。")
      if (plan && (!matchesPageOwner(plan.ownerId) || this.store && (this.store.currentOwnerId !== plan.ownerId
        || !this.store.owners.some((owner: any) => owner.id === plan.ownerId)))) {
        throw new Error("账号已变化，请重新预览。")
      }
      if (confirmedRemovalPlan || this.importDraft?.options.removeMissing || plan?.summary?.removed) {
        if (!plan || confirmedRemovalPlan !== plan) throw new Error("请重新确认本次删除范围。")
      }
      if (!plan) throw new Error("请先预览驱动盘导入。")
      if (plan.hasUnresolvedConflicts) throw new Error("仍有疑似同盘需要确认。")
      if (this.importApplying) throw new Error("驱动盘导入正在提交，请稍候。")
      this.importApplying = true
      try {
        const summary = await this.commitFrozenImport({ ...plan, requireCurrentOwner: true })
        if (this.importPlan === plan) this.clearImportPreview()
        return summary
      } finally {
        this.importApplying = false
      }
    },
    async importScannerPayload(payload: any, removeMissing = false, sourcePath = "webapp-paste", removeMissingRarities: string[] | null = null, ownerId?: string) {
      const draft = this.createImportDraft(payload, removeMissing, sourcePath, removeMissingRarities, ownerId)
      const plan = await this.createFrozenImportPlan(draft)
      this.importPreview = plan.preview
      if (plan.hasUnresolvedConflicts) {
        return { ...clone(plan.summary), reviewRequired: true as const, plan, draft }
      }
      return this.commitFrozenImport(plan)
    },
    async importScannerJson(text: string, removeMissing = false) {
      const preview = await this.previewImportText(text, removeMissing)
      if (!preview || preview !== this.importPreview) throw new Error("请重新预览驱动盘导入。")
      return this.confirmImportPreview()
    },
    async importScannerFile(file: File, removeMissing = false) {
      const request = this.clearImportPreview()
      const text = await file.text()
      if (request === this.importRequest) await this.importScannerJson(text, removeMissing)
    },
    async resolveScanConflict(resolution: any) {
      const currentDraft = this.scanSession?.importDraft
      if (!currentDraft || this.importApplying || this.importResolving) return
      this.scanResolving = true
      try {
        const resolutions = {
          ...(currentDraft.resolutions ?? {}),
          [resolution.key]: resolution.action === "update"
            ? { action: "update", existingId: resolution.existingId }
            : { action: "add" },
        }
        const draft = { ...currentDraft, resolutions }
        const plan = await this.createFrozenImportPlan(draft)
        this.scanSession = {
          ...this.scanSession,
          plan,
          importDraft: draft,
          resolutions,
          preview: plan.preview,
        }
      } finally {
        this.scanResolving = false
      }
    },
    async confirmScanImport() {
      const plan = this.scanSession?.plan
      if (!plan) throw new Error("没有待确认的扫描导入计划。")
      if (plan.hasUnresolvedConflicts) throw new Error("仍有疑似同盘需要确认。")
      if (this.importApplying) return null
      this.importApplying = true
      try {
        const summary = await this.commitFrozenImport(plan)
        const refreshFailed = Boolean(this.importRefreshOwner && this.importRefreshOwner === String(plan.ownerId ?? ""))
        this.scanSession = {
          ...this.scanSession,
          plan: null,
          importDraft: null,
          imported: true,
          transactionId: this.importTransactionId,
          refreshFailed,
          importedAt: new Date().toISOString(),
          summary,
        }
        this.scanStatus = "complete"
        this.scanFailure = null
        this.scanErrorContext = ""
        this.scanMessage = refreshFailed
          ? "驱动盘已导入，但页面刷新失败，请点击重新加载。"
          : `扫描导入完成：新增 ${summary?.added ?? 0}，更新 ${summary?.updated ?? 0}，未变 ${summary?.skipped ?? 0}`
        this.scanProgressText = refreshFailed ? this.scanMessage : "扫描完成，已导入"
        return summary
      } finally {
        this.importApplying = false
      }
    },
    discardScanImportReview() {
      this.scanSession = null
      this.scanStatus = this.scanConnected ? "ready" : "idle"
      this.scanMessage = this.scanConnected ? "已放弃本次扫描结果，可以重新扫描" : "已放弃本次扫描结果"
      this.scanProgressText = this.scanMessage
    },
    analyze(catalog: any, input: any, view: "diff" | "substats" | "gains" = "diff") {
      if (view === "substats") {
        return analyzeDriveDiscSubstats(catalog, input)
      }
      if (view === "gains") {
        return analyzeDriveDiscStatGains(catalog, input)
      }
      return analyzeDriveDiscStatDiffs(catalog, input)
    },
    ensureScannerBridge() {
      scanner = scanner ?? new ScannerBridge()
      return scanner
    },
    stopScannerPolling() {
      if (scanPollTimer) {
        clearInterval(scanPollTimer)
        scanPollTimer = null
      }
      if (helperLaunchTimer) {
        clearTimeout(helperLaunchTimer)
        helperLaunchTimer = null
      }
      this.scanPolling = false
    },
    recordScannerFailure(failure: ScannerFailure) {
      const telemetryKey = `${failure.code}:${failure.phase}:${failure.diagnosticId}`
      const now = Date.now()
      if (telemetryKey === lastFailureTelemetryKey && now - lastFailureTelemetryAt < 2000) return
      lastFailureTelemetryKey = telemetryKey
      lastFailureTelemetryAt = now
      const activeScanner = this.ensureScannerBridge()
      if (activeScanTelemetry) {
        finishActiveScanTelemetry(failure.code === "scan_cancelled" ? "cancelled" : "failed", {
          counters: this.scanProgress,
          failure,
          diagnostics: { ...failure.details, lastHeartbeatAt: this.scanLastHeartbeatAt, lastProgressAt: this.scanLastProgressAt },
          versions: currentScannerVersions(activeScanner, this.scanHelperVersion, this.scanHelperProtocolVersion),
        })
        return
      }
      const session = createScanTelemetrySession({
        client: this.scanClient,
        settings: {
          rarities: this.selectedScanRarities(),
          maxItems: Number(this.scanMaxItems) || 0,
          stopAtNonLevel15: this.scanStopAtNonLevel15,
        },
        versions: currentScannerVersions(activeScanner, this.scanHelperVersion, this.scanHelperProtocolVersion),
      })
      void finishScanTelemetryEvent(session, "failed", {
        failure,
        diagnostics: {
          ...failure.details,
          connectionStage: String(failure.details?.connectionStage ?? failure.phase),
          permissionName: String(failure.details?.permissionName ?? ""),
          permissionState: String(failure.details?.permissionState ?? "unknown"),
          bridgeMode: String(activeScanner.mode ?? ""),
          lastHeartbeatAt: this.scanLastHeartbeatAt,
          lastProgressAt: this.scanLastProgressAt,
          ...scanTelemetryBrowserContext(),
        },
        versions: currentScannerVersions(activeScanner, this.scanHelperVersion, this.scanHelperProtocolVersion),
      })
    },
    applyScannerFailure(
      value: unknown,
      fallback: { phase?: ScannerFailurePhase; code?: string; context?: ScanErrorContext } = {},
    ) {
      const failure = normalizeScannerFailure(value, fallback)
      if (invalidatesAdminRequest(failure.code)) this.clearAdminRequest()
      if (isScannerStartupRecovery(failure.code)) this.scanConfigAvailable = true
      this.stopScannerPolling()
      this.scanStatus = failure.severity === "warning" ? "warning" : "error"
      this.scanFailure = failure
      this.scanMessage = failure.message
      this.scanProgressText = failure.message
      this.scanProgressPercent = null
      this.scanErrorContext = fallback.context
        ?? (failure.code === "game_not_found" ? "game-not-found"
          : failure.phase === "scan" || failure.phase === "import" ? "scan"
            : failure.phase === "connect" ? "helper-missing" : "prepare")
      this.recordScannerFailure(failure)
      return failure
    },
    applyTerminalScannerConnectionError(error: any) {
      const contextByCode: Record<string, ScanErrorContext> = {
        loopback_permission_denied: "browser-permission",
        helper_websocket_blocked: "browser-websocket",
        helper_connection_timeout: "browser-websocket",
        helper_origin_rejected: "helper-rejected",
      }
      const code = String(error?.code ?? "")
      const context = contextByCode[code]
      if (!context) return false

      this.scanConnected = false
      this.scanProgress = null
      this.applyScannerFailure(error, { phase: "connect", context })
      return true
    },
    applyLauncherProgress(progress: any = {}) {
      const stage = progress?.stage || ""
      const downloadProgress = stage === "download" ? launcherProgressDisplay(progress) : null
      const percent = downloadProgress?.percent ?? (stage === "manifest" ? 18
        : stage === "select" ? 24
          : stage === "repair" ? 28
        : stage === "download" ? 34
          : stage === "checksum" ? 68
            : stage === "extract" ? 82
              : stage === "ready" ? 100
                : 20)
      const text = stage === "download"
        ? downloadProgress?.text ?? "正在下载 OCR 扫描器..."
        : progress?.message || "正在准备扫描器..."
      this.scanStatus = stage === "download" ? "downloading" : "preparing"
      this.scanFailure = null
      this.scanProgress = progress
      this.scanProgressPercent = percent
      this.scanProgressText = text
      this.scanMessage = text
    },
    applyHelperUpdateProgress(progress: any = {}) {
      const percent = numericProgressValue(progress.percent)
      this.scanStatus = "downloading"
      this.scanErrorContext = "helper-outdated"
      this.scanFailure = null
      this.scanProgress = progress
      this.scanProgressPercent = percent === null ? 20 : Math.min(100, Math.max(0, percent))
      this.scanProgressText = progress.message || "正在更新扫描助手..."
      this.scanMessage = this.scanProgressText
    },
    async finalizeScanTerminal(payload: any, terminalError: any = null) {
      if (this.scanRunNonce > 0 && this.scanTerminalHandledNonce === this.scanRunNonce) return
      this.scanFinalizing = true
      try {
        await this.completeScanTerminal(payload, terminalError)
      } finally {
        this.scanFinalizing = false
      }
    },
    async completeScanTerminal(payload: any, terminalError: any = null) {
      if (this.scanRunNonce > 0 && this.scanTerminalHandledNonce === this.scanRunNonce) return
      this.scanTerminalHandledNonce = this.scanRunNonce

      const envelope = Array.isArray(payload) ? { items: payload } : { ...payload }
      const hasResultArray = Array.isArray(payload)
        || Array.isArray(envelope.items)
        || Array.isArray(envelope.retainedItems)
      if (!terminalError && !hasResultArray) {
        this.scanActiveRequest = null
        this.scanRemoveMissing = false
        this.cancelScanStartConfirmation()
        this.applyScannerFailure({
          code: "scan_result_invalid",
          phase: "scan",
          details: { payloadType: typeof payload },
        }, { phase: "scan", context: "scan" })
        return
      }
      const receivedItems = Array.isArray(envelope.items)
        ? envelope.items
        : Array.isArray(envelope.retainedItems) ? envelope.retainedItems : []
      const retainedItems = receivedItems.filter(validScanDisc)
      if (retainedItems.length !== receivedItems.length
        || ((this.scanActiveRequest?.removeMissing || requiresScanCoverage(envelope))
          && retainedItems.some((disc: any, index: number) => disc.序号 !== index + 1))) envelope.streamIncomplete = true
      const failedCount = Math.max(0, Number(envelope.failed) || 0)
      const streamIncomplete = Boolean(envelope.streamIncomplete)
      const terminalCode = String(terminalError?.code ?? envelope.terminationCode ?? "")
      const request = this.scanActiveRequest
      this.scanActiveRequest = null
      this.cancelScanStartConfirmation()
      // The native permission check runs before the first item. Treat this as
      // recoverable preparation, retaining the draft rather than consuming it.
      if (terminalCode === "elevation_required" && !retainedItems.length
        && !(Number(envelope.visited) > 0) && !(Number(envelope.completed) > 0)) {
        if (request) this.scanRemoveMissing = request.removeMissing
        this.scanRequiresElevation = true
        this.applyScannerFailure({ ...terminalError, ...envelope, code: terminalCode, phase: "prepare" }, { phase: "prepare", context: "prepare" })
        return
      }
      const cleanStop = !terminalError && !failedCount && !streamIncomplete
        && envelope.taskComplete !== false && (envelope.status == null || envelope.status === "completed")
        && [envelope.completed, envelope.itemCount].every(n => n == null || Number(n) === retainedItems.length)
      const expectedNonLevel15Stop = cleanStop && terminalCode === "non_level_15_stop"
        && (request?.stopAtNonLevel15 ?? this.scanStopAtNonLevel15)
      const limitReached = reachedScanLimit(request, envelope, retainedItems.length)
      const expectedLimitStop = cleanStop && limitReached && retainedItems.length === request?.maxItems
        && (envelope.queued == null || Number(envelope.queued) === retainedItems.length)
        && (terminalCode === "item_limit_reached" || (!terminalCode && !envelope.partial))
      const partial = Boolean(limitReached || terminalError
        || incompleteScanResult(envelope, terminalCode, retainedItems.length))
      const requestedRemoveMissing = request?.removeMissing ?? false
      this.scanRemoveMissing = false

      this.scanProgress = envelope
      this.scanProgressPercent = 100
      this.scanSession = {
        payload: retainedItems,
        raw: envelope,
        client: request?.client ?? this.scanClient,
        ownerId: request?.ownerId,
        request,
        completedAt: new Date().toISOString(),
        preview: null,
        error: terminalError?.message ?? "",
        imported: false,
        partial,
        terminalCode,
        requestedRemoveMissing,
      }

      if (!retainedItems.length) {
        this.scanRemoveMissing = false
        if (expectedNonLevel15Stop) {
          this.scanStatus = "complete"
          this.scanFailure = null
          this.scanErrorContext = ""
          this.scanMessage = "检测到非 15 级驱动盘，扫描已按设置停止；未扫描到可导入的 15 级驱动盘"
          this.scanProgressText = this.scanMessage
          finishActiveScanTelemetry("completed", {
            counters: envelope,
            versions: currentScannerVersions(scanner, this.scanHelperVersion, this.scanHelperProtocolVersion, envelope),
            diagnostics: envelope?.diagnostics,
          })
          return
        }
        if (partial) {
          const failure = terminalError ?? {
            code: streamIncomplete ? "scan_result_stream_incomplete" : "scan_partial_failure",
            phase: "scan",
            severity: "warning",
            message: "扫描未完整结束，且没有可安全导入的结果。",
          }
          this.applyScannerFailure(failure, { phase: "scan", context: "scan" })
          return
        }

        this.scanStatus = "complete"
        this.scanFailure = null
        this.scanErrorContext = ""
        this.scanMessage = "扫描完成，未扫描到驱动盘"
        this.scanProgressText = "扫描完成"
        finishActiveScanTelemetry("completed", {
          counters: envelope,
          versions: currentScannerVersions(scanner, this.scanHelperVersion, this.scanHelperProtocolVersion, envelope),
          diagnostics: envelope?.diagnostics,
        })
        return
      }

      this.scanStatus = partial && !expectedNonLevel15Stop && !expectedLimitStop ? "warning" : "complete"
      this.scanFailure = null
      this.scanErrorContext = ""
      this.scanMessage = expectedNonLevel15Stop
        ? "检测到非 15 级驱动盘，扫描已按设置停止，正在安全导入已识别结果"
        : expectedLimitStop ? "已达到扫描数量上限，正在导入已识别结果"
          : partial ? "扫描未完整结束，正在安全导入已识别结果" : "扫描完成，正在导入仓库"
      this.scanProgressText = this.scanMessage
      try {
        const { removeMissing, sourcePath, rarities, ownerId } = scanImportOptions(this.scanSession)
        const summary = await this.importScannerPayload(retainedItems, removeMissing, sourcePath, rarities, ownerId)
        if (summary?.reviewRequired) {
          this.scanSession = {
            ...this.scanSession,
            preview: summary.plan.preview,
            plan: summary.plan,
            importDraft: summary.draft,
            resolutions: {},
            imported: false,
            summary: summary.plan.summary,
          }
          this.scanRemoveMissing = false
          this.scanStatus = "review"
          this.scanFailure = null
          this.scanErrorContext = ""
          this.scanMessage = `扫描完成，发现 ${summary.plan.conflicts.length} 张疑似同盘，请确认处理方式`
          this.scanProgressText = this.scanMessage
          finishActiveScanTelemetry("completed", {
            counters: envelope,
            versions: currentScannerVersions(scanner, this.scanHelperVersion, this.scanHelperProtocolVersion, envelope),
            diagnostics: envelope?.diagnostics,
          })
          return
        }
        const refreshFailed = Boolean(this.importRefreshOwner && this.importRefreshOwner === ownerId)
        this.scanSession = {
          ...this.scanSession,
          preview: this.importPreview,
          imported: true,
          transactionId: this.importTransactionId,
          refreshFailed,
          importedAt: new Date().toISOString(),
          summary,
        }
        this.scanRemoveMissing = false

        if (refreshFailed && !partial) {
          this.scanStatus = "complete"
          this.scanFailure = null
          this.scanErrorContext = ""
          this.scanMessage = "驱动盘已导入，但页面刷新失败，请点击重新加载。"
          this.scanProgressText = this.scanMessage
          finishActiveScanTelemetry("completed", {
            counters: envelope,
            versions: currentScannerVersions(scanner, this.scanHelperVersion, this.scanHelperProtocolVersion, envelope),
            diagnostics: envelope?.diagnostics,
          })
          return
        }

        if (expectedNonLevel15Stop || expectedLimitStop) {
          this.scanStatus = "complete"
          this.scanFailure = null
          this.scanErrorContext = ""
          this.scanMessage = expectedLimitStop
            ? `已达到扫描数量上限，已导入 ${retainedItems.length} 件，未删除旧盘`
            : `检测到非 15 级驱动盘，已按设置停止并安全导入 ${retainedItems.length} 件，未删除缺失`
          this.scanProgressText = this.scanMessage
          finishActiveScanTelemetry("completed", {
            counters: envelope,
            versions: currentScannerVersions(scanner, this.scanHelperVersion, this.scanHelperProtocolVersion, envelope),
            diagnostics: envelope?.diagnostics,
          })
          return
        }

        if (partial) {
          const baseFailure = terminalError ?? {
            code: streamIncomplete ? "scan_result_stream_incomplete" : "scan_partial_failure",
            phase: "scan",
            severity: "warning",
            message: failedCount > 0
              ? `扫描已结束，但有 ${failedCount} 个驱动盘识别失败。`
              : terminalCode === "non_level_15_stop"
                ? "检测到非 15 级驱动盘，扫描已按设置停止。"
                : "扫描未完整结束。",
          }
          const originalMessage = String(baseFailure.message ?? "扫描未完整结束。")
          this.applyScannerFailure({
            ...baseFailure,
            phase: "scan",
            severity: "warning",
            message: `${originalMessage} 已安全导入 ${retainedItems.length} 件，未删除缺失。`,
            details: {
              ...(baseFailure.details ?? {}),
              retained: retainedItems.length,
              failed: failedCount,
              streamIncomplete,
              terminationCode: terminalCode,
            },
          }, { phase: "scan", context: "scan" })
          this.scanProgress = envelope
          this.scanProgressPercent = 100
          this.scanProgressText = `已安全导入 ${retainedItems.length} 件，未删除缺失`
          this.scanMessage = this.scanProgressText
          return
        }

        this.scanStatus = "complete"
        this.scanMessage = `扫描导入完成：新增 ${summary?.added ?? 0}，更新 ${summary?.updated ?? 0}，未变 ${summary?.skipped ?? 0}`
        this.scanProgressText = "扫描完成，已导入"
        finishActiveScanTelemetry("completed", {
          counters: envelope,
          versions: currentScannerVersions(scanner, this.scanHelperVersion, this.scanHelperProtocolVersion, envelope),
          diagnostics: envelope?.diagnostics,
        })
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        this.scanSession = { ...this.scanSession, error: message }
        this.applyScannerFailure({
          code: "import_failed",
          phase: "import",
          details: { ...(envelope?.diagnostics ?? {}), importMessage: message, retained: retainedItems.length },
        }, { phase: "import", context: "scan" })
      }
    },
    bindScannerEvents() {
      const activeScanner = this.ensureScannerBridge()
      activeScanner.onLauncherProgress = (progress: any) => {
        if (scanner !== activeScanner || this.scanActiveRequest) return
        this.applyLauncherProgress(progress)
      }
      activeScanner.onHelperUpdateProgress = (progress: any) => {
        if (scanner !== activeScanner) return
        this.applyHelperUpdateProgress(progress)
      }
      activeScanner.onScannerReady = (scannerInfo: any = {}) => {
        if (scanner !== activeScanner) return
        this.scanConfigAvailable = true
        this.scanScannerVersion = String(
          scannerInfo?.version ?? scannerInfo?.appVersion ?? activeScanner.scannerVersion ?? this.scanScannerVersion,
        )
        if (this.scanStartPending || this.scanActiveRequest || this.scanFinalizing) return
        this.scanStatus = "ready"
        this.scanFailure = null
        this.scanErrorContext = ""
        this.scanMessage = "已连接，可以开始扫描"
        this.scanProgressPercent = 100
        this.scanProgressText = "OCR 扫描器已准备"
      }
      activeScanner.onHeartbeat = () => {
        if (scanner !== activeScanner || !this.scanActiveRequest) return
        this.scanLastHeartbeatAt = Date.now()
      }
      activeScanner.onStopAck = () => {
        if (scanner !== activeScanner || !this.scanActiveRequest) return
        this.scanStatus = "stopping"
        this.scanMessage = "扫描器正在停止…"
        this.scanProgressText = this.scanMessage
      }
      activeScanner.onProgress = (progress: any) => {
        if (scanner !== activeScanner || !this.scanActiveRequest) return
        const total = Number(progress?.queued) || 1
        const completed = Number(progress?.completed) || 0
        const failed = Number(progress?.failed) || 0
        const percent = total > 0 ? ((completed + failed) / total) * 100 : 0
        this.scanStatus = "scanning"
        this.scanErrorContext = ""
        this.scanFailure = null
        this.scanLastHeartbeatAt = Date.now()
        this.scanLastProgressAt = Date.now()
        this.scanProgress = progress
        this.scanProgressPercent = Math.min(100, Math.max(0, percent))
        this.scanProgressText = progress?.message ?? `访问 ${progress?.visited ?? 0} / 完成 ${completed} / 失败 ${failed}`
        this.scanMessage = this.scanProgressText
      }
      activeScanner.onComplete = async (payload: any) => {
        if (scanner !== activeScanner) return
        await this.finalizeScanTerminal(payload)
      }
      activeScanner.onError = async (error: any) => {
        if (scanner !== activeScanner) return
        if (invalidatesAdminRequest(String(error?.code ?? ""))) this.clearAdminRequest()
        this.scanConnected = Boolean(scanner?.connected)
        if (this.scanHelperOutdated) {
          this.applyScannerFailure({
            code: "helper_outdated",
            phase: "helper",
            message: `当前扫描助手 v${this.scanHelperVersion} 版本过低，请更新到 v${REQUIRED_HELPER_VERSION}。`,
          }, { phase: "helper", context: "helper-outdated" })
          if (!this.scanHelperCanSelfUpdate) {
            this.scanHelperUpgradeMode = "legacy-manual"
            this.startScannerPolling()
          }
          return
        }
        if (!this.scanActiveRequest) {
          if (!this.scanStartPending && this.scanRunNonce > 0 && this.scanTerminalHandledNonce === this.scanRunNonce) return
          this.applyScannerFailure(error, { phase: "prepare", context: "prepare" })
          return
        }
        await this.finalizeScanTerminal(error, error)
      }
      activeScanner.onDiagnostics = (diagnostics: any) => {
        if (scanner !== activeScanner) return
        this.scanDiagnostics = diagnostics
      }
      activeScanner.onDisconnect = async (error: any) => {
        if (scanner !== activeScanner) return
        this.scanConnected = false
        this.cancelScannerPreparation()
        if (["legacy-manual", "manual-download", "self-updating", "awaiting-restart"].includes(this.scanHelperUpgradeMode)) {
          return
        }
        const duringScan = ["scanning", "stopping"].includes(this.scanStatus)
          || Array.isArray(error?.retainedItems) && error.retainedItems.length > 0
        if (duringScan) {
          await this.finalizeScanTerminal(error, error ?? { code: "helper_disconnected", phase: "scan" })
          return
        }
        this.applyScannerFailure(error ?? { code: "helper_disconnected" }, { phase: "helper", context: "helper-missing" })
      }
    },
    async updateOutdatedHelper() {
      this.clearAdminRequest()
      this.cancelScanStartConfirmation()
      const activeScanner = this.ensureScannerBridge()
      if (!activeScanner.connected || !this.scanHelperCanSelfUpdate) {
        this.scanHelperUpgradeMode = "legacy-manual"
        this.applyScannerFailure({
          code: "helper_outdated",
          phase: "helper",
          message: `扫描助手 ${this.scanHelperVersion ? `v${this.scanHelperVersion}` : "旧版"} 需要下载新版安装器完成一次更新。`,
        }, { phase: "helper", context: "helper-outdated" })
        if (!this.scanPolling) this.startScannerPolling()
        return
      }

      this.stopScannerPolling()
      this.scanHelperUpgradeMode = "self-updating"
      this.scanHelperUpdateStartedAt = Date.now()
      this.applyHelperUpdateProgress({ stage: "manifest", percent: 8, message: "正在检查更新…" })
      try {
        const response = await activeScanner.updateHelper()
        if (!response?.restarting) {
          throw new Error(`更新清单未提供 ${REQUIRED_HELPER_VERSION} 或更高版本，请手动下载最新版。`)
        }
        this.scanHelperUpgradeMode = "awaiting-restart"
        this.scanConnected = false
        this.scanProgressPercent = 100
        this.scanProgressText = `新版（v${response.availableVersion}）已就绪，正在重启并重新连接…`
        this.scanMessage = this.scanProgressText
        activeScanner.disconnect()
        this.startScannerPolling()
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        this.scanHelperUpgradeMode = "self-update-failed"
        this.applyScannerFailure({
          ...(error && typeof error === "object" ? error : {}),
          code: "helper_update_failed",
          phase: "helper",
          message: `自动更新失败：${message}`,
        }, { phase: "helper", context: "helper-outdated" })
      }
    },
    async confirmPendingHelperUpdate(hello: any = {}) {
      const activeScanner = this.ensureScannerBridge()
      const helperUpdate = hello?.helperUpdate ?? activeScanner.helperUpdate
      if (helperUpdate?.state !== "pending_confirmation" || !helperUpdate?.transactionId) {
        return true
      }

      this.scanHelperUpgradeMode = "confirming"
      this.scanStatus = "preparing"
      this.scanProgressPercent = 100
      this.scanProgressText = "新版扫描助手已启动，正在确认更新…"
      this.scanMessage = this.scanProgressText
      try {
        await confirmPendingHelperUpdateOnBridge(activeScanner, hello, {
          minVersion: REQUIRED_HELPER_VERSION,
          minProtocolVersion: 4,
        })
        this.scanProgressText = "扫描助手已更新，正在准备扫描组件…"
        this.scanMessage = this.scanProgressText
        return true
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        this.scanHelperUpgradeMode = "self-update-failed"
        this.applyScannerFailure({
          ...(error && typeof error === "object" ? error : {}),
          code: "helper_update_confirmation_failed",
          phase: "helper",
          message: `更新确认失败：${message}`,
          remedy: "旧版助手会自动恢复，请稍候重试更新。",
        }, { phase: "helper", context: "helper-outdated" })
        return false
      }
    },
    async prepareConnectedScanner(hello: any = {}) {
      const activeScanner = this.ensureScannerBridge()
      const actionNonce = this.scanActionNonce
      const connectionEpoch = activeScanner.connectionEpoch
      markHelperEverConnected()
      this.scanConnected = true
      this.scanStatus = "preparing"
      this.scanErrorContext = ""
      this.scanFailure = null
      this.scanProgress = null
      this.scanProgressPercent = 12
      const helperVersion = String(hello?.version ?? activeScanner.helperVersion ?? "")
      const helperProtocolVersion = Number(hello?.protocolVersion ?? activeScanner.protocolVersion ?? 0)
      this.scanHelperVersion = helperVersion ?? ""
      this.scanHelperProtocolVersion = helperProtocolVersion
      this.scanScannerVersion = String(
        hello?.scanner?.version ?? hello?.scanner?.appVersion ?? activeScanner.scannerVersion ?? this.scanScannerVersion,
      )
      if (this.scanHelperOutdated) {
        this.scanErrorContext = "helper-outdated"
        if (["legacy-manual", "manual-download"].includes(this.scanHelperUpgradeMode)) {
          this.applyScannerFailure({
            code: "helper_outdated",
            phase: "helper",
            message: `当前扫描助手 ${helperVersion ? `v${helperVersion}` : "旧版"} 需要更新到 v${REQUIRED_HELPER_VERSION}。下载后运行安装器，完成后会自动连接。`,
          }, { phase: "helper", context: "helper-outdated" })
          if (!this.scanPolling) this.startScannerPolling()
          return
        }
        if (this.scanHelperUpgradeMode === "awaiting-restart") {
          if (Date.now() - this.scanHelperUpdateStartedAt <= 60_000) {
            this.scanStatus = "downloading"
            this.scanProgressPercent = 100
            this.scanProgressText = "正在等待新版扫描助手启动…"
            this.scanMessage = this.scanProgressText
            activeScanner.disconnect()
            if (!this.scanPolling) this.startScannerPolling()
            return
          }
          this.scanHelperUpgradeMode = "self-update-failed"
          this.applyScannerFailure({
            code: "helper_update_failed",
            phase: "helper",
            message: "新版扫描助手未能在 60 秒内启动。",
          }, { phase: "helper", context: "helper-outdated" })
          return
        }
        if (this.scanHelperUpgradeMode === "self-update-failed") {
          this.applyScannerFailure({
            code: "helper_update_failed",
            phase: "helper",
            message: "自动更新未完成，旧版助手已恢复。",
          }, { phase: "helper", context: "helper-outdated" })
          return
        }
        if (this.scanHelperCanSelfUpdate) {
          await this.updateOutdatedHelper()
          return
        }
        this.scanHelperUpgradeMode = "legacy-manual"
        this.applyScannerFailure({
          code: "helper_outdated",
          phase: "helper",
          message: `当前扫描助手 ${helperVersion ? `v${helperVersion}` : "旧版"} 需要更新到 v${REQUIRED_HELPER_VERSION}。下载后运行安装器，完成后会自动连接。`,
        }, { phase: "helper", context: "helper-outdated" })
        if (!this.scanPolling) this.startScannerPolling()
        return
      }

      if (!await this.confirmPendingHelperUpdate(hello)) {
        return
      }
      if (scanner !== activeScanner || actionNonce !== this.scanActionNonce || connectionEpoch !== activeScanner.connectionEpoch) return

      this.stopScannerPolling()
      this.scanHelperUpgradeMode = ""
      this.scanHelperUpdateStartedAt = 0
      this.scanProgressText = "正在检查扫描器版本..."
      this.scanMessage = "已连接，正在准备 OCR 扫描器..."
      try {
        const scannerInfo = await activeScanner.ensureScanner()
        if (scanner !== activeScanner || actionNonce !== this.scanActionNonce || connectionEpoch !== activeScanner.connectionEpoch || !activeScanner.connected) return
        this.scanConfigAvailable = true
        this.scanScannerVersion = String(
          scannerInfo?.version ?? scannerInfo?.appVersion ?? activeScanner.scannerVersion ?? this.scanScannerVersion,
        )
        this.scanStatus = "ready"
        this.scanProgress = null
        this.scanProgressPercent = null
        this.scanProgressText = ""
        this.scanMessage = `扫描助手已连接${hello?.version ? ` · ${hello.version}` : ""}`
      } catch (error) {
        if (scanner !== activeScanner || actionNonce !== this.scanActionNonce) return
        this.scanConnected = activeScanner.connected
        this.applyScannerFailure(error, { phase: "prepare", context: "prepare" })
      }
    },
    async retryHelperUpgrade() {
      if (this.scanHelperCanSelfUpdate) {
        await this.updateOutdatedHelper()
        return
      }
      this.scanHelperUpgradeMode = "legacy-manual"
      this.applyScannerFailure({ code: "helper_outdated", phase: "helper" }, { phase: "helper", context: "helper-outdated" })
      if (!this.scanPolling) this.startScannerPolling()
    },
    waitForManualHelperUpgrade() {
      this.scanHelperUpgradeMode = this.scanHelperCanSelfUpdate ? "manual-download" : "legacy-manual"
      this.applyScannerFailure({
        code: "helper_outdated",
        phase: "helper",
        message: "下载后请运行新版安装器，完成后会自动连接。",
      }, { phase: "helper", context: "helper-outdated" })
      if (!this.scanPolling) this.startScannerPolling()
    },
    startScannerPolling(options: { launchDeadline?: boolean } = {}) {
      this.stopScannerPolling()
      this.scanPolling = true
      let polling = false
      const timer = setInterval(async () => {
        if (polling || scanPollTimer !== timer || !this.scanPolling) return
        polling = true
        const activeScanner = this.ensureScannerBridge()
        const actionNonce = this.scanActionNonce
        this.bindScannerEvents()
        try {
          const hello = await activeScanner.connect()
          if (scanner !== activeScanner || actionNonce !== this.scanActionNonce || scanPollTimer !== timer || !this.scanPolling) return
          await this.prepareConnectedScanner(hello)
        } catch (error) {
          if (scanner !== activeScanner || actionNonce !== this.scanActionNonce || scanPollTimer !== timer || !this.scanPolling) return
          this.applyTerminalScannerConnectionError(error)
        } finally {
          polling = false
        }
      }, HELPER_POLL_INTERVAL_MS)
      scanPollTimer = timer
      if (options.launchDeadline) {
        helperLaunchTimer = setTimeout(() => {
          this.scanConnected = false
          this.applyScannerFailure({ code: "helper_launch_timeout", phase: "connect" }, {
            phase: "connect",
            context: "helper-missing",
          })
        }, HELPER_LAUNCH_TIMEOUT_MS)
      }
    },
    async openScannerPanel() {
      this.loadScanPreferences()
      void loadHelperManifest()
      if (this.scanStatus === "review" || scanner?.scanning || (this.scanConnected && this.scanStatus === "ready")) {
        return
      }
      await this.connectScanner()
    },
    closeScannerPanel() {
      this.scanAccountWarning = ""
      this.stopScannerPolling()
      const preserveReview = this.scanStatus === "review"
      const preserveHelperUpgrade = this.scanHelperUpdating || isHelperUpdateActiveForBridge(scanner)
      if (scanner && !scanner.scanning && !isPacketCaptureActiveForBridge(scanner) && !preserveHelperUpgrade) {
        this.cancelScannerPreparation()
        this.scanRequiresElevation = false
        scanner.disconnect()
        scanner = null
        this.scanConnected = false
      }
      if (preserveReview || preserveHelperUpgrade) return
      if (this.scanStatus !== "complete" && this.scanStatus !== "scanning") {
        this.scanStatus = "idle"
        this.scanMessage = ""
        this.scanProgress = null
        this.scanProgressText = ""
        this.scanProgressPercent = null
        this.scanErrorContext = ""
        this.scanFailure = null
      }
    },
    async connectScanner() {
      const activeScanner = this.ensureScannerBridge()
      const actionNonce = this.scanActionNonce
      if (!activeScanner.connected) this.clearAdminRequest()
      this.bindScannerEvents()
      this.stopScannerPolling()
      this.scanStatus = "connecting"
      this.scanErrorContext = ""
      this.scanFailure = null
      this.scanMessage = "正在连接扫描助手"
      this.scanProgress = null
      this.scanProgressText = ""
      this.scanProgressPercent = null
      this.scanConnected = false
      lastFailureTelemetryKey = ""
      try {
        const hello = await activeScanner.connect()
        if (scanner !== activeScanner || actionNonce !== this.scanActionNonce) return
        await this.prepareConnectedScanner(hello)
      } catch (error) {
        if (scanner !== activeScanner || actionNonce !== this.scanActionNonce) return
        if (this.applyTerminalScannerConnectionError(error)) {
          return
        }
        activeScanner.launchHelper()
        this.scanStatus = "waiting-helper"
        this.scanErrorContext = "helper-missing"
        this.scanFailure = null
        this.scanMessage = "未检测到扫描助手。请下载并运行 Helper；如果已安装，浏览器会尝试自动唤起。"
        this.startScannerPolling({ launchDeadline: true })
      }
    },
    launchScannerHelper() {
      const activeScanner = this.ensureScannerBridge()
      this.bindScannerEvents()
      activeScanner.launchHelper()
      this.scanConnected = false
      this.scanStatus = "waiting-helper"
      this.scanErrorContext = "helper-missing"
      this.scanFailure = null
      this.scanMessage = "已请求打开扫描助手，正在等待连接..."
      this.startScannerPolling({ launchDeadline: true })
    },
    selectedScanRarities() {
      return ["S"]
    },
    async prepareScannerAction(kind: "restart_elevated" | "repair" | "retry") {
      if (this.scanStartPending || this.scanFinalizing || this.scanStatus === "review" || scanner?.scanning) return
      const actionNonce = ++this.scanActionNonce
      this.scanStartPending = true
      this.cancelScanStartConfirmation()
      const expectedOwner = useAccountStore().currentOwnerId ?? "default"
      // Preparation can clear diagnostics while a retained import still has a retry.
      const retained = this.scanFailure?.code === "import_failed" && this.scanSession
        ? { session: this.scanSession, failure: this.scanFailure, message: this.scanMessage }
        : null
      const rejectChangedTarget = () => {
        this.rejectChangedScanTarget()
        if (retained && this.scanSession === retained.session) {
          this.scanStatus = "error"
          this.scanErrorContext = "scan"
          this.scanFailure = retained.failure
          this.scanMessage = retained.message
        }
      }
      this.scanAccountWarning = ""
      if (kind !== "retry") this.clearAdminRequest()
      if (kind === "repair") this.scanRequiresElevation = false
      if (kind === "restart_elevated") this.scanRequiresElevation = true
      const activeScanner = this.ensureScannerBridge()
      let connectionEpoch = activeScanner.connectionEpoch
      try {
        if (!activeScanner.connected) {
          await this.connectScanner()
          if (actionNonce !== this.scanActionNonce || scanner !== activeScanner || !activeScanner.connected || this.scanStatus !== "ready") return
        }
        connectionEpoch = activeScanner.connectionEpoch
        const obsolete = () => actionNonce !== this.scanActionNonce || scanner !== activeScanner
          || !activeScanner.connected || connectionEpoch !== activeScanner.connectionEpoch
        if (kind !== "repair") {
          const request = await this.captureScanRequest()
          if (obsolete()) return
          if (!this.scanTargetMatches(expectedOwner, request.ownerId)) return rejectChangedTarget()
        }
        this.scanStatus = "preparing"
        this.scanFailure = null
        this.scanErrorContext = ""
        this.scanProgressPercent = 12
        this.scanProgressText = kind === "repair" ? "正在重新下载并修复扫描器..."
          : kind === "restart_elevated" ? "正在请求管理员启动，请处理 Windows 授权提示..." : "正在准备扫描器..."
        this.scanMessage = this.scanProgressText
        if (kind === "restart_elevated") await activeScanner.restartScannerElevated()
        else if (kind === "repair") await activeScanner.repairScanner()
        else await activeScanner.ensureScanner()
        if (actionNonce !== this.scanActionNonce || scanner !== activeScanner
          || !activeScanner.connected || connectionEpoch !== activeScanner.connectionEpoch) return
        if (kind !== "repair") {
          const request = await this.captureScanRequest()
          if (obsolete()) return
          if (!this.scanTargetMatches(expectedOwner, request.ownerId)) return rejectChangedTarget()
        }
        if (kind === "restart_elevated") {
          this.scanAdminRequestCompleted = true
          this.scanAdminRequestEpoch = connectionEpoch
        }
        this.scanStatus = "ready"
        this.scanFailure = null
        this.scanErrorContext = ""
        this.scanProgressPercent = null
        this.scanProgressText = ""
        this.scanMessage = "扫描器已准备，请确认设置后点击“开始扫描”。"
      } catch (error) {
        if (actionNonce !== this.scanActionNonce || scanner !== activeScanner) return
        this.clearAdminRequest()
        this.scanConnected = activeScanner.connected
        this.applyScannerFailure(error, { phase: "prepare", context: "prepare" })
      } finally {
        if (actionNonce === this.scanActionNonce) this.scanStartPending = false
      }
    },
    async startScan() {
      if (this.scanStartupRecovery) {
        await this.retryScannerStartup()
        return
      }
      await this.beginScanRequest(null)
    },
    async retryScannerStartup() {
      if (this.scanStartPending || this.scanFinalizing || this.scanStatus === "review" || scanner?.scanning) return
      // The current checkbox is authoritative for these recovery actions.
      // A cancelled one-off admin launch must not override an unchecked option.
      if (!this.scanRunAsAdmin) this.scanRequiresElevation = false
      await this.prepareScannerAction(this.scanRunAsAdmin ? "restart_elevated" : "retry")
    },
    async beginScanRequest(confirmedRequest: ScanRequestSnapshot | null = null) {
      if (this.scanStartPending || this.scanFinalizing || (this.scanActiveRequest && scanner?.scanning)) return
      if (this.scanStatus === "review") {
        this.scanMessage = "请先确认或放弃当前扫描导入。"
        return
      }
      if (isPacketCaptureActiveForBridge(scanner)) {
        this.applyScannerFailure({
          code: "capture_busy",
          phase: "scan",
          message: "抓包读取正在进行中，请先取消抓包后再启动屏幕扫描。",
        }, { phase: "scan", context: "scan" })
        return
      }
      if ((this.scanRunAsAdmin || this.scanRequiresElevation) && !this.hasPreparedAdminRequest()) {
        await this.prepareScannerAction("restart_elevated")
        return
      }
      // Bind the account before connecting. A second tab can change the persisted
      // selection while this modal deliberately keeps the visible account.
      this.scanAccountWarning = ""
      const expectedOwner = confirmedRequest?.ownerId ?? useAccountStore().currentOwnerId ?? "default"
      const actionNonce = ++this.scanActionNonce
      this.scanStartPending = true
      const activeScanner = this.ensureScannerBridge()
      try {
        if (!activeScanner.connected) await this.connectScanner()
        if (actionNonce !== this.scanActionNonce || scanner !== activeScanner || !activeScanner.connected || this.scanHelperOutdated) return
        const connectionEpoch = activeScanner.connectionEpoch
        const request = await this.captureScanRequest()
        if (actionNonce !== this.scanActionNonce || scanner !== activeScanner
          || !activeScanner.connected || connectionEpoch !== activeScanner.connectionEpoch) return
        if (!this.scanTargetMatches(expectedOwner, request.ownerId)) return this.rejectChangedScanTarget()
        if (!this.hasPreparedAdminRequest()) await activeScanner.ensureScanner()
        if (actionNonce !== this.scanActionNonce || scanner !== activeScanner
          || !activeScanner.connected || connectionEpoch !== activeScanner.connectionEpoch) return
        const currentRequest = await this.captureScanRequest()
        if (actionNonce !== this.scanActionNonce || scanner !== activeScanner
          || !activeScanner.connected || connectionEpoch !== activeScanner.connectionEpoch) return
        if (!this.scanTargetMatches(expectedOwner, currentRequest.ownerId)) return this.rejectChangedScanTarget()
        if (JSON.stringify(currentRequest) !== JSON.stringify(request)
          || (confirmedRequest && JSON.stringify(confirmedRequest) !== JSON.stringify(request))) {
          this.cancelScanStartConfirmation()
          this.scanStatus = "warning"
          this.scanConfigAvailable = true
          this.scanMessage = "扫描设置或目标账号已变化，请检查设置后重新开始。"
          return
        }
        if (request.removeMissing && !confirmedRequest) {
          this.scanDeleteConfirmation = request
          this.scanStatus = "ready"
          return
        }
        this.cancelScanStartConfirmation()
        this.scanActiveRequest = request
        this.scanSession = null
        const rarities = this.selectedScanRarities()
        const client = SCAN_CLIENTS[request.client] ?? SCAN_CLIENTS.local
        this.scanStatus = "scanning"
        this.scanErrorContext = ""
        this.scanFailure = null
        this.scanMessage = "正在扫描驱动盘"
        this.scanProgress = null
        this.scanProgressText = "准备中..."
        this.scanProgressPercent = 0
        this.scanLastHeartbeatAt = Date.now()
        this.scanLastProgressAt = Date.now()
        this.scanRunNonce += 1
        this.scanTerminalHandledNonce = -1
        lastFailureTelemetryKey = ""
        activeScanTelemetry = createScanTelemetrySession({
          client: request.client,
          settings: {
            rarities,
            maxItems: request.maxItems,
            stopAtNonLevel15: request.stopAtNonLevel15,
          },
          versions: currentScannerVersions(scanner, this.scanHelperVersion, this.scanHelperProtocolVersion),
        })
        activeScanner.startScan({
          maxItems: request.maxItems,
          rarities,
          stopAtNonLevel15: request.stopAtNonLevel15,
          processName: client.processName,
          visualProfileClient: client.visualProfileClient,
          visualProfileQuality: "current",
          // Cloud templates misclassified a live 1080p substat; use verified ordinary OCR.
          fastMode: request.client !== "cloud",
          captureMode: "dxgi",
          profileRouting: "strict",
          overlapConflictMode: request.client === "cloud" ? "recheck" : "recover",
          panelAcceptMode: "safe",
          panelStabilityMode: request.client === "cloud" ? "panel" : "text-core",
          scrollAcceptMode: request.client === "cloud" ? "safe" : "early-one-row",
          postScrollPanelAcceptMode: "safe",
          panelMinAcceptFloorMs: 120,
        })
        void startedScanTelemetryEvent(activeScanTelemetry)
      } catch (error) {
        if (actionNonce !== this.scanActionNonce || scanner !== activeScanner) return
        this.scanActiveRequest = null
        this.scanConnected = activeScanner.connected
        const message = error instanceof Error ? error.message : String(error)
        this.applyScannerFailure({
          ...(error && typeof error === "object" ? error : {}),
          code: (error as any)?.code || "prepare_failed",
          phase: (error as any)?.phase || "prepare",
          message,
        }, {
          phase: "prepare",
          context: detectGameNotFound(message) ? "game-not-found" : "prepare",
        })
      } finally {
        if (actionNonce === this.scanActionNonce) this.scanStartPending = false
      }
    },
    stopScan() {
      scanner?.stopScan()
      this.scanStatus = "stopping"
      this.scanErrorContext = ""
      this.scanFailure = null
      this.scanMessage = "正在停止扫描…"
      this.scanProgressText = this.scanMessage
    },
    async importRetainedScan(partial = false) {
      if (this.scanFinalizing || this.scanStartPending || this.scanActiveRequest) return
      const session = this.scanSession
      if (session?.imported || this.importApplying) return
      const payload = session?.payload
      if (!Array.isArray(payload)) {
        this.applyScannerFailure({ code: "scan_result_invalid", phase: "scan" }, { phase: "scan" })
        return
      }
      this.scanFinalizing = true
      try {
        const { removeMissing, sourcePath, rarities, ownerId, partial: safePartial } = scanImportOptions(session, true, partial)
        const summary = await this.importScannerPayload(payload, removeMissing, sourcePath, rarities, ownerId)
        if (this.scanSession !== session) return
        if (summary?.reviewRequired) {
          this.scanSession = {
            ...this.scanSession,
            preview: summary.plan.preview,
            plan: summary.plan,
            importDraft: summary.draft,
            resolutions: {},
            imported: false,
            summary: summary.plan.summary,
            error: "",
          }
          this.scanStatus = "review"
          this.scanFailure = null
          this.scanErrorContext = ""
          this.scanProgressPercent = 100
          this.scanProgressText = `发现 ${summary.plan.conflicts.length} 张疑似同盘，请确认处理方式`
          this.scanMessage = this.scanProgressText
          return
        }
        const refreshFailed = this.importRefreshOwner === ownerId
        this.scanSession = {
          ...this.scanSession,
          preview: this.importPreview,
          imported: true,
          partial: safePartial,
          refreshFailed,
          transactionId: this.importTransactionId,
          importedAt: new Date().toISOString(),
          summary,
          error: "",
        }
        this.scanStatus = "complete"
        this.scanFailure = null
        this.scanErrorContext = ""
        this.scanProgressPercent = 100
        if (refreshFailed && !safePartial) {
          this.scanMessage = "驱动盘已导入，但页面刷新失败，请点击重新加载。"
          this.scanProgressText = this.scanMessage
          return
        }
        this.scanProgressText = safePartial ? "已导入可识别结果，未删除缺失" : "扫描完成，已导入"
        this.scanMessage = safePartial
          ? `已安全导入可识别结果：新增 ${summary?.added ?? 0}，更新 ${summary?.updated ?? 0}，未删除缺失`
          : `扫描结果重新导入完成：新增 ${summary?.added ?? 0}，更新 ${summary?.updated ?? 0}`
      } catch (error) {
        if (this.scanSession !== session) return
        const message = error instanceof Error ? error.message : String(error)
        this.scanSession = { ...this.scanSession, error: message }
        this.applyScannerFailure({
          code: "import_failed",
          phase: "import",
          details: { importMessage: message },
        }, {
          phase: "import",
          context: "scan",
        })
      } finally {
        this.scanFinalizing = false
      }
    },
    async handleScannerFailureAction(kind: string) {
      const activeScanner = this.ensureScannerBridge()
      if (kind === "open_logs") {
        activeScanner.openLogFolder()
        return
      }
      if (kind === "copy_diagnostics") {
        activeScanner.requestDiagnostics()
        return
      }
      if (kind === "download_helper") {
        window.open(this.scanHelperDownloadUrl, "_blank")
        return
      }
      if (kind === "retry_connect") {
        await this.connectScanner()
        return
      }
      if (kind === "update_helper") {
        await this.retryHelperUpgrade()
        return
      }
      if (kind === "retry_import") {
        await this.importRetainedScan(false)
        return
      }
      if (kind === "import_partial") {
        await this.importRetainedScan(true)
        return
      }
      if (kind === "retry" && this.scanStartupRecovery) {
        await this.retryScannerStartup()
        return
      }
      if (kind === "retry_scan" || (kind === "retry" && this.scanFailure?.phase === "scan")) {
        await this.startScan()
        return
      }

      await this.prepareScannerAction(kind === "restart_elevated" || kind === "repair" ? kind : "retry")
    },
    scannerDiagnosticText() {
      return JSON.stringify({
        failure: this.scanFailure,
        helper: this.scanDiagnostics,
        helperVersion: this.scanHelperVersion,
        helperProtocolVersion: this.scanHelperProtocolVersion,
        scannerVersion: this.scanScannerVersion,
        progress: this.scanProgress,
        lastHeartbeatAt: this.scanLastHeartbeatAt,
        lastProgressAt: this.scanLastProgressAt,
      }, null, 2)
    },
  },
})
