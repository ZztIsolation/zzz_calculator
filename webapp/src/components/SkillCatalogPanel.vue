<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue"
import { NInput, NScrollbar } from "naive-ui"
import { Check, Plus, RefreshCw, Search } from "lucide-vue-next"
import {
  GENERATED_HIT_TOTAL_ROW_ID,
  damageSkillRowsWithGeneratedTotals,
  defaultSkillLevel,
  isSkillMoveUnlockedForCinema,
  normalizeSkillLevel,
  skillLevelLabel,
  skillRowValue,
} from "@core/skillMultiplierCandidates.js"
import { formatPercent, labelOf, skillCategoryLabel, skillRowLabel } from "@/utils/format"

export interface SkillCatalogPickPayload {
  skillMultiplier: number
  skillRef: {
    agentSkillId: string
    categoryId: string
    moveId: string
    rowId: string
    level: string | number
  }
  eventCountRange?: {
    min: number
    max: number | null
    default: number
  }
  summary: string
}

const props = withDefaults(defineProps<{
  skillCatalog: any
  skillLevels: Record<string, any>
  cinemaLevel?: number | null
  mode?: "add" | "replace" | "select"
  activeSkillRef?: {
    categoryId?: string
    moveId?: string
    rowId?: string
  } | null
  layout?: "column" | "grid"
  emptyHint?: string
}>(), {
  cinemaLevel: null,
  mode: "add",
  activeSkillRef: null,
  layout: "column",
  emptyHint: "当前角色暂无技能倍率目录",
})

const emit = defineEmits<{
  pick: [payload: SkillCatalogPickPayload]
}>()

const query = ref("")
const selectedCategoryId = ref("")
const searchInputRef = ref<any>(null)

const availableCategories = computed(() => {
  const categories = Array.isArray(props.skillCatalog?.categories) ? props.skillCatalog.categories : []
  return categories.filter((category: any) =>
    (category?.moves ?? []).some((move: any) =>
      isSkillMoveUnlockedForCinema(move, props.cinemaLevel)
      && damageSkillRowsWithGeneratedTotals(category, move).length > 0,
    ),
  )
})

watch(() => props.skillCatalog?.id, () => {
  selectedCategoryId.value = ""
  query.value = ""
})

watch(availableCategories, categories => {
  if (selectedCategoryId.value && !categories.some((category: any) => category.id === selectedCategoryId.value)) {
    selectedCategoryId.value = ""
  }
})

function shortCategoryLabel(category: any): string {
  const id = String(category?.id ?? "")
  const shortMap: Record<string, string> = {
    basic: "普攻",
    dodge: "闪避",
    assist: "支援",
    special: "特殊技",
    chain: "连携/终结",
    core_skill: "核心技",
  }
  return shortMap[id] ?? skillCategoryLabel(id, category)
}

function conciseRowName(row: any): string {
  const full = skillRowLabel(row).trim()
  if (!full) return "伤害"
  if (full === "总伤害倍率" || full === "总倍率") return "总倍率"
  if (full === "伤害倍率") return "伤害"
  if (full.endsWith("总伤害倍率") && full.length > 5) return `${full.slice(0, -5)}总伤`
  if (full.endsWith("伤害倍率") && full.length > 4) return full.slice(0, -4)
  return full
}

function normalizeEventCountRange(value: any) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const min = Number.isFinite(Number(value.min)) ? Number(value.min) : 0
  const requestedMax = Number(value.max)
  const max = Number.isFinite(requestedMax) ? Math.max(min, requestedMax) : null
  const requestedDefault = Number(value.default)
  const fallbackDefault = Number.isFinite(requestedDefault) ? requestedDefault : min
  return {
    min,
    max,
    default: Math.max(min, max === null ? fallbackDefault : Math.min(max, fallbackDefault)),
  }
}

interface CatalogRowItem {
  category: any
  move: any
  row: any
  level: string | number
  levelText: string
  value: number
  valueText: string
  fullRowLabel: string
  conciseLabel: string
  isTotal: boolean
  isActive: boolean
}

