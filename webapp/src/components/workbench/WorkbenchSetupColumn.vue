<script setup lang="ts">
import { DEFAULT_TARGET_DEFENSE, DEFAULT_DAMAGE_STUN_MULTIPLIER_PERCENT } from "@core/damageTargetPresets.js"
import { RESISTANCE_ELEMENT_LABELS } from "@core/combatDefinitions.js"
import { computed, onBeforeUnmount } from "vue"
import { NButton, NInputNumber, NSelect, useMessage } from "naive-ui"
import { ArrowRight, CheckSquare, ChevronRight, Plus, SlidersHorizontal, Users } from "lucide-vue-next"
import AgentSelect from "@/components/AgentSelect.vue"
import ImageAvatar from "@/components/ImageAvatar.vue"
import LuminescenceParameterFields from "@/components/LuminescenceParameterFields.vue"
import WEngineSelect from "@/components/WEngineSelect.vue"
import { thumbnailForAgent } from "@/utils/assets"
import { damageEventSummaryTitle, damageModeLabel, entityMetaText, labelOf, skillCategoryLabel } from "@/utils/format"
import { SKILL_CATEGORY_KEYS as SKILL_CATEGORIES } from "@core/skillLevels.js"
import {
  damageSkillRowsWithGeneratedTotals,
  defaultSkillLevel,
  normalizeSkillLevel,
  skillLevelLabel,
  skillLevelValues,
} from "@core/skillMultiplierCandidates.js"
import { resolveDefaultCalculationConfig } from "@core/defaultCalculationConfig.js"
import type { SetupPanel } from "@/workbench/workbenchPanels"
import type { BuildSummary } from "./useBuildSummary"
import type { SetupDialogs } from "./useSetupDialogs"

const { panel, summary, dialogs } = defineProps<{
  panel: SetupPanel
  summary: BuildSummary
  dialogs: SetupDialogs
}>()

const {
  directory, selection, selectedAgent, importedAgentIds, optimizerBusy,
  agentLevel, coreSkillLevel, wEngineLevel, wEngineModificationLevel, setCinemaLevel, setPotentialLevel, selectWEngine,
  activeCalcResult, buffContextReady, buffContextError, retryWorkbench, selectAgent: changeAgent,
  activeBuffIds, defaultBuffIds, teammateSources, applyBuffs, anomalySourceSnapshotForAgent, isLuminescenceScore,
  displayedLuminescenceEvent, isPureLuminescenceMode, luminescenceParametersValid,
  saveCalculationConfig, saveCalculationAndTargetConfig, updateLuminescenceParameters,
} = panel
const {
  selectedWEngine, selectedSkillCatalog, selectedDamageEvent, currentDamageElement,
  activeSharedMechanismConflicts, characterBuffCount, teammateBuffCount, teammateWEngineBuffCount,
  teammateDriveDiscBuffCount, envTotalBuffCount, envCategoryPills, envSummaryText,
  resolvedTeammateSlots, hasAnyTeammateConfig, effectiveTargetConfig, activeLinkedBoss,
} = summary
const {
  buffPicker, calculationConfig, showBuffPicker, showCalculationConfig, showEnemyTargetModal,
  buffPickerScope, buffPickerInitialTab, openingBuffPicker, buffPickerResetNotice,
  buffPickerModalTitle, buffPickerAllowedCategories, buffPickerIncludeSkillsTab,
  buffPickerInitialTeamTarget, buffPickerNextStepLabel, advanceFromBuffPicker, openBuffPicker,
  openBossFromCalculationModal,
} = dialogs

const message = useMessage()

const {
  component: BuffPickerModal, mounted: buffPickerMounted, prefetch: prefetchBuffPicker,
} = buffPicker

const {
  component: CalculationConfigModal, mounted: calculationConfigMounted,
  prefetch: prefetchCalculationConfig,
} = calculationConfig

let disposed = false
onBeforeUnmount(() => { disposed = true })

