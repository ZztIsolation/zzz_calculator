<script setup lang="ts">
import { computed, onBeforeUnmount, getCurrentInstance, inject, ref, watch } from "vue"
import { routerKey } from "vue-router"
import { NAlert, NButton, NCard, NCheckbox, NInput, NTag, useMessage } from "naive-ui"
import { ChevronRight, Download, Eye, Upload } from "lucide-vue-next"
import DriveDiscImportUndo from "@/components/DriveDiscImportUndo.vue"
import ExpandToggle from "@/components/ExpandToggle.vue"
import ImageAvatar from "@/components/ImageAvatar.vue"
import { thumbnailForAgent } from "@/utils/assets"
import {
  classifyCalculatorJson,
  wrongEntryGuidanceFor,
  type WrongEntryGuidance,
} from "@/utils/calculatorJsonClassifier"
import { labelOf } from "@/utils/format"
import { useAccountStore } from "@/stores/account"
import { useBuildStore } from "@/stores/build"
import { useCatalogStore } from "@/stores/catalog"
import { refreshCommittedImport } from "@/utils/importRefresh"
import { useInventoryStore } from "@/stores/inventory"
import {
  applyAccountSnapshotImportPlan,
  exportCurrentAccountSnapshot,
  planAccountSnapshotImport,
} from "@runtime/account-snapshot-import-transaction"
import { broadcastAppDataSync } from "@runtime/cross-tab-sync"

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
  (e: "navigateGuidance", targetRoute: string): void
  (e: "busyChange", busy: boolean): void
}>()

const instance = getCurrentInstance()
const message = useMessage()
const router = inject(routerKey, null)
const accountStore = useAccountStore()
const buildStore = useBuildStore()
const catalogStore = useCatalogStore()
const inventoryStore = useInventoryStore()

const fileInputRef = ref<HTMLInputElement | null>(null)
const pasteExpanded = ref(false)
const isDragging = ref(false)
const loadedFileName = ref("")
const jsonText = ref("")
const parsedInput = ref<any>(null)
const plan = ref<any>(null)
const lastPreview = ref<any>(null)
const wrongEntryGuidance = ref<WrongEntryGuidance | null>(null)
const baselineChangedAgentIds = ref<string[]>([])
const baselineAgentPreviewById = ref<Map<string, any>>(new Map())
const error = ref("")
const statusNotice = ref("")
const refreshOwner = ref("")
let committedSnapshot: unknown
const refreshing = ref(false)
let refreshGeneration = 0
onBeforeUnmount(() => { refreshGeneration += 1 })

async function reloadSnapshot(owner: string) {
  if (refreshing.value) return "failed" as const
  const generation = ++refreshGeneration
  const retry = refreshOwner.value === owner
  refreshing.value = true
  try {
    const result = await refreshCommittedImport(owner, inventoryStore, accountStore, catalogStore, () => {
      buildStore.initialize(catalogStore.catalog, catalogStore.meta, { preserveSavedSelection: true, resumePending: true, ownerId: owner })
    }, () => generation === refreshGeneration)
    if (generation !== refreshGeneration || owner !== accountStore.currentOwnerId) {
      return "switched" as const
    }
    refreshOwner.value = result === "failed" ? owner : ""
    if (retry && result === "loaded") {
      statusNotice.value = "页面已重新加载。"
      message.success(statusNotice.value)
      emit("imported", committedSnapshot)
      committedSnapshot = undefined
    } else if (retry && result === "failed") {
      message.warning("导入已提交，但页面刷新仍失败，请稍后重试。")
    }
    return result
  } finally {
    if (generation === refreshGeneration) refreshing.value = false
  }
}
const planning = ref(false)
const applying = ref(false)
const exporting = ref(false)
const includeDriveDiscs = ref(true)
const removeMissing = ref(false)
const selectedAgentIds = ref<string[]>([])
let planGeneration = 0