interface CatalogMoveGroup {
  key: string
  category: any
  categoryLabel: string
  move: any
  moveLabel: string
  levelText: string
  rows: CatalogRowItem[]
  singleRow: CatalogRowItem | null
}

function isRowActive(categoryId: string, moveId: string, rowId: string): boolean {
  if (!props.activeSkillRef) return false
  return String(props.activeSkillRef.categoryId ?? "") === categoryId
    && String(props.activeSkillRef.moveId ?? "") === moveId
    && String(props.activeSkillRef.rowId ?? "") === rowId
}

const groupedMoves = computed<CatalogMoveGroup[]>(() => {
  const needle = query.value.trim().toLowerCase()
  const groups: CatalogMoveGroup[] = []

  for (const category of availableCategories.value) {
    if (selectedCategoryId.value && category.id !== selectedCategoryId.value) continue
    const catFull = skillCategoryLabel(category.id, category)
    const catShort = shortCategoryLabel(category)

    for (const move of category.moves ?? []) {
      if (!isSkillMoveUnlockedForCinema(move, props.cinemaLevel)) continue
      const damageRows = damageSkillRowsWithGeneratedTotals(category, move)
      if (!damageRows.length) continue
      const moveLabel = labelOf(move)
      const matchedRows: CatalogRowItem[] = []

      for (const row of damageRows) {
        const level = normalizeSkillLevel(
          category,
          move,
          row,
          props.skillLevels?.[category.id] ?? defaultSkillLevel(category, move, row),
        )
        const value = skillRowValue(category, move, row, level)
        if (!Number.isFinite(value)) continue
        const fullRowLabel = skillRowLabel(row) || "伤害倍率"
        const conciseLabel = conciseRowName(row)
        const levelText = skillLevelLabel(category, level)
        const valueText = formatPercent(value / 100, 3)

        if (needle) {
          const haystack = [
            catFull,
            catShort,
            moveLabel,
            fullRowLabel,
            conciseLabel,
            valueText,
            String(value),
          ].join(" ").toLowerCase()
          if (!haystack.includes(needle)) continue
        }

        matchedRows.push({
          category,
          move,
          row,
          level,
          levelText,
          value,
          valueText,
          fullRowLabel,
          conciseLabel,
          isTotal: row.id === GENERATED_HIT_TOTAL_ROW_ID || fullRowLabel.includes("总伤害倍率"),
          isActive: isRowActive(String(category.id), String(move.id), String(row.id)),
        })
      }

      if (!matchedRows.length) continue
      const isSingleRow = damageRows.length === 1 && matchedRows.length === 1
      groups.push({
        key: `${category.id}:${move.id}`,
        category,
        categoryLabel: catShort,
        move,
        moveLabel,
        levelText: matchedRows[0].levelText,
        rows: matchedRows,
        singleRow: isSingleRow ? matchedRows[0] : null,
      })
    }
  }
  return groups
})

const totalMatchedRows = computed(() => groupedMoves.value.reduce((acc, group) => acc + group.rows.length, 0))

function pickItem(item: CatalogRowItem) {
  const eventCountRange = normalizeEventCountRange(item.row?.eventCountRange)
  emit("pick", {
    skillMultiplier: item.value,
    skillRef: {
      agentSkillId: String(props.skillCatalog?.id ?? ""),
      categoryId: String(item.category.id),
      moveId: String(item.move.id),
      rowId: String(item.row.id),
      level: item.level,
    },
    ...(eventCountRange ? { eventCountRange } : {}),
    summary: `${skillCategoryLabel(item.category.id, item.category)} / ${labelOf(item.move)} / ${item.fullRowLabel} · ${item.levelText} · ${item.valueText}`,
  })
}

function focusSearch() {
  void nextTick(() => {
    const inputEl = searchInputRef.value?.inputElRef ?? searchInputRef.value?.$el?.querySelector?.("input")
    inputEl?.focus?.()
  })
}

function resetFilters() {
  query.value = ""
  selectedCategoryId.value = ""
}

defineExpose({
  focusSearch,
  resetFilters,
})
</script>

