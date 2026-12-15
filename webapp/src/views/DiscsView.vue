<script setup lang="ts">
import DriveDiscSubStatLine from "@/components/DriveDiscSubStatLine.vue"
import { computed, h, inject, onMounted, onActivated, onDeactivated, onBeforeUnmount, ref, watch } from "vue"
import { routeLocationKey } from "vue-router"
import { NAlert, NButton, NCheckbox, NDrawer, NDrawerContent, NInput, NInputNumber, NModal, NSelect, NTag, useMessage } from "naive-ui"
import { Ban, Download, FileText, LockKeyhole, Plus, Radar, Radio, Upload, X } from "lucide-vue-next"
import AccountSnapshotImportPanel from "@/components/AccountSnapshotImportPanel.vue"
import ConfirmDialog from "@/components/ConfirmDialog.vue"
import DriveDiscConflictResolver from "@/components/DriveDiscConflictResolver.vue"
import DriveDiscImportUndo from "@/components/DriveDiscImportUndo.vue"
import DriveDiscPickerModal from "@/components/DriveDiscPickerModal.vue"
import DriveDiscPagination from "@/components/DriveDiscPagination.vue"
import { useDriveDiscPagination, usePersistedPageSize } from "@/utils/driveDiscPagination"
import DriveDiscSourceTags from "@/components/DriveDiscSourceTags.vue"
import DriveDiscSlotCard from "@/components/DriveDiscSlotCard.vue"
import ExpandToggle from "@/components/ExpandToggle.vue"
import type { GameImportTab } from "@/components/GameImportModal.vue"
import ImageAvatar from "@/components/ImageAvatar.vue"
import OcrScannerPanel from "@/components/OcrScannerPanel.vue"
import WorkbenchSegmentedControl from "@/components/workbench/WorkbenchSegmentedControl.vue"
import { ATTRIBUTE_ORDER, canonicalFilterAttribute, SPECIALTY_ORDER } from "@/utils/agentTaxonomy"
import { attributeLabel, formatDriveDiscStat, formatNumber, labelOf, specialtyLabel, statLabel } from "@/utils/format"
import { thumbnailForAgent, thumbnailForDriveDiscSet } from "@/utils/assets"
import { driveDiscDisplayId, driveDiscScannerSequence } from "@/utils/driveDiscProvenance"
import { useAppConfigStore } from "@/stores/app-config"
import { useCatalogStore } from "@/stores/catalog"
import { useInventoryStore } from "@/stores/inventory"
import { useAccountStore } from "@/stores/account"
import { usePacketCaptureStore } from "@/stores/packet-capture"
import { isAccountSnapshotPayload } from "@core/account-import/index.js"
import {
  driveDiscReservationStateForLoadout,
  driveDiscUsageStateForAgent,
  resolveDriveDiscDisplaySetName,
} from "@core/inventory-model.js"
import { DRIVE_DISC_STORE_BUSY } from "@runtime/drive-disc-import-lock"
import { DRIVE_DISC_STORAGE_TIMEOUT } from "@runtime/local-store.js"

const catalogStore = useCatalogStore()
const appConfigStore = useAppConfigStore()
const inventoryStore = useInventoryStore()
const accountStore = useAccountStore()
const packetCaptureStore = usePacketCaptureStore()
defineOptions({ name: "DiscsView" })
const pageActive = ref(true)
const route = inject(routeLocationKey, null)
const message = useMessage()
// 仓库每页数量可选（5 / 10 / 20 / 50），默认 5，并记住上次的选择
const { pageSize: discPageSizeSetting, pageSizeOptions: discPageSizeOptions } = usePersistedPageSize("zzz-calculator.webapp.discs.pageSize.v2")
const { page: discPage, pageSize: discPageSize, pagedItems: pagedDiscs } = useDriveDiscPagination(computed(() => inventoryStore.filteredDriveDiscs), discPageSizeSetting)
const ALL_PRESET_AGENTS = "__all__"
const PRESET_PAGE_SIZE = 12

const activeSection = ref<"inventory" | "presets">(route?.query?.tab === "presets" ? "presets" : "inventory")
watch(() => route?.query?.tab, tab => {
  if (tab === "presets") activeSection.value = "presets"
  else if (tab === "inventory") activeSection.value = "inventory"
})
const sectionOptions = computed(() => [
  { label: `驱动盘库存（${inventoryStore.driveDiscs.length}）`, value: "inventory" },
  { label: `套装预设（${inventoryStore.loadouts.length}）`, value: "presets" },
])

function canonicalPresetAttribute(raw: unknown): string {
  const value = String(raw ?? "").trim()
  if (value === "auric_ink") return "ether"
  return canonicalFilterAttribute(value)
}

const presetAgentId = ref<string>(ALL_PRESET_AGENTS)
const presetSpecialty = ref<string>("")
const presetAttribute = ref<string>("")
const presetSearch = ref<string>("")
const presetPage = ref<number>(1)
const expandedLoadoutIds = ref<Set<string>>(new Set())
const collapsedLoadoutIds = ref<Set<string>>(new Set())

const presetAgentOptions = computed(() => {
  const counts = new Map<string, number>()
  for (const loadout of inventoryStore.loadouts) {
    const id = String(loadout.agentId ?? "")
    counts.set(id, (counts.get(id) ?? 0) + 1)
  }
  // Include unknown and unassigned agents so existing presets remain accessible.
  return [
    { value: ALL_PRESET_AGENTS, label: `全部角色（${inventoryStore.loadouts.length} 套）` },
    ...Array.from(counts, ([value, count]) => ({ value, label: `${agentName(value)}（${count} 套）` })),
  ]
})
const presetSpecialtyOptions = computed(() => {
  const seen = new Set<string>()
  for (const loadout of inventoryStore.loadouts) {
    const specialty = String(agentForId(loadout.agentId)?.specialty ?? "").trim()
    if (specialty) seen.add(specialty)
  }
  const ordered = [...seen].sort((left, right) => {
    const leftIdx = (SPECIALTY_ORDER as readonly string[]).indexOf(left)
    const rightIdx = (SPECIALTY_ORDER as readonly string[]).indexOf(right)
    if (leftIdx >= 0 && rightIdx >= 0) return leftIdx - rightIdx
    if (leftIdx >= 0) return -1
    if (rightIdx >= 0) return 1
    return specialtyLabel(left).localeCompare(specialtyLabel(right), "zh-CN")
  })
  return [
    { value: "", label: "全部职业" },
    ...ordered.map(value => ({ value, label: specialtyLabel(value) })),
  ]
})
const presetAttributeOptions = computed(() => {
  const seen = new Set<string>()
  for (const loadout of inventoryStore.loadouts) {
    const attribute = canonicalPresetAttribute(agentForId(loadout.agentId)?.attribute)
    if (attribute) seen.add(attribute)
  }
  const ordered = [...seen].sort((left, right) => {
    const leftIdx = (ATTRIBUTE_ORDER as readonly string[]).indexOf(left)
    const rightIdx = (ATTRIBUTE_ORDER as readonly string[]).indexOf(right)
    if (leftIdx >= 0 && rightIdx >= 0) return leftIdx - rightIdx
    if (leftIdx >= 0) return -1
    if (rightIdx >= 0) return 1
    return attributeLabel(left).localeCompare(attributeLabel(right), "zh-CN")
  })
  return [
    { value: "", label: "全部属性" },
    ...ordered.map(value => ({ value, label: attributeLabel(value) })),
  ]
})
const hasActivePresetFilters = computed(() => (
  presetAgentId.value !== ALL_PRESET_AGENTS
  || Boolean(presetSpecialty.value)
  || Boolean(presetAttribute.value)
  || Boolean(presetSearch.value.trim())
))
function resetPresetFilters() {
  presetAgentId.value = ALL_PRESET_AGENTS
  presetSpecialty.value = ""
  presetAttribute.value = ""
  presetSearch.value = ""
}
watch(presetAgentOptions, options => {
  if (!options.some(option => option.value === presetAgentId.value)) {
    presetAgentId.value = ALL_PRESET_AGENTS
  }
}, { immediate: true, flush: "sync" })
watch(presetSpecialtyOptions, options => {
  if (presetSpecialty.value && !options.some(option => option.value === presetSpecialty.value)) {
    presetSpecialty.value = ""
  }
}, { flush: "sync" })
watch(presetAttributeOptions, options => {
  if (presetAttribute.value && !options.some(option => option.value === presetAttribute.value)) {
    presetAttribute.value = ""
  }
}, { flush: "sync" })
watch(presetAgentId, () => {
  expandedLoadoutIds.value = new Set()
  collapsedLoadoutIds.value = new Set()
  presetPage.value = 1
})
watch([presetSpecialty, presetAttribute, presetSearch], () => {
  presetPage.value = 1
})
const visibleLoadouts = computed(() => {
  const needle = presetSearch.value.trim().toLowerCase()
  return inventoryStore.loadouts.filter((loadout: any) => {
    if (presetAgentId.value !== ALL_PRESET_AGENTS && String(loadout.agentId ?? "") !== presetAgentId.value) {
      return false
    }
    const agent = agentForId(loadout.agentId)
    if (presetSpecialty.value && String(agent?.specialty ?? "") !== presetSpecialty.value) {
      return false
    }
    if (presetAttribute.value && canonicalPresetAttribute(agent?.attribute) !== presetAttribute.value) {
      return false
    }
    if (!needle) return true
    const setNames = loadoutSetSummary(loadout).map(item => item.name)
    const haystack = [
      loadoutDisplayName(loadout),
      agentName(loadout.agentId),
      String(loadout.agentId ?? ""),
      agent?.specialty ? specialtyLabel(agent.specialty) : "",
      agent?.attribute ? attributeLabel(agent.attribute) : "",
      ...setNames,
    ].join(" ").toLowerCase()
    return haystack.includes(needle)
  })
})
const presetTotalPages = computed(() => Math.max(1, Math.ceil(visibleLoadouts.value.length / PRESET_PAGE_SIZE)))
watch(presetTotalPages, total => {
  if (presetPage.value > total) presetPage.value = total
}, { flush: "sync" })
const pagedLoadouts = computed(() => {
  const start = (presetPage.value - 1) * PRESET_PAGE_SIZE
  return visibleLoadouts.value.slice(start, start + PRESET_PAGE_SIZE)
})
const isPresetAutoExpanded = computed(() => (
  presetAgentId.value !== ALL_PRESET_AGENTS || visibleLoadouts.value.length === 1
))
function isLoadoutExpanded(loadoutId: string): boolean {
  if (isPresetAutoExpanded.value) return !collapsedLoadoutIds.value.has(loadoutId)
  return expandedLoadoutIds.value.has(loadoutId)
}
function toggleLoadoutExpanded(loadoutId: string) {
  if (isPresetAutoExpanded.value) {
    const next = new Set(collapsedLoadoutIds.value)
    if (next.has(loadoutId)) next.delete(loadoutId)
    else next.add(loadoutId)
    collapsedLoadoutIds.value = next
    return
  }
  const next = new Set(expandedLoadoutIds.value)
  if (next.has(loadoutId)) next.delete(loadoutId)
  else next.add(loadoutId)
  expandedLoadoutIds.value = next
}
const allPagedLoadoutsExpanded = computed(() => (
  pagedLoadouts.value.length > 0 && pagedLoadouts.value.every((loadout: any) => isLoadoutExpanded(loadout.id))
))
function toggleAllPagedLoadouts() {
  const expand = !allPagedLoadoutsExpanded.value
  if (isPresetAutoExpanded.value) {
    const next = new Set(collapsedLoadoutIds.value)
    for (const loadout of pagedLoadouts.value) {
      if (expand) next.delete(loadout.id)
      else next.add(loadout.id)
    }
    collapsedLoadoutIds.value = next
    return
  }
  const next = new Set(expandedLoadoutIds.value)
  for (const loadout of pagedLoadouts.value) {
    if (expand) next.add(loadout.id)
    else next.delete(loadout.id)
  }
  expandedLoadoutIds.value = next
}
const reservationUiEnabled = computed(() => appConfigStore.driveDiscReservationsUiEnabled)
const exclusionUiEnabled = computed(() => reservationUiEnabled.value && appConfigStore.driveDiscExclusionsUiEnabled)
const packetCaptureUiEnabled = computed(() => appConfigStore.packetCaptureUiEnabled)
const gameImportBadgeText = computed(() => {
  if (packetCaptureStore.backgroundBadgeText) return packetCaptureStore.backgroundBadgeText
  if (inventoryStore.scanIsActive) return "扫描中"
  return ""
})

const SUB_STAT_LABELS: Record<string, string> = {
  hpFlat: "小生命（固定生命值）",
  atkFlat: "小攻击（固定攻击力）",
  defFlat: "小防御（固定防御力）",
  hpPct: "大生命（生命值%）",
  atkPct: "大攻击（攻击力%）",
  defPct: "大防御（防御力%）",
  critRate: "暴击率",
  critDmg: "暴击伤害",
  anomalyProficiency: "异常精通",
  penFlat: "穿透值",
}
const PERCENT_SUB_STATS = new Set(["hpPct", "atkPct", "defPct", "critRate", "critDmg"])
const ROLL_COUNT_OPTIONS = Array.from({ length: 6 }, (_, index) => ({
  label: `${index + 1} 个词条`,
  value: index + 1,
}))
const ROLL_EPSILON = 1e-6
const LOADOUT_SAVE_LOCK_TIMEOUT_MS = 5_000
const LOADOUT_SAVE_STORAGE_TIMEOUT_MS = 15_000

const selectedDisc = ref<any | null>(null)
const showDiscEditor = ref(false)
const discDraft = ref<any>({ mainStat: {}, subStats: [] })
const discSaving = ref(false)
const confirmDelete = ref(false)
const showDiscReservation = ref(false)
const reservationDisc = ref<any | null>(null)
const reservationAgentId = ref("")
const reservationSaving = ref(false)
const showReservationConflict = ref(false)
const reservationConflicts = ref<any[]>([])
const pendingReservationAction = ref<any | null>(null)
const showDiscExclusions = ref(false)
const exclusionDisc = ref<any | null>(null)
const exclusionAgentIds = ref<string[]>([])

