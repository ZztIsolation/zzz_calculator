<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue"
import { NAlert, NButton, useMessage } from "naive-ui"
import ConfirmDialog from "./ConfirmDialog.vue"
import { refreshCommittedImport } from "@/utils/importRefresh"
import { useInventoryStore } from "@/stores/inventory"
import { useAccountStore } from "@/stores/account"
import { useCatalogStore } from "@/stores/catalog"
import { useBuildStore } from "@/stores/build"
import { commitDriveDiscImportPlan, previewLastDriveDiscImportUndo } from "@runtime/drive-disc-import-transaction"
import { broadcastAppDataSync } from "@runtime/cross-tab-sync"

const props = withDefaults(defineProps<{
  label?: string
  onlyKinds?: string[]
  describeSource?: boolean
}>(), {
  describeSource: false,
})

const emit = defineEmits<{
  (e: "undone"): void
  (e: "refreshPending", pending: boolean): void
}>()

const inventory = useInventoryStore()
const accounts = useAccountStore()
const catalogStore = useCatalogStore()
const buildStore = useBuildStore()
const message = useMessage()
const busy = ref(false)
const refreshOwner = ref("")
watch(refreshOwner, value => emit("refreshPending", !!value), { flush: "sync" })
const error = ref("")
const plan = ref<any>(null)
const previewedOwnerId = ref("")
const previewedJournalId = ref("")

const committedJournal = computed(() => inventory.store?.driveDiscImportState?.byOwner?.[accounts.currentOwnerId ?? ""]?.undoJournal)
const available = computed(() => {
  if (committedJournal.value?.status !== "committed") return false
  if (props.onlyKinds?.length) return props.onlyKinds.includes(String(committedJournal.value?.kind ?? ""))
  return true
})

function journalIdentity(journal: any): string {
  return String(journal?.transactionId ?? journal?.id ?? "").trim()
}

const resolvedLabel = computed(() => {
  const custom = String(props.label ?? "").trim()
  if (custom) return custom
  if (!props.describeSource || !available.value) return "撤销上次导入"
  const kind = String(committedJournal.value?.kind ?? "").trim()
  const sourceKind = String(committedJournal.value?.metadata?.source?.kind ?? "").trim()
  if (kind === "packet-capture" || (kind === "account-snapshot" && sourceKind === "packet-capture")) {
    return "撤销上次抓包导入"
  }
  if (kind === "account-snapshot") {
    return "撤销上次账号文件导入"
  }
  if (kind === "ocr-scan" || kind === "scan" || kind === "scanner") {
    return "撤销上次扫描导入"
  }
  return "撤销上次驱动盘导入"
})

const undoWarning = computed(() => plan.value?.enkaUndoInvalidation
  ? "本次撤销不会恢复之前被该导入失效的展柜撤销记录。"
  : "")

let generation = 0
onBeforeUnmount(() => { generation += 1 })
watch(() => accounts.currentOwnerId, () => {
  generation += 1
  refreshOwner.value = ""
  if (!busy.value) {
    plan.value = null
    previewedOwnerId.value = ""
    previewedJournalId.value = ""
    error.value = ""
  }
}, { flush: "sync" })

async function preview() {
  if (busy.value || !available.value) return
  const targetOwnerId = String(accounts.currentOwnerId ?? "").trim()
  if (!targetOwnerId) return
  const attempt = generation
  const targetJournalId = journalIdentity(committedJournal.value)
  busy.value = true
  error.value = ""
  try {
    const nextPlan = await previewLastDriveDiscImportUndo(targetOwnerId)
    if (attempt !== generation) return
    if (String(accounts.currentOwnerId ?? "").trim() !== targetOwnerId) {
      error.value = "当前账号已切换，请重新打开撤销预览。"
      return
    }
    plan.value = nextPlan
    previewedOwnerId.value = targetOwnerId
    previewedJournalId.value = targetJournalId
  } catch (failure) {
    if (attempt === generation) error.value = String((failure as Error).message)
  } finally {
    busy.value = false
  }
}

