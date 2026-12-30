<script setup lang="ts">
import { NButton, NModal } from "naive-ui"
import { ExternalLink } from "lucide-vue-next"
import { GITHUB_CHANGELOG_URL, type ReleaseNoteEntry, type ReleaseNoteItemKind } from "@/data/releaseNotes"

defineProps<{
  show: boolean
  entries: readonly ReleaseNoteEntry[]
  unreadIds: ReadonlySet<string>
}>()

const emit = defineEmits<{
  "update:show": [value: boolean]
}>()

const KIND_LABELS: Record<ReleaseNoteItemKind, string> = {
  added: "新增",
  improved: "优化",
  fixed: "修复",
  notice: "注意",
}

function close() {
  emit("update:show", false)
}
</script>

<template>
  <NModal
    :show="show"
    preset="card"
    title="更新日志"
    class="calculation-modal changelog-modal"
    style="width: min(640px, calc(100vw - 24px))"
    @update:show="emit('update:show', $event)"
  >
    <div
      class="calculation-modal-body changelog-modal__body"
      data-layout-surface="changelog-modal"
      data-testid="changelog-modal"
    >
      <p class="changelog-modal__intro">
        展示面向玩家的已发布更新，更早记录可在 GitHub 查阅。
      </p>
      <ol class="changelog-list">
        <li
          v-for="entry in entries"
          :key="entry.id"
          class="changelog-entry"
          :class="{ 'is-unread': unreadIds.has(entry.id) }"
          :data-testid="`changelog-entry-${entry.id}`"
        >
          <div class="changelog-entry__head">
            <span class="changelog-entry__date num">{{ entry.date }}</span>
            <span v-if="unreadIds.has(entry.id)" class="changelog-entry__new" data-testid="changelog-entry-new">新</span>
          </div>
          <h3 class="changelog-entry__title">{{ entry.title }}</h3>
          <ul class="changelog-entry__items">
            <li
              v-for="(item, index) in entry.items"
              :key="`${entry.id}-${index}`"
              class="changelog-item"
            >
              <span class="changelog-item__tag" :class="`is-${item.kind}`">{{ KIND_LABELS[item.kind] }}</span>
              <span class="changelog-item__text">{{ item.text }}</span>
            </li>
          </ul>
        </li>
      </ol>
    </div>

    <template #footer>
      <div class="calculation-modal-footer changelog-modal__footer">
        <a
          class="changelog-modal__external"
          :href="GITHUB_CHANGELOG_URL"
          target="_blank"
          rel="noopener noreferrer"
          data-testid="changelog-github-link"
        >
          <span>GitHub 完整记录</span>
          <ExternalLink :size="14" aria-hidden="true" />
        </a>
        <NButton data-testid="changelog-modal-close" @click="close">关闭</NButton>
      </div>
    </template>
  </NModal>
</template>

<style scoped>
.changelog-modal__body {
  padding-right: 4px;
}

.changelog-modal__intro {
  margin: 0 0 12px;
  color: var(--app-muted);
  font-size: 13px;
  line-height: 1.5;
}

.changelog-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.changelog-entry {
  min-width: 0;
  padding: 14px 16px;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius);
  background: var(--app-panel-muted);
}

.changelog-entry.is-unread {
  border-color: var(--app-accent-surface-border);
  background: var(--app-accent-surface);
}

.changelog-entry__head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
}

.changelog-entry__date {
  color: var(--app-muted);
  font-size: 12.5px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.changelog-entry__new {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 18px;
  padding: 0 6px;
  border-radius: 999px;
  background: var(--app-accent);
  color: var(--app-accent-on);
  font-size: 11px;
  font-weight: 700;
  line-height: 1;
}

.changelog-entry__title {
  margin: 0 0 10px;
  color: var(--app-text);
  font-size: 15px;
  font-weight: 750;
  line-height: 1.4;
}

.changelog-entry__items {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.changelog-item {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: start;
  gap: 8px;
}

.changelog-item__tag {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 36px;
  height: 20px;
  margin-top: 1px;
  padding: 0 6px;
  border-radius: 6px;
  font-size: 11.5px;
  font-weight: 700;
  line-height: 1;
  white-space: nowrap;
}

.changelog-item__tag.is-added {
  border: 1px solid var(--app-blue-line);
  background: var(--app-blue-soft);
  color: var(--app-blue-strong);
}

.changelog-item__tag.is-improved {
  border: 1px solid color-mix(in srgb, var(--app-green) 42%, transparent);
  background: var(--app-green-soft);
  color: var(--app-green-strong);
}

.changelog-item__tag.is-fixed {
  border: 1px solid var(--app-border-strong);
  background: var(--app-panel);
  color: var(--app-text-secondary);
}

.changelog-item__tag.is-notice {
  border: 1px solid var(--app-amber-line);
  background: var(--app-amber-soft);
  color: var(--app-amber-strong);
}

.changelog-item__text {
  min-width: 0;
  color: var(--app-text-secondary);
  font-size: 13.5px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}

.changelog-modal__footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.changelog-modal__external {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--app-blue-strong);
  font-size: 13px;
  font-weight: 600;
  text-decoration: none;
}

.changelog-modal__external:hover {
  text-decoration: underline;
  text-underline-offset: 3px;
}

.changelog-modal__external:focus-visible {
  border-radius: 4px;
  outline: var(--app-focus-ring);
  outline-offset: 2px;
}
</style>
