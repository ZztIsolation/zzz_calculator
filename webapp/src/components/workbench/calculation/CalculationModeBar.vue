<script setup lang="ts">
export interface CalculationModeOption {
  label: string
  detail: string
  value: string
  disabled?: boolean
}

const props = defineProps<{
  modelValue: string
  options: CalculationModeOption[]
}>()

const emit = defineEmits<{
  select: [mode: string]
}>()

function handleModeTabKeydown(event: KeyboardEvent, currentIndex: number) {
  const enabledIndices = props.options
    .map((item, idx) => (item.disabled ? -1 : idx))
    .filter(idx => idx >= 0)
  if (!enabledIndices.length) return
  let nextIndex = -1
  if (event.key === "ArrowRight" || event.key === "ArrowDown") {
    const pos = enabledIndices.indexOf(currentIndex)
    nextIndex = enabledIndices[(pos + 1) % enabledIndices.length]
  } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
    const pos = enabledIndices.indexOf(currentIndex)
    nextIndex = enabledIndices[(pos - 1 + enabledIndices.length) % enabledIndices.length]
  } else if (event.key === "Home") {
    nextIndex = enabledIndices[0]
  } else if (event.key === "End") {
    nextIndex = enabledIndices[enabledIndices.length - 1]
  }
  if (nextIndex < 0) return
  event.preventDefault()
  const targetOption = props.options[nextIndex]
  if (!targetOption) return
  emit("select", targetOption.value)
  const tabEl = document.querySelector(`[data-testid="calc-mode-${targetOption.value}"]`) as HTMLButtonElement | null
  tabEl?.focus()
}
</script>

<template>
  <div class="calc-mode-bar" role="tablist" aria-label="计算目标" data-testid="calc-mode-bar">
    <span class="calc-mode-bar-label" title="当前配装的伤害计算与驱动盘优化共用此目标">计算目标</span>
    <div class="calc-mode-tabs">
      <button
        v-for="(opt, idx) in options"
        :key="opt.value"
        type="button"
        role="tab"
        class="calc-mode-tab"
        :class="{ 'is-active': modelValue === opt.value, 'is-disabled': opt.disabled }"
        :aria-selected="modelValue === opt.value"
        :tabindex="modelValue === opt.value ? 0 : -1"
        :disabled="opt.disabled"
        :title="opt.disabled ? '该角色暂未配置默认方案' : `${opt.label}：${opt.detail}`"
        :data-testid="`calc-mode-${opt.value}`"
        @click="!opt.disabled && emit('select', opt.value)"
        @keydown="handleModeTabKeydown($event, idx)"
      >
        <span class="calc-mode-tab-head">
          <strong class="calc-mode-tab-title">{{ opt.label }}</strong>
          <span class="calc-mode-radio" :class="{ 'is-checked': modelValue === opt.value }" aria-hidden="true">
            <span class="calc-mode-radio-dot" />
          </span>
        </span>
        <span class="calc-mode-tab-sub">{{ opt.detail }}</span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.calc-mode-bar {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-shrink: 0;
  padding: 0 0 0 13px;
}

.calc-mode-bar-label {
  flex: 0 0 58px;
  font-size: 12px;
  font-weight: 800;
  color: var(--app-muted);
  white-space: nowrap;
}

.calc-mode-tabs {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
  flex: 1 1 auto;
  min-width: 0;
}

.calc-mode-tab {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  justify-content: center;
  gap: 2px;
  min-width: 0;
  min-height: 46px;
  padding: 6px 11px;
  border: 1px solid var(--app-radio-card-border);
  border-radius: 10px;
  background: var(--app-radio-card-bg);
  box-shadow: var(--app-radio-card-shadow);
  color: var(--app-text);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease, box-shadow 0.14s ease, transform 0.12s ease;
}

.calc-mode-tab:hover:not(:disabled):not(.is-active) {
  border-color: var(--app-radio-card-hover-border);
  background: var(--app-radio-card-hover-bg);
  box-shadow: var(--app-radio-card-hover-shadow);
  color: var(--app-text);
}

.calc-mode-tab:hover:not(:disabled):not(.is-active) .calc-mode-radio {
  border-color: var(--app-radio-card-radio-hover-border);
}

.calc-mode-tab:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 2px;
}

.calc-mode-tab.is-active {
  background: var(--app-radio-card-active-bg);
  border-color: var(--app-blue);
  box-shadow: var(--app-radio-card-active-shadow);
  color: var(--app-text);
}

.calc-mode-tab.is-active .calc-mode-tab-title {
  color: var(--app-blue-strong);
}

.calc-mode-tab.is-active .calc-mode-tab-sub {
  color: var(--app-text-secondary);
}

.calc-mode-tab.is-disabled {
  opacity: 0.46;
  border-style: dashed;
  box-shadow: none;
  cursor: not-allowed;
}

.calc-mode-tab-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  min-width: 0;
}

.calc-mode-radio {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 16px;
  width: 16px;
  height: 16px;
  border-radius: 999px;
  border: 2px solid var(--app-radio-card-radio-border);
  background: transparent;
  transition: border-color 0.14s ease, background-color 0.14s ease;
}

.calc-mode-radio-dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: var(--app-accent-on);
  opacity: 0;
  transform: scale(0.5);
  transition: opacity 0.14s ease, transform 0.14s ease;
}

.calc-mode-radio.is-checked {
  border-color: var(--app-blue);
  background: var(--app-blue);
}

.calc-mode-radio.is-checked .calc-mode-radio-dot {
  opacity: 1;
  transform: scale(1);
}

.calc-mode-tab-title {
  min-width: 0;
  font-size: 13px;
  font-weight: 750;
  line-height: 1.25;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.calc-mode-tab-sub {
  width: 100%;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11.5px;
  line-height: 1.25;
  color: var(--app-muted);
}

@container ui-layout (max-width: 820px) {
  .calc-mode-bar {
    flex-direction: column;
    align-items: stretch;
    gap: 6px;
    padding: 0;
  }

  .calc-mode-bar-label {
    flex: none;
  }

  .calc-mode-tabs {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }

  .calc-mode-tab {
    min-height: 48px;
    padding: 7px 10px;
  }
}
</style>
