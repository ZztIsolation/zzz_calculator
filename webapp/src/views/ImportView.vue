<script setup lang="ts">
import { importSelection, previewSelection } from "@/runtime/importSelection"
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from "vue"
import { routeLocationKey } from "vue-router"
import {
  NAlert,
  NButton,
  NCard,
  NCheckbox,
  NInput,
  NModal,
  NSpin,
  NTag,
  useMessage,
} from "naive-ui"
import {
  ArrowLeftRight,
  ChevronDown,
  ChevronRight,
  Download,
  Eye,
  RefreshCw,
  RotateCcw,
  X,
} from "lucide-vue-next"
import AccountSnapshotImportPanel from "@/components/AccountSnapshotImportPanel.vue"
import ConfirmDialog from "@/components/ConfirmDialog.vue"
import DriveDiscConflictResolver from "@/components/DriveDiscConflictResolver.vue"
import DriveDiscImportUndo from "@/components/DriveDiscImportUndo.vue"
import DriveDiscSourceTags from "@/components/DriveDiscSourceTags.vue"
import ImageAvatar from "@/components/ImageAvatar.vue"
import { useAccountStore } from "@/stores/account"
import { useAppConfigStore } from "@/stores/app-config"
import { useBuildStore } from "@/stores/build"
import { useCatalogStore } from "@/stores/catalog"
import { requireImportReadback } from "@/utils/importRefresh"
import { useInventoryStore } from "@/stores/inventory"
import { usePacketCaptureStore } from "@/stores/packet-capture"
import {
  readMergedAccountSyncSummary,
  type MergedAccountSyncSummary,
  type SyncedAgentSummaryItem,
} from "@/utils/accountSyncSummary"
import { thumbnailForAgent } from "@/utils/assets"
import {
  applyEnkaImportPlan,
  backfillCurrentEnkaHistory,
  currentEnkaBinding,
  importEnkaShowcase,
  planEnkaRebind,
  applyPlannedEnkaRebind,
  planEnkaImport,
  type EnkaRequestError,
} from "@/utils/enkaImport"
import { labelOf, skillCategoryLabel } from "@/utils/format"
import {
  hasCommittedEnkaUndo,
  recoverPendingEnkaImport,
  undoLastEnkaImport,
} from "@runtime/enka-import-transaction"
import { broadcastAppDataSync } from "@runtime/cross-tab-sync"

const route = inject(routeLocationKey, null)
const catalogStore = useCatalogStore()
const appConfigStore = useAppConfigStore()
const buildStore = useBuildStore()
const inventoryStore = useInventoryStore()
const accountStore = useAccountStore()
const packetCaptureStore = usePacketCaptureStore()
const message = useMessage()

const enkaImportEnabled = computed(() => Boolean(appConfigStore.config?.enkaImportEnabled))

const snapshotSectionRef = ref<HTMLElement | null>(null)
const uid = ref("")
const ownerId = ref("")
const binding = ref<any>(null)
const rebindEligibility = ref<any>({ allowed: false, code: "ENKA_NOT_BOUND" })
const rebindMode = ref(false)
const accountInitializing = ref(true)
const accountContextReady = ref(false)
const accountContextError = ref("")
const loading = ref(false)
const planning = ref(false)
const applying = ref(false)
const undoing = ref(false)
const canUndo = ref(false)
const showEnkaUndoConfirm = ref(false)
const syncedExpanded = ref(false)
const error = ref("")
const statusNotice = ref("")
const staleResultNotice = ref("")
const blockingErrors = ref<any[]>([])
const cooldownSeconds = ref(0)
const mappedAgents = ref<any[]>([])
const skippedAgents = ref<any[]>([])
const warnings = ref<string[]>([])
const importedHistory = ref<any>({ version: 1, backfillVersion: null, byAgent: {} })
const mergedSyncSummary = ref<MergedAccountSyncSummary>({
  ownerId: "",
  agents: [],
  playableCount: 0,
  teammateOnlyCount: 0,
})
const selectedIds = ref<string[]>([])
const previewPlan = shallowRef<any>(null)
const previewInput = shallowRef<any>(null)
const driveDiscResolutions = ref<Record<string, any>>({})
const loadedUid = ref("")
const loadedOwnerId = ref("")
const loadedPreviousUid = ref("")
const loadedIsRebind = ref(false)

let requestController: AbortController | null = null
let cooldownTimer: ReturnType<typeof setInterval> | null = null
let cooldownDeadline = 0
let showcaseRequestGeneration = 0
let resultContextGeneration = 0
let planRequestGeneration = 0
let accountContextGeneration = 0

const refreshPending = ref(false)
const resetBindingAfterRefresh = ref(false)
const retryingRefresh = ref(false)
const busy = computed(() => retryingRefresh.value || loading.value || planning.value || applying.value || undoing.value)
const accountLabel = computed(() => ownerId.value ? accountStore.ownerLabelById(ownerId.value) : null)
const accountUnavailable = computed(() => refreshPending.value || accountInitializing.value
  || !accountContextReady.value
  || accountStore.loadState !== "ready"
  || !ownerId.value
  || !accountLabel.value)
const controlsLocked = computed(() => busy.value || accountUnavailable.value || Boolean(previewPlan.value))
const loadedContextCurrent = computed(() => Boolean(loadedUid.value)
  && uid.value.trim() === loadedUid.value
  && ownerId.value === loadedOwnerId.value
  && accountStore.currentOwnerId === loadedOwnerId.value
  && loadedIsRebind.value === rebindMode.value
  && (!loadedIsRebind.value || loadedPreviousUid.value === String(binding.value?.uid ?? "")))
const hasReadResult = computed(() => Boolean(loadedUid.value) && loadedContextCurrent.value)
const selectedAgents = computed(() => loadedContextCurrent.value
  ? mappedAgents.value.filter(agent => selectedIds.value.includes(agent.agentId))
  : [])
const bindingMismatch = computed(() => binding.value?.uid
  && uid.value.trim()
  && binding.value.uid !== uid.value.trim()
  && !rebindMode.value)

const knownAgentsPool = computed<any[]>(() => {
  const known = (catalogStore as any).knownAgents
  if (Array.isArray(known) && known.length) return known
  return Array.isArray(catalogStore.displayAgents) ? catalogStore.displayAgents : []
})

function knownAgentFor(agentId: string) {
  const id = String(agentId ?? "").trim()
  if (!id) return null
  return knownAgentsPool.value.find((item: any) => String(item?.id ?? "") === id) ?? null
}

const displaySyncedAgents = computed<SyncedAgentSummaryItem[]>(() => {
  const byId = new Map<string, SyncedAgentSummaryItem>()
  for (const item of mergedSyncSummary.value.agents ?? []) {
    if (item?.agentId) byId.set(String(item.agentId), item)
  }
  const playableIdSet = new Set(
    (catalogStore.displayAgents ?? []).map((agent: any) => String(agent?.id ?? "").trim()).filter(Boolean),
  )
  for (const rawRecord of Object.values(importedHistory.value?.byAgent ?? {}) as any[]) {
    if (!rawRecord || typeof rawRecord !== "object") continue
    const id = String(rawRecord.agentId ?? "").trim()
    if (!id || byId.has(id)) continue
    const known = knownAgentFor(id)
    const isPlayable = playableIdSet.size > 0 ? playableIdSet.has(id) : !Boolean(rawRecord.teammateOnly)
    byId.set(id, {
      agentId: id,
      agentName: String(rawRecord.agentName || (known ? labelOf(known) : id)).trim() || id,
      sourceType: "enka",
      completeness: rawRecord.completeness === "partial" ? "partial" : "full",
      teammateOnly: Boolean(rawRecord.teammateOnly) || !isPlayable,
      lastImportedAt: rawRecord.lastImportedAt ? String(rawRecord.lastImportedAt) : null,
      uid: rawRecord.uid ? String(rawRecord.uid) : null,
      snapshot: rawRecord.snapshot && typeof rawRecord.snapshot === "object" ? rawRecord.snapshot : {},
    })
  }
  return [...byId.values()].sort((left, right) => {
    const leftPartial = left.completeness === "partial"
    const rightPartial = right.completeness === "partial"
    if (leftPartial !== rightPartial) return leftPartial ? 1 : -1
    if (left.teammateOnly !== right.teammateOnly) return left.teammateOnly ? 1 : -1
    const leftTime = Date.parse(String(left.lastImportedAt ?? "")) || 0
    const rightTime = Date.parse(String(right.lastImportedAt ?? "")) || 0
    if (leftTime !== rightTime) return rightTime - leftTime
    return left.agentName.localeCompare(right.agentName, "zh-CN")
  })
})

const playableSyncedAgents = computed(() => displaySyncedAgents.value.filter(item => !item.teammateOnly))
const teammateOnlySyncedAgents = computed(() => displaySyncedAgents.value.filter(item => item.teammateOnly))
const importedAgentIds = computed(() => new Set(displaySyncedAgents.value.map(item => String(item.agentId))))

const genericUndoJournal = computed(() => {
  const activeOwner = ownerId.value || accountStore.currentOwnerId || ""
  if (!activeOwner) return null
  const journal = (inventoryStore as any).store?.driveDiscImportState?.byOwner?.[activeOwner]?.undoJournal
  return journal?.status === "committed" ? journal : null
})
const undoRefreshPending = ref(false)
const hasGenericUndo = computed(() => undoRefreshPending.value || Boolean(genericUndoJournal.value))
const hasAnyUndoSlot = computed(() => canUndo.value || hasGenericUndo.value)
const genericUndoSourceText = computed(() => {
  const kind = String(genericUndoJournal.value?.kind ?? "").trim()
  const sourceKind = String(genericUndoJournal.value?.metadata?.source?.kind ?? "").trim()
  if (kind === "packet-capture" || (kind === "account-snapshot" && sourceKind === "packet-capture")) {
    return "上次 PC 抓包导入"
  }
  if (kind === "account-snapshot") return "上次单账号数据文件导入"
  if (kind === "ocr-scan" || kind === "scan" || kind === "scanner") return "上次驱动盘扫描导入"
  return "上次驱动盘数据导入"
})