const showLoadoutEditor = ref(false)
const loadoutDraft = ref<any>({ driveDiscIdsBySlot: {} })
const loadoutIsNew = ref(false)
const loadoutSaving = ref(false)
const loadoutSaveError = ref("")
const deleteLoadoutId = ref("")
const showLoadoutDiscPicker = ref(false)
const activeLoadoutDiscSlot = ref(0)

const showImport = ref(false)
const importText = ref("")
const removeMissing = ref(false)
const importError = ref("")
const confirmRemoveMissingImport = ref(false)
const pendingDangerImport = ref<"paste" | "">("")
const showAccountSnapshot = ref(false)
const accountSnapshotInitialText = ref("")

const showScan = ref(false)

function openGameImportModal(tab?: GameImportTab) {
  packetCaptureStore.openImportModal({ tab })
}

async function loadWarehouse() {
  await Promise.all([catalogStore.load(), inventoryStore.ensureLoaded(accountStore.currentOwnerId)])
  if (packetCaptureUiEnabled.value) {
    void packetCaptureStore.loadCaptureManifest()
  }
}
onMounted(loadWarehouse)
let activatedOnce = false
onActivated(() => {
  pageActive.value = true
  if (activatedOnce) void loadWarehouse()
  activatedOnce = true
})
watch(() => route?.name, name => {
  // Unmount teleported dialogs and their polling just as leaving an uncached
  // page did, but only after navigation succeeds (a guard may cancel it).
  if (name && name !== "discs") pageActive.value = false
}, { flush: "sync" })
onDeactivated(() => {
  pageActive.value = false
  for (const visible of [showDiscEditor, confirmDelete, showDiscReservation,
    showReservationConflict, showDiscExclusions, showLoadoutEditor,
    showLoadoutDiscPicker, showImport, confirmRemoveMissingImport, showScan]) {
    visible.value = false
  }
  deleteLoadoutId.value = ""
})

// 其他标签页可能已改写库存；切回本标签页时重新读取，替代原来的“刷新库存”按钮。
function reloadInventoryWhenVisible() {
  if (document.visibilityState === "visible") void inventoryStore.load()
}
onMounted(() => document.addEventListener("visibilitychange", reloadInventoryWhenVisible))
onBeforeUnmount(() => document.removeEventListener("visibilitychange", reloadInventoryWhenVisible))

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

watch(showImport, visible => {
  if (visible) {
    inventoryStore.clearImportPreview()
    importError.value = ""
  } else {
    inventoryStore.clearImportPreview()
  }
})

watch([importText, removeMissing], () => {
  inventoryStore.clearImportPreview()
})

const slotTabs = computed(() => [
  { name: "全部", value: 0, count: inventoryStore.driveDiscs.length },
  ...[1, 2, 3, 4, 5, 6].map(slot => ({
    name: `${slot}号位`,
    value: slot,
    count: inventoryStore.slotCounts[slot] ?? 0,
  })),
])

const setOptions = computed(() => catalogStore.driveDiscSets.map((set: any) => ({ label: labelOf(set), value: set.id, set })))
const inventorySetFilterOptions = computed(() => {
  const byId = new Map<string, { label: string, value: string, set: any }>()
  for (const set of catalogStore.driveDiscSets) {
    const id = String(set?.id ?? "").trim()
    if (!id) continue
    byId.set(id, { label: labelOf(set), value: id, set })
  }
  for (const disc of inventoryStore.driveDiscs) {
    const resolved = driveDiscSetForDisc(disc)
    const id = String(resolved?.id || disc?.setId || "").trim()
    if (!id || byId.has(id)) continue
    byId.set(id, { label: driveDiscSetName(disc), value: id, set: resolved })
  }
  return [...byId.values()].sort((left, right) => left.label.localeCompare(right.label, "zh-CN"))
})
function updateInventorySetFilter(value: Array<string | number> | null) {
  inventoryStore.setFilterIds = Array.isArray(value) ? value.map(String).filter(Boolean) : []
}
function renderSetOptionLabel(option: any) {
  const set = option?.set ?? catalogStore.driveDiscSets.find((item: any) => item.id === option?.value)
  const name = String(option?.label ?? labelOf(set) ?? option?.value ?? "未知套装")
  return h("span", { class: "discs-select-option-row" }, [
    h(ImageAvatar, { src: thumbnailForDriveDiscSet(set), name, size: 20, round: true, bare: true }),
    h("span", { class: "discs-select-option-text", title: name }, name),
  ])
}
function renderAgentOptionLabel(option: any) {
  const id = String(option?.value ?? "")
  const text = String(option?.label ?? id)
  const agent = id && id !== ALL_PRESET_AGENTS && !["reserved", "public"].includes(id) ? agentForId(id) : null
  if (!agent) return text
  return h("span", { class: "discs-select-option-row" }, [
    h(ImageAvatar, { src: thumbnailForAgent(agent), name: labelOf(agent), size: 20, round: true }),
    h("span", { class: "discs-select-option-text", title: text }, text),
  ])
}
const agentOptions = computed(() => catalogStore.knownAgents.map((agent: any) => ({
  label: agent.teammateOnly ? `${labelOf(agent)}（队友）` : labelOf(agent),
  value: agent.id,
})))
const restrictionStatusOptions = [
  { label: "全部限制状态", value: "" },
  { label: "可用", value: "available" },
  { label: "已锁定", value: "reserved" },
  { label: "已排除", value: "excluded" },
]
const restrictionAgentOptions = computed(() => {
  const ids = new Set<string>(catalogStore.knownAgents.map((agent: any) => String(agent.id)).filter(Boolean))
  for (const disc of inventoryStore.driveDiscs) {
    const reservedForAgentId = String(disc.reservedForAgentId ?? "").trim()
    if (reservedForAgentId) ids.add(reservedForAgentId)
    for (const agentId of Array.isArray(disc.excludedForAgentIds) ? disc.excludedForAgentIds : []) {
      const cleaned = String(agentId ?? "").trim()
      if (cleaned) ids.add(cleaned)
    }
  }
  return [
    { label: "全部角色", value: "" },
    ...[...ids]
      .map(id => ({ label: agentName(id), value: id }))
      .sort((left, right) => left.label.localeCompare(right.label, "zh-CN")),
  ]
})
const reservationFilterOptions = computed(() => {
  const options = [
    { label: "全部专属状态", value: "" },
    { label: "所有角色专属盘", value: "reserved" },
    { label: "公共驱动盘", value: "public" },
  ]
  const ids = [...new Set<string>(inventoryStore.driveDiscs
    .map((disc: any) => String(disc.reservedForAgentId ?? "").trim())
    .filter(Boolean))]
  for (const id of ids) {
    options.push({ label: agentName(id), value: id })
  }
  return options
})
const reservationAgentOptions = computed(() => {
  const options = [...agentOptions.value]
  const current = String(reservationDisc.value?.reservedForAgentId ?? "").trim()
  if (current && !options.some(option => option.value === current)) {
    options.push({ label: `未知角色（${current}）`, value: current })
  }
  return options
})
const exclusionAgentOptions = computed(() => {
  const options = restrictionAgentOptions.value.filter(option => option.value)
  for (const id of exclusionAgentIds.value) {
    if (!options.some(option => option.value === id)) {
      options.push({ label: agentName(id), value: id })
    }
  }
  return options
})
const statOptions = computed(() => Object.entries(catalogStore.meta?.statRules?.statDisplay ?? {})
  .map(([value]) => ({ label: statLabel(value, catalogStore.meta), value }))
  .sort((left, right) => left.label.localeCompare(right.label, "zh-CN")))
const subStatSteps = computed<Record<string, number>>(() => catalogStore.meta?.statRules?.driveDisc?.sRankSubStatBaseStep ?? {})
const allowedSubStatKeys = computed<string[]>(() => {
  const pool = catalogStore.meta?.statRules?.driveDisc?.subStatPool ?? []
  return pool.filter((stat: string) => Number(subStatSteps.value[stat]) > 0 && SUB_STAT_LABELS[stat])
})
const mainStatOptions = computed(() => {
  const slot = String(discDraft.value.partition ?? 1)
  const pool = catalogStore.meta?.statRules?.driveDisc?.mainStatPools?.[slot] ?? statOptions.value.map(item => item.value)
  return pool.map((value: string) => ({ label: statLabel(value, catalogStore.meta), value }))
})
const loadoutDeleteTarget = computed(() => inventoryStore.loadouts.find((item: any) => item.id === deleteLoadoutId.value))
const loadoutMissingSlots = computed(() => [1, 2, 3, 4, 5, 6]
  .filter(slot => !loadoutDraft.value.driveDiscIdsBySlot?.[String(slot)]))
const loadoutEditorRows = computed(() => loadoutDiscRows(loadoutDraft.value))
const discEditorValidationMessage = computed(() => validateDiscDraft())

function mainStatText(disc: any) {
  return formatDriveDiscStat(disc?.mainStat, catalogStore.meta)
}

function driveDiscSetForDisc(disc: any) {
  const byId = catalogStore.driveDiscSets.find((set: any) => set.id === disc?.setId)
  if (byId) {
    return byId
  }
  const setName = String(disc?.setName ?? "").trim()
  const byName = setName
    ? catalogStore.driveDiscSets.find((set: any) => labelOf(set) === setName || set?.name?.zhCN === setName || set?.name?.en === setName)
    : null
  if (byName) {
    return byName
  }
  return {
    id: String(disc?.setId ?? ""),
    name: { zhCN: setName || String(disc?.setId ?? "未知套装") },
    images: {},
  }
}

function driveDiscSetName(disc: any) {
  return resolveDriveDiscDisplaySetName(disc, labelOf(driveDiscSetForDisc(disc)))
}

function agentForId(agentId: string | null | undefined) {
  return catalogStore.knownAgents.find((agent: any) => agent.id === agentId)
}

function agentName(agentId: string | null | undefined) {
  if (!agentId) return "公共"
  const agent = agentForId(agentId)
  return agent ? labelOf(agent) : `未知角色（${agentId}）`
}

function agentMetaText(agent: any): string {
  if (!agent) return ""
  const parts: string[] = []
  if (agent.specialty) parts.push(specialtyLabel(agent.specialty))
  if (agent.attribute) parts.push(attributeLabel(agent.attribute))
  return parts.join(" · ")
}

function loadoutSetSummary(loadout: any): Array<{ setId: string; name: string; count: number }> {
  const counts = new Map<string, { setId: string; name: string; count: number }>()
  for (const row of loadoutDiscRows(loadout)) {
    if (!row.disc) continue
    const setId = String(row.disc.setId || row.disc.setName || "")
    const name = driveDiscSetName(row.disc)
    const entry = counts.get(setId)
    if (entry) entry.count += 1
    else counts.set(setId, { setId, name, count: 1 })
  }
  return [...counts.values()].sort((left, right) => right.count - left.count || left.name.localeCompare(right.name, "zh-CN"))
}

function explicitExclusionIds(disc: any): string[] {
  return Array.isArray(disc?.excludedForAgentIds)
    ? disc.excludedForAgentIds.map((id: any) => String(id ?? "").trim()).filter(Boolean)
    : []
}

function restrictionSummary(disc: any) {
  const lines: string[] = []
  const reservedForAgentId = String(disc?.reservedForAgentId ?? "").trim()
  const exclusions = explicitExclusionIds(disc)
  if (reservedForAgentId) lines.push(`锁定：${agentName(reservedForAgentId)}`)
  if (exclusions.length) {
    lines.push(`${reservedForAgentId ? "解除锁定后恢复" : "主动排除"}：${exclusions.map(agentName).join("、")}`)
  }
  if (!lines.length) lines.push("可用")
  const filteredAgentId = inventoryStore.restrictionAgentFilter
  if (filteredAgentId) {
    const usage = driveDiscUsageStateForAgent(disc, filteredAgentId)
    if (usage.state === "excluded-by-reservation") {
      lines.push(`对${agentName(filteredAgentId)}：被其他角色锁定而自动排除`)
    } else if (usage.state === "excluded-explicit") {
      lines.push(`对${agentName(filteredAgentId)}：主动排除`)
    }
  }
  return lines
}

function loadoutAgent(loadout: any) {
  return agentForId(loadout?.agentId)
}

function loadoutReservationState(loadout: any) {
  return driveDiscReservationStateForLoadout(inventoryStore.store, loadout)
}

function loadoutDiscRows(loadout: any) {
  const idsBySlot = loadout?.driveDiscIdsBySlot ?? loadout?.idsBySlot ?? {}
  const ownerId = String(loadout?.ownerId ?? inventoryStore.store?.currentOwnerId ?? "default")
  return [1, 2, 3, 4, 5, 6].map(slot => {
    const id = String(idsBySlot[String(slot)] ?? "").trim()
    const disc = id
      ? inventoryStore.driveDiscs.find((item: any) =>
          String(item.id) === id
          && String(item.ownerId ?? "default") === ownerId
          && Number(item.partition) === slot)
      : null
    return { slot, id, disc: disc ?? null, missingReference: Boolean(id && !disc) }
  })
}

function loadoutPresentCount(loadout: any) {
  return loadoutReservationState(loadout).presentCount
}

function loadoutScoreText(loadout: any) {
  if (loadout?.score === null || loadout?.score === undefined || !Number.isFinite(Number(loadout.score))) {
    return ""
  }
  return `评分 ${formatNumber(Number(loadout.score), 0)}`
}

function openDiscReservation(disc: any) {
  reservationDisc.value = disc
  reservationAgentId.value = String(disc?.reservedForAgentId ?? "")
  showDiscReservation.value = true
}

function openDiscExclusions(disc: any) {
  exclusionDisc.value = disc
  exclusionAgentIds.value = explicitExclusionIds(disc)
  showDiscExclusions.value = true
}

