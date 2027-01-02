<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from "vue"
import { NButton, NCheckbox, NInput, NInputNumber, NRadioButton, NRadioGroup, NScrollbar, NSelect } from "naive-ui"
import { Disc3, Plus, Radio } from "lucide-vue-next"
import ImageAvatar from "@/components/ImageAvatar.vue"
import TeamGearDropdown from "@/components/TeamGearDropdown.vue"
import TeamMoreMenu from "@/components/TeamMoreMenu.vue"
import TeammateBuffCard from "@/components/TeammateBuffCard.vue"
import TeammateInlinePicker from "@/components/TeammateInlinePicker.vue"
import SkillTargetText from "./SkillTargetText.vue"
import { thumbnailForBuff } from "@/utils/assets"
import { hasImportedTeammateHistory } from "@/utils/enkaTeammates"
import { buffDisplayName, buffSubtitle, specialtyLabel } from "@/utils/format"
import {
  runtimeParameterDefinitions,
  runtimeSourceGroups,
  runtimeStackGroups,
} from "@core/shared-combat.js"
import type { BuffDraftSession } from "./useBuffDraftSession"
import { useTeamBuffPanel } from "./useTeamBuffPanel"
import {
  buffConditionText,
  buffSpecialty,
  hasRuntimeControls,
  modifierLinesFor,
  ruleCoverageMaxPercent,
  ruleCoverageMinPercent,
  ruleCoverageStepPercent,
  runtimeParameterLabel,
  stripTeamWEngineName,
  teamGearRealCondition,
  teamGearStackLabel,
  teamWEngineModificationOptions,
  teammateCinemaOptions,
} from "./buffPickerHelpers"

const props = defineProps<{
  session: BuffDraftSession
}>()

const emit = defineEmits<{
  "update:hasActiveOverlay": [value: boolean]
}>()

const wengineRegionRef = ref<HTMLElement | null>(null)
const disc4RegionRef = ref<HTMLElement | null>(null)
const teamWEngineSearchRef = ref<any>(null)
const teamOverlayPortalRef = ref<HTMLElement | null>(null)

const team = useTeamBuffPanel(props.session, {
  wengineRegionRef,
  disc4RegionRef,
  teamWEngineSearchRef,
})

watch(team.hasActiveOverlay, value => {
  emit("update:hasActiveOverlay", value)
}, { immediate: true })

onBeforeUnmount(() => {
  emit("update:hasActiveOverlay", false)
})

defineExpose({
  hasActiveOverlay: team.hasActiveOverlay,
})
</script>

