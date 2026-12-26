<script setup lang="ts">
import { computed, ref } from "vue"
import { getActivePinia } from "pinia"
import { NAlert, NButton, NCheckbox, NInputNumber, NProgress, NSelect, NSpin, NTag, useMessage } from "naive-ui"
import ConfirmDialog from "@/components/ConfirmDialog.vue"
import DriveDiscConflictResolver from "@/components/DriveDiscConflictResolver.vue"
import DriveDiscSourceTags from "@/components/DriveDiscSourceTags.vue"
import ScannerErrorState from "@/components/ScannerErrorState.vue"
import { formatDiscMainStat } from "@/components/discs/discsHelpers"
import { useAccountStore } from "@/stores/account"
import { useAppConfigStore } from "@/stores/app-config"
import { useCatalogStore } from "@/stores/catalog"
import { useInventoryStore } from "@/stores/inventory"
import { scanTelemetryPreferenceEnabled } from "@runtime/scan-telemetry"

const props = withDefaults(defineProps<{
  captureBusy?: boolean
}>(), {
  captureBusy: false,
})

const emit = defineEmits<{
  (e: "switch-to-capture"): void
  (e: "close-modal"): void
}>()

const appConfigStore = getActivePinia() ? useAppConfigStore() : null
const accountStore = getActivePinia() ? useAccountStore() : null
const catalogStore = useCatalogStore()
const inventoryStore = useInventoryStore()
const message = useMessage()

const expandedPreviewSections = ref<Record<string, boolean>>({})

const currentAccountLabel = computed(() => {
  const id = String(inventoryStore.scanDeleteConfirmation?.ownerId ?? accountStore?.currentOwnerId ?? "default")
  return accountStore?.ownerLabelById?.(id) ?? id
})

function mainStatText(disc: any) {
  return formatDiscMainStat(disc, catalogStore.meta)
}

async function handleScannerError() {
  const variant = inventoryStore.scanErrorVariant
  if (variant === "helper-outdated") {
    if (inventoryStore.scanHelperCanSelfUpdate) {
      await inventoryStore.retryHelperUpgrade()
      return
    }
    window.open(inventoryStore.scanHelperDownloadUrl, "_blank")
    inventoryStore.waitForManualHelperUpgrade()
    return
  }
  if (variant === "helper-rejected") {
    window.open(inventoryStore.scanHelperDownloadUrl, "_blank")
    return
  }
  if (variant === "helper-missing") {
    window.open(inventoryStore.scanHelperDownloadUrl, "_blank")
    return
  }
  if (variant === "scan-failed" || variant === "game-not-found") {
    inventoryStore.startScan()
    return
  }
  inventoryStore.connectScanner()
}

function handleScannerErrorSecondary() {
  if (inventoryStore.scanErrorVariant === "helper-outdated" && inventoryStore.scanHelperCanSelfUpdate) {
    window.open(inventoryStore.scanHelperDownloadUrl, "_blank")
    inventoryStore.waitForManualHelperUpgrade()
    return
  }
  inventoryStore.connectScanner()
}

async function handleScannerDiagnosticAction(kind: string) {
  if (kind === "copy_diagnostics") {
    const recoveryText = inventoryStore.scanStartupRecovery ? inventoryStore.scannerDiagnosticText() : null
    await inventoryStore.handleScannerFailureAction(kind)
    try {
      await navigator.clipboard.writeText(recoveryText ?? inventoryStore.scannerDiagnosticText())
      message.success(recoveryText ? "问题信息已复制" : "诊断信息已复制")
    } catch {
      message.error("浏览器无法复制诊断信息，请打开日志目录查看")
    }
    return
  }
  await inventoryStore.handleScannerFailureAction(kind)
}

async function resolveScanImportConflict(resolution: any) {
  try {
    await inventoryStore.resolveScanConflict(resolution)
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  }
}



