<script setup lang="ts">
import type { VNodeChild } from "vue"
import { NButton, NInput, NSelect, NTag } from "naive-ui"
import { Ban, FileText, LockKeyhole, Radar, Radio, X } from "lucide-vue-next"
import DriveDiscPagination from "@/components/DriveDiscPagination.vue"
import DriveDiscSourceTags from "@/components/DriveDiscSourceTags.vue"
import DriveDiscSubStatLine from "@/components/DriveDiscSubStatLine.vue"
import type { GameImportTab } from "@/components/GameImportModal.vue"
import ImageAvatar from "@/components/ImageAvatar.vue"
import { thumbnailForAgent } from "@/utils/assets"
import {
  buildRestrictionSummary,
  driveDiscIdentityMeta,
  findKnownAgent,
  formatDiscMainStat,
  resolveAgentDisplayName,
  resolveDriveDiscIcon,
  resolveDriveDiscName,
  type FilterChip,
  type SelectOption,
  type SlotTab,
} from "./discsHelpers"

const props = defineProps<{
  search: string
  setFilterIds: string[]
  setFilterOptions: SelectOption[]
  mainStatFilter: string
  mainStatFilterOptions: Array<{ label: string; value: string }>
  slotFilter: number
  slotTabs: SlotTab[]
  reservationFilter: string
  reservationFilterOptions: Array<{ label: string; value: string }>
  restrictionStatusFilter: string
  restrictionStatusOptions: Array<{ label: string; value: string }>
  restrictionAgentFilter: string
  restrictionAgentOptions: Array<{ label: string; value: string }>
  activeFilterChips: FilterChip[]
  hasDriveDiscs: boolean
  filteredCount: number
  pagedDiscs: any[]
  page: number
  pageSize: number
  pageSizeOptions: number[]
  driveDiscSets: any[]
  knownAgents: any[]
  meta: any
  reservationUiEnabled: boolean
  exclusionUiEnabled: boolean
  packetCaptureUiEnabled: boolean
  enkaImportEnabled: boolean
  captureRecommended: boolean
  captureNotRecommendedReason: string
  renderSetOptionLabel: (option: any) => VNodeChild
  renderAgentOptionLabel: (option: any) => VNodeChild
}>()

const emit = defineEmits<{
  "update:search": [value: string]
  "update:setFilterIds": [value: Array<string | number> | null]
  "update:mainStatFilter": [value: string]
  "update:slotFilter": [value: number]
  "update:reservationFilter": [value: string]
  "update:restrictionStatusFilter": [value: string]
  "update:restrictionAgentFilter": [value: string]
  "update:page": [value: number]
  "update:pageSize": [value: number]
  clearAllFilters: []
  openGameImport: [tab: GameImportTab]
  openScan: []
  openImport: []
  openAccountSnapshot: []
  editDisc: [disc: any]
  openReservation: [disc: any]
  openExclusions: [disc: any]
}>()

function discSetIcon(disc: any) {
  return resolveDriveDiscIcon(disc, props.driveDiscSets)
}

function discSetName(disc: any) {
  return resolveDriveDiscName(disc, props.driveDiscSets)
}

function mainStatText(disc: any) {
  return formatDiscMainStat(disc, props.meta)
}

function agentForId(agentId: string | null | undefined) {
  return findKnownAgent(agentId, props.knownAgents)
}

function agentName(agentId: string | null | undefined) {
  return resolveAgentDisplayName(agentId, props.knownAgents)
}

function restrictionLines(disc: any) {
  return buildRestrictionSummary(disc, props.knownAgents, props.restrictionAgentFilter)
}
</script>

