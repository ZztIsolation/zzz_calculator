<script setup lang="ts">
import { nextTick, ref } from "vue"
import { NButton, NCheckbox, NInput, NInputNumber, NRadioButton, NRadioGroup, NScrollbar, NSelect, NTag } from "naive-ui"
import ImageAvatar from "@/components/ImageAvatar.vue"
import LayerSlider from "@/components/LayerSlider.vue"
import WorkbenchSegmentedControl from "@/components/workbench/WorkbenchSegmentedControl.vue"
import SkillTargetText from "./SkillTargetText.vue"
import { thumbnailForBuff } from "@/utils/assets"
import { buffDisplayName, buffSubtitle } from "@/utils/format"
import {
  localizedText,
  runtimeParameterDefinitions,
  runtimeSourceGroups,
  runtimeStackGroups,
} from "@core/shared-combat.js"
import type { BuffDraftSession } from "./useBuffDraftSession"
import { useEnvironmentBuffPanel } from "./useEnvironmentBuffPanel"
import {
  bossAppearanceKey,
  bossAppearanceLabel,
  bossAppearances,
  bossElementLabels,
  bossEntryGroups,
  customSkillTypeOptions,
  customTargetKindOptions,
  envBossIntelText,
  envBuffDisplayTitle,
  envBuffPeriodMeta,
  hasRuntimeControls,
  modifierLinesFor,
  ruleCoverageMaxPercent,
  ruleCoverageMinPercent,
  ruleCoverageStepPercent,
  runtimeParameterLabel,
} from "./buffPickerHelpers"

const props = defineProps<{
  session: BuffDraftSession
}>()

const env = useEnvironmentBuffPanel(props.session)
const customValueFieldRef = ref<HTMLElement | null>(null)
const inlineValueFieldRef = ref<HTMLElement | HTMLElement[] | null>(null)

function focusInputInside(host: HTMLElement | HTMLElement[] | null) {
  const target = Array.isArray(host) ? host[0] : host
  const input = target && typeof target.querySelector === "function"
    ? (target.querySelector("input") as HTMLInputElement | null)
    : null
  if (input) {
    input.focus()
    input.select()
  }
}

function focusCustomValueInput() {
  void nextTick(() => {
    focusInputInside(customValueFieldRef.value)
  })
}

function handleSelectCustomAttribute(optionId: string) {
  env.setCustomOptionId(optionId)
  focusCustomValueInput()
}

function handleCustomSubmit() {
  if (!env.canSubmitCustomBuff.value) return
  const wasEditing = Boolean(env.editingCustomBuffId.value)
  const added = env.addCustomBuff()
  if (added && !wasEditing) {
    focusCustomValueInput()
  }
}

function handleCustomInputEnter() {
  handleCustomSubmit()
}

function handleStartInlineValueEdit(card: any) {
  env.startInlineValueEdit(card)
  void nextTick(() => {
    focusInputInside(inlineValueFieldRef.value)
  })
}

function handleStartEditCustomBuff(buff: any) {
  const switched = env.startEditCustomBuff(buff)
  if (switched) {
    focusCustomValueInput()
  }
}

function handleConfirmSwitchEdit(saveCurrent: boolean) {
  const switched = saveCurrent
    ? env.saveDraftAndSwitchEdit()
    : env.discardDraftAndSwitchEdit()
  if (switched) {
    focusCustomValueInput()
  }
}
</script>