async function retryOcrImportRefresh() {
  const result = await inventoryStore.retryCommittedImportRefresh()
  if (result === "loaded") {
    message.success("页面已重新加载。")
  } else if (result === "failed") {
    message.warning("驱动盘已导入，但页面刷新仍失败，请稍后重试。")
  }
}

async function confirmScanImportReview() {
  try {
    await inventoryStore.confirmScanImport()
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  }
}

const PREVIEW_SECTION_LIMIT = 10

const scanPreviewSections = computed(() => {
  const preview = inventoryStore.scanSession?.preview
  if (!preview?.summary) {
    return []
  }
  return [
    { key: "removed", label: "将删除", count: preview.summary.removed ?? 0, rows: preview.removed ?? [] },
    { key: "updated", label: "更新", count: preview.summary.updated ?? 0, rows: (preview.updated ?? []).map((item: any) => item.after ?? item.imported ?? item) },
    { key: "added", label: "新增", count: preview.summary.added ?? 0, rows: preview.added ?? [] },
  ].filter(section => section.count > 0)
})

function visibleRowsForSection(section: { key: string; rows: any[] }) {
  if (section.key === "removed" || expandedPreviewSections.value[section.key]) {
    return section.rows
  }
  return section.rows.slice(0, PREVIEW_SECTION_LIMIT)
}

function togglePreviewSection(key: string) {
  expandedPreviewSections.value = {
    ...expandedPreviewSections.value,
    [key]: !expandedPreviewSections.value[key],
  }
}

const scanControlsDisabled = computed(() => ["scanning", "stopping", "review"].includes(inventoryStore.scanStatus)
  || inventoryStore.scanPreparing
  || inventoryStore.scanStartPending
  || inventoryStore.scanFinalizing)
const scanTelemetryRetentionDays = computed(() => {
  const days = Number(appConfigStore?.config?.scanTelemetryRetentionDays ?? 30)
  return Number.isFinite(days) && days > 0 ? Math.round(days) : 30
})
const scanTelemetryEnabled = computed(() => {
  const appConfigEnabled = appConfigStore ? Boolean(appConfigStore.config?.scanTelemetryEnabled) : false
  return Boolean(appConfigEnabled && scanTelemetryPreferenceEnabled())
})
const scanProgressPercentage = computed(() => Math.min(100, Math.max(0, Math.round(inventoryStore.scanProgressPercent ?? 0))))
const scanRuntimeHoverText = computed(() => {
  const parts: string[] = []
  if (inventoryStore.scanHelperVersion) parts.push(`扫描助手 v${inventoryStore.scanHelperVersion}`)
  if (inventoryStore.scanScannerVersion) parts.push(`扫描器 v${inventoryStore.scanScannerVersion}`)
  return parts.join(" · ") || "扫描助手已连接"
})
const autoOpenResolutions = computed(() => inventoryStore.scanFailure?.code === "unsupported_display_layout")
const autoOpenAdvancedSettings = computed(() => Boolean(
  Number(inventoryStore.scanMaxItems ?? 0) > 0
  || inventoryStore.scanRunAsAdmin
  || inventoryStore.scanStartupRecovery,
))
const showScanResultPanel = computed(() => Boolean(
  (!inventoryStore.scanErrorVariant && inventoryStore.scanPhase === "d")
  || (inventoryStore.scanFailure?.code === "scan_partial_failure" && inventoryStore.scanSession?.preview),
))
const scannerErrorMessage = computed(() => {
  const raw = inventoryStore.scanMessage
  if (!raw) {
    return ""
  }
  return raw.length > 240 ? `${raw.slice(0, 240)}…` : raw
})
const scannerErrorPrimaryLabel = computed(() => (
  inventoryStore.scanErrorVariant === "helper-outdated" && inventoryStore.scanHelperCanSelfUpdate
    ? "重试自动更新"
    : ""
))
const scannerErrorSecondaryLabel = computed(() => {
  if (inventoryStore.scanErrorVariant !== "helper-outdated") return undefined
  return inventoryStore.scanHelperCanSelfUpdate ? "手动下载最新版" : "重新检测"
})
</script>

