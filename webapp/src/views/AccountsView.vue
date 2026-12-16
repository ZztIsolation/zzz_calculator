<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from "vue"
import { getActivePinia } from "pinia"
import { NAlert, NButton, NInput, NModal } from "naive-ui"
import { ArrowRight, Check, Database, Download, FileDown, Pencil, Plus, Trash2 } from "lucide-vue-next"
import { useRouter } from "vue-router"
import ConfirmDialog from "@/components/ConfirmDialog.vue"
import { useAccountStore } from "@/stores/account"
import { useCatalogStore } from "@/stores/catalog"
import { useInventoryStore } from "@/stores/inventory"
import { usePacketCaptureStore } from "@/stores/packet-capture"
import { exportCurrentAccountSnapshot } from "@runtime/account-snapshot-import-transaction"

const accountStore = useAccountStore()
const router = useRouter()

const catalogStore = computed(() => (getActivePinia() ? useCatalogStore() : null))
const inventoryStore = computed(() => (getActivePinia() ? useInventoryStore() : null))
const packetCaptureStore = computed(() => (getActivePinia() ? usePacketCaptureStore() : null))

const showEditor = ref(false)
const editingId = ref("")
const labelDraft = ref("")
const editorInputRef = ref<any>(null)

const deleteId = ref("")
const deleteSnapshot = ref<any>(null)
const preparingDeleteId = ref("")
const switchingOwnerId = ref("")
const exportingOwnerId = ref("")
const pageFeedback = ref("")
const pageError = ref("")

const deleteTarget = computed(() => (
  deleteSnapshot.value
  ?? accountStore.owners.find((owner: any) => owner.id === deleteId.value)
  ?? null
))

const accountUnavailable = computed(() => accountStore.loadState !== "ready" || Boolean(accountStore.operation))

const switchLockedByTask = computed(() => {
  const inventory = inventoryStore.value
  const ocrBusy = Boolean(
    inventory?.scanIsActive
    || inventory?.scanPreparing
    || inventory?.scanStatus === "review"
    || inventory?.importApplying,
  )
  const capture = packetCaptureStore.value
  const captureStatus = String(capture?.status ?? "")
  const captureBusy = Boolean(
    capture?.isActive
    || ["ensuring", "starting", "waiting_login", "capturing", "live", "preview", "importing"].includes(captureStatus),
  )
  return ocrBusy || captureBusy
})

function formatSyncTime(raw: unknown): string {
  const text = String(raw ?? "").trim()
  if (!text) return ""
  const parsed = new Date(text)
  if (Number.isNaN(parsed.getTime())) return ""
  const month = String(parsed.getMonth() + 1).padStart(2, "0")
  const day = String(parsed.getDate()).padStart(2, "0")
  const hours = String(parsed.getHours()).padStart(2, "0")
  const minutes = String(parsed.getMinutes()).padStart(2, "0")
  return `${month}-${day} ${hours}:${minutes}`
}

function focusEditorInput() {
  const target = editorInputRef.value
  if (!target) return
  if (typeof target.focus === "function") target.focus()
  if (typeof target.select === "function") target.select()
  const input = target.$el?.querySelector?.("input") as HTMLInputElement | null
  if (input) {
    input.focus()
    input.select()
  }
}

async function retryAccountLoad() {
  try {
    if (typeof accountStore.load === "function") {
      await accountStore.load()
    } else if (typeof accountStore.ensureLoaded === "function") {
      await accountStore.ensureLoaded({ force: true })
    }
  } catch {
    // The shared store exposes the error to this view.
  }
}

function createAccount() {
  accountStore.operationError = ""
  pageError.value = ""
  pageFeedback.value = ""
  editingId.value = ""
  labelDraft.value = "新账号"
  showEditor.value = true
  void nextTick(() => focusEditorInput())
}

function renameAccount(owner: any) {
  if (accountUnavailable.value) return
  accountStore.operationError = ""
  pageError.value = ""
  pageFeedback.value = ""
  editingId.value = owner.id
  labelDraft.value = owner.label || owner.name || "账号"
  showEditor.value = true
  void nextTick(() => focusEditorInput())
}

async function saveEditor() {
  if (accountStore.operation) return
  const label = labelDraft.value.trim() || "新账号"
  try {
    if (editingId.value) {
      await accountStore.rename(editingId.value, label)
    } else {
      await accountStore.create(label)
    }
    showEditor.value = false
  } catch { /* Keep the draft and expose the shared operation error. */ }
}

