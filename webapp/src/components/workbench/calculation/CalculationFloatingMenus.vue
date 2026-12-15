<script setup lang="ts">
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Copy, Pencil, Plus, Trash2 } from "lucide-vue-next"
import { isLuminescenceSettlement } from "@core/luminescence.js"
import {
  type CalculationConfigPanelContext,
  eventCount,
  isDirectSkillEvent,
  skillGroupEventCount,
  skillGroupLabel,
  skillGroupStunSummary,
} from "./calculationConfigHelpers"

defineProps<{
  ctx: CalculationConfigPanelContext
}>()
</script>

<template>
  <Teleport :to="ctx.calcOverlayPortalRef" :disabled="!ctx.calcOverlayPortalRef">
    <div
      v-if="ctx.headerMenuOpen === 'anomaly'"
      class="calc-popover-menu calc-anomaly-menu"
      role="menu"
      aria-label="选择异常结算类型"
      data-testid="custom-anomaly-menu"
      :style="{ top: `${ctx.headerMenuPos.top}px`, left: `${ctx.headerMenuPos.left}px`, width: `${ctx.headerMenuPos.width}px` }"
    >
      <button
        v-for="opt in ctx.customAnomalyAddOptions"
        :key="opt.value"
        type="button"
        role="menuitem"
        class="calc-popover-item"
        :data-testid="`custom-add-anomaly-${opt.value}`"
        @click="ctx.addAnomalyBySettlement(opt.value)"
      >
        <strong>{{ opt.label }}</strong>
        <small>{{ opt.desc }}</small>
      </button>
    </div>

    <div
      v-if="ctx.headerMenuOpen === 'preset'"
      class="calc-popover-menu calc-preset-menu"
      role="dialog"
      aria-label="选择预设组合"
      data-testid="custom-preset-menu"
      :style="{ top: `${ctx.headerMenuPos.top}px`, left: `${ctx.headerMenuPos.left}px`, width: `${ctx.headerMenuPos.width}px` }"
    >
      <div class="calc-preset-menu-list">
        <div v-for="group in ctx.skillGroups" :key="group.id" class="calc-preset-card" :data-testid="`custom-preset-item-${group.id}`">
          <div class="calc-preset-card-head">
            <div class="calc-preset-card-info">
              <strong>{{ skillGroupLabel(group) }}</strong>
              <span class="calc-preset-card-meta">
                <span>{{ skillGroupEventCount(group) }} 项</span>
                <span class="calc-preset-stun-tag" :class="{ 'is-non-stunned': !skillGroupStunSummary(group).defaultStunned }">{{ skillGroupStunSummary(group).label }}</span>
              </span>
            </div>
            <div class="calc-preset-card-actions">
              <button
                type="button"
                class="calc-preset-preview-btn"
                :aria-expanded="ctx.expandedPresetIds.includes(group.id)"
                @click="ctx.togglePresetPreview(group.id)"
              >
                <ChevronDown v-if="ctx.expandedPresetIds.includes(group.id)" :size="12" aria-hidden="true" />
                <ChevronRight v-else :size="12" aria-hidden="true" />
                <span>明细</span>
              </button>
              <button
                type="button"
                class="calc-preset-add-btn"
                :data-testid="`custom-preset-add-${group.id}`"
                @click="ctx.addPresetSkillGroup(group.id)"
              >
                <Plus :size="12" aria-hidden="true" />
                <span>添加</span>
              </button>
            </div>
          </div>
          <ol v-if="ctx.expandedPresetIds.includes(group.id)" class="calc-preset-detail-list">
            <li v-for="(child, cIdx) in ctx.skillGroupChildEvents(group)" :key="child.id ?? cIdx">
              <span class="calc-preset-detail-idx">#{{ cIdx + 1 }}</span>
              <span class="calc-preset-detail-name">{{ ctx.skillGroupChildTitle(child) }}</span>
              <span class="calc-preset-detail-count">×{{ eventCount(child) }}</span>
            </li>
          </ol>
        </div>
      </div>
    </div>

    <div
      v-if="ctx.rowMenuEventId"
      class="calc-popover-menu calc-row-more-menu"
      role="menu"
      aria-label="事件更多操作"
      data-testid="custom-row-more-menu"
      :style="{ top: `${ctx.rowMenuPos.top}px`, left: `${ctx.rowMenuPos.left}px` }"
    >
      <template v-for="menuEvent in (ctx.draft.events ?? []).filter((e: any) => e.id === ctx.rowMenuEventId)" :key="menuEvent.id">
        <button type="button" role="menuitem" class="calc-row-menu-item" @click="ctx.openEditEvent(menuEvent.id)">
          <Pencil :size="13" aria-hidden="true" />
          <span>{{ isDirectSkillEvent(menuEvent) ? '换招 / 改暴击' : '编辑详情' }}</span>
        </button>
        <button
          v-if="!isLuminescenceSettlement(menuEvent)"
          type="button"
          role="menuitem"
          class="calc-row-menu-item"
          data-testid="custom-row-menu-insert-after"
          @click="ctx.setInsertAfterEvent(menuEvent.id)"
        >
          <Plus :size="13" aria-hidden="true" />
          <span>在此后插入</span>
        </button>
        <button
          v-if="(ctx.draft.events?.length ?? 0) > 1"
          type="button"
          role="menuitem"
          class="calc-row-menu-item"
          :disabled="(ctx.draft.events ?? []).findIndex((e: any) => e.id === menuEvent.id) === 0"
          @click="ctx.moveEvent(menuEvent.id, -1); ctx.closeFloatingMenus()"
        >
          <ArrowUp :size="13" aria-hidden="true" />
          <span>上移</span>
        </button>
        <button
          v-if="(ctx.draft.events?.length ?? 0) > 1"
          type="button"
          role="menuitem"
          class="calc-row-menu-item"
          :disabled="(ctx.draft.events ?? []).findIndex((e: any) => e.id === menuEvent.id) === (ctx.draft.events?.length ?? 0) - 1"
          @click="ctx.moveEvent(menuEvent.id, 1); ctx.closeFloatingMenus()"
        >
          <ArrowDown :size="13" aria-hidden="true" />
          <span>下移</span>
        </button>
        <button
          v-if="!isLuminescenceSettlement(menuEvent)"
          type="button"
          role="menuitem"
          class="calc-row-menu-item"
          @click="ctx.duplicateEvent(menuEvent.id)"
        >
          <Copy :size="13" aria-hidden="true" />
          <span>复制</span>
        </button>
        <button
          type="button"
          role="menuitem"
          class="calc-row-menu-item calc-row-menu-item--danger"
          data-testid="custom-row-menu-delete"
          @click="ctx.removeEvent(menuEvent.id)"
        >
          <Trash2 :size="13" aria-hidden="true" />
          <span>删除</span>
        </button>
      </template>
    </div>
  </Teleport>
</template>