<template>
  <div class="panel-body section-band">
    <div class="toolbar inventory-filter-toolbar">
      <NInput
        :value="search"
        clearable
        placeholder="搜索套装、主词条或 ID"
        style="max-width: 280px"
        @update:value="emit('update:search', $event ?? '')"
      />
      <NSelect
        class="disc-set-filter-select"
        :value="setFilterIds"
        :options="setFilterOptions"
        :render-label="renderSetOptionLabel"
        multiple
        filterable
        clearable
        max-tag-count="responsive"
        placeholder="筛选套装"
        aria-label="套装筛选"
        style="max-width: 240px"
        @update:value="emit('update:setFilterIds', $event)"
      />
      <NSelect
        class="disc-stat-select"
        :value="mainStatFilter || null"
        :options="mainStatFilterOptions"
        clearable
        placeholder="请选择主词条"
        aria-label="主词条筛选"
        style="max-width: 200px"
        @update:value="emit('update:mainStatFilter', String($event ?? ''))"
      />
      <NSelect
        v-if="reservationUiEnabled && !exclusionUiEnabled"
        :value="reservationFilter"
        :options="reservationFilterOptions"
        :render-label="renderAgentOptionLabel"
        style="max-width: 220px"
        aria-label="专属角色筛选"
        @update:value="emit('update:reservationFilter', String($event ?? ''))"
      />
      <NSelect
        v-if="exclusionUiEnabled"
        :value="restrictionStatusFilter"
        :options="restrictionStatusOptions"
        style="max-width: 180px"
        aria-label="限制状态筛选"
        @update:value="emit('update:restrictionStatusFilter', String($event ?? ''))"
      />
      <NSelect
        v-if="exclusionUiEnabled"
        :value="restrictionAgentFilter"
        :options="restrictionAgentOptions"
        :render-label="renderAgentOptionLabel"
        filterable
        style="max-width: 220px"
        aria-label="限制角色筛选"
        @update:value="emit('update:restrictionAgentFilter', String($event ?? ''))"
      />
    </div>
    <div v-if="activeFilterChips.length" class="active-filter-chips" role="group" aria-label="当前筛选条件">
      <span class="active-filter-label">已筛选</span>
      <button
        v-for="chip in activeFilterChips"
        :key="chip.key"
        type="button"
        class="active-filter-chip"
        :aria-label="`清除筛选：${chip.label}`"
        @click="chip.clear()"
      >
        {{ chip.label }}
        <X :size="12" aria-hidden="true" />
      </button>
      <button type="button" class="active-filter-clear" data-testid="clear-drive-disc-filters" @click="emit('clearAllFilters')">清除全部</button>
    </div>
    <div class="slot-filter-scroll">
      <div class="slot-filter-buttons" role="group" aria-label="驱动盘槽位筛选">
        <button
          v-for="slot in slotTabs"
          :key="slot.value"
          type="button"
          :aria-pressed="slotFilter === slot.value"
          @click="emit('update:slotFilter', slot.value)"
        >
          {{ slot.name }} {{ slot.count }}
        </button>
      </div>
    </div>
    <div v-if="!hasDriveDiscs && packetCaptureUiEnabled" class="game-import-empty-state" data-testid="packet-capture-empty-state">
      <h3 class="scan-empty-title">还没有驱动盘</h3>
      <p class="scan-empty-subtext">选择一种方式读取游戏数据。</p>
      <div class="empty-dual-cards">
        <article
          class="empty-mode-card"
          :class="{ 'empty-mode-card--recommended': captureRecommended }"
          data-testid="empty-card-packet-capture"
        >
          <div class="empty-mode-card-head">
            <div class="empty-mode-card-title">
              <Radio :size="20" aria-hidden="true" />
              <h4>抓包读取（极速）</h4>
            </div>
            <NTag v-if="captureRecommended" type="info" size="small" round>极速</NTag>
            <NTag v-else size="small" round>暂不可用</NTag>
          </div>
          <p class="empty-mode-card-desc">进游戏几秒读完驱动盘、音擎与角色练度；需 Windows 管理员权限，大版本更新后可能短暂适配。</p>
          <p v-if="!captureRecommended" class="empty-mode-card-note" data-testid="empty-capture-soft-reason">
            {{ captureNotRecommendedReason }}
          </p>
          <div class="empty-mode-card-actions">
            <NButton :type="captureRecommended ? 'primary' : 'default'" @click="emit('openGameImport', 'capture')">
              使用抓包读取
            </NButton>
          </div>
        </article>
        <article
          class="empty-mode-card"
          :class="{ 'empty-mode-card--recommended': !captureRecommended }"
          data-testid="empty-card-ocr-scan"
        >
          <div class="empty-mode-card-head">
            <div class="empty-mode-card-title">
              <Radar :size="20" aria-hidden="true" />
              <h4>屏幕扫描（OCR）</h4>
            </div>
          </div>
          <p class="empty-mode-card-desc">打开背包自动翻页识别驱动盘，免重登、云游戏可用，不涉及游戏网络数据。</p>
          <div class="empty-mode-card-actions">
            <NButton :type="captureRecommended ? 'default' : 'primary'" @click="emit('openGameImport', 'ocr')">
              开始屏幕扫描
            </NButton>
          </div>
        </article>
      </div>
      <div class="empty-secondary-links" data-testid="empty-secondary-links">
        <RouterLink v-if="enkaImportEnabled" to="/import" class="empty-secondary-link">
          前往 Enka 展柜导入
        </RouterLink>
        <button type="button" class="empty-secondary-link" @click="emit('openImport')">
          粘贴 / 上传驱动盘 JSON
        </button>
        <button type="button" class="empty-secondary-link" @click="emit('openAccountSnapshot')">
          账号快照 JSON 导入
        </button>
      </div>
    </div>
    <div v-else-if="!hasDriveDiscs" class="scan-empty-state">
      <div class="scan-empty-icon">
        <Radar :size="32" :stroke-width="1.6" />
      </div>
      <h3 class="scan-empty-title">还没有驱动盘</h3>
      <p class="scan-empty-subtext">使用扫描助手一键从游戏读取，或从 JSON 导入。</p>
      <div class="scan-empty-actions">
        <NButton type="primary" size="large" @click="emit('openScan')">
          <template #icon><Radar :size="16" /></template>
          立即扫描
        </NButton>
        <NButton size="large" @click="emit('openImport')">
          <template #icon><FileText :size="16" /></template>
          粘贴 JSON 导入
        </NButton>
      </div>
      <div v-if="enkaImportEnabled" class="scan-empty-secondary">
        <RouterLink to="/import" class="empty-secondary-link">或从公开展柜同步角色与配装 →</RouterLink>
      </div>
    </div>
    <div v-else class="panel inventory-table-panel">
      <table class="data-table inventory-table">
        <thead>
          <tr>
            <th>驱动盘</th>
            <th>槽位</th>
            <th>等级</th>
            <th>主词条</th>
            <th>副词条</th>
            <th v-if="reservationUiEnabled">{{ exclusionUiEnabled ? "使用限制" : "专属角色" }}</th>
            <th v-if="reservationUiEnabled" aria-label="操作"></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="disc in pagedDiscs" :key="disc.id" @click="emit('editDisc', disc)">
            <td>
              <div class="disc-row-identity">
                <ImageAvatar :src="discSetIcon(disc)" :name="discSetName(disc)" :size="46" round bare />
                <div class="disc-row-meta">
                  <strong :title="discSetName(disc)">{{ discSetName(disc) }}</strong>
                  <div v-if="driveDiscIdentityMeta(disc) || disc?.provenance || disc?.source" class="disc-row-submeta">
                    <span v-if="driveDiscIdentityMeta(disc)" class="disc-row-id" :title="driveDiscIdentityMeta(disc)">{{ driveDiscIdentityMeta(disc) }}</span>
                    <DriveDiscSourceTags :disc="disc" />
                  </div>
                </div>
              </div>
            </td>
            <td class="num">{{ disc.partition }}</td>
            <td><span class="rarity-pill">{{ disc.rarity || "S" }} +{{ Number(disc.level ?? 0) }}</span></td>
            <td>{{ mainStatText(disc) }}</td>
            <td class="muted"><DriveDiscSubStatLine :disc="disc" :meta="meta" emphasize-rolls /></td>
            <template v-if="reservationUiEnabled">
              <td
                data-field="usage-restriction"
                :aria-label="exclusionUiEnabled ? '使用限制' : '专属角色'"
              >
                <div v-if="exclusionUiEnabled" class="restriction-summary">
                  <span v-for="line in restrictionLines(disc)" :key="line">{{ line }}</span>
                </div>
                <template v-else>
                  <div v-if="disc.reservedForAgentId" class="reservation-agent">
                    <ImageAvatar
                      :src="thumbnailForAgent(agentForId(disc.reservedForAgentId))"
                      :name="agentName(disc.reservedForAgentId)"
                      :size="26"
                    />
                    <span>{{ agentName(disc.reservedForAgentId) }}</span>
                  </div>
                  <NTag v-else round>公共</NTag>
                </template>
              </td>
              <td>
                <div class="restriction-actions">
                  <NButton
                    circle
                    quaternary
                    size="small"
                    :title="disc.reservedForAgentId ? '调整专属角色' : '锁定给角色'"
                    :aria-label="disc.reservedForAgentId ? '调整专属角色' : '锁定给角色'"
                    @click.stop="emit('openReservation', disc)"
                  >
                    <template #icon><LockKeyhole :size="16" /></template>
                  </NButton>
                  <NButton
                    v-if="exclusionUiEnabled"
                    circle
                    quaternary
                    size="small"
                    title="管理排除角色"
                    aria-label="管理排除角色"
                    @click.stop="emit('openExclusions', disc)"
                  >
                    <template #icon><Ban :size="16" /></template>
                  </NButton>
                </div>
              </td>
            </template>
          </tr>
        </tbody>
      </table>
      <div v-if="!filteredCount" class="empty-state">暂无数据</div>
    </div>
    <DriveDiscPagination
      :page="page"
      :page-size="pageSize"
      :total="filteredCount"
      :page-size-options="pageSizeOptions"
      @update:page="emit('update:page', $event)"
      @update:page-size="emit('update:pageSize', $event)"
    />
  </div>