async function requestDelete(id: string) {
  if (accountStore.operation || preparingDeleteId.value) return
  accountStore.operationError = ""
  pageError.value = ""
  pageFeedback.value = ""
  preparingDeleteId.value = id
  try {
    let latestOwner: any = null
    if (typeof accountStore.readFreshSummaryReadOnly === "function") {
      try {
        const fresh = await accountStore.readFreshSummaryReadOnly()
        latestOwner = fresh?.owners?.find((owner: any) => owner.id === id) ?? null
      } catch {
        latestOwner = null
      }
    }
    deleteSnapshot.value = latestOwner ?? accountStore.owners.find((owner: any) => owner.id === id) ?? null
    deleteId.value = id
  } finally {
    preparingDeleteId.value = ""
  }
}

function closeDeleteDialog(visible: boolean) {
  if (!visible && !accountStore.operation) {
    deleteId.value = ""
    deleteSnapshot.value = null
  }
}

async function confirmDelete() {
  if (accountStore.operation) return
  try {
    await accountStore.remove(deleteId.value)
    deleteId.value = ""
    deleteSnapshot.value = null
  } catch { /* Keep the confirmation open on failure. */ }
}

async function switchAccount(id: string) {
  if (accountStore.operation || switchLockedByTask.value) return
  pageError.value = ""
  pageFeedback.value = ""
  switchingOwnerId.value = id
  try {
    let build: any = null
    if (getActivePinia()) {
      const [{ useBuildStore }, { useOptimizerStore }] = await Promise.all([
        import("@/stores/build"),
        import("@/stores/optimizer"),
      ])
      const optimizer = useOptimizerStore()
      if (optimizer?.isBusy) {
        optimizer.cancel()
      }
      build = useBuildStore()
    }
    await accountStore.switchTo(id, {
      beforeSwitch: async () => {
        await build?.prepareForAccountSwitch()
      },
      onSwitchFailed: () => build?.resumeAfterFailedAccountSwitch(),
    })
  } catch {
    // Render the shared error from accountStore.operationError.
  } finally {
    switchingOwnerId.value = ""
  }
}

async function exportAccount(owner: any) {
  if (accountUnavailable.value || exportingOwnerId.value) return
  pageError.value = ""
  pageFeedback.value = ""
  exportingOwnerId.value = owner.id
  let objectUrl = ""
  try {
    const activeCatalogStore = catalogStore.value
    if (activeCatalogStore && !activeCatalogStore.catalog && typeof activeCatalogStore.load === "function") {
      await activeCatalogStore.load()
    }
    const catalog = activeCatalogStore?.catalog ?? null
    if (!catalog) {
      pageError.value = activeCatalogStore?.error || "目录数据加载失败，请刷新页面后重试导出。"
      return
    }
    const exported = await exportCurrentAccountSnapshot({
      catalog,
      ownerId: owner.id,
    })
    const blob = new Blob([exported.text], { type: exported.mimeType })
    objectUrl = URL.createObjectURL(blob)
    const anchor = document.createElement("a")
    anchor.href = objectUrl
    anchor.download = exported.fileName
    anchor.style.display = "none"
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    const discCount = exported.payload?.driveDiscs?.length ?? owner.driveDiscCount ?? 0
    const agentCount = exported.payload?.agents?.length ?? owner.syncedAgentCount ?? 0
    pageFeedback.value = `已导出「${owner.label}」的账号文件（${discCount} 张驱动盘，${agentCount} 个角色）。`
  } catch (error) {
    pageError.value = error instanceof Error ? error.message : String(error)
  } finally {
    if (objectUrl) URL.revokeObjectURL(objectUrl)
    exportingOwnerId.value = ""
  }
}

function goDiscs() {
  void router?.push?.("/discs")
}

function goImport() {
  void router?.push?.("/import")
}

function deleteConfirmMessage() {
  const target = deleteTarget.value
  const discs = target?.driveDiscCount ?? 0
  const loadouts = target?.loadoutCount ?? 0
  const agents = target?.syncedAgentCount ?? target?.importCount ?? 0
  return `将删除「${target?.label || ""}」下的 ${discs} 张驱动盘、${loadouts} 个套装预设与 ${agents} 个已同步角色。`
}

onMounted(() => {
  const refresh = typeof accountStore.load === "function"
    ? accountStore.load()
    : accountStore.ensureLoaded?.()
  void Promise.resolve(refresh).catch(() => {})
})
</script>

