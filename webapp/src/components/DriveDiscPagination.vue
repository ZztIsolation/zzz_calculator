<script setup lang="ts">
import { computed, ref, watch } from "vue"
import { NButton } from "naive-ui"

const props = defineProps<{ page: number, total: number, pageSize: number, pageSizeOptions?: number[] }>()
const emit = defineEmits<{ "update:page": [page: number], "update:pageSize": [pageSize: number] }>()

const pages = computed(() => Math.max(1, Math.ceil(props.total / props.pageSize)))
const jumpDraft = ref(String(props.page))

watch(() => props.page, nextPage => {
  jumpDraft.value = String(nextPage)
})

function commitJump() {
  const parsed = Number.parseInt(String(jumpDraft.value ?? "").trim(), 10)
  if (!Number.isFinite(parsed)) {
    jumpDraft.value = String(props.page)
    return
  }
  const clamped = Math.min(pages.value, Math.max(1, parsed))
  jumpDraft.value = String(clamped)
  if (clamped !== props.page) {
    emit("update:page", clamped)
  }
}
</script>

<template>
  <nav class="disc-pagination" aria-label="驱动盘分页">
    <span aria-live="polite" class="disc-pagination-meta">
      共 {{ total }} 张 · 第 {{ page }} / {{ pages }} 页 ·
      <label v-if="pageSizeOptions?.length" class="disc-page-size">
        每页
        <select
          :value="pageSize"
          aria-label="每页显示数量"
          @change="emit('update:pageSize', Number(($event.target as HTMLSelectElement).value))"
        >
          <option v-for="option in pageSizeOptions" :key="option" :value="option">{{ option }}</option>
        </select>
        张
      </label>
      <template v-else>每页 {{ pageSize }} 张</template>
    </span>
    <div v-if="pages > 1" class="toolbar disc-pagination-controls">
      <NButton size="small" :disabled="page <= 1" @click="emit('update:page', 1)">首页</NButton>
      <NButton size="small" :disabled="page <= 1" @click="emit('update:page', page - 1)">上一页</NButton>
      <label class="disc-page-jump">
        <span>跳至</span>
        <input
          v-model="jumpDraft"
          type="number"
          inputmode="numeric"
          :min="1"
          :max="pages"
          aria-label="跳转页码"
          @keydown.enter.prevent="commitJump"
          @blur="commitJump"
        >
        <span>页</span>
      </label>
      <NButton size="small" :disabled="page >= pages" @click="emit('update:page', page + 1)">下一页</NButton>
      <NButton size="small" :disabled="page >= pages" @click="emit('update:page', pages)">末页</NButton>
    </div>
  </nav>
</template>

<style scoped>
.disc-pagination { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; padding-block: 10px; }
.disc-pagination-meta { font-size: 13px; color: var(--app-text-secondary); font-variant-numeric: tabular-nums; }
.disc-page-size { display: inline-flex; align-items: center; gap: 4px; }
.disc-page-size select {
  height: 26px;
  padding: 0 4px;
  border: 1px solid var(--app-border-strong, #cbd5e1);
  border-radius: 6px;
  background: var(--app-panel, #fff);
  color: var(--app-text, inherit);
  font: inherit;
}
.disc-page-size select:focus-visible { outline: var(--app-focus-ring, 3px solid rgba(47, 125, 246, 0.35)); outline-offset: 1px; }
.disc-pagination-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.disc-page-jump {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  color: var(--app-muted);
}
.disc-page-jump input {
  width: 52px;
  height: 26px;
  padding: 0 6px;
  border: 1px solid var(--app-border-strong, #cbd5e1);
  border-radius: 6px;
  background: var(--app-panel, #fff);
  color: var(--app-text, inherit);
  font: inherit;
  text-align: center;
  font-variant-numeric: tabular-nums;
}
.disc-page-jump input:focus-visible { outline: var(--app-focus-ring, 3px solid rgba(47, 125, 246, 0.35)); outline-offset: 1px; }
</style>