<template>
  <div class="skill-catalog" :class="{ 'skill-catalog--grid': layout === 'grid' }" data-testid="skill-catalog-panel">
    <div class="skill-catalog-controls">
      <NInput
        ref="searchInputRef"
        v-model:value="query"
        size="small"
        clearable
        placeholder="搜索招式、伤害段、倍率..."
        data-testid="skill-catalog-search"
      >
        <template #prefix><Search :size="13" class="skill-catalog-search-icon" /></template>
      </NInput>
      <div v-if="availableCategories.length > 1" class="skill-catalog-cats" role="tablist" aria-label="技能分类筛选">
        <button
          type="button"
          role="tab"
          class="skill-cat-pill"
          :class="{ 'is-active': selectedCategoryId === '' }"
          :aria-selected="selectedCategoryId === ''"
          data-testid="skill-cat-all"
          @click="selectedCategoryId = ''"
        >
          全部
        </button>
        <button
          v-for="cat in availableCategories"
          :key="cat.id"
          type="button"
          role="tab"
          class="skill-cat-pill"
          :class="{ 'is-active': selectedCategoryId === cat.id }"
          :aria-selected="selectedCategoryId === cat.id"
          :title="skillCategoryLabel(cat.id, cat)"
          :data-testid="`skill-cat-${cat.id}`"
          @click="selectedCategoryId = cat.id"
        >
          {{ shortCategoryLabel(cat) }}
        </button>
      </div>
    </div>

    <div class="skill-catalog-scroll">
      <NScrollbar class="skill-catalog-scrollbar">
        <div v-if="groupedMoves.length" class="skill-catalog-list" :class="{ 'skill-catalog-list--grid': layout === 'grid' }">
          <template v-for="group in groupedMoves" :key="group.key">
            <!-- 单倍率招式：直接呈现单行，消除多余“伤害倍率”副标 -->
            <button
              v-if="group.singleRow"
              type="button"
              class="skill-single-row"
              :class="{ 'is-active': group.singleRow.isActive }"
              :data-testid="`skill-pick-${group.category.id}-${group.move.id}-${group.singleRow.row.id}`"
              :data-move-id="group.move.id"
              :data-row-id="group.singleRow.row.id"
              :title="`${group.moveLabel} · ${group.singleRow.fullRowLabel} · ${group.singleRow.levelText} · ${group.singleRow.valueText}`"
              @click="pickItem(group.singleRow)"
            >
              <span class="skill-single-copy">
                <strong class="skill-move-name">{{ group.moveLabel }}</strong>
                <span class="skill-cat-tag">{{ group.categoryLabel }} · {{ group.levelText }}</span>
              </span>
              <span class="skill-row-right">
                <span class="skill-row-mult">{{ group.singleRow.valueText }}</span>
                <span class="skill-pick-cue" :class="{ 'is-active': group.singleRow.isActive }">
                  <template v-if="mode === 'add'">
                    <Plus :size="13" aria-hidden="true" />
                  </template>
                  <template v-else-if="mode === 'replace'">
                    <Check v-if="group.singleRow.isActive" :size="12" aria-hidden="true" />
                    <RefreshCw v-else :size="11" aria-hidden="true" />
                    <span>{{ group.singleRow.isActive ? "当前" : "替换" }}</span>
                  </template>
                  <template v-else>
                    <Check v-if="group.singleRow.isActive" :size="12" aria-hidden="true" />
                    <span>{{ group.singleRow.isActive ? "已选" : "选择" }}</span>
                  </template>
                </span>
              </span>
            </button>

            <!-- 多段招式：招式名分组，各伤害段紧凑缩进 -->
            <section v-else class="skill-move-group">
              <header class="skill-move-group-head">
                <strong class="skill-move-name" :title="group.moveLabel">{{ group.moveLabel }}</strong>
                <span class="skill-cat-tag">{{ group.categoryLabel }} · {{ group.levelText }}</span>
              </header>
              <div class="skill-move-segments">
                <button
                  v-for="item in group.rows"
                  :key="item.row.id"
                  type="button"
                  class="skill-segment-row"
                  :class="{ 'is-active': item.isActive, 'is-total': item.isTotal }"
                  :data-testid="`skill-pick-${item.category.id}-${item.move.id}-${item.row.id}`"
                  :data-move-id="item.move.id"
                  :data-row-id="item.row.id"
                  :title="`${group.moveLabel} · ${item.fullRowLabel} · ${item.levelText} · ${item.valueText}`"
                  @click="pickItem(item)"
                >
                  <span class="skill-segment-name">
                    <span>{{ item.conciseLabel }}</span>
                    <span v-if="item.isTotal" class="skill-total-badge">合计</span>
                  </span>
                  <span class="skill-row-right">
                    <span class="skill-row-mult">{{ item.valueText }}</span>
                    <span class="skill-pick-cue" :class="{ 'is-active': item.isActive }">
                      <template v-if="mode === 'add'">
                        <Plus :size="13" aria-hidden="true" />
                      </template>
                      <template v-else-if="mode === 'replace'">
                        <Check v-if="item.isActive" :size="12" aria-hidden="true" />
                        <RefreshCw v-else :size="11" aria-hidden="true" />
                        <span>{{ item.isActive ? "当前" : "替换" }}</span>
                      </template>
                      <template v-else>
                        <Check v-if="item.isActive" :size="12" aria-hidden="true" />
                        <span>{{ item.isActive ? "已选" : "选择" }}</span>
                      </template>
                    </span>
                  </span>
                </button>
              </div>
            </section>
          </template>
        </div>
        <div v-else class="skill-catalog-empty" data-testid="skill-catalog-empty">
          {{ query.trim() ? `没有匹配「${query.trim()}」的招式或倍率（共 0 项）` : emptyHint }}
        </div>
      </NScrollbar>
    </div>

    <div v-if="availableCategories.length" class="skill-catalog-meta">
      <span>共 {{ totalMatchedRows }} 项伤害倍率 · 跟随当前角色技能等级</span>
    </div>
  </div>
