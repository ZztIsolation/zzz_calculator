<script setup lang="ts">
import { computed, ref, watch } from "vue"
import { NButton } from "naive-ui"
import { AlertCircle, Cable, Download, Gamepad2, RefreshCcw, ShieldAlert, WifiOff } from "lucide-vue-next"
import { isScannerStartupRecovery, normalizeScannerFailure } from "@runtime/scanner-errors"

type Variant =
  | "helper-missing"
  | "helper-outdated"
  | "helper-rejected"
  | "browser-permission"
  | "browser-websocket"
  | "prepare-failed"
  | "scan-failed"
  | "game-not-found"
  | "diagnostic-failure"

type Failure = {
  code?: string
  severity?: "error" | "warning"
  title?: string
  message?: string
  remedy?: string
  diagnosticId?: string
  actions?: Array<{ kind: string; label: string }>
  details?: Record<string, unknown>
}

const props = defineProps<{
  variant: Variant
  message?: string
  helperVersion?: string
  primaryLabel?: string
  secondaryLabel?: string
  failure?: Failure | null
  presentation?: "default" | "startup-recovery"
  busy?: boolean
}>()

const emit = defineEmits<{
  primary: []
  secondary: []
  action: [kind: string]
}>()

const preset = computed(() => {
  switch (props.variant) {
    case "helper-missing":
      return {
        Icon: Download,
        tone: "info" as const,
        title: "未检测到扫描助手",
        subtext: "请先运行扫描助手，再点击重新连接。",
        primary: "下载扫描助手",
        secondary: "重新连接",
      }
    case "helper-outdated":
      return {
        Icon: RefreshCcw,
        tone: "warning" as const,
        title: props.helperVersion
          ? `扫描助手版本过低（v${props.helperVersion}）`
          : "扫描助手版本过低",
        subtext: props.message || "请下载并运行新版扫描助手，完成后会自动连接。",
        primary: "更新扫描助手",
        secondary: "重新检测",
      }
    case "helper-rejected":
      return {
        Icon: RefreshCcw,
        tone: "warning" as const,
        title: "扫描助手拒绝了当前网页",
        subtext: props.message || "扫描助手无法连接此网站，请更新扫描助手或确认访问的是正式网址。",
        primary: "下载新版扫描助手",
        secondary: "重新检测",
      }
    case "browser-permission":
      return {
        Icon: ShieldAlert,
        tone: "warning" as const,
        title: "浏览器已阻止连接扫描助手",
        subtext: "请在地址栏左侧的网站设置中，允许访问本机应用或本地网络，然后重试。",
        primary: "重新连接",
        secondary: "",
      }
    case "browser-websocket":
      return {
        Icon: Cable,
        tone: "error" as const,
        title: "无法建立扫描连接",
        subtext: props.message || "已找到扫描助手，但网页连接失败。请检查拦截插件或安全软件后重试。",
        primary: "重新连接",
        secondary: "",
      }
    case "prepare-failed":
      return {
        Icon: WifiOff,
        tone: "error" as const,
        title: "扫描组件准备失败",
        subtext: props.message || "准备扫描组件时出错，请重试。",
        primary: "重试",
        secondary: "",
      }
    case "scan-failed":
      return {
        Icon: AlertCircle,
        tone: "error" as const,
        title: "扫描中断",
        subtext: props.message || "扫描过程中出错，请重新扫描。",
        primary: "重新扫描",
        secondary: "",
      }
    case "game-not-found":
      return {
        Icon: Gamepad2,
        tone: "warning" as const,
        title: "未找到绝区零窗口",
        subtext: props.message || "请先打开游戏。使用云游戏时，请将客户端切换为「云绝区零」。",
        primary: "重试连接",
        secondary: "",
      }
    case "diagnostic-failure":
      return {
        Icon: AlertCircle,
        tone: "error" as const,
        title: props.failure?.title || "扫描出现问题",
        subtext: props.failure?.message || props.message || "扫描遇到未知问题，请重试。",
        primary: "",
        secondary: "",
      }
  }
})

const primaryLabel = computed(() => props.primaryLabel || preset.value.primary)
const secondaryLabel = computed(() => props.secondaryLabel ?? preset.value.secondary)
const displayTone = computed(() => props.failure?.severity === "warning" ? "warning" : preset.value.tone)
const displayTitle = computed(() => props.failure?.title || preset.value.title)
const displayMessage = computed(() => props.failure?.message || preset.value.subtext)
const startupRecovery = computed(() => props.presentation === "startup-recovery"
  && isScannerStartupRecovery(props.failure?.code))
