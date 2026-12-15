<script setup lang="ts">
import { NInputNumber, NSelect, NSwitch, NTag } from "naive-ui"
import SkillCatalogPanel from "@/components/SkillCatalogPanel.vue"
import { damageEventKindLabel } from "@/utils/format"
import {
  type CalculationConfigPanelContext,
  critOptionsForEvent,
  eventStunValue,
} from "./calculationConfigHelpers"

defineProps<{
  ctx: CalculationConfigPanelContext
}>()
</script>

<template>
  <div class="panel-header calc-editor-head calc-single-skill-head" data-layout-surface="calculation-fields">
    <div class="calc-single-skill-title-wrap">
      <h3 class="panel-title">{{ ctx.eventTitle(ctx.selectedEvent) }}</h3>
      <NTag round size="small">{{ damageEventKindLabel(ctx.selectedEvent) }}</NTag>
    </div>
    <div class="calc-single-skill-inline-controls">
      <div class="calc-single-inline-field" data-layout-field>
        <span>次数</span>
        <NInputNumber
          size="small"
          :value="ctx.selectedEvent?.count ?? 1"
          :min="ctx.selectedEventCountLimits().min"
          :max="ctx.selectedEventCountLimits().max ?? undefined"
          :step="ctx.selectedEventCountLimits().step"
          aria-label="事件次数"
          @update:value="ctx.updateSelectedEventCount($event)"
        />
      </div>
      <div class="calc-single-inline-field" data-layout-field="event-stunned">
        <span>失衡</span>
        <NSwitch
          :value="eventStunValue(ctx.selectedEvent)"
          data-testid="event-stunned-switch"
          aria-label="是否失衡"
          @update:value="ctx.updateSelectedEvent({ stunned: Boolean($event) })"
        >
          <template #checked>是</template>
          <template #unchecked>否</template>
        </NSwitch>
      </div>
      <div class="calc-single-inline-field" data-layout-field>
        <span>暴击</span>
        <NSelect
          size="small"
          :value="ctx.selectedEvent?.critMode ?? 'expected'"
          :options="critOptionsForEvent(ctx.selectedEvent)"
          aria-label="暴击模式"
          @update:value="ctx.updateSelectedEvent({ critMode: $event })"
        />
      </div>
      <div class="calc-single-inline-field calc-single-inline-mult" data-layout-field="event-multiplier">
        <span>当前倍率</span>
        <strong class="calculation-readonly-value calculation-current-multiplier">{{ ctx.eventMultiplierText(ctx.selectedEvent) }}</strong>
      </div>
    </div>
  </div>
  <div class="calc-single-skill-catalog-body">
    <SkillCatalogPanel
      :skill-catalog="ctx.skillCatalog"
      :skill-levels="ctx.skillLevels"
      mode="select"
      layout="grid"
      :active-skill-ref="ctx.selectedEvent?.skillRef"
      @pick="ctx.applySkill"
    />
  </div>
</template>
