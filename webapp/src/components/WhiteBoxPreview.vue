<script setup lang="ts">
import { computed, onMounted, onUpdated, ref, watch } from "vue"
import { planSourcePreview, type SourceGroup } from "@/utils/whiteBoxDisplay"
import WhiteBoxSourceItem from "@/components/WhiteBoxSourceItem.vue"

const props = defineProps<{
  formula: string
  groups: SourceGroup[]
  children: { label: string, value: string }[]
  height: number
}>()

// 30px 一行。先按单行排版，再为实际换行的公式、组备注、长数值让出整行。
const content = ref<HTMLElement | null>(null)
const capacity = ref(0)
watch(() => [props.formula, props.groups, props.children, props.height], () => {
  capacity.value = Math.max(1, Math.floor((props.height - (props.formula ? 100 : 64)) / 30))
}, { immediate: true })
const preview = computed(() => planSourcePreview(props.groups, props.children.length, capacity.value))

function fitPreview() {
  const el = content.value
  if (!el || !el.clientHeight || capacity.value === 0 || !preview.value.rowCount) return
  const overflow = el.scrollHeight - el.clientHeight
  if (overflow <= 0) return
  // 直接从已渲染行数缩减，跳过有空余预算却不会少渲染任何内容的档位。
  // 连一行都放不下时，只保留未显示的组数和条数。
  capacity.value = Math.max(0, preview.value.rowCount - Math.ceil(overflow / 30))
}

onMounted(fitPreview)
onUpdated(fitPreview)
</script>

<template>
  <div ref="content" class="whitebox-preview">
    <div v-if="formula && capacity" class="whitebox-preview-formula" :title="formula">{{ formula }}</div>
    <div v-if="children.length || groups.length" class="whitebox-preview-body">
      <div v-for="(child, index) in children.slice(0, preview.children)" :key="index" class="whitebox-preview-row">
        <span>{{ child.label }}</span>
        <b class="num">{{ child.value }}</b>
      </div>
      <section v-for="(group, index) in preview.groups" :key="index" class="whitebox-preview-group">
        <header v-if="group.hasHeader" class="whitebox-preview-row">
          <strong v-if="group.label?.trim() || group.count > group.items.length">
            {{ group.label?.trim() }}<small v-if="group.count > group.items.length">{{ group.label?.trim() ? " · " : "" }}{{ group.count }} 项</small>
          </strong>
          <span v-if="group.note" class="whitebox-preview-note">{{ group.note }}</span>
          <strong v-if="group.totalDisplayValue" class="num">合计 {{ group.totalDisplayValue }}</strong>
          <strong v-else-if="group.childValue" class="num">{{ group.childValue }}</strong>
        </header>
        <WhiteBoxSourceItem v-for="(source, i) in group.items" :key="i" :source="source" compact />
      </section>
      <div v-if="preview.summary" class="whitebox-preview-summary">{{ preview.summary }}</div>
    </div>
  </div>
</template>

<style scoped>
.whitebox-preview {
  min-height: 0;
  overflow: hidden;
  overflow-wrap: anywhere;
  font-size: 12.5px;
  line-height: 19px;
}

.whitebox-preview-formula {
  margin: 0 14px 9px;
  padding: 5px 9px;
  background: var(--wb-formula-bg);
  color: var(--app-text-secondary);
  border-radius: 7px;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
}

.whitebox-preview-body {
  padding: 4px 14px 9px;
  border-top: 1px solid var(--app-border);
}

.whitebox-preview-row {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  min-height: 30px;
  padding: 5px 0;
  gap: 0 8px;
  font-size: 13px;
}

.whitebox-preview-group { container: source-group / inline-size; }

.whitebox-preview-group + .whitebox-preview-group,
.whitebox-preview-summary:not(:first-child) {
  border-top: 1px solid var(--app-border-strong);
}

.whitebox-preview-row .num { margin-left: auto; }
.whitebox-preview-row small { font-size: 11.5px; color: var(--app-muted); }
.whitebox-preview-note { color: var(--app-amber-strong); font-size: 11.5px; }
.whitebox-preview-summary { padding: 6px 0 3px; color: var(--app-muted); font-size: 12px; }
</style>