const controlsLocked = computed(() => planning.value || applying.value || exporting.value || refreshing.value || !!refreshOwner.value)
const preview = computed(() => plan.value?.preview ?? (planning.value && parsedInput.value ? lastPreview.value : null))
const allMappedAgents = computed<any[]>(() => preview.value?.allMappedAgents ?? [])
const teammateOnlyMappedCount = computed(() => allMappedAgents.value.filter(item => item.teammateOnly).length)
const agentPreviews = computed<any[]>(() => preview.value?.agents ?? [])
const agentPreviewById = computed(() => new Map(agentPreviews.value.map(item => [String(item.agentId), item])))
const changedAgentCount = computed(() => agentPreviews.value.filter(item => item.hasChanges).length)
const skippedAgents = computed<any[]>(() => preview.value?.skippedAgents ?? [])
const warnings = computed<string[]>(() => preview.value?.warnings ?? [])
const hasDriveDiscsInSnapshot = computed(() => Array.isArray(parsedInput.value?.driveDiscs))
const snapshotDriveDiscCount = computed(() => (
  Array.isArray(parsedInput.value?.driveDiscs) ? parsedInput.value.driveDiscs.length : 0
))
const isEmptyDriveDiscSnapshot = computed(() => (
  hasDriveDiscsInSnapshot.value && snapshotDriveDiscCount.value === 0
))
const showOptionsBar = computed(() => Boolean(
  parsedInput.value
  && hasDriveDiscsInSnapshot.value
  && !wrongEntryGuidance.value
  && (preview.value || error.value),
))
const canConfirmImport = computed(() => !controlsLocked.value && Boolean(plan.value) && Boolean(plan.value?.preview?.hasChanges))

watch(() => planning.value || applying.value || exporting.value || refreshing.value, locked => {
  emit("busyChange", locked)
}, { immediate: true })

watch(isEmptyDriveDiscSnapshot, empty => {
  if (empty) removeMissing.value = false
})

const SKILL_LABELS: Record<string, string> = {
  basic: "普攻",
  dodge: "闪避",
  assist: "支援",
  special: "特殊",
  chain: "连携",
}

const DISC_MODE_LABELS: Record<string, string> = {
  loadout: "套装方案",
  manual: "自选驱动盘",
  optimized: "优化结果",
}

function knownAgentFor(agentId: string) {
  return catalogStore.knownAgents.find((item: any) => String(item?.id ?? "") === String(agentId ?? "")) ?? null
}

function previewForAgent(agentId: string) {
  const id = String(agentId ?? "")
  return agentPreviewById.value.get(id) ?? baselineAgentPreviewById.value.get(id) ?? null
}

function wEngineNameFor(raw: string): string {
  const value = String(raw ?? "").trim()
  if (!value || value === "未设置" || value === "未装备" || value === "未导入") return value || "未设置"
  const found = catalogStore.wEngines.find((item: any) => String(item?.id ?? "") === value)
  return found ? labelOf(found) : value
}

function formatSkillMapText(raw: string): string {
  const text = String(raw ?? "").trim()
  if (!text || text === "未设置" || text === "未导入") return text || "未设置"
  if (!text.startsWith("{")) return text
  try {
    const parsed = JSON.parse(text)
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return text
    const parts = Object.entries(parsed)
      .filter(([, level]) => level != null && level !== "")
      .map(([key, level]) => `${SKILL_LABELS[key] ?? key} ${level}`)
    return parts.length ? parts.join(" · ") : "未设置"
  } catch {
    return text
  }
}

function formatChangeValue(field: string, value: unknown): string {
  const text = String(value ?? "").trim()
  if (!text || text === "未设置" || text === "未导入") return text || "未设置"
  if (field === "skillLevels") return formatSkillMapText(text)
  if (field === "wEngineId") return wEngineNameFor(text)
  if (field === "discMode") return DISC_MODE_LABELS[text] ?? text
  if (field === "coreSkillLevel" && text === "none") return "未解锁"
  if (field === "selectedLoadoutId" && /^(snapshot-loadout:|enka-loadout:)/i.test(text)) return "导入配装"
  return text
}

function resetPreview() {
  planGeneration += 1
  planning.value = false
  plan.value = null
  lastPreview.value = null
  wrongEntryGuidance.value = null
  baselineChangedAgentIds.value = []
  baselineAgentPreviewById.value = new Map()
  error.value = ""
  statusNotice.value = ""
}

function handleJsonTextUpdate(value: string) {
  jsonText.value = value ?? ""
  planGeneration += 1
  planning.value = false
  plan.value = null
  lastPreview.value = null
  parsedInput.value = null
  wrongEntryGuidance.value = null
  baselineChangedAgentIds.value = []
  baselineAgentPreviewById.value = new Map()
  error.value = ""
  statusNotice.value = ""
}