function conflictDisc(conflict: any) {
  return inventoryStore.driveDiscs.find((disc: any) => disc.id === conflict?.discId)
}

async function commitReservation(action: any, options: any = {}) {
  reservationSaving.value = true
  try {
    const result = await inventoryStore.reserveDiscs(
      action.discIds,
      action.agentId || null,
      options.allowTransfer === true,
      options.allowExclusionOverride === true,
    )
    if (!result.applied) {
      pendingReservationAction.value = action
      reservationConflicts.value = result.conflicts ?? []
      showReservationConflict.value = true
      return false
    }
    message.success(action.successMessage)
    showDiscReservation.value = false
    reservationDisc.value = null
    return true
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
    return false
  } finally {
    reservationSaving.value = false
  }
}

async function commitExclusion(action: any, allowReservationRelease = false) {
  reservationSaving.value = true
  try {
    const result = await inventoryStore.excludeDiscs(
      action.discIds,
      action.agentId,
      action.excluded,
      allowReservationRelease,
    )
    if (!result.applied) {
      pendingReservationAction.value = { ...action, kind: "exclusion" }
      reservationConflicts.value = result.conflicts ?? []
      showReservationConflict.value = true
      return false
    }
    if (action.successMessage) message.success(action.successMessage)
    return true
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
    return false
  } finally {
    reservationSaving.value = false
  }
}

async function applyDiscExclusions() {
  const disc = exclusionDisc.value
  if (!disc?.id || disc.reservedForAgentId) return
  const current = new Set(explicitExclusionIds(disc))
  const next = new Set(exclusionAgentIds.value.map(String).filter(Boolean))
  const removals = [...current].filter(id => !next.has(id))
  const additions = [...next].filter(id => !current.has(id))
  for (const agentId of removals) {
    if (!await commitExclusion({ discIds: [disc.id], agentId, excluded: false })) return
  }
  for (const agentId of additions) {
    if (!await commitExclusion({ discIds: [disc.id], agentId, excluded: true })) return
  }
  showDiscExclusions.value = false
  exclusionDisc.value = null
  message.success("已更新主动排除角色")
}

async function convertLockedDiscToExclusion() {
  const disc = exclusionDisc.value
  const agentId = String(disc?.reservedForAgentId ?? "").trim()
  if (!disc?.id || !agentId) return
  await commitExclusion({
    kind: "exclusion",
    discIds: [disc.id],
    agentId,
    excluded: true,
    successMessage: "已解除锁定并排除",
  })
}

async function applyDiscReservation() {
  if (!reservationDisc.value) return
  const targetAgentId = reservationAgentId.value || null
  await commitReservation({
    kind: "reservation",
    discIds: [reservationDisc.value.id],
    agentId: targetAgentId,
    successMessage: targetAgentId ? `已锁定给${agentName(targetAgentId)}` : "已解除角色专属",
  })
}

async function togglePresetDiscReservation(disc: any, loadout: any) {
  const inventoryDisc = inventoryStore.driveDiscs.find((item: any) => item.id === disc?.id)
  const targetAgentId = String(loadout?.agentId ?? "").trim()
  if (!inventoryDisc?.id || !targetAgentId) return
  const currentAgentId = String(inventoryDisc.reservedForAgentId ?? "").trim()
  const nextAgentId = currentAgentId === targetAgentId ? null : targetAgentId
  await commitReservation({
    kind: "reservation",
    discIds: [inventoryDisc.id],
    agentId: nextAgentId,
    successMessage: nextAgentId ? `已锁定给${agentName(nextAgentId)}` : "已解除角色专属",
  })
}

async function togglePresetDiscExclusion(disc: any, loadout: any) {
  const inventoryDisc = inventoryStore.driveDiscs.find((item: any) => item.id === disc?.id)
  const targetAgentId = String(loadout?.agentId ?? "").trim()
  if (!inventoryDisc?.id || !targetAgentId) return
  const usage = driveDiscUsageStateForAgent(inventoryDisc, targetAgentId)
  if (usage.state === "excluded-by-reservation") return
  await commitExclusion({
    kind: "exclusion",
    discIds: [inventoryDisc.id],
    agentId: targetAgentId,
    excluded: usage.state !== "excluded-explicit",
    successMessage: usage.state === "excluded-explicit" ? "已取消排除" : "已排除，下次自动优化将跳过此盘",
  })
}

const restrictionConflictMode = computed(() => {
  const kind = reservationConflicts.value[0]?.kind
  if (pendingReservationAction.value?.kind === "exclusion" || kind === "reserved-current") {
    return {
      title: "解除锁定并排除",
      copy: "确认后会解除当前锁定，并将该盘加入锁定角色的主动排除列表。",
      action: "解除锁定并排除",
    }
  }
  if (kind === "excluded-current") {
    return {
      title: "取消排除并锁定",
      copy: "确认后会取消目标角色的主动排除记录，并将该盘锁定给该角色。",
      action: "取消排除并锁定",
    }
  }
  return {
    title: "专属角色冲突",
    copy: "该驱动盘已专属其他角色。确认后将其转移给目标角色，未确认前不会修改任何数据。",
    action: "转移并锁定",
  }
})

async function confirmReservationTransfer() {
  const action = pendingReservationAction.value
  if (!action) return
  const applied = action.kind === "exclusion"
    ? await commitExclusion(action, true)
    : await commitReservation(action, {
        allowTransfer: reservationConflicts.value.some(conflict => conflict.kind !== "excluded-current"),
        allowExclusionOverride: reservationConflicts.value.some(conflict => conflict.kind === "excluded-current"),
      })
  if (applied) {
    showReservationConflict.value = false
    reservationConflicts.value = []
    pendingReservationAction.value = null
    showDiscExclusions.value = false
    exclusionDisc.value = null
  }
}

function driveDiscSetIcon(disc: any) {
  return thumbnailForDriveDiscSet(driveDiscSetForDisc(disc))
}

function driveDiscIdentityMeta(disc: any) {
  return driveDiscDisplayId(disc)
}

function loadoutDisplayName(loadout: any) {
  const name = String(loadout?.name ?? "").trim()
  if (name) return name
  const id = String(loadout?.id ?? "").trim()
  if (!id || /^(snapshot-loadout:|enka-loadout:|loadout-)/i.test(id)) {
    return "未命名预设"
  }
  return id
}

function discOptionLabel(disc: any) {
  const displayId = driveDiscDisplayId(disc)
  return `${disc.setName || disc.setId} · ${disc.partition}号位 · ${mainStatText(disc)}${displayId ? ` · ${displayId}` : ""}`
}

function discOptionsForSlot(slot: number) {
  return [
    { label: "空槽位", value: "" },
    ...inventoryStore.discOptionsForSlot(slot).map((disc: any) => ({ label: discOptionLabel(disc), value: disc.id })),
  ]
}

function defaultMainStatForSlot(slot: number | string) {
  const pool = catalogStore.meta?.statRules?.driveDisc?.mainStatPools?.[String(slot)] ?? []
  return pool[0] ?? "hpFlat"
}

function defaultMainStatValue(stat: string) {
  const defaults: Record<string, number> = {
    hpFlat: 2200,
    atkFlat: 316,
    defFlat: 184,
    critRate: 24,
    critDmg: 48,
    anomalyProficiency: 92,
    anomalyMastery: 30,
    energyRegen: 60,
  }
  return defaults[stat] ?? 30
}

function subStatStep(stat: string) {
  const step = Number(subStatSteps.value[stat] ?? 0)
  return Number.isFinite(step) && step > 0 ? step : 0
}

function subStatValue(stat: string, rolls: unknown) {
  const value = subStatStep(stat) * Number(rolls)
  return Number.isFinite(value) ? Number(value.toFixed(6)) : 0
}

function inferredRollCount(item: any) {
  const step = subStatStep(String(item?.stat ?? ""))
  const value = Number(item?.value)
  if (!step || !Number.isFinite(value)) {
    return null
  }
  const rolls = value / step
  const integerRolls = Math.round(rolls)
  if (Math.abs(rolls - integerRolls) > ROLL_EPSILON || integerRolls < 1 || integerRolls > 6) {
    return null
  }
  return integerRolls
}

function editorSubStat(item: any) {
  return {
    ...item,
    rolls: inferredRollCount(item),
  }
}

function emptyEditorSubStat() {
  return { stat: "", value: 0, rolls: 1 }
}

function fixedEditorSubStats(items: any[] = []) {
  return [
    ...items.slice(0, 4).map((item: any) => editorSubStat(item)),
    ...Array.from({ length: 4 }, () => emptyEditorSubStat()),
  ].slice(0, 4)
}

function storedSubStat(item: any) {
  const stat = String(item?.stat ?? "")
  const rollCount = Number(item?.rolls)
  if (!Number.isInteger(rollCount) || rollCount < 1 || rollCount > 6) {
    return { stat, value: item?.value }
  }
  return {
    stat,
    value: subStatValue(stat, rollCount),
  }
}

function subStatOptionsForRow(index: number) {
  const current = String(discDraft.value.subStats?.[index]?.stat ?? "")
  const selectedElsewhere = new Set((discDraft.value.subStats ?? [])
    .filter((_: any, itemIndex: number) => itemIndex !== index)
    .map((item: any) => String(item?.stat ?? ""))
    .filter(Boolean))
  const mainStat = String(discDraft.value.mainStat?.stat ?? "")
  return allowedSubStatKeys.value
    .filter(stat => stat === current || (!selectedElsewhere.has(stat) && stat !== mainStat))
    .map(stat => ({ label: SUB_STAT_LABELS[stat], value: stat }))
}

function updateSubStatType(index: number, stat: string) {
  const item = discDraft.value.subStats[index]
  const rolls = Number(item?.rolls)
  item.stat = stat
  item.rolls = Number.isInteger(rolls) && rolls >= 1 && rolls <= 6 ? rolls : 1
  item.value = subStatValue(stat, item.rolls)
}

function updateSubStatRolls(index: number, rolls: number | string) {
  const item = discDraft.value.subStats[index]
  item.rolls = Number(rolls)
  item.value = subStatValue(String(item?.stat ?? ""), item.rolls)
}

function formattedSubStatValue(item: any) {
  if (!item?.stat || !Number.isInteger(Number(item?.rolls))) {
    return "待选择"
  }
  const value = subStatValue(item.stat, item.rolls)
  return PERCENT_SUB_STATS.has(item.stat) ? `${value}%` : String(value)
}

function validateDiscDraft() {
  if (!showDiscEditor.value) {
    return ""
  }
  if (String(discDraft.value.rarity ?? "S") !== "S") {
    return "手动编辑仅支持 S 级驱动盘；当前导入记录会保持原样。"
  }
  const subStats = discDraft.value.subStats ?? []
  if (subStats.length !== 4) {
    return "请为四个副词条分别选择属性。"
  }
  const seen = new Set<string>()
  for (const item of subStats) {
    const stat = String(item?.stat ?? "")
    if (!stat) {
      return "请为四个副词条分别选择属性。"
    }
    if (!allowedSubStatKeys.value.includes(stat)) {
      return "请选择合法的驱动盘副词条。"
    }
    if (stat === String(discDraft.value.mainStat?.stat ?? "")) {
      return "副词条不能与主词条相同。"
    }
    if (seen.has(stat)) {
      return "同一种副词条不能重复选择。"
    }
    seen.add(stat)
    const rolls = Number(item?.rolls)
    if (!Number.isInteger(rolls) || rolls < 1 || rolls > 6) {
      return `${SUB_STAT_LABELS[stat]}的现有数值无法精确换算为 1～6 个词条，请重新选择词条数。`
    }
  }
  return ""
}

function openNewDisc() {
  selectedDisc.value = null
  const stat = defaultMainStatForSlot(1)
  discDraft.value = {
    setId: catalogStore.driveDiscSets[0]?.id ?? "woodpecker_electro",
    partition: 1,
    rarity: "S",
    level: 15,
    maxLevel: 15,
    mainStat: { stat, value: defaultMainStatValue(stat) },
    subStats: fixedEditorSubStats(),
    locked: false,
  }
  showDiscEditor.value = true
}

function openEditDisc(disc: any) {
  selectedDisc.value = disc
  discDraft.value = JSON.parse(JSON.stringify(disc))
  discDraft.value.subStats = fixedEditorSubStats(discDraft.value.subStats ?? [])
  showDiscEditor.value = true
}

async function saveDisc() {
  if (discSaving.value) {
    return
  }
  const validationMessage = validateDiscDraft()
  if (validationMessage) {
    message.error(validationMessage)
    return
  }
  discSaving.value = true
  try {
    const draft = JSON.parse(JSON.stringify(discDraft.value))
    const set = catalogStore.driveDiscSets.find((item: any) => item.id === draft.setId)
    const setChanged = Boolean(selectedDisc.value)
      && String(selectedDisc.value?.setId ?? "") !== String(draft.setId ?? "")
    if (setChanged && set?.name) {
      draft.canonicalSetName = JSON.parse(JSON.stringify(set.name))
    }
    await inventoryStore.saveDisc({
      ...draft,
      rarity: "S",
      maxLevel: 15,
      setName: setChanged ? labelOf(set) || draft.setName : draft.setName || labelOf(set),
      subStats: (draft.subStats ?? []).map((item: any) => storedSubStat(item)),
    })
    showDiscEditor.value = false
    selectedDisc.value = null
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error ?? "")
    message.error(`保存驱动盘失败：${reason || "未知错误"}`)
  } finally {
    discSaving.value = false
  }
}

watch(() => discDraft.value.partition, slot => {
  if (!showDiscEditor.value) {
    return
  }
  const pool = mainStatOptions.value.map((item: any) => item.value)
  if (!pool.includes(discDraft.value.mainStat?.stat)) {
    const stat = defaultMainStatForSlot(slot)
    discDraft.value.mainStat = {
      stat,
      value: defaultMainStatValue(stat),
    }
  }
})