<template>
  <div class="section-band ocr-panel-root">
    <NAlert
      v-if="inventoryStore.hasPendingImportRefresh"
      type="warning"
      title="驱动盘已导入，页面刷新失败。"
      data-testid="ocr-import-refresh-alert"
    >
      <NButton
        size="small"
        secondary
        data-testid="ocr-retry-import-refresh"
        :loading="inventoryStore.importRefreshBusy || inventoryStore.loading"
        @click="retryOcrImportRefresh"
      >重新加载</NButton>
    </NAlert>
    <NAlert v-if="props.captureBusy" type="warning" title="抓包尚未结束">
      <span>停止抓包后即可开始屏幕扫描。</span>
      <div class="ocr-mutex-actions">
        <NButton size="small" @click="emit('switch-to-capture')">查看抓包状态</NButton>
      </div>
    </NAlert>

    <ScannerErrorState
      v-if="inventoryStore.scanErrorVariant"
      :variant="inventoryStore.scanErrorVariant"
      :message="scannerErrorMessage"
      :helper-version="inventoryStore.scanHelperVersion"
      :primary-label="scannerErrorPrimaryLabel"
      :secondary-label="scannerErrorSecondaryLabel"
      :failure="inventoryStore.scanFailure"
      :presentation="inventoryStore.scanStartupRecovery ? 'startup-recovery' : 'default'"
      :busy="inventoryStore.scanStartPending"
      @primary="handleScannerError"
      @secondary="handleScannerErrorSecondary"
      @action="handleScannerDiagnosticAction"
    />

    <div v-else-if="inventoryStore.scanPhase === 'a'" class="scan-phase-panel scan-phase-a">
      <NSpin size="medium" />
      <p class="muted">{{ inventoryStore.scanMessage || "正在连接扫描助手…" }}</p>
    </div>

    <div v-else-if="inventoryStore.scanPhase === 'b'" class="scan-phase-panel scan-phase-b">
      <NProgress
        type="circle"
        :percentage="scanProgressPercentage"
        :status="inventoryStore.scanStatus === 'error' ? 'error' : 'default'"
      />
      <p class="scan-phase-b-message">{{ inventoryStore.scanProgressText || inventoryStore.scanMessage || "正在准备扫描组件…" }}</p>
    </div>

    <div v-if="inventoryStore.scanShowConfig" class="ocr-config-card ui-layout-scope" data-layout-surface="scanner-config">
      <div class="ocr-target-row">
        <span>导入到账号：<strong>{{ currentAccountLabel }}</strong></span>
        <span
          v-if="inventoryStore.scanConnected"
          class="ocr-helper-pill"
          :title="scanRuntimeHoverText"
          data-testid="ocr-runtime-pill"
        >
          <span class="ocr-helper-dot" aria-hidden="true" />
          助手已连接
        </span>
      </div>

      <div class="scan-prerequisite-box" data-testid="scan-prerequisite-box">
        <p class="scan-prerequisite-lead">请先打开游戏背包中的「驱动盘」界面并保持窗口可见（仅扫描 S 级）。</p>
        <p class="scan-prerequisite-hint">建议关闭 HDR，并将游戏帧率设为无限制（提升识别速度与稳定性）。</p>
        <details class="scan-inline-details" :open="autoOpenResolutions">
          <summary>推荐显示设置</summary>
          <div class="scan-prerequisite-content">
            <ul>
              <li>1920 × 1080 全屏（100% 系统缩放可启用高速模式）</li>
              <li>1600 × 900 窗口</li>
              <li>1280 × 720 窗口</li>
              <li>关闭系统 / 游戏 HDR 及强画面滤镜</li>
              <li>游戏帧率设为无限制（低配设备可保持 60 帧）</li>
            </ul>
            <p>其他分辨率、缩放比例或显示模式可能影响识别速度和准确率。</p>
          </div>
        </details>
      </div>

      <div class="metric" data-layout-field>
        <span class="metric-title">游戏客户端</span>
        <div class="metric-value">
          <NSelect
            :value="inventoryStore.scanClient"
            :disabled="scanControlsDisabled"
            :options="[{ label: '本地绝区零', value: 'local' }, { label: '云绝区零', value: 'cloud' }]"
            aria-label="扫描客户端"
            @update:value="value => inventoryStore.updateScanPreferences({ client: value })"
          />
        </div>
      </div>

      <div class="ocr-options-list">
        <NCheckbox
          :checked="inventoryStore.scanStopAtNonLevel15"
          :disabled="scanControlsDisabled"
          @update:checked="value => inventoryStore.updateScanPreferences({ stopAtNonLevel15: value })"
        >
          遇到未满级（非 15 级）时停止
        </NCheckbox>
        <NCheckbox
          v-model:checked="inventoryStore.scanRemoveMissing"
          :disabled="scanControlsDisabled"
          @update:checked="inventoryStore.cancelScanStartConfirmation"
        >
          删除本次未扫到的旧盘
        </NCheckbox>
      </div>

      <details class="scan-inline-details" :open="autoOpenAdvancedSettings" data-testid="ocr-advanced-settings">
        <summary>更多设置</summary>
        <div class="ocr-advanced-body">
          <div class="metric" data-layout-field>
            <span class="metric-title">最多扫描数量（0 表示不限）</span>
            <div class="metric-value">
              <NInputNumber
                :value="inventoryStore.scanMaxItems"
                :disabled="scanControlsDisabled"
                :min="0"
                :max="9999"
                :precision="0"
                aria-label="扫描数量上限"
                @update:value="value => inventoryStore.updateScanPreferences({ maxItems: value ?? 0 })"
              />
            </div>
          </div>
          <NCheckbox
            :checked="inventoryStore.scanRunAsAdmin"
            :disabled="scanControlsDisabled"
            @update:checked="value => inventoryStore.updateScanPreferences({ runAsAdmin: value })"
          >
            以管理员身份运行扫描器
          </NCheckbox>
        </div>
      </details>

      <NAlert v-if="inventoryStore.scanAccountWarning" type="warning" :show-icon="false" role="status">{{ inventoryStore.scanAccountWarning }}</NAlert>
      <NAlert v-if="inventoryStore.scanPreferencesWarning" type="warning" :show-icon="false" role="status">{{ inventoryStore.scanPreferencesWarning }}</NAlert>
      <p v-if="inventoryStore.scanMessage && !inventoryStore.scanErrorVariant && inventoryStore.scanStatus !== 'ready'" class="muted" role="status" aria-live="polite">{{ inventoryStore.scanMessage }}</p>

      <p v-if="scanTelemetryEnabled" class="scan-telemetry-note" data-testid="scan-telemetry-note">
        已开启匿名诊断，记录保留 {{ scanTelemetryRetentionDays }} 天。
        <RouterLink to="/settings">前往设置</RouterLink>
      </p>

      <div class="ocr-action-row">
        <NButton :disabled="inventoryStore.scanStartPending" @click="emit('close-modal')">取消</NButton>
        <NButton
          type="primary"
          size="large"
          :loading="inventoryStore.scanStartPending"
          :disabled="props.captureBusy || !inventoryStore.scanCanStart || inventoryStore.scanStartPending"
          @click="inventoryStore.startScan()"
        >
          开始扫描
        </NButton>
      </div>
    </div>

    <div v-if="showScanResultPanel" class="ocr-config-card">
      <template v-if="['scanning', 'stopping'].includes(inventoryStore.scanStatus)">
        <NProgress
          type="line"
          :percentage="scanProgressPercentage"
          :status="inventoryStore.scanStatus === 'error' ? 'error' : undefined"
        />
        <p class="muted">{{ inventoryStore.scanProgressText || inventoryStore.scanMessage }}</p>
        <div v-if="inventoryStore.scanStatus === 'scanning'" class="toolbar">
          <NButton type="error" secondary @click="inventoryStore.stopScan">
            停止扫描
          </NButton>
        </div>
        <div v-else-if="inventoryStore.scanStatus === 'stopping'" class="toolbar">
          <NButton type="error" secondary loading disabled>正在停止…</NButton>
        </div>
      </template>

      <div v-if="inventoryStore.scanSession?.preview" class="section-band">
        <div class="toolbar">
          <NTag type="success" round>新增 {{ inventoryStore.scanSession.preview.summary.added }}</NTag>
          <NTag type="info" round>更新 {{ inventoryStore.scanSession.preview.summary.updated }}</NTag>
          <NTag round>未变 {{ inventoryStore.scanSession.preview.summary.skipped }}</NTag>
          <NTag v-if="inventoryStore.scanSession.preview.summary.removed" type="error" round>将删除 {{ inventoryStore.scanSession.preview.summary.removed }}</NTag>
          <NTag v-if="inventoryStore.scanSession.preview.summary.conflicts" type="warning" round>待确认 {{ inventoryStore.scanSession.preview.summary.conflicts }}</NTag>
          <NTag v-if="inventoryStore.scanSession.imported && !inventoryStore.scanSession.refreshFailed && !inventoryStore.hasPendingImportRefresh" type="success" round>
            {{ inventoryStore.scanSession.partial ? "已导入已识别盘（未删旧盘）" : "已导入仓库" }}
          </NTag>
        </div>
        <div
          v-if="inventoryStore.scanSession.preview.warnings?.length"
          class="section-band"
          role="status"
          aria-live="polite"
        >
          <NTag
            v-for="warning in inventoryStore.scanSession.preview.warnings"
            :key="warning"
            type="warning"
          >{{ warning }}</NTag>
        </div>
        <div v-if="scanPreviewSections.length" class="panel ocr-preview-table-wrap">
          <table class="data-table scan-preview-table">
            <tbody>
              <template v-for="section in scanPreviewSections" :key="section.key">
                <tr v-for="disc in visibleRowsForSection(section)" :key="`${section.key}-${disc.id}`">
                  <th>
                    <NTag :type="section.key === 'removed' ? 'error' : section.key === 'added' ? 'success' : 'info'" size="small" round>{{ section.label }}</NTag>
                    <DriveDiscSourceTags :disc="disc" show-scanner-sequence />
                  </th>
                  <td data-label="槽位">{{ disc.partition }}号位</td>
                  <td data-label="套装">{{ disc.setName || disc.setId }}</td>
                  <td data-label="主词条">{{ mainStatText(disc) }}</td>
                </tr>
                <tr v-if="section.key !== 'removed' && section.rows.length > PREVIEW_SECTION_LIMIT">
                  <td colspan="4" class="ocr-preview-more-cell">
                    <NButton text type="primary" size="small" @click="togglePreviewSection(section.key)">
                      {{ expandedPreviewSections[section.key] ? "收起多余项" : `查看全部 ${section.rows.length} 张${section.label}驱动盘` }}
                    </NButton>
                  </td>
                </tr>
              </template>
            </tbody>
          </table>
        </div>
        <DriveDiscConflictResolver
          v-if="inventoryStore.scanStatus === 'review'"
          :conflicts="inventoryStore.scanSession.plan?.conflicts ?? []"
          :resolutions="inventoryStore.scanSession.resolutions ?? {}"
          :disabled="inventoryStore.importResolving || inventoryStore.importApplying"
          :meta="catalogStore.meta"
          @resolve="resolveScanImportConflict"
        />
        <div v-if="inventoryStore.scanStatus === 'review'" class="drawer-footer scan-review-actions">
          <NButton :disabled="inventoryStore.importApplying || inventoryStore.importResolving" @click="inventoryStore.discardScanImportReview">放弃本次结果</NButton>
          <NButton
            type="primary"
            :loading="inventoryStore.importApplying"
            :disabled="inventoryStore.importResolving || inventoryStore.scanSession.plan?.hasUnresolvedConflicts"
            @click="confirmScanImportReview"
          >确认导入</NButton>
        </div>
        <div v-else-if="inventoryStore.scanSession.imported" class="ocr-action-row">
          <NButton type="primary" @click="emit('close-modal')">完成</NButton>
        </div>
      </div>
      <NTag v-if="inventoryStore.scanSession?.error" type="error" role="alert">{{ inventoryStore.scanSession.error }}</NTag>
    </div>

    <ConfirmDialog
      :show="Boolean(inventoryStore.scanDeleteConfirmation)"
      danger
      title="删除未扫到的旧盘"
      :message="`完整扫描后，将从「${currentAccountLabel}」删除本次未找到、且仅由屏幕扫描录入的 S 级驱动盘。引用它们的套装预设将空出对应槽位，导入后可撤销最近一次导入。`"
      confirm-text="继续扫描"
      @update:show="visible => { if (!visible) inventoryStore.cancelScanStartConfirmation() }"
      @confirm="inventoryStore.confirmScanStart"
    />
  </div>
