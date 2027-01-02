<script setup lang="ts">
import { computed, h, ref, watch } from "vue"
import { NButton, NInput, NModal, NSelect, NTag } from "naive-ui"
import WorkbenchSegmentedControl from "@/components/workbench/WorkbenchSegmentedControl.vue"
import DriveDiscSourceTags from "@/components/DriveDiscSourceTags.vue"
import DriveDiscPagination from "@/components/DriveDiscPagination.vue"
import DriveDiscPickerEmpty from "@/components/DriveDiscPickerEmpty.vue"
import { useDriveDiscPagination } from "@/utils/driveDiscPagination"
import ImageAvatar from "@/components/ImageAvatar.vue"
import { thumbnailForDriveDiscSet } from "@/utils/assets"
import {
  driveDiscDisplayId,
  driveDiscScannerSequence,
  driveDiscSourceDescriptors,
  driveDiscSourceText,
} from "@/utils/driveDiscProvenance"
import {
  driveDiscAdditionalRollText,
  driveDiscEffectiveRollsById,
  importantSubStatsForAgent,
} from "@/utils/driveDiscSubstats"
import { formatDriveDiscStat, formatStoredStatValue, labelOf, statLabel, storedStatLabel } from "@/utils/format"
import { driveDiscUsageStateForAgent, resolveDriveDiscDisplaySetName } from "@core/inventory-model.js"

const props = withDefaults(defineProps<{
  show: boolean
  slot: number
  discs?: readonly any[]
  selectedId?: string
  driveDiscSets?: readonly any[]
  meta?: any
  agents?: readonly any[]
  targetAgentId?: string
  showReservation?: boolean
  showExclusion?: boolean
  surface?: string
  clearLabel?: string
  inventoryInNewTab?: boolean
}>(), {
  discs: () => [],
  selectedId: "",
  driveDiscSets: () => [],
  agents: () => [],
  targetAgentId: "",
  showReservation: false,
  showExclusion: false,
  surface: "manual-drive-disc-picker",
  clearLabel: "卸下此槽位",
})

const emit = defineEmits<{
  "update:show": [show: boolean]
  select: [disc: any]
  clear: []
}>()

const setFilterIds = ref<string[]>([])
const mainStatFilter = ref("")
const search = ref("")
// 排序：默认把当前角色有效副词条多的盘排在前面；角色没有配置重要副词条时按套装
const sortMode = ref<"effective" | "set">("effective")
const sortOptions = [
  { label: "有效词条优先", value: "effective" },
  { label: "按套装", value: "set" },
]
const importantSubStats = computed(() => importantSubStatsForAgent(props.targetAgentId, props.meta, props.agents))
const importantSubStatSet = computed(() => new Set(importantSubStats.value))
const canSortByEffective = computed(() => importantSubStats.value.length > 0)
const hasActiveFilters = computed(() => Boolean(setFilterIds.value.length || mainStatFilter.value || search.value.trim()))

function mainStatLabel(disc: any) {
  const stat = disc?.mainStat
  if (!stat?.stat) return "-"
  return storedStatLabel(stat.stat, stat.mode, props.meta)
}

function mainStatValue(disc: any) {
  const stat = disc?.mainStat
  if (!stat?.stat) return ""
  return formatStoredStatValue(stat.stat, stat.value, stat.mode)
}

