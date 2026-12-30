<script setup lang="ts">
import { computed, ref, watch } from "vue"
import { NButton, NModal } from "naive-ui"
import { Check, ChevronDown, Info } from "lucide-vue-next"
import { thumbnailForDriveDiscSet } from "@/utils/assets"
import { buffEffectLines, labelOf } from "@/utils/format"

const props = defineProps<{ pieces: 2 | 4; sets: any[]; value: string; meta: any; recommended?: string[] }>()
const emit = defineEmits<{ select: [id: string]; toggle: [open: boolean] }>()
const open = ref(false)
const query = ref("")
const preview = ref("")
const search = ref<HTMLInputElement>()
const grid = ref<HTMLElement>()
const title = computed(() => "选择 " + props.pieces + " 件套")
const selected = computed(() => props.sets.find(set => set.id === props.value))
const entries = computed(() => props.sets.map(set => ({
  id: set.id, name: labelOf(set), icon: thumbnailForDriveDiscSet(set),
  preferred: props.recommended?.includes(set.id) ?? false,
  en: set.name?.en ?? "",
  two: buffEffectLines(set.twoPiece, undefined, props.meta).join("；").replace(/%(?=\s*[+-]?\d+(?:\.\d+)?%)/g, "") || "2 件套效果未录入",
  four: set.fourPiece?.effectText?.zhCN || "4 件套效果未录入",
})).sort((a, b) => Number(b.preferred) - Number(a.preferred)))
const matches = computed(() => {
  const term = query.value.trim().toLowerCase()
  return entries.value.filter(entry => [entry.name, entry.en, entry.two, entry.four]
    .some(value => value.toLowerCase().includes(term)))
})
const detail = computed(() => matches.value.find(entry => entry.id === preview.value))
watch(query, () => {
  preview.value = ""
  if (grid.value) grid.value.scrollTop = 0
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
function navigate(event: KeyboardEvent, index = -1) {
  const options = grid.value?.querySelectorAll<HTMLButtonElement>(".set-option")
  if (!options?.length || event.isComposing) return
  if (index < 0 && event.key === "Enter") {
    event.preventDefault()
    choose(matches.value[0].id)
    return
  }
  const columns = options.length > 1 && options[0].offsetTop === options[1].offsetTop ? 2 : 1
  const steps: Record<string, number> = { ArrowDown: columns, ArrowUp: -columns, ArrowLeft: -1, ArrowRight: 1 }
  if (!(event.key in steps) || (index < 0 && event.key !== "ArrowDown")) return
  event.preventDefault()
  const next = index < 0 ? 0 : index + steps[event.key]
  if (next < 0) search.value?.focus()
  else options[Math.min(next, options.length - 1)].focus()
}
</script>

<template>
  <button type="button" class="set-trigger" :data-testid="'custom-set-' + pieces" aria-haspopup="dialog"
    :aria-expanded="open" :aria-label="title + (selected ? '，' + labelOf(selected) : '')" @click="toggle(true)">
    <img v-if="selected" :src="thumbnailForDriveDiscSet(selected)" width="20" height="20" alt="">
    <span>{{ selected ? labelOf(selected) : title + (pieces === 2 ? '（选填）' : '') }}</span>
    <ChevronDown :size="14" />
  </button>
  <NModal :show="open" preset="card" :title="title" class="calculation-modal"
    style="width:min(628px,calc(100vw - 24px))" @update:show="toggle" @after-enter="search?.focus()">
    <div class="set-picker" data-testid="custom-set-picker">
      <div class="set-search">
        <input ref="search" v-model="query" type="search" placeholder="搜索套装或效果" aria-label="搜索套装或效果" @keydown="navigate($event)">
        <NButton secondary size="small" :disabled="!value" @click="choose('')">清空选择</NButton>
      </div>
      <div ref="grid" class="set-grid">
        <div v-for="(entry, index) in matches" :key="entry.id" class="set-row" :class="{ chosen: value === entry.id }">
          <button class="set-option" type="button" :aria-pressed="value === entry.id" :aria-label="entry.name"
            @click="choose(entry.id)" @keydown="navigate($event, index)">
            <img :src="entry.icon" width="26" height="26" alt="">
            <span>{{ entry.name }}<b v-if="entry.preferred">推荐</b><small>{{ entry.two }}</small></span>
            <Check v-if="value === entry.id" :size="15" />
          </button>
          <button type="button" class="set-info" :aria-label="'查看' + entry.name + '效果'"
            :aria-expanded="preview === entry.id" @click="preview = preview === entry.id ? '' : entry.id"><Info :size="16" /></button>
        </div>
        <span v-if="!matches.length" role="status">没有匹配的套装</span>
      </div>
      <div v-if="detail" class="set-detail" role="status">
        <strong>{{ detail.name }}</strong> · {{ detail.two }}<br>{{ detail.four }}
      </div>
    </div>
  </NModal>
</template>

<style scoped>
.set-picker { display:flex; flex-direction:column; gap:10px; container-type:inline-size; min-height:0; color:var(--app-text); }
.set-trigger,.set-option,.set-search,.set-info { display:flex; align-items:center; gap:8px; min-width:0; }
button,input { color:inherit; font:inherit; font-size:13px; background:transparent; border:0; border-radius:6px; }
button { cursor:pointer; text-align:left; }
button:focus-visible,input:focus-visible { outline:2px solid var(--app-blue-strong); outline-offset:-2px; }
.set-trigger,input { height:30px; padding:0 9px; background:var(--app-panel); border:1px solid var(--app-border); }
.set-trigger span,.set-option span,input { flex:1; min-width:0; }
.set-trigger span,.set-option span,small { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.set-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:6px; max-height:min(56dvh,434px); overflow:auto; overscroll-behavior:contain; }
.set-row { display:flex; border:1px solid var(--app-border); border-radius:8px; min-width:0; }
.set-option { flex:1; min-height:46px; padding:4px 0 4px 8px; font-weight:600; }
.set-option img,.set-trigger img { border-radius:50%; }
.set-option b { margin-left:5px; font-size:11px; color:var(--app-blue-strong); }
small { display:block; font-weight:400; font-size:11.5px; color:var(--app-text-secondary); }
.set-info { justify-content:center; width:36px; color:var(--app-muted); }
.set-info:hover,.set-info[aria-expanded=true],.set-trigger:hover,.set-row:hover,.chosen { color:var(--app-blue-strong); background:var(--app-accent-surface); border-color:var(--app-accent-surface-border); }
.set-detail { max-height:20dvh; overflow:auto; padding:8px; border-radius:8px; background:var(--app-panel-muted); font-size:12px; }
@container (max-width:480px) {
  .set-grid { grid-template-columns:minmax(0,1fr); }
  .set-info { width:44px; }
}
</style>
