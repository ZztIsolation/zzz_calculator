<script setup lang="ts">
import { computed, ref } from "vue"
import { Layers, ListFilter } from "lucide-vue-next"
import DamageSummaryBar from "@/components/DamageSummaryBar.vue"
import DamageWhiteBox from "@/components/DamageWhiteBox.vue"
import PanelStatTable from "@/components/PanelStatTable.vue"
import { useBuildStore } from "@/stores/build"
import { useCatalogStore } from "@/stores/catalog"

/** 计算页右栏：独立分卡「总伤害 + 紧致面板」→ 独立分卡「伤害白盒」 */
const props = defineProps<{
  summaryContextKey: string
  isLuminescenceScore: boolean
  selectedAgent: any
  selectedSkillCatalog: any
}>()

const buildStore = useBuildStore()
const catalogStore = useCatalogStore()
const focusImportantStats = ref(false)
const hasImportantStats = computed(() =>
  Array.isArray(props.selectedAgent?.importantPanelStats) && props.selectedAgent.importantPanelStats.length > 0,
)
</script>

<template>
  <aside class="workbench-right">
    <div class="workbench-right-sticky workbench-column">
      <div class="workbench-card workbench-result-top-card">
        <DamageSummaryBar
          class="workbench-summary-section"
          :result="buildStore.result"
          :error="buildStore.error"
          :loading="catalogStore.loading"
          :context-key="summaryContextKey"
        />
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
              :panel="buildStore.outOfCombat?.panel"
              :in-combat-panel="buildStore.result?.inCombat?.panel"
              :meta="catalogStore.meta"
              :include-sheer-force="selectedAgent?.specialty === 'rupture'"
              :important-stats="selectedAgent?.importantPanelStats"
              :focus-important-only="focusImportantStats"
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
          <div v-if="buildStore.error" class="empty-state">{{ buildStore.error }}</div>
          <DamageWhiteBox
            v-else
            :damage="buildStore.result?.damage"
            :meta="catalogStore.meta"
            :skill-catalog="selectedSkillCatalog"
            :context-key="String(buildStore.agentId ?? '')"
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
}

.workbench-right-sticky {
  display: flex;
  flex-direction: column;
  gap: calc(10px + 0.25 * var(--wb-breath, 0px));
}

.workbench-result-top-card {
  flex: 0 0 auto;
  padding: calc(8px + 0.1875 * var(--wb-breath, 0px)) 12px calc(6px + 0.1875 * var(--wb-breath, 0px));
}

.workbench-whitebox-section {
  flex: 0 0 auto;
}

.workbench-whitebox-body {
  display: flex;
  flex-direction: column;
}

.workbench-summary-section {
  position: static;
  margin-bottom: calc(5px + 0.125 * var(--wb-breath, 0px));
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

.panel-focus-toggle:hover {
  border-color: var(--app-blue-line);
  background: var(--app-blue-soft);
  color: var(--app-blue-strong);
}

.panel-focus-toggle[aria-pressed="true"] {
  border-color: var(--app-blue-line);
  background: var(--app-blue-soft);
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
  padding: 2px 12px 10px;
}

.workbench-right :deep(.summary-bar) {
  padding: 0;
  border: 0;
  background: transparent;
  box-shadow: none;
}

@media (max-width: 1280px) {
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