function subStatRows(disc: any) {
  return (disc?.subStats ?? []).map((stat: any) => ({
    stat: String(stat.stat ?? ""),
    label: statLabel(stat.stat, props.meta),
    rolls: driveDiscAdditionalRollText(stat.stat, stat.value, props.meta, disc?.rarity),
    value: formatStoredStatValue(stat.stat, stat.value, stat.mode),
    important: importantSubStatSet.value.has(String(stat.stat ?? "")),
  }))
}
const effectiveRollsById = computed(() => driveDiscEffectiveRollsById(slotDiscs.value, importantSubStats.value, props.meta))
function effectiveRolls(disc: any) {
  return effectiveRollsById.value.get(String(disc?.id)) ?? 0
}
const modalVisible = computed({
  get: () => props.show,
  set: value => emit("update:show", value),
})
const title = computed(() => props.slot ? `选择 ${props.slot} 号位驱动盘` : "选择驱动盘")
const slotDiscs = computed(() => props.discs.filter(disc => Number(disc.partition) === Number(props.slot)))
const setFilterOptions = computed(() => {
  const sets = new Map<string, { label: string, value: string, set: any, searchText: string }>()
  for (const disc of props.discs) {
    const set = setForDisc(disc)
    const id = String(set?.id || disc?.setId || "")
    if (!id) continue
    const name = setName(disc)
    sets.set(id, { label: name, value: id, set, searchText: `${name} ${id}` })
  }
  return [...sets.values()].sort((left, right) => left.label.localeCompare(right.label, "zh-CN"))
})
const mainStatOptions = computed(() => {
  const stats = Array.from(new Set<string>(slotDiscs.value
    .map(disc => String(disc.mainStat?.stat ?? ""))
    .filter(Boolean)))
    .sort((left, right) => storedStatLabel(left, "", props.meta).localeCompare(storedStatLabel(right, "", props.meta), "zh-CN"))
  return [
    { label: "全部主词条", value: "" },
    ...stats.map(stat => ({ label: storedStatLabel(stat, "", props.meta), value: stat })),
  ]
})
const filteredDiscs = computed(() => {
  const needle = search.value.trim().toLowerCase()
  return slotDiscs.value
    .filter(disc => {
      const set = setForDisc(disc)
      const discSetId = String(set?.id || disc?.setId || "")
      const scannerSequence = driveDiscScannerSequence(disc)
      const displayId = driveDiscDisplayId(disc)
      const haystack = [
        disc.id,
        disc.setId,
        disc.setName,
        setName(disc),
        scannerSequence,
        scannerSequence !== null ? `#${scannerSequence}` : "",
        displayId,
        ...driveDiscSourceDescriptors(disc).map(source => source.label),
        ...[disc.mainStat, ...(disc.subStats ?? [])].filter(Boolean).flatMap(stat => [
          statText(stat), storedStatLabel(stat.stat, stat.mode, props.meta), stat.label,
        ]),
      ].filter(Boolean).join(" ").toLowerCase()
      return (!setFilterIds.value.length || setFilterIds.value.includes(discSetId))
        && (!mainStatFilter.value || disc.mainStat?.stat === mainStatFilter.value)
        && (!needle || haystack.includes(needle))
    })
    .sort((left, right) => {
      const leftSelected = left.id === props.selectedId ? 0 : 1
      const rightSelected = right.id === props.selectedId ? 0 : 1
      const byEffective = sortMode.value === "effective" && canSortByEffective.value
        ? effectiveRolls(right) - effectiveRolls(left)
        : 0
      return leftSelected - rightSelected
        || byEffective
        || setName(left).localeCompare(setName(right), "zh-CN")
        || scannerSequenceSortValue(left) - scannerSequenceSortValue(right)
    })
})

const { page, pageSize, pagedItems: pagedDiscs } = useDriveDiscPagination(filteredDiscs, 20)

watch(setFilterOptions, options => {
  const validIds = new Set(options.map(option => option.value))
  setFilterIds.value = setFilterIds.value.filter(id => validIds.has(id))
})

watch(() => props.show, visible => {
  if (!visible) return
  mainStatFilter.value = ""
  search.value = ""
})

watch(() => props.slot, () => {
  mainStatFilter.value = ""
  search.value = ""
})

function setForDisc(disc: any) {
  const byId = props.driveDiscSets.find(set => set.id === disc?.setId)
  if (byId) return byId
  const rawName = String(disc?.setName ?? "").trim()
  return (rawName
    ? props.driveDiscSets.find(set => labelOf(set) === rawName || set?.name?.zhCN === rawName || set?.name?.en === rawName)
    : null) ?? {
    id: String(disc?.setId ?? ""),
    name: { zhCN: rawName || String(disc?.setId ?? "未知套装") },
    images: {},
  }
}

function setName(disc: any) {
  return resolveDriveDiscDisplaySetName(disc, labelOf(setForDisc(disc)))
}

function statText(stat: any) {
  return formatDriveDiscStat(stat, props.meta)
}

function rarityLevelText(disc: any) {
  const rarity = disc?.rarity ? String(disc.rarity) : "-"
  const level = Number(disc?.level)
  return `${rarity}${Number.isFinite(level) ? ` +${level}` : ""}`
}

function scannerSequenceSortValue(disc: any) {
  const sequence = Number(driveDiscScannerSequence(disc))
  return Number.isFinite(sequence) ? sequence : 999999
}

function discAriaLabel(disc: any) {
  const sequence = driveDiscScannerSequence(disc)
  const sourceText = driveDiscSourceText(disc)
  return [
    `选择 ${props.slot}号位 ${setName(disc)}`,
    sourceText ? `来源 ${sourceText}` : "",
    sequence !== null ? `扫描序号 ${sequence}` : "",
  ].filter(Boolean).join(" ")
}