const startupFailure = computed(() => startupRecovery.value ? normalizeScannerFailure(props.failure) : null)
const startupNativeFailure = computed(() => startupFailure.value?.details.nativeFailure as Record<string, unknown> | undefined)
const startupReason = computed(() => {
  const reason = String(startupNativeFailure.value?.message ?? "").trim()
  return reason ? `系统返回：${reason}` : "未返回具体原因"
})
const startupNativeText = computed(() => JSON.stringify(startupNativeFailure.value ?? {}, null, 2))
const detailsElement = ref<HTMLDetailsElement | null>(null)
const detailsOpen = ref(false)

const hasDiagnosticDetails = computed(() => Boolean(props.failure?.code || props.failure?.diagnosticId))

watch([() => props.failure, () => props.busy], () => {
  detailsOpen.value = false
  if (detailsElement.value) detailsElement.value.open = false
})

function handleDetailsToggle(event: Event) {
  const element = event.currentTarget as HTMLDetailsElement
  if (props.busy) element.open = false
  detailsOpen.value = element.open
}

function handleSummaryInteraction(event: Event) {
  if (props.busy) event.preventDefault()
}

function emitAction(kind: string) {
  if (!props.busy) emit("action", kind)
}
</script>

<template>
  <div
    v-if="startupRecovery && startupFailure"
    class="scanner-startup-recovery"
    :class="`tone-${startupFailure.severity}`"
    :role="startupFailure.code === 'uac_cancelled' ? 'status' : 'alert'"
    :aria-busy="busy || undefined"
  >
    <div class="scanner-startup-heading">
      <AlertCircle :size="20" :stroke-width="1.8" aria-hidden="true" />
      <h3 class="scanner-startup-title">{{ startupFailure.title }}</h3>
    </div>
    <p class="scanner-startup-message">{{ startupFailure.message }}</p>
    <p v-if="startupFailure.code === 'child_start_failed'" class="scanner-startup-reason">{{ startupReason }}</p>
    <details ref="detailsElement" class="scanner-startup-details" :open="detailsOpen" @toggle="handleDetailsToggle">
      <summary
        :aria-expanded="detailsOpen"
        :aria-disabled="busy || undefined"
        :tabindex="busy ? -1 : 0"
        @click="handleSummaryInteraction"
        @keydown.enter="handleSummaryInteraction"
        @keydown.space="handleSummaryInteraction"
      >查看详情</summary>
      <div class="scanner-startup-details-content">
        <p class="scanner-error-code">错误代码：{{ startupFailure.code }}</p>
        <p v-if="startupFailure.diagnosticId" class="scanner-error-diagnostic">诊断编号：{{ startupFailure.diagnosticId }}</p>
        <p class="scanner-startup-raw-label">原始错误</p>
        <pre class="scanner-startup-raw">{{ startupNativeText }}</pre>
        <div class="scanner-startup-actions">
          <NButton
            v-for="action in startupFailure.actions"
            :key="action.kind"
            type="default"
            size="small"
            :disabled="busy"
            @click="emitAction(action.kind)"
          >{{ action.label }}</NButton>
        </div>
      </div>
    </details>
  </div>
  <div v-else class="scanner-error-state" :class="`tone-${displayTone}`" role="alert">
    <div class="scanner-error-heading">
      <component :is="preset.Icon" :size="20" :stroke-width="1.8" class="scanner-error-icon" aria-hidden="true" />
      <h3 class="scanner-error-title">{{ displayTitle }}</h3>
    </div>
    <p class="scanner-error-subtext">{{ displayMessage }}</p>
    <p v-if="failure?.remedy" class="scanner-error-remedy">{{ failure.remedy }}</p>
    <div v-if="failure" class="scanner-error-actions">
      <NButton
        v-for="(action, index) in failure?.actions ?? []"
        :key="action.kind"
        :type="index === 0 ? 'primary' : 'default'"
        :disabled="busy"
        @click="emitAction(action.kind)"
      >
        {{ action.label }}
      </NButton>
    </div>
    <div v-else class="scanner-error-actions">
      <NButton type="primary" :disabled="busy" @click="!busy && emit('primary')">
        {{ primaryLabel }}
      </NButton>
      <NButton v-if="secondaryLabel" :disabled="busy" @click="!busy && emit('secondary')">
        {{ secondaryLabel }}
      </NButton>
    </div>
    <details
      v-if="hasDiagnosticDetails"
      ref="detailsElement"
      class="scanner-startup-details"
      :open="detailsOpen"
      @toggle="handleDetailsToggle"
    >
      <summary
        :aria-expanded="detailsOpen"
        :aria-disabled="busy || undefined"
        :tabindex="busy ? -1 : 0"
        @click="handleSummaryInteraction"
        @keydown.enter="handleSummaryInteraction"
        @keydown.space="handleSummaryInteraction"
      >查看诊断详情</summary>
      <div class="scanner-startup-details-content">
        <p v-if="failure?.code" class="scanner-error-code">错误代码：{{ failure.code }}</p>
        <p v-if="failure?.diagnosticId" class="scanner-error-diagnostic">诊断编号：{{ failure.diagnosticId }}</p>
      </div>
    </details>
  </div>
