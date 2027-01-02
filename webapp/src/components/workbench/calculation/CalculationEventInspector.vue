<script setup lang="ts">
import { computed } from "vue"
import { NButton, NInputNumber, NRadioButton, NRadioGroup, NSelect, NSwitch, NTag } from "naive-ui"
import { Info, RefreshCcw } from "lucide-vue-next"
import LuminescenceEventEditor from "@/components/LuminescenceEventEditor.vue"
import { labelOf } from "@/utils/format"
import { resolveLuminescenceParameters } from "@/utils/luminescenceParameters"
import { normalizeElapsedSeconds } from "@core/damageEventMultipliers.js"
import { isReleaseSettlement } from "@core/anomalyRelease.js"
import { isLuminescenceSettlement } from "@core/luminescence.js"
import {
  type ReleaseContext,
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
  optionLabel,
  polarizedDisorderSkillValue,
  releaseSnapshotTime,
  skillGroupEventCount,
} from "./calculationConfigHelpers"
import { useEventBreakdown } from "./useEventBreakdown"

const props = withDefaults(defineProps<{
  event: any
  readonly?: boolean
  layout?: "side" | "inline"
  allowLuminescenceEdit?: boolean
  agent?: any
  meta?: any
  skillCatalog?: any
  skillLevels?: Record<string, any>
  cinemaLevel?: number
  combatEffects?: readonly any[]
  releaseContext?: ReleaseContext
  releaseSnapshotError?: string
}>(), {
  readonly: false,
  layout: "inline",
  allowLuminescenceEdit: false,
  skillLevels: () => ({}),
  cinemaLevel: 0,
  combatEffects: () => [],
  releaseSnapshotError: "",
})

const emit = defineEmits<{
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
  selectedEventId: () => props.event?.id ?? null,
})

const isSideLayout = computed(() => props.layout === "side")
const controlSize = computed(() => (isSideLayout.value ? "small" : undefined))
const wideFieldClass = computed(() => (isSideLayout.value ? "ui-field--full" : "ui-field--wide"))
const infoIconSize = computed(() => (isSideLayout.value ? 17 : 19))

const isLuminescence = computed(() => isLuminescenceSettlement(props.event))
const isRelease = computed(() => isReleaseSettlement(props.event))
const isDisorder = computed(() => props.event?.kind === "disorder" || props.event?.settlementType === "disorder")
const isTurbulence = computed(() => props.event?.kind === "anomaly" && props.event?.settlementType === "turbulence")
const isAttributeAnomaly = computed(() => props.event?.kind === "anomaly" && props.event?.settlementType === "attribute")
const showAnomalyEffectField = computed(() =>
  props.event?.kind === "anomaly"
  && props.event?.settlementType !== "disorder"
  && props.event?.settlementType !== "turbulence"
  && !isLuminescence.value
  && !(isRelease.value && !breakdown.releaseUi.value.showAnomalyEffectField),
)

const countLimits = computed(() => breakdown.selectedEventCountLimits(props.event))
const eventMultiplierText = computed(() => breakdown.eventMultiplierText(props.event))
const critModeAvailable = computed(() => isDirectSkillEvent(props.event) || breakdown.anomalyCritModeAvailable(props.event))
const selectedSkillGroup = computed(() => breakdown.selectedSkillGroup(props.event))
const skillGroupChildEvents = computed(() => breakdown.skillGroupChildEvents(selectedSkillGroup.value))
const selectedSkillGroupLabel = computed(() => breakdown.selectedSkillGroupLabel(props.event))

const anomalyOptions = computed(() => breakdown.anomalyOptionsFor(props.event))
const selectedAnomalyEffectValue = computed(() => breakdown.selectedAnomalyEffectValue(props.event))
const selectedAnomalyEffectLabel = computed(() => breakdown.selectedAnomalyEffectLabel(props.event))
const buildupContributorsText = computed(() => breakdown.buildupContributorsText(props.event))

const turbulenceOptions = computed(() => breakdown.turbulenceOptionsFor(props.event))
const selectedTurbulenceEffectValue = computed(() => breakdown.selectedTurbulenceEffectValue(props.event))
const selectedTurbulenceEffectLabel = computed(() => breakdown.selectedTurbulenceEffectLabel(props.event))
const turbulenceStep = computed(() => breakdown.turbulenceElapsedStep(props.event))
const turbulencePrecision = computed(() => breakdown.turbulenceElapsedPrecision(props.event))
const turbulencePreviewText = computed(() => breakdown.turbulencePreviewText(props.event))

const disorderOptions = computed(() => breakdown.disorderOptionsFor(props.event))
const selectedDisorderEffectValue = computed(() => breakdown.selectedDisorderEffectValue(props.event))
const selectedDisorderEffectLabel = computed(() => breakdown.selectedDisorderEffectLabel(props.event))
const disorderStep = computed(() => breakdown.disorderElapsedStep(props.event))
const disorderPrecision = computed(() => breakdown.disorderElapsedPrecision(props.event))

const selectedDisorderBreakdown = computed(() => breakdown.disorderBreakdown(props.event))
const selectedTurbulenceBreakdown = computed(() => (isTurbulence.value ? breakdown.turbulencePreview(props.event) : null))
const selectedReleaseBreakdown = computed(() => breakdown.releaseBreakdown(props.event))
const luminescencePreviewMultipliers = computed(() => breakdown.luminescenceMultipliersFor(props.event))
const luminescenceReadonlyParams = computed(() => resolveLuminescenceParameters(props.event))
const eventWarnings = computed(() => (props.event ? breakdown.warningsForEvent(props.event) : []))

const releaseUi = breakdown.releaseUi
const showLuminescenceReadonlySummary = computed(() =>
  isLuminescence.value && props.readonly && !props.allowLuminescenceEdit,
)

function handleAnomalyEffectChange(value: string) {
  emit("update-event", {
    anomalyEffect: value,
    anomalyVariant: !isRelease.value && value === "assault" ? (props.event?.anomalyVariant ?? "normal") : undefined,
  }, { clearLabel: true })
}

function handleTurbulenceElapsedChange(value: unknown) {
  emit("update-event", {
    elapsedSeconds: normalizeElapsedSeconds(value, Number.POSITIVE_INFINITY, turbulenceStep.value),
  })
}

