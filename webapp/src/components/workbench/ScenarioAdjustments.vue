<script setup lang="ts">
import { computed, ref, watch } from "vue"
import { ArrowRight, Minus, Plus, RotateCcw } from "lucide-vue-next"
import { hasScenarioAdjustments, scenarioRollOptions, type ScenarioDraft, type scenarioAdjustments } from "@/stores/scenario"
import { formatStoredStatValue, statLabel } from "@/utils/format"

const props = defineProps<{
  draft: ScenarioDraft
  catalog: any
  meta: any
  summary: ReturnType<typeof scenarioAdjustments>
}>()
const emit = defineEmits<{
  roll: [stat: string, count: number]
  mark: [slot: string, stat: string]
  change: [slot: string, stat: string]
  reset: []
}>()
const focusedStat = ref("")
const draftText = ref("")

function currentCount(stat: string) {
  return props.draft.rollChanges?.[stat] ?? 0
}

watch(
  () => props.draft,
  () => {
    if (focusedStat.value) draftText.value = String(currentCount(focusedStat.value))
  },
)

watch(
  () => (focusedStat.value ? currentCount(focusedStat.value) : null),
  next => {
    if (next === null) return
    const trimmed = draftText.value.trim()
    if (/^[+-]?\d+$/.test(trimmed) && Number(trimmed) === next) return
    if (trimmed === "" || trimmed === "-" || trimmed === "+") return
    draftText.value = String(next)
  },
)

const rolls = computed(() => scenarioRollOptions(props.catalog).map(({ stat, value }) => ({
  stat, step: formatStoredStatValue(stat, value), label: statLabel(stat, props.meta) + (stat.endsWith("Pct") ? "%" : ""),
  count: props.draft.rollChanges?.[stat] ?? 0,
})))
const mains = computed(() => {
  const { source, mainStatChanges } = props.draft
  const rules = props.catalog.statRules.driveDisc
  return ["4", "5", "6"].map(slot => {
    const original = source.kind === "customPanel" ? source.record.mainStats?.[slot] : source.slots[Number(slot) - 1]?.mainStat.stat
    const amount = source.kind === "customPanel" ? rules.sRankMaxMainStat[original ?? ""] : source.slots[Number(slot) - 1]?.mainStat.value
    return { slot, original, amount, target: mainStatChanges?.[slot] ?? "",
      options: (rules.mainStatPools[slot] as string[]).map(stat => ({
        stat, label: statLabel(stat, props.meta) + " " + formatStoredStatValue(stat, rules.sRankMaxMainStat[stat]),
      })),
    }
  })
})
function value(event: Event) { return (event.target as HTMLInputElement).value }
function displayCount(stat: string, count: number) {
  return focusedStat.value === stat ? draftText.value : String(count)
}
function onFocus(stat: string, count: number) {
  focusedStat.value = stat
  draftText.value = String(count)
}
function enter(stat: string, event: Event) {
  const raw = value(event)
  if (focusedStat.value === stat) draftText.value = raw
  const text = raw.trim()
  if (/^[+-]?\d+$/.test(text) && Number.isSafeInteger(Number(text))) emit("roll", stat, Number(text))
}
function step(stat: string, next: number) {
  if (focusedStat.value === stat) draftText.value = String(next)
  emit("roll", stat, next)
}
function restore(stat: string, event: Event, count: number) {
  if (focusedStat.value === stat) {
    focusedStat.value = ""
    draftText.value = ""
  }
  const input = event.target as HTMLInputElement
  input.value = String(count)
}
</script>

