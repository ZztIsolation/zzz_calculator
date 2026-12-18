<script setup lang="ts">
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue"
import { getActivePinia } from "pinia"
import * as vueRouter from "vue-router"
import { NAlert, NButton, NProgress, NSwitch, NTag, useMessage } from "naive-ui"
import { Copy, Download, HardDrive, Play, RefreshCw, RotateCcw, ShieldCheck, Trash2 } from "lucide-vue-next"
import ConfirmDialog from "@/components/ConfirmDialog.vue"
import PersonalBackupPanel from "@/components/PersonalBackupPanel.vue"
import WorkbenchSegmentedControl, { type WorkbenchSegmentedOption } from "@/components/workbench/WorkbenchSegmentedControl.vue"
import * as localStore from "@runtime/local-store.js"
import { broadcastAppDataSync } from "@runtime/cross-tab-sync"
import {
  DEFAULT_SCANNER_STORAGE_ROOT,
  readCachedScannerStorageRoot,
  rememberScannerStorageRoot,
} from "@runtime/scanner-storage-cache"
import { loadAppConfig } from "@/runtime/app-config"
import { useTheme, type ThemePreference } from "@/runtime/theme"
import { useWorkbenchMode, type WorkbenchMode } from "@runtime/workbench-mode"
import {
  getLatestHelperVersion,
  loadHelperManifest,
} from "@runtime/helper-manifest"
import {
  confirmPendingHelperUpdateOnBridge,
  startHelperRestartReconnect,
} from "@runtime/helper-update-session"
import {
  resetScanTelemetryClientId,
  scanTelemetryPreferenceEnabled,
  setScanTelemetryPreference,
} from "@runtime/scan-telemetry"
import { helperVersionAtLeast, REQUIRED_HELPER_VERSION, useInventoryStore } from "@/stores/inventory"
import { usePacketCaptureStore } from "@/stores/packet-capture"

interface SiteDataStats {
  accounts: number
  discs: number
  loadouts: number
}

const inventoryStore = useInventoryStore()
const message = useMessage()
function resolveOptionalRoute() {
  try {
    const key = vueRouter.routeLocationKey
    if (key) {
      const injected = inject(key, null)
      if (injected) return injected
    }
  } catch {
    // Partial vue-router mocks in unit tests may omit routeLocationKey.
  }
  try {
    if (typeof vueRouter.useRoute === "function") {
      return vueRouter.useRoute()
    }
  } catch {
    // Ignore when router is not installed.
  }
  return null
}
const route = resolveOptionalRoute()
const { preference: themePreference, setPreference: setThemePreference } = useTheme()
const { mode: workbenchMode, setMode: setWorkbenchModePreference } = useWorkbenchMode()

const themeOptions: WorkbenchSegmentedOption[] = [
  { label: "跟随系统", value: "system" },
  { label: "浅色", value: "light" },
  { label: "深色", value: "dark" },
]

const workbenchModeOptions: WorkbenchSegmentedOption[] = [
  { label: "驱动盘配装", value: "driveDisc" },
  { label: "自定义面板", value: "customPanel" },
]

const backupBandRef = ref<HTMLElement | null>(null)
const browserBytes = ref<number | null>(null)
const siteStats = ref<SiteDataStats | null>(null)
const helperConnected = ref(false)
const helperVersion = ref("")
const helperProtocolVersion = ref(0)
const helperError = ref("")
const helperStorage = ref<any>(null)
const cachedStorageRoot = ref(readCachedScannerStorageRoot())
const helperBusy = ref(false)
const helperProgress = ref<any>(null)
const showBrowserClear = ref(false)
const showScannerCleanup = ref(false)
const telemetryEnabled = ref(scanTelemetryPreferenceEnabled())
const telemetryAvailable = ref(false)
const telemetryRetentionDays = ref(30)

let unmounted = false
let launchSleepTimer: ReturnType<typeof setTimeout> | null = null
let stopHelperUpdateReconnect: (() => void) | null = null