function handleVelinaSourceChange(value: string) {
  emit("update-event", {
    releaseSource: value,
    anomalyEffect: releaseUi.value.velinaFixedAnomalyEffect,
  }, { clearLabel: true })
}
</script>

<template>
  <div class="calc-inspector-root">
    <div
      v-if="event?.kind === 'anomaly'"
      class="calculation-settlement-selector"
      :class="{ 'calculation-settlement-selector--side': isSideLayout }"
      data-testid="anomaly-settlement-selector"
    >
      <strong class="calculation-settlement-label">结算类型</strong>
      <span v-if="readonly" class="calculation-readonly-value calculation-settlement-readonly">
        {{ optionLabel(breakdown.anomalySettlementOptions.value, event?.settlementType ?? 'attribute') }}
      </span>
      <NRadioGroup
        v-else
        class="calculation-settlement-options"
        :value="event?.settlementType ?? 'attribute'"
        aria-label="结算类型"
      >
        <NRadioButton
          v-for="option in breakdown.anomalySettlementOptions.value"
          :key="option.value"
          :value="option.value"
          :label="option.label"
          :disabled="option.disabled"
          :title="option.title"
          @click="emit('update-settlement-type', option.value)"
        />
      </NRadioGroup>
    </div>

    <div
      v-if="!isLuminescence"
      class="calculation-editor-grid calc-fields-grid ui-field-grid"
      :class="{
        'calc-fields-grid--side': isSideLayout,
        'calculation-editor-grid--release': isRelease,
        'calc-fields-grid--readonly': readonly,
      }"
      data-layout-surface="calculation-fields"
    >
      <div
        class="calc-field calculation-editor-field calculation-editor-field-short ui-field"
        :class="{ 'calculation-skill-group-count-field': event?.kind === 'skillGroup' }"
        data-layout-field
      >
        <span class="metric-title">次数</span>
        <div class="metric-value">
          <span v-if="readonly" class="calculation-readonly-value">{{ eventCount(event) }}</span>
          <NInputNumber
            v-else
            :size="controlSize"
            :value="event?.count ?? 1"
            :min="countLimits.min"
            :max="countLimits.max ?? undefined"
            :step="countLimits.step"
            aria-label="事件次数"
            @update:value="emit('update-count', $event)"
          />
        </div>
      </div>

      <div class="calc-field calculation-editor-field calculation-editor-field-short ui-field" data-layout-field="event-stunned">
        <span class="metric-title">是否失衡</span>
        <div class="metric-value calculation-event-stun-value">
          <span v-if="readonly" class="calculation-readonly-value">{{ eventStunValue(event) ? '是' : '否' }}</span>
          <NSwitch
            v-else
            :value="eventStunValue(event)"
            data-testid="event-stunned-switch"
            aria-label="是否失衡"
            @update:value="emit('update-event', { stunned: Boolean($event) })"
          >
            <template #checked>是</template>
            <template #unchecked>否</template>
          </NSwitch>
        </div>
      </div>

      <div v-if="event?.kind !== 'skillGroup'" class="calc-field calculation-editor-field calculation-editor-field-short ui-field" data-layout-field="event-multiplier">
        <span class="metric-title">当前倍率</span>
        <div class="metric-value">
          <span class="calculation-readonly-value calculation-current-multiplier">{{ eventMultiplierText }}</span>
        </div>
      </div>

      <div v-if="critModeAvailable" class="calc-field calculation-editor-field calculation-editor-field-short ui-field" data-layout-field>
        <span class="metric-title">暴击模式</span>
        <div class="metric-value">
          <span v-if="readonly" class="calculation-readonly-value">{{ optionLabel(critOptionsForEvent(event), event?.critMode ?? 'expected') }}</span>
          <NSelect
            v-else
            :size="controlSize"
            :value="event?.critMode ?? 'expected'"
            :options="critOptionsForEvent(event)"
            aria-label="暴击模式"
            @update:value="emit('update-event', { critMode: $event })"
          />
        </div>
      </div>

      <div
        v-if="event?.kind === 'skillGroup'"
        class="calc-field calculation-editor-field calculation-editor-field-wide calculation-skill-group-select-field ui-field"
        :class="wideFieldClass"
        data-layout-field
      >
        <span class="metric-title">预设组合</span>
        <div class="metric-value">
          <span v-if="readonly" class="calculation-readonly-value">{{ selectedSkillGroupLabel }}</span>
          <NSelect
            v-else
            :size="controlSize"
            :value="event?.skillGroupId"
            :options="breakdown.skillGroupOptions.value"
            aria-label="技能组"
            @update:value="emit('update-skill-group', String($event))"
          />
        </div>
      </div>

      <div
        v-if="event?.kind === 'skillGroup' && readonly"
        class="calc-field calculation-editor-field calculation-editor-field-medium calculation-skill-group-summary-field ui-field"
        data-layout-field
      >
        <span class="metric-title">组内事件</span>
        <div class="metric-value">
          <span class="calculation-readonly-value">{{ skillGroupEventCount(selectedSkillGroup) }} 项</span>
        </div>
      </div>

      <div v-if="isDirectSkillEvent(event) && !breakdown.skillCategoryOptions.value.length" class="calc-field calculation-editor-field calculation-editor-field-medium ui-field" data-layout-field>
        <span class="metric-title">技能倍率%</span>
        <div class="metric-value">
          <span v-if="readonly" class="calculation-readonly-value">{{ Number(event?.skillMultiplier ?? 100) }}%</span>
          <NInputNumber
            v-else
            :size="controlSize"
            :value="event?.skillMultiplier ?? 100"
            :min="0"
            :step="0.1"
            aria-label="技能倍率百分比"
            @update:value="emit('update-event', { skillMultiplier: Number($event ?? 0) })"
          />
        </div>
      </div>

      <div
        v-if="showAnomalyEffectField"
        class="calc-field calculation-editor-field calculation-editor-field-wide ui-field"
        :class="wideFieldClass"
        data-layout-field
      >
        <span class="metric-title">{{ isRelease ? '原异常' : '异常类型' }}</span>
        <div class="metric-value">
          <span v-if="readonly || (isRelease && releaseUi.sourceLocked)" class="calculation-readonly-value">{{ selectedAnomalyEffectLabel }}</span>
          <NSelect
            v-else
            :size="controlSize"
            :value="selectedAnomalyEffectValue"
            :options="anomalyOptions"
            :aria-label="isRelease ? '异放原异常' : '异常类型'"
            @update:value="handleAnomalyEffectChange(String($event))"
          />
        </div>
      </div>

      <div v-if="isAttributeAnomaly" class="calc-field calculation-editor-field calculation-editor-field-short ui-field" data-layout-field>
        <span class="metric-title">触发次数</span>
        <div class="metric-value">
          <span v-if="readonly" class="calculation-readonly-value">{{ Number(event?.procCount ?? 1) }}</span>
          <NInputNumber
            v-else
            :size="controlSize"
            :value="event?.procCount ?? 1"
            :min="0"
            :step="1"
            aria-label="异常触发次数"
            @update:value="emit('update-event', { procCount: Number($event ?? 1) })"
          />
        </div>
      </div>

      <div v-if="isAttributeAnomaly" class="calc-field calculation-editor-field calculation-editor-field-medium ui-field" data-layout-field>
        <span class="metric-title">异常形态</span>
        <div class="metric-value">
          <span v-if="readonly" class="calculation-readonly-value">{{ optionLabel(anomalyVariantOptions, event?.anomalyVariant ?? 'normal') }}</span>
          <NSelect
            v-else
            :size="controlSize"
            :value="event?.anomalyVariant ?? 'normal'"
            :options="anomalyVariantOptions"
            aria-label="异常形态"
            @update:value="emit('update-event', { anomalyVariant: $event, procCount: event?.procCount ?? 1 })"
          />
        </div>
      </div>

      <div
        v-if="isAttributeAnomaly && buildupContributorsText"
        class="calc-field calculation-editor-field calculation-editor-field-wide ui-field"
        :class="wideFieldClass"
        data-layout-field="buildup-contributors"
      >
        <span class="metric-title">积蓄技能占比</span>
        <div class="metric-value">
          <span class="calculation-readonly-value">{{ buildupContributorsText }}</span>
        </div>
      </div>

      <div
        v-if="isTurbulence"
        class="calc-field calculation-editor-field calculation-editor-field-wide ui-field"
        :class="wideFieldClass"
        data-layout-field="turbulence-source"
      >
        <span class="metric-title">原异常</span>
        <div class="metric-value">
          <span v-if="readonly" class="calculation-readonly-value">{{ selectedTurbulenceEffectLabel }}</span>
          <NSelect
            v-else
            :size="controlSize"
            :value="selectedTurbulenceEffectValue"
            :options="turbulenceOptions"
            aria-label="乱流原异常"
            @update:value="emit('update-turbulence-effect', String($event))"
          />
        </div>
      </div>

      <div v-if="isTurbulence" class="calc-field calculation-editor-field calculation-editor-field-short ui-field" data-layout-field="turbulence-elapsed-seconds">
        <span class="metric-title">已流逝时间</span>
        <div class="metric-value">
          <span v-if="readonly" class="calculation-readonly-value">{{ Number(event?.elapsedSeconds ?? 0) }} 秒</span>
          <NInputNumber
            v-else
            :size="controlSize"
            :value="Number(event?.elapsedSeconds ?? 0)"
            :min="0"
            :step="turbulenceStep"
            :precision="turbulencePrecision"
            aria-label="乱流已流逝时间"
            @update:value="handleTurbulenceElapsedChange($event)"
          />
        </div>
      </div>

      <div v-if="isTurbulence" class="calc-field calculation-editor-field calculation-editor-field-medium ui-field" data-layout-field="turbulence-multiplier">
        <span class="metric-title">当前乱流倍率</span>
        <div class="metric-value">
          <span class="calculation-readonly-value">{{ turbulencePreviewText }}</span>
        </div>
      </div>

      <div v-if="isRelease && releaseUi.showTriggerField" class="calc-field calculation-editor-field calculation-editor-field-medium ui-field" data-layout-field="release-trigger">
        <span class="metric-title">异放触发者</span>
        <div class="metric-value">
          <span class="calculation-readonly-value">{{ labelOf(agent) }}</span>
        </div>
      </div>

      <div
        v-if="isRelease && releaseUi.showVelinaSourceField"
        class="calc-field calculation-editor-field calculation-editor-field-wide ui-field"
        :class="wideFieldClass"
        data-layout-field="velina-release-source"
      >
        <span class="metric-title">异放来源</span>
        <div class="metric-value">
          <span v-if="readonly" class="calculation-readonly-value">{{ optionLabel(releaseUi.velinaSourceOptions, event?.releaseSource ?? 'broad_vortex') }}</span>
          <NSelect
            v-else
            :size="controlSize"
            :value="event?.releaseSource ?? 'broad_vortex'"
            :options="releaseUi.velinaSourceOptions"
            aria-label="异放来源"
            @update:value="handleVelinaSourceChange(String($event))"
          />
        </div>
      </div>

      <div
        v-if="isRelease && releaseUi.showAnomalySourceField"
        class="calc-field calculation-editor-field calculation-editor-field-wide ui-field"
        :class="wideFieldClass"
        data-layout-field="release-source"
      >
        <span class="metric-title">原异常施加者</span>
        <div class="metric-value">
          <span v-if="readonly || releaseUi.sourceLocked" class="calculation-readonly-value release-source-readonly">
            <strong>{{ breakdown.agentLabel(event?.anomalySource?.actorRef?.agentId) }}</strong>
            <small v-if="releaseUi.sourceLocked">当前面板实时读取</small>
          </span>
          <NSelect
            v-else
            :size="controlSize"
            :value="event?.anomalySource?.actorRef?.agentId"
            :options="breakdown.releaseSourceOptions.value"
            filterable
            aria-label="原异常施加者"
            @update:value="emit('update-release-source-agent', String($event))"
          />
        </div>
      </div>

      <div
        v-if="isRelease && releaseUi.showProfileField"
        class="calc-field calculation-editor-field calculation-editor-field-wide ui-field"
        :class="wideFieldClass"
        :data-layout-field="releaseUi.profileFieldLayoutName"
      >
        <span class="metric-title">{{ releaseUi.profileFieldLabel }}</span>
        <div class="metric-value">
          <span v-if="readonly" class="calculation-readonly-value">{{ optionLabel(breakdown.releaseProfileOptions.value, event?.triggerActorRef?.profileId ?? '') }}</span>
          <NSelect
            v-else
            :size="controlSize"
            :value="event?.triggerActorRef?.profileId"
            :options="breakdown.releaseProfileOptions.value"
            :aria-label="releaseUi.profileFieldAriaLabel"
            @update:value="emit('update-release-profile', String($event))"
          />
        </div>
      </div>

      <div
        v-if="isRelease && releaseUi.showSnapshotField"
        class="calc-field calculation-editor-field calculation-editor-field-wide ui-field"
        :class="wideFieldClass"
        data-layout-field="release-snapshot"
      >
        <span class="metric-title">来源快照</span>
        <div class="metric-value release-snapshot-value">
          <span class="calculation-readonly-value">{{ releaseSnapshotTime(event?.anomalySource?.snapshot) }}</span>
          <NButton
            v-if="!readonly && event?.anomalySource?.snapshot"
            quaternary
            circle
            :size="isSideLayout ? 'tiny' : undefined"
            title="刷新来源快照"
            aria-label="刷新来源快照"
            @click="emit('refresh-release-snapshot')"
          >
            <template #icon><RefreshCcw :size="isSideLayout ? 14 : 16" /></template>
          </NButton>
        </div>
      </div>

      <div
        v-if="isDisorder"
        class="calc-field calculation-editor-field calculation-editor-field-wide ui-field"
        :class="wideFieldClass"
        data-layout-field
      >
        <span class="metric-title">原异常</span>
        <div class="metric-value">
          <span v-if="readonly" class="calculation-readonly-value">{{ selectedDisorderEffectLabel }}</span>
          <NSelect
            v-else
            :size="controlSize"
            :value="selectedDisorderEffectValue"
            :options="disorderOptions"
            aria-label="紊乱原异常"
            @update:value="emit('update-disorder-effect', String($event))"
          />
        </div>
      </div>

      <div v-if="isDisorder" class="calc-field calculation-editor-field calculation-editor-field-medium ui-field" data-layout-field>
        <span class="metric-title">紊乱类型</span>
        <div class="metric-value">
          <span v-if="readonly" class="calculation-readonly-value">{{ optionLabel(disorderTypeOptions, event?.disorderType ?? 'normal') }}</span>
          <NSelect
            v-else
            :size="controlSize"
            :value="event?.disorderType ?? 'normal'"
            :options="disorderTypeOptions"
            aria-label="紊乱类型"
            @update:value="emit('update-disorder-type', String($event))"
          />
        </div>
      </div>

      <div v-if="isDisorder && event?.disorderType === 'polarized'" class="calc-field calculation-editor-field calculation-editor-field-short ui-field" data-layout-field="polarized-ratio">
        <span class="metric-title">极性比例 (%)</span>
        <div class="metric-value">
          <span v-if="readonly" class="calculation-readonly-value">{{ Number(event?.polarizedRatioPct ?? 25) }}%</span>
          <NInputNumber
            v-else
            :size="controlSize"
            :value="event?.polarizedRatioPct ?? null"
            :min="0.1"
            :step="5"
            placeholder="25"
            clearable
            aria-label="极性紊乱比例"
            @update:value="emit('update-polarized-ratio', $event)"
          />
        </div>
      </div>

      <div
        v-if="isDisorder && event?.disorderType === 'polarized' && (breakdown.polarizedDisorderSkillOptions.value.length > 0 || event?.additionalProficiencySkillRef)"
        class="calc-field calculation-editor-field calculation-editor-field-wide ui-field"
        :class="wideFieldClass"
        data-layout-field="polarized-skill"
      >
        <span class="metric-title">附加精通来源</span>
        <div class="metric-value">
          <span v-if="readonly" class="calculation-readonly-value">{{ selectedDisorderBreakdown?.polarizedAdditionalSourceLabel || '无' }}</span>
          <NSelect
            v-else
            :size="controlSize"
            :value="polarizedDisorderSkillValue(event)"
            :options="breakdown.polarizedDisorderSkillOptions.value"
            clearable
            placeholder="无（可手填）"
            aria-label="极性紊乱附加精通来源"
            @update:value="emit('update-polarized-skill', $event)"
          />
        </div>
      </div>

      <div
        v-if="isDisorder && event?.disorderType === 'polarized' && !event?.additionalProficiencySkillRef && (!readonly || Number(event?.additionalProficiencyMultiplierPct ?? 0) > 0)"
        class="calc-field calculation-editor-field calculation-editor-field-short ui-field"
        data-layout-field="polarized-ap-pct"
      >
        <span class="metric-title">附加精通倍率 (%)</span>
        <div class="metric-value">
          <span v-if="readonly" class="calculation-readonly-value">{{ Number(event?.additionalProficiencyMultiplierPct ?? 0) }}%</span>
          <NInputNumber
            v-else
            :size="controlSize"
            :value="event?.additionalProficiencyMultiplierPct ?? null"
            :min="0"
            :step="25"
            placeholder="0"
            clearable
            aria-label="极性紊乱附加精通倍率"
            @update:value="emit('update-additional-proficiency', $event)"
          />
        </div>
      </div>

      <div v-if="isDisorder" class="calc-field calculation-editor-field calculation-editor-field-short ui-field" data-layout-field="elapsed-seconds">
        <span class="metric-title">已流逝秒数</span>
        <div class="metric-value">
          <span v-if="readonly" class="calculation-readonly-value">{{ Number(event?.elapsedSeconds ?? 0) }} 秒</span>
          <NInputNumber
            v-else
            :key="`elapsed-${selectedDisorderEffectValue}`"
            :size="controlSize"
            :value="event?.elapsedSeconds ?? 0"
            :min="0"
            :step="disorderStep"
            :precision="disorderPrecision"
            aria-label="异常已流逝秒数"
            @update:value="emit('update-elapsed-seconds', $event)"
          />
        </div>
      </div>
    </div>

    <div
      v-if="showLuminescenceReadonlySummary"
      class="calculation-editor-grid calc-fields-grid calc-fields-grid--readonly ui-field-grid"
      :class="{ 'calc-fields-grid--side': isSideLayout }"
      data-layout-surface="calculation-fields"
    >
      <div class="calc-field calculation-editor-field calculation-editor-field-medium ui-field" data-layout-field>
        <span class="metric-title">队友初始攻击力</span>
        <div class="metric-value">
          <span class="calculation-readonly-value">{{ luminescenceReadonlyParams.teammateAttack ?? '未配置' }}</span>
        </div>
      </div>
      <div class="calc-field calculation-editor-field calculation-editor-field-medium ui-field" data-layout-field>
        <span class="metric-title">耀变伤害占比</span>
        <div class="metric-value">
          <span class="calculation-readonly-value">{{ luminescenceReadonlyParams.luminescenceDamageSharePct !== null ? `${luminescenceReadonlyParams.luminescenceDamageSharePct}%` : '未配置' }}</span>
        </div>
      </div>
    </div>

    <LuminescenceEventEditor
      v-else-if="isLuminescence"
      :event="event"
      :agent="agent"
      :cinema-level="cinemaLevel"
      :core-skill-level="releaseContext?.coreSkillLevel ?? 'F'"
      :in-combat-panel="releaseContext?.inCombatPanel"
      :out-of-combat-panel="releaseContext?.outOfCombatPanel"
      :luminescence-damage-multiplier="luminescencePreviewMultipliers.luminescenceDamageMultiplier"
      :team-anomaly-damage-multiplier="luminescencePreviewMultipliers.teamAnomalyDamageMultiplier"
      @update="emit('update-event', $event)"
    />

    <div v-if="eventWarnings.length" class="chip-row">
      <NTag v-for="warning in eventWarnings" :key="warning" type="warning" round>{{ warning }}</NTag>
    </div>

    <component
      :is="isSideLayout ? 'details' : 'div'"
      v-if="selectedDisorderBreakdown"
      :class="isSideLayout ? 'calc-formula-details' : 'calc-formula-inline'"
    >
      <summary v-if="isSideLayout">查看紊乱倍率推导（当前 {{ formatDisorderMultiplier(selectedDisorderBreakdown.currentMultiplier) }}）</summary>
      <section class="disorder-explanation" aria-labelledby="disorder-explanation-title">
        <div class="disorder-explanation-head">
          <Info :size="infoIconSize" aria-hidden="true" />
          <div>
            <strong id="disorder-explanation-title">紊乱倍率说明</strong>
            <p v-if="!isSideLayout">“已流逝秒数”指原异常生效后，到另一种异常触发紊乱前经过的时间。已流逝越久，剩余时间越短，可结算段数越少，紊乱倍率越低。</p>
            <p>当前原异常按每 {{ formatDisorderSeconds(selectedDisorderBreakdown.tickIntervalSeconds) }} 秒结算一段；已流逝秒数{{ isSideLayout ? '' : '会' }}按该间隔就近取整。</p>
          </div>
        </div>
        <dl class="disorder-explanation-metrics">
          <div>
            <dt>本次计算时长上限</dt>
            <dd>{{ formatDisorderSeconds(selectedDisorderBreakdown.duration) }} 秒</dd>
          </div>
          <div>
            <dt>已流逝</dt>
            <dd>{{ formatDisorderSeconds(selectedDisorderBreakdown.elapsed) }} 秒</dd>
          </div>
          <div>
            <dt>剩余时间 T</dt>
            <dd>{{ formatDisorderSeconds(selectedDisorderBreakdown.duration) }} - {{ formatDisorderSeconds(selectedDisorderBreakdown.elapsed) }} = {{ formatDisorderSeconds(selectedDisorderBreakdown.remaining) }} 秒</dd>
          </div>
        </dl>
        <div class="disorder-explanation-formula" aria-label="紊乱倍率推导">
          <p>
            <span>可结算段数</span>
            <strong>{{ disorderTickFormula(selectedDisorderBreakdown) }}</strong>
          </p>
          <p>
            <span>{{ selectedDisorderBreakdown.hasBaseMultiplierBonus || selectedDisorderBreakdown.hasTypeScale || selectedDisorderBreakdown.hasDamageScale ? "基础紊乱倍率" : "当前倍率" }}</span>
            <strong>{{ formatDisorderMultiplier(selectedDisorderBreakdown.fixedMultiplier) }} + {{ selectedDisorderBreakdown.tickCount }} × {{ formatDisorderMultiplier(selectedDisorderBreakdown.tickMultiplier) }} = {{ formatDisorderMultiplier(selectedDisorderBreakdown.baseMultiplier) }}</strong>
          </p>
          <p v-if="selectedDisorderBreakdown.hasBaseMultiplierBonus">
            <span>紊乱倍率加算</span>
            <strong>{{ formatDisorderMultiplier(selectedDisorderBreakdown.baseMultiplier) }} + {{ formatDisorderMultiplier(selectedDisorderBreakdown.baseMultiplierBonus) }} = {{ formatDisorderMultiplier(selectedDisorderBreakdown.effectiveBaseMultiplier) }}</strong>
          </p>
          <p v-if="selectedDisorderBreakdown.hasTypeScale">
            <span>极性紊乱倍率</span>
            <strong>{{ formatDisorderMultiplier(selectedDisorderBreakdown.effectiveBaseMultiplier) }} × {{ formatDisorderMultiplier(selectedDisorderBreakdown.typeScale) }} = {{ formatDisorderMultiplier(selectedDisorderBreakdown.typeAdjustedMultiplier) }}</strong>
          </p>
          <p v-if="selectedDisorderBreakdown.hasPolarizedAdditional">
            <span>极性紊乱附加精通倍率</span>
            <strong>+ 异常精通 × {{ formatDisorderMultiplier(selectedDisorderBreakdown.polarizedAdditionalMultiplier) }}{{ selectedDisorderBreakdown.polarizedAdditionalSourceLabel ? `（${selectedDisorderBreakdown.polarizedAdditionalSourceLabel}）` : "" }}</strong>
          </p>
          <p v-if="selectedDisorderBreakdown.hasDamageScale">
            <span>事件比例折算</span>
            <strong>{{ formatDisorderMultiplier(selectedDisorderBreakdown.typeAdjustedMultiplier) }} × {{ formatDisorderMultiplier(selectedDisorderBreakdown.damageScale) }} = {{ formatDisorderMultiplier(selectedDisorderBreakdown.currentMultiplier) }}</strong>
          </p>
        </div>
        <div class="disorder-explanation-notes">
          <p>结算间隔：灼烧、侵蚀每0.5秒一段；感电、畏缩、霜寒、烈霜霜寒每1秒一段。</p>
          <p v-for="note in selectedDisorderBreakdown.modifierNotes" :key="note">{{ note }}</p>
        </div>
      </section>
    </component>

    <component
      :is="isSideLayout ? 'details' : 'div'"
      v-if="selectedTurbulenceBreakdown"
      :class="isSideLayout ? 'calc-formula-details' : 'calc-formula-inline'"
    >
      <summary v-if="isSideLayout">查看乱流倍率推导（当前 {{ formatDisorderMultiplier(selectedTurbulenceBreakdown.currentMultiplier) }}）</summary>
      <section class="disorder-explanation turbulence-explanation" aria-labelledby="turbulence-explanation-title">
        <div class="disorder-explanation-head">
          <Info :size="infoIconSize" aria-hidden="true" />
          <div>
            <strong id="turbulence-explanation-title">乱流倍率说明</strong>
            <p>乱流结算所选原异常，伤害使用当前非风属性角色的面板；风属性代理人面板不参与该事件的计算。</p>
            <p>当前按每 {{ formatDisorderSeconds(selectedTurbulenceBreakdown.tickIntervalSeconds) }} 秒结算一段，已流逝时间会按该间隔就近取整。</p>
          </div>
        </div>
        <div class="disorder-explanation-formula" aria-label="乱流倍率推导">
          <p><span>剩余时间 T</span><strong>{{ formatDisorderSeconds(selectedTurbulenceBreakdown.duration) }} - {{ formatDisorderSeconds(selectedTurbulenceBreakdown.elapsed) }} = {{ formatDisorderSeconds(selectedTurbulenceBreakdown.remaining) }} 秒</strong></p>
          <p><span>可结算段数</span><strong>{{ disorderTickFormula(selectedTurbulenceBreakdown) }}</strong></p>
          <p><span>基础乱流倍率</span><strong>{{ formatDisorderMultiplier(selectedTurbulenceBreakdown.fixedMultiplier) }} + {{ selectedTurbulenceBreakdown.tickCount }} × {{ formatDisorderMultiplier(selectedTurbulenceBreakdown.tickMultiplier) }} = {{ formatDisorderMultiplier(selectedTurbulenceBreakdown.baseMultiplier) }}</strong></p>
          <p><span>当前倍率</span><strong>({{ formatDisorderMultiplier(selectedTurbulenceBreakdown.baseMultiplier) }}{{ selectedTurbulenceBreakdown.baseMultiplierBonus ? ` + ${formatDisorderMultiplier(selectedTurbulenceBreakdown.baseMultiplierBonus)}` : "" }}) × {{ formatDisorderMultiplier(selectedTurbulenceBreakdown.damageScale) }} = {{ formatDisorderMultiplier(selectedTurbulenceBreakdown.currentMultiplier) }}</strong></p>
        </div>
        <div class="disorder-explanation-notes">
          <p>最终伤害使用“异常增伤区 + 乱流增伤区”，并保留异常暴击区与异常爆伤区。</p>
        </div>
      </section>
    </component>

    <component
      :is="isSideLayout ? 'details' : 'div'"
      v-if="selectedReleaseBreakdown"
      :class="isSideLayout ? 'calc-formula-details' : 'calc-formula-inline'"
    >
      <summary v-if="isSideLayout">查看异放倍率推导（当前 {{ formatDisorderMultiplier(selectedReleaseBreakdown.currentMultiplier) }}）</summary>
      <section class="disorder-explanation release-explanation" aria-labelledby="release-explanation-title">
        <div class="disorder-explanation-head">
          <Info :size="infoIconSize" aria-hidden="true" />
          <div>
            <strong id="release-explanation-title">异放倍率说明</strong>
            <p>{{ releaseUi.explanationLead(selectedReleaseBreakdown.sourceLabel, selectedReleaseBreakdown.triggerLabel) }}</p>
            <p v-if="releaseUi.coreDescription">{{ releaseUi.coreDescription }}</p>
          </div>
        </div>
        <dl class="disorder-explanation-metrics release-explanation-metrics">
          <div><dt>{{ selectedReleaseBreakdown.conversionSourceLabel }}</dt><dd>{{ formatReleaseValue(selectedReleaseBreakdown.conversionSourceValue) }}{{ selectedReleaseBreakdown.conversionSourceUnit === "percent" ? "%" : "" }}</dd></div>
          <div v-if="selectedReleaseBreakdown.hasProficiencyYieldModifier"><dt>异放精通收益修正</dt><dd>× {{ formatReleaseValue(selectedReleaseBreakdown.proficiencyYieldFactor) }}</dd></div>
          <div v-if="selectedReleaseBreakdown.hasReleaseMultiplierModifier"><dt>异放倍率提升修正</dt><dd>× {{ formatReleaseValue(selectedReleaseBreakdown.releaseMultiplierFactor) }}</dd></div>
          <div v-if="selectedReleaseBreakdown.hasStunnedRatio"><dt>异放失衡倍率修正</dt><dd>× {{ formatReleaseValue(selectedReleaseBreakdown.stunnedRatio) }}</dd></div>
          <div><dt>异放最终倍率</dt><dd>{{ formatDisorderMultiplier(selectedReleaseBreakdown.currentMultiplier) }}</dd></div>
        </dl>
      </section>
    </component>

    <section v-if="event?.kind === 'skillGroup'" class="skill-group-child-preview" aria-label="预设组合内技能只读预览">
      <div class="skill-group-child-preview-head">
        <strong>{{ isSideLayout ? '组内招式明细（只读）' : '组内技能（只读）' }}</strong>
        <span v-if="isSideLayout">当前合计按 ×{{ eventCount(event) }} 轮 · {{ eventStunLabel(event) }}</span>
        <span v-else>按当前预设组合次数 ×{{ eventCount(event) }} 展示合计次数</span>
      </div>
      <div v-if="!selectedSkillGroup" class="skill-group-child-preview-empty">未找到预设组合</div>
      <div v-else-if="!skillGroupChildEvents.length" class="skill-group-child-preview-empty">{{ isSideLayout ? '组合内暂无事件' : '组内暂无事件' }}</div>
      <ol v-else class="skill-group-child-list">
        <li v-for="(childEvent, index) in skillGroupChildEvents" :key="childEvent.id ?? index" class="skill-group-child-item">
          <span class="skill-group-child-order">#{{ index + 1 }}</span>
          <span class="skill-group-child-copy">
            <strong>{{ breakdown.skillGroupChildTitle(childEvent) }}</strong>
            <small v-if="isSideLayout">倍率 {{ breakdown.eventMultiplierText(childEvent) }} · 每轮 ×{{ eventCount(childEvent) }} · 合计 ×{{ breakdown.skillGroupChildTotalCount(childEvent, event) }}</small>
            <small v-else>当前倍率 {{ breakdown.eventMultiplierText(childEvent) }} · 组内次数 ×{{ eventCount(childEvent) }} · 当前合计 ×{{ breakdown.skillGroupChildTotalCount(childEvent, event) }} · {{ eventStunLabel(event) }}</small>
          </span>
        </li>
      </ol>
    </section>
  </div>
