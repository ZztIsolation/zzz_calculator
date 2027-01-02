<script setup lang="ts">
import { computed, ref, watch } from "vue"
import { NButton, NModal } from "naive-ui"
import { Search } from "lucide-vue-next"
import { thumbnailForDriveDiscSet } from "@/utils/assets"
import { labelOf } from "@/utils/format"

/** 优化约束里“限定 4 件套 / 额外 2 件套”的多选弹窗；选择先存在草稿里，点“应用限制”才提交 */
const props = withDefaults(defineProps<{
  show: boolean
  title: string
  sets: any[]
  /** 打开时的草稿初始值 */
  initialIds: string[]
  /** 当前已生效的选择，用于判断草稿是否有改动 */
  committedIds: readonly string[]
  /** 是否至少需要选一项 */
  requireSelection?: boolean
  /** 每个套装下方的说明文字（如 2 件套效果） */
  describe?: ((set: any) => string) | null
  emptySummary: string
  selectedSummary: (count: number) => string
}>(), {
  requireSelection: false,
  describe: null,
})

const emit = defineEmits<{
  "update:show": [show: boolean]
  apply: [ids: string[]]
}>()

type SetEffectCategory = "all" | "crit" | "atk" | "anomaly" | "element" | "utility"

const SET_CATEGORY_DEFS: Array<{ key: Exclude<SetEffectCategory, "all">, label: string }> = [
  { key: "crit", label: "暴击·直伤" },
  { key: "atk", label: "攻击·贯穿·锐化" },
  { key: "anomaly", label: "异常" },
  { key: "element", label: "属性增伤" },
  { key: "utility", label: "能量·失衡·防御" },
]

const CRIT_STATS = new Set(["critRate", "critDmg", "dmgBonus", "penRatio"])
const ATK_SPECIAL_STATS = new Set(["atk", "atkPct", "sheerDmgBonus", "sheerForce", "sharpDmgBonus", "lacerationDmg"])
const ANOMALY_STATS = new Set(["anomalyProficiency", "anomalyMastery", "anomalyDamageBonus", "disorderDamageBonus"])
const ELEMENT_STATS = new Set(["fireDmg", "iceDmg", "electricDmg", "etherDmg", "physicalDmg", "windDmg", "fireDefIgnore"])
const UTILITY_STATS = new Set(["energyRegen", "impact", "def", "defPct", "hp", "hpPct"])

function collectSetStats(set: any): Set<string> {
  const stats = new Set<string>()
  const buckets = [
    set?.twoPiece?.effects,
    set?.fourPiece?.selfBuff?.effects,
    set?.fourPiece?.teamBuff?.effects,
    set?.fourPiece?.effects,
  ]
  for (const list of buckets) {
    if (!Array.isArray(list)) continue
    for (const rule of list) {
      const stat = String(rule?.stat ?? "").trim()
      if (stat) stats.add(stat)
    }
  }
  return stats
}

function categoriesForSet(set: any): Set<Exclude<SetEffectCategory, "all">> {
  const stats = collectSetStats(set)
  const matched = new Set<Exclude<SetEffectCategory, "all">>()
  for (const stat of stats) {
    if (CRIT_STATS.has(stat)) matched.add("crit")
    if (ATK_SPECIAL_STATS.has(stat)) matched.add("atk")
    if (ANOMALY_STATS.has(stat)) matched.add("anomaly")
    if (ELEMENT_STATS.has(stat)) matched.add("element")
    if (UTILITY_STATS.has(stat)) matched.add("utility")
  }
  return matched
}

const draftIds = ref<string[]>([])
const query = ref("")
const selectedCategory = ref<SetEffectCategory>("all")

watch(() => props.show, visible => {
  if (visible) {
    draftIds.value = [...props.initialIds]
    query.value = ""
    selectedCategory.value = "all"
  }
}, { immediate: true })

const availableCategories = computed(() => {
  const present = new Set<Exclude<SetEffectCategory, "all">>()
  for (const set of props.sets) {
    for (const cat of categoriesForSet(set)) present.add(cat)
  }
  if (present.size < 2) return []
  return SET_CATEGORY_DEFS.filter(def => present.has(def.key))
})

const filteredSets = computed(() => {
  const needle = query.value.trim().toLowerCase()
  return props.sets.filter(set => {
    if (selectedCategory.value !== "all" && !categoriesForSet(set).has(selectedCategory.value)) {
      return false
    }
    if (!needle) return true
    const name = labelOf(set).toLowerCase()
    const enName = String(set?.name?.en ?? "").toLowerCase()
    const desc = props.describe ? String(props.describe(set) ?? "").toLowerCase() : ""
    const fourPieceText = String(set?.fourPiece?.effectText?.zhCN ?? "").toLowerCase()
    return name.includes(needle)
      || enName.includes(needle)
      || desc.includes(needle)
      || fourPieceText.includes(needle)
      || String(set.id ?? "").toLowerCase().includes(needle)
  })
})
const selectedSets = computed(() => draftIds.value
  .map(id => props.sets.find(set => set.id === id))
  .filter(Boolean))
