<script setup lang="ts">
import { computed, inject, onBeforeUnmount, ref, watch } from "vue"
import { NAlert, NButton, NModal, NSelect, NSpin, NTag } from "naive-ui"
import { CheckCircle2, ChevronRight, LogIn, Radar, ShieldCheck } from "lucide-vue-next"
import DriveDiscConflictResolver from "./DriveDiscConflictResolver.vue"
import { pendingCaptureRecoveryKey } from "@runtime/pending-capture-import"
import { hasPendingCaptureImport, useDriveCaptureStore } from "@/stores/drive-capture"
import { useAccountStore } from "@/stores/account"
import { useCatalogStore } from "@/stores/catalog"
import { formatStoredStatValue, storedStatLabel } from "@/utils/format"
import { CAPTURE_ERROR_DETAILS, captureFailureCategory, captureFailureGuide } from "@/utils/drive-capture-failures"

// 极简视觉化一屏抓包面板：开始前不做进程误判提示，启动后仅根据真实 UDP 20501 心跳特征引导退登重进。
type Step = "prepare" | "unavailable" | "authorize" | "login" | "working" | "sync" | "review" | "done" | "failed"

const props = defineProps<{ show: boolean }>()
const emit = defineEmits<{ "update:show": [show: boolean], "use-scanner": [] }>()
const capture = useDriveCaptureStore()
const appRecoversImports = inject(pendingCaptureRecoveryKey, false)
const accounts = useAccountStore()
const catalog = useCatalogStore()

const LOGIN_LIMIT_MS = 180_000
// 监听就绪后立即收到 UDP 20501 心跳包（immediateTraffic）时，3.5 秒未见装备包即可确认玩家已在街区；普通进入游戏给足 7 秒缓冲
const IMMEDIATE_INGAME_NUDGE_MS = 3_500
const NORMAL_INGAME_NUDGE_MS = 7_000
// 超过 60 秒仍未收到驱动盘列表：提供版本更新未适配时的扫描助手出口
const CAPTURE_STALL_HINT_MS = 60_000

const ownerId = ref("")
// 上一次任务已结束、用户选择重新开始时，回到一屏准备态
const composing = ref(true)
const showDetails = ref(false)
const now = ref(Date.now())
const failedTasks = ref(new Map<string, string>())
let polling: ReturnType<typeof setInterval> | null = null
let refreshing = false

const TERMINAL_PHASES = ["ready", "failed", "timed_out", "cancelled", "needs_second_login"]
function taskBelongsElsewhere(task: any) {
  return Boolean(task && !capture.active && TERMINAL_PHASES.includes(task.phase) && task.ownerId !== accounts.currentOwnerId)
}

const step = computed<Step>(() => {
  const task = capture.task
  if (capture.loaded && !capture.available && !capture.active) return "unavailable"
  if (task && (capture.active || !composing.value)) {
    if (capture.imported) return "done"
    const phase = task.phase
    if (["awaiting_elevation", "preparing"].includes(phase)) return "authorize"
    if (phase === "waiting_login") return "login"
    if (["capturing", "parsing", "cancelling"].includes(phase)) return "working"
    if (phase === "needs_second_login") return "failed"
    if (phase === "ready") return capture.autoImportPending && !capture.ownerProblem ? "sync" : "review"
    if (["failed", "timed_out", "cancelled"].includes(phase)) return "failed"
    return "working"
  }
  return "prepare"
})

const options = computed(() => accounts.owners.map((owner: any) => {
  const count = Number(owner.driveDiscCount)
  const suffix = Number.isFinite(count) && count >= 0 ? `（现有 ${count} 张）` : ""
  return { label: `${owner.label}${suffix}`, value: owner.id }
}))
const ownerLabel = (id: string) => accounts.owners.find((owner: any) => owner.id === id)?.label ?? ""
const activeTask = computed(() => (capture.task && (capture.active || !composing.value) ? capture.task : null))
const targetOwnerName = computed(() => activeTask.value?.ownerLabel || ownerLabel(ownerId.value) || "当前账号")
const switchingAccount = computed(() => !!ownerId.value && ownerId.value !== accounts.currentOwnerId)

const showingTaskProblem = computed(() => Boolean(capture.ownerProblem && capture.task
  && (capture.active || !composing.value) && step.value !== "failed"))

const pendingOtherResult = computed(() => {
  const task = capture.task
  if (!task || capture.active || capture.imported || task.phase !== "ready" || task.ownerId === ownerId.value) return null
  const owner = accounts.owners.find((item: any) => item.id === task.ownerId)
  return owner ? { ownerId: owner.id, label: owner.label, count: task.discCount } : null
})