<template>
  <div
    :inert="session.saving.value || undefined"
    class="section-band buff-picker-layout is-env-layout calculation-modal-body ui-layout-scope"
    data-layout-surface="buff-picker"
  >
    <p v-if="session.saveError.value" class="buff-picker-error-notice" role="alert">{{ session.saveError.value }}</p>
    <p v-if="session.props.resetNotice" class="buff-picker-reset-notice" role="status" data-testid="buff-picker-reset-notice">{{ session.props.resetNotice }}</p>
    <p v-if="session.resyncNotice.value" class="buff-picker-resync-notice" role="status" data-testid="buff-picker-resync-notice">{{ session.resyncNotice.value }}</p>

    <div class="env-shell">
      <div class="env-top-bar" role="tablist" aria-label="环境 Buff 类别">
        <button
          v-for="card in env.envCategoryCards.value"
          :key="card.name"
          type="button"
          role="tab"
          class="n-tabs-tab env-cat-card"
          :class="{ 'is-active': env.activeTab.value === card.name, 'is-configured': card.configured }"
          :data-testid="`env-tab-${card.name}`"
          :aria-selected="env.activeTab.value === card.name"
          @click="env.activeTab.value = card.name"
        >
          <span class="env-cat-card-head">
            <strong class="env-cat-card-title">{{ card.title }}</strong>
            <span class="env-cat-card-badge" :class="{ 'is-configured': card.configured }">{{ card.badge }}</span>
          </span>
          <small class="env-cat-card-sub" :title="card.statusText">{{ card.statusText }}</small>
        </button>
      </div>

      <div
        v-if="env.pendingCommitAction.value"
        class="env-custom-draft-guard"
        role="alert"
        data-testid="env-custom-draft-guard"
      >
        <span class="env-custom-draft-guard-text">
          {{ env.editingCustomBuffId.value ? '当前编辑的自定义 Buff 尚未保存。' : '还有一条自定义 Buff 尚未添加到列表。' }}
        </span>
        <span class="env-custom-draft-guard-actions">
          <NButton size="tiny" @click="env.continueEditingPendingCustomDraft">继续编辑</NButton>
          <NButton size="tiny" quaternary @click="env.discardPendingCustomDraftAndCommit">放弃并应用</NButton>
          <NButton size="tiny" type="primary" @click="env.addPendingCustomDraftAndCommit">
            {{ env.editingCustomBuffId.value ? '保存并应用' : '加入并应用' }}
          </NButton>
        </span>
      </div>

      <div
        v-else-if="env.pendingEditSwitchTarget.value"
        class="env-custom-draft-guard"
        role="alert"
        data-testid="env-custom-edit-switch-guard"
      >
        <span class="env-custom-draft-guard-text">
          当前左侧有未保存的自定义 Buff 草稿，是否切换编辑「{{ env.pendingEditSwitchTarget.value.lines[0]?.statText || env.pendingEditSwitchTarget.value.name }}」？
        </span>
        <span class="env-custom-draft-guard-actions">
          <NButton size="tiny" @click="env.cancelPendingEditSwitch">继续当前编辑</NButton>
          <NButton size="tiny" quaternary @click="handleConfirmSwitchEdit(false)">放弃草稿并切换</NButton>
          <NButton
            v-if="env.canSubmitCustomBuff.value"
            size="tiny"
            type="primary"
            @click="handleConfirmSwitchEdit(true)"
          >{{ env.editingCustomBuffId.value ? '保存后切换' : '添加后切换' }}</NButton>
        </span>
      </div>

      <div
        v-if="env.activeTab.value === 'field' || env.activeTab.value === 'boss'"
        class="env-filter-bar"
        :data-layout-surface="env.activeTab.value === 'field' ? 'field-buff-filters' : 'boss-buff-filters'"
      >
        <template v-if="env.activeTab.value === 'field'">
          <NSelect
            v-model:value="env.fieldVersion.value"
            class="env-filter-version"
            size="small"
            aria-label="场地版本"
            :options="env.fieldVersionOptions.value"
          />
          <NSelect
            v-model:value="env.fieldPeriod.value"
            class="env-filter-period"
            size="small"
            aria-label="场地区间与期数"
            :options="env.fieldPeriodOptions.value"
          />
        </template>
        <template v-else>
          <NSelect
            v-model:value="env.bossVersion.value"
            class="env-filter-version"
            size="small"
            aria-label="Boss 版本"
            data-testid="boss-version-filter"
            :options="env.bossVersionOptions.value"
          />
          <NSelect
            v-model:value="env.bossPeriod.value"
            class="env-filter-period"
            size="small"
            aria-label="Boss 期数"
            data-testid="boss-period-filter"
            :options="env.bossPeriodOptions.value"
          />
        </template>
        <NInput
          v-model:value="env.query.value"
          class="env-filter-search"
          size="small"
          clearable
          :placeholder="env.activeTab.value === 'field' ? '跨期搜索场地 Buff、效果...' : '跨期搜索 Boss、敌情、弱点...'"
        />
        <span v-if="env.query.value.trim()" class="env-search-badge">跨期匹配 {{ env.visibleBuffs.value.length }} 项</span>
      </div>

      <!-- 场地 / Boss 主从双栏 -->
      <div v-if="env.activeTab.value === 'field' || env.activeTab.value === 'boss'" class="env-split">
        <section class="env-pane env-pane--list" data-testid="env-candidate-pane">
          <NScrollbar class="buff-list-scrollbar">
            <div class="env-option-list">
              <button
                v-for="buff in env.visibleBuffs.value"
                :key="buff.id"
                type="button"
                class="env-option-card"
                :class="{ 'is-selected': session.draft.value.has(buff.id) }"
                :data-buff-id="buff.id"
                :aria-pressed="session.draft.value.has(buff.id)"
                @click="session.toggle(buff.id, !session.draft.value.has(buff.id))"
              >
                <span class="env-radio-dot" :class="{ 'is-checked': session.draft.value.has(buff.id) }" aria-hidden="true" />
                <ImageAvatar
                  v-if="env.activeTab.value === 'boss'"
                  :src="thumbnailForBuff(buff)"
                  :name="envBuffDisplayTitle(buff)"
                  :size="40"
                />
                <span class="env-option-body">
                  <span class="env-option-head">
                    <strong class="env-option-title" :title="envBuffDisplayTitle(buff)">{{ envBuffDisplayTitle(buff) }}</strong>
                    <span v-if="env.query.value.trim() && envBuffPeriodMeta(buff)" class="env-option-period">{{ envBuffPeriodMeta(buff) }}</span>
                    <span
                      v-if="env.envBuffApplicabilityFor(buff)?.badgeText"
                      class="ta-inapplicable-badge"
                      data-testid="buff-inapplicable-badge"
                    >{{ env.envBuffApplicabilityFor(buff)?.badgeText }}</span>
                  </span>
                  <span v-if="env.activeTab.value === 'boss' && buff.target" class="env-option-boss-meta">
                    <span class="env-mini-stat">防 {{ buff.target.defense ?? '?' }}</span>
                    <span
                      v-if="(buff.target.weaknessElements ?? []).length"
                      class="env-mini-stat env-mini-stat--weak"
                    >弱 {{ (buff.target.weaknessElements ?? []).map((el: string) => bossElementLabels[el] ?? el).join('/') }}</span>
                    <span
                      v-if="(buff.target.resistanceElements ?? []).length"
                      class="env-mini-stat env-mini-stat--res"
                    >抗 {{ (buff.target.resistanceElements ?? []).map((el: string) => bossElementLabels[el] ?? el).join('/') }}</span>
                  </span>
                  <small class="env-option-summary" :title="env.summaryFor(buff)">{{ env.summaryFor(buff) }}</small>
                </span>
              </button>
              <div v-if="!env.visibleBuffs.value.length" class="empty-state">
                {{ env.activeTab.value === 'field' ? '没有匹配的场地 Buff' : '没有匹配的 Boss 敌情' }}
              </div>
            </div>
          </NScrollbar>
        </section>

        <section class="env-pane env-pane--detail" data-testid="env-detail-pane">
          <NScrollbar class="buff-list-scrollbar">
            <div v-if="env.activePinnedEnvBuff.value" class="env-detail-card" :data-buff-id="env.activePinnedEnvBuff.value.id">
              <header class="env-detail-head" data-testid="env-pinned-selection">
                <div class="env-detail-identity">
                  <ImageAvatar
                    v-if="env.activeTab.value === 'boss'"
                    :src="thumbnailForBuff(env.activePinnedEnvBuff.value)"
                    :name="envBuffDisplayTitle(env.activePinnedEnvBuff.value)"
                    :size="46"
                  />
                  <div class="env-detail-title-wrap">
                    <div class="env-detail-title-row">
                      <h3>{{ envBuffDisplayTitle(env.activePinnedEnvBuff.value) }}</h3>
                      <span
                        v-if="env.envBuffApplicabilityFor(env.activePinnedEnvBuff.value)?.badgeText"
                        class="ta-inapplicable-badge"
                        data-testid="buff-inapplicable-badge"
                      >{{ env.envBuffApplicabilityFor(env.activePinnedEnvBuff.value)?.badgeText }}</span>
                    </div>
                    <div class="env-detail-sub-row">
                      <span v-if="envBuffPeriodMeta(env.activePinnedEnvBuff.value)" class="env-detail-period">{{ envBuffPeriodMeta(env.activePinnedEnvBuff.value) }}</span>
                      <span v-if="env.activePinnedEnvHidden.value" class="v3-pill v3-pill--amber">不在当前筛选内 · 已保留</span>
                    </div>
                  </div>
                </div>
                <div class="env-detail-head-actions">
                  <NButton v-if="env.activePinnedEnvHidden.value" size="tiny" secondary data-testid="env-pinned-locate" @click="env.locatePinnedEnvBuff">查看该项</NButton>
                  <NButton size="tiny" quaternary data-testid="env-pinned-clear" @click="env.clearPinnedEnvBuff">清除已选</NButton>
                </div>
              </header>

              <!-- Boss 防御/弱点/抗性标签 + 自动关联敌方目标说明（4A） -->
              <div v-if="env.activeTab.value === 'boss'" class="env-boss-meta-strip">
                <div class="env-boss-tags">
                  <NTag size="small">防御 {{ env.activePinnedEnvBuff.value.target?.defense ?? '未知' }}</NTag>
                  <NTag v-for="element in env.activePinnedEnvBuff.value.target?.weaknessElements ?? []" :key="`weak-${element}`" size="small" type="success">弱点 · {{ bossElementLabels[element] ?? element }}</NTag>
                  <NTag v-for="element in env.activePinnedEnvBuff.value.target?.resistanceElements ?? []" :key="`res-${element}`" size="small" type="error">抗性 · {{ bossElementLabels[element] ?? element }}</NTag>
                </div>
                <div class="env-boss-sync-row" data-testid="env-boss-auto-link-note">
                  <span class="env-boss-sync-applied">✓ 应用后将自动设为敌方目标（固定防御与六属性抗性，取消选择即恢复原自定义目标）</span>
                </div>
              </div>

              <!-- 核心参数与规则调节（层数滑条与开关置顶，打开即见） -->
              <div class="env-detail-controls">
                <div v-if="runtimeParameterDefinitions(env.activePinnedEnvBuff.value).length" class="buff-runtime-parameters">
                  <label v-for="definition in runtimeParameterDefinitions(env.activePinnedEnvBuff.value)" :key="definition.id" class="buff-runtime-parameter">
                    <span>{{ runtimeParameterLabel(definition) }}</span>
                    <NRadioGroup :value="session.runtimeParameterValue(env.activePinnedEnvBuff.value, definition)" size="small">
                      <NRadioButton
                        v-for="value in definition.values ?? []"
                        :key="String(value)"
                        :value="value"
                        :label="String(value)"
                        @click="session.setRuntimeParameterValue(env.activePinnedEnvBuff.value, definition, value)"
                      />
                    </NRadioGroup>
                  </label>
                </div>

                <div v-if="hasRuntimeControls(env.activePinnedEnvBuff.value)" class="env-runtime-strip" data-layout-surface="buff-runtime">
                  <div v-for="group in runtimeSourceGroups(env.activePinnedEnvBuff.value)" :key="group.key" class="metric runtime-metric ui-field" data-layout-field>
                    <dt>{{ group.label || "来源数值" }}</dt>
                    <dd>
                      <NInputNumber
                        :value="session.runtimeFor(env.activePinnedEnvBuff.value).effects?.[group.ruleIds?.[0]]?.sourceValue ?? group.defaultValue ?? 0"
                        :min="Number.isFinite(group.min) ? group.min : undefined"
                        :max="Number.isFinite(group.max) ? group.max : undefined"
                        :step="Number.isFinite(group.step) ? group.step : undefined"
                        size="small"
                        @update:value="session.setSourceValue(env.activePinnedEnvBuff.value, group, Number($event))"
                      />
                    </dd>
                  </div>
                  <div v-for="group in runtimeStackGroups(env.activePinnedEnvBuff.value)" :key="group.key" class="env-layer-field ui-field" data-layout-field>
                    <LayerSlider
                      :label="group.label || '层数'"
                      :value="session.runtimeFor(env.activePinnedEnvBuff.value).effects?.[group.ruleIds?.[0]]?.stacks ?? group.defaultStacks ?? group.maxStacks ?? 1"
                      :min="0"
                      :max="group.maxStacks ?? 99"
                      :step="1"
                      @update:value="session.setStacks(env.activePinnedEnvBuff.value, group, Number($event))"
                    />
                  </div>
                </div>

                <div v-if="env.envEffectRowsFor(env.activePinnedEnvBuff.value).length || modifierLinesFor(env.activePinnedEnvBuff.value).length" class="env-rule-list">
                  <div
                    v-for="row in env.envEffectRowsFor(env.activePinnedEnvBuff.value)"
                    :key="row.id"
                    class="env-rule-row"
                    :class="{ 'is-disabled': !row.enabled }"
                  >
                    <div class="env-rule-copy">
                      <SkillTargetText :text="row.text" />
                      <span
                        v-if="row.applicability?.scopeLabel"
                        class="ta-rule-scope"
                        :class="{ 'is-inapplicable': row.applicability.appliesToAgent === false }"
                        data-testid="buff-rule-scope-tag"
                      >{{ row.applicability.appliesToAgent === false && !env.envBuffApplicabilityFor(env.activePinnedEnvBuff.value)?.badgeText ? `${row.applicability.scopeLabel} · 当前角色不生效` : row.applicability.scopeLabel }}</span>
                    </div>
                    <div class="rule-runtime-controls">
                      <span
                        v-if="row.teamLabel"
                        class="ta-rule-scope"
                        :class="{ 'is-inapplicable': !row.teamMet }"
                        data-testid="field-team-status"
                      >{{ row.teamLabel }}</span>
                      <NCheckbox
                        v-if="row.teamMet !== false"
                        class="rule-enabled-control"
                        :checked="row.enabled"
                        @update:checked="session.setRuleEnabled(env.activePinnedEnvBuff.value, row.rule, Boolean($event))"
                      >启用</NCheckbox>
                      <label v-if="row.coverage" class="rule-coverage-control">
                        <span>覆盖率</span>
                        <NInputNumber
                          :value="session.ruleCoveragePercent(row.rule, env.activePinnedEnvBuff.value)"
                          :min="ruleCoverageMinPercent(row.coverage)"
                          :max="ruleCoverageMaxPercent(row.coverage)"
                          :step="ruleCoverageStepPercent(row.coverage)"
                          :disabled="!row.enabled"
                          size="small"
                          @update:value="session.setRuleCoveragePercent(env.activePinnedEnvBuff.value, row, $event)"
                        />
                        <span class="rule-coverage-unit">%</span>
                      </label>
                    </div>
                  </div>
                  <div v-for="(line, index) in modifierLinesFor(env.activePinnedEnvBuff.value)" :key="`modifier-${index}-${line}`" class="env-modifier-line">{{ line }}</div>
                </div>
              </div>

              <!-- 原文 / 敌情（单次完整呈现，不二次折叠，不重复渲染） -->
              <div class="env-detail-prose">
                <template v-if="env.activeTab.value === 'boss'">
                  <div v-if="envBossIntelText(env.activePinnedEnvBuff.value)" class="env-prose-block">
                    <span class="env-prose-label">敌情机制</span>
                    <p class="env-prose-text" data-testid="env-boss-intel">{{ envBossIntelText(env.activePinnedEnvBuff.value) }}</p>
                  </div>
                  <div v-for="group in bossEntryGroups(env.activePinnedEnvBuff.value)" :key="group.key" class="env-boss-group">
                    <span class="env-prose-label">{{ group.label }}</span>
                    <div v-for="entry in group.entries" :key="entry.id" class="env-boss-entry">
                      <span class="env-boss-entry-copy">
                        <b>{{ localizedText(entry.name) }}</b>
                        <span>{{ localizedText(entry.description) }}</span>
                      </span>
                      <NTag size="small" :type="entry.calculationStatus === 'modeled' ? 'success' : 'warning'">
                        {{ entry.calculationStatus === 'modeled' ? '参与计算' : '仅说明' }}
                      </NTag>
                    </div>
                  </div>
                  <div v-if="bossAppearances(env.activePinnedEnvBuff.value).length > 1" class="env-appearances-row">
                    <span class="env-prose-label">登场期数</span>
                    <div class="chip-row">
                      <NTag v-for="appearance in bossAppearances(env.activePinnedEnvBuff.value)" :key="bossAppearanceKey(appearance)" size="small">{{ bossAppearanceLabel(appearance) }}</NTag>
                    </div>
                  </div>
                </template>
                <template v-else>
                  <div v-if="buffSubtitle(env.activePinnedEnvBuff.value)" class="env-prose-block">
                    <span class="env-prose-label">场地效果原文</span>
                    <p class="env-prose-text" data-testid="env-field-lore">{{ buffSubtitle(env.activePinnedEnvBuff.value) }}</p>
                  </div>
                </template>
              </div>
            </div>

            <div v-else class="env-detail-empty">
              <strong>{{ env.activeTab.value === 'field' ? '未启用场地 Buff' : '未启用 Boss Buff' }}</strong>
              <p>从左侧列表点选一项，即可在此调整层数、覆盖率并查看完整机制说明。</p>
            </div>
          </NScrollbar>
        </section>
      </div>

      <!-- 自定义 Buff 左右双栏（左 58% 常驻属性选择区 / 右 42% 紧凑可操作清单） -->
      <div v-else class="env-split env-split--custom">
        <section class="env-pane env-pane--custom-form" data-testid="env-custom-form-pane">
          <div class="custom-picker-top">
            <div class="custom-target-bar">
              <WorkbenchSegmentedControl
                :model-value="env.customRow.value.targetKind"
                :options="customTargetKindOptions"
                aria-label="增幅对象"
                @update:model-value="env.setCustomTargetKind($event)"
              />
            </div>

            <!-- 指定角色招式：可折叠作用范围摘要条 -->
            <div v-if="env.customRow.value.targetKind === 'specific'" class="custom-scope-box" data-testid="custom-specific-scope-box">
              <div class="custom-scope-summary-row">
                <span class="custom-scope-summary-text" :title="env.currentSpecificTargetSummary.value">
                  <span class="custom-scope-k">作用范围</span>
                  <strong>{{ env.currentSpecificTargetSummary.value }}</strong>
                </span>
                <NButton size="tiny" quaternary @click="env.toggleSkillTargetExpanded">
                  {{ env.skillTargetExpanded.value ? '收起 ▴' : '修改范围 ▾' }}
                </NButton>
              </div>
              <div
                v-if="env.skillTargetExpanded.value"
                class="custom-skill-target-grid"
                data-layout-surface="custom-skill-target"
              >
                <label class="custom-field" data-layout-field>
                  <span>角色</span>
                  <NSelect
                    size="small"
                    :value="env.customSkillTargetFields.value.target.agentSkillId"
                    :options="env.customSkillTargetFields.value.skillOptions"
                    @update:value="env.updateCustomSkillAgent(String($event))"
                  />
                </label>
                <label class="custom-field" data-layout-field>
                  <span>技能大类</span>
                  <NSelect
                    size="small"
                    :value="env.customSkillTargetFields.value.target.skillType"
                    :options="env.customSkillTargetFields.value.skillTypeOptions"
                    @update:value="env.updateCustomSkillType(String($event))"
                  />
                </label>
                <label class="custom-field" data-layout-field>
                  <span>招式</span>
                  <NSelect
                    size="small"
                    :value="env.customSkillTargetFields.value.target.moveId ?? ''"
                    :options="env.customSkillTargetFields.value.moveOptions"
                    @update:value="env.updateCustomSkillMove(String($event))"
                  />
                </label>
                <label v-if="env.customSkillTargetFields.value.target.moveId" class="custom-field custom-field--span-full custom-field--row-inline" data-layout-field>
                  <span>倍率行</span>
                  <NSelect
                    size="small"
                    :value="env.customSkillTargetFields.value.target.rowId ?? ''"
                    :options="env.customSkillTargetFields.value.rowOptions"
                    @update:value="env.updateCustomSkillRow(String($event))"
                  />
                </label>
              </div>
            </div>

            <!-- 通用技能大类 -->
            <div v-if="env.customRow.value.targetKind === 'skillType'" class="custom-scope-box">
              <label class="custom-field custom-general-skill-types" data-layout-field>
                <span>技能大类</span>
                <NSelect
                  size="small"
                  multiple
                  filterable
                  :value="env.customRow.value.skillTargets.map((target: any) => target.skillType)"
                  :options="customSkillTypeOptions"
                  placeholder="请选择至少一个技能大类"
                  @update:value="env.updateCustomGeneralSkillTypes($event)"
                />
              </label>
            </div>

            <!-- 常驻搜索 + 分类切换 -->
            <div class="custom-attr-toolbar">
              <NInput
                v-model:value="env.attributeSearchQuery.value"
                size="small"
                clearable
                placeholder="搜索属性或简称，如 暴伤、固防、减抗"
                data-testid="custom-attr-search"
              />
              <div
                v-if="!env.isSearchingAttributes.value"
                class="custom-attr-categories"
                role="tablist"
                aria-label="增幅属性分类"
              >
                <button
                  v-for="cat in env.customUiCategories.value"
                  :key="cat.key"
                  type="button"
                  role="tab"
                  class="custom-cat-chip"
                  :class="{ 'is-active': env.activeAttributeCategory.value === cat.key }"
                  :aria-selected="env.activeAttributeCategory.value === cat.key"
                  :data-testid="`custom-cat-${cat.key}`"
                  @click="env.activeAttributeCategory.value = cat.key"
                >{{ cat.label }}</button>
              </div>
            </div>
          </div>

          <!-- 常驻属性选择网格（方案 1A：短网格按内容自然收紧，超长时内部单滚动） -->
          <div class="custom-attr-scroll">
            <div class="custom-attr-stage" data-testid="custom-attr-grid">
              <!-- 面板分类：3×3 攻/生/防基准矩阵 + 其余面板 -->
              <template v-if="env.panelMatrixRows.value.length">
                <div class="custom-panel-matrix" data-testid="custom-panel-matrix">
                  <div class="custom-panel-matrix-head">
                    <span />
                    <span>固定值</span>
                    <span>基础%</span>
                    <span>局外%</span>
                  </div>
                  <div v-for="row in env.panelMatrixRows.value" :key="row.key" class="custom-panel-matrix-row">
                    <span class="custom-panel-matrix-label">{{ row.label }}</span>
                    <button
                      v-for="item in row.cells"
                      :key="item.id"
                      type="button"
                      class="custom-attr-tile"
                      :class="{ 'is-active': env.customRow.value.optionId === item.id }"
                      :data-option-id="item.id"
                      @click="handleSelectCustomAttribute(item.id)"
                    >{{ item.displayLabel }}</button>
                  </div>
                </div>
                <div v-if="env.panelOtherAttributes.value.length" class="custom-attr-grid">
                  <button
                    v-for="item in env.panelOtherAttributes.value"
                    :key="item.id"
                    type="button"
                    class="custom-attr-tile"
                    :class="{ 'is-active': env.customRow.value.optionId === item.id }"
                    :data-option-id="item.id"
                    @click="handleSelectCustomAttribute(item.id)"
                  >{{ item.displayLabel }}</button>
                </div>
              </template>

              <!-- 增伤 / 贯穿与锐化：通用项 + 2×3 带官方图标六属性 -->
              <template v-else-if="env.splitElementalView.value">
                <div v-if="env.splitElementalView.value.general.length" class="custom-attr-grid">
                  <button
                    v-for="item in env.splitElementalView.value.general"
                    :key="item.id"
                    type="button"
                    class="custom-attr-tile"
                    :class="{ 'is-active': env.customRow.value.optionId === item.id }"
                    :data-option-id="item.id"
                    @click="handleSelectCustomAttribute(item.id)"
                  >{{ item.displayLabel }}</button>
                </div>
                <div class="custom-attr-grid custom-attr-grid--elements">
                  <button
                    v-for="item in env.splitElementalView.value.elemental"
                    :key="item.id"
                    type="button"
                    class="custom-attr-tile custom-attr-tile--with-icon"
                    :class="{ 'is-active': env.customRow.value.optionId === item.id }"
                    :data-option-id="item.id"
                    @click="handleSelectCustomAttribute(item.id)"
                  >
                    <img v-if="item.icon" :src="item.icon" alt="" class="custom-attr-icon" />
                    <span>{{ item.displayLabel }}</span>
                  </button>
                </div>
              </template>

              <!-- 常用 / 异常 / 敌方 / 技能倍率 / 实时搜索结果 -->
              <template v-else-if="env.visibleCustomAttributes.value.length">
                <div class="custom-attr-grid">
                  <button
                    v-for="item in env.visibleCustomAttributes.value"
                    :key="item.id"
                    type="button"
                    class="custom-attr-tile"
                    :class="{
                      'is-active': env.customRow.value.optionId === item.id,
                      'custom-attr-tile--with-icon': Boolean(item.icon),
                    }"
                    :data-option-id="item.id"
                    @click="handleSelectCustomAttribute(item.id)"
                  >
                    <img v-if="item.icon" :src="item.icon" alt="" class="custom-attr-icon" />
                    <span>{{ item.displayLabel }}</span>
                  </button>
                </div>
              </template>

              <div v-else class="custom-attr-empty">
                <p>没有匹配“{{ env.attributeSearchQuery.value }}”的增幅属性</p>
                <NButton size="tiny" secondary @click="env.attributeSearchQuery.value = ''">清空搜索</NButton>
              </div>
            </div>
          </div>

          <!-- 底部紧贴网格的参数与提交卡（方案 1A：紧跟网格末行，消除空洞） -->
          <div class="custom-composer-bar" :class="{ 'is-ready': env.canSubmitCustomBuff.value, 'is-editing': Boolean(env.editingCustomBuffId.value) }" data-layout-surface="custom-buff-effect">
            <div class="custom-composer-head">
              <span class="custom-composer-selected">
                <NTag v-if="env.editingCustomBuffId.value" size="tiny" type="info" :bordered="false">编辑中</NTag>
                <strong>{{ env.selectedCustomOption.value?.displayLabel ?? '请选择属性' }}</strong>
              </span>
              <span class="custom-composer-head-actions">
                <NButton
                  size="tiny"
                  quaternary
                  data-testid="custom-toggle-note-btn"
                  @click="env.showCustomNameInput.value = !env.showCustomNameInput.value"
                >{{ env.showCustomNameInput.value ? '收起备注' : (env.customName.value.trim() ? '修改备注' : '＋ 备注名') }}</NButton>
                <NButton v-if="env.editingCustomBuffId.value" size="tiny" quaternary @click="env.cancelEditCustomBuff">取消编辑</NButton>
              </span>
            </div>

            <div v-if="env.showCustomNameInput.value" class="custom-composer-note-row">
              <NInput
                v-model:value="env.customName.value"
                size="small"
                clearable
                placeholder="可选备注名（如：模拟新队友），留空自动按属性展示"
              />
            </div>

            <div class="custom-composer-inputs">
              <label ref="customValueFieldRef" class="custom-composer-field custom-composer-field--value" data-layout-field>
                <span>数值{{ env.customValueUnit.value ? `（${env.customValueUnit.value}）` : '' }}</span>
                <NInputNumber
                  v-model:value="env.customRow.value.value"
                  size="small"
                  :step="env.customValueStep.value"
                  placeholder="输入数值，回车添加"
                  @keydown.enter.prevent="handleCustomInputEnter"
                />
              </label>
              <label class="custom-composer-field custom-composer-field--coverage" data-layout-field>
                <span>覆盖率（%）</span>
                <NInputNumber
                  v-model:value="env.customRow.value.coveragePercent"
                  size="small"
                  :min="0"
                  :max="100"
                  :step="5"
                  @keydown.enter.prevent="handleCustomInputEnter"
                />
              </label>
              <NButton
                type="primary"
                size="small"
                class="custom-composer-submit"
                :disabled="!env.canSubmitCustomBuff.value"
                @click="handleCustomSubmit"
              >{{ env.editingCustomBuffId.value ? '保存修改' : '添加' }}</NButton>
            </div>

            <p
              v-if="env.customValidationError.value && (env.submitAttempted.value || (env.customRow.value.targetKind === 'skillType' && !env.customRow.value.skillTargets.length) || Number(env.customRow.value.coveragePercent) < 0 || Number(env.customRow.value.coveragePercent) > 100)"
              class="env-custom-validation-hint"
              role="status"
              data-testid="env-custom-validation-hint"
            >{{ env.customValidationError.value }}</p>
          </div>
        </section>

        <!-- 右侧紧凑可操作清单 -->
        <section class="env-pane env-pane--custom-list" data-testid="env-custom-list-pane">
          <div class="env-custom-list-head">
            <strong>
              已添加 {{ env.envCustomBuffTotalCount.value }} 项<template v-if="env.envCustomBuffTotalCount.value > 0 && env.envCustomBuffCount.value < env.envCustomBuffTotalCount.value"> · 启用 {{ env.envCustomBuffCount.value }} 项</template>
            </strong>
            <NInput
              v-if="env.envCustomBuffTotalCount.value > 0 || env.customQuery.value"
              v-model:value="env.customQuery.value"
              size="small"
              clearable
              placeholder="搜索已添加项"
              class="env-custom-list-search"
            />
          </div>
          <NScrollbar class="buff-list-scrollbar">
            <div v-if="env.customBuffCards.value.length" class="env-custom-added-list">
              <article
                v-for="card in env.customBuffCards.value"
                :key="card.id"
                class="env-custom-added-card"
                :class="{
                  'is-editing': env.editingCustomBuffId.value === card.id,
                  'is-disabled': !card.enabled,
                  'is-just-added': env.recentlyAddedBuffId.value === card.id,
                }"
                :data-buff-id="card.id"
              >
                <div class="env-custom-added-main">
                  <div class="env-custom-added-head-left">
                    <NCheckbox
                      :checked="card.enabled"
                      :aria-label="`启用 ${card.lines[0]?.statText || card.name}`"
                      @update:checked="env.toggleCustomBuffEnabled(card.id, $event)"
                    />
                    <div class="env-custom-added-copy">
                      <!-- 单条标准 Buff：属性名为主标题，备注名为轻标签，杜绝重复 -->
                      <template v-if="card.lines.length === 1">
                        <div class="env-custom-added-title-row">
                          <strong>{{ card.lines[0]!.statText }}</strong>
                          <NTag v-if="card.displayNote" size="tiny" :bordered="false">{{ card.displayNote }}</NTag>
                          <NTag v-if="!card.enabled" size="tiny" :bordered="false">已停用</NTag>
                          <NTag v-if="card.readonlyReason" size="tiny" type="warning" :bordered="false">{{ card.readonlyReason }}</NTag>
                        </div>
                        <small class="env-custom-line-meta">
                          <span>{{ card.lines[0]!.scopeText }}</span>
                          <span v-if="card.lines[0]!.coverageText"> · {{ card.lines[0]!.coverageText }}</span>
                          <span v-if="card.lines[0]!.legacyNote"> · {{ card.lines[0]!.legacyNote }}</span>
                        </small>
                      </template>

                      <!-- 多效果旧配置：名称 + 逐条明细 -->
                      <template v-else>
                        <div class="env-custom-added-title-row">
                          <strong>{{ card.name }}</strong>
                          <NTag v-if="!card.enabled" size="tiny" :bordered="false">已停用</NTag>
                          <NTag v-if="card.readonlyReason" size="tiny" type="warning" :bordered="false">{{ card.readonlyReason }}</NTag>
                        </div>
                        <div v-for="line in card.lines" :key="line.id" class="env-custom-added-line">
                          <span class="env-custom-line-stat">{{ line.statText }} <b class="env-custom-line-val">{{ line.valueText }}</b></span>
                          <small class="env-custom-line-meta">
                            <span>{{ line.scopeText }}</span>
                            <span v-if="line.coverageText"> · {{ line.coverageText }}</span>
                            <span v-if="line.legacyNote"> · {{ line.legacyNote }}</span>
                          </small>
                        </div>
                      </template>
                    </div>
                  </div>

                  <div class="env-custom-added-right">
                    <!-- 原地数值展示/修改（单条可编辑） -->
                    <template v-if="card.lines.length === 1">
                      <div
                        v-if="env.inlineEditingValueId.value === card.id"
                        ref="inlineValueFieldRef"
                        class="env-custom-inline-val-editor"
                        data-testid="custom-inline-value-editor"
                      >
                        <NInputNumber
                          v-model:value="env.inlineEditingValueDraft.value"
                          size="tiny"
                          :show-button="false"
                          :step="card.lines[0]!.valueStep"
                          @blur="env.commitInlineValueEdit(card)"
                          @keydown.enter.prevent="env.commitInlineValueEdit(card)"
                          @keydown.esc.prevent="env.cancelInlineValueEdit()"
                        />
                      </div>
                      <button
                        v-else-if="card.editable && env.editingCustomBuffId.value !== card.id"
                        type="button"
                        class="env-custom-inline-val-btn"
                        title="点击原地修改数值"
                        data-testid="custom-inline-value-btn"
                        @click="handleStartInlineValueEdit(card)"
                      >{{ card.lines[0]!.valueText }}</button>
                      <span
                        v-else
                        class="env-custom-inline-val-static"
                        :title="env.editingCustomBuffId.value === card.id ? '正在左侧编辑中' : undefined"
                      >{{ card.lines[0]!.valueText }}</span>
                    </template>

                    <div class="env-custom-added-actions">
                      <NButton v-if="card.editable" size="tiny" secondary @click="handleStartEditCustomBuff(card.buff)">编辑</NButton>
                      <NButton size="tiny" quaternary type="error" @click="env.removeCustomBuff(card.id)">移除</NButton>
                    </div>
                  </div>
                </div>
              </article>
            </div>
            <div v-else class="env-detail-empty">
              <strong>{{ env.envCustomBuffTotalCount.value ? '没有匹配的自定义 Buff' : '尚未添加自定义 Buff' }}</strong>
              <p>{{ env.envCustomBuffTotalCount.value ? '清空筛选关键词即可查看全部已添加项。' : '在左侧点击任意属性，输入数值后按回车即可快速添加。' }}</p>
            </div>
          </NScrollbar>
        </section>
      </div>
    </div>
  </div>