</template>

<style scoped>
.calc-inspector-root {
  display: contents;
}

.calc-formula-inline {
  display: contents;
}

.calculation-settlement-selector {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px 14px;
  min-width: 0;
  padding: 2px 0 6px;
}

.calculation-settlement-selector--side {
  grid-template-columns: minmax(0, 1fr);
  gap: 6px;
}

.calculation-settlement-label {
  flex: 0 0 auto;
  min-width: 60px;
  color: var(--app-muted);
  font-size: 12px;
  font-weight: 800;
  white-space: nowrap;
}

.calculation-settlement-options {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 8px;
  max-width: 100%;
  min-width: 0;
}

.calculation-settlement-options :deep(.n-radio-group__splitor) {
  display: none;
}

.calculation-settlement-options :deep(.n-radio-button) {
  flex: 0 1 auto;
  min-width: 118px;
  height: 38px;
  padding: 0 14px;
  border: 1px solid var(--app-radio-card-border) !important;
  border-radius: 9px !important;
  background: var(--app-radio-card-bg);
  box-shadow: var(--app-radio-card-shadow);
  color: var(--app-text);
  font-size: 13px;
  font-weight: 650;
  transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease, box-shadow 0.14s ease;
}

.calculation-settlement-selector--side .calculation-settlement-options :deep(.n-radio-button) {
  min-width: 92px;
  height: 32px;
  padding: 0 10px;
  font-size: 12px;
}

