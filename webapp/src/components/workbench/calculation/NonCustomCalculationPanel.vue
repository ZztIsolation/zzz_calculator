<script setup lang="ts">
import { computed } from "vue"
import { WIND_TURBULENCE_NOTICE } from "@core/anomalySettlement.js"
import { NButton, NScrollbar, NTag } from "naive-ui"
import { Lock, Pencil } from "lucide-vue-next"
import type { SkillCatalogPickPayload } from "@/components/SkillCatalogPanel.vue"
import { damageEventKindLabel, labelOf } from "@/utils/format"
import { isLuminescenceSettlement } from "@core/luminescence.js"
import SingleSkillModePanel from "./SingleSkillModePanel.vue"
import CalculationEventInspector from "./CalculationEventInspector.vue"
import {
  type ReleaseContext,
  eventCount,
  eventStunLabel,
  eventStunValue,
  isComplexDefaultEvent,
  skillGroupEventCount,
} from "./calculationConfigHelpers"
import { describeLuminescenceUi } from "./releaseUiDescriptors"
import { useEventBreakdown } from "./useEventBreakdown"

const props = withDefaults(defineProps<{
  mode: string
  events: any[]
  selectedEvent: any
  isAdminDefaultMode: boolean
  isSingleSkillCatalogMode: boolean
  adminCalculationConfig: any
  rotationOverview: {
    totalEvents: number
    totalHits: number
    stunnedCount: number
    nonStunnedCount: number
    kindBreakdown: string
  }
  selectedDefaultHasExtraDetail: boolean
  agent?: any
  meta?: any
  skillCatalog?: any
  skillLevels?: Record<string, any>
  cinemaLevel?: number
  combatEffects?: readonly any[]
  releaseContext?: ReleaseContext
  releaseSnapshotError?: string
}>(), {
  skillLevels: () => ({}),
  cinemaLevel: 0,
  combatEffects: () => [],
  releaseSnapshotError: "",
})

const emit = defineEmits<{
  "fork-default": []
  "select-event": [eventId: string]
  "apply-skill": [payload: SkillCatalogPickPayload]
  "update-event": [patch: Record<string, any>, options?: { clearLabel?: boolean }]
  "update-count": [value: unknown]
  "update-settlement-type": [settlementType: string]
  "update-skill-group": [groupId: string]
  "update-turbulence-effect": [effectId: string]
  "update-release-source-agent": [agentId: string]
  "update-release-profile": [profileId: string]
  "refresh-release-snapshot": []
  "update-disorder-effect": [effectId: string]
  "update-disorder-type": [disorderType: string]
  "update-polarized-ratio": [value: number | null]
  "update-polarized-skill": [value: string | null]
  "update-additional-proficiency": [value: number | null]
  "update-elapsed-seconds": [value: unknown]
}>()

const breakdown = useEventBreakdown({
  agent: () => props.agent,
  meta: () => props.meta,
  skillCatalog: () => props.skillCatalog,
  skillLevels: () => props.skillLevels,
  cinemaLevel: () => props.cinemaLevel,
  combatEffects: () => props.combatEffects,
  releaseContext: () => props.releaseContext,
  releaseSnapshotError: () => props.releaseSnapshotError,
  selectedEventId: () => props.selectedEvent?.id ?? null,
})

const isSelectedLuminescence = computed(() => isLuminescenceSettlement(props.selectedEvent))
const luminescenceUi = computed(() => describeLuminescenceUi(props.agent, {
  isAdminDefaultMode: props.isAdminDefaultMode,
  event: props.selectedEvent,
}))
const selectedEventTitle = computed(() => breakdown.eventTitle(props.selectedEvent))
const selectedEventMultiplierText = computed(() => breakdown.eventMultiplierText(props.selectedEvent))
const selectedCountLimits = computed(() => breakdown.selectedEventCountLimits(props.selectedEvent))
const showInspector = computed(() =>
  !props.isAdminDefaultMode || isSelectedLuminescence.value || props.selectedDefaultHasExtraDetail,
)

