<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue"
import { NButton, NCheckbox, NInput, NModal, NScrollbar } from "naive-ui"
import { ArrowLeftRight, Check, Search } from "lucide-vue-next"
import ImageAvatar from "@/components/ImageAvatar.vue"
import { thumbnailForAgent } from "@/utils/assets"
import { attributeLabel, entityMetaText, entitySearchText, labelOf, rarityLabelText, specialtyLabel } from "@/utils/format"

const RECENT_AGENTS_STORAGE_KEY = "zzz-calculator.webapp.recentAgents.v1"
const MAX_RECENT_AGENTS = 5

const AGENT_SEARCH_ALIASES: Record<string, string> = {
  sunbringer: "wanzhou wz 挽昼",
  ellen_joe: "ailian al 艾莲 鲨鱼妹",
  hoshimi_miyabi: "xingjianya xjy ya 星见雅 雅",
  ye_shunguang: "yeshunguang ysg 叶瞬光",
  yixuan: "yixuan yx 仪玄",
  alice_thymefield: "ailisi als 爱丽丝",
  aria: "airui ar 爱芮",
  remielle_dan: "leimi'erdan leimierdan lmed dan 蕾米埃尔 丹",
  sigrid: "xigelide xgld 希格莉德",
  soldier_11: "11hao shiyihao 11 11号 十一号",
  vivian: "weiweian wwa 薇薇安",
  claret: "kelalei kll 克拉蕾",
  pyrois: "peiluoyisi plys 佩洛伊斯",
  velina: "weilinna wln 维琳娜",
  jane_doe: "jiandu jd jian 简 简杜",
  nangongyu: "nangongyu ngy 南宫羽",
  fioni: "feiouni fon 菲欧妮",
  evelyn_chevalier: "yifulin yfl 伊芙琳",
  severian_lowell: "saiweilian swl 赛维里安",
  burnice_white: "bonisi bns 柏妮思",
  promeia: "puluomiya plmy 普罗米娅",
  tsukishiro_yanagi: "yuechengliu ycl liu 月城柳 柳",
  anby_demara: "anbi ab 安比",
  nekomata: "maoyou my 猫又",
  asaba_harumasa: "qianyuyouzhen qyyz youzhen 浅羽悠真 悠真",
}

const SPECIALTY_ORDER = ["attack", "anomaly", "rupture", "armorer", "stun", "support", "defense"]
const ATTRIBUTE_ORDER = ["fire", "ice", "frost", "electric", "ether", "physical", "wind", "honed_edge", "xuanmo", "lumiflux"]

const ATTRIBUTE_COLORS: Record<string, string> = {
  fire: "#f97316",
  ice: "#38bdf8",
  frost: "#60a5fa",
  electric: "#eab308",
  ether: "#c084fc",
  physical: "#94a3b8",
  wind: "#34d399",
  honed_edge: "#fb7185",
  xuanmo: "#a78bfa",
  lumiflux: "#facc15",
}

const props = withDefaults(defineProps<{
  items: any[]
  value: string
  importedAgentIds?: string[]
}>(), {
  importedAgentIds: () => [],
})

const emit = defineEmits<{ "update:value": [value: string] }>()

const show = ref(false)
const triggerRef = ref<HTMLButtonElement | null>(null)
const searchInputRef = ref<any>(null)
const gridRef = ref<HTMLElement | null>(null)
const query = ref("")
const selectedAttribute = ref("")
const selectedSpecialty = ref("")
const importedOnly = ref(false)
const activeIndex = ref(-1)
const recentIds = ref<string[]>(readRecentAgentIds())

