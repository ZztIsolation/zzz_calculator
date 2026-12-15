<script setup lang="ts">
import { NButton, NCheckbox, NInput, NInputNumber, NRadioButton, NRadioGroup, NScrollbar, NSelect, NTabPane, NTabs, NTag, NTooltip } from "naive-ui"
import ExpandToggle from "@/components/ExpandToggle.vue"
import ImageAvatar from "@/components/ImageAvatar.vue"
import LayerSlider from "@/components/LayerSlider.vue"
import TeammateBuffCard from "@/components/TeammateBuffCard.vue"
import TeammateSelect from "@/components/TeammateSelect.vue"
import { thumbnailForBuff } from "@/utils/assets"
import { hasImportedTeammateHistory, teammateLoadoutOptions } from "@/utils/enkaTeammates"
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
  buffConditionText,
  customSkillTypeOptions,
  customTargetKindOptions,
  hasCollapsibleLore,
  hasIndependentRuleControls,
  hasRuntimeControls,
  modifierLinesFor,
  runtimeParameterLabel,
  skillTargetParts,
  teamCoverageMaxPercent,
  teamCoverageMinPercent,
  teamCoverageStepPercent,
  teamWEngineModificationOptions,
  teammateCinemaOptions,
} from "./buffPickerHelpers"

defineProps<{
  ctx: BuffPickerPanelContext
}>()
</script>

