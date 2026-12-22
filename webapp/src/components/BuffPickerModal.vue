<script setup lang="ts">
import { computed, ref, watch } from "vue"
import { NButton, NModal } from "naive-ui"
import type { BuffCategory } from "@/utils/combatBuffs"
import type { TeammateSources } from "@/utils/enkaTeammates"
import type { BuffPickerState } from "@/utils/teammateBuffPicker"
import CharacterBuffModalPanel from "@/components/workbench/buffs/CharacterBuffModalPanel.vue"
import TeamBuffModalPanel from "@/components/workbench/buffs/TeamBuffModalPanel.vue"
import EnvironmentBuffModalPanel from "@/components/workbench/buffs/EnvironmentBuffModalPanel.vue"
import {
  type BuffPickerAgentSummary,
  type BuffPickerApplyPayload,
  type BuffPickerScope,
  type SkillLevelControl,
} from "@/components/workbench/buffs/buffPickerHelpers"
import { useBuffDraftSession } from "@/components/workbench/buffs/useBuffDraftSession"

const props = defineProps<{
  show: boolean
  buffs: any[]
  selectedIds: string[]
  defaultIds?: string[]
  addedBuffs?: any[]
  runtimeInputs?: Record<string, any>
  buffPickerState?: BuffPickerState | null
  resetNotice?: string
  meta?: any
  driveDiscSets?: any[]
  agentId?: string
  coreSkillLevel?: string
  cinemaLevel?: number
  potentialLevel?: number
  wEngineId?: string
  wEngineModificationLevel?: number
  inCombatPanel?: Record<string, number> | null
  teammateSources?: TeammateSources
  save?: (payload: BuffPickerApplyPayload) => Promise<void>
  outOfCombatPanel?: Record<string, number> | null
  modalTitle?: string
  allowedCategories?: BuffCategory[]
  initialTab?: BuffCategory | "skills"
  includeSkillsTab?: boolean
  skillLevelControls?: SkillLevelControl[]
  scope?: BuffPickerScope
  initialTeamTarget?: "slot0" | "slot1" | "wengine" | "disc4"
  agentSummary?: BuffPickerAgentSummary | null
  targetConfig?: any
  damageElement?: string
  nextStepLabel?: string
  advanceNext?: () => void | Promise<void>
}>()

const emit = defineEmits<{
  "update:show": [value: boolean]
  apply: [value: BuffPickerApplyPayload]
}>()

const session = useBuffDraftSession(props, emit)
const teamHasActiveOverlay = ref(false)

const resolvedScope = session.resolvedScope
const isCharacterScoped = computed(() => resolvedScope.value === "character")
const isTeamScoped = computed(() => resolvedScope.value === "team")
const isEnvScoped = computed(() => resolvedScope.value === "environment")

watch([() => props.show, isTeamScoped], ([show, team]) => {
  if (!show || !team) teamHasActiveOverlay.value = false
})

const resolvedModalTitle = computed(() => String(props.modalTitle ?? "").trim() || "选择 Buff")

const modalWidthStyle = computed(() => {
  if (isCharacterScoped.value) return "width: min(1060px, calc(100vw - 24px)); max-width: 1060px"
  if (isEnvScoped.value) return "width: min(1220px, calc(100vw - 24px)); max-width: 1220px"
  return "width: min(1440px, calc(100vw - 24px)); max-width: 1440px"
})

function handleModalAfterEnter() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("resize"))
  }
}
</script>

<template>
  <NModal
    :show="show"
    preset="card"
    :title="resolvedModalTitle"
    :mask-closable="!session.saving.value"
    :close-on-esc="!session.saving.value && !(isTeamScoped && teamHasActiveOverlay)"
    :closable="!session.saving.value"
    class="calculation-modal calculation-modal--list buff-picker-modal"
    :class="{
      'buff-picker-modal--compact': isCharacterScoped || isEnvScoped,
      'buff-picker-modal--character': isCharacterScoped,
      'buff-picker-modal--team': isTeamScoped,
      'buff-picker-modal--env': isEnvScoped,
    }"
    :style="modalWidthStyle"
    @after-enter="handleModalAfterEnter"
    @update:show="emit('update:show', $event)"
  >
    <CharacterBuffModalPanel
      v-if="isCharacterScoped"
      :session="session"
    />
    <TeamBuffModalPanel
      v-else-if="isTeamScoped"
      :session="session"
      @update:has-active-overlay="teamHasActiveOverlay = $event"
    />
    <EnvironmentBuffModalPanel
      v-else
      :session="session"
    />

    <template #footer>
      <div class="drawer-footer calculation-modal-footer">
        <span class="muted">{{ resetNotice ? '旧配置重置已保存；本次修改应用后生效' : session.hasDraftChanges.value ? '有未保存修改，应用后生效' : '应用前不会改动当前方案' }}</span>
        <span class="buff-modal-footer-actions">
          <NButton :disabled="session.saving.value" @click="session.close()">取消</NButton>
          <NButton :type="session.hasDraftChanges.value ? 'primary' : 'default'" :loading="session.saving.value" @click="session.apply()">应用选择</NButton>
          <NButton
            v-if="nextStepLabel && advanceNext"
            secondary
            type="primary"
            class="buff-modal-advance-btn"
            data-testid="buff-picker-advance-next"
            :loading="session.saving.value"
            @click="session.handleAdvanceNext()"
          >{{ session.hasDraftChanges.value ? `保存并${nextStepLabel} →` : `${nextStepLabel} →` }}</NButton>
        </span>
      </div>
    </template>
  </NModal>
</template>

<style>
.calculation-modal.buff-picker-modal.buff-picker-modal--team.n-card {
  height: min(960px, calc(100vh - 32px));
  height: min(960px, calc(100dvh - 32px));
}

.calculation-modal.buff-picker-modal.buff-picker-modal--env.n-card {
  height: min(880px, calc(100vh - 32px));
  height: min(880px, calc(100dvh - 32px));
}

.buff-picker-modal .buff-modal-footer-actions {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
</style>
