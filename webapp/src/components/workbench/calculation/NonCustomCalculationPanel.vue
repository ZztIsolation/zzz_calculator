<script setup lang="ts">
import { WIND_TURBULENCE_NOTICE } from "@core/anomalySettlement.js"
import { NButton, NInputNumber, NRadioButton, NRadioGroup, NScrollbar, NSelect, NSwitch, NTag } from "naive-ui"
import { Info, Lock, Pencil, RefreshCcw } from "lucide-vue-next"
import LuminescenceEventEditor from "@/components/LuminescenceEventEditor.vue"
import { damageEventKindLabel, damageEventSubjectLabel, labelOf } from "@/utils/format"
import { normalizeElapsedSeconds } from "@core/damageEventMultipliers.js"
import { isFioniReleaseSourceLocked, isReleaseSettlement } from "@core/anomalyRelease.js"
import { isLuminescenceSettlement } from "@core/luminescence.js"
import SingleSkillModePanel from "./SingleSkillModePanel.vue"
import {
  ARIA_RELEASE_CORE_DESCRIPTION,
  type CalculationConfigPanelContext,
  anomalyVariantOptions,
  critOptionsForEvent,
  disorderTickFormula,
  disorderTypeOptions,
  eventCount,
  eventStunLabel,
  eventStunValue,
  formatDisorderMultiplier,
  formatDisorderSeconds,
  formatReleaseValue,
  isComplexDefaultEvent,
  optionLabel,
  polarizedDisorderSkillValue,
  releaseSnapshotTime,
  skillGroupEventCount,
} from "./calculationConfigHelpers"

defineProps<{
  ctx: CalculationConfigPanelContext
}>()
</script>