const bridge = computed(() => inventoryStore.ensureScannerBridge())
const latestHelperVersion = computed(() => getLatestHelperVersion())
const helperSupportsStorage = computed(() => helperConnected.value && helperProtocolVersion.value >= 3)
const helperOutdated = computed(() => helperConnected.value && Boolean(helperVersion.value) && !helperVersionAtLeast(helperVersion.value))
const helperUpdateAvailable = computed(() => (
  helperConnected.value
  && !helperOutdated.value
  && Boolean(helperVersion.value)
  && Boolean(latestHelperVersion.value)
  && !helperVersionAtLeast(helperVersion.value, latestHelperVersion.value)
))
const liveStorageRoot = computed(() => String(helperStorage.value?.root ?? "").trim())
const displayedStorageRoot = computed(() => liveStorageRoot.value || cachedStorageRoot.value || DEFAULT_SCANNER_STORAGE_ROOT)
const storagePathLabel = computed(() => (liveStorageRoot.value ? "存储目录" : cachedStorageRoot.value ? "上次记录目录" : "默认目录"))
const browserUsageLabel = computed(() => (browserBytes.value !== null ? formatBytes(browserBytes.value) : "暂不可用"))

function handleThemePreferenceChange(value: string) {
  if (value === "system" || value === "light" || value === "dark") {
    setThemePreference(value as ThemePreference)
  }
}

function handleWorkbenchModeChange(value: string) {
  if (value === "driveDisc" || value === "customPanel") {
    setWorkbenchModePreference(value as WorkbenchMode)
  }
}

function formatBytes(value: unknown) {
  const bytes = Number(value)
  if (!Number.isFinite(bytes) || bytes < 0) return "--"
  const units = ["B", "KiB", "MiB", "GiB"]
  let current = bytes
  let index = 0
  while (current >= 1024 && index < units.length - 1) {
    current /= 1024
    index += 1
  }
  return `${current.toFixed(index === 0 ? 0 : current >= 100 ? 1 : 2)} ${units[index]}`
}

async function refreshBrowserUsage() {
  try {
    const estimate = await navigator.storage?.estimate?.()
    if (unmounted) return
    browserBytes.value = Number.isFinite(Number(estimate?.usage)) ? Number(estimate?.usage) : null
  } catch {
    if (!unmounted) browserBytes.value = null
  }
}

async function refreshSiteStats() {
  try {
    const summaryReader = (localStore as { accountSummaryFresh?: () => Promise<any> }).accountSummaryFresh
    if (typeof summaryReader !== "function") {
      siteStats.value = null
      return
    }
    const summary = await summaryReader()
    if (unmounted) return
    const owners = Array.isArray(summary?.owners) ? summary.owners : []
    if (!owners.length) {
      siteStats.value = null
      return
    }
    let discs = 0
    let loadouts = 0
    for (const owner of owners) {
      discs += Number(owner?.driveDiscCount ?? 0)
      loadouts += Number(owner?.loadoutCount ?? 0)
    }
    siteStats.value = {
      accounts: owners.length,
      discs,
      loadouts,
    }
  } catch {
    if (!unmounted) siteStats.value = null
  }
}

async function refreshHelper() {
  helperBusy.value = true
  helperError.value = ""
  try {
    const hello = await bridge.value.connect()
    if (unmounted) return
    helperConnected.value = bridge.value.mode === "helper"
    helperVersion.value = String(hello?.version ?? bridge.value.helperVersion ?? "")
    helperProtocolVersion.value = Number(hello?.protocolVersion ?? bridge.value.protocolVersion ?? 0)
    if (hello?.helperUpdate?.state === "pending_confirmation" && hello?.helperUpdate?.transactionId) {
      try {
        await confirmPendingHelperUpdateOnBridge(bridge.value, hello, {
          minVersion: REQUIRED_HELPER_VERSION,
          minProtocolVersion: 4,
        })
      } catch (confirmError) {
        if (!unmounted) {
          message.error(confirmError instanceof Error ? confirmError.message : "Helper 更新确认失败，旧版将自动恢复。")
        }
      }
    }
    if (unmounted) return
    const helloRoot = (hello as any)?.storage?.root ?? (hello as any)?.storageRoot
    if (helloRoot) {
      const remembered = rememberScannerStorageRoot(helloRoot)
      if (remembered) cachedStorageRoot.value = remembered
    }
    if (helperSupportsStorage.value) {
      const response = await bridge.value.getStorageInfo()
      if (unmounted) return
      helperStorage.value = response?.storage ?? null
      const remembered = rememberScannerStorageRoot(response?.storage?.root)
      if (remembered) cachedStorageRoot.value = remembered
    } else {
      helperStorage.value = null
    }
  } catch (error) {
    if (unmounted) return
    helperConnected.value = false
    helperStorage.value = null
    const detail = error instanceof Error ? error.message : String(error)
    helperError.value = /failed to fetch|cannot connect|connection refused/i.test(detail)
      ? "未检测到正在运行的 Helper"
      : detail
  } finally {
    if (!unmounted) helperBusy.value = false
  }
}

