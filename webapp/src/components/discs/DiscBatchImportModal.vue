<script setup lang="ts">
import { computed, inject, ref, watch } from "vue"
import { routerKey } from "vue-router"
import { NAlert, NButton, NCheckbox, NInput, NModal, NTag } from "naive-ui"
import { Upload } from "lucide-vue-next"
import AccountSnapshotImportPanel from "@/components/AccountSnapshotImportPanel.vue"
import DriveDiscConflictResolver from "@/components/DriveDiscConflictResolver.vue"
import DriveDiscSourceTags from "@/components/DriveDiscSourceTags.vue"
import ExpandToggle from "@/components/ExpandToggle.vue"
import { formatDiscMainStat, type ImportPreviewSection } from "./discsHelpers"

const props = defineProps<{
  show: boolean
  importText: string
  removeMissing: boolean
  importError: string
  importPreview: any
  importPlan: any
  importResolutions: any
  importApplying: boolean
  importResolving: boolean
  nativeImportPreview: boolean
  meta: any
  showAccountSnapshot: boolean
  accountSnapshotInitialText: string
}>()

const emit = defineEmits<{
  "update:show": [value: boolean]
  "update:importText": [value: string]
  "update:removeMissing": [value: boolean]
  "update:showAccountSnapshot": [value: boolean]
  previewText: []
  previewFile: [payload: Event | File]
  resolveConflict: [resolution: any]
  requestConfirm: []
  accountSnapshotImported: []
}>()

const router = inject(routerKey, null)
const fileInputRef = ref<HTMLInputElement | null>(null)
const accountSnapshotBusy = ref(false)
const pasteExpanded = ref(false)
const isDragging = ref(false)
const loadedFileName = ref("")

watch(() => props.show, visible => {
  if (!visible) {
    pasteExpanded.value = false
    isDragging.value = false
    loadedFileName.value = ""
  }
})

watch(() => props.showAccountSnapshot, visible => {
  if (!visible) accountSnapshotBusy.value = false
})

function handleFileInputChange(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0]
  if (file) {
    loadedFileName.value = file.name
  }
  emit("previewFile", event)
}

function handleDragOver() {
  if (controlsLocked.value) return
  isDragging.value = true
}

function handleDragLeave(event: DragEvent) {
  const current = event.currentTarget as HTMLElement | null
  const related = event.relatedTarget as Node | null
  if (current && related && current.contains(related)) return
  isDragging.value = false
}

function handleDrop(event: DragEvent) {
  isDragging.value = false
  if (controlsLocked.value) return
  const file = event.dataTransfer?.files?.[0]
  if (!file) return
  loadedFileName.value = file.name
  emit("previewFile", file)
}

const controlsLocked = computed(() =>
  Boolean(props.importPlan) || props.importApplying || props.importResolving,
)
const modalLocked = computed(() => props.importApplying || props.importResolving)

const previewSections = computed<ImportPreviewSection[]>(() => {
  const preview = props.importPreview
  if (!preview?.summary) return []
  return [
    { key: "removed", label: "将删除", count: preview.summary.removed ?? 0, rows: preview.removed ?? [] },
    { key: "updated", label: "更新", count: preview.summary.updated ?? 0, rows: (preview.updated ?? []).map((item: any) => item.after ?? item.imported ?? item) },
    { key: "added", label: "新增", count: preview.summary.added ?? 0, rows: preview.added ?? [] },
    { key: "sourceMerged", label: "补充记录", count: preview.summary.sourceMerged ?? 0, rows: (preview.sourceMerged ?? []).map((item: any) => item.after ?? item.imported ?? item) },
    { key: "sourceDetached", label: "移除记录", count: preview.summary.sourceDetached ?? 0, rows: (preview.sourceDetached ?? []).map((item: any) => item.after ?? item.before ?? item) },
    { key: "unchanged", label: "未变", count: preview.summary.skipped ?? 0, rows: (preview.unchanged ?? []).map((item: any) => item.after ?? item.imported ?? item) },
  ].filter(section => section.count > 0)
})

function mainStatText(disc: any) {
  return formatDiscMainStat(disc, props.meta)
}

function handleUpdateShow(visible: boolean) {
  if (!modalLocked.value) {
    emit("update:show", visible)
  }
}

function handleUpdateShowAccountSnapshot(visible: boolean) {
  if (!accountSnapshotBusy.value) {
    emit("update:showAccountSnapshot", visible)
  }
}