.calculation-settlement-options :deep(.n-radio-button__state-border) {
  display: none;
}

.calculation-settlement-options :deep(.n-radio-button:hover:not(.n-radio-button--disabled):not(.n-radio-button--checked)) {
  border-color: var(--app-radio-card-hover-border) !important;
  background: var(--app-radio-card-hover-bg);
  box-shadow: var(--app-radio-card-hover-shadow);
  color: var(--app-text);
}

.calculation-settlement-options :deep(.n-radio-button.n-radio-button--checked) {
  border-color: var(--app-blue) !important;
  background: var(--app-radio-card-active-bg) !important;
  box-shadow: var(--app-radio-card-active-shadow) !important;
  color: var(--app-blue-strong) !important;
  font-weight: 750;
}

.calculation-settlement-options :deep(.n-radio-button.n-radio-button--disabled) {
  opacity: 0.46;
  border-style: dashed !important;
  box-shadow: none !important;
}

.calculation-settlement-options :deep(.n-radio__label) {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-width: 0;
  white-space: nowrap;
}

.calculation-settlement-options :deep(.n-radio__label::before) {
  content: "";
  box-sizing: border-box;
  flex: 0 0 14px;
  width: 14px;
  height: 14px;
  border-radius: 999px;
  border: 2px solid var(--app-radio-card-radio-border);
  background: transparent;
  transition: border-color 0.14s ease, background-color 0.14s ease, box-shadow 0.14s ease;
}