<template>
  <div
    :inert="session.saving.value || undefined"
    class="section-band buff-picker-layout is-team-master-layout calculation-modal-body ui-layout-scope"
    data-layout-surface="buff-picker"
  >
    <p v-if="session.saveError.value" class="buff-picker-error-notice" role="alert">{{ session.saveError.value }}</p>
    <p v-if="session.props.resetNotice" class="buff-picker-reset-notice" role="status" data-testid="buff-picker-reset-notice">{{ session.props.resetNotice }}</p>
    <p v-if="session.resyncNotice.value" class="buff-picker-resync-notice" role="status" data-testid="buff-picker-resync-notice">{{ session.resyncNotice.value }}</p>
    <p
      v-for="conflict in session.sharedMechanismConflicts.value.filter(item => !item.targetBuffId.startsWith('agent:'))"
      :key="conflict.key"
      class="buff-picker-conflict-notice"
      role="status"
      data-testid="shared-mechanism-conflict-notice"
    >{{ conflict.message }}</p>

    <div
      class="ta-shell"
      :class="{
        'is-picking': team.teamPickingSlot.value !== null,
        'is-mobile-gear': team.teamNavTarget.value === 'gear',
      }"
      data-testid="team-master-rail"
    >
      <!-- 槽位切换导航：窄屏显示队友一/队友二/全队装备；中屏仅位于左栏顶部；宽屏常态隐藏，仅在选人/换人时跨前两栏指明目标槽位 -->
      <div class="ta-top-roster" role="tablist" aria-label="队伍配置导航">
        <div
          v-for="item in team.teamRailSlots.value"
          :key="item.navKey"
          role="tab"
          tabindex="0"
          class="ta-slot-card"
          :class="{
            'is-empty': !item.slot,
            'is-active': (team.teamPickingSlot.value !== null ? team.teamPickingSlot.value === item.index : (team.teamActiveSlot.value === item.index && team.teamNavTarget.value !== 'gear')),
          }"
          :aria-selected="team.teamPickingSlot.value !== null ? team.teamPickingSlot.value === item.index : (team.teamActiveSlot.value === item.index && team.teamNavTarget.value !== 'gear')"
          :data-testid="`team-nav-slot-${item.index}`"
          @click="team.selectTeamNav(item.navKey)"
          @keydown.enter.prevent="team.selectTeamNav(item.navKey)"
          @keydown.space.prevent="team.selectTeamNav(item.navKey)"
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
              <template v-if="team.teamPickingSlot.value === item.index">
                {{ item.slot ? '正在更换队友' : '正在选择队友' }}
              </template>
              <template v-else>
                {{ item.slot ? `${item.slot.cinemaLevel}影 · ${item.selectedCount}项增益` : '点击选择队友' }}
              </template>
            </span>
          </span>
          <span v-if="item.slot && team.teamPickingSlot.value !== item.index" class="ta-nav-slot-actions">
            <NButton
              size="tiny"
              :data-testid="`team-nav-switch-${item.index}`"
              @click.stop="team.openTeamSlotPicker(item.index)"
            >切换</NButton>
            <button
              type="button"
              class="ta-icon-btn"
              :title="`清空${item.shortLabel}`"
              :aria-label="`清空${item.shortLabel}`"
              :data-testid="`team-nav-clear-${item.index}`"
              @click.stop="team.clearTeamSlot(item.index)"
            >×</button>
          </span>
        </div>

        <button
          type="button"
          role="tab"
          class="ta-mobile-gear-tab"
          :class="{ 'is-active': team.teamNavTarget.value === 'gear' }"
          :aria-selected="team.teamNavTarget.value === 'gear'"
          data-testid="team-nav-gear"
          @click="team.selectTeamNav('gear')"
        >
          <span class="ta-mobile-gear-icons">
            <template v-if="team.mobileGearPreviewIcons.value.length">
              <ImageAvatar
                v-for="icon in team.mobileGearPreviewIcons.value"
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
            <span class="ta-slot-meta" data-testid="team-nav-gear-counts">音擎 {{ team.selectedTeamWEngineBuffs.value.length }} · 四件套 {{ team.selectedTeamDriveDiscBuffs.value.length }}</span>
          </span>
        </button>
      </div>

      <!-- 选人/换人面板：宽屏临时合用前两栏（不影响第三栏装备区），中/窄屏替换左栏 -->
      <section
        v-if="team.teamPickingSlot.value !== null"
        class="ta-pane ta-pane--picker"
        :class="{ 'ta-pane--mobile-hidden': team.teamNavTarget.value === 'gear' }"
        data-testid="team-left-pane"
      >
        <TeammateInlinePicker
          :slot-index="team.pickingTeamSlotIndex.value"
          :options="team.teammateOptionsFor(team.pickingTeamSlotIndex.value)"
          :current-teammate-id="team.pickingTeamSlotEntry.value.slot?.teammateId ?? null"
          :current-teammate-name="team.pickingTeamSlotEntry.value.name"
          :has-import-history="hasImportedTeammateHistory(session.props.teammateSources)"
          :can-cancel="team.activeTeammateCount.value > 0"
          @select="team.pickTeammateFromInline"
          @cancel="team.cancelTeamSlotPicker"
        />
      </section>

      <!-- 队友一、队友二独立编辑列：宽屏两列同时展示，中/窄屏展示当前激活槽位 -->
      <template v-else>
        <section
          v-for="slotEntry in team.teamRailSlots.value"
          :key="`pane-${slotEntry.navKey}`"
          class="ta-pane ta-pane--slot"
          :class="[
            `ta-pane--slot-${slotEntry.index}`,
            {
              'is-active-slot': team.teamActiveSlot.value === slotEntry.index,
              'ta-pane--mobile-hidden': team.teamNavTarget.value === 'gear' || team.teamActiveSlot.value !== slotEntry.index,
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
                    @click="team.openTeamSlotPicker(slotEntry.index)"
                  >切换</NButton>
                  <button
                    type="button"
                    class="ta-icon-btn"
                    :title="`清空${slotEntry.shortLabel}`"
                    :aria-label="`清空${slotEntry.shortLabel}`"
                    :data-testid="`team-clear-slot-${slotEntry.index}`"
                    @click="team.clearTeamSlot(slotEntry.index)"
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
                    @update:value="team.setTeammateCinema(slotEntry.index, $event)"
                  />
                </label>
                <TeamMoreMenu
                  v-if="team.showTeamSlotMoreMenu(slotEntry.index)"
                  :open="team.teamMoreOpenSlot.value === slotEntry.index"
                  :teleport-to="teamOverlayPortalRef"
                  :trigger-testid="`team-more-trigger-${slotEntry.index}`"
                  panel-testid="team-more-menu"
                  :has-alert="team.teamSlotIssues(slotEntry.index).some(issue => issue.code === 'invalid_loadout')"
                  @update:open="team.setTeamSlotMoreOpen(slotEntry.index, $event)"
                >
                  <label v-if="team.showTeamSlotLoadout(slotEntry.index)" class="ta-more-field ui-field" data-layout-field>
                    <span class="ta-more-label">{{ slotEntry.name }} · 驱动盘方案</span>
                    <NSelect
                      class="ta-loadout-select"
                      :to="false"
                      :class="{ 'is-warn': team.teamSlotIssues(slotEntry.index).some(issue => issue.code === 'invalid_loadout') }"
                      size="small"
                      :value="slotEntry.slot.loadoutId ?? null"
                      :options="team.teamSlotLoadoutOptions(slotEntry.index)"
                      clearable
                      placeholder="使用导入配装"
                      :data-testid="`teammate-loadout-${slotEntry.index}`"
                      :aria-label="`${slotEntry.label}驱动盘方案`"
                      @update:value="team.setTeammateLoadout(slotEntry.index, $event)"
                    />
                  </label>
                  <div v-if="hasImportedTeammateHistory(session.props.teammateSources)" class="ta-more-resync">
                    <NButton
                      size="small"
                      block
                      :disabled="!team.canResyncTeammates.value"
                      data-testid="team-resync-import"
                      @click="team.resyncTeammatesFromImport"
                    >重置为导入配置</NButton>
                    <p class="ta-more-hint">{{ team.resyncTeammateTooltip.value }}</p>
                  </div>
                </TeamMoreMenu>
              </div>
            </header>

            <div
              v-for="(issue, issueIdx) in team.teamSlotIssues(slotEntry.index)"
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
                @click="team.setTeammateLoadout(slotEntry.index, null)"
              >切回导入配装</NButton>
            </div>

            <div class="buff-section teammate-buff-column teammate-buff-column--master">
              <NScrollbar class="buff-list-scrollbar">
                <div class="section-band buff-list ta-pane-list">
                  <template v-if="team.teamSlotBuffGroups(slotEntry.index).regular.length">
                    <div class="ta-group-head">
                      <span class="ta-group-label">常规增益</span>
                    </div>
                    <TeammateBuffCard
                      v-for="buff in team.teamSlotBuffGroups(slotEntry.index).regular"
                      :key="buff.id"
                      :buff="buff"
                      :selected="session.draft.value.has(buff.id)"
                      :runtime="session.runtimeFor(buff)"
                      :effect-rows="team.teamEffectRowsFor(buff)"
                      :modifier-lines="modifierLinesFor(buff)"
                      :applicability="team.teamBuffApplicabilityFor(buff)"
                      :coverage-follow="session.followCoverageStatusFor(buff)"
                      :direct-lore="true"
                      :hide-source-label="true"
                      :coverage-percent="true"
                      @toggle="session.toggle(buff.id, $event)"
                      @coverage="(rule, value) => session.setRuleCoverage(buff, rule, value)"
                      @source-value="(group, value) => session.setSourceValue(buff, group, value)"
                      @stacks="(group, value) => session.setStacks(buff, group, value)"
                      @parameter="(definition, value) => session.setRuntimeParameterValue(buff, definition, value)"
                      @enable-follow-target="session.toggle($event, true)"
                    />
                  </template>

                  <template v-if="team.teamSlotBuffGroups(slotEntry.index).cinema.length">
                    <div class="ta-group-head">
                      <span class="ta-group-label">影画增益</span>
                    </div>
                    <TeammateBuffCard
                      v-for="buff in team.teamSlotBuffGroups(slotEntry.index).cinema"
                      :key="buff.id"
                      :buff="buff"
                      :selected="session.draft.value.has(buff.id)"
                      :runtime="session.runtimeFor(buff)"
                      :effect-rows="team.teamEffectRowsFor(buff)"
                      :modifier-lines="modifierLinesFor(buff)"
                      :applicability="team.teamBuffApplicabilityFor(buff)"
                      :coverage-follow="session.followCoverageStatusFor(buff)"
                      :direct-lore="true"
                      :hide-source-label="true"
                      :coverage-percent="true"
                      @toggle="session.toggle(buff.id, $event)"
                      @coverage="(rule, value) => session.setRuleCoverage(buff, rule, value)"
                      @source-value="(group, value) => session.setSourceValue(buff, group, value)"
                      @stacks="(group, value) => session.setStacks(buff, group, value)"
                      @parameter="(definition, value) => session.setRuntimeParameterValue(buff, definition, value)"
                      @enable-follow-target="session.toggle($event, true)"
                    />
                  </template>

                  <div v-if="!team.teamSlotBuffGroups(slotEntry.index).all.length" class="empty-state compact">暂无可用的队友增益</div>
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
                @click="team.openTeamSlotPicker(slotEntry.index)"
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
        :class="{ 'ta-pane--mobile-hidden': team.teamNavTarget.value !== 'gear' }"
        data-testid="team-right-pane"
      >
        <!-- 移动端常驻双类别直达条 -->
        <div class="ta-mobile-gear-shortcuts" data-testid="team-mobile-gear-shortcuts">
          <button
            type="button"
            class="ta-mobile-cat-jump"
            data-testid="team-mobile-jump-wengine"
            @click="team.jumpOrOpenMobileGear('wengine')"
          >
            <Radio :size="14" aria-hidden="true" />
            <span>队友音擎</span>
            <span class="ta-cat-count">{{ team.selectedTeamWEngineBuffs.value.length }}</span>
          </button>
          <button
            type="button"
            class="ta-mobile-cat-jump"
            data-testid="team-mobile-jump-disc4"
            @click="team.jumpOrOpenMobileGear('disc4')"
          >
            <Disc3 :size="14" aria-hidden="true" />
            <span>驱动盘四件套</span>
            <span class="ta-cat-count">{{ team.selectedTeamDriveDiscBuffs.value.length }}</span>
          </button>
        </div>

        <!-- 冲突 / 自动去重说明（仅存在时就地显示） -->
        <div v-if="team.teamSyncSummary.value.autoNotes.length" class="ta-sync-strip ta-sync-strip--top" data-testid="team-sync-notes">
          <button
            type="button"
            class="ta-sync-toggle"
            :aria-expanded="team.teamSyncNotesOpen.value"
            @click="team.teamSyncNotesOpen.value = !team.teamSyncNotesOpen.value"
          >
            <span>ⓘ {{ team.teamSyncSummary.value.autoNotes.length }} 条装备同步说明</span>
            <span>{{ team.teamSyncNotesOpen.value ? '▴' : '▾' }}</span>
          </button>
          <ul v-if="team.teamSyncNotesOpen.value" class="ta-sync-list">
            <li v-for="(note, idx) in team.teamSyncSummary.value.autoNotes" :key="idx">{{ note }}</li>
          </ul>
        </div>

        <div
          class="ta-gear-regions"
          :class="{ 'has-both-cats': team.selectedTeamWEngineBuffs.value.length > 0 && team.selectedTeamDriveDiscBuffs.value.length > 0 }"
          data-testid="team-selected-gear-list"
        >
          <!-- 类别一：队友音擎 -->
          <div
            ref="wengineRegionRef"
            class="ta-gear-cat-region"
            :class="{
              'is-empty-cat': !team.selectedTeamWEngineBuffs.value.length,
              'is-cue-highlight': team.teamGearEmptyCue.value.wengine,
            }"
            data-testid="team-wengine-section"
          >
            <header class="ta-gear-cat-head" data-testid="team-wengine-header">
              <div class="ta-gear-cat-title">
                <Radio :size="15" class="ta-gear-cat-icon" aria-hidden="true" />
                <strong>队友音擎</strong>
                <span class="ta-cat-count" :class="{ 'is-nonzero': team.selectedTeamWEngineBuffs.value.length > 0 }" data-testid="team-wengine-count">{{ team.selectedTeamWEngineBuffs.value.length }}</span>
              </div>
              <TeamGearDropdown
                :open="team.teamActiveGearDropdown.value === 'wengine'"
                label="队友音擎"
                compact-trigger
                :action-text="team.selectedTeamWEngineBuffs.value.length ? '选择音擎' : '+ 添加音擎'"
                :selected-items="team.selectedTeamWEngineChips.value"
                :teleport-to="teamOverlayPortalRef"
                trigger-testid="team-wengine-dropdown-trigger"
                panel-testid="team-wengine-dropdown-panel"
                :panel-min-width="360"
                :panel-max-width="460"
                @update:open="team.setTeamGearDropdown('wengine', $event)"
                @remove="session.toggle($event, false)"
              >
                <div class="ta-dd-toolbar">
                  <NInput
                    ref="teamWEngineSearchRef"
                    v-model:value="team.teamWEngineQuery.value"
                    size="small"
                    clearable
                    placeholder="搜索音擎名称或增益效果"
                    data-testid="team-wengine-search"
                  />
                  <div v-if="team.teamWEngineSpecialtyChips.value.length > 1" class="ta-chip-row" role="group" aria-label="按音擎特性筛选">
                    <button
                      v-if="team.currentTeamSpecialties.value.length"
                      type="button"
                      class="ta-chip"
                      :class="{ 'is-active': team.teamWEngineSpecialty.value === 'recommended' }"
                      :aria-pressed="team.teamWEngineSpecialty.value === 'recommended'"
                      @click="team.teamWEngineSpecialty.value = 'recommended'"
                    >推荐优先</button>
                    <button
                      type="button"
                      class="ta-chip"
                      :class="{ 'is-active': team.teamWEngineSpecialty.value === 'all' }"
                      :aria-pressed="team.teamWEngineSpecialty.value === 'all'"
                      @click="team.teamWEngineSpecialty.value = 'all'"
                    >全部</button>
                    <button
                      v-for="option in team.teamWEngineSpecialtyChips.value"
                      :key="option.value"
                      type="button"
                      class="ta-chip"
                      :class="{ 'is-active': team.teamWEngineSpecialty.value === option.value }"
                      :aria-pressed="team.teamWEngineSpecialty.value === option.value"
                      @click="team.teamWEngineSpecialty.value = option.value"
                    >{{ option.label }}</button>
                  </div>
                </div>
                <div class="ta-dd-scroll" role="listbox" aria-label="选择队友音擎" aria-multiselectable="true">
                  <div
                    v-for="buff in team.filteredTeamWEnginePickerBuffs.value"
                    :key="buff.id"
                    class="ta-we-option"
                    :class="{ 'is-selected': session.draft.value.has(buff.id) }"
                    :data-buff-id="buff.id"
                    :data-testid="`team-wengine-option-${buff.id}`"
                    role="option"
                    :aria-selected="session.draft.value.has(buff.id)"
                  >
                    <NCheckbox
                      class="buff-check"
                      :aria-label="stripTeamWEngineName(buff)"
                      :checked="session.draft.value.has(buff.id)"
                      @update:checked="session.toggle(buff.id, Boolean($event))"
                    />
                    <button
                      type="button"
                      class="ta-we-picker-btn"
                      :aria-pressed="session.draft.value.has(buff.id)"
                      @click="session.toggle(buff.id, !session.draft.value.has(buff.id))"
                    >
                      <ImageAvatar :src="thumbnailForBuff(buff)" :name="stripTeamWEngineName(buff)" :size="28" />
                      <span class="ta-wengine-copy">
                        <span class="ta-wengine-name-line">
                          <strong class="ta-wengine-name" :title="stripTeamWEngineName(buff)">{{ stripTeamWEngineName(buff) }}</strong>
                          <span v-if="buff.ownerSpecialty" class="v3-pill">{{ specialtyLabel(buff.ownerSpecialty) }}</span>
                          <span v-if="team.currentTeamSpecialties.value.includes(buffSpecialty(buff))" class="v3-pill v3-pill--accent">适配</span>
                        </span>
                        <small class="ta-wengine-eff" :title="`${team.summaryFor(buff)}\n${buffSubtitle(buff)}`">{{ team.summaryFor(buff) }}</small>
                      </span>
                    </button>
                  </div>
                  <div v-if="!team.filteredTeamWEnginePickerBuffs.value.length" class="empty-state compact">暂无匹配的队友音擎</div>
                </div>
              </TeamGearDropdown>
            </header>

            <div class="ta-gear-cat-body">
              <div v-if="team.selectedTeamWEngineBuffs.value.length > 2" class="ta-soft-note" data-testid="team-wengine-overflow-note">
                已选 {{ team.selectedTeamWEngineBuffs.value.length }} 把队友音擎（常规双队友至多 2 把）
              </div>

              <button
                v-if="!team.selectedTeamWEngineBuffs.value.length"
                type="button"
                class="ta-gear-empty-slot"
                data-testid="team-wengine-empty-slot"
                @click="team.setTeamGearDropdown('wengine', true)"
              >
                <Plus :size="15" aria-hidden="true" />
                <span>点击添加队友音擎</span>
              </button>

              <div v-else class="ta-gear-group" data-testid="team-selected-wengines">
                <article
                  v-for="buff in team.selectedTeamWEngineBuffs.value"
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
                      :value="team.selectedTeamWEngineLevel(buff)"
                      :options="teamWEngineModificationOptions(buff)"
                      @update:value="team.setTeamWEngineModificationLevel(buff, $event)"
                    />
                    <button
                      v-if="buffSubtitle(buff)"
                      type="button"
                      class="ta-gear-lore-btn"
                      :class="{ 'is-open': team.isTeamGearLoreExpanded(buff.id) }"
                      data-testid="team-gear-lore-toggle"
                      :aria-expanded="team.isTeamGearLoreExpanded(buff.id)"
                      :aria-label="`${team.isTeamGearLoreExpanded(buff.id) ? '收起' : '查看'}${stripTeamWEngineName(buff)}原文`"
                      @click="team.toggleTeamGearLore(buff.id)"
                    >{{ team.isTeamGearLoreExpanded(buff.id) ? '收起 ▴' : '原文 ▾' }}</button>
                    <button
                      type="button"
                      class="ta-icon-btn"
                      :aria-label="`移除${stripTeamWEngineName(buff)}`"
                      @click="session.toggle(buff.id, false)"
                    >×</button>
                  </div>

                  <div class="ta-gear-card-body">
                    <div v-if="runtimeParameterDefinitions(buff).length" class="buff-runtime-parameters ta-gear-params">
                      <label v-for="definition in runtimeParameterDefinitions(buff)" :key="definition.id" class="buff-runtime-parameter">
                        <span>{{ runtimeParameterLabel(definition) }}</span>
                        <NRadioGroup :value="session.runtimeParameterValue(buff, definition)" size="small" :aria-label="runtimeParameterLabel(definition)">
                          <NRadioButton
                            v-for="value in definition.values ?? []"
                            :key="String(value)"
                            :value="value"
                            :label="String(value)"
                            @click="session.setRuntimeParameterValue(buff, definition, value)"
                          />
                        </NRadioGroup>
                      </label>
                    </div>

                    <div v-if="team.teamEffectRowsFor(buff).length" class="buff-effect-lines ta-compact-effects">
                      <div
                        v-for="row in team.teamEffectRowsFor(buff)"
                        :key="row.id"
                        class="buff-effect-row"
                        :class="{ 'is-rule-inapplicable': row.applicability && !row.applicability.appliesToAgent }"
                      >
                        <span class="buff-effect-row-copy">
                          <SkillTargetText :text="team.teamGearRuleText(buff, row)" />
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
                            :value="session.ruleCoveragePercent(row.rule, buff)"
                            :min="ruleCoverageMinPercent(row.coverage)"
                            :max="ruleCoverageMaxPercent(row.coverage)"
                            :step="ruleCoverageStepPercent(row.coverage)"
                            size="small"
                            :aria-label="team.teamGearCoverageAriaLabel(buff, row)"
                            @update:value="session.setRuleCoveragePercent(buff, row, $event)"
                          />
                          <span class="rule-coverage-unit">%</span>
                        </label>
                      </div>
                    </div>

                    <div v-if="hasRuntimeControls(buff)" class="runtime-grid ta-gear-runtime" data-layout-surface="buff-runtime">
                      <label v-for="group in runtimeSourceGroups(buff)" :key="group.key" class="runtime-metric ta-inline-runtime ui-field" data-layout-field>
                        <span>{{ group.label || '来源数值' }}</span>
                        <NInputNumber
                          :value="session.runtimeFor(buff).effects?.[group.ruleIds?.[0]]?.sourceValue ?? group.defaultValue ?? 0"
                          :min="Number.isFinite(group.min) ? group.min : undefined"
                          :max="Number.isFinite(group.max) ? group.max : undefined"
                          :step="Number.isFinite(group.step) ? group.step : undefined"
                          size="small"
                          :aria-label="`${stripTeamWEngineName(buff)}${group.label || '来源数值'}`"
                          @update:value="session.setSourceValue(buff, group, Number($event))"
                        />
                      </label>
                      <label v-for="group in runtimeStackGroups(buff)" :key="group.key" class="runtime-metric stack-metric ta-inline-runtime ui-field" data-layout-field>
                        <span>{{ teamGearStackLabel(buff, group) }}</span>
                        <NInputNumber
                          class="stack-input"
                          :value="session.runtimeFor(buff).effects?.[group.ruleIds?.[0]]?.stacks ?? group.defaultStacks ?? group.maxStacks ?? 1"
                          :min="0"
                          :max="group.maxStacks ?? 99"
                          :step="1"
                          :precision="0"
                          size="small"
                          :aria-label="`${stripTeamWEngineName(buff)}${teamGearStackLabel(buff, group)}`"
                          @update:value="session.setStacks(buff, group, Number($event))"
                        />
                        <span v-if="Number.isFinite(Number(group.maxStacks))" class="stack-max-unit">/ {{ group.maxStacks }}</span>
                      </label>
                    </div>

                    <div v-if="team.isTeamGearLoreExpanded(buff.id) && buffSubtitle(buff)" class="ta-gear-lore-box">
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
            ref="disc4RegionRef"
            class="ta-gear-cat-region"
            :class="{
              'is-empty-cat': !team.selectedTeamDriveDiscBuffs.value.length,
              'is-cue-highlight': team.teamGearEmptyCue.value.disc4,
            }"
            data-testid="team-disc4-section"
          >
            <header class="ta-gear-cat-head" data-testid="team-disc4-header">
              <div class="ta-gear-cat-title">
                <Disc3 :size="15" class="ta-gear-cat-icon" aria-hidden="true" />
                <strong>驱动盘四件套</strong>
                <span class="ta-cat-count" :class="{ 'is-nonzero': team.selectedTeamDriveDiscBuffs.value.length > 0 }" data-testid="team-disc4-count">{{ team.selectedTeamDriveDiscBuffs.value.length }}</span>
              </div>
              <TeamGearDropdown
                :open="team.teamActiveGearDropdown.value === 'disc4'"
                label="驱动盘四件套"
                compact-trigger
                :action-text="team.selectedTeamDriveDiscBuffs.value.length ? '选择四件套' : '+ 添加四件套'"
                :selected-items="team.selectedTeamDriveDiscChips.value"
                :teleport-to="teamOverlayPortalRef"
                trigger-testid="team-disc4-dropdown-trigger"
                panel-testid="team-disc4-dropdown-panel"
                :panel-min-width="340"
                :panel-max-width="440"
                @update:open="team.setTeamGearDropdown('disc4', $event)"
                @remove="session.toggle($event, false)"
              >
                <div class="ta-dd-disc-body" role="listbox" aria-label="选择驱动盘四件套" aria-multiselectable="true">
                  <div class="ta-disc-grid">
                    <button
                      v-for="buff in session.groupedBuffs.value.teammateDriveDisc ?? []"
                      :key="buff.id"
                      type="button"
                      role="option"
                      class="ta-disc-tile"
                      :class="{ 'is-selected': session.draft.value.has(buff.id) }"
                      :aria-selected="session.draft.value.has(buff.id)"
                      :aria-pressed="session.draft.value.has(buff.id)"
                      :data-buff-id="buff.id"
                      :data-testid="`team-disc-tile-${buff.setId || buff.id}`"
                      @click="session.toggle(buff.id, !session.draft.value.has(buff.id))"
                    >
                      <ImageAvatar :src="thumbnailForBuff(buff)" :name="buffDisplayName(buff)" :size="30" round bare />
                      <span class="ta-disc-tile-copy">
                        <span class="ta-disc-tile-name" :title="buffDisplayName(buff)">{{ buffDisplayName(buff) }}</span>
                        <span class="ta-disc-tile-stat" :title="team.summaryFor(buff)">{{ team.driveDiscTileShortStat(buff) }}</span>
                      </span>
                      <span class="ta-disc-tile-check" aria-hidden="true">✓</span>
                    </button>
                  </div>
                </div>
              </TeamGearDropdown>
            </header>

            <div class="ta-gear-cat-body">
              <div v-if="team.selectedTeamDriveDiscBuffs.value.length > 2" class="ta-soft-note" data-testid="team-disc4-overflow-note">
                已选 {{ team.selectedTeamDriveDiscBuffs.value.length }} 套团队四件套（常规双队友至多 2 套）
              </div>

              <button
                v-if="!team.selectedTeamDriveDiscBuffs.value.length"
                type="button"
                class="ta-gear-empty-slot"
                data-testid="team-disc4-empty-slot"
                @click="team.setTeamGearDropdown('disc4', true)"
              >
                <Plus :size="15" aria-hidden="true" />
                <span>点击添加驱动盘四件套</span>
              </button>

              <div v-else class="ta-gear-group" data-testid="team-disc4-params">
                <article
                  v-for="buff in team.selectedTeamDriveDiscBuffs.value"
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
                      :class="{ 'is-open': team.isTeamGearLoreExpanded(buff.id) }"
                      data-testid="team-gear-lore-toggle"
                      :aria-expanded="team.isTeamGearLoreExpanded(buff.id)"
                      :aria-label="`${team.isTeamGearLoreExpanded(buff.id) ? '收起' : '查看'}${buffDisplayName(buff)}原文`"
                      @click="team.toggleTeamGearLore(buff.id)"
                    >{{ team.isTeamGearLoreExpanded(buff.id) ? '收起 ▴' : '原文 ▾' }}</button>
                    <button
                      type="button"
                      class="ta-icon-btn"
                      :aria-label="`取消${buffDisplayName(buff)}`"
                      @click="session.toggle(buff.id, false)"
                    >×</button>
                  </div>

                  <div class="ta-gear-card-body">
                    <div v-if="runtimeParameterDefinitions(buff).length" class="buff-runtime-parameters ta-gear-params">
                      <label v-for="definition in runtimeParameterDefinitions(buff)" :key="definition.id" class="buff-runtime-parameter">
                        <span>{{ runtimeParameterLabel(definition) }}</span>
                        <NRadioGroup :value="session.runtimeParameterValue(buff, definition)" size="small" :aria-label="runtimeParameterLabel(definition)">
                          <NRadioButton
                            v-for="value in definition.values ?? []"
                            :key="String(value)"
                            :value="value"
                            :label="String(value)"
                            @click="session.setRuntimeParameterValue(buff, definition, value)"
                          />
                        </NRadioGroup>
                      </label>
                    </div>

                    <div v-if="team.teamEffectRowsFor(buff).length" class="buff-effect-lines ta-compact-effects">
                      <div
                        v-for="row in team.teamEffectRowsFor(buff)"
                        :key="row.id"
                        class="buff-effect-row"
                        :class="{ 'is-rule-inapplicable': row.applicability && !row.applicability.appliesToAgent }"
                      >
                        <span class="buff-effect-row-copy">
                          <SkillTargetText :text="team.teamGearRuleText(buff, row)" />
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
                            :value="session.ruleCoveragePercent(row.rule, buff)"
                            :min="ruleCoverageMinPercent(row.coverage)"
                            :max="ruleCoverageMaxPercent(row.coverage)"
                            :step="ruleCoverageStepPercent(row.coverage)"
                            size="small"
                            :aria-label="team.teamGearCoverageAriaLabel(buff, row)"
                            @update:value="session.setRuleCoveragePercent(buff, row, $event)"
                          />
                          <span class="rule-coverage-unit">%</span>
                        </label>
                      </div>
                    </div>

                    <div v-if="hasRuntimeControls(buff)" class="runtime-grid ta-gear-runtime" data-layout-surface="buff-runtime">
                      <label v-for="group in runtimeSourceGroups(buff)" :key="group.key" class="runtime-metric ta-inline-runtime ui-field" data-layout-field>
                        <span>{{ group.label || '来源数值' }}</span>
                        <NInputNumber
                          :value="session.runtimeFor(buff).effects?.[group.ruleIds?.[0]]?.sourceValue ?? group.defaultValue ?? 0"
                          :min="Number.isFinite(group.min) ? group.min : undefined"
                          :max="Number.isFinite(group.max) ? group.max : undefined"
                          :step="Number.isFinite(group.step) ? group.step : undefined"
                          size="small"
                          :aria-label="`${buffDisplayName(buff)}${group.label || '来源数值'}`"
                          @update:value="session.setSourceValue(buff, group, Number($event))"
                        />
                      </label>
                      <label v-for="group in runtimeStackGroups(buff)" :key="group.key" class="runtime-metric stack-metric ta-inline-runtime ui-field" data-layout-field>
                        <span>{{ teamGearStackLabel(buff, group) }}</span>
                        <NInputNumber
                          class="stack-input"
                          :value="session.runtimeFor(buff).effects?.[group.ruleIds?.[0]]?.stacks ?? group.defaultStacks ?? group.maxStacks ?? 1"
                          :min="0"
                          :max="group.maxStacks ?? 99"
                          :step="1"
                          :precision="0"
                          size="small"
                          :aria-label="`${buffDisplayName(buff)}${teamGearStackLabel(buff, group)}`"
                          @update:value="session.setStacks(buff, group, Number($event))"
                        />
                        <span v-if="Number.isFinite(Number(group.maxStacks))" class="stack-max-unit">/ {{ group.maxStacks }}</span>
                      </label>
                    </div>

                    <div v-if="team.isTeamGearLoreExpanded(buff.id) && buffSubtitle(buff)" class="ta-gear-lore-box">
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

    <div ref="teamOverlayPortalRef" class="ta-overlay-portal" />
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