function refreshAll() {
  void refreshBrowserUsage()
  void refreshSiteStats()
  void refreshHelper()
}

function waitLaunchInterval(ms: number) {
  return new Promise<void>(resolve => {
    launchSleepTimer = setTimeout(() => {
      launchSleepTimer = null
      resolve()
    }, ms)
  })
}

function activeScannerSessionWarning(): string {
  const currentBridge = bridge.value as any
  const ocrBusy = Boolean(
    inventoryStore.scanIsActive
    || inventoryStore.scanPreparing
    || currentBridge?.scanning,
  )
  if (ocrBusy) {
    return "当前正在进行驱动盘扫描，请先等待扫描完成或停止后再操作 Helper。"
  }
  const pinia = getActivePinia() as any
  const captureStore = pinia?._s?.get?.("packet-capture")
    ?? (pinia ? usePacketCaptureStore() : null)
  const captureBusy = Boolean(
    captureStore?.isActive
    || captureStore?.helperUpdating
    || currentBridge?.packetCaptureActive,
  )
  if (captureBusy) {
    return "当前正在进行抓包同步，请先停止抓包任务后再操作 Helper。"
  }
  return ""
}

async function launchHelper() {
  if (helperBusy.value) return
  const busyReason = activeScannerSessionWarning()
  if (busyReason) {
    message.warning(busyReason)
    return
  }
  bridge.value.launchHelper()
  helperBusy.value = true
  for (let attempt = 0; attempt < 12; attempt += 1) {
    if (unmounted) return
    await waitLaunchInterval(1000)
    if (unmounted) return
    if (activeScannerSessionWarning()) {
      helperBusy.value = false
      return
    }
    try {
      bridge.value.disconnect()
      await refreshHelper()
      if (unmounted || helperConnected.value) return
    } catch {
      // Keep polling until connected or timed out.
    }
  }
  if (!unmounted) helperBusy.value = false
}

function downloadHelper() {
  window.open(inventoryStore.scanHelperDownloadUrl, "_blank", "noopener")
}

async function copyStoragePath() {
  const path = displayedStorageRoot.value
  if (!path) return
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(path)
    } else if (typeof document !== "undefined") {
      const input = document.createElement("textarea")
      input.value = path
      input.setAttribute("readonly", "")
      input.style.position = "fixed"
      input.style.opacity = "0"
      document.body.appendChild(input)
      input.select()
      const copied = document.execCommand("copy")
      input.remove()
      if (!copied) throw new Error("copy failed")
    } else {
      throw new Error("clipboard unavailable")
    }
    message.success("已复制目录路径，粘贴到资源管理器地址栏或按 Win+R 即可打开")
  } catch {
    message.error("复制失败，请手动选中路径复制")
  }
}

async function clearBrowserData() {
  showBrowserClear.value = false
  try {
    await localStore.clearAllBrowserData()
    broadcastAppDataSync("browser-cleared")
    window.location.replace("/")
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  }
}

async function cleanupScannerStorage() {
  showScannerCleanup.value = false
  if (helperBusy.value) return
  const busyReason = activeScannerSessionWarning()
  if (busyReason) {
    message.warning(busyReason)
    return
  }
  helperBusy.value = true
  try {
    const response = await bridge.value.cleanupStorage()
    if (unmounted) return
    const result = response?.result
    helperStorage.value = result?.after ?? helperStorage.value
    const remembered = rememberScannerStorageRoot(result?.after?.root)
    if (remembered) cachedStorageRoot.value = remembered
    const reclaimed = formatBytes(result?.reclaimedBytes ?? 0)
    if (result?.errors?.length) {
      message.warning(`已释放 ${reclaimed}，部分占用文件将在下次启动继续清理。`)
    } else {
      message.success(`已释放 ${reclaimed}。`)
    }
  } catch (error) {
    if (!unmounted) message.error(error instanceof Error ? error.message : String(error))
  } finally {
    if (!unmounted) helperBusy.value = false
  }
}