.calculation-settlement-options :deep(.n-radio-button:hover:not(.n-radio-button--disabled):not(.n-radio-button--checked) .n-radio__label::before) {
  border-color: var(--app-radio-card-radio-hover-border);
}

.calculation-settlement-options :deep(.n-radio-button.n-radio-button--checked .n-radio__label::before) {
  border-color: var(--app-blue);
  background: var(--app-blue);
  box-shadow: inset 0 0 0 2.5px var(--app-radio-card-active-bg);
}

.calculation-settlement-readonly {
  font-weight: 750;
}

.calculation-editor-grid {
  --ui-field-min: 140px;
  gap: 12px 14px;
  align-items: start;
}

.calc-fields-grid--side {
  --ui-field-min: 116px;
  gap: 8px 10px;
}

.calc-fields-grid--readonly {
  padding: 12px 14px;
  border: 1px solid var(--app-border);
  border-radius: 10px;
  background: var(--app-panel-muted);
  gap: 10px 16px;
}

.calc-fields-grid--readonly .calc-field:last-child.ui-field--wide {
  grid-column: span 1;
}

.calc-field {
  min-width: 0;
}

.calculation-editor-field {
  min-width: 0;
  min-height: 0;
}

.metric-title {
  display: block;
  margin: 0 0 4px;
  color: var(--app-muted);
  font-size: 12px;
  font-weight: 650;
}