.buff-picker-layout > :not(.ta-shell) {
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

.buff-section {
  min-width: 0;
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

/* 队伍视角方案 A：宽屏 32/32/36 三列同屏（队友一 | 队友二 | 全队装备）；中屏方案 B（左内双槽切换 | 右独立装备）；窄屏三页签单层滚动 */
.ta-shell {
  display: flex;
  flex-direction: column;
  flex: 1 1 0;
  min-height: 0;
  min-width: 0;
  gap: 8px;
  overflow: hidden;
}

.ta-overlay-portal {
  flex: 0 0 0;
  width: 0;
  height: 0;
  overflow: visible;
}

.ta-top-roster {
  flex: 0 0 auto;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
  min-width: 0;
}

.ta-slot-card {
  position: relative;
  display: flex;
  align-items: center;
  gap: 7px;
  min-height: 48px;
  min-width: 0;
  padding: 5px 9px;
  border: 1px solid var(--app-radio-card-border);
  border-inline-start: 3px solid transparent;
  border-radius: 10px;
  background: var(--app-radio-card-bg);
  color: var(--app-text);
  box-shadow: var(--app-radio-card-shadow);
  cursor: pointer;
  transition: border-color 0.14s ease, background-color 0.14s ease, box-shadow 0.14s ease;
}

.ta-slot-card:hover {
  border-color: var(--app-radio-card-hover-border);
  background: var(--app-radio-card-hover-bg);
}

.ta-slot-card:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 1px;
}

.ta-slot-card.is-empty {
  border-style: dashed;
  border-inline-start-style: dashed;
  border-color: var(--app-radio-card-border);
  background: transparent;
  box-shadow: none;
}

.ta-slot-card.is-empty:hover {
  border-color: var(--app-radio-card-hover-border);
  background: var(--app-radio-card-hover-bg);
}

.ta-slot-card.is-active {
  border-style: solid;
  border-color: var(--app-blue);
  border-inline-start: 3px solid var(--app-blue);
  background: var(--app-radio-card-active-bg);
  box-shadow: var(--app-radio-card-active-shadow);
}

.ta-slot-num,
.ta-col-badge {
  flex: 0 0 auto;
  display: inline-grid;
  place-items: center;
  width: 19px;
  height: 19px;
  border: 1px solid var(--app-border);
  border-radius: 5px;
  background: var(--app-panel-sunken);
  color: var(--app-muted);
  font-size: 11px;
  font-weight: 800;
}

.ta-top-roster .ta-slot-num {
  display: none;
}

.ta-slot-card.is-active .ta-slot-num,
.ta-pane--slot .ta-col-badge {
  border-color: var(--app-blue);
  background: var(--app-blue);
  color: var(--app-accent-on);
}

.ta-col-head--empty .ta-col-badge {
  border-color: var(--app-border);
  background: var(--app-panel-sunken);
  color: var(--app-muted);
}

.ta-slot-avatar {
  flex: 0 0 auto;
}

.ta-slot-plus {
  flex: 0 0 auto;
  display: inline-grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border: 1.5px dashed var(--app-border-strong);
  border-radius: 50%;
  background: var(--app-panel-muted);
  color: var(--app-muted);
  font-size: 14px;
  font-weight: 700;
}

.ta-slot-copy {
  flex: 1 1 auto;
  min-width: 0;
  display: grid;
  gap: 1px;
}

.ta-slot-title-row {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}

.ta-slot-name {
  font-size: 12.5px;
  font-weight: 800;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ta-slot-spec {
  flex: 0 0 auto;
  padding: 1px 6px;
  border: 1px solid var(--app-border);
  border-radius: 999px;
  background: var(--app-panel-muted);
  color: var(--app-muted);
  font-size: 10.5px;
  font-weight: 700;
  white-space: nowrap;
}

.ta-slot-meta {
  font-size: 11px;
  color: var(--app-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ta-nav-slot-actions {
  display: none;
  align-items: center;
  gap: 4px;
  flex: 0 0 auto;
}

.ta-icon-btn {
  display: inline-grid;
  place-items: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 1px solid var(--app-border);
  border-radius: 6px;
  background: var(--app-panel);
  color: var(--app-muted);
  font: inherit;
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
  flex: 0 0 auto;
}

.ta-icon-btn:hover {
  border-color: var(--app-red-line);
  background: var(--app-red-soft);
  color: var(--app-red-strong);
}

.ta-mobile-gear-tab {
  grid-column: 1 / -1;
  display: flex;
  align-items: center;
  gap: 9px;
  min-height: 42px;
  min-width: 0;
  padding: 5px 10px;
  border: 1px solid var(--app-radio-card-border);
  border-inline-start: 3px solid transparent;
  border-radius: 10px;
  background: var(--app-radio-card-bg);
  color: var(--app-text);
  box-shadow: var(--app-radio-card-shadow);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.14s ease, background-color 0.14s ease, box-shadow 0.14s ease;
}

.ta-mobile-gear-tab:hover {
  border-color: var(--app-radio-card-hover-border);
  background: var(--app-radio-card-hover-bg);
}

.ta-mobile-gear-tab.is-active {
  border-color: var(--app-blue);
  border-inline-start-color: var(--app-blue);
  background: var(--app-radio-card-active-bg);
  box-shadow: var(--app-radio-card-active-shadow);
}

.ta-mobile-gear-icons {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
}

.ta-mobile-gear-icons :deep(.avatar + .avatar) {
  margin-left: -7px;
}

.ta-mobile-gear-placeholder {
  display: inline-grid;
  place-items: center;
  width: 24px;
  height: 24px;
  border: 1px dashed var(--app-border-strong);
  border-radius: 7px;
  background: var(--app-panel);
  color: var(--app-muted);
  font-size: 11px;
  font-weight: 800;
}

.ta-mobile-gear-copy {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.ta-pane {
  display: flex;
  flex-direction: column;
  flex: 1 1 0;
  min-height: 0;
  min-width: 0;
  border: 1px solid var(--app-border);
  border-radius: 10px;
  background: var(--app-panel-sunken);
  overflow: hidden;
}

.ta-pane--mobile-hidden {
  display: none;
}

/* 独立队友列头部（直接与其下方技能增益相连） */
.ta-col-head {
  flex: 0 0 auto;
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 9px 11px;
  border-bottom: 1px solid var(--app-border);
  background: var(--app-panel);
}

.ta-col-identity-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.ta-col-title-wrap {
  flex: 1 1 auto;
  min-width: 0;
  display: grid;
  gap: 1px;
}

.ta-col-name-row {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}

.ta-col-name {
  font-size: 13.5px;
  font-weight: 800;
  color: var(--app-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ta-col-sub {
  font-size: 11.5px;
  color: var(--app-muted);
}

.ta-col-head-actions {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.ta-col-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px 10px;
  min-width: 0;
}

.ta-empty-slot-body {
  flex: 1 1 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding: 12px;
}

.ta-empty-teammate-btn {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: 100%;
  min-height: 124px;
  padding: 18px 12px;
  border: 1.5px dashed var(--app-border-strong);
  border-radius: 10px;
  background: var(--app-panel);
  color: var(--app-text-secondary);
  font: inherit;
  font-size: 13px;
  cursor: pointer;
  transition: border-color 0.14s ease, background-color 0.14s ease, color 0.14s ease;
}

.ta-empty-teammate-btn:hover {
  border-color: var(--app-blue);
  background: var(--app-accent-surface);
  color: var(--app-blue-strong);
}

.ta-empty-teammate-btn:hover .ta-slot-plus {
  border-color: var(--app-blue);
  color: var(--app-blue-strong);
}

.ta-inline-field {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  font-size: 12px;
  font-weight: 700;
  color: var(--app-muted);
}

.ta-inline-label {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
}

.ta-cinema-select {
  width: 84px;
}

/* 弹层内部样式（保持扁平类选择器以兼容 Teleport 到 portal / body） */
.ta-more-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
}

.ta-more-label {
  font-size: 12px;
  font-weight: 700;
  color: var(--app-text-secondary);
}

.ta-loadout-select {
  width: 100%;
  min-width: 0;
}

.ta-loadout-select.is-warn :deep(.n-base-selection) {
  --n-border: 1px solid var(--app-amber-line);
}

.ta-more-resync {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding-top: 8px;
  border-top: 1px solid var(--app-border);
}

.ta-more-resync:first-child {
  padding-top: 0;
  border-top: 0;
}

.ta-more-hint {
  margin: 0;
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--app-muted);
}

.ta-inline-alert {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  margin: 8px 10px 0;
  padding: 6px 9px;
  border: 1px solid var(--app-amber-line);
  border-radius: 8px;
  background: var(--app-amber-soft);
  color: var(--app-amber-strong);
  font-size: 12px;
  font-weight: 650;
}

/* 第三栏：全队共享装备区（两类装备各有独立常驻标题、数量、添加入口与可点击空槽） */
.ta-pane--right {
  container: team-right-pane / inline-size;
  background: transparent;
  border: 0;
  gap: 8px;
}

.ta-mobile-gear-shortcuts {
  flex: 0 0 auto;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}

.ta-mobile-cat-jump {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 34px;
  min-width: 0;
  padding: 4px 8px;
  border: 1px solid var(--app-border-strong);
  border-radius: 8px;
  background: var(--app-panel);
  color: var(--app-text);
  font: inherit;
  font-size: 12px;
  font-weight: 750;
  cursor: pointer;
}

.ta-mobile-cat-jump:hover {
  border-color: var(--app-blue);
  background: var(--app-accent-surface);
}

.ta-sync-strip {
  flex: 0 0 auto;
  border: 1px solid var(--app-border-strong);
  border-radius: 8px;
  background: var(--app-panel);
  overflow: hidden;
}

.ta-sync-toggle {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  padding: 6px 9px;
  border: 0;
  background: transparent;
  color: var(--app-text-secondary);
  font: inherit;
  font-size: 11.5px;
  font-weight: 650;
  cursor: pointer;
}

.ta-sync-list {
  margin: 0;
  padding: 0 10px 8px 22px;
  font-size: 11.5px;
  color: var(--app-muted);
  line-height: 1.55;
}

/* 窄屏下当前装备面板单层滚动；>=740px 桌面下切换为两类装备区域各自独立滚动 */
.ta-gear-regions {
  flex: 1 1 0;
  min-height: 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
  overflow-y: auto;
  overscroll-behavior: contain;
}

.ta-gear-cat-region {
  flex: 0 0 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  border: 1px solid var(--app-border);
  border-radius: 10px;
  background: var(--app-panel-sunken);
  overflow: visible;
  transition: border-color 0.22s ease, box-shadow 0.22s ease;
}

.ta-gear-cat-region.is-cue-highlight {
  border-color: var(--app-blue);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--app-blue) 26%, transparent);
}

.ta-gear-cat-region.is-cue-highlight .ta-gear-empty-slot {
  border-color: var(--app-blue);
  background: var(--app-accent-surface);
  color: var(--app-blue-strong);
}

@keyframes ta-gear-cue-pulse {
  0%, 100% {
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--app-blue) 22%, transparent);
  }
  50% {
    box-shadow: 0 0 0 4px color-mix(in srgb, var(--app-blue) 36%, transparent);
  }
}

@media (prefers-reduced-motion: no-preference) {
  .ta-gear-cat-region.is-cue-highlight {
    animation: ta-gear-cue-pulse 1.05s ease-in-out 2;
  }
}

@media (prefers-reduced-motion: reduce) {
  .ta-gear-cat-region,
  .ta-gear-empty-slot {
    transition: none;
    animation: none;
  }
}

.ta-gear-cat-head {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 38px;
  padding: 5px 10px;
  border-bottom: 1px solid var(--app-border);
  border-radius: 9px 9px 0 0;
  background: var(--app-panel);
}

.ta-gear-cat-title {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  font-size: 13px;
  color: var(--app-text);
}

.ta-gear-cat-icon {
  flex: 0 0 auto;
  color: var(--app-muted);
}

.ta-cat-count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 19px;
  height: 18px;
  padding: 0 5px;
  border-radius: 999px;
  border: 1px solid var(--app-border);
  background: var(--app-panel-muted);
  color: var(--app-muted);
  font-size: 11px;
  font-weight: 750;
  line-height: 1;
}

