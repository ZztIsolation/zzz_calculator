<script setup lang="ts">
import { computed, ref } from "vue"
import { NAlert, NButton, useMessage } from "naive-ui"
import ConfirmDialog from "./ConfirmDialog.vue"
import { useInventoryStore } from "@/stores/inventory"
import { useAccountStore } from "@/stores/account"
import { useCatalogStore } from "@/stores/catalog"
import { useBuildStore } from "@/stores/build"
import { commitDriveDiscImportPlan, previewLastDriveDiscImportUndo } from "@runtime/drive-disc-import-transaction"
const props = withDefaults(defineProps<{
  label?: string
  onlyKinds?: string[]
}>(), {
  label: "撤销上次导入",
})
const inventory = useInventoryStore()
const accounts = useAccountStore()
const catalogStore = useCatalogStore()
const buildStore = useBuildStore()
const message = useMessage()
const busy = ref(false)
const error = ref("")
const plan = ref<any>(null)
const committedJournal = computed(() => inventory.store?.driveDiscImportState?.byOwner?.[accounts.currentOwnerId ?? ""]?.undoJournal)
const available = computed(() => {
  if (committedJournal.value?.status !== "committed") return false
  if (props.onlyKinds?.length) return props.onlyKinds.includes(String(committedJournal.value?.kind ?? ""))
  return true
})
const undoWarning = computed(() => plan.value?.enkaUndoInvalidation
  ? "本次撤销不会恢复之前被该导入失效的展柜撤销记录。"
  : "")
async function preview() {
  if (busy.value) return
  busy.value = true
  error.value = ""
  try { plan.value = await previewLastDriveDiscImportUndo(accounts.currentOwnerId!) }
  catch (failure) { error.value = String((failure as Error).message) }
  finally { busy.value = false }
}
async function confirm() {
  if (busy.value || !plan.value) return
  busy.value = true
  error.value = ""
  try {
    await commitDriveDiscImportPlan(plan.value)
  } catch (failure) {
    error.value = String((failure as Error).message)
    busy.value = false
    return
  }
  plan.value = null
  message.success("已撤销上一次成功导入")
  // 撤销已经落盘；刷新失败只影响本次会话展示，不能反过来误报撤销失败。
  try {
    await Promise.all([inventory.load(), accounts.load()])
    if (catalogStore.catalog && catalogStore.meta) {
      buildStore.initialize(catalogStore.catalog, catalogStore.meta, { preserveSavedSelection: true })
    }
  } catch {
    // 页面数据由后续显式刷新恢复。
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <NButton :disabled="!available || busy" :loading="busy" @click="preview">{{ props.label }}</NButton>
  <NAlert v-if="error && !plan" type="error">{{ error }}</NAlert>
  <ConfirmDialog :show="Boolean(plan)" title="撤销上一次成功导入" :busy="busy" :error="error" :warning="undoWarning" danger
    :message="`将恢复本次导入前的 ${plan?.affected?.driveDiscIds?.length ?? 0} 张相关驱动盘、${plan?.affected?.loadoutIds?.length ?? 0} 个相关套装及配置。只可撤销最近一次导入（含抓包、扫描、JSON 或快照）；相关数据变化时会停止。`"
    confirm-text="确认撤销" @confirm="confirm" @update:show="value => { if (!value && !busy) plan = null }" />
</template>
