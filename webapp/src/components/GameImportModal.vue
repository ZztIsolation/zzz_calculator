<script setup lang="ts">
import { useCaptureCountdown } from "./useCaptureCountdown"
import { captureOwnerChoices } from "@runtime/game-import-coordination"
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue"
import { NAlert, NButton, NModal, NProgress, NSelect, NSpin, NTag, useMessage } from "naive-ui"
import {
  Clock,
  Copy,
  Download,
  Info,
  Radar,
  Radio,
  Square,
} from "lucide-vue-next"
import DriveDiscImportUndo from "@/components/DriveDiscImportUndo.vue"
import DriveDiscSourceTags from "@/components/DriveDiscSourceTags.vue"
import OcrScannerPanel from "@/components/OcrScannerPanel.vue"
import ScannerErrorState from "@/components/ScannerErrorState.vue"
import { formatDiscMainStat, resolveDriveDiscName } from "@/components/discs/discsHelpers"
import { useAccountStore } from "@/stores/account"
import { useCatalogStore } from "@/stores/catalog"
import { helperVersionAtLeast, REQUIRED_HELPER_VERSION, useInventoryStore } from "@/stores/inventory"
import { loadHelperManifest } from "@runtime/helper-manifest"
import {
  CAPTURE_ENGINE_TIMEOUT_MS,
  PACKET_CAPTURE_ACTIVE_OWNER_STORAGE_KEY,
  usePacketCaptureStore,
  type PacketCaptureOverwriteMode,
  type PacketCaptureScope,
} from "@/stores/packet-capture"

export type GameImportTab = "capture" | "ocr"

const props = withDefaults(defineProps<{
  show: boolean
  initialTab?: GameImportTab
  initialScope?: PacketCaptureScope
}>(), {
  initialTab: "capture",
  initialScope: undefined,
})

const emit = defineEmits<{
  (e: "update:show", value: boolean): void
  (e: "imported", result: any): void
}>()

const message = useMessage()
const accountStore = useAccountStore()
const catalogStore = useCatalogStore()
const inventoryStore = useInventoryStore()
const captureStore = usePacketCaptureStore()

const activeTab = ref<GameImportTab>(props.initialTab)
const captureTabButton = ref<HTMLButtonElement | null>(null)
const ocrTabButton = ref<HTMLButtonElement | null>(null)
const selectedCaptureOwnerId = ref("")
const switchingToOcr = ref(false)

const nowMs = useCaptureCountdown(
  () => props.show && captureStore.isListening && captureStore.status !== "live",
  () => captureStore.listeningStartedAt,
)

function handleCrossTabStorageChange(event: StorageEvent) {
  if (!event.key || event.key === PACKET_CAPTURE_ACTIVE_OWNER_STORAGE_KEY) {
    captureStore.syncExternalTabClaim()
  }
}

function handleWindowFocus() {
  captureStore.syncExternalTabClaim()
}

onMounted(() => {
  if (typeof window !== "undefined") {
    window.addEventListener("storage", handleCrossTabStorageChange)
    window.addEventListener("focus", handleWindowFocus)
  }
})

onBeforeUnmount(() => {
  if (typeof window !== "undefined") {
    window.removeEventListener("storage", handleCrossTabStorageChange)
    window.removeEventListener("focus", handleWindowFocus)
  }
  captureStore.stopCaptureHelperPolling()
})

const modalBusyLock = computed(() => inventoryStore.importApplying || captureStore.status === "importing")

const accountChoice = computed(() => captureOwnerChoices(
  accountStore.owners, accountStore.currentOwnerId,
  selectedCaptureOwnerId.value, captureStore.targetOwnerId, captureStore.targetOwnerLabel,
))
const currentAccountLabel = computed(() => accountChoice.value.currentLabel)
const hasMultipleAccounts = computed(() => accountChoice.value.options.length > 1)
const accountOptions = computed(() => accountChoice.value.options)
const configTargetOwnerId = computed(() => accountChoice.value.configId)
const configTargetOwnerLabel = computed(() => accountChoice.value.configLabel)
const configTargetWillSwitch = computed(() => accountChoice.value.willSwitch)
const needsTarget = computed(() => captureStore.previewError?.code === "TARGET_OWNER_MISSING")
const previewTargetOwnerId = computed(() => needsTarget.value ? null : accountChoice.value.previewId)
const previewTargetOwnerLabel = computed(() => accountChoice.value.previewLabel)

const doneDescription = computed(() => {
  const targetLabel = captureStore.targetOwnerLabel || currentAccountLabel.value
  if (captureStore.lastImportSummary?.idempotent) {
    return `该结果已导入过，未重复写入账号「${targetLabel}」。`
  }
  if (captureStore.lastImportSummary?.isNoop) {
    return `账号「${targetLabel}」的数据已是最新，无需更改。`
  }
  return `已写入账号「${targetLabel}」。`
})

watch(
  () => accountStore.currentOwnerId,
  nextOwnerId => {
    const normalized = String(nextOwnerId ?? "").trim()
    if (normalized) {
      selectedCaptureOwnerId.value = normalized
    }
  },
  { immediate: true },
)

watch(
  () => accountStore.owners,
  owners => {
    if (selectedCaptureOwnerId.value) {
      const exists = accountChoice.value.configExists
      if (!exists) {
        selectedCaptureOwnerId.value = String(accountStore.currentOwnerId ?? "")
      }
    }
    if (captureStore.status === "preview" && captureStore.targetOwnerId) {
      const targetExists = accountChoice.value.previewExists
      if (!targetExists) {
        void captureStore.reconcileDeletedTargetOwner()
      }
    }
  },
)

const helperConnectedAndReady = computed(() => (
  (captureStore.connected || inventoryStore.scanConnected)
  && captureStore.supportsPacketCapture
))

const canFallbackToOcrBeforeUpgrade = computed(() => {
  const currentVersion = String(captureStore.helperVersion || inventoryStore.scanHelperVersion || "").trim()
  return Boolean(currentVersion) && helperVersionAtLeast(currentVersion, REQUIRED_HELPER_VERSION)
})

const helperHoverDetails = computed(() => {
  const helperVer = captureStore.helperVersion || inventoryStore.scanHelperVersion
  const engineVer = captureStore.captureState?.engineVersion || captureStore.captureState?.installedVersion
  const parts = []
  if (helperVer) parts.push(`扫描助手 v${helperVer}`)
  if (engineVer) parts.push(`抓包引擎 v${engineVer}`)
  return parts.join(" · ") || "扫描助手已连接"
})

const captureTabBadgeText = computed(() => {
  if (captureStore.helperUpdating) return `更新 ${captureStore.helperUpdatePercent}%`
  return captureStore.backgroundBadgeText
})

const ocrTabBadgeText = computed(() => {
  if (inventoryStore.scanIsActive) return "扫描中"
  if (inventoryStore.scanStatus === "review") return "待确认"
  return ""
})

const remainingCountdownText = computed(() => {
  if (!captureStore.isListening || captureStore.status === "live") return ""
  const startedAt = captureStore.listeningStartedAt || nowMs.value
  const elapsed = Math.max(0, nowMs.value - startedAt)
  const remainingSec = Math.max(0, Math.ceil((CAPTURE_ENGINE_TIMEOUT_MS - elapsed) / 1000))
  const mins = Math.floor(remainingSec / 60)
  const secs = remainingSec % 60
  return `剩余 ${mins}:${String(secs).padStart(2, "0")}`
})

const listeningHeading = computed(() => {
  if (captureStore.status === "live") return "后台同步运行中"
  if (captureStore.status === "capturing") return "正在读取游戏数据…"
  if (captureStore.status === "starting") return "正在启动抓包监听…"
  return "等待进入游戏"
})

