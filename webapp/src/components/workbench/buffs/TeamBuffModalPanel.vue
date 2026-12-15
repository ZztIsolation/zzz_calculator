<script setup lang="ts">
import { NButton, NCheckbox, NInput, NInputNumber, NRadioButton, NRadioGroup, NScrollbar, NSelect } from "naive-ui"
import { Disc3, Plus, Radio } from "lucide-vue-next"
import ImageAvatar from "@/components/ImageAvatar.vue"
import TeamGearDropdown from "@/components/TeamGearDropdown.vue"
import TeamMoreMenu from "@/components/TeamMoreMenu.vue"
import TeammateBuffCard from "@/components/TeammateBuffCard.vue"
import TeammateInlinePicker from "@/components/TeammateInlinePicker.vue"
import { thumbnailForBuff } from "@/utils/assets"
import { hasImportedTeammateHistory } from "@/utils/enkaTeammates"
import { buffDisplayName, buffSubtitle, specialtyLabel } from "@/utils/format"
import {
  runtimeParameterDefinitions,
  runtimeSourceGroups,
  runtimeStackGroups,
} from "@core/shared-combat.js"
import {
  type BuffPickerPanelContext,
  buffConditionText,
  buffSpecialty,
  hasRuntimeControls,
  modifierLinesFor,
  runtimeParameterLabel,
  stripTeamWEngineName,
  teamCoverageMaxPercent,
  teamCoverageMinPercent,
  teamCoverageStepPercent,
  teamGearRealCondition,
  teamGearStackLabel,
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
    class="section-band buff-picker-layout is-team-master-layout calculation-modal-body ui-layout-scope"
    data-layout-surface="buff-picker"
  >
    <p v-if="ctx.saveError" class="buff-picker-error-notice" role="alert">{{ ctx.saveError }}</p>
    <p v-if="ctx.resetNotice" class="buff-picker-reset-notice" role="status" data-testid="buff-picker-reset-notice">{{ ctx.resetNotice }}</p>
    <p v-if="ctx.resyncNotice" class="buff-picker-resync-notice" role="status" data-testid="buff-picker-resync-notice">{{ ctx.resyncNotice }}</p>

    <div
      class="ta-shell"
      :class="{
        'is-picking': ctx.teamPickingSlot !== null,
        'is-mobile-gear': ctx.teamNavTarget === 'gear',
      }"
      data-testid="team-master-rail"
    >
      <!-- 槽位切换导航：窄屏显示队友一/队友二/全队装备；中屏仅位于左栏顶部；宽屏常态隐藏，仅在选人/换人时跨前两栏指明目标槽位 -->
      <div class="ta-top-roster" role="tablist" aria-label="队伍配置导航">
        <div
          v-for="item in ctx.teamRailSlots"
          :key="item.navKey"
          role="tab"
          tabindex="0"
          class="ta-slot-card"
          :class="{
            'is-empty': !item.slot,
            'is-active': (ctx.teamPickingSlot !== null ? ctx.teamPickingSlot === item.index : (ctx.teamActiveSlot === item.index && ctx.teamNavTarget !== 'gear')),
          }"
          :aria-selected="ctx.teamPickingSlot !== null ? ctx.teamPickingSlot === item.index : (ctx.teamActiveSlot === item.index && ctx.teamNavTarget !== 'gear')"
          :data-testid="`team-nav-slot-${item.index}`"
          @click="ctx.selectTeamNav(item.navKey)"
          @keydown.enter.prevent="ctx.selectTeamNav(item.navKey)"
          @keydown.space.prevent="ctx.selectTeamNav(item.navKey)"
        >
          <span class="ta-slot-num" aria-hidden="true">{{ item.index + 1 }}</span>
          <ImageAvatar v-if="item.slot" class="ta-slot-avatar" :src="item.src" :name="item.name" :size="34" round />
          <span v-else class="ta-slot-plus" aria-hidden="true">+</span>
          <span class="ta-slot-copy">
            <span class="ta-slot-title-row">
              <strong class="ta-slot-name">{{ item.slot ? item.name : `${item.shortLabel} · 未选择` }}</strong>
              <span v-if="item.slot && item.specialtyText" class="ta-slot-spec">{{ item.specialtyText }}</span>
            </span>
            <span class="ta-slot-meta">
              <template v-if="ctx.teamPickingSlot === item.index">
                {{ item.slot ? '正在更换队友' : '正在选择队友' }}
              </template>
              <template v-else>
                {{ item.slot ? `${item.slot.cinemaLevel}影 · ${item.selectedCount}项增益` : '点击选择队友' }}
              </template>
            </span>
          </span>
          <span v-if="item.slot && ctx.teamPickingSlot !== item.index" class="ta-nav-slot-actions">
            <NButton
              size="tiny"
              :data-testid="`team-nav-switch-${item.index}`"
              @click.stop="ctx.openTeamSlotPicker(item.index)"
            >切换</NButton>
            <button
              type="button"
              class="ta-icon-btn"
              :title="`清空${item.shortLabel}`"
              :aria-label="`清空${item.shortLabel}`"
              :data-testid="`team-nav-clear-${item.index}`"
              @click.stop="ctx.clearTeamSlot(item.index)"
            >×</button>
          </span>
        </div>

        <button
          type="button"
          role="tab"
          class="ta-mobile-gear-tab"
          :class="{ 'is-active': ctx.teamNavTarget === 'gear' }"
          :aria-selected="ctx.teamNavTarget === 'gear'"
          data-testid="team-nav-gear"
          @click="ctx.selectTeamNav('gear')"
        >
          <span class="ta-mobile-gear-icons">
            <template v-if="ctx.mobileGearPreviewIcons.length">
              <ImageAvatar
                v-for="icon in ctx.mobileGearPreviewIcons"
                :key="icon.id"
                :src="icon.src"
                :name="icon.name"
                :size="24"
                :round="icon.round"
              />
            </template>
            <span v-else class="ta-mobile-gear-placeholder" aria-hidden="true">装</span>
          </span>
          <span class="ta-mobile-gear-copy">
            <strong class="ta-slot-name">全队装备</strong>
            <span class="ta-slot-meta" data-testid="team-nav-gear-counts">音擎 {{ ctx.selectedTeamWEngineBuffs.length }} · 四件套 {{ ctx.selectedTeamDriveDiscBuffs.length }}</span>
          </span>
        </button>
      </div>

      <!-- 选人/换人面板：宽屏临时合用前两栏（不影响第三栏装备区），中/窄屏替换左栏 -->
      <section
        v-if="ctx.teamPickingSlot !== null"
        class="ta-pane ta-pane--picker"
        :class="{ 'ta-pane--mobile-hidden': ctx.teamNavTarget === 'gear' }"
        data-testid="team-left-pane"
      >
        <TeammateInlinePicker
          :slot-index="ctx.pickingTeamSlotIndex"
          :options="ctx.teammateOptionsFor(ctx.pickingTeamSlotIndex)"
          :current-teammate-id="ctx.pickingTeamSlotEntry.slot?.teammateId ?? null"
          :current-teammate-name="ctx.pickingTeamSlotEntry.name"
          :has-import-history="hasImportedTeammateHistory(ctx.teammateSources)"
          :can-cancel="ctx.activeTeammateCount > 0"
          @select="ctx.pickTeammateFromInline"
          @cancel="ctx.cancelTeamSlotPicker"
        />
      </section>

      <!-- 队友一、队友二独立编辑列：宽屏两列同时展示，中/窄屏展示当前激活槽位 -->
      <template v-else>
        <section
          v-for="slotEntry in ctx.teamRailSlots"
          :key="`pane-${slotEntry.navKey}`"
          class="ta-pane ta-pane--slot"
          :class="[
            `ta-pane--slot-${slotEntry.index}`,
            {
              'is-active-slot': ctx.teamActiveSlot === slotEntry.index,
              'ta-pane--mobile-hidden': ctx.teamNavTarget === 'gear' || ctx.teamActiveSlot !== slotEntry.index,
            },
          ]"
          :data-testid="`team-slot-pane-${slotEntry.index}`"
        >
          <template v-if="slotEntry.slot">
            <header class="ta-col-head">
              <div class="ta-col-identity-row">
                <span class="ta-col-badge" aria-hidden="true">{{ slotEntry.index + 1 }}</span>
                <ImageAvatar class="ta-slot-avatar" :src="slotEntry.src" :name="slotEntry.name" :size="36" round />
                <div class="ta-col-title-wrap" :data-testid="`teammate-slot-${slotEntry.index}`">
                  <div class="ta-col-name-row">
                    <strong class="ta-col-name" :title="slotEntry.name">{{ slotEntry.name }}</strong>
                    <span v-if="slotEntry.specialtyText" class="ta-slot-spec">{{ slotEntry.specialtyText }}</span>
                  </div>
                  <span class="ta-col-sub">已启用 {{ slotEntry.selectedCount }} 项增益</span>
                </div>
                <div class="ta-col-head-actions">
                  <NButton
                    size="tiny"
                    :data-testid="`team-switch-slot-${slotEntry.index}`"
                    @click="ctx.openTeamSlotPicker(slotEntry.index)"
                  >切换</NButton>
                  <button
                    type="button"
                    class="ta-icon-btn"
                    :title="`清空${slotEntry.shortLabel}`"
                    :aria-label="`清空${slotEntry.shortLabel}`"
                    :data-testid="`team-clear-slot-${slotEntry.index}`"
                    @click="ctx.clearTeamSlot(slotEntry.index)"
                  >×</button>
                </div>
              </div>

              <div class="ta-col-toolbar">
                <label class="ta-inline-field ui-field" data-layout-field>
                  <span class="ta-inline-label">影画</span>
                  <NSelect
                    class="ta-cinema-select"
                    size="small"
                    :value="slotEntry.slot.cinemaLevel"
                    :options="teammateCinemaOptions"
                    :data-testid="`teammate-cinema-${slotEntry.index}`"
                    :aria-label="`${slotEntry.label}影画`"
                    @update:value="ctx.setTeammateCinema(slotEntry.index, $event)"
                  />
                </label>
                <TeamMoreMenu
                  v-if="ctx.showTeamSlotMoreMenu(slotEntry.index)"
                  :open="ctx.teamMoreOpenSlot === slotEntry.index"
                  :teleport-to="ctx.teamOverlayPortalRef"
                  :trigger-testid="`team-more-trigger-${slotEntry.index}`"
                  panel-testid="team-more-menu"
                  :has-alert="ctx.teamSlotIssues(slotEntry.index).some(issue => issue.code === 'invalid_loadout')"
                  @update:open="ctx.setTeamSlotMoreOpen(slotEntry.index, $event)"
                >
                  <label v-if="ctx.showTeamSlotLoadout(slotEntry.index)" class="ta-more-field ui-field" data-layout-field>
                    <span class="ta-more-label">{{ slotEntry.name }} · 驱动盘方案</span>
                    <NSelect
                      class="ta-loadout-select"
                      :class="{ 'is-warn': ctx.teamSlotIssues(slotEntry.index).some(issue => issue.code === 'invalid_loadout') }"
                      size="small"
                      :value="slotEntry.slot.loadoutId ?? null"
                      :options="ctx.teamSlotLoadoutOptions(slotEntry.index)"
                      clearable
                      placeholder="使用导入配装"
                      :data-testid="`teammate-loadout-${slotEntry.index}`"
                      :aria-label="`${slotEntry.label}驱动盘方案`"
                      @update:value="ctx.setTeammateLoadout(slotEntry.index, $event)"
                    />
                  </label>
                  <div v-if="hasImportedTeammateHistory(ctx.teammateSources)" class="ta-more-resync">
                    <NButton
                      size="small"
                      block
                      :disabled="!ctx.canResyncTeammates"
                      data-testid="team-resync-import"
                      @click="ctx.resyncTeammatesFromImport"
                    >重置为导入配置</NButton>
                    <p class="ta-more-hint">{{ ctx.resyncTeammateTooltip }}</p>
                  </div>
                </TeamMoreMenu>
              </div>
            </header>

            <div
              v-for="(issue, issueIdx) in ctx.teamSlotIssues(slotEntry.index)"
              :key="`${issue.code}-${issueIdx}`"
              class="ta-inline-alert"
              role="status"
              data-testid="team-slot-issue"
            >
              <span>⚠ {{ issue.text }}</span>
              <NButton
                v-if="issue.canResetLoadout"
                size="tiny"
                data-testid="team-fix-invalid-loadout"
                @click="ctx.setTeammateLoadout(slotEntry.index, null)"
              >切回导入配装</NButton>
            </div>

            <div class="buff-section teammate-buff-column teammate-buff-column--master">
              <NScrollbar class="buff-list-scrollbar">
                <div class="section-band buff-list ta-pane-list">
                  <template v-if="ctx.teamSlotBuffGroups(slotEntry.index).regular.length">
                    <div class="ta-group-head">
                      <span class="ta-group-label">常规增益</span>
                    </div>
                    <TeammateBuffCard
                      v-for="buff in ctx.teamSlotBuffGroups(slotEntry.index).regular"
                      :key="buff.id"
                      :buff="buff"
                      :selected="ctx.draft.has(buff.id)"
                      :runtime="ctx.runtimeFor(buff)"
                      :effect-rows="ctx.teamEffectRowsFor(buff)"
                      :modifier-lines="modifierLinesFor(buff)"
                      :applicability="ctx.teamBuffApplicabilityFor(buff)"
                      :direct-lore="true"
                      :hide-source-label="true"
                      :coverage-percent="true"
                      @toggle="ctx.toggle(buff.id, $event)"
                      @coverage="(rule, value) => ctx.setRuleCoverage(buff, rule, value)"
                      @source-value="(group, value) => ctx.setSourceValue(buff, group, value)"
                      @stacks="(group, value) => ctx.setStacks(buff, group, value)"
                      @parameter="(definition, value) => ctx.setRuntimeParameterValue(buff, definition, value)"
                    />
                  </template>

                  <template v-if="ctx.teamSlotBuffGroups(slotEntry.index).cinema.length">
                    <div class="ta-group-head">
                      <span class="ta-group-label">影画增益</span>
                    </div>
                    <TeammateBuffCard
                      v-for="buff in ctx.teamSlotBuffGroups(slotEntry.index).cinema"
                      :key="buff.id"
                      :buff="buff"
                      :selected="ctx.draft.has(buff.id)"
                      :runtime="ctx.runtimeFor(buff)"
                      :effect-rows="ctx.teamEffectRowsFor(buff)"
                      :modifier-lines="modifierLinesFor(buff)"
                      :applicability="ctx.teamBuffApplicabilityFor(buff)"
                      :direct-lore="true"
                      :hide-source-label="true"
                      :coverage-percent="true"
                      @toggle="ctx.toggle(buff.id, $event)"
                      @coverage="(rule, value) => ctx.setRuleCoverage(buff, rule, value)"
                      @source-value="(group, value) => ctx.setSourceValue(buff, group, value)"
                      @stacks="(group, value) => ctx.setStacks(buff, group, value)"
                      @parameter="(definition, value) => ctx.setRuntimeParameterValue(buff, definition, value)"
                    />
                  </template>

                  <div v-if="!ctx.teamSlotBuffGroups(slotEntry.index).all.length" class="empty-state compact">暂无可用的队友增益</div>
                </div>
              </NScrollbar>
            </div>
          </template>

          <template v-else>
            <header class="ta-col-head ta-col-head--empty">
              <div class="ta-col-identity-row">
                <span class="ta-col-badge" aria-hidden="true">{{ slotEntry.index + 1 }}</span>
                <div class="ta-col-title-wrap" :data-testid="`teammate-slot-${slotEntry.index}`">
                  <strong class="ta-col-name">{{ slotEntry.label }} · 未选择</strong>
                </div>
              </div>
            </header>
            <div class="ta-empty-slot-body">
              <button
                type="button"
                class="ta-empty-teammate-btn"
                :data-testid="`team-empty-pick-${slotEntry.index}`"
                @click="ctx.openTeamSlotPicker(slotEntry.index)"
              >
                <span class="ta-slot-plus" aria-hidden="true"><Plus :size="16" /></span>
                <strong>选择{{ slotEntry.label }}</strong>
              </button>
            </div>
          </template>
        </section>
      </template>

      <!-- 第三栏：全队共享装备（音擎与四件套各有独立常驻标题、计数、添加入口、可点击空槽与高度保障） -->
      <section
        class="ta-pane ta-pane--right"
        :class="{ 'ta-pane--mobile-hidden': ctx.teamNavTarget !== 'gear' }"
        data-testid="team-right-pane"
      >
        <!-- 移动端常驻双类别直达条 -->
        <div class="ta-mobile-gear-shortcuts" data-testid="team-mobile-gear-shortcuts">
          <button
            type="button"
            class="ta-mobile-cat-jump"
            data-testid="team-mobile-jump-wengine"
            @click="ctx.jumpOrOpenMobileGear('wengine')"
          >
            <Radio :size="14" aria-hidden="true" />
            <span>队友音擎</span>
            <span class="ta-cat-count">{{ ctx.selectedTeamWEngineBuffs.length }}</span>
          </button>
          <button
            type="button"
            class="ta-mobile-cat-jump"
            data-testid="team-mobile-jump-disc4"
            @click="ctx.jumpOrOpenMobileGear('disc4')"
          >
            <Disc3 :size="14" aria-hidden="true" />
            <span>驱动盘四件套</span>
            <span class="ta-cat-count">{{ ctx.selectedTeamDriveDiscBuffs.length }}</span>
          </button>
        </div>

        <!-- 冲突 / 自动去重说明（仅存在时就地显示） -->
        <div v-if="ctx.teamSyncSummary.autoNotes.length" class="ta-sync-strip ta-sync-strip--top" data-testid="team-sync-notes">
          <button
            type="button"
            class="ta-sync-toggle"
            :aria-expanded="ctx.teamSyncNotesOpen"
            @click="ctx.teamSyncNotesOpen = !ctx.teamSyncNotesOpen"
          >
            <span>ⓘ {{ ctx.teamSyncSummary.autoNotes.length }} 条装备同步说明</span>
            <span>{{ ctx.teamSyncNotesOpen ? '▴' : '▾' }}</span>
          </button>
          <ul v-if="ctx.teamSyncNotesOpen" class="ta-sync-list">
            <li v-for="(note, idx) in ctx.teamSyncSummary.autoNotes" :key="idx">{{ note }}</li>
          </ul>
        </div>

        <div
          class="ta-gear-regions"
          :class="{ 'has-both-cats': ctx.selectedTeamWEngineBuffs.length > 0 && ctx.selectedTeamDriveDiscBuffs.length > 0 }"
          data-testid="team-selected-gear-list"
        >
          <!-- 类别一：队友音擎 -->
          <div
            :ref="ctx.setWengineRegionRef"
            class="ta-gear-cat-region"
            :class="{
              'is-empty-cat': !ctx.selectedTeamWEngineBuffs.length,
              'is-cue-highlight': ctx.teamGearEmptyCue.wengine,
            }"
            data-testid="team-wengine-section"
          >
            <header class="ta-gear-cat-head" data-testid="team-wengine-header">
              <div class="ta-gear-cat-title">
                <Radio :size="15" class="ta-gear-cat-icon" aria-hidden="true" />
                <strong>队友音擎</strong>
                <span class="ta-cat-count" :class="{ 'is-nonzero': ctx.selectedTeamWEngineBuffs.length > 0 }" data-testid="team-wengine-count">{{ ctx.selectedTeamWEngineBuffs.length }}</span>
              </div>
              <TeamGearDropdown
                :open="ctx.teamActiveGearDropdown === 'wengine'"
                label="队友音擎"
                compact-trigger
                :action-text="ctx.selectedTeamWEngineBuffs.length ? '选择音擎' : '+ 添加音擎'"
                :selected-items="ctx.selectedTeamWEngineChips"
                :teleport-to="ctx.teamOverlayPortalRef"
                trigger-testid="team-wengine-dropdown-trigger"
                panel-testid="team-wengine-dropdown-panel"
                :panel-min-width="360"
                :panel-max-width="460"
                @update:open="ctx.setTeamGearDropdown('wengine', $event)"
                @remove="ctx.toggle($event, false)"
              >
                <div class="ta-dd-toolbar">
                  <NInput
                    :ref="ctx.setTeamWEngineSearchRef"
                    v-model:value="ctx.teamWEngineQuery"
                    size="small"
                    clearable
                    placeholder="搜索音擎名称或增益效果"
                    data-testid="team-wengine-search"
                  />
                  <div v-if="ctx.teamWEngineSpecialtyChips.length > 1" class="ta-chip-row" role="group" aria-label="按音擎特性筛选">
                    <button
                      v-if="ctx.currentTeamSpecialties.length"
                      type="button"
                      class="ta-chip"
                      :class="{ 'is-active': ctx.teamWEngineSpecialty === 'recommended' }"
                      :aria-pressed="ctx.teamWEngineSpecialty === 'recommended'"
                      @click="ctx.teamWEngineSpecialty = 'recommended'"
                    >推荐优先</button>
                    <button
                      type="button"
                      class="ta-chip"
                      :class="{ 'is-active': ctx.teamWEngineSpecialty === 'all' }"
                      :aria-pressed="ctx.teamWEngineSpecialty === 'all'"
                      @click="ctx.teamWEngineSpecialty = 'all'"
                    >全部</button>
                    <button
                      v-for="option in ctx.teamWEngineSpecialtyChips"
                      :key="option.value"
                      type="button"
                      class="ta-chip"
                      :class="{ 'is-active': ctx.teamWEngineSpecialty === option.value }"
                      :aria-pressed="ctx.teamWEngineSpecialty === option.value"
                      @click="ctx.teamWEngineSpecialty = option.value"
                    >{{ option.label }}</button>
                  </div>
                </div>
                <div class="ta-dd-scroll" role="listbox" aria-label="选择队友音擎" aria-multiselectable="true">
                  <div
                    v-for="buff in ctx.filteredTeamWEnginePickerBuffs"
                    :key="buff.id"
                    class="ta-we-option"
                    :class="{ 'is-selected': ctx.draft.has(buff.id) }"
                    :data-buff-id="buff.id"
                    :data-testid="`team-wengine-option-${buff.id}`"
                    role="option"
                    :aria-selected="ctx.draft.has(buff.id)"
                  >
                    <NCheckbox
                      class="buff-check"
                      :aria-label="stripTeamWEngineName(buff)"
                      :checked="ctx.draft.has(buff.id)"
                      @update:checked="ctx.toggle(buff.id, Boolean($event))"
                    />
                    <button
                      type="button"
                      class="ta-we-picker-btn"
                      :aria-pressed="ctx.draft.has(buff.id)"
                      @click="ctx.toggle(buff.id, !ctx.draft.has(buff.id))"
                    >
                      <ImageAvatar :src="thumbnailForBuff(buff)" :name="stripTeamWEngineName(buff)" :size="28" />
                      <span class="ta-wengine-copy">
                        <span class="ta-wengine-name-line">
                          <strong class="ta-wengine-name" :title="stripTeamWEngineName(buff)">{{ stripTeamWEngineName(buff) }}</strong>
                          <span v-if="buff.ownerSpecialty" class="v3-pill">{{ specialtyLabel(buff.ownerSpecialty) }}</span>
                          <span v-if="ctx.currentTeamSpecialties.includes(buffSpecialty(buff))" class="v3-pill v3-pill--accent">适配</span>
                        </span>
                        <small class="ta-wengine-eff" :title="`${ctx.summaryFor(buff)}\n${buffSubtitle(buff)}`">{{ ctx.summaryFor(buff) }}</small>
                      </span>
                    </button>
                  </div>
                  <div v-if="!ctx.filteredTeamWEnginePickerBuffs.length" class="empty-state compact">暂无匹配的队友音擎</div>
                </div>
              </TeamGearDropdown>
            </header>

            <div class="ta-gear-cat-body">
              <div v-if="ctx.selectedTeamWEngineBuffs.length > 2" class="ta-soft-note" data-testid="team-wengine-overflow-note">
                已选 {{ ctx.selectedTeamWEngineBuffs.length }} 把队友音擎（常规双队友至多 2 把）
              </div>

              <button
                v-if="!ctx.selectedTeamWEngineBuffs.length"
                type="button"
                class="ta-gear-empty-slot"
                data-testid="team-wengine-empty-slot"
                @click="ctx.setTeamGearDropdown('wengine', true)"
              >
                <Plus :size="15" aria-hidden="true" />
                <span>点击添加队友音擎</span>
              </button>

              <div v-else class="ta-gear-group" data-testid="team-selected-wengines">
                <article
                  v-for="buff in ctx.selectedTeamWEngineBuffs"
                  :key="buff.id"
                  class="buff-row ta-gear-card is-selected"
                  :data-buff-id="buff.id"
                  data-testid="team-selected-wengine-card"
                >
                  <div class="ta-gear-card-head">
                    <ImageAvatar :src="thumbnailForBuff(buff)" :name="stripTeamWEngineName(buff)" :size="24" />
                    <div class="ta-gear-card-title-wrap">
                      <strong class="ta-gear-card-name" :title="stripTeamWEngineName(buff)">{{ stripTeamWEngineName(buff) }}</strong>
                      <span v-if="buff.ownerSpecialty" class="ta-slot-spec">{{ specialtyLabel(buff.ownerSpecialty) }}</span>
                      <span v-if="teamGearRealCondition(buff)" class="ta-gear-cond-pill" :title="teamGearRealCondition(buff)">{{ teamGearRealCondition(buff) }}</span>
                    </div>
                    <NSelect
                      class="ta-refine-select"
                      size="tiny"
                      :aria-label="`${stripTeamWEngineName(buff)}精修`"
                      :data-testid="`team-wengine-refine-${buff.id}`"
                      :value="ctx.selectedTeamWEngineLevel(buff)"
                      :options="teamWEngineModificationOptions(buff)"
                      @update:value="ctx.setTeamWEngineModificationLevel(buff, $event)"
                    />
                    <button
                      v-if="buffSubtitle(buff)"
                      type="button"
                      class="ta-gear-lore-btn"
                      :class="{ 'is-open': ctx.isTeamGearLoreExpanded(buff.id) }"
                      data-testid="team-gear-lore-toggle"
                      :aria-expanded="ctx.isTeamGearLoreExpanded(buff.id)"
                      :aria-label="`${ctx.isTeamGearLoreExpanded(buff.id) ? '收起' : '查看'}${stripTeamWEngineName(buff)}原文`"
                      @click="ctx.toggleTeamGearLore(buff.id)"
                    >{{ ctx.isTeamGearLoreExpanded(buff.id) ? '收起 ▴' : '原文 ▾' }}</button>
                    <button
                      type="button"
                      class="ta-icon-btn"
                      :aria-label="`移除${stripTeamWEngineName(buff)}`"
                      @click="ctx.toggle(buff.id, false)"
                    >×</button>
                  </div>

                  <div class="ta-gear-card-body">
                    <div v-if="runtimeParameterDefinitions(buff).length" class="buff-runtime-parameters ta-gear-params">
                      <label v-for="definition in runtimeParameterDefinitions(buff)" :key="definition.id" class="buff-runtime-parameter">
                        <span>{{ runtimeParameterLabel(definition) }}</span>
                        <NRadioGroup :value="ctx.runtimeParameterValue(buff, definition)" size="small" :aria-label="runtimeParameterLabel(definition)">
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

                    <div v-if="ctx.teamEffectRowsFor(buff).length" class="buff-effect-lines ta-compact-effects">
                      <div
                        v-for="row in ctx.teamEffectRowsFor(buff)"
                        :key="row.id"
                        class="buff-effect-row"
                        :class="{ 'is-rule-inapplicable': row.applicability && !row.applicability.appliesToAgent }"
                      >
                        <span class="buff-effect-row-copy">
                          <span>{{ ctx.teamGearRuleText(buff, row) }}</span>
                          <span
                            v-if="row.applicability"
                            class="buff-rule-scope-tag"
                            :class="{
                              'is-mismatch': !row.applicability.appliesToAgent,
                              'is-state': row.applicability.kind === 'state',
                            }"
                            data-testid="buff-rule-scope-tag"
                          >{{ row.applicability.appliesToAgent ? row.applicability.scopeLabel : `${row.applicability.scopeLabel} · 当前角色不生效` }}</span>
                        </span>
                        <label v-if="row.coverage" class="rule-coverage-control ta-pct-coverage">
                          <span>覆盖率</span>
                          <NInputNumber
                            :value="ctx.teamCoveragePercent(row.rule, buff)"
                            :min="teamCoverageMinPercent(row.coverage)"
                            :max="teamCoverageMaxPercent(row.coverage)"
                            :step="teamCoverageStepPercent(row.coverage)"
                            size="small"
                            :aria-label="ctx.teamGearCoverageAriaLabel(buff, row)"
                            @update:value="ctx.setTeamRuleCoveragePercent(buff, row, $event)"
                          />
                          <span class="rule-coverage-unit">%</span>
                        </label>
                      </div>
                    </div>

                    <div v-if="hasRuntimeControls(buff)" class="runtime-grid ta-gear-runtime" data-layout-surface="buff-runtime">
                      <label v-for="group in runtimeSourceGroups(buff)" :key="group.key" class="runtime-metric ta-inline-runtime ui-field" data-layout-field>
                        <span>{{ group.label || '来源数值' }}</span>
                        <NInputNumber
                          :value="ctx.runtimeFor(buff).effects?.[group.ruleIds?.[0]]?.sourceValue ?? group.defaultValue ?? 0"
                          :min="Number.isFinite(group.min) ? group.min : undefined"
                          :max="Number.isFinite(group.max) ? group.max : undefined"
                          :step="Number.isFinite(group.step) ? group.step : undefined"
                          size="small"
                          :aria-label="`${stripTeamWEngineName(buff)}${group.label || '来源数值'}`"
                          @update:value="ctx.setSourceValue(buff, group, Number($event))"
                        />
                      </label>
                      <label v-for="group in runtimeStackGroups(buff)" :key="group.key" class="runtime-metric stack-metric ta-inline-runtime ui-field" data-layout-field>
                        <span>{{ teamGearStackLabel(buff, group) }}</span>
                        <NInputNumber
                          class="stack-input"
                          :value="ctx.runtimeFor(buff).effects?.[group.ruleIds?.[0]]?.stacks ?? group.defaultStacks ?? group.maxStacks ?? 1"
                          :min="0"
                          :max="group.maxStacks ?? 99"
                          :step="1"
                          :precision="0"
                          size="small"
                          :aria-label="`${stripTeamWEngineName(buff)}${teamGearStackLabel(buff, group)}`"
                          @update:value="ctx.setStacks(buff, group, Number($event))"
                        />
                        <span v-if="Number.isFinite(Number(group.maxStacks))" class="stack-max-unit">/ {{ group.maxStacks }}</span>
                      </label>
                    </div>

                    <div v-if="ctx.isTeamGearLoreExpanded(buff.id) && buffSubtitle(buff)" class="ta-gear-lore-box">
                      <p v-if="buffConditionText(buff) && buffConditionText(buff) !== buffSubtitle(buff).trim()" class="ta-gear-lore-cond">触发要求：{{ buffConditionText(buff) }}</p>
                      <p class="ta-gear-lore" data-testid="team-gear-lore">{{ buffSubtitle(buff) }}</p>
                    </div>
                  </div>
                </article>
              </div>
            </div>
          </div>

          <!-- 类别二：驱动盘四件套 -->
          <div
            :ref="ctx.setDisc4RegionRef"
            class="ta-gear-cat-region"
            :class="{
              'is-empty-cat': !ctx.selectedTeamDriveDiscBuffs.length,
              'is-cue-highlight': ctx.teamGearEmptyCue.disc4,
            }"
            data-testid="team-disc4-section"
          >
            <header class="ta-gear-cat-head" data-testid="team-disc4-header">
              <div class="ta-gear-cat-title">
                <Disc3 :size="15" class="ta-gear-cat-icon" aria-hidden="true" />
                <strong>驱动盘四件套</strong>
                <span class="ta-cat-count" :class="{ 'is-nonzero': ctx.selectedTeamDriveDiscBuffs.length > 0 }" data-testid="team-disc4-count">{{ ctx.selectedTeamDriveDiscBuffs.length }}</span>
              </div>
              <TeamGearDropdown
                :open="ctx.teamActiveGearDropdown === 'disc4'"
                label="驱动盘四件套"
                compact-trigger
                :action-text="ctx.selectedTeamDriveDiscBuffs.length ? '选择四件套' : '+ 添加四件套'"
                :selected-items="ctx.selectedTeamDriveDiscChips"
                :teleport-to="ctx.teamOverlayPortalRef"
                trigger-testid="team-disc4-dropdown-trigger"
                panel-testid="team-disc4-dropdown-panel"
                :panel-min-width="340"
                :panel-max-width="440"
                @update:open="ctx.setTeamGearDropdown('disc4', $event)"
                @remove="ctx.toggle($event, false)"
              >
                <div class="ta-dd-disc-body" role="listbox" aria-label="选择驱动盘四件套" aria-multiselectable="true">
                  <div class="ta-disc-grid">
                    <button
                      v-for="buff in ctx.groupedBuffs.teammateDriveDisc ?? []"
                      :key="buff.id"
                      type="button"
                      role="option"
                      class="ta-disc-tile"
                      :class="{ 'is-selected': ctx.draft.has(buff.id) }"
                      :aria-selected="ctx.draft.has(buff.id)"
                      :aria-pressed="ctx.draft.has(buff.id)"
                      :data-buff-id="buff.id"
                      :data-testid="`team-disc-tile-${buff.setId || buff.id}`"
                      @click="ctx.toggle(buff.id, !ctx.draft.has(buff.id))"
                    >
                      <ImageAvatar :src="thumbnailForBuff(buff)" :name="buffDisplayName(buff)" :size="30" round bare />
                      <span class="ta-disc-tile-copy">
                        <span class="ta-disc-tile-name" :title="buffDisplayName(buff)">{{ buffDisplayName(buff) }}</span>
                        <span class="ta-disc-tile-stat" :title="ctx.summaryFor(buff)">{{ ctx.driveDiscTileShortStat(buff) }}</span>
                      </span>
                      <span class="ta-disc-tile-check" aria-hidden="true">✓</span>
                    </button>
                  </div>
                </div>
              </TeamGearDropdown>
            </header>

            <div class="ta-gear-cat-body">
              <div v-if="ctx.selectedTeamDriveDiscBuffs.length > 2" class="ta-soft-note" data-testid="team-disc4-overflow-note">
                已选 {{ ctx.selectedTeamDriveDiscBuffs.length }} 套团队四件套（常规双队友至多 2 套）
              </div>

              <button
                v-if="!ctx.selectedTeamDriveDiscBuffs.length"
                type="button"
                class="ta-gear-empty-slot"
                data-testid="team-disc4-empty-slot"
                @click="ctx.setTeamGearDropdown('disc4', true)"
              >
                <Plus :size="15" aria-hidden="true" />
                <span>点击添加驱动盘四件套</span>
              </button>

              <div v-else class="ta-gear-group" data-testid="team-disc4-params">
                <article
                  v-for="buff in ctx.selectedTeamDriveDiscBuffs"
                  :key="`param-${buff.id}`"
                  class="buff-row ta-gear-card is-selected"
                  :data-buff-id="buff.id"
                  data-testid="team-selected-disc4-card"
                >
                  <div class="ta-gear-card-head">
                    <ImageAvatar :src="thumbnailForBuff(buff)" :name="buffDisplayName(buff)" :size="24" round bare />
                    <div class="ta-gear-card-title-wrap">
                      <strong class="ta-gear-card-name" :title="buffDisplayName(buff)">{{ buffDisplayName(buff) }}</strong>
                      <span v-if="teamGearRealCondition(buff)" class="ta-gear-cond-pill" :title="teamGearRealCondition(buff)">{{ teamGearRealCondition(buff) }}</span>
                    </div>
                    <button
                      v-if="buffSubtitle(buff)"
                      type="button"
                      class="ta-gear-lore-btn"
                      :class="{ 'is-open': ctx.isTeamGearLoreExpanded(buff.id) }"
                      data-testid="team-gear-lore-toggle"
                      :aria-expanded="ctx.isTeamGearLoreExpanded(buff.id)"
                      :aria-label="`${ctx.isTeamGearLoreExpanded(buff.id) ? '收起' : '查看'}${buffDisplayName(buff)}原文`"
                      @click="ctx.toggleTeamGearLore(buff.id)"
                    >{{ ctx.isTeamGearLoreExpanded(buff.id) ? '收起 ▴' : '原文 ▾' }}</button>
                    <button
                      type="button"
                      class="ta-icon-btn"
                      :aria-label="`取消${buffDisplayName(buff)}`"
                      @click="ctx.toggle(buff.id, false)"
                    >×</button>
                  </div>

                  <div class="ta-gear-card-body">
                    <div v-if="runtimeParameterDefinitions(buff).length" class="buff-runtime-parameters ta-gear-params">
                      <label v-for="definition in runtimeParameterDefinitions(buff)" :key="definition.id" class="buff-runtime-parameter">
                        <span>{{ runtimeParameterLabel(definition) }}</span>
                        <NRadioGroup :value="ctx.runtimeParameterValue(buff, definition)" size="small" :aria-label="runtimeParameterLabel(definition)">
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

                    <div v-if="ctx.teamEffectRowsFor(buff).length" class="buff-effect-lines ta-compact-effects">
                      <div
                        v-for="row in ctx.teamEffectRowsFor(buff)"
                        :key="row.id"
                        class="buff-effect-row"
                        :class="{ 'is-rule-inapplicable': row.applicability && !row.applicability.appliesToAgent }"
                      >
                        <span class="buff-effect-row-copy">
                          <span>{{ ctx.teamGearRuleText(buff, row) }}</span>
                          <span
                            v-if="row.applicability"
                            class="buff-rule-scope-tag"
                            :class="{
                              'is-mismatch': !row.applicability.appliesToAgent,
                              'is-state': row.applicability.kind === 'state',
                            }"
                            data-testid="buff-rule-scope-tag"
                          >{{ row.applicability.appliesToAgent ? row.applicability.scopeLabel : `${row.applicability.scopeLabel} · 当前角色不生效` }}</span>
                        </span>
                        <label v-if="row.coverage" class="rule-coverage-control ta-pct-coverage">
                          <span>覆盖率</span>
                          <NInputNumber
                            :value="ctx.teamCoveragePercent(row.rule, buff)"
                            :min="teamCoverageMinPercent(row.coverage)"
                            :max="teamCoverageMaxPercent(row.coverage)"
                            :step="teamCoverageStepPercent(row.coverage)"
                            size="small"
                            :aria-label="ctx.teamGearCoverageAriaLabel(buff, row)"
                            @update:value="ctx.setTeamRuleCoveragePercent(buff, row, $event)"
                          />
                          <span class="rule-coverage-unit">%</span>
                        </label>
                      </div>
                    </div>

                    <div v-if="hasRuntimeControls(buff)" class="runtime-grid ta-gear-runtime" data-layout-surface="buff-runtime">
                      <label v-for="group in runtimeSourceGroups(buff)" :key="group.key" class="runtime-metric ta-inline-runtime ui-field" data-layout-field>
                        <span>{{ group.label || '来源数值' }}</span>
                        <NInputNumber
                          :value="ctx.runtimeFor(buff).effects?.[group.ruleIds?.[0]]?.sourceValue ?? group.defaultValue ?? 0"
                          :min="Number.isFinite(group.min) ? group.min : undefined"
                          :max="Number.isFinite(group.max) ? group.max : undefined"
                          :step="Number.isFinite(group.step) ? group.step : undefined"
                          size="small"
                          :aria-label="`${buffDisplayName(buff)}${group.label || '来源数值'}`"
                          @update:value="ctx.setSourceValue(buff, group, Number($event))"
                        />
                      </label>
                      <label v-for="group in runtimeStackGroups(buff)" :key="group.key" class="runtime-metric stack-metric ta-inline-runtime ui-field" data-layout-field>
                        <span>{{ teamGearStackLabel(buff, group) }}</span>
                        <NInputNumber
                          class="stack-input"
                          :value="ctx.runtimeFor(buff).effects?.[group.ruleIds?.[0]]?.stacks ?? group.defaultStacks ?? group.maxStacks ?? 1"
                          :min="0"
                          :max="group.maxStacks ?? 99"
                          :step="1"
                          :precision="0"
                          size="small"
                          :aria-label="`${buffDisplayName(buff)}${teamGearStackLabel(buff, group)}`"
                          @update:value="ctx.setStacks(buff, group, Number($event))"
                        />
                        <span v-if="Number.isFinite(Number(group.maxStacks))" class="stack-max-unit">/ {{ group.maxStacks }}</span>
                      </label>
                    </div>

                    <div v-if="ctx.isTeamGearLoreExpanded(buff.id) && buffSubtitle(buff)" class="ta-gear-lore-box">
                      <p class="ta-gear-lore" data-testid="team-gear-lore">{{ buffSubtitle(buff) }}</p>
                    </div>
                  </div>
                </article>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  </div>
</template>
