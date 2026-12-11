<script setup lang="ts">
import { computed, ref, watch } from "vue"
import { NAlert, NButton, NCheckbox, NInput, NTag, useMessage } from "naive-ui"
import { Download, Eye, Upload } from "lucide-vue-next"
import DriveDiscImportUndo from "@/components/DriveDiscImportUndo.vue"
import { useAccountStore } from "@/stores/account"
import { useBuildStore } from "@/stores/build"
import { useCatalogStore } from "@/stores/catalog"
import { useInventoryStore } from "@/stores/inventory"
import {
  applyAccountSnapshotImportPlan,
  exportCurrentAccountSnapshot,
  planAccountSnapshotImport,
} from "@runtime/account-snapshot-import-transaction"

const props = withDefaults(defineProps<{
  initialText?: string
  showUndo?: boolean
  compact?: boolean
}>(), {
  initialText: "",
  showUndo: true,
  compact: false,
})

const emit = defineEmits<{
  (e: "imported", result: any): void
}>()

const message = useMessage()
const accountStore = useAccountStore()
const buildStore = useBuildStore()
const catalogStore = useCatalogStore()
const inventoryStore = useInventoryStore()

const jsonText = ref("")
const parsedInput = ref<any>(null)
const plan = ref<any>(null)
const error = ref("")
const statusNotice = ref("")
const planning = ref(false)
const applying = ref(false)
const exporting = ref(false)
const includeDriveDiscs = ref(true)
const removeMissing = ref(false)
const selectedAgentIds = ref<string[]>([])

const controlsLocked = computed(() => planning.value || applying.value || exporting.value)
const preview = computed(() => plan.value?.preview ?? null)
const allMappedAgents = computed<any[]>(() => preview.value?.allMappedAgents ?? [])
const teammateOnlyMappedCount = computed(() => allMappedAgents.value.filter(item => item.teammateOnly).length)
const agentPreviews = computed<any[]>(() => preview.value?.agents ?? [])
const skippedAgents = computed<any[]>(() => preview.value?.skippedAgents ?? [])
const warnings = computed<string[]>(() => preview.value?.warnings ?? [])
const hasDriveDiscsInSnapshot = computed(() => Boolean(parsedInput.value?.driveDiscs))

function resetPreview() {
  plan.value = null
  error.value = ""
  statusNotice.value = ""
}

async function ensureCatalogReady() {
  if (!catalogStore.catalog) {
    await catalogStore.load()
  }
  if (!accountStore.currentOwnerId) {
    await accountStore.load()
  }
}

async function rebuildPlan(preserveSelection = false) {
  if (!parsedInput.value) return
  planning.value = true
  error.value = ""
  statusNotice.value = ""
  try {
    await ensureCatalogReady()
    const nextPlan = await planAccountSnapshotImport({
      input: parsedInput.value,
      catalog: catalogStore.catalog,
      ownerId: accountStore.currentOwnerId ?? undefined,
      selectedAgentIds: preserveSelection ? selectedAgentIds.value : null,
      includeDriveDiscs: includeDriveDiscs.value,
      removeMissing: includeDriveDiscs.value && removeMissing.value,
    })
    plan.value = nextPlan
    if (!preserveSelection) {
      selectedAgentIds.value = (nextPlan.preview?.allMappedAgents ?? []).map((item: any) => String(item.agentId))
    }
  } catch (failure) {
    plan.value = null
    error.value = failure instanceof Error ? failure.message : String(failure)
  } finally {
    planning.value = false
  }
}

async function previewTextInput() {
  resetPreview()
  const raw = jsonText.value.trim()
  if (!raw) {
    error.value = "请先选择账号快照 JSON 文件或粘贴 JSON 内容。"
    return
  }
  try {
    parsedInput.value = JSON.parse(raw)
  } catch (failure) {
    parsedInput.value = null
    error.value = `JSON 解析失败：${failure instanceof Error ? failure.message : String(failure)}`
    return
  }
  includeDriveDiscs.value = Boolean(parsedInput.value?.driveDiscs)
  removeMissing.value = false
  await rebuildPlan(false)
}