function readRecentAgentIds(): string[] {
  try {
    const raw = window.localStorage?.getItem(RECENT_AGENTS_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.map(String).filter(Boolean).slice(0, MAX_RECENT_AGENTS)
  } catch {
    return []
  }
}

function recordRecentAgentId(id: string) {
  const normalized = String(id ?? "").trim()
  if (!normalized) return
  const next = [normalized, ...recentIds.value.filter(item => item !== normalized)].slice(0, MAX_RECENT_AGENTS)
  recentIds.value = next
  try {
    window.localStorage?.setItem(RECENT_AGENTS_STORAGE_KEY, JSON.stringify(next))
  } catch {
    // Ignore storage quota / private mode failures.
  }
}

const importedIdSet = computed(() => new Set((props.importedAgentIds ?? []).map(String).filter(Boolean)))

const selectedItem = computed(() => props.items.find(item => item.id === props.value) ?? null)

const availableAttributes = computed(() => {
  const present = new Set<string>()
  for (const item of props.items) {
    const attr = String(item?.attribute ?? "").trim()
    if (attr) present.add(attr)
  }
  const ordered = [
    ...ATTRIBUTE_ORDER.filter(attr => present.has(attr)),
    ...[...present].filter(attr => !ATTRIBUTE_ORDER.includes(attr)),
  ]
  return ordered.map(value => ({
    value,
    label: attributeLabel(value),
    color: ATTRIBUTE_COLORS[value] ?? "var(--app-muted)",
  }))
})

const availableSpecialties = computed(() => {
  const present = new Set<string>()
  let hasEmpty = false
  for (const item of props.items) {
    const spec = String(item?.specialty ?? "").trim()
    if (spec) present.add(spec)
    else hasEmpty = true
  }
  const ordered = [
    ...SPECIALTY_ORDER.filter(spec => present.has(spec)),
    ...[...present].filter(spec => !SPECIALTY_ORDER.includes(spec)),
  ]
  const list = ordered.map(value => ({
    value,
    label: specialtyLabel(value),
  }))
  if (hasEmpty) list.push({ value: "__other__", label: "其他" })
  return list
})

function searchHaystack(item: any): string {
  const alias = AGENT_SEARCH_ALIASES[String(item?.id ?? "")] ?? ""
  return `${entitySearchText(item)} ${alias}`.toLocaleLowerCase()
}

const hasActiveFilters = computed(() => Boolean(
  query.value.trim() || selectedAttribute.value || selectedSpecialty.value || importedOnly.value,
))

const filteredItems = computed(() => {
  const needle = query.value.trim().toLocaleLowerCase()
  const tokens = needle ? needle.split(/\s+/u).filter(Boolean) : []
  return props.items.filter(item => {
    if (importedOnly.value && !importedIdSet.value.has(String(item.id))) return false
    if (selectedAttribute.value && String(item?.attribute ?? "").trim() !== selectedAttribute.value) return false
    if (selectedSpecialty.value) {
      const spec = String(item?.specialty ?? "").trim()
      if (selectedSpecialty.value === "__other__") {
        if (spec) return false
      } else if (spec !== selectedSpecialty.value) {
        return false
      }
    }
    if (!tokens.length) return true
    const haystack = searchHaystack(item)
    return tokens.every(token => haystack.includes(token))
  })
})

const recentItems = computed(() => {
  if (hasActiveFilters.value) return []
  const byId = new Map(props.items.map(item => [String(item.id), item]))
  return recentIds.value
    .map(id => byId.get(id))
    .filter((item): item is any => Boolean(item))
})

const importedVisibleCount = computed(() =>
  props.items.filter(item => importedIdSet.value.has(String(item.id))).length,
)

function attributeDotColor(item: any): string {
  return ATTRIBUTE_COLORS[String(item?.attribute ?? "").trim()] ?? "var(--app-muted)"
}

function triggerMetaParts(item: any): string[] {
  return [
    item?.attribute ? attributeLabel(item.attribute) : "",
    item?.specialty ? specialtyLabel(item.specialty) : "",
    item?.rarity ? rarityLabelText(item.rarity) : "",
  ].filter(Boolean)
}

function cardMetaText(item: any): string {
  const parts = [
    item?.attribute ? attributeLabel(item.attribute) : "",
    item?.specialty ? specialtyLabel(item.specialty) : "",
  ].filter(Boolean)
  return parts.join(" · ") || entityMetaText(item)
}

function openPicker() {
  query.value = ""
  selectedAttribute.value = ""
  selectedSpecialty.value = ""
  importedOnly.value = false
  show.value = true
}

function closePicker(restoreFocus = true) {
  show.value = false
  if (restoreFocus) {
    void nextTick(() => triggerRef.value?.focus())
  }
}

function selectAgent(item: any) {
  if (!item?.id) return
  recordRecentAgentId(String(item.id))
  emit("update:value", String(item.id))
  closePicker(true)
}

function clearFilters() {
  query.value = ""
  selectedAttribute.value = ""
  selectedSpecialty.value = ""
  importedOnly.value = false
  focusSearchInput()
}

function focusSearchInput() {
  void nextTick(() => {
    const inst = searchInputRef.value
    if (inst && typeof inst.focus === "function") {
      inst.focus()
      return
    }
    const inputEl = document.querySelector<HTMLInputElement>('[data-testid="agent-picker-search"] input')
    inputEl?.focus()
  })
}

function estimateGridColumns(): number {
  const grid = gridRef.value
  if (!grid) return 1
  const children = [...grid.querySelectorAll<HTMLElement>(".agent-picker-card")]
  if (children.length < 2) return 1
  const firstTop = Math.round(children[0].getBoundingClientRect().top)
  let cols = 0
  for (const child of children) {
    if (Math.round(child.getBoundingClientRect().top) === firstTop) cols += 1
    else break
  }
  return Math.max(1, cols)
}

function scrollActiveCardIntoView() {
  void nextTick(() => {
    const active = gridRef.value?.querySelector<HTMLElement>(".agent-picker-card.is-active")
    active?.scrollIntoView?.({ block: "nearest" })
  })
}

function handlePickerKeydown(event: KeyboardEvent) {
  if (!show.value) return
  if (event.key === "Escape") {
    event.preventDefault()
    closePicker(true)
    return
  }
  const total = filteredItems.value.length
  if (!total) return

  if (event.key === "ArrowDown" || event.key === "ArrowRight") {
    event.preventDefault()
    const step = event.key === "ArrowDown" ? (activeIndex.value < 0 ? 1 : estimateGridColumns()) : 1
    activeIndex.value = activeIndex.value < 0 ? 0 : Math.min(total - 1, activeIndex.value + step)
    scrollActiveCardIntoView()
    return
  }
  if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
    event.preventDefault()
    const step = event.key === "ArrowUp" ? estimateGridColumns() : 1
    activeIndex.value = activeIndex.value <= 0 ? 0 : Math.max(0, activeIndex.value - step)
    scrollActiveCardIntoView()
    return
  }
  if (event.key === "Enter") {
    const target = event.target as HTMLElement | null
    const isInFilterButton = Boolean(target?.closest(".agent-picker-filters, .agent-picker-recent, .agent-picker-empty"))
    if (isInFilterButton) return
    const pickIndex = activeIndex.value >= 0
      ? activeIndex.value
      : (query.value.trim() ? 0 : -1)
    if (pickIndex >= 0 && filteredItems.value[pickIndex]) {
      event.preventDefault()
      selectAgent(filteredItems.value[pickIndex])
    }
  }
}

