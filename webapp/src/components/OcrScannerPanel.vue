<script setup lang="ts">
import { computed } from "vue"
import { getActivePinia } from "pinia"
import { NAlert, NButton, NCheckbox, NInputNumber, NProgress, NSelect, NSpin, NTag, useMessage } from "naive-ui"
import ConfirmDialog from "@/components/ConfirmDialog.vue"
import DriveDiscConflictResolver from "@/components/DriveDiscConflictResolver.vue"
import DriveDiscSourceTags from "@/components/DriveDiscSourceTags.vue"
import ScannerErrorState from "@/components/ScannerErrorState.vue"
import { useAppConfigStore } from "@/stores/app-config"
import { useCatalogStore } from "@/stores/catalog"
import { useInventoryStore } from "@/stores/inventory"
import { statLabel } from "@/utils/format"
import { scanTelemetryPreferenceEnabled } from "@runtime/scan-telemetry"

const props = withDefaults(defineProps<{
  captureBusy?: boolean
}>(), {
  captureBusy: false,
})

const emit = defineEmits<{
  (e: "switch-to-capture"): void
}>()

const appConfigStore = getActivePinia() ? useAppConfigStore() : null
const catalogStore = useCatalogStore()
const inventoryStore = useInventoryStore()
const message = useMessage()

