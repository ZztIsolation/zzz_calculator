<script setup lang="ts">
import type { VNodeChild } from "vue"
import { NButton, NInput, NSelect, NTag } from "naive-ui"
import DriveDiscSlotCard from "@/components/DriveDiscSlotCard.vue"
import ExpandToggle from "@/components/ExpandToggle.vue"
import ImageAvatar from "@/components/ImageAvatar.vue"
import { thumbnailForAgent } from "@/utils/assets"
import { driveDiscReservationStateForLoadout } from "@core/inventory-model.js"
import {
  buildLoadoutDiscRows,
  buildLoadoutSetSummary,
  findKnownAgent,
  formatAgentMetaText,
  formatLoadoutScoreText,
  loadoutDisplayName,
  resolveAgentDisplayName,
} from "./discsHelpers"

const props = defineProps<{
  totalLoadoutCount: number
  visibleCount: number
  pagedLoadouts: any[]
  agentId: string
  agentOptions: Array<{ label: string; value: string }>
  specialty: string
  specialtyOptions: Array<{ label: string; value: string }>
  attribute: string
  attributeOptions: Array<{ label: string; value: string }>
  search: string
  hasActiveFilters: boolean
  page: number
  totalPages: number
  allPagedExpanded: boolean
  isExpanded: (loadoutId: string) => boolean
  reservationUiEnabled: boolean
  exclusionUiEnabled: boolean
  reservationSaving: boolean
  inventorySnapshot: any
  driveDiscs: any[]
  driveDiscSets: any[]
  knownAgents: any[]
  meta: any
  renderAgentOptionLabel: (option: any) => VNodeChild
}>()

const emit = defineEmits<{
  "update:agentId": [value: string]
  "update:specialty": [value: string]
  "update:attribute": [value: string]
  "update:search": [value: string]
  "update:page": [value: number]
  resetFilters: []
  toggleExpanded: [loadoutId: string]
  toggleAllExpanded: []
  editLoadout: [loadout: any]
  toggleDiscReservation: [disc: any, loadout: any]
  toggleDiscExclusion: [disc: any, loadout: any]
}>()

function loadoutAgent(loadout: any) {
  return findKnownAgent(loadout?.agentId, props.knownAgents)
}

function agentName(agentId: string | null | undefined) {
  return resolveAgentDisplayName(agentId, props.knownAgents)
}

function loadoutReservationState(loadout: any) {
  return driveDiscReservationStateForLoadout(props.inventorySnapshot, loadout)
}

function loadoutPresentCount(loadout: any) {
  return loadoutReservationState(loadout).presentCount
}

function currentOwnerId() {
  return String(props.inventorySnapshot?.currentOwnerId ?? "default")
}

function loadoutRows(loadout: any) {
  return buildLoadoutDiscRows(loadout, props.driveDiscs, currentOwnerId())
}

function loadoutSets(loadout: any) {
  return buildLoadoutSetSummary(loadout, props.driveDiscs, props.driveDiscSets, currentOwnerId())
}
</script>