function navigateToGuidance(targetRoute?: string) {
  if (!targetRoute) return
  emit("navigateGuidance", targetRoute)
  if (instance?.vnode.props?.onNavigateGuidance) return
  if (router) {
    void router.push(targetRoute)
  } else if (typeof window !== "undefined") {
    window.location.assign(targetRoute)
  }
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
  const generation = ++planGeneration
  plan.value = null
  planning.value = true
  error.value = ""
  statusNotice.value = ""
  try {
    await ensureCatalogReady()
    if (generation !== planGeneration) return
    const expectedOwnerId = accountStore.currentOwnerId
    const nextPlan = await planAccountSnapshotImport({
      input: parsedInput.value,
      catalog: catalogStore.catalog,
      ownerId: expectedOwnerId ?? undefined,
      selectedAgentIds: preserveSelection ? selectedAgentIds.value : null,
      includeDriveDiscs: includeDriveDiscs.value,
      removeMissing: includeDriveDiscs.value && !isEmptyDriveDiscSnapshot.value && removeMissing.value,
      requireCurrentOwner: true,
    })
    if (generation !== planGeneration || accountStore.currentOwnerId !== expectedOwnerId) return
    plan.value = nextPlan
    lastPreview.value = nextPlan.preview ?? null
    if (!preserveSelection) {
      const fullAgentPreviews = nextPlan.preview?.agents ?? []
      baselineChangedAgentIds.value = fullAgentPreviews
        .filter((item: any) => item?.hasChanges)
        .map((item: any) => String(item.agentId))
      baselineAgentPreviewById.value = new Map(
        fullAgentPreviews.map((item: any) => [String(item.agentId), item]),
      )
      selectedAgentIds.value = (nextPlan.preview?.allMappedAgents ?? []).map((item: any) => String(item.agentId))
    }
  } catch (failure) {
    if (generation !== planGeneration) return
    plan.value = null
    lastPreview.value = null
    error.value = failure instanceof Error ? failure.message : String(failure)
  } finally {
    if (generation === planGeneration) {
      planning.value = false
    }
  }
}

async function previewTextInput() {
  resetPreview()
  removeMissing.value = false
  const raw = jsonText.value.trim()
  const classification = classifyCalculatorJson(raw)
  if (classification.kind === "empty") {
    parsedInput.value = null
    error.value = "请先选择 JSON 文件，或粘贴账号文件内容。"
    return
  }
  if (classification.kind === "invalid-json") {
    parsedInput.value = null
    error.value = `文件不是有效的 JSON 格式：${classification.message}`
    return
  }
  if (classification.kind !== "account-snapshot") {
    const guidance = wrongEntryGuidanceFor(classification, "account-snapshot")
    if (guidance.blocked) {
      parsedInput.value = null
      wrongEntryGuidance.value = guidance
      return
    }
    parsedInput.value = "parsed" in classification ? classification.parsed : null
  } else {
    parsedInput.value = classification.parsed
  }
  includeDriveDiscs.value = Array.isArray(parsedInput.value?.driveDiscs)
  removeMissing.value = false
  await rebuildPlan(false)
}

function triggerFilePicker() {
  if (controlsLocked.value) return
  fileInputRef.value?.click()
}

async function loadJsonFile(file: File | null | undefined) {
  if (!file) return
  planGeneration += 1
  plan.value = null
  lastPreview.value = null
  wrongEntryGuidance.value = null
  removeMissing.value = false
  loadedFileName.value = file.name
  try {
    jsonText.value = await file.text()
    await previewTextInput()
  } catch (failure) {
    error.value = failure instanceof Error ? failure.message : String(failure)
  }
}