function hasUnresolvedConflicts(plan: any): boolean {
  return Boolean(plan?.hasUnresolvedConflicts || (Array.isArray(plan?.conflicts) && plan.conflicts.length > 0))
}

function blockingErrorText(item: any): string {
  const code = String(item?.code ?? "")
  const messages: Record<string, string> = {
    INVALID_GAME_UID: "游戏 UID 格式无效，请重新输入后读取展柜。",
    LEGACY_ENKA_UID_MISMATCH: "检测到属于其他游戏 UID 的旧展柜数据，本次导入已停止。",
    AGENT_SOURCE_UID_MISSING: "角色数据缺少来源 UID，本次导入已停止。",
    AGENT_SOURCE_UID_MISMATCH: "角色数据的来源 UID 与本次读取不一致，本次导入已停止。",
    ENKA_PRESET_AGENT_MISMATCH: "部分展柜套装与所属角色不一致，本次导入已停止。",
    ENKA_DISC_AGENT_MISSING: "部分驱动盘缺少所属角色信息，本次导入已停止。",
    ENKA_DISC_AGENT_MISMATCH: "部分驱动盘与所属角色不一致，本次导入已停止。",
    ENKA_DISC_SOURCE_MISSING: "部分驱动盘缺少可验证的展柜来源，本次导入已停止。",
    ENKA_DISC_UID_MISSING: "部分驱动盘缺少来源 UID，本次导入已停止。",
    ENKA_DISC_UID_MISMATCH: "部分驱动盘的来源 UID 与本次读取不一致，本次导入已停止。",
    ENKA_DISC_IDENTITY_MISSING: "部分驱动盘缺少完整身份信息，本次导入已停止。",
    ENKA_EQUIPMENT_IDENTITY_CONFLICT: "同一驱动盘身份对应了互相矛盾的角色、槽位或套装，本次导入已停止。",
    ENKA_EQUIPMENT_IMMUTABLE_IDENTITY_CONFLICT: "已有驱动盘的固定身份信息与本次展柜数据矛盾，本次导入已停止。",
    ENKA_CANONICAL_ID_COLLISION: "展柜驱动盘的存储身份已被其他数据占用，本次导入已停止。",
    ENKA_CANONICAL_LOADOUT_ID_COLLISION: "展柜套装的存储身份已被其他套装占用，本次导入已停止。",
    ENKA_DRIVE_DISC_IDENTITY_INVALID: "展柜驱动盘身份异常，本次导入已停止。",
    ENKA_REBIND_BASELINE_INCOMPLETE: "旧展柜导入缺少完整回退记录，无法安全更换 UID。",
    ENKA_REBIND_BINDING_CHANGED: "当前账号绑定状态已变化，请重新开始换绑。",
    ENKA_REBIND_SAME_UID: "新 UID 与当前绑定 UID 相同，请取消换绑后直接导入。",
    ENKA_REBIND_NO_AGENTS: "新 UID 没有可导入的已收录角色，无法执行换绑。",
    ENKA_REBIND_UNTRACKED_DATA: "检测到未纳入绑定周期记录的旧展柜数据，无法安全更换 UID。",
  }
  return messages[code] ?? "展柜数据存在无法安全识别的身份冲突，请重新读取后再试。"
}

function planBlockingErrors(plan: any): any[] {
  return Array.isArray(plan?.blockingErrors) ? plan.blockingErrors.filter(Boolean) : []
}

function hasBlockingErrors(plan: any): boolean {
  return planBlockingErrors(plan).length > 0
}

function clearCooldown() {
  if (cooldownTimer) clearInterval(cooldownTimer)
  cooldownTimer = null
  cooldownDeadline = 0
  cooldownSeconds.value = 0
}

function startCooldown(seconds: number) {
  clearCooldown()
  cooldownDeadline = Date.now() + Math.max(1, Math.ceil(seconds)) * 1000
  const update = () => {
    cooldownSeconds.value = Math.max(0, Math.ceil((cooldownDeadline - Date.now()) / 1000))
    if (cooldownSeconds.value === 0) clearCooldown()
  }
  update()
  cooldownTimer = setInterval(update, 1000)
}

function resetResult() {
  resultContextGeneration += 1
  planRequestGeneration += 1
  planning.value = false
  mappedAgents.value = []
  skippedAgents.value = []
  warnings.value = []
  selectedIds.value = []
  previewPlan.value = null
  previewInput.value = null
  driveDiscResolutions.value = {}
  blockingErrors.value = []
  loadedUid.value = ""
  loadedOwnerId.value = ""
  loadedPreviousUid.value = ""
  loadedIsRebind.value = false
}

function invalidateLoadedResult(notice: string) {
  showcaseRequestGeneration += 1
  requestController?.abort()
  requestController = null
  loading.value = false
  resetResult()
  error.value = ""
  statusNotice.value = ""
  staleResultNotice.value = notice
}

let bindingRead = 0

async function refreshMergedSyncSummary(expectedOwnerId: string, active: () => boolean) {
  if (!expectedOwnerId) return
  try {
    const summary = await readMergedAccountSyncSummary({
      ownerId: expectedOwnerId,
      displayAgents: catalogStore.displayAgents ?? [],
      knownAgents: knownAgentsPool.value,
    })
    if (!active()) return
    mergedSyncSummary.value = summary
  } catch {
    // Non-fatal: history summary stays best-effort without blocking imports.
  }
}

let currentBindingRead: Promise<boolean> | undefined

async function refreshBindingAndUndo(expectedOwnerId = ownerId.value || accountStore.currentOwnerId) {
  if (!expectedOwnerId) return false
  const generation = accountContextGeneration
  let task = currentBindingRead = readBindingAndUndo(expectedOwnerId)
  // A second read can supersede initialization without changing the account.
  // In that case the original caller needs the outcome of the replacement.
  while (true) {
    let ready = false
    try {
      ready = await task
    } catch (error) {
      if (generation !== accountContextGeneration) return false
      if (task === currentBindingRead) throw error
    }
    if (generation !== accountContextGeneration || expectedOwnerId !== accountStore.currentOwnerId) return false
    if (task === currentBindingRead) return ready
    task = currentBindingRead
  }
}

async function readBindingAndUndo(expectedOwnerId: string) {
  if (!expectedOwnerId) throw new Error("账号信息尚未加载完成。")
  const generation = accountContextGeneration
  const read = ++bindingRead
  const active = () => read === bindingRead && generation === accountContextGeneration
    && accountStore.currentOwnerId === expectedOwnerId
  if (!active()) return false
  if (!enkaImportEnabled.value) {
    ownerId.value = expectedOwnerId
    binding.value = null
    rebindEligibility.value = { allowed: false, code: "ENKA_DISABLED" }
    importedHistory.value = { version: 1, backfillVersion: null, byAgent: {} }
    canUndo.value = false
    await refreshMergedSyncSummary(expectedOwnerId, active)
    return active()
  }
  const current = await currentEnkaBinding()
  if (!active()) return false
  if (current.ownerId !== expectedOwnerId || accountStore.currentOwnerId !== expectedOwnerId) {
    throw new Error("当前账号已切换，请重新加载导入数据。")
  }
  const nextCanUndo = await hasCommittedEnkaUndo(current.ownerId)
  if (!active()) return false
  if (accountStore.currentOwnerId !== expectedOwnerId) {
    throw new Error("当前账号已切换，请重新加载导入数据。")
  }
  ownerId.value = current.ownerId
  binding.value = current.binding
  rebindEligibility.value = current.rebindEligibility ?? { allowed: false, code: "ENKA_REBIND_BASELINE_INCOMPLETE" }
  importedHistory.value = current.history ?? { version: 1, backfillVersion: null, byAgent: {} }
  canUndo.value = nextCanUndo
  await refreshMergedSyncSummary(expectedOwnerId, active)
  return active()
}

function handleAccountSnapshotImported() {
  void refreshBindingAndUndo().catch(() => {})
}

function handleGenericUndone() {
  void refreshBindingAndUndo().catch(() => {})
}

