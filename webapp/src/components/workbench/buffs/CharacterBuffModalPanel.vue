<script setup lang="ts">
import { NButton, NInput, NScrollbar, NSelect } from "naive-ui"
import ImageAvatar from "@/components/ImageAvatar.vue"
import StandardBuffRow from "./StandardBuffRow.vue"
import type { BuffDraftSession } from "./useBuffDraftSession"
import { useCharacterBuffPanel } from "./useCharacterBuffPanel"

const props = defineProps<{
  session: BuffDraftSession
}>()

const panel = useCharacterBuffPanel(props.session)
</script>

<template>
  <div
    :inert="session.saving.value || undefined"
    class="buff-char-scope calculation-modal-body ui-layout-scope"
    data-layout-surface="buff-picker"
  >
    <div class="section-band buff-picker-layout is-character-layout">
    <p v-if="session.saveError.value" class="buff-picker-error-notice" role="alert">{{ session.saveError.value }}</p>
    <p v-if="session.props.resetNotice" class="buff-picker-reset-notice" role="status" data-testid="buff-picker-reset-notice">{{ session.props.resetNotice }}</p>
    <p v-if="session.resyncNotice.value" class="buff-picker-resync-notice" role="status" data-testid="buff-picker-resync-notice">{{ session.resyncNotice.value }}</p>
    <p
      v-for="conflict in session.sharedMechanismConflicts.value.filter(item => item.targetBuffId.startsWith('agent:'))"
      :key="conflict.key"
      class="buff-picker-conflict-notice"
      role="status"
      data-testid="shared-mechanism-conflict-notice"
    >{{ conflict.message }}</p>

    <div class="buff-char-split">
      <aside class="buff-char-rail" data-testid="character-master-rail">
        <header v-if="session.props.agentSummary" class="char-summary-strip" data-testid="character-identity-summary">
          <div class="char-summary-head">
            <ImageAvatar :src="session.props.agentSummary.src" :name="session.props.agentSummary.name" :size="40" round />
            <div class="char-summary-title-col">
              <div class="char-summary-title-row">
                <strong>{{ session.props.agentSummary.name }}</strong>
                <span v-if="session.props.agentSummary.meta" class="v3-pill v3-pill--accent">{{ session.props.agentSummary.meta }}</span>
              </div>
              <span class="char-summary-spec-line">Lv.{{ session.props.agentSummary.level ?? 60 }} · {{ session.props.agentSummary.cinema ?? 0 }} 影<template v-if="session.props.agentSummary.potential !== null && session.props.agentSummary.potential !== undefined"> · P{{ session.props.agentSummary.potential }}</template> · 核心 {{ session.props.agentSummary.core ?? 'F' }}</span>
            </div>
          </div>
          <div v-if="session.props.agentSummary.wEngineName" class="char-summary-wengine-line">
            <span class="char-summary-wengine-label">音擎</span>
            <span class="char-summary-wengine-val" :title="`${session.props.agentSummary.wEngineName} · Lv.${session.props.agentSummary.wEngineLevel ?? 60} · ${session.props.agentSummary.refine ?? 1} 精`">{{ session.props.agentSummary.wEngineName }} · Lv.{{ session.props.agentSummary.wEngineLevel ?? 60 }} · {{ session.props.agentSummary.refine ?? 1 }} 精</span>
          </div>
        </header>

        <div v-if="session.props.includeSkillsTab" class="buff-skills-pane buff-skills-pane--compact" data-testid="character-skills-pane">
          <div class="buff-skills-head">
            <strong>5 技能等级</strong>
            <div class="buff-skills-presets" role="group" aria-label="技能等级快捷设置">
              <NButton
                size="tiny"
                :type="panel.draftSkillPresetActive(12) ? 'primary' : 'default'"
                secondary
                data-testid="skill-level-preset-12"
                @click="panel.applyDraftSkillPreset(12)"
              >全 Lv12</NButton>
              <NButton
                size="tiny"
                :type="panel.draftSkillPresetActive('max') ? 'primary' : 'default'"
                secondary
                data-testid="skill-level-preset-max"
                @click="panel.applyDraftSkillPreset('max')"
              >全满级</NButton>
            </div>
          </div>
          <div class="buff-skills-grid buff-skills-grid--five ui-field-grid" data-layout-surface="skill-level-fields">
            <label v-for="control in session.props.skillLevelControls ?? []" :key="control.id" class="custom-field buff-skill-row ui-field" data-layout-field>
              <span>{{ control.label }}</span>
              <NSelect
                :value="session.draftSkillLevels.value[control.id] ?? control.value"
                :options="control.options"
                size="small"
                @update:value="panel.setSkillLevel(control.id, $event)"
              />
            </label>
          </div>
        </div>
      </aside>

      <div class="buff-char-main">
        <div class="char-buff-toolbar">
          <div class="char-buff-counts">
            <span class="v3-pill">已选 {{ session.selectedCount.value }} 项</span>
            <span class="char-buff-count-sub">自身 {{ session.categorySelectedCount('self') }}/{{ (session.groupedBuffs.value.self ?? []).length }} · 音擎 {{ session.categorySelectedCount('selfWEngine') }}/{{ (session.groupedBuffs.value.selfWEngine ?? []).length }}</span>
          </div>
          <NButton
            size="tiny"
            :type="panel.characterToolsOpen.value ? 'primary' : 'default'"
            secondary
            data-testid="character-buff-more-toggle"
            @click="panel.characterToolsOpen.value = !panel.characterToolsOpen.value"
          >{{ panel.characterToolsOpen.value ? '收起筛选 ▴' : '更多筛选与批量 ▾' }}</NButton>
        </div>

        <div v-if="panel.characterToolsOpen.value" class="char-more-wrap" data-testid="character-buff-more-panel">
          <div class="toolbar char-more-bar">
            <NInput v-model:value="panel.query.value" clearable placeholder="搜索自身或音擎增益..." style="max-width: 280px" />
            <NButton size="small" @click="panel.addVisibleBuffs">添加当前列表</NButton>
            <NButton size="small" @click="panel.removeVisibleBuffs">移除当前列表</NButton>
          </div>
          <div v-if="panel.effectFilterOptions.value.length > 1" class="buff-filter-chips" data-testid="buff-filter-chips">
            <div class="buff-filter-chip-row" role="group" aria-label="按效果筛选">
              <span class="buff-filter-chip-label">效果</span>
              <button
                type="button"
                class="buff-filter-chip"
                :class="{ 'is-active': panel.effectFilter.value === 'all' }"
                :aria-pressed="panel.effectFilter.value === 'all'"
                @click="panel.effectFilter.value = 'all'"
              >全部</button>
              <button
                v-for="option in panel.effectFilterOptions.value"
                :key="option.id"
                type="button"
                class="buff-filter-chip"
                :class="{ 'is-active': panel.effectFilter.value === option.id }"
                :aria-pressed="panel.effectFilter.value === option.id"
                :data-effect-group="option.id"
                @click="panel.effectFilter.value = option.id"
              >{{ option.label }}</button>
            </div>
          </div>
        </div>

        <div class="buff-sections buff-sections--character">
          <section class="buff-section">
            <NScrollbar class="buff-list-scrollbar">
              <div class="section-band buff-list">
                <template v-for="section in panel.sections.value" :key="section.key">
                  <div class="char-group-heading">
                    <strong>{{ section.label }}</strong>
                    <span class="v3-pill">{{ section.selectedCount }}/{{ section.totalCount }}</span>
                  </div>
                  <template v-for="(buff, buffIndex) in section.buffs" :key="buff.id">
                    <div v-if="session.startsUnpinned(section.buffs, buffIndex)" class="buff-list-divider" role="separator">未选</div>
                    <StandardBuffRow
                      :buff="buff"
                      :selected="session.draft.value.has(buff.id)"
                      :expanded="session.isBuffExpanded(buff)"
                      :summary="panel.summaryFor(buff)"
                      :runtime="session.runtimeFor(buff)"
                      :effect-rows="session.effectRowsFor(buff)"
                      :lore-expanded="session.isLoreExpanded(buff)"
                      :coverage-follow="session.followCoverageStatusFor(buff)"
                      :rule-coverage-percent="session.ruleCoveragePercent"
                      :runtime-parameter-value="session.runtimeParameterValue"
                      @toggle="session.toggle(buff.id, $event)"
                      @toggle-expand="session.toggleBuffExpanded(buff)"
                      @toggle-lore="session.toggleBuffLore(buff)"
                      @update-parameter="(definition, value) => session.setRuntimeParameterValue(buff, definition, value)"
                      @update-rule-enabled="(rule, enabled) => session.setRuleEnabled(buff, rule, enabled)"
                      @update-rule-coverage="(row, percent) => session.setRuleCoveragePercent(buff, row, percent)"
                      @update-source-value="(group, value) => session.setSourceValue(buff, group, value)"
                      @update-stacks="(group, value) => session.setStacks(buff, group, value)"
                      @enable-follow-target="session.toggle($event, true)"
                    />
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
  </div>
