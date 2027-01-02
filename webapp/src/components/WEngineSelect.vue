<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue"
import { ChevronDown, Search } from "lucide-vue-next"
import ImageAvatar from "@/components/ImageAvatar.vue"
import { SPECIALTY_LABELS } from "@core/combatDefinitions.js"
import { specialtyFilterIcon } from "@/utils/agentTaxonomy"
import { thumbnailForWEngine } from "@/utils/assets"
import { entityMetaText, entitySearchText, labelOf, specialtyLabel } from "@/utils/format"

const props = defineProps<{
  items: readonly any[]
  agent?: { id: string, specialty?: string }
  value: string
}>()
const emit = defineEmits<{ "update:value": [value: string] }>()

const ALL_CATEGORY = "__all__"
const specialtyOrder = Object.keys(SPECIALTY_LABELS)
const rarityOrder: Record<string, number> = { S: 0, A: 1, B: 2 }

const show = ref(false)
const query = ref("")
const activeCategory = ref<string>(ALL_CATEGORY)
const activeIndex = ref(-1)
const triggerRef = ref<HTMLButtonElement | null>(null)
const panelRef = ref<HTMLElement | null>(null)
const searchInputRef = ref<HTMLInputElement | null>(null)
const listRef = ref<HTMLElement | null>(null)
const panelStyle = ref<Record<string, string>>({})

const selectedItem = computed(() => props.items.find(item => item.id === props.value))
const isRecommended = (item: any) => Boolean(props.agent?.id && item.relatedAgentId === props.agent.id)

interface EngineCategoryGroup {
  key: string
  attrKey: string
  label: string
  icon: string
  items: any[]
}

const categoryGroups = computed<EngineCategoryGroup[]>(() => {
  const groups = new Map<string, any[]>()
  for (const item of props.items) {
    const specialty = String(item.specialty ?? "").trim()
    const group = groups.get(specialty) ?? []
    group.push(item)
    groups.set(specialty, group)
  }
  const currentSpecialty = String(props.agent?.specialty ?? "").trim()
  const order = [...new Set([
    ...(currentSpecialty ? [currentSpecialty] : []),
    ...specialtyOrder,
    ...[...groups.keys()].filter(key => key && !specialtyOrder.includes(key)),
    "",
  ])]
  return order.filter(key => groups.has(key)).map(specialty => ({
    key: specialty,
    attrKey: specialty || "__other__",
    label: specialty ? specialtyLabel(specialty) : "其他",
    icon: specialty ? specialtyFilterIcon(specialty) : "",
    items: groups.get(specialty)!
      .map((item, position) => ({ item, position }))
      .sort((a, b) => Number(isRecommended(b.item)) - Number(isRecommended(a.item))
        || (rarityOrder[a.item.rarity] ?? 3) - (rarityOrder[b.item.rarity] ?? 3)
        || a.position - b.position)
      .map(({ item }) => item),
  }))
})

const allSortedItems = computed(() => categoryGroups.value.flatMap(group => group.items))
const isSearching = computed(() => Boolean(query.value.trim()))

const visibleItems = computed(() => {
  const needle = query.value.trim().toLocaleLowerCase()
  if (needle) {
    const tokens = needle.split(/\s+/u).filter(Boolean)
    return allSortedItems.value.filter(item => {
      const haystack = entitySearchText(item).toLocaleLowerCase()
      return tokens.every(token => haystack.includes(token))
    })
  }
  if (activeCategory.value === ALL_CATEGORY) {
    return allSortedItems.value
  }
  const matched = categoryGroups.value.find(group => group.key === activeCategory.value)
  return matched ? matched.items : (categoryGroups.value[0]?.items ?? [])
})

function resolveInitialCategory(): string {
  const groups = categoryGroups.value
  if (!groups.length) return ALL_CATEGORY
  if (selectedItem.value) {
    const selectedSpec = String(selectedItem.value.specialty ?? "").trim()
    if (groups.some(group => group.key === selectedSpec)) return selectedSpec
  }
  const currentSpecialty = String(props.agent?.specialty ?? "").trim()
  if (currentSpecialty && groups.some(group => group.key === currentSpecialty)) {
    return currentSpecialty
  }
  return groups[0]!.key
}

