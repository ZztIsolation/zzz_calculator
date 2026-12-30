<script setup lang="ts">
import { computed } from "vue"
import { sourceMeta, type Source } from "@/utils/whiteBoxDisplay"

const props = defineProps<{ source: Source, compact?: boolean }>()
const meta = computed(() => sourceMeta(props.source, props.compact))
const tone = computed(() => {
  const category = props.source.category ?? ""
  if (["agent", "base"].includes(category)) return "agent"
  if (["wEngine", "wEngineTeam"].includes(category)) return "engine"
  if (["driveDisc", "driveDiscSet", "driveDiscSetTeam"].includes(category)) return "disc"
  if (["teammate", "field", "boss"].includes(category)) return "team"
  return "neutral"
})
</script>

<template>
  <div class="whitebox-source-item" :class="{ 'is-compact': compact, 'has-category': source.categoryLabel }">
    <span v-if="source.categoryLabel" class="whitebox-source-badge" :data-tone="tone">{{ source.categoryLabel }}</span>
    <span class="whitebox-source-label">
      <span class="whitebox-source-name" :title="source.label">{{ source.label }}</span>
      <small v-if="compact && meta">{{ meta }}</small>
    </span>
    <b class="num">{{ source.displayValue }}</b>
    <small v-if="!compact && meta">{{ meta }}</small>
  </div>
</template>

<style scoped>
.whitebox-source-item {
  display: grid;
  grid-template-columns: minmax(0, 1fr) fit-content(53%);
  align-items: baseline;
  gap: 2px 9px;
  padding: 6px 0;
  border-top: 1px solid var(--app-border);
  color: var(--app-text);
  font-size: 12.5px;
  line-height: 19px;
  overflow-wrap: anywhere;
}

.whitebox-source-item.has-category {
  grid-template-columns: 68px minmax(0, 1fr) fit-content(44%);
}

.whitebox-source-badge {
  text-align: center;
  white-space: nowrap;
  border-radius: 4px;
  font-size: 11.5px;
  font-weight: 650;
  color: var(--app-muted);
  background: var(--wb-source-neutral-bg);
}

[data-tone="neutral"] { box-shadow: inset 0 0 0 1px var(--app-border-strong); }

[data-tone="agent"] {
  color: var(--wb-source-agent);
  background: var(--wb-source-agent-bg);
}

[data-tone="engine"] {
  color: var(--app-amber-strong);
  background: var(--app-amber-soft);
}

[data-tone="disc"] {
  color: var(--app-green-strong);
  background: var(--app-green-soft);
}

[data-tone="team"] {
  color: var(--wb-source-team);
  background: var(--wb-source-team-bg);
}

.whitebox-source-name { font-weight: 500; }
.whitebox-source-item b { text-align: right; font-size: 13px; }
.whitebox-source-item small { font-size: 11.5px; color: var(--app-muted); }
.whitebox-source-item > small { grid-column: 1 / -1; }
.whitebox-source-item.has-category > small { grid-column-start: 2; }

.is-compact { padding: 5px 0; }
.is-compact .whitebox-source-label {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0 6px;
  min-width: 0;
}
.is-compact .whitebox-source-name {
  flex: 0 1 auto;
  min-width: min(6em, 100%);
  max-width: 100%;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.is-compact small { max-width: 100%; }

@container source-group (max-width: 300px) {
  .whitebox-source-item {
    grid-template-columns: minmax(0, 1fr);
    gap: 2px 6px;
  }
  .whitebox-source-item.has-category {
    grid-template-columns: 68px minmax(0, 1fr);
  }

  .whitebox-source-item b,
  .whitebox-source-item.has-category > small { grid-column: 1 / -1; }
}
</style>