const previewData = computed(() => captureStore.previewPlan?.preview ?? null)
const previewDiscSummary = computed(() => previewData.value?.driveDiscs?.summary ?? {
  added: 0,
  updated: 0,
  skipped: 0,
  removed: 0,
})
const previewChangedAgentCount = computed(() => (
  (previewData.value?.agents ?? []).filter((agent: any) => agent.hasChanges).length
))
const previewTeammateOnlyAgentCount = computed(() => (
  (previewData.value?.agents ?? []).filter((agent: any) => agent.teammateOnly).length
))
const previewUnknownSets = computed<number[]>(() => (
  Array.isArray(previewData.value?.driveDiscs?.unknownSetGameIds)
    ? previewData.value.driveDiscs.unknownSetGameIds
    : []
))

const previewRemovedDiscs = computed<any[]>(() => captureStore.previewPlan?.removedDiscs ?? [])

function removedDiscSetName(disc: any): string {
  return resolveDriveDiscName(disc, catalogStore.driveDiscSets ?? [])
}

function removedDiscMainStat(disc: any): string {
  return formatDiscMainStat(disc, catalogStore.meta)
}

function isManualOnlyDisc(disc: any): boolean {
  const hasSnapshot = Boolean(disc?.provenance?.accountSnapshot)
  const isManual = Boolean(disc?.provenance?.manual) || String(disc?.source?.type ?? "").toLowerCase() === "manual"
  return isManual && !hasSnapshot
}

const canStartCapture = computed(() => (
  captureStore.supportsPacketCapture
  && !captureStore.isOcrScanBusy
  && !captureStore.isActive
  && !captureStore.isExternalTabCapturing
  && captureStore.manifestStatus !== "updating"
  && captureStore.manifestStatus !== "disabled"
))

const captureConnectErrorVariant = computed(() => {
  const code = String(captureStore.failure?.code ?? "")
  if (code === "loopback_permission_denied") return "browser-permission" as const
  if (code === "helper_origin_rejected") return "helper-rejected" as const
  if (code === "helper_websocket_blocked") return "browser-websocket" as const
  return "diagnostic-failure" as const
})

const showCaptureDisclaimer = computed(() => (
  !captureStore.helperUpdating
  && !captureStore.isListening
  && !["ensuring", "preview", "importing", "done", "error"].includes(captureStore.status)
))

function syncTabForOpen() {
  if (inventoryStore.scanIsActive || inventoryStore.scanStatus === "review") {
    activeTab.value = "ocr"
    return
  }
  if (captureStore.isActive || captureStore.status === "preview") {
    activeTab.value = "capture"
    return
  }
  activeTab.value = props.initialTab
  if (props.initialScope) {
    captureStore.scope = props.initialScope
  }
}

let modalOpenGeneration = 0

watch(() => props.show, async (visible, wasVisible) => {
  const gen = ++modalOpenGeneration
  if (visible) {
    captureStore.resetCompletedOrFailedState()
    captureStore.syncExternalTabClaim()
    syncTabForOpen()
    void loadHelperManifest()
    void captureStore.loadCaptureManifest()
    await accountStore.load().catch(() => {})
    if (!props.show || gen !== modalOpenGeneration) return
    if (accountStore.currentOwnerId && !captureStore.isActive && captureStore.status !== "preview") {
      selectedCaptureOwnerId.value = String(accountStore.currentOwnerId)
    }
    if (activeTab.value === "capture") {
      inventoryStore.stopScannerPolling()
      await captureStore.connectForCapture({ launchIfMissing: "auto" })
    } else {
      captureStore.stopCaptureHelperPolling()
      await inventoryStore.openScannerPanel()
      if (!props.show || gen !== modalOpenGeneration) return
      captureStore.syncFromBridge()
    }
  } else if (wasVisible) {
    captureStore.stopCaptureHelperPolling()
    if (captureStore.helperUpdating) {
      message.info("扫描助手正在后台更新，可点「从游戏导入」查看进度")
    } else if (captureStore.isListening) {
      message.info("抓包仍在后台运行，可点「从游戏导入」回来查看")
    } else if (["scanning", "stopping"].includes(inventoryStore.scanStatus)) {
      message.warning("屏幕扫描仍在后台运行，可点「从游戏导入」回来查看")
    }
    if (!captureStore.isActive && !captureStore.helperUpdating && !inventoryStore.scanHelperUpdating) {
      inventoryStore.closeScannerPanel()
      captureStore.syncFromBridge()
    }
  }
}, { immediate: true })

async function selectTab(nextTab: GameImportTab, focusTab = false) {
  activeTab.value = nextTab
  if (focusTab) {
    await nextTick()
    if (nextTab === "ocr") ocrTabButton.value?.focus()
    else captureTabButton.value?.focus()
  }
  if (nextTab === "ocr") {
    captureStore.stopCaptureHelperPolling()
    await inventoryStore.openScannerPanel()
    captureStore.syncFromBridge()
  } else {
    inventoryStore.stopScannerPolling()
    captureStore.resetCompletedOrFailedState()
    void captureStore.loadCaptureManifest()
    await captureStore.connectForCapture({ launchIfMissing: "auto" })
  }
}

function handleTabKeydown(event: KeyboardEvent) {
  if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
    event.preventDefault()
    void selectTab(activeTab.value === "capture" ? "ocr" : "capture", true)
  } else if (event.key === "Home") {
    event.preventDefault()
    void selectTab("capture", true)
  } else if (event.key === "End") {
    event.preventDefault()
    void selectTab("ocr", true)
  }
}

function requestClose() {
  if (modalBusyLock.value) return
  pendingCommittedCaptureResult = undefined
  emit("update:show", false)
}

function openHelperDownload() {
  window.open(inventoryStore.scanHelperDownloadUrl, "_blank")
}

function openHelperDownloadAndWait() {
  openHelperDownload()
  captureStore.beginHelperDownloadWait()
}

async function handleConnectClick() {
  await captureStore.connectForCapture({ launchIfMissing: true })
}

async function handleManualReconnectClick() {
  await captureStore.connectForCapture({ launchIfMissing: false })
}

function handleConfigOwnerChange(nextOwnerId: string | number | null) {
  const normalized = String(nextOwnerId ?? "").trim()
  if (normalized) {
    selectedCaptureOwnerId.value = normalized
  }
}

async function handlePreviewOwnerChange(nextOwnerId: string | number | null) {
  const normalized = String(nextOwnerId ?? "").trim()
  if (!normalized) return
  selectedCaptureOwnerId.value = normalized
  await captureStore.updatePreviewTargetOwner(normalized)
}

async function handleStartCapture() {
  await captureStore.startCapture({
    mode: "once",
    scope: captureStore.scope,
    overwriteMode: captureStore.overwriteMode,
    ownerId: configTargetOwnerId.value,
  })
}

async function handleStopCapture() {
  await captureStore.stopCapture()
  message.info("已停止抓包")
}

async function handleStopAndSwitchToOcr() {
  if (switchingToOcr.value) return
  switchingToOcr.value = true
  try {
    if (captureStore.isListening || captureStore.isActive) {
      await captureStore.stopCapture()
    }
    if (captureStore.isActive) {
      message.warning("抓包仍在停止中，请稍候再切换到屏幕扫描")
      return
    }
    await selectTab("ocr", true)
  } finally {
    switchingToOcr.value = false
  }
}

let pendingCommittedCaptureResult: unknown = undefined
watch(() => [props.show, captureStore.refreshCommitSeq, accountStore.currentOwnerId], () => {
  pendingCommittedCaptureResult = undefined
}, { flush: "sync" })

async function handleConfirmPreview() {
  const result = await captureStore.confirmPreviewImport()
  if (result) {
    if (captureStore.refreshOwner) {
      pendingCommittedCaptureResult = result
      message.warning(captureStore.statusMessage || "抓包已导入，但页面刷新失败。")
      return
    }
    pendingCommittedCaptureResult = undefined
    if (captureStore.targetOwnerId === accountStore.currentOwnerId) {
      message.success(captureStore.statusMessage || "抓包导入完成")
    }
    emit("imported", result)
  }
}