function updatePanelPosition() {
  if (typeof window === "undefined") return
  const trigger = triggerRef.value
  if (!trigger) return
  const rect = trigger.getBoundingClientRect()
  if (!rect.width && !rect.height) return
  const viewportW = window.innerWidth || 1280
  const viewportH = window.innerHeight || 800
  const margin = 12
  const gap = 6
  const maxAllowedW = Math.max(240, viewportW - margin * 2)
  const targetW = Math.min(maxAllowedW, Math.max(rect.width, 356), 440)
  let left = Math.max(margin, rect.left)
  if (left + targetW > viewportW - margin) {
    left = Math.max(margin, rect.right - targetW)
  }
  if (left + targetW > viewportW - margin) {
    left = Math.max(margin, viewportW - margin - targetW)
  }

  const clampedBottom = Math.min(viewportH - margin, Math.max(margin, rect.bottom))
  const clampedTop = Math.min(viewportH - margin, Math.max(margin, rect.top))
  const spaceBelow = Math.max(0, viewportH - clampedBottom - margin - gap)
  const spaceAbove = Math.max(0, clampedTop - margin - gap)
  const openAbove = spaceBelow < 240 && spaceAbove > spaceBelow
  const availableSpace = Math.floor(openAbove ? spaceAbove : spaceBelow)
  const maxHeight = Math.max(180, Math.min(420, availableSpace))

  panelStyle.value = openAbove
    ? {
        position: "fixed",
        left: `${Math.round(left)}px`,
        top: "auto",
        bottom: `${Math.round(Math.max(margin, viewportH - clampedTop + gap))}px`,
        width: `${Math.round(targetW)}px`,
        maxHeight: `${maxHeight}px`,
        zIndex: "4000",
      }
    : {
        position: "fixed",
        left: `${Math.round(left)}px`,
        top: `${Math.round(Math.max(margin, clampedBottom + gap))}px`,
        bottom: "auto",
        width: `${Math.round(targetW)}px`,
        maxHeight: `${maxHeight}px`,
        zIndex: "4000",
      }
}

function openMenu() {
  if (show.value) return
  query.value = ""
  activeIndex.value = -1
  activeCategory.value = resolveInitialCategory()
  updatePanelPosition()
  show.value = true
}

function closeMenu(restoreFocus = false) {
  if (!show.value) return
  show.value = false
  query.value = ""
  activeIndex.value = -1
  if (restoreFocus) {
    void nextTick(() => triggerRef.value?.focus())
  }
}

function toggleOpen() {
  if (show.value) closeMenu(false)
  else openMenu()
}

function selectCategory(categoryKey: string) {
  activeCategory.value = categoryKey
  if (query.value) query.value = ""
  activeIndex.value = -1
  void nextTick(() => {
    if (listRef.value) listRef.value.scrollTop = 0
  })
}

function selectEngine(engineId: string) {
  if (!props.items.some(item => item.id === engineId)) return
  emit("update:value", engineId)
  closeMenu(true)
}

function clearQuery() {
  query.value = ""
  activeIndex.value = -1
  void nextTick(() => searchInputRef.value?.focus())
}

function scrollActiveOptionIntoView() {
  void nextTick(() => {
    const activeEl = listRef.value?.querySelector<HTMLElement>(".w-engine-select-option.is-active")
    activeEl?.scrollIntoView?.({ block: "nearest" })
  })
}

function onTriggerKeydown(event: KeyboardEvent) {
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault()
    openMenu()
  }
}

function onPanelKeydown(event: KeyboardEvent) {
  if (event.key === "Escape") {
    event.preventDefault()
    event.stopPropagation()
    closeMenu(true)
    return
  }
  const list = visibleItems.value
  if (!list.length) return
  if (event.key === "ArrowDown") {
    event.preventDefault()
    activeIndex.value = activeIndex.value < 0 ? 0 : Math.min(list.length - 1, activeIndex.value + 1)
    scrollActiveOptionIntoView()
    return
  }
  if (event.key === "ArrowUp") {
    event.preventDefault()
    activeIndex.value = activeIndex.value <= 0 ? 0 : activeIndex.value - 1
    scrollActiveOptionIntoView()
    return
  }
  if (event.key === "Enter") {
    const target = event.target as HTMLElement | null
    if (target?.closest(".w-engine-category-bar")) return
    if (activeIndex.value >= 0 && list[activeIndex.value]) {
      event.preventDefault()
      selectEngine(list[activeIndex.value]!.id)
    }
  }
}