</template>

<style scoped>
.ocr-mutex-actions {
  margin-top: 8px;
}

.ocr-config-card {
  display: grid;
  gap: 12px;
  padding: 16px;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius);
  background: var(--app-panel);
  min-width: 0;
}

.ocr-target-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 13px;
  color: var(--app-text-secondary);
}

.ocr-target-row strong {
  color: var(--app-text);
}

.ocr-helper-pill {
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

.ocr-helper-dot {
  width: 8px;
  height: 8px;
  border-radius: 999px;
  background: var(--app-green);
}

.scan-prerequisite-box {
  display: grid;
  gap: 8px;
  padding: 10px 12px;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius-sm);
  background: var(--app-panel-muted);
}

.scan-prerequisite-lead {
  margin: 0;
  font-size: 13px;
  line-height: 1.5;
  color: var(--app-text);
}

.scan-prerequisite-hint {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--app-muted);
}

.scan-inline-details {
  font-size: 12.5px;
  color: var(--app-text-secondary);
}

.scan-inline-details summary {
  cursor: pointer;
  font-weight: 600;
  color: var(--app-text-secondary);
  user-select: none;
}

.scan-inline-details summary:hover {
  color: var(--app-text);
}

.ocr-options-list {
  display: flex;
  flex-wrap: wrap;
  gap: 10px 18px;
}