async function updateHelper() {
  if (helperBusy.value) return
  const busyReason = activeScannerSessionWarning()
  if (busyReason) {
    message.warning(busyReason)
    return
  }
  stopHelperUpdateReconnect?.()
  stopHelperUpdateReconnect = null
  helperBusy.value = true
  helperProgress.value = null
  let awaitingRestart = false
  const activeBridge = bridge.value
  const previousProgressHandler = activeBridge.onHelperUpdateProgress
  const settingsProgressHandler = (progress: any) => {
    if (!unmounted) helperProgress.value = progress
  }
  activeBridge.onHelperUpdateProgress = settingsProgressHandler
  try {
    const response = await activeBridge.updateHelper()
    if (unmounted) return
    if (response?.restarting) {
      awaitingRestart = true
      const targetVersion = String(response.availableVersion ?? latestHelperVersion.value ?? "").trim()
      helperProgress.value = {
        percent: 100,
        message: `Helper ${targetVersion || "新版"} 已校验，正在重启并确认更新...`,
      }
      message.success(`Helper ${targetVersion || "新版"} 已下载，正在重启并确认更新。`)
      activeBridge.disconnect()
      helperConnected.value = false
      stopHelperUpdateReconnect = startHelperRestartReconnect(activeBridge, {
        pollIntervalMs: 2500,
        timeoutMs: 60_000,
        minVersion: REQUIRED_HELPER_VERSION,
        minProtocolVersion: 4,
        shouldContinue: () => !unmounted,
        onConnected: hello => {
          if (unmounted) return
          helperConnected.value = activeBridge.mode === "helper"
          helperVersion.value = String(hello?.version ?? activeBridge.helperVersion ?? "")
          helperProtocolVersion.value = Number(hello?.protocolVersion ?? activeBridge.protocolVersion ?? 0)
        },
        isReady: hello => {
          const nextVersion = String(hello?.version ?? activeBridge.helperVersion ?? "")
          return !targetVersion || helperVersionAtLeast(nextVersion, targetVersion)
        },
        onReady: () => {
          stopHelperUpdateReconnect = null
          if (unmounted) return
          helperProgress.value = null
          helperBusy.value = false
          message.success(`Helper 已升级到 ${helperVersion.value || targetVersion}。`)
          if (!activeScannerSessionWarning()) {
            void refreshHelper()
          }
        },
        onConfirmationError: confirmError => {
          stopHelperUpdateReconnect = null
          if (unmounted) return
          helperProgress.value = null
          helperBusy.value = false
          const detail = confirmError instanceof Error ? confirmError.message : String(confirmError)
          message.error(`Helper 更新确认失败：${detail}`)
        },
        onTimeout: () => {
          stopHelperUpdateReconnect = null
          if (unmounted) return
          helperProgress.value = null
          helperBusy.value = false
          message.error("等待新版 Helper 重启超时，请手动启动或下载最新版 Helper 后重试。")
        },
      })
    } else if (helperOutdated.value) {
      throw new Error(`更新清单未提供 ${REQUIRED_HELPER_VERSION} 或更高版本，请手动下载最新版。`)
    } else {
      message.success("Helper 已是最新版本。")
    }
  } catch (error) {
    if (!unmounted) message.error(error instanceof Error ? error.message : String(error))
  } finally {
    if (activeBridge.onHelperUpdateProgress === settingsProgressHandler) {
      activeBridge.onHelperUpdateProgress = previousProgressHandler
    }
    if (!unmounted && !awaitingRestart) helperBusy.value = false
  }
}

function updateTelemetryPreference(value: boolean) {
  telemetryEnabled.value = value
  setScanTelemetryPreference(value)
  message.success(value ? "匿名扫描诊断已开启" : "匿名扫描诊断已关闭")
}