</template>

<style scoped>
.inventory-table-panel {
  overflow-x: auto;
}

.disc-row-identity {
  display: flex;
  min-width: 220px;
  align-items: center;
  gap: 10px;
}

.disc-row-meta {
  min-width: 0;
}

.disc-row-meta > strong,
.disc-row-meta > span {
  display: block;
}

.disc-row-meta > strong {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.disc-row-submeta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-top: 3px;
  min-width: 0;
}

.disc-row-id {
  color: var(--app-muted);
  font-size: 12px;
  line-height: 1.3;
}

.disc-row-meta > span:not(.drive-disc-source-tags) {
  margin-top: 2px;
  color: var(--app-muted);
  font-size: 12px;
}

.disc-row-meta :deep(.drive-disc-source-tags) {
  margin-top: 0;
}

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

.restriction-summary {
  display: grid;
  min-width: 190px;
  gap: 3px;
  color: var(--app-muted);
  font-size: 12px;
  line-height: 1.4;
}

.restriction-summary span {
  overflow-wrap: anywhere;
}

.restriction-actions {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: 32px;
  gap: 4px;
  justify-content: end;
}

.slot-filter-scroll {
  width: 100%;
  max-width: 100%;
  min-width: 0;
  overflow-x: auto;
  overscroll-behavior-inline: contain;
}