<template>
  <div class="panel-body">
    <template v-if="totalLoadoutCount">
      <div class="preset-filter-toolbar ui-layout-scope" data-layout-surface="loadout-preset-filters">
        <div class="preset-agent-filter">
          <div class="preset-filter-field" data-layout-field>
            <span id="preset-agent-label" class="preset-filter-label">代理人</span>
            <NSelect
              :value="agentId"
              :options="agentOptions"
              :render-label="renderAgentOptionLabel"
              filterable
              aria-labelledby="preset-agent-label"
              aria-label="预设代理人"
              @update:value="emit('update:agentId', String($event ?? ''))"
            />
          </div>
          <div v-if="specialtyOptions.length > 1" class="preset-filter-field preset-filter-field--narrow" data-layout-field>
            <span id="preset-specialty-label" class="preset-filter-label">职业</span>
            <NSelect
              :value="specialty"
              :options="specialtyOptions"
              aria-labelledby="preset-specialty-label"
              aria-label="预设角色职业"
              @update:value="emit('update:specialty', String($event ?? ''))"
            />
          </div>
          <div v-if="attributeOptions.length > 1" class="preset-filter-field preset-filter-field--narrow" data-layout-field>
            <span id="preset-attribute-label" class="preset-filter-label">属性</span>
            <NSelect
              :value="attribute"
              :options="attributeOptions"
              aria-labelledby="preset-attribute-label"
              aria-label="预设角色属性"
              @update:value="emit('update:attribute', String($event ?? ''))"
            />
          </div>
          <div class="preset-filter-field preset-filter-field--search" data-layout-field>
            <NInput
              :value="search"
              clearable
              placeholder="搜索角色、预设名或套装"
              aria-label="搜索套装预设"
              @update:value="emit('update:search', $event ?? '')"
            />
          </div>
        </div>
        <div class="preset-toolbar-meta">
          <span v-if="hasActiveFilters" class="preset-count-summary">筛选出 {{ visibleCount }} / {{ totalLoadoutCount }} 套</span>
          <NButton v-if="hasActiveFilters" size="small" quaternary @click="emit('resetFilters')">重置筛选</NButton>
          <NButton
            v-if="reservationUiEnabled && pagedLoadouts.length > 1"
            size="small"
            quaternary
            data-testid="toggle-all-loadouts-btn"
            @click="emit('toggleAllExpanded')"
          >
            {{ allPagedExpanded ? "收起本页" : "展开本页" }}
          </NButton>
        </div>
      </div>

      <div v-if="!visibleCount" class="empty-state">
        没找到匹配的套装预设
      </div>
      <div v-else-if="reservationUiEnabled" class="loadout-compact-list ui-layout-scope" data-layout-surface="loadout-presets">
        <article
          v-for="loadout in pagedLoadouts"
          :key="loadout.id"
          class="loadout-visual-card"
          :class="{ 'is-expanded': isExpanded(loadout.id) }"
          :data-loadout-id="loadout.id"
        >
          <div class="loadout-summary-row">
            <div class="loadout-summary-main">
              <ExpandToggle
                :expanded="isExpanded(loadout.id)"
                :aria-label="`${isExpanded(loadout.id) ? '收起' : '展开'} ${loadoutDisplayName(loadout)} 驱动盘详情`"
                @toggle="emit('toggleExpanded', loadout.id)"
              />
              <button
                type="button"
                class="loadout-summary-trigger"
                :aria-expanded="isExpanded(loadout.id)"
                @click="emit('toggleExpanded', loadout.id)"
              >
                <ImageAvatar :src="thumbnailForAgent(loadoutAgent(loadout))" :name="agentName(loadout.agentId)" :size="32" />
                <div class="loadout-heading-copy">
                  <div class="loadout-title-line">
                    <h3 class="panel-title">{{ loadoutDisplayName(loadout) }}</h3>
                    <NTag v-if="loadoutAgent(loadout)?.teammateOnly" size="small" type="info" round>队友</NTag>
                  </div>
                  <div class="reservation-agent loadout-agent">
                    <span v-if="!loadoutDisplayName(loadout).startsWith(agentName(loadout.agentId))">{{ agentName(loadout.agentId) }}</span>
                    <span v-if="formatAgentMetaText(loadoutAgent(loadout))" class="loadout-agent-meta">
                      {{ !loadoutDisplayName(loadout).startsWith(agentName(loadout.agentId)) ? "· " : "" }}{{ formatAgentMetaText(loadoutAgent(loadout)) }}
                    </span>
                  </div>
                </div>
              </button>
            </div>

            <div class="loadout-set-summary" aria-label="套装组成">
              <span
                v-for="setItem in loadoutSets(loadout)"
                :key="`${loadout.id}-${setItem.setId}`"
                class="loadout-set-pill"
                :class="{ 'is-four-piece': setItem.count >= 4 }"
                :title="`${setItem.name} ${setItem.count} 件`"
              >
                {{ setItem.name }} ×{{ setItem.count }}
              </span>
              <span v-if="!loadoutSets(loadout).length" class="loadout-set-pill is-empty">未配置驱动盘</span>
            </div>

            <div class="loadout-summary-right">
              <div class="chip-row">
                <NTag
                  v-if="loadoutPresentCount(loadout) < 6"
                  size="small"
                  type="warning"
                  round
                >
                  缺盘 {{ loadoutPresentCount(loadout) }} / 6
                </NTag>
                <NTag
                  v-if="loadoutReservationState(loadout).reservedCount > 0 || loadoutReservationState(loadout).conflictingCount > 0"
                  size="small"
                  :type="loadoutReservationState(loadout).reservedCount === 6 ? 'success' : loadoutReservationState(loadout).conflictingCount ? 'error' : 'default'"
                  round
                >
                  专属 {{ loadoutReservationState(loadout).reservedCount }} / 6
                </NTag>
                <NTag v-if="formatLoadoutScoreText(loadout)" size="small" type="info" round>{{ formatLoadoutScoreText(loadout) }}</NTag>
              </div>
              <NButton size="small" @click="emit('editLoadout', loadout)">编辑</NButton>
            </div>
          </div>

          <div v-if="isExpanded(loadout.id)" class="loadout-slot-grid">
            <DriveDiscSlotCard
              v-for="row in loadoutRows(loadout)"
              :key="row.slot"
              class="loadout-slot-card"
              :slot="row.slot"
              :disc="row.disc"
              :drive-disc-sets="driveDiscSets"
              :meta="meta"
              :agents="knownAgents"
              :target-agent-id="loadout.agentId"
              :missing-reference="row.missingReference"
              :reservation-busy="reservationSaving"
              :show-exclusion="exclusionUiEnabled"
              :exclusion-action="exclusionUiEnabled"
              :exclusion-busy="reservationSaving"
              current-reservation-prefix="当前预设角色"
              show-sequence
              show-reservation
              reservation-action
              @toggle-reservation="emit('toggleDiscReservation', $event, loadout)"
              @toggle-exclusion="emit('toggleDiscExclusion', $event, loadout)"
            />
          </div>
        </article>
      </div>
      <div v-else class="entity-grid">
        <article v-for="loadout in pagedLoadouts" :key="loadout.id" class="panel">
          <div class="panel-header">
            <div class="loadout-heading-copy">
              <h3 class="panel-title">{{ loadoutDisplayName(loadout) }}</h3>
              <div class="reservation-agent loadout-agent">
                <span>{{ agentName(loadout.agentId) }}</span>
                <span v-if="formatAgentMetaText(loadoutAgent(loadout))" class="loadout-agent-meta">· {{ formatAgentMetaText(loadoutAgent(loadout)) }}</span>
              </div>
            </div>
            <NTag :type="loadout.status === 'complete' ? 'success' : 'warning'" round>{{ Object.keys(loadout.driveDiscIdsBySlot ?? loadout.idsBySlot ?? {}).length }} / 6</NTag>
          </div>
          <div class="panel-body section-band">
            <div class="chip-row">
              <NTag v-for="slot in [1, 2, 3, 4, 5, 6]" :key="slot" round>{{ slot }}号位 {{ (loadout.driveDiscIdsBySlot ?? {})[String(slot)] ? '已选' : '空' }}</NTag>
            </div>
            <NButton size="small" @click="emit('editLoadout', loadout)">编辑</NButton>
          </div>
        </article>
      </div>

      <div v-if="totalPages > 1" class="preset-pagination" aria-label="套装预设分页">
        <NButton size="small" :disabled="page <= 1" @click="emit('update:page', page - 1)">上一页</NButton>
        <span class="preset-count-summary">第 {{ page }} / {{ totalPages }} 页</span>
        <NButton size="small" :disabled="page >= totalPages" @click="emit('update:page', page + 1)">下一页</NButton>
      </div>
    </template>
    <div v-else class="empty-state">暂无套装预设</div>
  </div>