function resetTelemetryIdentity() {
  resetScanTelemetryClientId()
  message.success("匿名标识已重置")
}

function focusBackupAnchorIfNeeded() {
  const hash = route?.hash ?? (typeof window !== "undefined" ? window.location.hash : "")
  if (hash !== "#personal-backup") return
  void nextTick(() => {
    if (unmounted) return
    backupBandRef.value?.scrollIntoView?.({ behavior: "smooth", block: "start" })
    const chooseBtn = backupBandRef.value?.querySelector<HTMLButtonElement>('[data-testid="choose-backup-file"]')
    chooseBtn?.focus?.()
  })
}

watch(() => route?.hash, () => {
  focusBackupAnchorIfNeeded()
})

onMounted(() => {
  void loadHelperManifest()
  refreshAll()
  void loadAppConfig().then(config => {
    if (unmounted) return
    telemetryAvailable.value = config.scanTelemetryEnabled
    telemetryRetentionDays.value = config.scanTelemetryRetentionDays
  })
  focusBackupAnchorIfNeeded()
})

onBeforeUnmount(() => {
  unmounted = true
  if (launchSleepTimer) {
    clearTimeout(launchSleepTimer)
    launchSleepTimer = null
  }
  if (stopHelperUpdateReconnect) {
    stopHelperUpdateReconnect()
    stopHelperUpdateReconnect = null
  }
})
</script>

