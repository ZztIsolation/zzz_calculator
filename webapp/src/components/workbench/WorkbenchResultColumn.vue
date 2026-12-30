<script setup lang="ts">
import { formatDamageError, LUMINESCENCE_PARAM_INVALID_MESSAGE } from "@/utils/luminescenceParameters"
import { computed, ref } from "vue"
import { Columns2, Layers, ListFilter } from "lucide-vue-next"
import { damageElementForAgent } from "@core/shared-combat.js"
import DamageSummaryBar from "@/components/DamageSummaryBar.vue"
import DamageWhiteBox from "@/components/DamageWhiteBox.vue"
import PanelStatTable from "@/components/PanelStatTable.vue"
import { useCatalogStore } from "@/stores/catalog"
import type { PriorityPanelBadge } from "@/utils/optimizerObjectives"

export interface WorkbenchResultCalculationContext {
  result: any
  outOfCombat: any
  error?: string
  whiteBoxContextKey: string
}

/** 计算页右栏：独立分卡「总伤害 + 紧致面板」→ 独立分卡「伤害白盒」 */
const props = withDefaults(defineProps<{
  summaryContextKey: string
  compareReady?: boolean
  isLuminescenceScore: boolean
  luminescenceParametersValid?: boolean
  selectedAgent: any
  selectedSkillCatalog: any
  calculationContext: WorkbenchResultCalculationContext
  objectiveBadges?: Record<string, PriorityPanelBadge> | null
}>(), {
  luminescenceParametersValid: true,
  compareReady: true,
  objectiveBadges: null,
})

const emit = defineEmits<{
  openLuminescence: []
  compare: []
}>()

const catalogStore = useCatalogStore()
const focusImportantStats = ref(false)
const activeResult = computed(() => props.calculationContext.result)
const activeOutOfCombatPanel = computed(() => props.calculationContext.outOfCombat?.panel)
const activeInCombatPanel = computed(() => activeResult.value?.inCombat?.panel)
const activeDamage = computed(() => activeResult.value?.damage)
const activeWhiteBoxContextKey = computed(() => props.calculationContext.whiteBoxContextKey)
const hasImportantStats = computed(() =>
  Array.isArray(props.selectedAgent?.importantPanelStats) && props.selectedAgent.importantPanelStats.length > 0,
)
const activeDamageElement = computed(() => (
  props.selectedAgent ? damageElementForAgent(props.selectedAgent) : null
))
const calculationError = computed(() => props.luminescenceParametersValid
  ? props.calculationContext.error
  : LUMINESCENCE_PARAM_INVALID_MESSAGE)
const displayError = computed(() => formatDamageError(calculationError.value))
</script>

<template>
  <aside
    class="workbench-right"
    :class="{
      'is-panel-focused': focusImportantStats,
      'is-luminescence': isLuminescenceScore,
    }"
  >
    <div class="workbench-right-sticky workbench-column">
      <div class="workbench-card workbench-result-top-card">
        <DamageSummaryBar
          class="workbench-summary-section"
          :result="activeResult"
          :error="calculationError"
          :loading="catalogStore.loading"
          :context-key="summaryContextKey"
          :can-configure-blocked="isLuminescenceScore"
          @configure-blocked="emit('openLuminescence')"
        >
          <template #action>
            <button
              type="button"
              class="panel-focus-toggle compare-start"
              data-testid="scenario-start"
              :disabled="!compareReady || !activeDamage || !!calculationError || catalogStore.loading"
              @click="emit('compare')"
            >
              <Columns2 :size="13" aria-hidden="true" />
              <span>开始对比</span>
            </button>
          </template>
        </DamageSummaryBar>
        <section class="workbench-section damage-panel-card">
          <div class="damage-panel-bar">
            <h2 class="damage-panel-bar-title">面板</h2>
            <button
              v-if="hasImportantStats"
              type="button"
              class="panel-focus-toggle"
              data-testid="panel-focus-important-toggle"
              :aria-pressed="focusImportantStats"
              @click="focusImportantStats = !focusImportantStats"
            >
              <ListFilter :size="12" aria-hidden="true" />
              <span>{{ focusImportantStats ? "显示全部" : "只看重点" }}</span>
            </button>
          </div>
          <div class="damage-panel-compare">
            <PanelStatTable
              :panel="activeOutOfCombatPanel"
              :in-combat-panel="activeInCombatPanel"
              :meta="catalogStore.meta"
              :include-sheer-force="selectedAgent?.specialty === 'rupture'"
              :damage-element="activeDamageElement"
              :important-stats="selectedAgent?.importantPanelStats"
              :focus-important-only="focusImportantStats"
              :objective-badges="objectiveBadges"
            />
          </div>
        </section>
      </div>

      <section class="workbench-card workbench-section workbench-whitebox-section">
        <div class="panel-header workbench-section-header workbench-whitebox-card-head">
          <div class="workbench-whitebox-title-group">
            <Layers :size="15" class="workbench-whitebox-title-icon" aria-hidden="true" />
            <h2 class="panel-title">{{ isLuminescenceScore ? "队伍异常评分白盒" : "伤害白盒" }}</h2>
          </div>
        </div>
        <div class="workbench-section-body workbench-whitebox-body">
          <div v-if="displayError" class="empty-state">{{ displayError }}</div>
          <DamageWhiteBox
            v-else
            :damage="activeDamage"
            :meta="catalogStore.meta"
            :skill-catalog="selectedSkillCatalog"
            :context-key="activeWhiteBoxContextKey"
          />
        </div>
      </section>
    </div>
  </aside>