</template>

<style scoped>
.buff-picker-layout {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  min-width: 0;
  gap: 10px;
  overflow: hidden;
  grid-template-columns: minmax(0, 1fr);
}

.buff-picker-layout > :not(.env-shell) {
  flex-shrink: 0;
}

.buff-picker-error-notice {
  margin: 0;
  padding: 8px 11px;
  border: 1px solid var(--app-red-line);
  border-radius: 8px;
  background: var(--app-red-soft);
  color: var(--app-red-strong);
  font-size: 12.5px;
  font-weight: 650;
}

.buff-picker-reset-notice {
  margin: 0;
  padding: 10px 12px;
  border: 1px solid var(--app-border-strong);
  border-radius: var(--app-radius-sm);
  background: var(--app-panel-muted);
  color: var(--app-text);
  line-height: 1.6;
}

.buff-picker-resync-notice {
  margin: 0;
  padding: 8px 12px;
  border: 1px solid var(--app-blue);
  border-radius: var(--app-radius-sm);
  background: var(--app-blue-soft);
  color: var(--app-text);
  font-size: 13px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.v3-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border: 1px solid var(--app-border);
  border-radius: 999px;
  background: var(--app-panel);
  color: var(--app-text-secondary);
  font-size: 11.5px;
  font-weight: 650;
  white-space: nowrap;
}

