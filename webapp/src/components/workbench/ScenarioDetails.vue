<script setup lang="ts">
import { computed, shallowRef, watch, onBeforeUnmount } from "vue"
import { NModal } from "naive-ui"
import DamageWhiteBox from "../DamageWhiteBox.vue"
import { useCatalogStore } from "@/stores/catalog"
import type { ScenarioSnapshot } from "@/stores/scenario"
import type { ScenarioComparison } from "@/utils/scenarioComparison"
import { formatNumber, labelOf, statLabel } from "@/utils/format"

const props = defineProps<{ comparison: ScenarioComparison; a: ScenarioSnapshot; b: ScenarioSnapshot; events: boolean; changedOnly: boolean }>()
const catalog = useCatalogStore()
const detail = shallowRef<{ title: string; damage: any }>()
const emit = defineEmits<{ inspect: [open: boolean]; filter: [changed: boolean] }>()
watch(detail, value => emit("inspect", !!value), { flush: "sync" })
onBeforeUnmount(() => emit("inspect", false))
const signed = (n: number) => (n > 0 ? "+" : "") + formatNumber(n, 2)
const scope = computed(() => ({ fixed: "配装与面板", team: "队伍变化", combined: "组合变化",
  stale: "目录已更新，请重新对比", blocked: "当前条件无法比较" })[props.comparison.scope])
const changes = computed(() => {
  const result = new Set<string>()
  const cross = props.a.draft.source.kind !== props.b.draft.source.kind
  function memberList(value: any) {
    return value?.map((member: any) => {
      const agent = catalog.agents.find((entry: any) => entry.id === member.teammateId)
      const group = catalog.teammates.find((entry: any) => entry.id === member.teammateId)
      return (labelOf(agent ?? group) || "队友") + " " + member.cinemaLevel + "影"
    }).join("、") || "空队"
  }
  const setName = (id: any) => !id ? "无" :
    labelOf(catalog.displayDriveDiscSets.find((s: any) => s.id === id)) || "未收录套装"
  const statName = (stat: string) => statLabel(stat, catalog.meta) + (stat.endsWith("Pct") ? "%" : "")
  const mainLabel = (value: any) => value && typeof value === "object" && typeof value.from === "string" && typeof value.to === "string"
    ? `${statName(value.from)} → ${statName(value.to)}`
    : value ? statName(String(value)) : "原属性"
  for (const { group, field, key, a, b } of props.comparison.changes) {
    if (field === "source") result.add(b === "driveDisc" ? "自定义面板 → 驱动盘配装" : "驱动盘配装 → 自定义面板")
    else if (field === "members") result.add(memberList(a) + " → " + memberList(b))
    else if (field === "slots" && !cross) {
      const left = setName((a as any)?.setId), right = setName((b as any)?.setId)
      result.add(key + " 号位 " + (left === right ? "更换同套驱动盘" : left + " → " + right))
    }
    else if (field === "rollChanges" && key) result.add(statName(key) + " " + signed(Number(a ?? 0)) + " → " + signed(Number(b ?? 0)) + " 条")
    else if (field === "mainStatChanges") {
      if (!a && b) result.add(`${key} 号位 ${mainLabel(b)}`)
      else result.add(`${key} 号位 ${a ? `（${mainLabel(a)}）` : "原属性"} → ${b ? `（${mainLabel(b)}）` : "原属性"}`)
    }
    else if (group === "level") result.add("角色练度变化")
    else if (field.startsWith("wEngine")) result.add("音擎变化")
    else if (field === "panel" && !cross) result.add("手填面板调整")
    else if (group === "team" && field === "engines") result.add("队友音擎调整")
    else if (group === "team" && field === "setIds") result.add("队友套装调整")
    else if (group === "team" && field === "effects") result.add("队友增益调整")
    else if (field === "effects") result.add(group === "equipment" ? "装备效果调整" : "增益调整")
    else if (field === "fourPieceSetId" || field === "twoPieceSetId") {
      if (!cross) result.add((field === "fourPieceSetId" ? "四件套 " : "两件套 ") + setName(a) + " → " + setName(b))
    } else if (group === "rotation") result.add("出招条件变化")
    else if (group === "target") result.add("目标变化")
    else if (group === "scoreParameters") result.add("评分参数变化")
  }
  return [...result]
})

const rows = computed(() => props.comparison.rows.filter(row => !props.changedOnly || row.delta !== 0))
function panelNumber(value: number, percent: boolean) {
  return formatNumber(value, 3) + (percent ? "%" : "")
}

function inspect(side: "a" | "b", index: number) {
  const snapshot = props[side]
  if (snapshot.status !== "ready") return
  const event = snapshot.result.damage.events[index]
  if (!event) return
  detail.value = { title: "方案 " + side.toUpperCase() + " · 伤害白盒",
    damage: { ...snapshot.result.damage, events: [event], selectedEventId: event.id,
      finalDamage: event.finalDamage, totalFinalDamage: event.finalDamage } }
}
</script>