</template>

<style scoped>
.buff-char-scope {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 0;
  min-width: 0;
  overflow: hidden;
}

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

.buff-picker-layout > :not(.buff-char-split) {
  flex-shrink: 0;
}

.buff-picker-layout.is-character-layout {
  overflow-y: auto;
  overscroll-behavior: contain;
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

.buff-picker-conflict-notice {
  margin: 0;
  padding: 8px 12px;
  border: 1px solid var(--app-amber-line);
  border-radius: var(--app-radius-sm);
  background: var(--app-amber-soft);
  color: var(--app-amber-strong);
  font-size: 12.5px;
  line-height: 1.55;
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

.v3-pill--accent {
  border-color: var(--app-blue-line);
  background: var(--app-blue-soft);
  color: var(--app-blue-strong);
}

/* 角色视角：桌面左栏（摘要+5技能）+ 右栏全高滚动 Buff；窄屏整页单层滚动 */
.buff-char-split {
  display: flex;
  flex-direction: column;
  flex: 0 0 auto;
  min-width: 0;
  gap: 10px;
}

.buff-char-rail {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}

.buff-char-main {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}

.char-summary-strip {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  border: 1px solid var(--app-border);
  border-radius: 10px;
  background: var(--app-panel-muted);
}

.char-summary-head {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.char-summary-title-col {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.char-summary-title-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
}

.char-summary-title-row strong {
  font-size: 14.5px;
  font-weight: 800;
}

.char-summary-spec-line {
  color: var(--app-muted);
  font-size: 12px;
  font-weight: 600;
}

.char-summary-wengine-line {
  display: flex;
  align-items: center;
  gap: 7px;
  padding-top: 7px;
  border-top: 1px solid var(--app-border);
  min-width: 0;
  font-size: 12px;
}

.char-summary-wengine-label {
  flex: 0 0 auto;
  padding: 1px 6px;
  border: 1px solid var(--app-border);
  border-radius: 5px;
  background: var(--app-panel);
  color: var(--app-muted);
  font-size: 11px;
  font-weight: 700;
}

.char-summary-wengine-val {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  color: var(--app-text-secondary);
  font-weight: 650;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.buff-skills-pane {
  display: grid;
  gap: 14px;
  padding: 14px 16px;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius);
  background: var(--app-panel-muted);
}

.buff-skills-pane--compact {
  gap: 10px;
  padding: 10px 12px;
  border-radius: 10px;
}

.buff-skills-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.buff-skills-head strong {
  font-size: 14px;
  color: var(--app-text);
}

.buff-skills-presets {
  display: flex;
  align-items: center;
  gap: 8px;
}

.buff-skills-grid {
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 160px), 1fr));
  gap: 12px;
}