async function handleFileSelect(event: Event) {
  const inputEl = event.target as HTMLInputElement
  const file = inputEl.files?.[0]
  if (!file) return
  try {
    jsonText.value = await file.text()
    await previewTextInput()
  } catch (failure) {
    error.value = failure instanceof Error ? failure.message : String(failure)
  } finally {
    inputEl.value = ""
  }
}

function toggleAgentSelection(agentId: string, checked: boolean) {
  const next = new Set(selectedAgentIds.value)
  if (checked) next.add(agentId)
  else next.delete(agentId)
  selectedAgentIds.value = [...next]
  void rebuildPlan(true)
}

function handleIncludeDriveDiscsChange(checked: boolean) {
  includeDriveDiscs.value = checked
  if (!checked) removeMissing.value = false
  if (parsedInput.value) void rebuildPlan(true)
}

function handleRemoveMissingChange(checked: boolean) {
  removeMissing.value = checked
  if (parsedInput.value) void rebuildPlan(true)
}

function clearDraft() {
  jsonText.value = ""
  parsedInput.value = null
  plan.value = null
  error.value = ""
  statusNotice.value = ""
  selectedAgentIds.value = []
  includeDriveDiscs.value = true
  removeMissing.value = false
}

async function confirmImport() {
  if (!plan.value || controlsLocked.value) return
  applying.value = true
  error.value = ""
  statusNotice.value = ""
  try {
    const result = await applyAccountSnapshotImportPlan(plan.value)
    if (result?.isNoop) {
      statusNotice.value = "当前账号数据已是最新，无需写入更改。"
      message.info(statusNotice.value)
      return
    }
    const discSummary = preview.value?.driveDiscs?.summary
    const changedAgentCount = agentPreviews.value.filter(item => item.hasChanges).length
    plan.value = null
    parsedInput.value = null
    jsonText.value = ""
    try {
      await Promise.all([inventoryStore.load(), accountStore.load(), catalogStore.load()])
      if (catalogStore.catalog && catalogStore.meta) {
        buildStore.initialize(catalogStore.catalog, catalogStore.meta, { preserveSavedSelection: true })
      }
    } catch {
      // Data is already persisted; UI refresh failure should not report import failure.
    }
    const summaryText = `账号快照导入完成：新增盘 ${discSummary?.added ?? 0}，更新盘 ${discSummary?.updated ?? 0}，更新角色 ${changedAgentCount} 个`
    statusNotice.value = summaryText
    message.success(summaryText)
    emit("imported", result)
  } catch (failure) {
    error.value = failure instanceof Error ? failure.message : String(failure)
  } finally {
    applying.value = false
  }
}

