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
import {
  type BuffPickerPanelContext,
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
  runtimeParameterLabel,
  skillTargetParts,
  teamCoverageMaxPercent,
  teamCoverageMinPercent,
  teamCoverageStepPercent,
} from "./buffPickerHelpers"

defineProps<{
  ctx: BuffPickerPanelContext
}>()
</script>

<template>
  <div
    :inert="ctx.saving || undefined"
    class="section-band buff-picker-layout is-env-layout calculation-modal-body ui-layout-scope"
    data-layout-surface="buff-picker"
  >
    <p v-if="ctx.saveError" class="buff-picker-error-notice" role="alert">{{ ctx.saveError }}</p>
    <p v-if="ctx.resetNotice" class="buff-picker-reset-notice" role="status" data-testid="buff-picker-reset-notice">{{ ctx.resetNotice }}</p>
    <p v-if="ctx.resyncNotice" class="buff-picker-resync-notice" role="status" data-testid="buff-picker-resync-notice">{{ ctx.resyncNotice }}</p>

    <div class="env-shell">
      <div class="env-top-bar" role="tablist" aria-label="环境 Buff 类别">
        <button
          v-for="card in ctx.envCategoryCards"
          :key="card.name"
          type="button"
          role="tab"
          class="n-tabs-tab env-cat-card"
          :class="{ 'is-active': ctx.activeTab === card.name, 'is-configured': card.configured }"
          :data-testid="`env-tab-${card.name}`"
          :aria-selected="ctx.activeTab === card.name"
          @click="ctx.activeTab = card.name"
        >
          <span class="env-cat-card-head">
            <strong class="env-cat-card-title">{{ card.title }}</strong>
            <span class="env-cat-card-badge" :class="{ 'is-configured': card.configured }">{{ card.badge }}</span>
          </span>
          <small class="env-cat-card-sub" :title="card.statusText">{{ card.statusText }}</small>
        </button>
      </div>

      <div
        v-if="ctx.activeTab === 'field' || ctx.activeTab === 'boss'"
        class="env-filter-bar"
        :data-layout-surface="ctx.activeTab === 'field' ? 'field-buff-filters' : 'boss-buff-filters'"
      >
        <template v-if="ctx.activeTab === 'field'">
          <NSelect
            v-model:value="ctx.fieldVersion"
            class="env-filter-version"
            size="small"
            aria-label="场地版本"
            :options="ctx.fieldVersionOptions"
          />
          <NSelect
            v-model:value="ctx.fieldPeriod"
            class="env-filter-period"
            size="small"
            aria-label="场地区间与期数"
            :options="ctx.fieldPeriodOptions"
          />
        </template>
        <template v-else>
          <NSelect
            v-model:value="ctx.bossVersion"
            class="env-filter-version"
            size="small"
            aria-label="Boss 版本"
            data-testid="boss-version-filter"
            :options="ctx.bossVersionOptions"
          />
          <NSelect
            v-model:value="ctx.bossPeriod"
            class="env-filter-period"
            size="small"
            aria-label="Boss 期数"
            data-testid="boss-period-filter"
            :options="ctx.bossPeriodOptions"
          />
        </template>
        <NInput
          v-model:value="ctx.query"
          class="env-filter-search"
          size="small"
          clearable
          :placeholder="ctx.activeTab === 'field' ? '跨期搜索场地 Buff、效果...' : '跨期搜索 Boss、敌情、弱点...'"
        />
        <span v-if="ctx.query.trim()" class="env-search-badge">跨期匹配 {{ ctx.visibleBuffs.length }} 项</span>
      </div>

      <!-- 场地 / Boss 主从双栏 -->
      <div v-if="ctx.activeTab === 'field' || ctx.activeTab === 'boss'" class="env-split">
        <section class="env-pane env-pane--list" data-testid="env-candidate-pane">
          <NScrollbar class="buff-list-scrollbar">
            <div class="env-option-list">
              <button
                v-for="buff in ctx.visibleBuffs"
                :key="buff.id"
                type="button"
                class="env-option-card"
                :class="{ 'is-selected': ctx.draft.has(buff.id) }"
                :data-buff-id="buff.id"
                :aria-pressed="ctx.draft.has(buff.id)"
                @click="ctx.toggle(buff.id, !ctx.draft.has(buff.id))"
              >
                <span class="env-radio-dot" :class="{ 'is-checked': ctx.draft.has(buff.id) }" aria-hidden="true" />
                <ImageAvatar
                  v-if="ctx.activeTab === 'boss'"
                  :src="thumbnailForBuff(buff)"
                  :name="envBuffDisplayTitle(buff)"
                  :size="40"
                />
                <span class="env-option-body">
                  <span class="env-option-head">
                    <strong class="env-option-title" :title="envBuffDisplayTitle(buff)">{{ envBuffDisplayTitle(buff) }}</strong>
                    <span v-if="ctx.query.trim() && envBuffPeriodMeta(buff)" class="env-option-period">{{ envBuffPeriodMeta(buff) }}</span>
                    <span
                      v-if="ctx.envBuffApplicabilityFor(buff)?.badgeText"
                      class="ta-inapplicable-badge"
                      data-testid="buff-inapplicable-badge"
                    >{{ ctx.envBuffApplicabilityFor(buff)?.badgeText }}</span>
                  </span>
                  <span v-if="ctx.activeTab === 'boss' && buff.target" class="env-option-boss-meta">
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
                  <small class="env-option-summary" :title="ctx.summaryFor(buff)">{{ ctx.summaryFor(buff) }}</small>
                </span>
              </button>
              <div v-if="!ctx.visibleBuffs.length" class="empty-state">
                {{ ctx.activeTab === 'field' ? '没有匹配的场地 Buff' : '没有匹配的 Boss 敌情' }}
              </div>
            </div>
          </NScrollbar>
        </section>

        <section class="env-pane env-pane--detail" data-testid="env-detail-pane">
          <NScrollbar class="buff-list-scrollbar">
            <div v-if="ctx.activePinnedEnvBuff" class="env-detail-card" :data-buff-id="ctx.activePinnedEnvBuff.id">
              <header class="env-detail-head" data-testid="env-pinned-selection">
                <div class="env-detail-identity">
                  <ImageAvatar
                    v-if="ctx.activeTab === 'boss'"
                    :src="thumbnailForBuff(ctx.activePinnedEnvBuff)"
                    :name="envBuffDisplayTitle(ctx.activePinnedEnvBuff)"
                    :size="46"
                  />
                  <div class="env-detail-title-wrap">
                    <div class="env-detail-title-row">
                      <h3>{{ envBuffDisplayTitle(ctx.activePinnedEnvBuff) }}</h3>
                      <span
                        v-if="ctx.envBuffApplicabilityFor(ctx.activePinnedEnvBuff)?.badgeText"
                        class="ta-inapplicable-badge"
                        data-testid="buff-inapplicable-badge"
                      >{{ ctx.envBuffApplicabilityFor(ctx.activePinnedEnvBuff)?.badgeText }}</span>
                    </div>
                    <div class="env-detail-sub-row">
                      <span v-if="envBuffPeriodMeta(ctx.activePinnedEnvBuff)" class="env-detail-period">{{ envBuffPeriodMeta(ctx.activePinnedEnvBuff) }}</span>
                      <span v-if="ctx.activePinnedEnvHidden" class="v3-pill v3-pill--amber">不在当前筛选内 · 已保留</span>
                    </div>
                  </div>
                </div>
                <div class="env-detail-head-actions">
                  <NButton v-if="ctx.activePinnedEnvHidden" size="tiny" secondary data-testid="env-pinned-locate" @click="ctx.locatePinnedEnvBuff">查看该项</NButton>
                  <NButton size="tiny" quaternary data-testid="env-pinned-clear" @click="ctx.clearPinnedEnvBuff">清除已选</NButton>
                </div>
              </header>

              <!-- Boss 防御/弱点/抗性标签 + 自动关联敌方目标说明（4A） -->
              <div v-if="ctx.activeTab === 'boss'" class="env-boss-meta-strip">
                <div class="env-boss-tags">
                  <NTag size="small">防御 {{ ctx.activePinnedEnvBuff.target?.defense ?? '未知' }}</NTag>
                  <NTag v-for="element in ctx.activePinnedEnvBuff.target?.weaknessElements ?? []" :key="`weak-${element}`" size="small" type="success">弱点 · {{ bossElementLabels[element] ?? element }}</NTag>
                  <NTag v-for="element in ctx.activePinnedEnvBuff.target?.resistanceElements ?? []" :key="`res-${element}`" size="small" type="error">抗性 · {{ bossElementLabels[element] ?? element }}</NTag>
                </div>
                <div class="env-boss-sync-row" data-testid="env-boss-auto-link-note">
                  <span class="env-boss-sync-applied">✓ 应用后将自动设为敌方目标（固定防御与六属性抗性，取消选择即恢复原自定义目标）</span>
                </div>
              </div>

              <!-- 核心参数与规则调节（层数滑条与开关置顶，打开即见） -->
              <div class="env-detail-controls">
                <div v-if="runtimeParameterDefinitions(ctx.activePinnedEnvBuff).length" class="buff-runtime-parameters">
                  <label v-for="definition in runtimeParameterDefinitions(ctx.activePinnedEnvBuff)" :key="definition.id" class="buff-runtime-parameter">
                    <span>{{ runtimeParameterLabel(definition) }}</span>
                    <NRadioGroup :value="ctx.runtimeParameterValue(ctx.activePinnedEnvBuff, definition)" size="small">
                      <NRadioButton
                        v-for="value in definition.values ?? []"
                        :key="String(value)"
                        :value="value"
                        :label="String(value)"
                        @click="ctx.setRuntimeParameterValue(ctx.activePinnedEnvBuff, definition, value)"
                      />
                    </NRadioGroup>
                  </label>
                </div>

                <div v-if="hasRuntimeControls(ctx.activePinnedEnvBuff)" class="env-runtime-strip" data-layout-surface="buff-runtime">
                  <div v-for="group in runtimeSourceGroups(ctx.activePinnedEnvBuff)" :key="group.key" class="metric runtime-metric ui-field" data-layout-field>
                    <dt>{{ group.label || "来源数值" }}</dt>
                    <dd>
                      <NInputNumber
                        :value="ctx.runtimeFor(ctx.activePinnedEnvBuff).effects?.[group.ruleIds?.[0]]?.sourceValue ?? group.defaultValue ?? 0"
                        :min="Number.isFinite(group.min) ? group.min : undefined"
                        :max="Number.isFinite(group.max) ? group.max : undefined"
                        :step="Number.isFinite(group.step) ? group.step : undefined"
                        size="small"
                        @update:value="ctx.setSourceValue(ctx.activePinnedEnvBuff, group, Number($event))"
                      />
                    </dd>
                  </div>
                  <div v-for="group in runtimeStackGroups(ctx.activePinnedEnvBuff)" :key="group.key" class="env-layer-field ui-field" data-layout-field>
                    <LayerSlider
                      :label="group.label || '层数'"
                      :value="ctx.runtimeFor(ctx.activePinnedEnvBuff).effects?.[group.ruleIds?.[0]]?.stacks ?? group.defaultStacks ?? group.maxStacks ?? 1"
                      :min="0"
                      :max="group.maxStacks ?? 99"
                      :step="1"
                      @update:value="ctx.setStacks(ctx.activePinnedEnvBuff, group, Number($event))"
                    />
                  </div>
                </div>

                <div v-if="ctx.envEffectRowsFor(ctx.activePinnedEnvBuff).length || modifierLinesFor(ctx.activePinnedEnvBuff).length" class="env-rule-list">
                  <div
                    v-for="row in ctx.envEffectRowsFor(ctx.activePinnedEnvBuff)"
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
                          :aria-expanded="ctx.expandedSkillTargets.has(`${ctx.activePinnedEnvBuff.id}:${row.id}`)"
                          @click="ctx.toggleSkillTargets(`${ctx.activePinnedEnvBuff.id}:${row.id}`)"
                        >适用 {{ skillTargetParts(row.text)!.skills.length }} 个技能</button>{{ skillTargetParts(row.text)!.tail }}
                        <span v-show="ctx.expandedSkillTargets.has(`${ctx.activePinnedEnvBuff.id}:${row.id}`)" class="skill-target-list">（技能：{{ skillTargetParts(row.text)!.skills.join("；") }}）</span>
                      </span>
                      <span
                        v-if="row.applicability?.scopeLabel"
                        class="ta-rule-scope"
                        :class="{ 'is-inapplicable': row.applicability.appliesToAgent === false }"
                        data-testid="buff-rule-scope-tag"
                      >{{ row.applicability.appliesToAgent === false && !ctx.envBuffApplicabilityFor(ctx.activePinnedEnvBuff)?.badgeText ? `${row.applicability.scopeLabel} · 当前角色不生效` : row.applicability.scopeLabel }}</span>
                    </div>
                    <div class="rule-runtime-controls">
                      <NCheckbox
                        class="rule-enabled-control"
                        :checked="row.enabled"
                        @update:checked="ctx.setRuleEnabled(ctx.activePinnedEnvBuff, row.rule, Boolean($event))"
                      >启用</NCheckbox>
                      <label v-if="row.coverage" class="rule-coverage-control">
                        <span>覆盖率</span>
                        <NInputNumber
                          :value="ctx.teamCoveragePercent(row.rule, ctx.activePinnedEnvBuff)"
                          :min="teamCoverageMinPercent(row.coverage)"
                          :max="teamCoverageMaxPercent(row.coverage)"
                          :step="teamCoverageStepPercent(row.coverage)"
                          :disabled="!row.enabled"
                          size="small"
                          @update:value="ctx.setTeamRuleCoveragePercent(ctx.activePinnedEnvBuff, row, $event)"
                        />
                        <span class="rule-coverage-unit">%</span>
                      </label>
                    </div>
                  </div>
                  <div v-for="(line, index) in modifierLinesFor(ctx.activePinnedEnvBuff)" :key="`modifier-${index}-${line}`" class="env-modifier-line">{{ line }}</div>
                </div>
              </div>

              <!-- 原文 / 敌情（单次完整呈现，不二次折叠，不重复渲染） -->
              <div class="env-detail-prose">
                <template v-if="ctx.activeTab === 'boss'">
                  <div v-if="envBossIntelText(ctx.activePinnedEnvBuff)" class="env-prose-block">
                    <span class="env-prose-label">敌情机制</span>
                    <p class="env-prose-text" data-testid="env-boss-intel">{{ envBossIntelText(ctx.activePinnedEnvBuff) }}</p>
                  </div>
                  <div v-for="group in bossEntryGroups(ctx.activePinnedEnvBuff)" :key="group.key" class="env-boss-group">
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
                  <div v-if="bossAppearances(ctx.activePinnedEnvBuff).length > 1" class="env-appearances-row">
                    <span class="env-prose-label">登场期数</span>
                    <div class="chip-row">
                      <NTag v-for="appearance in bossAppearances(ctx.activePinnedEnvBuff)" :key="bossAppearanceKey(appearance)" size="small">{{ bossAppearanceLabel(appearance) }}</NTag>
                    </div>
                  </div>
                </template>
                <template v-else>
                  <div v-if="buffSubtitle(ctx.activePinnedEnvBuff)" class="env-prose-block">
                    <span class="env-prose-label">场地效果原文</span>
                    <p class="env-prose-text" data-testid="env-field-lore">{{ buffSubtitle(ctx.activePinnedEnvBuff) }}</p>
                  </div>
                </template>
              </div>
            </div>

            <div v-else class="env-detail-empty">
              <strong>{{ ctx.activeTab === 'field' ? '未启用场地 Buff' : '未启用 Boss Buff' }}</strong>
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
                <strong>{{ ctx.editingCustomBuffId ? '编辑自定义 Buff' : '新建自定义 Buff' }}</strong>
                <NButton v-if="ctx.editingCustomBuffId" size="tiny" quaternary @click="ctx.cancelEditCustomBuff">取消编辑</NButton>
              </div>

              <label class="custom-field">
                <span>名称</span>
                <NInput v-model:value="ctx.customName" placeholder="名称" />
              </label>

              <div class="custom-effect-list">
                <div class="custom-effect-row env-custom-effect-grid ui-field-grid" data-layout-surface="custom-buff-effect">
                  <div class="custom-field custom-target-kind-field ui-field ui-field--full" data-layout-field>
                    <span>增幅对象</span>
                    <NRadioGroup aria-label="增幅对象" :value="ctx.customRow.targetKind" size="small">
                      <NRadioButton v-for="item in customTargetKindOptions" :key="item.value" :value="item.value" :label="item.label" @click="ctx.setCustomTargetKind(String(item.value))" />
                    </NRadioGroup>
                  </div>

                  <div v-if="ctx.customQuickPresets.length" class="env-custom-presets ui-field--full">
                    <span class="env-custom-presets-label">常用属性</span>
                    <div class="env-custom-preset-chips">
                      <button
                        v-for="preset in ctx.customQuickPresets"
                        :key="preset.label"
                        type="button"
                        class="env-preset-chip"
                        :class="{ 'is-active': ctx.customRow.optionIndex === preset.optionIndex }"
                        @click="ctx.setCustomOptionIndex(preset.optionIndex)"
                      >{{ preset.label }}</button>
                    </div>
                  </div>

                  <label class="custom-field ui-field" data-layout-field>
                    <span>增幅类型</span>
                    <NSelect
                      :value="ctx.customRow.optionIndex"
                      :options="ctx.customStatOptions"
                      filterable
                      @update:value="ctx.setCustomOptionIndex"
                    />
                  </label>
                  <label class="custom-field ui-field" data-layout-field>
                    <span>数值</span>
                    <NInputNumber v-model:value="ctx.customRow.value" :step="0.1" />
                  </label>
                </div>

                <div v-if="ctx.customRow.targetKind === 'specific'" class="custom-skill-target-row ui-field-grid" data-layout-surface="custom-skill-target">
                  <label class="custom-field ui-field" data-layout-field>
                    <span>角色</span>
                    <NSelect
                      :value="ctx.customSkillTargetFields.target.agentSkillId"
                      :options="ctx.customSkillTargetFields.skillOptions"
                      @update:value="ctx.updateCustomSkillAgent(String($event))"
                    />
                  </label>
                  <label class="custom-field ui-field" data-layout-field>
                    <span>技能大类</span>
                    <NSelect
                      :value="ctx.customSkillTargetFields.target.skillType"
                      :options="ctx.customSkillTargetFields.skillTypeOptions"
                      @update:value="ctx.updateCustomSkillType(String($event))"
                    />
                  </label>
                  <label class="custom-field ui-field" data-layout-field>
                    <span>招式</span>
                    <NSelect
                      :value="ctx.customSkillTargetFields.target.moveId"
                      :options="ctx.customSkillTargetFields.moveOptions"
                      @update:value="ctx.updateCustomSkillMove(String($event))"
                    />
                  </label>
                  <label v-if="ctx.customSkillTargetFields.target.moveId" class="custom-field ui-field" data-layout-field>
                    <span>倍率行</span>
                    <NSelect
                      :value="ctx.customSkillTargetFields.target.rowId ?? ''"
                      :options="ctx.customSkillTargetFields.rowOptions"
                      @update:value="ctx.updateCustomSkillRow(String($event))"
                    />
                  </label>
                </div>

                <label v-if="ctx.customRow.targetKind === 'skillType'" class="custom-field custom-general-skill-types ui-field ui-field--full" data-layout-field>
                  <span>技能大类</span>
                  <NSelect
                    multiple
                    filterable
                    :value="ctx.customRow.skillTargets.map((target: any) => target.skillType)"
                    :options="customSkillTypeOptions"
                    placeholder="请选择至少一个技能大类"
                    @update:value="ctx.updateCustomGeneralSkillTypes($event)"
                  />
                </label>
              </div>

              <div class="env-custom-submit-row">
                <NButton type="primary" @click="ctx.addCustomBuff">{{ ctx.editingCustomBuffId ? '保存修改' : '添加到本次选择' }}</NButton>
                <NButton v-if="ctx.editingCustomBuffId" @click="ctx.cancelEditCustomBuff">取消</NButton>
              </div>
            </div>
          </NScrollbar>
        </section>

        <section class="env-pane env-pane--custom-list" data-testid="env-custom-list-pane">
          <div class="env-custom-list-head">
            <strong>已添加的自定义 Buff（{{ ctx.envCustomBuffCount }}）</strong>
            <NInput
              v-if="ctx.envCustomBuffCount >= 4"
              v-model:value="ctx.query"
              size="small"
              clearable
              placeholder="筛选已添加项"
              class="env-custom-list-search"
            />
          </div>
          <NScrollbar class="buff-list-scrollbar">
            <div v-if="ctx.customBuffs.length" class="env-custom-added-list">
              <article
                v-for="buff in ctx.customBuffs"
                :key="buff.id"
                class="env-custom-added-card"
                :class="{ 'is-editing': ctx.editingCustomBuffId === buff.id }"
                :data-buff-id="buff.id"
              >
                <div class="env-custom-added-main">
                  <div class="env-custom-added-copy">
                    <strong>{{ buffDisplayName(buff) }}</strong>
                    <small>{{ ctx.summaryFor(buff) }}</small>
                  </div>
                  <div class="env-custom-added-actions">
                    <NButton size="tiny" secondary @click="ctx.startEditCustomBuff(buff)">编辑</NButton>
                    <NButton size="tiny" quaternary type="error" @click="ctx.removeCustomBuff(buff.id)">移除</NButton>
                  </div>
                </div>
                <div v-if="ctx.effectRowsFor(buff).some((r: any) => r.coverage)" class="env-custom-added-coverage">
                  <label v-for="row in ctx.effectRowsFor(buff).filter((r: any) => r.coverage)" :key="row.id" class="rule-coverage-control">
                    <span>覆盖率</span>
                    <NInputNumber
                      :value="ctx.teamCoveragePercent(row.rule, buff)"
                      :min="teamCoverageMinPercent(row.coverage)"
                      :max="teamCoverageMaxPercent(row.coverage)"
                      :step="teamCoverageStepPercent(row.coverage)"
                      size="small"
                      @update:value="ctx.setTeamRuleCoveragePercent(buff, row, $event)"
                    />
                    <span class="rule-coverage-unit">%</span>
                  </label>
                </div>
              </article>
            </div>
            <div v-else class="env-detail-empty">
              <strong>{{ ctx.envCustomBuffCount ? '没有匹配的自定义 Buff' : '尚未添加自定义 Buff' }}</strong>
              <p>{{ ctx.envCustomBuffCount ? '清空筛选关键词即可查看全部已添加项。' : '在左侧选择增幅类型并填写数值后添加，支持随时回点修改。' }}</p>
            </div>
          </NScrollbar>
        </section>
      </div>
    </div>
  </div>
</template>