watch(() => discDraft.value.mainStat?.stat, stat => {
  if (!showDiscEditor.value || !stat) {
    return
  }
  discDraft.value.subStats = (discDraft.value.subStats ?? []).map((item: any) =>
    item?.stat === stat ? emptyEditorSubStat() : item
  )
})

async function deleteSelectedDisc() {
  const id = selectedDisc.value?.id ?? discDraft.value?.id
  if (!id) {
    return
  }
  await inventoryStore.removeDisc(id)
  selectedDisc.value = null
  showDiscEditor.value = false
  confirmDelete.value = false
}

function suggestWarehouseLoadoutName(targetAgentId: string): string {
  const baseLabel = targetAgentId ? agentName(targetAgentId) : "通用"
  const prefix = `${baseLabel} · 预设 `
  let maxIndex = 0
  for (const loadout of inventoryStore.loadouts) {
    const existing = String(loadout?.name ?? "").trim()
    if (!existing.startsWith(prefix)) continue
    const suffix = Number(existing.slice(prefix.length))
    if (Number.isInteger(suffix) && suffix > maxIndex) maxIndex = suffix
  }
  return `${prefix}${maxIndex + 1}`
}

function openNewLoadout() {
  const selectedAgentId = presetAgentId.value === ALL_PRESET_AGENTS ? "" : presetAgentId.value
  const initialAgentId = selectedAgentId || catalogStore.agents[0]?.id || ""
  loadoutIsNew.value = true
  loadoutDraft.value = {
    id: `loadout-${Date.now()}`,
    name: suggestWarehouseLoadoutName(initialAgentId),
    agentId: initialAgentId,
    driveDiscIdsBySlot: {},
  }
  activeLoadoutDiscSlot.value = 0
  loadoutSaveError.value = ""
  showLoadoutDiscPicker.value = false
  showLoadoutEditor.value = true
}

watch(() => loadoutDraft.value?.agentId, (nextAgentId, prevAgentId) => {
  if (!showLoadoutEditor.value || !loadoutIsNew.value || nextAgentId === prevAgentId) return
  const currentName = String(loadoutDraft.value?.name ?? "").trim()
  if (!currentName || /· 预设 \d+$/.test(currentName)) {
    loadoutDraft.value.name = suggestWarehouseLoadoutName(String(nextAgentId ?? ""))
  }
})

function openEditLoadout(loadout: any) {
  loadoutIsNew.value = false
  loadoutDraft.value = JSON.parse(JSON.stringify(loadout))
  loadoutDraft.value.driveDiscIdsBySlot = {
    ...(loadout.idsBySlot ?? {}),
    ...(loadout.driveDiscIdsBySlot ?? {}),
  }
  activeLoadoutDiscSlot.value = 0
  loadoutSaveError.value = ""
  showLoadoutDiscPicker.value = false
  showLoadoutEditor.value = true
}

function openLoadoutDiscPicker(slot: number) {
  if (loadoutSaving.value) return
  activeLoadoutDiscSlot.value = Number(slot)
  showLoadoutDiscPicker.value = true
}

function selectLoadoutDisc(disc: any) {
  if (loadoutSaving.value || !activeLoadoutDiscSlot.value || !disc?.id) return
  loadoutDraft.value.driveDiscIdsBySlot = {
    ...(loadoutDraft.value.driveDiscIdsBySlot ?? {}),
    [String(activeLoadoutDiscSlot.value)]: String(disc.id),
  }
  showLoadoutDiscPicker.value = false
}

function clearLoadoutDiscSlot() {
  if (loadoutSaving.value || !activeLoadoutDiscSlot.value) return
  const next = { ...(loadoutDraft.value.driveDiscIdsBySlot ?? {}) }
  delete next[String(activeLoadoutDiscSlot.value)]
  loadoutDraft.value.driveDiscIdsBySlot = next
  showLoadoutDiscPicker.value = false
}

function cancelLoadoutEditor() {
  if (loadoutSaving.value) return
  showLoadoutDiscPicker.value = false
  showLoadoutEditor.value = false
  loadoutSaveError.value = ""
}

function loadoutSaveFailureMessage(error: unknown) {
  const code = String((error as any)?.code ?? "")
  if (code === DRIVE_DISC_STORE_BUSY) {
    return "其他页面或旧版本页面正在写入驱动盘库存。请刷新或关闭其他 Calculator 页面后重试。"
  }
  if (code === DRIVE_DISC_STORAGE_TIMEOUT) {
    return "浏览器数据库响应超时，本次套装预设未保存。请稍后重试。"
  }
  const detail = error instanceof Error ? error.message : String(error ?? "")
  return detail || "保存套装预设时发生未知错误，请重试。"
}

async function saveLoadout() {
  if (loadoutSaving.value) return
  loadoutSaving.value = true
  loadoutSaveError.value = ""
  try {
    await inventoryStore.saveLoadout(loadoutDraft.value, {
      waitTimeoutMs: LOADOUT_SAVE_LOCK_TIMEOUT_MS,
      storageTimeoutMs: LOADOUT_SAVE_STORAGE_TIMEOUT_MS,
      purpose: "保存套装预设",
    })
    presetAgentId.value = String(loadoutDraft.value.agentId ?? "")
    loadoutIsNew.value = false
    showLoadoutDiscPicker.value = false
    showLoadoutEditor.value = false
    message.success("套装预设已保存")
  } catch (error) {
    loadoutSaveError.value = loadoutSaveFailureMessage(error)
    message.error(loadoutSaveError.value)
  } finally {
    loadoutSaving.value = false
  }
}

async function confirmDeleteLoadout() {
  await inventoryStore.removeLoadout(deleteLoadoutId.value)
  deleteLoadoutId.value = ""
  showLoadoutEditor.value = false
}

const importPreviewSections = computed(() => {
  const preview = inventoryStore.importPreview
  if (!preview?.summary) {
    return []
  }
  return [
    { key: "added", label: "新增", count: preview.summary.added ?? 0, rows: preview.added ?? [] },
    { key: "updated", label: "更新", count: preview.summary.updated ?? 0, rows: (preview.updated ?? []).map((item: any) => item.after ?? item.imported ?? item) },
    { key: "sourceMerged", label: "合并来源", count: preview.summary.sourceMerged ?? 0, rows: (preview.sourceMerged ?? []).map((item: any) => item.after ?? item.imported ?? item) },
    { key: "sourceDetached", label: "移除来源", count: preview.summary.sourceDetached ?? 0, rows: (preview.sourceDetached ?? []).map((item: any) => item.after ?? item.before ?? item) },
    { key: "unchanged", label: "未变", count: preview.summary.skipped ?? 0, rows: (preview.unchanged ?? []).map((item: any) => item.after ?? item.imported ?? item) },
    { key: "removed", label: "删除", count: preview.summary.removed ?? 0, rows: preview.removed ?? [] },
  ].filter(section => section.count > 0)
})

const importControlsLocked = computed(() => Boolean(inventoryStore.importPlan)
  || inventoryStore.importApplying
  || inventoryStore.importResolving)
const nativeImportPreview = computed(() => {
  if (inventoryStore.importPreview?.importType === "zzz-calculator-drive-disc-export") return true
  try {
    return JSON.parse(importText.value || "null")?.format === "zzz-calculator-drive-disc-export"
  } catch {
    return false
  }
})
const removeMissingImportMessage = computed(() => nativeImportPreview.value
  ? "本次导入会按此 Calculator 完整备份同步当前账号库存，并清理相关套装预设槽位。"
  : "本次导入会删除当前账号中未出现在扫描结果里的驱动盘，并清理相关套装预设槽位。")

function openAccountSnapshot(initialText = "") {
  accountSnapshotInitialText.value = initialText
  showAccountSnapshot.value = true
}

function redirectSnapshotImportIfDetected(rawText: string): boolean {
  try {
    const parsed = JSON.parse(rawText)
    if (isAccountSnapshotPayload(parsed)) {
      showImport.value = false
      importText.value = ""
      importError.value = ""
      openAccountSnapshot(rawText)
      return true
    }
  } catch {
    // Let normal JSON error reporting handle malformed JSON.
  }
  return false
}

async function previewImport() {
  importError.value = ""
  if (redirectSnapshotImportIfDetected(importText.value)) return
  try {
    await inventoryStore.previewImportText(importText.value, removeMissing.value)
  } catch (error) {
    importError.value = error instanceof Error ? error.message : String(error)
  }
}

function requestImportScannerJson() {
  if (removeMissing.value) {
    pendingDangerImport.value = "paste"
    confirmRemoveMissingImport.value = true
    return
  }
  importScannerJson()
}

async function importScannerJson(forceRemoveMissing = false) {
  importError.value = ""
  try {
    void forceRemoveMissing
    const summary = await inventoryStore.confirmImportPreview()
    message.success(`导入完成：新增 ${summary?.added ?? 0}，更新 ${summary?.updated ?? 0}，移除 ${summary?.removed ?? 0}`)
    showImport.value = false
    importText.value = ""
    removeMissing.value = false
  } catch (error) {
    importError.value = error instanceof Error ? error.message : String(error)
  }
}

async function resolveJsonImportConflict(resolution: any) {
  importError.value = ""
  try {
    await inventoryStore.resolveImportConflict(resolution)
  } catch (error) {
    importError.value = error instanceof Error ? error.message : String(error)
  }
}

async function exportDriveDiscs() {
  let objectUrl = ""
  try {
    const exported = await inventoryStore.prepareCurrentAccountExport()
    const blob = new Blob([exported.text], { type: exported.mimeType })
    objectUrl = URL.createObjectURL(blob)
    const anchor = document.createElement("a")
    anchor.href = objectUrl
    anchor.download = exported.fileName
    anchor.style.display = "none"
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    message.success(`已导出 ${exported.payload.driveDiscs.length} 个驱动盘`)
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  } finally {
    if (objectUrl) URL.revokeObjectURL(objectUrl)
  }
}

async function previewFileImport(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0]
  if (!file) {
    return
  }
  importError.value = ""
  try {
    const text = await file.text()
    if (redirectSnapshotImportIfDetected(text)) return
    importText.value = text
    await inventoryStore.previewImportText(importText.value, removeMissing.value)
  } catch (error) {
    importError.value = error instanceof Error ? error.message : String(error)
  } finally {
    ;(event.target as HTMLInputElement).value = ""
  }
}

function confirmDangerImport() {
  if (pendingDangerImport.value === "paste") {
    importScannerJson(true)
  }
  pendingDangerImport.value = ""
}

// 当前生效的筛选条件，以可单独清除的标签展示
const activeFilterChips = computed(() => {
  const chips: Array<{ key: string, label: string, clear: () => void }> = []
  const search = String(inventoryStore.search ?? "").trim()
  if (search) chips.push({ key: "search", label: `搜索：${search}`, clear: () => { inventoryStore.search = "" } })
  for (const setId of inventoryStore.setFilterIds) {
    const option = inventorySetFilterOptions.value.find(item => item.value === setId)
    chips.push({
      key: `set:${setId}`,
      label: `套装：${option?.label ?? setId}`,
      clear: () => {
        inventoryStore.setFilterIds = inventoryStore.setFilterIds.filter(id => id !== setId)
      },
    })
  }
  if (inventoryStore.mainStatFilter) {
    chips.push({ key: "mainStat", label: `主词条：${statLabel(inventoryStore.mainStatFilter, catalogStore.meta)}`, clear: () => { inventoryStore.mainStatFilter = "" } })
  }
  if (inventoryStore.slotFilter) {
    chips.push({ key: "slot", label: `${inventoryStore.slotFilter}号位`, clear: () => { inventoryStore.slotFilter = 0 } })
  }
  if (reservationUiEnabled.value && !exclusionUiEnabled.value && inventoryStore.reservationFilter) {
    const option = reservationFilterOptions.value.find((item: any) => item.value === inventoryStore.reservationFilter)
    chips.push({ key: "reservation", label: String(option?.label ?? inventoryStore.reservationFilter), clear: () => { inventoryStore.reservationFilter = "" } })
  }
  if (exclusionUiEnabled.value && inventoryStore.restrictionStatusFilter) {
    const option = restrictionStatusOptions.find(item => item.value === inventoryStore.restrictionStatusFilter)
    chips.push({ key: "restrictionStatus", label: option?.label ?? inventoryStore.restrictionStatusFilter, clear: () => { inventoryStore.restrictionStatusFilter = "" } })
  }
  if (exclusionUiEnabled.value && inventoryStore.restrictionAgentFilter) {
    const option = restrictionAgentOptions.value.find((item: any) => item.value === inventoryStore.restrictionAgentFilter)
    chips.push({ key: "restrictionAgent", label: String(option?.label ?? inventoryStore.restrictionAgentFilter), clear: () => { inventoryStore.restrictionAgentFilter = "" } })
  }
  return chips
})

function clearAllFilters() {
  for (const chip of activeFilterChips.value) chip.clear()
}
</script>