const canStart = computed(() => step.value === "prepare" && capture.available && !!ownerId.value && !capture.active && !capture.busy)

const countdown = computed(() => {
  const phaseAt = Number(capture.task?.phaseAt)
  if (!Number.isFinite(phaseAt) || phaseAt <= 0) return ""
  const remaining = Math.max(0, Math.ceil((phaseAt + LOGIN_LIMIT_MS - now.value) / 1000))
  return `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, "0")}`
})

const capturingElapsedMs = computed(() => {
  const phaseAt = Number(capture.task?.phaseAt)
  if (capture.task?.phase !== "capturing" || !Number.isFinite(phaseAt) || phaseAt <= 0) return 0
  return Math.max(0, now.value - phaseAt)
})
const inGameThresholdMs = computed(() => (capture.task?.immediateTraffic ? IMMEDIATE_INGAME_NUDGE_MS : NORMAL_INGAME_NUDGE_MS))
const captureInGameNudge = computed(() => capturingElapsedMs.value >= inGameThresholdMs.value && capturingElapsedMs.value < CAPTURE_STALL_HINT_MS)
const captureStalled = computed(() => capturingElapsedMs.value >= CAPTURE_STALL_HINT_MS)

const workingTitle = computed(() => {
  const phase = capture.task?.phase
  if (phase === "parsing") return "正在解析驱动盘…"
  if (phase === "cancelling") return "正在停止抓包…"
  if (phase === "capturing") {
    if (captureStalled.value) return "仍未收到驱动盘列表"
    if (captureInGameNudge.value) return "请退回登录页再进一次"
    return "正在读取驱动盘…"
  }
  return "正在同步状态…"
})

const failure = computed(() => {
  const task = capture.task
  if (!task) return null
  if (task.phase === "cancelled") {
    return {
      category: "retry" as const,
      title: "抓包已取消", message: "随时可以重新开始。", primaryLabel: "重新开始",
      primaryAction: "restart" as const, secondaryLabel: undefined, secondaryAction: undefined, code: "", repeats: 0,
    }
  }
  const code = task.errorCode ?? (task.phase === "needs_second_login" ? "RECOVERY_UNAVAILABLE" : "")
  const category = captureFailureCategory(code)
  const repeats = [...failedTasks.value.values()].filter(item => item === category).length
  const guide = captureFailureGuide(code, repeats)
  const detail = CAPTURE_ERROR_DETAILS[code] || task.error || ""
  const message = category === "relogin"
    ? (repeats >= 2 ? guide.description : "首次数据已保存。点下方「再登录一次」后再进一次游戏即可自动配对完成。")
    : (detail || guide.description)
  return { ...guide, message, code, repeats }
})

const preview = computed(() => capture.plan?.preview)
const changedRows = computed(() => [
  ...(preview.value?.removed ?? []).map((disc: any) => ({ key: `remove-${disc.id}`, kind: "移除", before: disc })),
  ...(preview.value?.added ?? []).map((disc: any) => ({ key: `add-${disc.id}`, kind: "新增", after: disc })),
  ...(preview.value?.updated ?? []).map((entry: any) => ({ ...entry, key: `update-${entry.id}`, kind: "更新" })),
  ...(preview.value?.sourceMerged ?? []).map((entry: any) => ({ ...entry, key: `merge-${entry.id}`, kind: "合并来源" })),
])