watch(show, opened => {
  if (!opened) return
  recentIds.value = readRecentAgentIds()
  activeIndex.value = -1
  focusSearchInput()
})

watch(filteredItems, list => {
  if (!list.length) {
    activeIndex.value = -1
    return
  }
  if (query.value.trim()) {
    activeIndex.value = 0
  } else if (activeIndex.value >= list.length) {
    activeIndex.value = list.length - 1
  }
})
</script>

<template>
  <div class="agent-select">
    <button
      ref="triggerRef"
      type="button"
      class="agent-select-trigger"
      :class="{ 'is-empty': !selectedItem }"
      data-testid="agent-select-trigger"
      :aria-label="selectedItem ? `切换角色：当前 ${labelOf(selectedItem)}` : '选择角色'"
      :aria-expanded="show"
      aria-haspopup="dialog"
      @click="openPicker"
    >
      <div v-if="selectedItem" class="agent-select-display">
        <span class="agent-select-avatar-frame">
          <ImageAvatar :src="thumbnailForAgent(selectedItem)" :name="labelOf(selectedItem)" :size="52" />
        </span>
        <span class="agent-select-copy">
          <span class="agent-select-name" :title="labelOf(selectedItem)">{{ labelOf(selectedItem) }}</span>
          <span class="agent-select-meta" :title="triggerMetaParts(selectedItem).join(' · ')">
            <span class="agent-attr-dot" :style="{ backgroundColor: attributeDotColor(selectedItem) }" aria-hidden="true" />
            <span>{{ triggerMetaParts(selectedItem).join(" · ") || entityMetaText(selectedItem) }}</span>
          </span>
        </span>
        <span class="agent-select-swap-pill" aria-hidden="true">
          <ArrowLeftRight :size="13" />
          <span>切换</span>
        </span>
      </div>
      <div v-else class="agent-select-placeholder">
        <span>选择角色</span>
        <span class="agent-select-swap-pill" aria-hidden="true">
          <ArrowLeftRight :size="13" />
          <span>选择</span>
        </span>
      </div>
    </button>

    <NModal
      :show="show"
      preset="card"
      title="选择角色"
      class="calculation-modal calculation-modal--list agent-picker-modal"
      style="width: min(860px, calc(100vw - 24px)); max-width: 860px"
      :auto-focus="false"
      @update:show="value => { if (!value) closePicker(true) }"
    >
      <template #header-extra>
        <span class="agent-picker-header-count">{{ filteredItems.length }} / {{ items.length }} 名角色</span>
      </template>

      <div
        class="agent-picker-body calculation-modal-body ui-layout-scope"
        data-layout-surface="agent-picker"
        data-testid="agent-picker-modal"
        @keydown="handlePickerKeydown"
      >
        <div class="agent-picker-search-row">
          <NInput
            ref="searchInputRef"
            v-model:value="query"
            class="agent-picker-search"
            data-testid="agent-picker-search"
            clearable
            placeholder="搜索角色名称、拼音、英文名..."
            aria-label="搜索角色"
          >
            <template #prefix>
              <Search :size="15" class="agent-picker-search-icon" aria-hidden="true" />
            </template>
          </NInput>
          <NCheckbox
            v-model:checked="importedOnly"
            class="agent-picker-imported-toggle"
            data-testid="agent-picker-imported-only"
          >
            仅显示已导入<template v-if="importedVisibleCount > 0"> ({{ importedVisibleCount }})</template>
          </NCheckbox>
        </div>

        <div class="agent-picker-filters" aria-label="角色筛选">
          <div v-if="availableAttributes.length > 1" class="agent-picker-filter-row" role="group" aria-label="按属性筛选">
            <span class="agent-picker-filter-label">属性</span>
            <div class="agent-picker-filter-pills">
              <button
                type="button"
                class="agent-filter-pill"
                :class="{ 'is-active': !selectedAttribute }"
                :aria-pressed="!selectedAttribute"
                @click="selectedAttribute = ''"
              >
                全部
              </button>
              <button
                v-for="attr in availableAttributes"
                :key="attr.value"
                type="button"
                class="agent-filter-pill"
                :class="{ 'is-active': selectedAttribute === attr.value }"
                :aria-pressed="selectedAttribute === attr.value"
                :data-agent-attribute="attr.value"
                @click="selectedAttribute = selectedAttribute === attr.value ? '' : attr.value"
              >
                <span class="agent-attr-dot" :style="{ backgroundColor: attr.color }" aria-hidden="true" />
                <span>{{ attr.label }}</span>
              </button>
            </div>
          </div>

          <div v-if="availableSpecialties.length > 1" class="agent-picker-filter-row" role="group" aria-label="按特性筛选">
            <span class="agent-picker-filter-label">特性</span>
            <div class="agent-picker-filter-pills">
              <button
                type="button"
                class="agent-filter-pill"
                :class="{ 'is-active': !selectedSpecialty }"
                :aria-pressed="!selectedSpecialty"
                @click="selectedSpecialty = ''"
              >
                全部
              </button>
              <button
                v-for="spec in availableSpecialties"
                :key="spec.value"
                type="button"
                class="agent-filter-pill"
                :class="{ 'is-active': selectedSpecialty === spec.value }"
                :aria-pressed="selectedSpecialty === spec.value"
                :data-agent-category="spec.value"
                @click="selectedSpecialty = selectedSpecialty === spec.value ? '' : spec.value"
              >
                {{ spec.label }}
              </button>
            </div>
          </div>
        </div>

        <NScrollbar class="agent-picker-scroll">
          <div class="agent-picker-scroll-inner">
            <section v-if="recentItems.length" class="agent-picker-recent" data-testid="agent-picker-recent" aria-label="最近使用">
              <div class="agent-picker-section-title">最近使用</div>
              <div class="agent-picker-recent-row">
                <button
                  v-for="item in recentItems"
                  :key="`recent-${item.id}`"
                  type="button"
                  class="agent-recent-chip"
                  :class="{ 'is-selected': item.id === value }"
                  :data-recent-agent-id="item.id"
                  @click="selectAgent(item)"
                >
                  <ImageAvatar :src="thumbnailForAgent(item)" :name="labelOf(item)" :size="22" round />
                  <span>{{ labelOf(item) }}</span>
                </button>
              </div>
            </section>

            <div v-if="filteredItems.length" ref="gridRef" class="agent-picker-grid" data-testid="agent-picker-grid" role="listbox" aria-label="角色列表">
              <button
                v-for="(item, index) in filteredItems"
                :key="item.id"
                type="button"
                role="option"
                class="agent-picker-card agent-select-option"
                :class="{ 'is-selected': item.id === value, 'is-active': index === activeIndex }"
                :aria-selected="item.id === value"
                :data-agent-id="item.id"
                @mouseenter="activeIndex = index"
                @click="selectAgent(item)"
              >
                <div class="agent-picker-card-media">
                  <img
                    :src="thumbnailForAgent(item)"
                    :alt="labelOf(item)"
                    loading="lazy"
                    decoding="async"
                  >
                  <span v-if="importedIdSet.has(String(item.id))" class="agent-picker-card-badge">已导入</span>
                  <span v-if="item.id === value" class="agent-picker-card-check" aria-hidden="true">
                    <Check :size="12" />
                  </span>
                </div>
                <div class="agent-picker-card-copy">
                  <strong class="agent-select-name" :title="labelOf(item)">{{ labelOf(item) }}</strong>
                  <span class="agent-select-meta" :title="cardMetaText(item)">
                    <span class="agent-attr-dot" :style="{ backgroundColor: attributeDotColor(item) }" aria-hidden="true" />
                    <span class="agent-picker-card-meta-text">{{ cardMetaText(item) }}</span>
                  </span>
                </div>
              </button>
            </div>

            <div v-else class="agent-picker-empty" data-testid="agent-picker-empty">
              <p>{{ importedOnly && importedVisibleCount === 0 ? "当前账号尚未导入任何角色配置" : "没有符合条件的角色" }}</p>
              <NButton v-if="hasActiveFilters" size="small" @click="clearFilters">清除筛选</NButton>
            </div>
          </div>
        </NScrollbar>
      </div>
    </NModal>
  </div>