async function initializeAccountContext(options: { preserveNotice?: boolean } = {}) {
  const generation = ++accountContextGeneration
  refreshPending.value = false
  resetBindingAfterRefresh.value = false
  retryingRefresh.value = false
  showcaseRequestGeneration += 1
  accountInitializing.value = true
  accountContextReady.value = false
  accountContextError.value = ""
  requestController?.abort()
  requestController = null
  loading.value = false
  resetResult()
  binding.value = null
  rebindEligibility.value = { allowed: false, code: "ENKA_NOT_BOUND" }
  rebindMode.value = false
  importedHistory.value = { version: 1, backfillVersion: null, byAgent: {} }
  mergedSyncSummary.value = { ownerId: "", agents: [], playableCount: 0, teammateOnlyCount: 0 }
  canUndo.value = false
  showEnkaUndoConfirm.value = false
  error.value = ""
  statusNotice.value = ""
  if (!options.preserveNotice) staleResultNotice.value = ""
  try {
    await accountStore.ensureLoaded()
    if (generation !== accountContextGeneration) return
    const expectedOwnerId = accountStore.currentOwnerId
    if (!expectedOwnerId) throw new Error("账号信息尚未加载完成。")
    ownerId.value = expectedOwnerId

    if (enkaImportEnabled.value) {
      const recovery = await recoverPendingEnkaImport(expectedOwnerId)
      if (generation !== accountContextGeneration || accountStore.currentOwnerId !== expectedOwnerId) return
      if (recovery === "rolled-back") {
        statusNotice.value = "检测到未完成的展柜数据导入，已自动回滚。"
        message.warning(statusNotice.value)
      }
      if (recovery === "committed") {
        statusNotice.value = "检测到已完成的展柜数据导入，事务状态已恢复。"
        message.info(statusNotice.value)
      }
    }

    await Promise.all([inventoryStore.load(), catalogStore.load()])
    if (generation !== accountContextGeneration) return
    if ((inventoryStore as any).error) throw new Error((inventoryStore as any).error)

    if (enkaImportEnabled.value) {
      if (!(catalogStore as any).error && (catalogStore.displayAgents ?? []).length) {
        await backfillCurrentEnkaHistory(expectedOwnerId, catalogStore.displayAgents)
        if (generation !== accountContextGeneration || accountStore.currentOwnerId !== expectedOwnerId) return
      }
      if (!await refreshBindingAndUndo(expectedOwnerId)) return
      if (generation !== accountContextGeneration) return
      uid.value = binding.value?.uid ?? ""
    } else {
      if (!await refreshBindingAndUndo(expectedOwnerId)) return
      if (generation !== accountContextGeneration) return
      uid.value = ""
    }

    accountContextReady.value = true
  } catch (caught) {
    if (generation !== accountContextGeneration) return
    if (accountStore.loadState !== "error") {
      accountContextError.value = caught instanceof Error ? caught.message : String(caught)
    }
  } finally {
    if (generation === accountContextGeneration) accountInitializing.value = false
  }
}

async function retryAccountContext() {
  if (accountStore.loadState === "error") {
    accountInitializing.value = true
    try {
      await accountStore.ensureLoaded({ force: true })
    } catch {
      accountInitializing.value = false
      return
    }
  }
  await initializeAccountContext()
}

function startRebind() {
  if (!enkaImportEnabled.value || !binding.value || busy.value || accountUnavailable.value) return
  if (!rebindEligibility.value?.allowed) {
    error.value = rebindEligibility.value?.message
      ?? "该账号的旧展柜导入缺少完整回退记录，无法安全更换 UID。"
    return
  }
  invalidateLoadedResult("请输入新的游戏 UID，读取后将先展示完整换绑预览。")
  rebindMode.value = true
  uid.value = ""
  staleResultNotice.value = "请输入新的游戏 UID，读取后将先展示完整换绑预览。"
}

function cancelRebind() {
  if (busy.value) return
  invalidateLoadedResult("")
  rebindMode.value = false
  uid.value = binding.value?.uid ?? ""
  staleResultNotice.value = ""
}

async function loadShowcase() {
  if (!enkaImportEnabled.value || accountUnavailable.value || busy.value || cooldownSeconds.value > 0) return
  const value = uid.value.trim()
  if (!/^\d{8,12}$/.test(value)) {
    error.value = "UID 必须是 8–12 位数字。"
    return
  }
  const requestOwnerId = ownerId.value
  const requestIsRebind = rebindMode.value
  const requestPreviousUid = requestIsRebind ? String(binding.value?.uid ?? "") : ""
  requestController?.abort()
  const controller = new AbortController()
  requestController = controller
  const requestGeneration = ++showcaseRequestGeneration
  loading.value = true
  error.value = ""
  statusNotice.value = ""
  staleResultNotice.value = ""
  resetResult()
  try {
    if (!await refreshBindingAndUndo(requestOwnerId)) return
    if (requestGeneration !== showcaseRequestGeneration
      || uid.value.trim() !== value
      || ownerId.value !== requestOwnerId
      || accountStore.currentOwnerId !== requestOwnerId
      || rebindMode.value !== requestIsRebind) return
    if (requestIsRebind) {
      if (!binding.value || String(binding.value.uid) !== requestPreviousUid) {
        error.value = "当前账号绑定状态已变化，请重新开始换绑。"
        return
      }
      if (!rebindEligibility.value?.allowed) {
        error.value = rebindEligibility.value?.message
          ?? "该账号缺少完整回退记录，无法安全更换 UID。"
        return
      }
      if (value === requestPreviousUid) {
        error.value = "新 UID 与当前绑定 UID 相同，请取消换绑后直接读取展柜。"
        return
      }
    } else if (binding.value && binding.value.uid !== value) {
      error.value = `当前账号已绑定 UID ${binding.value.uid}，请切换或新建 Calculator 账号。`
      return
    }

    const result = await importEnkaShowcase(value, controller.signal)
    if (requestGeneration !== showcaseRequestGeneration
      || uid.value.trim() !== value
      || ownerId.value !== requestOwnerId
      || accountStore.currentOwnerId !== requestOwnerId
      || rebindMode.value !== requestIsRebind) return
    const resultUid = String(result.uid ?? "").trim()
    if (!/^\d{8,12}$/.test(resultUid) || resultUid !== value) {
      throw new Error("Enka 返回的 UID 与本次读取不一致，已停止导入，请重新读取展柜。")
    }
    mappedAgents.value = result.mappedAgents.map((agent: any) => ({ ...agent, sourceUid: resultUid }))
    skippedAgents.value = result.skippedAgents
    warnings.value = result.warnings
    selectedIds.value = result.mappedAgents.map((agent: any) => agent.agentId)
    loadedUid.value = resultUid
    loadedOwnerId.value = requestOwnerId
    loadedIsRebind.value = requestIsRebind
    loadedPreviousUid.value = requestPreviousUid
    if (!result.mappedAgents.length && !result.skippedAgents.length) {
      error.value = "Enka 没有返回公开展柜角色，请确认已开启角色详情展示。"
    } else if (requestIsRebind && !result.mappedAgents.length) {
      error.value = "新 UID 没有可导入的已收录角色，不能执行换绑。"
    }
  } catch (caught) {
    if (requestGeneration === showcaseRequestGeneration && (caught as Error)?.name !== "AbortError") {
      const requestError = caught as EnkaRequestError
      error.value = caught instanceof Error ? caught.message : String(caught)
      if (requestError.retryAfter && (requestError.status === 429 || requestError.status === 503 || requestError.code)) {
        startCooldown(requestError.retryAfter)
      }
    }
  } finally {
    if (requestGeneration === showcaseRequestGeneration) {
      loading.value = false
      if (requestController === controller) requestController = null
    }
  }
}

function selectAllShowcaseAgents() {
  if (controlsLocked.value) return
  selectedIds.value = mappedAgents.value.map(agent => agent.agentId)
}

function clearShowcaseAgents() {
  if (controlsLocked.value) return
  selectedIds.value = []
}

function agentBuildChips(agent: any): string[] {
  const chips = [
    `Lv.${agent.agentLevel ?? "保留"}`,
    `影画 ${agent.cinemaLevel ?? "保留"}`,
    `核心 ${agent.coreSkillLevel ?? "保留"}`,
  ]
  if (agent.wEngine) {
    chips.push(`${agent.wEngine.name} Lv.${agent.wEngine.level ?? "保留"} P${agent.wEngine.modificationLevel ?? "保留"}`)
  }
  const discs = agent.driveDiscPreset?.driveDiscs?.length ?? 0
  chips.push(`驱动盘 ${discs}/${agent.driveDiscSourceCount ?? 6}`)
  return chips
}

function importedAgentSummary(record: any): string {
  const snapshot = record?.snapshot ?? {}
  if (record?.completeness === "partial") {
    return `历史记录（详情不完整） · 驱动盘 ${snapshot.driveDiscCount ?? 0}/6`
  }
  const parts = []
  if (snapshot.agentLevel != null) parts.push(`Lv.${snapshot.agentLevel}`)
  if (snapshot.cinemaLevel != null) parts.push(`影画 ${snapshot.cinemaLevel}`)
  if (snapshot.coreSkillLevel != null) {
    const coreLevel = Number(snapshot.coreSkillLevel)
    const coreLabel = coreLevel === 0
      ? "未强化"
      : coreLevel >= 1 && coreLevel <= 6
        ? String.fromCharCode(64 + coreLevel)
        : snapshot.coreSkillLevel
    parts.push(`核心 ${coreLabel}`)
  }
  if (snapshot.wEngine) {
    parts.push(`${snapshot.wEngine.name} Lv.${snapshot.wEngine.level} P${snapshot.wEngine.modificationLevel}`)
  }
  if (snapshot.driveDiscCount != null || snapshot.driveDiscSourceCount != null) {
    parts.push(`驱动盘 ${snapshot.driveDiscCount ?? 0}/${snapshot.driveDiscSourceCount ?? 6}`)
  }
  return parts.join(" · ") || "已同步角色配置"
}

