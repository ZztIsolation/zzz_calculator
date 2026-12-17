<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue"
import { NAlert, NButton, NModal, NProgress, NSelect, NSpin, NTag, useMessage } from "naive-ui"
import {
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Gamepad2,
  Info,
  Play,
  Radar,
  Radio,
  RefreshCw,
  Square,
} from "lucide-vue-next"
import DriveDiscImportUndo from "@/components/DriveDiscImportUndo.vue"
import OcrScannerPanel from "@/components/OcrScannerPanel.vue"
import { useAccountStore } from "@/stores/account"
import { useInventoryStore } from "@/stores/inventory"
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
const inventoryStore = useInventoryStore()
const captureStore = usePacketCaptureStore()

const activeTab = ref<GameImportTab>(props.initialTab)
const captureTabButton = ref<HTMLButtonElement | null>(null)
const ocrTabButton = ref<HTMLButtonElement | null>(null)
const selectedCaptureOwnerId = ref("")

const nowMs = ref(Date.now())
let countdownInterval: ReturnType<typeof setInterval> | null = null

function syncCountdownTimer() {
  const active = props.show && captureStore.isListening && captureStore.status !== "live"
  if (active) {
    nowMs.value = Date.now()
    if (!countdownInterval) {
      countdownInterval = setInterval(() => {
        nowMs.value = Date.now()
      }, 1000)
    }
  } else if (countdownInterval) {
    clearInterval(countdownInterval)
    countdownInterval = null
  }
}

watch(
  () => [props.show, captureStore.isListening, captureStore.status, captureStore.listeningStartedAt],
  () => syncCountdownTimer(),
  { immediate: true },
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
  if (countdownInterval) {
    clearInterval(countdownInterval)
    countdownInterval = null
  }
})

const modalBusyLock = computed(() => inventoryStore.importApplying || captureStore.status === "importing")

const currentAccountLabel = computed(() => {
  const id = String(accountStore.currentOwnerId ?? "default")
  return accountStore.ownerLabelById(id) ?? id
})

const hasMultipleAccounts = computed(() => (accountStore.owners?.length ?? 0) > 1)

const accountOptions = computed(() => (accountStore.owners ?? []).map((owner: any) => {
  const count = Number(owner?.driveDiscCount)
  const suffix = Number.isFinite(count) && count >= 0 ? `（现有 ${count} 张）` : ""
  return {
    label: `${String(owner?.label ?? owner?.id ?? "未命名账号")}${suffix}`,
    value: String(owner?.id ?? ""),
  }
}))

const configTargetOwnerId = computed(() => (
  selectedCaptureOwnerId.value || String(accountStore.currentOwnerId ?? "default")
))

const configTargetOwnerLabel = computed(() => (
  accountStore.ownerLabelById(configTargetOwnerId.value) ?? currentAccountLabel.value
))

const configTargetWillSwitch = computed(() => Boolean(
  selectedCaptureOwnerId.value
  && accountStore.currentOwnerId
  && selectedCaptureOwnerId.value !== accountStore.currentOwnerId,
))

const previewTargetOwnerId = computed(() => (
  captureStore.targetOwnerId || String(accountStore.currentOwnerId ?? "default")
))

