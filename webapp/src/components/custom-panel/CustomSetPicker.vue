<script setup lang="ts">
import { computed, ref, watch } from "vue"
import { NButton, NModal } from "naive-ui"
import { Check, ChevronDown, Info } from "lucide-vue-next"
import { hasCombatTwoPieceEffect } from "@core/calculator-core.js"
import { thumbnailForDriveDiscSet } from "@/utils/assets"
import { buffEffectLines, labelOf } from "@/utils/format"

const props = defineProps<{
  pieces: 2 | 4
  sets: any[]
  value: string
  meta: any
  recommended?: string[]
}>()

const emit = defineEmits<{
  select: [id: string]
  toggle: [open: boolean]
}>()

const open = ref(false)
const query = ref("")
const preview = ref("")
const search = ref<HTMLInputElement>()
const body = ref<HTMLElement>()

const title = computed(() => `选择 ${props.pieces} 件套`)
const selected = computed(() => props.sets.find(set => set.id === props.value) ?? null)

const entries = computed(() => props.sets.map(set => ({
  id: String(set.id),
  name: labelOf(set),
  icon: thumbnailForDriveDiscSet(set),
  preferred: props.recommended?.includes(set.id) ?? false,
  combatTwoPiece: hasCombatTwoPieceEffect(set),
  en: String(set.name?.en ?? ""),
  two: buffEffectLines(set.twoPiece, undefined, props.meta).join("；").replace(/%(?=\s*[+-]?\d+(?:\.\d+)?%)/g, "") || "2 件套效果未录入",
  four: set.fourPiece?.effectText?.zhCN || "4 件套效果未录入",
})).sort((a, b) => Number(b.preferred) - Number(a.preferred)))

const matches = computed(() => {
  const term = query.value.trim().toLowerCase()
  if (!term) return entries.value
  return entries.value.filter(entry => [entry.name, entry.en, entry.two, entry.four]
    .some(value => value.toLowerCase().includes(term)))
})

const groupedMatches = computed(() => {
  if (props.pieces !== 2) {
    return [{ key: "all", heading: "", note: "", combatGroup: false, items: matches.value }]
  }
  const combat = matches.value.filter(item => item.combatTwoPiece)
  const statOnly = matches.value.filter(item => !item.combatTwoPiece)
  const groups = []
  if (combat.length) {
    groups.push({
      key: "combat",
      heading: "补算局内战斗效果",
      note: "选入后自动计入局内结算",
      combatGroup: true,
      items: combat,
    })
  }
  if (statOnly.length) {
    groups.push({
      key: "panel",
      heading: "纯面板加成",
      note: "直接计入上方局外面板即可，选入不重复加值",
      combatGroup: false,
      items: statOnly,
    })
  }
  return groups
})

const detail = computed(() => matches.value.find(entry => entry.id === preview.value) ?? null)

watch(query, () => {
  preview.value = ""
  if (body.value) body.value.scrollTop = 0
})

function toggle(show: boolean) {
  open.value = show
  query.value = ""
  preview.value = ""
  emit("toggle", show)
}

function choose(id: string) {
  if (id !== props.value) emit("select", id)
  toggle(false)
}