<template>
  <div class="accounts-view">
    <header class="accounts-header">
      <div class="accounts-header__copy">
        <h1 class="accounts-title">账号管理</h1>
        <p class="accounts-subtitle">所有账号的驱动盘、配装预设与角色配置在本地独立隔离保存</p>
      </div>
      <NButton type="primary" :disabled="accountUnavailable" data-testid="create-account-btn" @click="createAccount">
        <template #icon><Plus :size="16" /></template>
        新建账号
      </NButton>
    </header>

    <NAlert v-if="accountStore.operationError" type="error" title="账号操作失败">{{ accountStore.operationError }}</NAlert>
    <NAlert v-if="pageError" type="error" title="导出失败">{{ pageError }}</NAlert>
    <NAlert v-if="pageFeedback" type="success" :show-icon="false">{{ pageFeedback }}</NAlert>
    <NAlert v-if="switchLockedByTask" type="warning" :show-icon="false">
      扫描或抓包进行中，当前暂不可切换账号。
    </NAlert>

    <NAlert v-if="accountStore.loadState === 'error'" type="error" title="账号信息加载失败">
      {{ accountStore.error }}
      <NButton secondary size="small" @click="retryAccountLoad">重试</NButton>
    </NAlert>

    <div v-else-if="accountStore.loadState === 'loading' || accountStore.loadState === 'idle'" class="empty-state">
      正在加载账号…
    </div>

    <div v-else-if="accountStore.owners.length" class="entity-grid account-grid">
      <article
        v-for="owner in accountStore.owners"
        :key="owner.id"
        class="panel account-card"
        :class="{ 'is-current': owner.id === accountStore.currentOwnerId }"
        :data-testid="`account-card-${owner.id}`"
      >
        <div class="account-card-head">
          <div class="account-card-identity">
            <h2 class="account-card-title" :title="owner.label">{{ owner.label }}</h2>
            <button
              type="button"
              class="account-rename-btn"
              :aria-label="`重命名账号 ${owner.label}`"
              title="重命名"
              :disabled="accountUnavailable"
              @click="renameAccount(owner)"
            >
              <Pencil :size="14" aria-hidden="true" />
            </button>
          </div>
          <span v-if="owner.id === accountStore.currentOwnerId" class="account-status-pill is-current">
            当前使用中
          </span>
          <span v-else-if="formatSyncTime(owner.lastSyncedAt)" class="account-sync-time num">
            最近同步 {{ formatSyncTime(owner.lastSyncedAt) }}
          </span>
        </div>

        <dl class="metric-grid account-metrics">
          <div class="metric">
            <dt>驱动盘</dt>
            <dd class="num">{{ owner.driveDiscCount ?? 0 }}</dd>
          </div>
          <div class="metric">
            <dt>套装预设</dt>
            <dd class="num">{{ owner.loadoutCount ?? 0 }}</dd>
          </div>
          <div class="metric">
            <dt>已同步角色</dt>
            <dd class="num">{{ owner.syncedAgentCount ?? owner.importCount ?? 0 }}</dd>
          </div>
          <div class="metric">
            <dt>游戏 UID</dt>
            <dd class="num account-uid-value">
              <span>{{ owner.gameUid || owner.enkaUid || "未绑定" }}</span>
              <span
                v-if="owner.gameUidSource === 'enka' || owner.gameUidSource === 'snapshot'"
                class="uid-source-pill"
              >
                {{ owner.gameUidSource === "enka" ? "展柜" : "文件" }}
              </span>
            </dd>
          </div>
        </dl>

        <div class="account-card-footer">
          <div class="account-card-primary-actions">
            <template v-if="owner.id === accountStore.currentOwnerId">
              <NButton
                v-if="(owner.driveDiscCount ?? 0) === 0"
                type="primary"
                secondary
                data-testid="account-action-discs"
                @click="goDiscs"
              >
                <template #icon><Database :size="15" /></template>
                前往驱动盘仓库
                <ArrowRight :size="14" aria-hidden="true" style="margin-left: 4px" />
              </NButton>
              <NButton
                v-else
                type="primary"
                secondary
                data-testid="account-action-import"
                @click="goImport"
              >
                <template #icon><Download :size="15" /></template>
                前往展柜同步
                <ArrowRight :size="14" aria-hidden="true" style="margin-left: 4px" />
              </NButton>
            </template>
            <template v-else>
              <NButton
                type="primary"
                secondary
                :loading="switchingOwnerId === owner.id"
                :disabled="accountUnavailable || switchLockedByTask"
                data-testid="account-action-switch"
                @click="switchAccount(owner.id)"
              >
                <template #icon><Check :size="15" /></template>
                切换
              </NButton>
            </template>

            <NButton
              :loading="exportingOwnerId === owner.id"
              :disabled="accountUnavailable || Boolean(exportingOwnerId)"
              data-testid="account-action-export"
              @click="exportAccount(owner)"
            >
              <template #icon><FileDown :size="15" /></template>
              导出账号文件
            </NButton>
          </div>

          <div class="account-card-danger">
            <NButton
              v-if="owner.id !== accountStore.currentOwnerId && accountStore.owners.length > 1"
              type="error"
              quaternary
              :loading="preparingDeleteId === owner.id"
              :disabled="accountUnavailable || Boolean(preparingDeleteId)"
              data-testid="account-action-delete"
              @click="requestDelete(owner.id)"
            >
              <template #icon><Trash2 :size="15" /></template>
              删除
            </NButton>
            <span
              v-else
              class="account-delete-hint"
              tabindex="0"
              data-testid="account-delete-hint"
            >
              {{ accountStore.owners.length <= 1 ? "至少保留一个账号" : "当前使用中" }}
            </span>
          </div>
        </div>
      </article>
    </div>

    <div v-else class="empty-state">暂无账号</div>
  </div>

  <NModal
    v-model:show="showEditor"
    preset="card"
    class="calculation-modal"
    style="width: min(460px, calc(100vw - 24px)); max-width: 460px"
    :closable="!accountStore.operation"
    :mask-closable="!accountStore.operation"
    :close-on-esc="!accountStore.operation"
    :title="editingId ? '重命名账号' : '新建账号'"
  >
    <div class="section-band calculation-modal-body">
      <NAlert v-if="accountStore.operationError" type="error">{{ accountStore.operationError }}</NAlert>
      <NInput
        ref="editorInputRef"
        v-model:value="labelDraft"
        :disabled="Boolean(accountStore.operation)"
        placeholder="账号名称"
        @keyup.enter="saveEditor"
      />
    </div>
    <template #footer>
      <div class="drawer-footer calculation-modal-footer">
        <NButton :disabled="Boolean(accountStore.operation)" @click="showEditor = false">取消</NButton>
        <NButton type="primary" :loading="Boolean(accountStore.operation)" @click="saveEditor">保存</NButton>
      </div>
    </template>
  </NModal>

  <ConfirmDialog
    :show="Boolean(deleteId)"
    danger
    title="删除账号"
    :message="deleteConfirmMessage()"
    confirm-text="删除账号"
    :busy="accountStore.operation === 'remove'"
    :error="accountStore.operationError"
    @update:show="closeDeleteDialog"
    @confirm="confirmDelete"
  />