function statText(stat: any) { return `${storedStatLabel(stat.stat, stat.mode, catalog.meta)} ${formatStoredStatValue(stat.stat, stat.value, stat.mode)}` }
async function run(action: () => Promise<any>) {
  capture.error = ""
  try { await action() } catch (error: any) { capture.error = error.message }
}
async function refresh() {
  now.value = Date.now()
  if (refreshing || capture.busy || (appRecoversImports && hasPendingCaptureImport() && capture.retryAfter !== Infinity)) return
  refreshing = true
  try { await capture.refresh() } catch { capture.error = "无法连接本机采集服务。恢复连接后重新打开可查看本次状态。" }
  finally { refreshing = false }
}
function close() {
  if (capture.busy) return
  // 关闭弹窗仅收起界面，不取消正在等待登录或同步的任务；取消须显式点击「取消抓包」
  emit("update:show", false)
}
async function cancelTask() {
  await run(async () => { await capture.cancel(); composing.value = true })
}
async function cancelAndUseScanner() {
  await run(async () => {
    if (capture.active) await capture.cancel()
    composing.value = true
    emit("use-scanner")
  })
}
async function switchToScanner() {
  await run(async () => {
    if (switchingAccount.value && ownerId.value) await accounts.switchTo(ownerId.value)
    emit("use-scanner")
  })
}
function selectOwner(value: string) {
  ownerId.value = value
  capture.error = ""
}
function restart() {
  composing.value = true
  capture.error = ""
}
async function startForOwner(targetOwner: string) {
  if (!targetOwner || capture.busy || capture.active || !capture.available) return
  ownerId.value = targetOwner
  await run(async () => {
    await capture.start(targetOwner, "")
    composing.value = false
  })
}
async function start() {
  if (!canStart.value) return
  await startForOwner(ownerId.value)
}
async function failurePrimary() {
  const current = failure.value
  if (!current) return
  if (current.primaryAction === "scan") {
    emit("use-scanner")
    return
  }
  // 需要再登录一次配对（RECOVERY_UNAVAILABLE）时，点击「再登录一次」直接开启新一轮监听
  if (current.category === "relogin" && capture.available && !capture.active && !capture.busy && !capture.task?.processRunning) {
    const target = capture.task?.ownerId && accounts.owners.some((item: any) => item.id === capture.task.ownerId)
      ? capture.task.ownerId : (ownerId.value || accounts.currentOwnerId || "")
    if (target) {
      await startForOwner(target)
      return
    }
  }
  restart()
}
function failureAction(action?: "restart" | "scan") {
  if (action === "scan") emit("use-scanner")
  else if (action === "restart") restart()
}
async function copyDiagnostics() {
  const task = capture.task
  if (!task) return
  try { await navigator.clipboard.writeText([task.errorCode, task.id, task.phase, task.error].filter(Boolean).join(" ")) } catch { /* 剪贴板不可用时忽略 */ }
}
function discardAndRestart() {
  capture.discardPendingImport()
  selectOwner(accounts.currentOwnerId ?? ownerId.value)
  restart()
}
async function reviewPendingResult(target: string) {
  await run(async () => {
    await accounts.switchTo(target)
    selectOwner(target)
    composing.value = false
  })
}

watch(() => props.show, async show => {
  if (polling) clearInterval(polling)
  polling = null
  if (!show) return
  now.value = Date.now()
  await run(async () => { await Promise.all([accounts.load(), catalog.load()]); await capture.refresh() })
  if (!props.show) return
  const task = capture.task
  composing.value = !task || capture.imported || task.phase === "cancelled" || taskBelongsElsewhere(task)
  showDetails.value = false
  ownerId.value = !composing.value && task?.ownerId && accounts.owners.some((owner: any) => owner.id === task.ownerId)
    ? task.ownerId : accounts.currentOwnerId ?? ""
  polling = setInterval(refresh, 1000)
}, { immediate: true })

watch(() => accounts.currentOwnerId, current => {
  capture.invalidatePreview()
  if (!composing.value && taskBelongsElsewhere(capture.task)) {
    selectOwner(current ?? "")
    restart()
  } else if (composing.value && current) {
    ownerId.value = current
  }
})
watch(() => capture.task?.id, () => { showDetails.value = false })
watch(() => [capture.task?.id, capture.task?.phase, capture.task?.errorCode], () => {
  const task = capture.task
  if (task && ["failed", "timed_out"].includes(task.phase) && !failedTasks.value.has(task.id)) {
    failedTasks.value = new Map([...failedTasks.value, [task.id, captureFailureCategory(task.errorCode)]])
  }
})
onBeforeUnmount(() => {
  if (polling) clearInterval(polling)
})
</script>