.v3-pill--amber {
  border-color: var(--app-amber-line);
  background: var(--app-amber-soft);
  color: var(--app-amber-strong);
}

/* 环境视角 E1：2 层紧凑头 + 左选右调双独立滚动 */
.env-shell {
  display: flex;
  flex-direction: column;
  flex: 1 1 0;
  min-height: 0;
  min-width: 0;
  gap: 10px;
}

.env-top-bar {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
  flex-shrink: 0;
}

.env-cat-card {
  display: grid;
  gap: 3px;
  min-width: 0;
  padding: 9px 12px;
  border: 1px solid var(--app-radio-card-border);
  border-radius: 10px;
  background: var(--app-radio-card-bg);
  color: var(--app-text);
  box-shadow: var(--app-radio-card-shadow);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.14s ease, background-color 0.14s ease, box-shadow 0.14s ease;
}

.env-cat-card:hover {
  border-color: var(--app-radio-card-hover-border);
  background: var(--app-radio-card-hover-bg);
}

.env-cat-card.is-active {
  border-color: var(--app-blue);
  background: var(--app-radio-card-active-bg);
  box-shadow: var(--app-radio-card-active-shadow);
}

.env-cat-card:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 2px;
}

.env-cat-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  min-width: 0;
}

.env-cat-card-title {
  font-size: 13.5px;
  font-weight: 800;
  color: var(--app-text);
  white-space: nowrap;
}