function importedAtText(record: any): string {
  if (!record?.lastImportedAt) return "导入时间不可确认"
  const date = new Date(record.lastImportedAt)
  if (!Number.isFinite(date.getTime())) return "导入时间不可确认"
  const pad = (value: number) => String(value).padStart(2, "0")
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function parseRecord(value: unknown): Record<string, any> | null {
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, any>
  if (typeof value !== "string" || !value.trim().startsWith("{")) return null
  try {
    const parsed = JSON.parse(value)
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null
  } catch {
    return null
  }
}

function formatSkillLevels(value: unknown): string {
  const record = parseRecord(value)
  if (!record) return String(value ?? "未设置")
  const entries = Object.entries(record)
  if (!entries.length) return "未设置"
  return entries.map(([category, level]) => `${skillCategoryLabel(category)} ${level}`).join("、")
}

function wEngineName(value: unknown, agent: any, position: "before" | "after"): string {
  const raw = String(value ?? "").trim()
  if (!raw || raw === "未设置") return "未设置"
  const engine = (catalogStore.displayWEngines ?? []).find((item: any) => String(item?.id) === raw)
  if (engine) return labelOf(engine)
  if (position === "after" && agent?.drive !== undefined) {
    const imported = mappedAgents.value.find(item => item.agentId === agent.agentId)?.wEngine
    if (imported?.name) return String(imported.name)
  }
  return position === "before" ? "原音擎" : "展柜音擎"
}

function loadoutName(value: unknown, agent: any, position: "before" | "after"): string {
  const raw = String(value ?? "").trim()
  if (!raw || raw === "未设置") return "未选择"
  const loadout = ((inventoryStore as any).loadouts ?? []).find((item: any) => String(item?.id) === raw)
  if (loadout?.name) return String(loadout.name)
  return position === "after" ? `展柜佩戴套装 - ${agent.agentName}` : "原有套装"
}

function changeValue(change: any, value: unknown, position: "before" | "after", agent: any): string {
  if (change.field === "skillLevels") return formatSkillLevels(value)
  if (change.field === "wEngineId") return wEngineName(value, agent, position)
  if (["selectedLoadoutId", "loadoutId"].includes(change.field)) return loadoutName(value, agent, position)
  if (change.field === "discMode") {
    return ({ manual: "自选套装", loadout: "已有套装", optimized: "优化结果" } as Record<string, string>)[String(value)]
      ?? (position === "before" ? "原驱动盘方案" : "展柜佩戴套装")
  }
  const record = parseRecord(value)
  if (record) return Object.keys(record).length ? `${Object.keys(record).length} 项配置` : "未设置"
  const text = String(value ?? "未设置")
  return /^[a-z][A-Za-z0-9_.:-]*$/.test(text) ? (position === "before" ? "原配置" : "展柜配置") : text
}

function orderedChanges(agent: any): any[] {
  const priorities: Record<string, number> = {
    manualDriveDiscIdsBySlot: 0,
    driveDiscLoadout: 1,
    selectedLoadoutId: 2,
    discMode: 3,
    wEngineId: 4,
    wEngineLevel: 5,
    wEngineModificationLevel: 6,
    skillLevels: 7,
  }
  return [...(agent?.changes ?? [])].sort((left, right) => (priorities[left.field] ?? 20) - (priorities[right.field] ?? 20))
}

function driveOperationRows(drive: any): Array<{ label: string, disc?: any }> {
  const operations = drive?.operations ?? {}
  const discLabel = (item: any) => `${item.partition ?? "?"}号位${item.setName ? ` ${item.setName}` : ""}`
  return [
    ...(operations.added ?? []).map((item: any) => ({ label: `新增：${discLabel(item)}`, disc: item })),
    ...(operations.updated ?? []).map((item: any) => ({ label: `更新：${discLabel(item)}`, disc: item })),
    ...(operations.sourceMerged ?? []).map((item: any) => ({ label: `合并来源：${discLabel(item)}`, disc: item })),
    ...(operations.migratedDiscs ?? []).map((item: any) => ({ label: `迁移旧展柜记录：${discLabel(item)}`, disc: item })),
    ...(operations.migratedLoadouts ?? []).map(() => ({ label: "迁移旧展柜套装引用" })),
    ...(operations.unequipped ?? []).map((item: any) => ({ label: `解除装备：${discLabel(item)}`, disc: item })),
  ]
}

const { frozenImportContext, selectionMatchesSnapshot, planMatchesSnapshot } = importSelection({
  loadedUid, loadedOwnerId, loadedIsRebind, loadedPreviousUid,
  uid, ownerId, rebindMode, binding, accountStore, selectedIds,
  generation: () => resultContextGeneration,
})

async function openPreview() {
  if (accountUnavailable.value || !loadedContextCurrent.value || !selectedAgents.value.length) return
  const frozenAgents = JSON.parse(JSON.stringify(selectedAgents.value))
  const snapshot = frozenImportContext(frozenAgents)
  const planningGeneration = ++planRequestGeneration
  planning.value = true
  error.value = ""
  statusNotice.value = ""
  blockingErrors.value = []
  previewInput.value = {
    ...snapshot,
    agents: frozenAgents,
    skippedAgents: JSON.parse(JSON.stringify(skippedAgents.value)),
    warnings: [...warnings.value],
  }
  driveDiscResolutions.value = {}
  try {
    const plan = snapshot.isRebind
      ? await planEnkaRebind(snapshot.previousUid, snapshot.uid, frozenAgents, driveDiscResolutions.value)
      : await planEnkaImport(snapshot.uid, frozenAgents, driveDiscResolutions.value)
    if (planningGeneration !== planRequestGeneration) return
    if (!planMatchesSnapshot(plan, snapshot)) {
      previewInput.value = null
      error.value = "UID、账号或角色选择已变化，请重新生成预览。"
      return
    }
    blockingErrors.value = planBlockingErrors(plan)
    previewPlan.value = {
      ...plan,
      skippedAgents: previewInput.value.skippedAgents,
      warnings: [...new Set([...previewInput.value.warnings, ...(plan.warnings ?? [])])],
    }
  } catch (caught) {
    if (planningGeneration === planRequestGeneration) {
      error.value = caught instanceof Error ? caught.message : String(caught)
    }
  } finally {
    if (planningGeneration === planRequestGeneration) planning.value = false
  }
}

function closePreview() {
  if (!applying.value && !planning.value) {
    planRequestGeneration += 1
    previewPlan.value = null
    previewInput.value = null
    driveDiscResolutions.value = {}
  }
}

async function refreshAfterImport(expectedOwner: string, generation: number) {
  const active = () => generation === accountContextGeneration && expectedOwner === accountStore.currentOwnerId
  if (!active()) return false
  const [inventory, , bindingReady] = await Promise.all([
    inventoryStore.load(active), catalogStore.load(), refreshBindingAndUndo(expectedOwner),
  ])
  if (!active()) return false
  requireImportReadback(expectedOwner, inventoryStore, inventory, catalogStore)
  if (!bindingReady) throw new Error("展柜绑定刷新失败")
  buildStore.initialize(catalogStore.catalog, catalogStore.meta, {
    preserveSavedSelection: true, resumePending: true,
    ownerId: expectedOwner,
  })
  return true
}

async function retryImportRefresh() {
  if (retryingRefresh.value || !refreshPending.value) return
  const generation = accountContextGeneration
  const owner = ownerId.value
  retryingRefresh.value = true
  try {
    if (await refreshAfterImport(owner, generation)) {
      if (resetBindingAfterRefresh.value) {
        rebindMode.value = false
        uid.value = binding.value?.uid ?? ""
        loadedIsRebind.value = false
        loadedPreviousUid.value = ""
      }
      resetBindingAfterRefresh.value = false
      refreshPending.value = false
      error.value = ""
      statusNotice.value = "页面已重新加载。"
      message.success(statusNotice.value)
    }
  } catch (caught) {
    // Keep the committed notice and allow another read, never replay the write.
    if (generation === accountContextGeneration) {
      const reason = caught instanceof Error ? caught.message : String(caught)
      error.value = `页面刷新仍失败：${reason}`
      message.warning(error.value)
    }
  } finally {
    if (generation === accountContextGeneration) retryingRefresh.value = false
  }
}

async function commitImportPlan(plan: any) {
  const generation = accountContextGeneration
  applying.value = true
  try {
    const isRebind = plan?.kind === "enka-rebind"
    const result = isRebind
      ? await applyPlannedEnkaRebind(plan)
      : await applyEnkaImportPlan(plan)
    const committedOwnerId = String(plan?.ownerId ?? ownerId.value ?? accountStore.currentOwnerId ?? "").trim()
    const unchanged = plan?.isNoop || result?.isNoop
    if (!unchanged) broadcastAppDataSync("import-committed", { ownerId: committedOwnerId || undefined })
    if (generation !== accountContextGeneration) return
    previewPlan.value = null
    previewInput.value = null
    blockingErrors.value = []
    if (unchanged) {
      statusNotice.value = "当前选择已经是最新数据。"
      message.info(statusNotice.value)
      return
    }
    try {
      if (!await refreshAfterImport(committedOwnerId, generation)) return
      if (isRebind) {
        rebindMode.value = false
        uid.value = binding.value?.uid ?? plan.uid
        loadedIsRebind.value = false
        loadedPreviousUid.value = ""
      }
    } catch (caught) {
      if (generation !== accountContextGeneration) return
      const reason = caught instanceof Error ? caught.message : String(caught)
      refreshPending.value = true
      resetBindingAfterRefresh.value = isRebind
      error.value = `导入已提交，但页面刷新失败：${reason}`
      message.warning(error.value)
      return
    }
    statusNotice.value = isRebind
      ? `已从 UID ${plan.previousUid} 更换为 ${plan.uid}，旧展柜数据已安全撤回。`
      : `已导入 ${plan.agents.length} 个角色，库存与配置已同步。`
    message.success(statusNotice.value)
  } finally {
    applying.value = false
  }
}

/**
 * Direct import still builds the same frozen plan as the preview flow. It only
 * omits rendering the modal; the transaction layer remains the single writer.
 */
async function confirmImportDirect() {
  if (accountUnavailable.value || !loadedContextCurrent.value || !selectedAgents.value.length || busy.value || previewPlan.value) return
  if (loadedIsRebind.value) {
    await openPreview()
    return
  }
  const request = ++planRequestGeneration
  const frozenUid = loadedUid.value
  const frozenAgents = JSON.parse(JSON.stringify(selectedAgents.value))
  const snapshot = frozenImportContext(frozenAgents)
  planning.value = true
  error.value = ""
  statusNotice.value = ""
  blockingErrors.value = []
  try {
    const plan = await planEnkaImport(frozenUid, frozenAgents, {})
    if (request !== planRequestGeneration) return
    if (!planMatchesSnapshot(plan, snapshot)) {
      error.value = "UID 或角色选择已变化，请重新读取展柜后再导入。"
      message.error(error.value)
      return
    }
    blockingErrors.value = planBlockingErrors(plan)
    if (hasBlockingErrors(plan)) {
      error.value = "展柜数据存在无法安全处理的身份冲突，本次未写入任何数据。"
      return
    }
    const conflicts = Array.isArray(plan.conflicts) ? plan.conflicts : []
    if (hasUnresolvedConflicts(plan)) {
      const conflictCount = conflicts.length || 1
      error.value = `检测到 ${conflictCount} 个导入冲突，请使用“预览并导入所选角色”处理后再导入。`
      message.warning(error.value)
      return
    }
    await commitImportPlan(plan)
  } catch (caught) {
    if (request !== planRequestGeneration) return
    const reason = caught instanceof Error ? caught.message : String(caught)
    error.value = reason
    message.error(reason)
  } finally {
    if (request === planRequestGeneration) planning.value = false
  }
}

async function resolveDriveDiscConflict(resolution: any) {
  const input = previewInput.value
  if (!input || planning.value || applying.value || accountUnavailable.value) return
  const snapshot = previewSelection(input)
  if (!selectionMatchesSnapshot(snapshot)) {
    error.value = "UID、账号或角色选择已变化，请重新生成预览。"
    previewPlan.value = null
    previewInput.value = null
    return
  }
  driveDiscResolutions.value = {
    ...driveDiscResolutions.value,
    [resolution.key]: resolution.action === "update"
      ? { action: "update", existingId: resolution.existingId }
      : { action: "add" },
  }
  const planningGeneration = ++planRequestGeneration
  planning.value = true
  error.value = ""
  try {
    const plan = snapshot.isRebind
      ? await planEnkaRebind(snapshot.previousUid, input.uid, input.agents, driveDiscResolutions.value)
      : await planEnkaImport(input.uid, input.agents, driveDiscResolutions.value)
    if (planningGeneration !== planRequestGeneration) return
    if (!planMatchesSnapshot(plan, snapshot)) {
      previewPlan.value = null
      previewInput.value = null
      error.value = "UID、账号或角色选择已变化，请重新生成预览。"
      return
    }
    blockingErrors.value = planBlockingErrors(plan)
    previewPlan.value = {
      ...plan,
      skippedAgents: input.skippedAgents,
      warnings: [...new Set([...input.warnings, ...(plan.warnings ?? [])])],
    }
  } catch (caught) {
    if (planningGeneration === planRequestGeneration) {
      error.value = caught instanceof Error ? caught.message : String(caught)
      message.error(error.value)
    }
  } finally {
    if (planningGeneration === planRequestGeneration) planning.value = false
  }
}

async function confirmImport() {
  const plan = previewPlan.value
  if (!plan || applying.value || planning.value || accountUnavailable.value || hasBlockingErrors(plan) || hasUnresolvedConflicts(plan)) return
  const input = previewInput.value
  const snapshot = input ? previewSelection(input) : null
  if (!snapshot || !planMatchesSnapshot(plan, snapshot)) {
    resetResult()
    error.value = "UID、账号或角色选择已变化，请重新生成预览。"
    message.error(error.value)
    return
  }
  error.value = ""
  const generation = accountContextGeneration
  try {
    await commitImportPlan(plan)
  } catch (caught) {
    if (generation !== accountContextGeneration) return
    error.value = caught instanceof Error ? caught.message : String(caught)
    message.error(error.value)
  }
}

function requestUndoEnkaImport() {
  if (!canUndo.value || controlsLocked.value) return
  showEnkaUndoConfirm.value = true
}

async function confirmUndoEnkaImport() {
  if (undoing.value || accountUnavailable.value) return
  undoing.value = true
  error.value = ""
  statusNotice.value = ""
  const generation = accountContextGeneration
  try {
    const undoneOwnerId = String(ownerId.value ?? accountStore.currentOwnerId ?? "").trim()
    await undoLastEnkaImport(ownerId.value)
    broadcastAppDataSync("import-committed", { ownerId: undoneOwnerId || undefined })
    if (generation !== accountContextGeneration) return
    showEnkaUndoConfirm.value = false
    resetResult()
    canUndo.value = false
    try {
      if (!await refreshAfterImport(undoneOwnerId, generation)) return
      rebindMode.value = false
      uid.value = binding.value?.uid ?? ""
    } catch (caught) {
      if (generation !== accountContextGeneration) return
      const reason = caught instanceof Error ? caught.message : String(caught)
      refreshPending.value = true
      resetBindingAfterRefresh.value = true
      canUndo.value = false
      error.value = `导入已撤销，但页面刷新失败：${reason}`
      message.warning(error.value)
      return
    }
    statusNotice.value = "最近一次展柜数据导入已撤销。"
    message.success("最近一次展柜数据导入已撤销。")
  } catch (caught) {
    if (generation !== accountContextGeneration) return
    showEnkaUndoConfirm.value = false
    error.value = caught instanceof Error ? caught.message : String(caught)
    message.error(error.value)
  } finally {
    undoing.value = false
  }
}

function focusSnapshotSectionIfTargeted() {
  const hash = route?.hash ?? (typeof window !== "undefined" ? window.location.hash : "")
  if (hash !== "#account-snapshot") return
  void nextTick(() => {
    const el = snapshotSectionRef.value
    if (!el) return
    if (typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ behavior: "smooth", block: "start" })
    }
    const pickBtn = el.querySelector<HTMLElement>('[data-testid="snapshot-pick-file-btn"]')
    pickBtn?.focus?.()
  })
}

