<script setup lang="ts">
import { NButton, NCheckbox, NInput, NInputNumber, NRadioButton, NRadioGroup, NScrollbar, NSelect, NTag } from "naive-ui"
import ImageAvatar from "@/components/ImageAvatar.vue"
import LayerSlider from "@/components/LayerSlider.vue"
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
  skillTargetParts,
} from "./buffPickerHelpers"

const props = defineProps<{
  session: BuffDraftSession
}>()

const env = useEnvironmentBuffPanel(props.session)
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
                      <span v-if="!skillTargetParts(row.text)">{{ row.text }}</span>
                      <span v-else class="buff-effect-text">
                        {{ skillTargetParts(row.text)!.head }}<button
                          type="button"
                          class="skill-target-toggle"
                          :aria-expanded="session.expandedSkillTargets.value.has(`${env.activePinnedEnvBuff.value.id}:${row.id}`)"
                          @click="session.toggleSkillTargets(`${env.activePinnedEnvBuff.value.id}:${row.id}`)"
                        >适用 {{ skillTargetParts(row.text)!.skills.length }} 个技能</button>{{ skillTargetParts(row.text)!.tail }}
                        <span v-show="session.expandedSkillTargets.value.has(`${env.activePinnedEnvBuff.value.id}:${row.id}`)" class="skill-target-list">（技能：{{ skillTargetParts(row.text)!.skills.join("；") }}）</span>
                      </span>
                      <span
                        v-if="row.applicability?.scopeLabel"
                        class="ta-rule-scope"
                        :class="{ 'is-inapplicable': row.applicability.appliesToAgent === false }"
                        data-testid="buff-rule-scope-tag"
                      >{{ row.applicability.appliesToAgent === false && !env.envBuffApplicabilityFor(env.activePinnedEnvBuff.value)?.badgeText ? `${row.applicability.scopeLabel} · 当前角色不生效` : row.applicability.scopeLabel }}</span>
                    </div>
                    <div class="rule-runtime-controls">
                      <NCheckbox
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

      <!-- 自定义 Buff 左右双栏（左表单 / 右已添清单） -->
      <div v-else class="env-split env-split--custom">
        <section class="env-pane env-pane--custom-form" data-testid="env-custom-form-pane">
          <NScrollbar class="buff-list-scrollbar">
            <div class="custom-buff-editor env-custom-editor">
              <div class="env-custom-form-head">
                <strong>{{ env.editingCustomBuffId.value ? '编辑自定义 Buff' : '新建自定义 Buff' }}</strong>
                <NButton v-if="env.editingCustomBuffId.value" size="tiny" quaternary @click="env.cancelEditCustomBuff">取消编辑</NButton>
              </div>

              <label class="custom-field">
                <span>名称</span>
                <NInput v-model:value="env.customName.value" placeholder="名称" />
              </label>

              <div class="custom-effect-list">
                <div class="custom-effect-row env-custom-effect-grid ui-field-grid" data-layout-surface="custom-buff-effect">
                  <div class="custom-field custom-target-kind-field ui-field ui-field--full" data-layout-field>
                    <span>增幅对象</span>
                    <NRadioGroup aria-label="增幅对象" :value="env.customRow.value.targetKind" size="small">
                      <NRadioButton v-for="item in customTargetKindOptions" :key="item.value" :value="item.value" :label="item.label" @click="env.setCustomTargetKind(String(item.value))" />
                    </NRadioGroup>
                  </div>

                  <div v-if="env.customQuickPresets.value.length" class="env-custom-presets ui-field--full">
                    <span class="env-custom-presets-label">常用属性</span>
                    <div class="env-custom-preset-chips">
                      <button
                        v-for="preset in env.customQuickPresets.value"
                        :key="preset.label"
                        type="button"
                        class="env-preset-chip"
                        :class="{ 'is-active': env.customRow.value.optionIndex === preset.optionIndex }"
                        @click="env.setCustomOptionIndex(preset.optionIndex)"
                      >{{ preset.label }}</button>
                    </div>
                  </div>

                  <label class="custom-field ui-field" data-layout-field>
                    <span>增幅类型</span>
                    <NSelect
                      :value="env.customRow.value.optionIndex"
                      :options="env.customStatOptions.value"
                      filterable
                      @update:value="env.setCustomOptionIndex"
                    />
                  </label>
                  <label class="custom-field ui-field" data-layout-field>
                    <span>数值</span>
                    <NInputNumber v-model:value="env.customRow.value.value" :step="0.1" />
                  </label>
                </div>

                <div v-if="env.customRow.value.targetKind === 'specific'" class="custom-skill-target-row ui-field-grid" data-layout-surface="custom-skill-target">
                  <label class="custom-field ui-field" data-layout-field>
                    <span>角色</span>
                    <NSelect
                      :value="env.customSkillTargetFields.value.target.agentSkillId"
                      :options="env.customSkillTargetFields.value.skillOptions"
                      @update:value="env.updateCustomSkillAgent(String($event))"
                    />
                  </label>
                  <label class="custom-field ui-field" data-layout-field>
                    <span>技能大类</span>
                    <NSelect
                      :value="env.customSkillTargetFields.value.target.skillType"
                      :options="env.customSkillTargetFields.value.skillTypeOptions"
                      @update:value="env.updateCustomSkillType(String($event))"
                    />
                  </label>
                  <label class="custom-field ui-field" data-layout-field>
                    <span>招式</span>
                    <NSelect
                      :value="env.customSkillTargetFields.value.target.moveId"
                      :options="env.customSkillTargetFields.value.moveOptions"
                      @update:value="env.updateCustomSkillMove(String($event))"
                    />
                  </label>
                  <label v-if="env.customSkillTargetFields.value.target.moveId" class="custom-field ui-field" data-layout-field>
                    <span>倍率行</span>
                    <NSelect
                      :value="env.customSkillTargetFields.value.target.rowId ?? ''"
                      :options="env.customSkillTargetFields.value.rowOptions"
                      @update:value="env.updateCustomSkillRow(String($event))"
                    />
                  </label>
                </div>

                <label v-if="env.customRow.value.targetKind === 'skillType'" class="custom-field custom-general-skill-types ui-field ui-field--full" data-layout-field>
                  <span>技能大类</span>
                  <NSelect
                    multiple
                    filterable
                    :value="env.customRow.value.skillTargets.map((target: any) => target.skillType)"
                    :options="customSkillTypeOptions"
                    placeholder="请选择至少一个技能大类"
                    @update:value="env.updateCustomGeneralSkillTypes($event)"
                  />
                </label>
              </div>

              <div class="env-custom-submit-row">
                <NButton type="primary" @click="env.addCustomBuff">{{ env.editingCustomBuffId.value ? '保存修改' : '添加到本次选择' }}</NButton>
                <NButton v-if="env.editingCustomBuffId.value" @click="env.cancelEditCustomBuff">取消</NButton>
              </div>
            </div>
          </NScrollbar>
        </section>

        <section class="env-pane env-pane--custom-list" data-testid="env-custom-list-pane">
          <div class="env-custom-list-head">
            <strong>已添加的自定义 Buff（{{ env.envCustomBuffCount.value }}）</strong>
            <NInput
              v-if="env.envCustomBuffCount.value >= 4"
              v-model:value="env.query.value"
              size="small"
              clearable
              placeholder="筛选已添加项"
              class="env-custom-list-search"
            />
          </div>
          <NScrollbar class="buff-list-scrollbar">
            <div v-if="env.customBuffs.value.length" class="env-custom-added-list">
              <article
                v-for="buff in env.customBuffs.value"
                :key="buff.id"
                class="env-custom-added-card"
                :class="{ 'is-editing': env.editingCustomBuffId.value === buff.id }"
                :data-buff-id="buff.id"
              >
                <div class="env-custom-added-main">
                  <div class="env-custom-added-copy">
                    <strong>{{ buffDisplayName(buff) }}</strong>
                    <small>{{ env.summaryFor(buff) }}</small>
                  </div>
                  <div class="env-custom-added-actions">
                    <NButton v-if="env.canInlineEditCustomBuff(buff)" size="tiny" secondary @click="env.startEditCustomBuff(buff)">编辑</NButton>
                    <NButton size="tiny" quaternary type="error" @click="env.removeCustomBuff(buff.id)">移除</NButton>
                  </div>
                </div>
                <div v-if="session.effectRowsFor(buff).some((r: any) => r.coverage)" class="env-custom-added-coverage">
                  <label v-for="row in session.effectRowsFor(buff).filter((r: any) => r.coverage)" :key="row.id" class="rule-coverage-control">
                    <span>覆盖率</span>
                    <NInputNumber
                      :value="session.ruleCoveragePercent(row.rule, buff)"
                      :min="ruleCoverageMinPercent(row.coverage)"
                      :max="ruleCoverageMaxPercent(row.coverage)"
                      :step="ruleCoverageStepPercent(row.coverage)"
                      size="small"
                      @update:value="session.setRuleCoveragePercent(buff, row, $event)"
                    />
                    <span class="rule-coverage-unit">%</span>
                  </label>
                </div>
              </article>
            </div>
            <div v-else class="env-detail-empty">
              <strong>{{ env.envCustomBuffCount.value ? '没有匹配的自定义 Buff' : '尚未添加自定义 Buff' }}</strong>
              <p>{{ env.envCustomBuffCount.value ? '清空筛选关键词即可查看全部已添加项。' : '在左侧选择增幅类型并填写数值后添加，支持随时回点修改。' }}</p>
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
  grid-template-columns: minmax(340px, 46fr) minmax(0, 54fr);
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