const coreSkillOptions = computed(() => {
  const levels = selectedAgent.value?.coreSkill?.levels ?? []
  return [
    { label: "无核心技", value: "none" },
    ...levels.map((level: any) => {
      const value = String(level.level)
      const label = String(level.label?.zhCN ?? level.label?.en ?? value)
      return {
        label: label && label !== value ? `${value} - ${label}` : value,
        value: level.level,
      }
    }),
  ]
})
const cinemaLevelOptions = Array.from({ length: 7 }, (_, level) => ({ label: `${level} 影`, value: level }))
const potentialLevelOptions = computed(() => {
  const maxLevel = Math.max(0, Math.trunc(Number(selectedAgent.value?.potentialVision?.maxLevel ?? 0)))
  return Array.from({ length: maxLevel + 1 }, (_, level) => ({
    label: level === 0 ? "P0 · 关闭 / 未激发" : `P${level}`,
    value: level,
  }))
})
const modificationOptions = computed(() => {
  const min = Number(selectedWEngine.value?.modification?.minLevel ?? 1)
  const max = Number(selectedWEngine.value?.modification?.maxLevel ?? 5)
  return Array.from({ length: Math.max(1, max - min + 1) }, (_, index) => {
    const value = min + index
    return { label: `${value} 精`, value }
  })
})

const luminescence = computed(() => activeCalcResult.value?.damage?.events
  ?.find(item => item.settlementType === "luminescence")?.luminescence)
function nonNegativeMultiplier(input?: number) {
  const value = Number(input)
  return Number.isFinite(value) && value >= 0 ? value : undefined
}
const currentLuminescenceDamageMultiplier = computed(() => nonNegativeMultiplier(luminescence.value?.luminescenceDamageMultiplier))
const currentTeamAnomalyDamageMultiplier = computed(() => nonNegativeMultiplier(luminescence.value?.teamAnomalyDamageMultiplier))