<template>
  <section class="section-band ui-layout-scope" data-layout-surface="drive-discs-page">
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
          <NButton data-testid="open-drive-disc-editor" @click="openNewDisc">
            <template #icon><Plus :size="16" /></template>
            新增单个
          </NButton>
          <DriveDiscImportUndo v-if="pageActive" />
          <NButton @click="showImport = true">
            <template #icon><Download :size="16" /></template>
            批量导入
          </NButton>
          <NButton
            :disabled="inventoryStore.loading || !inventoryStore.hasDriveDiscs"
            :title="inventoryStore.hasDriveDiscs ? '导出当前账号的全部驱动盘' : '当前账号没有可导出的驱动盘'"
            @click="exportDriveDiscs"
          >
            <template #icon><Upload :size="16" /></template>
            批量导出
          </NButton>
          <NButton
            v-if="packetCaptureUiEnabled"
            type="primary"
            data-testid="open-game-import-btn"
            @click="openGameImportModal()"
          >
            <template #icon><Radar :size="16" /></template>
            扫描 / 读取
            <span v-if="gameImportBadgeText" class="toolbar-status-badge" data-testid="game-import-status-badge">{{ gameImportBadgeText }}</span>
          </NButton>
          <NButton v-else type="primary" @click="showScan = true">
            <template #icon><Radar :size="16" /></template>
            扫描
          </NButton>
        </div>
        <div v-else class="toolbar inventory-toolbar-actions">
          <NButton type="primary" data-testid="new-loadout-preset-btn" @click="openNewLoadout">
            <template #icon><Plus :size="16" /></template>
            新增预设
          </NButton>
        </div>
      </div>

      <div v-if="activeSection === 'inventory'" class="panel-body section-band">
        <div class="toolbar inventory-filter-toolbar">
          <NInput v-model:value="inventoryStore.search" clearable placeholder="搜索套装、主词条或 ID" style="max-width: 280px" />
          <NSelect
            class="disc-set-filter-select"
            :value="inventoryStore.setFilterIds"
            :options="inventorySetFilterOptions"
            :render-label="renderSetOptionLabel"
            multiple
            filterable
            clearable
            max-tag-count="responsive"
            placeholder="筛选套装"
            aria-label="套装筛选"
            style="max-width: 240px"
            @update:value="updateInventorySetFilter"
          />
          <NSelect
            class="disc-stat-select"
            :value="inventoryStore.mainStatFilter || null"
            :options="inventoryStore.mainStatOptions.map(stat => ({ label: statLabel(stat, catalogStore.meta), value: stat }))"
            clearable
            placeholder="请选择主词条"
            aria-label="主词条筛选"
            style="max-width: 200px"
            @update:value="inventoryStore.mainStatFilter = $event ?? ''"
          />
          <NSelect
            v-if="reservationUiEnabled && !exclusionUiEnabled"
            v-model:value="inventoryStore.reservationFilter"
            :options="reservationFilterOptions"
            :render-label="renderAgentOptionLabel"
            style="max-width: 220px"
            aria-label="专属角色筛选"
          />
          <NSelect
            v-if="exclusionUiEnabled"
            v-model:value="inventoryStore.restrictionStatusFilter"
            :options="restrictionStatusOptions"
            style="max-width: 180px"
            aria-label="限制状态筛选"
          />
          <NSelect
            v-if="exclusionUiEnabled"
            v-model:value="inventoryStore.restrictionAgentFilter"
            :options="restrictionAgentOptions"
            :render-label="renderAgentOptionLabel"
            filterable
            style="max-width: 220px"
            aria-label="限制角色筛选"
          />
        </div>
        <div v-if="activeFilterChips.length" class="active-filter-chips" role="group" aria-label="当前筛选条件">
          <span class="active-filter-label">已筛选</span>
          <button
            v-for="chip in activeFilterChips"
            :key="chip.key"
            type="button"
            class="active-filter-chip"
            :aria-label="`清除筛选：${chip.label}`"
            @click="chip.clear()"
          >
            {{ chip.label }}
            <X :size="12" aria-hidden="true" />
          </button>
          <button type="button" class="active-filter-clear" data-testid="clear-drive-disc-filters" @click="clearAllFilters">清除全部</button>
        </div>
        <div class="slot-filter-scroll">
          <div class="slot-filter-buttons" role="group" aria-label="驱动盘槽位筛选">
            <button v-for="slot in slotTabs" :key="slot.value" type="button"
              :aria-pressed="inventoryStore.slotFilter === slot.value"
              @click="inventoryStore.slotFilter = slot.value">
              {{ slot.name }} {{ slot.count }}
            </button>
          </div>
        </div>
        <div v-if="!inventoryStore.hasDriveDiscs && packetCaptureUiEnabled" class="game-import-empty-state" data-testid="packet-capture-empty-state">
          <h3 class="scan-empty-title">还没有驱动盘</h3>
          <p class="scan-empty-subtext">选择一种方式读取游戏数据。</p>
          <div class="empty-dual-cards">
            <article
              class="empty-mode-card empty-mode-card--recommended"
              data-testid="empty-card-ocr-scan"
            >
              <div class="empty-mode-card-head">
                <div class="empty-mode-card-title">
                  <Radar :size="20" aria-hidden="true" />
                  <h4>屏幕扫描（OCR）</h4>
                </div>
                <NTag type="info" size="small" round>推荐</NTag>
              </div>
              <p class="empty-mode-card-desc">打开背包自动翻页识别驱动盘，免重登、云游戏可用，不涉及游戏网络数据。</p>
              <div class="empty-mode-card-actions">
                <NButton
                  type="primary"
                  @click="openGameImportModal('ocr')"
                >
                  开始屏幕扫描
                </NButton>
              </div>
            </article>
            <article
              class="empty-mode-card"
              data-testid="empty-card-packet-capture"
            >
              <div class="empty-mode-card-head">
                <div class="empty-mode-card-title">
                  <Radio :size="20" aria-hidden="true" />
                  <h4>抓包读取（极速）</h4>
                </div>
                <NTag v-if="packetCaptureStore.captureRecommended" size="small" round>极速</NTag>
                <NTag v-else size="small" round>暂不可用</NTag>
              </div>
              <p class="empty-mode-card-desc">进游戏几秒读完驱动盘、音擎与角色练度；需 Windows 管理员权限，大版本更新后可能短暂适配。</p>
              <p v-if="!packetCaptureStore.captureRecommended" class="empty-mode-card-note" data-testid="empty-capture-soft-reason">
                {{ packetCaptureStore.captureNotRecommendedReason }}
              </p>
              <div class="empty-mode-card-actions">
                <NButton
                  @click="openGameImportModal('capture')"
                >
                  使用抓包读取
                </NButton>
              </div>
            </article>
          </div>
          <div class="empty-secondary-links" data-testid="empty-secondary-links">
            <RouterLink v-if="appConfigStore.enkaImportEnabled" to="/import" class="empty-secondary-link">
              前往 Enka 展柜导入
            </RouterLink>
            <button type="button" class="empty-secondary-link" @click="showImport = true">
              粘贴 / 上传驱动盘 JSON
            </button>
            <button type="button" class="empty-secondary-link" @click="openAccountSnapshot()">
              账号快照 JSON 导入
            </button>
          </div>
        </div>
        <div v-else-if="!inventoryStore.hasDriveDiscs" class="scan-empty-state">
          <div class="scan-empty-icon">
            <Radar :size="32" :stroke-width="1.6" />
          </div>
          <h3 class="scan-empty-title">还没有驱动盘</h3>
          <p class="scan-empty-subtext">使用扫描助手一键从游戏读取，或从 JSON 导入。</p>
          <div class="scan-empty-actions">
            <NButton type="primary" size="large" @click="showScan = true">
              <template #icon><Radar :size="16" /></template>
              立即扫描
            </NButton>
            <NButton size="large" @click="showImport = true">
              <template #icon><FileText :size="16" /></template>
              粘贴 JSON 导入
            </NButton>
          </div>
        </div>
        <div v-else class="panel inventory-table-panel">
          <table class="data-table inventory-table">
            <thead>
              <tr>
                <th>驱动盘</th>
                <th>槽位</th>
                <th>等级</th>
                <th>主词条</th>
                <th>副词条</th>
                <th v-if="reservationUiEnabled">{{ exclusionUiEnabled ? "使用限制" : "专属角色" }}</th>
                <th v-if="reservationUiEnabled" aria-label="操作"></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="disc in pagedDiscs" :key="disc.id" @click="openEditDisc(disc)">
                <td>
                  <div class="disc-row-identity">
                    <ImageAvatar :src="driveDiscSetIcon(disc)" :name="driveDiscSetName(disc)" :size="46" round bare />
                    <div class="disc-row-meta">
                      <strong :title="driveDiscSetName(disc)">{{ driveDiscSetName(disc) }}</strong>
                      <div v-if="driveDiscIdentityMeta(disc) || disc?.provenance || disc?.source" class="disc-row-submeta">
                        <span v-if="driveDiscIdentityMeta(disc)" class="disc-row-id" :title="driveDiscIdentityMeta(disc)">{{ driveDiscIdentityMeta(disc) }}</span>
                        <DriveDiscSourceTags :disc="disc" />
                      </div>
                    </div>
                  </div>
                </td>
                <td class="num">{{ disc.partition }}</td>
                <td><span class="rarity-pill">{{ disc.rarity || "S" }} +{{ Number(disc.level ?? 0) }}</span></td>
                <td>{{ mainStatText(disc) }}</td>
                <td class="muted"><DriveDiscSubStatLine :disc="disc" :meta="catalogStore.meta" emphasize-rolls /></td>
                <template v-if="reservationUiEnabled">
                  <td
                    data-field="usage-restriction"
                    :aria-label="exclusionUiEnabled ? '使用限制' : '专属角色'"
                  >
                    <div v-if="exclusionUiEnabled" class="restriction-summary">
                      <span v-for="line in restrictionSummary(disc)" :key="line">{{ line }}</span>
                    </div>
                    <template v-else>
                      <div v-if="disc.reservedForAgentId" class="reservation-agent">
                        <ImageAvatar
                          :src="thumbnailForAgent(agentForId(disc.reservedForAgentId))"
                          :name="agentName(disc.reservedForAgentId)"
                          :size="26"
                        />
                        <span>{{ agentName(disc.reservedForAgentId) }}</span>
                      </div>
                      <NTag v-else round>公共</NTag>
                    </template>
                  </td>
                  <td>
                    <div class="restriction-actions">
                      <NButton
                        circle
                        quaternary
                        size="small"
                        :title="disc.reservedForAgentId ? '调整专属角色' : '锁定给角色'"
                        :aria-label="disc.reservedForAgentId ? '调整专属角色' : '锁定给角色'"
                        @click.stop="openDiscReservation(disc)"
                      >
                        <template #icon><LockKeyhole :size="16" /></template>
                      </NButton>
                      <NButton
                        v-if="exclusionUiEnabled"
                        circle
                        quaternary
                        size="small"
                        title="管理排除角色"
                        aria-label="管理排除角色"
                        @click.stop="openDiscExclusions(disc)"
                      >
                        <template #icon><Ban :size="16" /></template>
                      </NButton>
                    </div>
                  </td>
                </template>
              </tr>
            </tbody>
          </table>
          <div v-if="!inventoryStore.filteredDriveDiscs.length" class="empty-state">暂无数据</div>
        </div>
        <DriveDiscPagination v-model:page="discPage" v-model:page-size="discPageSize" :total="inventoryStore.filteredDriveDiscs.length" :page-size-options="discPageSizeOptions" />
      </div>

      <div v-else class="panel-body">
        <template v-if="inventoryStore.loadouts.length">
          <div class="preset-filter-toolbar ui-layout-scope" data-layout-surface="loadout-preset-filters">
            <div class="preset-agent-filter">
              <div class="preset-filter-field" data-layout-field>
                <span id="preset-agent-label" class="preset-filter-label">代理人</span>
                <NSelect v-model:value="presetAgentId" :options="presetAgentOptions" :render-label="renderAgentOptionLabel" filterable aria-labelledby="preset-agent-label" aria-label="预设代理人" />
              </div>
              <div v-if="presetSpecialtyOptions.length > 1" class="preset-filter-field preset-filter-field--narrow" data-layout-field>
                <span id="preset-specialty-label" class="preset-filter-label">职业</span>
                <NSelect v-model:value="presetSpecialty" :options="presetSpecialtyOptions" aria-labelledby="preset-specialty-label" aria-label="预设角色职业" />
              </div>
              <div v-if="presetAttributeOptions.length > 1" class="preset-filter-field preset-filter-field--narrow" data-layout-field>
                <span id="preset-attribute-label" class="preset-filter-label">属性</span>
                <NSelect v-model:value="presetAttribute" :options="presetAttributeOptions" aria-labelledby="preset-attribute-label" aria-label="预设角色属性" />
              </div>
              <div class="preset-filter-field preset-filter-field--search" data-layout-field>
                <NInput
                  v-model:value="presetSearch"
                  clearable
                  placeholder="搜索角色、预设名或套装"
                  aria-label="搜索套装预设"
                />
              </div>
            </div>
            <div class="preset-toolbar-meta">
              <span class="preset-count-summary">显示 {{ visibleLoadouts.length }} / {{ inventoryStore.loadouts.length }} 套预设</span>
              <NButton v-if="hasActivePresetFilters" size="small" quaternary @click="resetPresetFilters">重置筛选</NButton>
              <NButton
                v-if="reservationUiEnabled && pagedLoadouts.length > 1"
                size="small"
                quaternary
                data-testid="toggle-all-loadouts-btn"
                @click="toggleAllPagedLoadouts"
              >
                {{ allPagedLoadoutsExpanded ? "全部收起" : "全部展开" }}
              </NButton>
            </div>
          </div>

          <div v-if="!visibleLoadouts.length" class="empty-state">
            没有符合当前筛选条件的套装预设
          </div>
          <div v-else-if="reservationUiEnabled" class="loadout-compact-list ui-layout-scope" data-layout-surface="loadout-presets">
            <article
              v-for="loadout in pagedLoadouts"
              :key="loadout.id"
              class="loadout-visual-card"
              :class="{ 'is-expanded': isLoadoutExpanded(loadout.id) }"
              :data-loadout-id="loadout.id"
            >
              <div class="loadout-summary-row">
                <div class="loadout-summary-main">
                  <ExpandToggle
                    :expanded="isLoadoutExpanded(loadout.id)"
                    :aria-label="`${isLoadoutExpanded(loadout.id) ? '收起' : '展开'} ${loadoutDisplayName(loadout)} 驱动盘详情`"
                    @toggle="toggleLoadoutExpanded(loadout.id)"
                  />
                  <button
                    type="button"
                    class="loadout-summary-trigger"
                    :aria-expanded="isLoadoutExpanded(loadout.id)"
                    @click="toggleLoadoutExpanded(loadout.id)"
                  >
                    <ImageAvatar :src="thumbnailForAgent(loadoutAgent(loadout))" :name="agentName(loadout.agentId)" :size="32" />
                    <div class="loadout-heading-copy">
                      <div class="loadout-title-line">
                        <h3 class="panel-title">{{ loadoutDisplayName(loadout) }}</h3>
                        <NTag v-if="loadoutAgent(loadout)?.teammateOnly" size="small" type="info" round>队友</NTag>
                      </div>
                      <div class="reservation-agent loadout-agent">
                        <span>{{ agentName(loadout.agentId) }}</span>
                        <span v-if="agentMetaText(loadoutAgent(loadout))" class="loadout-agent-meta">· {{ agentMetaText(loadoutAgent(loadout)) }}</span>
                      </div>
                    </div>
                  </button>
                </div>

                <div class="loadout-set-summary" aria-label="套装组成">
                  <span
                    v-for="setItem in loadoutSetSummary(loadout)"
                    :key="`${loadout.id}-${setItem.setId}`"
                    class="loadout-set-pill"
                    :class="{ 'is-four-piece': setItem.count >= 4 }"
                    :title="`${setItem.name} ${setItem.count} 件`"
                  >
                    {{ setItem.name }} ×{{ setItem.count }}
                  </span>
                  <span v-if="!loadoutSetSummary(loadout).length" class="loadout-set-pill is-empty">未配置驱动盘</span>
                </div>

                <div class="loadout-summary-right">
                  <div class="chip-row">
                    <NTag size="small" :type="loadoutPresentCount(loadout) === 6 ? 'success' : 'warning'" round>{{ loadoutPresentCount(loadout) }} / 6</NTag>
                    <NTag
                      size="small"
                      :type="loadoutReservationState(loadout).reservedCount === 6 ? 'success' : loadoutReservationState(loadout).conflictingCount ? 'error' : 'default'"
                      round
                    >
                      专属 {{ loadoutReservationState(loadout).reservedCount }} / 6
                    </NTag>
                    <NTag v-if="loadoutScoreText(loadout)" size="small" type="info" round>{{ loadoutScoreText(loadout) }}</NTag>
                  </div>
                  <NButton size="small" @click="openEditLoadout(loadout)">编辑</NButton>
                </div>
              </div>

              <div v-if="isLoadoutExpanded(loadout.id)" class="loadout-slot-grid">
                <DriveDiscSlotCard
                  v-for="row in loadoutDiscRows(loadout)"
                  :key="row.slot"
                  class="loadout-slot-card"
                  :slot="row.slot"
                  :disc="row.disc"
                  :drive-disc-sets="catalogStore.driveDiscSets"
                  :meta="catalogStore.meta"
                  :agents="catalogStore.knownAgents"
                  :target-agent-id="loadout.agentId"
                  :missing-reference="row.missingReference"
                  :reservation-busy="reservationSaving"
                  :show-exclusion="exclusionUiEnabled"
                  :exclusion-action="exclusionUiEnabled"
                  :exclusion-busy="reservationSaving"
                  current-reservation-prefix="当前预设角色"
                  show-sequence
                  show-reservation
                  reservation-action
                  @toggle-reservation="togglePresetDiscReservation($event, loadout)"
                  @toggle-exclusion="togglePresetDiscExclusion($event, loadout)"
                />
              </div>
            </article>
          </div>
          <div v-else class="entity-grid">
            <article v-for="loadout in pagedLoadouts" :key="loadout.id" class="panel">
              <div class="panel-header">
                <div class="loadout-heading-copy">
                  <h3 class="panel-title">{{ loadoutDisplayName(loadout) }}</h3>
                  <div class="reservation-agent loadout-agent">
                    <span>{{ agentName(loadout.agentId) }}</span>
                    <span v-if="agentMetaText(loadoutAgent(loadout))" class="loadout-agent-meta">· {{ agentMetaText(loadoutAgent(loadout)) }}</span>
                  </div>
                </div>
                <NTag :type="loadout.status === 'complete' ? 'success' : 'warning'" round>{{ Object.keys(loadout.driveDiscIdsBySlot ?? loadout.idsBySlot ?? {}).length }} / 6</NTag>
              </div>
              <div class="panel-body section-band">
                <div class="chip-row">
                  <NTag v-for="slot in [1,2,3,4,5,6]" :key="slot" round>{{ slot }}号位 {{ (loadout.driveDiscIdsBySlot ?? {})[String(slot)] ? '已选' : '空' }}</NTag>
                </div>
                <NButton size="small" @click="openEditLoadout(loadout)">编辑</NButton>
              </div>
            </article>
          </div>

          <div v-if="presetTotalPages > 1" class="preset-pagination" aria-label="套装预设分页">
            <NButton size="small" :disabled="presetPage <= 1" @click="presetPage -= 1">上一页</NButton>
            <span class="preset-count-summary">第 {{ presetPage }} / {{ presetTotalPages }} 页</span>
            <NButton size="small" :disabled="presetPage >= presetTotalPages" @click="presetPage += 1">下一页</NButton>
          </div>
        </template>
        <div v-else class="empty-state">暂无套装预设</div>
      </div>
    </div>
  </section>

  <template v-if="pageActive">
  <NModal
    v-model:show="showDiscEditor"
    preset="card"
    class="calculation-modal"
    :title="selectedDisc ? '编辑驱动盘' : '新增驱动盘'"
    style="width: min(920px, calc(100vw - 16px)); max-width: 920px"
  >
    <div class="section-band calculation-modal-body ui-layout-scope" data-layout-surface="drive-disc-editor">
      <div class="metric-grid ui-field-grid">
        <div class="metric" data-layout-field>
          <span class="metric-title">套装</span>
          <div class="metric-value"><NSelect v-model:value="discDraft.setId" :options="setOptions" :render-label="renderSetOptionLabel" aria-label="驱动盘套装" filterable /></div>
        </div>
        <div class="metric" data-layout-field>
          <span class="metric-title">位置</span>
          <div class="metric-value"><NSelect v-model:value="discDraft.partition" :options="[1,2,3,4,5,6].map(slot => ({ label: `${slot}号位`, value: slot }))" aria-label="驱动盘位置" /></div>
        </div>
        <div class="metric" data-layout-field>
          <span class="metric-title">品质</span>
          <div class="metric-value"><NTag :type="discDraft.rarity === 'S' ? 'success' : 'warning'" round>{{ discDraft.rarity || 'S' }}</NTag></div>
        </div>
        <div class="metric" data-layout-field>
          <span class="metric-title">等级</span>
          <div class="metric-value"><NInputNumber v-model:value="discDraft.level" :min="0" :max="15" aria-label="驱动盘等级" /></div>
        </div>
      </div>
      <div class="metric-grid ui-field-grid">
        <div class="metric" data-layout-field>
          <span class="metric-title">主词条</span>
          <div class="metric-value"><NSelect v-model:value="discDraft.mainStat.stat" :options="mainStatOptions" aria-label="驱动盘主词条" filterable /></div>
        </div>
        <div class="metric" data-layout-field>
          <span class="metric-title">主词条数值</span>
          <div class="metric-value"><NInputNumber v-model:value="discDraft.mainStat.value" :step="0.1" aria-label="驱动盘主词条数值" /></div>
        </div>
        <div class="metric" data-layout-field>
          <span class="metric-title">{{ reservationUiEnabled ? "物品锁定" : "锁定" }}</span>
          <div class="metric-value"><NCheckbox v-model:checked="discDraft.locked">锁定</NCheckbox></div>
        </div>
      </div>
      <div class="panel">
        <div class="panel-header">
          <h3 class="panel-title">副词条</h3>
        </div>
        <div class="panel-body substat-editor-list">
          <div v-for="(_, index) in discDraft.subStats" :key="index" class="substat-editor-row" role="group" :aria-label="`副词条 ${index + 1}`">
            <span class="metric-title">副词条 {{ index + 1 }}</span>
            <div class="substat-editor-fields ui-field-grid" data-layout-surface="drive-disc-substat">
              <NSelect
                data-layout-field
                class="disc-stat-select"
                :value="discDraft.subStats[index].stat || null"
                :options="subStatOptionsForRow(index)"
                :aria-label="`副词条 ${index + 1} 类型`"
                placeholder="选择属性"
                filterable
                @update:value="updateSubStatType(index, String($event ?? ''))"
              />
              <NSelect
                data-layout-field
                :value="discDraft.subStats[index].rolls"
                :options="ROLL_COUNT_OPTIONS"
                :aria-label="`副词条 ${index + 1} 词条数`"
                @update:value="updateSubStatRolls(index, $event)"
              />
              <output class="substat-roll-result" :aria-label="`副词条 ${index + 1} 换算结果`" data-layout-field>
                {{ formattedSubStatValue(discDraft.subStats[index]) }}
              </output>
            </div>
          </div>
        </div>
      </div>
      <p v-if="discEditorValidationMessage" class="disc-editor-warning" role="alert">{{ discEditorValidationMessage }}</p>
    </div>
    <template #footer>
      <div class="drawer-footer calculation-modal-footer">
        <NButton @click="showDiscEditor = false">取消</NButton>
        <NButton v-if="selectedDisc" type="error" @click="confirmDelete = true">删除</NButton>
        <NButton type="primary" :loading="discSaving" :disabled="discSaving || Boolean(discEditorValidationMessage)" @click="saveDisc">保存</NButton>
      </div>
    </template>
  </NModal>

  <NModal
    v-if="exclusionUiEnabled"
    v-model:show="showDiscExclusions"
    preset="card"
    class="calculation-modal"
    title="管理排除角色"
    style="width: min(600px, calc(100vw - 16px)); max-width: 600px"
  >
    <div v-if="exclusionDisc" class="section-band calculation-modal-body">
      <div class="disc-row-identity">
        <ImageAvatar :src="driveDiscSetIcon(exclusionDisc)" :name="driveDiscSetName(exclusionDisc)" :size="46" round bare />
        <div class="disc-row-meta">
          <strong>{{ driveDiscSetName(exclusionDisc) }} · {{ exclusionDisc.partition }}号位</strong>
          <span>{{ mainStatText(exclusionDisc) }}</span>
        </div>
      </div>
      <NAlert v-if="exclusionDisc.reservedForAgentId" type="warning" :show-icon="false">
        此盘锁定给{{ agentName(exclusionDisc.reservedForAgentId) }}，对其他角色会自动排除，无需重复添加。已有主动排除记录会在解除锁定后恢复。
      </NAlert>
      <div v-if="!exclusionDisc.reservedForAgentId" class="metric">
        <span class="metric-title">主动排除角色</span>
        <div class="metric-value">
          <NSelect
            v-model:value="exclusionAgentIds"
            multiple
            filterable
            clearable
            max-tag-count="responsive"
            :options="exclusionAgentOptions"
            :render-label="renderAgentOptionLabel"
            placeholder="选择下次优化要跳过此盘的角色"
            aria-label="主动排除角色"
          />
        </div>
      </div>
      <div v-else-if="explicitExclusionIds(exclusionDisc).length" class="restriction-summary restriction-summary-dormant">
        <strong>解除锁定后恢复</strong>
        <span>{{ explicitExclusionIds(exclusionDisc).map(agentName).join('、') }}</span>
      </div>
    </div>
    <template #footer>
      <div class="drawer-footer calculation-modal-footer">
        <NButton @click="showDiscExclusions = false">取消</NButton>
        <NButton
          v-if="exclusionDisc?.reservedForAgentId"
          type="error"
          :loading="reservationSaving"
          @click="convertLockedDiscToExclusion"
        >
          解除锁定并排除
        </NButton>
        <NButton v-else type="primary" :loading="reservationSaving" @click="applyDiscExclusions">保存排除设置</NButton>
      </div>
    </template>
  </NModal>

  <NModal
    v-if="reservationUiEnabled"
    v-model:show="showDiscReservation"
    preset="card"
    class="calculation-modal"
    title="设置专属角色"
    style="width: min(520px, calc(100vw - 16px)); max-width: 520px"
  >
    <div v-if="reservationDisc" class="section-band calculation-modal-body">
      <div class="disc-row-identity">
        <ImageAvatar :src="driveDiscSetIcon(reservationDisc)" :name="driveDiscSetName(reservationDisc)" :size="46" round bare />
        <div class="disc-row-meta">
          <strong>{{ driveDiscSetName(reservationDisc) }} · {{ reservationDisc.partition }}号位</strong>
          <span>{{ mainStatText(reservationDisc) }}</span>
        </div>
      </div>
      <div class="metric">
        <span class="metric-title">专属角色</span>
        <div class="metric-value">
          <NSelect v-model:value="reservationAgentId" clearable filterable :options="reservationAgentOptions" :render-label="renderAgentOptionLabel" placeholder="公共驱动盘" aria-label="专属角色" />
        </div>
      </div>
    </div>
    <template #footer>
      <div class="drawer-footer calculation-modal-footer">
        <NButton @click="showDiscReservation = false">取消</NButton>
        <NButton type="primary" :loading="reservationSaving" @click="applyDiscReservation">
          {{ reservationAgentId ? "应用专属" : "解除专属" }}
        </NButton>
      </div>
    </template>
  </NModal>

  <NModal
    v-if="reservationUiEnabled"
    v-model:show="showReservationConflict"
    preset="card"
    class="calculation-modal"
    :title="restrictionConflictMode.title"
    style="width: min(720px, calc(100vw - 16px)); max-width: 720px"
  >
    <div class="section-band calculation-modal-body ui-layout-scope" data-layout-surface="reservation-conflict">
      <NAlert type="warning" :show-icon="false">
        {{ restrictionConflictMode.copy }}
      </NAlert>
      <div class="reservation-conflict-list">
        <div v-for="conflict in reservationConflicts" :key="conflict.discId" class="reservation-conflict-row">
          <div>
            <strong>{{ driveDiscSetName(conflictDisc(conflict)) }} · {{ conflictDisc(conflict)?.partition }}号位</strong>
            <span>{{ mainStatText(conflictDisc(conflict)) }}</span>
          </div>
          <span>{{ agentName(conflict.currentAgentId) }} → {{ agentName(conflict.requestedAgentId) }}</span>
        </div>
      </div>
    </div>
    <template #footer>
      <div class="drawer-footer calculation-modal-footer">
        <NButton @click="showReservationConflict = false">取消</NButton>
        <NButton type="primary" :loading="reservationSaving" @click="confirmReservationTransfer">{{ restrictionConflictMode.action }}</NButton>
      </div>
    </template>
  </NModal>

  <NModal
    v-model:show="showLoadoutEditor"
    preset="card"
    class="calculation-modal"
    title="编辑套装预设"
    :mask-closable="!loadoutSaving"
    :close-on-esc="!loadoutSaving"
    :closable="!loadoutSaving"
    :style="reservationUiEnabled ? 'width: min(1120px, calc(100vw - 16px)); max-width: 1120px' : 'width: min(880px, calc(100vw - 16px)); max-width: 880px'"
  >
    <div class="section-band calculation-modal-body ui-layout-scope" data-layout-surface="loadout-editor">
      <div v-if="reservationUiEnabled" class="loadout-editor-slot-grid">
        <DriveDiscSlotCard
          v-for="row in loadoutEditorRows"
          :key="row.slot"
          :slot="row.slot"
          :disc="row.disc"
          :drive-disc-sets="catalogStore.driveDiscSets"
          :meta="catalogStore.meta"
          :agents="catalogStore.knownAgents"
          :target-agent-id="loadoutDraft.agentId"
          :missing-reference="row.missingReference"
          empty-hint="点击选择当前号位驱动盘"
          :interactive="!loadoutSaving"
          show-sequence
          show-reservation
          :show-exclusion="exclusionUiEnabled"
          @select="openLoadoutDiscPicker"
        />
      </div>
      <div class="metric-grid ui-field-grid">
        <div class="metric" data-layout-field>
          <span class="metric-title">名称</span>
          <div class="metric-value"><NInput v-model:value="loadoutDraft.name" aria-label="套装预设名称" :disabled="loadoutSaving" /></div>
        </div>
        <div class="metric" data-layout-field>
          <span class="metric-title">角色</span>
          <div class="metric-value"><NSelect v-model:value="loadoutDraft.agentId" :options="agentOptions" :render-label="renderAgentOptionLabel" aria-label="套装预设角色" filterable :disabled="loadoutSaving" /></div>
        </div>
      </div>
      <div v-if="!reservationUiEnabled" class="metric-grid ui-field-grid">
        <div v-for="slot in [1,2,3,4,5,6]" :key="slot" class="metric" data-layout-field>
          <span class="metric-title">{{ slot }}号位</span>
          <div class="metric-value"><NSelect v-model:value="loadoutDraft.driveDiscIdsBySlot[String(slot)]" clearable filterable :options="discOptionsForSlot(slot)" :aria-label="`${slot}号位驱动盘`" :disabled="loadoutSaving" /></div>
        </div>
      </div>
      <div class="chip-row">
        <NTag :type="loadoutMissingSlots.length ? 'warning' : 'success'" round>
          {{ loadoutMissingSlots.length ? `缺失 ${loadoutMissingSlots.join('、')} 号位` : '六槽完整' }}
        </NTag>
      </div>
      <NAlert v-if="loadoutSaveError" type="error" title="套装预设未保存" data-testid="loadout-save-error">
        {{ loadoutSaveError }}
      </NAlert>
    </div>
    <template #footer>
      <div class="drawer-footer calculation-modal-footer">
        <NButton :disabled="loadoutSaving" @click="cancelLoadoutEditor">取消</NButton>
        <NButton v-if="loadoutDraft.id && (!reservationUiEnabled || !loadoutIsNew)" type="error" :disabled="loadoutSaving" @click="deleteLoadoutId = loadoutDraft.id">删除</NButton>
        <NButton type="primary" :loading="loadoutSaving" :disabled="loadoutSaving" @click="saveLoadout">保存</NButton>
      </div>
    </template>
  </NModal>

  <DriveDiscPickerModal
    v-if="reservationUiEnabled && !loadoutSaving"
    v-model:show="showLoadoutDiscPicker"
    :slot="activeLoadoutDiscSlot"
    :discs="inventoryStore.driveDiscs"
    :selected-id="loadoutDraft.driveDiscIdsBySlot?.[String(activeLoadoutDiscSlot)] ?? ''"
    :drive-disc-sets="catalogStore.driveDiscSets"
    :meta="catalogStore.meta"
    :agents="catalogStore.knownAgents"
    :target-agent-id="loadoutDraft.agentId"
    surface="loadout-drive-disc-picker"
    inventory-in-new-tab
    clear-label="清空此槽位"
    show-reservation
    :show-exclusion="exclusionUiEnabled"
    @select="selectLoadoutDisc"
    @clear="clearLoadoutDiscSlot"
  />

  <NModal
    :show="showImport"
    preset="card"
    title="导入驱动盘 JSON"
    class="calculation-modal"
    style="width: min(760px, calc(100vw - 16px)); max-width: 760px"
    :mask-closable="!inventoryStore.importApplying"
    :close-on-esc="!inventoryStore.importApplying"
    :closable="!inventoryStore.importApplying"
    @update:show="visible => { if (!inventoryStore.importApplying) showImport = visible }"
  >
    <div class="section-band calculation-modal-body" data-layout-surface="drive-disc-json-import">
      <div class="notranslate" translate="no">
        <NInput v-model:value="importText" type="textarea" placeholder="粘贴扫描器或计算器导出的 JSON" aria-label="驱动盘 JSON 内容" :autosize="{ minRows: 4, maxRows: 8 }" :disabled="importControlsLocked" />
      </div>
      <div class="toolbar">
        <input type="file" accept=".json,application/json" :disabled="importControlsLocked" aria-label="选择驱动盘 JSON 文件" @change="previewFileImport">
        <NCheckbox v-model:checked="removeMissing" :disabled="importControlsLocked">
          {{ nativeImportPreview ? "按此 Calculator 备份同步库存" : "同步移除本次扫描缺失项" }}
        </NCheckbox>
      </div>
      <div class="toolbar">
        <NButton :loading="inventoryStore.importApplying" :disabled="importControlsLocked || !importText.trim()" @click="previewImport">预览</NButton>
        <NTag v-if="inventoryStore.importPreview" round>当前 {{ inventoryStore.importPreview.currentCount }} → {{ inventoryStore.importPreview.nextCount }}</NTag>
        <NTag v-if="inventoryStore.importPreview" type="success" round>新增 {{ inventoryStore.importPreview.summary.added }}</NTag>
        <NTag v-if="inventoryStore.importPreview" type="info" round>更新 {{ inventoryStore.importPreview.summary.updated }}</NTag>
        <NTag v-if="inventoryStore.importPreview" round>未变 {{ inventoryStore.importPreview.summary.skipped }}</NTag>
        <NTag v-if="inventoryStore.importPreview?.summary?.removed" type="error" round>将删除 {{ inventoryStore.importPreview.summary.removed }}</NTag>
        <NTag v-if="inventoryStore.importPreview?.summary?.sourceMerged" type="info" round>合并来源 {{ inventoryStore.importPreview.summary.sourceMerged }}</NTag>
        <NTag v-if="inventoryStore.importPreview?.summary?.sourceDetached" type="warning" round>移除来源 {{ inventoryStore.importPreview.summary.sourceDetached }}</NTag>
        <NTag v-if="inventoryStore.importPreview?.summary?.conflicts" type="warning" round>待确认 {{ inventoryStore.importPreview.summary.conflicts }}</NTag>
      </div>
      <div v-if="inventoryStore.importPreview?.warnings?.length" class="section-band" role="status" aria-live="polite">
        <NTag v-for="warning in inventoryStore.importPreview.warnings" :key="warning" type="warning">{{ warning }}</NTag>
      </div>
      <DriveDiscConflictResolver
        :conflicts="inventoryStore.importPlan?.conflicts ?? []"
        :resolutions="inventoryStore.importResolutions"
        :disabled="inventoryStore.importResolving || inventoryStore.importApplying"
        :meta="catalogStore.meta"
        @resolve="resolveJsonImportConflict"
      />
      <div v-if="importPreviewSections.length" class="panel import-preview-panel">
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
            <template v-for="section in importPreviewSections" :key="section.key">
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
      <NTag v-if="importError" type="error" role="alert">{{ importError }}</NTag>
    </div>
    <template #footer>
      <div class="drawer-footer calculation-modal-footer">
        <NButton :disabled="inventoryStore.importApplying || inventoryStore.importResolving" @click="showImport = false">取消</NButton>
        <NButton
          type="primary"
          :loading="inventoryStore.importApplying"
          :disabled="inventoryStore.importResolving || !inventoryStore.importPlan || inventoryStore.importPlan.hasUnresolvedConflicts"
          @click="requestImportScannerJson"
        >确认导入</NButton>
      </div>
    </template>
  </NModal>

  <NModal
    :show="showAccountSnapshot"
    preset="card"
    class="calculation-modal"
    title="导入账号数据文件"
    style="width: min(820px, calc(100vw - 16px)); max-width: 820px"
    @update:show="visible => { showAccountSnapshot = visible; if (!visible) accountSnapshotInitialText = '' }"
  >
    <div class="calculation-modal-body">
      <AccountSnapshotImportPanel
        :initial-text="accountSnapshotInitialText"
        :show-undo="false"
        compact
        @imported="() => { showAccountSnapshot = false; accountSnapshotInitialText = '' }"
      />
    </div>
  </NModal>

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
      <OcrScannerPanel />
    </NDrawerContent>
  </NDrawer>

  <ConfirmDialog
    v-model:show="confirmDelete"
    danger
    title="删除驱动盘"
    :message="`将删除 ${selectedDisc?.setName || selectedDisc?.setId || discDraft?.setId || ''} ${selectedDisc?.partition || discDraft?.partition || ''}号位，并清理相关套装预设槽位。`"
    confirm-text="删除"
    @confirm="deleteSelectedDisc"
  />

  <ConfirmDialog
    :show="Boolean(deleteLoadoutId)"
    danger
    title="删除套装预设"
    :message="`将删除「${loadoutDeleteTarget?.name || deleteLoadoutId}」。`"
    confirm-text="删除"
    @update:show="value => { if (!value) deleteLoadoutId = '' }"
    @confirm="confirmDeleteLoadout"
  />

  <ConfirmDialog
    v-model:show="confirmRemoveMissingImport"
    danger
    title="同步删除缺失盘"
    :message="removeMissingImportMessage"
    confirm-text="确认同步删除"
    @confirm="confirmDangerImport"
  />
  </template>