async function handleRetryCaptureImportRefresh() {
  if (captureStore.refreshingImport) return
  const result = await captureStore.retryImportRefresh()
  if (result === "loaded") {
    message.success("页面已重新加载。")
    if (pendingCommittedCaptureResult !== undefined) {
      const committed = pendingCommittedCaptureResult
      pendingCommittedCaptureResult = undefined
      emit("imported", committed)
    }
  } else if (result === "failed") {
    message.warning("抓包已导入，但页面刷新仍失败，请稍后重试。")
  } else if (result === "switched") {
    pendingCommittedCaptureResult = undefined
  }
}

async function copyDiagnostics() {
  const summary = captureStore.buildDiagnosticSummary()
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(summary)
      message.success("已复制诊断信息")
      return
    }
  } catch {
    // Fall back below when clipboard access is blocked
  }
  message.warning("浏览器未能自动写入剪贴板，请稍后重试或打开日志查看")
}

async function handleFailureAction(kind: string) {
  if (kind === "switch_to_ocr") {
    await selectTab("ocr", true)
    return
  }
  if (kind === "retry_capture" || kind === "retry") {
    await handleStartCapture()
    return
  }
  if (kind === "repair_capture" || kind === "repair") {
    await captureStore.startCapture({
      mode: "once",
      scope: captureStore.scope,
      overwriteMode: captureStore.overwriteMode,
      ownerId: configTargetOwnerId.value,
      forceRepair: true,
    })
    return
  }
  if (kind === "update_helper") {
    await captureStore.upgradeHelperForCapture()
    return
  }
  if (kind === "retry_connect") {
    await handleConnectClick()
    return
  }
  if (kind === "retry_import") {
    if (captureStore.previewPlan) {
      await handleConfirmPreview()
    } else if (captureStore.pendingSnapshot) {
      await captureStore.buildPreviewPlan()
    }
    return
  }
  if (kind === "copy_diagnostics") {
    await copyDiagnostics()
    return
  }
  if (kind === "open_logs") {
    inventoryStore.ensureScannerBridge().openLogFolder()
    return
  }
  if (kind === "download_helper") {
    openHelperDownloadAndWait()
  }
}

function setScope(scope: PacketCaptureScope) {
  void captureStore.updateScope(scope)
}

function setOverwriteMode(mode: PacketCaptureOverwriteMode) {
  if (mode === "overwrite" && captureStore.isPendingCaptureIncomplete) return
  void captureStore.updateOverwriteMode(mode)
}

async function handleRecaptureFromPreview() {
  captureStore.discardPreview()
  await handleStartCapture()
}
</script>

