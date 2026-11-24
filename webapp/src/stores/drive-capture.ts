import { defineStore } from "pinia"
import { assertCaptureOwner, normalizeDeclaredUid, validateCaptureExport } from "@core/drive-disc-capture.js"
import { getDriveCaptureReceipt } from "@runtime/drive-disc-import-transaction"
import { currentInventoryWriteRevision, loadUserDriveDiscStoreFresh } from "@runtime/local-store.js"
import { useInventoryStore } from "./inventory"
import { useCatalogStore } from "./catalog"
import { useAccountStore } from "./account"

const UID_KEY = "zzz-calculator.capture-uid.v1"
const PENDING_KEY = "zzz-calculator.pending-capture-import.v1"
type PendingImport = { id: string; ownerId: string }

function pendingImport(): PendingImport | null {
  try {
    const pending = JSON.parse(localStorage.getItem(PENDING_KEY) ?? "null")
    return typeof pending?.id === "string" && typeof pending.ownerId === "string" ? pending : null
  } catch { return null }
}

export function hasPendingCaptureImport(): boolean {
  return pendingImport() !== null
}

function matchesPending(task: PendingImport | null, pending = pendingImport()) {
  return Boolean(task && pending && task.id === pending.id && task.ownerId === pending.ownerId)
}

function clearPending(task: PendingImport | null) {
  if (matchesPending(task)) localStorage.removeItem(PENDING_KEY)
}

const TERMINAL = ["ready", "failed", "cancelled", "timed_out"]