</template>

<style scoped>
.metric-title {
  display: block;
  margin: 0 0 5px;
  color: var(--app-muted);
  font-size: 12px;
}

.metric-value {
  margin: 0;
  font-weight: 750;
}

.substat-editor-list {
  display: grid;
  gap: 14px;
}

.substat-editor-row {
  min-width: 0;
  padding-bottom: 14px;
  border-bottom: 1px solid var(--app-border);
}

.substat-editor-row:last-child {
  padding-bottom: 0;
  border-bottom: 0;
}

.substat-editor-fields {
  --ui-field-min: 160px;
  align-items: center;
  gap: 10px;
}

.substat-roll-result {
  display: inline-flex;
  min-height: 34px;
  align-items: center;
  justify-content: center;
  padding: 0 10px;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius-sm);
  background: var(--app-panel-muted);
  color: var(--app-text);
  font-variant-numeric: tabular-nums;
  font-weight: 800;
  white-space: nowrap;
}

.disc-editor-warning {
  margin: 0;
  padding: 10px 12px;
  border: 1px solid var(--app-amber-line);
  border-radius: var(--app-radius-sm);
  background: var(--app-amber-soft);
  color: var(--app-amber-strong);
  font-size: 13px;
  line-height: 1.5;
}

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

.inventory-table-panel {
  overflow-x: auto;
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

.disc-row-identity {
  display: flex;
  min-width: 220px;
  align-items: center;
  gap: 10px;
}

.disc-row-meta {
  min-width: 0;
}

.disc-row-meta > strong,
.disc-row-meta > span {
  display: block;
}

.disc-row-meta > strong {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.disc-row-submeta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-top: 3px;
  min-width: 0;
}

.disc-row-id {
  color: var(--app-muted);
  font-size: 12px;
  line-height: 1.3;
}

.disc-row-meta > span:not(.drive-disc-source-tags) {
  margin-top: 2px;
  color: var(--app-muted);
  font-size: 12px;
}

.disc-row-meta :deep(.drive-disc-source-tags) {
  margin-top: 0;
}

.reservation-agent {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.reservation-agent span {
  min-width: 0;
  overflow-wrap: anywhere;
}

.restriction-summary {
  display: grid;
  min-width: 190px;
  gap: 3px;
  color: var(--app-muted);
  font-size: 12px;
  line-height: 1.4;
}

.restriction-summary span {
  overflow-wrap: anywhere;
}

.restriction-summary-dormant {
  padding: 10px;
  border-left: 3px solid var(--app-amber-line);
  background: var(--app-amber-soft);
}

.restriction-actions {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: 32px;
  gap: 4px;
  justify-content: end;
}

.scan-review-actions {
  flex-wrap: wrap;
  justify-content: flex-end;
  margin-top: 12px;
}

.import-preview-panel,
.import-preview-table,
.scan-preview-table {
  width: 100%;
  max-width: 100%;
}

.import-preview-table td,
.scan-preview-table td {
  overflow-wrap: anywhere;
}

.import-preview-table td:first-child,
.scan-preview-table th {
  min-width: 0;
}

.import-preview-table td:first-child :deep(.drive-disc-source-tags),
.scan-preview-table th :deep(.drive-disc-source-tags) {
  margin-top: 4px;
}

.slot-filter-scroll {
  width: 100%;
  max-width: 100%;
  min-width: 0;
  overflow-x: auto;
  overscroll-behavior-inline: contain;
}

.slot-filter-buttons {
  display: flex;
  gap: 4px;
  padding: 4px;
  min-width: max-content;
  border-radius: 6px;
  background: var(--app-panel-muted);
}
.slot-filter-buttons button {
  flex: 1;
  padding: 6px 12px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--app-text);
  font: inherit;
  white-space: nowrap;
  cursor: pointer;
}
.slot-filter-buttons button[aria-pressed="true"] {
  background: var(--app-panel);
  color: var(--app-blue);
  box-shadow: 0 1px 3px #00000014;
}
.slot-filter-buttons button:focus-visible {
  outline: 2px solid var(--app-blue);
  outline-offset: -2px;
}

@media (max-width: 680px) {
  .inventory-filter-toolbar {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    width: 100%;
  }

  .inventory-filter-toolbar > * {
    width: 100% !important;
    min-width: 0 !important;
    max-width: 100% !important;
  }

  .inventory-table-panel {
    max-height: none !important;
    overflow: visible !important;
    border: 0;
    background: transparent;
  }

  .inventory-table,
  .inventory-table tbody,
  .inventory-table tr,
  .inventory-table td {
    display: block;
    width: 100%;
  }

  .inventory-table thead {
    display: none;
  }

  .inventory-table tbody {
    display: grid;
    gap: 8px;
  }

  .inventory-table tr {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 7px 12px;
    padding: 10px;
    border: 1px solid var(--app-border);
    border-radius: var(--app-radius-sm);
    background: var(--app-surface);
  }

  .inventory-table td {
    padding: 0;
    border: 0;
    overflow-wrap: anywhere;
  }

  .inventory-table td:first-child,
  .inventory-table td:nth-child(5),
  .inventory-table td:nth-last-child(2) {
    grid-column: 1 / -1;
  }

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

  .import-preview-table td[data-label]::before,
  .scan-preview-table td[data-label]::before {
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

  .scan-preview-table {
    table-layout: fixed;
  }

  .scan-review-actions :deep(.n-button) {
    flex: 1 1 140px;
  }

  .inventory-table td:last-child {
    grid-column: 1 / -1;
  }

  .restriction-actions {
    justify-content: start;
  }
}

.preset-filter-toolbar {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-bottom: 14px;
}

.preset-agent-filter {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
}

.preset-filter-field {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: 1 1 210px;
  min-width: 0;
  max-width: 260px;
}

.preset-filter-field--narrow {
  flex: 0 1 168px;
  max-width: 190px;
}

.preset-filter-field--search {
  flex: 1 1 220px;
  max-width: 300px;
}

.preset-filter-label {
  flex: 0 0 auto;
  color: var(--app-muted);
  font-size: 13px;
  white-space: nowrap;
}

.preset-filter-field :deep(.n-select),
.preset-filter-field :deep(.n-input) {
  width: 100%;
  min-width: 0;
}

.preset-toolbar-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.preset-count-summary {
  color: var(--app-muted);
  font-size: 13px;
}

.loadout-compact-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}

.loadout-visual-card {
  display: flex;
  flex-direction: column;
  min-width: 0;
  overflow: hidden;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius);
  background: var(--app-surface);
  transition: border-color 0.15s ease;
}