function isEventActive(event: any) {
  return props.selectedEvent?.id === event?.id
}
</script>

<template>
  <div class="calculation-grid calc-split calc-split--single">
    <section class="calc-detail-pane calculation-editor-column">
      <div class="calculation-editor-panel calc-editor-card">
        <!-- 默认循环（非耀变）：以整轴循环为标题，编辑按钮贴近循环标题 -->
        <div v-if="isAdminDefaultMode && !isSelectedLuminescence" class="panel-header calc-editor-head calc-default-head">
          <div class="calc-default-head-main">
            <h3 class="panel-title">{{ labelOf(adminCalculationConfig) }}</h3>
            <div class="calc-rotation-overview-pills">
              <span>{{ rotationOverview.totalEvents }} 项事件 · 合计 {{ rotationOverview.totalHits }} 次</span>
              <span v-if="rotationOverview.stunnedCount">失衡 {{ rotationOverview.stunnedCount }}</span>
              <span v-if="rotationOverview.nonStunnedCount">非失衡 {{ rotationOverview.nonStunnedCount }}</span>
              <span v-if="rotationOverview.kindBreakdown">{{ rotationOverview.kindBreakdown }}</span>
            </div>
          </div>
          <div class="calculation-editor-status">
            <NButton
              size="small"
              secondary
              type="primary"
              data-testid="calculation-fork-custom"
              @click="emit('fork-default')"
            >
              <template #icon><Pencil :size="13" /></template>
              复制并编辑
            </NButton>
          </div>
        </div>

        <!-- 单个技能伤害（复用统一中文分组招式目录） -->
        <SingleSkillModePanel
          v-else-if="isSingleSkillCatalogMode"
          :event="selectedEvent"
          :skill-catalog="skillCatalog"
          :skill-levels="skillLevels"
          :cinema-level="cinemaLevel"
          :title="selectedEventTitle"
          :multiplier-text="selectedEventMultiplierText"
          :count-limits="selectedCountLimits"
          @update-count="emit('update-count', $event)"
          @update-event="emit('update-event', $event)"
          @pick-skill="emit('apply-skill', $event)"
        />

        <!-- 异常伤害 / 丹耀变 / 无目录单技能头部 -->
        <template v-else>
          <div class="panel-header calc-editor-head">
            <h3 class="panel-title">{{ selectedEventTitle }}</h3>
            <div class="calculation-editor-status">
              <NTag round size="small">{{ damageEventKindLabel(selectedEvent) }}</NTag>
              <NTag v-if="luminescenceUi.isFixedScoringModel" type="info" round size="small">
                <span class="calculation-readonly-tag"><Lock :size="13" />{{ luminescenceUi.fixedModelTagLabel }}</span>
              </NTag>
            </div>
          </div>
        </template>

        <div v-if="!isSingleSkillCatalogMode" class="calc-editor-scroll">
          <NScrollbar class="calc-pane-scrollbar">
            <div class="calc-editor-body section-band">
              <!-- 默认循环整轴紧凑表 -->
              <section
                v-if="isAdminDefaultMode && !isSelectedLuminescence"
                class="calc-default-table-wrap"
                data-testid="calc-rotation-overview"
              >
                <div class="calc-default-table" role="list">
                  <div class="calc-default-table-head" aria-hidden="true">
                    <span>#</span>
                    <span>招式 / 事件</span>
                    <span>类别</span>
                    <span class="calc-col-num">倍率</span>
                    <span class="calc-col-num">次数</span>
                    <span class="calc-col-center">失衡</span>
                    <span class="calc-col-center">暴击</span>
                  </div>
                  <template v-for="(event, idx) in events" :key="`def-${event.id}`">
                    <button
                      v-if="isComplexDefaultEvent(event)"
                      type="button"
                      role="listitem"
                      class="calc-default-row calc-default-row--interactive calculation-event-select"
                      :class="{ active: isEventActive(event), 'is-active': isEventActive(event) }"
                      @click="emit('select-event', event.id)"
                    >
                      <span class="calc-rotation-idx">#{{ idx + 1 }}</span>
                      <span class="calc-default-name-cell">
                        <strong class="calc-rotation-name">{{ breakdown.eventListTitle(event) }}</strong>
                        <span class="calc-row-detail-pill">查看推导</span>
                      </span>
                      <span class="calc-default-cat">{{ breakdown.eventCategoryCellLabel(event) }}</span>
                      <span class="calc-rotation-mult calc-col-num">{{ event.kind === 'skillGroup' ? `${skillGroupEventCount(breakdown.selectedSkillGroup(event))} 项` : breakdown.eventMultiplierText(event) }}</span>
                      <span class="calc-rotation-count calc-col-num">×{{ eventCount(event) }}</span>
                      <span class="calc-col-center">
                        <span class="calc-rotation-stun" :class="{ 'is-stunned': eventStunValue(event) }">{{ eventStunLabel(event) }}</span>
                      </span>
                      <span class="calc-default-crit calc-col-center">{{ breakdown.eventCritCellLabel(event) }}</span>
                    </button>
                    <div
                      v-else
                      role="listitem"
                      class="calc-default-row calc-default-row--static calculation-event-select"
                    >
                      <span class="calc-rotation-idx">#{{ idx + 1 }}</span>
                      <span class="calc-default-name-cell">
                        <strong class="calc-rotation-name">{{ breakdown.eventListTitle(event) }}</strong>
                      </span>
                      <span class="calc-default-cat">{{ breakdown.eventCategoryCellLabel(event) }}</span>
                      <span class="calc-rotation-mult calc-col-num">{{ breakdown.eventMultiplierText(event) }}</span>
                      <span class="calc-rotation-count calc-col-num">×{{ eventCount(event) }}</span>
                      <span class="calc-col-center">
                        <span class="calc-rotation-stun" :class="{ 'is-stunned': eventStunValue(event) }">{{ eventStunLabel(event) }}</span>
                      </span>
                      <span class="calc-default-crit calc-col-center">{{ breakdown.eventCritCellLabel(event) }}</span>
                    </div>
                  </template>
                </div>
              </section>

              <div
                v-if="isAdminDefaultMode && selectedDefaultHasExtraDetail"
                class="calc-default-inspector-head"
                data-testid="calc-default-inspector-head"
              >
                <strong>{{ selectedEventTitle }}</strong>
                <NTag round size="small">{{ damageEventKindLabel(selectedEvent) }}</NTag>
              </div>

              <div v-if="breakdown.releaseUi.value.isVelina && mode === 'anomaly'" class="calculation-turbulence-note" data-testid="velina-turbulence-note">
                {{ WIND_TURBULENCE_NOTICE }}
              </div>

              <CalculationEventInspector
                v-if="showInspector && selectedEvent"
                :event="selectedEvent"
                :readonly="isAdminDefaultMode"
                :allow-luminescence-edit="true"
                layout="inline"
                :agent="agent"
                :meta="meta"
                :skill-catalog="skillCatalog"
                :skill-levels="skillLevels"
                :cinema-level="cinemaLevel"
                :combat-effects="combatEffects"
                :release-context="releaseContext"
                :release-snapshot-error="releaseSnapshotError"
                @update-event="(patch, opts) => emit('update-event', patch, opts)"
                @update-count="emit('update-count', $event)"
                @update-settlement-type="emit('update-settlement-type', $event)"
                @update-skill-group="emit('update-skill-group', $event)"
                @update-turbulence-effect="emit('update-turbulence-effect', $event)"
                @update-release-source-agent="emit('update-release-source-agent', $event)"
                @update-release-profile="emit('update-release-profile', $event)"
                @refresh-release-snapshot="emit('refresh-release-snapshot')"
                @update-disorder-effect="emit('update-disorder-effect', $event)"
                @update-disorder-type="emit('update-disorder-type', $event)"
                @update-polarized-ratio="emit('update-polarized-ratio', $event)"
                @update-polarized-skill="emit('update-polarized-skill', $event)"
                @update-additional-proficiency="emit('update-additional-proficiency', $event)"
                @update-elapsed-seconds="emit('update-elapsed-seconds', $event)"
              />
            </div>
          </NScrollbar>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.calc-split {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
  gap: 14px;
  flex: 1 1 0;
  min-height: 0;
  min-width: 0;
}