function handlePointerDown(event: PointerEvent) {
  if (!show.value) return
  const target = event.target as Node | null
  if (!target) return
  if (triggerRef.value?.contains(target) || panelRef.value?.contains(target)) return
  closeMenu(false)
}

function handleGlobalKeydown(event: KeyboardEvent) {
  if (!show.value || event.key !== "Escape") return
  event.preventDefault()
  event.stopPropagation()
  event.stopImmediatePropagation()
  closeMenu(true)
}

function handleViewportChange(event?: Event) {
  if (!show.value) return
  if (event?.target instanceof Node && panelRef.value?.contains(event.target)) return
  updatePanelPosition()
}

function attachListeners() {
  window.addEventListener("pointerdown", handlePointerDown, true)
  window.addEventListener("keydown", handleGlobalKeydown, true)
  window.addEventListener("resize", handleViewportChange, { passive: true })
  window.addEventListener("scroll", handleViewportChange, true)
}

function detachListeners() {
  window.removeEventListener("pointerdown", handlePointerDown, true)
  window.removeEventListener("keydown", handleGlobalKeydown, true)
  window.removeEventListener("resize", handleViewportChange)
  window.removeEventListener("scroll", handleViewportChange, true)
}

watch(show, async isOpen => {
  if (isOpen) {
    attachListeners()
    await nextTick()
    updatePanelPosition()
    searchInputRef.value?.focus({ preventScroll: true })
  } else {
    detachListeners()
  }
})

watch([query, visibleItems], ([rawQuery, list]) => {
  if (!list.length) {
    activeIndex.value = -1
  } else if (rawQuery.trim()) {
    activeIndex.value = 0
  } else if (activeIndex.value >= list.length) {
    activeIndex.value = list.length - 1
  }
})

watch(() => props.agent?.id, () => {
  closeMenu(false)
})

onBeforeUnmount(() => {
  detachListeners()
})
</script>