const previewTargetOwnerLabel = computed(() => (
  captureStore.targetOwnerLabel
  || accountStore.ownerLabelById(previewTargetOwnerId.value)
  || currentAccountLabel.value
))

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
      const exists = (owners ?? []).some((owner: any) => String(owner?.id ?? "") === selectedCaptureOwnerId.value)
      if (!exists) {
        selectedCaptureOwnerId.value = String(accountStore.currentOwnerId ?? "")
      }
    }
    if (captureStore.status === "preview" && captureStore.targetOwnerId) {
      const targetExists = (owners ?? []).some((owner: any) => String(owner?.id ?? "") === captureStore.targetOwnerId)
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

const helperHoverDetails = computed(() => {
  const helperVer = captureStore.helperVersion || inventoryStore.scanHelperVersion
  const engineVer = captureStore.captureState?.engineVersion || captureStore.captureState?.installedVersion
  const parts = []
  if (helperVer) parts.push(`Helper v${helperVer}`)
  if (engineVer) parts.push(`引擎 v${engineVer}`)
  return parts.join(" · ") || "本机助手已连接"
})

const helperStatusSummary = computed(() => {
  if (captureStore.connecting || inventoryStore.scanStatus === "connecting") {
    return { tone: "info" as const, text: "正在连接本机助手…" }
  }
  if (captureStore.connected || inventoryStore.scanConnected) {
    const version = captureStore.helperVersion || inventoryStore.scanHelperVersion
    if (captureStore.supportsPacketCapture) {
      return { tone: "success" as const, text: "助手已连接" }
    }
    const versionLabel = version ? `v${version}` : "旧版"
    return { tone: "warning" as const, text: `已连接旧版助手 ${versionLabel}，升级到 v${captureStore.targetHelperVersion} 即可使用抓包` }
  }
  return { tone: "muted" as const, text: "未检测到本机助手" }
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

const canStartCapture = computed(() => (
  captureStore.supportsPacketCapture
  && !captureStore.isOcrScanBusy
  && !captureStore.isActive
  && !captureStore.isExternalTabCapturing
  && captureStore.manifestStatus !== "updating"
  && captureStore.manifestStatus !== "disabled"
))

const showCaptureDisclaimer = computed(() => (
  !captureStore.isListening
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
      await captureStore.connectForCapture({ launchIfMissing: false })
    } else {
      await inventoryStore.openScannerPanel()
      if (!props.show || gen !== modalOpenGeneration) return
      captureStore.syncFromBridge()
    }
  } else if (wasVisible) {
    if (captureStore.helperUpdating) {
      message.info("助手正在后台升级，可点击「扫描 / 读取」随时查看进度")
    } else if (captureStore.isListening) {
      message.info("抓包监听仍在后台运行，可点击「扫描 / 读取」随时查看进度")
    } else if (["scanning", "stopping"].includes(inventoryStore.scanStatus)) {
      message.warning("屏幕扫描仍在后台运行，可点击「扫描 / 读取」回来查看进度")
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
    await inventoryStore.openScannerPanel()
    captureStore.syncFromBridge()
  } else {
    captureStore.resetCompletedOrFailedState()
    void captureStore.loadCaptureManifest()
    await captureStore.connectForCapture({ launchIfMissing: false })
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
  emit("update:show", false)
}

function openHelperDownload() {
  window.open(inventoryStore.scanHelperDownloadUrl, "_blank")
}

async function handleConnectClick() {
  await captureStore.connectForCapture({ launchIfMissing: true })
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

async function handleConfirmPreview() {
  const result = await captureStore.confirmPreviewImport()
  if (result) {
    message.success(captureStore.statusMessage || "抓包导入完成")
    emit("imported", result)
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
    openHelperDownload()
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
    title="扫描 / 读取"
    class="calculation-modal game-import-modal"
    style="width: min(820px, calc(100vw - 16px)); max-width: 820px"
    :mask-closable="!modalBusyLock"
    :close-on-esc="!modalBusyLock"
    :closable="!modalBusyLock"
    @update:show="visible => { if (!modalBusyLock) emit('update:show', visible) }"
  >
    <div class="game-import-surface ui-layout-scope" data-layout-surface="game-import-modal">
      <!-- 顶部共享助手连接状态条（正常已连接时收拢到账号栏，仅在未连接/连接中/需升级时展开） -->
      <div
        v-if="!helperConnectedAndReady"
        class="helper-status-bar"
        :class="`tone-${helperStatusSummary.tone}`"
        role="status"
        aria-live="polite"
        data-testid="helper-status-bar"
      >
        <div class="helper-status-info">
          <span class="helper-status-dot" aria-hidden="true" />
          <span class="helper-status-text">{{ helperStatusSummary.text }}</span>
        </div>
        <div class="helper-status-actions">
          <template v-if="captureStore.helperUpgradeRequired">
            <NButton
              size="small"
              type="primary"
              :loading="captureStore.helperUpdating"
              data-testid="helper-inline-upgrade-btn"
              @click="captureStore.upgradeHelperForCapture()"
            >
              升级到 v{{ captureStore.targetHelperVersion }}
            </NButton>
          </template>
          <template v-else-if="!captureStore.connected && !inventoryStore.scanConnected">
            <NButton size="small" :loading="captureStore.connecting" @click="handleConnectClick">
              <template #icon><RefreshCw :size="14" /></template>
              连接助手
            </NButton>
            <NButton size="small" secondary @click="openHelperDownload">
              <template #icon><Download :size="14" /></template>
              下载助手
            </NButton>
          </template>
        </div>
      </div>

      <!-- 顶部双模式分段切换（默认左抓包极速，右屏幕扫描 OCR） -->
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
          <span v-if="captureStore.backgroundBadgeText" class="tab-live-badge">{{ captureStore.backgroundBadgeText }}</span>
          <span v-else-if="captureStore.captureRecommended" class="tab-pill">极速</span>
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
          <span v-if="inventoryStore.scanIsActive" class="tab-live-badge">扫描中</span>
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
          :title="captureStore.manifestStatus === 'updating' ? '抓包组件维护更新中' : captureStore.manifestStatus === 'disabled' ? '抓包功能暂未开放' : '当前系统暂不支持抓包'"
          data-testid="capture-not-recommended-alert"
        >
          <p class="panel-alert-copy">{{ captureStore.captureNotRecommendedReason }}</p>
          <div class="panel-alert-actions">
            <NButton size="small" type="primary" @click="selectTab('ocr', true)">切换到屏幕扫描（OCR）</NButton>
          </div>
        </NAlert>

        <!-- OCR 扫描活跃互斥提示（助手自升级期间不误报） -->
        <NAlert
          v-if="captureStore.isOcrScanRunning"
          type="warning"
          title="屏幕扫描（OCR）正在进行中"
          data-testid="capture-ocr-mutex-alert"
        >
          <p class="panel-alert-copy">为避免冲突，请等待当前 OCR 扫描结束或先停止扫描后再启动抓包。</p>
          <div class="panel-alert-actions">
            <NButton size="small" @click="selectTab('ocr', true)">查看扫描进度</NButton>
          </div>
        </NAlert>
        <NAlert
          v-else-if="captureStore.isOcrPreparing && !captureStore.helperUpgradeRequired && !captureStore.helperUpdating"
          type="info"
          title="OCR 扫描器正在准备中"
          data-testid="capture-ocr-mutex-alert"
        >
          <p class="panel-alert-copy">请等待 OCR 准备完成，或切换到屏幕扫描页查看进度后再启动抓包。</p>
          <div class="panel-alert-actions">
            <NButton size="small" @click="selectTab('ocr', true)">查看准备进度</NButton>
          </div>
        </NAlert>

        <!-- 旧版 Helper 内联一键升级 -->
        <div v-if="captureStore.helperUpgradeRequired" class="capture-card" data-testid="capture-helper-upgrade-card">
          <h3 class="capture-card-title">升级助手到 v{{ captureStore.targetHelperVersion }} 后即可使用抓包</h3>
          <p class="capture-card-copy">
            当前助手为 {{ captureStore.helperVersion ? `v${captureStore.helperVersion}` : "旧版" }}，可以正常使用屏幕扫描；升级后即可解锁极速抓包读取。
          </p>
          <div v-if="captureStore.helperUpdating" class="capture-progress-block">
            <NProgress type="line" :percentage="captureStore.helperUpdatePercent" />
            <p class="muted">{{ captureStore.helperUpdateMessage || "正在升级助手…" }}</p>
          </div>
          <NAlert v-if="captureStore.helperUpdateError" type="error" :title="captureStore.helperUpdateError" />
          <div class="capture-action-row">
            <NButton
              type="primary"
              :loading="captureStore.helperUpdating"
              data-testid="capture-upgrade-helper-btn"
              @click="captureStore.upgradeHelperForCapture()"
            >
              一键升级到 {{ captureStore.targetHelperVersion }}
            </NButton>
            <NButton secondary @click="openHelperDownload">手动下载安装器</NButton>
            <NButton quaternary data-testid="upgrade-fallback-ocr-btn" @click="selectTab('ocr', true)">
              先用屏幕扫描 (OCR)
            </NButton>
          </div>
        </div>

        <!-- 未连接助手 -->
        <div
          v-else-if="!captureStore.connected && !captureStore.connecting && !captureStore.isListening && !['preview', 'done', 'importing'].includes(captureStore.status)"
          class="capture-card"
          data-testid="capture-disconnected-card"
        >
          <h3 class="capture-card-title">连接本机助手开始抓包</h3>
          <p class="capture-card-copy">
            所有数据都在你的电脑本地解析并直接导入当前浏览器，不会上传任何账号或游戏数据。
          </p>
          <NAlert v-if="captureStore.failure" type="warning" :title="captureStore.failure.title">
            {{ captureStore.failure.message }}
          </NAlert>
          <div class="capture-action-row">
            <NButton type="primary" :loading="captureStore.connecting" @click="handleConnectClick">
              连接 / 启动助手
            </NButton>
            <NButton secondary @click="openHelperDownload">下载助手</NButton>
          </div>
        </div>

        <!-- 正在连接 -->
        <div v-else-if="captureStore.connecting" class="capture-status-panel">
          <NSpin size="medium" />
          <p class="muted">正在连接本机扫描助手…</p>
        </div>

        <!-- 正在准备抓包组件 -->
        <div v-else-if="captureStore.status === 'ensuring'" class="capture-status-panel" data-testid="capture-ensuring-panel">
          <NProgress type="circle" :percentage="captureStore.ensureProgressPercent" />
          <p class="capture-status-title">{{ captureStore.ensureProgressText || "正在准备抓包组件…" }}</p>
        </div>

        <!-- 监听 / 等待登录 / 捕获中 -->
        <div v-else-if="captureStore.isListening" class="capture-listening-panel" data-testid="capture-listening-panel">
          <div class="capture-listening-head">
            <NTag type="info" round>导入到：{{ captureStore.targetOwnerLabel || currentAccountLabel }}</NTag>
            <div class="capture-listening-pills">
              <span v-if="captureStore.packetCount > 0" class="capture-telemetry-pill" data-testid="capture-packet-count">
                已收到 {{ captureStore.packetCount }} 个数据包
              </span>
              <span v-if="remainingCountdownText" class="capture-telemetry-pill" data-testid="capture-countdown">
                <Clock :size="12" aria-hidden="true" />
                {{ remainingCountdownText }}
              </span>
            </div>
          </div>

          <NAlert
            v-if="captureStore.accountSwitchedAway"
            type="error"
            title="账号已切换"
            data-testid="capture-account-switched-alert"
          >
            本次抓包的目标账号为「{{ captureStore.targetOwnerLabel || captureStore.targetOwnerId }}」，请切回原账号后再继续导入。
          </NAlert>

          <!-- 精准引导 1：仅 immediateTraffic === true 且 3.5s 未见列表（PR #128 风格按键步骤卡） -->
          <div
            v-if="captureStore.guidanceKind === 'already_in_town'"
            class="capture-hero-card capture-hero-card--amber"
            role="status"
            aria-live="polite"
            data-testid="capture-guidance-already-in-town"
          >
            <span class="capture-hero-badge">检测到你已在游戏内</span>
            <h3 class="capture-hero-title">请退回登录页再进一次</h3>
            <div class="capture-keycap-flow" aria-label="操作步骤：ESC 菜单，返回登录页，点击进入游戏">
              <kbd class="capture-keycap">ESC 菜单</kbd>
              <span class="capture-keycap-sep" aria-hidden="true">›</span>
              <kbd class="capture-keycap">返回登录页</kbd>
              <span class="capture-keycap-sep" aria-hidden="true">›</span>
              <kbd class="capture-keycap">点击进入游戏</kbd>
            </div>
            <p class="capture-hero-caption">无需取消，重进瞬间自动读取</p>
            <p class="capture-hero-subcaption">如果重进后仍无响应，可取消并改用「屏幕扫描 (OCR)」</p>
          </div>

          <!-- 默认居中 Hero 等待状态卡片 -->
          <div v-else class="capture-hero-card" role="status" aria-live="polite" data-testid="capture-listening-hero">
            <div class="capture-hero-pulse" aria-hidden="true">
              <NSpin size="medium" />
            </div>
            <h3 class="capture-hero-title">{{ listeningHeading }}</h3>
            <p class="capture-hero-subtitle">{{ captureStore.statusMessage }}</p>
            <p class="capture-hero-caption">关闭弹窗不会中断后台监听，随时可点击「扫描 / 读取」回来查看。</p>
          </div>

          <!-- 精准引导 2：immediateTraffic === false 超过 15s 未见列表 -->
          <NAlert
            v-if="captureStore.guidanceKind === 'slow_or_unadapted'"
            type="warning"
            :title="captureStore.packetCount > 0 ? '长时间未解析出游戏数据' : '还未检测到游戏进入街区'"
            data-testid="capture-guidance-timeout"
          >
            <p class="panel-alert-copy">
              {{ captureStore.packetCount > 0
                ? '已收到游戏数据包但未能解析出背包，可能是游戏刚更新尚未适配，或被安全软件拦截。'
                : '等待超过 15 秒仍未收到游戏数据。请确认已打开游戏并点击进入街区；如果已经在街区，请按 ESC 退回登录页再进一次。若开启了游戏加速器或代理，部分加速模式可能遮蔽抓包流量，可临时关闭或改用屏幕扫描。' }}
            </p>
            <div class="panel-alert-actions">
              <NButton
                size="small"
                type="primary"
                data-testid="capture-timeout-switch-ocr"
                @click="selectTab('ocr', true)"
              >
                切换到屏幕扫描 (OCR)
              </NButton>
            </div>
          </NAlert>

          <div v-if="captureStore.status === 'live'" class="capture-live-summary">
            <div class="capture-metric-chips">
              <NTag type="success" round>已完成同步 {{ captureStore.liveSyncCount }} 次</NTag>
              <NTag v-if="captureStore.lastImportSummary" round>
                最近：新增 {{ captureStore.lastImportSummary.added }} / 更新 {{ captureStore.lastImportSummary.updated }} / 移除 {{ captureStore.lastImportSummary.removed }}
              </NTag>
            </div>
            <NAlert v-if="captureStore.liveLastError" type="error" title="最近一次同步未写入">
              {{ captureStore.liveLastError }}
            </NAlert>
          </div>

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
            <h3>读取完成，请确认导入</h3>
            <NTag v-if="!hasMultipleAccounts" type="info" round>导入到：{{ previewTargetOwnerLabel }}</NTag>
          </div>

          <div v-if="hasMultipleAccounts" class="capture-target-bar" data-testid="preview-target-owner-bar">
            <span class="capture-target-bar-label">导入到账号</span>
            <div class="capture-target-bar-control" data-layout-field>
              <NSelect
                size="small"
                class="capture-owner-select"
                :value="previewTargetOwnerId"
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
            确认导入时将自动切换当前账号至「{{ previewTargetOwnerLabel }}」。
          </p>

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
            title="账号已切换，已暂停确认导入"
            data-testid="preview-account-switched-alert"
          >
            本次抓包的目标账号为「{{ captureStore.targetOwnerLabel || captureStore.targetOwnerId }}」，请切回该账号{{ hasMultipleAccounts ? "，或在上方重新选择目标账号" : "" }}后再确认写入。
          </NAlert>

          <NAlert
            v-if="captureStore.isPendingCaptureIncomplete"
            type="warning"
            title="检测到本次抓包可能不完整，已锁定为安全合并模式"
            data-testid="preview-integrity-warning"
          >
            <p class="panel-alert-copy">
              {{ captureStore.pendingIntegrityReason }}。为避免误删已有驱动盘，本次已暂停「与游戏背包保持一致」删除选项；建议重新退回登录页抓包，或以「保留旧盘，只补新盘」安全导入。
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
            title="检测到游戏 UID 与当前账号历史不一致"
            data-testid="preview-uid-mismatch-alert"
          >
            本次读取的游戏 UID 为 <strong>{{ previewData.uidMismatch.incomingUid }}</strong>，但当前账号「{{ previewTargetOwnerLabel }}」此前关联过 UID <strong>{{ previewData.uidMismatch.existingUids.join("、") }}</strong>{{ previewData.uidMismatch.enkaUid ? `（已绑定 Enka UID ${previewData.uidMismatch.enkaUid}）` : "" }}。请确认没有切错计算器账号后再点击确认导入。
          </NAlert>

          <div v-if="previewData" class="capture-preview-metrics">
            <div class="metric" data-layout-field>
              <span class="metric-title">驱动盘</span>
              <div class="metric-value">
                {{ previewData.driveDiscs.currentCount }} → {{ previewData.driveDiscs.nextCount }} 件
              </div>
              <div class="capture-metric-chips">
                <NTag type="success" size="small" round>新增 {{ previewDiscSummary.added }}</NTag>
                <NTag type="info" size="small" round>更新 {{ previewDiscSummary.updated }}</NTag>
                <NTag size="small" round>未变 {{ previewDiscSummary.skipped }}</NTag>
                <NTag v-if="previewDiscSummary.removed" type="error" size="small" round>移除 {{ previewDiscSummary.removed }}</NTag>
              </div>
            </div>
            <div class="metric" data-layout-field data-testid="preview-agents-metric">
              <span class="metric-title">音擎与角色</span>
              <template v-if="captureStore.scope === 'discs_only'">
                <div class="metric-value">本次不导入</div>
                <div class="capture-metric-chips">
                  <NTag size="small" round>已选仅驱动盘，保留现有音擎与角色配置</NTag>
                </div>
              </template>
              <template v-else>
                <div class="metric-value">
                  音擎 {{ captureStore.previewWEngineCount }} 件 · 角色 {{ previewData.agents.length }} 个
                </div>
                <div class="capture-metric-chips">
                  <NTag type="info" size="small" round>更新角色 {{ previewChangedAgentCount }} 个</NTag>
                  <NTag v-if="previewTeammateOnlyAgentCount" type="success" size="small" round>含队友联动 {{ previewTeammateOnlyAgentCount }} 个</NTag>
                  <NTag v-if="previewData.skippedAgents?.length" type="warning" size="small" round>未收录跳过 {{ previewData.skippedAgents.length }} 个</NTag>
                </div>
              </template>
            </div>
          </div>

          <!-- 预览中可直接切换导入范围和旧盘处理 -->
          <div class="capture-options-stack">
            <fieldset class="capture-option-group">
              <legend>导入范围</legend>
              <div class="capture-radio-row">
                <label class="capture-radio-card" :class="{ selected: captureStore.scope === 'full_account' }">
                  <input type="radio" name="preview-scope" value="full_account" :checked="captureStore.scope === 'full_account'" @change="setScope('full_account')">
                  <span>驱动盘 + 音擎与角色</span>
                </label>
                <label class="capture-radio-card" :class="{ selected: captureStore.scope === 'discs_only' }">
                  <input type="radio" name="preview-scope" value="discs_only" :checked="captureStore.scope === 'discs_only'" @change="setScope('discs_only')">
                  <span>仅驱动盘</span>
                </label>
              </div>
            </fieldset>
            <fieldset class="capture-option-group">
              <legend>旧盘处理</legend>
              <div class="capture-radio-row">
                <label class="capture-radio-card" :class="{ selected: captureStore.effectiveOverwriteMode === 'merge' }">
                  <input type="radio" name="preview-overwrite" value="merge" :checked="captureStore.effectiveOverwriteMode === 'merge'" @change="setOverwriteMode('merge')">
                  <span>保留旧盘，只补新盘</span>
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
                  <span>{{ captureStore.isPendingCaptureIncomplete ? "与游戏背包保持一致（不完整抓包已禁用）" : "与游戏背包保持一致" }}</span>
                </label>
              </div>
            </fieldset>
          </div>

          <NAlert v-if="previewUnknownSets.length" type="warning" title="检测到未收录的新版本驱动盘套装">
            套装编号 {{ previewUnknownSets.join("、") }} 会先暂存，后续计算器更新目录后自动匹配，无需重抓。
          </NAlert>

          <NAlert
            v-for="(warning, idx) in previewData?.warnings ?? []"
            :key="`cap-warn-${idx}`"
            type="warning"
            :title="warning"
          />

          <div class="capture-action-row capture-action-row--end">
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
          <p class="capture-card-copy" data-testid="capture-done-description">{{ doneDescription }}</p>
          <div v-if="captureStore.lastImportSummary" class="capture-metric-chips">
            <NTag type="success" round>新增 {{ captureStore.lastImportSummary.added }} 件</NTag>
            <NTag type="info" round>更新 {{ captureStore.lastImportSummary.updated }} 件</NTag>
            <NTag round>未变 {{ captureStore.lastImportSummary.skipped }} 件</NTag>
            <NTag v-if="captureStore.lastImportSummary.removed" type="error" round>移除 {{ captureStore.lastImportSummary.removed }} 件</NTag>
            <NTag v-if="captureStore.lastImportSummary.agentCount" type="info" round>角色 {{ captureStore.lastImportSummary.agentCount }} 个</NTag>
            <NTag v-if="captureStore.lastImportSummary.idempotent" type="warning" round>该结果已导入过</NTag>
          </div>
          <p
            v-if="!captureStore.lastImportSummary?.isNoop && !captureStore.lastImportSummary?.idempotent"
            class="capture-done-undo-hint"
            data-testid="capture-done-undo-hint"
          >
            如需回退本次写入，可随时在「驱动盘」页面顶栏撤销上次导入。
          </p>
          <div class="capture-action-row capture-action-row--end">
            <NButton secondary data-testid="capture-done-recapture-btn" @click="captureStore.resetForNewCapture()">再次抓包</NButton>
            <NButton type="primary" data-testid="capture-done-close-btn" @click="requestClose">完成</NButton>
          </div>
        </div>

        <!-- 错误态 -->
        <div v-else-if="captureStore.status === 'error' && captureStore.failure" class="capture-error-card" role="alert" data-testid="capture-error-panel">
          <h3 class="capture-card-title">{{ captureStore.failure.title }}</h3>
          <p class="capture-card-copy"><strong>原因：</strong>{{ captureStore.failure.message }}</p>
          <p v-if="captureStore.failure.remedy" class="capture-card-copy"><strong>建议：</strong>{{ captureStore.failure.remedy }}</p>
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
          <p v-if="captureStore.failure.code" class="capture-error-ref">
            反馈参考：{{ captureStore.failure.code }}
          </p>
        </div>

        <!-- 配置就绪态 -->
        <div v-else class="capture-config-panel" data-testid="capture-config-panel">
          <NAlert
            v-if="captureStore.isExternalTabCapturing"
            type="info"
            title="另一个计算器标签页正在进行抓包任务"
            data-testid="capture-external-tab-alert"
          >
            为避免重复导入或覆盖数据，请切回发起抓包的标签页查看进度、取消或确认导入。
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
            开始抓包时将同步切换当前账号至「{{ configTargetOwnerLabel }}」。
          </p>

          <!-- 三步大图标流程卡 -->
          <ol class="capture-step-cards" aria-label="抓包操作步骤" data-testid="capture-step-cards">
            <li class="capture-step-card">
              <div class="capture-step-head">
                <span class="capture-step-badge">1</span>
                <Play :size="16" class="capture-step-icon" aria-hidden="true" />
              </div>
              <strong>点击开始抓包</strong>
              <span>弹窗点「是」允许</span>
            </li>
            <li class="capture-step-card">
              <div class="capture-step-head">
                <span class="capture-step-badge">2</span>
                <Gamepad2 :size="16" class="capture-step-icon" aria-hidden="true" />
              </div>
              <strong>进入游戏</strong>
              <span>已在街区请退回登录页重进</span>
            </li>
            <li class="capture-step-card">
              <div class="capture-step-head">
                <span class="capture-step-badge">3</span>
                <CheckCircle2 :size="16" class="capture-step-icon" aria-hidden="true" />
              </div>
              <strong>确认导入</strong>
              <span>核对变更后写入盘库</span>
            </li>
          </ol>

          <div class="capture-options-stack">
            <fieldset class="capture-option-group">
              <legend>导入范围</legend>
              <div class="capture-radio-row">
                <label class="capture-radio-card" :class="{ selected: captureStore.scope === 'full_account' }" data-testid="capture-scope-full">
                  <input type="radio" name="capture-scope" value="full_account" :checked="captureStore.scope === 'full_account'" @change="setScope('full_account')">
                  <strong>驱动盘 + 音擎与角色</strong>
                  <span>同时同步全部驱动盘、音擎与角色练度</span>
                </label>
                <label class="capture-radio-card" :class="{ selected: captureStore.scope === 'discs_only' }" data-testid="capture-scope-discs">
                  <input type="radio" name="capture-scope" value="discs_only" :checked="captureStore.scope === 'discs_only'" @change="setScope('discs_only')">
                  <strong>仅驱动盘</strong>
                  <span>只更新驱动盘仓库，不改角色配置</span>
                </label>
              </div>
            </fieldset>

            <fieldset class="capture-option-group">
              <legend>旧盘处理</legend>
              <div class="capture-radio-row">
                <label class="capture-radio-card" :class="{ selected: captureStore.overwriteMode === 'merge' }" data-testid="capture-overwrite-merge">
                  <input type="radio" name="capture-overwrite" value="merge" :checked="captureStore.overwriteMode === 'merge'" @change="setOverwriteMode('merge')">
                  <strong>保留旧盘，只补新盘</strong>
                  <span>已分解的盘不会自动删，新增和强化的盘会更新</span>
                </label>
                <label class="capture-radio-card" :class="{ selected: captureStore.overwriteMode === 'overwrite' }" data-testid="capture-overwrite-overwrite">
                  <input type="radio" name="capture-overwrite" value="overwrite" :checked="captureStore.overwriteMode === 'overwrite'" @change="setOverwriteMode('overwrite')">
                  <strong>与游戏背包保持一致</strong>
                  <span>同步删掉游戏里已分解的旧盘</span>
                </label>
              </div>
            </fieldset>
          </div>

          <div class="capture-action-row">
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

        <!-- 常驻轻量说明条 -->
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

.helper-status-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 12px;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius-sm);
  background: var(--app-panel-muted);
  min-width: 0;
}

.helper-status-bar.tone-success {
  border-color: color-mix(in srgb, var(--app-green) 35%, var(--app-border));
  background: var(--app-green-soft);
}

.helper-status-bar.tone-warning {
  border-color: var(--app-amber-line);
  background: var(--app-amber-soft);
}

.helper-status-bar.tone-info {
  border-color: var(--app-accent-surface-border);
  background: var(--app-accent-surface);
}

.helper-status-info {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex: 1 1 200px;
}

.helper-status-dot {
  width: 8px;
  height: 8px;
  border-radius: 999px;
  flex: 0 0 auto;
  background: var(--app-muted);
}

.tone-success .helper-status-dot {
  background: var(--app-green);
}

.tone-warning .helper-status-dot {
  background: var(--app-amber);
}

.tone-info .helper-status-dot {
  background: var(--app-blue);
}

.helper-status-text {
  font-size: 13px;
  font-weight: 600;
  color: var(--app-text);
  overflow-wrap: anywhere;
}

.helper-status-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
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

/* 三步大图标流程卡 */
.capture-step-cards {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
  min-width: 0;
}

.capture-step-card {
  display: grid;
  gap: 4px;
  padding: 10px 12px;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius-sm);
  background: var(--app-panel-muted);
  min-width: 0;
}

.capture-step-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  margin-bottom: 2px;
}

.capture-step-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  border-radius: 999px;
  background: var(--app-blue-soft);
  color: var(--app-blue-strong);
  font-size: 11px;
  font-weight: 700;
}

.capture-step-icon {
  color: var(--app-blue);
  flex: 0 0 auto;
}

.capture-step-card strong {
  font-size: 13px;
  color: var(--app-text);
  overflow-wrap: anywhere;
}

.capture-step-card span {
  font-size: 12px;
  line-height: 1.4;
  color: var(--app-muted);
  overflow-wrap: anywhere;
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
  .game-import-tabs {
    grid-template-columns: minmax(0, 1fr);
  }

  .capture-step-cards {
    grid-template-columns: minmax(0, 1fr);
  }

  .capture-radio-row {
    grid-template-columns: minmax(0, 1fr);
  }

  .capture-action-row--end {
    justify-content: stretch;
  }
}
</style>
