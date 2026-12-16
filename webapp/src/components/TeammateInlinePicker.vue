<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue"
import { NButton, NCheckbox, NInput, NScrollbar } from "naive-ui"
import { Search } from "lucide-vue-next"
import ImageAvatar from "@/components/ImageAvatar.vue"
import {
  agentSearchHaystack,
  attributeDotColor,
  buildAttributeFilterOptions,
  buildSpecialtyFilterOptions,
  canonicalFilterAttribute,
  TEAMMATE_SPECIALTY_ORDER,
} from "@/utils/agentTaxonomy"
import { specialtyLabel } from "@/utils/format"

export type TeammatePickerOption = {
  value: string
  label: string
  attribute?: string
  specialty?: string
  avatar?: string
  importStatus?: "imported" | "missing" | "partial"
  aliases?: string[]
}

const props = withDefaults(defineProps<{
  slotIndex: 0 | 1
  options: TeammatePickerOption[]
  currentTeammateId?: string | null
  currentTeammateName?: string
  hasImportHistory?: boolean
  canCancel?: boolean
}>(), {
  currentTeammateId: null,
  currentTeammateName: "",
  hasImportHistory: false,
  canCancel: false,
})

const emit = defineEmits<{
  select: [teammateId: string]
  cancel: []
}>()

const query = ref("")
const selectedAttribute = ref("all")
const selectedSpecialty = ref("all")
const importedOnly = ref(false)
const activeIndex = ref(-1)
const searchRef = ref<any>(null)
const gridRef = ref<HTMLElement | null>(null)

const hasAnyImported = computed(() =>
  props.hasImportHistory || props.options.some(option => option.importStatus === "imported"),
)

const attributeOptions = computed(() =>
  buildAttributeFilterOptions(props.options.map(option => option.attribute)),
)

const specialtyOptions = computed(() =>
  buildSpecialtyFilterOptions(props.options.map(option => option.specialty), TEAMMATE_SPECIALTY_ORDER),
)

const hasActiveFilters = computed(() =>
  Boolean(query.value.trim())
  || selectedAttribute.value !== "all"
  || selectedSpecialty.value !== "all"
  || importedOnly.value,
)

const filteredOptions = computed(() => {
  const needle = query.value.trim().toLocaleLowerCase()
  const tokens = needle ? needle.split(/\s+/u).filter(Boolean) : []
  return props.options.filter(option => {
    if (importedOnly.value && option.importStatus !== "imported") return false
    if (selectedAttribute.value !== "all" && canonicalFilterAttribute(option.attribute) !== selectedAttribute.value) {
      return false
    }
    if (selectedSpecialty.value !== "all" && String(option.specialty ?? "").trim() !== selectedSpecialty.value) {
      return false
    }
    if (!tokens.length) return true
    const haystack = agentSearchHaystack(option)
    return tokens.every(token => haystack.includes(token))
  })
})

function clearFilters() {
  query.value = ""
  selectedAttribute.value = "all"
  selectedSpecialty.value = "all"
  importedOnly.value = false
}

function pick(option: TeammatePickerOption) {
  emit("select", option.value)
}

function estimateColumns(): number {
  const grid = gridRef.value
  if (!grid) return 1
  const cards = [...grid.querySelectorAll<HTMLElement>(".ta-agent-card")]
  if (cards.length < 2) return 1
  const top = Math.round(cards[0]!.getBoundingClientRect().top)
  let cols = 0
  for (const card of cards) {
    if (Math.round(card.getBoundingClientRect().top) === top) cols += 1
    else break
  }
  return Math.max(1, cols)
}

function handleGlobalEscape(event: KeyboardEvent) {
  if (event.key !== "Escape") return
  if (!(props.currentTeammateId || props.canCancel)) return
  if (document.querySelector('[data-testid="team-wengine-dropdown-panel"], [data-testid="team-disc4-dropdown-panel"], [data-testid="team-more-menu"]')) {
    return
  }
  event.preventDefault()
  event.stopPropagation()
  event.stopImmediatePropagation()
  emit("cancel")
}