.env-cat-card-badge {
  display: inline-flex;
  align-items: center;
  padding: 1px 7px;
  border-radius: 999px;
  border: 1px solid var(--app-border);
  background: var(--app-panel);
  color: var(--app-muted);
  font-size: 11px;
  font-weight: 700;
  white-space: nowrap;
  flex-shrink: 0;
}

.env-cat-card-badge.is-configured {
  border-color: color-mix(in srgb, var(--app-green) 42%, transparent);
  background: var(--app-green-soft);
  color: var(--app-green-strong);
}

.env-cat-card-sub {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  color: var(--app-muted);
}

.env-cat-card.is-configured .env-cat-card-sub {
  color: var(--app-text-secondary);
  font-weight: 600;
}

@container ui-layout (max-width: 640px) {
  .env-top-bar {
    gap: 6px;
  }

  .env-cat-card {
    padding: 7px 8px;
  }

  .env-cat-card-title {
    font-size: 12.5px;
  }

  .env-cat-card-badge {
    display: none;
  }

  .env-cat-card-sub {
    font-size: 11px;
  }
}

.env-filter-bar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  flex-shrink: 0;
  min-width: 0;
}

.env-filter-version {
  flex: 0 0 116px;
}

.env-filter-period {
  flex: 1 1 240px;
  max-width: 310px;
}