</template>

<style scoped>
.agent-select {
  width: 100%;
  min-width: 0;
}

.agent-select-trigger {
  display: block;
  width: 100%;
  min-width: 0;
  padding: calc(6px + 0.125 * var(--wb-breath, 0px)) 9px;
  border: 1px solid var(--app-border-strong);
  border-radius: 10px;
  background: var(--app-panel);
  color: var(--app-text);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.15s ease, background-color 0.15s ease, box-shadow 0.15s ease, transform 0.12s ease;
}

.agent-select-trigger:hover {
  border-color: var(--app-accent);
  background: color-mix(in srgb, var(--app-accent) 5%, var(--app-panel));
  box-shadow: 0 2px 8px rgba(15, 23, 42, 0.06);
}

.agent-select-trigger:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 2px;
}

.agent-select-display,
.agent-select-placeholder {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.agent-select-placeholder {
  justify-content: space-between;
  min-height: 44px;
  padding-left: 4px;
  color: var(--app-muted);
  font-size: 13.5px;
  font-weight: 600;
}

.agent-select-avatar-frame {
  position: relative;
  flex: 0 0 auto;
  width: calc(46px + 0.375 * var(--wb-breath, 0px));
  height: calc(46px + 0.375 * var(--wb-breath, 0px));
  overflow: hidden;
  border: 1px solid var(--app-border-strong);
  border-radius: 9px;
  background: var(--app-hero-frame);
}

.agent-select-avatar-frame::after {
  content: "";
  position: absolute;
  inset: auto 0 0 0;
  height: 2.5px;
  background: var(--app-accent);
}

.agent-select-avatar-frame :deep(.avatar),
.agent-select-avatar-frame :deep(img) {
  display: block;
  width: 100% !important;
  height: 100% !important;
  border-radius: 0 !important;
  object-fit: cover;
  object-position: center 14%;
}

.agent-select-copy {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
  line-height: 1.25;
}

.agent-select-name {
  overflow: hidden;
  color: var(--app-text);
  font-size: 15px;
  font-weight: 800;
  letter-spacing: -0.01em;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.agent-select-meta {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  color: var(--app-muted);
  font-size: 11.5px;
  font-weight: 600;
}

.agent-select-meta > span:last-child {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.agent-attr-dot {
  flex: 0 0 auto;
  width: 7px;
  height: 7px;
  border-radius: 999px;
}

.agent-select-swap-pill {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 4px;
  height: 26px;
  padding: 0 8px;
  border: 1px solid var(--app-blue-line);
  border-radius: 999px;
  background: var(--app-blue-soft);
  color: var(--app-blue-strong);
  font-size: 11.5px;
  font-weight: 700;
  white-space: nowrap;
  transition: background-color 0.14s ease, color 0.14s ease, border-color 0.14s ease;
}

.agent-select-trigger:hover .agent-select-swap-pill {
  border-color: var(--app-accent);
  background: var(--app-accent);
  color: var(--app-accent-on);
}

.agent-picker-header-count {
  margin-right: 10px;
  color: var(--app-muted);
  font-size: 12px;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
}

.agent-picker-body {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-height: 0;
  overflow: hidden;
}

.agent-picker-search-row {
  display: flex;
  flex: 0 0 auto;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
}

.agent-picker-search {
  flex: 1 1 240px;
  min-width: 0;
}

.agent-picker-search-icon {
  color: var(--app-muted);
}

.agent-picker-imported-toggle {
  flex: 0 0 auto;
  white-space: nowrap;
}

.agent-picker-filters {
  display: flex;
  flex: 0 0 auto;
  flex-direction: column;
  gap: 6px;
  padding: 8px 10px;
  border: 1px solid var(--app-border);
  border-radius: 10px;
  background: var(--app-panel-muted);
}

.agent-picker-filter-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.agent-picker-filter-label {
  flex: 0 0 auto;
  width: 32px;
  color: var(--app-muted);
  font-size: 11.5px;
  font-weight: 700;
}

.agent-picker-filter-pills {
  display: flex;
  flex: 1 1 auto;
  flex-wrap: wrap;
  gap: 5px;
  min-width: 0;
}

.agent-filter-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 25px;
  padding: 0 9px;
  border: 1px solid var(--app-border);
  border-radius: 999px;
  background: var(--app-panel);
  color: var(--app-text-secondary);
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  transition: border-color 0.12s ease, background-color 0.12s ease, color 0.12s ease;
}

.agent-filter-pill:hover {
  border-color: var(--app-border-strong);
  color: var(--app-text);
}

.agent-filter-pill.is-active {
  border-color: var(--app-accent);
  background: var(--app-accent);
  color: var(--app-accent-on);
}

.agent-filter-pill.is-active .agent-attr-dot {
  box-shadow: 0 0 0 1px rgba(15, 23, 42, 0.35);
}

.agent-filter-pill:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 2px;
}

.agent-picker-scroll {
  display: flex;
  flex: 1 1 0;
  flex-direction: column;
  min-height: 0;
}

.agent-picker-scroll :deep(.n-scrollbar-container) {
  overscroll-behavior: contain;
}

.agent-picker-scroll-inner {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding-right: 4px;
  padding-bottom: 4px;
}

.agent-picker-recent {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--app-border);
}