.ta-cat-count.is-nonzero {
  border-color: var(--app-blue-line);
  background: var(--app-blue-soft);
  color: var(--app-blue-strong);
}

.ta-gear-cat-body {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 7px 9px;
  min-width: 0;
}

.ta-gear-empty-slot {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  width: 100%;
  min-height: 46px;
  padding: 8px 12px;
  border: 1.5px dashed var(--app-border-strong);
  border-radius: 8px;
  background: var(--app-panel);
  color: var(--app-muted);
  font: inherit;
  font-size: 12.5px;
  font-weight: 700;
  cursor: pointer;
  transition: border-color 0.14s ease, background-color 0.14s ease, color 0.14s ease;
}

.ta-gear-empty-slot:hover {
  border-color: var(--app-blue);
  background: var(--app-accent-surface);
  color: var(--app-blue-strong);
}

.ta-gear-empty-slot:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 1px;
}

.teammate-buff-column--master {
  container: teammate-column / inline-size;
  display: flex;
  flex-direction: column;
  flex: 1 1 0;
  min-height: 0;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
}

.ta-pane-list {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 9px 10px;
}

.ta-pane-list > * {
  flex-shrink: 0;
}

.ta-group-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 2px;
}

.ta-group-label {
  font-size: 11.5px;
  font-weight: 750;
  color: var(--app-muted);
  letter-spacing: 0.01em;
}