.env-filter-search {
  flex: 1 1 220px;
  max-width: 340px;
}

.env-search-badge {
  font-size: 12px;
  font-weight: 650;
  color: var(--app-blue-strong);
  background: var(--app-blue-soft);
  padding: 3px 9px;
  border-radius: 999px;
  white-space: nowrap;
}

.env-split {
  display: grid;
  grid-template-columns: minmax(320px, 41fr) minmax(0, 59fr);
  grid-template-rows: minmax(0, 1fr);
  gap: 14px;
  flex: 1 1 0;
  min-height: 0;
  min-width: 0;
}

.env-split--custom {
  grid-template-columns: minmax(420px, 58fr) minmax(300px, 42fr);
}

.env-pane {
  display: flex;
  flex-direction: column;
  min-height: 0;
  min-width: 0;
  border: 1px solid var(--app-border);
  border-radius: 12px;
  background: var(--app-panel-sunken);
  overflow: hidden;
}

.env-pane--detail,
.env-pane--custom-form {
  background: var(--app-panel);
}

.env-pane .buff-list-scrollbar {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  height: auto;
  min-height: 0;
  min-width: 0;
}

.env-pane .buff-list-scrollbar :deep(> .n-scrollbar-container) {
  flex: 1 1 auto;
  height: auto;
  min-height: 0;
  overscroll-behavior: contain;
}

.env-option-list {
  display: grid;
  gap: 8px;
  padding: 10px;
}

.env-option-card {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  width: 100%;
  min-width: 0;
  padding: 11px 12px;
  border: 1px solid var(--app-radio-card-border);
  border-radius: 10px;
  background: var(--app-radio-card-bg);
  color: var(--app-text);
  box-shadow: var(--app-radio-card-shadow);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.14s ease, background-color 0.14s ease, box-shadow 0.14s ease;
}

.env-option-card:hover {
  border-color: var(--app-radio-card-hover-border);
  background: var(--app-radio-card-hover-bg);
}

.env-option-card.is-selected {
  border-color: var(--app-blue);
  background: var(--app-radio-card-active-bg);
  box-shadow: var(--app-radio-card-active-shadow);
}

.env-option-card:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 2px;
}

.env-radio-dot {
  flex: 0 0 16px;
  width: 16px;
  height: 16px;
  margin-top: 3px;
  border: 2px solid var(--app-radio-card-radio-border);
  border-radius: 50%;
  background: transparent;
  position: relative;
  transition: border-color 0.14s ease, background-color 0.14s ease, box-shadow 0.14s ease;
}

.env-option-card:hover .env-radio-dot {
  border-color: var(--app-radio-card-hover-border);
}

.env-radio-dot.is-checked {
  border-color: var(--app-blue);
  background: var(--app-blue);
  box-shadow: inset 0 0 0 3px var(--app-radio-card-active-bg);
}

.env-option-body {
  display: grid;
  gap: 4px;
  flex: 1 1 auto;
  min-width: 0;
}

.env-option-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px 7px;
  min-width: 0;
}

.env-option-title {
  font-size: 13.5px;
  font-weight: 750;
  color: var(--app-text);
  line-height: 1.35;
  overflow-wrap: anywhere;
}

.env-option-period {
  font-size: 11px;
  font-weight: 600;
  color: var(--app-muted);
  background: var(--app-panel-sunken);
  padding: 1px 6px;
  border-radius: 6px;
}

.env-option-boss-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.env-mini-stat {
  font-size: 11px;
  font-weight: 650;
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--app-panel-sunken);
  color: var(--app-text-secondary);
}

.env-mini-stat--weak {
  background: var(--app-green-soft);
  color: var(--app-green-strong);
}

.env-mini-stat--res {
  background: var(--app-red-soft);
  color: var(--app-red-strong);
}

.env-option-summary {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  color: var(--app-muted);
  font-size: 12px;
  line-height: 1.45;
}

.env-detail-card {
  display: grid;
  gap: 14px;
  padding: 16px 18px;
  min-width: 0;
}

.env-detail-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--app-border);
}

.env-detail-identity {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  min-width: 0;
}

.env-detail-title-wrap {
  display: grid;
  gap: 4px;
  min-width: 0;
}

.env-detail-title-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 8px;
}

.env-detail-title-row h3 {
  margin: 0;
  font-size: 16px;
  font-weight: 800;
  color: var(--app-text);
  line-height: 1.3;
}

.env-detail-sub-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 8px;
}

.env-detail-period {
  font-size: 12px;
  color: var(--app-muted);
}

.env-detail-head-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.env-boss-meta-strip {
  display: grid;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--app-panel-muted);
  border: 1px solid var(--app-border);
}

.env-boss-tags {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.env-boss-sync-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 10px;
  padding-top: 6px;
  border-top: 1px dashed var(--app-border);
  font-size: 12px;
}

.env-boss-sync-applied {
  color: var(--app-blue-strong);
  font-weight: 650;
}

.env-detail-controls {
  display: grid;
  gap: 12px;
}

.buff-runtime-parameters {
  display: flex;
  min-width: 0;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  padding: 10px 12px;
  border: 1px solid var(--app-border);
  border-radius: 6px;
  background: var(--app-panel-muted);
}

.buff-runtime-parameter {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 10px;
  color: var(--app-muted);
  font-size: 13px;
}

.buff-runtime-parameter span {
  white-space: nowrap;
}