.agent-picker-section-title {
  color: var(--app-muted);
  font-size: 11.5px;
  font-weight: 700;
}

.agent-picker-recent-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.agent-recent-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 30px;
  padding: 3px 10px 3px 5px;
  border: 1px solid var(--app-border);
  border-radius: 999px;
  background: var(--app-panel-muted);
  color: var(--app-text);
  font: inherit;
  font-size: 12.5px;
  font-weight: 650;
  cursor: pointer;
  transition: border-color 0.12s ease, background-color 0.12s ease;
}

.agent-recent-chip:hover {
  border-color: var(--app-accent);
  background: var(--app-blue-soft);
}

.agent-recent-chip.is-selected {
  border-color: var(--app-accent);
  background: var(--app-blue-soft);
  color: var(--app-blue-strong);
}

.agent-recent-chip:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 2px;
}

.agent-picker-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(122px, 1fr));
  gap: 8px;
}

.agent-picker-card {
  display: flex;
  flex-direction: column;
  min-width: 0;
  padding: 0;
  overflow: hidden;
  border: 1.5px solid var(--app-border);
  border-radius: 10px;
  background: var(--app-panel);
  color: var(--app-text);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.14s ease, transform 0.12s ease, box-shadow 0.14s ease;
}

.agent-picker-card:hover,
.agent-picker-card.is-active {
  border-color: var(--app-accent);
  transform: translateY(-1px);
  box-shadow: 0 4px 12px rgba(15, 23, 42, 0.08);
}