function reservationFor(disc: any) {
  const ownerId = String(disc?.reservedForAgentId ?? "").trim()
  if (!ownerId) return { label: "公共", type: "default" as const, state: "public" }
  const owner = props.agents.find(agent => agent.id === ownerId)
  if (!owner) return { label: `未知角色 · ${ownerId}`, type: "warning" as const, state: "unknown" }
  const ownerName = labelOf(owner)
  return ownerId === props.targetAgentId
    ? { label: `当前预设角色 · ${ownerName}`, type: "success" as const, state: "current" }
    : { label: `其他角色 · ${ownerName}`, type: "error" as const, state: "other" }
}

function restrictionFor(disc: any) {
  const reservation = reservationFor(disc)
  if (!props.showExclusion) return reservation
  const usage = driveDiscUsageStateForAgent(disc, props.targetAgentId)
  if (usage.state === "excluded-explicit") {
    return { label: "当前角色已排除", type: "error" as const, state: usage.state }
  }
  if (usage.state === "excluded-by-reservation") {
    return { label: `自动排除 · ${reservation.label}`, type: "warning" as const, state: usage.state }
  }
  return { ...reservation, state: usage.state }
}

function filterSelectOption(pattern: string, option: any) {
  const needle = pattern.trim().toLowerCase()
  return !needle || String(option?.searchText ?? option?.label ?? option?.value ?? "").toLowerCase().includes(needle)
}

function renderSetLabel(option: any) {
  const set = option?.set ?? props.driveDiscSets.find(item => item.id === option?.value)
  const name = labelOf(set) || String(option?.label ?? option?.value ?? "未知套装")
  return h("span", { class: "manual-disc-set-select-label" }, [
    h(ImageAvatar, { src: thumbnailForDriveDiscSet(set), name, size: 22, round: true, bare: true }),
    h("span", { class: "manual-disc-set-select-name", title: name }, name),
  ])
}

function updateSetFilter(value: Array<string | number> | null) {
  setFilterIds.value = Array.isArray(value) ? value.map(String) : []
}

function clearFilters() {
  search.value = ""
  mainStatFilter.value = ""
  setFilterIds.value = []
}

function choose(disc: any) {
  emit("select", disc)
}

function clearSlot() {
  emit("clear")
}
</script>