<template>
  <div class="calculation-grid calc-split calc-split--single">
    <section class="calc-detail-pane calculation-editor-column">
      <div class="calculation-editor-panel calc-editor-card">
        <!-- 默认循环（非耀变）：以整轴循环为标题，编辑按钮贴近循环标题 -->
        <div v-if="ctx.isAdminDefaultMode && !isLuminescenceSettlement(ctx.selectedEvent)" class="panel-header calc-editor-head calc-default-head">
          <div class="calc-default-head-main">
            <h3 class="panel-title">{{ labelOf(ctx.adminCalculationConfig) }}</h3>
            <div class="calc-rotation-overview-pills">
              <span>{{ ctx.rotationOverview.totalEvents }} 项事件 · 合计 {{ ctx.rotationOverview.totalHits }} 次</span>
              <span v-if="ctx.rotationOverview.stunnedCount">失衡 {{ ctx.rotationOverview.stunnedCount }}</span>
              <span v-if="ctx.rotationOverview.nonStunnedCount">非失衡 {{ ctx.rotationOverview.nonStunnedCount }}</span>
              <span v-if="ctx.rotationOverview.kindBreakdown">{{ ctx.rotationOverview.kindBreakdown }}</span>
            </div>
          </div>
          <div class="calculation-editor-status">
            <NButton
              size="small"
              secondary
              type="primary"
              data-testid="calculation-fork-custom"
              @click="ctx.forkDefaultToCustom"
            >
              <template #icon><Pencil :size="13" /></template>
              复制并编辑
            </NButton>
          </div>
        </div>

        <!-- 单个技能伤害（复用统一中文分组招式目录） -->
        <SingleSkillModePanel v-else-if="ctx.isSingleSkillCatalogMode" :ctx="ctx" />

        <!-- 异常伤害 / 丹耀变 / 无目录单技能头部 -->
        <template v-else>
          <div class="panel-header calc-editor-head">
            <h3 class="panel-title">{{ ctx.eventTitle(ctx.selectedEvent) }}</h3>
            <div class="calculation-editor-status">
              <NTag round size="small">{{ damageEventKindLabel(ctx.selectedEvent) }}</NTag>
              <NTag v-if="ctx.isAdminDefaultMode" type="info" round size="small">
                <span class="calculation-readonly-tag"><Lock :size="13" />固定评分模型</span>
              </NTag>
            </div>
          </div>
        </template>

        <div v-if="!ctx.isSingleSkillCatalogMode" class="calc-editor-scroll">
          <NScrollbar class="calc-pane-scrollbar">
            <div class="calc-editor-body section-band">
              <!-- 默认循环整轴紧凑表 -->
              <section
                v-if="ctx.isAdminDefaultMode && !isLuminescenceSettlement(ctx.selectedEvent)"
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
                  <template v-for="(event, idx) in ctx.draft.events" :key="`def-${event.id}`">
                    <button
                      v-if="isComplexDefaultEvent(event)"
                      type="button"
                      role="listitem"
                      class="calc-default-row calc-default-row--interactive calculation-event-select"
                      :class="{ active: ctx.isEventActive(event), 'is-active': ctx.isEventActive(event) }"
                      @click="ctx.selectEvent(event.id)"
                    >
                      <span class="calc-rotation-idx">#{{ idx + 1 }}</span>
                      <span class="calc-default-name-cell">
                        <strong class="calc-rotation-name">{{ ctx.eventListTitle(event) }}</strong>
                        <span class="calc-row-detail-pill">查看推导</span>
                      </span>
                      <span class="calc-default-cat">{{ ctx.eventCategoryCellLabel(event) }}</span>
                      <span class="calc-rotation-mult calc-col-num">{{ event.kind === 'skillGroup' ? `${skillGroupEventCount(ctx.selectedSkillGroup(event))} 项` : ctx.eventMultiplierText(event) }}</span>
                      <span class="calc-rotation-count calc-col-num">×{{ eventCount(event) }}</span>
                      <span class="calc-col-center">
                        <span class="calc-rotation-stun" :class="{ 'is-stunned': eventStunValue(event) }">{{ eventStunLabel(event) }}</span>
                      </span>
                      <span class="calc-default-crit calc-col-center">{{ ctx.eventCritCellLabel(event) }}</span>
                    </button>
                    <div
                      v-else
                      role="listitem"
                      class="calc-default-row calc-default-row--static calculation-event-select"
                    >
                      <span class="calc-rotation-idx">#{{ idx + 1 }}</span>
                      <span class="calc-default-name-cell">
                        <strong class="calc-rotation-name">{{ ctx.eventListTitle(event) }}</strong>
                      </span>
                      <span class="calc-default-cat">{{ ctx.eventCategoryCellLabel(event) }}</span>
                      <span class="calc-rotation-mult calc-col-num">{{ ctx.eventMultiplierText(event) }}</span>
                      <span class="calc-rotation-count calc-col-num">×{{ eventCount(event) }}</span>
                      <span class="calc-col-center">
                        <span class="calc-rotation-stun" :class="{ 'is-stunned': eventStunValue(event) }">{{ eventStunLabel(event) }}</span>
                      </span>
                      <span class="calc-default-crit calc-col-center">{{ ctx.eventCritCellLabel(event) }}</span>
                    </div>
                  </template>
                </div>
              </section>

              <div
                v-if="ctx.isAdminDefaultMode && ctx.selectedDefaultHasExtraDetail"
                class="calc-default-inspector-head"
                data-testid="calc-default-inspector-head"
              >
                <strong>{{ ctx.eventTitle(ctx.selectedEvent) }}</strong>
                <NTag round size="small">{{ damageEventKindLabel(ctx.selectedEvent) }}</NTag>
              </div>

              <div v-if="ctx.isVelinaRelease && ctx.draft.mode === 'anomaly'" class="calculation-turbulence-note" data-testid="velina-turbulence-note">
                {{ WIND_TURBULENCE_NOTICE }}
              </div>
              <template v-if="!ctx.isAdminDefaultMode || isLuminescenceSettlement(ctx.selectedEvent) || ctx.selectedDefaultHasExtraDetail">
                <div
                  v-if="ctx.selectedEvent?.kind === 'anomaly'"
                  class="calculation-settlement-selector"
                  data-testid="anomaly-settlement-selector"
                >
                  <strong class="calculation-settlement-label">结算类型</strong>
                  <span v-if="ctx.isAdminDefaultMode" class="calculation-readonly-value calculation-settlement-readonly">
                    {{ optionLabel(ctx.anomalySettlementOptions, ctx.selectedEvent?.settlementType ?? 'attribute') }}
                  </span>
                  <NRadioGroup
                    v-else
                    class="calculation-settlement-options"
                    :value="ctx.selectedEvent?.settlementType ?? 'attribute'"
                    aria-label="结算类型"
                  >
                    <NRadioButton
                      v-for="option in ctx.anomalySettlementOptions"
                      :key="option.value"
                      :value="option.value"
                      :label="option.label"
                      :disabled="option.disabled"
                      :title="option.title"
                      @click="ctx.updateAnomalySettlementType(option.value)"
                    />
                  </NRadioGroup>
                </div>

                <div
                  v-if="!isLuminescenceSettlement(ctx.selectedEvent)"
                  class="calculation-editor-grid calc-fields-grid ui-field-grid"
                  :class="{
                    'calculation-editor-grid--release': isReleaseSettlement(ctx.selectedEvent),
                    'calc-fields-grid--readonly': ctx.isAdminDefaultMode,
                  }"
                  data-layout-surface="calculation-fields"
                >
                  <div
                    class="calc-field calculation-editor-field calculation-editor-field-short ui-field"
                    :class="{ 'calculation-skill-group-count-field': ctx.selectedEvent?.kind === 'skillGroup' }"
                    data-layout-field
                  >
                    <span class="metric-title">次数</span>
                    <div class="metric-value">
                      <span v-if="ctx.isAdminDefaultMode" class="calculation-readonly-value">{{ eventCount(ctx.selectedEvent) }}</span>
                      <NInputNumber
                        v-else
                        :value="ctx.selectedEvent?.count ?? 1"
                        :min="ctx.selectedEventCountLimits().min"
                        :max="ctx.selectedEventCountLimits().max ?? undefined"
                        :step="ctx.selectedEventCountLimits().step"
                        aria-label="事件次数"
                        @update:value="ctx.updateSelectedEventCount($event)"
                      />
                    </div>
                  </div>
                  <div class="calc-field calculation-editor-field calculation-editor-field-short ui-field" data-layout-field="event-stunned">
                    <span class="metric-title">是否失衡</span>
                    <div class="metric-value calculation-event-stun-value">
                      <span v-if="ctx.isAdminDefaultMode" class="calculation-readonly-value">{{ eventStunValue(ctx.selectedEvent) ? '是' : '否' }}</span>
                      <NSwitch
                        v-else
                        :value="eventStunValue(ctx.selectedEvent)"
                        data-testid="event-stunned-switch"
                        aria-label="是否失衡"
                        @update:value="ctx.updateSelectedEvent({ stunned: Boolean($event) })"
                      >
                        <template #checked>是</template>
                        <template #unchecked>否</template>
                      </NSwitch>
                    </div>
                  </div>
                  <div v-if="ctx.selectedEvent?.kind !== 'skillGroup'" class="calc-field calculation-editor-field calculation-editor-field-short ui-field" data-layout-field="event-multiplier">
                    <span class="metric-title">当前倍率</span>
                    <div class="metric-value"><span class="calculation-readonly-value calculation-current-multiplier">{{ ctx.eventMultiplierText(ctx.selectedEvent) }}</span></div>
                  </div>
                  <div v-if="['direct', 'sheer', 'sharp'].includes(ctx.selectedEvent?.kind) || ctx.anomalyCritModeAvailable(ctx.selectedEvent)" class="calc-field calculation-editor-field calculation-editor-field-short ui-field" data-layout-field>
                    <span class="metric-title">暴击模式</span>
                    <div class="metric-value">
                      <span v-if="ctx.isAdminDefaultMode" class="calculation-readonly-value">{{ optionLabel(critOptionsForEvent(ctx.selectedEvent), ctx.selectedEvent?.critMode ?? 'expected') }}</span>
                      <NSelect
                        v-else
                        :value="ctx.selectedEvent?.critMode ?? 'expected'"
                        :options="critOptionsForEvent(ctx.selectedEvent)"
                        aria-label="暴击模式"
                        @update:value="ctx.updateSelectedEvent({ critMode: $event })"
                      />
                    </div>
                  </div>
                  <div
                    v-if="ctx.selectedEvent?.kind === 'skillGroup'"
                    class="calc-field calculation-editor-field calculation-editor-field-wide calculation-skill-group-select-field ui-field ui-field--wide"
                    data-layout-field
                  >
                    <span class="metric-title">预设组合</span>
                    <div class="metric-value">
                      <span class="calculation-readonly-value">{{ ctx.selectedSkillGroupLabel(ctx.selectedEvent) }}</span>
                    </div>
                  </div>
                  <div
                    v-if="ctx.selectedEvent?.kind === 'skillGroup'"
                    class="calc-field calculation-editor-field calculation-editor-field-medium calculation-skill-group-summary-field ui-field"
                    data-layout-field
                  >
                    <span class="metric-title">组内事件</span>
                    <div class="metric-value"><span class="calculation-readonly-value">{{ skillGroupEventCount(ctx.selectedSkillGroup()) }} 项</span></div>
                  </div>
                  <div v-if="['direct', 'sheer', 'sharp'].includes(ctx.selectedEvent?.kind) && !ctx.skillCategoryOptions.length" class="calc-field calculation-editor-field calculation-editor-field-medium ui-field" data-layout-field>
                    <span class="metric-title">技能倍率%</span>
                    <div class="metric-value">
                      <span v-if="ctx.isAdminDefaultMode" class="calculation-readonly-value">{{ Number(ctx.selectedEvent?.skillMultiplier ?? 100) }}%</span>
                      <NInputNumber v-else :value="ctx.selectedEvent?.skillMultiplier ?? 100" :min="0" :step="0.1" aria-label="技能倍率百分比" @update:value="ctx.updateSelectedEvent({ skillMultiplier: Number($event ?? 0) })" />
                    </div>
                  </div>
                  <div v-if="ctx.selectedEvent?.kind === 'anomaly' && ctx.selectedEvent?.settlementType !== 'disorder' && ctx.selectedEvent?.settlementType !== 'turbulence' && !isLuminescenceSettlement(ctx.selectedEvent) && !(isReleaseSettlement(ctx.selectedEvent) && ctx.isVelinaRelease)" class="calc-field calculation-editor-field calculation-editor-field-wide ui-field ui-field--wide" data-layout-field>
                    <span class="metric-title">{{ isReleaseSettlement(ctx.selectedEvent) ? '原异常' : '异常类型' }}</span>
                    <div class="metric-value">
                      <span v-if="ctx.isAdminDefaultMode || (isReleaseSettlement(ctx.selectedEvent) && ctx.releaseSourceLocked)" class="calculation-readonly-value">{{ ctx.selectedAnomalyEffectLabel(ctx.selectedEvent) }}</span>
                      <NSelect v-else :value="ctx.selectedAnomalyEffectValue(ctx.selectedEvent)" :options="ctx.anomalyOptionsFor(ctx.selectedEvent)" :aria-label="isReleaseSettlement(ctx.selectedEvent) ? '异放原异常' : '异常类型'" @update:value="ctx.updateSelectedEvent({ anomalyEffect: $event, anomalyVariant: !isReleaseSettlement(ctx.selectedEvent) && $event === 'assault' ? (ctx.selectedEvent?.anomalyVariant ?? 'normal') : undefined }, { clearLabel: true })" />
                    </div>
                  </div>
                  <div v-if="ctx.selectedEvent?.kind === 'anomaly' && ctx.selectedEvent?.settlementType === 'attribute'" class="calc-field calculation-editor-field calculation-editor-field-short ui-field" data-layout-field>
                    <span class="metric-title">触发次数</span>
                    <div class="metric-value">
                      <span v-if="ctx.isAdminDefaultMode" class="calculation-readonly-value">{{ Number(ctx.selectedEvent?.procCount ?? 1) }}</span>
                      <NInputNumber v-else :value="ctx.selectedEvent?.procCount ?? 1" :min="0" :step="1" aria-label="异常触发次数" @update:value="ctx.updateSelectedEvent({ procCount: Number($event ?? 1) })" />
                    </div>
                  </div>
                  <div v-if="ctx.selectedEvent?.kind === 'anomaly' && ctx.selectedEvent?.settlementType === 'attribute'" class="calc-field calculation-editor-field calculation-editor-field-medium ui-field" data-layout-field>
                    <span class="metric-title">异常形态</span>
                    <div class="metric-value">
                      <span v-if="ctx.isAdminDefaultMode" class="calculation-readonly-value">{{ optionLabel(anomalyVariantOptions, ctx.selectedEvent?.anomalyVariant ?? 'normal') }}</span>
                      <NSelect v-else :value="ctx.selectedEvent?.anomalyVariant ?? 'normal'" :options="anomalyVariantOptions" aria-label="异常形态" @update:value="ctx.updateSelectedEvent({ anomalyVariant: $event, procCount: ctx.selectedEvent?.procCount ?? 1 })" />
                    </div>
                  </div>
                  <div v-if="ctx.selectedEvent?.kind === 'anomaly' && ctx.selectedEvent?.settlementType === 'attribute' && Array.isArray(ctx.selectedEvent?.buildupContributors) && ctx.selectedEvent.buildupContributors.length" class="calc-field calculation-editor-field calculation-editor-field-wide ui-field ui-field--wide" data-layout-field="buildup-contributors">
                    <span class="metric-title">积蓄技能占比</span>
                    <div class="metric-value">
                      <span class="calculation-readonly-value">{{ ctx.selectedEvent.buildupContributors.map((item: any) => `${damageEventSubjectLabel({ kind: 'direct', skillRef: item.skillRef }, ctx.meta, ctx.skillCatalog)} ${Math.round(Number(item.share ?? 0) * 1000) / 10}%`).join(' / ') }}</span>
                    </div>
                  </div>
                  <div v-if="ctx.selectedEvent?.kind === 'anomaly' && ctx.selectedEvent?.settlementType === 'turbulence'" class="calc-field calculation-editor-field calculation-editor-field-wide ui-field ui-field--wide" data-layout-field="turbulence-source">
                    <span class="metric-title">原异常</span>
                    <div class="metric-value">
                      <span v-if="ctx.isAdminDefaultMode" class="calculation-readonly-value">{{ ctx.selectedTurbulenceEffectLabel(ctx.selectedEvent) }}</span>
                      <NSelect v-else :value="ctx.selectedTurbulenceEffectValue(ctx.selectedEvent)" :options="ctx.turbulenceOptionsFor(ctx.selectedEvent)" aria-label="乱流原异常" @update:value="ctx.updateTurbulenceEffect(String($event))" />
                    </div>
                  </div>
                  <div v-if="ctx.selectedEvent?.kind === 'anomaly' && ctx.selectedEvent?.settlementType === 'turbulence'" class="calc-field calculation-editor-field calculation-editor-field-short ui-field" data-layout-field="turbulence-elapsed-seconds">
                    <span class="metric-title">已流逝时间</span>
                    <div class="metric-value">
                      <NInputNumber v-if="!ctx.isAdminDefaultMode" :value="Number(ctx.selectedEvent?.elapsedSeconds ?? 0)" :min="0" :step="ctx.turbulenceElapsedStep(ctx.selectedEvent)" :precision="ctx.turbulenceElapsedPrecision(ctx.selectedEvent)" aria-label="乱流已流逝时间" @update:value="ctx.updateSelectedEvent({ elapsedSeconds: normalizeElapsedSeconds($event, Number.POSITIVE_INFINITY, ctx.turbulenceElapsedStep(ctx.selectedEvent)) })" />
                      <span v-else class="calculation-readonly-value">{{ Number(ctx.selectedEvent?.elapsedSeconds ?? 0) }} 秒</span>
                    </div>
                  </div>
                  <div v-if="ctx.selectedEvent?.kind === 'anomaly' && ctx.selectedEvent?.settlementType === 'turbulence'" class="calc-field calculation-editor-field calculation-editor-field-medium ui-field" data-layout-field="turbulence-multiplier">
                    <span class="metric-title">当前乱流倍率</span>
                    <div class="metric-value"><span class="calculation-readonly-value">{{ ctx.turbulencePreviewText(ctx.selectedEvent) }}</span></div>
                  </div>
                  <div v-if="isReleaseSettlement(ctx.selectedEvent) && !ctx.isVelinaRelease" class="calc-field calculation-editor-field calculation-editor-field-medium ui-field" data-layout-field="release-trigger">
                    <span class="metric-title">异放触发者</span>
                    <div class="metric-value"><span class="calculation-readonly-value">{{ labelOf(ctx.agent) }}</span></div>
                  </div>
                  <div v-if="isReleaseSettlement(ctx.selectedEvent) && ctx.isVelinaRelease" class="calc-field calculation-editor-field calculation-editor-field-wide ui-field ui-field--wide" data-layout-field="velina-release-source">
                    <span class="metric-title">异放来源</span>
                    <div class="metric-value">
                      <span v-if="ctx.isAdminDefaultMode" class="calculation-readonly-value">{{ optionLabel(ctx.velinaReleaseSourceOptions, ctx.selectedEvent?.releaseSource ?? 'broad_vortex') }}</span>
                      <NSelect v-else :value="ctx.selectedEvent?.releaseSource ?? 'broad_vortex'" :options="ctx.velinaReleaseSourceOptions" aria-label="异放来源" @update:value="ctx.updateSelectedEvent({ releaseSource: String($event), anomalyEffect: 'wind_corrosion' }, { clearLabel: true })" />
                    </div>
                  </div>
                  <div v-if="isReleaseSettlement(ctx.selectedEvent) && !ctx.isVelinaRelease && !isFioniReleaseSourceLocked(ctx.agent)" class="calc-field calculation-editor-field calculation-editor-field-wide ui-field ui-field--wide" data-layout-field="release-source">
                    <span class="metric-title">原异常施加者</span>
                    <div class="metric-value">
                      <span v-if="ctx.isAdminDefaultMode || ctx.releaseSourceLocked" class="calculation-readonly-value release-source-readonly">
                        <strong>{{ ctx.agentLabel(ctx.selectedEvent?.anomalySource?.actorRef?.agentId) }}</strong>
                        <small v-if="ctx.releaseSourceLocked">当前面板实时读取</small>
                      </span>
                      <NSelect v-else :value="ctx.selectedEvent?.anomalySource?.actorRef?.agentId" :options="ctx.releaseSourceOptions" filterable aria-label="原异常施加者" @update:value="ctx.updateReleaseSourceAgent(String($event))" />
                    </div>
                  </div>
                  <div v-if="isReleaseSettlement(ctx.selectedEvent) && !ctx.isVelinaRelease && ctx.releaseProfiles.length > 1" class="calc-field calculation-editor-field calculation-editor-field-wide ui-field ui-field--wide" :data-layout-field="isFioniReleaseSourceLocked(ctx.agent) ? 'fioni-release-profile' : 'release-profile'">
                    <span class="metric-title">{{ isFioniReleaseSourceLocked(ctx.agent) ? '异放来源' : '倍率方案' }}</span>
                    <div class="metric-value">
                      <span v-if="ctx.isAdminDefaultMode" class="calculation-readonly-value">{{ optionLabel(ctx.releaseProfileOptions, ctx.selectedEvent?.triggerActorRef?.profileId ?? '') }}</span>
                      <NSelect v-else :value="ctx.selectedEvent?.triggerActorRef?.profileId" :options="ctx.releaseProfileOptions" :aria-label="isFioniReleaseSourceLocked(ctx.agent) ? '菲欧妮异放来源' : '异放倍率方案'" @update:value="ctx.updateReleaseProfile(String($event))" />
                    </div>
                  </div>
                  <div v-if="isReleaseSettlement(ctx.selectedEvent) && !ctx.isVelinaRelease && !ctx.releaseSourceReadOnly" class="calc-field calculation-editor-field calculation-editor-field-wide ui-field ui-field--wide" data-layout-field="release-snapshot">
                    <span class="metric-title">来源快照</span>
                    <div class="metric-value release-snapshot-value">
                      <span class="calculation-readonly-value">{{ releaseSnapshotTime(ctx.selectedEvent?.anomalySource?.snapshot) }}</span>
                      <NButton v-if="!ctx.isAdminDefaultMode && ctx.selectedEvent?.anomalySource?.snapshot" quaternary circle title="刷新来源快照" aria-label="刷新来源快照" @click="ctx.refreshReleaseSourceSnapshot">
                        <template #icon><RefreshCcw :size="16" /></template>
                      </NButton>
                    </div>
                  </div>
                  <div v-if="ctx.selectedEvent?.kind === 'disorder' || ctx.selectedEvent?.settlementType === 'disorder'" class="calc-field calculation-editor-field calculation-editor-field-wide ui-field ui-field--wide" data-layout-field>
                    <span class="metric-title">原异常</span>
                    <div class="metric-value">
                      <span v-if="ctx.isAdminDefaultMode" class="calculation-readonly-value">{{ ctx.selectedDisorderEffectLabel(ctx.selectedEvent) }}</span>
                      <NSelect v-else :value="ctx.selectedDisorderEffectValue(ctx.selectedEvent)" :options="ctx.disorderOptionsFor(ctx.selectedEvent)" aria-label="紊乱原异常" @update:value="ctx.updateDisorderEffect(String($event))" />
                    </div>
                  </div>
                  <div v-if="ctx.selectedEvent?.kind === 'disorder' || ctx.selectedEvent?.settlementType === 'disorder'" class="calc-field calculation-editor-field calculation-editor-field-medium ui-field" data-layout-field>
                    <span class="metric-title">紊乱类型</span>
                    <div class="metric-value">
                      <span v-if="ctx.isAdminDefaultMode" class="calculation-readonly-value">{{ optionLabel(disorderTypeOptions, ctx.selectedEvent?.disorderType ?? 'normal') }}</span>
                      <NSelect v-else :value="ctx.selectedEvent?.disorderType ?? 'normal'" :options="disorderTypeOptions" aria-label="紊乱类型" @update:value="ctx.updateDisorderType(String($event))" />
                    </div>
                  </div>
                  <div v-if="(ctx.selectedEvent?.kind === 'disorder' || ctx.selectedEvent?.settlementType === 'disorder') && ctx.selectedEvent?.disorderType === 'polarized'" class="calc-field calculation-editor-field calculation-editor-field-short ui-field" data-layout-field="polarized-ratio">
                    <span class="metric-title">极性比例 (%)</span>
                    <div class="metric-value">
                      <span v-if="ctx.isAdminDefaultMode" class="calculation-readonly-value">{{ Number(ctx.selectedEvent?.polarizedRatioPct ?? 25) }}%</span>
                      <NInputNumber v-else :value="ctx.selectedEvent?.polarizedRatioPct ?? null" :min="0.1" :step="5" placeholder="25" clearable aria-label="极性紊乱比例" @update:value="ctx.updatePolarizedRatioPct($event)" />
                    </div>
                  </div>
                  <div v-if="(ctx.selectedEvent?.kind === 'disorder' || ctx.selectedEvent?.settlementType === 'disorder') && ctx.selectedEvent?.disorderType === 'polarized' && (ctx.polarizedDisorderSkillOptions.length > 0 || ctx.selectedEvent?.additionalProficiencySkillRef)" class="calc-field calculation-editor-field calculation-editor-field-wide ui-field ui-field--wide" data-layout-field="polarized-skill">
                    <span class="metric-title">附加精通来源</span>
                    <div class="metric-value">
                      <span v-if="ctx.isAdminDefaultMode" class="calculation-readonly-value">{{ ctx.selectedDisorderBreakdown?.polarizedAdditionalSourceLabel || '无' }}</span>
                      <NSelect v-else :value="polarizedDisorderSkillValue(ctx.selectedEvent)" :options="ctx.polarizedDisorderSkillOptions" clearable placeholder="无（可手填）" aria-label="极性紊乱附加精通来源" @update:value="ctx.updatePolarizedDisorderSkill($event)" />
                    </div>
                  </div>
                  <div v-if="(ctx.selectedEvent?.kind === 'disorder' || ctx.selectedEvent?.settlementType === 'disorder') && ctx.selectedEvent?.disorderType === 'polarized' && !ctx.selectedEvent?.additionalProficiencySkillRef && (!ctx.isAdminDefaultMode || Number(ctx.selectedEvent?.additionalProficiencyMultiplierPct ?? 0) > 0)" class="calc-field calculation-editor-field calculation-editor-field-short ui-field" data-layout-field="polarized-ap-pct">
                    <span class="metric-title">附加精通倍率 (%)</span>
                    <div class="metric-value">
                      <span v-if="ctx.isAdminDefaultMode" class="calculation-readonly-value">{{ Number(ctx.selectedEvent?.additionalProficiencyMultiplierPct ?? 0) }}%</span>
                      <NInputNumber v-else :value="ctx.selectedEvent?.additionalProficiencyMultiplierPct ?? null" :min="0" :step="25" placeholder="0" clearable aria-label="极性紊乱附加精通倍率" @update:value="ctx.updateAdditionalProficiencyMultiplierPct($event)" />
                    </div>
                  </div>
                  <div v-if="ctx.selectedEvent?.kind === 'disorder' || ctx.selectedEvent?.settlementType === 'disorder'" class="calc-field calculation-editor-field calculation-editor-field-short ui-field" data-layout-field="elapsed-seconds">
                    <span class="metric-title">已流逝秒数</span>
                    <div class="metric-value">
                      <span v-if="ctx.isAdminDefaultMode" class="calculation-readonly-value">{{ Number(ctx.selectedEvent?.elapsedSeconds ?? 0) }} 秒</span>
                      <NInputNumber v-else :key="`elapsed-${ctx.selectedDisorderEffectValue(ctx.selectedEvent)}`" :value="ctx.selectedEvent?.elapsedSeconds ?? 0" :min="0" :step="ctx.disorderElapsedStep(ctx.selectedEvent)" :precision="ctx.disorderElapsedPrecision(ctx.selectedEvent)" aria-label="异常已流逝秒数" @update:value="ctx.updateElapsedSeconds($event)" />
                    </div>
                  </div>
                </div>

                <LuminescenceEventEditor
                  v-if="isLuminescenceSettlement(ctx.selectedEvent)"
                  :event="ctx.selectedEvent"
                  :agent="ctx.agent"
                  :cinema-level="ctx.cinemaLevel ?? 0"
                  :core-skill-level="ctx.releaseContext?.coreSkillLevel ?? 'F'"
                  :in-combat-panel="ctx.releaseContext?.inCombatPanel"
                  :out-of-combat-panel="ctx.releaseContext?.outOfCombatPanel"
                  :luminescence-damage-multiplier="ctx.luminescencePreviewMultipliers.luminescenceDamageMultiplier"
                  :team-anomaly-damage-multiplier="ctx.luminescencePreviewMultipliers.teamAnomalyDamageMultiplier"
                  @update="ctx.updateSelectedEvent"
                />

                <div v-if="ctx.eventWarnings.length" class="chip-row">
                  <NTag v-for="warning in ctx.eventWarnings" :key="warning" type="warning" round>{{ warning }}</NTag>
                </div>

                <section
                  v-if="ctx.selectedDisorderBreakdown"
                  class="disorder-explanation"
                  aria-labelledby="disorder-explanation-title"
                >
                  <div class="disorder-explanation-head">
                    <Info :size="19" aria-hidden="true" />
                    <div>
                      <strong id="disorder-explanation-title">紊乱倍率说明</strong>
                      <p>“已流逝秒数”指原异常生效后，到另一种异常触发紊乱前经过的时间。已流逝越久，剩余时间越短，可结算段数越少，紊乱倍率越低。</p>
                      <p>当前原异常按每 {{ formatDisorderSeconds(ctx.selectedDisorderBreakdown.tickIntervalSeconds) }} 秒结算一段；已流逝秒数会按该间隔就近取整。</p>
                    </div>
                  </div>

                  <dl class="disorder-explanation-metrics">
                    <div>
                      <dt>本次计算时长上限</dt>
                      <dd>{{ formatDisorderSeconds(ctx.selectedDisorderBreakdown.duration) }} 秒</dd>
                    </div>
                    <div>
                      <dt>已流逝</dt>
                      <dd>{{ formatDisorderSeconds(ctx.selectedDisorderBreakdown.elapsed) }} 秒</dd>
                    </div>
                    <div>
                      <dt>剩余时间 T</dt>
                      <dd>
                        {{ formatDisorderSeconds(ctx.selectedDisorderBreakdown.duration) }} -
                        {{ formatDisorderSeconds(ctx.selectedDisorderBreakdown.elapsed) }} =
                        {{ formatDisorderSeconds(ctx.selectedDisorderBreakdown.remaining) }} 秒
                      </dd>
                    </div>
                  </dl>

                  <div class="disorder-explanation-formula" aria-label="紊乱倍率推导">
                    <p>
                      <span>可结算段数</span>
                      <strong>{{ disorderTickFormula(ctx.selectedDisorderBreakdown) }}</strong>
                    </p>
                    <p>
                      <span>{{ ctx.selectedDisorderBreakdown.hasBaseMultiplierBonus || ctx.selectedDisorderBreakdown.hasTypeScale || ctx.selectedDisorderBreakdown.hasDamageScale ? "基础紊乱倍率" : "当前倍率" }}</span>
                      <strong>{{ formatDisorderMultiplier(ctx.selectedDisorderBreakdown.fixedMultiplier) }} + {{ ctx.selectedDisorderBreakdown.tickCount }} × {{ formatDisorderMultiplier(ctx.selectedDisorderBreakdown.tickMultiplier) }} = {{ formatDisorderMultiplier(ctx.selectedDisorderBreakdown.baseMultiplier) }}</strong>
                    </p>
                    <p v-if="ctx.selectedDisorderBreakdown.hasBaseMultiplierBonus">
                      <span>紊乱倍率加算</span>
                      <strong>{{ formatDisorderMultiplier(ctx.selectedDisorderBreakdown.baseMultiplier) }} + {{ formatDisorderMultiplier(ctx.selectedDisorderBreakdown.baseMultiplierBonus) }} = {{ formatDisorderMultiplier(ctx.selectedDisorderBreakdown.effectiveBaseMultiplier) }}</strong>
                    </p>
                    <p v-if="ctx.selectedDisorderBreakdown.hasTypeScale">
                      <span>极性紊乱倍率</span>
                      <strong>{{ formatDisorderMultiplier(ctx.selectedDisorderBreakdown.effectiveBaseMultiplier) }} × {{ formatDisorderMultiplier(ctx.selectedDisorderBreakdown.typeScale) }} = {{ formatDisorderMultiplier(ctx.selectedDisorderBreakdown.typeAdjustedMultiplier) }}</strong>
                    </p>
                    <p v-if="ctx.selectedDisorderBreakdown.hasPolarizedAdditional">
                      <span>极性紊乱附加精通倍率</span>
                      <strong>+ 异常精通 × {{ formatDisorderMultiplier(ctx.selectedDisorderBreakdown.polarizedAdditionalMultiplier) }}{{ ctx.selectedDisorderBreakdown.polarizedAdditionalSourceLabel ? `（${ctx.selectedDisorderBreakdown.polarizedAdditionalSourceLabel}）` : "" }}</strong>
                    </p>
                    <p v-if="ctx.selectedDisorderBreakdown.hasDamageScale">
                      <span>事件比例折算</span>
                      <strong>{{ formatDisorderMultiplier(ctx.selectedDisorderBreakdown.typeAdjustedMultiplier) }} × {{ formatDisorderMultiplier(ctx.selectedDisorderBreakdown.damageScale) }} = {{ formatDisorderMultiplier(ctx.selectedDisorderBreakdown.currentMultiplier) }}</strong>
                    </p>
                  </div>

                  <div class="disorder-explanation-notes">
                    <p>结算间隔：灼烧、侵蚀每0.5秒一段；感电、畏缩、霜寒、烈霜霜寒每1秒一段。</p>
                    <p v-for="note in ctx.selectedDisorderBreakdown.modifierNotes" :key="note">{{ note }}</p>
                  </div>
                </section>

                <section
                  v-if="ctx.selectedTurbulenceBreakdown"
                  class="disorder-explanation turbulence-explanation"
                  aria-labelledby="turbulence-explanation-title"
                >
                  <div class="disorder-explanation-head">
                    <Info :size="19" aria-hidden="true" />
                    <div>
                      <strong id="turbulence-explanation-title">乱流倍率说明</strong>
                      <p>乱流结算所选原异常，伤害使用当前非风属性角色的面板；风属性代理人面板不参与该事件的计算。</p>
                      <p>当前按每 {{ formatDisorderSeconds(ctx.selectedTurbulenceBreakdown.tickIntervalSeconds) }} 秒结算一段，已流逝时间会按该间隔就近取整。</p>
                    </div>
                  </div>
                  <div class="disorder-explanation-formula" aria-label="乱流倍率推导">
                    <p><span>剩余时间 T</span><strong>{{ formatDisorderSeconds(ctx.selectedTurbulenceBreakdown.duration) }} - {{ formatDisorderSeconds(ctx.selectedTurbulenceBreakdown.elapsed) }} = {{ formatDisorderSeconds(ctx.selectedTurbulenceBreakdown.remaining) }} 秒</strong></p>
                    <p><span>可结算段数</span><strong>{{ disorderTickFormula(ctx.selectedTurbulenceBreakdown) }}</strong></p>
                    <p><span>基础乱流倍率</span><strong>{{ formatDisorderMultiplier(ctx.selectedTurbulenceBreakdown.fixedMultiplier) }} + {{ ctx.selectedTurbulenceBreakdown.tickCount }} × {{ formatDisorderMultiplier(ctx.selectedTurbulenceBreakdown.tickMultiplier) }} = {{ formatDisorderMultiplier(ctx.selectedTurbulenceBreakdown.baseMultiplier) }}</strong></p>
                    <p><span>当前倍率</span><strong>({{ formatDisorderMultiplier(ctx.selectedTurbulenceBreakdown.baseMultiplier) }}{{ ctx.selectedTurbulenceBreakdown.baseMultiplierBonus ? ` + ${formatDisorderMultiplier(ctx.selectedTurbulenceBreakdown.baseMultiplierBonus)}` : "" }}) × {{ formatDisorderMultiplier(ctx.selectedTurbulenceBreakdown.damageScale) }} = {{ formatDisorderMultiplier(ctx.selectedTurbulenceBreakdown.currentMultiplier) }}</strong></p>
                  </div>
                  <div class="disorder-explanation-notes"><p>最终伤害使用“异常增伤区 + 乱流增伤区”，并保留异常暴击区与异常爆伤区。</p></div>
                </section>

                <section
                  v-if="ctx.selectedReleaseBreakdown"
                  class="disorder-explanation release-explanation"
                  aria-labelledby="release-explanation-title"
                >
                  <div class="disorder-explanation-head">
                    <Info :size="19" aria-hidden="true" />
                    <div>
                      <strong id="release-explanation-title">异放倍率说明</strong>
                      <p v-if="ctx.isVelinaRelease">使用维琳娜当前面板结算风属性异放，倍率由所选异放来源决定。</p>
                      <p v-else-if="isFioniReleaseSourceLocked(ctx.agent)">使用菲欧妮当前面板结算所选属性异放，技能倍率随工作台对应技能等级更新。</p>
                      <p v-else>{{ ctx.selectedReleaseBreakdown.sourceLabel }}提供原异常单次倍率与伤害快照，{{ ctx.selectedReleaseBreakdown.triggerLabel }}提供角色专属异放倍率。</p>
                      <p v-if="ctx.releaseSourceLocked">{{ ARIA_RELEASE_CORE_DESCRIPTION }}</p>
                    </div>
                  </div>
                  <dl class="disorder-explanation-metrics release-explanation-metrics">
                    <div><dt>{{ ctx.selectedReleaseBreakdown.conversionSourceLabel }}</dt><dd>{{ formatReleaseValue(ctx.selectedReleaseBreakdown.conversionSourceValue) }}{{ ctx.selectedReleaseBreakdown.conversionSourceUnit === "percent" ? "%" : "" }}</dd></div>
                    <div v-if="ctx.selectedReleaseBreakdown.hasProficiencyYieldModifier"><dt>异放精通收益修正</dt><dd>× {{ formatReleaseValue(ctx.selectedReleaseBreakdown.proficiencyYieldFactor) }}</dd></div>
                    <div v-if="ctx.selectedReleaseBreakdown.hasStunnedRatio"><dt>异放失衡倍率修正</dt><dd>× {{ formatReleaseValue(ctx.selectedReleaseBreakdown.stunnedRatio) }}</dd></div>
                    <div><dt>异放最终倍率</dt><dd>{{ formatDisorderMultiplier(ctx.selectedReleaseBreakdown.currentMultiplier) }}</dd></div>
                  </dl>
                </section>

                <section v-if="ctx.selectedEvent?.kind === 'skillGroup'" class="skill-group-child-preview" aria-label="预设组合内技能只读预览">
                  <div class="skill-group-child-preview-head">
                    <strong>组内技能（只读）</strong>
                    <span>按当前预设组合次数 ×{{ eventCount(ctx.selectedEvent) }} 展示合计次数</span>
                  </div>
                  <div v-if="!ctx.selectedSkillGroup()" class="skill-group-child-preview-empty">未找到预设组合</div>
                  <div v-else-if="!ctx.skillGroupChildEvents().length" class="skill-group-child-preview-empty">组内暂无事件</div>
                  <ol v-else class="skill-group-child-list">
                    <li v-for="(childEvent, index) in ctx.skillGroupChildEvents()" :key="childEvent.id ?? index" class="skill-group-child-item">
                      <span class="skill-group-child-order">#{{ index + 1 }}</span>
                      <span class="skill-group-child-copy">
                        <strong>{{ ctx.skillGroupChildTitle(childEvent) }}</strong>
                        <small>当前倍率 {{ ctx.eventMultiplierText(childEvent) }} · 组内次数 ×{{ eventCount(childEvent) }} · 当前合计 ×{{ ctx.skillGroupChildTotalCount(childEvent) }} · {{ eventStunLabel(ctx.selectedEvent) }}</small>
                      </span>
                    </li>
                  </ol>
                </section>
              </template>
            </div>
          </NScrollbar>
        </div>
      </div>
    </section>
  </div>
</template>