<template>
  <NModal :show="show" preset="card" title="抓包导入驱动盘" class="capture-modal"
    style="width: min(560px, calc(100vw - 16px))" :mask-closable="!capture.busy" :close-on-esc="!capture.busy"
    :closable="!capture.busy" @update:show="close">
    <div class="capture-body ui-layout-scope" data-layout-surface="drive-capture" :data-capture-step="step">
      <section v-if="step === 'prepare'" class="capture-account-bar" data-testid="capture-target-card">
        <div class="capture-account-meta">
          <strong>覆盖导入至</strong>
          <span class="capture-badge capture-badge--blue">全量同步</span>
        </div>
        <label class="capture-account-select" data-layout-field>
          <span class="sr-only">抓包目标计算器账号</span>
          <NSelect :value="ownerId" :options="options" aria-label="抓包目标计算器账号" @update:value="selectOwner" />
        </label>
      </section>

      <div v-else-if="step !== 'unavailable'" class="capture-target-locked" data-testid="capture-target-locked">
        <span>导入账号：<strong>{{ targetOwnerName }}</strong></span>
        <span class="capture-badge">全量覆盖</span>
      </div>

      <div v-if="pendingOtherResult && step === 'prepare'" class="capture-pending" role="status" data-testid="capture-pending-other">
        <span>「{{ pendingOtherResult.label }}」有 {{ pendingOtherResult.count }} 张未入库结果</span>
        <button type="button" class="capture-link" :disabled="capture.busy" @click="reviewPendingResult(pendingOtherResult.ownerId)">
          先去入库
        </button>
      </div>

      <template v-if="step === 'unavailable'">
        <div class="capture-stage-card capture-stage-card--warning capture-center">
          <h2 class="capture-title">本机抓包不可用</h2>
          <p class="capture-sub">需使用本机版计算器，或改用扫描助手。</p>
        </div>
      </template>

      <template v-else-if="step === 'prepare'">
        <section class="capture-visual-flow" data-testid="capture-steps-card" aria-label="抓包三步流程">
          <div class="capture-flow-node">
            <span class="capture-flow-icon"><ShieldCheck :size="22" /></span>
            <strong>1. 点开始抓包</strong>
            <span>弹窗点「是」</span>
          </div>
          <ChevronRight :size="18" class="capture-flow-arrow" aria-hidden="true" />
          <div class="capture-flow-node capture-flow-node--primary">
            <span class="capture-flow-icon"><LogIn :size="22" /></span>
            <strong>2. 进入游戏</strong>
            <span>已在街区请重登</span>
          </div>
          <ChevronRight :size="18" class="capture-flow-arrow" aria-hidden="true" />
          <div class="capture-flow-node">
            <span class="capture-flow-icon"><CheckCircle2 :size="22" /></span>
            <strong>3. 自动入库</strong>
            <span>约 3 秒完成</span>
          </div>
        </section>
      </template>

      <template v-else-if="step === 'authorize'">
        <div class="capture-stage-card capture-center">
          <NSpin size="large" />
          <h2 class="capture-title">{{ capture.task.phase === 'awaiting_elevation' ? '请在系统弹窗点「是」' : '正在开启监听…' }}</h2>
          <p class="capture-sub">允许管理员权限后立即就绪</p>
        </div>
      </template>

      <template v-else-if="step === 'login'">
        <div class="capture-stage-card capture-stage-card--active capture-center" role="status" aria-live="polite">
          <div class="capture-radar-ring" aria-hidden="true">
            <Radar :size="28" />
          </div>
          <h2 class="capture-title capture-title--hero">请点击进入游戏</h2>
          <p class="capture-sub">停在登录页直接点进入 · 若人已在街区请先返回登录页</p>
          <span v-if="countdown" class="capture-countdown-pill">等待中 {{ countdown }}</span>
        </div>
      </template>

      <template v-else-if="step === 'working'">
        <div class="capture-stage-card capture-center" :class="{ 'capture-stage-card--warning': captureInGameNudge || captureStalled }" role="status" aria-live="polite">
          <span v-if="captureInGameNudge" class="capture-status-pill capture-status-pill--amber">检测到角色已在街区</span>
          <span v-else-if="captureStalled" class="capture-status-pill capture-status-pill--amber">等待超过 1 分钟</span>
          <NSpin v-else size="large" />

          <h2 class="capture-title">{{ workingTitle }}</h2>

          <div v-if="captureInGameNudge" class="capture-keycap-guide" data-testid="capture-ingame-nudge">
            <div class="capture-keycaps">
              <kbd>ESC 菜单</kbd>
              <ChevronRight :size="16" aria-hidden="true" />
              <kbd>返回登录页</kbd>
              <ChevronRight :size="16" aria-hidden="true" />
              <kbd>点击进入游戏</kbd>
            </div>
            <p class="capture-sub">无需取消，重进瞬间自动抓完</p>
          </div>

          <div v-else-if="captureStalled" class="capture-keycap-guide" data-testid="capture-stalled-hint">
            <div class="capture-keycaps">
              <kbd>ESC 菜单</kbd>
              <ChevronRight :size="16" aria-hidden="true" />
              <kbd>返回登录页</kbd>
              <ChevronRight :size="16" aria-hidden="true" />
              <kbd>点击进入游戏</kbd>
            </div>
            <p class="capture-sub">若刚重登过仍无反应，可能新版本暂未适配，可改用扫描助手</p>
          </div>

          <p v-else class="capture-sub">
            {{ capture.task?.phase === 'cancelling' ? '正在释放监听会话' : '约 3 秒自动同步入库' }}
          </p>
        </div>
      </template>

      <div v-else-if="step === 'sync'" class="capture-stage-card capture-stage-card--active capture-center" role="status" aria-live="polite">
        <NSpin size="large" />
        <h2 class="capture-title">正在同步 {{ capture.task.discCount }} 张驱动盘</h2>
        <p class="capture-sub">写入「{{ targetOwnerName }}」中…</p>
      </div>

      <template v-else-if="step === 'review'">
        <div class="capture-stage-card">
          <h2 class="capture-title">未入库的历史抓包结果（{{ capture.task.discCount }} 张）</h2>
          <fieldset class="capture-import-mode" aria-label="入库方式">
            <legend>入库方式</legend>
            <label class="capture-choice capture-import-choice" :class="{ 'is-selected': capture.importMode === 'merge' }">
              <input type="radio" name="capture-import-mode" value="merge" :checked="capture.importMode === 'merge'"
                :disabled="capture.busy || !!capture.ownerProblem" @change="run(() => capture.setImportMode('merge'))">
              <span class="capture-choice-text"><strong>保留已有驱动盘（推荐）</strong><small>新增并更新等级、锁定变化，已有驱动盘保留。</small></span>
            </label>
            <label class="capture-choice capture-import-choice" :class="{ 'is-selected': capture.importMode === 'overwrite' }">
              <input type="radio" name="capture-import-mode" value="overwrite" :checked="capture.importMode === 'overwrite'"
                :disabled="capture.busy || !!capture.ownerProblem" @change="run(() => capture.setImportMode('overwrite'))">
              <span class="capture-choice-text"><strong>以本次读取结果为准</strong><small>本次未读到的旧盘会从计算器删除。</small></span>
            </label>
          </fieldset>
          <NAlert v-if="capture.importMode === 'overwrite'" type="warning" :show-icon="false">
            被删除的驱动盘若已在配装中使用，对应槽位会清空。
          </NAlert>
          <p v-if="!preview" class="capture-sub">点击「预览变化」查看变更明细后再入库。</p>
          <template v-else>
            <p class="capture-counts">当前库存 {{ preview.currentCount }} 张 → 入库后 {{ preview.nextCount }} 张</p>
            <div class="capture-numbers">
              <div><strong class="is-added">{{ preview.summary.added }}</strong><span>新增</span></div>
              <div><strong class="is-updated">{{ preview.summary.updated }}</strong><span>更新</span></div>
              <div><strong class="is-removed">{{ preview.summary.removed ?? 0 }}</strong><span>移除</span></div>
              <div><strong>{{ preview.summary.skipped }}</strong><span>无变化</span></div>
            </div>
            <div v-if="preview.summary.sourceMerged || preview.summary.conflicts" class="capture-tags">
              <NTag v-if="preview.summary.sourceMerged">合并来源 {{ preview.summary.sourceMerged }}</NTag>
              <NTag v-if="preview.summary.conflicts" type="warning">待确认 {{ preview.summary.conflicts }}</NTag>
            </div>
            <NAlert v-for="warning in preview.warnings" :key="warning" type="warning">{{ warning }}</NAlert>
            <DriveDiscConflictResolver v-if="!preview.captureOverwrite" :conflicts="capture.plan.conflicts" :resolutions="capture.draft.resolutions"
              :disabled="capture.busy || !!capture.ownerProblem" :meta="catalog.meta" @resolve="resolution => run(() => capture.resolve(resolution))" />
            <button v-if="changedRows.length" type="button" class="capture-link" :aria-expanded="showDetails" @click="showDetails = !showDetails">
              {{ showDetails ? '收起变化明细' : `查看变化明细（共 ${changedRows.length} 条）` }}
            </button>
            <div v-if="showDetails" class="capture-differences">
              <p v-if="changedRows.length > 30" class="capture-hint">仅展示前 30 条。</p>
              <article v-for="row in changedRows.slice(0, 30)" :key="row.key">
                <strong>{{ row.kind }} · {{ (row.after ?? row.before).setName }} · {{ (row.after ?? row.before).partition }} 号位</strong>
                <span v-if="row.before">原记录：等级 {{ row.before.level }}，{{ row.before.locked ? '游戏已锁定' : '游戏未锁定' }}，{{ statText(row.before.mainStat) }}；{{ row.before.subStats.map(statText).join('、') }}</span>
                <span v-if="row.after">本次：等级 {{ row.after.level }}，{{ row.after.locked ? '游戏已锁定' : '游戏未锁定' }}，{{ statText(row.after.mainStat) }}；{{ row.after.subStats.map(statText).join('、') }}</span>
              </article>
            </div>
          </template>
        </div>
      </template>

      <template v-else-if="step === 'done'">
        <div class="capture-stage-card capture-stage-card--ready capture-center">
          <span class="capture-done-icon" aria-hidden="true"><CheckCircle2 :size="32" /></span>
          <h2 class="capture-title">已导入本地库存</h2>
          <div v-if="capture.summary" class="capture-numbers capture-numbers--full">
            <div><strong class="is-added">{{ capture.summary.added ?? 0 }}</strong><span>新增</span></div>
            <div><strong class="is-updated">{{ capture.summary.updated ?? 0 }}</strong><span>更新</span></div>
            <div><strong class="is-removed">{{ capture.summary.removed ?? 0 }}</strong><span>移除</span></div>
            <div><strong>{{ capture.summary.skipped ?? 0 }}</strong><span>无变化</span></div>
          </div>
          <p class="capture-hint">导错账号可在仓库右上角点「撤销上次导入」恢复</p>
        </div>
      </template>

      <template v-else-if="step === 'failed' && failure">
        <div class="capture-stage-card capture-center" :class="failure.category === 'relogin' ? 'capture-stage-card--warning' : ''">
          <span v-if="failure.category === 'relogin'" class="capture-status-pill capture-status-pill--amber">
            已完成第 1 次采样（1/2）
          </span>
          <h2 class="capture-title">{{ failure.title }}</h2>
          <p class="capture-sub">{{ failure.message }}</p>
          <p v-if="capture.task.processRunning" class="capture-hint">正在等待进程退出；如授权窗口仍在请先关闭。</p>
          <div class="capture-fail-meta">
            <span class="capture-safe">本地库存未发生任何变化</span>
            <span v-if="failure.code" class="capture-diagnostics">
              错误码 {{ failure.code }} ·
              <button type="button" class="capture-link" @click="copyDiagnostics">复制</button>
            </span>
          </div>
        </div>
      </template>

      <NAlert v-if="showingTaskProblem" type="warning">{{ capture.ownerProblem }}</NAlert>
      <NButton v-if="showingTaskProblem && accounts.owners.some((owner: any) => owner.id === capture.task?.ownerId)"
        :disabled="capture.busy" @click="run(() => accounts.switchTo(capture.task.ownerId))">切回采集目标账号</NButton>
      <NAlert v-if="capture.notice" type="info">{{ capture.notice }}</NAlert>
      <NAlert v-if="capture.error" type="error" role="alert">{{ capture.error }}</NAlert>
    </div>

    <template #footer>
      <div class="capture-footer">
        <NButton v-if="step === 'prepare'" quaternary :disabled="capture.busy" @click="switchToScanner">改用扫描助手</NButton>
        <NButton v-else-if="['authorize', 'login', 'working'].includes(step) && capture.task?.phase !== 'cancelling'"
          :disabled="capture.busy" data-testid="capture-cancel" @click="cancelTask">取消抓包</NButton>
        <NButton v-if="step === 'working' && captureStalled" quaternary :disabled="capture.busy" @click="cancelAndUseScanner">取消并改用扫描助手</NButton>
        <NButton v-else-if="step === 'review' && capture.plan && !capture.ownerProblem" :disabled="capture.busy" @click="run(() => capture.preview())">重新预览</NButton>
        <NButton v-if="step === 'review'" quaternary :disabled="capture.busy" data-testid="capture-discard" @click="discardAndRestart">放弃本次结果，重新采集</NButton>
        <NButton v-else-if="step === 'done'" @click="restart">再次抓包</NButton>
        <NButton v-if="step === 'failed' && failure?.secondaryLabel" quaternary
          :disabled="!!capture.task?.processRunning" @click="failureAction(failure.secondaryAction)">
          {{ failure.secondaryLabel }}
        </NButton>

        <span class="capture-footer-spacer" />

        <NButton v-if="step !== 'done'" :disabled="capture.busy" @click="close">
          {{ ['authorize', 'login', 'working', 'sync'].includes(step) ? '后台运行' : '关闭' }}
        </NButton>
        <NButton v-if="step === 'unavailable'" type="primary" @click="emit('use-scanner')">改用扫描助手</NButton>
        <NButton v-else-if="step === 'prepare'" type="primary" size="large" :disabled="!canStart" :loading="capture.busy" data-testid="capture-start-btn" @click="start">
          {{ switchingAccount ? `切换至「${ownerLabel(ownerId)}」并开始抓包` : '开始抓包' }}
        </NButton>
        <NButton v-else-if="step === 'review' && !capture.plan" type="primary" :loading="capture.busy"
          :disabled="capture.busy || !!capture.ownerProblem" @click="run(() => capture.preview())">预览变化</NButton>
        <NButton v-else-if="step === 'review'" type="primary" :loading="capture.busy"
          :disabled="capture.busy || !!capture.ownerProblem || capture.plan.hasUnresolvedConflicts" @click="run(() => capture.confirm())">
          {{ preview?.captureOverwrite ? '确认覆盖入库' : '确认入库' }}
        </NButton>
        <NButton v-else-if="step === 'done'" type="primary" @click="emit('update:show', false)">完成</NButton>
        <NButton v-else-if="step === 'failed' && failure" type="primary" :loading="capture.busy" :disabled="!!capture.task?.processRunning || capture.busy" @click="failurePrimary">
          {{ failure.primaryLabel }}
        </NButton>
      </div>
    </template>
  </NModal>
