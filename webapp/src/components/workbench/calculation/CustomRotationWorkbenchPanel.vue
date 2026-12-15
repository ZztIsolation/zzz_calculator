<script setup lang="ts">
import { WIND_TURBULENCE_NOTICE } from "@core/anomalySettlement.js"
import { NButton, NInputNumber, NRadioButton, NRadioGroup, NScrollbar, NSelect, NSwitch, NTag } from "naive-ui"
import { AlertTriangle, ArrowDown, ArrowLeft, ArrowUp, ChevronDown, Copy, Info, MoreHorizontal, Pencil, Plus, RefreshCcw, Trash2, X } from "lucide-vue-next"
import LuminescenceEventEditor from "@/components/LuminescenceEventEditor.vue"
import SkillCatalogPanel from "@/components/SkillCatalogPanel.vue"
import { damageEventKindLabel, damageEventSubjectLabel, labelOf } from "@/utils/format"
import { normalizeElapsedSeconds } from "@core/damageEventMultipliers.js"
import { isFioniReleaseSourceLocked, isReleaseSettlement } from "@core/anomalyRelease.js"
import { isLuminescenceSettlement } from "@core/luminescence.js"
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
  isDirectSkillEvent,
  polarizedDisorderSkillValue,
  releaseSnapshotTime,
  skillGroupEventCount,
  skillGroupLabel,
} from "./calculationConfigHelpers"

defineProps<{
  ctx: CalculationConfigPanelContext
}>()
</script>