onMounted(() => {
  void initializeAccountContext()
  focusSnapshotSectionIfTargeted()
})

watch(() => route?.hash, () => {
  focusSnapshotSectionIfTargeted()
})

watch(enkaImportEnabled, (nextEnabled, prevEnabled) => {
  if (nextEnabled !== prevEnabled) {
    void initializeAccountContext({ preserveNotice: true })
  }
})

watch(() => accountStore.currentOwnerId, (nextOwnerId, previousOwnerId) => {
  if (!nextOwnerId || nextOwnerId === previousOwnerId || accountInitializing.value && !ownerId.value) return
  invalidateLoadedResult("当前账号已切换，请重新读取展柜。")
  void initializeAccountContext({ preserveNotice: true })
}, { flush: "sync" })

watch(() => packetCaptureStore.lastImportCompletedSeq, (nextSeq, prevSeq) => {
  if (nextSeq && nextSeq !== prevSeq) {
    handleAccountSnapshotImported()
  }
})

watch(uid, nextUid => {
  if (!loadedUid.value || nextUid.trim() === loadedUid.value) return
  invalidateLoadedResult("UID 已变化，请重新读取展柜。")
})

onBeforeUnmount(() => {
  accountContextGeneration += 1
  showcaseRequestGeneration += 1
  planRequestGeneration += 1
  requestController?.abort()
  clearCooldown()
})
</script>