<template>
  <NModal
    :show="props.show"
    preset="card"
    title="从游戏导入"
    class="calculation-modal game-import-modal"
    style="width: min(760px, calc(100vw - 16px)); max-width: 760px"
    :mask-closable="!modalBusyLock"
    :close-on-esc="!modalBusyLock"
    :closable="!modalBusyLock"
    @update:show="visible => { if (!modalBusyLock) emit('update:show', visible) }"
  >
    <div class="game-import-surface ui-layout-scope" data-layout-surface="game-import-modal">
      <!-- 顶部双模式分段切换（默认左抓包，右屏幕扫描 OCR） -->
      <div class="game-import-tabs" role="tablist" aria-label="游戏数据读取模式" @keydown="handleTabKeydown">
        <button
          id="game-import-tab-capture"
          ref="captureTabButton"
          type="button"
          role="tab"
          class="game-import-tab"
          :class="{ active: activeTab === 'capture' }"
          :aria-selected="activeTab === 'capture'"
          aria-controls="game-import-panel-capture"
          :tabindex="activeTab === 'capture' ? 0 : -1"
          data-testid="tab-packet-capture"
          @click="selectTab('capture')"
        >
          <Radio :size="16" aria-hidden="true" />
          <span>抓包读取</span>
          <span v-if="captureTabBadgeText" class="tab-live-badge">{{ captureTabBadgeText }}</span>
        </button>
        <button
          id="game-import-tab-ocr"
          ref="ocrTabButton"
          type="button"
          role="tab"
          class="game-import-tab"
          :class="{ active: activeTab === 'ocr' }"
          :aria-selected="activeTab === 'ocr'"
          aria-controls="game-import-panel-ocr"
          :tabindex="activeTab === 'ocr' ? 0 : -1"
          data-testid="tab-ocr-scan"
          @click="selectTab('ocr')"
        >
          <Radar :size="16" aria-hidden="true" />
          <span>屏幕扫描 (OCR)</span>
          <span v-if="ocrTabBadgeText" class="tab-live-badge">{{ ocrTabBadgeText }}</span>
        </button>
      </div>

      <!-- 屏幕扫描 (OCR) Tab -->
      <div
        v-show="activeTab === 'ocr'"
        id="game-import-panel-ocr"
        role="tabpanel"
        aria-labelledby="game-import-tab-ocr"
        class="game-import-panel"
        data-testid="panel-ocr-scan"
      >
        <OcrScannerPanel
          :capture-busy="captureStore.isActive"
          @switch-to-capture="selectTab('capture', true)"
          @close-modal="requestClose"
        />
      </div>

      <!-- 抓包读取 Tab -->
      <div
        v-show="activeTab === 'capture'"
        id="game-import-panel-capture"
        role="tabpanel"
        aria-labelledby="game-import-tab-capture"
        class="game-import-panel"
        data-testid="panel-packet-capture"
      >
        <!-- 非 Windows 或 manifest 更新中/禁用提示 -->
        <NAlert
          v-if="!captureStore.captureRecommended"
          type="warning"
          :title="captureStore.manifestStatus === 'updating' ? '抓包暂时维护中' : captureStore.manifestStatus === 'disabled' ? '抓包功能暂未开放' : '当前系统不支持抓包'"
          data-testid="capture-not-recommended-alert"
        >
          <p class="panel-alert-copy">{{ captureStore.captureNotRecommendedReason }}</p>
          <div class="panel-alert-actions">
            <NButton size="small" type="primary" @click="selectTab('ocr', true)">改用屏幕扫描 (OCR)</NButton>
          </div>
        </NAlert>

        <!-- OCR 扫描活跃互斥提示（助手自升级期间不误报） -->
        <NAlert
          v-if="captureStore.isOcrScanRunning"
          type="warning"
          title="屏幕扫描尚未结束"
          data-testid="capture-ocr-mutex-alert"
        >
          <p class="panel-alert-copy">停止当前屏幕扫描后即可使用抓包。</p>
          <div class="panel-alert-actions">
            <NButton size="small" @click="selectTab('ocr', true)">查看扫描进度</NButton>
          </div>
        </NAlert>
        <NAlert
          v-else-if="captureStore.isOcrPreparing && !captureStore.helperUpgradeRequired && !captureStore.helperUpdating"
          type="info"
          title="正在准备屏幕扫描"
          data-testid="capture-ocr-mutex-alert"
        >
          <p class="panel-alert-copy">请等待准备完成，或切到屏幕扫描页查看进度。</p>
          <div class="panel-alert-actions">
            <NButton size="small" @click="selectTab('ocr', true)">查看准备进度</NButton>
          </div>
        </NAlert>

        <!-- 助手升级中 / 旧版助手内联升级（优先于断连态，避免重启瞬间闪回未连接卡） -->
        <div
          v-if="captureStore.helperUpdating || captureStore.helperUpgradeRequired"
          class="capture-card capture-card--compact"
          data-testid="capture-helper-upgrade-card"
        >
          <template v-if="captureStore.helperUpdating">
            <h3 class="capture-card-title">正在更新扫描助手…</h3>
            <div class="capture-progress-block">
              <NProgress type="line" :percentage="captureStore.helperUpdatePercent" />
              <p class="capture-card-copy">{{ captureStore.helperUpdateMessage || "正在下载更新…" }}</p>
            </div>
            <NAlert v-if="captureStore.helperUpdateError" type="error" :title="captureStore.helperUpdateError" />
            <p class="capture-hero-caption">关闭弹窗后会继续在后台更新。</p>
            <div v-if="captureStore.helperUpdateError" class="capture-action-row">
              <NButton type="primary" @click="captureStore.upgradeHelperForCapture()">重试更新</NButton>
              <NButton secondary @click="openHelperDownload">手动下载</NButton>
            </div>
          </template>
          <template v-else>
            <h3 class="capture-card-title">需要更新扫描助手</h3>
            <p class="capture-card-copy">
              <template v-if="canFallbackToOcrBeforeUpgrade">
                当前版本 {{ captureStore.helperVersion ? `v${captureStore.helperVersion}` : "旧版" }} → v{{ captureStore.targetHelperVersion }}，更新前仍可使用屏幕扫描。
              </template>
              <template v-else>
                当前版本 {{ captureStore.helperVersion ? `v${captureStore.helperVersion}` : "旧版" }} → v{{ captureStore.targetHelperVersion }}，请先更新扫描助手后再继续导入。
              </template>
            </p>
            <NAlert v-if="captureStore.helperUpdateError" type="error" :title="captureStore.helperUpdateError" />
            <div class="capture-action-row">
              <NButton
                type="primary"
                data-testid="capture-upgrade-helper-btn"
                @click="captureStore.upgradeHelperForCapture()"
              >
                更新助手
              </NButton>
              <NButton
                v-if="canFallbackToOcrBeforeUpgrade"
                secondary
                data-testid="upgrade-fallback-ocr-btn"
                @click="selectTab('ocr', true)"
              >
                暂用屏幕扫描 (OCR)
              </NButton>
              <NButton quaternary size="small" @click="openHelperDownload">手动下载</NButton>
            </div>
          </template>
        </div>

        <!-- 未连接助手：确定性故障走统一错误卡，否则按新老用户温和引导并后台轮询 -->
        <template
          v-else-if="!captureStore.connected && !captureStore.connecting && !captureStore.isListening && !['preview', 'done', 'importing'].includes(captureStore.status)"
        >
          <ScannerErrorState
            v-if="captureStore.failure && !['launching', 'downloading'].includes(captureStore.helperWaitMode)"
            :variant="captureConnectErrorVariant"
            :failure="captureStore.failure"
            data-testid="capture-connect-error-state"
            @action="handleFailureAction"
          />
          <div
            v-else-if="captureStore.helperWaitMode === 'launching'"
            class="capture-card capture-card--onboarding"
            role="status"
            aria-live="polite"
            data-testid="capture-launching-card"
          >
            <div class="capture-onboarding-head">
              <NSpin size="small" />
              <h3 class="capture-card-title">正在启动扫描助手…</h3>
            </div>
            <p class="capture-card-copy">如果浏览器弹出系统提示，请点击允许打开扫描助手；启动后会自动连接。</p>
            <div class="capture-action-row">
              <NButton secondary @click="handleManualReconnectClick">立即重连</NButton>
              <NButton quaternary size="small" @click="openHelperDownloadAndWait">重新下载</NButton>
            </div>
          </div>
          <div
            v-else-if="captureStore.helperWaitMode === 'downloading'"
            class="capture-card capture-card--onboarding"
            role="status"
            aria-live="polite"
            data-testid="capture-downloading-wait-card"
          >
            <div class="capture-onboarding-head">
              <NSpin size="small" />
              <h3 class="capture-card-title">等待扫描助手运行…</h3>
            </div>
            <p class="capture-card-copy">下载完成后直接运行安装器，网页会自动连接，无需刷新。</p>
            <div class="capture-action-row">
              <NButton type="primary" @click="handleManualReconnectClick">我已运行，立即连接</NButton>
              <NButton secondary @click="openHelperDownloadAndWait">重新下载</NButton>
            </div>
          </div>
          <div
            v-else
            class="capture-card capture-card--onboarding"
            data-testid="capture-disconnected-card"
          >
            <h3 class="capture-card-title">下载并运行扫描助手</h3>
            <p class="capture-card-copy">
              游戏数据都在本机处理，仅保存在当前浏览器。首次使用请先下载并运行扫描助手，完成后会自动连接。
            </p>
            <div class="capture-action-row">
              <NButton
                type="primary"
                data-testid="capture-download-helper-btn"
                @click="openHelperDownloadAndWait"
              >
                <template #icon><Download :size="15" /></template>
                下载扫描助手
              </NButton>
              <NButton
                secondary
                :loading="captureStore.connecting"
                data-testid="capture-launch-connect-btn"
                @click="handleConnectClick"
              >
                已安装，启动并连接
              </NButton>
            </div>
          </div>
        </template>

        <!-- 正在连接 -->
        <div v-else-if="captureStore.connecting" class="capture-status-panel">
          <NSpin size="medium" />
          <p class="muted">正在连接扫描助手…</p>
        </div>

        <!-- 正在准备抓包组件 -->
        <div v-else-if="captureStore.status === 'ensuring'" class="capture-status-panel" data-testid="capture-ensuring-panel">
          <NProgress type="circle" :percentage="captureStore.ensureProgressPercent" />
          <p class="capture-status-title">{{ captureStore.ensureProgressText || "正在准备抓包组件…" }}</p>
        </div>

        <!-- 监听 / 等待登录 / 捕获中 -->
        <div v-else-if="captureStore.isListening" class="capture-listening-panel" data-testid="capture-listening-panel">
          <div class="capture-listening-head">
            <span class="capture-listening-owner">导入到：<strong>{{ captureStore.targetOwnerLabel || currentAccountLabel }}</strong></span>
            <span v-if="remainingCountdownText" class="capture-telemetry-pill" data-testid="capture-countdown">
              <Clock :size="12" aria-hidden="true" />
              {{ remainingCountdownText }}
            </span>
          </div>

          <NAlert
            v-if="captureStore.accountSwitchedAway"
            type="error"
            title="当前账号已切换"
            data-testid="capture-account-switched-alert"
          >
            本次抓包目标为「{{ captureStore.targetOwnerLabel || captureStore.targetOwnerId }}」，请切回原账号后再确认导入。
          </NAlert>

          <!-- 精准引导 1：检测到已在游戏内 -->
          <div
            v-if="captureStore.guidanceKind === 'already_in_town'"
            class="capture-hero-card capture-hero-card--amber"
            role="status"
            aria-live="polite"
            data-testid="capture-guidance-already-in-town"
          >
            <span class="capture-hero-badge">检测到你已在游戏内</span>
            <h3 class="capture-hero-title">请返回登录页，重新进入游戏</h3>
            <div class="capture-keycap-flow" aria-label="操作步骤：ESC 菜单，返回登录页，点击进入游戏">
              <kbd class="capture-keycap">ESC 菜单</kbd>
              <span class="capture-keycap-sep" aria-hidden="true">›</span>
              <kbd class="capture-keycap">返回登录页</kbd>
              <span class="capture-keycap-sep" aria-hidden="true">›</span>
              <kbd class="capture-keycap">点击进入游戏</kbd>
            </div>
            <p class="capture-hero-caption">重新进入后会自动读取，无需取消。</p>
          </div>

          <!-- 精准引导 2：超过 15s 未读到数据时直接替换等待卡，避免上下叠加 -->
          <NAlert
            v-else-if="captureStore.guidanceKind === 'slow_or_unadapted'"
            type="warning"
            :title="captureStore.packetCount > 0 ? '暂时没读到背包数据' : '还未检测到进入游戏'"
            data-testid="capture-guidance-timeout"
          >
            <p class="panel-alert-copy">
              {{ captureStore.packetCount > 0
                ? '已收到游戏通信但未能解析出背包，可能是游戏刚更新尚未适配，或被安全软件拦截。'
                : '请打开游戏并进入街区；如果已在街区，请按 ESC 返回登录页重进。仍无响应时可检查加速器/代理，或停止抓包改用屏幕扫描。' }}
            </p>
            <div class="panel-alert-actions">
              <NButton
                size="small"
                type="primary"
                :loading="switchingToOcr"
                data-testid="capture-timeout-switch-ocr"
                @click="handleStopAndSwitchToOcr"
              >
                停止抓包，改用屏幕扫描 (OCR)
              </NButton>
            </div>
          </NAlert>

          <!-- 默认居中 Hero 等待状态卡片 -->
          <div v-else class="capture-hero-card" role="status" aria-live="polite" data-testid="capture-listening-hero">
            <div class="capture-hero-pulse" aria-hidden="true">
              <NSpin size="medium" />
            </div>
            <h3 class="capture-hero-title">{{ listeningHeading }}</h3>
            <p class="capture-hero-subtitle">{{ captureStore.statusMessage }}</p>
          </div>

          <div v-if="captureStore.status === 'live'" class="capture-live-summary">
            <div class="capture-metric-chips">
              <NTag type="success" round>已同步 {{ captureStore.liveSyncCount }} 次</NTag>
              <NTag v-if="captureStore.lastImportSummary" round>
                最近：新增 {{ captureStore.lastImportSummary.added }} / 更新 {{ captureStore.lastImportSummary.updated }} / 移除 {{ captureStore.lastImportSummary.removed }}
              </NTag>
            </div>
            <NAlert
              v-if="captureStore.refreshOwner && captureStore.refreshOwner === accountStore.currentOwnerId"
              type="warning"
              title="抓包已导入，但页面刷新失败。"
              data-testid="capture-live-refresh-alert"
            >
              <NButton
                size="small"
                secondary
                data-testid="capture-retry-refresh-btn"
                :loading="captureStore.refreshingImport"
                @click="handleRetryCaptureImportRefresh"
              >重新加载</NButton>
            </NAlert>
            <NAlert v-if="captureStore.liveLastError" type="error" title="最近一次同步未写入" data-testid="capture-live-error-alert">
              {{ captureStore.liveLastError }}
            </NAlert>
          </div>

          <details v-if="captureStore.packetCount > 0" class="capture-tech-details" data-testid="capture-tech-details">
            <summary>排查信息</summary>
            <div class="capture-tech-details-body">
              <span data-testid="capture-packet-count">已接收数据包：{{ captureStore.packetCount }}</span>
              <span v-if="captureStore.detectedRegion">识别区服：{{ captureStore.detectedRegion }}</span>
            </div>
          </details>

          <div class="capture-action-row capture-action-row--split">
            <NButton type="error" secondary data-testid="capture-stop-button" @click="handleStopCapture">
              <template #icon><Square :size="14" /></template>
              取消抓包
            </NButton>
            <div class="capture-action-row">
              <DriveDiscImportUndo v-if="captureStore.status === 'live'" />
              <NButton secondary @click="requestClose">后台运行</NButton>
            </div>
          </div>
        </div>

        <!-- 差异预览 -->
        <div v-else-if="captureStore.status === 'preview' && (previewData || captureStore.previewError)" class="capture-preview-panel" data-testid="capture-preview-panel">
          <div class="capture-listening-head">
            <h3>核对本次导入</h3>
            <span v-if="!hasMultipleAccounts && !needsTarget" class="capture-listening-owner">导入到：<strong>{{ previewTargetOwnerLabel }}</strong></span>
          </div>

          <div v-if="hasMultipleAccounts || needsTarget" class="capture-target-bar" data-testid="preview-target-owner-bar">
            <span class="capture-target-bar-label">导入到账号</span>
            <div class="capture-target-bar-control" data-layout-field>
              <NSelect
                size="small"
                class="capture-owner-select"
                :value="previewTargetOwnerId"
                placeholder="请选择导入账号"
                :options="accountOptions"
                aria-label="选择导入目标账号"
                data-testid="preview-owner-select"
                @update:value="handlePreviewOwnerChange"
              />
            </div>
          </div>
          <p
            v-if="captureStore.willSwitchAccountOnConfirm"
            class="capture-owner-switch-hint"
            data-testid="preview-owner-switch-hint"
          >
            确认后将切换到账号「{{ previewTargetOwnerLabel }}」。
          </p>

          <NAlert
            v-if="captureStore.previewRefreshNotice"
            type="warning"
            title="变更已刷新"
            data-testid="preview-refresh-notice"
          >
            <p class="panel-alert-copy">{{ captureStore.previewRefreshNotice }}</p>
          </NAlert>

          <NAlert
            v-if="captureStore.previewError"
            type="error"
            :title="captureStore.previewError.title"
            data-testid="preview-replan-error"
          >
            <p class="panel-alert-copy">{{ captureStore.previewError.message }}</p>
            <p v-if="captureStore.previewError.remedy" class="panel-alert-copy">{{ captureStore.previewError.remedy }}</p>
          </NAlert>

          <NAlert
            v-if="captureStore.previewAccountSwitchedBlocked"
            type="error"
            title="账号已切换，已暂停导入"
            data-testid="preview-account-switched-alert"
          >
            本次目标账号为「{{ captureStore.targetOwnerLabel || captureStore.targetOwnerId }}」，请切回该账号{{ hasMultipleAccounts ? "或在上方重新选择账号" : "" }}后再导入。
          </NAlert>

          <NAlert
            v-if="captureStore.isPendingCaptureIncomplete"
            type="warning"
            title="本次抓包数据不完整，已暂停删除旧盘"
            data-testid="preview-integrity-warning"
          >
            <p class="panel-alert-copy">
              {{ captureStore.pendingIntegrityReason }}。为防止误删，本次已锁定为「保留旧盘」，建议退回登录页重新抓包。
            </p>
            <div class="panel-alert-actions">
              <NButton
                size="small"
                type="primary"
                data-testid="preview-integrity-recapture-btn"
                @click="handleRecaptureFromPreview"
              >
                重新抓包
              </NButton>
            </div>
          </NAlert>

          <NAlert
            v-if="previewData?.uidMismatch"
            type="warning"
            title="游戏 UID 与此账号历史不一致"
            data-testid="preview-uid-mismatch-alert"
          >
            本次读取 UID <strong>{{ previewData.uidMismatch.incomingUid }}</strong>，当前账号「{{ previewTargetOwnerLabel }}」此前记录 UID 为 <strong>{{ previewData.uidMismatch.existingUids.join("、") }}</strong>{{ previewData.uidMismatch.enkaUid ? `（展柜 UID ${previewData.uidMismatch.enkaUid}）` : "" }}，请核对是否选错账号。
          </NAlert>

          <div v-if="previewData" class="capture-preview-metrics">
            <div class="metric" data-layout-field>
              <span class="metric-title">驱动盘</span>
              <div class="metric-value">
                {{ previewData.driveDiscs.currentCount }} → {{ previewData.driveDiscs.nextCount }} 张
              </div>
              <div class="capture-metric-chips">
                <NTag type="success" size="small" round>新增 {{ previewDiscSummary.added }}</NTag>
                <NTag type="info" size="small" round>更新 {{ previewDiscSummary.updated }}</NTag>
                <NTag size="small" round>未变 {{ previewDiscSummary.skipped }}</NTag>
                <NTag v-if="previewDiscSummary.removed" type="error" size="small" round>将删除 {{ previewDiscSummary.removed }}</NTag>
              </div>
            </div>
            <div
              v-if="captureStore.scope !== 'discs_only'"
              class="metric"
              data-layout-field
              data-testid="preview-agents-metric"
            >
              <span class="metric-title">音擎与角色</span>
              <div class="metric-value">
                音擎 {{ captureStore.previewWEngineCount }} 件 · 角色 {{ previewData.agents.length }} 名
              </div>
              <div class="capture-metric-chips">
                <NTag type="info" size="small" round>更新角色 {{ previewChangedAgentCount }} 名</NTag>
                <NTag v-if="previewTeammateOnlyAgentCount" type="success" size="small" round>含队友 {{ previewTeammateOnlyAgentCount }} 名</NTag>
                <NTag v-if="previewData.skippedAgents?.length" type="warning" size="small" round>{{ previewData.skippedAgents.length }} 名暂未支持</NTag>
              </div>
            </div>
          </div>

          <!-- 涉及删除时允许完整展开核对每张将被移除的盘 -->
          <details
            v-if="previewRemovedDiscs.length > 0"
            class="capture-removed-details"
            data-testid="capture-removed-details"
          >
            <summary>查看将被删除的 {{ previewRemovedDiscs.length }} 张驱动盘</summary>
            <div class="capture-removed-list">
              <div v-for="disc in previewRemovedDiscs" :key="disc.id" class="capture-removed-row">
                <span class="capture-removed-name">{{ removedDiscSetName(disc) }}</span>
                <span class="capture-removed-slot">{{ disc.partition }}号位 · +{{ disc.level ?? 0 }}</span>
                <span class="capture-removed-main">{{ removedDiscMainStat(disc) }}</span>
                <NTag v-if="isManualOnlyDisc(disc)" type="warning" size="small" round>手动添加</NTag>
                <DriveDiscSourceTags v-else :disc="disc" />
              </div>
            </div>
          </details>

          <!-- 预览中可直接调整导入范围与旧盘处理 -->
          <div class="capture-options-stack">
            <fieldset class="capture-option-group">
              <legend>导入范围</legend>
              <div class="capture-radio-row">
                <label class="capture-radio-card" :class="{ selected: captureStore.scope === 'full_account' }">
                  <input type="radio" name="preview-scope" value="full_account" :checked="captureStore.scope === 'full_account'" @change="setScope('full_account')">
                  <strong>驱动盘 + 音擎与角色</strong>
                </label>
                <label class="capture-radio-card" :class="{ selected: captureStore.scope === 'discs_only' }">
                  <input type="radio" name="preview-scope" value="discs_only" :checked="captureStore.scope === 'discs_only'" @change="setScope('discs_only')">
                  <strong>仅驱动盘</strong>
                </label>
              </div>
            </fieldset>
            <fieldset class="capture-option-group">
              <legend>旧盘处理</legend>
              <div class="capture-radio-row">
                <label class="capture-radio-card" :class="{ selected: captureStore.effectiveOverwriteMode === 'merge' }" data-testid="preview-merge-card">
                  <input type="radio" name="preview-overwrite" value="merge" :checked="captureStore.effectiveOverwriteMode === 'merge'" @change="setOverwriteMode('merge')">
                  <strong>保留旧盘</strong>
                  <span>导入新盘并更新强化结果，不删除已有盘</span>
                </label>
                <label
                  class="capture-radio-card"
                  :class="{
                    selected: captureStore.effectiveOverwriteMode === 'overwrite',
                    disabled: captureStore.isPendingCaptureIncomplete,
                  }"
                  data-testid="preview-overwrite-card"
                >
                  <input
                    type="radio"
                    name="preview-overwrite"
                    value="overwrite"
                    :checked="captureStore.effectiveOverwriteMode === 'overwrite'"
                    :disabled="captureStore.isPendingCaptureIncomplete"
                    @change="setOverwriteMode('overwrite')"
                  >
                  <strong>与游戏背包保持一致</strong>
                  <span>{{ captureStore.isPendingCaptureIncomplete ? "数据不完整时不可用" : "删除本次未匹配的旧盘（可能含手动添加的盘）" }}</span>
                </label>
              </div>
            </fieldset>
          </div>

          <NAlert v-if="previewUnknownSets.length" type="warning" title="检测到未收录的新版本套装">
            套装编号 {{ previewUnknownSets.join("、") }} 会先暂存，目录更新后自动匹配。
          </NAlert>

          <NAlert
            v-for="(warning, idx) in previewData?.warnings ?? []"
            :key="`cap-warn-${idx}`"
            type="warning"
            :title="warning"
          />

          <div class="capture-action-row capture-action-row--end capture-preview-footer">
            <NButton @click="captureStore.discardPreview()">取消</NButton>
            <NButton
              type="primary"
              :disabled="!previewData || Boolean(captureStore.previewError) || captureStore.previewAccountSwitchedBlocked"
              data-testid="capture-confirm-import-btn"
              @click="handleConfirmPreview"
            >
              <template #icon><Download :size="16" /></template>
              确认导入
            </NButton>
          </div>
        </div>

        <!-- 正在写入事务 -->
        <div v-else-if="captureStore.status === 'importing'" class="capture-status-panel">
          <NSpin size="medium" />
          <p class="capture-status-title">{{ captureStore.statusMessage || "正在保存到本地账号…" }}</p>
        </div>

        <!-- 完成态 -->
        <div v-else-if="captureStore.status === 'done'" class="capture-card" data-testid="capture-done-panel">
          <h3 class="capture-card-title">导入完成</h3>
          <NAlert
            v-if="captureStore.refreshOwner === accountStore.currentOwnerId && captureStore.refreshOwner"
            type="warning"
            title="抓包已导入，但页面刷新失败。"
            data-testid="capture-done-refresh-alert"
          >
            <NButton
              size="small"
              secondary
              data-testid="capture-done-retry-refresh-btn"
              :loading="captureStore.refreshingImport"
              @click="handleRetryCaptureImportRefresh"
            >重新加载</NButton>
          </NAlert>
          <p class="capture-card-copy" data-testid="capture-done-description">{{ doneDescription }}</p>
          <div v-if="captureStore.lastImportSummary" class="capture-metric-chips">
            <NTag type="success" round>新增 {{ captureStore.lastImportSummary.added }} 张</NTag>
            <NTag type="info" round>更新 {{ captureStore.lastImportSummary.updated }} 张</NTag>
            <NTag round>未变 {{ captureStore.lastImportSummary.skipped }} 张</NTag>
            <NTag v-if="captureStore.lastImportSummary.removed" type="error" round>移除 {{ captureStore.lastImportSummary.removed }} 张</NTag>
            <NTag v-if="captureStore.lastImportSummary.agentCount" type="info" round>角色 {{ captureStore.lastImportSummary.agentCount }} 名</NTag>
            <NTag v-if="captureStore.lastImportSummary.idempotent" type="warning" round>该结果已导入过</NTag>
          </div>
          <p
            v-if="!captureStore.lastImportSummary?.isNoop && !captureStore.lastImportSummary?.idempotent"
            class="capture-done-undo-hint"
            data-testid="capture-done-undo-hint"
          >
            可在「驱动盘」页顶栏撤销最近一次导入。
          </p>
          <div class="capture-action-row capture-action-row--end">
            <NButton secondary data-testid="capture-done-recapture-btn" @click="captureStore.resetForNewCapture()">再次抓包</NButton>
            <NButton type="primary" data-testid="capture-done-close-btn" @click="requestClose">完成</NButton>
          </div>
        </div>

        <!-- 错误态 -->
        <div v-else-if="captureStore.status === 'error' && captureStore.failure" class="capture-error-card" role="alert" data-testid="capture-error-panel">
          <h3 class="capture-card-title">{{ captureStore.failure.title }}</h3>
          <p class="capture-card-copy">{{ captureStore.failure.message }}</p>
          <p v-if="captureStore.failure.remedy" class="capture-card-copy">{{ captureStore.failure.remedy }}</p>
          <div class="capture-action-row">
            <NButton
              v-for="(action, index) in captureStore.failure.actions"
              :key="action.kind"
              :type="index === 0 ? 'primary' : 'default'"
              @click="handleFailureAction(action.kind)"
            >
              {{ action.label }}
            </NButton>
            <NButton
              v-if="captureStore.connected && captureStore.supportsPacketCapture"
              quaternary
              size="small"
              data-testid="capture-error-back-btn"
              @click="captureStore.resetCompletedOrFailedState()"
            >
              返回设置
            </NButton>
            <NButton
              v-if="!captureStore.failure.actions.some(action => action.kind === 'copy_diagnostics')"
              quaternary
              size="small"
              data-testid="capture-copy-diagnostics-btn"
              @click="copyDiagnostics"
            >
              <template #icon><Copy :size="14" /></template>
              复制诊断信息
            </NButton>
          </div>
          <details v-if="captureStore.failure.code || captureStore.failure.diagnosticId" class="capture-tech-details">
            <summary>查看诊断详情</summary>
            <div class="capture-tech-details-body">
              <span v-if="captureStore.failure.code">错误代码：{{ captureStore.failure.code }}</span>
              <span v-if="captureStore.failure.diagnosticId">诊断编号：{{ captureStore.failure.diagnosticId }}</span>
            </div>
          </details>
        </div>

        <!-- 配置就绪态 -->
        <div v-else class="capture-config-panel" data-testid="capture-config-panel">
          <NAlert
            v-if="captureStore.isExternalTabCapturing"
            type="info"
            title="另一个标签页正在抓包"
            data-testid="capture-external-tab-alert"
          >
            请回到发起抓包的标签页查看进度或确认导入。
          </NAlert>

          <div class="capture-target-row">
            <div v-if="hasMultipleAccounts" class="capture-target-selector" data-testid="capture-config-owner-bar">
              <span class="capture-target-bar-label">导入到账号</span>
              <div class="capture-target-bar-control" data-layout-field>
                <NSelect
                  size="small"
                  class="capture-owner-select"
                  :value="configTargetOwnerId"
                  :options="accountOptions"
                  aria-label="抓包目标账号"
                  data-testid="capture-config-owner-select"
                  @update:value="handleConfigOwnerChange"
                />
              </div>
            </div>
            <span v-else>导入到账号：<strong>{{ currentAccountLabel }}</strong></span>
            <span
              v-if="helperConnectedAndReady"
              class="helper-inline-pill"
              :title="helperHoverDetails"
              data-testid="helper-status-bar"
            >
              <span class="helper-status-dot" aria-hidden="true" />
              助手已连接
            </span>
          </div>
          <p
            v-if="hasMultipleAccounts && configTargetWillSwitch"
            class="capture-owner-switch-hint"
            data-testid="capture-config-owner-switch-hint"
          >
            开始抓包时将切换到账号「{{ configTargetOwnerLabel }}」。
          </p>

          <div class="capture-options-stack">
            <fieldset class="capture-option-group">
              <legend>导入范围</legend>
              <div class="capture-radio-row">
                <label class="capture-radio-card" :class="{ selected: captureStore.scope === 'full_account' }" data-testid="capture-scope-full">
                  <input type="radio" name="capture-scope" value="full_account" :checked="captureStore.scope === 'full_account'" @change="setScope('full_account')">
                  <strong>驱动盘 + 音擎与角色</strong>
                  <span>同步全部驱动盘、音擎与角色练度</span>
                </label>
                <label class="capture-radio-card" :class="{ selected: captureStore.scope === 'discs_only' }" data-testid="capture-scope-discs">
                  <input type="radio" name="capture-scope" value="discs_only" :checked="captureStore.scope === 'discs_only'" @change="setScope('discs_only')">
                  <strong>仅驱动盘</strong>
                  <span>只更新驱动盘仓库</span>
                </label>
              </div>
            </fieldset>
          </div>

          <p class="capture-quick-hint" data-testid="capture-quick-hint">
            开始后请在系统窗口点「是」允许，再进入游戏；已在街区请按 ESC 返回登录页重进。旧盘去留可在读取完成后预览决定。
          </p>

          <div class="capture-action-row capture-action-row--end">
            <NButton @click="requestClose">取消</NButton>
            <NButton
              type="primary"
              size="large"
              :disabled="!canStartCapture"
              data-testid="capture-start-button"
              @click="handleStartCapture"
            >
              <template #icon><Radio :size="16" /></template>
              开始抓包
            </NButton>
          </div>
        </div>

        <!-- 常驻轻量说明条（用户手写原文，保持原样） -->
        <p
          v-if="showCaptureDisclaimer"
          class="capture-disclaimer-bar"
          data-testid="capture-disclaimer-bar"
        >
          <Info :size="15" class="capture-disclaimer-icon" aria-hidden="true" />
          <span>
            说明：抓包通过 Windows 系统自带网络监视器（PktMon）被动读取登录数据包，不修改游戏程序或内存，但需管理员权限且属于第三方协议读取，大版本更新后可能短暂失效。如在意风险或遇版本未适配，请使用「屏幕扫描 (OCR)」。
          </span>
        </p>
      </div>
    </div>
  </NModal>
