<script setup lang="ts">
import { computed, inject, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch } from "vue"
import { routeLocationKey, routerKey } from "vue-router"
import { NAlert, NButton, NDrawer, NDrawerContent, useMessage } from "naive-ui"
import { Download, Plus, Radar, Upload } from "lucide-vue-next"
import ConfirmDialog from "@/components/ConfirmDialog.vue"
import DriveDiscImportUndo from "@/components/DriveDiscImportUndo.vue"
import type { GameImportTab } from "@/components/GameImportModal.vue"
import OcrScannerPanel from "@/components/OcrScannerPanel.vue"
import DiscBatchImportModal from "@/components/discs/DiscBatchImportModal.vue"
import DiscEditorModal from "@/components/discs/DiscEditorModal.vue"
import DiscInventoryPanel from "@/components/discs/DiscInventoryPanel.vue"
import DiscLoadoutPresetsPanel from "@/components/discs/DiscLoadoutPresetsPanel.vue"
import DiscRestrictionModals from "@/components/discs/DiscRestrictionModals.vue"
import { createRenderAgentOptionLabel, createRenderSetOptionLabel, resolveAgentDisplayName } from "@/components/discs/discsHelpers"
import LoadoutPresetEditorModal from "@/components/discs/LoadoutPresetEditorModal.vue"
import { useDiscInventory } from "@/components/discs/useDiscInventory"
import { useDiscLoadoutPresets } from "@/components/discs/useDiscLoadoutPresets"
import WorkbenchSegmentedControl from "@/components/workbench/WorkbenchSegmentedControl.vue"
import { useAccountStore } from "@/stores/account"
import { useAppConfigStore } from "@/stores/app-config"
import { useCatalogStore } from "@/stores/catalog"
import { useInventoryStore } from "@/stores/inventory"
import { usePacketCaptureStore } from "@/stores/packet-capture"
import { sharedExternalSyncConflict } from "@runtime/cross-tab-sync"
import { isAccountSwitchInFlight, readExplicitCurrentAccountId } from "@runtime/selection-storage.js"

defineOptions({ name: "DiscsView" })

const catalogStore = useCatalogStore()
const appConfigStore = useAppConfigStore()
const inventoryStore = useInventoryStore()
const accountStore = useAccountStore()
const packetCaptureStore = usePacketCaptureStore()
const route = inject(routeLocationKey, null)
const router = inject(routerKey, null)
const message = useMessage()

const pageActive = ref(true)
const showScan = ref(false)
const activeSection = ref<"inventory" | "presets">(route?.query?.tab === "presets" ? "presets" : "inventory")
watch(() => route?.query?.tab, tab => {
  if (tab === "presets") activeSection.value = "presets"
  else if (tab === "inventory") activeSection.value = "inventory"
})

const sectionOptions = computed(() => [
  { label: `库存（${inventoryStore.driveDiscs.length}）`, value: "inventory" },
  { label: `套装预设（${inventoryStore.loadouts.length}）`, value: "presets" },
])

const reservationUiEnabled = computed(() => appConfigStore.driveDiscReservationsUiEnabled)
const exclusionUiEnabled = computed(() => reservationUiEnabled.value && appConfigStore.driveDiscExclusionsUiEnabled)
const packetCaptureUiEnabled = computed(() => appConfigStore.packetCaptureUiEnabled)
const gameImportBadgeText = computed(() => {
  if (packetCaptureStore.helperUpdating) return `更新 ${packetCaptureStore.helperUpdatePercent}%`
  if (packetCaptureStore.backgroundBadgeText) return packetCaptureStore.backgroundBadgeText
  if (inventoryStore.scanStatus === "review") return "待确认导入"
  if (inventoryStore.scanIsActive) {
    const scanned = Number(inventoryStore.scanProgress?.scanned ?? inventoryStore.scanProgress?.count ?? 0)
    return scanned > 0 ? `已扫 ${scanned} 张` : "扫描中"
  }
  return ""
})

const renderSetOptionLabel = createRenderSetOptionLabel(() => catalogStore.driveDiscSets)
const renderAgentOptionLabel = createRenderAgentOptionLabel(() => catalogStore.knownAgents)

const inv = useDiscInventory({ reservationUiEnabled, exclusionUiEnabled, message })
const presets = useDiscLoadoutPresets({ message })