</template>

<style scoped>
.sr-only {
  position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px;
  overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0;
}

.capture-body { display: grid; gap: 14px; min-width: 0; max-height: 72vh; overflow-y: auto; overflow-wrap: anywhere; }
.capture-body p { margin: 0; line-height: 1.55; }

.capture-account-bar {
  display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;
  padding: 12px 14px; border: 1px solid var(--app-blue-line); border-radius: var(--app-radius-lg);
  background: var(--app-blue-soft);
}
.capture-account-meta { display: flex; align-items: center; gap: 8px; flex: none; }
.capture-account-meta strong { font-size: 14px; color: var(--app-text); }
.capture-account-select { flex: 1 1 220px; min-width: 180px; }

.capture-target-locked {
  display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
  padding: 10px 14px; border: 1px solid var(--app-border); border-radius: var(--app-radius);
  background: var(--app-panel-muted); font-size: 14px; color: var(--app-text-secondary);
}
.capture-target-locked strong { color: var(--app-text); font-weight: 700; }

.capture-badge {
  display: inline-flex; align-items: center; padding: 2px 8px; border-radius: 999px;
  background: var(--app-panel); border: 1px solid var(--app-border);
  color: var(--app-text-secondary); font-size: 12px; font-weight: 600;
}
.capture-badge--blue { background: var(--app-blue); border-color: var(--app-blue); color: #fff; }

.capture-visual-flow {
  display: grid; grid-template-columns: 1fr auto 1fr auto 1fr; align-items: stretch; gap: 8px;
  padding: 6px 0 2px;
}
.capture-flow-arrow { align-self: center; color: var(--app-muted); flex: none; }
.capture-flow-node {
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px;
  padding: 18px 10px; border-radius: var(--app-radius-lg); border: 1px solid var(--app-border);
  background: var(--app-panel-muted); text-align: center;
}
.capture-flow-node--primary { border-color: var(--app-blue-line); background: var(--app-panel); }
.capture-flow-icon {
  display: inline-flex; align-items: center; justify-content: center; width: 42px; height: 42px;
  border-radius: 999px; background: var(--app-panel); border: 1px solid var(--app-border);
  color: var(--app-blue); margin-bottom: 2px;
}
.capture-flow-node--primary .capture-flow-icon { background: var(--app-blue); border-color: var(--app-blue); color: #fff; }
.capture-flow-node strong { font-size: 15px; font-weight: 700; color: var(--app-text); }
.capture-flow-node span { font-size: 12px; color: var(--app-muted); }

@container (max-width: 460px) {
  .capture-visual-flow { grid-template-columns: minmax(0, 1fr); gap: 8px; }
  .capture-flow-arrow { display: none; }
  .capture-flow-node { flex-direction: row; justify-content: flex-start; padding: 12px 14px; text-align: left; gap: 12px; }
  .capture-flow-node span { margin-left: auto; }
}

.capture-stage-card {
  display: grid; gap: 12px; padding: 24px 20px;
  border: 1px solid var(--app-border); border-radius: var(--app-radius-lg);
  background: var(--app-panel);
}
.capture-stage-card--ready { border-color: var(--app-green); background: var(--app-green-soft); }
.capture-stage-card--warning { border-color: var(--app-amber-line); background: var(--app-amber-soft); }
.capture-stage-card--active { border-color: var(--app-blue-line); background: var(--app-blue-soft); }

.capture-center { justify-items: center; text-align: center; }

.capture-radar-ring {
  display: inline-flex; align-items: center; justify-content: center; width: 56px; height: 56px;
  border-radius: 999px; background: var(--app-blue); color: #fff;
  box-shadow: 0 0 0 8px color-mix(in srgb, var(--app-blue) 18%, transparent);
}
.capture-done-icon {
  display: inline-flex; align-items: center; justify-content: center; width: 52px; height: 52px;
  border-radius: 999px; background: var(--app-panel); color: var(--app-green);
}

.capture-status-pill {
  display: inline-flex; align-items: center; padding: 3px 11px;
  border-radius: 999px; font-size: 12px; font-weight: 700;
}
.capture-status-pill--amber { background: var(--app-panel); color: var(--app-amber-strong); border: 1px solid var(--app-amber-line); }

.capture-title { margin: 0; font-size: 21px; font-weight: 750; color: var(--app-text); line-height: 1.3; }
.capture-title--hero { font-size: 26px; }
.capture-sub { color: var(--app-text-secondary); font-size: 14px; max-width: 420px; }
.capture-hint { color: var(--app-muted); font-size: 12px; }

.capture-countdown-pill {
  display: inline-flex; align-items: center; padding: 4px 14px; border-radius: 999px;
  background: var(--app-panel); border: 1px solid var(--app-blue-line);
  color: var(--app-blue-strong); font-size: 14px; font-weight: 700; font-variant-numeric: tabular-nums;
}

.capture-keycap-guide { display: grid; gap: 10px; justify-items: center; width: 100%; margin-top: 2px; }
.capture-keycaps {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 8px;
  color: var(--app-amber-strong);
}
.capture-keycaps kbd {
  padding: 6px 12px; border-radius: var(--app-radius);
  background: var(--app-panel); border: 1px solid var(--app-amber-line);
  box-shadow: 0 2px 0 color-mix(in srgb, var(--app-amber-line) 60%, transparent);
  color: var(--app-text); font: inherit; font-size: 14px; font-weight: 700;
}

.capture-choice {
  min-height: 44px; padding: 10px 14px; border: 1px solid var(--app-border-strong); border-radius: var(--app-radius);
  background: var(--app-panel); color: var(--app-text); font: inherit; text-align: left; cursor: pointer;
}
.capture-choice:hover { border-color: var(--app-blue); }
.capture-choice.is-selected { border: 2px solid var(--app-blue); color: var(--app-blue-strong); font-weight: 600; }
.capture-choice:focus-visible, .capture-link:focus-visible { outline: var(--app-focus-ring); }
.capture-import-mode { display: grid; gap: 8px; min-width: 0; margin: 0; padding: 0; border: 0; }
.capture-import-mode legend { padding: 0; margin-bottom: 6px; font-weight: 600; }
.capture-body .capture-import-choice { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: 10px; }
.capture-import-choice input { margin: 0; accent-color: var(--app-blue); }
.capture-choice-text { display: grid; gap: 2px; min-width: 0; }
.capture-choice-text small { color: var(--app-muted); font-size: 12px; font-weight: 400; line-height: 1.5; }
.capture-import-choice:has(input:disabled) { cursor: default; opacity: 0.6; }
.capture-import-choice:has(input:focus-visible) { outline: var(--app-focus-ring); }

.capture-numbers { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
.capture-numbers--full { width: 100%; }
@container (max-width: 360px) { .capture-numbers { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
.capture-numbers div { display: grid; gap: 2px; padding: 12px 10px; border-radius: var(--app-radius); background: var(--app-panel); border: 1px solid var(--app-border); }
.capture-numbers strong { font-size: 24px; color: var(--app-text); font-variant-numeric: tabular-nums; }
.capture-numbers strong.is-added { color: var(--app-green); }
.capture-numbers strong.is-updated { color: var(--app-blue); }
.capture-numbers strong.is-removed { color: var(--app-amber-strong); }
.capture-numbers span { color: var(--app-muted); font-size: 12px; }

.capture-fail-meta {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 10px; margin-top: 4px;
}
.capture-tags, .capture-diagnostics { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.capture-diagnostics { color: var(--app-muted); font-size: 12px; }
.capture-link { padding: 0; border: 0; background: none; color: var(--app-blue); font: inherit; font-size: inherit; cursor: pointer; }
.capture-link:disabled { cursor: default; opacity: 0.6; }
.capture-safe { padding: 4px 10px; border-radius: 999px; background: var(--app-green-soft); color: var(--app-green-strong); font-size: 12px; font-weight: 600; }
.capture-differences { display: grid; gap: 8px; text-align: left; }
.capture-differences article { display: grid; gap: 6px; padding: 12px; background: var(--app-panel-muted); border-radius: 8px; }
.capture-pending {
  display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
  padding: 10px 14px; border: 1px solid var(--app-blue-line);
  border-radius: var(--app-radius); background: var(--app-panel); color: var(--app-text); font-size: 13px;
}
.capture-footer { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.capture-footer-spacer { flex: 1; }
.capture-body :deep(.n-button), .capture-footer :deep(.n-button) { height: auto; min-height: 38px; white-space: normal; font-weight: 600; }
.capture-footer :deep([data-testid="capture-start-btn"]) { min-width: 128px; min-height: 40px; }
.capture-body :deep(.n-button__content), .capture-footer :deep(.n-button__content) { white-space: normal; overflow-wrap: anywhere; }
</style>