function mainStatText(disc: any) {
  const main = disc?.mainStat ?? {}
  return `${statLabel(main.stat, catalogStore.meta)} ${main.value ?? ""}`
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

async function confirmScanImportReview() {
  try {
    await inventoryStore.confirmScanImport()
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  }
}

const scanPreviewSections = computed(() => {
  const preview = inventoryStore.scanSession?.preview
  if (!preview?.summary) {
    return []
  }
  return [
    { key: "added", label: "新增", count: preview.summary.added ?? 0, rows: preview.added ?? [] },
    { key: "updated", label: "更新", count: preview.summary.updated ?? 0, rows: (preview.updated ?? []).map((item: any) => item.after ?? item.imported ?? item) },
    { key: "sourceMerged", label: "合并来源", count: preview.summary.sourceMerged ?? 0, rows: (preview.sourceMerged ?? []).map((item: any) => item.after ?? item.imported ?? item) },
    { key: "sourceDetached", label: "移除来源", count: preview.summary.sourceDetached ?? 0, rows: (preview.sourceDetached ?? []).map((item: any) => item.after ?? item.before ?? item) },
    { key: "unchanged", label: "未变", count: preview.summary.skipped ?? 0, rows: (preview.unchanged ?? []).map((item: any) => item.after ?? item.imported ?? item) },
    { key: "removed", label: "将删除", count: preview.summary.removed ?? 0, rows: preview.removed ?? [] },
  ].filter(section => section.count > 0)
})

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
const scanRuntimeStatus = computed(() => {
  if (!["c", "d"].includes(inventoryStore.scanPhase)) return ""
  if (!inventoryStore.scanHelperVersion || !inventoryStore.scanScannerVersion) return ""
  const versions = `Helper ${inventoryStore.scanHelperVersion} · Scanner ${inventoryStore.scanScannerVersion}`
  return inventoryStore.scanStartupRecovery ? versions : `${versions} · 后台运行`
})
const scanPhaseTitle = computed(() => ({
  a: "连接扫描助手",
  b: "准备 OCR 扫描器",
  c: "扫描配置",
  d: "扫描进行 / 完成",
}[inventoryStore.scanPhase] ?? ""))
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
  <div class="section-band">
    <NAlert v-if="props.captureBusy" type="warning" title="抓包读取正在运行中">
      <span>当前有正在进行的抓包读取任务，请先取消抓包后再开始屏幕扫描。</span>
      <div class="ocr-mutex-actions">
        <NButton size="small" @click="emit('switch-to-capture')">查看抓包状态</NButton>
      </div>
    </NAlert>

    <ol class="scan-phase-indicator" :data-active="inventoryStore.scanPhase">
      <li
        v-for="step in [
          { key: 'a', label: '连接助手' },
          { key: 'b', label: '准备 OCR' },
          { key: 'c', label: '扫描配置' },
          { key: 'd', label: '扫描 / 完成' },
        ]"
        :key="step.key"
        :class="{ active: inventoryStore.scanPhase === step.key, done: ['a','b','c','d'].indexOf(inventoryStore.scanPhase) > ['a','b','c','d'].indexOf(step.key) }"
      >
        <span class="scan-phase-dot" />
        <span class="scan-phase-label">{{ step.label }}</span>
      </li>
    </ol>
    <p class="muted scan-phase-title">{{ scanPhaseTitle }}</p>
    <p v-if="scanRuntimeStatus" class="scan-runtime-status" role="status" aria-live="polite">
      {{ scanRuntimeStatus }}
    </p>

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
      <p class="muted">{{ inventoryStore.scanMessage || "正在连接扫描助手" }}</p>
    </div>

    <div v-else-if="inventoryStore.scanPhase === 'b'" class="scan-phase-panel scan-phase-b">
      <NProgress
        type="circle"
        :percentage="scanProgressPercentage"
        :status="inventoryStore.scanStatus === 'error' ? 'error' : 'default'"
      />
      <p class="scan-phase-b-message">{{ inventoryStore.scanProgressText || inventoryStore.scanMessage || "正在准备 OCR 扫描器..." }}</p>
    </div>

    <div v-if="inventoryStore.scanShowConfig" class="section-band ui-layout-scope" data-layout-surface="scanner-config">
      <div class="metric" data-layout-field>
        <span class="metric-title">客户端</span>
        <div class="metric-value"><NSelect :value="inventoryStore.scanClient" :disabled="scanControlsDisabled" :options="[{ label: '本地绝区零', value: 'local' }, { label: '云绝区零', value: 'cloud' }]" aria-label="扫描客户端" @update:value="value => inventoryStore.updateScanPreferences({ client: value })" /></div>
      </div>
      <div class="metric-grid ui-field-grid">
        <div class="metric" role="group" aria-label="扫描品质" data-layout-field>
          <span class="metric-title">品质</span>
          <div class="metric-value"><NTag type="warning">S</NTag></div>
        </div>
        <div class="metric" data-layout-field>
          <span class="metric-title">上限</span>
          <div class="metric-value"><NInputNumber :value="inventoryStore.scanMaxItems" :disabled="scanControlsDisabled" :min="0" :max="9999" :precision="0" aria-label="扫描数量上限" @update:value="value => inventoryStore.updateScanPreferences({ maxItems: value ?? 0 })" /></div>
        </div>
      </div>
      <div class="section-band">
        <NCheckbox :checked="inventoryStore.scanStopAtNonLevel15" :disabled="scanControlsDisabled" @update:checked="value => inventoryStore.updateScanPreferences({ stopAtNonLevel15: value })">遇到非 15 级时停止</NCheckbox>
        <NCheckbox :checked="inventoryStore.scanRunAsAdmin" :disabled="scanControlsDisabled" @update:checked="value => inventoryStore.updateScanPreferences({ runAsAdmin: value })">以管理员权限启动</NCheckbox>
        <NCheckbox v-model:checked="inventoryStore.scanRemoveMissing" :disabled="scanControlsDisabled" @update:checked="inventoryStore.cancelScanStartConfirmation">同步删除缺失</NCheckbox>
      </div>
      <NAlert v-if="inventoryStore.scanPreferencesWarning" type="warning" :show-icon="false" role="status">{{ inventoryStore.scanPreferencesWarning }}</NAlert>
      <p v-if="inventoryStore.scanMessage && !inventoryStore.scanErrorVariant" class="muted" role="status" aria-live="polite">{{ inventoryStore.scanMessage }}</p>
      <div class="toolbar">
        <NButton type="primary" size="large" :loading="inventoryStore.scanStartPending" :disabled="props.captureBusy || !inventoryStore.scanCanStart || inventoryStore.scanStartPending" @click="inventoryStore.startScan()">
          开始扫描
        </NButton>
      </div>
      <NAlert class="scan-telemetry-alert" type="info" title="匿名扫描诊断" :show-icon="false">
        {{ scanTelemetryEnabled ? `已开启脱敏扫描摘要，记录保留 ${scanTelemetryRetentionDays} 天。` : "当前已关闭，不会上传扫描摘要。" }}
        <RouterLink to="/settings">前往设置</RouterLink>
      </NAlert>
      <NAlert class="scan-prerequisite-alert" type="warning" title="扫描前请确认">
        <div class="scan-prerequisite-content">
          <p>请先打开《绝区零》背包中的“驱动盘”界面，并将游戏切换为以下任一显示模式：</p>
          <ul>
            <li>1920 × 1080 全屏</li>
            <li>1600 × 900 窗口</li>
            <li>1280 × 720 窗口</li>
          </ul>
          <p>使用其他分辨率或显示模式会影响识别速度和准确率。</p>
        </div>
      </NAlert>
    </div>

    <div v-else-if="!inventoryStore.scanErrorVariant && inventoryStore.scanPhase === 'd'" class="section-band">
      <NProgress
        type="line"
        :percentage="scanProgressPercentage"
        :status="inventoryStore.scanStatus === 'error' ? 'error' : undefined"
      />
      <p class="muted">{{ inventoryStore.scanProgressText || inventoryStore.scanMessage }}</p>
      <div v-if="inventoryStore.scanStatus === 'scanning'" class="toolbar">
        <NButton type="error" @click="inventoryStore.stopScan">
          停止扫描
        </NButton>
      </div>
      <div v-else-if="inventoryStore.scanStatus === 'stopping'" class="toolbar">
        <NButton type="error" loading disabled>正在停止</NButton>
      </div>

      <div v-if="inventoryStore.scanSession?.preview" class="section-band">
        <div class="toolbar">
          <NTag type="success" round>新增 {{ inventoryStore.scanSession.preview.summary.added }}</NTag>
          <NTag type="info" round>更新 {{ inventoryStore.scanSession.preview.summary.updated }}</NTag>
          <NTag round>未变 {{ inventoryStore.scanSession.preview.summary.skipped }}</NTag>
          <NTag v-if="inventoryStore.scanSession.preview.summary.removed" type="error" round>删除 {{ inventoryStore.scanSession.preview.summary.removed }}</NTag>
          <NTag v-if="inventoryStore.scanSession.preview.summary.sourceMerged" type="info" round>合并来源 {{ inventoryStore.scanSession.preview.summary.sourceMerged }}</NTag>
          <NTag v-if="inventoryStore.scanSession.preview.summary.sourceDetached" type="warning" round>移除来源 {{ inventoryStore.scanSession.preview.summary.sourceDetached }}</NTag>
          <NTag v-if="inventoryStore.scanSession.preview.summary.conflicts" type="warning" round>待确认 {{ inventoryStore.scanSession.preview.summary.conflicts }}</NTag>
          <NTag v-if="inventoryStore.scanSession.imported" type="success" round>
            {{ inventoryStore.scanSession.partial ? "已安全导入" : "已自动导入" }}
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
        <div v-if="scanPreviewSections.length" class="panel" style="max-height: 260px; overflow: auto;">
          <table class="data-table scan-preview-table">
            <tbody>
              <template v-for="section in scanPreviewSections" :key="section.key">
                <tr v-for="disc in section.rows.slice(0, 8)" :key="`${section.key}-${disc.id}`">
                  <th>
                    <NTag :type="section.key === 'removed' ? 'error' : section.key === 'added' ? 'success' : 'info'" size="small" round>{{ section.label }}</NTag>
                    <DriveDiscSourceTags :disc="disc" show-scanner-sequence />
                  </th>
                  <td data-label="槽位">{{ disc.partition }}号位</td>
                  <td data-label="套装">{{ disc.setName || disc.setId }}</td>
                  <td data-label="主词条">{{ mainStatText(disc) }}</td>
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
      </div>
      <NTag v-if="inventoryStore.scanSession?.error" type="error" role="alert">{{ inventoryStore.scanSession.error }}</NTag>
    </div>

    <ConfirmDialog
      :show="Boolean(inventoryStore.scanDeleteConfirmation)"
      danger
      title="扫描后同步删除缺失盘"
      message="扫描完成后会删除当前账号中未出现在扫描结果里的驱动盘，并清理相关套装预设槽位，且无法恢复。"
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

