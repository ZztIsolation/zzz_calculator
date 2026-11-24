<script setup lang="ts">
import { computed, inject, onBeforeUnmount, ref, watch } from "vue"
import { NAlert, NButton, NModal, NSelect, NSpin, NTag } from "naive-ui"
import DriveDiscConflictResolver from "./DriveDiscConflictResolver.vue"
import { pendingCaptureRecoveryKey } from "@runtime/pending-capture-import"
import { hasPendingCaptureImport, useDriveCaptureStore } from "@/stores/drive-capture"
import { useAccountStore } from "@/stores/account"
import { useCatalogStore } from "@/stores/catalog"
import { formatStoredStatValue, storedStatLabel } from "@/utils/format"
import { CAPTURE_ERROR_DETAILS, captureFailureCategory, captureFailureGuide } from "@/utils/drive-capture-failures"

// 极简一屏直达抓包面板：顶部锁定目标覆盖账号，中间按实时进程与采集阶段提供防呆引导。
type Step = "prepare" | "unavailable" | "authorize" | "login" | "working" | "sync" | "review" | "done" | "failed"

const props = defineProps<{ show: boolean }>()
const emit = defineEmits<{ "update:show": [show: boolean], "use-scanner": [] }>()
const capture = useDriveCaptureStore()
const appRecoversImports = inject(pendingCaptureRecoveryKey, false)
const accounts = useAccountStore()
const catalog = useCatalogStore()

const LOGIN_LIMIT_MS = 180_000
// 正常点击进入游戏后约 3~5 秒即可读完装备包；超过 8 秒仍在 capturing，大概率是玩家还在街区里未退回登录页（心跳包触发了 capturing）
const INGAME_NUDGE_MS = 8_000
// 超过 60 秒仍未收到驱动盘列表：补充游戏版本刚更新、指令号未适配的提示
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
const targetLine = computed(() => `将导入到：${targetOwnerName.value}`)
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
const captureInGameNudge = computed(() => capturingElapsedMs.value >= INGAME_NUDGE_MS && capturingElapsedMs.value < CAPTURE_STALL_HINT_MS)
const captureStalled = computed(() => capturingElapsedMs.value >= CAPTURE_STALL_HINT_MS)

const workingLabel = computed(() => {
  const phase = capture.task?.phase
  if (phase === "parsing") return "正在解析驱动盘数据"
  if (phase === "cancelling") return "正在停止抓包"
  if (phase === "capturing") {
    if (captureStalled.value) return "等待驱动盘数据已超过 1 分钟"
    if (captureInGameNudge.value) return "已收到游戏连接，等待登录发送库存…"
    return "正在读取游戏登录数据…"
  }
  return "正在同步任务状态…"
})