</template>

<style scoped>
.game-import-surface {
  display: grid;
  gap: 14px;
  min-width: 0;
  max-height: calc(100vh - 120px);
  max-height: calc(100dvh - 120px);
  overflow-y: auto;
  overflow-x: hidden;
  padding-right: 2px;
}

.helper-status-dot {
  width: 8px;
  height: 8px;
  border-radius: 999px;
  flex: 0 0 auto;
  background: var(--app-green);
}

.game-import-tabs {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
  padding: 4px;
  border: 1px solid var(--app-seg-track-border);
  border-radius: var(--app-radius);
  background: var(--app-seg-track-bg);
  min-width: 0;
}

.game-import-tab {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
  min-height: 40px;
  padding: 8px 12px;
  border: 1px solid transparent;
  border-radius: var(--app-radius-sm);
  background: transparent;
  color: var(--app-text-secondary);
  font-weight: 650;
  cursor: pointer;
  transition: background-color 0.14s ease, color 0.14s ease, border-color 0.14s ease, box-shadow 0.14s ease;
}

.game-import-tab:hover {
  background: color-mix(in srgb, var(--app-radio-card-bg) 55%, transparent);
  color: var(--app-text);
}

.game-import-tab.active {
  border-color: var(--app-blue);
  background: var(--app-radio-card-active-bg);
  color: var(--app-blue-strong);
  box-shadow: var(--app-radio-card-active-shadow);
}