</template>

<style scoped>
.scanner-startup-recovery {
  display: grid;
  gap: 8px;
  padding: 14px 16px;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius);
  background: var(--app-panel-muted);
  text-align: left;
}

.scanner-startup-recovery.tone-warning {
  border-color: color-mix(in srgb, var(--app-amber) 35%, var(--app-border));
  background: color-mix(in srgb, var(--app-amber) 7%, var(--app-panel));
}

.scanner-startup-recovery.tone-error {
  border-color: color-mix(in srgb, var(--app-red) 30%, var(--app-border));
  background: color-mix(in srgb, var(--app-red) 5%, var(--app-panel));
}

.scanner-startup-heading {
  display: flex;
  align-items: center;
  gap: 8px;
}

.scanner-startup-heading > :first-child {
  flex-shrink: 0;
}

.tone-warning .scanner-startup-heading > :first-child {
  color: var(--app-amber);
}

.tone-error .scanner-startup-heading > :first-child {
  color: var(--app-red);
}

.scanner-startup-title {
  margin: 0;
  color: var(--app-text);
  font-size: 15px;
  font-weight: 700;
}

.scanner-startup-message,
.scanner-startup-reason,
.scanner-startup-raw-label {
  margin: 0;
  font-size: 13px;
  line-height: 1.6;
  overflow-wrap: anywhere;
}

.scanner-startup-message {
  color: var(--app-text);
}

.scanner-startup-reason,
.scanner-startup-raw-label {
  color: var(--app-muted);
}

.scanner-startup-details {
  min-width: 0;
}

.scanner-startup-details > summary {
  width: fit-content;
  border-radius: 4px;
  color: var(--app-text);
  cursor: pointer;
  font-size: 13px;
  line-height: 1.8;
}

.scanner-startup-details > summary:focus-visible {
  outline: 2px solid var(--app-blue);
  outline-offset: 3px;
}

.scanner-startup-details > summary[aria-disabled="true"] {
  cursor: default;
  opacity: 0.6;
}

.scanner-startup-details-content {
  display: grid;
  gap: 8px;
  margin-top: 8px;
}

.scanner-startup-details .scanner-error-diagnostic {
  overflow-wrap: anywhere;
}

.scanner-startup-raw {
  max-height: 180px;
  overflow: auto;
  margin: 0;
  padding: 8px;
  border: 1px solid var(--app-border);
  border-radius: 4px;
  background: var(--app-panel);
  color: var(--app-muted);
  font-size: 12px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.scanner-startup-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.scanner-error-state {
  display: grid;
  gap: 8px;
  padding: 16px;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius);
  background: var(--app-panel-muted);
  text-align: left;
}

.scanner-error-state.tone-info {
  border-color: var(--app-accent-surface-border);
  background: var(--app-accent-surface);
}

.scanner-error-state.tone-warning {
  border-color: color-mix(in srgb, var(--app-amber) 35%, var(--app-border));
  background: color-mix(in srgb, var(--app-amber) 7%, var(--app-panel));
}

.scanner-error-state.tone-error {
  border-color: color-mix(in srgb, var(--app-red) 30%, var(--app-border));
  background: color-mix(in srgb, var(--app-red) 5%, var(--app-panel));
}

.scanner-error-heading {
  display: flex;
  align-items: center;
  gap: 8px;
}

.scanner-error-icon {
  flex-shrink: 0;
}

.tone-info .scanner-error-icon {
  color: var(--app-blue);
}

.tone-warning .scanner-error-icon {
  color: var(--app-amber);
}

.tone-error .scanner-error-icon {
  color: var(--app-red);
}

.scanner-error-title {
  margin: 0;
  font-size: 15px;
  font-weight: 700;
  color: var(--app-text);
}

.scanner-error-subtext {
  margin: 0;
  color: var(--app-text);
  font-size: 13px;
  line-height: 1.6;
  overflow-wrap: anywhere;
}

.scanner-error-code {
  margin: 0;
  padding: 4px 8px;
  border: 1px solid var(--app-border);
  border-radius: 4px;
  background: var(--app-panel);
  color: var(--app-text);
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  font-size: 12px;
  overflow-wrap: anywhere;
}

.scanner-error-remedy {
  margin: 0;
  color: var(--app-text-secondary);
  font-size: 13px;
  line-height: 1.6;
  overflow-wrap: anywhere;
}

.scanner-error-diagnostic {
  margin: 0;
  color: var(--app-muted);
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  font-size: 12px;
  overflow-wrap: anywhere;
}

.scanner-error-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 4px;
}
</style>