<template>
  <section class="import-view" aria-labelledby="import-title">
    <!-- ① 页头区 -->
    <header class="import-page-head">
      <div class="import-head-left">
        <div class="import-title-row">
          <h1 id="import-title">展柜数据导入</h1>
          <span v-if="accountStore.loadState === 'error'" class="import-account-pill is-error">当前账号：加载失败</span>
          <span v-else-if="accountLabel" class="import-account-pill">
            当前账号：{{ accountLabel }}<template v-if="enkaImportEnabled && binding"> · 已绑定 UID {{ binding.uid }}</template>
          </span>
          <span v-else class="import-account-pill">当前账号：加载中…</span>
          <NButton
            v-if="enkaImportEnabled && binding && !rebindMode"
            size="tiny"
            secondary
            :disabled="controlsLocked || !rebindEligibility?.allowed"
            title="更换当前账号绑定的游戏 UID"
            @click="startRebind"
          >
            <template #icon><ArrowLeftRight :size="13" /></template>
            更换 UID
          </NButton>
        </div>
      </div>
      <div class="import-head-backup-hint">
        <span>换电脑迁移全部账号与设置？</span>
        <RouterLink to="/settings#personal-backup" class="import-head-backup-link">前往完整个人备份 →</RouterLink>
      </div>
    </header>

    <NAlert v-if="accountStore.loadState === 'error'" type="error" title="账号信息加载失败">
      {{ accountStore.error }}
      <NButton secondary size="small" :loading="accountInitializing" @click="retryAccountContext">重试</NButton>
    </NAlert>
    <NAlert v-else-if="accountContextError" type="error" title="账号上下文初始化失败">
      {{ accountContextError }}
      <NButton secondary size="small" :loading="accountInitializing" @click="retryAccountContext">重试</NButton>
    </NAlert>
    <div v-if="!enkaImportEnabled" class="import-neutral-banner" data-testid="enka-disabled-notice">
      <span>当前站点未开启在线展柜读取；如需录入仓库全部驱动盘与非展柜角色信息，请</span>
      <RouterLink to="/discs?open=import" class="import-card-link" data-testid="import-goto-discs-import">前往驱动盘页面导入 →</RouterLink>
      <span>，也可使用下方的单账号数据文件导入或导出。</span>
    </div>
    <NAlert v-if="staleResultNotice" type="warning" :title="staleResultNotice" />
    <NAlert v-if="refreshPending" type="warning" :title="error">
      <NButton data-testid="retry-import-refresh" secondary size="small" :loading="retryingRefresh" @click="retryImportRefresh">重新加载</NButton>
    </NAlert>
    <NAlert v-if="statusNotice" type="info" :title="statusNotice" />

    <!-- ② 主卡一：展柜数据导入（UID） -->
    <NCard v-if="enkaImportEnabled" size="small" class="import-card import-game-card">
      <div class="import-card-head">
        <p class="import-card-desc">输入游戏 UID 读取公开展柜中的角色、音擎与驱动盘（展柜更新后请等待 1–2 分钟再读取）。</p>
        <div class="import-limitation-box" data-testid="enka-limitation-notice">
          <span>公开展柜仅能读取游戏个人主页展示的角色及所穿驱动盘；如需录入仓库全部驱动盘与非展柜角色信息，请</span>
          <RouterLink to="/discs?open=import" class="import-card-link" data-testid="import-goto-discs-import">前往驱动盘页面导入 →</RouterLink>
        </div>
      </div>

      <label class="field-label" for="enka-uid">游戏 UID</label>
      <div class="uid-row">
        <NInput
          v-model:value="uid"
          :input-props="{ id: 'enka-uid', 'aria-label': '游戏 UID', inputmode: 'numeric' }"
          placeholder="输入绝区零游戏 UID"
          :disabled="controlsLocked || Boolean(binding && !rebindMode)"
          style="max-width: 280px"
          @keyup.enter="loadShowcase"
        />
        <NButton
          type="primary"
          :loading="loading"
          :disabled="controlsLocked || cooldownSeconds > 0 || !uid.trim() || bindingMismatch"
          @click="loadShowcase"
        >
          <template #icon><RefreshCw :size="16" /></template>
          {{ cooldownSeconds > 0
            ? `${rebindMode ? '读取新展柜' : '读取展柜'} (${cooldownSeconds}s)`
            : (rebindMode ? '读取新展柜' : '读取展柜') }}
        </NButton>
        <NButton v-if="rebindMode" secondary :disabled="controlsLocked" @click="cancelRebind">
          <template #icon><X :size="16" /></template>
          取消换绑
        </NButton>
      </div>

      <div class="import-scope-strip" aria-label="导入影响范围">
        <span class="scope-pill scope-pill--update">
          <strong>会更新：</strong>角色等级 / 影画 / 技能 / 音擎 / 展柜驱动盘
        </span>
        <span class="scope-pill scope-pill--keep">
          <strong>会保留：</strong>自选方案 / Buff / 技能循环 / 非展柜盘
        </span>
      </div>

      <NAlert v-if="rebindMode && binding" type="warning" class="block">
        正在准备将 UID {{ binding.uid }} 更换为新 UID。读取和选择角色不会修改本地数据，确认前将显示完整清理预览。
      </NAlert>
      <NAlert
        v-else-if="binding && !rebindEligibility?.allowed"
        type="warning"
        class="block"
        title="当前账号暂不能安全换绑"
      >
        {{ rebindEligibility?.message ?? '旧展柜导入缺少完整回退记录，无法安全更换 UID。' }}
        请新建 Calculator 账号，或删除旧账号后重新创建。
      </NAlert>
      <NAlert v-if="bindingMismatch" type="error" class="block">
        当前账号已绑定 UID {{ binding.uid }}。请前往<RouterLink to="/accounts">账号页</RouterLink>切换或新建账号。
      </NAlert>
      <NAlert
        v-if="cooldownSeconds > 0"
        type="warning"
        class="block"
        :title="`Enka 服务暂时不可用，请在 ${cooldownSeconds} 秒后重试。`"
      />
      <NAlert v-if="error && !refreshPending" type="error" :title="error" class="block" />
      <NAlert
        v-for="(item, index) in blockingErrors"
        :key="`blocking-${index}-${blockingErrorText(item)}`"
        type="error"
        class="block"
        title="无法安全导入"
      >
        {{ blockingErrorText(item) }}
      </NAlert>
      <NAlert v-for="(warning, index) in warnings" :key="`${index}-${warning}`" type="warning" :title="warning" class="block" />
    </NCard>

    <!-- ③ 本次读取角色区（紧贴「从游戏读取」正下方） -->
    <NCard v-if="hasReadResult" size="small" class="import-card import-results-card" aria-labelledby="showcase-title">
      <div class="list-header">
        <div class="list-header-left">
          <h2 id="showcase-title">本次读取角色（已选 {{ selectedIds.length }} / {{ mappedAgents.length }}）</h2>
          <div v-if="mappedAgents.length" class="list-quick-select">
            <NButton size="tiny" quaternary :disabled="controlsLocked" @click="selectAllShowcaseAgents">全选</NButton>
            <NButton size="tiny" quaternary :disabled="controlsLocked" @click="clearShowcaseAgents">清空</NButton>
          </div>
        </div>
        <div v-if="mappedAgents.length" class="list-actions">
          <NButton
            v-if="loadedIsRebind"
            type="primary"
            :loading="planning || applying"
            :disabled="controlsLocked || blockingErrors.length > 0 || !selectedIds.length"
            data-testid="showcase-rebind-preview-btn"
            @click="openPreview"
          >
            <template #icon><ArrowLeftRight :size="16" /></template>
            预览并更换 UID
          </NButton>
          <template v-else>
            <NButton
              secondary
              :loading="planning || applying"
              :disabled="controlsLocked || blockingErrors.length > 0 || !selectedIds.length"
              data-testid="showcase-direct-import-btn"
              @click="confirmImportDirect"
            >
              <template #icon><Download :size="15" /></template>
              直接导入
            </NButton>
            <NButton
              type="primary"
              :loading="planning"
              :disabled="controlsLocked || !selectedIds.length"
              data-testid="showcase-preview-import-btn"
              @click="openPreview"
            >
              <template #icon><Eye :size="15" /></template>
              预览并导入所选角色
            </NButton>
          </template>
        </div>
      </div>

      <NAlert
        v-if="skippedAgents.length"
        type="warning"
        class="block"
        :title="`有 ${skippedAgents.length} 个角色暂未收录，已跳过。`"
      />

      <div v-if="mappedAgents.length" class="agent-list showcase-agent-grid">
        <label
          v-for="agent in mappedAgents"
          :key="agent.agentId"
          class="agent-row showcase-agent-card"
          :class="{ 'is-selected': selectedIds.includes(agent.agentId) }"
        >
          <ImageAvatar
            :src="thumbnailForAgent(knownAgentFor(agent.agentId))"
            :name="agent.agentName"
            :size="40"
            round
          />
          <div class="showcase-agent-content">
            <div class="showcase-agent-line1">
              <div class="showcase-agent-identity">
                <strong>{{ agent.agentName }}</strong>
                <NTag v-if="agent.teammateOnly" size="small" type="info" round>队友资料</NTag>
                <NTag v-else-if="importedAgentIds.has(String(agent.agentId))" size="small" type="success" round>已同步</NTag>
                <NTag v-else size="small" round>首次同步</NTag>
              </div>
              <NCheckbox
                :checked="selectedIds.includes(agent.agentId)"
                :disabled="controlsLocked"
                :aria-label="`选择导入 ${agent.agentName}`"
                :aria-disabled="controlsLocked"
                @update:checked="(checked:boolean) => {
                  selectedIds = checked ? [...selectedIds, agent.agentId] : selectedIds.filter(id => id !== agent.agentId)
                }"
              />
            </div>
            <div class="showcase-agent-chips">
              <span v-for="(chip, idx) in agentBuildChips(agent)" :key="`${agent.agentId}-chip-${idx}`" class="build-chip">
                {{ chip }}
              </span>
            </div>
          </div>
        </label>
      </div>
    </NCard>

    <!-- ④ 主卡二：单账号数据文件（JSON） -->
    <div id="account-snapshot" ref="snapshotSectionRef">
      <AccountSnapshotImportPanel :show-undo="false" @imported="handleAccountSnapshotImported" />
    </div>

    <!-- ⑤ 条件展示的底部双区：最近可撤销导入条 + 已同步角色折叠摘要卡 -->
    <div v-if="hasAnyUndoSlot" class="undo-slots-bar" data-testid="import-undo-bar">
      <div v-if="canUndo" class="undo-slot-row" data-testid="enka-undo-slot">
        <span class="undo-slot-copy">
          <RotateCcw :size="15" aria-hidden="true" />
          <span>上次公开展柜导入</span>
        </span>
        <NButton
          size="small"
          secondary
          :loading="undoing"
          :disabled="controlsLocked"
          data-testid="enka-undo-btn"
          @click="requestUndoEnkaImport"
        >
          <template #icon><RotateCcw :size="14" /></template>
          撤销展柜导入
        </NButton>
      </div>
      <div v-if="hasGenericUndo" class="undo-slot-row" data-testid="generic-undo-slot">
        <span class="undo-slot-copy">
          <RotateCcw :size="15" aria-hidden="true" />
          <span>{{ undoRefreshPending ? "上次导入已撤销" : genericUndoSourceText }}</span>
        </span>
        <DriveDiscImportUndo describe-source @refresh-pending="value => undoRefreshPending = value" @undone="handleGenericUndone" />
      </div>
    </div>

    <section
      v-if="displaySyncedAgents.length"
      class="synced-summary-card"
      data-testid="synced-agents-card"
      aria-labelledby="synced-agents-title"
    >
      <button
        type="button"
        class="synced-summary-toggle"
        :aria-expanded="syncedExpanded"
        data-testid="synced-agents-toggle"
        @click="syncedExpanded = !syncedExpanded"
      >
        <div class="synced-summary-left">
          <div class="synced-avatar-stack" aria-hidden="true">
            <ImageAvatar
              v-for="record in displaySyncedAgents.slice(0, 6)"
              :key="`stack-${record.agentId}`"
              :src="thumbnailForAgent(knownAgentFor(record.agentId))"
              :name="record.agentName"
              :size="26"
              round
              class="synced-stack-avatar"
            />
          </div>
          <h2 id="synced-agents-title" class="synced-summary-title">
            已同步 {{ displaySyncedAgents.length }} 名角色<template v-if="teammateOnlySyncedAgents.length">（含 {{ teammateOnlySyncedAgents.length }} 名队友联动资料）</template>
          </h2>
        </div>
        <span class="synced-summary-action">
          {{ syncedExpanded ? "收起" : "展开查看" }}
          <ChevronDown :size="15" class="synced-summary-chevron" :class="{ 'is-open': syncedExpanded }" aria-hidden="true" />
        </span>
      </button>

      <div v-if="syncedExpanded" class="synced-summary-body" data-testid="synced-agents-list">
        <div v-if="playableSyncedAgents.length" class="synced-group">
          <h3 class="synced-group-title">可计算角色（{{ playableSyncedAgents.length }}）</h3>
          <div class="synced-agent-grid">
            <div v-for="record in playableSyncedAgents" :key="record.agentId" class="synced-agent-item">
              <ImageAvatar
                :src="thumbnailForAgent(knownAgentFor(record.agentId))"
                :name="record.agentName"
                :size="36"
                round
              />
              <div class="synced-agent-copy">
                <div class="synced-agent-head">
                  <strong>{{ record.agentName }}</strong>
                  <span class="synced-source-badge">
                    {{ record.sourceType === "account-snapshot" ? "账号文件" : "展柜" }}
                  </span>
                  <span class="synced-agent-time">{{ importedAtText(record) }}</span>
                </div>
                <div class="synced-agent-meta">{{ importedAgentSummary(record) }}</div>
              </div>
            </div>
          </div>
        </div>

        <div v-if="teammateOnlySyncedAgents.length" class="synced-group">
          <h3 class="synced-group-title">仅队友联动资料（{{ teammateOnlySyncedAgents.length }}）</h3>
          <div class="synced-agent-grid">
            <div v-for="record in teammateOnlySyncedAgents" :key="record.agentId" class="synced-agent-item">
              <ImageAvatar
                :src="thumbnailForAgent(knownAgentFor(record.agentId))"
                :name="record.agentName"
                :size="36"
                round
              />
              <div class="synced-agent-copy">
                <div class="synced-agent-head">
                  <strong>{{ record.agentName }}</strong>
                  <span class="synced-source-badge">
                    {{ record.sourceType === "account-snapshot" ? "账号文件" : "展柜" }}
                  </span>
                  <span class="synced-agent-time">{{ importedAtText(record) }}</span>
                </div>
                <div class="synced-agent-meta">{{ importedAgentSummary(record) }}</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- 预览确认弹窗 -->
    <NModal
      :show="Boolean(previewPlan)"
      :mask-closable="!applying && !planning"
      :close-on-esc="!applying && !planning"
      @update:show="shown => { if (!shown) closePreview() }"
    >
      <NCard
        class="calculation-modal preview-modal"
        :title="previewPlan?.kind === 'enka-rebind' ? '确认更换游戏 UID' : '确认展柜数据导入'"
        role="dialog"
        aria-modal="true"
        :aria-label="previewPlan?.kind === 'enka-rebind' ? '确认更换游戏 UID' : '确认展柜数据导入'"
      >
        <NSpin :show="applying">
          <div v-if="previewPlan" class="preview-content">
            <NAlert
              type="info"
              :title="previewPlan.kind === 'enka-rebind'
                ? `UID ${previewPlan.previousUid} → ${previewPlan.uid} / ${previewPlan.agents.length} 个新角色 / ${previewPlan.changeCount} 项更改`
                : `UID ${previewPlan.uid} / ${previewPlan.agents.length} 个角色 / ${previewPlan.changeCount} 项更改`"
            />
            <div v-if="previewPlan.kind === 'enka-rebind' && previewPlan.rebind" class="rebind-summary">
              <strong>旧 UID 数据清理</strong>
              <ul>
                <li>删除 {{ previewPlan.rebind.deletedDriveDiscs }} 张仅属于旧 UID 的驱动盘</li>
                <li>保留 {{ previewPlan.rebind.detachedDriveDiscs }} 张 Scanner、JSON 或手动共用盘，并移除 Enka 来源</li>
                <li>删除 {{ previewPlan.rebind.deletedLoadouts }} 个旧展柜套装</li>
                <li>恢复 {{ previewPlan.rebind.restoredConfigFields }} 个配置字段，保留 {{ previewPlan.rebind.preservedUserFields }} 个用户后续修改字段</li>
                <li v-if="previewPlan.rebind.cleanedReferenceAgentIds?.length">清理 {{ previewPlan.rebind.cleanedReferenceAgentIds.length }} 个角色中的失效盘引用</li>
              </ul>
            </div>
            <NAlert v-if="error && !refreshPending" type="error" title="导入未完成">{{ error }}</NAlert>
            <NAlert
              v-for="(item, index) in planBlockingErrors(previewPlan)"
              :key="`preview-blocking-${index}-${blockingErrorText(item)}`"
              type="error"
              title="无法安全导入"
            >
              {{ blockingErrorText(item) }}
            </NAlert>
            <NAlert v-for="warning in previewPlan.warnings" :key="warning" type="warning" :title="warning" />
            <NAlert
              v-for="item in previewPlan.skippedAgents"
              :key="`skipped-${item.enkaId}`"
              type="warning"
              :title="`${item.name}：${item.reason}`"
            />
            <NAlert
              v-if="previewPlan.conflicts?.length"
              type="warning"
              :title="`还有 ${previewPlan.conflicts.length} 张疑似同盘需要确认`"
            />
            <DriveDiscConflictResolver
              v-if="previewPlan.conflicts?.length"
              :conflicts="previewPlan.conflicts"
              :resolutions="driveDiscResolutions"
              :disabled="planning || applying || accountUnavailable"
              @resolve="resolveDriveDiscConflict"
            />
            <details v-for="agent in previewPlan.agents" :key="agent.agentId" class="preview-agent">
              <summary>
                <span class="preview-agent-title">
                  <ChevronRight class="preview-agent-chevron" :size="16" aria-hidden="true" />
                  <ImageAvatar
                    :src="thumbnailForAgent(knownAgentFor(agent.agentId))"
                    :name="agent.agentName"
                    :size="28"
                    round
                  />
                  <strong>{{ agent.agentName }}</strong>
                </span>
                <span class="preview-agent-tags">
                  <NTag v-if="agent.changes.length" size="small" type="warning" round>覆盖 {{ agent.changes.length }} 项</NTag>
                  <NTag v-else size="small" round>无配置变化</NTag>
                  <NTag v-if="agent.drive?.skipped" size="small" type="warning" round>需要注意</NTag>
                </span>
              </summary>
              <div class="preview-agent-body">
                <dl v-if="agent.changes.length">
                  <div v-for="change in orderedChanges(agent)" :key="`${agent.agentId}-${change.field}`">
                    <dt>{{ change.label }}</dt>
                    <dd>
                      <span class="preview-val-before">{{ changeValue(change, change.before, 'before', agent) }}</span>
                      <strong class="preview-val-arrow">→</strong>
                      <span class="preview-val-after">{{ changeValue(change, change.after, 'after', agent) }}</span>
                    </dd>
                  </div>
                </dl>
                <p v-else class="meta">该角色没有配置变化。</p>
                <ul v-if="driveOperationRows(agent.drive).length" class="drive-operations" aria-label="驱动盘同步变化">
                  <li v-for="(operation, index) in driveOperationRows(agent.drive)" :key="`${agent.agentId}-drive-${index}`">
                    <span>{{ operation.label }}</span>
                    <DriveDiscSourceTags v-if="operation.disc" :disc="operation.disc" show-scanner-sequence />
                  </li>
                </ul>
                <NAlert v-if="agent.drive?.skipped" type="warning" :title="agent.drive.reason" />
              </div>
            </details>
          </div>
        </NSpin>
        <template #footer>
          <div class="modal-actions calculation-modal-footer">
            <NButton :disabled="applying || planning" @click="closePreview">取消</NButton>
            <NButton
              type="primary"
              :loading="applying"
              :disabled="planning || accountUnavailable || hasBlockingErrors(previewPlan) || hasUnresolvedConflicts(previewPlan)"
              @click="confirmImport"
            >
              <template #icon><Download :size="16" /></template>
              {{ previewPlan?.kind === 'enka-rebind' ? '确认更换 UID' : '确认导入' }}
            </NButton>
          </div>
        </template>
      </NCard>
    </NModal>

    <!-- 展柜撤销二次确认弹窗 -->
    <ConfirmDialog
      :show="showEnkaUndoConfirm"
      title="撤销上次展柜导入"
      message="将回退上一次公开展柜导入写入的驱动盘、展柜套装与角色配置。确认后执行回滚，不会影响你的自选 Buff 与自定义套装。"
      confirm-text="确认撤销"
      danger
      :busy="undoing"
      @update:show="value => { if (!undoing) showEnkaUndoConfirm = value }"
      @confirm="confirmUndoEnkaImport"
    />
  </section>