const calculationModeLabel = computed(() => {
  if (selection.damageConfig.mode !== "adminDefault") {
    return damageModeLabel(selection.damageConfig.mode)
  }
  const config = resolveDefaultCalculationConfig(
    selectedAgent.value?.defaultCalculationConfig,
    selection.cinemaLevel,
    selection.potentialLevel,
  )
  if (!config) {
    return "默认方案"
  }
  const name = labelOf(config).trim()
  if (!name || name === "-") {
    return "默认方案"
  }
  return /^默认方案[（(·\s]/u.test(name) ? name : `默认方案 · ${name}`
})

const skillLevelControls = computed(() => SKILL_CATEGORIES.map(categoryId => {
  const category = selectedSkillCatalog.value?.categories?.find((item: any) => item.id === categoryId)
  if (!category) {
    return {
      id: categoryId,
      label: skillCategoryLabel(categoryId),
      value: Number(selection.skillLevels[categoryId] ?? 12),
      options: Array.from({ length: 16 }, (_, index) => ({ label: `LV${index + 1}`, value: index + 1 })),
      summary: "暂无倍率目录，按等级保存",
    }
  }
  const firstMove = (category.moves ?? []).find((move: any) => damageSkillRowsWithGeneratedTotals(category, move).length)
  const firstRow = firstMove ? damageSkillRowsWithGeneratedTotals(category, firstMove)[0] : null
  if (!firstMove || !firstRow) {
    return {
      id: categoryId,
      label: skillCategoryLabel(categoryId, category),
      value: Number(selection.skillLevels[categoryId] ?? 12),
      options: Array.from({ length: 16 }, (_, index) => ({ label: `LV${index + 1}`, value: index + 1 })),
      summary: "暂无可选伤害倍率，按等级保存",
    }
  }
  const value = normalizeSkillLevel(category, firstMove, firstRow, selection.skillLevels[categoryId] ?? defaultSkillLevel(category, firstMove, firstRow))
  return {
    id: categoryId,
    label: skillCategoryLabel(categoryId, category),
    value,
    options: skillLevelValues(category, firstMove, firstRow).map((level: any) => ({
      label: skillLevelLabel(category, level),
      value: level,
    })),
    summary: `${labelOf(firstMove)} · ${labelOf(firstRow)} · ${skillLevelLabel(category, value)}`,
  }
}))
const skillLevelsSummaryText = computed(() => skillLevelControls.value
  .map(control => String(control.value))
  .join("/"))
const agentEyebrowMeta = computed(() => selectedAgent.value ? entityMetaText(selectedAgent.value) : "")
// 事件摘要拆成“名称 + 次数”两列显示；标题文字末尾的“×N”就是次数。
const damageEventSummary = computed(() => (selection.damageConfig.events ?? []).map((event: any) => {
  const label = damageEventSummaryTitle(event, directory.meta, selectedSkillCatalog.value)
  const match = /^(.*?)\s*×\s*([\d.]+)$/.exec(label)
  return {
    id: event.id,
    label,
    name: match ? match[1] : label,
    count: match ? match[2] : "",
  }
}))
const damageEventTooltipText = computed(() => damageEventSummary.value
  .map((event: { label: string }) => event.label)
  .join(" / "))
const currentDamageModePill = computed(() => {
  if (isLuminescenceScore.value) return "队伍异常评分"
  const critMode = selectedDamageEvent.value?.critMode
  if (critMode === "crit") return "暴击"
  if (critMode === "nonCrit") return "非暴击"
  return "期望"
})

const characterModalSummary = computed(() => {
  if (!selectedAgent.value) return null
  return {
    name: labelOf(selectedAgent.value),
    meta: agentEyebrowMeta.value,
    src: thumbnailForAgent(selectedAgent.value),
    level: Number(agentLevel.value ?? 60),
    cinema: Number(selection.cinemaLevel ?? 0),
    potential: potentialLevelOptions.value.length > 1 ? Number(selection.potentialLevel ?? 0) : null,
    core: String(coreSkillLevel.value ?? "F"),
    wEngineName: selectedWEngine.value ? labelOf(selectedWEngine.value) : "",
    wEngineLevel: Number(wEngineLevel.value ?? 60),
    refine: Number(wEngineModificationLevel.value ?? 1),
  }
})

const emberSettlementEventCount = computed(() => (activeCalcResult.value?.damage?.events ?? [])
  .filter((event: any) => event?.kind === "emberSettlement").length)

const resistanceElementLabels: Readonly<Record<string, string>> = RESISTANCE_ELEMENT_LABELS

const bossCompactSummary = computed(() => {
  const linked = activeLinkedBoss.value
  const target = effectiveTargetConfig.value ?? {}
  const presets = directory.meta?.damageTargetPresets ?? []
  const preset = !linked ? presets.find((item: any) => item.id === target.presetId) : null
  const presetName = linked ? linked.name : (preset ? labelOf(preset) : "自定义 Boss")
  const rawDefense = linked
    ? linked.defense
    : (preset && Number.isFinite(Number(preset.defense)) ? Number(preset.defense) : Number(target.defense ?? DEFAULT_TARGET_DEFENSE))
  const defense = Math.round(rawDefense * 10) / 10
  const stunRatio = Number(target.stunMultiplierPercent ?? DEFAULT_DAMAGE_STUN_MULTIPLIER_PERCENT)
  const element = String(currentDamageElement.value ?? "")
  const resLabel = resistanceElementLabels[element]
  const resVal = resLabel ? Number(target.resistanceByElement?.[element] ?? 0) : null
  return {
    presetName,
    isBossLinked: Boolean(linked),
    statsText: `防御 ${defense} · 失衡 ${stunRatio}%${resLabel ? ` · ${resLabel}抗 ${resVal}%` : ""}`,
  }
})

async function selectAgent(agentId: string) {
  try {
    await changeAgent(agentId)
  } catch (error) {
    if (!disposed) message.error(error instanceof Error ? error.message : "队友资料同步失败，请打开 Buff 配置重试。")
  }
}
</script>

<template>
  <aside class="workbench-left workbench-column">
    <!-- 1. 角色与装备 -->
    <section class="workbench-card workbench-section workbench-agent-section card-agent">
      <div class="workbench-agent-hero">
        <div class="workbench-agent-step-eyebrow">
          <div class="workbench-step-title-group">
            <span class="workbench-step-badge">1</span>
            <h1 class="panel-title">角色与装备</h1>
          </div>
        </div>
        <AgentSelect
          class="workbench-entity-select"
          :value="selection.agentId"
          :items="directory.displayAgents"
          :imported-agent-ids="importedAgentIds"
          aria-label="选择角色"
          @update:value="value => selectAgent(String(value))"
        />
      </div>

      <div class="workbench-agent-body">
        <div
          class="build-compact-grid build-profile-grid ui-field-grid"
          :class="{ 'build-profile-grid--potential': selectedAgent?.potentialVision }"
          data-layout-surface="agent-profile-fields"
        >
          <label class="compact-field ui-field" data-layout-field>
            <span>等级</span>
            <NInputNumber v-model:value="agentLevel" :min="1" :max="60" :show-button="false" size="small" />
          </label>
          <label class="compact-field ui-field" data-layout-field>
            <span>影画</span>
            <NSelect
              :value="selection.cinemaLevel"
              :options="cinemaLevelOptions"
              size="small"
              @update:value="setCinemaLevel(Number($event ?? 0))"
            />
          </label>
          <label v-if="selectedAgent?.potentialVision" class="compact-field ui-field" data-layout-field>
            <span>潜能影像</span>
            <NSelect
              :value="selection.potentialLevel"
              :options="potentialLevelOptions"
              size="small"
              aria-label="潜能影像"
              @update:value="setPotentialLevel(Number($event ?? 0))"
            />
          </label>
          <label class="compact-field compact-field-wide ui-field" data-layout-field>
            <span>核心技</span>
            <NSelect v-model:value="coreSkillLevel" :options="coreSkillOptions" size="small" />
          </label>
        </div>

        <div class="workbench-w-engine-section">
          <WEngineSelect
            class="workbench-entity-select"
            :value="selection.wEngineId"
            :items="directory.displayWEngines"
            :agent="selectedAgent"
            aria-label="选择音擎"
            @update:value="selectWEngine"
          />
          <div class="build-compact-grid workbench-w-engine-inline-fields ui-field-grid" data-layout-surface="w-engine-fields">
            <label class="compact-field compact-field--inline ui-field" data-layout-field>
              <span>等级</span>
              <NInputNumber v-model:value="wEngineLevel" :min="0" :max="60" :show-button="false" size="small" />
            </label>
            <label class="compact-field compact-field--inline ui-field" data-layout-field>
              <span>精修</span>
              <NSelect v-model:value="wEngineModificationLevel" :options="modificationOptions" size="small" />
            </label>
          </div>
        </div>

        <button
          type="button"
          class="agent-summary-bar"
          data-testid="open-character-config"
          :disabled="openingBuffPicker || !buffContextReady"
          @pointerenter="prefetchBuffPicker()"
          @focus="prefetchBuffPicker()"
          @click="openBuffPicker('character', 'skills')"
        >
          <span class="agent-summary-text">
            <span>技能 <b>{{ skillLevelsSummaryText }}</b></span>
            <span class="agent-summary-dot">·</span>
            <span>自身/音擎 <b>{{ characterBuffCount }}</b> 项</span>
          </span>
          <span class="agent-summary-action">
            技能与增益
            <ChevronRight :size="14" aria-hidden="true" />
          </span>
        </button>
      </div>
    </section>

    <!-- 2. 队伍配置 -->
    <section
      class="workbench-card workbench-section card-team"
      @pointerenter="prefetchBuffPicker()"
      @focusin="prefetchBuffPicker()"
    >
      <div class="panel-header workbench-section-header workbench-compact-head">
        <div class="workbench-step-title-group">
          <span class="workbench-step-badge">2</span>
          <h2 class="panel-title">队伍配置</h2>
        </div>
        <span
          v-if="!hasAnyTeammateConfig"
          class="wb-pill wb-pill--warn"
          data-testid="workbench-team-status"
        >
          未选队友
        </span>
        <div
          v-else
          class="wb-gear-pills"
          data-testid="workbench-team-status"
          :title="`队友 Buff ${teammateBuffCount} · 队友音擎 ${teammateWEngineBuffCount} · 队友四件套 ${teammateDriveDiscBuffCount}`"
        >
          <button
            type="button"
            class="wb-pill wb-gear-pill"
            :class="{ 'wb-gear-pill--active': teammateWEngineBuffCount > 0 }"
            data-testid="workbench-team-wengine-pill"
            :disabled="openingBuffPicker || !buffContextReady"
            @click="openBuffPicker('team', 'teammateWEngine', 'wengine')"
          >
            音擎 {{ teammateWEngineBuffCount }}
          </button>
          <button
            type="button"
            class="wb-pill wb-gear-pill"
            :class="{ 'wb-gear-pill--active': teammateDriveDiscBuffCount > 0 }"
            data-testid="workbench-team-disc-pill"
            :disabled="openingBuffPicker || !buffContextReady"
            @click="openBuffPicker('team', 'teammateDriveDisc', 'disc4')"
          >
            四件套 {{ teammateDriveDiscBuffCount }}
          </button>
        </div>
      </div>
      <div class="workbench-section-body workbench-compact-body">
        <p v-if="buffContextError" class="workbench-inline-error" role="alert">
          <span>{{ buffContextError }}</span>
          <NButton size="tiny" @click="retryWorkbench">重试</NButton>
        </p>
        <p
          v-for="conflict in activeSharedMechanismConflicts"
          :key="conflict.key"
          class="workbench-inline-notice"
          role="status"
          data-testid="workbench-shared-mechanism-conflict-notice"
        >{{ conflict.message }}</p>
        <div class="team-slots">
          <button
            v-for="item in resolvedTeammateSlots"
            :key="item.index"
            type="button"
            class="team-slot-btn"
            :class="{ 'is-empty': !item.slot }"
            :data-testid="`workbench-teammate-slot-${item.index}`"
            :disabled="openingBuffPicker || !buffContextReady"
            @click="openBuffPicker('team', 'teammate', item.index === 1 ? 'slot1' : 'slot0')"
          >
            <template v-if="item.slot">
              <ImageAvatar :src="item.src" :name="item.name" :size="30" round />
              <span class="team-slot-copy">
                <strong>{{ item.name }}</strong>
                <small>{{ item.meta }}</small>
              </span>
            </template>
            <template v-else>
              <Plus :size="14" aria-hidden="true" />
              <span>选择队友 {{ item.index + 1 }}</span>
            </template>
          </button>
        </div>
        <NButton
          class="left-sec-btn workbench-action-button"
          size="small"
          data-testid="open-buff-picker"
          :loading="openingBuffPicker"
          :disabled="openingBuffPicker || !buffContextReady"
          @click="openBuffPicker('team', 'teammate')"
        >
          <template #icon><Users :size="15" /></template>
          <span>配置队友与装备增益</span>
          <ArrowRight :size="14" class="workbench-action-arrow" aria-hidden="true" />
        </NButton>
      </div>
    </section>

    <!-- 3. 环境与其他 Buff -->
    <section
      class="workbench-card workbench-section card-env"
      @pointerenter="prefetchBuffPicker()"
      @focusin="prefetchBuffPicker()"
    >
      <div class="panel-header workbench-section-header workbench-compact-head">
        <div class="workbench-step-title-group">
          <span class="workbench-step-badge">3</span>
          <h2 class="panel-title">环境与其他 Buff</h2>
        </div>
        <span
          class="wb-pill"
          :class="envTotalBuffCount > 0 ? 'wb-pill--ok' : 'wb-pill--muted'"
          data-testid="workbench-env-status"
        >
          {{ envTotalBuffCount > 0 ? `已启用 ${envTotalBuffCount} 项` : '未启用' }}
        </span>
      </div>
      <div class="workbench-section-body workbench-compact-body card-env-body">
        <div class="env-mini-pills" :title="envSummaryText">
          <button
            v-for="item in envCategoryPills"
            :key="item.key"
            type="button"
            class="env-mini-pill"
            :class="{ 'is-active': item.active }"
            :disabled="openingBuffPicker || !buffContextReady"
            @click="openBuffPicker('environment', item.key)"
          >
            <span class="env-mini-pill-k">{{ item.label }}</span>
            <strong :title="item.text">{{ item.text }}</strong>
          </button>
        </div>
        <NButton
          class="left-sec-btn workbench-action-button"
          size="small"
          data-testid="open-env-buff-picker"
          :loading="openingBuffPicker && buffPickerScope === 'environment'"
          :disabled="openingBuffPicker || !buffContextReady"
          @click="openBuffPicker('environment', 'field')"
        >
          <template #icon><SlidersHorizontal :size="14" /></template>
          <span>配置环境与 Boss Buff</span>
          <ArrowRight :size="14" class="workbench-action-arrow" aria-hidden="true" />
        </NButton>
      </div>
    </section>

    <!-- 4. 战斗与目标 -->
    <section class="workbench-card workbench-section workbench-calculation-section card-battle">
      <div class="panel-header workbench-section-header workbench-compact-head">
        <div class="workbench-step-title-group">
          <span class="workbench-step-badge">4</span>
          <h2 class="panel-title">战斗与目标</h2>
        </div>
        <span class="wb-pill wb-pill--muted">{{ currentDamageModePill }}</span>
      </div>
      <div class="workbench-section-body workbench-compact-body card-battle-body" data-layout-surface="calculation-summary">
        <button
          v-if="!isPureLuminescenceMode"
          type="button"
          class="battle-row battle-row--clickable"
          :title="damageEventTooltipText"
          :disabled="optimizerBusy || !selectedAgent"
          @pointerenter="prefetchCalculationConfig()"
          @focus="prefetchCalculationConfig()"
          @click="selectedAgent && (showCalculationConfig = true)"
        >
          <span class="battle-row-copy">
            <strong>{{ calculationModeLabel }}</strong>
            <small v-if="emberSettlementEventCount > 0">
              {{ damageEventSummary.length }} 项配置 · 另有 {{ emberSettlementEventCount }} 段烬灭
            </small>
            <small v-else>共 {{ damageEventSummary.length }} 项事件</small>
          </span>
          <ChevronRight :size="14" class="battle-row-chevron" aria-hidden="true" />
        </button>

        <div
          v-if="displayedLuminescenceEvent"
          class="battle-row battle-row--luminescence"
          :class="{ 'is-error': !luminescenceParametersValid }"
          data-testid="luminescence-summary-row"
        >
          <LuminescenceParameterFields
            :event="displayedLuminescenceEvent"
            :disabled="optimizerBusy"
            variant="compact"
            @update="updateLuminescenceParameters"
          />
        </div>

        <div class="battle-row" :class="{ 'is-boss-linked': bossCompactSummary.isBossLinked }">
          <div class="battle-row-copy">
            <strong class="battle-target-title">
              <span>{{ bossCompactSummary.presetName }}</span>
              <span v-if="bossCompactSummary.isBossLinked" class="battle-boss-tag">跟随 Boss</span>
            </strong>
            <small>{{ bossCompactSummary.statsText }}</small>
          </div>
          <NButton
            size="tiny"
            secondary
            :type="bossCompactSummary.isBossLinked ? 'primary' : 'default'"
            :disabled="!selectedAgent"
            data-testid="open-enemy-target-modal"
            @click="selectedAgent && (showEnemyTargetModal = true)"
          >{{ bossCompactSummary.isBossLinked ? '查看目标' : 'Boss 设置' }}</NButton>
        </div>

        <NButton
          class="left-sec-btn workbench-action-button card-battle-cta"
          size="small"
          data-testid="open-calculation-config"
          :disabled="optimizerBusy || !selectedAgent"
          @pointerenter="prefetchCalculationConfig()"
          @focus="prefetchCalculationConfig()"
          @click="selectedAgent && (showCalculationConfig = true)"
        >
          <template #icon><CheckSquare :size="15" /></template>
          <span>配置技能循环与目标</span>
          <ArrowRight :size="14" class="workbench-action-arrow" aria-hidden="true" />
        </NButton>
      </div>
    </section>
  </aside>

  <BuffPickerModal
    v-if="buffPickerMounted || showBuffPicker"
    v-model:show="showBuffPicker"
    :scope="buffPickerScope"
    :initial-team-target="buffPickerInitialTeamTarget"
    :agent-summary="characterModalSummary"
    :modal-title="buffPickerModalTitle"
    :allowed-categories="buffPickerAllowedCategories"
    :initial-tab="buffPickerInitialTab"
    :include-skills-tab="buffPickerIncludeSkillsTab"
    :skill-level-controls="skillLevelControls"
    :buffs="directory.combatBuffs"
    :selected-ids="activeBuffIds"
    :default-ids="defaultBuffIds"
    :added-buffs="selection.addedBuffs"
    :runtime-inputs="selection.runtimeInputs"
    :buff-picker-state="selection.buffPickerState"
    :reset-notice="buffPickerResetNotice"
    :meta="directory.meta"
    :drive-disc-sets="directory.displayDriveDiscSets"
    :agent-id="selection.agentId"
    :core-skill-level="String(coreSkillLevel)"
    :cinema-level="selection.cinemaLevel"
    :potential-level="selection.potentialLevel"
    :w-engine-id="selection.wEngineId"
    :w-engine-modification-level="wEngineModificationLevel"
    :in-combat-panel="activeCalcResult?.inCombat?.panel"
    :teammate-sources="teammateSources"
    :save="applyBuffs"
    :out-of-combat-panel="activeCalcResult?.outOfCombat?.panel"
    :target-config="selection.targetConfig"
    :damage-element="currentDamageElement"
    :next-step-label="buffPickerNextStepLabel"
    :advance-next="advanceFromBuffPicker"
  />

  <CalculationConfigModal
    v-if="calculationConfigMounted || showCalculationConfig"
    v-model:show="showCalculationConfig"
    :damage-config="selection.damageConfig"
    :skill-catalog="selectedSkillCatalog"
    :skill-levels="selection.skillLevels"
    :meta="directory.meta"
    :agent="selectedAgent"
    :cinema-level="selection.cinemaLevel"
    :potential-level="selection.potentialLevel"
    :combat-effects="activeCalcResult?.inCombat?.activeEffects ?? []"
    :release-context="{ inCombatPanel: activeCalcResult?.inCombat?.panel, outOfCombatPanel: activeCalcResult?.outOfCombat?.panel, outOfCombatBaseAtk: activeCalcResult?.outOfCombat?.base?.atk, coreSkillLevel: coreSkillLevel, luminescenceDamageMultiplier: currentLuminescenceDamageMultiplier, teamAnomalyDamageMultiplier: currentTeamAnomalyDamageMultiplier }"
    :source-snapshot-provider="anomalySourceSnapshotForAgent"
    :target-config="effectiveTargetConfig"
    :linked-boss="activeLinkedBoss"
    :damage-element="currentDamageElement"
    :save-handler="saveCalculationAndTargetConfig"
    @change-boss="openBossFromCalculationModal"
    @save="saveCalculationConfig"
  />
</template>

<style scoped src="../../styles/workbench-controls.css"></style>
<style scoped src="../../styles/workbench-setup.css"></style>