const deleting = ref(false)
const deleteError = ref("")
watch([inv.confirmDelete, presets.deleteLoadoutId], () => { deleteError.value = "" })

async function confirmDeletion(remove: () => Promise<void>) {
  if (deleting.value) return
  deleting.value = true
  deleteError.value = ""
  try {
    await remove()
  } catch (error) {
    deleteError.value = error instanceof Error ? error.message : "删除失败，请重试。"
  } finally {
    deleting.value = false
  }
}

const loadoutEditorAgentOptions = computed(() => {
  const opts = [...inv.agentOptions.value]
  const current = String(presets.loadoutDraft.value?.agentId ?? "").trim()
  if (current && !opts.some(option => option.value === current)) {
    opts.push({
      label: resolveAgentDisplayName(current, catalogStore.knownAgents),
      value: current,
    })
  }
  return opts
})

function openGameImportModal(tab?: GameImportTab) {
  packetCaptureStore.openImportModal({ tab })
}

function consumeOpenImportQuery() {
  if (route?.query?.open !== "import") return
  activeSection.value = "inventory"
  const nextQuery: Record<string, any> = { ...route.query }
  delete nextQuery.open
  void router?.replace?.({ path: route.path, query: nextQuery, hash: route.hash })
  if (packetCaptureUiEnabled.value) {
    openGameImportModal()
  } else {
    showScan.value = true
  }
}

watch(() => accountStore.currentOwnerId, () => {
  if (inv.showImport.value) inv.showImport.value = false
  if (inv.confirmResetRestrictions.value && !inv.resetRestrictionsBusy.value) {
    inv.confirmResetRestrictions.value = false
  }
}, { flush: "sync" })

async function loadWarehouse() {
  await Promise.all([catalogStore.load(), inventoryStore.ensureLoaded(accountStore.currentOwnerId)])
  if (packetCaptureUiEnabled.value) {
    void packetCaptureStore.loadCaptureManifest()
  }
}

let visibilityListenerBound = false

function hasOpenOverlay(): boolean {
  if (
    showScan.value
    || packetCaptureStore.modalOpen
    || inv.showDiscEditor.value
    || inv.confirmDelete.value
    || inv.showDiscReservation.value
    || inv.showReservationConflict.value
    || inv.showDiscExclusions.value
    || inv.confirmResetRestrictions.value
    || inv.showImport.value
    || inv.confirmRemoveMissingImport.value
    || inv.showAccountSnapshot.value
    || presets.showLoadoutEditor.value
    || presets.showLoadoutDiscPicker.value
    || Boolean(presets.deleteLoadoutId.value)
  ) {
    return true
  }
  return typeof document !== "undefined"
    && Boolean(document.querySelector(".n-modal-body-wrapper, .n-drawer-body-content-wrapper"))
}

// 其他标签页可能已改写库存；切回本标签页时重新读取，替代原来的“刷新库存”按钮。
function reloadInventoryWhenVisible() {
  if (document.visibilityState !== "visible") return
  if (!pageActive.value) return
  if (hasOpenOverlay()) return
  if (sharedExternalSyncConflict.value || isAccountSwitchInFlight()) return
  const explicitOwner = readExplicitCurrentAccountId()
  const currentOwner = String(accountStore.currentOwnerId ?? "").trim()
  const crossTabOwnerMismatch = Boolean(
    (explicitOwner && currentOwner && explicitOwner !== currentOwner)
    || (!explicitOwner && currentOwner && currentOwner !== "default"),
  )
  if (crossTabOwnerMismatch) return
  void inventoryStore.load()
}

function bindVisibilityListener() {
  if (visibilityListenerBound || typeof document === "undefined") return
  document.addEventListener("visibilitychange", reloadInventoryWhenVisible)
  visibilityListenerBound = true
}

function unbindVisibilityListener() {
  if (!visibilityListenerBound || typeof document === "undefined") return
  document.removeEventListener("visibilitychange", reloadInventoryWhenVisible)
  visibilityListenerBound = false
}

