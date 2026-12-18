<script setup lang="ts">
import { computed } from "vue"
import { statLabel, formatNumber, formatPercent } from "@/utils/format"

const props = withDefaults(defineProps<{
  panel: Record<string, number> | null | undefined
  /** 局内面板；缺失时局内列显示占位符，不做任何增量推导 */
  inCombatPanel?: Record<string, number> | null
  meta?: any
  includeSheerForce?: boolean
  /** 当前角色伤害结算元素（如 fire/ice/ether/physical/electric/wind），用于将末尾增伤行补齐为“本属性+通用增伤” */
  damageElement?: string | null
  importantStats?: string[] | null
  /** 仅展示配置的重要属性（用于工作台“只看重点”筛选） */
  focusImportantOnly?: boolean
}>(), {
  inCombatPanel: undefined,
  includeSheerForce: false,
  damageElement: null,
  importantStats: () => [],
  focusImportantOnly: false,
})

const ELEMENT_DMG_META: Record<string, { key: string, label: string }> = {
  physical: { key: "physicalDmg", label: "物理/通用增伤" },
  fire: { key: "fireDmg", label: "火伤/通用增伤" },
  ice: { key: "iceDmg", label: "冰伤/通用增伤" },
  electric: { key: "electricDmg", label: "电伤/通用增伤" },
  ether: { key: "etherDmg", label: "以太/通用增伤" },
  wind: { key: "windDmg", label: "风伤/通用增伤" },
}

const activeElementDmg = computed(() => {
  const el = String(props.damageElement ?? "").trim()
  return ELEMENT_DMG_META[el] ?? null
})

const percentStats = new Set([
  "critRate",
  "critDmg",
  "lacerationDmg",
  "penRatio",
  "dmgBonus",
  "physicalDmg",
  "fireDmg",
  "iceDmg",
  "electricDmg",
  "etherDmg",
  "windDmg",
])

const baseKeys = [
  "hp",
  "atk",
  "def",
  "critRate",
  "critDmg",
  "impact",
  "anomalyProficiency",
  "anomalyMastery",
  "energyRegen",
  "penFlat",
  "penRatio",
  "dmgBonus",
]

const keys = computed(() => {
  const hasLaceration = Number(props.panel?.lacerationDmg ?? 0) > 0 || Number(props.inCombatPanel?.lacerationDmg ?? 0) > 0
  const domainKeys = hasLaceration
    ? [...baseKeys.slice(0, 5), "lacerationDmg", ...baseKeys.slice(5)]
    : baseKeys
  return props.includeSheerForce
    ? ["hp", "atk", "sheerForce", ...domainKeys.slice(2)]
    : domainKeys
})

const importantStatKeys = computed(() => new Set(
  (Array.isArray(props.importantStats) ? props.importantStats : []).filter(Boolean).map(String),
))

const visibleKeys = computed(() => {
  if (props.focusImportantOnly && importantStatKeys.value.size > 0) {
    const filtered = keys.value.filter(key => importantStatKeys.value.has(key))
    if (filtered.length > 0) return filtered
  }
  return keys.value
})

function rowLabel(key: string): string {
  if (key === "dmgBonus" && activeElementDmg.value) {
    return activeElementDmg.value.label
  }
  return statLabel(key, props.meta)
}

function rawPanelValue(values: Record<string, number>, key: string): number {
  if (key === "dmgBonus" && activeElementDmg.value) {
    return Number(values.dmgBonus ?? 0) + Number(values[activeElementDmg.value.key] ?? 0)
  }
  return Number(values[key] ?? 0)
}

const PANEL_ROUNDING_EPSILON = 1e-9

function ceilPanelDisplayInteger(value: number): number {
  if (!Number.isFinite(value)) return value
  const rounded = value > 0
    ? Math.ceil(value - PANEL_ROUNDING_EPSILON)
    : Math.floor(value + PANEL_ROUNDING_EPSILON)
  return rounded === 0 ? 0 : rounded
}

function floorPanelDisplayInteger(value: number): number {
  if (!Number.isFinite(value)) return value
  const rounded = value >= 0
    ? Math.floor(value + PANEL_ROUNDING_EPSILON)
    : Math.ceil(value - PANEL_ROUNDING_EPSILON)
  return rounded === 0 ? 0 : rounded
}

// 局内展示近似整数：对齐实测样本（20148×1.05=21155.4→21155，20650×1.05=21682.5→21682，18139×1.05=19045.95→19046，
// +144.576→+145，+44.4672→+44）；半值按偶数舍入匹配 21682.5→21682，仅作展示，不推广至结算。
function roundInCombatDisplayInteger(value: number): number {
  if (!Number.isFinite(value)) return value
  const sign = value < 0 ? -1 : 1
  const abs = Math.abs(value)
  const floor = Math.floor(abs)
  const frac = abs - floor
  if (Math.abs(frac - 0.5) <= PANEL_ROUNDING_EPSILON) {
    const even = floor % 2 === 0 ? floor : floor + 1
    return even === 0 ? 0 : sign * even
  }
  const rounded = frac > 0.5 ? floor + 1 : floor
  return rounded === 0 ? 0 : sign * rounded
}