async function handleFileSelect(event: Event) {
  const inputEl = event.target as HTMLInputElement
  const file = inputEl.files?.[0]
  try {
    await loadJsonFile(file)
  } finally {
    inputEl.value = ""
  }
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

async function handleDrop(event: DragEvent) {
  isDragging.value = false
  if (controlsLocked.value) return
  const file = event.dataTransfer?.files?.[0]
  await loadJsonFile(file)
}

function toggleAgentSelection(agentId: string, checked: boolean) {
  const next = new Set(selectedAgentIds.value)
  if (checked) next.add(agentId)
  else next.delete(agentId)
  selectedAgentIds.value = [...next]
  void rebuildPlan(true)
}

function selectAllAgents() {
  selectedAgentIds.value = allMappedAgents.value.map(item => String(item.agentId))
  void rebuildPlan(true)
}

function selectChangedAgentsOnly() {
  selectedAgentIds.value = [...baselineChangedAgentIds.value]
  void rebuildPlan(true)
}

function clearAgentSelection() {
  selectedAgentIds.value = []
  void rebuildPlan(true)
}

function handleIncludeDriveDiscsChange(checked: boolean) {
  includeDriveDiscs.value = checked
  if (!checked) removeMissing.value = false
  if (parsedInput.value) void rebuildPlan(true)
}

function handleRemoveMissingChange(checked: boolean) {
  if (isEmptyDriveDiscSnapshot.value) {
    removeMissing.value = false
    return
  }
  removeMissing.value = checked
  if (parsedInput.value) void rebuildPlan(true)
}

function clearDraft() {
  planGeneration += 1
  planning.value = false
  loadedFileName.value = ""
  jsonText.value = ""
  parsedInput.value = null
  plan.value = null
  lastPreview.value = null
  wrongEntryGuidance.value = null
  baselineChangedAgentIds.value = []
  baselineAgentPreviewById.value = new Map()
  error.value = ""
  statusNotice.value = ""
  selectedAgentIds.value = []
  includeDriveDiscs.value = true
  removeMissing.value = false
}

async function confirmImport() {
  if (!canConfirmImport.value || !plan.value) return
  const startGeneration = refreshGeneration
  const frozenPlan = plan.value
  applying.value = true
  error.value = ""
  statusNotice.value = ""
  try {
    const result = await applyAccountSnapshotImportPlan(frozenPlan, { requireCurrentOwner: true })
    if (startGeneration !== refreshGeneration && result?.isNoop) return
    if (result?.isNoop) {
      statusNotice.value = "当前账号数据已是最新，无需更改。"
      message.info(statusNotice.value)
      return
    }
    const committedOwnerId = String(frozenPlan?.ownerId ?? accountStore.currentOwnerId ?? "").trim()
    broadcastAppDataSync("import-committed", { ownerId: committedOwnerId || undefined })
    if (startGeneration !== refreshGeneration) return
    const discSummary = frozenPlan.preview?.driveDiscs?.summary
    const updatedCount = (frozenPlan.preview?.agents ?? []).filter((item: any) => item.hasChanges).length
    planGeneration += 1
    plan.value = null
    lastPreview.value = null
    parsedInput.value = null
    wrongEntryGuidance.value = null
    baselineChangedAgentIds.value = []
    baselineAgentPreviewById.value = new Map()
    jsonText.value = ""
    loadedFileName.value = ""
    removeMissing.value = false
    pasteExpanded.value = false
    const refreshed = await reloadSnapshot(committedOwnerId)
    if (refreshed === "switched") return
    if (refreshed === "failed") {
      message.warning("导入已提交，但页面刷新失败。")
      committedSnapshot = result
      return
    }
    const summaryText = `导入完成：新增 ${discSummary?.added ?? 0} 张盘、更新 ${discSummary?.updated ?? 0} 张盘，更新 ${updatedCount} 个角色`
    statusNotice.value = summaryText
    message.success(summaryText)
    emit("imported", result)
  } catch (failure) {
    if (startGeneration === refreshGeneration) error.value = failure instanceof Error ? failure.message : String(failure)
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
    message.success(`已导出账号文件：${exported.payload.driveDiscs.length} 张驱动盘，${exported.payload.agents.length} 个角色`)
  } catch (failure) {
    error.value = failure instanceof Error ? failure.message : String(failure)
  } finally {
    if (objectUrl) URL.revokeObjectURL(objectUrl)
    exporting.value = false
  }
}

watch(() => accountStore.currentOwnerId, (nextOwnerId, prevOwnerId) => {
  refreshGeneration += 1
  refreshing.value = false
  refreshOwner.value = ""
  committedSnapshot = undefined
  if (!nextOwnerId || nextOwnerId === prevOwnerId) return
  planGeneration += 1
  planning.value = false
  removeMissing.value = false
  baselineChangedAgentIds.value = []
  baselineAgentPreviewById.value = new Map()
  if (plan.value || lastPreview.value || parsedInput.value) {
    plan.value = null
    lastPreview.value = null
    if (parsedInput.value && !applying.value) {
      void rebuildPlan(false)
    } else {
      statusNotice.value = "当前账号已切换，请重新预览后再确认导入。"
    }
  }
}, { flush: "sync" })

watch(() => props.initialText, value => {
  const next = String(value ?? "")
  if (next && (next !== jsonText.value || !plan.value)) {
    pasteExpanded.value = true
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
    :aria-labelledby="compact ? undefined : 'account-snapshot-title'"
    :aria-label="compact ? '单账号数据文件（JSON）' : undefined"
    @dragover.prevent="handleDragOver"
    @dragleave="handleDragLeave"
    @drop.prevent="handleDrop"
  >
    <NCard size="small" class="snapshot-card" :class="{ 'is-dragging': isDragging }">
      <div class="snapshot-header">
        <div class="snapshot-heading">
          <h2 v-if="!compact" id="account-snapshot-title" class="snapshot-title">单账号数据文件（JSON）</h2>
          <p class="snapshot-subtitle">
            导入或导出当前账号的驱动盘与角色养成配置（不含其他账号与自定义 Buff 循环）。
          </p>
        </div>
        <div class="snapshot-header-actions">
          <input
            ref="fileInputRef"
            type="file"
            accept=".json,application/json"
            class="snapshot-file-input"
            aria-label="选择账号快照 JSON 文件"
            :disabled="controlsLocked"
            @change="handleFileSelect"
          >
          <NButton
            type="primary"
            secondary
            :loading="planning"
            :disabled="controlsLocked"
            data-testid="snapshot-pick-file-btn"
            @click="triggerFilePicker"
          >
            <template #icon><Upload :size="16" /></template>
            选择 JSON 文件
          </NButton>
          <NButton
            :loading="exporting"
            :disabled="controlsLocked"
            data-testid="snapshot-export-btn"
            @click="exportSnapshot"
          >
            <template #icon><Download :size="16" /></template>
            导出账号文件
          </NButton>
          <DriveDiscImportUndo v-if="showUndo" label="撤销文件导入" :only-kinds="['account-snapshot']" />
        </div>
      </div>

      <div class="snapshot-body">
        <div class="snapshot-secondary-bar">
          <ExpandToggle
            :expanded="pasteExpanded"
            label="直接粘贴 JSON 文本"
            expanded-label="收起粘贴框"
            data-testid="snapshot-toggle-paste"
            @toggle="pasteExpanded = !pasteExpanded"
          />
          <span class="snapshot-meta">
            {{ isDragging ? "松开鼠标即可读取文件" : loadedFileName ? `当前文件：${loadedFileName}` : "也可直接把 .json 文件拖到这张卡片里" }}
          </span>
        </div>

        <div v-if="pasteExpanded" class="snapshot-paste-box">
          <div class="notranslate" translate="no">
            <NInput
              :value="jsonText"
              type="textarea"
              aria-label="账号快照 JSON 内容"
              placeholder="在此粘贴账号文件 JSON 内容，然后点击下方「解析预览」"
              :autosize="{ minRows: 4, maxRows: 10 }"
              :disabled="controlsLocked"
              @update:value="handleJsonTextUpdate"
            />
          </div>
          <div class="snapshot-toolbar">
            <NButton
              type="primary"
              secondary
              size="small"
              :loading="planning"
              :disabled="controlsLocked || !jsonText.trim()"
              @click="previewTextInput"
            >
              <template #icon><Eye :size="15" /></template>
              解析预览
            </NButton>
            <NButton v-if="jsonText || plan || wrongEntryGuidance" size="small" quaternary :disabled="controlsLocked" @click="clearDraft">
              清空
            </NButton>
          </div>
        </div>

        <NAlert
          v-if="wrongEntryGuidance"
          type="warning"
          :title="wrongEntryGuidance.title || '文件类型不匹配'"
          data-testid="snapshot-wrong-entry-guidance"
        >
          <div class="snapshot-guidance-body">
            <p v-if="wrongEntryGuidance.message">{{ wrongEntryGuidance.message }}</p>
            <NButton
              v-if="wrongEntryGuidance.actionLabel && wrongEntryGuidance.targetRoute"
              size="small"
              type="primary"
              secondary
              data-testid="snapshot-wrong-entry-action"
              @click="navigateToGuidance(wrongEntryGuidance.targetRoute)"
            >
              {{ wrongEntryGuidance.actionLabel }} →
            </NButton>
          </div>
        </NAlert>
        <NAlert v-if="refreshOwner" type="warning" title="导入已提交，但页面刷新失败。">
          <NButton size="small" secondary :loading="refreshing" @click="reloadSnapshot(refreshOwner)">重新加载</NButton>
        </NAlert>
        <NAlert v-if="error" type="error" :title="error" />
        <NAlert v-if="statusNotice" type="success" :title="statusNotice" />

        <div v-if="showOptionsBar" class="snapshot-options" data-testid="snapshot-options-bar">
          <NCheckbox
            :checked="includeDriveDiscs"
            :disabled="controlsLocked"
            @update:checked="handleIncludeDriveDiscsChange"
          >
            导入驱动盘
          </NCheckbox>
          <NCheckbox
            v-if="includeDriveDiscs"
            :checked="removeMissing"
            :disabled="controlsLocked || isEmptyDriveDiscSnapshot"
            data-testid="snapshot-remove-missing-checkbox"
            @update:checked="handleRemoveMissingChange"
          >
            同步移除本次文件中未出现的旧驱动盘
          </NCheckbox>
          <span
            v-if="includeDriveDiscs && isEmptyDriveDiscSnapshot"
            class="snapshot-option-hint"
            data-testid="snapshot-empty-discs-hint"
          >
            文件含 0 张驱动盘，已禁用覆盖移除以防清空本地库存
          </span>
        </div>

        <div v-if="preview" class="snapshot-preview" data-testid="snapshot-preview">
          <div class="snapshot-summary-grid">
            <div class="snapshot-metric-card" data-layout-field>
              <span class="snapshot-metric-label">驱动盘</span>
              <strong class="snapshot-metric-value">
                {{ preview.includeDriveDiscs ? `${preview.driveDiscs.currentCount} → ${preview.driveDiscs.nextCount} 张` : "本次不导入" }}
              </strong>
              <div v-if="preview.includeDriveDiscs" class="snapshot-stats">
                <NTag type="success" size="small" round>新增 {{ preview.driveDiscs.summary.added }}</NTag>
                <NTag type="info" size="small" round>更新 {{ preview.driveDiscs.summary.updated }}</NTag>
                <NTag size="small" round>未变 {{ preview.driveDiscs.summary.skipped }}</NTag>
                <NTag v-if="preview.driveDiscs.summary.removed" type="warning" size="small" round>移除 {{ preview.driveDiscs.summary.removed }}</NTag>
              </div>
            </div>
            <div class="snapshot-metric-card" data-layout-field>
              <span class="snapshot-metric-label">角色与队友</span>
              <strong class="snapshot-metric-value">
                已选 {{ selectedAgentIds.length }} / {{ allMappedAgents.length }} 个
              </strong>
              <div class="snapshot-stats">
                <NTag type="info" size="small" round>待更新 {{ changedAgentCount }} 个</NTag>
                <NTag v-if="teammateOnlyMappedCount" type="success" size="small" round>含队友联动 {{ teammateOnlyMappedCount }} 个</NTag>
                <NTag v-if="skippedAgents.length" type="warning" size="small" round>未收录跳过 {{ skippedAgents.length }} 个</NTag>
              </div>
            </div>
          </div>

          <NAlert
            v-if="preview.uidMismatch"
            type="warning"
            title="文件里的游戏 UID 与当前账号历史不一致"
          >
            文件记录的游戏 UID 为 {{ preview.uidMismatch.incomingUid }}，当前账号此前关联过 {{ preview.uidMismatch.existingUids.join("、") }}，请确认没有切错账号后再导入。
          </NAlert>
          <NAlert
            v-if="skippedAgents.length"
            type="warning"
            :title="`有 ${skippedAgents.length} 个未收录角色已自动跳过：${skippedAgents.map(a => a.name).join('、')}`"
          />
          <NAlert
            v-for="(warning, idx) in warnings"
            :key="`snap-warn-${idx}`"
            type="warning"
            :title="warning"
          />

          <div v-if="allMappedAgents.length" class="snapshot-agents-section">
            <div class="snapshot-agents-toolbar">
              <span class="snapshot-section-label">角色明细</span>
              <div class="snapshot-agents-quick-actions">
                <NButton size="tiny" quaternary :disabled="controlsLocked" @click="selectAllAgents">全选</NButton>
                <NButton size="tiny" quaternary :disabled="controlsLocked" @click="selectChangedAgentsOnly">仅选有变更</NButton>
                <NButton size="tiny" quaternary :disabled="controlsLocked" @click="clearAgentSelection">全不选</NButton>
              </div>
            </div>
            <div class="snapshot-agents">
              <details
                v-for="agent in allMappedAgents"
                :key="agent.agentId"
                class="snapshot-agent-card"
                :open="allMappedAgents.length <= 3 && Boolean(previewForAgent(agent.agentId)?.hasChanges)"
              >
                <summary class="snapshot-agent-head">
                  <div class="snapshot-agent-left">
                    <span class="snapshot-agent-check" @click.stop>
                      <NCheckbox
                        :checked="selectedAgentIds.includes(agent.agentId)"
                        :disabled="controlsLocked"
                        :aria-label="`选择导入 ${agent.agentName}`"
                        @update:checked="checked => toggleAgentSelection(agent.agentId, checked)"
                      />
                    </span>
                    <ChevronRight class="snapshot-agent-chevron" :size="15" aria-hidden="true" />
                    <ImageAvatar :src="thumbnailForAgent(knownAgentFor(agent.agentId))" :name="agent.agentName" :size="24" round />
                    <strong>{{ agent.agentName }}</strong>
                    <NTag v-if="agent.teammateOnly" size="small" type="info" round>队友联动</NTag>
                  </div>
                  <div class="snapshot-agent-tags">
                    <template v-if="selectedAgentIds.includes(agent.agentId)">
                      <NTag
                        v-if="previewForAgent(agent.agentId)?.hasChanges"
                        size="small"
                        type="warning"
                        round
                      >
                        变更 {{ previewForAgent(agent.agentId)?.changes.length }} 项
                      </NTag>
                      <NTag v-else size="small" round>无变更</NTag>
                    </template>
                    <template v-else>
                      <NTag
                        v-if="previewForAgent(agent.agentId)?.hasChanges"
                        size="small"
                        round
                      >
                        已跳过 · 有 {{ previewForAgent(agent.agentId)?.changes.length }} 项变更
                      </NTag>
                      <NTag v-else size="small" round>已跳过</NTag>
                    </template>
                  </div>
                </summary>
                <div class="snapshot-agent-body">
                  <dl
                    v-if="previewForAgent(agent.agentId)?.changes?.length"
                    class="snapshot-change-grid"
                  >
                    <div
                      v-for="(change, cIdx) in previewForAgent(agent.agentId).changes"
                      :key="`${agent.agentId}-${change.field}-${cIdx}`"
                      class="snapshot-change-row"
                    >
                      <dt class="snapshot-change-label">{{ change.label }}</dt>
                      <dd class="snapshot-change-values">
                        <span class="snapshot-change-before">{{ formatChangeValue(change.field, change.before) }}</span>
                        <span class="snapshot-change-arrow" aria-hidden="true">→</span>
                        <span class="snapshot-change-after">{{ formatChangeValue(change.field, change.after) }}</span>
                      </dd>
                    </div>
                  </dl>
                  <p v-else class="snapshot-meta">当前账号中该角色的数据与文件一致，无需修改。</p>
                </div>
              </details>
            </div>
          </div>

          <div class="snapshot-actions">
            <NButton :disabled="controlsLocked" @click="clearDraft">取消</NButton>
            <NButton
              type="primary"
              :loading="applying"
              :disabled="!canConfirmImport"
              data-testid="snapshot-confirm-import-btn"
              @click="confirmImport"
            >
              <template #icon><Upload :size="16" /></template>
              确认导入
            </NButton>
            <span v-if="!planning && !preview.hasChanges" class="snapshot-meta">当前账号与文件内容完全一致，没有需要更新的数据。</span>
          </div>
        </div>
      </div>
    </NCard>
  </section>
</template>

<style scoped>
.snapshot-panel {
  min-width: 0;
}

.snapshot-card {
  transition: border-color 0.15s ease, background-color 0.15s ease;
}

.snapshot-card.is-dragging {
  border-color: var(--app-blue);
  border-style: dashed;
  background: var(--app-blue-soft);
}

.snapshot-header {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px 16px;
}

.snapshot-heading {
  flex: 1 1 300px;
  min-width: 0;
}

.snapshot-title {
  margin: 0 0 4px;
  font-size: 16px;
  font-weight: 600;
  line-height: 1.4;
  color: var(--app-text);
}

.snapshot-subtitle {
  margin: 0;
  font-size: 13px;
  line-height: 1.55;
  color: var(--app-muted);
  overflow-wrap: anywhere;
}

.snapshot-header-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}

.snapshot-file-input {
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

.snapshot-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-top: 12px;
  min-width: 0;
}

.snapshot-secondary-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  padding-top: 10px;
  border-top: 1px solid var(--app-border);
}

.snapshot-paste-box {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}

.snapshot-toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}

.snapshot-preview {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding-top: 12px;
  border-top: 1px solid var(--app-border);
  min-width: 0;
}

.snapshot-summary-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  min-width: 0;
}