.calc-detail-pane {
  display: flex;
  flex-direction: column;
  min-height: 0;
  min-width: 0;
}

.calc-editor-card {
  display: flex;
  flex-direction: column;
  flex: 1 1 0;
  min-height: 0;
  min-width: 0;
  border: 1px solid var(--app-border);
  border-radius: 12px;
  background: var(--app-panel);
  overflow: hidden;
}

.calc-editor-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--app-border);
  background: var(--app-panel);
  flex-shrink: 0;
}

.calc-editor-head .panel-title {
  flex: 1 1 260px;
  min-width: 0;
  margin: 0;
  font-size: 15px;
  font-weight: 800;
  overflow-wrap: anywhere;
}

.calc-default-head {
  gap: 10px 14px;
}

.calc-default-head-main {
  display: flex;
  flex: 1 1 320px;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  min-width: 0;
}

.calc-default-head-main .panel-title {
  flex: 0 1 auto;
}

.calc-rotation-overview-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.calc-rotation-overview-pills span {
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--app-panel-muted);
  border: 1px solid var(--app-border);
  color: var(--app-text-secondary);
  font-size: 11.5px;
  font-weight: 600;
}

.calculation-editor-status {
  display: flex;
  flex: 0 0 auto;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 7px;
}

.calculation-readonly-tag {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-weight: 700;
}