function formatPanelValue(key: string, value: number, scope: "outOfCombat" | "inCombat"): string {
  if (scope === "inCombat") {
    if (key === "hp" || key === "atk" || key === "sheerForce") {
      return formatNumber(roundInCombatDisplayInteger(value), 0)
    }
    if (key === "def" || key === "anomalyMastery") {
      return formatNumber(floorPanelDisplayInteger(value), 0)
    }
  } else {
    if (key === "hp") {
      return formatNumber(ceilPanelDisplayInteger(value), 0)
    }
    if (key === "atk" || key === "def" || key === "anomalyMastery") {
      return formatNumber(floorPanelDisplayInteger(value), 0)
    }
  }
  if (key === "energyRegen") {
    return formatNumber(value, 2)
  }
  if (key === "lacerationDmg") {
    return formatPercent(value)
  }
  return percentStats.has(key) ? formatPercent(value) : formatNumber(value, 1)
}

// 按展示精度比较，避免浮点尾差被当成变化
function cellValue(values: Record<string, number> | null | undefined, key: string, scope: "outOfCombat" | "inCombat"): string {
  if (!values) return "—"
  return formatPanelValue(key, rawPanelValue(values, key), scope)
}

function isInCombatChanged(key: string): boolean {
  if (!props.panel || !props.inCombatPanel) return false
  const outRaw = rawPanelValue(props.panel, key)
  const inRaw = rawPanelValue(props.inCombatPanel, key)
  if (Math.abs(inRaw - outRaw) <= PANEL_ROUNDING_EPSILON) return false
  return cellValue(props.panel, key, "outOfCombat") !== cellValue(props.inCombatPanel, key, "inCombat")
}
const isExtendedFullPanel = computed(() => !props.focusImportantOnly && visibleKeys.value.length > baseKeys.length)
</script>

<template>
  <table class="data-table" :class="{ 'is-extended-rows': isExtendedFullPanel }">
    <thead>
      <tr>
        <th scope="col" class="panel-stat-head panel-stat-head--label">属性</th>
        <th scope="col" class="panel-stat-head">局外</th>
        <th scope="col" class="panel-stat-head">局内</th>
      </tr>
    </thead>
    <tbody>
      <tr v-for="key in visibleKeys" :key="key">
        <th :class="{ 'panel-stat-important': importantStatKeys.has(key) }">{{ rowLabel(key) }}</th>
        <td class="num panel-stat-out">{{ cellValue(panel, key, "outOfCombat") }}</td>
        <td
          class="num panel-stat-in"
          :class="{
            'is-changed': isInCombatChanged(key),
            'is-solo': !panel && Boolean(inCombatPanel),
          }"
        >{{ cellValue(inCombatPanel, key, "inCombat") }}</td>
      </tr>
    </tbody>
  </table>
</template>

<style scoped>
.data-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12.5px;
}

.data-table thead th {
  padding: calc(3px + 0.125 * var(--wb-breath, 0px)) 8px;
  border-bottom: 1px solid var(--app-border);
  background: var(--app-panel-muted);
}

.data-table tbody th,
.data-table tbody td {
  padding: calc(1.5px + 0.055 * var(--wb-breath, 0px)) 8px;
  border-bottom: 1px solid var(--app-border);
  line-height: calc(16px + 0.045 * var(--wb-breath, 0px));
}

/* 13 行（贯穿/锋御）全量面板微收行距，与常规 12 行全量面板齐平，保持矮屏紧凑预算且切角色时白盒顶边 0 跳动 */
.data-table.is-extended-rows tbody th,
.data-table.is-extended-rows tbody td {
  padding-top: calc(1px + 0.045 * var(--wb-breath, 0px));
  padding-bottom: calc(1px + 0.045 * var(--wb-breath, 0px));
  line-height: calc(15.5px + 0.04 * var(--wb-breath, 0px));
}

@media (min-height: 860px) {
  .data-table {
    font-size: 13.5px;
  }

  .panel-stat-head {
    font-size: 12px;
  }
}

.data-table tbody tr:last-child th,
.data-table tbody tr:last-child td {
  border-bottom: 0;
}

.data-table tbody tr:hover th,
.data-table tbody tr:hover td {
  background: var(--app-panel-muted);
}

.data-table tbody th {
  color: var(--app-text-secondary);
  font-weight: 500;
  text-align: left;
}

.data-table tbody th.panel-stat-important {
  color: var(--app-highlight);
  font-weight: 700;
}

.panel-stat-head {
  color: var(--app-muted);
  font-size: 11.5px;
  font-weight: 600;
  text-align: right;
}

.panel-stat-head--label {
  text-align: left;
}

.panel-stat-out,
.panel-stat-in {
  font-family: var(--app-font-num);
  text-align: right;
}

.panel-stat-out {
  color: var(--app-text-secondary);
}

.panel-stat-in {
  color: var(--app-text-secondary);
  font-weight: 500;
}

.panel-stat-in.is-solo {
  color: var(--app-text);
  font-weight: 600;
}

.panel-stat-in.is-changed {
  color: var(--app-text);
  font-weight: 750;
}
</style>