.slot-filter-buttons {
  display: flex;
  gap: 4px;
  padding: 4px;
  min-width: max-content;
  border-radius: 6px;
  background: var(--app-panel-muted);
}

.slot-filter-buttons button {
  flex: 1;
  padding: 6px 12px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--app-text);
  font: inherit;
  white-space: nowrap;
  cursor: pointer;
}

.slot-filter-buttons button[aria-pressed="true"] {
  background: var(--app-panel);
  color: var(--app-blue);
  box-shadow: 0 1px 3px #00000014;
}

.slot-filter-buttons button:focus-visible {
  outline: 2px solid var(--app-blue);
  outline-offset: -2px;
}

.rarity-pill {
  display: inline-flex;
  min-height: 26px;
  align-items: center;
  padding: 4px 8px;
  border: 1px solid var(--app-amber-line);
  border-radius: 999px;
  background: var(--app-amber-soft);
  color: var(--app-amber-strong);
  font-weight: 800;
}

.scan-empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 48px 20px 40px;
  border: 1px dashed var(--app-border-strong);
  border-radius: var(--app-radius);
  background: var(--app-panel);
  text-align: center;
}

.scan-empty-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 60px;
  height: 60px;
  border-radius: 999px;
  background: var(--app-panel-muted);
  color: var(--app-blue);
  margin-bottom: 4px;
}

.scan-empty-title {
  margin: 0;
  font-size: 18px;
  font-weight: 700;
  color: var(--app-text);
}

.scan-empty-subtext {
  margin: 0;
  max-width: 320px;
  color: var(--app-muted);
  font-size: 13px;
  line-height: 1.6;
}

.scan-empty-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 10px;
  margin-top: 8px;
}

.scan-empty-secondary {
  margin-top: 6px;
}

