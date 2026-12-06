<script setup lang="ts">
import { NButton } from "naive-ui"
import { Disc3 } from "lucide-vue-next"

defineProps<{ hasSlotDiscs: boolean, inventoryInNewTab?: boolean }>()
defineEmits<{ clearFilters: [] }>()
</script>

<template>
  <div class="empty-state picker-empty">
    <Disc3 :size="32" aria-hidden="true" />
    <strong role="status">{{ hasSlotDiscs ? "没有符合条件的驱动盘" : "仓库中暂无该号位的驱动盘" }}</strong>
    <NButton v-if="hasSlotDiscs" size="small" @click="$emit('clearFilters')">清除筛选</NButton>
    <RouterLink v-else to="/discs" :target="inventoryInNewTab ? '_blank' : undefined" :rel="inventoryInNewTab ? 'noopener' : undefined">
      前往驱动盘仓库{{ inventoryInNewTab ? "（新标签页）" : "" }}
    </RouterLink>
  </div>
</template>

<style scoped>
.picker-empty {
  min-height: 0;
  align-content: center;
  gap: 8px;
  padding: 16px;
  text-align: center;
}

.picker-empty strong { color: var(--app-text); }
.picker-empty a { color: var(--app-blue); }
</style>