export async function captureRequest(suffix = "", body?: any) {
  const response = await fetch(`/api/drive-capture${suffix}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "X-ZZZ-Local-Request": "1", ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(10_000),
  })
  const data = await response.json()
  if (!response.ok || !data.ok) throw new Error(data.error ?? "无法连接本机采集服务。")
  return data
}

function declarations(): Record<string, string> {
  try { return JSON.parse(localStorage.getItem(UID_KEY) ?? "{}") } catch { return {} }
}

export const useDriveCaptureStore = defineStore("drive-capture", {
  state: () => ({
    available: false, gameRunning: null as boolean | null, supportedClient: "国服正式 Windows PC · CNPRODWin3.3.0", loaded: false,
    task: null as any, busy: false, error: "", notice: "", draft: null as any, plan: null as any,
    statusRequest: 0, receiptKey: "", receiptRevision: -1, receiptStatus: "" as "" | "committed" | "undone",
    pendingForTask: false, autoAttempts: 0, retryAfter: 0,
    importedTaskId: "", summary: null as any, importMode: "merge" as "merge" | "overwrite",
  }),
  getters: {
    autoImportPending: state => state.pendingForTask && !state.receiptStatus && Number.isFinite(state.retryAfter),
    active: state => Boolean(state.task && (!TERMINAL.includes(state.task.phase) || state.task.processRunning)),
    ownerProblem: state => {
      if (!state.task) return ""
      const accounts = useAccountStore()
      if (!accounts.owners.some((owner: any) => owner.id === state.task.ownerId)) return "这份结果的目标账号已被删除，不能导入其他账号。请放弃本次结果，为当前账号重新采集。"
      return accounts.currentOwnerId === state.task.ownerId ? "" : "当前账号已切换，请切回采集目标账号后重新预览。"
    },
    imported: state => Boolean(state.task && state.importedTaskId === state.task.id),
  },
  actions: {
    declaredUid(ownerId: string) { return String(declarations()[ownerId] ?? "") },
    async uidMismatch(ownerId: string, value: string) {
      const uid = normalizeDeclaredUid(value)
      if (!uid) return ""
      const store = await loadUserDriveDiscStoreFresh()
      const enkaUid = String(store.enkaImportState?.byOwner?.[ownerId]?.binding?.uid ?? "")
      const previous = this.declaredUid(ownerId)
      if ((previous && previous !== uid) || (enkaUid && enkaUid !== uid)) {
        return `本次 UID 与该计算器账号已有记录不同（声明：${previous || "无"}；Enka 绑定：${enkaUid || "无"}）。请选对账号，或明确确认调整本次声明。`
      }
      return ""
    },
    async refresh() {
      if (this.busy) return false
      const request = ++this.statusRequest
      const pending = pendingImport()
      const response = await captureRequest()
      if (request !== this.statusRequest || this.busy) return false
      const task = response.task
      if (this.task?.id !== task?.id || this.task?.ownerId !== task?.ownerId) {
        this.invalidatePreview()
        this.summary = null
        this.receiptKey = ""
        this.receiptStatus = ""
        this.importedTaskId = ""
        this.autoAttempts = 0
        this.retryAfter = 0
        this.importMode = matchesPending(task) ? "overwrite" : "merge"
      }
      this.available = response.available
      this.gameRunning = typeof response.gameRunning === "boolean" ? response.gameRunning : null
      this.supportedClient = response.supportedClient
      this.task = response.task
      this.loaded = true
      if (response.error) this.notice = response.error
      if (response.available && !response.error && pending && (!matchesPending(task, pending)
        || ["failed", "cancelled", "timed_out"].includes(task?.phase))) clearPending(pending)
      const pendingForTask = matchesPending(task)
      if (this.pendingForTask !== pendingForTask) this.receiptKey = ""
      this.pendingForTask = pendingForTask
      if (task?.phase !== "ready") return true

      const key = JSON.stringify([task.ownerId, task.id])
      const revision = currentInventoryWriteRevision()
      if (this.receiptKey !== key || this.receiptRevision !== revision) {
        const receipt = getDriveCaptureReceipt(await loadUserDriveDiscStoreFresh(), task.ownerId, `drive-capture:${task.id}`)
        if (request !== this.statusRequest || this.busy) return false
        this.receiptKey = key
        this.receiptRevision = revision
        this.receiptStatus = receipt?.status ?? ""
        if (receipt) {
          this.summary = receipt.summary
          clearPending(task)
          this.pendingForTask = false
          if (receipt.status === "undone") this.notice = "本次入库已撤销。"
        }
      }
      this.importedTaskId = this.receiptStatus === "committed" ? task.id : ""
      return true
    },
    async refreshAndImport() {
      if (!await this.refresh()) return
      const task = this.task
      if (task?.phase !== "ready" || !this.autoImportPending || this.busy || Date.now() < this.retryAfter) return
      if (this.ownerProblem) {
        const accounts = useAccountStore()
        if (accounts.summary && !accounts.owners.some((owner: any) => owner.id === task.ownerId)) this.discardPendingImport()
        return
      }
      this.importMode = "overwrite"
      try {
        await this.preview()
        if (this.task?.id !== task.id || !matchesPending(task) || this.ownerProblem || !this.plan) return
        await this.confirm()
      } catch (error: any) {
        this.receiptKey = ""
        if (this.ownerProblem || !matchesPending(task)) return
        this.autoAttempts++
        const temporary = ["TimeoutError", "NetworkError", "AbortError"].includes(error.name)
          || /网络|超时|暂不可用|Failed to fetch|network error|timed out/i.test(error.message)
        this.retryAfter = temporary && this.autoAttempts <= 3 ? Date.now() + 2000 * 2 ** (this.autoAttempts - 1) : Infinity
        throw error
      }
    },
    discardPendingImport() {
      clearPending(this.task)
      this.pendingForTask = false
      this.invalidatePreview()
    },
    async start(ownerId: string, value: string, acknowledgeMismatch = false) {
      if (this.busy || this.active) return
      ++this.statusRequest
      this.busy = true
      this.error = ""
      try {
        const declaredUid = normalizeDeclaredUid(value)
        const mismatch = await this.uidMismatch(ownerId, declaredUid)
        if (mismatch && !acknowledgeMismatch) throw new Error(mismatch)
        const accounts = useAccountStore()
        if (accounts.currentOwnerId !== ownerId) await accounts.switchTo(ownerId)
        const store = await loadUserDriveDiscStoreFresh()
        assertCaptureOwner(store, ownerId)
        const owner = store.owners.find((entry: any) => entry.id === ownerId)
        const response = await captureRequest("", { ownerId, ownerLabel: owner.label, declaredUid })
        if (!response.task?.id || response.task.ownerId !== ownerId) throw new Error("新任务与所选账号不一致。")
        this.task = response.task
        this.receiptKey = ""
        this.receiptStatus = ""
        this.importedTaskId = ""
        this.autoAttempts = 0
        this.retryAfter = 0
        this.importMode = "overwrite"
        this.draft = null
        this.plan = null
        this.summary = null
        this.notice = ""
        try { localStorage.setItem(PENDING_KEY, JSON.stringify({ id: this.task.id, ownerId })) }
        catch { this.notice = "无法保存本次自动入库设置，结果就绪后可手动入库。" }
        this.pendingForTask = matchesPending(this.task)
        if (declaredUid) {
          try { localStorage.setItem(UID_KEY, JSON.stringify({ ...declarations(), [ownerId]: declaredUid })) }
          catch { this.notice = "本次 UID 已记录在采集任务中，但未能保存为下次默认值。" }
        }
      } catch (error: any) { this.error = error.message; throw error }
      finally { this.busy = false }
    },
    async cancel() {
      if (!this.task || this.busy) return
      const task = this.task
      ++this.statusRequest
      this.busy = true
      try {
        this.task = (await captureRequest(`/${task.id}/cancel`, {})).task
        if (["cancelled", "failed", "timed_out"].includes(this.task?.phase)) {
          clearPending(task)
          this.pendingForTask = false
        }
      } finally { this.busy = false }
    },
    async setImportMode(mode: "merge" | "overwrite") {
      if (this.busy || !["merge", "overwrite"].includes(mode) || this.importMode === mode) return
      this.discardPendingImport()
      this.importMode = mode
      this.error = ""
      if (this.task?.phase === "ready") await this.preview()
    },
    async preview() {
      if (this.busy || this.task?.phase !== "ready") return
      this.busy = true
      this.error = ""
      this.plan = null
      try {
        const task = { ...this.task }
        const overwrite = this.importMode === "overwrite"
        assertCaptureOwner(await loadUserDriveDiscStoreFresh(), task.ownerId)
        const response = await captureRequest(`/${task.id}/result`)
        if (response.task.id !== task.id || response.task.ownerId !== task.ownerId) throw new Error("结果与被冻结的采集目标不一致。")
        const catalog = useCatalogStore()
        if (!catalog.driveDiscSets.length) {
          await catalog.load()
          if (catalog.error) {
            const message = catalog.error
            catalog.invalidate()
            throw new Error(`套装目录暂不可用：${message}`)
          }
        }
        validateCaptureExport(response.payload, { driveDiscSets: catalog.driveDiscSets, expectedCount: task.discCount })
        const inventory = useInventoryStore()
        const draft = inventory.createImportDraft(response.payload, overwrite, `drive-capture:${task.id}`, null, task.ownerId)
        Object.assign(draft.options, { captureImport: true, captureOverwrite: overwrite,
          ...(response.task.resultDigest ? { captureDigest: response.task.resultDigest } : {}),
          ...(task.startedAt ? { captureStartedAt: task.startedAt } : {}),
        })
        const plan = await inventory.createFrozenImportPlan(draft)
        assertCaptureOwner(await loadUserDriveDiscStoreFresh(), task.ownerId)
        if (this.task?.id !== task.id) throw new Error("采集任务已改变，请重新预览。")
        this.draft = draft
        this.plan = plan
      } catch (error: any) { this.error = error.message; throw error }
      finally { this.busy = false }
    },
    async resolve(resolution: any) {
      if (this.busy || !this.draft || this.importMode === "overwrite") return
      this.busy = true
      try {
        assertCaptureOwner(await loadUserDriveDiscStoreFresh(), this.task.ownerId)
        const draft = { ...this.draft, resolutions: { ...this.draft.resolutions, [resolution.key]: resolution.action === "update"
          ? { action: "update", existingId: resolution.existingId } : { action: "add" } } }
        const plan = await useInventoryStore().createFrozenImportPlan(draft)
        assertCaptureOwner(await loadUserDriveDiscStoreFresh(), this.task.ownerId)
        this.draft = draft
        this.plan = plan
      } finally { this.busy = false }
    },
    async confirm() {
      if (this.busy || !this.plan) return
      this.busy = true
      this.error = ""
      let committed = false
      try {
        assertCaptureOwner(await loadUserDriveDiscStoreFresh(), this.task.ownerId)
        if (Boolean(this.plan.preview?.captureOverwrite) !== (this.importMode === "overwrite")) {
          throw new Error("入库方式已变化，请重新预览。")
        }
        if (this.plan.ownerId !== this.task.ownerId || this.plan.hasUnresolvedConflicts) throw new Error("请先完成目标账号的差异预览和冲突确认。")
        this.summary = await useInventoryStore().commitFrozenImport(this.plan)
        committed = true
        const task = this.task
        const revision = currentInventoryWriteRevision()
        const receipt = getDriveCaptureReceipt(await loadUserDriveDiscStoreFresh(), task.ownerId, `drive-capture:${task.id}`)
        if (!receipt) throw new Error("未能回读本次入库记录。")
        this.receiptKey = JSON.stringify([task.ownerId, task.id])
        this.receiptRevision = revision
        this.receiptStatus = receipt.status
        this.importedTaskId = receipt.status === "committed" ? task.id : ""
        this.summary = receipt.summary
        if (receipt.status === "undone") this.notice = "本次入库已撤销。"
        clearPending(task)
        this.pendingForTask = false
        this.plan = null
        this.draft = null
        await useAccountStore().load().catch(() => { this.notice = "库存已保存并回读成功，但账号摘要刷新失败，请刷新页面。" })
      } catch (error: any) {
        this.error = `${committed ? "库存已提交，但回读未完成，请刷新确认" : "库存提交失败"}：${error.message}`
        this.plan = null
        const failure = new Error(this.error)
        failure.name = error.name ?? failure.name
        throw failure
      }
      finally { this.busy = false }
    },
    invalidatePreview() { this.plan = null; this.draft = null },
  },
})