.agent-picker-card.is-selected {
  border-color: var(--app-accent);
  background: color-mix(in srgb, var(--app-accent) 7%, var(--app-panel));
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--app-accent) 45%, transparent);
}

.agent-picker-card:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 2px;
}

.agent-picker-card-media {
  position: relative;
  width: 100%;
  aspect-ratio: 1 / 0.86;
  overflow: hidden;
  background: var(--app-hero-frame);
}

.agent-picker-card-media img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center 14%;
}

.agent-picker-card-badge {
  position: absolute;
  top: 5px;
  left: 5px;
  padding: 1px 5px;
  border-radius: 5px;
  background: rgba(15, 23, 42, 0.72);
  color: #f8fafc;
  font-size: 10px;
  font-weight: 700;
  line-height: 1.4;
}

.agent-picker-card-check {
  position: absolute;
  top: 5px;
  right: 5px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  border-radius: 999px;
  background: var(--app-accent);
  color: var(--app-accent-on);
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.25);
}

.agent-picker-card-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  padding: 6px 8px 7px;
}

.agent-picker-card-copy .agent-select-name {
  font-size: 13px;
  font-weight: 750;
}

.agent-picker-card-copy .agent-select-meta {
  font-size: 11px;
}

.agent-picker-card-meta-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.agent-picker-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  min-height: 180px;
  padding: 24px 16px;
  border: 1px dashed var(--app-border-strong);
  border-radius: 10px;
  background: var(--app-panel-muted);
  color: var(--app-muted);
  font-size: 13px;
}

.agent-picker-empty p {
  margin: 0;
}

@container ui-layout (max-width: 560px) {
  .agent-picker-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 6px;
  }

  .agent-picker-filter-row {
    align-items: flex-start;
  }

  .agent-picker-filter-label {
    padding-top: 4px;
  }
}

@container ui-layout (max-width: 360px) {
  .agent-picker-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>

<style>
.calculation-modal.agent-picker-modal.n-card {
  height: min(680px, calc(100vh - 32px));
  height: min(680px, calc(100dvh - 32px));
}
</style>