.loadout-visual-card.is-expanded {
  border-color: var(--app-border-strong);
}

.loadout-summary-row {
  display: grid;
  grid-template-columns: minmax(220px, 1.25fr) minmax(160px, 1fr) auto;
  align-items: center;
  gap: 10px 16px;
  padding: 10px 14px;
  min-width: 0;
}

.loadout-summary-main {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.loadout-summary-trigger {
  display: flex;
  align-items: center;
  gap: 10px;
  flex: 1 1 auto;
  min-width: 0;
  padding: 2px 4px;
  border: 0;
  border-radius: var(--app-radius-sm);
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
}

.loadout-summary-trigger:hover {
  background: var(--app-panel-muted);
}

.loadout-summary-trigger:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 1px;
}

.loadout-heading-copy {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.loadout-title-line {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.loadout-heading-copy .panel-title {
  font-size: 14px;
  line-height: 1.35;
  overflow-wrap: anywhere;
}

.loadout-agent {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  color: var(--app-muted);
  font-size: 12px;
  line-height: 1.3;
}

.loadout-agent-meta {
  color: var(--app-muted);
}

.loadout-set-summary {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.loadout-set-pill {
  display: inline-flex;
  align-items: center;
  max-width: 100%;
  padding: 2px 8px;
  border: 1px solid var(--app-border);
  border-radius: 999px;
  background: var(--app-panel-muted);
  color: var(--app-text-secondary);
  font-size: 12px;
  line-height: 1.4;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.loadout-set-pill.is-four-piece {
  border-color: var(--app-blue-line);
  background: var(--app-blue-soft);
  color: var(--app-blue-strong);
  font-weight: 600;
}

.loadout-set-pill.is-empty {
  color: var(--app-muted);
  border-style: dashed;
}

.loadout-summary-right {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  min-width: 0;
}

.loadout-slot-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  min-width: 0;
  gap: 10px;
  padding: 12px 14px 14px;
  border-top: 1px solid var(--app-border);
  background: var(--app-panel-muted);
}

.loadout-editor-slot-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  min-width: 0;
  gap: 10px;
}

.loadout-slot-grid :deep(.loadout-slot-card) {
  grid-template-columns: 44px minmax(0, 1fr);
}

.loadout-slot-grid :deep(.loadout-slot-card img) {
  width: 42px;
  height: 42px;
}

.loadout-slot-grid :deep(.loadout-slot-card .disc-slot-card-meta) {
  grid-column: 2;
  grid-auto-flow: column;
  justify-content: start;
  justify-items: start;
  max-width: 100%;
}

.preset-pagination {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 12px;
}

@container (max-width: 960px) {
  .loadout-summary-row {
    grid-template-columns: minmax(0, 1fr) auto;
  }

  .loadout-set-summary {
    grid-column: 1 / -1;
    padding-left: 30px;
  }

  .loadout-slot-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@container (max-width: 620px) {
  .loadout-summary-row {
    grid-template-columns: minmax(0, 1fr);
    gap: 8px;
  }

  .loadout-set-summary {
    padding-left: 0;
  }

  .loadout-summary-right {
    justify-content: space-between;
  }

  .loadout-slot-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

.reservation-conflict-list {
  display: grid;
  gap: 1px;
  overflow: hidden;
  border: 1px solid var(--app-border);
  border-radius: 6px;
}

.reservation-conflict-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(180px, auto);
  gap: 16px;
  align-items: center;
  padding: 10px 12px;
  background: var(--app-surface);
}

.reservation-conflict-row > div {
  display: grid;
  gap: 3px;
  min-width: 0;
}

.reservation-conflict-row span {
  color: var(--app-muted);
  font-size: 12px;
  overflow-wrap: anywhere;
}

.rarity-pill {
  display: inline-flex;
  min-height: 26px;
  align-items: center;
  padding: 4px 8px;
  border: 1px solid var(--app-amber-line);
  border-radius: 999px;
  background: var(--app-amber-soft);
  color: var(--app-amber-strong);
  font-weight: 800;
}

.scan-phase-indicator {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.scan-phase-indicator li {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding-top: 6px;
  position: relative;
}

.scan-phase-indicator li::before {
  content: "";
  position: absolute;
  top: 12px;
  left: -50%;
  width: 100%;
  height: 2px;
  background: var(--app-border);
}

.scan-phase-indicator li:first-child::before {
  display: none;
}

.scan-phase-indicator li.done::before,
.scan-phase-indicator li.active::before {
  background: var(--app-blue);
}

.scan-phase-dot {
  display: inline-block;
  width: 12px;
  height: 12px;
  border-radius: 999px;
  background: var(--app-panel);
  border: 2px solid var(--app-border);
  position: relative;
  z-index: 1;
}

.scan-phase-indicator li.active .scan-phase-dot {
  background: var(--app-blue);
  border-color: var(--app-blue);
  box-shadow: 0 0 0 4px rgba(47, 125, 246, 0.15);
}

.scan-phase-indicator li.done .scan-phase-dot {
  background: var(--app-blue);
  border-color: var(--app-blue);
}

.scan-phase-label {
  color: var(--app-muted);
  font-size: 12px;
  text-align: center;
}

.scan-phase-indicator li.active .scan-phase-label {
  color: var(--app-text);
  font-weight: 700;
}

.scan-phase-title {
  margin: 0;
  font-size: 13px;
  text-align: center;
}

.scan-runtime-status {
  margin: -2px 0 0;
  color: var(--app-muted);
  font-size: 12px;
  text-align: center;
}

.scan-phase-panel {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: 40px 20px 24px;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius);
  background: var(--app-panel-muted);
}

.scan-phase-b-message {
  margin: 0;
  max-width: 340px;
  color: var(--app-muted);
  font-size: 13px;
  text-align: center;
  line-height: 1.6;
}

.scan-inline-warning {
  margin: 0;
  padding: 8px 10px;
  border-radius: var(--app-radius-sm);
  background: var(--app-amber-soft);
  color: var(--app-amber-strong);
  font-size: 12px;
}

.scan-prerequisite-alert {
  margin-top: 2px;
}

.scan-prerequisite-content {
  font-size: 13px;
  line-height: 1.6;
}

.scan-prerequisite-content p {
  margin: 0;
}

.scan-prerequisite-content ul {
  margin: 6px 0;
  padding-left: 20px;
  font-weight: 600;
}

.scan-empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 48px 20px 40px;
  border: 1px dashed var(--app-border-strong);
  border-radius: var(--app-radius);
  background: var(--app-panel);
  text-align: center;
}

.scan-empty-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 60px;
  height: 60px;
  border-radius: 999px;
  background: var(--app-panel-muted);
  color: var(--app-blue);
  margin-bottom: 4px;
}

.scan-empty-title {
  margin: 0;
  font-size: 18px;
  font-weight: 700;
  color: var(--app-text);
}

.scan-empty-subtext {
  margin: 0;
  max-width: 320px;
  color: var(--app-muted);
  font-size: 13px;
  line-height: 1.6;
}

.scan-empty-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 10px;
  margin-top: 8px;
}