.ocr-advanced-body {
  display: grid;
  gap: 10px;
  margin-top: 10px;
  padding: 10px 12px;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius-sm);
  background: var(--app-panel-muted);
}

.scan-telemetry-note {
  margin: 0;
  font-size: 12px;
  color: var(--app-muted);
}

.ocr-action-row {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
}

.metric-title {
  display: block;
  margin: 0 0 5px;
  color: var(--app-muted);
  font-size: 12px;
}

.metric-value {
  margin: 0;
  font-weight: 750;
}

.scan-phase-panel {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: 36px 20px;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius);
  background: var(--app-panel-muted);
}

.scan-phase-b-message {
  margin: 0;
  max-width: 340px;
  color: var(--app-muted);
  font-size: 13px;
  text-align: center;
  line-height: 1.6;
}

.scan-prerequisite-content {
  margin-top: 6px;
  font-size: 12.5px;
  line-height: 1.55;
}

.scan-prerequisite-content p {
  margin: 0;
  color: var(--app-muted);
}

.scan-prerequisite-content ul {
  margin: 4px 0 6px;
  padding-left: 18px;
  font-weight: 600;
  color: var(--app-text);
}

.ocr-preview-table-wrap {
  max-height: 300px;
  overflow: auto;
}

.ocr-preview-more-cell {
  text-align: center;
}

.scan-review-actions {
  flex-wrap: wrap;
  justify-content: flex-end;
  margin-top: 12px;
}

.scan-preview-table {
  width: 100%;
  max-width: 100%;
}

.scan-preview-table td {
  overflow-wrap: anywhere;
}

.scan-preview-table th {
  min-width: 0;
}

.scan-preview-table th :deep(.drive-disc-source-tags) {
  margin-top: 4px;
}
</style>