<template>
  <div v-if="!comparison.total">{{ scope }}</div>
  <template v-else>
    <section v-if="!events" class="feedback">
      <h3>局外面板变化</h3>
      <template v-if="comparison.panelChanges.length">
        <div class="panel-line head"><span>属性</span><span>A</span><span>B</span><span>差值</span></div>
        <div v-for="item in comparison.panelChanges" :key="item.stat" class="panel-line">
          <span>{{ statLabel(item.stat, catalog.meta) }}</span>
          <span>{{ panelNumber(item.a, item.percentagePoints) }}</span>
          <span>{{ panelNumber(item.b, item.percentagePoints) }}</span>
          <b :class="{ negative: item.delta < 0 }">{{ signed(item.delta) }}{{ item.percentagePoints ? "%" : "" }}</b>
        </div>
      </template>
      <small v-else>局外属性未变化</small>
      <div v-if="changes.length" class="changes" data-testid="scenario-changes">
        <b>{{ scope }}</b>
        <span v-for="change in changes" :key="change">{{ change }}</span>
      </div>
    </section>
    <section v-else-if="comparison.rows.length" class="events">
      <div class="events-head">
        <h3>技能与事件明细 · {{ rows.length }}</h3>
        <label><input type="checkbox" :checked="changedOnly" data-testid="scenario-only-changes"
          @change="emit('filter', !changedOnly)"> 只看变化</label>
      </div>
      <div v-if="rows.length" class="row head"><span>结算事件</span><span>A</span><span>B</span><span>差值</span><span>相对 A</span></div>
      <small v-else>事件伤害没有变化</small>
      <div v-for="(row, i) in rows" :key="i" class="row" data-testid="scenario-event">
        <span>{{ row.a?.title ?? row.b?.title }}</span>
        <button v-if="row.a" type="button" :aria-label="'查看 A ' + row.a.title" @click="inspect('a',row.a.index)">{{ formatNumber(row.a.value, 2) }}</button><span v-else>—</span>
        <button v-if="row.b" type="button" :aria-label="'查看 B ' + row.b.title" @click="inspect('b',row.b.index)">{{ formatNumber(row.b.value, 2) }}</button><span v-else>—</span>
        <span>{{ row.status === 'matched' ? (row.delta == null ? '—' : signed(row.delta)) : (row.status === 'onlyA' ? '仅 A' : row.status === 'onlyB' ? '仅 B' : '无法对应') }}</span>
        <b>{{ row.relativePct == null ? '—' : signed(row.relativePct) + '%' }}</b>
      </div>
    </section>
    <small v-else>队伍评分仅比较总分。</small>
  </template>
  <NModal v-if="detail" :show="true" preset="card" :title="detail.title" class="calculation-modal"
    style="width:min(840px,calc(100vw - 24px))" @update:show="detail = undefined">
    <div class="calculation-modal-body" data-testid="scenario-whitebox">
      <DamageWhiteBox :damage="detail.damage" :meta="catalog.meta" />
    </div>
  </NModal>
</template>
<style scoped>
.changes { display:flex; flex-wrap:wrap; gap:5px 14px; color:var(--app-text-secondary); font-size:12px; }
.changes b,.row button { color:var(--app-blue-strong); }
.events { border:1px solid var(--app-border); border-radius:9px; padding:10px 12px; }
h3 { margin:0; font-size:14px; }
.feedback { display:grid; align-content:start; gap:7px; min-width:0; font-size:12px; }
.events-head { display:flex; align-items:center; justify-content:space-between; font-size:12px; }
.events-head label { cursor:pointer; display:flex; align-items:center; gap:4px; min-height:32px; }
.panel-line { display:grid; grid-template-columns:1.1fr repeat(3,minmax(0,1fr)); align-items:center; text-align:right; gap:3px; font-variant-numeric:tabular-nums; overflow-wrap:anywhere; }
.panel-line span:first-child { text-align:left; }
.panel-line b { color:var(--app-blue-strong); }
.panel-line b.negative { color:var(--app-red-strong); }
.changes { margin-top:7px; padding-top:10px; border-top:1px solid var(--app-border); }
.row { display:grid; grid-template-columns:minmax(0,2fr) repeat(4, minmax(0,1fr)); align-items:center; gap:6px; text-align:right; font-size:12px; font-variant-numeric:tabular-nums; padding:6px 0; border-bottom:1px solid var(--app-border); overflow-wrap:anywhere; }
.row span:first-child { text-align:left; }
.head { color:var(--app-muted); }
.row button { border:0; padding:4px 0; background:none; text-align:right; font:inherit; cursor:pointer; text-decoration:underline; text-underline-offset:3px; }
@container scenario (max-width:570px) {
  .row { grid-template-columns:repeat(2,minmax(0,1fr)); }
  .row span:first-child { grid-column:1/-1; font-weight:bold; }
  .row > :nth-child(2),.row > :nth-child(4) { text-align:left; }
  .head { display:none; }
  .row > :nth-child(2)::before { content:"A  "; }
  .row > :nth-child(3)::before { content:"B  "; }
  .row > :nth-child(4)::before { content:"差值  "; }
}
</style>