/* 装备下拉弹层内部样式（扁平类选择器以兼容 Teleport） */
.ta-dd-toolbar {
  flex: 0 0 auto;
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 9px 10px 8px;
  border-bottom: 1px solid var(--app-border);
  background: var(--app-panel);
}

.ta-dd-scroll {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 6px;
}

.ta-dd-disc-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 8px;
}

.ta-chip-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
}

.ta-chip {
  height: 23px;
  padding: 0 8px;
  border: 1px solid var(--app-border);
  border-radius: 999px;
  background: var(--app-panel-muted);
  color: var(--app-text-secondary);
  font: inherit;
  font-size: 11.5px;
  font-weight: 650;
  cursor: pointer;
}

.ta-chip:hover {
  border-color: var(--app-blue-line);
  color: var(--app-text);
}

.ta-chip.is-active {
  border-color: var(--app-blue);
  background: var(--app-blue);
  color: var(--app-accent-on);
}

.ta-we-option {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border: 1px solid transparent;
  border-radius: 8px;
  background: transparent;
  transition: background-color 0.12s ease, border-color 0.12s ease;
}

.ta-we-option:hover {
  background: var(--app-panel-muted);
}

.ta-we-option.is-selected {
  border-color: var(--app-blue);
  background: var(--app-accent-surface);
}