</template>

<style scoped>
.reservation-agent {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.reservation-agent span {
  min-width: 0;
  overflow-wrap: anywhere;
}

.preset-filter-toolbar {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-bottom: 14px;
}

.preset-agent-filter {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
}

.preset-filter-field {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: 1 1 210px;
  min-width: 0;
  max-width: 260px;
}

.preset-filter-field--narrow {
  flex: 0 1 168px;
  max-width: 190px;
}

.preset-filter-field--search {
  flex: 1 1 220px;
  max-width: 300px;
}

.preset-filter-label {
  flex: 0 0 auto;
  color: var(--app-muted);
  font-size: 13px;
  white-space: nowrap;
}

.preset-filter-field :deep(.n-select),
.preset-filter-field :deep(.n-input) {
  width: 100%;
  min-width: 0;
}

.preset-toolbar-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.preset-count-summary {
  color: var(--app-muted);
  font-size: 13px;
}

.loadout-compact-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}

.loadout-visual-card {
  display: flex;
  flex-direction: column;
  min-width: 0;
  overflow: hidden;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius);
  background: var(--app-surface);
  transition: border-color 0.15s ease;
}

.loadout-visual-card.is-expanded {
  border-color: var(--app-border-strong);
}

.loadout-summary-row {
  display: grid;
  grid-template-columns: minmax(220px, 1.25fr) minmax(160px, 1fr) auto;
  align-items: center;
  gap: 10px 16px;
  padding: 10px 14px;
  min-width: 0;
}