function navigate(event: KeyboardEvent, current?: HTMLElement | null) {
  const options = Array.from(body.value?.querySelectorAll<HTMLButtonElement>(".set-option") ?? [])
  if (!options.length || event.isComposing) return
  if (!current && event.key === "Enter") {
    event.preventDefault()
    const firstId = options[0]?.dataset.setId
    if (firstId) choose(firstId)
    return
  }
  if (!["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight"].includes(event.key)) return
  if (!current) {
    if (event.key !== "ArrowDown") return
    event.preventDefault()
    options[0]?.focus()
    return
  }
  event.preventDefault()
  const flatIndex = options.indexOf(current as HTMLButtonElement)
  if (flatIndex < 0) return
  if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
    const nextIndex = flatIndex + (event.key === "ArrowRight" ? 1 : -1)
    if (nextIndex < 0) search.value?.focus()
    else options[Math.min(nextIndex, options.length - 1)]?.focus()
    return
  }

  const grids = Array.from(body.value?.querySelectorAll<HTMLElement>(".set-grid") ?? [])
    .map(grid => Array.from(grid.querySelectorAll<HTMLButtonElement>(".set-option")))
    .filter(items => items.length > 0)
  const gridIndex = grids.findIndex(items => items.includes(current as HTMLButtonElement))
  if (gridIndex < 0) return
  const gridItems = grids[gridIndex]
  const localIndex = gridItems.indexOf(current as HTMLButtonElement)
  const columns = gridItems.length > 1 && gridItems[0].offsetTop === gridItems[1].offsetTop ? 2 : 1
  const col = localIndex % columns

  if (event.key === "ArrowDown") {
    const targetLocal = localIndex + columns
    if (targetLocal < gridItems.length) {
      gridItems[targetLocal].focus()
    } else if (gridIndex + 1 < grids.length) {
      const nextGrid = grids[gridIndex + 1]
      nextGrid[Math.min(col, nextGrid.length - 1)].focus()
    } else {
      gridItems[gridItems.length - 1].focus()
    }
    return
  }

  // ArrowUp
  const targetLocal = localIndex - columns
  if (targetLocal >= 0) {
    gridItems[targetLocal].focus()
  } else if (gridIndex > 0) {
    const prevGrid = grids[gridIndex - 1]
    const prevCols = prevGrid.length > 1 && prevGrid[0].offsetTop === prevGrid[1].offsetTop ? 2 : 1
    const lastRowStart = Math.floor((prevGrid.length - 1) / prevCols) * prevCols
    prevGrid[Math.min(lastRowStart + col, prevGrid.length - 1)].focus()
  } else {
    search.value?.focus()
  }
}
</script>

<template>
  <button
    type="button"
    class="set-trigger"
    :data-testid="'custom-set-' + pieces"
    aria-haspopup="dialog"
    :aria-expanded="open"
    :aria-label="title + (selected ? '，' + labelOf(selected) : '')"
    @click="toggle(true)"
  >
    <img v-if="selected" :src="thumbnailForDriveDiscSet(selected)" width="22" height="22" alt="">
    <span :class="{ placeholder: !selected }">{{ selected ? labelOf(selected) : title + (pieces === 2 ? '（选填）' : '') }}</span>
    <ChevronDown :size="14" class="set-trigger-caret" aria-hidden="true" />
  </button>

  <NModal
    :show="open"
    preset="card"
    :title="title"
    class="calculation-modal"
    style="width: min(640px, calc(100vw - 24px))"
    @update:show="toggle"
    @after-enter="search?.focus()"
  >
    <div class="set-picker" data-layout-surface="custom-set-picker" data-testid="custom-set-picker">
      <div class="set-search">
        <input
          ref="search"
          v-model="query"
          type="search"
          placeholder="搜索套装名称或效果"
          aria-label="搜索套装名称或效果"
          @keydown="navigate($event, null)"
        >
        <NButton secondary size="small" :disabled="!value" @click="choose('')">清空选择</NButton>
      </div>

      <div ref="body" class="set-scroll">
        <template v-if="matches.length">
          <section v-for="group in groupedMatches" :key="group.key" class="set-group" :data-testid="`custom-set-group-${group.key}`">
            <div v-if="group.heading" class="set-group-head">
              <strong :class="{ 'is-combat': group.combatGroup }">{{ group.heading }}</strong>
              <span>{{ group.note }}</span>
            </div>
            <div class="set-grid">
              <div v-for="entry in group.items" :key="entry.id" class="set-row" :class="{ chosen: value === entry.id }">
                <button
                  class="set-option"
                  type="button"
                  :data-set-id="entry.id"
                  :aria-pressed="value === entry.id"
                  :aria-label="entry.name"
                  @click="choose(entry.id)"
                  @keydown="navigate($event, $event.currentTarget as HTMLElement)"
                >
                  <img :src="entry.icon" width="26" height="26" alt="">
                  <span>
                    <span class="set-name-line">
                      <em class="set-name-text">{{ entry.name }}</em>
                      <b v-if="pieces === 2 && entry.combatTwoPiece" class="tag-combat">局内生效</b>
                      <b v-if="entry.preferred" class="tag-rec">推荐</b>
                    </span>
                    <small>{{ entry.two }}</small>
                  </span>
                  <Check v-if="value === entry.id" :size="15" class="set-check" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  class="set-info"
                  :aria-label="'查看' + entry.name + '效果'"
                  :aria-expanded="preview === entry.id"
                  @click="preview = preview === entry.id ? '' : entry.id"
                >
                  <Info :size="16" aria-hidden="true" />
                </button>
              </div>
            </div>
          </section>
        </template>
        <p v-else class="set-empty" role="status">没有匹配的套装</p>
      </div>

      <div v-if="detail" class="set-detail" role="status">
        <div class="set-detail-line"><strong>{{ detail.name }}</strong> · 2 件套：{{ detail.two }}</div>
        <div class="set-detail-line">4 件套：{{ detail.four }}</div>
      </div>
    </div>
  </NModal>