<template>
  <div class="settings-view">
    <header class="settings-header">
      <div class="settings-header__copy">
        <h1 class="settings-title">设置</h1>
        <p class="settings-subtitle">外观偏好、跨设备完整备份与本地扫描器存储管理</p>
      </div>
      <NButton quaternary circle title="刷新" aria-label="刷新设置状态" :loading="helperBusy" @click="refreshAll">
        <template #icon><RefreshCw :size="17" /></template>
      </NButton>
    </header>

    <section class="settings-band" data-testid="settings-theme-band">
      <div class="settings-heading settings-heading--theme">
        <div class="settings-heading__copy">
          <h2>外观主题</h2>
          <p>切换浅色、深色或跟随系统外观</p>
        </div>
        <div class="theme-control-wrap">
          <WorkbenchSegmentedControl
            :model-value="themePreference"
            :options="themeOptions"
            aria-label="外观主题"
            @update:model-value="handleThemePreferenceChange"
          />
        </div>
      </div>

      <div class="settings-subdivider"></div>

      <div class="settings-heading settings-heading--theme" data-testid="settings-workbench-mode-row">
        <div class="settings-heading__copy">
          <h2>工作台模式</h2>
          <p>自定义面板模式隐藏驱动盘优化，直接输入局外面板并常驻展示词条分析</p>
        </div>
        <div class="theme-control-wrap">
          <WorkbenchSegmentedControl
            :model-value="workbenchMode"
            :options="workbenchModeOptions"
            aria-label="工作台模式"
            data-testid="workbench-mode-segmented"
            @update:model-value="handleWorkbenchModeChange"
          />
        </div>
      </div>
    </section>

    <section id="personal-backup" ref="backupBandRef" class="settings-band" data-testid="settings-backup-band">
      <div class="settings-heading">
        <div class="settings-heading__copy">
          <h2>网页数据</h2>
          <p v-if="siteStats" class="num">
            共 {{ siteStats.accounts }} 个账号 · {{ siteStats.discs }} 张驱动盘 · {{ siteStats.loadouts }} 个套装预设
          </p>
          <p v-else>账号、驱动盘、套装预设与计算配置均保存在当前浏览器</p>
        </div>
        <div class="web-usage-metric">
          <span class="web-usage-metric__label">浏览器估算占用</span>
          <strong class="num">{{ browserUsageLabel }}</strong>
        </div>
      </div>

      <div class="settings-subdivider"></div>

      <PersonalBackupPanel embedded />
    </section>

    <section class="settings-band" data-testid="settings-scanner-band">
      <div class="settings-heading">
        <div class="settings-heading__copy">
          <div class="heading-line">
            <h2>扫描器存储</h2>
            <NTag :type="helperConnected ? 'success' : 'default'" size="small">
              {{ helperConnected ? `Helper ${helperVersion}` : "未连接" }}
            </NTag>
          </div>
          <div class="storage-path-row" data-testid="scanner-storage-path-row">
            <span class="storage-path-label">{{ storagePathLabel }}</span>
            <code class="storage-path" data-testid="scanner-storage-path">{{ displayedStorageRoot }}</code>
            <NButton
              size="tiny"
              quaternary
              class="storage-path-copy-btn"
              data-testid="copy-scanner-storage-path"
              title="复制路径，粘贴到文件资源管理器地址栏或按 Win+R 即可打开"
              @click="copyStoragePath"
            >
              <template #icon><Copy :size="13" /></template>
              复制路径
            </NButton>
          </div>
          <p v-if="!helperStorage">{{ helperError || "启动 Helper 后可查看扫描器占用" }}</p>
        </div>
        <strong class="num">{{ helperStorage ? formatBytes(helperStorage.totalBytes) : "--" }}</strong>
      </div>

      <dl v-if="helperStorage" class="storage-grid">
        <div><dt>Helper</dt><dd class="num">{{ formatBytes(helperStorage.helperBytes) }}</dd></div>
        <div><dt>OCR runtime</dt><dd class="num">{{ formatBytes(helperStorage.runtimeBytes) }}</dd></div>
        <div><dt>安装包</dt><dd class="num">{{ formatBytes(helperStorage.packageBytes) }}</dd></div>
        <div><dt>扫描产物</dt><dd class="num">{{ formatBytes(helperStorage.outputBytes) }}</dd></div>
        <div><dt>日志</dt><dd class="num">{{ formatBytes(helperStorage.logBytes) }}</dd></div>
        <div class="reclaimable"><dt>可释放</dt><dd class="num">{{ formatBytes(helperStorage.reclaimableBytes) }}</dd></div>
      </dl>

      <NAlert v-if="helperOutdated" type="warning" :show-icon="false">
        当前 Helper {{ helperVersion }} 需要更新到 {{ REQUIRED_HELPER_VERSION }} 或更高版本。
      </NAlert>
      <NAlert v-else-if="helperUpdateAvailable" type="info" :show-icon="false" data-testid="settings-helper-update-available">
        当前 Helper {{ helperVersion }} 可升级到 {{ latestHelperVersion }}（支持极速抓包读取与最新修复）。
      </NAlert>

      <div v-if="helperProgress" class="update-progress">
        <span>{{ helperProgress.message }}</span>
        <NProgress
          v-if="Number.isFinite(Number(helperProgress.percent))"
          type="line"
          :percentage="Number(helperProgress.percent)"
          :show-indicator="false"
        />
      </div>

      <div class="settings-actions">
        <template v-if="!helperConnected">
          <NButton :loading="helperBusy" @click="launchHelper">
            <template #icon><Play :size="16" /></template>
            启动 Helper
          </NButton>
          <NButton type="primary" @click="downloadHelper">
            <template #icon><Download :size="16" /></template>
            安装 Helper
          </NButton>
        </template>
        <template v-else-if="helperOutdated && !helperSupportsStorage">
          <NButton type="primary" @click="downloadHelper">
            <template #icon><Download :size="16" /></template>
            下载并更新 Helper
          </NButton>
        </template>
        <template v-else>
          <NButton :loading="helperBusy" @click="updateHelper">
            <template #icon><RefreshCw :size="16" /></template>
            {{ helperOutdated ? "重试自动更新" : helperUpdateAvailable ? `升级到 Helper ${latestHelperVersion}` : "检查 Helper 更新" }}
          </NButton>
          <NButton
            type="primary"
            :loading="helperBusy"
            :disabled="!helperStorage?.reclaimableBytes"
            @click="showScannerCleanup = true"
          >
            <template #icon><HardDrive :size="16" /></template>
            释放扫描器空间
          </NButton>
        </template>
      </div>

      <div class="settings-subdivider"></div>

      <div v-if="telemetryAvailable" class="telemetry-section" data-testid="settings-telemetry-active">
        <div class="settings-heading">
          <div class="settings-heading__copy">
            <div class="heading-line">
              <h3>匿名扫描诊断</h3>
              <NTag :type="telemetryEnabled ? 'success' : 'default'" size="small">
                {{ telemetryEnabled ? "已开启" : "已关闭" }}
              </NTag>
            </div>
            <p>上传浏览器类型与主版本、连接阶段、扫描版本、耗时、数量和脱敏错误信息，不包含完整 User-Agent、驱动盘内容、账号、截图、本机路径或完整日志。</p>
          </div>
          <NSwitch
            :value="telemetryEnabled"
            aria-label="匿名扫描诊断"
            @update:value="updateTelemetryPreference"
          />
        </div>
        <NAlert type="info" :show-icon="false">
          诊断记录使用随机匿名标识关联重复故障，并在 {{ telemetryRetentionDays }} 天后自动删除。关闭后不再上传新的扫描记录。
        </NAlert>
        <div class="settings-actions">
          <span class="privacy-note"><ShieldCheck :size="15" aria-hidden="true" /> 本地驱动盘仓库仍只保存在当前浏览器</span>
          <NButton @click="resetTelemetryIdentity">
            <template #icon><RotateCcw :size="16" /></template>
            重置匿名标识
          </NButton>
        </div>
      </div>

      <div v-else class="telemetry-disabled-note" data-testid="settings-telemetry-disabled">
        <ShieldCheck :size="16" aria-hidden="true" />
        <span>当前站点未启用扫描诊断上报，所有驱动盘与配置仅保存在当前浏览器。</span>
      </div>
    </section>

    <!-- 不可撤销的操作集中放在页面最后 -->
    <section class="settings-band settings-danger-zone" aria-labelledby="settings-danger-title">
      <div class="settings-heading">
        <div class="settings-heading__copy">
          <h2 id="settings-danger-title">危险操作</h2>
          <p>以下操作无法撤销，执行前请先导出完整备份。</p>
        </div>
      </div>
      <div class="settings-danger-row">
        <div>
          <strong>清除网页数据</strong>
          <p>
            永久删除所有账号、驱动盘、套装预设、计算配置和本地草稿<template v-if="browserBytes !== null">（{{ formatBytes(browserBytes) }}）</template>。扫描器程序不受影响。
          </p>
        </div>
        <NButton type="error" secondary @click="showBrowserClear = true">
          <template #icon><Trash2 :size="16" /></template>
          清除网页数据
        </NButton>
      </div>
    </section>
  </div>

  <ConfirmDialog
    :show="showBrowserClear"
    danger
    title="清除网页数据"
    message="将永久删除所有账号、驱动盘、套装预设、计算配置和本地草稿。扫描器程序不会被删除。"
    confirm-text="永久清除"
    @update:show="showBrowserClear = $event"
    @confirm="clearBrowserData"
  />
  <ConfirmDialog
    :show="showScannerCleanup"
    title="释放扫描器空间"
    :message="`将清理旧 OCR 版本、安装包、临时文件和多余扫描产物，预计可释放 ${formatBytes(helperStorage?.reclaimableBytes)}。当前扫描器仍可直接使用。`"
    confirm-text="开始清理"
    @update:show="showScannerCleanup = $event"
    @confirm="cleanupScannerStorage"
  />