</template>

<style scoped>
.skill-catalog {
  display: flex;
  flex-direction: column;
  flex: 1 1 0;
  min-height: 0;
  min-width: 0;
  gap: 8px;
}

.skill-catalog-controls {
  display: grid;
  gap: 7px;
  flex-shrink: 0;
}

.skill-catalog-search-icon {
  color: var(--app-muted);
}

.skill-catalog-cats {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.skill-cat-pill {
  height: 24px;
  padding: 0 9px;
  border: 1px solid var(--app-radio-card-border);
  border-radius: 999px;
  background: var(--app-radio-card-bg);
  color: var(--app-text-secondary);
  font: inherit;
  font-size: 11.5px;
  font-weight: 650;
  cursor: pointer;
  white-space: nowrap;
  transition: border-color 0.12s ease, background-color 0.12s ease, color 0.12s ease;
}

.skill-cat-pill:hover {
  border-color: var(--app-radio-card-hover-border);
  background: var(--app-radio-card-hover-bg);
  color: var(--app-text);
}

.skill-cat-pill.is-active {
  border-color: var(--app-blue);
  background: var(--app-blue);
  color: var(--app-accent-on);
}

.skill-cat-pill:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 1px;
}

.skill-catalog-scroll {
  display: flex;
  flex-direction: column;
  flex: 1 1 0;
  min-height: 0;
  min-width: 0;
  border: 1px solid var(--app-border);
  border-radius: 10px;
  background: var(--app-panel-sunken);
  overflow: hidden;
}

.skill-catalog-scroll :deep(.skill-catalog-scrollbar) {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  height: auto;
  min-height: 0;
}

.skill-catalog-scroll :deep(.skill-catalog-scrollbar > .n-scrollbar-container) {
  flex: 1 1 auto;
  height: auto;
  min-height: 0;
  overscroll-behavior: contain;
}

.skill-catalog-list {
  display: grid;
  gap: 6px;
  padding: 8px;
}

.skill-catalog-list--grid {
  grid-template-columns: minmax(0, 1fr);
  align-items: start;
}

@container ui-layout (min-width: 720px) {
  .skill-catalog-list--grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }
}