.loadout-summary-main {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.loadout-summary-trigger {
  display: flex;
  align-items: center;
  gap: 10px;
  flex: 1 1 auto;
  min-width: 0;
  padding: 2px 4px;
  border: 0;
  border-radius: var(--app-radius-sm);
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
}

.loadout-summary-trigger:hover {
  background: var(--app-panel-muted);
}

.loadout-summary-trigger:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 1px;
}

.loadout-heading-copy {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.loadout-title-line {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.loadout-heading-copy .panel-title {
  font-size: 14px;
  line-height: 1.35;
  overflow-wrap: anywhere;
}

.loadout-agent {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  color: var(--app-muted);
  font-size: 12px;
  line-height: 1.3;
}

.loadout-agent-meta {
  color: var(--app-muted);
}

.loadout-set-summary {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.loadout-set-pill {
  display: inline-flex;
  align-items: center;
  max-width: 100%;
  padding: 2px 8px;
  border: 1px solid var(--app-border);
  border-radius: 999px;
  background: var(--app-panel-muted);
  color: var(--app-text-secondary);
  font-size: 12px;
  line-height: 1.4;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.loadout-set-pill.is-four-piece {
  border-color: var(--app-blue-line);
  background: var(--app-blue-soft);
  color: var(--app-blue-strong);
  font-weight: 600;
}

.loadout-set-pill.is-empty {
  color: var(--app-muted);
  border-style: dashed;
}

.loadout-summary-right {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  min-width: 0;
}

.loadout-slot-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  min-width: 0;
  gap: 10px;
  padding: 12px 14px 14px;
  border-top: 1px solid var(--app-border);
  background: var(--app-panel-muted);
}

.loadout-slot-grid :deep(.loadout-slot-card) {
  grid-template-columns: 44px minmax(0, 1fr);
}

.loadout-slot-grid :deep(.loadout-slot-card img) {
  width: 42px;
  height: 42px;
}

.loadout-slot-grid :deep(.loadout-slot-card .disc-slot-card-meta) {
  grid-column: 2;
  grid-auto-flow: column;
  justify-content: start;
  justify-items: start;
  max-width: 100%;
}

.preset-pagination {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 12px;
}

@container (max-width: 960px) {
  .loadout-summary-row {
    grid-template-columns: minmax(0, 1fr) auto;
  }

  .loadout-set-summary {
    grid-column: 1 / -1;
    padding-left: 30px;
  }

  .loadout-slot-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@container (max-width: 620px) {
  .loadout-summary-row {
    grid-template-columns: minmax(0, 1fr);
    gap: 8px;
  }

  .loadout-set-summary {
    padding-left: 0;
  }

  .loadout-summary-right {
    justify-content: space-between;
  }

  .loadout-slot-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 680px) {
  .preset-filter-field,
  .preset-filter-field--narrow,
  .preset-filter-field--search {
    flex: 1 1 100%;
    max-width: none;
  }
}
</style>