const draftUnchanged = computed(() => [...draftIds.value].sort().join("|") === [...props.committedIds].sort().join("|"))
const summary = computed(() => draftIds.value.length ? props.selectedSummary(draftIds.value.length) : props.emptySummary)
const invalidEmpty = computed(() => Boolean(props.requireSelection && draftIds.value.length === 0))
const canApply = computed(() => !draftUnchanged.value && !invalidEmpty.value)

function hasDraft(id: string) {
  return draftIds.value.includes(id)
}

function toggleDraft(id: string) {
  const selected = new Set(draftIds.value)
  if (selected.has(id)) selected.delete(id)
  else selected.add(id)
  draftIds.value = [...selected]
}

function clearDraft() {
  draftIds.value = []
}

function resetFilters() {
  query.value = ""
  selectedCategory.value = "all"
}
</script>

<template>
  <NModal
    :show="show"
    preset="card"
    :title="title"
    class="calculation-modal"
    style="width: min(820px, calc(100vw - 24px)); max-width: 820px"
    @update:show="emit('update:show', $event)"
  >
    <div class="calculation-modal-body set-choice-shell ui-layout-scope" data-layout-surface="optimizer-set-choices">
      <div class="set-choice-toolbar">
        <div class="set-choice-search-wrap">
          <Search :size="14" class="set-choice-search-icon" aria-hidden="true" />
          <input
            v-model="query"
            type="search"
            class="set-choice-search"
            placeholder="搜索套装名称、2 件套或 4 件套效果..."
            aria-label="搜索驱动盘套装"
          >
          <button
            v-if="query"
            type="button"
            class="set-choice-search-clear"
            aria-label="清空搜索"
            @click="query = ''"
          >×</button>
        </div>
        <NButton size="small" :disabled="!draftIds.length" data-testid="set-choice-clear" @click="clearDraft">清空选择</NButton>
      </div>

      <div v-if="availableCategories.length" class="set-choice-category-row" role="group" aria-label="按套装效果分类筛选">
        <button
          type="button"
          class="set-choice-category-chip"
          :class="{ 'is-active': selectedCategory === 'all' }"
          :aria-pressed="selectedCategory === 'all'"
          data-set-category="all"
          @click="selectedCategory = 'all'"
        >全部</button>
        <button
          v-for="cat in availableCategories"
          :key="cat.key"
          type="button"
          class="set-choice-category-chip"
          :class="{ 'is-active': selectedCategory === cat.key }"
          :aria-pressed="selectedCategory === cat.key"
          :data-set-category="cat.key"
          @click="selectedCategory = cat.key"
        >{{ cat.label }}</button>
      </div>

      <div v-if="invalidEmpty" class="set-choice-banner set-choice-banner--warn" role="alert">
        {{ emptySummary }}，请点选下方套装后再应用。
      </div>
      <div v-else-if="selectedSets.length" class="set-selected-chips" data-testid="set-choice-selected-chips">
        <span v-for="set in selectedSets" :key="set.id" class="set-selected-chip">
          <span>{{ labelOf(set) }}</span>
          <button
            type="button"
            class="set-selected-chip-remove"
            :aria-label="`移除 ${labelOf(set)}`"
            @click="toggleDraft(set.id)"
          >×</button>
        </span>
      </div>
      <div v-else class="set-choice-banner">
        {{ emptySummary }}
      </div>

      <div class="set-choice-list">
        <label
          v-for="set in filteredSets"
          :key="set.id"
          class="set-choice"
          :class="{ active: hasDraft(set.id) }"
        >
          <input
            class="v3-sr-only"
            type="checkbox"
            :checked="hasDraft(set.id)"
            @change="toggleDraft(set.id)"
          >
          <img :src="thumbnailForDriveDiscSet(set)" alt="" loading="lazy" decoding="async">
          <span class="set-choice-text">
            <strong>{{ labelOf(set) }}</strong>
            <span v-if="describe">{{ describe(set) }}</span>
          </span>
          <span class="set-choice-check" aria-hidden="true">✓</span>
        </label>
        <div v-if="!filteredSets.length" class="set-choice-empty">
          <span>无匹配的驱动盘套装</span>
          <NButton v-if="query || selectedCategory !== 'all'" size="tiny" @click="resetFilters">清空筛选</NButton>
        </div>
      </div>
    </div>
    <template #footer>
      <div class="drawer-footer calculation-modal-footer set-modal-footer">
        <span class="modal-summary">{{ summary }}</span>
        <span class="toolbar">
          <NButton @click="emit('update:show', false)">取消</NButton>
          <NButton type="primary" :disabled="!canApply" @click="emit('apply', [...draftIds])">应用限制</NButton>
        </span>
      </div>
    </template>
  </NModal>
</template>

<style scoped>
.set-choice-shell {
  display: grid;
  align-content: start;
  gap: 10px;
}

.set-choice-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
}

.set-choice-search-wrap {
  position: relative;
  display: flex;
  align-items: center;
  flex: 1 1 auto;
  min-width: 0;
}

.set-choice-search-icon {
  position: absolute;
  left: 10px;
  color: var(--app-muted);
  pointer-events: none;
}