.snapshot-metric-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 12px;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius-sm);
  background: var(--app-panel-muted);
  min-width: 0;
}

.snapshot-metric-label {
  font-size: 12px;
  color: var(--app-muted);
}

.snapshot-metric-value {
  font-size: 15px;
  font-weight: 650;
  color: var(--app-text);
  font-variant-numeric: tabular-nums;
}

.snapshot-guidance-body {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
}

.snapshot-guidance-body p {
  margin: 0;
  flex: 1 1 240px;
  min-width: 0;
  font-size: 13px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.snapshot-options,
.snapshot-stats,
.snapshot-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 12px;
  align-items: center;
  font-variant-numeric: tabular-nums;
}

.snapshot-option-hint {
  font-size: 12px;
  color: var(--app-muted);
  line-height: 1.4;
}

.snapshot-agents-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}

.snapshot-agents-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.snapshot-section-label {
  font-size: 13px;
  font-weight: 600;
  color: var(--app-text-secondary);
}

.snapshot-agents-quick-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.snapshot-agents {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 360px;
  overflow: auto;
  min-width: 0;
}

.snapshot-agent-card {
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius-sm);
  background: var(--app-surface);
  min-width: 0;
}

.snapshot-agent-head {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  list-style: none;
  cursor: pointer;
}