.game-import-tab:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 1px;
}

.tab-pill,
.tab-live-badge {
  display: inline-flex;
  align-items: center;
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
}

.tab-pill {
  background: var(--app-blue-soft);
  color: var(--app-blue-strong);
}

.tab-pill--subtle {
  background: var(--app-panel-muted);
  color: var(--app-muted);
}

.tab-live-badge {
  background: var(--app-green-soft);
  color: var(--app-green-strong);
}

.game-import-panel {
  display: grid;
  gap: 12px;
  min-width: 0;
}

.capture-card,
.capture-listening-panel,
.capture-preview-panel,
.capture-config-panel,
.capture-error-card {
  display: grid;
  gap: 12px;
  padding: 16px;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius);
  background: var(--app-panel);
  min-width: 0;
}

.capture-error-card {
  border-color: var(--app-red-line);
  background: var(--app-red-soft);
}

.capture-status-panel {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: 36px 20px;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius);
  background: var(--app-panel-muted);
  text-align: center;
}

.capture-status-title,
.capture-card-title {
  margin: 0;
  font-size: 16px;
  font-weight: 700;
  color: var(--app-text);
}

.capture-card-copy,
.panel-alert-copy {
  margin: 0;
  font-size: 13px;
  line-height: 1.6;
  color: var(--app-text-secondary);
  overflow-wrap: anywhere;
}