.env-runtime-strip {
  display: flex;
  flex-wrap: wrap;
  align-items: stretch;
  gap: 12px 22px;
  padding: 10px 14px;
  border-radius: 10px;
  background: var(--app-panel-muted);
  border: 1px solid var(--app-border);
}

.runtime-metric {
  display: grid;
  width: max-content;
  max-width: 100%;
  min-width: 0;
}

.runtime-metric :deep(.n-input-number) {
  width: 108px;
  max-width: 100%;
}

.env-layer-field {
  flex: 1 1 240px;
  min-width: min(100%, 240px);
}

.env-rule-list {
  display: grid;
  gap: 0;
  border: 1px solid var(--app-border);
  border-radius: 10px;
  overflow: hidden;
  background: var(--app-panel);
}

.env-rule-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 8px 12px;
  align-items: center;
  padding: 10px 12px;
  border-bottom: 1px solid var(--app-border);
}

.env-rule-row:last-child {
  border-bottom: 0;
}

.env-rule-row.is-disabled .env-rule-copy {
  color: var(--app-muted);
  text-decoration: line-through;
}

.env-rule-copy {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 8px;
  min-width: 0;
  font-size: 13px;
  font-weight: 650;
  color: var(--app-text);
  overflow-wrap: anywhere;
}

.rule-runtime-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 7px 14px;
}

.rule-enabled-control {
  font-size: 12px;
  font-weight: 650;
}

.rule-coverage-control {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--app-muted);
  font-size: 12px;
  font-weight: 650;
  white-space: nowrap;
}

.rule-coverage-control :deep(.n-input-number) {
  width: 96px;
}

.rule-coverage-unit {
  color: var(--app-muted);
  font-size: 12px;
  font-weight: 600;
}

.ta-inapplicable-badge {
  display: inline-flex;
  align-items: center;
  padding: 1px 7px;
  border-radius: 999px;
  border: 1px solid var(--app-amber-line);
  background: var(--app-amber-soft);
  color: var(--app-amber-strong);
  font-size: 11px;
  font-weight: 700;
  white-space: nowrap;
}

.ta-rule-scope {
  display: inline-flex;
  align-items: center;
  padding: 1px 6px;
  border-radius: 6px;
  border: 1px solid var(--app-border);
  background: var(--app-panel-muted);
  color: var(--app-muted);
  font-size: 11px;
  font-weight: 650;
  white-space: nowrap;
}

.ta-rule-scope.is-inapplicable {
  border-color: var(--app-amber-line);
  background: var(--app-amber-soft);
  color: var(--app-amber-strong);
}

.env-modifier-line {
  padding: 8px 12px;
  font-size: 12.5px;
  color: var(--app-text-secondary);
  border-top: 1px solid var(--app-border);
}

.env-detail-prose {
  display: grid;
  gap: 12px;
  padding-top: 4px;
}

.env-prose-block,
.env-boss-group,
.env-appearances-row {
  display: grid;
  gap: 6px;
}

.env-prose-label {
  font-size: 12px;
  font-weight: 750;
  color: var(--app-muted);
  letter-spacing: 0.02em;
}

.env-prose-text {
  margin: 0;
  padding: 10px 12px;
  border-radius: 9px;
  background: var(--app-panel-muted);
  color: var(--app-text-secondary);
  font-size: 12.5px;
  line-height: 1.65;
  white-space: pre-line;
  overflow-wrap: anywhere;
}

.env-boss-entry {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 8px 12px;
  align-items: start;
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--app-panel-muted);
  font-size: 12.5px;
  line-height: 1.55;
}

.env-boss-entry-copy {
  display: grid;
  gap: 2px;
  min-width: 0;
  color: var(--app-text-secondary);
  overflow-wrap: anywhere;
}

.env-boss-entry-copy b {
  color: var(--app-text);
  font-weight: 700;
}

.env-detail-empty {
  display: grid;
  place-content: center;
  gap: 6px;
  min-height: 220px;
  padding: 28px 24px;
  text-align: center;
}

.env-detail-empty strong {
  font-size: 14px;
  color: var(--app-text);
}

.env-detail-empty p {
  margin: 0;
  font-size: 12.5px;
  color: var(--app-muted);
  line-height: 1.55;
}

/* 自定义 Buff 左右双栏 */
.custom-buff-editor,
.custom-effect-list {
  display: grid;
  gap: 10px;
}

.env-custom-editor {
  padding: 16px 18px;
  gap: 12px;
}

.env-custom-form-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.env-custom-form-head strong {
  font-size: 14px;
  font-weight: 800;
  color: var(--app-text);
}

.custom-effect-row {
  --ui-field-min: 160px;
  gap: 8px;
  align-items: end;
}

.env-custom-effect-grid {
  --ui-field-min: 140px;
  grid-template-columns: minmax(0, 1fr) 136px;
}

.custom-target-kind-field {
  grid-column: 1 / -1;
}

.custom-picker-top {
  flex-shrink: 0;
  display: grid;
  gap: 6px;
  padding: 10px 14px 8px;
  border-bottom: 1px solid var(--app-border);
  background: var(--app-panel);
}

.custom-target-bar {
  min-width: 0;
}

.custom-scope-box {
  display: grid;
  gap: 6px;
  padding: 7px 10px;
  border: 1px solid var(--app-border);
  border-radius: 9px;
  background: var(--app-panel-sunken);
}

.custom-scope-summary-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
}

.custom-scope-summary-text {
  display: flex;
  align-items: baseline;
  gap: 7px;
  min-width: 0;
  font-size: 12.5px;
  color: var(--app-text);
  overflow-wrap: anywhere;
}

.custom-scope-k {
  flex-shrink: 0;
  font-size: 11.5px;
  font-weight: 700;
  color: var(--app-muted);
}

.custom-skill-target-grid {
  display: grid;
  grid-template-columns: minmax(104px, 0.9fr) minmax(112px, 1fr) minmax(200px, 2.2fr);
  gap: 6px 8px;
}

.custom-field--span-full {
  grid-column: 1 / -1;
}

.custom-field--row-inline {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  gap: 8px;
}

.custom-field--row-inline > span {
  white-space: nowrap;
}

.custom-attr-toolbar {
  display: grid;
  gap: 6px;
}

.custom-attr-categories {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.custom-cat-chip {
  min-height: 27px;
  padding: 0 11px;
  border: 1px solid var(--app-radio-card-border);
  border-radius: 999px;
  background: var(--app-radio-card-bg);
  color: var(--app-text-secondary);
  font: inherit;
  font-size: 12px;
  font-weight: 650;
  cursor: pointer;
  transition: border-color 0.14s ease, background-color 0.14s ease, color 0.14s ease, box-shadow 0.14s ease;
}

.custom-cat-chip:hover {
  border-color: var(--app-radio-card-hover-border);
  background: var(--app-radio-card-hover-bg);
  color: var(--app-text);
}

.custom-cat-chip.is-active {
  border-color: var(--app-blue);
  background: var(--app-radio-card-active-bg);
  color: var(--app-blue-strong);
  box-shadow: var(--app-radio-card-active-shadow);
}

.env-pane--custom-form .custom-attr-scroll {
  flex: 0 1 auto;
  min-height: 72px;
  overflow-y: auto;
  overscroll-behavior: contain;
}

.custom-attr-stage {
  display: grid;
  gap: 10px;
  padding: 12px 14px 4px;
}

.custom-panel-matrix {
  display: grid;
  gap: 6px;
}

.custom-panel-matrix-head,
.custom-panel-matrix-row {
  display: grid;
  grid-template-columns: 54px repeat(3, minmax(0, 1fr));
  gap: 7px;
  align-items: center;
}

.custom-panel-matrix-head span {
  font-size: 11px;
  font-weight: 700;
  color: var(--app-muted);
  text-align: center;
}

.custom-panel-matrix-label {
  font-size: 12px;
  font-weight: 700;
  color: var(--app-text-secondary);
}

.custom-attr-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 7px;
}