.metric-value {
  margin: 0;
  font-weight: 750;
  min-width: 0;
}

.calculation-event-stun-value {
  display: flex;
  min-height: 34px;
  align-items: center;
}

.calculation-readonly-value {
  display: flex;
  align-items: center;
  min-width: 0;
  min-height: 34px;
  color: var(--app-text);
  font-size: 14px;
  font-weight: 750;
  line-height: 1.45;
  overflow-wrap: anywhere;
}

.calculation-editor-field :deep(.n-select),
.calculation-editor-field :deep(.n-input-number) {
  width: 100%;
}

.calculation-editor-field :deep(.n-base-selection-label),
.calculation-editor-field :deep(.n-input-wrapper) {
  min-width: 0;
}

.calculation-editor-grid--release {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.calculation-editor-grid--release .ui-field--wide {
  grid-column: span 1;
}

.release-snapshot-value {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.release-snapshot-value .calculation-readonly-value {
  min-width: 0;
  overflow-wrap: anywhere;
}

.release-source-readonly {
  display: grid;
  align-content: center;
  gap: 1px;
}

.release-source-readonly strong {
  font-size: 14px;
}

.release-source-readonly small {
  color: var(--app-muted);
  font-size: 11px;
  font-weight: 500;
}

.calc-formula-details {
  border: 1px solid var(--app-border);
  border-radius: 9px;
  background: var(--app-panel-sunken);
  overflow: hidden;
}

.calc-formula-details > summary {
  padding: 8px 11px;
  font-size: 12px;
  font-weight: 700;
  color: var(--app-blue-strong);
  cursor: pointer;
  user-select: none;
}

.calc-formula-details[open] > summary {
  border-bottom: 1px solid var(--app-border);
}

.calc-formula-details .disorder-explanation {
  border: 0;
  border-radius: 0;
  background: transparent;
  padding: 10px 12px;
}

.disorder-explanation {
  display: grid;
  gap: 14px;
  min-width: 0;
  margin-top: 4px;
  padding: 16px 18px;
  border-left: 3px solid var(--app-blue);
  background: var(--app-panel-muted);
}

.release-explanation {
  gap: 10px;
  padding: 12px 14px;
}

.release-explanation .disorder-explanation-head p {
  line-height: 1.45;
}

.release-explanation-metrics dd {
  font-family: ui-monospace, SFMono-Regular, Consolas, "Liberation Mono", monospace;
}

.disorder-explanation-head {
  display: grid;
  grid-template-columns: 20px minmax(0, 1fr);
  gap: 10px;
  align-items: start;
  min-width: 0;
}

.disorder-explanation-head svg {
  margin-top: 1px;
  color: var(--app-blue);
}

.disorder-explanation-head div {
  display: grid;
  gap: 4px;
  min-width: 0;
}

.disorder-explanation-head strong {
  color: var(--app-text);
  font-size: 14px;
}

.disorder-explanation-head p,
.disorder-explanation-notes p {
  margin: 0;
  overflow-wrap: anywhere;
}

.disorder-explanation-head p {
  color: var(--app-muted);
  font-size: 13px;
  line-height: 1.6;
}

.disorder-explanation-metrics {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  min-width: 0;
  margin: 0;
}

.disorder-explanation-metrics div {
  min-width: 0;
  padding-right: 12px;
  border-right: 1px solid var(--app-border);
}

.disorder-explanation-metrics div:last-child {
  padding-right: 0;
  border-right: 0;
}

.disorder-explanation-metrics dt {
  color: var(--app-muted);
  font-size: 12px;
}

.disorder-explanation-metrics dd {
  margin: 4px 0 0;
  color: var(--app-text);
  font-size: 14px;
  font-weight: 750;
  line-height: 1.45;
  overflow-wrap: anywhere;
}

.disorder-explanation-formula {
  display: grid;
  gap: 0;
  min-width: 0;
  border-top: 1px solid var(--app-border);
}

.disorder-explanation-formula p {
  display: grid;
  grid-template-columns: minmax(108px, 0.32fr) minmax(0, 1fr);
  gap: 12px;
  min-width: 0;
  margin: 0;
  padding: 9px 0;
  border-bottom: 1px solid var(--app-border);
}

.disorder-explanation-formula span {
  color: var(--app-muted);
  font-size: 12px;
}

.disorder-explanation-formula strong {
  min-width: 0;
  color: var(--app-text);
  font-family: ui-monospace, SFMono-Regular, Consolas, "Liberation Mono", monospace;
  font-size: 13px;
  font-weight: 700;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.disorder-explanation-notes {
  display: grid;
  gap: 4px;
  color: var(--app-muted);
  font-size: 12px;
  line-height: 1.55;
}

.skill-group-child-preview {
  display: grid;
  gap: 10px;
  min-width: 0;
  margin-top: 4px;
  padding-top: 12px;
  border-top: 1px solid var(--app-border);
}

.skill-group-child-preview-head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
}

.skill-group-child-preview-head strong {
  color: var(--app-text);
  font-size: 14px;
}

.skill-group-child-preview-head span {
  color: var(--app-muted);
  font-size: 12px;
}

.skill-group-child-list {
  display: grid;
  gap: 8px;
  min-width: 0;
  margin: 0;
  padding: 0;
  list-style: none;
}

.skill-group-child-item {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 10px;
  align-items: center;
  min-width: 0;
  padding: 10px;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius-sm);
  background: var(--app-panel);
}

.skill-group-child-order {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 34px;
  height: 26px;
  border-radius: 999px;
  background: var(--app-surface);
  color: var(--app-muted);
  font-size: 12px;
  font-weight: 700;
}

.skill-group-child-copy {
  display: grid;
  gap: 3px;
  min-width: 0;
}

.skill-group-child-copy strong,
.skill-group-child-copy small {
  min-width: 0;
  overflow-wrap: anywhere;
}

.skill-group-child-copy strong {
  color: var(--app-text);
  font-size: 13px;
  line-height: 1.35;
}

.skill-group-child-copy small,
.skill-group-child-preview-empty {
  color: var(--app-muted);
  font-size: 12px;
}

.skill-group-child-preview-empty {
  padding: 14px;
  border: 1px dashed var(--app-border);
  border-radius: var(--app-radius-sm);
  text-align: center;
}

@container ui-layout (max-width: 820px) {
  .calculation-settlement-selector {
    grid-template-columns: minmax(0, 1fr);
    gap: 8px;
  }

  .calculation-editor-grid--release {
    grid-template-columns: minmax(0, 1fr);
  }

  .disorder-explanation {
    padding: 14px;
  }

  .disorder-explanation-metrics {
    grid-template-columns: 1fr;
    gap: 8px;
  }

  .disorder-explanation-metrics div {
    padding: 0 0 8px;
    border-right: 0;
    border-bottom: 1px solid var(--app-border);
  }

  .disorder-explanation-metrics div:last-child {
    padding-bottom: 0;
    border-bottom: 0;
  }

  .disorder-explanation-formula p {
    grid-template-columns: 1fr;
    gap: 3px;
  }
}
</style>