</template>

<style scoped>
.accounts-view {
  display: grid;
  gap: 16px;
  max-width: 1020px;
  margin: 0 auto;
}

.accounts-header {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px 20px;
  padding: 6px 2px 2px;
}

.accounts-header__copy {
  min-width: 0;
  flex: 1 1 320px;
}

.accounts-title {
  margin: 0;
  font-size: 22px;
  font-weight: 800;
  line-height: 1.25;
  letter-spacing: -0.02em;
  color: var(--app-text);
}

.accounts-subtitle {
  margin: 5px 0 0;
  color: var(--app-muted);
  font-size: 13.5px;
  line-height: 1.5;
}

.account-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 420px), 1fr));
  gap: 14px;
}

.account-card {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 16px 18px;
}

.account-card.is-current {
  border-color: var(--app-accent-surface-border);
  background: var(--app-accent-surface);
  box-shadow: var(--app-shadow-sm);
}

.account-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-width: 0;
}

.account-card-identity {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  flex: 1 1 auto;
}

.account-card-title {
  margin: 0;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 17px;
  font-weight: 750;
  color: var(--app-text);
}

.account-rename-btn {
  display: inline-grid;
  flex: 0 0 26px;
  place-items: center;
  width: 26px;
  height: 26px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--app-muted);
  cursor: pointer;
  transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease;
}

.account-rename-btn:hover:not(:disabled) {
  border-color: var(--app-border);
  background: var(--app-panel-muted);
  color: var(--app-text);
}

.account-rename-btn:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 1px;
}

.account-rename-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.account-status-pill {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  height: 24px;
  padding: 0 10px;
  border: 1px solid var(--app-accent-surface-border);
  border-radius: 999px;
  background: var(--app-panel);
  color: var(--app-blue-strong);
  font-size: 12px;
  font-weight: 650;
  white-space: nowrap;
}

.account-sync-time {
  flex: 0 0 auto;
  color: var(--app-muted);
  font-size: 12px;
  white-space: nowrap;
}

.account-metrics {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.account-card.is-current .metric {
  background: var(--app-panel);
}

.account-uid-value {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.uid-source-pill {
  display: inline-flex;
  align-items: center;
  height: 18px;
  padding: 0 6px;
  border: 1px solid var(--app-border);
  border-radius: 999px;
  background: var(--app-panel);
  color: var(--app-muted);
  font-size: 11px;
  font-weight: 600;
  line-height: 1;
}

.account-card-footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px 12px;
  margin-top: auto;
  padding-top: 12px;
  border-top: 1px solid var(--app-border);
}

.account-card-primary-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.account-card-danger {
  display: flex;
  align-items: center;
  margin-left: auto;
}

.account-delete-hint {
  color: var(--app-muted);
  font-size: 12px;
  padding: 2px 4px;
  border-radius: 4px;
}

.account-delete-hint:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 1px;
}

@media (max-width: 600px) {
  .account-card {
    padding: 14px;
  }

  .account-card-footer {
    align-items: stretch;
  }

  .account-card-danger {
    margin-left: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .account-rename-btn {
    transition: none;
  }
}
</style>