.capture-error-ref {
  margin: 0;
  font-size: 11px;
  color: var(--app-muted);
  overflow-wrap: anywhere;
}

.capture-target-row,
.capture-listening-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 13px;
  color: var(--app-text-secondary);
}

.capture-listening-head h3 {
  margin: 0;
  font-size: 16px;
  color: var(--app-text);
}

.capture-target-selector,
.capture-target-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.capture-target-selector {
  flex: 1 1 260px;
}

.capture-target-bar {
  justify-content: space-between;
  padding: 10px 12px;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius-sm);
  background: var(--app-panel-muted);
}

.capture-target-bar-label {
  font-size: 13px;
  font-weight: 600;
  color: var(--app-text);
  white-space: nowrap;
}

.capture-target-bar-control {
  flex: 1 1 200px;
  min-width: 0;
  max-width: 320px;
}

.capture-owner-select {
  width: 100%;
}

.capture-owner-switch-hint,
.capture-done-undo-hint {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--app-muted);
}

.capture-listening-pills {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.capture-telemetry-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 9px;
  border: 1px solid var(--app-border);
  border-radius: 999px;
  background: var(--app-panel-muted);
  color: var(--app-text-secondary);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

.helper-inline-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 2px 10px;
  border-radius: 999px;
  background: var(--app-green-soft);
  color: var(--app-green-strong);
  font-size: 12px;
  font-weight: 600;
}