</template>

<style scoped>
.import-view {
  width: 100%;
  max-width: 1020px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
}

.import-page-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px 16px;
  padding-top: 2px;
}

.import-head-left {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

.import-title-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 10px;
}

.import-page-head h1 {
  margin: 0;
  font-size: 22px;
  font-weight: 800;
  letter-spacing: -0.02em;
  color: var(--app-text);
}

.import-account-pill {
  display: inline-flex;
  align-items: center;
  padding: 3px 10px;
  border: 1px solid var(--app-border);
  border-radius: 999px;
  background: var(--app-panel);
  color: var(--app-text-secondary);
  font-size: 12px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.import-account-pill.is-error {
  border-color: var(--app-red-line);
  background: var(--app-red-soft);
  color: var(--app-red-strong);
}

.import-head-backup-hint {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  color: var(--app-muted);
}

.import-head-backup-link,
.import-card-link {
  color: var(--app-blue-strong);
  font-weight: 600;
  text-decoration: none;
  text-underline-offset: 3px;
}

.import-head-backup-link:hover,
.import-card-link:hover {
  text-decoration: underline;
}

.import-head-backup-link:focus-visible,
.import-card-link:focus-visible {
  outline: var(--app-focus-ring);
  border-radius: 4px;
}

.import-neutral-banner {
  padding: 10px 14px;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius-sm);
  background: var(--app-panel-muted);
  color: var(--app-text-secondary);
  font-size: 13px;
  line-height: 1.5;
}