async function exportSnapshot() {
  if (controlsLocked.value) return
  exporting.value = true
  error.value = ""
  let objectUrl = ""
  try {
    await ensureCatalogReady()
    const exported = await exportCurrentAccountSnapshot({
      catalog: catalogStore.catalog,
      ownerId: accountStore.currentOwnerId ?? undefined,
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
    message.success(`已导出账号快照：${exported.payload.driveDiscs.length} 张驱动盘，${exported.payload.agents.length} 个角色`)
  } catch (failure) {
    error.value = failure instanceof Error ? failure.message : String(failure)
  } finally {
    if (objectUrl) URL.revokeObjectURL(objectUrl)
    exporting.value = false
  }
}

watch(() => props.initialText, value => {
  const next = String(value ?? "")
  if (next && (next !== jsonText.value || !plan.value)) {
    jsonText.value = next
    void previewTextInput()
  }
}, { immediate: true })
</script>

<template>
  <section
    class="snapshot-panel ui-layout-scope"
    :class="{ 'snapshot-panel--compact': compact }"
    data-layout-surface="account-snapshot-import"
    aria-labelledby="account-snapshot-title"
  >
    <div class="panel snapshot-card">
      <div class="snapshot-header">
        <div class="snapshot-heading">
          <h2 id="account-snapshot-title" class="snapshot-title">账号快照 JSON 导入与导出（游戏数字 ID）</h2>
          <p class="snapshot-subtitle">
            支持 <code>zzz-calculator-account-snapshot</code> v1 格式，按游戏官方数字 ID 一次性导入驱动盘、代理人等级、影画、核心技、潜能、技能、音擎与穿戴配装；仅更新练度与装备，保留自定义 Buff、伤害事件与敌人配置。
          </p>
        </div>
        <div class="snapshot-header-actions">
          <DriveDiscImportUndo v-if="showUndo" label="撤销快照导入" :only-kinds="['account-snapshot']" />
          <NButton :loading="exporting" :disabled="controlsLocked" @click="exportSnapshot">
            <template #icon><Download :size="16" /></template>
            导出账号快照
          </NButton>
        </div>
      </div>

      <div class="snapshot-body">
        <div class="notranslate" translate="no">
          <NInput
            v-model:value="jsonText"
            type="textarea"
            aria-label="账号快照 JSON 内容"
            placeholder="粘贴 zzz-calculator-account-snapshot JSON，或使用下方按钮选择 .json 文件"
            :autosize="{ minRows: 5, maxRows: 12 }"
            :disabled="controlsLocked"
          />
        </div>

        <div class="snapshot-toolbar">
          <input
            type="file"
            accept=".json,application/json"
            aria-label="选择账号快照 JSON 文件"
            :disabled="controlsLocked"
            @change="handleFileSelect"
          >
          <NButton :loading="planning" :disabled="controlsLocked || !jsonText.trim()" @click="previewTextInput">
            <template #icon><Eye :size="16" /></template>
            预览导入
          </NButton>
          <NButton v-if="jsonText || plan" secondary :disabled="controlsLocked" @click="clearDraft">
            清空
          </NButton>
        </div>

        <NAlert v-if="error" type="error" :title="error" />
        <NAlert v-if="statusNotice" type="success" :title="statusNotice" />

        <div v-if="preview" class="snapshot-preview">
          <div class="snapshot-options">
            <NCheckbox
              v-if="hasDriveDiscsInSnapshot"
              :checked="includeDriveDiscs"
              :disabled="controlsLocked"
              @update:checked="handleIncludeDriveDiscsChange"
            >
              导入驱动盘（{{ preview.driveDiscs.currentCount }} → {{ preview.driveDiscs.nextCount }}）
            </NCheckbox>
            <NCheckbox
              v-if="hasDriveDiscsInSnapshot && includeDriveDiscs"
              :checked="removeMissing"
              :disabled="controlsLocked"
              @update:checked="handleRemoveMissingChange"
            >
              同步移除本次未出现的旧驱动盘
            </NCheckbox>
          </div>

          <div class="snapshot-stats">
            <NTag round>来源：{{ preview.source?.name || "外部快照" }}</NTag>
            <NTag v-if="preview.includeDriveDiscs" type="success" round>新增盘 {{ preview.driveDiscs.summary.added }}</NTag>
            <NTag v-if="preview.includeDriveDiscs" type="info" round>更新盘 {{ preview.driveDiscs.summary.updated }}</NTag>
            <NTag v-if="preview.includeDriveDiscs" round>未变盘 {{ preview.driveDiscs.summary.skipped }}</NTag>
            <NTag v-if="preview.driveDiscs.summary.removed" type="error" round>将移除 {{ preview.driveDiscs.summary.removed }}</NTag>
            <NTag type="info" round>已选角色 {{ selectedAgentIds.length }}/{{ allMappedAgents.length }}</NTag>
            <NTag v-if="teammateOnlyMappedCount" type="success" round>含队友联动 {{ teammateOnlyMappedCount }} 个</NTag>
          </div>

          <NAlert
            v-if="preview.uidMismatch"
            type="warning"
            title="检测到游戏 UID 与当前账号历史不一致"
          >
            本次快照的游戏 UID 为 {{ preview.uidMismatch.incomingUid }}，当前账号此前关联过 UID {{ preview.uidMismatch.existingUids.join("、") }}，请确认未选错账号后再确认导入。
          </NAlert>
          <NAlert
            v-if="skippedAgents.length"
            type="warning"
            :title="`以下 ${skippedAgents.length} 个角色暂未收录，已自动跳过：${skippedAgents.map(a => `${a.name}（${a.reason}）`).join('、')}`"
          />
          <NAlert
            v-for="(warning, idx) in warnings"
            :key="`snap-warn-${idx}`"
            type="warning"
            :title="warning"
          />

          <div v-if="allMappedAgents.length" class="snapshot-agents">
            <div v-for="agent in allMappedAgents" :key="agent.agentId" class="snapshot-agent-card">
              <div class="snapshot-agent-head">
                <NCheckbox
                  :checked="selectedAgentIds.includes(agent.agentId)"
                  :disabled="controlsLocked"
                  @update:checked="checked => toggleAgentSelection(agent.agentId, checked)"
                >
                  <strong>{{ agent.agentName }}</strong>
                  <span v-if="agent.agentGameId" class="snapshot-meta">（#{{ agent.agentGameId }}）</span>
                </NCheckbox>
                <NTag v-if="agent.teammateOnly" size="small" type="success" round>队友联动</NTag>
                <NTag
                  v-if="agentPreviews.find(item => item.agentId === agent.agentId)?.hasChanges"
                  size="small"
                  type="info"
                  round
                >
                  {{ agentPreviews.find(item => item.agentId === agent.agentId)?.changes.length }} 项变更
                </NTag>
                <NTag v-else-if="selectedAgentIds.includes(agent.agentId)" size="small" round>无变更</NTag>
              </div>
              <ul
                v-if="agentPreviews.find(item => item.agentId === agent.agentId)?.changes?.length"
                class="snapshot-change-list"
              >
                <li
                  v-for="(change, cIdx) in agentPreviews.find(item => item.agentId === agent.agentId).changes"
                  :key="`${agent.agentId}-${change.field}-${cIdx}`"
                >
                  <span class="snapshot-change-label">{{ change.label }}：</span>
                  <span>{{ change.before }} → {{ change.after }}</span>
                </li>
              </ul>
            </div>
          </div>

          <div class="snapshot-actions">
            <NButton
              type="primary"
              :loading="applying"
              :disabled="controlsLocked || !preview.hasChanges"
              @click="confirmImport"
            >
              <template #icon><Upload :size="16" /></template>
              确认导入账号快照
            </NButton>
            <span v-if="!preview.hasChanges" class="snapshot-meta">当前账号与快照一致，没有需要应用的更改。</span>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.snapshot-panel {
  min-width: 0;
}

.snapshot-card {
  padding: 16px;
}

.snapshot-header {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
}

.snapshot-heading {
  flex: 1 1 280px;
  min-width: 0;
}

.snapshot-title {
  margin: 0 0 6px;
  font-size: 16px;
  line-height: 1.4;
}

.snapshot-subtitle {
  margin: 0;
  font-size: 13px;
  color: var(--text-secondary, #64748b);
  overflow-wrap: anywhere;
}

.snapshot-header-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}

.snapshot-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}

.snapshot-toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}

.snapshot-toolbar input[type="file"] {
  max-width: 100%;
  min-width: 0;
}

.snapshot-preview {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}

.snapshot-options,
.snapshot-stats,
.snapshot-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 14px;
  align-items: center;
}

.snapshot-agents {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 360px;
  overflow: auto;
}

.snapshot-agent-card {
  padding: 10px 12px;
  border: 1px solid var(--border-subtle, rgba(148, 163, 184, 0.3));
  border-radius: 8px;
  background: var(--surface-subtle, transparent);
  min-width: 0;
}

.snapshot-agent-head {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
}

.snapshot-change-list {
  margin: 8px 0 0;
  padding-left: 18px;
  font-size: 13px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  overflow-wrap: anywhere;
}

.snapshot-change-label {
  font-weight: 600;
}

.snapshot-meta {
  font-size: 12px;
  color: var(--text-secondary, #64748b);
}
</style>