<template>
  <section class="adjustments">
    <div class="heading">
      <h3>副词条</h3>
      <span class="counts" data-testid="scenario-counts">增加 {{ summary.added }}　减少 {{ summary.removed }}　净 {{ summary.net > 0 ? "+" : "" }}{{ summary.net }}</span>
      <button type="button" class="reset" :disabled="!hasScenarioAdjustments(draft)" data-testid="scenario-reset-adjustments" @click="emit('reset')">全部归零</button>
    </div>
    <div class="roll-grid">
      <div v-for="row in rolls" :key="row.stat" class="stat" :class="{ active: row.count }">
        <div class="name">{{ row.label }} <small>+{{ row.step }}</small></div>
        <div class="counter">
          <button type="button" :aria-label="'减少' + row.label" :data-testid="'minus-' + row.stat" @click="step(row.stat, row.count - 1)"><Minus :size="14" /></button>
          <input type="text" autocomplete="off" spellcheck="false" :value="displayCount(row.stat, row.count)" :aria-label="row.label + '调整条数'"
            :data-testid="'count-' + row.stat" @focus="onFocus(row.stat, row.count)" @input="enter(row.stat, $event)"
            @blur="restore(row.stat, $event, row.count)"
            @keydown.enter="($event.target as HTMLInputElement).blur()"
            @keydown.up.prevent="step(row.stat, row.count + 1)" @keydown.down.prevent="step(row.stat, row.count - 1)">
          <button type="button" :aria-label="'增加' + row.label" :data-testid="'roll-' + row.stat" @click="step(row.stat, row.count + 1)"><Plus :size="14" /></button>
        </div>
        <button type="button" class="stat-reset" :aria-label="row.label + '归零'" :data-testid="'reset-' + row.stat" :disabled="!row.count" @click="step(row.stat, 0)"><RotateCcw :size="13" /></button>
      </div>
    </div>
    <div class="heading heading--main">
      <h3>主属性</h3><span>{{ draft.source.kind === "customPanel" ? "先标记原属性，再按 S 级满级替换" : "扣除原值，换入 S 级满级属性" }}</span>
    </div>
    <div v-for="main in mains" :key="main.slot" class="main">
      <b>{{ main.slot }}</b>
      <select v-if="draft.source.kind === 'customPanel'" :aria-label="main.slot + '号位原主属性'" :data-testid="'mark-' + main.slot"
        :value="main.original || ''" @change="emit('mark', main.slot, value($event))">
        <option value="">标记原属性</option>
        <option v-for="opt in main.options" :key="opt.stat" :value="opt.stat">{{ opt.label }}</option>
      </select>
      <span v-else class="main-origin">{{ main.original ? statLabel(main.original, meta) + ' ' + formatStoredStatValue(main.original, main.amount) : "未装备" }}</span>
      <ArrowRight :size="14" aria-hidden="true" />
      <select :aria-label="main.slot + '号位目标主属性'" :data-testid="'target-' + main.slot" :disabled="!main.original"
        :class="{ active: main.target }" :value="main.target" @change="emit('change', main.slot, value($event))">
        <option value="">保持原属性</option>
        <option v-for="opt in main.options.filter(o => o.stat !== main.original)" :key="opt.stat" :value="opt.stat">{{ opt.label }}</option>
      </select>
    </div>
    <div v-if="summary.warnings.length" class="warnings">
      <small v-for="warning in summary.warnings" :key="warning" class="warning">{{ warning }}</small>
    </div>
  </section>
</template>

<style scoped>
.adjustments { container:adjust / inline-size; display:grid; gap:7px; min-width:0; align-content:start; }
.heading,.stat,.counter,button { display:flex; align-items:center; }
.heading { gap:6px; flex-wrap:wrap; font-size:12px; color:var(--app-text-secondary); }
.heading--main { margin-top:2px; padding-top:8px; border-top:1px solid var(--app-border); }
.counts { font-variant-numeric:tabular-nums; }
h3 { font-size:14px; margin:0; color:var(--app-text); }
.roll-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:6px 10px; margin-bottom:4px; }
.stat { min-width:0; font-size:12px; gap:4px; }
.name { flex:1; min-width:0; font-weight:600; line-height:1.25; overflow-wrap:anywhere; }
.stat.active .name { color:var(--app-blue-strong); }
small { color:var(--app-text-secondary); font-weight:400; font-size:11.5px; }
.counter,select { border:1px solid var(--app-border); border-radius:7px; background:var(--app-panel); min-width:0; transition:border-color .14s ease, background-color .14s ease, box-shadow .14s ease; }
.counter:focus-within { border-color:var(--app-blue-strong); box-shadow:0 0 0 2px color-mix(in srgb, var(--app-blue) 22%, transparent); }
.active .counter,.active:is(select) { border-color:var(--app-accent-surface-border); background:var(--app-accent-surface); color:var(--app-blue-strong); }
button,input,select { color:inherit; font:inherit; }
button,input { border:0; padding:0; background:transparent; height:30px; width:28px; border-radius:6px; justify-content:center; }
button { cursor:pointer; flex:0 0 auto; }
button:disabled,select:disabled { opacity:.38; cursor:default; }
button:hover:enabled { background:var(--app-accent-surface); color:var(--app-blue-strong); }
button:focus-visible,select:focus-visible { outline:2px solid var(--app-blue-strong); outline-offset:-2px; }
.counter input:focus { outline:none; }
.stat-reset { color:var(--app-muted); }
.stat.active .stat-reset { color:var(--app-text-secondary); }
.reset { margin-left:auto; color:var(--app-blue-strong); width:auto; height:26px; padding:0 6px; font-weight:600; }
input { text-align:center; font-family:var(--app-font-num); font-variant-numeric:tabular-nums; font-weight:700; min-width:0; width:38px; }
.main { display:grid; grid-template-columns:22px minmax(0,1fr) 14px minmax(0,1fr); align-items:center; gap:5px; font-size:12px; }
.main b { text-align:center; color:var(--app-muted); font-family:var(--app-font-num); }
.main-origin { min-width:0; overflow-wrap:anywhere; color:var(--app-text-secondary); }
select { height:32px; padding:0 6px; cursor:pointer; }
option { color:var(--app-text); background:var(--app-panel); }
.warnings { display:grid; gap:4px; margin-top:2px; }
.warning { display:block; padding:5px 8px; border:1px solid var(--app-amber-line); border-radius:7px; background:var(--app-amber-soft); color:var(--app-amber-strong); line-height:1.4; }
@container adjust (max-width:475px) {
  .roll-grid { gap:8px; }
  .stat { display:grid; grid-template-columns:minmax(0,1fr) 28px; gap:3px 2px; align-items:center; }
  .counter { grid-row:2; grid-column:1/-1; }
  .counter > * { flex:1; height:36px; width:auto; }
  .stat-reset { width:28px; height:26px; }
  select { padding:0 4px; height:36px; }
}
</style>