.calc-editor-scroll {
  display: flex;
  flex-direction: column;
  flex: 1 1 0;
  min-height: 0;
  min-width: 0;
}

.calc-editor-scroll .calc-pane-scrollbar {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  height: auto;
  min-height: 0;
  min-width: 0;
}

.calc-editor-scroll .calc-pane-scrollbar :deep(> .n-scrollbar-container) {
  flex: 1 1 auto;
  height: auto;
  min-height: 0;
  overscroll-behavior: contain;
}

.calc-editor-body {
  display: grid;
  gap: 14px;
  padding: 14px 16px 16px;
  min-width: 0;
}

.calculation-turbulence-note {
  padding: 10px 12px;
  border: 1px solid var(--app-amber-line);
  border-radius: var(--app-radius-sm);
  background: var(--app-amber-soft);
  color: var(--app-amber-strong);
  font-size: 12px;
  line-height: 1.6;
}

.calc-default-table-wrap {
  display: grid;
  min-width: 0;
}

.calc-default-table {
  display: grid;
  border: 1px solid var(--app-border);
  border-radius: 10px;
  overflow: hidden;
  background: var(--app-panel);
}

.calc-default-table-head {
  display: grid;
  grid-template-columns: 40px minmax(0, 1fr) 96px 92px 62px 70px 76px;
  gap: 8px 12px;
  align-items: center;
  padding: 8px 14px;
  border-bottom: 1px solid var(--app-border);
  background: var(--app-panel-muted);
  color: var(--app-muted);
  font-size: 11.5px;
  font-weight: 750;
}

.calc-default-table .calc-default-row.calculation-event-select {
  display: grid;
  grid-template-columns: 40px minmax(0, 1fr) 96px 92px 62px 70px 76px;
  gap: 8px 12px;
  align-items: center;
  width: 100%;
  padding: 9px 14px;
  border: 0;
  border-bottom: 1px solid var(--app-border);
  background: transparent;
  color: var(--app-text);
  font: inherit;
  font-size: 13px;
  text-align: left;
  transition: background-color 0.12s ease;
}

.calc-default-table .calc-default-row--static.calculation-event-select {
  cursor: default;
}

.calc-default-table .calc-default-row--interactive.calculation-event-select {
  cursor: pointer;
}

.calc-default-table .calc-default-row.calculation-event-select:last-child {
  border-bottom: 0;
}