</template>

<style scoped>
.settings-view {
  display: grid;
  gap: 16px;
  max-width: 960px;
  margin: 0 auto;
}

.settings-header {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px 16px;
  padding: 6px 2px 2px;
}

.settings-header__copy {
  min-width: 0;
  flex: 1 1 auto;
}

.settings-title {
  margin: 0;
  font-size: 22px;
  font-weight: 800;
  line-height: 1.25;
  letter-spacing: -0.02em;
  color: var(--app-text);
}

.settings-subtitle {
  margin: 5px 0 0;
  color: var(--app-muted);
  font-size: 13.5px;
  line-height: 1.5;
}

#personal-backup {
  scroll-margin-top: calc(var(--app-topbar-height, 56px) + 18px);
}

.settings-band {
  padding: 18px 20px;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius);
  background: var(--app-panel);
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03);
}

.settings-heading,
.heading-line,
.settings-actions {
  display: flex;
  align-items: center;
}

.settings-heading {
  justify-content: space-between;
  gap: 12px 20px;
}

.settings-heading--theme {
  flex-wrap: wrap;
}

.settings-heading__copy {
  min-width: 0;
  flex: 1 1 260px;
}

.settings-heading h2 {
  margin: 0;
  font-size: 16.5px;
  font-weight: 750;
  color: var(--app-text);
}