const failure = computed(() => {
  const task = capture.task
  if (!task) return null
  if (task.phase === "cancelled") {
    return {
      category: "retry" as const,
      title: "抓包已取消", description: "本次采集已停止，随时可以重新开始。", detail: "", primaryLabel: "重新开始",
      primaryAction: "restart" as const, secondaryLabel: undefined, secondaryAction: undefined, code: "",
    }
  }
  const code = task.errorCode ?? (task.phase === "needs_second_login" ? "RECOVERY_UNAVAILABLE" : "")
  const category = captureFailureCategory(code)
  const repeats = [...failedTasks.value.values()].filter(item => item === category).length
  return { ...captureFailureGuide(code, repeats), detail: CAPTURE_ERROR_DETAILS[code] || task.error || "", code }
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
  // 需要再登录一次配对（RECOVERY_UNAVAILABLE）时，点击「再登录一次」直接开启新一轮监听，避免用户误以为已在监听而白登一次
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
    style="width: min(680px, calc(100vw - 16px))" :mask-closable="!capture.busy" :close-on-esc="!capture.busy"
    :closable="!capture.busy" @update:show="close">
    <div class="capture-body ui-layout-scope" data-layout-surface="drive-capture" :data-capture-step="step">
      <section v-if="step === 'prepare'" class="capture-target-card" data-testid="capture-target-card">
        <div class="capture-target-header">
          <div class="capture-target-heading">
            <span class="capture-target-eyebrow">目标计算器账号</span>
            <span class="capture-badge capture-badge--blue">成功后自动全量覆盖</span>
          </div>
        </div>
        <label class="capture-account-field" data-layout-field>
          <span class="sr-only">抓包目标计算器账号</span>
          <NSelect :value="ownerId" :options="options" aria-label="抓包目标计算器账号" @update:value="selectOwner" />
        </label>
        <p class="capture-target-note">
          将导入到：<strong>{{ ownerLabel(ownerId) || "未选择" }}</strong> · 成功后自动同步到「{{ ownerLabel(ownerId) }}」，并删除本次完整结果里没有的驱动盘（已引用旧盘的槽位会清空，其他账号不受影响）。
        </p>
      </section>

      <div v-else-if="step !== 'unavailable'" class="capture-target-locked" data-testid="capture-target-locked">
        <span>{{ targetLine }}</span>
        <span class="capture-badge">全量覆盖模式</span>
      </div>

      <div v-if="pendingOtherResult && step === 'prepare'" class="capture-pending" role="status" data-testid="capture-pending-other">
        <span>「{{ pendingOtherResult.label }}」还有一份未入库的抓包结果（{{ pendingOtherResult.count }} 张）。开始新的采集后，这份结果会被替换。</span>
        <button type="button" class="capture-link" :disabled="capture.busy" @click="reviewPendingResult(pendingOtherResult.ownerId)">
          切换到「{{ pendingOtherResult.label }}」先入库
        </button>
      </div>

      <template v-if="step === 'unavailable'">
        <div class="capture-stage-card capture-stage-card--warning">
          <h2 class="capture-title">本机抓包导出器不可用</h2>
          <p>当前环境未检测到可用的本机抓包程序。请使用本机版计算器，或直接改用扫描助手读取背包。</p>
        </div>
      </template>

      <template v-else-if="step === 'prepare'">
        <section v-if="capture.gameRunning === false" class="capture-stage-card capture-stage-card--ready" data-testid="capture-foolproof-card">
          <div class="capture-status-pill capture-status-pill--green">已就绪 · 检测到《绝区零》尚未运行</div>
          <h2 class="capture-title">最佳抓包时机（启动游戏登录一次必成）</h2>
          <ol class="capture-flow-steps">
            <li><strong>1. 点击下方「开始抓包」</strong><span>允许系统管理员授权，看到「请登录游戏」提示</span></li>
            <li><strong>2. 启动《绝区零》进入游戏</strong><span>冷启动登录握手完整，进入瞬间约 3～5 秒自动读完</span></li>
            <li><strong>3. 自动全量覆盖入库</strong><span>无需手动选模式或点确认，完成后可一键撤销</span></li>
          </ol>
        </section>

        <section v-else-if="capture.gameRunning === true" class="capture-stage-card capture-stage-card--warning" data-testid="capture-foolproof-card">
          <div class="capture-status-pill capture-status-pill--amber">防呆提醒 · 检测到《绝区零》正在运行</div>
          <h2 class="capture-title">切勿直接在街区里挂机空等！请按当前画面操作：</h2>
          <div class="capture-branch-grid">
            <div class="capture-branch-item">
              <strong>画面已停在登录页</strong>
              <span>直接点下方「开始抓包」，等出现「请登录游戏」后再点击进入游戏。</span>
            </div>
            <div class="capture-branch-item capture-branch-item--highlight">
              <strong>人已经在游戏街区 / 菜单里</strong>
              <span>点下方「开始抓包」后，立即回游戏按 <b>ESC → 左下角登出/返回登录页 → 重新进入</b> 即可抓取！</span>
            </div>
          </div>
          <p class="capture-hint">
            注：游戏内返回重登偶尔因加密握手较短需重登第 2 次自动配对；若关闭重开游戏登录则 1 次必成。不想退登也可点左下角「改用扫描助手」。
          </p>
        </section>

        <section v-else class="capture-stage-card" data-testid="capture-foolproof-card">
          <div class="capture-status-pill capture-status-pill--blue">一键抓包 · 自动全覆盖</div>
          <h2 class="capture-title">开始前确认登录时机（请勿在街区挂机空等）</h2>
          <div class="capture-branch-grid">
            <div class="capture-branch-item">
              <strong>游戏未开 / 停在登录页（推荐）</strong>
              <span>点下方「开始抓包」，出现「请登录游戏」后启动或点击进入游戏，一次完成。</span>
            </div>
            <div class="capture-branch-item">
              <strong>人已经在游戏街区里</strong>
              <span>点下方「开始抓包」后，回游戏按 <b>ESC → 返回登录页 → 重新进入游戏</b> 即可触发发送库存。</span>
            </div>
          </div>
        </section>
      </template>

      <template v-else-if="step === 'authorize'">
        <div class="capture-stage-card capture-center">
          <NSpin size="large" />
          <h2 class="capture-title">{{ capture.task.phase === 'awaiting_elevation' ? '请在 Windows 弹窗中允许授权' : '正在准备抓包监听…' }}</h2>
          <p>授权通过后将立即开始监听，请看到「请登录游戏」后再点击进入游戏。</p>
        </div>
      </template>

      <template v-else-if="step === 'login'">
        <div class="capture-stage-card capture-stage-card--active capture-center" role="status" aria-live="polite">
          <div class="capture-status-pill capture-status-pill--blue">监听已就绪 · 3 分钟内有效</div>
          <h2 class="capture-title capture-title--large">请登录游戏</h2>
          <strong v-if="countdown" class="capture-countdown">{{ countdown }}</strong>
          <div class="capture-action-callout">
            <p><strong>已在登录画面：</strong>现在直接点击进入游戏（约 3～5 秒自动读完）。</p>
            <p><strong>人还在游戏街区里：</strong>请立即按 <b>ESC → 左下角返回登录页 → 重新点击进入游戏</b>！</p>
          </div>
          <span class="capture-hint">现在可以关闭此窗口，抓包与入库会在后台自动完成。</span>
        </div>
      </template>

      <template v-else-if="step === 'working'">
        <div class="capture-stage-card capture-center" :class="{ 'capture-stage-card--warning': captureInGameNudge || captureStalled }" role="status" aria-live="polite">
          <NSpin size="large" />
          <h2 class="capture-title">{{ workingLabel }}</h2>
          <p v-if="capture.task?.phase === 'parsing'">已收到完整驱动盘数据，解析完成后自动覆盖入库。</p>
          <p v-else-if="capture.task?.phase === 'cancelling'">正在安全释放监听会话，请稍候。</p>
          <div v-else-if="captureInGameNudge" class="capture-action-callout capture-action-callout--amber" data-testid="capture-ingame-nudge">
            <strong>还没读完？你很可能人还在游戏街区里！</strong>
            <p>街区心跳包不会包含驱动盘列表。<b>不用取消重来</b>，现在直接去游戏里按 <b>ESC → 返回登录页 → 重新点击进入游戏</b>，重进瞬间即可自动抓完！</p>
          </div>
          <p v-else-if="captureStalled" class="capture-stalled-hint" data-testid="capture-stalled-hint">
            已等待超过 1 分钟仍未收到驱动盘列表。若你还在街区里，请立即按 <b>ESC → 返回登录页 → 重新进入</b>；若已经重新登录过仍无反应，可能是游戏刚更新版本暂未适配，可先取消并改用扫描助手。
          </p>
          <p v-else class="capture-hint">正常点击进入游戏后约 3～5 秒自动完成；若你人还在街区里未退登，请立即按 ESC 返回登录页重新进入。</p>
        </div>
      </template>

      <div v-else-if="step === 'sync'" class="capture-stage-card capture-stage-card--active capture-center" role="status" aria-live="polite">
        <NSpin size="large" />
        <h2 class="capture-title">正在同步 {{ capture.task.discCount }} 张驱动盘</h2>
        <p>正在全量覆盖到「{{ targetOwnerName }}」，现在可以随时关闭窗口。</p>
      </div>

      <template v-else-if="step === 'review'">
        <div class="capture-stage-card">
          <h2 class="capture-title">发现未入库的历史抓包结果（{{ capture.task.discCount }} 张）</h2>
          <fieldset class="capture-import-mode" aria-label="入库方式">
            <legend>入库方式</legend>
            <label class="capture-choice capture-import-choice" :class="{ 'is-selected': capture.importMode === 'merge' }">
              <input type="radio" name="capture-import-mode" value="merge" :checked="capture.importMode === 'merge'"
                :disabled="capture.busy || !!capture.ownerProblem" @change="run(() => capture.setImportMode('merge'))">
              <span class="capture-choice-text"><strong>保留已有驱动盘（推荐）</strong><small>添加新读取到的驱动盘，更新等级、锁定等变化；计算器里已有的驱动盘全部保留。</small></span>
            </label>
            <label class="capture-choice capture-import-choice" :class="{ 'is-selected': capture.importMode === 'overwrite' }">
              <input type="radio" name="capture-import-mode" value="overwrite" :checked="capture.importMode === 'overwrite'"
                :disabled="capture.busy || !!capture.ownerProblem" @change="run(() => capture.setImportMode('overwrite'))">
              <span class="capture-choice-text"><strong>以本次读取结果为准</strong><small>本次没有读取到的驱动盘（例如已在游戏中分解）会从计算器删除。</small></span>
            </label>
          </fieldset>
          <NAlert v-if="capture.importMode === 'overwrite'" type="warning" :show-icon="false">
            被删除的驱动盘如果用在套装预设或自选方案里，对应位置会变为空。确认前可先查看变化预览。
          </NAlert>
          <p v-if="!preview">尚未入库。点击“预览变化”查看将新增、更新的驱动盘，确认无误后再入库。</p>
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
          <div class="capture-status-pill capture-status-pill--green">全量同步完成</div>
          <h2 class="capture-title">已导入本地库存</h2>
          <div v-if="capture.summary" class="capture-numbers capture-numbers--full">
            <div><strong class="is-added">{{ capture.summary.added ?? 0 }}</strong><span>新增</span></div>
            <div><strong class="is-updated">{{ capture.summary.updated ?? 0 }}</strong><span>更新</span></div>
            <div><strong class="is-removed">{{ capture.summary.removed ?? 0 }}</strong><span>移除</span></div>
            <div><strong>{{ capture.summary.skipped ?? 0 }}</strong><span>无变化</span></div>
          </div>
          <p v-if="capture.summary" class="capture-summary-line">新增 {{ capture.summary.added ?? 0 }}，更新 {{ capture.summary.updated ?? 0 }}，移除 {{ capture.summary.removed ?? 0 }}。</p>
          <p class="capture-hint">如导错账号，可在驱动盘仓库顶部点击「撤销上次导入」一键恢复。</p>
        </div>
      </template>

      <template v-else-if="step === 'failed' && failure">
        <div class="capture-stage-card" :class="failure.category === 'relogin' ? 'capture-stage-card--warning' : ''">
          <div v-if="failure.category === 'relogin'" class="capture-status-pill capture-status-pill--amber">
            已完成第 1 次采样（1/2）· 再进一次自动配对
          </div>
          <h2 class="capture-title">{{ failure.title }}</h2>
          <p>{{ failure.description }}</p>
          <p v-if="failure.detail" class="capture-hint">{{ failure.detail }}</p>
          <div class="capture-safe">本地库存未发生任何变化。</div>
          <p v-if="capture.task.processRunning" class="capture-hint">已发出取消，正在等待进程退出；如 Windows 授权窗口仍在，请关闭。</p>
          <div v-if="failure.code" class="capture-diagnostics">
            <span>错误码 {{ failure.code }}</span>
            <button type="button" class="capture-link" @click="copyDiagnostics">复制诊断信息</button>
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
        <NButton v-else-if="step === 'prepare'" type="primary" :disabled="!canStart" :loading="capture.busy" data-testid="capture-start-btn" @click="start">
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

.capture-body { display: grid; gap: 12px; min-width: 0; max-height: 70vh; overflow-y: auto; overflow-wrap: anywhere; }
.capture-body p { margin: 0; line-height: 1.6; }

.capture-target-card {
  display: grid; gap: 8px; padding: 14px 16px;
  border: 1px solid var(--app-blue-line); border-radius: var(--app-radius-lg);
  background: var(--app-blue-soft);
}
.capture-target-header { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.capture-target-heading { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.capture-target-eyebrow { font-size: 13px; font-weight: 700; color: var(--app-text); }
.capture-account-field { display: block; min-width: 0; }
.capture-target-note { font-size: 12px; color: var(--app-text-secondary); line-height: 1.5; }
.capture-target-note strong { color: var(--app-blue-strong); font-weight: 700; }

.capture-target-locked {
  display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
  padding: 10px 14px; border: 1px solid var(--app-border); border-radius: var(--app-radius);
  background: var(--app-panel-muted); font-size: 13px; font-weight: 600; color: var(--app-text);
}

.capture-badge {
  display: inline-flex; align-items: center; padding: 2px 8px; border-radius: 999px;
  background: var(--app-panel); border: 1px solid var(--app-border);
  color: var(--app-text-secondary); font-size: 12px; font-weight: 600;
}
.capture-badge--blue { background: var(--app-blue); border-color: var(--app-blue); color: #fff; }

.capture-stage-card {
  display: grid; gap: 12px; padding: 18px;
  border: 1px solid var(--app-border); border-radius: var(--app-radius-lg);
  background: var(--app-panel);
}
.capture-stage-card--ready { border-color: var(--app-green); background: var(--app-green-soft); }
.capture-stage-card--warning { border-color: var(--app-amber-line); background: var(--app-amber-soft); }
.capture-stage-card--active { border-color: var(--app-blue-line); background: var(--app-blue-soft); }

.capture-status-pill {
  justify-self: start; display: inline-flex; align-items: center; padding: 3px 10px;
  border-radius: 999px; font-size: 12px; font-weight: 700;
}
.capture-center .capture-status-pill { justify-self: center; }
.capture-status-pill--green { background: var(--app-panel); color: var(--app-green-strong); border: 1px solid var(--app-green); }
.capture-status-pill--amber { background: var(--app-panel); color: var(--app-amber-strong); border: 1px solid var(--app-amber-line); }
.capture-status-pill--blue { background: var(--app-panel); color: var(--app-blue-strong); border: 1px solid var(--app-blue-line); }

.capture-title { margin: 0; font-size: 19px; font-weight: 750; color: var(--app-text); line-height: 1.35; }
.capture-title--large { font-size: 28px; }
.capture-hint { color: var(--app-muted); font-size: 12px; }

.capture-flow-steps {
  display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px;
  margin: 0; padding: 0; list-style: none;
}
@container (max-width: 520px) { .capture-flow-steps { grid-template-columns: minmax(0, 1fr); } }
.capture-flow-steps li {
  display: grid; gap: 4px; padding: 12px; border-radius: var(--app-radius);
  background: var(--app-panel); border: 1px solid var(--app-border);
}
.capture-flow-steps strong { font-size: 13px; color: var(--app-text); }
.capture-flow-steps span { font-size: 12px; color: var(--app-text-secondary); line-height: 1.5; }

.capture-branch-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
@container (max-width: 520px) { .capture-branch-grid { grid-template-columns: minmax(0, 1fr); } }
.capture-branch-item {
  display: grid; gap: 6px; padding: 12px 14px; border-radius: var(--app-radius);
  background: var(--app-panel); border: 1px solid var(--app-border); align-content: start;
}
.capture-branch-item--highlight { border-color: var(--app-amber); }
.capture-branch-item strong { font-size: 14px; color: var(--app-text); }
.capture-branch-item span { font-size: 13px; color: var(--app-text-secondary); line-height: 1.55; }
.capture-branch-item b { color: var(--app-text); font-weight: 700; }

.capture-center { justify-items: center; padding: 22px 18px; text-align: center; }
.capture-countdown { color: var(--app-blue-strong); font-size: 40px; font-weight: 750; line-height: 1.1; font-variant-numeric: tabular-nums; }

.capture-action-callout {
  display: grid; gap: 6px; width: 100%; max-width: 540px; padding: 12px 14px;
  border-radius: var(--app-radius); background: var(--app-panel); border: 1px solid var(--app-border);
  text-align: left; font-size: 13px; color: var(--app-text-secondary);
}
.capture-action-callout strong, .capture-action-callout b { color: var(--app-text); }
.capture-action-callout--amber { border-color: var(--app-amber); color: var(--app-text); }

.capture-stalled-hint {
  width: 100%; margin: 4px 0 0; padding: 12px 14px; border-radius: var(--app-radius);
  background: var(--app-panel); border: 1px solid var(--app-amber);
  color: var(--app-text); font-size: 13px; line-height: 1.6; text-align: left;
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
.capture-numbers div { display: grid; gap: 2px; padding: 12px 14px; border-radius: var(--app-radius); background: var(--app-panel); border: 1px solid var(--app-border); }
.capture-numbers strong { font-size: 24px; color: var(--app-text); font-variant-numeric: tabular-nums; }
.capture-numbers strong.is-added { color: var(--app-green); }
.capture-numbers strong.is-updated { color: var(--app-blue); }
.capture-numbers strong.is-removed { color: var(--app-amber-strong); }
.capture-numbers span { color: var(--app-muted); font-size: 12px; }
.capture-summary-line { font-size: 13px; color: var(--app-text-secondary); }

.capture-tags, .capture-diagnostics { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.capture-diagnostics { color: var(--app-muted); font-size: 12px; }
.capture-link { justify-self: start; padding: 0; border: 0; background: none; color: var(--app-blue); font: inherit; font-size: 13px; cursor: pointer; }
.capture-link:disabled { cursor: default; opacity: 0.6; }
.capture-safe { padding: 10px 14px; border-radius: var(--app-radius); background: var(--app-green-soft); color: var(--app-green-strong); font-size: 13px; font-weight: 600; }
.capture-differences { display: grid; gap: 8px; }
.capture-differences article { display: grid; gap: 6px; padding: 12px; background: var(--app-panel-muted); border-radius: 8px; }
.capture-pending {
  display: grid; gap: 6px; padding: 10px 14px; border: 1px solid var(--app-blue-line);
  border-radius: var(--app-radius); background: var(--app-panel); color: var(--app-text); font-size: 13px; line-height: 1.6;
}
.capture-footer { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.capture-footer-spacer { flex: 1; }
.capture-body :deep(.n-button), .capture-footer :deep(.n-button) { height: auto; min-height: 36px; white-space: normal; }
.capture-body :deep(.n-button__content), .capture-footer :deep(.n-button__content) { white-space: normal; overflow-wrap: anywhere; }
</style>