.skill-single-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  min-height: 40px;
  padding: 7px 9px;
  border: 1px solid var(--app-radio-card-border);
  border-radius: 9px;
  background: var(--app-radio-card-bg);
  color: var(--app-text);
  box-shadow: var(--app-radio-card-shadow);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.14s ease, background-color 0.14s ease, box-shadow 0.14s ease;
}

.skill-single-row:hover {
  border-color: var(--app-radio-card-hover-border);
  background: var(--app-radio-card-hover-bg);
}

.skill-single-row.is-active {
  border-color: var(--app-blue);
  background: var(--app-radio-card-active-bg);
  box-shadow: var(--app-radio-card-active-shadow);
}

.skill-single-row:focus-visible,
.skill-segment-row:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 1px;
}

.skill-single-copy {
  display: grid;
  gap: 1px;
  min-width: 0;
}

.skill-move-group {
  display: grid;
  gap: 4px;
  padding: 7px 8px 8px;
  border: 1px solid var(--app-radio-card-border);
  border-radius: 9px;
  background: var(--app-radio-card-bg);
  box-shadow: var(--app-radio-card-shadow);
  min-width: 0;
}

.skill-move-group-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  padding: 0 2px 3px;
  border-bottom: 1px solid var(--app-border);
  min-width: 0;
}

.skill-move-name {
  font-size: 12.5px;
  font-weight: 750;
  color: var(--app-text);
  line-height: 1.3;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}

.skill-cat-tag {
  flex: 0 0 auto;
  font-size: 10.5px;
  font-weight: 650;
  color: var(--app-muted);
  white-space: nowrap;
}

.skill-move-segments {
  display: grid;
  gap: 3px;
}

.skill-segment-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  min-height: 30px;
  padding: 4px 6px 4px 8px;
  border: 1px solid transparent;
  border-radius: 7px;
  background: transparent;
  color: var(--app-text);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.12s ease, background-color 0.12s ease;
}

.skill-segment-row:hover {
  border-color: var(--app-radio-card-hover-border);
  background: var(--app-radio-card-hover-bg);
}

.skill-segment-row.is-active {
  border-color: var(--app-blue);
  background: var(--app-radio-card-active-bg);
  box-shadow: var(--app-radio-card-active-shadow);
}

.skill-segment-name {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  font-size: 12px;
  font-weight: 600;
  color: var(--app-text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.skill-segment-row.is-active .skill-segment-name {
  color: var(--app-text);
  font-weight: 750;
}

.skill-total-badge {
  flex: 0 0 auto;
  padding: 0 5px;
  border-radius: 4px;
  border: 1px solid var(--app-accent-surface-border);
  background: var(--app-accent-surface);
  color: var(--app-blue-strong);
  font-size: 10px;
  font-weight: 700;
  line-height: 16px;
}

.skill-row-right {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.skill-row-mult {
  font-family: var(--app-font-num);
  font-variant-numeric: tabular-nums;
  font-size: 12px;
  font-weight: 750;
  color: var(--app-text);
  white-space: nowrap;
}

.skill-pick-cue {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 3px;
  min-width: 24px;
  height: 22px;
  padding: 0 6px;
  border: 1px solid var(--app-radio-card-border);
  border-radius: 6px;
  background: var(--app-panel);
  color: var(--app-text-secondary);
  font-size: 11px;
  font-weight: 700;
  white-space: nowrap;
  transition: border-color 0.12s ease, background-color 0.12s ease, color 0.12s ease;
}

.skill-single-row:hover .skill-pick-cue,
.skill-segment-row:hover .skill-pick-cue {
  border-color: var(--app-blue);
  background: var(--app-blue);
  color: var(--app-accent-on);
}

.skill-pick-cue.is-active {
  border-color: var(--app-blue);
  background: var(--app-blue);
  color: var(--app-accent-on);
}

.skill-catalog-empty {
  padding: 24px 12px;
  text-align: center;
  color: var(--app-muted);
  font-size: 12.5px;
}

.skill-catalog-meta {
  flex-shrink: 0;
  font-size: 11px;
  color: var(--app-muted);
}
</style>