</template>

<style scoped>
.set-picker {
  display: flex;
  flex-direction: column;
  gap: 10px;
  container-type: inline-size;
  min-height: 0;
  color: var(--app-text);
}

.set-trigger,
.set-option,
.set-search,
.set-info {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

button,
input {
  color: inherit;
  font: inherit;
  font-size: 13px;
  background: transparent;
  border: 0;
  border-radius: 6px;
}

button {
  cursor: pointer;
  text-align: left;
}

button:focus-visible,
input:focus-visible {
  outline: 2px solid var(--app-blue-strong);
  outline-offset: -2px;
}

.set-trigger,
input {
  height: 32px;
  padding: 0 9px;
  background: var(--app-panel);
  border: 1px solid var(--app-border);
}

.set-trigger {
  width: 100%;
  transition: border-color 0.14s ease, background-color 0.14s ease;
}

.set-trigger span,
.set-option > span,
input {
  flex: 1;
  min-width: 0;
}

.set-trigger span,
.set-name-text,
small {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.set-trigger .placeholder {
  color: var(--app-muted);
}

.set-trigger-caret {
  flex: 0 0 auto;
  color: var(--app-muted);
}

.set-scroll {
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-height: min(56dvh, 444px);
  overflow: auto;
  overscroll-behavior: contain;
}

.set-group {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.set-group-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 11.5px;
  color: var(--app-muted);
}

.set-group-head strong {
  color: var(--app-text-secondary);
  font-weight: 700;
}

.set-group-head strong.is-combat {
  color: var(--app-blue-strong);
}

.set-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}

.set-row {
  display: flex;
  border: 1px solid var(--app-border);
  border-radius: 8px;
  min-width: 0;
  transition: border-color 0.14s ease, background-color 0.14s ease;
}

.set-option {
  flex: 1;
  min-height: 46px;
  padding: 4px 0 4px 8px;
  font-weight: 600;
}

.set-option img,
.set-trigger img {
  flex: 0 0 auto;
  border-radius: 50%;
  object-fit: cover;
}

.set-option img {
  width: 26px;
  height: 26px;
}

.set-trigger img {
  width: 22px;
  height: 22px;
}

.set-name-line {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}

.set-name-text {
  font-style: normal;
  min-width: 0;
}

.tag-rec,
.tag-combat {
  flex: 0 0 auto;
  padding: 0 4px;
  border-radius: 4px;
  font-size: 10.5px;
  font-weight: 700;
  line-height: 1.45;
}

.tag-rec {
  color: var(--app-blue-strong);
}

.tag-combat {
  border: 1px solid var(--app-accent-surface-border);
  background: var(--app-accent-surface);
  color: var(--app-blue-strong);
}

small {
  display: block;
  font-weight: 400;
  font-size: 11.5px;
  color: var(--app-text-secondary);
}

.set-check {
  flex: 0 0 auto;
}

.set-info {
  flex: 0 0 auto;
  justify-content: center;
  width: 36px;
  color: var(--app-muted);
}

.set-info:hover,
.set-info[aria-expanded="true"],
.set-trigger:hover,
.set-row:hover,
.chosen {
  color: var(--app-blue-strong);
  background: var(--app-accent-surface);
  border-color: var(--app-accent-surface-border);
}

.set-empty {
  margin: 12px 0;
  text-align: center;
  color: var(--app-muted);
  font-size: 13px;
}

.set-detail {
  display: grid;
  gap: 4px;
  max-height: 20dvh;
  overflow: auto;
  padding: 8px 10px;
  border: 1px solid var(--app-border);
  border-radius: 8px;
  background: var(--app-panel-muted);
  font-size: 12px;
  line-height: 1.5;
}

@container (max-width: 480px) {
  .set-grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .set-info {
    width: 44px;
  }
}
</style>
