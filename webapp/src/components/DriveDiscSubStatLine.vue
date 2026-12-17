<script setup lang="ts">
import { computed } from "vue"
import { driveDiscAdditionalRollText } from "@/utils/driveDiscSubstats"
import { formatStoredStatValue, statLabel } from "@/utils/format"

const props = withDefaults(defineProps<{
  disc: any
  meta?: any
  emptyText?: string
  emphasizeRolls?: boolean
  layout?: "inline" | "grid"
}>(), {
  meta: undefined,
  emptyText: "",
  emphasizeRolls: false,
  layout: "inline",
})

const rows = computed(() => (props.disc?.subStats ?? []).map((stat: any) => ({
  label: statLabel(stat.stat, props.meta),
  rolls: driveDiscAdditionalRollText(stat.stat, stat.value, props.meta, props.disc.rarity),
  value: formatStoredStatValue(stat.stat, stat.value, stat.mode),
})))
</script>

<template>
  <div v-if="rows.length && layout === 'grid'" class="disc-substat-grid">
    <span v-for="(row, index) in rows" :key="index" class="disc-substat-cell">
      <span class="disc-substat-label">{{ row.label }}</span>
      <span class="disc-substat-figures">
        <b v-if="emphasizeRolls && row.rolls" class="disc-roll-count">{{ row.rolls }}</b>
        <span v-else-if="row.rolls" class="disc-roll-count-plain">{{ row.rolls }}</span>
        <span class="disc-substat-value">{{ row.value }}</span>
      </span>
    </span>
  </div>
  <span v-else-if="rows.length">
    <template v-for="(row, index) in rows" :key="index">
      {{ index ? " / " : "" }}{{ row.label }}
      <b v-if="emphasizeRolls && row.rolls" class="disc-roll-count">{{ row.rolls }}</b><template v-else>{{ row.rolls }}</template>{{ " " + row.value }}
    </template>
  </span>
  <span v-else>{{ emptyText }}</span>
</template>

<style scoped>
.disc-substat-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(126px, 1fr));
  gap: 4px 16px;
  min-width: 0;
  color: var(--app-text);
  font-size: 13px;
  line-height: 1.45;
}

.disc-substat-cell {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
  white-space: nowrap;
}

.disc-substat-label {
  color: var(--app-text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
}

.disc-substat-figures {
  display: inline-flex;
  align-items: baseline;
  gap: 5px;
  flex: 0 0 auto;
  font-variant-numeric: tabular-nums;
}

.disc-substat-value {
  color: var(--app-text);
  font-weight: 550;
}

.disc-roll-count {
  color: var(--app-text);
  font-weight: 800;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.disc-roll-count-plain {
  color: var(--app-muted);
  font-variant-numeric: tabular-nums;
}

@media (max-width: 520px) {
  .disc-substat-grid {
    grid-template-columns: minmax(0, 1fr);
    gap: 3px;
  }
}
</style>