onMounted(() => {
  window.addEventListener("keydown", handleGlobalEscape, true)
})

onBeforeUnmount(() => {
  window.removeEventListener("keydown", handleGlobalEscape, true)
})

function handleKeydown(event: KeyboardEvent) {
  if (event.key === "Escape" && (props.currentTeammateId || props.canCancel)) {
    event.preventDefault()
    event.stopPropagation()
    emit("cancel")
    return
  }
  const total = filteredOptions.value.length
  if (!total) return
  if (event.key === "ArrowDown" || event.key === "ArrowRight") {
    event.preventDefault()
    const step = event.key === "ArrowDown" ? (activeIndex.value < 0 ? 1 : estimateColumns()) : 1
    activeIndex.value = activeIndex.value < 0 ? 0 : Math.min(total - 1, activeIndex.value + step)
    return
  }
  if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
    event.preventDefault()
    const step = event.key === "ArrowUp" ? estimateColumns() : 1
    activeIndex.value = activeIndex.value <= 0 ? 0 : Math.max(0, activeIndex.value - step)
    return
  }
  if (event.key === "Enter") {
    const target = event.target as HTMLElement | null
    if (target?.closest(".ta-chip-row, .ta-picker-empty")) return
    const pickIdx = activeIndex.value >= 0 ? activeIndex.value : (query.value.trim() ? 0 : -1)
    if (pickIdx >= 0 && filteredOptions.value[pickIdx]) {
      event.preventDefault()
      pick(filteredOptions.value[pickIdx]!)
    }
  }
}

watch(() => props.slotIndex, () => {
  clearFilters()
  activeIndex.value = -1
})

watch([selectedAttribute, selectedSpecialty, importedOnly], () => {
  if (attributeOptions.value.length && selectedAttribute.value !== "all"
    && !attributeOptions.value.some(item => item.value === selectedAttribute.value)) {
    selectedAttribute.value = "all"
  }
  if (specialtyOptions.value.length && selectedSpecialty.value !== "all"
    && !specialtyOptions.value.some(item => item.value === selectedSpecialty.value)) {
    selectedSpecialty.value = "all"
  }
})

watch(filteredOptions, list => {
  if (!list.length) activeIndex.value = -1
  else if (query.value.trim()) activeIndex.value = 0
  else if (activeIndex.value >= list.length) activeIndex.value = list.length - 1
})

function focusSearch() {
  void nextTick(() => {
    const inst = searchRef.value
    if (inst && typeof inst.focus === "function") inst.focus()
  })
}

defineExpose({ focusSearch })
</script>