.toolbar-status-badge {
  display: inline-flex;
  align-items: center;
  margin-left: 6px;
  padding: 1px 6px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.22);
  font-size: 11px;
  font-weight: 700;
  line-height: 1.4;
}

.game-import-empty-state {
  display: grid;
  gap: 14px;
  padding: 28px 20px 24px;
  border: 1px dashed var(--app-border-strong);
  border-radius: var(--app-radius);
  background: var(--app-panel);
  text-align: center;
  min-width: 0;
}

.game-import-empty-state .scan-empty-subtext {
  margin: 0 auto;
}

.empty-dual-cards {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
  text-align: left;
  min-width: 0;
}

.empty-mode-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 16px;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius);
  background: var(--app-panel-muted);
  min-width: 0;
}

.empty-mode-card--recommended {
  border-color: var(--app-blue-line);
  background: var(--app-blue-soft);
}

.empty-mode-card-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.empty-mode-card-title {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  color: var(--app-text);
}

.empty-mode-card-title h4 {
  margin: 0;
  font-size: 15px;
  font-weight: 700;
}

.empty-mode-card-desc {
  margin: 0;
  font-size: 13px;
  line-height: 1.55;
  color: var(--app-text-secondary);
  overflow-wrap: anywhere;
}

.empty-mode-card-note {
  margin: 0;
  padding: 8px 10px;
  border-radius: var(--app-radius-sm);
  border: 1px solid var(--app-amber-line);
  background: var(--app-amber-soft);
  color: var(--app-amber-strong);
  font-size: 12px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.empty-mode-card-actions {
  margin-top: auto;
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.empty-secondary-links {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 8px 16px;
  padding-top: 4px;
}

.empty-secondary-link {
  padding: 4px 2px;
  border: 0;
  background: transparent;
  color: var(--app-muted);
  font-size: 13px;
  text-decoration: underline;
  text-underline-offset: 3px;
  cursor: pointer;
}

.empty-secondary-link:hover {
  color: var(--app-blue-strong);
}

.empty-secondary-link:focus-visible {
  outline: var(--app-focus-ring);
  border-radius: 4px;
}

@container ui-layout (max-width: 620px) {
  .empty-dual-cards {
    grid-template-columns: minmax(0, 1fr);
  }
}

.active-filter-chips {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.active-filter-label {
  color: var(--app-muted);
  font-size: 12px;
  font-weight: 650;
}

.active-filter-chip,
.active-filter-clear {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  padding: 0 8px 0 10px;
  border: 1px solid var(--app-blue-line);
  border-radius: 999px;
  background: var(--app-blue-soft);
  color: var(--app-blue-strong);
  font: inherit;
  font-size: 12px;
  font-weight: 650;
  cursor: pointer;
}

.active-filter-chip:hover {
  border-color: var(--app-blue);
}

.active-filter-clear {
  padding: 0 8px;
  border-color: transparent;
  background: transparent;
  color: var(--app-muted);
}

.active-filter-clear:hover {
  color: var(--app-text);
}

/* 长搜索词/ID 也必须留在页面内：限制宽度并允许换行，避免窄屏横向溢出。 */
.active-filter-chip,
.active-filter-clear {
  max-width: 100%;
  height: auto;
  min-height: 26px;
}

.active-filter-chip {
  padding: 3px 8px 3px 10px;
  white-space: normal;
  overflow-wrap: anywhere;
  text-align: left;
}

.active-filter-chip svg {
  flex: 0 0 auto;
}

.active-filter-chip:focus-visible,
.active-filter-clear:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 1px;
}

@media (max-width: 720px) {
  .reservation-conflict-row {
    grid-template-columns: minmax(0, 1fr);
    gap: 6px;
  }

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

@media (max-width: 680px) {
  .preset-filter-field,
  .preset-filter-field--narrow,
  .preset-filter-field--search {
    flex: 1 1 100%;
    max-width: none;
  }

  .loadout-editor-slot-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

</style>