<template>
  <div class="w-engine-select" :class="{ 'w-engine-select--rich': Boolean(selectedItem), 'is-open': show }">
    <button
      ref="triggerRef"
      type="button"
      class="w-engine-select-trigger n-base-selection"
      :class="{ 'n-base-selection--active': show, 'is-open': show }"
      :aria-expanded="show"
      aria-haspopup="dialog"
      aria-label="选择音擎"
      data-testid="w-engine-select-trigger"
      @click="toggleOpen"
      @keydown="onTriggerKeydown"
    >
      <div v-if="selectedItem" class="w-engine-select-display n-base-selection-label">
        <ImageAvatar :src="thumbnailForWEngine(selectedItem)" :name="labelOf(selectedItem)" :size="28" />
        <span class="w-engine-select-copy">
          <span class="w-engine-select-name" :title="labelOf(selectedItem)">{{ labelOf(selectedItem) }}</span>
          <span class="w-engine-select-meta">{{ entityMetaText(selectedItem) }}</span>
        </span>
        <span v-if="isRecommended(selectedItem)" class="w-engine-select-trigger-badge">推荐</span>
      </div>
      <span v-else class="w-engine-select-placeholder n-base-selection-label">选择音擎</span>
      <ChevronDown class="w-engine-select-caret" :size="15" aria-hidden="true" />
    </button>

    <Teleport to="body">
      <div
        v-if="show"
        ref="panelRef"
        class="w-engine-select-menu"
        :style="panelStyle"
        role="dialog"
        aria-label="选择音擎"
        data-testid="w-engine-select-panel"
        @keydown="onPanelKeydown"
      >
        <div class="w-engine-search-row">
          <Search :size="14" class="w-engine-search-icon" aria-hidden="true" />
          <input
            ref="searchInputRef"
            v-model="query"
            type="search"
            class="w-engine-search-input"
            placeholder="搜索音擎名称、英文名或特性..."
            aria-label="搜索音擎"
            data-testid="w-engine-picker-search"
          >
          <button
            v-if="query"
            type="button"
            class="w-engine-search-clear"
            aria-label="清空搜索"
            @click="clearQuery"
          >×</button>
        </div>

        <div v-if="categoryGroups.length > 0" class="w-engine-category-bar" role="tablist" aria-label="按音擎特性筛选">
          <button
            v-for="group in categoryGroups"
            :key="group.attrKey"
            type="button"
            role="tab"
            class="w-engine-category-chip"
            :class="{ 'is-active': !isSearching && activeCategory === group.key }"
            :aria-selected="!isSearching && activeCategory === group.key"
            :data-engine-category="group.attrKey"
            @click="selectCategory(group.key)"
          >
            <img v-if="group.icon" :src="group.icon" alt="" class="w-engine-category-icon" loading="lazy" decoding="async">
            <span>{{ group.label }}</span>
          </button>
          <button
            v-if="categoryGroups.length > 1"
            type="button"
            role="tab"
            class="w-engine-category-chip"
            :class="{ 'is-active': !isSearching && activeCategory === ALL_CATEGORY }"
            :aria-selected="!isSearching && activeCategory === ALL_CATEGORY"
            data-testid="w-engine-category-all"
            @click="selectCategory(ALL_CATEGORY)"
          >全部</button>
        </div>

        <div
          ref="listRef"
          class="w-engine-option-list w-engine-select-search-menu"
          role="listbox"
          aria-label="音擎列表"
        >
          <button
            v-for="(item, index) in visibleItems"
            :key="item.id"
            type="button"
            role="option"
            class="w-engine-select-option n-base-select-option"
            :class="{
              'is-selected': item.id === value,
              'is-active': index === activeIndex,
            }"
            :aria-selected="item.id === value"
            :data-engine-id="item.id"
            @mouseenter="activeIndex = index"
            @click="selectEngine(item.id)"
          >
            <ImageAvatar :src="thumbnailForWEngine(item)" :name="labelOf(item)" :size="30" />
            <span class="w-engine-select-copy n-base-select-option__content">
              <span class="w-engine-select-name" :title="labelOf(item)">{{ labelOf(item) }}</span>
              <span class="w-engine-select-meta" :title="entityMetaText(item)">{{ entityMetaText(item) }}</span>
            </span>
            <span v-if="isRecommended(item)" class="w-engine-select-recommended">角色推荐</span>
          </button>
          <div v-if="!visibleItems.length" class="w-engine-select-empty">
            暂无匹配的音擎
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.w-engine-select {
  position: relative;
  width: 100%;
  min-width: 0;
}

.w-engine-select-trigger {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  min-height: 42px;
  min-width: 0;
  padding: 4px 10px;
  border: 1px solid var(--app-border-strong);
  border-radius: var(--app-radius-sm, 8px);
  background: var(--app-panel);
  color: var(--app-text);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.14s ease, background-color 0.14s ease, box-shadow 0.14s ease;
}

.w-engine-select-trigger:hover {
  border-color: var(--app-blue-line);
  background: var(--app-radio-card-hover-bg);
}

.w-engine-select-trigger.is-open,
.w-engine-select-trigger:focus-visible {
  border-color: var(--app-blue);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--app-blue) 18%, transparent);
  outline: none;
}

.w-engine-select-display {
  display: flex;
  flex: 1 1 auto;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.w-engine-select-placeholder {
  flex: 1 1 auto;
  min-width: 0;
  color: var(--app-muted);
  font-size: 13px;
}

.w-engine-select-trigger-badge {
  flex: 0 0 auto;
  padding: 1px 6px;
  border: 1px solid var(--app-blue-line);
  border-radius: 999px;
  background: var(--app-blue-soft);
  color: var(--app-blue-strong);
  font-size: 10.5px;
  font-weight: 750;
  line-height: 1.3;
}

.w-engine-select-caret {
  flex: 0 0 auto;
  color: var(--app-muted);
  transition: transform 0.14s ease, color 0.14s ease;
}

.w-engine-select-trigger.is-open .w-engine-select-caret {
  transform: rotate(180deg);
  color: var(--app-blue-strong);
}
</style>

<style>
.w-engine-select-menu {
  position: fixed;
  top: 12px;
  left: 12px;
  z-index: 4000;
  display: flex;
  flex-direction: column;
  min-width: 0;
  max-width: calc(100vw - 24px);
  overflow: hidden;
  border: 1px solid var(--app-border-strong);
  border-radius: 12px;
  background: var(--app-panel);
  color: var(--app-text);
  box-shadow: 0 14px 36px rgba(15, 23, 42, 0.18), 0 2px 6px rgba(15, 23, 42, 0.08);
}

[data-theme="dark"] .w-engine-select-menu {
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.56), 0 0 0 1px rgba(255, 255, 255, 0.06);
}