.game-import-empty-state {
  display: grid;
  gap: 14px;
  padding: 28px 20px 24px;
  border: 1px dashed var(--app-border-strong);
  border-radius: var(--app-radius);
  background: var(--app-panel);
  text-align: center;
  min-width: 0;
}

.game-import-empty-state .scan-empty-subtext {
  margin: 0 auto;
}

.empty-dual-cards {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
  text-align: left;
  min-width: 0;
}

.empty-mode-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 16px;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius);
  background: var(--app-panel-muted);
  min-width: 0;
}

.empty-mode-card--recommended {
  border-color: var(--app-blue-line);
  background: var(--app-blue-soft);
}

.empty-mode-card-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.empty-mode-card-title {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  color: var(--app-text);
}

.empty-mode-card-title h4 {
  margin: 0;
  font-size: 15px;
  font-weight: 700;
}

.empty-mode-card-desc {
  margin: 0;
  font-size: 13px;
  line-height: 1.55;
  color: var(--app-text-secondary);
  overflow-wrap: anywhere;
}

.empty-mode-card-note {
  margin: 0;
  padding: 8px 10px;
  border-radius: var(--app-radius-sm);
  border: 1px solid var(--app-amber-line);
  background: var(--app-amber-soft);
  color: var(--app-amber-strong);
  font-size: 12px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.empty-mode-card-actions {
  margin-top: auto;
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.empty-secondary-links {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 8px 16px;
  padding-top: 4px;
}

.empty-secondary-link {
  padding: 4px 2px;
  border: 0;
  background: transparent;
  color: var(--app-muted);
  font-size: 13px;
  text-decoration: underline;
  text-underline-offset: 3px;
  cursor: pointer;
}

.empty-secondary-link:hover {
  color: var(--app-blue-strong);
}

.empty-secondary-link:focus-visible {
  outline: var(--app-focus-ring);
  border-radius: 4px;
}

@container ui-layout (max-width: 620px) {
  .empty-dual-cards {
    grid-template-columns: minmax(0, 1fr);
  }
}

.active-filter-chips {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.active-filter-label {
  color: var(--app-muted);
  font-size: 12px;
  font-weight: 650;
}

.active-filter-chip,
.active-filter-clear {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 100%;
  height: auto;
  min-height: 26px;
  padding: 0 8px 0 10px;
  border: 1px solid var(--app-blue-line);
  border-radius: 999px;
  background: var(--app-blue-soft);
  color: var(--app-blue-strong);
  font: inherit;
  font-size: 12px;
  font-weight: 650;
  cursor: pointer;
}

.active-filter-chip {
  padding: 3px 8px 3px 10px;
  white-space: normal;
  overflow-wrap: anywhere;
  text-align: left;
}

.active-filter-chip svg {
  flex: 0 0 auto;
}

.active-filter-chip:hover {
  border-color: var(--app-blue);
}

.active-filter-clear {
  padding: 0 8px;
  border-color: transparent;
  background: transparent;
  color: var(--app-muted);
}

.active-filter-clear:hover {
  color: var(--app-text);
}

.active-filter-chip:focus-visible,
.active-filter-clear:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 1px;
}

@media (max-width: 680px) {
  .inventory-filter-toolbar {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    width: 100%;
  }

  .inventory-filter-toolbar > * {
    width: 100% !important;
    min-width: 0 !important;
    max-width: 100% !important;
  }

  .inventory-table-panel {
    max-height: none !important;
    overflow: visible !important;
    border: 0;
    background: transparent;
  }

  .inventory-table,
  .inventory-table tbody,
  .inventory-table tr,
  .inventory-table td {
    display: block;
    width: 100%;
  }

  .inventory-table thead {
    display: none;
  }

  .inventory-table tbody {
    display: grid;
    gap: 8px;
  }

  .inventory-table tr {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 7px 12px;
    padding: 10px;
    border: 1px solid var(--app-border);
    border-radius: var(--app-radius-sm);
    background: var(--app-surface);
  }

  .inventory-table td {
    padding: 0;
    border: 0;
    overflow-wrap: anywhere;
  }

  .inventory-table td:first-child,
  .inventory-table td:nth-child(5),
  .inventory-table td:nth-last-child(2),
  .inventory-table td:last-child {
    grid-column: 1 / -1;
  }

  .restriction-actions {
    justify-content: start;
  }
}
</style>
