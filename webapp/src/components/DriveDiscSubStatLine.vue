<script setup lang="ts">
import { computed } from "vue"
import { driveDiscAdditionalRollText } from "@/utils/driveDiscSubstats"
import { formatStoredStatValue, statLabel } from "@/utils/format"

const props = defineProps<{ disc: any, meta?: any, emptyText?: string, emphasizeRolls?: boolean }>()
const rows = computed(() => (props.disc?.subStats ?? []).map((stat: any) => ({
  label: statLabel(stat.stat, props.meta),
  rolls: driveDiscAdditionalRollText(stat.stat, stat.value, props.meta, props.disc.rarity),
  value: formatStoredStatValue(stat.stat, stat.value, stat.mode),
})))
</script>

<template>
  <span v-if="rows.length">
    <template v-for="(row, index) in rows" :key="index">
      {{ index ? " / " : "" }}{{ row.label }}
      <b v-if="emphasizeRolls && row.rolls" class="disc-roll-count">{{ row.rolls }}</b><template v-else>{{ row.rolls }}</template>{{ " " + row.value }}
    </template>
  </span>
  <span v-else>{{ emptyText }}</span>
</template>

<style scoped>
.disc-roll-count {
  color: var(--app-text);
  font-weight: 800;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
</style>