<template>
  <div class="ta-inline-picker" data-testid="teammate-inline-picker" @keydown="handleKeydown">
    <header class="ta-pane-head">
      <div class="ta-pane-title-group">
        <h3 class="ta-pane-title">
          {{ currentTeammateId ? `更换队友 ${slotIndex + 1} · 当前 ${currentTeammateName || currentTeammateId}` : `选择队友 ${slotIndex + 1}` }}
        </h3>
        <span class="ta-pill num">可选 {{ filteredOptions.length }} 名</span>
      </div>
      <div class="ta-pane-actions">
        <NButton
          v-if="hasActiveFilters"
          size="tiny"
          quaternary
          data-testid="teammate-picker-reset"
          @click="clearFilters"
        >清空筛选</NButton>
        <NButton
          v-if="currentTeammateId || canCancel"
          size="tiny"
          data-testid="teammate-picker-back"
          @click="emit('cancel')"
        >{{ currentTeammateId ? '返回增益' : '暂不选择' }}</NButton>
      </div>
    </header>

    <div class="ta-picker-toolbar">
      <div class="ta-search-row">
        <NInput
          ref="searchRef"
          v-model:value="query"
          size="small"
          clearable
          placeholder="搜索队友名称、拼音或首字母（如 qx / 耀嘉音）"
          data-testid="teammate-picker-search"
        >
          <template #prefix>
            <Search :size="14" aria-hidden="true" />
          </template>
        </NInput>
        <NCheckbox
          v-if="hasAnyImported"
          v-model:checked="importedOnly"
          class="ta-imported-check"
          data-testid="teammate-picker-imported-only"
        >仅已导入</NCheckbox>
      </div>

      <div v-if="attributeOptions.length > 1" class="ta-chip-row" role="group" aria-label="按属性筛选队友">
        <button
          type="button"
          class="ta-chip"
          :class="{ 'is-active': selectedAttribute === 'all' }"
          :aria-pressed="selectedAttribute === 'all'"
          @click="selectedAttribute = 'all'"
        >全部属性</button>
        <button
          v-for="attr in attributeOptions"
          :key="attr.value"
          type="button"
          class="ta-chip"
          :class="{ 'is-active': selectedAttribute === attr.value }"
          :aria-pressed="selectedAttribute === attr.value"
          :data-picker-attr="attr.value"
          @click="selectedAttribute = attr.value"
        >
          <img v-if="attr.icon" :src="attr.icon" alt="" class="ta-chip-icon" loading="lazy" decoding="async">
          <span>{{ attr.label }}</span>
        </button>
      </div>

      <div v-if="specialtyOptions.length > 1" class="ta-chip-row" role="group" aria-label="按特性筛选队友">
        <button
          type="button"
          class="ta-chip"
          :class="{ 'is-active': selectedSpecialty === 'all' }"
          :aria-pressed="selectedSpecialty === 'all'"
          @click="selectedSpecialty = 'all'"
        >全部特性</button>
        <button
          v-for="spec in specialtyOptions"
          :key="spec.value"
          type="button"
          class="ta-chip"
          :class="{ 'is-active': selectedSpecialty === spec.value }"
          :aria-pressed="selectedSpecialty === spec.value"
          :data-picker-spec="spec.value"
          @click="selectedSpecialty = spec.value"
        >
          <img v-if="spec.icon" :src="spec.icon" alt="" class="ta-chip-icon" loading="lazy" decoding="async">
          <span>{{ spec.label }}</span>
        </button>
      </div>
    </div>

    <NScrollbar class="buff-list-scrollbar ta-picker-scroll">
      <div v-if="filteredOptions.length" ref="gridRef" class="ta-avatar-grid" role="listbox" :aria-label="`选择队友 ${slotIndex + 1}`">
        <button
          v-for="(option, index) in filteredOptions"
          :key="option.value"
          type="button"
          role="option"
          class="ta-agent-card"
          :class="{
            'is-current': option.value === currentTeammateId,
            'is-active': index === activeIndex,
          }"
          :aria-selected="option.value === currentTeammateId"
          :data-testid="`teammate-option-${option.value}`"
          :data-teammate-id="option.value"
          @click="pick(option)"
        >
          <span v-if="option.importStatus === 'imported'" class="ta-agent-import-tag">已导入</span>
          <span v-else-if="option.importStatus === 'partial'" class="ta-agent-import-tag is-partial">不完整</span>
          <ImageAvatar :src="option.avatar" :name="option.label" :size="48" round />
          <span class="ta-agent-card-name" :title="option.label">{{ option.label }}</span>
          <span class="ta-agent-card-meta">
            <span class="ta-attr-dot" :style="{ backgroundColor: attributeDotColor(option) }" aria-hidden="true" />
            <span>{{ option.specialty ? specialtyLabel(option.specialty) : "其他" }}</span>
          </span>
        </button>
      </div>
      <div v-else class="ta-picker-empty">
        <p>暂无匹配的队友</p>
        <NButton size="tiny" @click="clearFilters">清空筛选</NButton>
      </div>
    </NScrollbar>
  </div>
</template>

<style scoped>
.ta-inline-picker {
  container: teammate-picker / inline-size;
  display: flex;
  flex-direction: column;
  flex: 1 1 0;
  min-height: 0;
  min-width: 0;
  overflow: hidden;
}

.ta-pane-head {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  padding: 9px 12px;
  border-bottom: 1px solid var(--app-border);
  background: var(--app-panel);
}