onMounted(() => {
  bindVisibilityListener()
  void loadWarehouse()
  consumeOpenImportQuery()
})
let activatedOnce = false
onActivated(() => {
  pageActive.value = true
  bindVisibilityListener()
  if (activatedOnce) {
    void loadWarehouse()
    consumeOpenImportQuery()
  }
  activatedOnce = true
})
watch(() => route?.query?.open, openVal => {
  if (openVal === "import" && pageActive.value) {
    consumeOpenImportQuery()
  }
})
watch(() => route?.name, name => {
  if (name && name !== "discs") pageActive.value = false
}, { flush: "sync" })
onDeactivated(() => {
  pageActive.value = false
  unbindVisibilityListener()
  inv.closeAllInventoryOverlays()
  presets.closeAllPresetOverlays()
  showScan.value = false
})
onBeforeUnmount(() => {
  inv.showImport.value = false
  unbindVisibilityListener()
})



async function retryDiscsImportRefresh() {
  const result = await inventoryStore.retryCommittedImportRefresh()
  if (result === "loaded") {
    message.success("页面已重新加载。")
  } else if (result === "failed") {
    message.warning("驱动盘已导入，但页面刷新仍失败，请稍后重试。")
  }
}

watch(showScan, visible => {
  if (visible) {
    inventoryStore.openScannerPanel()
  } else {
    const wasScanning = ["scanning", "stopping"].includes(inventoryStore.scanStatus)
    inventoryStore.closeScannerPanel()
    if (wasScanning) {
      message.warning("扫描仍在后台运行，可从驱动盘工具栏 › 扫描 回来查看进度")
    }
  }
})
</script>