.buff-skills-grid--five {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.custom-field {
  display: grid;
  gap: 5px;
  min-width: 0;
  color: var(--app-muted);
  font-size: 12px;
  font-weight: 700;
}

.char-buff-toolbar {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
}

.char-buff-counts {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.char-buff-count-sub {
  font-size: 12px;
  color: var(--app-muted);
}

.char-more-wrap {
  display: grid;
  gap: 8px;
  flex: 0 0 auto;
  padding: 8px 10px;
  border: 1px solid var(--app-border);
  border-radius: 9px;
  background: var(--app-panel-muted);
}

.char-more-bar {
  flex: 0 0 auto;
}

.buff-filter-chips {
  display: grid;
  gap: 6px;
  min-width: 0;
}

.buff-filter-chip-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.buff-filter-chip-label {
  flex: 0 0 auto;
  min-width: 32px;
  color: var(--app-muted);
  font-size: 12px;
  font-weight: 600;
}

.buff-filter-chip {
  min-height: 26px;
  padding: 0 10px;
  border: 1px solid var(--app-border);
  border-radius: 999px;
  background: var(--app-panel);
  color: var(--app-text-secondary);
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: border-color 0.15s ease, background-color 0.15s ease, color 0.15s ease;
}

.buff-filter-chip:hover {
  border-color: var(--app-blue-line);
  color: var(--app-text);
}

.buff-filter-chip.is-active {
  border-color: var(--app-blue);
  background: var(--app-blue-soft);
  color: var(--app-blue-strong);
}

.buff-filter-chip:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 2px;
}

.buff-sections,
.buff-section {
  min-width: 0;
}

.buff-sections--character,
.buff-sections--character > .buff-section {
  display: flex;
  flex: 0 0 auto;
  flex-direction: column;
  overflow: visible;
}

.buff-section .buff-list-scrollbar {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  height: auto;
  min-height: 0;
  min-width: 0;
}

.buff-section .buff-list-scrollbar :deep(> .n-scrollbar-container) {
  flex: 1 1 auto;
  height: auto;
  min-height: 0;
  overscroll-behavior: contain;
}

.buff-list {
  grid-template-columns: minmax(0, 1fr);
  min-width: 0;
}

.char-group-heading {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-top: 2px;
  font-size: 12.5px;
  color: var(--app-text-secondary);
}

.char-group-heading:not(:first-child) {
  margin-top: 8px;
}

.buff-list-divider {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 4px 0;
  color: var(--app-muted);
  font-size: 12px;
  font-weight: 600;
}

.buff-list-divider::before,
.buff-list-divider::after {
  flex: 1 1 auto;
  height: 1px;
  background: var(--app-border);
  content: "";
}

@container ui-layout (min-width: 760px) {
  .buff-picker-layout.is-character-layout {
    overflow: hidden;
  }

  .buff-char-split {
    display: grid;
    flex: 1 1 0;
    min-height: 0;
    grid-template-columns: 276px minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr);
    gap: 14px;
    overflow: hidden;
  }

  .buff-char-rail {
    overflow-y: auto;
    overscroll-behavior: contain;
    padding-right: 2px;
  }

  .buff-char-main {
    flex: 1 1 0;
    min-height: 0;
    overflow: hidden;
  }

  .buff-sections--character,
  .buff-sections--character > .buff-section {
    flex: 1 1 0;
    min-height: 0;
    overflow: hidden;
  }

  .buff-skills-grid--five {
    grid-template-columns: minmax(0, 1fr);
    gap: 7px;
  }

  .buff-skill-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 92px;
    align-items: center;
    gap: 8px;
  }
}
</style>