.calc-default-table .calc-default-row--interactive.calculation-event-select:hover {
  background: var(--app-panel-muted);
}

.calc-default-table .calc-default-row--interactive.calculation-event-select.is-active {
  background: var(--app-accent-surface);
}

.calc-default-name-cell {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.calc-default-name-cell .calc-rotation-name {
  font-weight: 700;
}

.calc-row-detail-pill {
  flex: 0 0 auto;
  padding: 1px 6px;
  border-radius: 5px;
  border: 1px solid var(--app-blue-line);
  background: var(--app-blue-soft);
  color: var(--app-blue-strong);
  font-size: 10.5px;
  font-weight: 700;
}

.calc-default-cat {
  color: var(--app-text-secondary);
  font-size: 12px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.calc-default-crit {
  color: var(--app-text-secondary);
  font-size: 12px;
  white-space: nowrap;
}

.calc-col-num {
  text-align: right;
}

.calc-col-center {
  text-align: center;
}

.calc-default-inspector-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding-top: 10px;
  border-top: 1px solid var(--app-border);
}

.calc-default-inspector-head strong {
  font-size: 13.5px;
  font-weight: 800;
  color: var(--app-text);
}

.calc-rotation-idx {
  font-family: var(--app-font-num);
  font-size: 11.5px;
  font-weight: 750;
  color: var(--app-muted);
}

.calc-rotation-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.calc-rotation-mult,
.calc-rotation-count {
  font-family: var(--app-font-num);
  font-variant-numeric: tabular-nums;
  font-size: 12px;
  font-weight: 700;
  color: var(--app-text-secondary);
  white-space: nowrap;
}

.calc-rotation-stun {
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--app-panel-sunken);
  color: var(--app-muted);
  font-size: 11px;
  font-weight: 650;
  white-space: nowrap;
}

.calc-rotation-stun.is-stunned {
  background: var(--app-blue-soft);
  color: var(--app-blue-strong);
}

@media (max-width: 860px), (max-height: 620px) {
  .calc-split {
    display: flex;
    flex-direction: column;
    flex: 0 0 auto;
    overflow: visible;
    gap: 10px;
  }

  .calc-detail-pane,
  .calc-editor-card {
    flex: 0 0 auto;
    overflow: visible;
  }

  .calc-editor-scroll {
    flex: none;
  }

  .calc-editor-scroll .calc-pane-scrollbar {
    display: block;
    flex: none;
    height: auto;
    overflow: visible;
  }

  .calc-editor-scroll .calc-pane-scrollbar :deep(> .n-scrollbar-container) {
    height: auto !important;
    max-height: none !important;
    overflow: visible !important;
  }

  .calc-editor-scroll .calc-pane-scrollbar :deep(> .n-scrollbar-rail) {
    display: none;
  }
}

@container ui-layout (max-width: 820px) {
  .calc-split {
    display: flex;
    flex-direction: column;
    flex: 0 0 auto;
    overflow: visible;
    gap: 10px;
  }

  .calc-default-table-head {
    display: none;
  }

  .calc-default-table .calc-default-row.calculation-event-select {
    grid-template-columns: 30px minmax(0, 1fr) auto auto;
    gap: 4px 8px;
    padding: 8px 10px;
  }

  .calc-default-cat,
  .calc-default-crit,
  .calc-default-table .calc-rotation-stun {
    display: none;
  }

  .calc-detail-pane,
  .calc-editor-card {
    flex: 0 0 auto;
    overflow: visible;
  }

  .calc-editor-scroll {
    flex: none;
  }

  .calc-editor-scroll .calc-pane-scrollbar {
    display: block;
    flex: none;
    height: auto;
    overflow: visible;
  }

  .calc-editor-scroll .calc-pane-scrollbar :deep(> .n-scrollbar-container) {
    height: auto !important;
    max-height: none !important;
    overflow: visible !important;
  }

  .calc-editor-scroll .calc-pane-scrollbar :deep(> .n-scrollbar-rail) {
    display: none;
  }
}
</style>