.buff-check {
  flex: 0 0 auto;
}

.buff-check :deep(.n-checkbox-box-wrapper) {
  width: 24px;
  height: 24px;
}

.buff-check :deep(.n-checkbox-box) {
  width: 19px;
  height: 19px;
  border: 2px solid var(--app-radio-card-radio-border);
  border-radius: 5px;
  background: transparent;
}

.buff-check :deep(.n-checkbox-box:hover) {
  border-color: var(--app-blue);
}

.buff-check.n-checkbox--checked :deep(.n-checkbox-box),
.buff-check.n-checkbox--indeterminate :deep(.n-checkbox-box) {
  border-color: var(--app-blue);
  background: var(--app-blue);
}

.buff-check.n-checkbox--checked :deep(.n-checkbox-icon),
.buff-check.n-checkbox--indeterminate :deep(.n-checkbox-icon) {
  color: var(--app-accent-on);
  opacity: 1;
}

.buff-check.n-checkbox--checked :deep(.check-icon path) {
  fill: var(--app-accent-on);
}

.ta-we-picker-btn {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.ta-wengine-copy {
  flex: 1 1 auto;
  min-width: 0;
  display: grid;
  gap: 1px;
}

.ta-wengine-name-line {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}

.ta-wengine-name {
  font-size: 12.5px;
  font-weight: 750;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ta-wengine-eff {
  font-size: 11.5px;
  color: var(--app-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ta-disc-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}

.ta-disc-tile {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 44px;
  min-width: 0;
  padding: 4px 7px;
  border: 1px solid var(--app-radio-card-border);
  border-radius: 8px;
  background: var(--app-radio-card-bg);
  color: var(--app-text);
  box-shadow: var(--app-radio-card-shadow);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.14s ease, background-color 0.14s ease, box-shadow 0.14s ease;
}

.ta-disc-tile:hover {
  border-color: var(--app-radio-card-hover-border);
  background: var(--app-radio-card-hover-bg);
}

.ta-disc-tile.is-selected {
  border-color: var(--app-blue);
  background: var(--app-radio-card-active-bg);
  box-shadow: var(--app-radio-card-active-shadow);
}

.ta-disc-tile-copy {
  flex: 1 1 auto;
  min-width: 0;
  display: grid;
  gap: 1px;
}

.ta-disc-tile-name {
  font-size: 12px;
  font-weight: 750;
  line-height: 1.2;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ta-disc-tile-stat {
  font-size: 10.5px;
  color: var(--app-muted);
  line-height: 1.15;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ta-disc-tile-check {
  flex: 0 0 auto;
  width: 16px;
  height: 16px;
  border: 2px solid var(--app-radio-card-radio-border);
  border-radius: 5px;
  background: transparent;
  display: inline-grid;
  place-items: center;
  font-size: 10px;
  font-weight: 900;
  color: transparent;
  transition: border-color 0.14s ease, background-color 0.14s ease, color 0.14s ease;
}

.ta-disc-tile:hover .ta-disc-tile-check {
  border-color: var(--app-radio-card-hover-border);
}

.ta-disc-tile.is-selected .ta-disc-tile-check {
  border-color: var(--app-blue);
  background: var(--app-blue);
  color: var(--app-accent-on);
}

/* 参数优先紧凑装备卡 */
.ta-soft-note {
  flex: 0 0 auto;
  padding: 4px 8px;
  border: 1px solid var(--app-amber-line);
  border-radius: 7px;
  background: var(--app-amber-soft);
  color: var(--app-amber-strong);
  font-size: 11.5px;
  font-weight: 650;
}

.ta-gear-group {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

.ta-gear-card {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 7px 10px;
  border: 1px solid color-mix(in srgb, var(--app-blue-line) 75%, var(--app-border));
  border-inline-start: 3px solid var(--app-blue);
  border-radius: 9px;
  background: var(--app-panel);
  min-width: 0;
}

.ta-gear-card-head {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.ta-gear-card-title-wrap {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 6px;
}

.ta-gear-card-name {
  font-size: 13px;
  font-weight: 800;
  color: var(--app-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ta-gear-cond-pill {
  max-width: 100%;
  padding: 1px 6px;
  border: 1px solid var(--app-border);
  border-radius: 5px;
  background: var(--app-panel-muted);
  color: var(--app-muted);
  font-size: 11px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ta-refine-select {
  flex: 0 0 70px;
  width: 70px;
}

.ta-gear-lore-btn {
  flex: 0 0 auto;
  height: 24px;
  padding: 0 7px;
  border: 1px solid var(--app-border);
  border-radius: 6px;
  background: var(--app-panel-muted);
  color: var(--app-muted);
  font: inherit;
  font-size: 11px;
  font-weight: 650;
  white-space: nowrap;
  cursor: pointer;
}

.ta-gear-lore-btn:hover,
.ta-gear-lore-btn.is-open {
  border-color: var(--app-blue-line);
  color: var(--app-text);
}

.ta-gear-card-body {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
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

.ta-gear-params {
  padding: 5px 8px;
}

.buff-effect-lines {
  display: grid;
  gap: 5px;
  color: var(--app-text);
  font-size: 14px;
  font-weight: 750;
  line-height: 1.5;
}

.buff-effect-lines span {
  min-width: 0;
  overflow-wrap: anywhere;
}

.ta-compact-effects {
  gap: 4px;
  font-size: 13px;
  font-weight: 700;
  line-height: 1.4;
}

.ta-compact-effects .buff-effect-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 4px 8px;
  padding-bottom: 0;
  border-bottom: 0;
}

.ta-compact-effects .buff-effect-row-copy {
  flex: 1 1 130px;
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 6px;
  min-width: 0;
}

.buff-effect-row.is-rule-inapplicable .buff-effect-row-copy > span:first-child {
  color: var(--app-muted);
  text-decoration: line-through;
  text-decoration-color: color-mix(in srgb, var(--app-muted) 65%, transparent);
}

.buff-rule-scope-tag {
  display: inline-flex;
  align-items: center;
  padding: 1px 6px;
  border: 1px solid var(--app-blue-line);
  border-radius: 999px;
  background: var(--app-blue-soft);
  color: var(--app-blue-strong);
  font-size: 11px;
  font-weight: 650;
  line-height: 1.45;
  white-space: nowrap;
}

.buff-rule-scope-tag.is-state {
  border-color: var(--app-border);
  background: var(--app-panel-muted);
  color: var(--app-text-secondary);
}

.buff-rule-scope-tag.is-mismatch {
  border-color: var(--app-amber-line);
  background: var(--app-amber-soft);
  color: var(--app-amber-strong);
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

.ta-pct-coverage {
  gap: 4px;
}

.ta-pct-coverage :deep(.n-input-number) {
  width: 86px;
  --n-height: 28px !important;
  --n-font-size: 13px !important;
}

.rule-coverage-unit,
.stack-max-unit {
  color: var(--app-muted);
  font-size: 12px;
  font-weight: 650;
  white-space: nowrap;
}

.ta-gear-runtime {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px 14px;
  min-width: 0;
}

.runtime-metric.ta-inline-runtime {
  display: inline-flex;
  flex-direction: row;
  align-items: center;
  flex-wrap: nowrap;
  gap: 6px;
  width: auto;
  min-width: 0;
  max-width: 100%;
  font-size: 12px;
  font-weight: 650;
  color: var(--app-muted);
}

.runtime-metric.ta-inline-runtime > span {
  white-space: nowrap;
  flex: 0 0 auto;
}

.runtime-metric.ta-inline-runtime :deep(.n-input-number) {
  width: 86px;
  flex: 0 0 86px;
  --n-height: 28px !important;
  --n-font-size: 13px !important;
}

.ta-gear-lore-box {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 6px 8px;
  border-radius: 7px;
  background: var(--app-panel-muted);
}

.ta-gear-lore-cond {
  margin: 0;
  font-size: 11.5px;
  font-weight: 650;
  color: var(--app-text-secondary);
}

.ta-gear-lore {
  margin: 0;
  font-size: 12px;
  line-height: 1.55;
  color: var(--app-text-secondary);
  overflow-wrap: anywhere;
}

/* 中等宽度（方案 B，740px–1119px 容器）：左栏内双队友切换 + 右栏全高独立全队装备 */
@container ui-layout (min-width: 740px) {
  .ta-shell {
    display: grid;
    grid-template-columns: minmax(0, 52fr) minmax(0, 48fr);
    grid-template-rows: auto minmax(0, 1fr);
    gap: 8px 12px;
  }

  .ta-top-roster {
    grid-column: 1;
    grid-row: 1;
    gap: 8px;
  }

  .ta-top-roster .ta-slot-num {
    display: inline-grid;
  }

  .ta-mobile-gear-tab,
  .ta-mobile-gear-shortcuts {
    display: none;
  }

  .ta-pane--picker,
  .ta-pane--slot.is-active-slot {
    display: flex;
    grid-column: 1;
    grid-row: 2;
  }

  .ta-pane--slot:not(.is-active-slot) {
    display: none;
  }

  .ta-pane--right {
    display: flex;
    grid-column: 2;
    grid-row: 1 / 3;
  }

  /* 桌面与中屏下两类装备区域按内容紧凑排布，两类同时非空时单类上限 58% 并各自内部单层滚动，展开原文不挤走另一类 */
  .ta-gear-regions {
    overflow: hidden;
  }

  .ta-gear-cat-region {
    flex: 0 1 auto;
    min-height: 128px;
    max-height: 100%;
    overflow: hidden;
  }

  .ta-gear-regions.has-both-cats > .ta-gear-cat-region {
    max-height: 58%;
  }

  .ta-gear-cat-region.is-empty-cat {
    flex: 0 0 auto;
    min-height: 0;
  }

  .ta-gear-cat-body {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
  }
}

/* 宽屏桌面（方案 A，>=1120px 容器，覆盖 1280×720 / 1366×768 / 1440+）：32/32/36 三列同屏直接对齐 */
@container ui-layout (min-width: 1120px) {
  .ta-shell:not(.is-picking) {
    grid-template-columns: minmax(0, 32fr) minmax(0, 32fr) minmax(0, 36fr);
    grid-template-rows: minmax(0, 1fr);
    gap: 12px;
  }

  .ta-shell:not(.is-picking) .ta-top-roster {
    display: none;
  }

  .ta-shell:not(.is-picking) .ta-pane--slot-0 {
    display: flex;
    grid-column: 1;
    grid-row: 1;
  }

  .ta-shell:not(.is-picking) .ta-pane--slot-1 {
    display: flex;
    grid-column: 2;
    grid-row: 1;
  }

  .ta-shell:not(.is-picking) .ta-pane--right {
    display: flex;
    grid-column: 3;
    grid-row: 1;
  }

  /* 选人/换人态：前两栏临时合用头像选择器并明确当前目标槽位，第三栏全队装备保持不动 */
  .ta-shell.is-picking {
    grid-template-columns: minmax(0, 32fr) minmax(0, 32fr) minmax(0, 36fr);
    grid-template-rows: auto minmax(0, 1fr);
    gap: 8px 12px;
  }

  .ta-shell.is-picking .ta-top-roster {
    display: grid;
    grid-column: 1 / 3;
    grid-row: 1;
  }

  .ta-shell.is-picking .ta-nav-slot-actions {
    display: inline-flex;
  }

  .ta-shell.is-picking .ta-pane--picker {
    display: flex;
    grid-column: 1 / 3;
    grid-row: 2;
  }

  .ta-shell.is-picking .ta-pane--right {
    display: flex;
    grid-column: 3;
    grid-row: 1 / 3;
  }
}
</style>