.skill-target-toggle {
  margin: 0 2px;
  padding: 0 6px;
  border: 1px solid var(--app-blue-line, #bcd4fb);
  border-radius: 999px;
  background: var(--app-blue-soft, #edf4ff);
  color: var(--app-blue-strong, #1d5fd6);
  font: inherit;
  font-size: 12px;
  font-weight: 650;
  cursor: pointer;
}

.skill-target-toggle:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 1px;
}

.skill-target-list {
  display: block;
  margin-top: 4px;
  color: var(--app-muted);
  font-weight: 400;
  line-height: 1.6;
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

.custom-target-kind-field :deep(.n-radio-group) {
  display: flex;
  flex-wrap: wrap;
}

.custom-general-skill-types {
  width: 100%;
}

.custom-skill-target-row {
  --ui-field-min: 150px;
  gap: 8px;
  align-items: end;
}

.custom-field {
  display: grid;
  gap: 5px;
  min-width: 0;
  color: var(--app-muted);
  font-size: 12px;
  font-weight: 700;
}

.env-custom-presets {
  display: grid;
  gap: 6px;
}

.env-custom-presets-label {
  font-size: 11.5px;
  font-weight: 700;
  color: var(--app-muted);
}

.env-custom-preset-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.env-preset-chip {
  min-height: 25px;
  padding: 0 9px;
  border: 1px solid var(--app-radio-card-border);
  border-radius: 999px;
  background: var(--app-radio-card-bg);
  color: var(--app-text-secondary);
  font: inherit;
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
  transition: border-color 0.14s ease, background-color 0.14s ease, color 0.14s ease, box-shadow 0.14s ease;
}

.env-preset-chip:hover {
  border-color: var(--app-radio-card-hover-border);
  background: var(--app-radio-card-hover-bg);
  color: var(--app-text);
}

.env-preset-chip.is-active {
  border-color: var(--app-blue);
  background: var(--app-radio-card-active-bg);
  color: var(--app-blue-strong);
  box-shadow: var(--app-radio-card-active-shadow);
}

.env-custom-submit-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding-top: 4px;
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

.env-custom-added-main {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.env-custom-added-copy {
  display: grid;
  gap: 3px;
  min-width: 0;
}

.env-custom-added-copy strong {
  font-size: 13.5px;
  font-weight: 750;
  color: var(--app-text);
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

  .env-custom-effect-grid {
    grid-template-columns: minmax(0, 1fr);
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