<template>
  <NModal v-model:show="modalVisible" preset="card" :title="title" class="calculation-modal" style="width: min(1020px, calc(100vw - 24px)); max-width: 1020px">
    <div class="section-band calculation-modal-body manual-disc-picker ui-layout-scope" :data-layout-surface="surface">
      <div class="manual-disc-picker-head">
        <span class="manual-disc-picker-head-copy">
          <span>只显示当前号位的已有驱动盘</span>
          <NTag round size="small">{{ filteredDiscs.length }} 件可选</NTag>
        </span>
        <span class="manual-disc-picker-head-actions">
          <WorkbenchSegmentedControl
            v-if="canSortByEffective"
            class="manual-disc-sort-seg"
            :model-value="sortMode"
            :options="sortOptions"
            aria-label="驱动盘排序方式"
            @update:model-value="sortMode = $event === 'set' ? 'set' : 'effective'"
          />
          <NButton v-if="hasActiveFilters" size="tiny" @click="clearFilters">清空筛选</NButton>
        </span>
      </div>
      <div class="manual-disc-filter-row ui-field-grid ui-field-grid--comfortable" data-layout-surface="manual-drive-disc-filters">
        <div class="metric" data-layout-field>
          <dt>套装</dt>
          <dd>
            <NSelect
              class="manual-disc-set-select"
              :value="setFilterIds"
              :options="setFilterOptions"
              :filter="filterSelectOption"
              :render-label="renderSetLabel"
              max-tag-count="responsive"
              multiple
              filterable
              clearable
              placeholder="请选择套装"
              aria-label="驱动盘套装筛选"
              @update:value="updateSetFilter"
            />
          </dd>
        </div>
        <div class="metric" data-layout-field>
          <dt>主词条</dt>
          <dd>
            <NSelect
              :value="mainStatFilter"
              :options="mainStatOptions"
              clearable
              aria-label="驱动盘主词条筛选"
              @update:value="mainStatFilter = String($event ?? '')"
            />
          </dd>
        </div>
        <div class="metric" data-layout-field>
          <dt>搜索</dt>
          <dd><NInput v-model:value="search" clearable placeholder="套装、属性、序号" aria-label="搜索驱动盘" /></dd>
        </div>
      </div>

      <div v-if="filteredDiscs.length" class="manual-disc-option-list">
        <button
          v-for="disc in pagedDiscs"
          :key="disc.id"
          type="button"
          class="manual-disc-option"
          :class="{
            active: selectedId === disc.id,
            conflict: showReservation && ['other', 'unknown', 'excluded-by-reservation'].includes(restrictionFor(disc).state),
          }"
          :aria-label="discAriaLabel(disc)"
          @click="choose(disc)"
        >
          <div class="manual-disc-vinyl-left">
            <div class="manual-disc-vinyl-head">
              <span class="manual-disc-slot-badge">{{ disc.partition }}</span>
              <strong class="manual-disc-set-title">{{ setName(disc) }}</strong>
              <span class="manual-disc-rarity-lvl">{{ rarityLevelText(disc) }}</span>
            </div>
            <div class="manual-disc-vinyl-main">
              <img :src="thumbnailForDriveDiscSet(setForDisc(disc))" alt="" loading="lazy" decoding="async">
              <div class="manual-disc-main-copy">
                <small>{{ mainStatLabel(disc) }}</small>
                <strong class="num">{{ mainStatValue(disc) || statText(disc.mainStat) }}</strong>
              </div>
            </div>
            <div class="manual-disc-option-tags">
              <em v-if="canSortByEffective" class="manual-disc-effective" :title="`当前角色的有效副词条 ${effectiveRolls(disc)} 条（含强化次数）`">有效 {{ effectiveRolls(disc) }}</em>
              <DriveDiscSourceTags :disc="disc" show-scanner-sequence />
              <NTag v-if="showReservation" :type="restrictionFor(disc).type" size="small" round>
                {{ restrictionFor(disc).label }}
              </NTag>
            </div>
          </div>
          <span class="manual-disc-vinyl-divider" aria-hidden="true"></span>
          <div class="manual-disc-option-stat">
            <span
              v-for="(row, idx) in subStatRows(disc)"
              :key="`${disc.id}-${row.stat}-${idx}`"
              class="manual-disc-sub-row"
              :class="{ 'is-important': row.important }"
            >
              <span class="manual-disc-sub-label">{{ row.label }}</span>
              <span class="manual-disc-sub-roll num">{{ row.rolls ? ` ${row.rolls}` : "" }}</span>
              <span class="manual-disc-sub-val num">{{ ` ${row.value}` }}</span>
            </span>
            <span v-if="!subStatRows(disc).length" class="manual-disc-sub-empty">-</span>
          </div>
        </button>
      </div>
      <DriveDiscPickerEmpty v-else :has-slot-discs="slotDiscs.length > 0" :inventory-in-new-tab="inventoryInNewTab" @clear-filters="clearFilters" />
      <DriveDiscPagination v-if="filteredDiscs.length" v-model:page="page" :total="filteredDiscs.length" :page-size="pageSize" />
    </div>
    <template #footer>
      <div class="drawer-footer calculation-modal-footer">
        <span class="modal-summary">{{ slot ? `${slot} 号位 · 点击整卡立即装备` : "未选择槽位" }}</span>
        <span class="toolbar">
          <NButton type="error" :disabled="!selectedId" @click="clearSlot">{{ clearLabel }}</NButton>
          <NButton @click="modalVisible = false">关闭</NButton>
        </span>
      </div>
    </template>
  </NModal>
</template>

<style scoped>
.manual-disc-picker {
  gap: 10px;
}

.manual-disc-picker-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 10px;
  color: var(--app-muted);
  font-size: 12px;
}