.set-choice-search {
  width: 100%;
  min-width: 0;
  height: 32px;
  padding: 0 28px 0 30px;
  border: 1px solid var(--app-border-strong);
  border-radius: 8px;
  background: var(--app-panel);
  color: var(--app-text);
  font: inherit;
  font-size: 13px;
}

.set-choice-search:hover {
  border-color: var(--app-blue-line);
}

.set-choice-search:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 1px;
}

.set-choice-search-clear {
  position: absolute;
  right: 6px;
  display: inline-grid;
  place-items: center;
  width: 20px;
  height: 20px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--app-muted);
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
}

.set-choice-search-clear:hover {
  background: var(--app-panel-muted);
  color: var(--app-text);
}

.set-choice-category-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
}

.set-choice-category-chip {
  height: 25px;
  padding: 0 10px;
  border: 1px solid var(--app-border);
  border-radius: 999px;
  background: var(--app-panel-muted);
  color: var(--app-text-secondary);
  font: inherit;
  font-size: 11.5px;
  font-weight: 650;
  white-space: nowrap;
  cursor: pointer;
  transition: border-color 0.12s ease, background-color 0.12s ease, color 0.12s ease;
}

.set-choice-category-chip:hover {
  border-color: var(--app-blue-line);
  color: var(--app-text);
}

.set-choice-category-chip.is-active {
  border-color: var(--app-blue);
  background: var(--app-blue);
  color: var(--app-accent-on);
}

.set-choice-category-chip:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 1px;
}

.set-choice-banner {
  padding: 7px 11px;
  border: 1px solid var(--app-border);
  border-radius: 9px;
  background: var(--app-panel-muted);
  color: var(--app-muted);
  font-size: 12.5px;
}

.set-choice-banner--warn {
  border-color: var(--app-amber-line);
  background: var(--app-amber-soft);
  color: var(--app-amber-strong);
  font-weight: 650;
}

.set-selected-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.set-selected-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border: 1px solid var(--app-blue-line);
  border-radius: 999px;
  background: var(--app-blue-soft);
  color: var(--app-blue-strong);
  font-size: 12px;
  font-weight: 650;
}

.set-selected-chip-remove {
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font-weight: 800;
  line-height: 1;
  cursor: pointer;
}

.set-choice-list {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 8px;
  padding-bottom: 4px;
}

@container ui-layout (min-width: 560px) {
  .set-choice-list {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

.set-choice {
  position: relative;
  display: grid;
  grid-template-columns: 44px minmax(0, 1fr) 20px;
  align-items: center;
  gap: 10px;
  min-width: 0;
  min-height: 60px;
  padding: 9px 11px;
  border: 1px solid var(--app-radio-card-border);
  border-radius: 10px;
  background: var(--app-radio-card-bg);
  box-shadow: var(--app-radio-card-shadow);
  cursor: pointer;
  transition: border-color 0.14s ease, background-color 0.14s ease, box-shadow 0.14s ease;
}

.set-choice:hover {
  border-color: var(--app-radio-card-hover-border);
  background: var(--app-radio-card-hover-bg);
}

.set-choice:has(input:focus-visible) {
  outline: var(--app-focus-ring);
  outline-offset: 1px;
}

.set-choice.active {
  border-color: var(--app-blue);
  background: var(--app-radio-card-active-bg);
  box-shadow: var(--app-radio-card-active-shadow);
}

.set-choice img {
  width: 44px;
  height: 44px;
  object-fit: contain;
  border-radius: 50%;
  background: transparent;
  filter: drop-shadow(0 2px 4px rgba(15, 23, 42, 0.16));
}

.set-choice-text {
  display: grid;
  min-width: 0;
  gap: 2px;
}

.set-choice-text strong {
  color: var(--app-text);
  font-size: 13px;
  font-weight: 750;
  line-height: 1.25;
  overflow-wrap: anywhere;
}

.set-choice-text span {
  color: var(--app-muted);
  font-size: 12px;
  line-height: 1.35;
  overflow-wrap: anywhere;
}

.set-choice-check {
  display: inline-grid;
  place-items: center;
  justify-self: center;
  width: 18px;
  height: 18px;
  border: 2px solid var(--app-radio-card-radio-border);
  border-radius: 5px;
  background: transparent;
  color: transparent;
  font-size: 11px;
  font-weight: 800;
  transition: border-color 0.14s ease, background-color 0.14s ease, color 0.14s ease;
}

.set-choice:hover .set-choice-check {
  border-color: var(--app-radio-card-hover-border);
}

.set-choice.active .set-choice-check {
  border-color: var(--app-blue);
  background: var(--app-blue);
  color: var(--app-accent-on);
}

.set-choice-empty {
  grid-column: 1 / -1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 20px;
  text-align: center;
  color: var(--app-muted);
  font-size: 13px;
}

.set-modal-footer {
  align-items: center;
  justify-content: space-between;
}

.modal-summary {
  min-width: 0;
  color: var(--app-muted);
  font-size: 12.5px;
  overflow-wrap: anywhere;
}

@media (max-width: 680px) {
  .set-modal-footer {
    align-items: stretch;
    flex-direction: column;
  }
}
</style>
