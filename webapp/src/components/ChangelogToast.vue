<script setup lang="ts">
import { Sparkles, X } from "lucide-vue-next"
import type { ReleaseNoteEntry } from "@/data/releaseNotes"

defineProps<{
  entry: ReleaseNoteEntry | null
}>()

const emit = defineEmits<{
  view: []
  dismiss: []
}>()
</script>

<template>
  <Transition name="changelog-toast">
    <aside
      v-if="entry"
      class="changelog-toast"
      role="status"
      aria-live="polite"
      data-testid="changelog-toast"
    >
      <div class="changelog-toast__head">
        <span class="changelog-toast__kicker">
          <Sparkles class="changelog-toast__icon" :size="14" aria-hidden="true" />
          <span>网站已更新 · {{ entry.date }}</span>
        </span>
        <button
          type="button"
          class="changelog-toast__close"
          aria-label="关闭更新提示"
          data-testid="changelog-toast-close"
          @click="emit('dismiss')"
        >
          <X :size="14" aria-hidden="true" />
        </button>
      </div>
      <div class="changelog-toast__body">
        <strong class="changelog-toast__title">{{ entry.title }}</strong>
        <p class="changelog-toast__summary">{{ entry.summary }}</p>
      </div>
      <div class="changelog-toast__actions">
        <button
          type="button"
          class="changelog-toast__btn changelog-toast__btn--primary"
          data-testid="changelog-toast-view"
          @click="emit('view')"
        >
          查看更新
        </button>
        <button
          type="button"
          class="changelog-toast__btn changelog-toast__btn--secondary"
          data-testid="changelog-toast-dismiss"
          @click="emit('dismiss')"
        >
          知道了
        </button>
      </div>
    </aside>
  </Transition>
</template>

<style scoped>
.changelog-toast {
  position: fixed;
  right: 20px;
  bottom: calc(20px + env(safe-area-inset-bottom, 0px));
  z-index: 40;
  display: flex;
  flex-direction: column;
  gap: 10px;
  width: min(356px, calc(100vw - 24px));
  padding: 14px 16px;
  border: 1px solid var(--app-accent-surface-border);
  border-radius: 14px;
  background: var(--app-overlay-panel);
  box-shadow: var(--app-shadow);
  backdrop-filter: blur(12px);
  color: var(--app-text);
}

.changelog-toast__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.changelog-toast__kicker {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  color: var(--app-blue-strong);
  font-size: 12px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.changelog-toast__icon {
  flex: 0 0 auto;
}

.changelog-toast__close {
  display: inline-grid;
  flex: 0 0 26px;
  place-items: center;
  width: 26px;
  height: 26px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 50%;
  background: transparent;
  color: var(--app-muted);
  cursor: pointer;
}

.changelog-toast__close:hover {
  border-color: var(--app-border);
  background: var(--app-panel-muted);
  color: var(--app-text);
}

.changelog-toast__close:focus-visible,
.changelog-toast__btn:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 2px;
}

.changelog-toast__body {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.changelog-toast__title {
  color: var(--app-text);
  font-size: 14px;
  font-weight: 750;
  line-height: 1.4;
}

.changelog-toast__summary {
  margin: 0;
  color: var(--app-text-secondary);
  font-size: 12.5px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.changelog-toast__actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.changelog-toast__btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 32px;
  padding: 0 14px;
  border-radius: var(--app-radius-sm);
  font-size: 13px;
  font-weight: 650;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease;
}

.changelog-toast__btn--primary {
  border: 1px solid var(--app-cta-ready-border);
  background: var(--app-cta-ready-bg);
  color: var(--app-cta-ready-ink);
}

.changelog-toast__btn--primary:hover {
  background: var(--app-cta-ready-hover);
}

.changelog-toast__btn--secondary {
  border: 1px solid var(--app-border-strong);
  background: var(--app-panel);
  color: var(--app-text-secondary);
}

.changelog-toast__btn--secondary:hover {
  border-color: var(--app-blue-line);
  color: var(--app-text);
}

.changelog-toast-enter-active,
.changelog-toast-leave-active {
  transition: opacity 0.2s ease, transform 0.24s cubic-bezier(0.22, 1, 0.36, 1);
}

.changelog-toast-enter-from,
.changelog-toast-leave-to {
  opacity: 0;
  transform: translateY(12px);
}

@media (max-width: 600px) {
  .changelog-toast {
    left: 12px;
    right: 12px;
    bottom: calc(12px + env(safe-area-inset-bottom, 0px));
    width: auto;
  }

  .changelog-toast__btn {
    flex: 1 1 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .changelog-toast__btn,
  .changelog-toast-enter-active,
  .changelog-toast-leave-active {
    transition: none;
  }
}
</style>