<template>
  <section class="section-band ui-layout-scope" data-layout-surface="drive-discs-page">
    <NAlert
      v-if="inventoryStore.hasPendingImportRefresh && !showScan && !packetCaptureStore.modalOpen"
      type="warning"
      title="驱动盘已导入，页面刷新失败。"
      data-testid="discs-import-refresh-alert"
    >
      <NButton
        size="small"
        secondary
        data-testid="discs-retry-import-refresh"
        :loading="inventoryStore.importRefreshBusy || inventoryStore.loading"
        @click="retryDiscsImportRefresh"
      >重新加载</NButton>
    </NAlert>
    <div class="panel">
      <div class="panel-header inventory-toolbar-header">
        <div class="discs-header-left">
          <h1 class="panel-title">驱动盘仓库</h1>
          <WorkbenchSegmentedControl
            v-model="activeSection"
            :options="sectionOptions"
            aria-label="驱动盘页面视图"
            class="discs-section-switcher"
            data-testid="discs-section-tabs"
          />
        </div>
        <div v-if="activeSection === 'inventory'" class="toolbar inventory-toolbar-actions">
          <NButton data-testid="open-drive-disc-editor" @click="inv.openNewDisc">
            <template #icon><Plus :size="16" /></template>
            手动添加
          </NButton>
          <DriveDiscImportUndo v-if="pageActive" />
          <NButton @click="inv.showImport.value = true">
            <template #icon><Upload :size="16" /></template>
            导入文件
          </NButton>
          <NButton
            v-if="inventoryStore.hasDriveDiscs"
            :disabled="inventoryStore.loading"
            title="导出当前账号的全部驱动盘"
            @click="inv.exportDriveDiscs"
          >
            <template #icon><Download :size="16" /></template>
            导出全部
          </NButton>
          <NButton
            v-if="packetCaptureUiEnabled"
            :type="inventoryStore.hasDriveDiscs ? 'primary' : 'default'"
            data-testid="open-game-import-btn"
            @click="openGameImportModal()"
          >
            <template #icon><Radar :size="16" /></template>
            从游戏导入
            <span v-if="gameImportBadgeText" class="toolbar-status-badge" data-testid="game-import-status-badge">{{ gameImportBadgeText }}</span>
          </NButton>
          <NButton v-else :type="inventoryStore.hasDriveDiscs ? 'primary' : 'default'" @click="showScan = true">
            <template #icon><Radar :size="16" /></template>
            扫描
          </NButton>
        </div>
        <div v-else class="toolbar inventory-toolbar-actions">
          <NButton type="primary" data-testid="new-loadout-preset-btn" @click="presets.openNewLoadout">
            <template #icon><Plus :size="16" /></template>
            新增预设
          </NButton>
        </div>
      </div>

      <DiscInventoryPanel
        v-if="activeSection === 'inventory'"
        v-model:search="inventoryStore.search"
        v-model:main-stat-filter="inventoryStore.mainStatFilter"
        v-model:sub-stat-filter-mode="inventoryStore.subStatFilterMode"
        v-model:sub-stat-min-rolls="inventoryStore.subStatMinRolls"
        v-model:sort-by="inventoryStore.sortBy"
        v-model:slot-filter="inventoryStore.slotFilter"
        v-model:reservation-filter="inventoryStore.reservationFilter"
        v-model:restriction-status-filter="inventoryStore.restrictionStatusFilter"
        v-model:restriction-agent-filter="inventoryStore.restrictionAgentFilter"
        v-model:page="inv.discPage.value"
        v-model:page-size="inv.discPageSize.value"
        :set-filter-ids="inventoryStore.setFilterIds"
        :set-filter-options="inv.inventorySetFilterOptions.value"
        :main-stat-filter-options="inv.mainStatFilterOptions.value"
        :sub-stat-filter-keys="inventoryStore.subStatFilterKeys"
        :sub-stat-filter-options="inv.subStatFilterOptions.value"
        :sort-options="inv.sortOptions"
        :slot-tabs="inv.slotTabs.value"
        :reservation-filter-options="inv.reservationFilterOptions.value"
        :restriction-status-options="inv.restrictionStatusOptions"
        :restriction-agent-options="inv.restrictionAgentOptions.value"
        :active-filter-chips="inv.activeFilterChips.value"
        :has-drive-discs="inventoryStore.hasDriveDiscs"
        :filtered-count="inventoryStore.filteredDriveDiscs.length"
        :paged-discs="inv.pagedDiscs.value"
        :page-size-options="inv.discPageSizeOptions"
        :drive-disc-sets="catalogStore.driveDiscSets"
        :known-agents="catalogStore.knownAgents"
        :meta="catalogStore.meta"
        :reservation-ui-enabled="reservationUiEnabled"
        :exclusion-ui-enabled="exclusionUiEnabled"
        :restricted-disc-count="inv.restrictionResetSummary.value.affectedCount"
        :reset-restrictions-busy="inv.resetRestrictionsBusy.value"
        :packet-capture-ui-enabled="packetCaptureUiEnabled"
        :enka-import-enabled="appConfigStore.enkaImportEnabled"
        :capture-recommended="packetCaptureStore.captureRecommended"
        :capture-not-recommended-reason="packetCaptureStore.captureNotRecommendedReason"
        :render-set-option-label="renderSetOptionLabel"
        :render-agent-option-label="renderAgentOptionLabel"
        @update:set-filter-ids="inv.updateInventorySetFilter"
        @update:sub-stat-filter-keys="inv.updateSubStatFilterKeys"
        @clear-all-filters="inv.clearAllFilters"
        @open-game-import="openGameImportModal"
        @open-scan="showScan = true"
        @open-import="inv.showImport.value = true"
        @open-account-snapshot="inv.openAccountSnapshot()"
        @edit-disc="inv.openEditDisc"
        @open-reservation="inv.openDiscReservation"
        @open-exclusions="inv.openDiscExclusions"
        @request-reset-restrictions="inv.openResetRestrictionsConfirm"
      />

      <DiscLoadoutPresetsPanel
        v-else
        v-model:agent-id="presets.presetAgentId.value"
        v-model:specialty="presets.presetSpecialty.value"
        v-model:attribute="presets.presetAttribute.value"
        v-model:search="presets.presetSearch.value"
        v-model:page="presets.presetPage.value"
        :total-loadout-count="inventoryStore.loadouts.length"
        :visible-count="presets.visibleLoadouts.value.length"
        :paged-loadouts="presets.pagedLoadouts.value"
        :agent-options="presets.presetAgentOptions.value"
        :specialty-options="presets.presetSpecialtyOptions.value"
        :attribute-options="presets.presetAttributeOptions.value"
        :has-active-filters="presets.hasActivePresetFilters.value"
        :total-pages="presets.presetTotalPages.value"
        :all-paged-expanded="presets.allPagedLoadoutsExpanded.value"
        :is-expanded="presets.isLoadoutExpanded"
        :reservation-ui-enabled="reservationUiEnabled"
        :exclusion-ui-enabled="exclusionUiEnabled"
        :reservation-saving="inv.reservationSaving.value"
        :inventory-snapshot="inventoryStore.store"
        :drive-discs="inventoryStore.driveDiscs"
        :drive-disc-sets="catalogStore.driveDiscSets"
        :known-agents="catalogStore.knownAgents"
        :meta="catalogStore.meta"
        :render-agent-option-label="renderAgentOptionLabel"
        @reset-filters="presets.resetPresetFilters"
        @toggle-expanded="presets.toggleLoadoutExpanded"
        @toggle-all-expanded="presets.toggleAllPagedLoadouts"
        @edit-loadout="presets.openEditLoadout"
        @toggle-disc-reservation="inv.togglePresetDiscReservation"
        @toggle-disc-exclusion="inv.togglePresetDiscExclusion"
      />
    </div>
  </section>

  <template v-if="pageActive">
    <DiscEditorModal
      v-model:show="inv.showDiscEditor.value"
      :is-editing="Boolean(inv.selectedDisc.value)"
      :draft="inv.discDraft.value"
      :saving="inv.discSaving.value"
      :set-options="inv.setOptions.value"
      :main-stat-options="inv.mainStatOptions.value"
      :allowed-sub-stat-keys="inv.allowedSubStatKeys.value"
      :sub-stat-steps="inv.subStatSteps.value"
      :validation-message="inv.discEditorValidationMessage.value"
      :reservation-ui-enabled="reservationUiEnabled"
      :render-set-option-label="renderSetOptionLabel"
      @save="inv.saveDisc"
      @request-delete="inv.confirmDelete.value = true"
    />

    <DiscRestrictionModals
      v-model:show-reservation="inv.showDiscReservation.value"
      v-model:reservation-agent-id="inv.reservationAgentId.value"
      v-model:show-exclusions="inv.showDiscExclusions.value"
      v-model:exclusion-agent-ids="inv.exclusionAgentIds.value"
      v-model:show-conflict="inv.showReservationConflict.value"
      :reservation-ui-enabled="reservationUiEnabled"
      :exclusion-ui-enabled="exclusionUiEnabled"
      :reservation-disc="inv.reservationDisc.value"
      :reservation-agent-options="inv.reservationAgentOptions.value"
      :exclusion-disc="inv.exclusionDisc.value"
      :exclusion-agent-options="inv.exclusionAgentOptions.value"
      :conflicts="inv.reservationConflicts.value"
      :conflict-mode="inv.restrictionConflictMode.value"
      :saving="inv.reservationSaving.value"
      :drive-discs="inventoryStore.driveDiscs"
      :drive-disc-sets="catalogStore.driveDiscSets"
      :known-agents="catalogStore.knownAgents"
      :meta="catalogStore.meta"
      :render-agent-option-label="renderAgentOptionLabel"
      @apply-reservation="inv.applyDiscReservation"
      @apply-exclusions="inv.applyDiscExclusions"
      @convert-locked-to-exclusion="inv.convertLockedDiscToExclusion"
      @confirm-conflict="inv.confirmReservationTransfer"
    />

    <LoadoutPresetEditorModal
      v-model:show="presets.showLoadoutEditor.value"
      v-model:show-disc-picker="presets.showLoadoutDiscPicker.value"
      :draft="presets.loadoutDraft.value"
      :is-new="presets.loadoutIsNew.value"
      :saving="presets.loadoutSaving.value"
      :save-error="presets.loadoutSaveError.value"
      :editor-rows="presets.loadoutEditorRows.value"
      :missing-slots="presets.loadoutMissingSlots.value"
      :active-disc-slot="presets.activeLoadoutDiscSlot.value"
      :reservation-ui-enabled="reservationUiEnabled"
      :exclusion-ui-enabled="exclusionUiEnabled"
      :agent-options="loadoutEditorAgentOptions"
      :drive-discs="inventoryStore.driveDiscs"
      :drive-disc-sets="catalogStore.driveDiscSets"
      :known-agents="catalogStore.knownAgents"
      :meta="catalogStore.meta"
      :disc-options-for-slot="presets.discOptionsForSlot"
      :render-agent-option-label="renderAgentOptionLabel"
      @open-disc-picker="presets.openLoadoutDiscPicker"
      @select-disc="presets.selectLoadoutDisc"
      @clear-disc-slot="presets.clearLoadoutDiscSlot"
      @cancel="presets.cancelLoadoutEditor"
      @save="presets.saveLoadout"
      @request-delete="presets.deleteLoadoutId.value = $event"
    />

    <DiscBatchImportModal
      v-model:show="inv.showImport.value"
      :reading-file="inv.readingFile.value"
      :loaded-file-name="inv.importFileName.value"
      v-model:import-text="inv.importText.value"
      v-model:remove-missing="inv.removeMissing.value"
      :import-error="inv.importError.value"
      :import-preview="inventoryStore.importPlan?.preview ?? null"
      :import-plan="inventoryStore.importPlan"
      :import-resolutions="inventoryStore.importResolutions"
      :import-applying="inventoryStore.importApplying"
      :import-resolving="inventoryStore.importResolving"
      :native-import-preview="inv.nativeImportPreview.value"
      :meta="catalogStore.meta"
      :show-account-snapshot="inv.showAccountSnapshot.value"
      :account-snapshot-initial-text="inv.accountSnapshotInitialText.value"
      @update:show-account-snapshot="inv.updateShowAccountSnapshot"
      @preview-text="inv.previewImport"
      @preview-file="inv.previewFileImport"
      @resolve-conflict="inv.resolveJsonImportConflict"
      @request-confirm="inv.requestImportScannerJson"
      @account-snapshot-imported="inv.updateShowAccountSnapshot(false)"
    />

    <NDrawer
      v-if="!packetCaptureUiEnabled"
      :show="showScan"
      width="min(460px, 100vw)"
      placement="right"
      :mask-closable="!inventoryStore.importApplying"
      :close-on-esc="!inventoryStore.importApplying"
      @update:show="visible => { if (!inventoryStore.importApplying) showScan = visible }"
    >
      <NDrawerContent title="驱动盘扫描" :closable="!inventoryStore.importApplying">
        <OcrScannerPanel @close-modal="showScan = false" />
      </NDrawerContent>
    </NDrawer>

    <ConfirmDialog
      v-model:show="inv.confirmDelete.value"
      danger
      title="删除驱动盘"
      :message="`删除 ${inv.selectedDisc.value?.setName || inv.selectedDisc.value?.setId || inv.discDraft.value?.setId || ''} ${inv.selectedDisc.value?.partition || inv.discDraft.value?.partition || ''}号位？引用它的套装预设将空出对应槽位。`"
      confirm-text="删除"
      :busy="deleting"
      :error="deleteError"
      @confirm="confirmDeletion(inv.deleteSelectedDisc)"
    />

    <ConfirmDialog
      :show="Boolean(presets.deleteLoadoutId.value)"
      danger
      title="删除套装预设"
      :message="`将删除「${presets.loadoutDeleteTarget.value?.name || presets.deleteLoadoutId.value}」。`"
      confirm-text="删除"
      @update:show="value => { if (!value) presets.deleteLoadoutId.value = '' }"
      :busy="deleting"
      :error="deleteError"
      @confirm="confirmDeletion(presets.confirmDeleteLoadout)"
    />

    <ConfirmDialog
      v-model:show="inv.confirmRemoveMissingImport.value"
      danger
      title="同步删除缺失盘"
      :message="inv.removeMissingImportMessage.value"
      confirm-text="确认同步删除"
      @confirm="inv.confirmDangerImport"
    />

    <ConfirmDialog
      v-model:show="inv.confirmResetRestrictions.value"
      danger
      :busy="inv.resetRestrictionsBusy.value"
      :error="inv.resetRestrictionsError.value"
      :title="inv.resetRestrictionsTitle.value"
      :message="inv.resetRestrictionsMessage.value"
      confirm-text="确认重置"
      @confirm="inv.confirmResetAllRestrictions"
    />
  </template>
</template>

<style scoped>
.discs-header-left {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px 14px;
  min-width: 0;
}

.discs-section-switcher {
  width: min(330px, 100%);
  min-width: 240px;
}

:global(.discs-select-option-row) {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  max-width: 100%;
}

:global(.discs-select-option-text) {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.toolbar-status-badge {
  display: inline-flex;
  align-items: center;
  margin-left: 6px;
  padding: 1px 6px;
  border-radius: 999px;
  background: color-mix(in srgb, currentColor 14%, transparent);
  font-size: 11px;
  font-weight: 700;
  line-height: 1.4;
}

@media (max-width: 720px) {
  .inventory-toolbar-header {
    align-items: stretch;
    flex-direction: column;
  }

  .inventory-toolbar-header .panel-title {
    white-space: nowrap;
  }

  .inventory-toolbar-actions {
    width: 100%;
  }
}
</style>