.custom-attr-tile {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 36px;
  padding: 6px 9px;
  border: 1px solid var(--app-radio-card-border);
  border-radius: 8px;
  background: var(--app-radio-card-bg);
  color: var(--app-text);
  font: inherit;
  font-size: 12.5px;
  font-weight: 600;
  line-height: 1.3;
  text-align: center;
  overflow-wrap: anywhere;
  cursor: pointer;
  transition: border-color 0.14s ease, background-color 0.14s ease, color 0.14s ease, box-shadow 0.14s ease;
}

.custom-attr-tile:hover {
  border-color: var(--app-radio-card-hover-border);
  background: var(--app-radio-card-hover-bg);
}

.custom-attr-tile.is-active {
  border-color: var(--app-blue);
  background: var(--app-radio-card-active-bg);
  color: var(--app-blue-strong);
  box-shadow: var(--app-radio-card-active-shadow);
}

.custom-attr-tile--with-icon {
  justify-content: flex-start;
  text-align: left;
  padding-inline: 10px;
}

.custom-attr-icon {
  width: 16px;
  height: 16px;
  flex-shrink: 0;
  object-fit: contain;
}

.custom-attr-empty {
  display: grid;
  justify-items: center;
  gap: 8px;
  padding: 28px 16px;
  color: var(--app-muted);
  font-size: 12.5px;
}

.custom-attr-empty p {
  margin: 0;
}

.custom-composer-bar {
  flex: 0 0 auto;
  display: grid;
  gap: 6px;
  margin: 8px 14px 10px;
  padding: 9px 12px 10px;
  border: 1px solid var(--app-border-strong);
  border-radius: 10px;
  background: var(--app-panel-sunken);
  transition: border-color 0.16s ease, background-color 0.16s ease, box-shadow 0.16s ease;
}

.custom-composer-bar:focus-within,
.custom-composer-bar.is-ready,
.custom-composer-bar.is-editing {
  border-color: var(--app-blue);
  background: var(--app-accent-surface);
  box-shadow: var(--app-radio-card-active-shadow);
}

.custom-composer-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
}

.custom-composer-selected {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  font-size: 13px;
  color: var(--app-text);
  overflow-wrap: anywhere;
}

.custom-composer-head-actions {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.custom-composer-inputs {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 116px auto;
  gap: 8px;
  align-items: end;
}

.custom-composer-field {
  display: grid;
  gap: 4px;
  min-width: 0;
  font-size: 11.5px;
  font-weight: 700;
  color: var(--app-muted);
}

.custom-composer-submit {
  min-width: 78px;
}

.env-custom-added-right {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.env-custom-inline-val-btn {
  min-width: 58px;
  height: 26px;
  padding: 0 8px;
  border: 1px solid var(--app-border);
  border-radius: 6px;
  background: var(--app-panel-sunken);
  color: var(--app-text);
  font: inherit;
  font-size: 13px;
  font-weight: 750;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  transition: border-color 0.14s ease, background-color 0.14s ease, color 0.14s ease;
}

.env-custom-inline-val-btn:hover {
  border-color: var(--app-blue);
  background: var(--app-accent-surface);
  color: var(--app-blue-strong);
}

.env-custom-inline-val-static {
  font-size: 13px;
  font-weight: 750;
  font-variant-numeric: tabular-nums;
  color: var(--app-text);
  padding: 0 4px;
}

.env-custom-inline-val-editor {
  width: 78px;
}

.custom-general-skill-types {
  width: 100%;
}

.custom-field {
  display: grid;
  gap: 5px;
  min-width: 0;
  color: var(--app-muted);
  font-size: 12px;
  font-weight: 700;
}

.env-custom-list-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 12px 14px 10px;
  border-bottom: 1px solid var(--app-border);
  background: var(--app-panel);
  flex-shrink: 0;
}

.env-custom-list-head strong {
  font-size: 13.5px;
  font-weight: 750;
  color: var(--app-text);
}

.env-custom-list-search {
  max-width: 180px;
}

.env-custom-added-list {
  display: grid;
  gap: 8px;
  padding: 12px;
}

.env-custom-added-card {
  display: grid;
  gap: 8px;
  padding: 11px 12px;
  border: 1px solid var(--app-radio-card-border);
  border-radius: 10px;
  background: var(--app-radio-card-bg);
  box-shadow: var(--app-radio-card-shadow);
  transition: border-color 0.14s ease, background-color 0.14s ease, box-shadow 0.14s ease;
}

.env-custom-added-card.is-editing {
  border-color: var(--app-blue);
  background: var(--app-radio-card-active-bg);
  box-shadow: var(--app-radio-card-active-shadow);
}

.env-custom-added-card.is-just-added {
  border-color: var(--app-blue);
  background: var(--app-accent-surface);
  box-shadow: var(--app-radio-card-active-shadow);
}

.env-custom-added-card.is-disabled {
  opacity: 0.66;
}

.env-custom-draft-guard {
  flex-shrink: 0;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  padding: 9px 12px;
  border: 1px solid var(--app-blue);
  border-radius: 10px;
  background: var(--app-accent-surface);
  color: var(--app-text);
  font-size: 12.5px;
  font-weight: 600;
}

.env-custom-draft-guard-actions {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.env-custom-validation-hint {
  margin: 0;
  color: var(--app-red-strong);
  font-size: 12px;
  font-weight: 600;
}

.env-custom-added-main {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.env-custom-added-head-left {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  min-width: 0;
  flex: 1;
}

.env-custom-added-copy {
  display: grid;
  gap: 4px;
  min-width: 0;
  flex: 1;
}

.env-custom-added-title-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.env-custom-added-copy strong {
  font-size: 13.5px;
  font-weight: 750;
  color: var(--app-text);
  overflow-wrap: anywhere;
}

.env-custom-added-line {
  display: grid;
  gap: 2px;
  min-width: 0;
}

.env-custom-line-stat {
  font-size: 12.5px;
  color: var(--app-text-secondary);
  overflow-wrap: anywhere;
}

.env-custom-line-val {
  color: var(--app-text);
  font-weight: 750;
  font-variant-numeric: tabular-nums;
}

.env-custom-line-meta {
  font-size: 11.5px;
  color: var(--app-muted);
  overflow-wrap: anywhere;
}

.env-custom-added-copy small {
  font-size: 12px;
  color: var(--app-muted);
  overflow-wrap: anywhere;
}

.env-custom-added-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.env-custom-added-coverage {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding-top: 6px;
  border-top: 1px solid var(--app-border);
}

@media (max-height: 740px) {
  .env-pane--custom-form {
    overflow-y: auto;
    overscroll-behavior: contain;
  }

  .env-pane--custom-form .custom-attr-scroll {
    flex: 0 0 auto;
    min-height: 0;
    overflow: visible;
  }
}

@container ui-layout (max-width: 820px) {
  .env-split,
  .env-split--custom {
    display: flex;
    flex-direction: column;
    overflow-y: auto;
    overscroll-behavior: contain;
    gap: 10px;
  }

  .env-pane {
    flex: 0 0 auto;
    overflow: visible;
  }

  .env-pane .buff-list-scrollbar {
    display: block;
    flex: none;
    height: auto;
    overflow: visible;
  }

  .env-pane .buff-list-scrollbar :deep(> .n-scrollbar-container) {
    height: auto !important;
    max-height: none !important;
    overflow: visible !important;
  }

  .env-pane .buff-list-scrollbar :deep(> .n-scrollbar-rail) {
    display: none;
  }

  .env-filter-version {
    flex: 1 1 110px;
  }

  .env-filter-period,
  .env-filter-search {
    flex: 1 1 100%;
    max-width: none;
  }

  .env-rule-row,
  .env-boss-entry {
    grid-template-columns: minmax(0, 1fr);
  }

  .env-custom-effect-grid,
  .custom-skill-target-grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .custom-attr-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .custom-composer-inputs {
    grid-template-columns: minmax(0, 1fr) 92px auto;
  }

  .custom-panel-matrix-head,
  .custom-panel-matrix-row {
    grid-template-columns: 44px repeat(3, minmax(0, 1fr));
    gap: 5px;
  }
}

@container ui-layout (max-width: 720px) {
  .rule-coverage-control {
    justify-content: flex-start;
  }

  .rule-runtime-controls {
    justify-content: flex-start;
  }
}
</style>