.snapshot-agent-head::-webkit-details-marker {
  display: none;
}

.snapshot-agent-left {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.snapshot-agent-check {
  display: inline-flex;
  align-items: center;
}

.snapshot-agent-chevron {
  color: var(--app-muted);
  transition: transform 0.15s ease;
  flex: 0 0 auto;
}

.snapshot-agent-card[open] .snapshot-agent-chevron {
  transform: rotate(90deg);
}

.snapshot-agent-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
}

.snapshot-agent-body {
  padding: 8px 12px 10px 42px;
  border-top: 1px solid var(--app-border);
  background: var(--app-panel-muted);
}

.snapshot-change-grid {
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.snapshot-change-row {
  display: grid;
  grid-template-columns: 88px minmax(0, 1fr);
  gap: 8px;
  align-items: baseline;
  font-size: 13px;
}

.snapshot-change-label {
  color: var(--app-muted);
  font-weight: 500;
}

.snapshot-change-values {
  margin: 0;
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 6px;
  min-width: 0;
  overflow-wrap: anywhere;
}

.snapshot-change-before {
  color: var(--app-muted);
}

.snapshot-change-arrow {
  color: var(--app-faint);
}

.snapshot-change-after {
  color: var(--app-text);
  font-weight: 600;
}

.snapshot-meta {
  margin: 0;
  font-size: 12px;
  color: var(--app-muted);
}

@container (max-width: 560px) {
  .snapshot-summary-grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .snapshot-agent-body {
    padding-left: 12px;
  }

  .snapshot-change-row {
    grid-template-columns: minmax(0, 1fr);
    gap: 2px;
  }
}
</style>