<template>
  <div
    :inert="ctx.saving || undefined"
    class="section-band buff-picker-layout calculation-modal-body ui-layout-scope"
    :class="{
      'is-teammate-layout': ctx.activeTab === 'teammate',
    }"
    data-layout-surface="buff-picker"
  >
    <p v-if="ctx.saveError" class="buff-picker-error-notice" role="alert">{{ ctx.saveError }}</p>
    <p v-if="ctx.resetNotice" class="buff-picker-reset-notice" role="status" data-testid="buff-picker-reset-notice">{{ ctx.resetNotice }}</p>
    <p v-if="ctx.resyncNotice" class="buff-picker-resync-notice" role="status" data-testid="buff-picker-resync-notice">{{ ctx.resyncNotice }}</p>

    <div v-if="ctx.activeTab !== 'skills'" class="toolbar">
      <NInput v-model:value="ctx.query" clearable placeholder="搜索来源、名称、效果" style="max-width: 340px" />
      <NTag round>已选 {{ ctx.selectedCount }} 项</NTag>
      <NTooltip
        v-if="ctx.activeTab === 'teammate' && hasImportedTeammateHistory(ctx.teammateSources)"
        trigger="hover"
      >
        <template #trigger>
          <span class="toolbar-tooltip-trigger">
            <NButton
              size="small"
              :disabled="!ctx.canResyncTeammates"
              @click="ctx.resyncTeammatesFromImport"
            >重置为导入配置</NButton>
          </span>
        </template>
        {{ ctx.resyncTeammateTooltip }}
      </NTooltip>
      <NButton size="small" :disabled="!ctx.canBulkAddVisible" @click="ctx.addVisibleBuffs">添加当前列表</NButton>
      <NButton size="small" :disabled="ctx.activeTab === 'custom'" @click="ctx.removeVisibleBuffs">移除当前列表</NButton>
    </div>

    <NTabs v-model:value="ctx.activeTab" class="buff-category-tabs" type="segment">
      <NTabPane v-for="tab in ctx.categoryTabs" :key="tab.name" :name="tab.name" :tab="ctx.categoryTabLabel(tab)" />
    </NTabs>

    <div v-if="ctx.activeTab === 'skills'" class="buff-skills-pane" data-testid="character-skills-pane">
      <div class="buff-skills-head">
        <strong>技能等级</strong>
        <div class="buff-skills-presets" role="group" aria-label="技能等级快捷设置">
          <NButton
            size="small"
            :type="ctx.draftSkillPresetActive(12) ? 'primary' : 'default'"
            secondary
            data-testid="skill-level-preset-12"
            @click="ctx.applyDraftSkillPreset(12)"
          >全 Lv12</NButton>
          <NButton
            size="small"
            :type="ctx.draftSkillPresetActive('max') ? 'primary' : 'default'"
            secondary
            data-testid="skill-level-preset-max"
            @click="ctx.applyDraftSkillPreset('max')"
          >全满级</NButton>
        </div>
      </div>
      <div class="buff-skills-grid ui-field-grid" data-layout-surface="skill-level-fields">
        <label v-for="control in ctx.skillLevelControls ?? []" :key="control.id" class="custom-field ui-field" data-layout-field>
          <span>{{ control.label }}</span>
          <NSelect
            :value="ctx.draftSkillLevels[control.id] ?? control.value"
            :options="control.options"
            size="small"
            @update:value="value => { ctx.draftSkillLevels = { ...ctx.draftSkillLevels, [control.id]: Number(value) } }"
          />
        </label>
      </div>
    </div>

    <template v-else>
      <div v-if="ctx.activeTab === 'field'" class="field-buff-filter-row ui-field-grid ui-field-grid--comfortable" data-layout-surface="field-buff-filters">
        <label class="custom-field ui-field" data-layout-field>
          <span>版本</span>
          <NSelect
            v-model:value="ctx.fieldVersion"
            :options="ctx.fieldVersionOptions"
          />
        </label>
        <label class="custom-field ui-field" data-layout-field>
          <span>期数</span>
          <NSelect
            v-model:value="ctx.fieldPeriod"
            :options="ctx.fieldPeriodOptions"
          />
        </label>
        <label class="custom-field ui-field" data-layout-field>
          <span>名称</span>
          <NSelect
            v-model:value="ctx.fieldName"
            :options="ctx.fieldNameOptions"
          />
        </label>
      </div>

      <div v-if="ctx.activeTab === 'boss'" class="boss-buff-filter-row ui-field-grid ui-field-grid--comfortable" data-layout-surface="boss-buff-filters">
        <label class="custom-field ui-field" data-layout-field>
          <span>版本</span>
          <NSelect v-model:value="ctx.bossVersion" data-testid="boss-version-filter" :options="ctx.bossVersionOptions" />
        </label>
        <label class="custom-field ui-field" data-layout-field>
          <span>期数</span>
          <NSelect v-model:value="ctx.bossPeriod" data-testid="boss-period-filter" :options="ctx.bossPeriodOptions" />
        </label>
        <label class="custom-field ui-field" data-layout-field>
          <span>Boss</span>
          <NSelect v-model:value="ctx.bossName" data-testid="boss-name-filter" :options="ctx.bossNameOptions" />
        </label>
      </div>

      <div v-if="ctx.effectFilterOptions.length > 1 || ctx.specialtyFilterOptions.length > 1" class="buff-filter-chips" data-testid="buff-filter-chips">
        <div v-if="ctx.specialtyFilterOptions.length > 1" class="buff-filter-chip-row" role="group" aria-label="按特性筛选">
          <span class="buff-filter-chip-label">特性</span>
          <button type="button" class="buff-filter-chip" :class="{ 'is-active': ctx.specialtyFilter === 'all' }" :aria-pressed="ctx.specialtyFilter === 'all'" @click="ctx.specialtyFilter = 'all'">全部</button>
          <button
            v-for="option in ctx.specialtyFilterOptions"
            :key="option.value"
            type="button"
            class="buff-filter-chip"
            :class="{ 'is-active': ctx.specialtyFilter === option.value }"
            :aria-pressed="ctx.specialtyFilter === option.value"
            @click="ctx.specialtyFilter = option.value"
          >{{ option.label }}</button>
        </div>
        <div v-if="ctx.effectFilterOptions.length > 1" class="buff-filter-chip-row" role="group" aria-label="按效果筛选">
          <span class="buff-filter-chip-label">效果</span>
          <button type="button" class="buff-filter-chip" :class="{ 'is-active': ctx.effectFilter === 'all' }" :aria-pressed="ctx.effectFilter === 'all'" @click="ctx.effectFilter = 'all'">全部</button>
          <button
            v-for="option in ctx.effectFilterOptions"
            :key="option.id"
            type="button"
            class="buff-filter-chip"
            :class="{ 'is-active': ctx.effectFilter === option.id }"
            :aria-pressed="ctx.effectFilter === option.id"
            :data-effect-group="option.id"
            @click="ctx.effectFilter = option.id"
          >{{ option.label }}</button>
        </div>
      </div>

      <div class="buff-sections" :class="{ 'is-teammate': ctx.activeTab === 'teammate' }">
        <section v-for="section in ctx.buffSections" :key="section.key" class="buff-section" :class="{ 'teammate-buff-column': ctx.activeTab === 'teammate' }">
          <header v-if="ctx.activeTab === 'teammate'" class="teammate-column-header">
            <strong class="teammate-column-title">{{ section.label }}</strong>
            <div class="teammate-slot-field ui-field" data-layout-field>
              <TeammateSelect
                :value="section.slot?.teammateId ?? null"
                :options="ctx.teammateOptionsFor(section.slotIndex)"
                :data-testid="`teammate-slot-${section.slotIndex}`"
                :label="section.label"
                @update:value="ctx.setTeammateSlot(section.slotIndex, $event)"
              />
            </div>
            <div class="teammate-cinema-field ui-field" data-layout-field>
              <NSelect
                :value="section.slot?.cinemaLevel ?? 0"
                :options="teammateCinemaOptions"
                :disabled="!section.slot"
                :data-testid="`teammate-cinema-${section.slotIndex}`"
                :aria-label="`${section.label}影画`"
                @update:value="ctx.setTeammateCinema(section.slotIndex, $event)"
              />
              <span v-if="ctx.teammateCinemaSource(section.slotIndex)" class="teammate-source-tag">{{ ctx.teammateCinemaSource(section.slotIndex) }}</span>
            </div>
            <span class="teammate-selection-count">已选 {{ section.selectedCount }}</span>
            <NSelect
              v-if="section.slot && ctx.teammateSources"
              class="teammate-loadout-select"
              :value="section.slot.loadoutId ?? null"
              :options="teammateLoadoutOptions(ctx.teammateSources, section.slot.teammateId)"
              clearable placeholder="使用导入配装"
              :aria-label="`${section.label}驱动盘方案`"
              @update:value="ctx.setTeammateLoadout(section.slotIndex, $event)"
            />
          </header>

          <NScrollbar class="buff-list-scrollbar">
            <div class="section-band buff-list">
              <div v-if="ctx.activeTab === 'custom'" class="custom-buff-editor">
                <NInput v-model:value="ctx.customName" placeholder="名称" />
                <div class="custom-effect-list">
                  <div class="custom-effect-row ui-field-grid" data-layout-surface="custom-buff-effect">
                    <div class="custom-field custom-target-kind-field ui-field ui-field--full" data-layout-field>
                      <span>增幅对象</span>
                      <NRadioGroup
                        aria-label="增幅对象"
                        :value="ctx.customRow.targetKind"
                        size="small"
                      >
                        <NRadioButton v-for="item in customTargetKindOptions" :key="item.value" :value="item.value" :label="item.label" @click="ctx.setCustomTargetKind(String(item.value))" />
                      </NRadioGroup>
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
                <NButton type="primary" @click="ctx.addCustomBuff">添加到本次选择</NButton>
              </div>

              <template v-for="(buff, buffIndex) in section.buffs" :key="buff.id">
                <div v-if="ctx.startsUnpinned(section.buffs, buffIndex)" class="buff-list-divider" role="separator">未选</div>
                <TeammateBuffCard
                  v-if="ctx.activeTab === 'teammate'"
                  :buff="buff"
                  :selected="ctx.draft.has(buff.id)"
                  :runtime="ctx.runtimeFor(buff)"
                  :effect-rows="ctx.effectRowsFor(buff)"
                  :modifier-lines="modifierLinesFor(buff)"
                  :source-label="ctx.teammateSourceLabel(buff)"
                  @toggle="ctx.toggle(buff.id, $event)"
                  @coverage="(rule, value) => ctx.setRuleCoverage(buff, rule, value)"
                  @source-value="(group, value) => ctx.setSourceValue(buff, group, value)"
                  @stacks="(group, value) => ctx.setStacks(buff, group, value)"
                  @parameter="(definition, value) => ctx.setRuntimeParameterValue(buff, definition, value)"
                />
                <article
                  v-else
                  class="buff-row standard-buff-row"
                  :data-buff-id="buff.id"
                  :class="{ 'is-selected': ctx.draft.has(buff.id), 'is-selectable': ctx.activeTab !== 'custom' }"
                >
                  <div class="buff-row-main">
                    <NCheckbox
                      v-if="ctx.activeTab !== 'custom'"
                      class="buff-check"
                      :aria-label="buffDisplayName(buff)"
                      :checked="ctx.draft.has(buff.id)"
                      @update:checked="ctx.toggle(buff.id, Boolean($event))"
                    />
                    <button
                      v-if="ctx.activeTab !== 'custom'"
                      type="button"
                      class="buff-row-toggle"
                      :aria-pressed="ctx.draft.has(buff.id)"
                      @click="ctx.toggle(buff.id, !ctx.draft.has(buff.id))"
                    >
                      <ImageAvatar :src="thumbnailForBuff(buff)" :name="buffDisplayName(buff)" round />
                      <span class="buff-copy">
                        <strong :title="buffDisplayName(buff)">{{ buffDisplayName(buff) }}</strong>
                        <small class="buff-effect-summary" :title="`${ctx.summaryFor(buff)}\n${buffSubtitle(buff)}`">{{ ctx.summaryFor(buff) }}</small>
                      </span>
                    </button>
                    <span v-else class="buff-row-toggle is-static">
                      <ImageAvatar :src="thumbnailForBuff(buff)" :name="buffDisplayName(buff)" round />
                      <span class="buff-copy">
                        <strong :title="buffDisplayName(buff)">{{ buffDisplayName(buff) }}</strong>
                        <small class="buff-effect-summary" :title="`${ctx.summaryFor(buff)}\n${buffSubtitle(buff)}`">{{ ctx.summaryFor(buff) }}</small>
                      </span>
                    </span>
                    <ExpandToggle
                      class="buff-expand-toggle"
                      :expanded="ctx.isBuffExpanded(buff)"
                      :aria-label="`${ctx.isBuffExpanded(buff) ? '收起' : '展开'}${buffDisplayName(buff)}详情`"
                      @toggle="ctx.toggleBuffExpanded(buff)"
                    />
                    <NButton v-if="ctx.activeTab === 'custom'" size="small" type="error" @click="ctx.removeCustomBuff(buff.id)">移除</NButton>
                    <label v-if="buff.isTeammateWEngine && ctx.draft.has(buff.id) && ctx.isBuffExpanded(buff)" class="w-engine-modification-control">
                      <span>精修</span>
                      <NSelect
                        aria-label="队友音擎精修"
                        :value="ctx.selectedTeamWEngineLevel(buff)"
                        :options="teamWEngineModificationOptions(buff)"
                        size="small"
                        @update:value="ctx.setTeamWEngineModificationLevel(buff, $event)"
                      />
                    </label>
                  </div>
                  <div v-if="ctx.isBuffExpanded(buff) && runtimeParameterDefinitions(buff).length" class="buff-runtime-parameters">
                    <label v-for="definition in runtimeParameterDefinitions(buff)" :key="definition.id" class="buff-runtime-parameter">
                      <span>{{ runtimeParameterLabel(definition) }}</span>
                      <NRadioGroup
                        :value="ctx.runtimeParameterValue(buff, definition)"
                        size="small"
                      >
                        <NRadioButton
                          v-for="value in definition.values ?? []"
                          :key="String(value)"
                          :value="value"
                          :label="String(value)"
                          @click="ctx.setRuntimeParameterValue(buff, definition, value)"
                        />
                      </NRadioGroup>
                    </label>
                  </div>
                  <div v-if="ctx.isBuffExpanded(buff) && (ctx.effectRowsFor(buff).length || modifierLinesFor(buff).length)" class="buff-effect-lines">
                    <div
                      v-for="row in ctx.effectRowsFor(buff)"
                      :key="row.id"
                      class="buff-effect-row"
                      :class="{ 'is-disabled': hasIndependentRuleControls(buff) && !row.enabled }"
                    >
                      <span v-if="!skillTargetParts(row.text)">{{ row.text }}</span>
                      <span v-else class="buff-effect-text">
                        {{ skillTargetParts(row.text)!.head }}<button
                          type="button"
                          class="skill-target-toggle"
                          :aria-expanded="ctx.expandedSkillTargets.has(`${buff.id}:${row.id}`)"
                          @click="ctx.toggleSkillTargets(`${buff.id}:${row.id}`)"
                        >适用 {{ skillTargetParts(row.text)!.skills.length }} 个技能</button>{{ skillTargetParts(row.text)!.tail }}
                        <span v-show="ctx.expandedSkillTargets.has(`${buff.id}:${row.id}`)" class="skill-target-list">（技能：{{ skillTargetParts(row.text)!.skills.join("；") }}）</span>
                      </span>
                      <div v-if="hasIndependentRuleControls(buff)" class="rule-runtime-controls">
                        <NCheckbox
                          class="rule-enabled-control"
                          :checked="row.enabled"
                          :disabled="!ctx.draft.has(buff.id)"
                          @update:checked="ctx.setRuleEnabled(buff, row.rule, Boolean($event))"
                        >
                          启用
                        </NCheckbox>
                        <label v-if="row.coverage" class="rule-coverage-control">
                          <span>覆盖率</span>
                          <NInputNumber
                            :value="ctx.teamCoveragePercent(row.rule, buff)"
                            :min="teamCoverageMinPercent(row.coverage)"
                            :max="teamCoverageMaxPercent(row.coverage)"
                            :step="teamCoverageStepPercent(row.coverage)"
                            :disabled="!ctx.draft.has(buff.id) || !row.enabled"
                            size="small"
                            @update:value="ctx.setTeamRuleCoveragePercent(buff, row, $event)"
                          />
                          <span class="rule-coverage-unit">%</span>
                        </label>
                      </div>
                      <label v-else-if="row.coverage" class="rule-coverage-control">
                        <span>覆盖率</span>
                        <NInputNumber
                          :value="ctx.teamCoveragePercent(row.rule, buff)"
                          :min="teamCoverageMinPercent(row.coverage)"
                          :max="teamCoverageMaxPercent(row.coverage)"
                          :step="teamCoverageStepPercent(row.coverage)"
                          :disabled="ctx.activeTab !== 'custom' && !ctx.draft.has(buff.id)"
                          size="small"
                          @update:value="ctx.setTeamRuleCoveragePercent(buff, row, $event)"
                        />
                        <span class="rule-coverage-unit">%</span>
                      </label>
                    </div>
                    <span v-for="(line, index) in modifierLinesFor(buff)" :key="`modifier-${index}-${line}`">{{ line }}</span>
                  </div>
                  <div v-if="ctx.isBuffExpanded(buff)" class="buff-detail-meta">
                    <span v-if="buffConditionText(buff)" class="buff-condition-pill">条件：{{ buffConditionText(buff) }}</span>
                    <template v-if="hasCollapsibleLore(buff)">
                      <button
                        type="button"
                        class="buff-lore-toggle"
                        data-testid="buff-lore-toggle"
                        :aria-expanded="ctx.isLoreExpanded(buff)"
                        @click="ctx.toggleBuffLore(buff)"
                      >{{ ctx.isLoreExpanded(buff) ? '收起原文 ▴' : '原文说明 ▾' }}</button>
                      <div v-if="ctx.isLoreExpanded(buff)" class="buff-detail-description">{{ buffSubtitle(buff) }}</div>
                    </template>
                    <div v-else-if="!buffConditionText(buff)" class="buff-detail-description">{{ buffSubtitle(buff) }}</div>
                  </div>
                  <div v-if="ctx.isBuffExpanded(buff) && ctx.activeTab === 'boss'" class="boss-buff-details">
                    <div class="chip-row">
                      <NTag v-for="appearance in bossAppearances(buff)" :key="bossAppearanceKey(appearance)" size="small">{{ bossAppearanceLabel(appearance) }}</NTag>
                      <NTag size="small">防御 {{ buff.target?.defense ?? '未知' }}</NTag>
                      <NTag v-for="element in buff.target?.weaknessElements ?? []" :key="`weak-${element}`" size="small" type="success">弱点 · {{ bossElementLabels[element] ?? element }}</NTag>
                      <NTag v-for="element in buff.target?.resistanceElements ?? []" :key="`res-${element}`" size="small" type="error">抗性 · {{ bossElementLabels[element] ?? element }}</NTag>
                    </div>
                    <p class="boss-enemy-intel">{{ localizedText(buff.enemyIntel) }}</p>
                    <div v-for="group in bossEntryGroups(buff)" :key="group.key" class="boss-effect-group">
                      <strong>{{ group.label }}</strong>
                      <div v-for="entry in group.entries" :key="entry.id" class="boss-effect-entry">
                        <span><b>{{ localizedText(entry.name) }}</b>{{ localizedText(entry.description) }}</span>
                        <NTag size="small" :type="entry.calculationStatus === 'modeled' ? 'success' : 'warning'">
                          {{ entry.calculationStatus === 'modeled' ? '参与计算' : '仅说明，未计入计算' }}
                        </NTag>
                      </div>
                    </div>
                  </div>
                  <div v-if="ctx.isBuffExpanded(buff) && hasRuntimeControls(buff)" class="runtime-grid" data-layout-surface="buff-runtime">
                    <div v-for="group in runtimeSourceGroups(buff)" :key="group.key" class="metric runtime-metric ui-field" data-layout-field>
                      <dt>{{ group.label || "来源数值" }}</dt>
                      <dd>
                        <NInputNumber
                          :value="ctx.runtimeFor(buff).effects?.[group.ruleIds?.[0]]?.sourceValue ?? group.defaultValue ?? 0"
                          :min="Number.isFinite(group.min) ? group.min : undefined"
                          :max="Number.isFinite(group.max) ? group.max : undefined"
                          :step="Number.isFinite(group.step) ? group.step : undefined"
                          size="small"
                          @update:value="ctx.setSourceValue(buff, group, Number($event))"
                        />
                      </dd>
                    </div>
                    <div v-for="group in runtimeStackGroups(buff)" :key="group.key" class="metric layer-metric ui-field" data-layout-field>
                      <dd>
                        <LayerSlider
                          :label="group.label || '层数'"
                          :value="ctx.runtimeFor(buff).effects?.[group.ruleIds?.[0]]?.stacks ?? group.defaultStacks ?? group.maxStacks ?? 1"
                          :min="0"
                          :max="group.maxStacks ?? 99"
                          :step="1"
                          @update:value="ctx.setStacks(buff, group, Number($event))"
                        />
                      </dd>
                    </div>
                  </div>
                </article>
              </template>
              <div v-if="!section.buffs.length" class="empty-state">{{ ctx.activeTab === 'teammate' && !section.slot ? '先选择一名队友，查看并调整其 Buff' : '暂无匹配的 Buff' }}</div>
            </div>
          </NScrollbar>
        </section>
      </div>
    </template>
  </div>
</template>