.w-engine-search-row {
  position: relative;
  display: flex;
  align-items: center;
  flex: 0 0 auto;
  padding: 9px 10px 7px;
  border-bottom: 1px solid var(--app-border);
  background: var(--app-panel);
}

.w-engine-search-icon {
  position: absolute;
  left: 19px;
  color: var(--app-muted);
  pointer-events: none;
}

.w-engine-search-input {
  width: 100%;
  height: 32px;
  padding: 0 28px 0 30px;
  border: 1px solid var(--app-border-strong);
  border-radius: 8px;
  background: var(--app-panel-sunken);
  color: var(--app-text);
  font: inherit;
  font-size: 12.5px;
  transition: border-color 0.14s ease, background-color 0.14s ease;
}

.w-engine-search-input:hover {
  border-color: var(--app-blue-line);
}

.w-engine-search-input:focus {
  border-color: var(--app-blue);
  background: var(--app-panel);
  outline: none;
}

.w-engine-search-clear {
  position: absolute;
  right: 16px;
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

.w-engine-search-clear:hover {
  background: var(--app-panel-muted);
  color: var(--app-text);
}

.w-engine-category-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
  flex: 0 0 auto;
  padding: 7px 10px;
  border-bottom: 1px solid var(--app-border);
  background: var(--app-panel-muted);
}

.w-engine-category-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 25px;
  padding: 0 8px;
  border: 1px solid var(--app-border);
  border-radius: 999px;
  background: var(--app-panel);
  color: var(--app-text-secondary);
  font: inherit;
  font-size: 11.5px;
  font-weight: 650;
  white-space: nowrap;
  cursor: pointer;
  transition: border-color 0.12s ease, background-color 0.12s ease, color 0.12s ease;
}

.w-engine-category-chip:hover {
  border-color: var(--app-blue-line);
  color: var(--app-text);
}

.w-engine-category-chip.is-active {
  border-color: var(--app-blue);
  background: var(--app-blue);
  color: var(--app-accent-on);
}

.w-engine-category-chip:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 1px;
}

.w-engine-category-icon {
  width: 14px;
  height: 14px;
  object-fit: contain;
  flex: 0 0 auto;
}

.w-engine-option-list {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  gap: 2px;
  min-height: 0;
  max-height: 288px;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 6px;
  scrollbar-width: thin;
  scrollbar-color: var(--app-border-strong) transparent;
}

.w-engine-select-option {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
  width: 100%;
  padding: 6px 8px;
  border: 1px solid transparent;
  border-radius: 8px;
  background: transparent;
  color: var(--app-text);
  font: inherit;
  line-height: 1.3;
  text-align: left;
  cursor: pointer;
  transition: background-color 0.12s ease, border-color 0.12s ease;
}

.w-engine-select-option:hover,
.w-engine-select-option.is-active {
  background: var(--app-radio-card-hover-bg);
  border-color: var(--app-border);
}

.w-engine-select-option.is-selected {
  background: var(--app-accent-surface);
  border-color: var(--app-accent-surface-border);
}

.w-engine-select-option .avatar,
.w-engine-select-display .avatar {
  flex: 0 0 auto;
}

.w-engine-select-copy {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-width: 0;
  line-height: 1.3;
}

.w-engine-select-name,
.w-engine-select-meta {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.w-engine-select-name {
  font-size: 13px;
  font-weight: 700;
  color: var(--app-text);
}

.w-engine-select-meta {
  font-size: 11px;
  color: var(--app-muted);
}

.w-engine-select-recommended {
  flex: 0 0 auto;
  padding: 2px 7px;
  border: 1px solid var(--app-blue-line);
  border-radius: 999px;
  background: var(--app-blue-soft);
  color: var(--app-blue-strong);
  font-size: 11px;
  font-weight: 750;
}

.w-engine-select-empty {
  padding: 22px 12px;
  color: var(--app-muted);
  font-size: 12.5px;
  text-align: center;
}
</style>
