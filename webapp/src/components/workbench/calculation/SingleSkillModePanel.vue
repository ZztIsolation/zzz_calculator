<script setup lang="ts">
import { NInputNumber, NSelect, NSwitch, NTag } from "naive-ui"
import SkillCatalogPanel, { type SkillCatalogPickPayload } from "@/components/SkillCatalogPanel.vue"
import { damageEventKindLabel } from "@/utils/format"
import {
  critOptionsForEvent,
  eventStunValue,
} from "./calculationConfigHelpers"

defineProps<{
  event: any
  skillCatalog: any
  skillLevels: Record<string, any>
  cinemaLevel?: number | null
  title: string
  multiplierText: string
  countLimits: { min: number, max: number | null, step: number }
}>()

const emit = defineEmits<{
  "update-count": [value: unknown]
  "update-event": [patch: Record<string, any>]
  "pick-skill": [payload: SkillCatalogPickPayload]
}>()
</script>

<template>
  <div class="panel-header calc-editor-head calc-single-skill-head" data-layout-surface="calculation-fields">
    <div class="calc-single-skill-title-wrap">
      <h3 class="panel-title">{{ title }}</h3>
      <NTag round size="small">{{ damageEventKindLabel(event) }}</NTag>
    </div>
    <div class="calc-single-skill-inline-controls">
      <div class="calc-single-inline-field" data-layout-field>
        <span>次数</span>
        <NInputNumber
          size="small"
          :value="event?.count ?? 1"
          :min="countLimits.min"
          :max="countLimits.max ?? undefined"
          :step="countLimits.step"
          aria-label="事件次数"
          @update:value="emit('update-count', $event)"
        />
      </div>
      <div class="calc-single-inline-field" data-layout-field="event-stunned">
        <span>失衡</span>
        <NSwitch
          :value="eventStunValue(event)"
          data-testid="event-stunned-switch"
          aria-label="是否失衡"
          @update:value="emit('update-event', { stunned: Boolean($event) })"
        >
          <template #checked>是</template>
          <template #unchecked>否</template>
        </NSwitch>
      </div>
      <div class="calc-single-inline-field" data-layout-field>
        <span>暴击</span>
        <NSelect
          size="small"
          :value="event?.critMode ?? 'expected'"
          :options="critOptionsForEvent(event)"
          aria-label="暴击模式"
          @update:value="emit('update-event', { critMode: $event })"
        />
      </div>
      <div class="calc-single-inline-field calc-single-inline-mult" data-layout-field="event-multiplier">
        <span>当前倍率</span>
        <strong class="calculation-readonly-value calculation-current-multiplier">{{ multiplierText }}</strong>
      </div>
    </div>
  </div>
  <div class="calc-single-skill-catalog-body">
    <SkillCatalogPanel
      :skill-catalog="skillCatalog"
      :skill-levels="skillLevels"
      :cinema-level="cinemaLevel"
      mode="select"
      layout="grid"
      :active-skill-ref="event?.skillRef"
      @pick="emit('pick-skill', $event)"
    />
  </div>
</template>

<style scoped>
.calc-editor-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 14px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--app-border);
  background: var(--app-panel);
  flex-shrink: 0;
}

.calc-single-skill-title-wrap {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex: 1 1 220px;
}

.calc-single-skill-title-wrap .panel-title {
  flex: 0 1 auto;
  min-width: 0;
  margin: 0;
  font-size: 15px;
  font-weight: 800;
  overflow-wrap: anywhere;
}

.calc-single-skill-inline-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 14px;
  flex: 0 1 auto;
}

.calc-single-inline-field {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 700;
  color: var(--app-muted);
}

.calc-single-inline-field :deep(.n-input-number) {
  width: 96px;
}

.calc-single-inline-field :deep(.n-select) {
  width: 118px;
}

.calculation-readonly-value {
  display: flex;
  align-items: center;
  min-width: 0;
  min-height: 28px;
  color: var(--app-blue-strong);
  font-size: 14px;
  font-weight: 750;
  line-height: 1.45;
  overflow-wrap: anywhere;
}

.calc-single-skill-catalog-body {
  display: flex;
  flex-direction: column;
  flex: 1 1 0;
  min-height: 0;
  padding: 10px 14px 12px;
  overflow: hidden;
}

@media (max-width: 860px), (max-height: 620px) {
  .calc-single-skill-catalog-body {
    flex: 0 0 auto;
    overflow: visible;
  }

  .calc-single-skill-catalog-body :deep(.skill-catalog),
  .calc-single-skill-catalog-body :deep(.skill-catalog-scroll) {
    flex: 0 0 auto;
    height: auto;
    min-height: auto;
    overflow: visible;
  }

  .calc-single-skill-catalog-body :deep(.skill-catalog-scrollbar) {
    display: block;
    flex: none;
    height: auto;
    overflow: visible;
  }

  .calc-single-skill-catalog-body :deep(.skill-catalog-scrollbar > .n-scrollbar-container) {
    height: auto !important;
    max-height: none !important;
    overflow: visible !important;
  }

  .calc-single-skill-catalog-body :deep(.skill-catalog-scrollbar > .n-scrollbar-rail) {
    display: none;
  }
}
</style>