.scan-phase-indicator {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.scan-phase-indicator li {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding-top: 6px;
  position: relative;
}

.scan-phase-indicator li::before {
  content: "";
  position: absolute;
  top: 12px;
  left: -50%;
  width: 100%;
  height: 2px;
  background: var(--app-border);
}

.scan-phase-indicator li:first-child::before {
  display: none;
}

.scan-phase-indicator li.done::before,
.scan-phase-indicator li.active::before {
  background: var(--app-blue);
}

.scan-phase-dot {
  display: inline-block;
  width: 12px;
  height: 12px;
  border-radius: 999px;
  background: var(--app-panel);
  border: 2px solid var(--app-border);
  position: relative;
  z-index: 1;
}

.scan-phase-indicator li.active .scan-phase-dot {
  background: var(--app-blue);
  border-color: var(--app-blue);
  outline: var(--app-focus-ring);
  outline-offset: 1px;
}

.scan-phase-indicator li.done .scan-phase-dot {
  background: var(--app-blue);
  border-color: var(--app-blue);
}

.scan-phase-label {
  color: var(--app-muted);
  font-size: 12px;
  text-align: center;
}

.scan-phase-indicator li.active .scan-phase-label {
  color: var(--app-text);
  font-weight: 700;
}

.scan-phase-title {
  margin: 0;
  font-size: 13px;
  text-align: center;
}

.scan-runtime-status {
  margin: -2px 0 0;
  color: var(--app-muted);
  font-size: 12px;
  text-align: center;
}

.scan-phase-panel {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: 40px 20px 24px;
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

.scan-prerequisite-alert {
  margin-top: 2px;
}

.scan-prerequisite-content {
  font-size: 13px;
  line-height: 1.6;
}

.scan-prerequisite-content p {
  margin: 0;
}

.scan-prerequisite-content ul {
  margin: 6px 0;
  padding-left: 20px;
  font-weight: 600;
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