function handleAccountSnapshotNavigateGuidance(targetRoute: string) {
  if (accountSnapshotBusy.value) return
  if (targetRoute === "/discs" || targetRoute.startsWith("/discs?")) {
    emit("update:showAccountSnapshot", false)
    emit("update:show", true)
    return
  }
  emit("update:showAccountSnapshot", false)
  if (router) {
    void router.push(targetRoute)
  } else if (typeof window !== "undefined") {
    window.location.assign(targetRoute)
  }
}
</script>

<template>
  <NModal
    :show="show"
    preset="card"
    title="导入驱动盘 JSON"
    class="calculation-modal"
    style="width: min(760px, calc(100vw - 16px)); max-width: 760px"
    :mask-closable="!modalLocked"
    :close-on-esc="!modalLocked"
    :closable="!modalLocked"
    @update:show="handleUpdateShow"
  >
    <div
      class="section-band calculation-modal-body"
      data-layout-surface="drive-disc-json-import"
      @dragover.prevent="handleDragOver"
      @dragleave="handleDragLeave"
      @drop.prevent="handleDrop"
    >
      <div class="disc-json-dropzone" :class="{ 'is-dragging': isDragging }" data-testid="disc-json-dropzone">
        <input
          ref="fileInputRef"
          class="visually-hidden-file"
          type="file"
          accept=".json,application/json"
          :disabled="controlsLocked"
          aria-label="选择驱动盘 JSON 文件"
          @change="handleFileInputChange"
        >
        <div class="disc-json-dropzone-head">
          <NButton type="primary" secondary :disabled="controlsLocked" @click="fileInputRef?.click()">
            <template #icon><Upload :size="15" /></template>
            选择 JSON 文件
          </NButton>
          <span class="disc-json-dropzone-hint">
            {{ isDragging ? "松开鼠标即可读取文件" : loadedFileName ? `当前文件：${loadedFileName}` : "也可直接把 .json 文件拖到这里（支持驱动盘与账号数据文件）" }}
          </span>
        </div>
        <div class="disc-json-dropzone-meta">
          <ExpandToggle
            :expanded="pasteExpanded"
            label="直接粘贴 JSON 文本"
            expanded-label="收起粘贴框"
            data-testid="disc-import-toggle-paste"
            @toggle="pasteExpanded = !pasteExpanded"
          />
          <NCheckbox
            :checked="removeMissing"
            :disabled="controlsLocked"
            @update:checked="emit('update:removeMissing', $event)"
          >
            {{ nativeImportPreview ? "删除文件中未包含的旧盘" : "删除本次未扫到的旧盘" }}
          </NCheckbox>
        </div>
      </div>
      <div v-if="pasteExpanded" class="disc-json-paste-box">
        <div class="notranslate" translate="no">
          <NInput
            :value="importText"
            type="textarea"
            placeholder="粘贴扫描器或计算器导出的 JSON"
            aria-label="驱动盘 JSON 内容"
            :autosize="{ minRows: 4, maxRows: 8 }"
            :disabled="controlsLocked"
            @update:value="emit('update:importText', $event ?? '')"
          />
        </div>
        <div class="toolbar">
          <NButton
            size="small"
            type="primary"
            secondary
            :loading="importApplying"
            :disabled="controlsLocked || !importText.trim()"
            @click="emit('previewText')"
          >
            预览
          </NButton>
        </div>
      </div>
      <div v-if="importPreview" class="toolbar">
        <NTag round>仓库 {{ importPreview.currentCount }} → {{ importPreview.nextCount }} 张</NTag>
        <NTag type="success" round>新增 {{ importPreview.summary.added }}</NTag>
        <NTag type="info" round>更新 {{ importPreview.summary.updated }}</NTag>
        <NTag round>未变 {{ importPreview.summary.skipped }}</NTag>
        <NTag v-if="importPreview?.summary?.removed" type="error" round>将删除 {{ importPreview.summary.removed }}</NTag>
        <NTag v-if="importPreview?.summary?.sourceMerged" type="info" round>补充记录 {{ importPreview.summary.sourceMerged }}</NTag>
        <NTag v-if="importPreview?.summary?.sourceDetached" type="warning" round>移除记录 {{ importPreview.summary.sourceDetached }}</NTag>
        <NTag v-if="importPreview?.summary?.conflicts" type="warning" round>待确认 {{ importPreview.summary.conflicts }}</NTag>
      </div>
      <div v-if="importPreview?.warnings?.length" class="section-band" role="status" aria-live="polite">
        <NTag v-for="warning in importPreview.warnings" :key="warning" type="warning">{{ warning }}</NTag>
      </div>
      <DriveDiscConflictResolver
        :conflicts="importPlan?.conflicts ?? []"
        :resolutions="importResolutions"
        :disabled="importResolving || importApplying"
        :meta="meta"
        @resolve="emit('resolveConflict', $event)"
      />
      <div v-if="previewSections.length" class="panel import-preview-panel">
        <table class="data-table import-preview-table">
          <thead>
            <tr>
              <th>类型</th>
              <th>槽位</th>
              <th>套装</th>
              <th>主词条</th>
              <th>等级</th>
            </tr>
          </thead>
          <tbody>
            <template v-for="section in previewSections" :key="section.key">
              <tr v-for="disc in section.rows.slice(0, 12)" :key="`${section.key}-${disc.id}`">
                <td data-label="类型">
                  <NTag :type="section.key === 'removed' ? 'error' : section.key === 'added' ? 'success' : 'info'" size="small" round>{{ section.label }}</NTag>
                  <DriveDiscSourceTags :disc="disc" show-scanner-sequence />
                </td>
                <td class="num" data-label="槽位">{{ disc.partition }}</td>
                <td data-label="套装">{{ disc.setName || disc.setId }}</td>
                <td data-label="主词条">{{ mainStatText(disc) }}</td>
                <td class="num" data-label="等级">{{ disc.level ?? "-" }}</td>
              </tr>
            </template>
          </tbody>
        </table>
      </div>
      <NAlert v-if="importError" type="error" :show-icon="false" role="alert">{{ importError }}</NAlert>
    </div>
    <template #footer>
      <div class="drawer-footer calculation-modal-footer">
        <NButton :disabled="importApplying || importResolving" @click="emit('update:show', false)">取消</NButton>
        <NButton
          type="primary"
          :loading="importApplying"
          :disabled="importResolving || !importPlan || importPlan.hasUnresolvedConflicts"
          @click="emit('requestConfirm')"
        >
          确认导入
        </NButton>
      </div>
    </template>
  </NModal>

  <NModal
    :show="showAccountSnapshot"
    preset="card"
    class="calculation-modal"
    title="导入账号数据文件"
    style="width: min(820px, calc(100vw - 16px)); max-width: 820px"
    :mask-closable="!accountSnapshotBusy"
    :close-on-esc="!accountSnapshotBusy"
    :closable="!accountSnapshotBusy"
    @update:show="handleUpdateShowAccountSnapshot"
  >
    <div class="calculation-modal-body">
      <AccountSnapshotImportPanel
        :initial-text="accountSnapshotInitialText"
        :show-undo="false"
        compact
        @imported="emit('accountSnapshotImported')"
        @navigate-guidance="handleAccountSnapshotNavigateGuidance"
        @busy-change="accountSnapshotBusy = $event"
      />
    </div>
  </NModal>