</template>

<style scoped>
.workbench-right {
  display: flex;
  flex-direction: column;
  min-width: 0;
  /* 桌面常态贴齐中栏高度，避免不同角色因面板行数或白盒对照有无产生高达 110px 的高低落差 */
  align-self: stretch;
}

/* 蕾米埃尔·丹左栏多一行队伍参数（高度超出中栏约 60px），右栏锚齐中栏高度而非硬拉到左栏高度 */
.workbench-right.is-luminescence:not(.is-panel-focused) {
  align-self: start;
  min-height: calc(701px + 6.55 * var(--wb-breath, 0px));
}

/* 开启“只看重点”后面板大幅收窄，自动退出拉伸以防白盒下出现大片空白 */
.workbench-right.is-panel-focused {
  align-self: start;
  min-height: 0;
}

.workbench-right-sticky {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  gap: calc(10px + 0.25 * var(--wb-breath, 0px));
}

.workbench-result-top-card {
  container: result-card / inline-size;
  flex: 0 0 auto;
  padding: calc(6px + 0.15 * var(--wb-breath, 0px)) 12px calc(5px + 0.15 * var(--wb-breath, 0px));
}

.workbench-whitebox-section {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
}

.workbench-whitebox-body {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
}

.workbench-summary-section {
  position: static;
  margin-bottom: calc(4px + 0.1 * var(--wb-breath, 0px));
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  box-shadow: none;
  backdrop-filter: none;
}

.damage-panel-card {
  padding-top: calc(4px + 0.125 * var(--wb-breath, 0px));
  border-top: 1px solid var(--app-border);
}

.damage-panel-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 20px;
  margin-bottom: calc(3px + 0.125 * var(--wb-breath, 0px));
}

.damage-panel-bar-title {
  margin: 0;
  color: var(--app-muted);
  font-size: 11.5px;
  font-weight: 700;
}

@media (min-height: 860px) {
  .damage-panel-bar-title {
    font-size: 12.5px;
  }
}

.panel-focus-toggle {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 22px;
  padding: 0 7px;
  border: 1px solid var(--app-border);
  border-radius: 6px;
  background: var(--app-panel-muted);
  color: var(--app-text-secondary);
  font-size: 11.5px;
  font-weight: 650;
  cursor: pointer;
  white-space: nowrap;
  transition: border-color 0.14s ease, background-color 0.14s ease, color 0.14s ease;
}

.compare-start {
  color: var(--app-blue-strong);
  background: var(--app-accent-surface);
  border-color: var(--app-accent-surface-border);
}
.panel-focus-toggle:disabled { opacity: .55; cursor: default; }
@container result-card (max-width: 310px) {
  .damage-panel-bar { gap: 4px; }
  .panel-focus-toggle { padding-inline: 5px; }
  .panel-focus-toggle svg { display: none; }
}
.panel-focus-toggle:hover {
  border-color: var(--app-accent-surface-border);
  background: var(--app-accent-surface);
  color: var(--app-blue-strong);
}

.panel-focus-toggle[aria-pressed="true"] {
  border-color: var(--app-accent-surface-border);
  background: var(--app-accent-surface);
  color: var(--app-blue-strong);
}

.panel-focus-toggle:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 2px;
}

.damage-panel-compare {
  display: block;
  min-width: 0;
  overflow-x: auto;
  border-radius: 6px;
}

.workbench-whitebox-card-head {
  padding: 8px 12px 3px;
}

.workbench-whitebox-title-group {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.workbench-whitebox-title-icon {
  color: var(--app-muted);
}

.workbench-whitebox-body {
  padding: 2px 12px 8px;
}

.workbench-right :deep(.summary-bar) {
  padding: 0;
  border: 0;
  background: transparent;
  box-shadow: none;
}

@media (max-width: 1280px) {
  .workbench-right,
  .workbench-right.is-luminescence:not(.is-panel-focused) {
    align-self: auto;
    min-height: 0;
  }

  .workbench-right-sticky {
    position: static;
  }
}

@media (max-width: 760px) {
  .workbench-result-top-card {
    padding: 10px 12px 8px;
  }

  .workbench-whitebox-body {
    padding: 4px 12px 10px;
  }
}
</style>