.manual-disc-picker-head-copy,
.manual-disc-picker-head-actions {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.manual-disc-sort-seg {
  max-width: 240px;
}

.manual-disc-effective {
  display: inline-flex;
  align-items: center;
  padding: 1px 7px;
  border: 1px solid var(--app-blue-line);
  border-radius: 999px;
  background: var(--app-blue-soft);
  color: var(--app-blue-strong);
  font-size: 11px;
  font-style: normal;
  font-weight: 700;
}

.manual-disc-filter-row {
  --ui-field-min: 180px;
  gap: 8px;
}

:global(.manual-disc-set-select-label) {
  display: inline-flex;
  align-items: center;
  max-width: 100%;
  min-width: 0;
  gap: 6px;
  vertical-align: middle;
}

:global(.manual-disc-set-select-label .avatar) {
  flex: 0 0 auto;
}

:global(.manual-disc-set-select-label .avatar img) {
  object-fit: contain;
}

:global(.manual-disc-set-select-name) {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.manual-disc-set-select :deep(.n-base-selection-tags) {
  min-width: 0;
}

.manual-disc-set-select :deep(.n-tag__content) {
  min-width: 0;
  max-width: 100%;
}

/* v3.1 左右分栏黑胶盘网格：整卡单次点选，无嵌套操作按钮 */
.manual-disc-option-list {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-auto-rows: max-content;
  gap: 9px;
}

@container ui-layout (min-width: 720px) {
  .manual-disc-option-list {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

.manual-disc-option {
  display: grid;
  grid-template-columns: minmax(0, 1.05fr) 1px minmax(0, 1fr);
  align-items: stretch;
  gap: 0 11px;
  width: 100%;
  min-height: 108px;
  padding: 9px 11px;
  border: 1px solid var(--app-radio-card-border);
  border-radius: 11px;
  background: var(--app-radio-card-bg);
  color: inherit;
  box-shadow: var(--app-radio-card-shadow);
  text-align: left;
  cursor: pointer;
  transition: border-color 0.14s ease, background-color 0.14s ease, box-shadow 0.14s ease;
}

.manual-disc-option:hover {
  border-color: var(--app-radio-card-hover-border);
  background: var(--app-radio-card-hover-bg);
}

.manual-disc-option.active {
  border-color: var(--app-blue);
  background: var(--app-radio-card-active-bg);
  box-shadow: var(--app-radio-card-active-shadow);
}

.manual-disc-option.conflict {
  border-color: var(--app-amber-line);
}

.manual-disc-option:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 1px;
}

.manual-disc-vinyl-left {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 6px;
  min-width: 0;
}

.manual-disc-vinyl-head {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.manual-disc-slot-badge {
  display: inline-grid;
  place-items: center;
  flex: 0 0 22px;
  width: 22px;
  height: 20px;
  border: 1px solid var(--app-slot-border, transparent);
  border-radius: 5px;
  background: var(--app-slot-bg);
  color: var(--app-slot-ink);
  font-family: var(--app-font-num);
  font-size: 12.5px;
  font-weight: 800;
  line-height: 1;
}

.manual-disc-set-title {
  color: var(--app-text);
  font-size: 12.5px;
  font-weight: 750;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.manual-disc-rarity-lvl {
  margin-left: auto;
  color: var(--app-muted);
  font-family: var(--app-font-num);
  font-size: 11.5px;
  white-space: nowrap;
}

.manual-disc-vinyl-main {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.manual-disc-vinyl-main img {
  flex: 0 0 44px;
  width: 44px;
  height: 44px;
  object-fit: contain;
  border: 0;
  border-radius: 50%;
  background: transparent;
  filter: drop-shadow(0 2px 4px rgba(15, 23, 42, 0.16));
}

.manual-disc-main-copy {
  display: grid;
  gap: 1px;
  min-width: 0;
}

.manual-disc-main-copy small {
  color: var(--app-muted);
  font-size: 11.5px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.manual-disc-main-copy strong {
  color: var(--app-text);
  font-family: var(--app-font-num);
  font-size: 15.5px;
  font-weight: 800;
  line-height: 1.15;
}

.manual-disc-option-tags {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
}

.manual-disc-vinyl-divider {
  background: var(--app-border);
}

.manual-disc-option-stat {
  display: grid;
  align-content: center;
  gap: 4px;
  min-width: 0;
}

.manual-disc-sub-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 24px minmax(36px, auto);
  align-items: center;
  gap: 4px;
  font-size: 12px;
  line-height: 1.3;
  color: var(--app-muted);
}

.manual-disc-sub-row.is-important {
  color: var(--app-highlight);
  font-weight: 700;
}

.manual-disc-sub-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.manual-disc-sub-roll {
  text-align: right;
  color: var(--app-highlight);
  font-family: var(--app-font-num);
  font-size: 11.5px;
  font-weight: 750;
}

.manual-disc-sub-val {
  text-align: right;
  color: var(--app-text);
  font-family: var(--app-font-num);
  font-weight: 650;
}

.manual-disc-sub-row.is-important .manual-disc-sub-val {
  color: var(--app-highlight);
}

.manual-disc-sub-empty {
  color: var(--app-muted);
  font-size: 12px;
}

@media (max-width: 680px) {
  .manual-disc-filter-row {
    grid-template-columns: 1fr;
  }

  .manual-disc-option {
    grid-template-columns: minmax(0, 1fr);
    gap: 8px;
  }

  .manual-disc-vinyl-divider {
    height: 1px;
  }
}
</style>