.helper-inline-pill .helper-status-dot {
  background: var(--app-green);
}

.capture-card--compact,
.capture-card--onboarding {
  width: 100%;
}

.capture-card--onboarding .capture-card-copy {
  max-width: 560px;
}

.capture-onboarding-head {
  display: flex;
  align-items: center;
  gap: 10px;
}

.capture-quick-hint {
  margin: 0;
  padding: 8px 10px;
  border-radius: var(--app-radius-sm);
  background: var(--app-panel-muted);
  color: var(--app-text-secondary);
  font-size: 12.5px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}

.capture-listening-owner {
  font-size: 13px;
  color: var(--app-text-secondary);
}

.capture-listening-owner strong {
  color: var(--app-text);
}

.capture-tech-details,
.capture-removed-details {
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius-sm);
  background: var(--app-panel-muted);
  padding: 8px 12px;
  font-size: 12px;
  color: var(--app-text-secondary);
}

.capture-removed-details {
  border-color: var(--app-red-line);
  background: var(--app-red-soft);
}

.capture-tech-details summary,
.capture-removed-details summary {
  cursor: pointer;
  font-weight: 600;
  color: var(--app-text);
  user-select: none;
}

.capture-tech-details-body {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 16px;
  margin-top: 8px;
  font-variant-numeric: tabular-nums;
  color: var(--app-muted);
}

.capture-removed-list {
  display: grid;
  gap: 6px;
  max-height: 220px;
  overflow-y: auto;
  margin-top: 10px;
  padding-top: 8px;
  border-top: 1px solid var(--app-border);
}

.capture-removed-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
  padding: 6px 8px;
  border-radius: var(--app-radius-sm);
  background: var(--app-panel);
  font-size: 12px;
}

.capture-removed-name {
  font-weight: 650;
  color: var(--app-text);
}

.capture-removed-slot {
  color: var(--app-muted);
  font-variant-numeric: tabular-nums;
}

.capture-removed-main {
  color: var(--app-text-secondary);
}

.capture-preview-footer {
  position: sticky;
  bottom: 0;
  margin: 4px -16px -16px;
  padding: 12px 16px;
  border-top: 1px solid var(--app-border);
  background: var(--app-panel-muted);
  border-radius: 0 0 var(--app-radius) var(--app-radius);
}

/* 居中 Hero 等待 / 退回登录页卡片 */
.capture-hero-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 26px 20px;
  border: 1px solid var(--app-accent-surface-border);
  border-radius: var(--app-radius);
  background: var(--app-accent-surface);
  text-align: center;
  min-width: 0;
}

.capture-hero-card--amber {
  border-color: var(--app-amber-line);
  background: var(--app-amber-soft);
}

.capture-hero-pulse {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  border-radius: 999px;
  background: var(--app-panel);
  box-shadow: var(--app-shadow-sm);
}

.capture-hero-badge {
  display: inline-flex;
  align-items: center;
  padding: 3px 12px;
  border: 1px solid var(--app-amber-line);
  border-radius: 999px;
  background: var(--app-panel);
  color: var(--app-amber-strong);
  font-size: 12px;
  font-weight: 700;
}

.capture-hero-title {
  margin: 0;
  font-size: 18px;
  font-weight: 750;
  color: var(--app-text);
  line-height: 1.35;
}

.capture-hero-subtitle {
  margin: 0;
  font-size: 13px;
  line-height: 1.55;
  color: var(--app-text-secondary);
  max-width: 520px;
  overflow-wrap: anywhere;
}

.capture-hero-caption {
  margin: 0;
  font-size: 12px;
  color: var(--app-muted);
}

.capture-hero-subcaption {
  margin: 0;
  font-size: 11px;
  color: var(--app-muted);
}

.capture-keycap-flow {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 8px;
  margin: 4px 0;
}

.capture-keycap {
  display: inline-flex;
  align-items: center;
  padding: 6px 12px;
  border: 1px solid var(--app-amber-line);
  border-radius: var(--app-radius-sm);
  background: var(--app-panel);
  box-shadow: var(--app-shadow-sm);
  color: var(--app-text);
  font-family: inherit;
  font-size: 13px;
  font-weight: 700;
}

.capture-keycap-sep {
  color: var(--app-amber-strong);
  font-size: 16px;
  font-weight: 700;
}

/* 常驻轻量说明条 */
.capture-disclaimer-bar {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin: 0;
  padding: 10px 12px;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius-sm);
  background: var(--app-panel-muted);
  color: var(--app-muted);
  font-size: 12px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}

.capture-disclaimer-icon {
  flex: 0 0 auto;
  margin-top: 2px;
  color: var(--app-amber);
}

.capture-options-stack {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
  min-width: 0;
}

.capture-option-group {
  margin: 0;
  padding: 0;
  border: 0;
  display: grid;
  gap: 6px;
  min-width: 0;
}

.capture-option-group legend {
  padding: 0;
  font-size: 12px;
  font-weight: 700;
  color: var(--app-muted);
}

.capture-radio-row {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  min-width: 0;
}

.capture-radio-card {
  position: relative;
  display: grid;
  gap: 4px;
  padding: 10px 12px 10px 36px;
  border: 1px solid var(--app-radio-card-border);
  border-radius: var(--app-radius-sm);
  background: var(--app-radio-card-bg);
  box-shadow: var(--app-radio-card-shadow);
  cursor: pointer;
  min-width: 0;
  transition: border-color 0.14s ease, background-color 0.14s ease, box-shadow 0.14s ease;
}

.capture-radio-card::before {
  content: "";
  position: absolute;
  top: 12px;
  left: 12px;
  width: 16px;
  height: 16px;
  border: 2px solid var(--app-radio-card-radio-border);
  border-radius: 50%;
  background: transparent;
  box-sizing: border-box;
  transition: border-color 0.14s ease, background-color 0.14s ease, box-shadow 0.14s ease;
}

.capture-radio-card:hover:not(.disabled) {
  border-color: var(--app-radio-card-hover-border);
  background: var(--app-radio-card-hover-bg);
}

.capture-radio-card:hover:not(.disabled)::before {
  border-color: var(--app-radio-card-hover-border);
}

.capture-radio-card input[type="radio"] {
  position: absolute;
  opacity: 0;
  pointer-events: none;
}

.capture-radio-card strong {
  font-size: 13px;
  color: var(--app-text);
  overflow-wrap: anywhere;
}

.capture-radio-card span {
  font-size: 12px;
  line-height: 1.45;
  color: var(--app-muted);
  overflow-wrap: anywhere;
}

.capture-radio-card.selected {
  border-color: var(--app-blue);
  background: var(--app-radio-card-active-bg);
  box-shadow: var(--app-radio-card-active-shadow);
}

.capture-radio-card.selected::before {
  border-color: var(--app-blue);
  background: var(--app-blue);
  box-shadow: inset 0 0 0 3px var(--app-radio-card-active-bg);
}

.capture-radio-card.selected strong {
  color: var(--app-blue-strong);
}

.capture-radio-card.disabled {
  opacity: 0.58;
  cursor: not-allowed;
}

.capture-radio-card:has(input:focus-visible) {
  outline: var(--app-focus-ring);
  outline-offset: 1px;
}

.capture-preview-metrics {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr));
  gap: 10px;
  min-width: 0;
}

.capture-metric-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 6px;
}

.capture-progress-block,
.capture-live-summary {
  display: grid;
  gap: 8px;
}

.capture-action-row,
.panel-alert-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.capture-action-row--split {
  justify-content: space-between;
}

.panel-alert-actions {
  margin-top: 8px;
}

.capture-action-row--end {
  justify-content: flex-end;
}

@container ui-layout (max-width: 560px) {
  .capture-radio-row {
    grid-template-columns: minmax(0, 1fr);
  }

  .capture-action-row--end {
    justify-content: stretch;
  }
}

@container ui-layout (max-width: 300px) {
  .game-import-tabs {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