.ta-pane-title-group,
.ta-pane-actions {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.ta-pane-title {
  margin: 0;
  font-size: 13.5px;
  font-weight: 800;
  color: var(--app-text);
}

.ta-pill {
  display: inline-flex;
  align-items: center;
  padding: 1px 7px;
  border: 1px solid var(--app-border);
  border-radius: 999px;
  background: var(--app-panel-muted);
  color: var(--app-text-secondary);
  font-size: 11px;
  font-weight: 650;
  white-space: nowrap;
}

.ta-picker-toolbar {
  flex: 0 0 auto;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 12px;
  border-bottom: 1px solid var(--app-border);
  background: var(--app-panel);
}

.ta-search-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.ta-search-row :deep(.n-input) {
  flex: 1 1 auto;
  min-width: 0;
}

.ta-imported-check {
  flex: 0 0 auto;
  white-space: nowrap;
  font-size: 12px;
}

.ta-chip-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
}

.ta-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 25px;
  padding: 0 9px;
  border: 1px solid var(--app-border);
  border-radius: 999px;
  background: var(--app-panel-muted);
  color: var(--app-text-secondary);
  font: inherit;
  font-size: 11.5px;
  font-weight: 650;
  cursor: pointer;
  transition: border-color 0.12s ease, background-color 0.12s ease, color 0.12s ease;
}

.ta-chip-icon {
  width: 14px;
  height: 14px;
  object-fit: contain;
  flex: 0 0 auto;
}

.ta-chip:hover {
  border-color: var(--app-blue-line);
  color: var(--app-text);
}

.ta-chip.is-active {
  border-color: var(--app-blue);
  background: var(--app-blue);
  color: var(--app-accent-on);
}

.ta-chip:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 1px;
}

.ta-picker-scroll {
  flex: 1 1 0;
  min-height: 0;
}

.ta-avatar-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  padding: 10px 12px;
}

@container teammate-picker (min-width: 440px) {
  .ta-avatar-grid {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}

@container teammate-picker (min-width: 580px) {
  .ta-avatar-grid {
    grid-template-columns: repeat(5, minmax(0, 1fr));
  }
}

@container teammate-picker (min-width: 720px) {
  .ta-avatar-grid {
    grid-template-columns: repeat(6, minmax(0, 1fr));
  }
}

.ta-agent-card {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  padding: 9px 6px 8px;
  border: 1px solid var(--app-radio-card-border);
  border-radius: 10px;
  background: var(--app-radio-card-bg);
  color: var(--app-text);
  box-shadow: var(--app-radio-card-shadow);
  font: inherit;
  text-align: center;
  cursor: pointer;
  transition: border-color 0.14s ease, background-color 0.14s ease, box-shadow 0.14s ease, transform 0.12s ease;
}

.ta-agent-card:hover {
  border-color: var(--app-radio-card-hover-border);
  background: var(--app-radio-card-hover-bg);
  transform: translateY(-1px);
}

.ta-agent-card.is-current,
.ta-agent-card.is-active {
  border-color: var(--app-blue);
  background: var(--app-radio-card-active-bg);
  box-shadow: var(--app-radio-card-active-shadow);
}

.ta-agent-card:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 1px;
}

.ta-agent-card-name {
  max-width: 100%;
  font-size: 12.5px;
  font-weight: 750;
  line-height: 1.2;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ta-agent-card-meta {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  color: var(--app-muted);
}

.ta-attr-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex: 0 0 auto;
}

.ta-agent-import-tag {
  position: absolute;
  top: 5px;
  right: 5px;
  padding: 1px 5px;
  border: 1px solid var(--app-green-line, #9fe0c8);
  border-radius: 4px;
  background: var(--app-green-soft, #e0f6ee);
  color: var(--app-green, #067355);
  font-size: 9.5px;
  font-weight: 750;
  line-height: 1.3;
}

.ta-agent-import-tag.is-partial {
  border-color: var(--app-amber-line);
  background: var(--app-amber-soft);
  color: var(--app-amber-strong);
}

.ta-picker-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 30px 12px;
  color: var(--app-muted);
  font-size: 12.5px;
}

.ta-picker-empty p {
  margin: 0;
}
</style>