async function confirm() {
  if (busy.value || !plan.value) return
  const currentOwnerId = String(accounts.currentOwnerId ?? "").trim()
  const planOwnerId = String(plan.value?.ownerId ?? "").trim()
  if (!currentOwnerId || (planOwnerId && currentOwnerId !== planOwnerId) || (previewedOwnerId.value && currentOwnerId !== previewedOwnerId.value)) {
    plan.value = null
    previewedOwnerId.value = ""
    previewedJournalId.value = ""
    error.value = "当前账号已切换，请重新打开撤销预览。"
    return
  }
  const currentJournal = committedJournal.value
  const currentJournalId = journalIdentity(currentJournal)
  if (
    currentJournal?.status !== "committed"
    || (previewedJournalId.value && currentJournalId && currentJournalId !== previewedJournalId.value)
  ) {
    plan.value = null
    previewedOwnerId.value = ""
    previewedJournalId.value = ""
    error.value = "可撤销的导入记录已变化，请重新确认后再撤销。"
    return
  }
  busy.value = true
  error.value = ""
  const started = generation
  const undoneOwnerId = String(plan.value?.ownerId ?? currentOwnerId).trim()
  try {
    await commitDriveDiscImportPlan(plan.value)
  } catch (failure) {
    if (started === generation) error.value = String((failure as Error).message)
    else plan.value = null
    busy.value = false
    return
  }
  broadcastAppDataSync("import-committed", { ownerId: undoneOwnerId || undefined })
  plan.value = null
  previewedOwnerId.value = ""
  previewedJournalId.value = ""
  if (started !== generation) { busy.value = false; return }
  refreshOwner.value = undoneOwnerId
  await performReloadUndo(undoneOwnerId, false)
}

async function retryReloadUndo() {
  if (busy.value || !refreshOwner.value) return
  await performReloadUndo(refreshOwner.value, true)
}

async function performReloadUndo(owner: string, isRetry: boolean) {
  const attempt = generation
  busy.value = true
  try {
    const result = await refreshCommittedImport(owner, inventory, accounts, catalogStore, () => {
      buildStore.initialize(catalogStore.catalog, catalogStore.meta, { preserveSavedSelection: true, resumePending: true, ownerId: owner })
    }, () => attempt === generation)
    if (attempt !== generation) return
    refreshOwner.value = result === "failed" ? owner : ""
    if (result === "loaded") {
      message.success(isRetry ? "页面已重新加载。" : "已撤销上一次成功导入")
      emit("undone")
    } else if (result === "failed") {
      message.warning(isRetry ? "已撤销上次导入，但页面刷新仍失败，请稍后重试。" : "已撤销导入，但页面刷新失败。")
    }
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <span v-if="refreshOwner" class="undo-refresh-pending" role="status" data-testid="undo-refresh-pending">
    <span class="undo-refresh-pending-text">已撤销上次导入，页面刷新失败。</span>
    <NButton size="small" secondary :loading="busy" data-testid="undo-retry-refresh-btn" @click="retryReloadUndo">重新加载</NButton>
  </span>
  <NButton v-else :disabled="!available || busy" :loading="busy" @click="preview">{{ resolvedLabel }}</NButton>
  <NAlert v-if="error && !plan" type="error">{{ error }}</NAlert>
  <ConfirmDialog :show="Boolean(plan)" title="撤销上一次成功导入" :busy="busy" :error="error" :warning="undoWarning" danger
    :message="`将恢复本次导入前的 ${plan?.affected?.driveDiscIds?.length ?? 0} 张相关驱动盘、${plan?.affected?.loadoutIds?.length ?? 0} 个相关套装及配置。只可撤销最近一次导入（含抓包、扫描、JSON 或快照）；相关数据变化时会停止。`"
    confirm-text="确认撤销" @confirm="confirm" @update:show="value => { if (!value && !busy) { plan = null; previewedOwnerId = ''; previewedJournalId = '' } }" />
</template>

<style scoped>
.undo-refresh-pending {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: var(--app-text-secondary);
}
</style>
