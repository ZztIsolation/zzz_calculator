<script setup lang="ts">
import { computed } from "vue"
import { statLabel, formatNumber, formatPercent } from "@/utils/format"

const props = withDefaults(defineProps<{
  panel: Record<string, number> | null | undefined
  /** 局内面板；缺失时局内列显示占位符，不做任何增量推导 */
  inCombatPanel?: Record<string, number> | null
  meta?: any
  includeSheerForce?: boolean
  importantStats?: string[] | null
  /** 仅展示配置的重要属性（用于工作台“只看重点”筛选） */
  focusImportantOnly?: boolean
}>(), {
  inCombatPanel: undefined,
  includeSheerForce: false,
  importantStats: () => [],
  focusImportantOnly: false,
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
  "energyRegen",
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

function formatPanelValue(key: string, value: number): string {
  if (key === "anomalyMastery") {
    return formatNumber(Math.trunc(value), 0)
  }
  if (key === "lacerationDmg") {
    return formatPercent(value)
  }
  return percentStats.has(key) ? formatPercent(value) : formatNumber(value, key === "atk" ? 0 : 1)
}

// 按展示精度比较，避免浮点尾差被当成增益
function cellValue(values: Record<string, number> | null | undefined, key: string): string {
  if (!values) return "—"
  return formatPanelValue(key, values[key] ?? 0)
}
</script>

<template>
  <table class="data-table">
    <thead>
      <tr>
        <th scope="col" class="panel-stat-head panel-stat-head--label">属性</th>
        <th scope="col" class="panel-stat-head">局外</th>
        <th scope="col" class="panel-stat-head">局内</th>
      </tr>
    </thead>
    <tbody>
      <tr v-for="key in visibleKeys" :key="key">
        <th :class="{ 'panel-stat-important': importantStatKeys.has(key) }">{{ statLabel(key, meta) }}</th>
        <td class="num panel-stat-out">{{ cellValue(panel, key) }}</td>
        <td class="num panel-stat-in">{{ cellValue(inCombatPanel, key) }}</td>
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
  padding: calc(1.5px + 0.09375 * var(--wb-breath, 0px)) 8px;
  border-bottom: 1px solid var(--app-border);
  line-height: calc(16px + 0.0625 * var(--wb-breath, 0px));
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
  color: var(--app-text);
  font-weight: 700;
}
</style>
