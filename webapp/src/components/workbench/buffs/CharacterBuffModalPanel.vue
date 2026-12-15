<script setup lang="ts">
import { NButton, NCheckbox, NInput, NInputNumber, NRadioButton, NRadioGroup, NScrollbar, NSelect } from "naive-ui"
import ExpandToggle from "@/components/ExpandToggle.vue"
import ImageAvatar from "@/components/ImageAvatar.vue"
import LayerSlider from "@/components/LayerSlider.vue"
import { thumbnailForBuff } from "@/utils/assets"
import { buffDisplayName, buffSubtitle } from "@/utils/format"
import {
  runtimeParameterDefinitions,
  runtimeSourceGroups,
  runtimeStackGroups,
} from "@core/shared-combat.js"
import {
  type BuffPickerPanelContext,
  buffConditionText,
  hasCollapsibleLore,
  hasIndependentRuleControls,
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
    class="section-band buff-picker-layout is-character-layout calculation-modal-body ui-layout-scope"
    data-layout-surface="buff-picker"
  >
    <p v-if="ctx.saveError" class="buff-picker-error-notice" role="alert">{{ ctx.saveError }}</p>
    <p v-if="ctx.resetNotice" class="buff-picker-reset-notice" role="status" data-testid="buff-picker-reset-notice">{{ ctx.resetNotice }}</p>
    <p v-if="ctx.resyncNotice" class="buff-picker-resync-notice" role="status" data-testid="buff-picker-resync-notice">{{ ctx.resyncNotice }}</p>

    <div class="buff-char-split">
      <aside class="buff-char-rail" data-testid="character-master-rail">
        <header v-if="ctx.agentSummary" class="char-summary-strip" data-testid="character-identity-summary">
          <div class="char-summary-head">
            <ImageAvatar :src="ctx.agentSummary.src" :name="ctx.agentSummary.name" :size="40" round />
            <div class="char-summary-title-col">
              <div class="char-summary-title-row">
                <strong>{{ ctx.agentSummary.name }}</strong>
                <span v-if="ctx.agentSummary.meta" class="v3-pill v3-pill--accent">{{ ctx.agentSummary.meta }}</span>
              </div>
              <span class="char-summary-spec-line">Lv.{{ ctx.agentSummary.level ?? 60 }} · {{ ctx.agentSummary.cinema ?? 0 }} 影<template v-if="ctx.agentSummary.potential !== null && ctx.agentSummary.potential !== undefined"> · P{{ ctx.agentSummary.potential }}</template> · 核心 {{ ctx.agentSummary.core ?? 'F' }}</span>
            </div>
          </div>
          <div v-if="ctx.agentSummary.wEngineName" class="char-summary-wengine-line">
            <span class="char-summary-wengine-label">音擎</span>
            <span class="char-summary-wengine-val" :title="`${ctx.agentSummary.wEngineName} · Lv.${ctx.agentSummary.wEngineLevel ?? 60} · ${ctx.agentSummary.refine ?? 1} 精`">{{ ctx.agentSummary.wEngineName }} · Lv.{{ ctx.agentSummary.wEngineLevel ?? 60 }} · {{ ctx.agentSummary.refine ?? 1 }} 精</span>
          </div>
        </header>

        <div v-if="ctx.includeSkillsTab" class="buff-skills-pane buff-skills-pane--compact" data-testid="character-skills-pane">
          <div class="buff-skills-head">
            <strong>5 技能等级</strong>
            <div class="buff-skills-presets" role="group" aria-label="技能等级快捷设置">
              <NButton
                size="tiny"
                :type="ctx.draftSkillPresetActive(12) ? 'primary' : 'default'"
                secondary
                data-testid="skill-level-preset-12"
                @click="ctx.applyDraftSkillPreset(12)"
              >全 Lv12</NButton>
              <NButton
                size="tiny"
                :type="ctx.draftSkillPresetActive('max') ? 'primary' : 'default'"
                secondary
                data-testid="skill-level-preset-max"
                @click="ctx.applyDraftSkillPreset('max')"
              >全满级</NButton>
            </div>
          </div>
          <div class="buff-skills-grid buff-skills-grid--five ui-field-grid" data-layout-surface="skill-level-fields">
            <label v-for="control in ctx.skillLevelControls ?? []" :key="control.id" class="custom-field buff-skill-row ui-field" data-layout-field>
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
      </aside>

      <div class="buff-char-main">
        <div class="char-buff-toolbar">
          <div class="char-buff-counts">
            <span class="v3-pill">已选 {{ ctx.selectedCount }} 项</span>
            <span class="char-buff-count-sub">自身 {{ ctx.categorySelectedCount('self') }}/{{ (ctx.groupedBuffs.self ?? []).length }} · 音擎 {{ ctx.categorySelectedCount('selfWEngine') }}/{{ (ctx.groupedBuffs.selfWEngine ?? []).length }}</span>
          </div>
          <NButton
            size="tiny"
            :type="ctx.characterToolsOpen ? 'primary' : 'default'"
            secondary
            data-testid="character-buff-more-toggle"
            @click="ctx.characterToolsOpen = !ctx.characterToolsOpen"
          >{{ ctx.characterToolsOpen ? '收起筛选 ▴' : '更多筛选与批量 ▾' }}</NButton>
        </div>

        <div v-if="ctx.characterToolsOpen" class="toolbar char-more-bar" data-testid="character-buff-more-panel">
          <NInput v-model:value="ctx.query" clearable placeholder="搜索自身或音擎增益..." style="max-width: 280px" />
          <NButton size="small" :disabled="!ctx.canBulkAddVisible" @click="ctx.addVisibleBuffs">添加当前列表</NButton>
          <NButton size="small" @click="ctx.removeVisibleBuffs">移除当前列表</NButton>
        </div>

        <div class="buff-sections buff-sections--character">
          <section class="buff-section">
            <NScrollbar class="buff-list-scrollbar">
              <div class="section-band buff-list">
                <template v-for="section in ctx.buffSections" :key="section.key">
                  <div class="char-group-heading">
                    <strong>{{ section.label }}</strong>
                    <span class="v3-pill">{{ section.selectedCount }}/{{ section.totalCount }}</span>
                  </div>
                  <template v-for="(buff, buffIndex) in section.buffs" :key="buff.id">
                    <div v-if="ctx.startsUnpinned(section.buffs, buffIndex)" class="buff-list-divider" role="separator">未选</div>
                    <article
                      class="buff-row standard-buff-row"
                      :data-buff-id="buff.id"
                      :class="{ 'is-selected': ctx.draft.has(buff.id), 'is-expanded': ctx.isBuffExpanded(buff), 'is-selectable': true }"
                    >
                      <div class="buff-row-main">
                        <NCheckbox
                          class="buff-check"
                          :aria-label="buffDisplayName(buff)"
                          :checked="ctx.draft.has(buff.id)"
                          @update:checked="ctx.toggle(buff.id, Boolean($event))"
                        />
                        <button
                          type="button"
                          class="buff-row-toggle"
                          :aria-pressed="ctx.draft.has(buff.id)"
                          @click="ctx.toggle(buff.id, !ctx.draft.has(buff.id))"
                        >
                          <ImageAvatar :src="thumbnailForBuff(buff)" :name="buffDisplayName(buff)" :size="30" round />
                          <span class="buff-copy">
                            <strong :title="buffDisplayName(buff)">{{ buffDisplayName(buff) }}</strong>
                            <small class="buff-effect-summary" :title="`${ctx.summaryFor(buff)}\n${buffSubtitle(buff)}`">{{ ctx.summaryFor(buff) }}</small>
                          </span>
                        </button>
                        <ExpandToggle
                          class="buff-expand-toggle"
                          :expanded="ctx.isBuffExpanded(buff)"
                          :aria-label="`${ctx.isBuffExpanded(buff) ? '收起' : '展开'}${buffDisplayName(buff)}详情`"
                          @toggle="ctx.toggleBuffExpanded(buff)"
                        />
                      </div>
                      <div v-if="ctx.isBuffExpanded(buff) && runtimeParameterDefinitions(buff).length" class="buff-runtime-parameters">
                        <label v-for="definition in runtimeParameterDefinitions(buff)" :key="definition.id" class="buff-runtime-parameter">
                          <span>{{ runtimeParameterLabel(definition) }}</span>
                          <NRadioGroup :value="ctx.runtimeParameterValue(buff, definition)" size="small">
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
                          <label v-if="row.coverage" class="rule-coverage-control">
                            <span>覆盖率</span>
                            <NInputNumber
                              :value="ctx.teamCoveragePercent(row.rule, buff)"
                              :min="teamCoverageMinPercent(row.coverage)"
                              :max="teamCoverageMaxPercent(row.coverage)"
                              :step="teamCoverageStepPercent(row.coverage)"
                              :disabled="!ctx.draft.has(buff.id)"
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
                              :min="0" :max="group.maxStacks ?? 99" :step="1"
                              @update:value="ctx.setStacks(buff, group, Number($event))"
                            />
                          </dd>
                        </div>
                      </div>
                    </article>
                  </template>
                  <div v-if="!section.buffs.length" class="empty-state compact">暂无匹配的{{ section.label }}</div>
                </template>
              </div>
            </NScrollbar>
          </section>
        </div>
      </div>
    </div>
  </div>
</template>