.settings-heading h3 {
  margin: 0;
  font-size: 15px;
  font-weight: 700;
  color: var(--app-text);
}

.settings-heading p {
  margin: 4px 0 0;
  color: var(--app-muted);
  font-size: 13px;
  line-height: 1.55;
}

.storage-path-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 8px;
  margin-top: 6px;
  min-width: 0;
}

.storage-path-label {
  flex: 0 0 auto;
  color: var(--app-muted);
  font-size: 12px;
}

.storage-path {
  min-width: 0;
  max-width: 100%;
  padding: 2px 6px;
  border-radius: 5px;
  background: var(--app-panel-muted);
  color: var(--app-text-secondary);
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  font-size: 12px;
  line-height: 1.45;
  overflow-wrap: anywhere;
  user-select: all;
}

.storage-path-copy-btn {
  flex: 0 0 auto;
}

.settings-heading strong {
  flex: 0 0 auto;
  font-size: 18px;
  font-variant-numeric: tabular-nums;
}

.theme-control-wrap {
  flex: 0 0 auto;
  min-width: min(100%, 248px);
}

.web-usage-metric {
  display: grid;
  justify-items: end;
  gap: 2px;
  flex: 0 0 auto;
}

.web-usage-metric__label {
  color: var(--app-muted);
  font-size: 12px;
}

.settings-subdivider {
  height: 1px;
  margin: 16px 0;
  background: var(--app-border);
}

.heading-line,
.settings-actions {
  gap: 10px;
}

.storage-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 1px;
  margin: 16px 0;
  background: var(--app-border);
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius-sm);
  overflow: hidden;
}

.storage-grid > div {
  min-width: 0;
  padding: 11px 12px;
  background: var(--app-panel);
}

.storage-grid dt {
  color: var(--app-muted);
  font-size: 12px;
}

.storage-grid dd {
  margin: 4px 0 0;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.storage-grid .reclaimable dd {
  color: var(--app-blue-strong);
}

.settings-actions {
  justify-content: space-between;
  margin-top: 14px;
  flex-wrap: wrap;
}

.settings-band > .settings-actions {
  justify-content: flex-end;
}

.telemetry-section {
  display: grid;
  gap: 12px;
}

.telemetry-disabled-note {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--app-muted);
  font-size: 13px;
  line-height: 1.5;
}

.telemetry-disabled-note svg {
  flex: 0 0 auto;
  color: var(--app-green-strong);
}

.settings-danger-zone {
  border: 1px solid var(--app-red-line);
  border-radius: var(--app-radius);
  background: var(--app-red-soft);
}

.settings-danger-zone h2 {
  color: var(--app-red-strong);
}

.settings-danger-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px 20px;
  margin-top: 14px;
  padding-top: 14px;
  border-top: 1px solid var(--app-red-line);
}

.settings-danger-row > div {
  min-width: 0;
  flex: 1 1 280px;
}

.settings-danger-row p {
  margin: 4px 0 0;
  color: var(--app-text-secondary);
  font-size: 13px;
  line-height: 1.5;
}

.privacy-note {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--app-muted);
  font-size: 12.5px;
}

.settings-band :deep(.n-alert) {
  margin-top: 14px;
}

.telemetry-section :deep(.n-alert) {
  margin-top: 0;
}

.update-progress {
  display: grid;
  gap: 8px;
  margin-top: 14px;
  font-size: 13px;
}

@media (max-width: 680px) {
  #personal-backup {
  scroll-margin-top: calc(var(--app-topbar-height, 56px) + 18px);
}

.settings-band {
    padding: 16px;
  }

  .settings-heading {
    align-items: flex-start;
    flex-direction: column;
  }

  .web-usage-metric {
    justify-items: start;
  }

  .theme-control-wrap {
    width: 100%;
  }

  .storage-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .settings-actions :deep(.n-button) {
    flex: 1 1 160px;
  }
}
</style>