#account-snapshot {
  scroll-margin-top: calc(var(--app-topbar-height, 56px) + 18px);
}

.import-card {
  min-width: 0;
}

.import-card-head {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-bottom: 14px;
}

.import-card-desc {
  margin: 0;
  font-size: 13px;
  line-height: 1.5;
  color: var(--app-text-secondary);
}

.import-limitation-box {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px 8px;
  padding: 9px 12px;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius-sm);
  background: var(--app-panel-muted);
  color: var(--app-text-secondary);
  font-size: 13px;
  line-height: 1.55;
}

.field-label {
  display: block;
  margin-bottom: 6px;
  color: var(--app-text-secondary);
  font-size: 13px;
  font-weight: 600;
}

.uid-row {
  display: flex;
  gap: 8px;
  align-items: center;
  flex-wrap: wrap;
}

.import-scope-strip {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 12px;
}

.scope-pill {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px;
  padding: 4px 10px;
  border: 1px solid var(--app-border);
  border-radius: 999px;
  font-size: 12px;
  line-height: 1.45;
  color: var(--app-text-secondary);
}

.scope-pill--update {
  border-color: var(--app-accent-surface-border);
  background: var(--app-accent-surface);
}

.scope-pill--keep {
  background: var(--app-panel-muted);
}

.scope-pill strong {
  color: var(--app-text);
  font-weight: 650;
}

.block {
  margin-top: 12px;
}

.import-card-footer-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px solid var(--app-border);
  font-size: 13px;
}

.import-card-footer-bar--subtle {
  justify-content: flex-start;
  gap: 6px 10px;
}

.import-card-footer-copy {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--app-muted);
  min-width: 0;
}

.capture-only-entry {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px 16px;
}

.capture-only-copy {
  flex: 1 1 280px;
  min-width: 0;
}

.capture-only-title {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: var(--app-text);
}

.capture-only-title h2 {
  margin: 0;
  font-size: 16px;
  font-weight: 650;
}

.capture-only-copy p {
  margin: 4px 0 0;
  color: var(--app-muted);
  font-size: 13px;
  line-height: 1.5;
}

.list-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px 12px;
}

.list-header-left {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
  min-width: 0;
}

.list-header h2 {
  margin: 0;
  font-size: 16px;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
}

.list-quick-select {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

.list-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  flex-wrap: wrap;
}

.showcase-agent-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  margin-top: 12px;
}

.showcase-agent-card {
  display: grid;
  grid-template-columns: 40px minmax(0, 1fr);
  align-items: start;
  gap: 10px;
  padding: 10px 12px;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius-sm);
  background: var(--app-panel);
  cursor: pointer;
  transition: border-color 0.15s ease, background-color 0.15s ease;
  min-width: 0;
}

.showcase-agent-card:hover {
  border-color: var(--app-border-strong);
}

.showcase-agent-card.is-selected {
  border-color: var(--app-accent-surface-border);
  background: var(--app-accent-surface);
}

.showcase-agent-content {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

.showcase-agent-line1 {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
}

.showcase-agent-identity {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.showcase-agent-identity strong {
  font-size: 14px;
  font-weight: 650;
  color: var(--app-text);
}

.showcase-agent-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 6px;
  font-variant-numeric: tabular-nums;
}

.build-chip {
  display: inline-flex;
  align-items: center;
  padding: 1px 6px;
  border-radius: 6px;
  background: var(--app-panel-muted);
  color: var(--app-text-secondary);
  font-size: 12px;
  line-height: 1.4;
}

.undo-slots-bar {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 14px;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius);
  background: var(--app-panel);
}

.undo-slot-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
}

.undo-slot-row + .undo-slot-row {
  padding-top: 8px;
  border-top: 1px solid var(--app-border);
}

.undo-slot-copy {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: var(--app-text-secondary);
  font-size: 13px;
  font-weight: 500;
}

.synced-summary-card {
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius);
  background: var(--app-panel);
  overflow: hidden;
}

.synced-summary-toggle {
  width: 100%;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px 14px;
  padding: 12px 16px;
  border: 0;
  background: transparent;
  color: var(--app-text);
  cursor: pointer;
  text-align: left;
}

.synced-summary-toggle:hover {
  background: var(--app-panel-muted);
}

.synced-summary-toggle:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: -2px;
}

.synced-summary-left {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.synced-avatar-stack {
  display: inline-flex;
  align-items: center;
}

.synced-stack-avatar {
  border: 2px solid var(--app-panel);
}

.synced-stack-avatar + .synced-stack-avatar {
  margin-left: -8px;
}

.synced-summary-title {
  margin: 0;
  font-size: 14px;
  font-weight: 650;
  color: var(--app-text);
  font-variant-numeric: tabular-nums;
}

.synced-summary-action {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 13px;
  font-weight: 500;
  color: var(--app-muted);
}

.synced-summary-chevron {
  transition: transform 0.16s ease;
}

.synced-summary-chevron.is-open {
  transform: rotate(180deg);
}

.synced-summary-body {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 12px 16px 16px;
  border-top: 1px solid var(--app-border);
}

.synced-group {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.synced-group-title {
  margin: 0;
  font-size: 12px;
  font-weight: 650;
  color: var(--app-muted);
  font-variant-numeric: tabular-nums;
}

.synced-agent-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.synced-agent-item {
  display: grid;
  grid-template-columns: 36px minmax(0, 1fr);
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius-sm);
  background: var(--app-panel-muted);
  min-width: 0;
}

.synced-agent-copy {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.synced-agent-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.synced-agent-head strong {
  font-size: 13px;
  font-weight: 650;
  color: var(--app-text);
}

.synced-source-badge {
  display: inline-flex;
  align-items: center;
  padding: 1px 6px;
  border: 1px solid var(--app-border);
  border-radius: 999px;
  background: var(--app-panel);
  color: var(--app-text-secondary);
  font-size: 11px;
  font-weight: 600;
}

.synced-agent-time {
  margin-left: auto;
  font-size: 11px;
  color: var(--app-faint);
  font-variant-numeric: tabular-nums;
}

.synced-agent-meta {
  font-size: 12px;
  color: var(--app-muted);
  overflow-wrap: anywhere;
  font-variant-numeric: tabular-nums;
}

.meta {
  color: var(--app-muted);
  font-size: 12px;
  overflow-wrap: anywhere;
}

.preview-modal {
  box-sizing: border-box;
  min-width: 0;
  width: min(760px, calc(100vw - 24px));
  max-width: 760px;
  max-height: min(760px, calc(100vh - 24px));
  max-height: min(760px, calc(100dvh - 24px));
}

.preview-content {
  display: flex;
  flex-direction: column;
  gap: 12px;
  max-height: calc(100vh - 220px);
  max-height: calc(100dvh - 220px);
  overflow: auto;
}

.rebind-summary {
  padding: 12px;
  border: 1px solid var(--app-amber-line);
  border-radius: var(--app-radius-sm);
  background: var(--app-amber-soft);
  color: var(--app-text-secondary);
}

.rebind-summary ul {
  margin: 8px 0 0;
  padding-left: 20px;
}

.rebind-summary li + li {
  margin-top: 4px;
}

.preview-agent {
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius-sm);
  background: var(--app-panel);
}

.preview-agent summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 12px;
  cursor: pointer;
  list-style: none;
}

.preview-agent summary::-webkit-details-marker {
  display: none;
}

.preview-agent summary:focus-visible {
  outline: 2px solid var(--app-blue);
  outline-offset: -2px;
}

.preview-agent-title {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.preview-agent-chevron {
  flex: 0 0 auto;
  color: var(--app-muted);
  transition: transform 150ms ease;
}

.preview-agent[open] .preview-agent-chevron {
  transform: rotate(90deg);
}

.preview-agent-tags {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
  flex-wrap: wrap;
}

.preview-agent-body {
  padding: 8px 12px 12px;
  border-top: 1px solid var(--app-border);
  background: var(--app-panel-muted);
}

.preview-agent dl {
  margin: 0;
}

.preview-agent dl div {
  display: grid;
  grid-template-columns: 112px minmax(0, 1fr);
  gap: 8px;
  padding: 4px 0;
  font-size: 13px;
}

.preview-agent dt {
  color: var(--app-muted);
}

.preview-agent dd {
  margin: 0;
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 6px;
  overflow-wrap: anywhere;
  font-variant-numeric: tabular-nums;
}

.preview-val-before {
  color: var(--app-muted);
}

.preview-val-arrow {
  color: var(--app-faint);
}

.preview-val-after {
  color: var(--app-text);
  font-weight: 600;
}

.drive-operations {
  margin: 8px 0 0;
  padding-left: 18px;
  color: var(--app-text-secondary);
  font-size: 13px;
  overflow-wrap: anywhere;
}

.drive-operations li + li {
  margin-top: 4px;
}

.drive-operations li {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.modal-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
}

@media (max-width: 680px) {
  .showcase-agent-grid,
  .synced-agent-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 480px) {
  .import-page-head,
  .list-header {
    align-items: flex-start;
    flex-direction: column;
  }

  .list-actions {
    width: 100%;
    justify-content: flex-start;
  }

  .uid-row > * {
    width: 100%;
    max-width: none !important;
  }

  .synced-agent-time {
    width: 100%;
    margin-left: 0;
  }

  .preview-agent summary {
    align-items: flex-start;
    flex-direction: column;
  }

  .preview-agent-tags {
    justify-content: flex-start;
  }

  .preview-agent dl div {
    grid-template-columns: minmax(0, 1fr);
    gap: 2px;
  }
}
</style>