</template>

<style scoped>
.visually-hidden-file {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

.disc-json-dropzone {
  display: grid;
  gap: 10px;
  padding: 12px 14px;
  border: 1px dashed var(--app-border-strong);
  border-radius: var(--app-radius-sm);
  background: var(--app-panel-muted);
  transition: border-color 0.14s ease, background-color 0.14s ease;
}

.disc-json-dropzone.is-dragging {
  border-color: var(--app-blue);
  background: var(--app-accent-surface);
}

.disc-json-dropzone-head,
.disc-json-dropzone-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
}

.disc-json-dropzone-hint {
  flex: 1 1 220px;
  font-size: 12.5px;
  color: var(--app-muted);
  overflow-wrap: anywhere;
}

.disc-json-paste-box {
  display: grid;
  gap: 8px;
}

.import-preview-panel,
.import-preview-table {
  width: 100%;
  max-width: 100%;
}

.import-preview-table td {
  overflow-wrap: anywhere;
}

.import-preview-table td:first-child {
  min-width: 0;
}

.import-preview-table td:first-child :deep(.drive-disc-source-tags) {
  margin-top: 4px;
}

@media (max-width: 680px) {
  .import-preview-table,
  .import-preview-table tbody,
  .import-preview-table tr,
  .import-preview-table td {
    display: block;
    width: 100%;
  }

  .import-preview-table thead {
    display: none;
  }

  .import-preview-table tbody {
    display: grid;
    gap: 8px;
  }

  .import-preview-table tr {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 5px 10px;
    padding: 9px;
    border: 1px solid var(--app-border);
    border-radius: var(--app-radius-sm);
  }

  .import-preview-table td {
    padding: 0;
    border: 0;
  }

  .import-preview-table td[data-label]::before {
    display: block;
    margin-bottom: 2px;
    color: var(--app-muted);
    content: attr(data-label);
    font-size: 11px;
    font-weight: 700;
  }

  .import-preview-table td:nth-child(3),
  .import-preview-table td:nth-child(4) {
    grid-column: 1 / -1;
  }
}
</style>