<template>
  <div
    class="calc-custom-shell"
    :class="{
      'is-side-by-side': ctx.customRightPane !== 'closed' && ctx.canSideBySide,
      'is-single-right': ctx.isSinglePaneRightActive,
    }"
    data-testid="custom-rotation-workbench"
  >
    <section
      v-show="!ctx.isSinglePaneRightActive"
      class="calc-custom-table-pane"
      data-testid="custom-rotation-table-pane"
    >
      <div class="calc-custom-toolbar">
        <div class="calc-custom-toolbar-left">
          <h3 class="panel-title">自定义循环</h3>
          <NTag round size="small">{{ ctx.draft.events?.length ?? 0 }} 项</NTag>
          <span v-if="ctx.forkNoticeVisible" class="calc-fork-pill" data-testid="calc-fork-notice">已复制默认方案</span>
        </div>
        <div
          v-if="!(ctx.draft.events ?? []).some(isLuminescenceSettlement)"
          class="calc-custom-toolbar-actions"
        >
          <button
            type="button"
            class="calc-header-add-btn calc-header-add-btn--primary"
            :class="{ 'is-open': ctx.customRightPane === 'catalog' }"
            data-testid="custom-add-skill-btn"
            @click="ctx.openAddSkillCatalog"
          >
            <Plus :size="13" aria-hidden="true" />
            <span>{{ ctx.customAddSkillLabel }}</span>
          </button>
          <button
            :ref="ctx.setAnomalyBtnRef"
            type="button"
            class="calc-header-add-btn"
            :class="{ 'is-open': ctx.headerMenuOpen === 'anomaly' }"
            data-calc-menu-trigger
            data-testid="custom-add-anomaly-btn"
            @click="ctx.toggleHeaderMenu('anomaly', ctx.anomalyBtnRef)"
          >
            <span>异常</span>
            <ChevronDown :size="13" aria-hidden="true" />
          </button>
          <button
            v-if="ctx.hasSkillGroups"
            :ref="ctx.setPresetBtnRef"
            type="button"
            class="calc-header-add-btn"
            :class="{ 'is-open': ctx.headerMenuOpen === 'preset' }"
            data-calc-menu-trigger
            data-testid="custom-add-preset-btn"
            @click="ctx.toggleHeaderMenu('preset', ctx.presetBtnRef)"
          >
            <span>{{ ctx.skillGroups.length === 1 ? `预设：${skillGroupLabel(ctx.skillGroups[0])}` : `预设组合 ${ctx.skillGroups.length}` }}</span>
            <ChevronDown :size="13" aria-hidden="true" />
          </button>
          <div
            v-if="(ctx.draft.events?.length ?? 0) > 1"
            class="calc-bulk-stun-actions"
          >
            <NButton size="tiny" quaternary data-testid="calc-bulk-stun-on" @click="ctx.setAllEventsStunned(true)">全失衡</NButton>
            <NButton size="tiny" quaternary data-testid="calc-bulk-stun-off" @click="ctx.setAllEventsStunned(false)">全非失衡</NButton>
          </div>
        </div>
      </div>

      <div v-if="ctx.isVelinaRelease" class="calculation-turbulence-note calc-custom-turbulence-note" data-testid="velina-turbulence-note">
        {{ WIND_TURBULENCE_NOTICE }}
      </div>

      <div v-if="ctx.draft.events?.length" class="calc-custom-table-head" aria-hidden="true">
        <span>#</span>
        <span>招式 / 事件</span>
        <span class="calc-col-num">倍率</span>
        <span class="calc-col-center">次数</span>
        <span class="calc-col-center">失衡</span>
        <span class="calc-col-right">操作</span>
      </div>

      <div class="calc-rail-scroll">
        <NScrollbar class="calc-pane-scrollbar">
          <div v-if="ctx.draft.events?.length" class="calculation-event-list calc-custom-list">
            <article
              v-for="(event, index) in ctx.draft.events"
              :key="event.id"
              :data-event-id="event.id"
              class="calculation-event-list-item calc-custom-row"
              :class="{
                active: ctx.customRightPane === 'edit' && ctx.isEventActive(event),
                'is-anchor': ctx.insertAnchorEventId === event.id && ctx.customRightPane === 'catalog',
                'has-warning': ctx.warningsForEvent(event).length > 0,
              }"
            >
              <span class="calc-row-idx">#{{ index + 1 }}</span>

              <button
                type="button"
                class="calc-row-edit-trigger calculation-event-select"
                :data-testid="`custom-event-edit-${index}`"
                :title="`${ctx.eventListTitle(event)}（点击编辑或更换）`"
                @click="ctx.openEditEvent(event.id)"
              >
                <span class="calc-row-title-line">
                  <strong class="calc-row-name">{{ ctx.eventListTitle(event) }}</strong>
                  <span v-if="ctx.nonDefaultCritTag(event)" class="calc-row-crit-tag">{{ ctx.nonDefaultCritTag(event) }}</span>
                  <span
                    v-if="ctx.warningsForEvent(event).length"
                    class="calc-row-warn-dot"
                    :title="ctx.warningsForEvent(event).join('；')"
                    aria-label="该项存在待修正参数"
                  >
                    <AlertTriangle :size="12" aria-hidden="true" />
                  </span>
                  <Pencil :size="11" class="calc-row-edit-icon" aria-hidden="true" />
                </span>
                <small v-if="ctx.customEventDetailMeta(event)" class="calc-row-meta">{{ ctx.customEventDetailMeta(event) }}</small>
              </button>

              <span class="calc-row-mult calc-col-num">
                {{ event.kind === 'skillGroup' ? `${skillGroupEventCount(ctx.selectedSkillGroup(event))} 项` : ctx.eventMultiplierText(event) }}
              </span>

              <div class="calc-row-count">
                <template v-if="!isLuminescenceSettlement(event)">
                  <button
                    type="button"
                    class="calc-step-btn"
                    aria-label="减少次数"
                    :disabled="Number(event.count ?? 1) <= ctx.selectedEventCountLimits(event).min"
                    @click.stop="ctx.stepEventCount(event, -1)"
                  >−</button>
                  <input
                    type="number"
                    class="calc-step-input"
                    aria-label="事件次数"
                    :min="ctx.selectedEventCountLimits(event).min"
                    :max="ctx.selectedEventCountLimits(event).max ?? undefined"
                    :step="ctx.selectedEventCountLimits(event).step"
                    :value="eventCount(event)"
                    @change="ctx.setEventCountById(event, ($event.target as HTMLInputElement).value)"
                    @click.stop
                  >
                  <button
                    type="button"
                    class="calc-step-btn"
                    aria-label="增加次数"
                    :disabled="ctx.selectedEventCountLimits(event).max !== null && Number(event.count ?? 1) >= Number(ctx.selectedEventCountLimits(event).max)"
                    @click.stop="ctx.stepEventCount(event, 1)"
                  >+</button>
                </template>
                <span v-else class="muted">—</span>
              </div>

              <div class="calc-row-stun-cell">
                <button
                  v-if="!isLuminescenceSettlement(event)"
                  type="button"
                  class="calc-row-stun"
                  :class="{ 'is-stunned': eventStunValue(event) }"
                  :aria-pressed="eventStunValue(event)"
                  :data-testid="`custom-event-stun-${index}`"
                  @click.stop="ctx.toggleEventStun(event)"
                >
                  {{ eventStunLabel(event) }}
                </button>
                <span v-else class="muted">—</span>
              </div>

              <div class="calc-row-actions">
                <span v-if="(ctx.draft.events?.length ?? 0) > 1" class="calc-row-move-btns">
                  <NButton
                    circle
                    quaternary
                    size="tiny"
                    :disabled="index === 0"
                    title="上移目标事件"
                    aria-label="上移目标事件"
                    @click.stop="ctx.moveEvent(event.id, -1)"
                  >
                    <template #icon><ArrowUp :size="13" /></template>
                  </NButton>
                  <NButton
                    circle
                    quaternary
                    size="tiny"
                    :disabled="index === (ctx.draft.events?.length ?? 0) - 1"
                    title="下移目标事件"
                    aria-label="下移目标事件"
                    @click.stop="ctx.moveEvent(event.id, 1)"
                  >
                    <template #icon><ArrowDown :size="13" /></template>
                  </NButton>
                </span>
                <NButton
                  v-if="!isLuminescenceSettlement(event)"
                  circle
                  quaternary
                  size="tiny"
                  title="复制目标事件"
                  aria-label="复制目标事件"
                  @click.stop="ctx.duplicateEvent(event.id)"
                >
                  <template #icon><Copy :size="13" /></template>
                </NButton>
                <NButton
                  circle
                  quaternary
                  size="tiny"
                  data-calc-menu-trigger
                  title="更多操作"
                  aria-label="更多操作"
                  :data-testid="`custom-event-more-${index}`"
                  @click.stop="ctx.toggleRowActionMenu(event.id, $event)"
                >
                  <template #icon><MoreHorizontal :size="14" /></template>
                </NButton>
              </div>
            </article>
          </div>
          <div v-else class="calculation-event-empty calc-custom-empty" data-testid="calc-empty-custom-state">
            <strong>当前循环为空</strong>
            <p>从右侧招式目录点击添加招式，或点击上方「异常」{{ ctx.hasSkillGroups ? '、「预设组合」' : '' }}开始构建。</p>
            <NButton v-if="ctx.customRightPane === 'closed'" size="small" type="primary" @click="ctx.openAddSkillCatalog">打开招式目录</NButton>
          </div>
        </NScrollbar>
      </div>
    </section>

    <!-- 单一等宽右侧面板：目录态 ↔ 编辑态原位切换 -->
    <aside
      v-if="ctx.customRightPane !== 'closed'"
      class="calc-custom-side-pane"
      data-testid="custom-right-pane"
    >
      <!-- 右栏状态 A：添加招式目录（v-show 保留搜索、分类与滚动位置） -->
      <div v-show="ctx.customRightPane === 'catalog'" :inert="ctx.customRightPane !== 'catalog' || undefined" class="calc-side-inner" data-testid="custom-catalog-pane">
        <header class="calc-side-head">
          <div class="calc-side-head-main">
            <button
              v-if="ctx.isSinglePaneRightActive && (ctx.draft.events?.length ?? 0) > 0"
              type="button"
              class="calc-side-back-btn"
              @click="ctx.closeCustomRightPane"
            >
              <ArrowLeft :size="13" aria-hidden="true" />
              <span>返回列表 ({{ ctx.draft.events?.length ?? 0 }})</span>
            </button>
            <strong class="calc-side-title">添加{{ ctx.customAddSkillLabel }}</strong>
            <span v-if="ctx.insertAnchorIndex >= 0" class="calc-insert-anchor-pill" data-testid="custom-insert-anchor">
              插在第 #{{ ctx.insertAnchorIndex + 1 }} 项后
              <button type="button" aria-label="改回添加到末尾" @click="ctx.insertAnchorEventId = null">×</button>
            </span>
            <span v-else class="calc-side-sub">添加到末尾</span>
          </div>
          <button
            v-if="(ctx.draft.events?.length ?? 0) > 0 && !ctx.isSinglePaneRightActive"
            type="button"
            class="calc-side-close-btn"
            title="收起目录恢复全宽"
            aria-label="收起招式目录"
            data-testid="custom-catalog-close-btn"
            @click="ctx.closeCustomRightPane"
          >
            <X :size="14" aria-hidden="true" />
          </button>
        </header>

        <div class="calc-side-catalog-body">
          <SkillCatalogPanel
            v-if="ctx.skillCategoryOptions.length"
            :ref="ctx.setSkillCatalogRef"
            :skill-catalog="ctx.skillCatalog"
            :skill-levels="ctx.skillLevels"
            mode="add"
            @pick="ctx.addSkillFromCatalog"
          />
          <div v-else class="calc-catalog-fallback">
            <p>当前角色暂无技能倍率表，可直接添加一条手填倍率事件后再编辑倍率。</p>
            <NButton size="small" type="primary" @click="ctx.addEvent(ctx.primarySkillEventKind)">添加手填倍率技能</NButton>
          </div>
        </div>
      </div>

      <!-- 右栏状态 B：编辑第 #N 项 -->
      <div v-if="ctx.customRightPane === 'edit' && ctx.selectedEvent" class="calc-side-inner" data-testid="custom-edit-pane">
        <header class="calc-side-head">
          <div class="calc-side-head-main">
            <button
              type="button"
              class="calc-side-back-btn"
              data-testid="custom-edit-back-btn"
              @click="ctx.closeCustomRightPane"
            >
              <ArrowLeft :size="13" aria-hidden="true" />
              <span>{{ ctx.customEditReturnPane === 'catalog' ? '返回目录' : '返回列表' }}</span>
            </button>
            <strong
              class="calc-side-title"
              :title="ctx.eventTitle(ctx.selectedEvent)"
            >#{{ Math.max(1, (ctx.draft.events ?? []).findIndex((e: any) => e.id === ctx.selectedEvent?.id) + 1) }} {{ isDirectSkillEvent(ctx.selectedEvent) ? damageEventKindLabel(ctx.selectedEvent) : ctx.eventTitle(ctx.selectedEvent) }}</strong>
          </div>
          <NButton
            circle
            quaternary
            size="tiny"
            type="error"
            title="删除目标事件"
            aria-label="删除目标事件"
            @click="ctx.removeEvent(ctx.selectedEvent.id)"
          >
            <template #icon><Trash2 :size="13" /></template>
          </NButton>
        </header>

        <!-- 普通/贯穿/锐化技能编辑：顶部暴击模式 + 下方同源中文分组招式目录（点替换） -->
        <div v-if="isDirectSkillEvent(ctx.selectedEvent)" class="calc-side-skill-edit">
          <div class="calc-side-skill-params">
            <div class="calc-side-current-skill">
              <span class="calc-side-current-label">当前招式</span>
              <strong :title="ctx.eventListTitle(ctx.selectedEvent)">{{ ctx.eventListTitle(ctx.selectedEvent) }}</strong>
              <span class="calc-side-current-mult">{{ ctx.eventMultiplierText(ctx.selectedEvent) }}</span>
            </div>
            <div class="calc-side-skill-controls">
              <div class="calc-side-inline-field">
                <span>暴击模式</span>
                <NSelect
                  size="small"
                  :value="ctx.selectedEvent?.critMode ?? 'expected'"
                  :options="critOptionsForEvent(ctx.selectedEvent)"
                  aria-label="暴击模式"
                  @update:value="ctx.updateSelectedEvent({ critMode: $event })"
                />
              </div>
              <div v-if="!ctx.skillCategoryOptions.length" class="calc-side-inline-field">
                <span>技能倍率%</span>
                <NInputNumber
                  size="small"
                  :value="ctx.selectedEvent?.skillMultiplier ?? 100"
                  :min="0"
                  :step="0.1"
                  aria-label="技能倍率百分比"
                  @update:value="ctx.updateSelectedEvent({ skillMultiplier: Number($event ?? 0) })"
                />
              </div>
            </div>
          </div>
          <SkillCatalogPanel
            v-if="ctx.skillCategoryOptions.length"
            :skill-catalog="ctx.skillCatalog"
            :skill-levels="ctx.skillLevels"
            mode="replace"
            :active-skill-ref="ctx.selectedEvent?.skillRef"
            @pick="ctx.applySkill"
          />
        </div>

        <!-- 异常 / 紊乱 / 乱流 / 异放 / 耀变 / 预设组合编辑 -->
        <div v-else class="calc-editor-scroll">
          <NScrollbar class="calc-pane-scrollbar">
            <div class="calc-editor-body calc-editor-body--compact section-band">
              <div
                v-if="ctx.selectedEvent?.kind === 'anomaly'"
                class="calculation-settlement-selector calculation-settlement-selector--side"
                data-testid="anomaly-settlement-selector"
              >
                <strong class="calculation-settlement-label">结算类型</strong>
                <NRadioGroup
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
                class="calculation-editor-grid calc-fields-grid calc-fields-grid--side ui-field-grid"
                :class="{ 'calculation-editor-grid--release': isReleaseSettlement(ctx.selectedEvent) }"
                data-layout-surface="calculation-fields"
              >
                <div
                  class="calc-field calculation-editor-field calculation-editor-field-short ui-field"
                  :class="{ 'calculation-skill-group-count-field': ctx.selectedEvent?.kind === 'skillGroup' }"
                  data-layout-field
                >
                  <span class="metric-title">次数</span>
                  <div class="metric-value">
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
                </div>
                <div class="calc-field calculation-editor-field calculation-editor-field-short ui-field" data-layout-field="event-stunned">
                  <span class="metric-title">是否失衡</span>
                  <div class="metric-value calculation-event-stun-value">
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
                </div>
                <div v-if="ctx.selectedEvent?.kind !== 'skillGroup'" class="calc-field calculation-editor-field calculation-editor-field-short ui-field" data-layout-field="event-multiplier">
                  <span class="metric-title">当前倍率</span>
                  <div class="metric-value"><span class="calculation-readonly-value calculation-current-multiplier">{{ ctx.eventMultiplierText(ctx.selectedEvent) }}</span></div>
                </div>
                <div v-if="ctx.anomalyCritModeAvailable(ctx.selectedEvent)" class="calc-field calculation-editor-field calculation-editor-field-short ui-field" data-layout-field>
                  <span class="metric-title">暴击模式</span>
                  <div class="metric-value">
                    <NSelect
                      size="small"
                      :value="ctx.selectedEvent?.critMode ?? 'expected'"
                      :options="critOptionsForEvent(ctx.selectedEvent)"
                      aria-label="暴击模式"
                      @update:value="ctx.updateSelectedEvent({ critMode: $event })"
                    />
                  </div>
                </div>
                <div v-if="ctx.selectedEvent?.kind === 'skillGroup'" class="calc-field calculation-editor-field calculation-editor-field-wide calculation-skill-group-select-field ui-field ui-field--full" data-layout-field>
                  <span class="metric-title">预设组合</span>
                  <div class="metric-value">
                    <NSelect size="small" :value="ctx.selectedEvent?.skillGroupId" :options="ctx.skillGroupOptions" aria-label="技能组" @update:value="ctx.updateSelectedSkillGroup(String($event))" />
                  </div>
                </div>
                <div v-if="ctx.selectedEvent?.kind === 'anomaly' && ctx.selectedEvent?.settlementType !== 'disorder' && ctx.selectedEvent?.settlementType !== 'turbulence' && !(isReleaseSettlement(ctx.selectedEvent) && ctx.isVelinaRelease)" class="calc-field calculation-editor-field calculation-editor-field-wide ui-field ui-field--full" data-layout-field>
                  <span class="metric-title">{{ isReleaseSettlement(ctx.selectedEvent) ? '原异常' : '异常类型' }}</span>
                  <div class="metric-value">
                    <span v-if="isReleaseSettlement(ctx.selectedEvent) && ctx.releaseSourceLocked" class="calculation-readonly-value">{{ ctx.selectedAnomalyEffectLabel(ctx.selectedEvent) }}</span>
                    <NSelect v-else size="small" :value="ctx.selectedAnomalyEffectValue(ctx.selectedEvent)" :options="ctx.anomalyOptionsFor(ctx.selectedEvent)" :aria-label="isReleaseSettlement(ctx.selectedEvent) ? '异放原异常' : '异常类型'" @update:value="ctx.updateSelectedEvent({ anomalyEffect: $event, anomalyVariant: !isReleaseSettlement(ctx.selectedEvent) && $event === 'assault' ? (ctx.selectedEvent?.anomalyVariant ?? 'normal') : undefined }, { clearLabel: true })" />
                  </div>
                </div>
                <div v-if="ctx.selectedEvent?.kind === 'anomaly' && ctx.selectedEvent?.settlementType === 'attribute'" class="calc-field calculation-editor-field calculation-editor-field-short ui-field" data-layout-field>
                  <span class="metric-title">触发次数</span>
                  <div class="metric-value">
                    <NInputNumber size="small" :value="ctx.selectedEvent?.procCount ?? 1" :min="0" :step="1" aria-label="异常触发次数" @update:value="ctx.updateSelectedEvent({ procCount: Number($event ?? 1) })" />
                  </div>
                </div>
                <div v-if="ctx.selectedEvent?.kind === 'anomaly' && ctx.selectedEvent?.settlementType === 'attribute'" class="calc-field calculation-editor-field calculation-editor-field-medium ui-field" data-layout-field>
                  <span class="metric-title">异常形态</span>
                  <div class="metric-value">
                    <NSelect size="small" :value="ctx.selectedEvent?.anomalyVariant ?? 'normal'" :options="anomalyVariantOptions" aria-label="异常形态" @update:value="ctx.updateSelectedEvent({ anomalyVariant: $event, procCount: ctx.selectedEvent?.procCount ?? 1 })" />
                  </div>
                </div>
                <div v-if="ctx.selectedEvent?.kind === 'anomaly' && ctx.selectedEvent?.settlementType === 'attribute' && Array.isArray(ctx.selectedEvent?.buildupContributors) && ctx.selectedEvent.buildupContributors.length" class="calc-field calculation-editor-field calculation-editor-field-wide ui-field ui-field--full" data-layout-field="buildup-contributors">
                  <span class="metric-title">积蓄技能占比</span>
                  <div class="metric-value">
                    <span class="calculation-readonly-value">{{ ctx.selectedEvent.buildupContributors.map((item: any) => `${damageEventSubjectLabel({ kind: 'direct', skillRef: item.skillRef }, ctx.meta, ctx.skillCatalog)} ${Math.round(Number(item.share ?? 0) * 1000) / 10}%`).join(' / ') }}</span>
                  </div>
                </div>
                <div v-if="ctx.selectedEvent?.kind === 'anomaly' && ctx.selectedEvent?.settlementType === 'turbulence'" class="calc-field calculation-editor-field calculation-editor-field-wide ui-field ui-field--full" data-layout-field="turbulence-source">
                  <span class="metric-title">原异常</span>
                  <div class="metric-value">
                    <NSelect size="small" :value="ctx.selectedTurbulenceEffectValue(ctx.selectedEvent)" :options="ctx.turbulenceOptionsFor(ctx.selectedEvent)" aria-label="乱流原异常" @update:value="ctx.updateTurbulenceEffect(String($event))" />
                  </div>
                </div>
                <div v-if="ctx.selectedEvent?.kind === 'anomaly' && ctx.selectedEvent?.settlementType === 'turbulence'" class="calc-field calculation-editor-field calculation-editor-field-short ui-field" data-layout-field="turbulence-elapsed-seconds">
                  <span class="metric-title">已流逝时间</span>
                  <div class="metric-value">
                    <NInputNumber size="small" :value="Number(ctx.selectedEvent?.elapsedSeconds ?? 0)" :min="0" :step="ctx.turbulenceElapsedStep(ctx.selectedEvent)" :precision="ctx.turbulenceElapsedPrecision(ctx.selectedEvent)" aria-label="乱流已流逝时间" @update:value="ctx.updateSelectedEvent({ elapsedSeconds: normalizeElapsedSeconds($event, Number.POSITIVE_INFINITY, ctx.turbulenceElapsedStep(ctx.selectedEvent)) })" />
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
                <div v-if="isReleaseSettlement(ctx.selectedEvent) && ctx.isVelinaRelease" class="calc-field calculation-editor-field calculation-editor-field-wide ui-field ui-field--full" data-layout-field="velina-release-source">
                  <span class="metric-title">异放来源</span>
                  <div class="metric-value">
                    <NSelect size="small" :value="ctx.selectedEvent?.releaseSource ?? 'broad_vortex'" :options="ctx.velinaReleaseSourceOptions" aria-label="异放来源" @update:value="ctx.updateSelectedEvent({ releaseSource: String($event), anomalyEffect: 'wind_corrosion' }, { clearLabel: true })" />
                  </div>
                </div>
                <div v-if="isReleaseSettlement(ctx.selectedEvent) && !ctx.isVelinaRelease && !isFioniReleaseSourceLocked(ctx.agent)" class="calc-field calculation-editor-field calculation-editor-field-wide ui-field ui-field--full" data-layout-field="release-source">
                  <span class="metric-title">原异常施加者</span>
                  <div class="metric-value">
                    <span v-if="ctx.releaseSourceLocked" class="calculation-readonly-value release-source-readonly">
                      <strong>{{ ctx.agentLabel(ctx.selectedEvent?.anomalySource?.actorRef?.agentId) }}</strong>
                      <small>当前面板实时读取</small>
                    </span>
                    <NSelect v-else size="small" :value="ctx.selectedEvent?.anomalySource?.actorRef?.agentId" :options="ctx.releaseSourceOptions" filterable aria-label="原异常施加者" @update:value="ctx.updateReleaseSourceAgent(String($event))" />
                  </div>
                </div>
                <div v-if="isReleaseSettlement(ctx.selectedEvent) && !ctx.isVelinaRelease && ctx.releaseProfiles.length > 1" class="calc-field calculation-editor-field calculation-editor-field-wide ui-field ui-field--full" :data-layout-field="isFioniReleaseSourceLocked(ctx.agent) ? 'fioni-release-profile' : 'release-profile'">
                  <span class="metric-title">{{ isFioniReleaseSourceLocked(ctx.agent) ? '异放来源' : '倍率方案' }}</span>
                  <div class="metric-value">
                    <NSelect size="small" :value="ctx.selectedEvent?.triggerActorRef?.profileId" :options="ctx.releaseProfileOptions" :aria-label="isFioniReleaseSourceLocked(ctx.agent) ? '菲欧妮异放来源' : '异放倍率方案'" @update:value="ctx.updateReleaseProfile(String($event))" />
                  </div>
                </div>
                <div v-if="isReleaseSettlement(ctx.selectedEvent) && !ctx.isVelinaRelease && !ctx.releaseSourceReadOnly" class="calc-field calculation-editor-field calculation-editor-field-wide ui-field ui-field--full" data-layout-field="release-snapshot">
                  <span class="metric-title">来源快照</span>
                  <div class="metric-value release-snapshot-value">
                    <span class="calculation-readonly-value">{{ releaseSnapshotTime(ctx.selectedEvent?.anomalySource?.snapshot) }}</span>
                    <NButton v-if="ctx.selectedEvent?.anomalySource?.snapshot" quaternary circle size="tiny" title="刷新来源快照" aria-label="刷新来源快照" @click="ctx.refreshReleaseSourceSnapshot">
                      <template #icon><RefreshCcw :size="14" /></template>
                    </NButton>
                  </div>
                </div>
                <div v-if="ctx.selectedEvent?.kind === 'disorder' || ctx.selectedEvent?.settlementType === 'disorder'" class="calc-field calculation-editor-field calculation-editor-field-wide ui-field ui-field--full" data-layout-field>
                  <span class="metric-title">原异常</span>
                  <div class="metric-value">
                    <NSelect size="small" :value="ctx.selectedDisorderEffectValue(ctx.selectedEvent)" :options="ctx.disorderOptionsFor(ctx.selectedEvent)" aria-label="紊乱原异常" @update:value="ctx.updateDisorderEffect(String($event))" />
                  </div>
                </div>
                <div v-if="ctx.selectedEvent?.kind === 'disorder' || ctx.selectedEvent?.settlementType === 'disorder'" class="calc-field calculation-editor-field calculation-editor-field-medium ui-field" data-layout-field>
                  <span class="metric-title">紊乱类型</span>
                  <div class="metric-value">
                    <NSelect size="small" :value="ctx.selectedEvent?.disorderType ?? 'normal'" :options="disorderTypeOptions" aria-label="紊乱类型" @update:value="ctx.updateDisorderType(String($event))" />
                  </div>
                </div>
                <div v-if="(ctx.selectedEvent?.kind === 'disorder' || ctx.selectedEvent?.settlementType === 'disorder') && ctx.selectedEvent?.disorderType === 'polarized'" class="calc-field calculation-editor-field calculation-editor-field-short ui-field" data-layout-field="polarized-ratio">
                  <span class="metric-title">极性比例 (%)</span>
                  <div class="metric-value">
                    <NInputNumber size="small" :value="ctx.selectedEvent?.polarizedRatioPct ?? null" :min="0.1" :step="5" placeholder="25" clearable aria-label="极性紊乱比例" @update:value="ctx.updatePolarizedRatioPct($event)" />
                  </div>
                </div>
                <div v-if="(ctx.selectedEvent?.kind === 'disorder' || ctx.selectedEvent?.settlementType === 'disorder') && ctx.selectedEvent?.disorderType === 'polarized' && (ctx.polarizedDisorderSkillOptions.length > 0 || ctx.selectedEvent?.additionalProficiencySkillRef)" class="calc-field calculation-editor-field calculation-editor-field-wide ui-field ui-field--full" data-layout-field="polarized-skill">
                  <span class="metric-title">附加精通来源</span>
                  <div class="metric-value">
                    <NSelect size="small" :value="polarizedDisorderSkillValue(ctx.selectedEvent)" :options="ctx.polarizedDisorderSkillOptions" clearable placeholder="无（可手填）" aria-label="极性紊乱附加精通来源" @update:value="ctx.updatePolarizedDisorderSkill($event)" />
                  </div>
                </div>
                <div v-if="(ctx.selectedEvent?.kind === 'disorder' || ctx.selectedEvent?.settlementType === 'disorder') && ctx.selectedEvent?.disorderType === 'polarized' && !ctx.selectedEvent?.additionalProficiencySkillRef" class="calc-field calculation-editor-field calculation-editor-field-short ui-field" data-layout-field="polarized-ap-pct">
                  <span class="metric-title">附加精通倍率 (%)</span>
                  <div class="metric-value">
                    <NInputNumber size="small" :value="ctx.selectedEvent?.additionalProficiencyMultiplierPct ?? null" :min="0" :step="25" placeholder="0" clearable aria-label="极性紊乱附加精通倍率" @update:value="ctx.updateAdditionalProficiencyMultiplierPct($event)" />
                  </div>
                </div>
                <div v-if="ctx.selectedEvent?.kind === 'disorder' || ctx.selectedEvent?.settlementType === 'disorder'" class="calc-field calculation-editor-field calculation-editor-field-short ui-field" data-layout-field="elapsed-seconds">
                  <span class="metric-title">已流逝秒数</span>
                  <div class="metric-value">
                    <NInputNumber size="small" :key="`elapsed-${ctx.selectedDisorderEffectValue(ctx.selectedEvent)}`" :value="ctx.selectedEvent?.elapsedSeconds ?? 0" :min="0" :step="ctx.disorderElapsedStep(ctx.selectedEvent)" :precision="ctx.disorderElapsedPrecision(ctx.selectedEvent)" aria-label="异常已流逝秒数" @update:value="ctx.updateElapsedSeconds($event)" />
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

              <details v-if="ctx.selectedDisorderBreakdown" class="calc-formula-details">
                <summary>查看紊乱倍率推导（当前 {{ formatDisorderMultiplier(ctx.selectedDisorderBreakdown.currentMultiplier) }}）</summary>
                <section class="disorder-explanation" aria-labelledby="disorder-explanation-title">
                  <div class="disorder-explanation-head">
                    <Info :size="17" aria-hidden="true" />
                    <div>
                      <strong id="disorder-explanation-title">紊乱倍率说明</strong>
                      <p>当前原异常按每 {{ formatDisorderSeconds(ctx.selectedDisorderBreakdown.tickIntervalSeconds) }} 秒结算一段；已流逝秒数按该间隔就近取整。</p>
                    </div>
                  </div>
                  <dl class="disorder-explanation-metrics">
                    <div><dt>本次计算时长上限</dt><dd>{{ formatDisorderSeconds(ctx.selectedDisorderBreakdown.duration) }} 秒</dd></div>
                    <div><dt>已流逝</dt><dd>{{ formatDisorderSeconds(ctx.selectedDisorderBreakdown.elapsed) }} 秒</dd></div>
                    <div><dt>剩余时间 T</dt><dd>{{ formatDisorderSeconds(ctx.selectedDisorderBreakdown.duration) }} - {{ formatDisorderSeconds(ctx.selectedDisorderBreakdown.elapsed) }} = {{ formatDisorderSeconds(ctx.selectedDisorderBreakdown.remaining) }} 秒</dd></div>
                  </dl>
                  <div class="disorder-explanation-formula" aria-label="紊乱倍率推导">
                    <p><span>可结算段数</span><strong>{{ disorderTickFormula(ctx.selectedDisorderBreakdown) }}</strong></p>
                    <p><span>{{ ctx.selectedDisorderBreakdown.hasBaseMultiplierBonus || ctx.selectedDisorderBreakdown.hasTypeScale || ctx.selectedDisorderBreakdown.hasDamageScale ? "基础紊乱倍率" : "当前倍率" }}</span><strong>{{ formatDisorderMultiplier(ctx.selectedDisorderBreakdown.fixedMultiplier) }} + {{ ctx.selectedDisorderBreakdown.tickCount }} × {{ formatDisorderMultiplier(ctx.selectedDisorderBreakdown.tickMultiplier) }} = {{ formatDisorderMultiplier(ctx.selectedDisorderBreakdown.baseMultiplier) }}</strong></p>
                    <p v-if="ctx.selectedDisorderBreakdown.hasBaseMultiplierBonus"><span>紊乱倍率加算</span><strong>{{ formatDisorderMultiplier(ctx.selectedDisorderBreakdown.baseMultiplier) }} + {{ formatDisorderMultiplier(ctx.selectedDisorderBreakdown.baseMultiplierBonus) }} = {{ formatDisorderMultiplier(ctx.selectedDisorderBreakdown.effectiveBaseMultiplier) }}</strong></p>
                    <p v-if="ctx.selectedDisorderBreakdown.hasTypeScale"><span>极性紊乱倍率</span><strong>{{ formatDisorderMultiplier(ctx.selectedDisorderBreakdown.effectiveBaseMultiplier) }} × {{ formatDisorderMultiplier(ctx.selectedDisorderBreakdown.typeScale) }} = {{ formatDisorderMultiplier(ctx.selectedDisorderBreakdown.typeAdjustedMultiplier) }}</strong></p>
                    <p v-if="ctx.selectedDisorderBreakdown.hasPolarizedAdditional"><span>极性紊乱附加精通倍率</span><strong>+ 异常精通 × {{ formatDisorderMultiplier(ctx.selectedDisorderBreakdown.polarizedAdditionalMultiplier) }}{{ ctx.selectedDisorderBreakdown.polarizedAdditionalSourceLabel ? `（${ctx.selectedDisorderBreakdown.polarizedAdditionalSourceLabel}）` : "" }}</strong></p>
                    <p v-if="ctx.selectedDisorderBreakdown.hasDamageScale"><span>事件比例折算</span><strong>{{ formatDisorderMultiplier(ctx.selectedDisorderBreakdown.typeAdjustedMultiplier) }} × {{ formatDisorderMultiplier(ctx.selectedDisorderBreakdown.damageScale) }} = {{ formatDisorderMultiplier(ctx.selectedDisorderBreakdown.currentMultiplier) }}</strong></p>
                  </div>
                  <div class="disorder-explanation-notes">
                    <p>结算间隔：灼烧、侵蚀每0.5秒一段；感电、畏缩、霜寒、烈霜霜寒每1秒一段。</p>
                    <p v-for="note in ctx.selectedDisorderBreakdown.modifierNotes" :key="note">{{ note }}</p>
                  </div>
                </section>
              </details>

              <details v-if="ctx.selectedTurbulenceBreakdown" class="calc-formula-details">
                <summary>查看乱流倍率推导（当前 {{ formatDisorderMultiplier(ctx.selectedTurbulenceBreakdown.currentMultiplier) }}）</summary>
                <section class="disorder-explanation turbulence-explanation" aria-labelledby="turbulence-explanation-title">
                  <div class="disorder-explanation-head">
                    <Info :size="17" aria-hidden="true" />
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
                  <div class="disorder-explanation-notes">
                    <p>最终伤害使用“异常增伤区 + 乱流增伤区”，并保留异常暴击区与异常爆伤区。</p>
                  </div>
                </section>
              </details>

              <details v-if="ctx.selectedReleaseBreakdown" class="calc-formula-details">
                <summary>查看异放倍率推导（当前 {{ formatDisorderMultiplier(ctx.selectedReleaseBreakdown.currentMultiplier) }}）</summary>
                <section class="disorder-explanation release-explanation" aria-labelledby="release-explanation-title">
                  <div class="disorder-explanation-head">
                    <Info :size="17" aria-hidden="true" />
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
              </details>

              <section v-if="ctx.selectedEvent?.kind === 'skillGroup'" class="skill-group-child-preview" aria-label="预设组合内技能只读预览">
                <div class="skill-group-child-preview-head">
                  <strong>组内招式明细（只读）</strong>
                  <span>当前合计按 ×{{ eventCount(ctx.selectedEvent) }} 轮 · {{ eventStunLabel(ctx.selectedEvent) }}</span>
                </div>
                <div v-if="!ctx.selectedSkillGroup()" class="skill-group-child-preview-empty">未找到预设组合</div>
                <div v-else-if="!ctx.skillGroupChildEvents().length" class="skill-group-child-preview-empty">组合内暂无事件</div>
                <ol v-else class="skill-group-child-list">
                  <li v-for="(childEvent, cIdx) in ctx.skillGroupChildEvents()" :key="childEvent.id ?? cIdx" class="skill-group-child-item">
                    <span class="skill-group-child-order">#{{ cIdx + 1 }}</span>
                    <span class="skill-group-child-copy">
                      <strong>{{ ctx.skillGroupChildTitle(childEvent) }}</strong>
                      <small>倍率 {{ ctx.eventMultiplierText(childEvent) }} · 每轮 ×{{ eventCount(childEvent) }} · 合计 ×{{ ctx.skillGroupChildTotalCount(childEvent) }}</small>
                    </span>
                  </li>
                </ol>
              </section>
            </div>
          </NScrollbar>
        </div>
      </div>
    </aside>
  </div>
</template>
